import test from "node:test";
import assert from "node:assert/strict";
import { applyCreationPlanEvidenceRequirements, buildCreationPlan, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";


import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { getCreationItemEvidenceRequirement } from "../lib/creation-item-requirements.mjs";

const BASE = Object.freeze({
  platform: "universal",
  imageCount: 18,
  industryTemplate: "general",
  productName: "heated gloves",
});

function carousel(plan) {
  return (plan.items || []).filter((item) => item.itemKind === "carousel");
}

function blockedTitles(plan) {
  return carousel(plan).filter((item) => item.evidenceBlocked).map((item) => item.title);
}

test("a spec table is blocked when no specification value is supplied", () => {
  const requirement = getCreationItemEvidenceRequirement({ role: "spec-table", dimensionLines: [] });
  assert.equal(requirement?.code, "specifications");
  assert.equal(getCreationItemEvidenceRequirement({ role: "spec-table", dimensionLines: ["Length 10 cm"] }), null);
});

test("variant showcase requires at least two confirmed choices", () => {
  assert.equal(getCreationItemEvidenceRequirement({ role: "series-showcase" })?.code, "variants");
  assert.equal(getCreationItemEvidenceRequirement({
    role: "series-showcase",
    skuSubjects: [{ id: "beige" }],
  })?.code, "variants");
  assert.equal(getCreationItemEvidenceRequirement({
    role: "series-showcase",
    productDescription: "available in beige and black",
  }), null);
  assert.equal(getCreationItemEvidenceRequirement({
    role: "series-showcase",
    sellingPoints: ["颜色：米色 / 黑色"],
  }), null);
});

test("appended SKU images require at least two sourced sellable variants", () => {
  assert.equal(getCreationItemEvidenceRequirement({
    role: "sku",
    skuSubjects: [{ id: "khaki", filenames: ["khaki.png"], colorNames: ["khaki"] }],
  })?.code, "variants");
  assert.equal(getCreationItemEvidenceRequirement({
    role: "sku",
    skuSubjects: [
      { id: "khaki", filenames: ["khaki.png"], colorNames: ["khaki"] },
      { id: "black", filenames: ["black.png"], colorNames: ["black"] },
    ],
  }), null);
});

test("package image requires an actual included-item list", () => {
  assert.equal(getCreationItemEvidenceRequirement({
    role: "accessory-gift",
    productDescription: "Heated gloves with a Type-C charging port",
  })?.code, "package");
  assert.equal(getCreationItemEvidenceRequirement({
    role: "accessory-gift",
    sellingPoints: ["Includes one USB charging cable and one storage pouch"],
  }), null);
  assert.equal(getCreationItemEvidenceRequirement({
    role: "accessory-gift",
    productInsights: { confirmedFacts: [{ id: "package", kind: "package", text: "包装内是一双手套" }] },
  }), null);
});

test("template planning retains all requested images with only a product name", () => {
  const plan = buildCreationPlan({ ...BASE });
  assert.equal(carousel(plan).length, 18);
  assert.deepEqual(blockedTitles(plan), []);
  assert.ok(carousel(plan).every((item) => item.prompt));
});

test("frozen submission and repair clear legacy evidence blocks", () => {
  const plan = buildCreationPlan({ ...BASE });
  const item = plan.items.find(({ role }) => role === "size-capacity-fit");
  Object.assign(item, { enabled: false, evidenceBlocked: true, evidenceRequirement: { code: "specifications" } });
  const submitted = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
  const repaired = applyCreationPlanEvidenceRequirements(plan);
  for (const candidate of [submitted, repaired]) {
    assert.deepEqual(blockedTitles(candidate), []);
    const restored = candidate.items.find(({ itemId }) => itemId === item.itemId);
    assert.equal(restored.enabled, true);
    assert.equal(restored.prompt, item.prompt);
    assert.equal(restored.evidenceRequirement, null);
  }
});

test("browser normalization keeps evidence flags and excluded work stays out of progress", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const source = app.slice(app.indexOf("function normalizeCreationItemForView("), app.indexOf("function normalizeCreationSetForView("));
  const progress = app.slice(app.indexOf("function getCreationProgressSummary("), app.indexOf("function canRepairCreationSet("));
  const context = vm.createContext({
    CREATION_PREVIEW_SLOTS: [], cloneCreationPlanValue: (value, fallback) => value ?? fallback,
    normalizeCreationGenerationSnapshotForView: () => ({}), normalizeCreationCoverageFields: () => ({}),
    getFiniteCreationImageCount: () => 4, getCreationSelectedImageCount: () => 4,
  });
  vm.runInContext(source + "\n" + progress, context);
  const blocked = context.normalizeCreationItemForView({ itemId: "size", role: "size-capacity-fit", evidenceBlocked: true, evidenceRequirement: { code: "specifications" }, status: "skipped" });
  assert.equal(blocked.evidenceBlocked, true);
  assert.equal(blocked.evidenceRequirement.code, "specifications");
  const summary = context.getCreationProgressSummary({ items: [blocked, { status: "completed" }] });
  assert.equal(summary.total, 1);
  assert.equal(summary.completed, 1);
  assert.equal(summary.skipped, 1);
});

test("analysis application preserves the user selected main image and its appearance note", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const source = app.slice(app.indexOf("function applyCreationReferenceAnalysisRecommendations()"), app.indexOf("function renderCreationReferenceAnalysis()"));
  const state = {
    creationReferenceFiles: [
      { id: "feature", file: { name: "feature.png" }, role: "feature" },
      { id: "main", file: { name: "main.png" }, role: "reference-product", roleManuallyEdited: true, note: "主图：手指覆盖状态和控制器位置必须保留" },
    ],
    creationReferenceAnalysis: {
      dirty: false,
      result: { recommendations: [
        { filename: "feature.png", role: "reference-product", note: "another appearance" },
        { filename: "main.png", role: "feature", note: "change finger openings" },
      ] },
    },
  };
  const context = vm.createContext({
    state, syncCreationReferenceGenerationCompressionProfiles() {}, applyCreationReferenceAnalysisProductNameSuggestion() {},
    refreshCreationAppliedReferencePlanningSignals() {}, syncCreationSelectedRolesToReferenceCoverage() {},
    buildCreationReferenceAnalysisAppliedFeedbackMessage() {}, setCreationReferenceAnalysisFeedback() {},
    renderCreationReferenceGrid() {}, renderCreationReferenceAnalysis() {},
  });
  vm.runInContext(source, context);
  context.applyCreationReferenceAnalysisRecommendations();
  assert.equal(state.creationReferenceFiles[1].role, "reference-product");
  assert.equal(state.creationReferenceFiles[1].note, "主图：手指覆盖状态和控制器位置必须保留");
  assert.equal(state.creationReferenceFiles.filter((item) => item.role === "reference-product").length, 1);
  assert.equal(state.creationReferenceAnalysis.applied, true);
});
