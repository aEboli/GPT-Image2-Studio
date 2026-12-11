import test from "node:test";
import assert from "node:assert/strict";
import { auditCreationMarketingCarousel } from "../lib/creation-marketing-carousel-review.mjs";
import { createCreationMarketingBatchReview, auditCreationMarketingQuality } from "../lib/creation-marketing-quality.mjs";
import { applyCreationMarketingCarousel, CREATION_MARKETING_CAROUSEL_CONTRACT } from "../lib/creation-marketing-carousel.mjs";
import { requestCreationMarketingCarouselPlan } from "../lib/creation-marketing-agent.mjs";

function frame(itemId, sourceIndex, factIds, evidence, options = {}) {
  const { imageType = "detail-macro", references = [2], brief = {}, prompt = `${evidence}，保留画面重点。` } = options;
  return {
    itemKind: "carousel", itemId, imageType, prompt, enabled: true, textPolicy: "none",
    marketingAssignment: { sourceIndex, factIds, authoredPrompt: prompt, referenceIndexes: references,
      primaryReferenceIndex: 2, subjectFromReference: true, creativeBrief: {
        buyer_question: `${evidence}能核对什么？`, evidence_focus: evidence, new_information: evidence,
        layout: "单幅画面，主体居中", layout_kind: "single", panels: [], canvas_copy: [], ...brief,
      } },
  };
}

function suite(theme = "heat") {
  const heat = theme === "heat";
  const hero = frame("hero", 1, ["identity"], "认款看全貌", { imageType: "generic-hero" });
  const lead = heat
    ? frame("lead", 2, ["heating"], "确认手背可见热区", { imageType: "comparison-proof" })
    : frame("lead", 2, ["grip"], "闭合佩戴时抓握车把", { imageType: "creator-demo" });
  const follow = heat
    ? frame("follow", 3, ["runtime"], "旋钮档位与续航对应", { imageType: "spec-table" })
    : frame("follow", 3, ["screen"], "停车后翻开指套直接点屏", { imageType: "creator-demo" });
  const sizing = frame("sizing", 4, ["size"], "纸带环绕测量掌围确认选码", { imageType: "dimension-fit" });
  sizing.textPolicy = "factual-only";
  sizing.marketingAssignment.creativeBrief.canvas_copy = [{ text: "掌围 21 cm", position: "下方", fact_ids: ["size"] }];
  sizing.prompt += '\n下方 "掌围 21 cm"';
  const facts = [
    { id: "identity", kind: "appearance", text: "完整商品", referenceIndexes: [2] },
    { id: "heating", kind: "function", text: "手背发热区域", referenceIndexes: [2] },
    { id: "runtime", kind: "spec", text: "低档 3 小时", referenceIndexes: [4] },
    { id: "grip", kind: "usage", text: "闭合佩戴时抓握车把", referenceIndexes: [2] },
    { id: "screen", kind: "usage", text: "停车后翻开指套点屏", referenceIndexes: [3] },
    { id: "size", kind: "spec", text: "掌围 21 cm", referenceIndexes: [4] },
  ];
  return { items: [hero, lead, follow, sizing], productInsights: { confirmedFacts: facts }, marketingPlan: {
    contractVersion: 39, suiteStrategy: { coreBuyingReason: heat ? "弄清手背加热范围与温档续航" : "骑行握把与停车后手机操作",
      primaryFactIds: heat ? ["heating", "runtime"] : ["grip", "screen"], functionalProofs: [],
      keyImageIds: ["lead", "follow"], proposalKind: "distinct" },
  } };
}

const codes = (plan, options) => auditCreationMarketingCarousel(plan, options).issues.map(({ code }) => code);

test("twenty image slots audit independently of three panels, copy quota and white backgrounds", () => {
  const plan = suite();
  const item = frame("triptych", 5, ["heating", "runtime", "screen"], "并列说明热区、续航和翻指", {
    imageType: "selling-point-stack", references: [2, 3], prompt: "纯白底。顶部摘要：使用说明。左格下方：手背热区。中格右侧：低档 3 小时。",
    brief: { layout: "三分图", layout_kind: "triptych", canvas_copy: [{ text: "使用说明", position: "顶部", fact_ids: ["heating", "runtime", "screen"] }],
      panels: [
        { position: "左", visual: "显示手背热区", fact_ids: ["heating"], reference_indexes: [2], copy: [{ text: "手背热区", position: "下方", fact_ids: ["heating"] }] },
        { position: "中", visual: "低档时长资料", fact_ids: ["runtime"], reference_indexes: [], copy: [{ text: "低档 3 小时", position: "右侧", fact_ids: ["runtime"] }] },
        { position: "右", visual: "翻指后点屏", fact_ids: ["screen"], reference_indexes: [3], copy: [] },
      ] },
  });
  item.textPolicy = "concise";
  plan.items.push(item);
  // Each addition has a separate confirmed inspection point and a separate output slot.
  const views = ["前面开口", "后侧贴合", "内侧接缝", "外部包边", "拉片行程", "收纳掀盖", "充电口定位", "两端间距", "翻折边缘", "与袖口重叠", "装箱排列", "袋口深度", "腕部收紧", "掌面接触", "指尖闭合"];
  for (const [index, view] of views.entries()) {
    const id = `detail-${index}`;
    plan.productInsights.confirmedFacts.push({ id, kind: "appearance", text: view, referenceIndexes: [2] });
    plan.items.push(frame(id, index + 6, [id], view));
  }
  assert.equal(plan.items.length, 20);
  assert.deepEqual(codes(plan), []);
  assert.deepEqual(plan.items[4].marketingAssignment.referenceIndexes, [2, 3]);
});

test("repair locates missing third evidence and unbound references without auditing copy", () => {
  const plan = suite();
  const lead = plan.items[1];
  const assignment = lead.marketingAssignment;
  const brief = assignment.creativeBrief;
  Object.assign(brief, { layout: "上方一格和下两格", layout_kind: "triptych", panels: [
    { position: "上", visual: "显示手背热区", fact_ids: ["heating"], reference_indexes: [2], copy: [] },
    { position: "上", visual: "显示手背热区", fact_ids: ["heating"], reference_indexes: [3], copy: [] },
  ], canvas_copy: [{ text: "低档 8 小时", position: "上方", fact_ids: ["heating"] }] });
  const { issues } = auditCreationMarketingCarousel(plan);
  assert.deepEqual(issues.map(({ code }) => code).sort(), ["carousel-panel-count", "carousel-panel-evidence", "carousel-invalid-references"].sort());
  assert.ok(issues.filter(({ itemId }) => itemId).every(({ itemId, sourceIndex }) => itemId === "lead" && sourceIndex === 2));
});

test("the assembled contract can audit a selected subject together with auxiliary panel evidence", () => {
  const { productInsights } = suite();
  const basePlan = {
    items: [{ itemKind: "carousel", ratio: "1:1" }], productInsights, targetLanguage: "zh-CN",
    referenceImageRoles: [{ index: 1, role: "dimensions" }, { index: 2, role: "reference-product" }, { index: 3, role: "usage" }],
  };
  const context = { task_count: 1, primary_reference_index: 2, selected_roles: [], locked_items: [] };
  const plan = applyCreationMarketingCarousel(basePlan, {
    suite_strategy: { core_buying_reason: "说明露指前后的实际操作", primary_fact_ids: ["grip", "screen"], key_image_ids: ["demo"], proposal_kind: "distinct" },
    items: [{ item_id: "demo", title: "佩戴操作", prompt: "依照每格的状态取近景。", image_type: "selling-point-stack", marketing_goal: "核对两个使用状态",
      fact_ids: ["grip", "screen"], reference_indexes: [2, 3],
      reference_needs: [{ reference_index: 3, purpose: "state", reason: "展示翻指状态", fact_ids: ["screen"] }],
      creative_brief: { layout: "主体分置左右", layout_kind: "diptych", buyer_question: "前后状态如何？", new_information: "两个状态下的真实操作", evidence_focus: "握持和点屏",
        canvas_copy: [], panels: [
          { position: "左", visual: "闭合握把", reference_indexes: [2], fact_ids: ["grip"], copy: [] },
          { position: "右", visual: "停稳后翻指点屏", reference_indexes: [3], fact_ids: ["screen"], copy: [{ text: '翻指\n"点屏"', position: "右下", fact_ids: ["screen"] }] },
        ] },
    }],
  }, { context, referenceImages: [{ filename: "dimensions" }, { filename: "subject" }, { filename: "operation" }] });
  assert.deepEqual(plan.marketingPlan.validation.removedItems, []);
  assert.equal(plan.marketingPlan.contractVersion, CREATION_MARKETING_CAROUSEL_CONTRACT);
  assert.deepEqual(codes(plan), []);
  assert.deepEqual(plan.items[0].marketingAssignment.referenceIndexes, [2, 3]);
});

test("a change to the canvas copy unit does not affect the plan review", () => {
  const plan = suite();
  const follow = plan.items[2];
  const brief = follow.marketingAssignment.creativeBrief;
  follow.textPolicy = "factual-only";
  brief.canvas_copy = [{ text: "Low setting: 3 h", position: "Below the image", fact_ids: ["runtime"] }];
  follow.prompt += " Below the image: Low setting: 3 h";
  assert.deepEqual(codes(plan), []);
  brief.canvas_copy[0].text = "Low setting: 3 min";
  follow.prompt = follow.prompt.replace("3 h", "3 min");
  assert.deepEqual(codes(plan), []);
});

test("key images need coverage and unsupported functional renders retain the repair code", () => {
  const plan = suite();
  const lead = plan.items[1];
  lead.marketingAssignment.factIds = ["identity"];
  plan.marketingPlan.suiteStrategy.functionalProofs = [{ factIds: ["heating"], buyerBenefit: "保暖", visualEvidence: "手背热区" }];
  assert.deepEqual(codes(plan), ["strategy-proof-missing", "strategy-proof-unsupported", "unsupported-functional-render"]);
  plan.marketingPlan.suiteStrategy.keyImageIds = ["missing"];
  assert.ok(codes(plan).includes("strategy-invalid"));
});

test("function proof requires relevant local evidence and excludes negated effects and physical markings", () => {
  const plan = suite();
  const lead = plan.items[1];
  lead.prompt = "Show the heating zone. Do not claim waterproofing. Keep the original label marked ‘Waterproof’ visible.";
  assert.deepEqual(codes(plan), []);
  lead.prompt += '\nAdd a badge reading "Waterproof".';
  assert.deepEqual(codes(plan), []);

  lead.prompt = "展现手背热区和机身的防水效果。";
  plan.productInsights.confirmedFacts.push({ id: "water", kind: "function", text: "机身防水" });
  assert.ok(codes(plan).includes("unsupported-functional-render"));
  lead.marketingAssignment.factIds.push("water");
  assert.deepEqual(codes(plan), []);
  plan.productInsights.conflicts = [{ factIds: ["water"] }];
  const issues = auditCreationMarketingCarousel(plan).issues;
  assert.ok(issues.some(({ code }) => code === "unsupported-functional-render"));
});

test("late key evidence suggests a flexible earlier slot and honors protected positions", () => {
  const plan = suite("ride");
  plan.marketingPlan.validation = { requestedCount: 10 };
  plan.items[1].marketingAssignment.sourceIndex = 7;
  plan.items[2].marketingAssignment.sourceIndex = 8;
  const issue = auditCreationMarketingCarousel(plan).issues.find(({ code }) => code === "strategy-proof-late");
  assert.equal(issue?.itemId, "sizing");
  assert.equal(issue?.sourceIndex, 4);
  assert.deepEqual(codes(plan, { lockedItems: [{ item_id: "sizing" }] }), []);
  plan.items[1].marketingAssignment.sourceIndex = 3;
  assert.deepEqual(codes(plan), []);
});

test("the current agent retries then excludes an unsupported comparison while keeping a valid slot", async () => {
  const input = { platform: "universal", productName: "便携杯", productDescription: "杯盖可拆卸", targetLanguage: "zh-CN",
    imageCount: 2, analysisValidated: true, skuGenerationEnabled: false,
    referenceImageRoles: [{ index: 1, role: "reference-product" }], productInsights: { confirmed_facts: [
      { id: "identity", kind: "appearance", text: "杯身外观", source: "reference", reference_indexes: [1] },
      { id: "lid", kind: "function", text: "杯盖可拆卸", source: "user" },
    ] } };
  const row = (id, type, fact, direction) => ({ item_id: id, image_type: type, fact_ids: [fact], title: direction, marketing_goal: direction,
    prompt: direction, reference_indexes: [1], reference_needs: [], creative_brief: { buyer_question: "如何确认？", new_information: direction,
      evidence_focus: direction, layout: "单幅主体居中", layout_kind: "single", panels: [], canvas_copy: [] } });
  const hero = row("hero", "generic-hero", "identity", "完整认款");
  const rejected = row("proof", "comparison-proof", "lid", "演示杯盖防漏效果");
  const suite_strategy = { core_buying_reason: "购买前确认外观", primary_fact_ids: ["identity"], key_image_ids: ["hero"], proposal_kind: "distinct" };
  let calls = 0;
  const plan = await requestCreationMarketingCarouselPlan({ input, referenceImages: [{ filename: "subject.png", mimeType: "image/png", base64: "eA==" }],
    config: { baseUrl: "https://example.test/v1", endpointPath: "/responses", responsesModel: "carousel-review", apiKey: "test" },
    fetchImpl: async (_url, init) => {
      const { input: messages } = JSON.parse(init.body);
      const context = JSON.parse(messages.flatMap(({ content }) => content).find(({ text }) => text?.startsWith('{"planning_contract_version"')).text);
      calls += 1;
      if (calls === 1) return Response.json({ output_text: JSON.stringify({ suite_strategy, items: [hero, rejected] }) });
      assert.deepEqual(context.repair_request.targets.map(({ item_id }) => item_id), ["proof"]);
      assert.ok(context.repair_request.issues.some(({ code }) => code === "unsupported-functional-render"));
      return Response.json({ output_text: JSON.stringify({ suite_strategy, items: [rejected] }) });
    } });
  assert.equal(calls, 3);
  assert.equal(plan.imageCount, 1);
  assert.deepEqual(plan.items.map(({ itemId }) => itemId), ["hero"]);
  assert.deepEqual(plan.marketingPlan.validation.removedItems.map(({ itemId, sourceIndex }) => [itemId, sourceIndex]), [["proof", 2]]);
});

test("an editable repeat is repairable but protected and historical images keep their positions", () => {
  const plan = suite("ride");
  const duplicate = structuredClone(plan.items[1]);
  duplicate.itemId = "same-grip";
  duplicate.marketingAssignment.sourceIndex = 5;
  duplicate.prompt += " 背景改为夜间。";
  plan.items.push(duplicate);
  assert.deepEqual(auditCreationMarketingCarousel(plan).issues.map(({ code, itemId, sourceIndex, similarItemId }) =>
    [code, itemId, sourceIndex, similarItemId]), [["duplicate-task", duplicate.itemId, 5, "lead"]]);
  assert.deepEqual(codes(plan, { lockedItems: [{ item_id: duplicate.itemId }] }), []);
  plan.marketingPlan.contractVersion = 38;
  assert.deepEqual(codes(plan), []);
});

test("batch review distinguishes full reasons and key evidence with a versioned cache", () => {
  const batchReview = createCreationMarketingBatchReview({ limit: 2 });
  const previous = suite();
  batchReview.accept(previous, "first", new Set());
  assert.deepEqual(batchReview.recent("new"), []);
  assert.deepEqual(batchReview.recent("first", 39), []);
  assert.deepEqual(batchReview.recent("new", 39)[0].key_images.map(({ item_id }) => item_id), ["lead", "follow"]);
  const options = { batchReview, variationSeed: "second" };
  assert.deepEqual(codes(suite("ride"), options), []);
  assert.ok(!auditCreationMarketingQuality({ ...previous, marketingPlan: {} }, { batchReview, variationSeed: "second" })
    .issues.some(({ code }) => code.startsWith("batch-duplicate")));
  const duplicate = suite();
  duplicate.marketingPlan.suiteStrategy.coreBuyingReason = "入冬保暖时长与热力分布一眼可查";
  duplicate.items[1].prompt += " 外景改成城市街道。";
  assert.deepEqual(codes(duplicate, options), ["batch-duplicate-reason", "batch-duplicate-task", "batch-duplicate-task"]);
  duplicate.marketingPlan.suiteStrategy.proposalKind = "variant";
  assert.deepEqual(codes(duplicate, options), ["batch-variant-no-new-information"]);
  duplicate.items.push(frame("controller-detail", 5, ["heating"], "拇指靠近按键的操作距离"));
  assert.deepEqual(codes(duplicate, options), []);
  assert.deepEqual(codes(previous, { batchReview, variationSeed: "first" }), []);
  batchReview.accept(suite("ride"), "second");
  batchReview.accept(duplicate, "third");
  assert.deepEqual(batchReview.recent("new", 39).map(({ core_buying_reason }) => core_buying_reason),
    [duplicate.marketingPlan.suiteStrategy.coreBuyingReason, suite("ride").marketingPlan.suiteStrategy.coreBuyingReason]);
});

test("a same-claim variant cannot present a recombination of recent evidence as new information", () => {
  const batchReview = createCreationMarketingBatchReview();
  const contextA = frame("controller", 5, ["heating"], "显示拇指按键时的距离");
  const contextB = frame("surface", 5, ["heating"], "展示弯曲佩戴时的发热区域");
  for (const [slot, image] of [["one", contextA], ["two", contextB]]) {
    const previous = suite();
    previous.items.push(image);
    batchReview.accept(previous, slot);
  }
  const current = suite();
  current.marketingPlan.suiteStrategy.proposalKind = "variant";
  const moved = structuredClone(contextB);
  moved.marketingAssignment.sourceIndex = 6;
  current.items.push(contextA, moved);
  assert.deepEqual(codes(current, { batchReview, variationSeed: "three" }), ["batch-variant-no-new-information"]);
});
