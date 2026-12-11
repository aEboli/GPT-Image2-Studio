import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { createCreationMarketingBatchState, normalizeCreationMarketingBatchImageCount, normalizeCreationMarketingBatchSchemeCount, normalizeCreationMarketingBatchCopies, canContinueCreationMarketingBatch, pausePendingCreationMarketingBatch, runCreationMarketingBatch } from "../lib/creation-marketing-batch.mjs";
import { getGenerationReferenceFileForRequest } from "../lib/generation-client.mjs";
import { buildCreationMarketingContext, CREATION_MARKETING_PLAN_INSTRUCTION } from "../lib/creation-marketing-plan.mjs";
import { creationMarketingInputFingerprint } from "../lib/creation-marketing-agent.mjs";
import { buildCreationPlan } from "../lib/creation-planner.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";

const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const source = (name) => {
  const match = app.match(new RegExp(`(?:async )?function ${name}\\([^]*?\\r?\\n\\}`));
  assert.ok(match, name);
  return match[0];
};

function harness(direction = "", { pauseAfterFirst = false } = {}) {
  const { input } = marketingPlanFixture(1);
  const requests = [], jobs = [], errors = [];
  const scope = {
    FormData, AbortController, structuredClone,
    state: { creation: { marketingBatchEnabled: true, planning: false }, creationReferenceFiles: [], clientSessionId: "direction-test" },
    refs: {
      creationMarketingBatchPanel: {}, creationMarketingBatchConfig: {},
      creationMarketingBatchDirectionInput: { value: direction },
      creationImageCountInput: { value: "6" },
      creationMarketingBatchImageCountInput: { value: "6" },
      creationMarketingBatchCountInput: { value: "2" }, creationMarketingBatchCopiesInput: { value: "2" },
      creationOutputFormatInput: { value: "png" }, creationQualityInput: { value: "high" },
    },
    isCreationAiMarketingEnabled: () => true,
    isCreationMarketingBatchRunning: () => ["queued", "running", "pausing"].includes(scope.state.creation.marketingBatch?.status),
    getGenerationReferenceFileForRequest, syncCreationReferenceGenerationCompressionProfiles() {},
    buildCreationPlanPreviewFormData: () => {
      const form = new FormData();
      form.set("productName", input.productName);
      form.set("productDescription", input.productDescription);
      form.set("imageCount", "1");
      return form;
    },
    appendCurrentConfigToFormData() {}, normalizeOutputFormat: (value) => value,
    getSelectedImageQuality: (control) => control.value,
    normalizeCreationMarketingBatchImageCount, normalizeCreationMarketingBatchSchemeCount, normalizeCreationMarketingBatchCopies,
    canContinueCreationMarketingBatch, createCreationMarketingBatchState, runCreationMarketingBatch,
    getCreationSelectedImageCount: () => Number(scope.refs.creationImageCountInput.value),
    resetCreationDraftPreview() {}, waitForPendingCreationPlanPreview: async () => {},
    renderCreationView() {}, renderCreationMarketingBatchItems() {}, renderCreationMarketingBatchTiming() {},
    creationMarketingBatchStatusLabel: (value) => value,
    requestCreationMarketingBatchPlan: async (formData) => {
      requests.push(formData);
      const imageCount = Number(formData.get("imageCount")) || 1;
      return { plan: { imageCount, carouselImageCount: imageCount, items: Array.from({ length: imageCount }, (_, index) => ({ itemId: "item-" + (index + 1) })) }, marketingProgress: {} };
    },
    buildCreationQueuedSet: ({ effectivePlanOverride }) => structuredClone(effectivePlanOverride),
    enqueueCreationGeneration(job) {
      jobs.push(job);
      if (pauseAfterFirst && jobs.length === 1) pausePendingCreationMarketingBatch(scope.state.creation.marketingBatch);
      return { ...job, id: `direction-suite-${jobs.length}` };
    },
    nowIso: () => new Date().toISOString(), setCreationFeedback() {},
    compactErrorMessage: (value) => value, showError: (value) => errors.push(value),
  };
  vm.createContext(scope);
  vm.runInContext("let creationMarketingBatchSourceFormData = null; let creationMarketingBatchStarting = false; let creationMarketingBatchRequestController = null;", scope);
  for (const name of ["cloneCreationMarketingBatchFormData", "ensureCreationReferenceGenerationFilesReady", "buildCreationMarketingBatchRequestFormData", "runCreationMarketingBatchGeneration", "renderCreationMarketingBatchConfig"]) vm.runInContext(source(name), scope);
  return { scope, input, requests, jobs, errors };
}

test("批量顶部以可选设计方向输入替换说明", () => {
  const panel = html.match(/<section class="creation-marketing-batch-panel"[^]*?<\/section>/)?.[0];
  assert.ok(panel);
  assert.match(panel, /<span>设计方向<\/span>/);
  const input = panel.match(/<input[^>]*id="creationMarketingBatchDirectionInput"[^>]*>/)?.[0];
  assert.ok(input);
  assert.match(input, /type="text"/);
  assert.match(input, /placeholder="[^"]*滑雪[^"]*可留空[^"]*"/);
  assert.doesNotMatch(input, /\brequired\b/);
  assert.doesNotMatch(panel, /同时规划 2 个方案|每套独立随机 Agent 创作/);
  assert.match(app, /creationMarketingBatchDirectionInput: document\.querySelector\("#creationMarketingBatchDirectionInput"\)/);
  assert.doesNotMatch(source("buildCreationPlanPreviewFormData"), /creationMarketingBatchDirectionInput/);
});

test("方向去除首尾空白并随每套规划和入队快照传递", async () => {
  const view = harness("  滑雪  ");
  await view.scope.runCreationMarketingBatchGeneration();
  assert.deepEqual(view.errors, []);
  assert.equal(view.requests.length, 4);
  assert.equal(view.jobs.length, 4);
  for (const form of [...view.requests, ...view.jobs.map((job) => job.formData)]) {
    assert.equal(form.get("marketingSupplement"), "滑雪");
    assert.equal(form.get("productDescription"), view.input.productDescription);
  }
  assert.equal(view.scope.state.creation.marketingBatch.status, "completed");
});

test("批量图片数量同步到规划请求、平台图型数量和队列快照", async () => {
  const view = harness("滑雪");
  view.scope.refs.creationImageCountInput.value = "10";
  await view.scope.runCreationMarketingBatchGeneration();
  assert.equal(view.scope.state.creation.marketingBatch.requestedImageCount, 10);
  for (const form of view.requests) {
    assert.equal(form.get("imageCount"), "10");
    assert.equal(JSON.parse(form.get("platformSetOverrides")).imageCount, 10);
  }
  for (const job of view.jobs) assert.equal(job.formData.get("imageCount"), "10");
  assert.deepEqual(view.errors, []);
});

test("批量请求轮播图时拒绝只有 SKU 图的方案", async () => {
  const scope = {
    fetch: async () => new Response(JSON.stringify({ plan: { promptPlanningMode: "ai-batch", carouselImageCount: 0, items: [{ itemId: "sku", itemKind: "sku" }] } }), { headers: { "content-type": "application/json" } }),
    updateCreationMarketingProgress: (_previous, next) => next,
    deepFreezeCreationPlanValue: (value) => value,
    normalizeCreationMarketingBatchImageCount,
    getCreationSelectedImageCount: () => 10,
  };
  vm.createContext(scope);
  vm.runInContext(source("requestCreationMarketingBatchPlan"), scope);
  const formData = new FormData();
  formData.set("imageCount", "10");
  await assert.rejects(scope.requestCreationMarketingBatchPlan(formData, { status: "running" }, { status: "running" }, new AbortController().signal), /未收到可生成的轮播图位/);
});

test("每个方案的多份生成沿用各自位置，重试不依赖完成顺序", async () => {
  const { scope } = harness();
  const positions = [];
  scope.updateCreationMarketingProgress = () => ({});
  scope.fetch = async (_url, { body }) => {
    positions.push([body.get("marketingBatchSize"), body.get("marketingBatchPosition")]);
    throw new Error("已记录请求");
  };
  vm.runInContext(source("requestCreationMarketingBatchPlan"), scope);
  const batch = createCreationMarketingBatchState({ count: 2, copiesPerScheme: 2 });
  for (const [scheme, copy] of [[1, 0], [0, 0], [1, 1], [0, 1], [1, 0]]) {
    await assert.rejects(scope.requestCreationMarketingBatchPlan(new FormData(), batch.schemes[scheme], batch, new AbortController().signal, copy), /已记录请求/);
  }
  assert.deepEqual(positions, ["3", "1", "4", "2", "3"].map((position) => ["4", position]));
});

test("批量入队按每套通过的图型校验，下一套仍按原始选择规划", async () => {
  const { scope, requests, jobs } = harness();
  scope.refs.creationMarketingBatchCountInput.value = "1";
  const requested = ["hero", "product-detail", "effect-comparison", "size-capacity-fit", "spec-table", "usage-suggestion"];
  const firstAccepted = requested.filter((role) => role !== "effect-comparison");
  const buildForm = scope.buildCreationPlanPreviewFormData;
  scope.buildCreationPlanPreviewFormData = () => {
    const form = buildForm();
    form.set("imageCount", String(requested.length));
    form.set("selectedRoles", JSON.stringify(requested));
    return form;
  };
  scope.requestCreationMarketingBatchPlan = async (form) => {
    requests.push(form);
    const effectiveSelectedRoles = requests.length === 1 ? firstAccepted : requested;
    const imageCount = effectiveSelectedRoles.length;
    const inputFingerprint = creationMarketingInputFingerprint({ ...Object.fromEntries(form), imageCount, selectedRoles: effectiveSelectedRoles });
    return { plan: { carouselImageCount: imageCount, marketingPlan: { effectiveSelectedRoles, inputFingerprint } }, marketingProgress: {} };
  };
  await scope.runCreationMarketingBatchGeneration();

  assert.equal(requests.length, 2);
  assert.equal(jobs.length, 2);
  for (const [index, { formData, set }] of jobs.entries()) {
    assert.deepEqual(JSON.parse(requests[index].get("selectedRoles")), requested);
    assert.equal(requests[index].get("imageCount"), "6");
    assert.equal(formData.get("imageCount"), index === 0 ? "5" : "6");
    assert.deepEqual(JSON.parse(formData.get("selectedRoles")), index === 0 ? firstAccepted : requested);
    assert.equal(creationMarketingInputFingerprint(Object.fromEntries(formData)), set.marketingPlan.inputFingerprint);
  }
});

test("留空或仅有空白不附加方向且仍完成 AI 批量规划", async () => {
  for (const direction of ["", " \n\t "]) {
    const view = harness(direction);
    await view.scope.runCreationMarketingBatchGeneration();
    assert.deepEqual(view.errors, []);
    assert.equal(view.requests.length, 4);
    assert.equal(view.jobs.length, 4);
    assert.ok([...view.requests, ...view.jobs.map((job) => job.formData)].every((form) => !form.has("marketingSupplement")));
    assert.equal(view.scope.state.creation.marketingBatch.status, "completed");
  }
});

test("参考图准备期间保留启动时的商品资料、参考图、画质及设计方向", async () => {
  const { scope } = harness("滑雪");
  let currentName = "加热手套";
  scope.buildCreationPlanPreviewFormData = () => {
    const data = new FormData();
    data.set("productName", currentName);
    return data;
  };
  const original = new File(["glove original"], "product.png", { type: "image/png" });
  const compressed = new File(["glove compressed"], "product.png", { type: "image/png" });
  const prepared = Promise.withResolvers();
  scope.state.creationReferenceFiles = [{ file: original, generationFilePromise: prepared.promise }];
  const pending = scope.buildCreationMarketingBatchRequestFormData();
  currentName = "水杯";
  scope.refs.creationMarketingBatchDirectionInput.value = "露营";
  scope.refs.creationQualityInput.value = "low";
  scope.state.creationReferenceFiles = [{ file: new File(["bottle"], "product.png", { type: "image/png" }) }];
  prepared.resolve(compressed);
  const form = await pending;
  assert.equal(form.get("marketingSupplement"), "滑雪");
  assert.equal(form.get("productName"), "加热手套");
  assert.equal(form.get("quality"), "high");
  assert.equal(await form.get("referenceImages").text(), "glove compressed");
});

test("同套瞬时失败重试不丢失设计方向", async () => {
  const view = harness("滑雪");
  const request = view.scope.requestCreationMarketingBatchPlan;
  let failed = false;
  view.scope.runCreationMarketingBatch = (options) => runCreationMarketingBatch({ ...options, wait: async () => {} });
  view.scope.requestCreationMarketingBatchPlan = async (formData) => {
    assert.equal(formData.get("marketingSupplement"), "滑雪");
    if (!failed) { failed = true; throw new Error("HTTP 503 service unavailable"); }
    return request(formData);
  };
  await view.scope.runCreationMarketingBatchGeneration();
  assert.equal(view.scope.state.creation.marketingBatch.retryCount, 1);
  assert.equal(view.jobs.length, 4);
  assert.deepEqual(view.errors, []);
});

test("暂停继续保留原方向，新一轮才读取新输入", async () => {
  const view = harness("滑雪", { pauseAfterFirst: true });
  await view.scope.runCreationMarketingBatchGeneration();
  assert.equal(view.scope.state.creation.marketingBatch.status, "paused");
  view.scope.refs.creationMarketingBatchDirectionInput.value = "露营";
  view.scope.refs.creationImageCountInput.value = "10";
  await view.scope.runCreationMarketingBatchGeneration({ resume: true });
  assert.equal(view.requests.length, 4);
  assert.ok(view.requests.every((form) => form.get("marketingSupplement") === "滑雪" && form.get("imageCount") === "6"));
  assert.ok(view.jobs.every((job) => job.formData.get("marketingSupplement") === "滑雪"));
  await view.scope.runCreationMarketingBatchGeneration();
  assert.equal(view.requests.length, 8);
  assert.ok(view.requests.slice(4).every((form) => form.get("marketingSupplement") === "露营" && form.get("imageCount") === "10"));
  assert.equal(view.jobs[0].formData.get("marketingSupplement"), "滑雪");
  assert.deepEqual(view.errors, []);
});

test("方向随启动、运行和暂停锁定，完成或停止后恢复编辑", () => {
  const { scope } = harness("滑雪");
  for (const [status, expected] of [[null, false], ["queued", true], ["running", true], ["pausing", true], ["paused", true], ["completed", false], ["canceled", false]]) {
    scope.state.creation.marketingBatch = status ? createCreationMarketingBatchState({ count: 1 }) : null;
    if (status) scope.state.creation.marketingBatch.status = status;
    scope.renderCreationMarketingBatchConfig();
    assert.equal(scope.refs.creationMarketingBatchDirectionInput.disabled, expected, String(status));
  }
  vm.runInContext("creationMarketingBatchStarting = true;", scope);
  scope.renderCreationMarketingBatchConfig();
  assert.equal(scope.refs.creationMarketingBatchDirectionInput.disabled, true);
});

test("关键词进入规划上下文和指纹，作为可联想方向且遵守商品事实", () => {
  const { input } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  assert.equal(buildCreationMarketingContext({ ...input, marketingSupplement: "  滑雪  " }, base).user_supplement, "滑雪");
  assert.equal(buildCreationMarketingContext({ ...input, marketingSupplement: "  " }, base).user_supplement, "");
  assert.notEqual(creationMarketingInputFingerprint(input), creationMarketingInputFingerprint({ ...input, marketingSupplement: "滑雪" }));
  assert.match(CREATION_MARKETING_PLAN_INSTRUCTION, /设计方向/);
  assert.match(CREATION_MARKETING_PLAN_INSTRUCTION, /关联.*场景|场景.*关联/);
  assert.match(CREATION_MARKETING_PLAN_INSTRUCTION, /留空.*原有|为空.*自主/);
  assert.match(CREATION_MARKETING_PLAN_INSTRUCTION, /不能据此虚构商品功能、规格、配件或效果/);
});

test("夸张对比方向必须落实到逐图生图提示词，并遵守图型和事实边界", () => {
  const { input } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  const direction = "要很夸张的对比效果";
  assert.equal(buildCreationMarketingContext({ ...input, marketingSupplement: direction }, base).user_supplement, direction);
  const contrast = CREATION_MARKETING_PLAN_INSTRUCTION.split("\n").find((line) => line.startsWith("强反差对比："));
  assert.ok(contrast, "规划指令缺少专门的强反差设计要求");
  assert.match(contrast, /逐图.*prompt/);
  assert.match(contrast, /至少两种.*明暗.*冷暖.*动作.*效果/);
  assert.match(contrast, /遮住文字.*缩成缩略图/);
  assert.match(contrast, /不.*只.*换标签.*光效/);
  assert.match(contrast, /商品识别首图.*单主体.*分屏/);
  assert.match(contrast, /不.*虚构.*性能.*不.*贬损/);
});
