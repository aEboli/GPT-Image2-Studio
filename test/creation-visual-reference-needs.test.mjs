import assert from "node:assert/strict";
import test from "node:test";
import { applyCreationMarketingPlan, buildCreationMarketingContext, CREATION_MARKETING_PLAN_INSTRUCTION, CREATION_MARKETING_REPAIR_INSTRUCTION } from "../lib/creation-marketing-plan.mjs";
import { buildCreationPlan, buildCreationSubmittedPlan, applyCreationPlanEvidenceRequirements } from "../lib/creation-planner.mjs";
import { buildCreationItemReferenceImages, buildCreationGenerationReferenceImageLabels } from "../lib/creation-reference-labels.mjs";
import { auditCreationMarketingQuality, createCreationMarketingBatchReview, finalizeCreationMarketingQuality } from "../lib/creation-marketing-quality.mjs";
import { normalizeCreationSetManifest } from "../lib/creation-store.mjs";
import { buildCreationRepairPlan, selectCreationRepairItems } from "../lib/creation-repair.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";
import { gloveAnalysisInput } from "./fixtures/creation-glove-insights.mjs";
import { requestCreationMarketingPlan } from "../lib/creation-marketing-agent.mjs";

function fixture(imageType = "clean-catalog-main") {
  const { input, payload } = marketingPlanFixture(4);
  input.referenceImageRoles.push(
    { index: 2, filename: "control.png", role: "material", note: "显示窗和按键细节" },
    { index: 3, filename: "operation.png", role: "feature", note: "露指操作资料" },
  );
  input.productInsights.confirmed_facts.find((fact) => fact.id === "control").reference_indexes = [2];
  input.productInsights.confirmed_facts.find((fact) => fact.id === "fingers").reference_indexes = [3];
  Object.assign(payload.items[0], {
    image_type: imageType, reference_indexes: [1, 2, 3],
    prompt: "冬季装备台上拍摄卡其色手套，无新增文字，保留真实外观。",
  });
  const base = buildCreationPlan(input);
  const images = ["gloves.png", "control.png", "operation.png"].map((filename, index) => ({
    filename, referenceIndex: index + 1, buffer: Buffer.from(filename), base64: Buffer.from(filename).toString("base64"), mimeType: "image/png", byteLength: 100_000,
  }));
  const apply = () => applyCreationMarketingPlan(base, payload, { count: 4, referenceCount: 3, primaryIndex: 1, referenceImages: images });
  return { base, payload, images, apply };
}

test("white product tasks retain provenance without attaching every linked fact source", () => {
  const { base, images, apply } = fixture();
  const plan = apply();
  const item = plan.items[0];
  assert.deepEqual(item.marketingAssignment.referenceIndexes, [1]);
  assert.deepEqual(base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes, [2]);
  assert.ok(item.marketingAssignment.factIds.includes("control"));
  assert.deepEqual(buildCreationItemReferenceImages(item, images, plan.referenceImageRoles).map((image) => image.referenceIndex), [1]);
});

test("verified text parameters do not force information cards into generation", () => {
  const { base, payload, apply } = fixture("spec-table");
  Object.assign(payload.items[0], { audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], fact_ids: ["runtime", "battery"] });
  base.productInsights.confirmedFacts.find((fact) => fact.id === "runtime").referenceIndexes = [2, 3];
  const item = apply().items[0];
  assert.deepEqual(item.marketingAssignment.referenceIndexes, [1]);
  assert.ok(item.marketingAssignment.factIds.includes("runtime"));
});

test("automatic storyboard information pages keep parameter facts without attaching marketing cards", () => {
  const { base, payload, images } = fixture();
  const battery = base.productInsights.confirmedFacts.find((fact) => fact.id === "battery");
  Object.assign(battery, { kind: "spec", text: "标示容量 3000 mAh", referenceIndexes: [3] });
  const row = payload.items[1];
  Object.assign(row, {
    image_type: "spec-table", audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
    prompt: '左侧用画布标注 3000 mAh，右侧是完整单只手套。标语："核对标示容量"。',
    fact_ids: ["battery"],
    reference_needs: [{ reference_index: 3, purpose: "detail", fact_ids: ["battery"], reason: "容量标示和参考卡片样式" }],
  });
  Object.assign(row.creative_brief, { visual_form: "information-layout", text_density: "structured", effect_visual: "" });
  const apply = () => applyCreationMarketingPlan(base, payload, {
    count: 4, referenceCount: 3, primaryIndex: 1, referenceImages: images, storyboardStart: { sourceIndex: 2 },
  });
  const plan = apply();
  const item = plan.items[1];
  assert.equal(item.marketingAssignment.suitePage, "information");
  assert.deepEqual(item.referenceSelection.referenceIndexes, [1]);
  assert.deepEqual(plan.productInsights.confirmedFacts.find((fact) => fact.id === "battery").referenceIndexes, [3]);
  assert.match(item.prompt, /3000 mAh/);
  assert.match(item.prompt, /CAPACITY LABEL:.*once as flat typography.*free of tag edges, strings, shadows, icons and any physical prop/u);
  assert.match(item.prompt, /scope qualification on a separate readable line immediately below the value/u);
  assert.ok(item.prompt.indexOf("CAPACITY LABEL:") < item.prompt.indexOf(row.prompt));
  assert.doesNotMatch(item.prompt, /If only a value or label is assigned, use that label alone/u);
  assert.match(item.prompt, /Do not add generic headlines, benefit taglines, temperature badges/u);

  battery.kind = "function";
  assert.match(apply().items[1].prompt, /CAPACITY LABEL:.*once as flat typography/u);

  row.fact_ids.push("fingers");
  row.reference_needs.push({ reference_index: 3, purpose: "state", fact_ids: ["fingers"], reason: "展示已知的实际露指状态" });
  assert.deepEqual(apply().items[1].referenceSelection.referenceIndexes, [1, 3]);
  base.productInsights.confirmedFacts.push({
    id: "phone-contact", kind: "usage", text: "裸露食指接触手机屏幕。", referenceIndexes: [3],
  });
  assert.match(apply().items[1].prompt, /Leave the reference's phone and its touchscreen outside the frame/u);
  const capacityPrompt = row.prompt;
  row.prompt = "裸露食指接触手机屏幕。" + row.prompt;
  assert.doesNotMatch(apply().items[1].prompt, /Leave the reference's phone/u);
  row.prompt = capacityPrompt;

  base.referenceImageRoles.find(({ index }) => index === 3).role = "dimensions";
  Object.assign(battery, { kind: "spec", text: "标准 22 cm × 11 cm，加大 24 cm × 12 cm" });
  Object.assign(row, {
    image_type: "dimension-fit",
    prompt: '两列对比标准码 22 cm × 11 cm 与加大码 24 cm × 12 cm。标语："对照两种尺码"。',
    fact_ids: ["battery"],
    reference_needs: [{ reference_index: 3, purpose: "detail", fact_ids: ["battery"], reason: "核对标准和加大尺码数值" }],
  });
  const dimensionPlan = apply();
  assert.deepEqual(dimensionPlan.items[1].referenceSelection.referenceIndexes, [1]);
  assert.match(dimensionPlan.items[1].prompt, /MEASUREMENT LAYOUT:.*render each value once.*Keep the assigned sample arrangement/u);
  assert.match(dimensionPlan.items[1].prompt, /22 cm × 11 cm.*24 cm × 12 cm/u);
  assert.deepEqual(dimensionPlan.productInsights.confirmedFacts.find(({ id }) => id === "battery").referenceIndexes, [3]);
  row.reference_needs[0].purpose = "variant";
  assert.deepEqual(apply().items[1].referenceSelection.referenceIndexes, [1]);

  const dimensionPrompt = row.prompt;
  row.image_type = "detail-macro";
  row.prompt = "佩戴标准码，单只手套的腕口特写，展示腕口和袖缘的相对位置。";
  assert.deepEqual(apply().items[1].referenceSelection.referenceIndexes, [1]);
  battery.kind = "appearance";
  assert.match(apply().marketingPlan.validation.removedItems[0].reason, /当前画面不需要额外款式视觉来源/u);
  row.image_type = "dimension-fit";
  row.prompt = dimensionPrompt;

  assert.deepEqual(apply().items[1].referenceSelection.referenceIndexes, [1, 3]);
  battery.kind = "spec";
  row.fact_ids.push("fingers");
  row.reference_needs.push({ reference_index: 3, purpose: "state", fact_ids: ["fingers"], reason: "核对尺码图确实展示的露指状态" });
  assert.deepEqual(apply().items[1].referenceSelection.referenceIndexes, [1, 3]);
});

test("automatic size variants omit the chart attachment when its layout is posed as a detail", () => {
  const { base, payload, images } = fixture();
  base.referenceImageRoles.find(({ index }) => index === 3).role = "dimensions";
  base.productInsights.confirmedFacts.push(
    { id: "sizes", kind: "spec", text: "标准款 22 cm × 11 cm，加大款 24 cm × 12 cm", referenceIndexes: [3] },
    { id: "chart-view", kind: "appearance", text: "尺码图每档两只，一只掌面、一只背面，背面均有控制器", referenceIndexes: [3] },
  );
  const row = payload.items[1];
  Object.assign(row, {
    image_type: "variant-comparison",
    audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
    fact_ids: ["sizes", "chart-view"],
    reference_needs: [{ reference_index: 3, purpose: "detail", fact_ids: ["chart-view"], reason: "核对两个尺码的轮廓比例" }],
    prompt: "标准和加大各一只，共两只，均背面朝上，沿袖口对齐。画布无新增文字。",
  });
  Object.assign(row.creative_brief, {
    visual_form: "variant-layout", text_density: "none", effect_visual: "",
  });
  const apply = () => applyCreationMarketingPlan(base, payload, {
    count: 4, referenceCount: 3, primaryIndex: 1, referenceImages: images, storyboardStart: { slot: 2, sourceIndex: 2 },
  });
  const plan = apply();
  const item = plan.items[1];
  assert.equal(item.imageType, "variant-comparison");
  assert.deepEqual(item.referenceSelection.referenceIndexes, [1]);
  assert.ok(item.marketingAssignment.factIds.includes("sizes"));
  assert.deepEqual(plan.productInsights.confirmedFacts.find(({ id }) => id === "sizes").referenceIndexes, [3]);
  row.reference_needs[0].purpose = "view";
  assert.deepEqual(apply().items[1].referenceSelection.referenceIndexes, [1, 3]);
});

test("twenty-image suite uses up to four information pages after a contextual text-free effect main", () => {
  const { base, images } = fixture();
  const { payload } = marketingPlanFixture(20);
  for (const row of payload.items) {
    row.image_type = "generic-hero";
    row.creative_brief.visual_form = "product-photograph";
    row.creative_brief.text_density = "minimal";
  }
  const main = payload.items[0];
  main.image_type = "ownership-atmosphere";
  main.creative_brief.visual_form = "commercial-cg";
  main.creative_brief.text_density = "none";
  main.creative_brief.effect_visual = "在完好的手套周围展示有依据的暖色热流示意";
  main.fact_ids.push("heat");
  const creative = payload.items[7];
  creative.image_type = "detail-macro";
  creative.prompt += '画布标语原文："按键位置，一眼看清"。';
  creative.fact_ids.push("runtime");
  base.productInsights.confirmedFacts.find((fact) => fact.id === "runtime").referenceIndexes = [3];
  creative.reference_needs = [{ reference_index: 3, purpose: "detail", fact_ids: ["runtime"], reason: "参数说明" }];
  const apply = () => applyCreationMarketingPlan(base, payload, { count: 20, referenceCount: 3, primaryIndex: 1, referenceImages: images });
  const plan = apply();
  assert.equal(plan.imageCount, 20);
  assert.equal(plan.items[0].textPolicy, "none");
  assert.match(plan.items[0].prompt, /simple setting with materials and lighting/);
  assert.ok(plan.items[0].prompt.includes(main.creative_brief.effect_visual));
  assert.doesNotMatch(plan.items[0].prompt, /Render the exact on-image headline/);
  assert.ok(plan.items.slice(1).every((item) => item.marketingAssignment.suitePage === "creative"));
  const attachments = (item) => buildCreationItemReferenceImages(item, images, plan.referenceImageRoles).map((image) => image.referenceIndex);
  assert.deepEqual(attachments(plan.items[7]), [1]);
  assert.match(plan.items[7].prompt, /"按键位置，一眼看清"/);
  assert.match(plan.items[7].prompt, /Render the exact on-image headline in zh-CN/);

  for (const row of payload.items.slice(1, 6)) row.creative_brief.visual_form = "information-layout";
  creative.reference_needs.push({ reference_index: 2, purpose: "detail", fact_ids: ["control"], reason: "辨认实物按键" });
  const withInformation = apply();
  assert.deepEqual(withInformation.items.slice(1).map((item) => item.marketingAssignment.suitePage), [...Array(4).fill("information"), ...Array(15).fill("creative")]);
  assert.match(withInformation.items[1].prompt, /real product.*short factual caption/);
  assert.deepEqual(attachments(withInformation.items[7]), [1, 2]);
});

test("short suites offer all free captioned positions after the main without a quota", () => {
  const { input } = marketingPlanFixture(8);
  const { base, images } = fixture();
  const context = buildCreationMarketingContext({ ...input, selectedRoles: ["", "multi-angle"] }, base, images);
  assert.deepEqual(context.suite_content.information_slots, [3, 4, 5, 6, 7, 8]);
  assert.equal(context.suite_content.max_information_pages, 4);
});

test("initial and repair instructions ask for complete functional coverage and exact localized on-image slogans", () => {
  assert.match(CREATION_MARKETING_PLAN_INSTRUCTION, /functional_proofs 覆盖 quality_requirements\.primaryFunctionFactIds/);
  for (const instruction of [CREATION_MARKETING_PLAN_INSTRUCTION, CREATION_MARKETING_REPAIR_INSTRUCTION]) {
    assert.match(instruction, /核心功能.*可见/u);
    assert.match(instruction, /标语原文.*prompt/);
    assert.match(instruction, /首图.*背景.*无新增文字|首图.*背景.*不新增文字/);
  }
});

test("a macro takes one sufficient visual source and stops after coverage", () => {
  const { base, payload, apply } = fixture("detail-macro");
  Object.assign(payload.items[0], { audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], fact_ids: ["control"] });
  base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes = [2, 3];
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 2]);
  base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes = [1, 2, 3];
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1]);
});

test("explicit visual needs keep unique details and reject unknown provenance", () => {
  const { base, payload, apply } = fixture("scene-application");
  payload.items[0].reference_needs = [{ reference_index: 2, purpose: "detail", fact_ids: ["control"], reason: "主体图无法辨认的按键结构" }];
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 2]);
  base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes = [2, 3];
  payload.items[0].reference_needs.push({ reference_index: 3, purpose: "detail", fact_ids: ["control"], reason: "主体图无法辨认的按键结构" });
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 2]);
  payload.items[0].reference_needs.pop();
  payload.items[0].reference_needs[0].fact_ids = ["heat"];
  assert.throws(() => applyCreationMarketingPlan(fixture().base, payload, { count: 4, referenceCount: 3, primaryIndex: 1, allowPartial: false }), /视觉|来源|reference_needs/u);
});

test("a visual need completes an omitted item fact only when its source matches the analysis", () => {
  const { payload, apply } = fixture("detail-macro");
  const row = payload.items[0];
  Object.assign(row, { fact_ids: ["appearance"], audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [] });
  row.reference_needs = [{ reference_index: 2, purpose: "detail", fact_ids: ["control"], reason: "核对主主体未显示的圆钮细节" }];

  const resolved = apply();
  assert.equal(resolved.imageCount, 4);
  assert.deepEqual(resolved.items[0].marketingAssignment.factIds, ["appearance", "control"]);
  assert.deepEqual(resolved.items[0].referenceSelection.referenceIndexes, [1, 2]);

  row.reference_needs[0].reference_index = 3;
  const invalid = apply();
  assert.equal(invalid.imageCount, 3);
  assert.match(invalid.marketingPlan.validation.removedItems[0].reason, /视觉参考的用途或事实来源无效/u);
});

test("necessary views are not subject to a fixed eight-image cap", () => {
  const { base, payload } = fixture("multi-angle");
  payload.items = [payload.items[0]];
  Object.assign(payload.items[0], { audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], fact_ids: [], reference_indexes: [] });
  payload.items[0].reference_needs = [];
  for (let index = 1; index <= 9; index += 1) {
    const id = "view-" + index;
    base.productInsights.confirmedFacts.push({ id, text: "来源确认的独立视面" + index, kind: "appearance", source: "reference", referenceIndexes: [index] });
    payload.items[0].fact_ids.push(id);
    payload.items[0].reference_needs.push({ reference_index: index, purpose: "view", fact_ids: [id], reason: "独立可见视面" + index });
  }
  const item = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 9, primaryIndex: 1 }).items[0];
  assert.deepEqual(item.marketingAssignment.referenceIndexes, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("one compound fact may need distinct visual details or opening states", () => {
  const { base, payload, apply } = fixture("detail-macro");
  base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes = [2, 3];
  payload.items[0].reference_needs = [
    { reference_index: 2, purpose: "detail", fact_ids: ["control"], reason: "显示窗数字与表面归属" },
    { reference_index: 3, purpose: "detail", fact_ids: ["control"], reason: "另一张图才看清的按键边缘结构" },
  ];
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 2, 3]);
  payload.items[0].reference_needs[0].purpose = payload.items[0].reference_needs[1].purpose = "state";
  payload.items[0].reference_needs[0].reason = "来源支持的开启状态";
  payload.items[0].reference_needs[1].reason = "来源支持的闭合状态";
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 2, 3]);
});

test("identical bytes share a reference while same names with different bytes remain distinct", () => {
  const { base, payload, images, apply } = fixture("detail-macro");
  Object.assign(payload.items[0], { audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], fact_ids: ["appearance", "control"] });
  payload.items[0].reference_needs = [{ reference_index: 2, purpose: "detail", fact_ids: ["control"], reason: "控制器近景" }];
  images[1].buffer = images[0].buffer;
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1]);
  images[1].buffer = Buffer.from("unique-control-detail");
  images[1].filename = images[0].filename;
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 2]);
  assert.deepEqual(base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes, [2]);
});

test("unique visual evidence beyond the byte budget is rejected instead of dropped", () => {
  const { payload, images, base } = fixture("detail-macro");
  payload.items[0].reference_needs = [{ reference_index: 2, purpose: "detail", fact_ids: ["control"], reason: "必要按钮细节" }];
  images[1].byteLength = 7 * 1024 * 1024;
  assert.throws(() => applyCreationMarketingPlan(base, payload, {
    count: 4, referenceCount: 3, primaryIndex: 1, referenceImages: images, allowPartial: false,
  }), /预算/u);
});

test("new references and final prompts remain frozen through storage and repair", () => {
  const { apply, images } = fixture();
  const plan = apply();
  plan.marketingPlan.primaryReferenceIndex = 1;
  const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
  const stored = normalizeCreationSetManifest({ ...plan, setId: "minimal-reference-test", effectivePlan: frozen });
  for (const candidate of [frozen, stored, buildCreationRepairPlan(stored)]) {
    assert.deepEqual(candidate.items[0].referenceSelection, plan.items[0].referenceSelection);
    assert.equal(candidate.items[0].prompt, plan.items[0].prompt);
    assert.deepEqual(buildCreationItemReferenceImages(candidate.items[0], images, plan.referenceImageRoles).map((image) => image.referenceIndex), [1]);
  }
});

test("legacy frozen assignments retain the original reference list", () => {
  const { base, images } = fixture();
  const item = { itemId: "legacy", prompt: "历史冻结提示词", marketingAssignment: { referenceIndexes: [1, 2, 3] } };
  assert.deepEqual(buildCreationItemReferenceImages(item, images, base.referenceImageRoles), images);
});

function repeatedGripPlan() {
  const { base, payload, apply } = fixture();
  for (const [index, goal, evidence] of [[0, "确认骑行佩戴稳固", "袖口贴合"], [2, "确认按钮操作方便", "手背控制按钮"]]) {
    payload.items[index].image_type = "scene-application";
    payload.items[index].marketing_goal = goal;
    Object.assign(payload.items[index].creative_brief, {
      scene: "冬季城市摩托车通勤", action: "戴手套握住摩托车车把",
      framing: "手部与车把的近景", evidence_focus: evidence, new_information: goal, visual_form: "use-scene",
    });
  }
  return { base, plan: apply() };
}

test("different selling points cannot hide the same grip and framing", () => {
  const { plan } = repeatedGripPlan();
  const issues = auditCreationMarketingQuality(plan).issues;
  assert.ok(issues.some((issue) => issue.code === "duplicate-task" && issue.confidence === "high"));
  plan.items[2].marketingAssignment.creativeBrief.visual_form = "macro-evidence";
  plan.items[2].marketingAssignment.creativeBrief.framing = "单独按钮微距";
  assert.equal(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "duplicate-task"), false);
});

test("current warnings preserve delivery and previous frozen exclusions can be regenerated", () => {
  const { plan } = repeatedGripPlan();
  const final = finalizeCreationMarketingQuality(plan, auditCreationMarketingQuality(plan));
  const repeated = final.marketingPlan.quality.issues.find((issue) => issue.code === "duplicate-task");
  assert.equal(repeated.severity, "warning");
  const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(final) });
  assert.equal(frozen.imageCount, 4);
  assert.equal(frozen.items.find((item) => item.itemId === repeated.itemId).enabled, true);
  frozen.marketingPlan.quality.blockedItemIds = [repeated.itemId];
  const historical = applyCreationPlanEvidenceRequirements(frozen);
  const blocked = historical.items.find((item) => item.itemId === repeated.itemId);
  assert.equal(blocked.evidenceBlocked, false);
  assert.deepEqual(selectCreationRepairItems({ items: [blocked] }, { itemId: blocked.itemId }), [blocked]);
});

test("selected labels keep original upload identities and explain each visual purpose", () => {
  const { payload, images, apply } = fixture("scene-application");
  payload.items[0].reference_needs = [{ reference_index: 3, purpose: "state", fact_ids: ["fingers"], reason: "本图必要的露指状态" }];
  const plan = apply();
  const item = plan.items[0];
  item.contentAssignment.referenceSources.find((source) => source.index === 3).note = "裸露的食指指尖直接接触手机屏幕";
  const selected = buildCreationItemReferenceImages(item, images, plan.referenceImageRoles);
  const labels = buildCreationGenerationReferenceImageLabels(selected, plan.referenceImageRoles, item);
  assert.equal(labels.length, 2);
  assert.match(labels[0], /Product identity/u);
  assert.match(labels[1], /^Reference 3:/u);
  assert.match(labels[1], /Visual purpose: 本图必要的露指状态/u);
  assert.match(labels[1], /Match the shape, attachment and folded or stowed position/u);
  assert.match(labels[1], /retain the observed resting state/u);
  assert.match(labels[1], /Use the shot prompt for the gesture, props and counts of hands and products/u);
  assert.doesNotMatch(labels[1], /手机屏幕/u);
  assert.doesNotMatch(labels.join(" "), /Reference 2:/u);
});

test("batch finds a repeated supporting picture beyond the default key slots", () => {
  const prior = applyCreationMarketingPlan(buildCreationPlan(marketingPlanFixture(8).input), marketingPlanFixture(8).payload, { count: 8, referenceCount: 1, primaryIndex: 1 });
  const current = structuredClone(prior);
  current.marketingPlan.suiteStrategy.coreBuyingReason = "购买前核对手套外侧缝线的做工";
  for (const [index, item] of current.items.entries()) {
    item.prompt = "新的独立取景 " + String.fromCharCode(65 + index);
    item.marketingAssignment.creativeBrief = { scene: "新场景", action: "新动作 " + String.fromCharCode(65 + index), framing: "现场全景" };
  }
  for (const [plan, action, scene, framing, prompt] of [
    [prior, "La main serre le guidon", "Rue urbaine", "Plan rapproché", "Une main gantée serre le guidon du vélo. Le contrôleur au poignet reste visible."],
    [current, "戴手套握住车把", "自行车停车点", "手部近景", "近景拍摄黑色手套握住自行车车把，清楚呈现手背控温器。"],
  ]) {
    const item = plan.items[7];
    item.marketingAssignment.creativeBrief = { visual_form: "use-scene", action, scene, framing };
    item.referenceSelection.referenceIndexes = [1, 3];
    item.prompt = prompt;
  }
  const review = createCreationMarketingBatchReview();
  review.accept(prior, "prior");
  assert.ok(review.recent("current")[0].other_use_actions.includes("La main serre le guidon"));
  assert.deepEqual(review.audit(current, "current").map(({ itemId }) => itemId), ["ai-8"]);
  assert.deepEqual(review.audit(current, "current", new Set(["ai-8"])), []);
  current.items[7].marketingAssignment.creativeBrief.framing = "人物与整段路面全景";
  assert.deepEqual(review.audit(current, "current"), []);
});

test("new creative scenes use old marketing images only for necessary visual evidence", () => {
  const { base, payload, apply } = fixture("scene-application");
  base.referenceImageRoles[2].role = "scene";
  const runtime = base.productInsights.confirmedFacts.find((fact) => fact.id === "runtime");
  runtime.referenceIndexes = [3];
  const row = payload.items[0];
  row.fact_ids.push("runtime");
  row.reference_needs = [{ reference_index: 3, purpose: "detail", fact_ids: ["runtime"], reason: "续航参数来源" }];
  const plan = apply();
  assert.deepEqual(plan.items[0].referenceSelection.referenceIndexes, [1]);
  assert.ok(plan.items[0].marketingAssignment.factIds.includes("runtime"));
  assert.deepEqual(plan.productInsights.confirmedFacts.find((fact) => fact.id === "runtime").referenceIndexes, [3]);

  row.reference_needs = [{ reference_index: 3, purpose: "state", fact_ids: ["fingers"], reason: "实物盖片开启时的露指状态" }];
  assert.deepEqual(apply().items[0].referenceSelection.referenceIndexes, [1, 3]);
  base.productInsights.confirmedFacts.find((fact) => fact.id === "fingers").referenceIndexes.push(1, 2);
  const stateItem = apply().items[0];
  assert.deepEqual(stateItem.referenceSelection.referenceIndexes, [1, 3]);
  assert.equal(stateItem.referenceSelection.needs.find((need) => need.purpose === "state")?.referenceIndex, 3);
});

test("changing the phone application does not create a distinct use photograph", () => {
  const { plan } = repeatedGripPlan();
  for (const [index, action] of [[0, "戴手套点按手机查看地图"], [2, "戴手套点击手机查看消息"]]) {
    Object.assign(plan.items[index].marketingAssignment.creativeBrief, { action, framing: "手部与手机近景" });
  }
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "duplicate-task" && issue.confidence === "high"));
});

test("CG and functional tasks cannot reuse the same pose and effect with a different title", () => {
  const { plan } = repeatedGripPlan();
  for (const index of [0, 2]) {
    plan.items[index].marketingAssignment.factIds.push("heat");
    Object.assign(plan.items[index].marketingAssignment.creativeBrief, { visual_form: index ? "functional-render" : "commercial-cg",
      action: "完整一双手套并排伸指", framing: "正视完整一双", effect_visual: "橙色体积热流围绕手套形成局部暖光",
    });
  }
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "duplicate-task" && issue.confidence === "high"));
  plan.items[2].marketingAssignment.creativeBrief.action = "以来源支持的弯指状态近距离展示功能作用";
  plan.items[2].marketingAssignment.creativeBrief.framing = "侧向取景并突出局部空间作用";
  assert.equal(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "duplicate-task"), false);
});

test("a smaller equivalent detail source can satisfy the same need within budget", () => {
  const { base, payload, images, apply } = fixture("detail-macro");
  Object.assign(payload.items[0], { audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], fact_ids: ["control"] });
  base.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes = [2, 3];
  images[1].byteLength = 7 * 1024 * 1024;
  assert.deepEqual(apply().items[0].marketingAssignment.referenceIndexes, [1, 3]);
});

test("prompts cannot cite an image that was removed from their visual assignment", () => {
  const { base, payload } = fixture();
  payload.items[0].prompt += "参考图 3 的布局必须照搬。";
  assert.throws(() => applyCreationMarketingPlan(base, payload, { count: 4, referenceCount: 3, primaryIndex: 1, allowPartial: false }), /未选择的视觉参考/u);
});

test("similarity warnings retain every visual reference assignment through freezing", async () => {
  const { payload, images } = fixture();
  const { input } = marketingPlanFixture(4);
  input.referenceImageRoles = images.map((image, index) => ({ index: index + 1, filename: image.filename, role: index ? "material" : "reference-product" }));
  for (const index of [0, 2]) {
    payload.items[index].image_type = "scene-application";
    Object.assign(payload.items[index].creative_brief, { scene: "冬季城市骑行", action: "戴手套握车把", framing: "手部与车把近景", visual_form: "use-scene" });
  }
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages: images, config: { baseUrl: "https://example.test/v1", apiKey: "test", responsesModel: "test" },
    fetchImpl: async () => { calls += 1; return Response.json({ output_text: JSON.stringify(calls === 1 ? payload : { suite_strategy: payload.suite_strategy, items: [payload.items[2]] }) }); },
  });
  assert.equal(calls, 1);
  assert.equal(plan.imageCount, 4);
  assert.equal(plan.marketingPlan.validation.pendingCount, 0);
  const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
  const rows = frozen.items.map((item) => ({ item_id: item.itemId, image_type: item.imageType, title: item.title, marketing_goal: item.marketingAssignment.goal,
    prompt: item.prompt, creative_brief: item.marketingAssignment.creativeBrief, fact_ids: item.marketingAssignment.factIds, reference_indexes: item.marketingAssignment.referenceIndexes,
    audience_ids: item.marketingAssignment.audienceIds, selling_point_ids: item.marketingAssignment.sellingPointIds, pain_point_ids: item.marketingAssignment.painPointIds, recommendation_ids: item.marketingAssignment.recommendationIds,
  }));
  const checked = applyCreationPlanEvidenceRequirements(applyCreationMarketingPlan(frozen, { items: rows }, { count: 4, referenceCount: 3, primaryIndex: 1, referenceImages: images, allowPartial: false }));
  assert.equal(checked.imageCount, 4);
  assert.equal(checked.items.filter((item) => item.evidenceBlocked).length, 0);
  assert.deepEqual(checked.items.map((item) => item.prompt), plan.items.map((item) => item.prompt));
});

test("CG and functional rendering combine a product-specific background, recomposition and effects", () => {
  for (const input of [gloveAnalysisInput({ selectedRoles: ["atmosphere", "effect-comparison"] }), { productName: "手套", selectedRoles: ["atmosphere", "effect-comparison"] }]) {
    for (const item of buildCreationPlan(input).items) {
      assert.match(item.prompt, /CONTEXTUAL RENDER:.*specific product/iu);
      assert.doesNotMatch(item.prompt, /pure white|RGB 255/iu);
      assert.match(item.prompt, /recompose|recomposition/iu);
      assert.match(item.prompt, /pose|gesture/iu);
      assert.match(item.prompt, /light|volumetric|flow/iu);
      assert.match(item.prompt, /not.*(?:overlay|filter)|not.*source canvas/iu);
    }
  }
});

test("AI functional renders and product openings use contextual backgrounds", () => {
  const { payload, apply } = fixture();
  payload.items[1].creative_brief.visual_form = "functional-render";
  const plan = apply();
  assert.match(plan.items[1].prompt, /CONTEXTUAL RENDER:.*specific product/iu);
  assert.doesNotMatch(plan.items[1].prompt, /pure white|RGB 255/iu);
  assert.match(plan.items[1].prompt, /recompose|recomposition/iu);
  assert.ok(plan.items[1].prompt.includes(payload.items[1].creative_brief.effect_visual));
  assert.equal(plan.items[0].imageType, "generic-hero");
  assert.doesNotMatch(plan.items[0].prompt, /STRICT WHITE PRODUCT|RGB 255/iu);
  assert.match(plan.items[0].prompt, /Do not add text, badges or labels/iu);
});
