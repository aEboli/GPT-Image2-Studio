import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const serverPath = new URL("../server.mjs", import.meta.url);
const galleryStorePath = new URL("../lib/gallery-store.mjs", import.meta.url);
const creationStorePath = new URL("../lib/creation-store.mjs", import.meta.url);
const studioConstantsPath = new URL("../lib/studio-constants.mjs", import.meta.url);
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function getFreePort() {
  const server = createTcpServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  await new Promise((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
  });
  return address.port;
}

async function stopServer(server) {
  if (!server || server.exitCode !== null || server.signalCode) return;
  server.kill("SIGTERM");
  await Promise.race([
    once(server, "exit"),
    delay(1500).then(() => {
      if (server.exitCode === null && !server.signalCode) server.kill("SIGKILL");
    }),
  ]);
}

function collectDiagnostics(server) {
  const diagnostics = { stdout: "", stderr: "" };
  server.stdout?.setEncoding("utf8");
  server.stderr?.setEncoding("utf8");
  server.stdout?.on("data", (chunk) => { diagnostics.stdout += chunk; });
  server.stderr?.on("data", (chunk) => { diagnostics.stderr += chunk; });
  return diagnostics;
}

async function waitForServer(baseUrl, server, diagnostics) {
  const deadline = Date.now() + 7000;
  let lastError = null;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`server exited early (${server.exitCode})\n${diagnostics.stderr}\n${diagnostics.stdout}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/config`);
      if (response.status < 500) {
        await response.arrayBuffer();
        return;
      }
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  throw new Error(`server did not start: ${lastError?.message || "timeout"}\n${diagnostics.stderr}`);
}

test("server exposes independent creation generation and record endpoints", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /createCreationSetStore/);
  assert.match(server, /async function handleCreationGenerate/);
  assert.match(server, /async function handleCreationLogoBatchGenerate/);
  assert.match(server, /async function handleCreationSetsGet/);
  assert.match(server, /url\.pathname === "\/api\/creation\/generate"/);
  assert.match(server, /url\.pathname === "\/api\/creation\/logo-batch"/);
  assert.match(server, /url\.pathname === "\/api\/creation\/sets"/);
  assert.doesNotMatch(server, /mode=creation/);
});

test("creation record list responses are not cacheable", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /async function handleCreationSetsGet\(response\) \{/);
  assert.match(server, /function sendJson\(response, statusCode, payload, headers = \{\}\) \{/);
  assert.match(server, /const sets = await creationSetStore\.listManifests\(\);/);
  assert.match(server, /response\.writeHead\(200, \{\s*"Content-Type": "application\/json; charset=utf-8",\s*"Cache-Control": "no-store",\s*"X-Creation-Sets-Format": "json-array-lines"/);
  assert.match(server, /JSON\.stringify\(hydrateCreationListingDimensionsForRead\(set\)\)/);
  assert.match(server, /await pipeline\(serializeSets\(\), response\)/);
});

test("local static assets revalidate instead of being downloaded from scratch", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /function buildStaticEtag\(fileStat\) \{/);
  assert.match(server, /function isFreshStaticRequest\(request, etag, lastModified\) \{/);
  assert.match(server, /return isPublicAsset \|\| isLibraryAsset \? "no-cache" : null;/);
  assert.match(server, /"ETag": etag,/);
  assert.match(server, /"Last-Modified": lastModified,/);
  assert.match(server, /response\.writeHead\(304, headers\);/);
  assert.doesNotMatch(server, /isPublicAsset \|\| isLibraryAsset \? "no-store" : null;/);
});

test("static revalidation treats a stale etag as modified even when last-modified matches", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "static-etag-precedence-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: { ...process.env, PORT: String(port), VERCEL: "1", TMP: tempRoot, TEMP: tempRoot, IMAGE_STUDIO_OUTPUT_DIR: outputDir, IMAGE_STUDIO_LOCAL_DATA_DIR: localDataRootDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);
  t.after(async () => { await stopServer(server); await rm(tempRoot, { recursive: true, force: true }); });
  await waitForServer(baseUrl, server, diagnostics);
  const initialResponse = await fetch(`${baseUrl}/app.js?etag-precedence`);
  assert.equal(initialResponse.status, 200);
  await initialResponse.arrayBuffer();
  const etag = initialResponse.headers.get("etag");
  const lastModified = initialResponse.headers.get("last-modified");
  assert.ok(etag);
  assert.ok(lastModified);
  const staleEtagResponse = await fetch(`${baseUrl}/app.js?etag-precedence`, { headers: { "If-None-Match": `W/"stale-${etag}"`, "If-Modified-Since": lastModified } });
  assert.equal(staleEtagResponse.status, 200);
  await staleEtagResponse.arrayBuffer();
});

test("gallery API excludes historical generated images whose actual size is 1x1", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "invalid-gallery-result-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const { saveGeneratedAsset } = await import(galleryStorePath);
  await saveGeneratedAsset({
    outputDir,
    filename: "historical-white-result.png",
    imageBuffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==",
      "base64",
    ),
    metadata: {
      createdAt: "2026-08-21T11:07:36.000Z",
      size: "1024x1024",
      format: "png",
    },
  });

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(port),
      VERCEL: "1",
      TMP: tempRoot,
      TEMP: tempRoot,
      IMAGE_STUDIO_OUTPUT_DIR: outputDir,
      IMAGE_STUDIO_LOCAL_DATA_DIR: localDataRootDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);
  t.after(async () => {
    await stopServer(server);
    await rm(tempRoot, { recursive: true, force: true });
  });
  await waitForServer(baseUrl, server, diagnostics);

  const response = await fetch(`${baseUrl}/api/gallery`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});

test("local model list route returns structured errors for malformed request bodies", async () => {
  const server = await readFile(serverPath, "utf8");
  const handler = server.match(/async function handleModelListPost\(request, response\) \{[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGalleryGet/)?.[0] || "";
  assert.match(handler, /try\s*\{\s*const formData = await readFormDataBody\(request\);/);
  assert.match(handler, /sendJson\(response,\s*hasApiKey\s*\?\s*502\s*:\s*400/);
  assert.doesNotMatch(handler, /const formData = await readFormDataBody\(request\);\s*const config = mergeRequestPrivateConfig[\s\S]*?try\s*\{/);
});

test("model list route uses independent direct image and text provider settings", async (t) => {
  const upstreamRequests = [];
  const upstream = createHttpServer((request, response) => {
    upstreamRequests.push({
      pathname: new URL(request.url || "/", "http://localhost").pathname,
      authorization: request.headers.authorization || "",
    });
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ data: [{ id: request.url?.includes("/image/") ? "image-model" : "text-model" }] }));
  });
  await new Promise((resolveListen, rejectListen) => {
    upstream.once("error", rejectListen);
    upstream.listen(0, "127.0.0.1", resolveListen);
  });
  const upstreamAddress = upstream.address();
  const upstreamBaseUrl = `http://127.0.0.1:${upstreamAddress.port}`;

  const tempRoot = await mkdtemp(join(tmpdir(), "direct-model-list-routing-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(port),
      VERCEL: "1",
      TMP: tempRoot,
      TEMP: tempRoot,
      IMAGE_STUDIO_OUTPUT_DIR: outputDir,
      IMAGE_STUDIO_LOCAL_DATA_DIR: localDataRootDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);
  t.after(async () => {
    await stopServer(server);
    await rm(tempRoot, { recursive: true, force: true });
    await new Promise((resolveClose, rejectClose) => {
      upstream.close((error) => (error ? rejectClose(error) : resolveClose()));
    });
  });
  await waitForServer(baseUrl, server, diagnostics);

  const buildRequest = (modelTarget) => {
    const formData = new FormData();
    formData.set("modelTarget", modelTarget);
    formData.set("imageRoute", "b");
    formData.set("directImageBaseUrl", `${upstreamBaseUrl}/image/v1`);
    formData.set("directImageApiKey", "synthetic-image-key");
    formData.set("directImageEndpointPath", "images/generations");
    formData.set("directImageModel", "image-model");
    formData.set("directTextBaseUrl", `${upstreamBaseUrl}/text/v1`);
    formData.set("directTextApiKey", "synthetic-text-key");
    formData.set("directTextEndpointPath", "responses");
    formData.set("directTextModel", "text-model");
    return formData;
  };

  const imageResponse = await fetch(`${baseUrl}/api/models`, {
    method: "POST",
    body: buildRequest("direct"),
  });
  assert.equal(imageResponse.status, 200);
  assert.deepEqual(await imageResponse.json(), { ok: true, models: ["image-model"] });

  const textResponse = await fetch(`${baseUrl}/api/models`, {
    method: "POST",
    body: buildRequest("direct-responses"),
  });
  assert.equal(textResponse.status, 200);
  assert.deepEqual(await textResponse.json(), { ok: true, models: ["text-model"] });

  assert.ok(upstreamRequests.filter(({ pathname }) => !pathname.endsWith("/models")).every(({ authorization }) => !authorization));
  assert.deepEqual(upstreamRequests.filter(({ pathname }) => pathname.endsWith("/models")), [
    { pathname: "/image/v1/models", authorization: "Bearer synthetic-image-key" },
    { pathname: "/text/v1/models", authorization: "Bearer synthetic-text-key" },
  ]);
});

test("creation listing uses the selected, saved or configured reasoning effort", async () => {
  const server = await readFile(serverPath, "utf8");
  const localHandler = server.match(/async function handleCreationListingsGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handlePortraitSetsGet/)?.[0] || "";
  assert.doesNotMatch(server, /const DEFAULT_CREATION_LISTING_REASONING_EFFORT = "medium";/);
  assert.match(localHandler, /payload\?\.reasoningEffort \|\| set\.reasoningEffort \|\| config\.defaults\?\.reasoningEffort \|\| DEFAULT_REASONING_EFFORT/);
});

test("server saves creation assets into a dated creation folder and hides them from gallery", async () => {
  const server = await readFile(serverPath, "utf8");
  const galleryStore = await readFile(galleryStorePath, "utf8");
  const creationStore = await readFile(creationStorePath, "utf8");
  assert.match(server, /buildCreationRelativeDir/);
  assert.match(creationStore, /\$\{dateFolder\}-creation/);
  assert.match(server, /relativeDir:\s*creationRelativeDir/);
  assert.match(server, /assetKind:\s*"creation-image"/);
  assert.match(server, /galleryVisible:\s*false/);
  assert.match(galleryStore, /creationSetId/);
  assert.match(galleryStore, /creationItemId/);
  assert.match(galleryStore, /targetLanguage/);
});

test("daily output opener prepares separated mode folders", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /`\$\{todayDateFolder\}-prompt`/);
  assert.match(server, /`\$\{todayDateFolder\}-style-transfer`/);
  assert.match(server, /`\$\{todayDateFolder\}-reference-analysis`/);
  assert.match(server, /`\$\{todayDateFolder\}-image-decomposition`/);
  assert.match(server, /`\$\{todayDateFolder\}-ppt`/);
  assert.match(server, /`\$\{todayDateFolder\}-creation`/);
  assert.match(server, /`\$\{todayDateFolder\}-article`/);
});

test("server opens a selected creation set folder by manifest id", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /async function handleCreationSetFolderOpen/);
  assert.match(server, /url\.pathname === "\/api\/creation\/sets\/open-folder"/);
  assert.match(server, /creationSetStore\.readManifest\(setId\)/);
  assert.match(server, /set\.relativeDir/);
  assert.match(server, /resolveSafeOutputSubdirectory\(set\.relativeDir\)/);
  assert.match(server, /openDirectory\(targetDir\)/);
});

test("server returns safe full image paths for a selected creation set", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /function resolveSafeOutputPath\(relativePathValue\) \{/);
  assert.match(server, /async function handleCreationSetPathsGet/);
  assert.match(server, /url\.pathname === "\/api\/creation\/sets\/paths"/);
  assert.match(server, /creationSetStore\.readManifest\(setId\)/);
  assert.match(server, /resolveSafeOutputPath\(item\.relativePath\)/);
  assert.match(server, /absolutePath/);
  assert.match(server, /relativePath/);
});

test("local server has an isolated mock image path for creation regression tests", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /process\.env\.IMAGE_STUDIO_OUTPUT_DIR/);
  assert.match(server, /process\.env\.IMAGE_STUDIO_LOCAL_DATA_DIR/);
  assert.match(server, /process\.env\.IMAGE_STUDIO_MOCK_IMAGE_GENERATION === "1"/);
  assert.match(server, /process\.env\.IMAGE_STUDIO_ENABLE_TEST_MOCKS === "1"/);
  assert.match(server, /async function requestStudioImageGeneration/);
  assert.match(server, /decodeAndValidateGeneratedImage\(event\.base64, "上游生成结果"\)/);
  assert.match(server, /decodeAndValidateGeneratedImage\(finalBase64/);
  assert.match(server, /\.filter\(\(item\) => !isInvalidGeneratedImageMetadata\(item\)\)/);
  assert.doesNotMatch(server, /imageBuffer:\s*Buffer\.from\(normalizeBase64\(finalBase64\)/);
  assert.match(server, /type:\s*"final_image"/);
  assert.match(server, /finalImageBase64:\s*mockImageBase64/);
});

test("creation logo batch uses each uploaded image with the shared logo reference", async () => {
  const server = await readFile(serverPath, "utf8");
  const localHandler = server.match(/async function handleCreationLogoBatchGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationRepair/)?.[0] || "";
  assert.match(server, /CREATION_LOGO_BATCH_REFERENCE_LABELS/);
  assert.match(localHandler, /formData\.getAll\("sourceImages"\)/);
  assert.match(localHandler, /readCreationLogoImage\(formData\)/);
  assert.match(localHandler, /buildCreationLogoBatchPlan/);
  assert.match(localHandler, /referenceImages:\s*\[sourceImage,\s*logoImage\]/);
  assert.match(localHandler, /referenceImageLabels:\s*CREATION_LOGO_BATCH_REFERENCE_LABELS/);
  assert.match(localHandler, /assetKind:\s*"creation-logo-batch-image"/);
});

test("local creation generation accepts references image count, marketing scenario, and industry template", async () => {
  const server = await readFile(serverPath, "utf8");
  const planHandler = server.match(/async function handleCreationPlan[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationGenerate/)?.[0] || "";
  assert.match(server, /formData\.get\("imageCount"\)/);
  assert.match(server, /formData\.get\("scenario"\)/);
  assert.match(server, /formData\.get\("industryTemplate"\)/);
  assert.match(server, /dimensionSpecs:\s*formData\.get\("dimensionSpecs"\)/);
  assert.match(server, /dimensionUnitMode:\s*formData\.get\("dimensionUnitMode"\)/);
  assert.match(server, /dimensionSpecs:\s*plan\.dimensionSpecs/);
  assert.match(server, /dimensionUnitMode:\s*plan\.dimensionUnitMode/);
  assert.match(server, /industryTemplatePath:\s*plan\.industryTemplatePath/);
  assert.match(server, /industryTemplate:\s*plan\.industryTemplate/);
  assert.match(server, /creationIndustryTemplate:\s*plan\.industryTemplate/);
  assert.match(server, /const referenceImages = await toReferenceImages/);
  assert.match(server, /referenceImageNames:\s*referenceImages\.map/);
  assert.match(server, /referenceImages,/);
  assert.match(server, /formData\.getAll\("logoImage"\)/);
  assert.match(server, /logoOptions:/);
  assert.doesNotMatch(planHandler, /logoImage|logoOptions/);
  assert.doesNotMatch(server, /handleCreationGenerate[\s\S]*referenceImages:\s*\[\]/);
});

test("local creation generation labels uploaded reference image order", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /buildCreationItemReferenceImages/);
  assert.match(server, /buildCreationGenerationReferenceImageLabels/);
  assert.match(server, /const itemReferenceImages = buildCreationItemReferenceImages\(item,\s*referenceImages,\s*referenceImageRoles\);[\s\S]*referenceImageLabels:\s*buildCreationGenerationReferenceImageLabels\(\s*itemReferenceImages,\s*referenceImageRoles,\s*item,/);
  assert.match(server, /skuGenerationRule:\s*formData\.get\("skuGenerationRule"\)/);
});

test("creation uploads retain the original reference index through compression and scheduling", async () => {
  const server = await readFile(serverPath, "utf8");
  const toReferenceImages =
    server.match(/async function toReferenceImages\(files\) \{[\s\S]*?\r?\n}\r?\n\r?\nfunction validateLocalMaskUploadFiles/)?.[0] || "";
  const generateHandler =
    server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationLogoBatchGenerate/)?.[0] || "";
  const repairHandler =
    server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";

  assert.match(toReferenceImages, /referenceIndex:\s*index \+ 1/);
  for (const handler of [generateHandler, repairHandler]) {
    assert.match(handler, /buildCreationItemReferenceImages\([^,]+,\s*referenceImages,\s*referenceImageRoles\)/);
    assert.match(handler, /buildCreationGenerationReferenceImageLabels\(\s*itemReferenceImages,\s*referenceImageRoles,/);
  }
});

test("local creation generation has no removed style-reference request path", async () => {
  const server = await readFile(serverPath, "utf8");
  // handleCreationLogoBatchGenerate sits between the two handlers and legitimately keeps its own
  // logo plumbing, so this slice must stop at it rather than run through to handleCreationRepair.
  const generateHandler = server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationLogoBatchGenerate/)?.[0] || "";
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";
  assert.doesNotMatch(server, /MAX_CREATION_STYLE_REFERENCE_IMAGES|styleReferenceImages|appendCreationStyleReferences/);
  assert.doesNotMatch(server, /appendCreationItemLogoReference|appendCreationLogoReference/);
  assert.doesNotMatch(generateHandler, /logoImage|logoOptions/);
  assert.doesNotMatch(repairHandler, /logoImage|logoOptions/);
  assert.match(generateHandler, /buildCreationItemGenerationPrompt\(item\.prompt,\s*itemGenerationParameters,\s*item,\s*\{\s*hasReferenceImages: itemReferenceImages\.length > 0,/);
  assert.match(repairHandler, /buildCreationItemGenerationPrompt\(repairItem\.prompt,\s*itemGenerationParameters,\s*repairItem,\s*\{\s*hasReferenceImages: itemReferenceImages\.length > 0,/);
});

test("local creation generation passes SKU subjects through planning", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /formData\.get\("visualLanguage"\)/);
  assert.match(server, /formData\.get\("skuSubjects"\)/);
  assert.match(server, /formData\.get\("skuBundleCount"\)/);
  assert.match(server, /skuSubjects:\s*plan\.skuSubjects/);
  assert.match(server, /skuBundleCount:\s*plan\.skuBundleCount/);
  assert.match(server, /visualLanguage:\s*plan\.visualLanguage/);
  assert.match(server, /visualLanguageLabel:\s*plan\.visualLanguageLabel/);
});

test("creation infographic rebuild option is passed through local planning, generation, repair, and manifests", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /handleCreationPlan[\s\S]*buildCreationPlan\(\{[\s\S]*skuGenerationEnabled:\s*formData\.get\("skuGenerationEnabled"\),[\s\S]*infographicRebuildEnabled:\s*formData\.get\("infographicRebuildEnabled"\)/);
  assert.match(server, /handleCreationGenerate[\s\S]*buildCreationSubmittedPlan\(\{[\s\S]*skuGenerationEnabled:\s*formData\.get\("skuGenerationEnabled"\),[\s\S]*infographicRebuildEnabled:\s*formData\.get\("infographicRebuildEnabled"\)/);
  assert.match(server, /skuGenerationEnabled:\s*plan\.skuGenerationEnabled/);
  assert.match(server, /infographicRebuildEnabled:\s*plan\.infographicRebuildEnabled/);
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";
  assert.match(repairHandler, /repairPlan = applyCreationPlanEvidenceRequirements\(buildCreationRepairPlan\(existingSet\)\)/);
  assert.doesNotMatch(repairHandler, /skuGenerationEnabled:\s*formData\.get|infographicRebuildEnabled:\s*formData\.get/);
});

test("creation record deletion exposes one validated batch endpoint", async () => {
  const server = await readFile(serverPath, "utf8");
  const store = await readFile(creationStorePath, "utf8");
  assert.match(server, /async function handleCreationSetsDelete\(request, response\)/);
  assert.match(server, /normalizeCreationRecordDeleteSetIds\(payload\.setIds\)/);
  assert.match(server, /creationSetStore\.deleteManifests\(setIds\)/);
  assert.match(server, /request\.method === "POST" && url\.pathname === "\/api\/creation\/sets\/delete"/);
  assert.match(store, /async function deleteManifests\(setIds/);
  assert.match(store, /enqueueManifestSave\(setId/);
  assert.match(store, /skippedUnsafePaths/);
});

test("creation saved filenames prefer SKU filename tokens over display titles", async () => {
  const server = await readFile(serverPath, "utf8");
  const conditionalTokenPattern = /const filenameTokenSource =\s*item\.role === "sku"\s*\? item\.filenameToken \|\| item\.title\s*: item\.title \|\| item\.filenameToken;[\s\S]*const filenameToken = sanitizeCreationFilenameToken\(filenameTokenSource \|\| item\.role \|\| item\.itemId,\s*"creation"\);/;
  assert.match(server, conditionalTokenPattern);
  assert.doesNotMatch(server, /sanitizeCreationFilenameToken\(item\.title \|\| item\.filenameToken/);
});

test("local creation reference uploads use the dedicated twelve-image limit", async () => {
  const server = await readFile(serverPath, "utf8");
  const analyzeHandler = server.match(/async function handleCreationReferenceAnalyze[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationPlan/)?.[0] || "";
  const generateHandler = server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationRepair/)?.[0] || "";
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";
  assert.match(server, /MAX_CREATION_REFERENCE_IMAGES/);
  assert.match(analyzeHandler, /referenceImages\.length > MAX_CREATION_REFERENCE_IMAGES/);
  assert.match(generateHandler, /referenceImages\.length > MAX_CREATION_REFERENCE_IMAGES/);
  assert.match(repairHandler, /referenceImages\.length > MAX_CREATION_REFERENCE_IMAGES/);
  assert.match(server, /sourceImages\.length > MAX_REFERENCE_IMAGES/);
});

test("local creation batch generation runs items with the configured parallel limit", async () => {
  const server = await readFile(serverPath, "utf8");
  const generateHandler = server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationRepair/)?.[0] || "";
  const logoBatchHandler = server.match(/async function handleCreationLogoBatchGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationRepair/)?.[0] || "";
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";
  assert.match(server, /runWithConcurrency/);
  // The fan-out limit now comes from the configurable generation concurrency,
  // whose default equals the creation limit these handlers used to hard-code.
  [generateHandler, logoBatchHandler, repairHandler].forEach((handler) => {
    assert.match(handler, /const generationConcurrency = resolveGenerationConcurrencyForLimit\(formData, config\);/);
    assert.match(handler, /maxParallelTasks: generationConcurrency/);
  });
  assert.match(generateHandler, /const generatableItems = plan\.items\.filter\(\(item\) => !item\.evidenceBlocked\)/);
  assert.match(generateHandler, /await runWithConcurrency\(\s*generatableItems,\s*generationConcurrency,/);
  assert.match(logoBatchHandler, /await runWithConcurrency\(\s*plan\.items,\s*generationConcurrency,/);
  assert.match(repairHandler, /await runWithConcurrency\(\s*repairItems,\s*generationConcurrency,/);
});

test("creation generation avoids same-pass retries, filters automatic repairs, and gates upstream launches", async () => {
  const server = await readFile(serverPath, "utf8");
  const generateHandler = server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationLogoBatchGenerate/)?.[0] || "";
  const logoBatchHandler = server.match(/async function handleCreationLogoBatchGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handlePortraitRepair/)?.[0] || "";
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";

  assert.ok(generateHandler, "handleCreationGenerate slice must not be empty");
  assert.ok(logoBatchHandler, "handleCreationLogoBatchGenerate slice must not be empty");
  assert.ok(repairHandler, "handleCreationRepair slice must not be empty");
  assert.equal([...server.matchAll(/generationLaunchGates\.acquireScope\(/g)].length, 6);
  assert.equal([...server.matchAll(/generationLaunchGates\.releaseScope\(generationLaunchScope\);/g)].length, 6);

  for (const handler of [generateHandler, logoBatchHandler, repairHandler]) {
    assert.match(handler, /const retryLedger = createInRunRetryLedger\(\{ maxRetries: 0 \}\);/);
    assert.match(
      handler,
      /const generationLaunchScope = generationLaunchGates\.acquireScope\(\s*clientSessionId,\s*generationRequestScope,\s*generationStartDelayMs,\s*\);/,
    );
    assert.match(handler, /async \(item, index, controls\) => \{/);
    assert.match(handler, /retryLedger\.getTaskId\(/);
    assert.match(
      handler,
      /await waitForResponseGenerationLaunchTurn\(\s*clientSessionId,\s*generationRequestScope,\s*response,\s*generationStartDelayMs,\s*controls,\s*\);[\s\S]*?await requestCreationStudioImageGeneration\(response, \{/,
    );
  }

  assert.match(generateHandler, /generationAttemptCount: 0,/);
  assert.match(generateHandler, /const generationAttemptCount = reserveCreationGenerationAttempt\(items, item\.itemId\);/);
  assert.match(logoBatchHandler, /generationAttemptCount: 0,/);
  assert.match(logoBatchHandler, /const generationAttemptCount = reserveCreationGenerationAttempt\(items, item\.itemId\);/);
  assert.match(repairHandler, /const automaticRepair = isAutomaticCreationRepair\(formData\);/);
  assert.match(
    repairHandler,
    /if \(automaticRepair\) \{\s*repairItems = repairItems\.filter\(\(item\) =>\s*canStartCreationGenerationAttempt\(items, item\.itemId, \{ autoRepair: true \}\),\s*\);\s*\}/,
  );
  assert.match(
    repairHandler,
    /if \(!canStartCreationGenerationAttempt\(items, item\.itemId, \{ autoRepair: automaticRepair \}\)\) \{\s*throw new Error\("该套图项已达到自动生成次数上限。"\);\s*\}/,
  );
  assert.match(repairHandler, /const generationAttemptCount = reserveCreationGenerationAttempt\(items, item\.itemId\);/);
  assert.match(generateHandler, /onResponseId:\s*\(\) =>\s*persistCreationOriginalResponsePending\(/);
  assert.match(logoBatchHandler, /onResponseId:\s*\(\) =>\s*persistCreationOriginalResponsePending\(/);
  assert.match(repairHandler, /onResponseId:\s*\(\) =>\s*persistCreationOriginalResponsePending\(/);
  assert.match(server, /function getCreationOriginalResponsePendingPatch\(\)/);
  assert.match(server, /originalResponseAutoRetryBlocked: true/);
  assert.match(generateHandler, /\.\.\.clearCreationOriginalResponseRecoveryPatch\(\)/);
  assert.match(logoBatchHandler, /\.\.\.clearCreationOriginalResponseRecoveryPatch\(\)/);
  assert.match(repairHandler, /\.\.\.clearCreationOriginalResponseRecoveryPatch\(\)/);
});

test("a legacy in-run requeue reports as pending rather than failed", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /function buildSetItemFailureEvent\(\{ message, requeueAttempt, retryLedger \}\) \{/);
  assert.match(server, /return \{ eventName: "item_failed", extra: \{\} \};/);
  assert.match(server, /eventName: "item_requeued",/);
  assert.match(server, /notice: getRequeueNotice\(\{ message, attempt: requeueAttempt, maxRetries \}\),/);
});

test("local creation generation recovers known Responses tasks after its stream deadline without lowering concurrency", async () => {
  const server = await readFile(serverPath, "utf8");
  const studioConstants = await readFile(studioConstantsPath, "utf8");
  const generateHandler = server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationLogoBatchGenerate/)?.[0] || "";
  const logoBatchHandler = server.match(/async function handleCreationLogoBatchGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handlePortraitRepair/)?.[0] || "";
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";
  // The effective deadline now comes from lib/upstream-stream-fetch.mjs so the socket
  // body timeout derives from the same value; assert the wiring, not the old IIFE shape.
  assert.match(server, /const CREATION_UPSTREAM_TIMEOUT_MS = resolveCreationUpstreamTimeoutMs\(\);/);
  // The stream deadline and original-task recovery window are intentionally
  // independent: a timed-out stream gets two minutes of GET-only recovery.
  assert.match(server, /const CREATION_ORIGINAL_RESPONSE_RECOVERY_TIMEOUT_MS = 120_000;/);
  assert.match(server, /const CREATION_ORIGINAL_RESPONSE_RECOVERY_POLL_DELAY_MS = 5_000;/);
  assert.match(
    server,
    /const CREATION_ORIGINAL_RESPONSE_RECOVERY_MAX_POLLS = Math\.max\(\s*1,\s*Math\.ceil\(CREATION_ORIGINAL_RESPONSE_RECOVERY_TIMEOUT_MS \/ CREATION_ORIGINAL_RESPONSE_RECOVERY_POLL_DELAY_MS\),\s*\);/,
  );
  assert.doesNotMatch(server, /Math\.ceil\(CREATION_UPSTREAM_TIMEOUT_MS \/ CREATION_ORIGINAL_RESPONSE_RECOVERY_POLL_DELAY_MS\)/);
  assert.match(server, /resolveCreationUpstreamTimeoutMs[^}]*\} from "\.\/lib\/upstream-stream-fetch\.mjs";/);
  assert.match(server, /function createCreationRequestLifecycle\(response\) \{/);
  assert.match(server, /const streamController = new AbortController\(\);/);
  assert.match(server, /const recoveryController = new AbortController\(\);/);
  assert.match(server, /套图流等待已到期限/);
  assert.match(server, /正在回查原任务/);
  assert.match(server, /abortStream\(deadlineMessage, "CREATION_STREAM_DEADLINE"\);/);
  assert.match(server, /套图客户端连接已断开，已取消上游请求/);
  assert.match(server, /abortStream\(message, "CREATION_CLIENT_CLOSED"\);/);
  assert.match(server, /abortRecovery\(message, "CREATION_CLIENT_CLOSED"\);/);
  assert.match(server, /!response\.writableEnded && !response\.writableFinished/);
  assert.match(server, /statusHeartbeatMs: CREATION_STATUS_HEARTBEAT_MS/);
  assert.match(server, /streamSignal: streamController\.signal,/);
  assert.match(server, /recoverySignal: recoveryController\.signal,/);
  assert.match(server, /isStreamDeadlineAbort\(error\) \{\s*return error\?\.name === "AbortError" && getAbortCode\(error\) === "CREATION_STREAM_DEADLINE";/);
  assert.match(server, /async function requestCreationStudioImageGeneration\(response, options\)/);
  assert.match(server, /requestCreationStudioImageGeneration\(response, \{/);
  assert.match(server, /signal: lifecycle\.streamSignal,/);
  assert.doesNotMatch(server, /signal: lifecycle\.signal,/);
  assert.match(
    server,
    /responseRecoveryMaxPolls:\s*options\.responseRecoveryMaxPolls \?\? CREATION_ORIGINAL_RESPONSE_RECOVERY_MAX_POLLS,/,
  );
  assert.match(
    server,
    /responseRecoveryPollDelayMs:\s*options\.responseRecoveryPollDelayMs \?\? CREATION_ORIGINAL_RESPONSE_RECOVERY_POLL_DELAY_MS,/,
  );
  assert.match(server, /originalResponseRecoverySignal: lifecycle\.recoverySignal,/);
  assert.match(server, /originalResponseRecoveryTimeoutMs: CREATION_ORIGINAL_RESPONSE_RECOVERY_TIMEOUT_MS,/);
  assert.match(server, /recoverOriginalOnAbort: lifecycle\.isStreamDeadlineAbort,/);
  assert.match(server, /allowUnknownResultRetry: false,/);
  // A worker attaches its close listener only after winning a session slot, so an
  // already-closed response must abort immediately instead of waiting for a close
  // event that has already fired.
  assert.match(server, /if \(!isResponseWritable\(response\)\) \{\s*abortForClientClose\(\);/);
  // Only abort-shaped errors may be relabelled with the lifecycle reason.
  assert.match(server, /if \(!abortCode \|\| error\?\.name !== "AbortError"\) \{/);
  // Timeout recovery keeps the configured 20-way creation fan-out and its session
  // cap intact; it may hold a worker longer, but must not silently lower concurrency.
  assert.match(studioConstants, /export const MAX_CREATION_PARALLEL_TASKS = 20;/);
  assert.match(studioConstants, /export const DEFAULT_GENERATION_CONCURRENCY = 20;/);
  assert.match(server, /function getSessionTaskSlotLimit\(requestScope\) \{\s*return DEFAULT_GENERATION_CONCURRENCY;/);
  assert.match(generateHandler, /const generationConcurrency = resolveGenerationConcurrencyForLimit\(formData, config\);/);
  assert.match(generateHandler, /await runWithConcurrency\(generatableItems, generationConcurrency,/);
  assert.match(generateHandler, /maxParallelTasks: generationConcurrency/);
});

test("local generation requests wait for a session slot instead of failing at the parallel cap", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /const SESSION_TASK_SLOT_RETRY_DELAY_MS = \d+;/);
  assert.match(server, /createSessionTaskSlotLimiter\(/);
  assert.match(server, /async function waitForSessionTaskSlot\(sessionId, taskId, requestScope, options = \{\}\) \{/);
  assert.match(server, /async function waitForResponseSessionTaskSlot\(sessionId, taskId, requestScope, response, options = \{\}\) \{/);
  assert.match(server, /isActive: \(\) => isResponseWritable\(response\)/);
  // Serial paths still claim a slot without a ceiling override; the bounded
  // fan-outs pass the configured concurrency so a widened run gets slots.
  assert.match(server, /await waitForResponseSessionTaskSlot\(clientSessionId, taskId, generationRequestScope, response, \{\s*maxParallelTasks: generationConcurrency,\s*\}\);/);
  assert.match(server, /await waitForResponseSessionTaskSlot\(clientSessionId, taskId, generationRequestScope, response, \{ maxParallelTasks: generationConcurrency, controls \}\);/);
  assert.doesNotMatch(server, /if \(!claimSessionTaskSlot\(clientSessionId, taskId, generationRequestScope\)\) \{\s*throw new Error/);
});

test("local creation generation accepts reference role metadata", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /normalizeCreationReferenceRoles/);
  assert.match(server, /formData\.get\("referenceImageRoles"\)/);
  assert.match(server, /referenceImageRoles:\s*plan\.referenceImageRoles/);
  assert.match(server, /referenceImageRoles,/);
  assert.match(server, /metadata:\s*\{[\s\S]*referenceImageRoles,/);
});

test("local creation reference analysis has an independent route and does not write prompt history", async () => {
  const server = await readFile(serverPath, "utf8");
  const handler = server.match(/function prepareCreationReferenceAnalysis[\s\S]*?\r?\nconst marketingPlanRequests/)?.[0] || "";
  assert.match(server, /CREATION_REFERENCE_ANALYSIS_MODE/);
  assert.match(server, /async function handleCreationReferenceAnalyze/);
  assert.match(server, /url\.pathname === "\/api\/creation\/reference\/analyze"/);
  assert.match(handler, /await analyzeCreationReferences\(/);
  assert.match(handler, /requestPromptAgentAnalysis/);
  assert.match(handler, /input\.platformLabel/);
  assert.match(handler, /normalizeCreationPlatform/);
  assert.match(handler, /contextPrompt:/);
  assert.match(handler, /normalizeCreationReferenceAnalysis/);
  assert.doesNotMatch(handler, /promptAgentStore\.append/);
});

test("generic prompt agent routes do not inject Creation Mode context", async () => {
  const server = await readFile(serverPath, "utf8");
  const localHandler = server.match(/async function handlePromptAgentAnalyze[\s\S]*?\r?\n}\r?\n\r?\nfunction buildSavedItem/)?.[0] || "";
  assert.doesNotMatch(localHandler, /套图分析上下文|平台选择：|商品类目：|主图、详情页信息|SKU 对比|移动端缩略图/);
});

test("local creation reference analysis preserves the selected effort and configured default", async () => {
  const server = await readFile(serverPath, "utf8");
  const localHandler = server.match(/function prepareCreationReferenceAnalysis[\s\S]*?\r?\nconst marketingPlanRequests/)?.[0] || "";
  assert.doesNotMatch(server, /const CREATION_REFERENCE_ANALYSIS_REASONING_EFFORT = "low";/);
  assert.match(localHandler, /reasoningFallback = DEFAULT_REASONING_EFFORT/);
  assert.match(localHandler, /normalizeReasoningEffort\(input\.reasoningEffort \|\| reasoningFallback\)/);
  assert.match(localHandler, /prepareCreationReferenceAnalysis\(Object\.fromEntries\(formData\), config\.defaults\?\.reasoningEffort\)/);
  assert.match(localHandler, /reasoningEffort: analysisInput\.reasoningEffort/);
});

test("local creation generation accepts selected creation roles", async () => {
  const server = await readFile(serverPath, "utf8");
  assert.match(server, /formData\.get\("selectedRoles"\)/);
  assert.match(server, /selectedRoles:\s*formData\.get\("selectedRoles"\)/);
});

test("local creation plan preview exposes an independent route and shared overrides", async () => {
  const server = await readFile(serverPath, "utf8");
  const previewHandler = server.match(/async function handleCreationPlan[\s\S]*?\r?\n}\r?\n\r?\nasync function handle(?:PortraitGenerate|CreationGenerate)/)?.[0] || "";
  const generateHandler = server.match(/async function handleCreationGenerate[\s\S]*?\r?\n}\r?\n\r?\nasync function handleCreationRepair/)?.[0] || "";
  assert.match(server, /applyCreationPlanOverrides/);
  assert.match(server, /async function handleCreationPlan/);
  assert.match(server, /url\.pathname === "\/api\/creation\/plan"/);
  assert.match(server, /dimensionSpecs:\s*plan\.dimensionSpecs/);
  assert.match(server, /dimensionUnitMode:\s*plan\.dimensionUnitMode/);
  assert.match(previewHandler, /buildCreationPlan/);
  assert.match(previewHandler, /dimensionSpecs:\s*formData\.get\("dimensionSpecs"\)/);
  assert.match(previewHandler, /dimensionUnitMode:\s*formData\.get\("dimensionUnitMode"\)/);
  assert.match(previewHandler, /formData\.get\("planOverrides"\)/);
  assert.match(previewHandler, /sendJson\(response,\s*200,\s*\{\s*ok:\s*true,\s*plan/);
  assert.match(previewHandler, /const aiMarketingEnabled = isCreationAiMarketingEnabled\(formData\.get\("aiMarketingEnabled"\)\)/);
  assert.match(previewHandler, /if \(aiMarketingEnabled && Number\(formData\.get\("imageCount"\)\) > 0\)/);
  assert.match(previewHandler, /requestSharedCreationMarketingPlan\(/);
  assert.match(generateHandler, /dimensionSpecs:\s*formData\.get\("dimensionSpecs"\)/);
  assert.match(generateHandler, /dimensionUnitMode:\s*formData\.get\("dimensionUnitMode"\)/);
  assert.match(generateHandler, /formData\.get\("planOverrides"\)/);
  assert.match(generateHandler, /buildCreationSubmittedPlan/);
});

test("creation repair route regenerates selected set items", async () => {
  const server = await readFile(serverPath, "utf8");
  const repair = await readFile(new URL("../lib/creation-repair.mjs", import.meta.url), "utf8");
  const repairHandler = server.match(/async function handleCreationRepair[\s\S]*?\r?\n}\r?\n\r?\nasync function handleGenerate/)?.[0] || "";
  assert.match(server, /selectCreationRepairItems/);
  assert.match(server, /async function handleCreationRepair/);
  assert.match(server, /url\.pathname === "\/api\/creation\/repair"/);
  assert.match(server, /creationSetStore\.readManifest\(setId\)/);
  assert.match(server, /formData\.get\("itemId"\)/);
  assert.match(server, /formData\.get\("scope"\)/);
  assert.match(server, /formData\.get\("promptOverride"\)/);
  assert.match(server, /formData\.get\("marketingCopyOverride"\)/);
  assert.match(server, /hydrateCreationRepairSkuSubjects/);
  assert.match(server, /(const|let) repairItems = hydrateCreationRepairSkuSubjects\(\s*selectCreationRepairItems/);
  assert.match(repair, /dimensionSpecs:\s*creationSet\.dimensionSpecs/);
  assert.match(repair, /industryTemplatePath:\s*creationSet\.industryTemplatePath/);
  assert.match(server, /applyCreationRepairOverrides/);
  assert.match(server, /const filename = buildCreationImageFilename\(\{\s*item:\s*repairItem,/);
  assert.match(server, /prompt:\s*repairItem\.prompt/);
  assert.match(server, /buildCreationItemReferenceImages\(repairItem,\s*referenceImages,\s*referenceImageRoles\)/);
});
