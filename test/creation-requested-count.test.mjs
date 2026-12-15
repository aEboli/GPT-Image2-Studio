import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { deepFreezeCreationPlanValue, resolveCreationSelectedRolesSubmission } from "../lib/creation-browser-plan-state.mjs";
import { buildCreationPlan } from "../lib/creation-planner.mjs";
import { buildCreationQueuedSet } from "../lib/creation-suite-queue.mjs";

async function createCountHarness({ selectedCount = 20, aiMarketing = true, platformSetOverrides = { imageCount: selectedCount } } = {}) {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const source = (name) => {
    const match = app.match(new RegExp(`function ${name}\\([^]*?\\r?\\n\\}`));
    assert.ok(match, `${name} must exist`);
    return match[0];
  };
  let frozenPayload = { values: { platformSetOverrides } };
  const scope = {
    FormData, JSON, structuredClone,
    state: { creation: {}, creationReferenceAnalysis: {}, creationReferenceFiles: [], clientSessionId: "count-test" },
    refs: Object.fromEntries(Object.entries({
      creationImageCountInput: String(selectedCount), creationProductNameInput: "手套",
      creationProductDescriptionInput: "", creationIndustryTemplateInput: "general",
      creationOutputFormatInput: "png", creationRatioInput: "1:1", creationSizeInput: "1024x1024",
    }).map(([key, value]) => [key, { value }])),
    normalizeCreationEffectivePlanForBrowser: (plan) => structuredClone(plan),
    deepFreezeCreationPlanValue, resolveCreationSelectedRolesSubmission,
    setFrozenCreationPlatformPayload(plan) { frozenPayload = { values: { platformSetOverrides: plan.platformSetOverrides || {} } }; },
    getFrozenCreationPlatformPayload: () => frozenPayload,
    setCreationImageCountValue(count) { scope.refs.creationImageCountInput.value = String(count); },
    syncCreationControlsFromEffectivePlan() {}, syncCreationSkuGenerationControl() {},
    getFrozenCreationEffectivePlan: () => scope.state.creation.effectivePlan,
    getCreationSelectedLanguage: () => ({ value: "zh-CN" }),
    getCreationSelectedRoles: () => [],
    getCreationSelectedImageCount: () => Number(scope.refs.creationImageCountInput.value),
    getCreationPlanPreviewImageCount: () => scope.getCreationSelectedImageCount(),
    isCreationInfographicRebuildRequired: () => scope.getCreationSelectedImageCount() === 0,
    getCreationSelectedDimensionUnitMode: () => "original",
    getSelectedReasoningEffort: () => "high",
    getCreationSelectedPlatform: () => ({ value: "universal" }),
    resolveCreationReferenceAnalysisContextCategoryValue: () => "general",
    buildCreationReferenceRolePayload: () => [], buildCreationSkuSubjectPayload: () => [],
    getCreationSelectedSkuGenerationRule: () => ({ value: "single" }),
    appendFrozenCreationPlatformPayload(data) { data.set("platformSetOverrides", JSON.stringify(frozenPayload.values.platformSetOverrides)); },
    isCreationAiMarketingEnabled: () => aiMarketing,
    normalizeOutputFormat: (value) => value,
    getSelectedImageQuality: () => "auto",
    appendCurrentConfigToFormData() {},
  };
  vm.createContext(scope);
  vm.runInContext(["hydrateCreationEffectivePlan", "appendCreationCarouselTextPolicy", "buildCreationPlanPreviewFormData", "buildCreationFormData"].map(source).join("\n"), scope);
  return { scope, app };
}

test("partial Creation previews preserve the requested count and generate only frozen valid tasks", async () => {
  const { scope, app } = await createCountHarness();
  const plan = {
    promptPlanningMode: "ai-batch", imageCount: 15, carouselImageCount: 15,
    platformSetOverrides: { imageCount: 15 },
    marketingPlan: { validation: { requestedCount: 20, acceptedCount: 15, missingCount: 5 } },
    items: Array.from({ length: 15 }, (_, index) => ({ itemId: `ai-${index + 1}`, itemKind: "carousel" })),
  };
  const previewSource = app.match(/async function previewCreationPlan\([^]*?\r?\n\}/)?.[0];
  const hydrationCall = previewSource?.match(/hydrateCreationEffectivePlan\(plan[^;]*\)/)?.[0];
  assert.ok(hydrationCall);
  scope.plan = plan;
  vm.runInContext(hydrationCall, scope);
  assert.equal(scope.refs.creationImageCountInput.value, "20");
  assert.equal(scope.state.creation.effectivePlan.items.length, 15);
  assert.equal(scope.state.creation.planDirty, false);
  assert.equal(scope.buildCreationPlanPreviewFormData().get("imageCount"), "20", "replanning still requests the user's selected count");
  const data = scope.buildCreationFormData();
  assert.equal(data.get("imageCount"), "15", "generation uses the existing effective-count fingerprint");
  assert.equal(JSON.parse(data.get("effectivePlan")).items.length, 15);
  const queued = buildCreationQueuedSet({
    getFrozenCreationEffectivePlan: scope.getFrozenCreationEffectivePlan,
    getCreationSelectedDimensionUnitMode: scope.getCreationSelectedDimensionUnitMode,
    getCreationSelectedLanguage: scope.getCreationSelectedLanguage,
    getCreationSelectedPlatform: scope.getCreationSelectedPlatform,
    getCreationSelectedScenario: () => ({ value: "standard" }),
    getCreationSelectedIndustryTemplate: () => ({ value: "general" }),
    getCreationSelectedRoles: scope.getCreationSelectedRoles,
    getCreationSelectedSkuGenerationRule: scope.getCreationSelectedSkuGenerationRule,
    buildCreationReferenceRolePayload: scope.buildCreationReferenceRolePayload,
    buildCreationSkuSubjectPayload: scope.buildCreationSkuSubjectPayload,
    normalizeCreationSkuBundleCountForPayload: Number,
    formatCreationDimensionUnitModeLabel: (value) => value,
    normalizeSet: (value) => value,
    refs: scope.refs,
  });
  assert.equal(queued.imageCount, 15);
  assert.equal(queued.items.length, 15);
  assert.equal(queued.effectivePlan.items.length, 15);
  assert.equal(scope.refs.creationImageCountInput.value, "20", "queue submission preserves the selection");
});

test("重新规划保留手选图型的原始位置，生成只提交本套通过的图型", async () => {
  const { scope } = await createCountHarness({ selectedCount: 6 });
  const requested = ["hero", "product-detail", "effect-comparison", "size-capacity-fit", "spec-table", "usage-suggestion"];
  const accepted = requested.filter((role) => role !== "effect-comparison");
  scope.state.creationRoleSelectionManuallyEdited = true;
  scope.getCreationSelectedRoles = () => requested;
  scope.hydrateCreationEffectivePlan({
    promptPlanningMode: "ai-batch", carouselImageCount: 5, platformSetOverrides: { imageCount: 5 },
    marketingPlan: { selectedRoles: requested, effectiveSelectedRoles: accepted },
  }, { preserveImageCount: true });

  const preview = scope.buildCreationPlanPreviewFormData();
  assert.equal(preview.get("imageCount"), "6");
  assert.deepEqual(JSON.parse(preview.get("selectedRoles")), requested);
  const generation = scope.buildCreationFormData();
  assert.equal(generation.get("imageCount"), "5");
  assert.deepEqual(JSON.parse(generation.get("selectedRoles")), accepted);
});

test("explicit record hydration still restores saved counts including zero", async () => {
  for (const count of [0, 15, 20]) {
    const { scope } = await createCountHarness();
    scope.hydrateCreationEffectivePlan({ imageCount: count, carouselImageCount: count, items: [] });
    assert.equal(scope.refs.creationImageCountInput.value, String(count));
  }
});

test("普通规划使用表单选择的 0 张，并允许从旧的 0 张覆盖切回普通套图", async () => {
  for (const [selectedCount, platformSetOverrides] of [[0, {}], [0, { imageCount: 18 }], [6, { imageCount: 0 }]]) {
    const { scope } = await createCountHarness({ selectedCount, platformSetOverrides, aiMarketing: false });
    scope.refs.creationSkuGenerationEnabledInput = { checked: false };
    scope.buildCreationReferenceRolePayload = () => [{ index: 1, filename: "dimensions.png", role: "dimensions" }];
    const request = scope.buildCreationPlanPreviewFormData();
    assert.equal(request.get("imageCount"), String(selectedCount));
    const plan = buildCreationPlan(Object.fromEntries(request));
    assert.equal(plan.carouselImageCount, selectedCount);
    if (selectedCount === 0) {
      assert.equal(plan.infographicRebuildEnabled, true);
      assert.equal(plan.infographicRebuildCount, 1);
      assert.equal(plan.totalPlannedItemCount, 1);
      assert.deepEqual(plan.items.map((item) => item.itemKind), ["infographic-rebuild"]);
      assert.equal(plan.slots.filter((slot) => slot.enabled !== false).length, 0);
      scope.hydrateCreationEffectivePlan(plan, { preserveImageCount: true });
      const generation = scope.buildCreationFormData();
      assert.equal(generation.get("imageCount"), "0");
      assert.equal(JSON.parse(generation.get("effectivePlan")).carouselImageCount, 0);
    }
  }
});
