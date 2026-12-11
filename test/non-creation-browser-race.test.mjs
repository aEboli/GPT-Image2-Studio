import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const appPath = new URL("../public/app.js", import.meta.url);
const portraitAnalysisPath = new URL("../lib/portrait-reference-analysis-client.mjs", import.meta.url);

test("queued generation sends the frozen route and model snapshot", async () => {
  const app = await readFile(appPath, "utf8");
  const body = app.match(/function buildGenerationFormData\(job\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(body, /appendJobConfigToFormData\(formData, job\)/);
  assert.doesNotMatch(body, /appendCurrentConfigToFormData\(formData\)/);
});
test("late polling snapshots cannot revive a locally terminated generation task", async () => {
  const app = await readFile(appPath, "utf8");
  assert.match(app, /locallyTerminatedGenerationTaskIds: new Set\(\)/);
  assert.match(app, /state\.locallyTerminatedGenerationTaskIds\.add\(jobId\)/);
  assert.match(app, /filterLocallyTerminatedGenerationTaskSnapshots\(tasks, state\.locallyTerminatedGenerationTaskIds\)/);
});
test("Prompt Agent and reference orchestration abort and reject stale analyses", async () => {
  const app = await readFile(appPath, "utf8");
  assert.match(app, /let promptAgentAnalysisRequestToken = 0/);
  assert.match(app, /let promptAgentAnalysisAbortController = null/);
  assert.match(app, /function getPromptAgentAnalysisSnapshot\(\) \{/);
  assert.match(app, /signal:\s*requestController\.signal/);
  assert.match(app, /requestToken !== promptAgentAnalysisRequestToken \|\| analysisSnapshot !== getPromptAgentAnalysisSnapshot\(\)/);

  assert.match(app, /let referenceAnalysisRequestToken = 0/);
  assert.match(app, /let referenceAnalysisAbortController = null/);
  assert.match(app, /function getReferenceAnalysisRequestSnapshot\(\) \{/);
  assert.match(app, /requestToken !== referenceAnalysisRequestToken \|\| analysisSnapshot !== getReferenceAnalysisRequestSnapshot\(\)/);
});

test("portrait plan and reference analysis reject stale form snapshots", async () => {
  const app = await readFile(appPath, "utf8");
  const portraitAnalysis = await readFile(portraitAnalysisPath, "utf8");
  assert.match(app, /function getPortraitPlanSnapshot\(\) \{/);
  assert.match(app, /const planSnapshot = getPortraitPlanSnapshot\(\);/);
  assert.match(app, /planSnapshot !== getPortraitPlanSnapshot\(\)/);
  assert.match(portraitAnalysis, /function getSnapshot\(\) \{/);
  assert.match(portraitAnalysis, /currentToken !== requestToken \|\| snapshot !== getSnapshot\(\)/);
});

test("local edit captures its region text and mask before the source finishes encoding", async () => {
  const view = await readFile(new URL("../lib/views/image-edit-view.mjs", import.meta.url), "utf8");
  const source = view.match(/  async function buildLocalMaskPayload\(\) \{[^]*?\n  \}/)?.[0];
  assert.ok(source);
  const encoding = Promise.withResolvers();
  const region = { id: "region-1", index: 1, color: "#f5506e", instruction: "移除手套上的文字", maskBytes: "glove mask" };
  const scope = {
    IMAGE_EDIT_LOCAL_MASK_MODE: "local-mask",
    refs: { imageEditExecutionStrategyInput: { value: "sequential" } },
    getValidLocalMaskRegions: () => [region],
    normalizeImageEditStrategy: (strategy) => strategy,
    exportSourceCanvasFile: () => encoding.promise,
    exportRegionApiMaskFile: (entry) => new File([entry.maskBytes], "region.png"),
  };
  vm.runInNewContext(source, scope);
  const pending = scope.buildLocalMaskPayload();
  region.instruction = "修改水杯颜色";
  region.maskBytes = "bottle mask";
  encoding.resolve(new File(["glove source"], "source.png"));
  const request = await pending;
  assert.equal(request.regionInstructions[0].instruction, "移除手套上的文字");
  assert.equal(await request.sourceFile.text(), "glove source");
  assert.equal(await request.masks[0].text(), "glove mask");
});

test("a delayed style preset supplies its original job and cannot replace the newer preset cache", async () => {
  const app = await readFile(appPath, "utf8");
  const pick = (name) => app.match(new RegExp(`(?:async )?function ${name}\\([^]*?\\n\\}`))?.[0];
  const earlier = Promise.withResolvers();
  const jobs = [];
  const entry = (name, bytes) => ({ file: new File([bytes], name, { type: "image/png" }) });
  const style = { selectedPreset: "first", source: entry("glove.png", "glove") };
  const scope = {
    state: { jobs, activeView: "style-transfer", studioMode: "style-transfer", styleTransfer: style },
    STYLE_TRANSFER_CUSTOM_PRESET: "custom",
    getStyleTransferPreset: () => ({ value: style.selectedPreset }),
    createStyleTransferPresetReferenceFile: ({ value }) => value === "first" ? earlier.promise : entry("second.png", "second style").file,
    getGenerationReferenceFileForRequest: (input) => input?.file,
    createStyleTransferJob: () => ({ id: style.selectedPreset, styleTransferSourceImageName: style.source.file.name }),
    applyQueuedJobConfigSnapshot: (job) => job, makeJobPreviewKey: (id) => `job:${id}`,
    clearError() {}, showError: assert.fail, recordJobQueued() {}, renderAll() {}, scheduleGenerationQueue() {},
  };
  const functions = ["startGeneration", "ensureStyleTransferPresetReferenceFileReady", "getStyleTransferPresetReferenceFile"].map(pick);
  assert.ok(functions.every(Boolean));
  vm.runInNewContext(functions.join("\n"), scope);
  const event = { preventDefault() {} };
  const pending = scope.startGeneration(event);
  style.selectedPreset = "second";
  style.source = entry("bottle.png", "bottle");
  await scope.startGeneration(event);
  earlier.resolve(entry("first.png", "first style").file);
  await pending;
  const byPreset = new Map(jobs.map((job) => [job.id, job]));
  assert.deepEqual(Array.from(byPreset.get("first").referenceImageNames), ["glove.png", "first.png"]);
  assert.deepEqual(await Promise.all(byPreset.get("first").referenceFiles.map((file) => file.text())), ["glove", "first style"]);
  assert.deepEqual(await Promise.all(byPreset.get("second").referenceFiles.map((file) => file.text())), ["bottle", "second style"]);
  assert.equal(style.presetReferenceFileKey, "second");
  assert.equal(scope.state.selectedPreviewKey, "job:second");
});

test("a late stream saves its own image without replacing the selected preview", async () => {
  const app = await readFile(appPath, "utf8");
  const source = app.match(/async function runGeneration\(job\) \{[^]*?\n\}/)?.[0];
  assert.ok(source);
  const entries = [];
  const older = { id: "older", mode: "image-edit" };
  const newer = { id: "newer", mode: "image-edit" };
  const scope = {
    GENERATION_STREAM_EVENTS: { SAVED: "saved" },
    state: { jobs: [older, newer], selectedPreviewKey: "job:newer", imageEdit: { previewKey: "job:newer" } },
    makeJobPreviewKey: (id) => `job:${id}`,
    makeGalleryPreviewKey: (id) => `file:${id}`,
    requestGenerationStream: async ({ job }) => ({ body: job.id }),
    buildGenerationFormData() {},
    consumeSse: async (id, onEvent) => onEvent("saved", { item: { filename: `${id}.png` } }),
    attachChunkedImageToSavedItem: (item) => item,
    storeImageEditGenerationItem() {}, replaceImageEditGenerationKey: (...pair) => entries.push(pair),
    setImageEditFeedback() {}, upsertGalleryItem() {}, recordPromptFilmstripSessionResult() {},
    isPromptDeckJob: () => false, handleActivitySuccess() {}, removeJob() {}, renderAll() {},
    updateGenerateButton() {}, scheduleGenerationQueue() {},
  };
  vm.runInNewContext(source, scope);
  await scope.runGeneration(older);
  assert.equal(scope.state.selectedPreviewKey, "job:newer");
  assert.equal(scope.state.imageEdit.previewKey, "job:newer");
  await scope.runGeneration(newer);
  assert.equal(scope.state.selectedPreviewKey, "file:newer.png");
  assert.equal(scope.state.imageEdit.previewKey, "file:newer.png");
  assert.deepEqual(entries, [["job:older", "file:older.png"], ["job:newer", "file:newer.png"]]);
});
