import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const appPath = new URL("../public/app.js", import.meta.url);
const serverPath = new URL("../server.mjs", import.meta.url);

test("PPT generation rejects duplicate submit and requires a terminal SSE event", async () => {
  const app = await readFile(appPath, "utf8");
  const terminalClient = await readFile(new URL("../lib/sse-terminal-client.mjs", import.meta.url), "utf8");
  const startBody = app.match(/async function startPptGeneration\(event\) \{[\s\S]*?\n\}/)?.[0] || "";
  const streamBody = app.match(/async function runPptStream\(response\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(startBody, /if \(state\.ppt\.generating\) \{\s*return;\s*\}/);
  assert.match(streamBody, /consumeSseUntilTerminal/);
  assert.match(terminalClient, /terminalEvents = \["complete", "error"\]/);
  assert.match(streamBody, /PPT 生成连接已中断，未收到完成事件/);
});

test("PPT completion uses the original generation parameter snapshot", async () => {
  const app = await readFile(appPath, "utf8");
  assert.match(app, /generationSnapshot:\s*null/);
  assert.match(app, /state\.ppt\.generationSnapshot = getPptGenerationSnapshot\(\)/);
  const completionBody = app.match(/function buildPptCompletionRequest\(slideNumbers\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(completionBody, /state\.ppt\.generationSnapshot/);
  assert.doesNotMatch(completionBody, /refs\.pptStylePresetInput\.value|refs\.pptExportModeInput\.value/);
  assert.match(completionBody, /quality:\s*snapshot\.quality/);
});

test("PPT slide edit keeps its deck, source, instruction and markup while the image downloads", async () => {
  const app = await readFile(appPath, "utf8");
  const pick = (name) => app.match(new RegExp(`async function ${name}\\([^]*?\\n\\}`))?.[0];
  const fields = ["Instruction", "StylePreset", "ExportMode", "DynamicPreset", "TransitionPreset", "TransitionSpeed", "AutoAdvance", "ReasoningEffort", "Quality"];
  const refs = Object.fromEntries(fields.map((field) => [`ppt${field === "Instruction" ? "Edit" : ""}${field}Input`, { value: `original ${field}` }]));
  function makeCanvas(pixels = "") {
    const canvas = { width: 2, height: 2, pixels };
    canvas.getContext = () => ({ fillRect() {}, drawImage: (source) => { canvas.pixels += source.pixels; } });
    return canvas;
  }
  refs.pptEditCanvas = makeCanvas("original marks");
  refs.pptEditImage = { complete: true, pixels: "original pixels" };
  const state = { ppt: { deckId: "deck-a", outline: { title: "first deck" }, edit: { slideNumber: 2, imageUrl: "/slide-a", hasMarks: true } } };
  const download = Promise.withResolvers();
  let uploaded;
  let key = "first-key";
  const scope = {
    refs, state, FormData, document: { createElement: () => makeCanvas() },
    getCompletedPptSlides: () => [{ deckId: state.ppt.deckId }],
    getSelectedReasoningEffort: (field) => field.value, getSelectedImageQuality: (field) => field.value,
    appendCurrentConfigToFormData: (form) => form.set("apiKey", key),
    createImageBitmap: async (blob) => ({ pixels: await blob.text(), close() {} }),
    canvasToBlob: async (canvas) => new Blob([canvas.pixels], { type: "image/png" }),
    fetch: async (url, options) => {
      if (url === "/slide-a") return download.promise;
      assert.equal(url, "/api/ppt/slide/edit");
      uploaded = options.body;
      return new Response("submitted");
    },
  };
  vm.runInNewContext([pick("requestPptSlideEditStream"), pick("buildAnnotatedPptSlideBlob")].join("\n"), scope);
  const sending = scope.requestPptSlideEditStream();
  state.ppt.deckId = "deck-b";
  state.ppt.outline = { title: "another deck" };
  refs.pptEditCanvas.pixels = "other marks";
  refs.pptEditImage.pixels = "other source";
  refs.pptEditInstructionInput.value = "other instruction";
  key = "second-key";
  download.resolve(new Response("original pixels"));
  await sending;
  assert.equal(uploaded.get("deckId"), "deck-a");
  assert.equal(uploaded.get("outline"), '{"title":"first deck"}');
  assert.equal(uploaded.get("apiKey"), "first-key");
  assert.equal(uploaded.get("editInstruction"), "original Instruction");
  assert.equal(await uploaded.get("sourceSlideImage").text(), "original pixels");
  assert.equal(await uploaded.get("annotatedSlideImage").text(), "original pixelsoriginal marks");
});

test("PPT slide generation normalizes and preserves the requested quality", async () => {
  const [app, server] = await Promise.all([readFile(appPath, "utf8"), readFile(serverPath, "utf8")]);
  const pptForm = app.match(/function buildPptFormData\(\) \{[\s\S]*?\n\}/)?.[0] || "";
  const slideGenerator = server.match(/async function generateAndSavePptSlide\(\{[\s\S]*?\n\}\r?\n\r?\nasync function saveCompletedPptDeck/)?.[0] || "";

  assert.match(pptForm, /getSelectedImageQuality\(refs\.pptQualityInput\)/);
  assert.match(slideGenerator, /quality,/);
  assert.match(slideGenerator, /normalizeGenerationImageQuality\(quality, generationConfig, config\.defaults\?\.quality/);
  assert.match(slideGenerator, /quality:\s*slideQuality/);
  assert.match(server, /async function handlePptGenerate\(request, response\) \{[\s\S]*const quality = normalizeGenerationImageQuality\(formData\.get\("quality"\)/);
  assert.match(server, /async function handlePptComplete\(request, response\) \{[\s\S]*const quality = normalizeGenerationImageQuality\(payload\.quality/);
  assert.match(server, /async function handlePptSlideEdit\(request, response\) \{[\s\S]*const quality = normalizeGenerationImageQuality\(formData\.get\("quality"\)/);
  ["handlePptGenerate", "handlePptComplete", "handlePptSlideEdit"].forEach((handlerName) => {
    const handlerBody = server.match(new RegExp(`async function ${handlerName}\\([^]*?(?=\\r?\\nasync function|\\r?\\nfunction|$)`))?.[0] || "";
    assert.match(handlerBody, /generateAndSavePptSlide\(\{[\s\S]*quality,\r?\n\s*pptDeckRelativeDir/);
  });
});

test("PPT record selection label is updated only while rendering PPT records", async () => {
  const app = await readFile(appPath, "utf8");
  const recordViewBody =
    app.match(/function renderPptRecordView\(\) \{[\s\S]*?\n\}\r?\n\r?\nfunction renderPptView/)?.[0] || "";
  const promptAgentBody =
    app.match(/async function analyzePromptAgentImage\(\) \{[\s\S]*?\n\}\r?\n\r?\nasync function analyzeReferenceImages/)?.[0] || "";

  assert.match(recordViewBody, /refs\.pptRecordSelection\.textContent = selectedDeck\?\.title/);
  assert.doesNotMatch(promptAgentBody, /selectedDeck|pptRecordSelection/);
});
