import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { File } from "node:buffer";
import { setTimeout as delay } from "node:timers/promises";

import { CREATION_VISUAL_LANGUAGE_OPTIONS } from "../lib/creation-planner.mjs";
import { validateCreationListingDraft } from "../lib/creation-listing-draft.mjs";
import { buildCreationInfographicRebuildPrompt } from "../lib/creation-generation-parameters.mjs";
import { FINAL_IMAGE_CHUNK_SIZE, recordFinalImageChunk } from "../lib/generation-stream-protocol.mjs";
import { gloveAnalysisInput } from "./fixtures/creation-glove-insights.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// The style sentence is owned by the selected visual-language option, so the test follows the
// option instead of pinning a copy of the wording.
const LIFESTYLE_EDITORIAL_STYLE = CREATION_VISUAL_LANGUAGE_OPTIONS.find(
  (option) => option.value === "lifestyle-editorial",
).promptInstruction;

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
  if (!server || server.exitCode !== null || server.signalCode) {
    return;
  }

  server.kill("SIGTERM");
  await Promise.race([
    once(server, "exit"),
    delay(1500).then(() => {
      if (server.exitCode === null && !server.signalCode) {
        server.kill("SIGKILL");
      }
    }),
  ]);
}

async function stopHttpServer(server) {
  if (!server?.listening) {
    return;
  }
  await new Promise((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
  });
}

function collectDiagnostics(server) {
  const diagnostics = {
    stdout: "",
    stderr: "",
  };
  server.stdout?.setEncoding("utf8");
  server.stderr?.setEncoding("utf8");
  server.stdout?.on("data", (chunk) => {
    diagnostics.stdout += chunk;
  });
  server.stderr?.on("data", (chunk) => {
    diagnostics.stderr += chunk;
  });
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
      const response = await fetch(`${baseUrl}/api/creation/sets`);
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

function parseSseEvents(text) {
  return text
    .split(/\r?\n\r?\n/)
    .map((chunk) => {
      const eventName = chunk.match(/^event:\s*(.+)$/m)?.[1] || "";
      const data = [...chunk.matchAll(/^data:\s?(.*)$/gm)].map((match) => match[1]).join("\n");
      return eventName && data ? { eventName, payload: JSON.parse(data) } : null;
    })
    .filter(Boolean);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function makeReferenceFile(filename = "front.png") {
  return new File(["front-reference"], filename, { type: "image/png" });
}

function makeCreationForm(overrides = {}) {
  const formData = new FormData();
  formData.set("productName", "Regression Serum");
  formData.set("productDescription", "Lightweight serum for reusable creation workflow regression");
  formData.set("sellingPoints", "hydrating\ntravel friendly\nsmooth texture");
  formData.set("targetLanguage", "en");
  formData.set("imageCount", "4");
  formData.set("scenario", "detail-page");
  formData.set("visualLanguage", "lifestyle-editorial");
  formData.set("industryTemplate", "beauty");
  formData.set("selectedRoles", JSON.stringify(["hero", "benefit", "accessory-gift", "after-sales"]));
  formData.set(
    "referenceImageRoles",
    JSON.stringify([{ filename: "front.png", role: "product", note: "manual historical binding" }]),
  );

  if (overrides.includeReferenceImage !== false) {
    formData.append("referenceImages", makeReferenceFile(), "front.png");
  }

  formData.set("ratio", "1:1");
  formData.set("size", "1024x1024");
  formData.set("format", "png");
  formData.set("reasoningEffort", "low");
  formData.set("baseUrl", "http://127.0.0.1:9/v1");
  formData.set("apiKey", "test-key");
  formData.set("responsesModel", "gpt-5.4");
  formData.set("clientSessionId", "creation-e2e-session");

  for (const [key, value] of Object.entries(overrides.fields || {})) {
    formData.set(key, value);
  }

  return formData;
}

function makeInfographicRebuildForm({ effectivePlan = null, includeReferenceImages = true, fields = {} } = {}) {
  const formData = new FormData();
  const referenceImageRoles = [
    { index: 1, filename: "product.png", role: "product", note: "OTHER_PRODUCT_NOTE_SENTINEL" },
    { index: 2, filename: "target-infographic.png", role: "dimensions", note: "OTHER_SOURCE_NOTE_SENTINEL" },
    { index: 3, filename: "other-infographic.png", role: "package", note: "OTHER_INFOGRAPHIC_NOTE_SENTINEL" },
  ];
  formData.set("productName", "OTHER_PRODUCT_SENTINEL");
  formData.set("productDescription", "OTHER_DESCRIPTION_SENTINEL");
  formData.set("targetLanguage", "en");
  formData.set("platform", "universal");
  formData.set("imageCount", "0");
  formData.set("skuGenerationEnabled", "false");
  formData.set("infographicRebuildEnabled", "true");
  formData.set("referenceImageRoles", JSON.stringify(referenceImageRoles));
  formData.set("ratio", "4:5");
  formData.set("resolutionTier", "1.5K");
  formData.set("size", "1536x1920");
  formData.set("format", "png");
  formData.set("reasoningEffort", "high");
  formData.set("baseUrl", "http://127.0.0.1:9/v1");
  formData.set("apiKey", "test-key");
  formData.set("responsesModel", "gpt-5.4");
  formData.set("clientSessionId", "creation-infographic-e2e-session");
  formData.set("logoOptions", JSON.stringify({
    enabled: true,
    filename: "brand-mark.png",
    placement: "bottom-right",
    background: "transparent",
  }));
  if (effectivePlan) formData.set("effectivePlan", JSON.stringify(effectivePlan));
  if (includeReferenceImages) {
    formData.append("referenceImages", new File(["product-bytes"], "product.png", { type: "image/png" }));
    formData.append("referenceImages", new File(["target-bytes"], "target-infographic.png", { type: "image/png" }));
    formData.append("referenceImages", new File(["other-bytes"], "other-infographic.png", { type: "image/png" }));
    formData.append("logoImage", new File(["logo-bytes"], "brand-mark.png", { type: "image/png" }));
  }
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

function makeLogoBatchForm(overrides = {}) {
  const formData = new FormData();
  formData.set("title", "Logo batch invalid settings");
  formData.set("ratio", "1:1");
  formData.set("size", "1024x1280");
  formData.set("format", "png");
  formData.set("reasoningEffort", "low");
  formData.set("baseUrl", "http://127.0.0.1:9/v1");
  formData.set("apiKey", "test-key");
  formData.set("responsesModel", "gpt-5.4");
  formData.set("clientSessionId", "creation-logo-batch-e2e-session");
  formData.append("sourceImages", new File(["front-reference"], "front.png", { type: "image/png" }));
  formData.append("logoImage", new File(["logo-reference"], "brand-mark.png", { type: "image/png" }));

  for (const [key, value] of Object.entries(overrides.fields || {})) {
    formData.set(key, value);
  }

  return formData;
}

async function postForm(baseUrl, pathname, formData) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    body: formData,
  });
  const text = await response.text();
  return {
    response,
    text,
    events: parseSseEvents(text),
  };
}

async function postJson(baseUrl, pathname, payload) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return {
    response,
    body: await response.json(),
  };
}

async function findCreationManifestPath(outputDir, setId) {
  const manifestsDir = join(outputDir, "json", "creation-sets");
  const entries = await readdir(manifestsDir, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }

    const candidatePath = join(manifestsDir, entry.name);
    const candidate = JSON.parse(await readFile(candidatePath, "utf8"));
    if (candidate.setId === setId) {
      return candidatePath;
    }
  }

  throw new Error(`Missing creation manifest for ${setId}`);
}

function getCompleteSet(events) {
  const complete = events.find((event) => event.eventName === "complete");
  assert.ok(complete, "expected complete SSE event");
  assert.ok(complete.payload.set, "complete event should include the set manifest");
  return complete.payload.set;
}

function summarizeCreationEvents(events = []) {
  return events
    .map((event) => ({
      eventName: event.eventName,
      itemId: event.payload.itemId || event.payload.item?.itemId || "",
      message: event.payload.message || event.payload.item?.error || "",
      setStatus: event.payload.set?.status || "",
      itemStatus: event.payload.item?.status || "",
    }))
    .filter((entry) => entry.eventName !== "item_partial_image" && entry.eventName !== "item_final_image");
}

function assertCreationFinalImagesArriveInChunks(events = []) {
  const chunkEvents = events.filter((event) => event.eventName === "item_final_image_chunk");
  const completionEvents = events.filter((event) => event.eventName === "item_final_image");
  assert.ok(chunkEvents.length > 0, "expected chunked final image delivery");

  for (const event of chunkEvents) {
    assert.ok(event.payload.setId, "chunk payload must carry setId");
    assert.ok(event.payload.itemId, "chunk payload must carry itemId");
    assert.ok(Number.isInteger(event.payload.index), "chunk payload must carry an integer index");
    assert.ok(Number.isInteger(event.payload.total) && event.payload.total > 0, "chunk payload must carry a total");
    assert.ok(event.payload.chunk.length <= FINAL_IMAGE_CHUNK_SIZE, "chunk exceeds the protocol size cap");
    assert.equal(event.payload.dataUrl, undefined, "chunk payload must not inline a full data URL");
  }

  for (const event of completionEvents) {
    assert.equal(event.payload.dataUrl, undefined, "completion payload must not inline a full data URL");
  }

  // Feeding the wire payloads through the shared assembler must yield a decodable
  // PNG for every item that reported completion.
  const assembled = new Map();
  for (const event of chunkEvents) {
    recordFinalImageChunk(assembled, event.payload);
  }

  assert.ok(completionEvents.length > 0, "expected at least one item completion event");
  for (const event of completionEvents) {
    const dataUrl = assembled.get(`${event.payload.setId}::${event.payload.itemId}`)?.dataUrl;
    assert.ok(dataUrl, `item ${event.payload.itemId} did not reassemble`);
    const base64 = dataUrl.replace(/^data:[^;]+;base64,/, "");
    assert.ok(base64.length > 0, `item ${event.payload.itemId} reassembled to empty bytes`);
    assert.equal(
      Buffer.from(base64, "base64").subarray(0, 8).toString("hex"),
      "89504e470d0a1a0a",
      `item ${event.payload.itemId} did not reassemble into a PNG`,
    );
  }
}

function summarizeCreationItems(set = {}) {
  return (set.items || []).map((item) => ({
    itemId: item.itemId,
    status: item.status,
    filename: item.filename,
    relativePath: item.relativePath,
    error: item.error,
  }));
}

test("single-SKU and missing-size items never call the upstream during generation or repair", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-evidence-gate-"));
  const outputDir = join(tempRoot, "output");
  const requests = [];
  const imageBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=";
  const upstreamServer = createHttpServer(async (request, response) => {
    const parts = [];
    for await (const chunk of request) parts.push(chunk);
    const path = new URL(request.url, "http://localhost").pathname;
    const raw = Buffer.concat(parts).toString("utf8");
    requests.push({ path, body: path.endsWith("/responses") ? JSON.parse(raw) : null });
    if (path.endsWith("/files")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: "file-local-reference", object: "file" }));
    } else {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { id: "resp_local_evidence", status: "completed", output: [{ type: "image_generation_call", result: imageBase64 }] } })}\n\n`);
    }
  });
  await new Promise((resolveListen) => upstreamServer.listen(0, "127.0.0.1", resolveListen));
  const appPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: { ...process.env, PORT: String(appPort), VERCEL: "1", TMP: tempRoot, TEMP: tempRoot,
      IMAGE_STUDIO_OUTPUT_DIR: outputDir, IMAGE_STUDIO_LOCAL_DATA_DIR: join(tempRoot, "local-data") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);
  t.after(async () => {
    await stopServer(server);
    await stopHttpServer(upstreamServer);
    await rm(tempRoot, { recursive: true, force: true });
  });
  await waitForServer(baseUrl, server, diagnostics);
  const fields = {
    productName: "Heated Gloves", productDescription: "One khaki pair of gloves", sellingPoints: "",
    platform: "universal", industryTemplate: "general", skuGenerationEnabled: "false",
    selectedRoles: JSON.stringify(["hero", "size-capacity-fit", "series-showcase", "spec-table"]),
    skuSubjects: JSON.stringify([{ id: "khaki", filenames: ["front.png"], colorNames: ["khaki"], note: "One matched pair" }]),
    baseUrl: `http://127.0.0.1:${upstreamServer.address().port}/v1`,
  };
  const preview = await postForm(baseUrl, "/api/creation/plan", makeCreationForm({ fields }));
  const plan = JSON.parse(preview.text).plan;
  assert.equal(plan.items.filter((item) => item.evidenceBlocked).length, 3);
  for (const item of plan.items) {
    delete item.evidenceBlocked;
    delete item.evidenceRequirement;
  }
  const result = await postForm(baseUrl, "/api/creation/generate", makeCreationForm({ fields: { ...fields, effectivePlan: JSON.stringify(plan) } }));
  const set = getCompleteSet(result.events);
  assert.equal(set.status, "completed", JSON.stringify(summarizeCreationEvents(result.events)));
  assert.equal(set.items.filter((item) => item.status === "completed").length, 1);
  assert.equal(set.items.filter((item) => item.status === "skipped" && item.evidenceBlocked).length, 3);
  assert.equal(requests.filter((entry) => entry.path.endsWith("/responses")).length, 1);
  const requestCount = requests.length;
  const blocked = set.items.find((item) => item.role === "series-showcase");
  const repair = await postForm(baseUrl, "/api/creation/repair", makeCreationForm({ fields: { ...fields, setId: set.setId, itemId: blocked.itemId } }));
  assert.equal(repair.events.some((event) => event.eventName === "error" && /SKU/.test(event.payload.message)), true, repair.text);
  assert.equal(requests.length, requestCount, "blocked repair must not upload references or request an image");
  const onlyBlocked = structuredClone(plan);
  onlyBlocked.items = onlyBlocked.items.filter((item) => item.role !== "hero");
  const rejected = await postForm(baseUrl, "/api/creation/generate", makeCreationForm({ fields: { ...fields, effectivePlan: JSON.stringify(onlyBlocked) } }));
  assert.equal(rejected.events.some((event) => event.eventName === "error" && /拦截/.test(event.payload.message)), true);
  assert.equal(rejected.events.some((event) => event.eventName === "set_started"), false);
  assert.equal(requests.length, requestCount, "an entirely blocked plan must make zero upstream requests");
  const records = await (await fetch(`${baseUrl}/api/creation/sets`)).json();
  assert.deepEqual(records.map((record) => record.setId), [set.setId], "a rejected plan must not leave an empty asset record");

  // A selected khaki carousel anchor must not replace a separately requested black SKU.
  const variantRoles = [
    { index: 1, filename: "black.png", role: "product" },
    { index: 2, filename: "khaki.png", role: "reference-product", roleManuallyEdited: true },
  ];
  const variantSubjects = [
    { id: "black", title: "Black gloves", filenames: ["black.png"], referenceIndexes: [1], colorNames: ["black"] },
    { id: "khaki", title: "Khaki gloves", filenames: ["khaki.png"], referenceIndexes: [2], colorNames: ["khaki"] },
  ];
  const variantBytes = ["black", "khaki"].map((color) => Buffer.concat([Buffer.from(imageBase64, "base64"), Buffer.from(color)]));
  const variantFields = {
    ...fields, productDescription: "Two supplied glove variants", selectedRoles: JSON.stringify(["hero", "series-showcase"]),
    referenceImageRoles: JSON.stringify(variantRoles), skuSubjects: JSON.stringify(variantSubjects),
    skuGenerationEnabled: "true", infographicRebuildEnabled: "false",
  };
  const variantForm = (overrides = {}) => {
    const data = makeCreationForm({ includeReferenceImage: false, fields: { ...variantFields, ...overrides } });
    variantRoles.forEach((role, index) => data.append("referenceImages", new File([variantBytes[index]], role.filename, { type: "image/png" })));
    return data;
  };
  const variantPreview = await postForm(baseUrl, "/api/creation/plan", variantForm());
  assert.equal(variantPreview.response.status, 200, variantPreview.text);
  const variantPlan = JSON.parse(variantPreview.text).plan;
  const generatedVariants = await postForm(baseUrl, "/api/creation/generate", variantForm({ effectivePlan: JSON.stringify(variantPlan) }));
  const variantSet = getCompleteSet(generatedVariants.events);
  assert.equal(variantSet.items.filter((item) => item.status === "completed").length, 4, generatedVariants.text);
  const content = (body) => body.input.flatMap((entry) => entry.content || []);
  const requestText = (body) => content(body).filter((part) => part.type === "input_text").map((part) => part.text).join("\n");
  const requestImages = (body) => content(body).filter((part) => part.type === "input_image").map((part) => part.image_url);
  const imageUrls = variantBytes.map((bytes) => `data:image/png;base64,${bytes.toString("base64")}`);
  const variantRequests = requests.slice(requestCount).filter((entry) => entry.path.endsWith("/responses")).map((entry) => entry.body);
  assert.equal(variantRequests.length, 4);
  const requestForItem = (item) => {
    assert.ok(item, "the requested image task exists in the preview");
    const body = variantRequests.find((entry) => requestText(entry).includes(item.prompt));
    assert.ok(body, `the frozen prompt reaches the image request for ${item.itemId}`);
    return body;
  };
  const blackRequest = requestForItem(variantPlan.items.find((item) => item.skuSubject?.id === "black"));
  const khakiRequest = requestForItem(variantPlan.items.find((item) => item.skuSubject?.id === "khaki"));
  const heroRequest = requestForItem(variantPlan.items.find((item) => item.role === "hero"));
  const comparisonRequest = requestForItem(variantPlan.items.find((item) => item.role === "series-showcase"));
  assert.deepEqual(requestImages(blackRequest), [imageUrls[0]]);
  assert.deepEqual(requestImages(khakiRequest), [imageUrls[1]]);
  assert.deepEqual(requestImages(heroRequest), [imageUrls[1]]);
  assert.deepEqual(requestImages(comparisonRequest), [imageUrls[1], imageUrls[0]]);
  for (const body of [blackRequest, khakiRequest, heroRequest]) {
    assert.match(requestText(body), /^Use the product in attachment 1 as the visual authority/);
    assert.match(requestText(body), /Attachment 1\./);
  }
  assert.doesNotMatch(requestText(comparisonRequest), /^Use the product in attachment 1 as the visual authority/);
  const blackItem = variantSet.items.find((item) => item.skuSubject?.id === "black");
  const repairedVariant = await postForm(baseUrl, "/api/creation/repair", variantForm({ setId: variantSet.setId, itemId: blackItem.itemId }));
  assert.equal(repairedVariant.events.some((event) => event.eventName === "error"), false, repairedVariant.text);
  const repairedRequest = requests.filter((entry) => entry.path.endsWith("/responses")).at(-1).body;
  assert.match(requestText(repairedRequest), /^Use the product in attachment 1 as the visual authority/);
  assert.match(requestText(repairedRequest), /PRODUCT FIDELITY: black\.png/);
  assert.deepEqual(requestImages(repairedRequest), [imageUrls[0]]);
});

test("balanced content tasks survive preview, upstream generation, storage and repair", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-content-plan-"));
  const outputDir = join(tempRoot, "output");
  const requests = [];
  const imageBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=";
  const upstream = createHttpServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "not found" }));
      return;
    }
    const parts = [];
    for await (const chunk of request) parts.push(chunk);
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname.endsWith("/files")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: "file-content-plan", object: "file" }));
    } else {
      requests.push(JSON.parse(Buffer.concat(parts).toString("utf8")));
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { id: `resp_content_${requests.length}`, status: "completed", output: [{ type: "image_generation_call", result: imageBase64 }] } })}\n\n`);
    }
  });
  await new Promise((resolveListen) => upstream.listen(0, "127.0.0.1", resolveListen));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: { ...process.env, PORT: String(port), IMAGE_STUDIO_OUTPUT_DIR: outputDir, IMAGE_STUDIO_LOCAL_DATA_DIR: tempRoot },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => { await stopServer(server); await stopHttpServer(upstream); await rm(tempRoot, { recursive: true, force: true }); });
  await waitForServer(baseUrl, server, collectDiagnostics(server));
  const input = gloveAnalysisInput({ imageCount: 12 });
  const surfaceLocks = ["画面左侧掌面蜂窝纹理，不与手背合并", "画面右侧手背HOT字样和控制器，按键在显示窗下方", "画面左右不等于左右手，翻盖状态按原图保留"];
  input.productInsights.appearance_locks = surfaceLocks.map((text) => ({ text, reference_indexes: [1] }));
  const marketingRecommendation = "突出掌心灰色纹理，用局部特写证明外观细节";
  input.productInsights.marketing_recommendations = [{ id: "marketing-texture", text: marketingRecommendation, fact_ids: ["appearance"] }];
  const fields = {
    ...Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === "object" ? JSON.stringify(value) : String(value)])),
    selectedRoles: "[]", targetLanguage: "zh-CN", industryTemplate: "general", sellingPoints: "",
    baseUrl: `http://127.0.0.1:${upstream.address().port}/v1`,
  };
  const form = (extra = {}) => {
    const result = makeCreationForm({ includeReferenceImage: false, fields: { ...fields, ...extra } });
    result.append("referenceImages", makeReferenceFile("gloves.png"), "gloves.png");
    return result;
  };
  const preview = await postForm(baseUrl, "/api/creation/plan", form());
  assert.equal(preview.response.status, 200, preview.text);
  const plan = JSON.parse(preview.text).plan;
  assert.equal(plan.productInsights.marketingRecommendations[0].text, marketingRecommendation);
  assert.ok(plan.items.some((item) => item.prompt.includes(marketingRecommendation)));
  assert.ok(plan.items.filter((item) => item.contentAssignment?.kind === "infographic" && !item.evidenceBlocked).length >= 3);
  assert.ok(plan.items.filter((item) => /手机/.test(item.sceneAssignment?.action || "")).length <= 1);
  const generation = await postForm(baseUrl, "/api/creation/generate", form({ effectivePlan: JSON.stringify(plan) }));
  assert.deepEqual(generation.events.filter((event) => event.eventName === "error"), [], generation.text);
  assert.deepEqual(generation.events.filter((event) => event.eventName === "item_failed"), [], generation.text);
  const completed = generation.events.findLast((event) => event.eventName === "complete")?.payload.set;
  assert.ok(completed, generation.text);
  assert.equal(requests.length, plan.items.filter((item) => !item.evidenceBlocked).length);
  assert.ok(requests.some((request) => JSON.stringify(request).includes(marketingRecommendation)), "the image upstream receives the analyst recommendation");
  assert.ok(requests.every((request) => JSON.stringify(request).includes("PRODUCT FIDELITY:")), "template image requests retain reference fidelity");
  assert.ok(requests.every((request) => surfaceLocks.every((lock) => !JSON.stringify(request).includes(lock))), "template image requests ignore legacy analysis locks");
  for (const item of completed.items.filter((entry) => entry.status === "completed")) {
    if (item.contentAssignment?.kind === "scene") {
      assert.match(item.generationPrompt, /CANVAS TEXT: new text in Simplified Chinese.*short headline with one or two smaller supporting lines/i);
      assert.ok(requests.some((request) => JSON.stringify(request).includes(JSON.stringify(item.generationPrompt))));
    } else if (["multi-angle", "atmosphere"].includes(item.role)) {
      assert.match(item.generationPrompt, /CANVAS TEXT: existing product markings only/i);
      assert.doesNotMatch(item.generationPrompt, /smaller supporting lines|with factual labels/i);
    }
  }
  for (const item of completed.items) {
    const original = plan.items.find((entry) => entry.itemId === item.itemId);
    assert.deepEqual(item.contentAssignment, original.contentAssignment);
    assert.equal(item.prompt, original.prompt);
  }
  const path = await findCreationManifestPath(outputDir, completed.setId);
  const manifest = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual(manifest.productInsights.marketingRecommendations, plan.productInsights.marketingRecommendations);
  const target = manifest.items.find((item) => item.contentAssignment?.taskKey === "selling-overview");
  assert.ok(target);
  assert.ok(target.prompt.includes(marketingRecommendation));
  assert.deepEqual(target.contentAssignment, plan.items.find((item) => item.itemId === target.itemId).contentAssignment);
  target.status = "failed";
  target.error = "forced content-plan repair";
  await writeFile(path, JSON.stringify(manifest));
  const before = requests.length;
  const repaired = await postForm(baseUrl, "/api/creation/repair", form({ setId: completed.setId, itemId: target.itemId }));
  assert.deepEqual(repaired.events.filter((event) => event.eventName === "error"), [], repaired.text);
  assert.equal(requests.length, before + 1);
  assert.ok(JSON.stringify(requests.at(-1)).includes(marketingRecommendation), "repair keeps the saved analyst recommendation in its upstream prompt");
  const saved = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual(saved.productInsights.marketingRecommendations, plan.productInsights.marketingRecommendations);
  const repairedItem = saved.items.find((item) => item.itemId === target.itemId);
  assert.equal(repairedItem.status, "completed", JSON.stringify({ error: repairedItem.error, events: repaired.events.map((event) => ({ event: event.eventName, message: event.payload.message, error: event.payload.item?.error })) }));
  assert.deepEqual(repairedItem.contentAssignment, target.contentAssignment);
  assert.equal(repairedItem.prompt, target.prompt);
});

test("creation recovers a known Responses task after the stream deadline without a second POST", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-timeout-recovery-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const upstreamRequests = [];
  let openStreamResponse = null;
  const upstreamServer = createHttpServer((request, response) => {
    const pathname = new URL(request.url || "/", "http://localhost").pathname;
    upstreamRequests.push({ method: request.method, pathname });

    if (request.method === "POST" && pathname === "/v1/responses") {
      openStreamResponse = response;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write([
        "event: response.created",
        'data: {"type":"response.created","response":{"id":"resp_timeout_recovery","status":"in_progress"}}',
        "",
        "",
      ].join("\n"));
      return;
    }

    if (request.method === "GET" && pathname === "/v1/responses/resp_timeout_recovery") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        id: "resp_timeout_recovery",
        status: "completed",
        output: [{
          type: "image_generation_call",
          result: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=",
        }],
      }));
      return;
    }

    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: "not found" }));
  });
  await new Promise((resolveListen, rejectListen) => {
    upstreamServer.once("error", rejectListen);
    upstreamServer.listen(0, "127.0.0.1", resolveListen);
  });
  const upstreamAddress = upstreamServer.address();
  const appPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(appPort),
      VERCEL: "1",
      TMP: tempRoot,
      TEMP: tempRoot,
      IMAGE_STUDIO_OUTPUT_DIR: outputDir,
      IMAGE_STUDIO_LOCAL_DATA_DIR: localDataRootDir,
      IMAGE_STUDIO_CREATION_UPSTREAM_TIMEOUT_MS: "1000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);

  t.after(async () => {
    openStreamResponse?.end();
    await stopServer(server);
    await stopHttpServer(upstreamServer);
    await rm(tempRoot, { recursive: true, force: true });
  });

  await waitForServer(baseUrl, server, diagnostics);
  const result = await postForm(
    baseUrl,
    "/api/creation/generate",
    makeCreationForm({
      fields: {
        imageCount: "1",
        selectedRoles: JSON.stringify(["hero"]),
        baseUrl: `http://127.0.0.1:${upstreamAddress.port}/v1`,
      },
    }),
  );

  assert.equal(result.response.status, 200, diagnostics.stderr);
  assert.deepEqual(result.events.filter((event) => event.eventName === "item_failed"), [], result.text);
  const completedSet = getCompleteSet(result.events);
  assert.equal(completedSet.items.length, 1);
  assert.equal(completedSet.items[0].status, "completed");
  assert.ok(completedSet.items[0].relativePath);
  assert.deepEqual(
    upstreamRequests.filter(({ pathname }) => pathname !== "/").map(({ method, pathname }) => `${method} ${pathname}`),
    ["POST /v1/responses", "GET /v1/responses/resp_timeout_recovery"],
  );
  assert.equal(result.text.includes("resp_timeout_recovery"), false, "upstream response IDs must stay private");

  const manifestPath = await findCreationManifestPath(outputDir, completedSet.setId);
  const manifestText = await readFile(manifestPath, "utf8");
  assert.equal(manifestText.includes("resp_timeout_recovery"), false, "manifest must not store upstream response IDs");
});

test("creation recovers after an image completion announcement arrives before its bytes", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-completion-announcement-recovery-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const upstreamRequests = [];
  let openStreamResponse = null;
  const upstreamServer = createHttpServer((request, response) => {
    const pathname = new URL(request.url || "/", "http://localhost").pathname;
    upstreamRequests.push({ method: request.method, pathname });

    if (request.method === "POST" && pathname === "/v1/responses") {
      openStreamResponse = response;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write([
        "event: response.created",
        'data: {"type":"response.created","response":{"id":"resp_completion_before_bytes","status":"in_progress"}}',
        "",
        "",
        "event: response.image_generation_call.completed",
        'data: {"type":"response.image_generation_call.completed","output_index":0}',
        "",
        "",
      ].join("\n"));
      return;
    }

    if (request.method === "GET" && pathname === "/v1/responses/resp_completion_before_bytes") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        id: "resp_completion_before_bytes",
        status: "completed",
        output: [{
          type: "image_generation_call",
          result: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=",
        }],
      }));
      return;
    }

    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: "not found" }));
  });
  await new Promise((resolveListen, rejectListen) => {
    upstreamServer.once("error", rejectListen);
    upstreamServer.listen(0, "127.0.0.1", resolveListen);
  });
  const upstreamAddress = upstreamServer.address();
  const appPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(appPort),
      VERCEL: "1",
      TMP: tempRoot,
      TEMP: tempRoot,
      IMAGE_STUDIO_OUTPUT_DIR: outputDir,
      IMAGE_STUDIO_LOCAL_DATA_DIR: localDataRootDir,
      IMAGE_STUDIO_CREATION_UPSTREAM_TIMEOUT_MS: "1000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);

  t.after(async () => {
    openStreamResponse?.end();
    await stopServer(server);
    await stopHttpServer(upstreamServer);
    await rm(tempRoot, { recursive: true, force: true });
  });

  await waitForServer(baseUrl, server, diagnostics);
  const result = await postForm(
    baseUrl,
    "/api/creation/generate",
    makeCreationForm({
      fields: {
        imageCount: "1",
        selectedRoles: JSON.stringify(["hero"]),
        baseUrl: `http://127.0.0.1:${upstreamAddress.port}/v1`,
      },
    }),
  );

  assert.equal(result.response.status, 200, diagnostics.stderr);
  assert.deepEqual(result.events.filter((event) => event.eventName === "item_failed"), [], result.text);
  assert.ok(
    result.events.some((event) => event.eventName === "item_status" && event.payload.stage === "recovering_original"),
    result.text,
  );
  const completedSet = getCompleteSet(result.events);
  assert.equal(completedSet.items[0].status, "completed");
  assert.ok(completedSet.items[0].relativePath);
  assert.deepEqual(
    upstreamRequests.filter(({ pathname }) => pathname !== "/").map(({ method, pathname }) => `${method} ${pathname}`),
    ["POST /v1/responses", "GET /v1/responses/resp_completion_before_bytes"],
  );
  assert.equal(
    upstreamRequests.filter((request) => request.method === "POST").length,
    1,
    "a completed announcement without bytes must not trigger a duplicate generation POST",
  );
});

test("creation keeps polling an in-progress original task after the stream deadline without a second POST", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-polling-timeout-recovery-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const upstreamRequests = [];
  let openStreamResponse = null;
  let recoveryAttempt = 0;
  const upstreamServer = createHttpServer((request, response) => {
    const pathname = new URL(request.url || "/", "http://localhost").pathname;
    upstreamRequests.push({ method: request.method, pathname });

    if (request.method === "POST" && pathname === "/v1/responses") {
      openStreamResponse = response;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write([
        "event: response.created",
        'data: {"type":"response.created","response":{"id":"resp_poll_after_deadline","status":"in_progress"}}',
        "",
        "",
      ].join("\n"));
      return;
    }

    if (request.method === "GET" && pathname === "/v1/responses/resp_poll_after_deadline") {
      recoveryAttempt += 1;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(recoveryAttempt === 1
        ? { id: "resp_poll_after_deadline", status: "in_progress" }
        : {
            id: "resp_poll_after_deadline",
            status: "completed",
            output: [{
              type: "image_generation_call",
              result: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=",
            }],
          }));
      return;
    }

    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: "not found" }));
  });
  await new Promise((resolveListen, rejectListen) => {
    upstreamServer.once("error", rejectListen);
    upstreamServer.listen(0, "127.0.0.1", resolveListen);
  });
  const upstreamAddress = upstreamServer.address();
  const appPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(appPort),
      VERCEL: "1",
      TMP: tempRoot,
      TEMP: tempRoot,
      IMAGE_STUDIO_OUTPUT_DIR: outputDir,
      IMAGE_STUDIO_LOCAL_DATA_DIR: localDataRootDir,
      IMAGE_STUDIO_CREATION_UPSTREAM_TIMEOUT_MS: "1000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const diagnostics = collectDiagnostics(server);

  t.after(async () => {
    openStreamResponse?.end();
    await stopServer(server);
    await stopHttpServer(upstreamServer);
    await rm(tempRoot, { recursive: true, force: true });
  });

  await waitForServer(baseUrl, server, diagnostics);
  const result = await postForm(
    baseUrl,
    "/api/creation/generate",
    makeCreationForm({
      fields: {
        imageCount: "1",
        selectedRoles: JSON.stringify(["hero"]),
        baseUrl: `http://127.0.0.1:${upstreamAddress.port}/v1`,
      },
    }),
  );

  assert.equal(result.response.status, 200, diagnostics.stderr);
  assert.deepEqual(result.events.filter((event) => event.eventName === "item_failed"), [], result.text);
  assert.ok(
    result.events.some((event) => event.eventName === "item_status" && event.payload.stage === "waiting_original"),
    result.text,
  );
  const completedSet = getCompleteSet(result.events);
  assert.equal(completedSet.items[0].status, "completed");
  assert.ok(completedSet.items[0].relativePath);
  assert.equal(recoveryAttempt, 2);
  assert.deepEqual(
    upstreamRequests.filter(({ pathname }) => pathname !== "/").map(({ method, pathname }) => `${method} ${pathname}`),
    [
      "POST /v1/responses",
      "GET /v1/responses/resp_poll_after_deadline",
      "GET /v1/responses/resp_poll_after_deadline",
    ],
  );
  assert.equal(
    upstreamRequests.filter((request) => request.method === "POST").length,
    1,
    "an in-progress original task must stay GET-only until it resolves",
  );
});

test("logo batch validation errors do not create empty completed set records", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-logo-batch-invalid-"));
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
      IMAGE_STUDIO_MOCK_IMAGE_GENERATION: "1",
      IMAGE_STUDIO_ENABLE_TEST_MOCKS: "1",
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

  const result = await postForm(baseUrl, "/api/creation/logo-batch", makeLogoBatchForm());
  assert.equal(result.response.status, 200);
  assert.match(result.text, /不支持分辨率 1024x1280/);
  assert.equal(result.events.some((event) => event.eventName === "complete"), false);

  const setsResponse = await fetch(`${baseUrl}/api/creation/sets`);
  assert.equal(setsResponse.status, 200);
  assert.deepEqual(await setsResponse.json(), []);
});

test("local infographic rebuild generation and repair keep one source image and canonical runtime prompt", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-infographic-e2e-"));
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
      IMAGE_STUDIO_MOCK_IMAGE_GENERATION: "1",
      IMAGE_STUDIO_ENABLE_TEST_MOCKS: "1",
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

  const planResponse = await fetch(`${baseUrl}/api/creation/plan`, {
    method: "POST",
    body: makeInfographicRebuildForm({ includeReferenceImages: false }),
  });
  assert.equal(planResponse.status, 200);
  const previewPlan = (await planResponse.json()).plan;
  const targetItem = previewPlan.items.find(
    (item) => item.sourceInfographic?.filename === "target-infographic.png",
  );
  assert.ok(targetItem);
  const frozenPlan = {
    ...previewPlan,
    items: [{ ...targetItem, prompt: "OTHER_FROZEN_PROMPT_SENTINEL" }],
  };

  const generateResult = await postForm(
    baseUrl,
    "/api/creation/generate",
    makeInfographicRebuildForm({ effectivePlan: frozenPlan }),
  );
  assert.equal(generateResult.response.status, 200);
  assert.deepEqual(generateResult.events.filter((event) => event.eventName === "error"), [], generateResult.text);
  const generatedSet = getCompleteSet(generateResult.events);
  const generatedItem = generatedSet.items[0];
  assert.equal(generatedItem.role, "infographic-rebuild");
  assert.equal(generatedItem.prompt, "OTHER_FROZEN_PROMPT_SENTINEL");
  assert.equal(generatedItem.generationPrompt, buildCreationInfographicRebuildPrompt({
    targetLanguage: "en",
    ratio: "4:5",
    requestedSize: "1.5K",
    effectiveSize: "1536x1920",
    format: "png",
  }));
  assert.deepEqual(generatedItem.referenceImageNames, ["target-infographic.png"]);
  assert.equal(generatedItem.sourceInfographic.index, 2);
  assert.equal(generatedItem.ratio, "4:5");
  assert.equal(generatedItem.requestedSize, "1.5K");
  assert.equal(generatedItem.effectiveSize, "1536x1920");
  assert.equal(generatedItem.targetLanguage, "en");
  assert.equal(generatedItem.reasoningEffort, "high");

  const manifestPath = await findCreationManifestPath(outputDir, generatedSet.setId);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.items[0] = {
    ...manifest.items[0],
    status: "failed",
    filename: "",
    relativePath: "",
    imageUrl: "",
    thumbnailUrl: "",
    prompt: "OTHER_SAVED_REPAIR_PROMPT_SENTINEL",
    error: "forced infographic repair gap",
  };
  manifest.effectivePlan.items[0].prompt = "OTHER_EFFECTIVE_REPAIR_PROMPT_SENTINEL";
  manifest.status = "partial_failed";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  const repairResult = await postForm(
    baseUrl,
    "/api/creation/repair",
    makeInfographicRebuildForm({
      fields: {
        setId: generatedSet.setId,
        scope: "incomplete",
        targetLanguage: "zh-CN",
        ratio: "1:1",
        resolutionTier: "1K",
        size: "1024x1024",
        format: "jpg",
      },
    }),
  );
  assert.equal(repairResult.response.status, 200);
  assert.deepEqual(repairResult.events.filter((event) => event.eventName === "error"), [], repairResult.text);
  const repairedItem = getCompleteSet(repairResult.events).items[0];
  assert.equal(repairedItem.prompt, "OTHER_SAVED_REPAIR_PROMPT_SENTINEL");
  assert.equal(repairedItem.generationPrompt, buildCreationInfographicRebuildPrompt({
    targetLanguage: "en",
    ratio: "4:5",
    requestedSize: "1.5K",
    effectiveSize: "1536x1920",
    format: "png",
  }));
  assert.deepEqual(repairedItem.referenceImageNames, ["target-infographic.png"]);
  assert.equal(repairedItem.ratio, generatedItem.ratio);
  assert.equal(repairedItem.effectiveSize, generatedItem.effectiveSize);
  assert.equal(repairedItem.targetLanguage, generatedItem.targetLanguage);
  for (const field of [
    "resolutionTier",
    "imageRoute",
    "responsesModel",
    "imageModel",
    "format",
    "quality",
    "reasoningEffort",
  ]) {
    assert.equal(repairedItem[field], generatedItem[field], `repair changed ${field}`);
  }
});

test("creation workflow reuses history, reuploads references, tweaks prompts, repairs items, and exposes asset paths", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-e2e-"));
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
      IMAGE_STUDIO_MOCK_IMAGE_GENERATION: "1",
      IMAGE_STUDIO_ENABLE_TEST_MOCKS: "1",
      IMAGE_STUDIO_MOCK_LISTING_AGENT: "1",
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

  const planResponse = await fetch(`${baseUrl}/api/creation/plan`, {
    method: "POST",
    body: makeCreationForm({ includeReferenceImage: false }),
  });
  assert.equal(planResponse.status, 200);
  const planBody = await planResponse.json();
  assert.equal(planBody.ok, true);
  assert.equal(planBody.plan.industryTemplate, "beauty");
  assert.equal(planBody.plan.visualLanguage, "lifestyle-editorial");
  assert.equal(planBody.plan.items.length, 4);
  assert.equal(planBody.plan.items[0].itemId, "1-hero");
  assert.match(planBody.plan.items[0].prompt, /manual historical binding/);
  assert.match(planBody.plan.items[0].prompt, /emphasize texture, swatches, skincare use, packaging, and evidence-based benefit hierarchy/i);
  assert.doesNotMatch(planBody.plan.items[1].prompt, /visual style:/i);
  assert.ok(planBody.plan.items[1].prompt.includes(LIFESTYLE_EDITORIAL_STYLE), planBody.plan.items[1].prompt);

  const universalForm = new FormData();
  universalForm.set("productName", "Travel mug");
  universalForm.set("productDescription", "Insulated travel mug shown in supplied references");
  universalForm.set("sellingPoints", "portable\nreusable");
  universalForm.set("dimensionSpecs", "Height 20 cm; width 8 cm");
  universalForm.set("platform", "universal");
  universalForm.set("platformSetOverrides", JSON.stringify({
    imageCount: 18,
    targetLanguage: "zh-CN",
    ratio: "4:3",
    resolutionTier: "2048x1536",
  }));
  universalForm.set("infographicRebuildEnabled", "false");
  const universalResponse = await fetch(`${baseUrl}/api/creation/plan`, {
    method: "POST",
    body: universalForm,
  });
  assert.equal(universalResponse.status, 200);
  const universalPlan = (await universalResponse.json()).plan;
  assert.equal(universalPlan.carouselImageCount, 18);
  assert.equal(universalPlan.platformSetOverrides.imageCount, 18);
  assert.ok(universalPlan.items.every((item) => item.targetLanguage === "zh-CN"));
  assert.ok(universalPlan.items.every((item) => item.ratio === "4:3"));
  assert.ok(universalPlan.items.every((item) => item.resolutionTier === "2048x1536"));
  assert.equal(universalPlan.items.some((item) => item.imageType === "custom"), false);

  const generateResult = await postForm(
    baseUrl,
    "/api/creation/generate",
    makeCreationForm({
      fields: {
        planOverrides: JSON.stringify([{ itemId: "1-hero", prompt: "Custom hero prompt from regression." }]),
      },
    }),
  );
  assert.equal(generateResult.response.status, 200);
  assert.deepEqual(
    generateResult.events.filter((event) => event.eventName === "error"),
    [],
    generateResult.text,
  );
  assertCreationFinalImagesArriveInChunks(generateResult.events);
  const generatedSet = getCompleteSet(generateResult.events);
  assert.equal(generatedSet.status, "completed");
  assert.equal(generatedSet.industryTemplate, "beauty");
  assert.equal(generatedSet.visualLanguage, "lifestyle-editorial");
  assert.equal(generatedSet.visualLanguageLabel, "生活方式杂志");
  assert.equal(generatedSet.referenceImageRoles[0].filename, "front.png");
  assert.equal(generatedSet.referenceImageRoles[0].note, "manual historical binding");
  assert.equal(generatedSet.items.length, 4);
  assert.equal(generatedSet.items.filter((item) => item.status === "completed").length, 3);
  assert.equal(generatedSet.items.filter((item) => item.evidenceBlocked).length, 1);
  assert.equal(generatedSet.items.find((item) => item.role === "accessory-gift")?.status, "skipped");
  assert.equal(generatedSet.items[0].prompt, "Custom hero prompt from regression.");
  assert.match(generatedSet.items[0].generationPrompt, /Custom hero prompt from regression\./);
  assert.notEqual(generatedSet.items[0].generationPrompt, generatedSet.items[0].prompt);
  assert.notEqual(generatedSet.items[0].generationPrompt, generatedSet.items[1].generationPrompt);
  assert.equal(generatedSet.items[0].baseUrl, "http://127.0.0.1:9/v1");
  assert.equal(generatedSet.items[0].imageRoute, "a");
  assert.equal(generatedSet.items[0].responsesModel, "gpt-5.4");
  assert.equal(generatedSet.items[0].imageModel, "gpt-image-2");
  assert.equal(generatedSet.items[0].requestedSize, "1K");
  assert.match(generatedSet.items[0].effectiveSize, /^\d+x\d+$/);
  assert.equal(generatedSet.items[0].format, "png");
  assert.equal(generatedSet.items[0].quality, "high");
  assert.equal(generatedSet.items[0].reasoningEffort, "low");
  assert.deepEqual(generatedSet.items[0].referenceImageNames, ["front.png"]);
  assert.doesNotMatch(generatedSet.items[1].prompt, /visual style:/i);
  assert.ok(generatedSet.items[1].prompt.includes(LIFESTYLE_EDITORIAL_STYLE), generatedSet.items[1].prompt);
  assert.ok(generatedSet.items[0].relativePath);
  assert.match(generatedSet.items[0].filename, /^1-\d{4}-首图成交主视觉\.png$/u);
  assert.match(generatedSet.items[1].filename, /^2-\d{4}-目标人群共鸣图\.png$/u);
  assert.equal(generatedSet.items[2].role, "accessory-gift");
  assert.equal(generatedSet.items[2].filename, "");
  assert.match(generatedSet.items[3].filename, /^4-\d{4}-痛点图\.png$/u);
  assert.doesNotMatch(generatedSet.items.map((item) => item.filename).join("\n"), /\b(?:hero|benefit|accessory|gift|after|sales)\b/i);

  const listResponse = await fetch(`${baseUrl}/api/creation/sets`);
  assert.equal(listResponse.status, 200);
  const sets = await listResponse.json();
  assert.ok(sets.some((set) => set.setId === generatedSet.setId), "generated set should appear in records");

  const listingResponse = await postJson(baseUrl, "/api/creation/listings", { setId: generatedSet.setId });
  assert.equal(listingResponse.response.status, 200, JSON.stringify(listingResponse.body));
  assert.equal(listingResponse.body.ok, true);
  assert.equal(listingResponse.body.set.setId, generatedSet.setId);
  assert.equal(listingResponse.body.set.listingDrafts.length, 1);
  assert.equal(listingResponse.body.set.listingDrafts[0].schemaVersion, undefined);
  assert.equal(listingResponse.body.set.listingDrafts[0].status, "completed");
  assert.equal(listingResponse.body.set.listingDrafts[0].evidenceMode, "image-backed");

  const listedAfterListingsResponse = await fetch(`${baseUrl}/api/creation/sets`);
  assert.equal(listedAfterListingsResponse.status, 200);
  const listedAfterListings = await listedAfterListingsResponse.json();
  const listedSet = listedAfterListings.find((set) => set.setId === generatedSet.setId);
  assert.equal(listedSet.listingDrafts.length, 1);

  const manifestPath = await findCreationManifestPath(outputDir, generatedSet.setId);
  const persistedListingManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(persistedListingManifest.listingDrafts.length, 1);
  assert.equal(persistedListingManifest.listingDrafts[0].schemaVersion, undefined);
  assert.equal(persistedListingManifest.listingDrafts[0].status, "completed");
  assert.equal(persistedListingManifest.listingDrafts[0].evidenceMode, "image-backed");

  const initialPathReport = await postJson(baseUrl, "/api/creation/sets/paths", { setId: generatedSet.setId });
  assert.equal(initialPathReport.response.status, 200);
  assert.ok(
    initialPathReport.body.absoluteDir.startsWith(outputDir),
    `expected ${initialPathReport.body.absoluteDir} to stay under ${outputDir}`,
  );

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.items[1] = {
    ...manifest.items[1],
    status: "failed",
    filename: "",
    relativePath: "",
    imageUrl: "",
    thumbnailUrl: "",
    error: "forced regression gap",
  };
  manifest.status = "partial_failed";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  const repairIncompleteResult = await postForm(
    baseUrl,
    "/api/creation/repair",
    makeCreationForm({
      fields: {
        setId: generatedSet.setId,
        scope: "incomplete",
      },
    }),
  );
  assert.equal(repairIncompleteResult.response.status, 200);
  assert.deepEqual(
    repairIncompleteResult.events.filter((event) => event.eventName === "error"),
    [],
    repairIncompleteResult.text,
  );
  const repairedSet = getCompleteSet(repairIncompleteResult.events);
  assert.equal(
    repairedSet.status,
    "completed",
    JSON.stringify(
      {
        events: summarizeCreationEvents(repairIncompleteResult.events),
        items: summarizeCreationItems(repairedSet),
      },
      null,
      2,
    ),
  );
  assert.equal(repairedSet.items[1].status, "completed");
  assert.ok(repairedSet.items[1].relativePath);

  const regenerateResult = await postForm(
    baseUrl,
    "/api/creation/repair",
    makeCreationForm({
      fields: {
        setId: generatedSet.setId,
        itemId: generatedSet.items[0].itemId,
        promptOverride: "Regenerated hero prompt from regression.",
      },
    }),
  );
  assert.equal(regenerateResult.response.status, 200);
  assert.deepEqual(
    regenerateResult.events.filter((event) => event.eventName === "error"),
    [],
    regenerateResult.text,
  );
  const regeneratedSet = getCompleteSet(regenerateResult.events);
  assert.equal(regeneratedSet.status, "completed");
  assert.equal(regeneratedSet.items[0].prompt, "Regenerated hero prompt from regression.");
  assert.match(regeneratedSet.items[0].generationPrompt, /Regenerated hero prompt from regression\./);
  assert.equal(regeneratedSet.items[0].requestedSize, "1024x1024");
  assert.deepEqual(regeneratedSet.items[0].referenceImageNames, ["front.png"]);

  const pathReport = await postJson(baseUrl, "/api/creation/sets/paths", { setId: generatedSet.setId });
  assert.equal(pathReport.response.status, 200);
  assert.equal(pathReport.body.setId, generatedSet.setId);
  assert.equal(pathReport.body.items.length, 3);
  assert.ok(pathReport.body.absoluteDir.startsWith(outputDir));
  assert.ok(pathReport.body.items.every((item) => item.absolutePath.startsWith(outputDir)));

  const postRepairManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(postRepairManifest.listingDrafts.length, 1);
  assert.equal(postRepairManifest.listingDrafts[0].id, listingResponse.body.set.listingDrafts[0].id);
});

test("creation listing endpoint degrades to input-only when images failed", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-listing-e2e-"));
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
      IMAGE_STUDIO_MOCK_LISTING_AGENT: "1",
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

  const manifestsDir = join(outputDir, "json", "creation-sets");
  await mkdir(manifestsDir, { recursive: true });
  await writeFile(
    join(manifestsDir, "creation-set-failed.json"),
    `${JSON.stringify({
      setId: "creation-set-failed",
      productName: "Blue Fishing Lure",
      productDescription: "Compact lure for freshwater fishing.",
      dimensionSpecs: "3.5 in",
      skuBundleCount: 2,
      status: "failed",
      items: [{ itemId: "1-hero", role: "hero", status: "failed", error: "upstream failed" }],
    }, null, 2)}\n`,
    "utf8",
  );

  const listingResponse = await postJson(baseUrl, "/api/creation/listings", { setId: "creation-set-failed" });
  assert.equal(listingResponse.response.status, 200, JSON.stringify(listingResponse.body));
  assert.equal(listingResponse.body.set.listingDrafts.length, 1);
  assert.equal(listingResponse.body.set.listingDrafts[0].evidenceMode, "input-only");
  assert.equal(Object.prototype.hasOwnProperty.call(listingResponse.body.set.listingDrafts[0], "warnings"), false);
  assert.ok(listingResponse.body.set.listingDrafts[0].fiveBullets.length > 0);
  assert.ok(listingResponse.body.set.listingDrafts[0].zhDisplay?.title);

  const persistedManifest = JSON.parse(await readFile(join(manifestsDir, "creation-set-failed.json"), "utf8"));
  assert.equal(persistedManifest.listingDrafts.length, 1);
  assert.equal(persistedManifest.listingDrafts[0].evidenceMode, "input-only");
});

test("creation listing endpoint preserves grouped mixed pack wording through validation and persistence", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-listing-mixed-packs-"));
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
      IMAGE_STUDIO_MOCK_LISTING_AGENT: "1",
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

  const manifestsDir = join(outputDir, "json", "creation-sets");
  await mkdir(manifestsDir, { recursive: true });

  const writeGroupedManifest = async ({ setId, skuBundleCount }) => {
    await writeFile(
      join(manifestsDir, `${setId}.json`),
      `${JSON.stringify({
        setId,
        productName: "Electronic Fishing Lure",
        productDescription: "Two grouped SKU subjects represent two-pack and three-pack choices.",
        sellingPoints: ["propeller action", "multi-color grouped choices"],
        skuBundleCount,
        status: "completed",
        skuSubjects: [
          {
            id: "two-lures",
            title: "Two lure colorways",
            filenames: ["two-lures.png"],
            subjectUnitCount: 2,
            note: "2 complete visible product units in one grouped SKU subject.",
          },
          {
            id: "three-lures",
            title: "Three lure colorways",
            filenames: ["three-lures.png"],
            subjectUnitCount: 3,
            note: "3 complete visible product units in one grouped SKU subject.",
          },
        ],
        items: [{ itemId: "1-hero", role: "hero", status: "failed", error: "upstream failed" }],
      }, null, 2)}\n`,
      "utf8",
    );
  };

  const assertCompletedOldStyleListing = async ({ setId, expectedPackText }) => {
    const listingResponse = await postJson(baseUrl, "/api/creation/listings", { setId });
    assert.equal(listingResponse.response.status, 200, JSON.stringify(listingResponse.body));
    assert.equal(listingResponse.body.ok, true);
    assert.equal(listingResponse.body.listingDrafts.length, 1);
    assert.equal(listingResponse.body.set.listingDrafts.length, 1);

    const responseDraft = listingResponse.body.listingDrafts[0];
    const setDraft = listingResponse.body.set.listingDrafts[0];
    assert.equal(responseDraft.schemaVersion, undefined);
    assert.equal(responseDraft.platformId, "universal");
    assert.equal(responseDraft.status, "completed");
    assert.equal(responseDraft.evidenceMode, "input-only");
    assert.match(responseDraft.title, new RegExp(`^${escapeRegExp(expectedPackText)} Electronic Fishing Lure\\b`));
    assert.ok(responseDraft.fiveBullets.length > 0);
    assert.ok(responseDraft.zhDisplay?.title);
    assert.equal(setDraft.title, responseDraft.title);
    assert.deepEqual(validateCreationListingDraft(responseDraft).errors, []);

    const persistedManifest = JSON.parse(await readFile(join(manifestsDir, `${setId}.json`), "utf8"));
    assert.equal(persistedManifest.listingDrafts.length, 1);
    assert.deepEqual(persistedManifest.listingDrafts[0], responseDraft);
    assert.deepEqual(validateCreationListingDraft(persistedManifest.listingDrafts[0]).errors, []);
  };

  await writeGroupedManifest({ setId: "creation-set-mixed-pack-plain", skuBundleCount: 1 });
  await assertCompletedOldStyleListing({
    setId: "creation-set-mixed-pack-plain",
    expectedPackText: "2 Pack / 3 Pack",
  });

  await writeGroupedManifest({ setId: "creation-set-mixed-pack-bundled", skuBundleCount: 2 });
  await assertCompletedOldStyleListing({
    setId: "creation-set-mixed-pack-bundled",
    expectedPackText: "4 Pack / 6 Pack",
  });
});

test("creation listing endpoint merges drafts into latest manifest after upstream delay", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-listing-merge-"));
  const outputDir = join(tempRoot, "output");
  const localDataRootDir = join(tempRoot, "local-data");
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const appServer = spawn(process.execPath, ["server.mjs"], {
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
  const diagnostics = collectDiagnostics(appServer);
  let upstreamServer = null;

  t.after(async () => {
    await stopHttpServer(upstreamServer);
    await stopServer(appServer);
    await rm(tempRoot, { recursive: true, force: true });
  });

  await waitForServer(baseUrl, appServer, diagnostics);

  const manifestsDir = join(outputDir, "json", "creation-sets");
  const manifestPath = join(manifestsDir, "creation-set-merge.json");
  const originalManifest = {
    setId: "creation-set-merge",
    productName: "Original Fishing Lure",
    productDescription: "Compact lure for freshwater fishing.",
    dimensionSpecs: "3.5 in",
    skuBundleCount: 1,
    status: "completed",
    items: [{ itemId: "1-hero", role: "hero", status: "completed", prompt: "old prompt", relativePath: "x/hero.png" }],
  };
  await mkdir(manifestsDir, { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(originalManifest, null, 2)}\n`, "utf8");

  upstreamServer = createHttpServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/responses") {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "not found" }));
      return;
    }

    for await (const _chunk of request) {
      // Drain the request body so the client can finish cleanly.
    }

    await writeFile(
      manifestPath,
      `${JSON.stringify({
        ...originalManifest,
        productName: "Updated Fishing Lure",
        status: "partial_failed",
        items: [{ ...originalManifest.items[0], status: "failed", prompt: "new prompt", error: "repair changed item" }],
      }, null, 2)}\n`,
      "utf8",
    );
    await delay(50);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      output_text: JSON.stringify({
        title: "1 Pack Fishing Lure Compact Freshwater Option",
        sellingPoints: ["The supplied lure has a compact profile for freshwater fishing."],
        painPoints: ["The stated one-pack quantity and 3.5 in size clarify the supplied lure option."],
        fiveBullets: [
          "COMPACT PROFILE: The supplied fishing lure has a compact profile.",
          "FRESHWATER USE: The supplied description identifies freshwater fishing.",
          "LURE TYPE: The supplied product type is a fishing lure.",
          "STATED SIZE: The stated lure size is 3.5 in.",
          "PACK QUANTITY: The package contains one fishing lure.",
        ],
        description: "Compact fishing lure for freshwater fishing with a stated 3.5 in size and one-pack quantity.",
        backendSearchTerms: "fishing lure compact freshwater",
        keywordBuckets: {
          exact: ["fishing lure"],
          longTail: ["3.5 in fishing lure"],
          traffic: ["freshwater fishing lure"],
          descriptive: ["compact fishing lure"],
        },
        packageDimensions: "Estimated: 6 x 4 x 2 in (15.2 x 10.2 x 5.1 cm)",
        productDimensions: "3.5 in (8.89 cm) long",
        zhDisplay: {
          title: "1件装紧凑型淡水钓鱼拟饵",
          sellingPoints: ["所提供的钓鱼拟饵采用紧凑外形，用于淡水垂钓。"],
          painPoints: ["已注明的1件装数量和3.5英寸尺寸可明确当前拟饵选项。"],
          fiveBullets: [
            "紧凑外形：所提供的钓鱼拟饵采用紧凑外形。",
            "淡水用途：所提供的说明注明用于淡水垂钓。",
            "拟饵类型：所提供的商品类型为钓鱼拟饵。",
            "标示尺寸：拟饵标示尺寸为3.5英寸。",
            "包装数量：包装内含1个钓鱼拟饵。",
          ],
          description: "紧凑型钓鱼拟饵，用于淡水垂钓，标示尺寸为3.5英寸，包装数量为1件装。",
          backendSearchTerms: "钓鱼拟饵 紧凑 淡水",
          keywordBuckets: {
            exact: ["钓鱼拟饵"],
            longTail: ["3.5英寸钓鱼拟饵"],
            traffic: ["淡水钓鱼拟饵"],
            descriptive: ["紧凑钓鱼拟饵"],
          },
          packageDimensions: "预估：15.2 x 10.2 x 5.1 厘米（6 x 4 x 2 英寸）",
          productDimensions: "长度 8.89 厘米（3.5 英寸）",
        },
      }),
    }));
  });
  await new Promise((resolveListen, reject) => {
    upstreamServer.once("error", reject);
    upstreamServer.listen(0, "127.0.0.1", resolveListen);
  });
  const upstreamAddress = upstreamServer.address();

  const listingResponse = await postJson(baseUrl, "/api/creation/listings", {
    setId: "creation-set-merge",
    baseUrl: `http://127.0.0.1:${upstreamAddress.port}/v1`,
    apiKey: "test-key",
    responsesModel: "gpt-5.4",
    reasoningEffort: "low",
  });
  assert.equal(listingResponse.response.status, 200, JSON.stringify(listingResponse.body));
  assert.equal(listingResponse.body.set.productName, "Updated Fishing Lure");
  assert.equal(listingResponse.body.set.items[0].prompt, "new prompt");
  assert.equal(listingResponse.body.set.items[0].status, "failed");
  assert.equal(listingResponse.body.set.listingDrafts.length, 1);

  const persistedManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(persistedManifest.productName, "Updated Fishing Lure");
  assert.equal(persistedManifest.items[0].prompt, "new prompt");
  assert.equal(persistedManifest.items[0].status, "failed");
  assert.equal(persistedManifest.listingDrafts.length, 1);
});

test("creation listing endpoint returns JSON error when API key is missing outside mock mode", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "creation-listing-missing-key-"));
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
  });

  await waitForServer(baseUrl, server, diagnostics);

  const manifestsDir = join(outputDir, "json", "creation-sets");
  await mkdir(manifestsDir, { recursive: true });
  await writeFile(
    join(manifestsDir, "creation-set-needs-key.json"),
    `${JSON.stringify({
      setId: "creation-set-needs-key",
      productName: "Blue Fishing Lure",
      status: "completed",
      items: [{ itemId: "1-hero", role: "hero", status: "completed", relativePath: "x/hero.png" }],
    }, null, 2)}\n`,
    "utf8",
  );

  const listingResponse = await postJson(baseUrl, "/api/creation/listings", { setId: "creation-set-needs-key" });
  assert.equal(listingResponse.response.status, 400);
  assert.match(listingResponse.body.message, /API key/i);
});
