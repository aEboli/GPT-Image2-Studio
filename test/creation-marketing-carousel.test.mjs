import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { creationMarketingInputFingerprint, requestCreationMarketingCarouselPlan } from "../lib/creation-marketing-agent.mjs";
import { applyCreationMarketingPlan } from "../lib/creation-marketing-plan.mjs";
import { buildCreationCanvasLanguageInstruction, buildCreationItemGenerationPrompt } from "../lib/creation-generation-parameters.mjs";
import { buildCreationPlan, CREATION_TARGET_LANGUAGE_OPTIONS } from "../lib/creation-planner.mjs";
import { createCreationSetStore } from "../lib/creation-store.mjs";
import { createCreationMarketingBatchState, runCreationMarketingBatch } from "../lib/creation-marketing-batch.mjs";
import { buildCreationGenerationReferenceImageLabels, buildCreationItemReferenceImages } from "../lib/creation-reference-labels.mjs";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=";
const references = ["spec", "subject", "operation", "spare"].map((name, index) => ({
  filename: name + ".png", mimeType: "image/png",
  buffer: Buffer.concat([Buffer.from(png, "base64"), Buffer.from([index])]),
}));
const roles = [
  { index: 1, role: "dimensions", note: "500 mL" },
  { index: 2, role: "reference-product", note: "金色杯身外观描述只用于识别" },
  { index: 3, role: "usage", note: "辅助实物操作证据" },
  { index: 4, role: "other", note: "无关说明卡" },
];
const facts = [
  { id: "identity", text: "金色杯身外观描述只用于识别", kind: "appearance", source: "reference", reference_indexes: [2] },
  { id: "lid", text: "可移开杯盖", kind: "usage", source: "reference", reference_indexes: [3] },
  { id: "fill", text: "移开后可注入饮品", kind: "usage", source: "reference", reference_indexes: [3] },
  { id: "close", text: "盖回盖子复原", kind: "usage", source: "reference", reference_indexes: [3] },
  { id: "nominal", text: "厂家标称容量 500 mL", kind: "spec", source: "reference", reference_indexes: [1] },
];
const input = {
  platform: "universal", productName: "便携杯", productDescription: "厂家标称容量 500 mL",
  targetLanguage: "zh-CN", ratio: "1:1", imageCount: 6, resolutionTier: "1K",
  aiMarketingEnabled: true, analysisValidated: true, skuGenerationEnabled: false,
  referenceImageRoles: roles, productInsights: { confirmed_facts: facts },
};
const copy = (text, fact, position = "下方") => ({ text, position, fact_ids: [fact] });
const directions = [
  "正面完整陈列在纯白台面", "上方俯拍操作步骤", "杯口取景与平面规格说明", "从底部仰拍参考图已见的承托关系",
  "保留侧边边缘的近景", "从上向下观察整体占地", "描绘从桌面拿取的手部接触", "展示袖口与握持距离",
  "展示从包中取出的前后空间", "着重查看前后高度比例", "从上方展示与日常桌面物件的相对位置",
  "将主体置于开放层板交代空间", "展示双手移动到台面的动作", "展示斜向放下并接触桌面的动作",
  "俯拍收纳盒内的放置方向", "从门边向内拍摄主体的陈列", "从桌缘拍摄桌下可见空间",
  "从近处呈现边缘和手部的间距", "斜侧取景呈现把持高度", "展示退远后一臂距离观察到的比例",
];
function draft(count) {
  return {
    suite_strategy: { core_buying_reason: "打开即可补充饮品", primary_fact_ids: ["lid", "fill", "close"], key_image_ids: ["image-2"], proposal_kind: "distinct" },
    items: directions.slice(0, count).map((direction, index) => {
      const isSteps = index === 1;
      const isSpec = index === 2;
      return {
        item_id: `image-${index + 1}`, image_type: index === 0 ? "clean-catalog-main" : isSteps ? "selling-point-stack" : isSpec ? "spec-table" : "detail-macro",
        title: direction, marketing_goal: `说明${direction}`, prompt: `使用主体，${direction}。`,
        audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
        fact_ids: isSteps ? ["lid", "fill", "close"] : isSpec ? ["nominal"] : ["identity"],
        reference_indexes: isSteps ? [2, 3] : [2],
        reference_needs: isSteps ? [{ reference_index: 3, purpose: "state", reason: "证明打开、加入饮品和盖回状态", fact_ids: ["lid", "fill", "close"] }] : [],
        creative_brief: {
          buyer_question: `如何核对${direction}？`, evidence_focus: direction, new_information: `本图可核对${direction}`,
          layout: isSteps ? "上方宽幅，左下和右下两格" : "单幅，主体占主要画面",
          layout_kind: isSteps ? "triptych" : "single",
          panels: isSteps ? [["顶部", "手移开盖子", "lid", "打开"], ["左下", "向内部倒入饮品", "fill", "加饮品"], ["右下", "手放回盖子", "close", "盖回"]].map(
            ([position, visual, fact, label]) => ({ position, visual, fact_ids: [fact], reference_indexes: [3], copy: [copy(label, fact)] }),
          ) : [],
          canvas_copy: isSpec ? [copy("标称容量 500 mL", "nominal", "右侧")] : [],
        },
      };
    }),
  };
}
const config = { baseUrl: "https://example.test/v1", endpointPath: "/responses", responsesModel: "test-vision", apiKey: "test" };
const modelResponse = (value) => new Response(JSON.stringify({ output_text: JSON.stringify(value) }), { headers: { "content-type": "application/json" } });
function contents(body) { return body.input.flatMap(({ content }) => content); }
function planningContext(body) { return JSON.parse(contents(body).find(({ text }) => text?.startsWith('{"planning_contract_version"')).text); }

test("twenty described shots retain their positions with no matching fact IDs", async () => {
  const proposed = draft(20);
  for (const [index, item] of proposed.items.entries()) {
    if (index === 2) continue;
    item.fact_ids = index % 2 ? [] : ["unmapped"];
  }
  const plan = await requestCreationMarketingCarouselPlan({
    input: { ...input, imageCount: 20 }, referenceImages: references, config,
    fetchImpl: async () => modelResponse(proposed),
  });
  assert.equal(plan.imageCount, 20);
  assert.deepEqual(plan.marketingPlan.validation.removedItems, []);
  assert.deepEqual(plan.items.map(({ marketingAssignment }) => marketingAssignment.sourceIndex), Array.from({ length: 20 }, (_, index) => index + 1));
  assert.match(plan.items[1].prompt, /上方俯拍操作步骤/);
  assert.deepEqual(plan.items[0].marketingAssignment.factIds, []);
});

test("unplanned slots use the submitted product and keep the drafted shots", async () => {
  const proposed = draft(1);
  const plan = await requestCreationMarketingCarouselPlan({
    input: { ...input, imageCount: 20 }, referenceImages: references, config,
    fetchImpl: async () => modelResponse(proposed),
  });
  assert.equal(plan.imageCount, 20);
  assert.equal(plan.items[0].itemId, "image-1");
  assert.match(plan.items[19].prompt, /便携杯/);
  assert.equal(plan.items[19].marketingAssignment.sourceIndex, 20);
});

for (const count of [6, 10, 15, 20]) {
  test(`new contract assigns ${count} independent slots with exact on-image copy and needed references`, async () => {
    let calls = 0;
    const plan = await requestCreationMarketingCarouselPlan({ input: { ...input, imageCount: count }, referenceImages: references, config,
      fetchImpl: async (_url, init) => {
        calls += 1;
        const body = JSON.parse(init.body);
        const context = planningContext(body);
        assert.equal(context.task_count, count);
        assert.equal(context.primary_reference_index, 2);
        for (const field of ["creative_agent", "functional_render_slots", "storyboard_start", "prompt_contract"]) assert.ok(!(field in context));
        assert.doesNotMatch(contents(body)[0].text, /融合图|独立功能图|随机人设/);
        assert.match(contents(body)[0].text, /把不同的购买信息分配到多张辅图/u);
        return modelResponse(draft(count));
      },
    });
    assert.equal(calls, 1, JSON.stringify(plan.marketingPlan.quality));
    assert.equal(plan.imageCount, count);
    assert.equal(plan.marketingPlan.contractVersion, 39);
    assert.deepEqual(plan.items[0].marketingAssignment.referenceIndexes, [2]);
    assert.deepEqual(plan.items[1].marketingAssignment.referenceIndexes, [2, 3]);
    assert.deepEqual(plan.items[2].marketingAssignment.referenceIndexes, [2]);
    assert.match(plan.items[1].prompt, /One image with 3 clearly separated panels/);
    for (const label of ["打开", "加饮品", "盖回"]) assert.ok(plan.items[1].prompt.includes(JSON.stringify(label)));
    assert.match(plan.items[2].prompt, /标称容量 500 mL/);
    assert.deepEqual(plan.items[2].contentAssignment.referenceSources.map(({ index }) => index), [1]);
    assert.ok(plan.items.every(({ prompt }) => !/金色杯身|FUNCTIONAL RENDER SET|VISUAL ART DIRECTION|PRODUCT FIDELITY/u.test(prompt)));
  });
}

test("repair fills only the requested missing slot and retains the subject and other prompts", async () => {
  const original = draft(6);
  let calls = 0;
  const plan = await requestCreationMarketingCarouselPlan({ input, referenceImages: references, config,
    fetchImpl: async (_url, init) => {
      const context = planningContext(JSON.parse(init.body));
      if (++calls === 1) return modelResponse({ ...original, items: original.items.slice(0, 5) });
      assert.equal(context.repair_request.targets.length, 1);
      assert.equal(context.repair_request.targets[0].source_index, 6);
      assert.equal(context.repair_request.accepted_items.length, 5);
      assert.equal(context.primary_reference_index, 2);
      return modelResponse({ ...original, items: [{ ...original.items[5], item_id: context.repair_request.targets[0].item_id }] });
    },
  });
  assert.equal(plan.imageCount, 6);
  assert.equal(calls, 2);
  assert.equal(plan.items[1].marketingAssignment.authoredPrompt, original.items[1].prompt);
});

test("twenty drafted prompts survive missing display fields and unrecognized image types", async () => {
  const original = draft(20);
  const items = original.items.map(({ prompt, title, marketing_goal, image_type, ...item }, index) => ({
    ...item, image_type: index === 0 ? "白底首图" : index === 2 ? image_type : "unrecognized-model-label",
    ...(index % 2 ? { imagePrompt: prompt } : { visual_prompt: prompt }),
  }));
  delete items[19].imagePrompt;
  items[19].creative_brief.visual = original.items[19].prompt;
  const plan = await requestCreationMarketingCarouselPlan({
    input: { ...input, imageCount: 20, marketingBatchId: "missing-display-fields" }, referenceImages: references, config,
    fetchImpl: async () => modelResponse({ ...original, items }),
  });
  assert.equal(plan.imageCount, 20);
  assert.equal(plan.items[0].imageType, "clean-catalog-main");
  assert.equal(plan.items[2].imageType, "spec-table");
  assert.ok(plan.items.every(({ title, marketingAssignment: { goal } }) => title && goal));
  assert.deepEqual(plan.items.map(({ marketingAssignment }) => marketingAssignment.authoredPrompt), original.items.map(({ prompt }) => prompt));
  assert.deepEqual(plan.items[1].marketingAssignment.referenceIndexes, [2, 3]);
});

test("missing visual directions use product-based fallbacks", async () => {
  const original = draft(6);
  const items = original.items.map(({ prompt, ...item }) => item);
  const plan = await requestCreationMarketingCarouselPlan({ input, referenceImages: references, config,
    fetchImpl: async () => modelResponse({ ...original, items }),
  });
  assert.equal(plan.imageCount, 6);
  assert.ok(plan.items.every((item) => item.marketingAssignment.authoredPrompt !== item.title));
});

test("an 18-image simplified recovery can be confirmed with or without English canvas copy", async () => {
  const count = 18;
  const original = draft(count);
  const label = copy("Rated capacity: 500 mL", "nominal", "Upper right, large and high contrast");
  for (const omitCopy of [false, true]) {
    const requests = [];
    let recovery;
    const pending = requestCreationMarketingCarouselPlan({ input: { ...input, targetLanguage: "en", imageCount: count },
      referenceImages: references, config, fetchImpl: async (_url, init) => {
        const { repair_request: repair } = planningContext(JSON.parse(init.body));
        requests.push(repair);
        if (!repair) return modelResponse({ ...original, items: [] });
        if (repair.simplified && repair.original_task_count === repair.targets.length) {
          const items = repair.targets.map(({ item_id, source_index }) => ({ item_id,
            image_type: original.items[source_index - 1].image_type,
            fact_ids: [source_index === 3 ? "nominal" : "identity"], prompt: `使用主体，${directions[source_index - 1]}。`,
            creative_brief: { canvas_copy: !omitCopy && source_index === 3 ? [label] : [] },
          }));
          recovery = { items, suite_strategy: { core_buying_reason: "核对实物", primary_fact_ids: ["identity"],
            key_image_ids: [items[0].item_id], proposal_kind: "distinct" } };
          return modelResponse(recovery);
        }
        return modelResponse({ suite_strategy: recovery.suite_strategy, items: [] });
      } });
    const plan = await pending;
    assert.equal(plan.imageCount, count);
    assert.equal(plan.items[0].textPolicy, "none");
    assert.equal(plan.items[2].imageType, "spec-table");
    assert.deepEqual(plan.items[2].marketingAssignment.creativeBrief.canvas_copy, omitCopy ? [] : [label]);
    assert.doesNotMatch(plan.items[2].prompt, /free of added words/u);
    if (!omitCopy) {
      assert.match(plan.items[2].prompt, /Upper right, large and high contrast "Rated capacity: 500 mL"/u);
    }
    assert.equal(requests[1].simplified, true);
    assert.ok(requests.slice(2).every(({ targets }) => targets.every(({ reason }) => !/带字讲解图/u.test(reason))));
  }
});

const localizedCaptions = {
  "zh-CN": ["取下杯盖", "标称容量 500 mL", "倒入饮品"],
  en: ["Remove the lid", "Rated capacity: 500 mL", "Pour in a drink"],
  ja: ["ふたを外す", "公称容量 500 mL", "飲み物を注ぐ"],
  ko: ["뚜껑 열기", "정격 용량 500 mL", "음료 붓기"],
  fr: ["Retirer le couvercle", "Capacité nominale : 500 mL", "Verser la boisson"],
  de: ["Deckel abnehmen", "Nennvolumen: 500 mL", "Getränk einfüllen"],
  es: ["Retirar la tapa", "Capacidad nominal: 500 mL", "Verter la bebida"],
  it: ["Rimuovere il coperchio", "Capacità nominale: 500 mL", "Versare la bevanda"],
  pt: ["Retirar a tampa", "Capacidade nominal: 500 mL", "Verter a bebida"],
  nl: ["Deksel verwijderen", "Nominale inhoud: 500 mL", "Drank inschenken"],
  pl: ["Zdejmij pokrywkę", "Pojemność nominalna: 500 mL", "Wlej napój"],
  uk: ["Зніміть кришку", "Номінальний об’єм: 500 мЛ", "Налийте напій"],
  ru: ["Снимите крышку", "Номинальный объём: 500 мл", "Налейте напиток"],
};

for (const { value: targetLanguage } of CREATION_TARGET_LANGUAGE_OPTIONS) {
  test("a 20-image recovery uses the selected language without dropping slots: " + targetLanguage, async () => {
    const original = draft(20);
    const [opening, capacity, pouring] = localizedCaptions[targetLanguage];
    const labels = [copy(opening, "lid", "Upper left"),
      copy(capacity, "nominal", "Upper right"), copy(pouring, "fill", "Lower right")];
    const languageInstruction = buildCreationCanvasLanguageInstruction(targetLanguage);
    for (const omitCopy of [false, true]) {
      const requests = [];
      let recovery;
      const plan = await requestCreationMarketingCarouselPlan({ input: { ...input, targetLanguage, imageCount: 20 },
        referenceImages: references, config, fetchImpl: async (_url, init) => {
          const body = JSON.parse(init.body);
          const { repair_request: repair, targetLanguage: plannedLanguage } = planningContext(body);
          assert.equal(plannedLanguage, targetLanguage);
          requests.push(repair);
          if (!repair) return modelResponse({ ...original, items: [] });
          if (recovery) return modelResponse({ suite_strategy: recovery.suite_strategy, items: [] });
          assert.equal(repair.simplified, true);
          assert.match(contents(body)[0].text, /把不同的购买信息分配到多张辅图/u);
          const items = repair.targets.map(({ item_id, source_index }) => {
            const source = original.items[source_index - 1];
            const label = labels[source_index - 2];
            return { item_id, image_type: source_index === 4 ? "creator-demo" : source.image_type,
              fact_ids: label ? label.fact_ids : ["identity"], prompt: source.prompt,
              creative_brief: { canvas_copy: label && !omitCopy ? [label] : [] } };
          });
          recovery = { items, suite_strategy: { ...original.suite_strategy,
            primary_fact_ids: ["lid"], key_image_ids: [items[1].item_id] } };
          return modelResponse(recovery);
        } });
      assert.equal(requests.length, 3);
      assert.ok(requests[2].issues.every(({ code }) => code === "duplicate-task"));
      assert.equal(plan.imageCount, 20);
      assert.match(plan.items[0].prompt, /free of added words/u);
      assert.doesNotMatch(plan.items[4].prompt, /compose and render/u);
      for (const [index, label] of labels.entries()) {
        const item = plan.items[index + 1];
        assert.equal(item.targetLanguage, targetLanguage);
        assert.ok(item.prompt.includes(languageInstruction));
        const prompt = buildCreationItemGenerationPrompt(item.prompt, { targetLanguage }, item);
        assert.equal(prompt.split(languageInstruction).length, 2);
        assert.doesNotMatch(prompt, /Canvas copy language/u);
        assert.deepEqual(item.marketingAssignment.creativeBrief.canvas_copy, omitCopy ? [] : [label]);
        assert.doesNotMatch(prompt, /free of added words/u);
        if (omitCopy) {
          assert.match(prompt, /compose and render/u);
        } else {
          assert.ok(prompt.includes(label.position + " " + JSON.stringify(label.text)));
          if (plan.items[index + 1].marketingAssignment.sceneCopyNeedsFill) assert.match(prompt, /compose and render the missing complementary line/u);
          else assert.doesNotMatch(prompt, /compose and render/u);
        }
      }
    }
  });
}

test("missing or incomplete copy metadata does not cause a second planning call or erase wording", async () => {
  const original = draft(6);
  original.items[1].creative_brief.panels.forEach((panel) => { panel.copy = []; });
  original.items[1].prompt += ' Add a headline "Quick to refill".';
  original.items[2].creative_brief.canvas_copy = [{ text: "Rated capacity: 500 mL", position: "", fact_ids: ["unknown"] }];
  let calls = 0;
  const result = await requestCreationMarketingCarouselPlan({ input: { ...input, targetLanguage: "en" }, referenceImages: references, config,
    fetchImpl: async () => { calls += 1; return modelResponse(original); } });
  assert.equal(calls, 1);
  assert.equal(result.imageCount, 6);
  assert.match(result.items[1].prompt, /Add a headline "Quick to refill"/u);
  assert.doesNotMatch(result.items[1].prompt, /free of added words/u);
  assert.match(result.items[2].prompt, /"Rated capacity: 500 mL"/u);
});

test("two 20-image batch schemes recover from invalid AI drafts and enqueue the newly authored AI prompts", async () => {
  const state = createCreationMarketingBatchState({ count: 2, requestedImageCount: 20 });
  const queued = [];
  await runCreationMarketingBatch({
    state,
    async generatePlan({ scheme, variationSeed }) {
      const original = draft(20);
      return requestCreationMarketingCarouselPlan({
        input: { ...input, imageCount: 20, marketingBatchId: state.batchId, variationSeed },
        referenceImages: references, config,
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(init.body);
          const context = planningContext(body);
          if (!context.repair_request) {
            return modelResponse({ ...original, items: original.items.map((item) => ({ ...item, prompt: "", fact_ids: ["unknown"] })) });
          }
          if (!context.repair_request.simplified) return modelResponse({ ...original, items: [] });
          assert.deepEqual(body.text.format.schema.properties.items.items.required, ["item_id", "fact_ids", "prompt", "image_type", "reference_needs", "creative_brief"]);
          const items = context.repair_request.targets.map(({ item_id, source_index }) => ({
            item_id, fact_ids: [source_index === 3 ? "nominal" : "identity"], prompt: `方案 ${scheme.index}：使用主体，${directions[source_index - 1]}。`,
            image_type: source_index === 3 ? "spec-table" : "generic-hero",
            creative_brief: { canvas_copy: source_index === 3 ? [copy("标称容量 500 mL", "nominal", "右侧")] : [] },
          }));
          return modelResponse({
            suite_strategy: { core_buying_reason: "核对实物", primary_fact_ids: ["identity"], key_image_ids: [items[0].item_id], proposal_kind: "variant" },
            items,
          });
        },
      });
    },
    async enqueuePlan({ planResult, scheme }) {
      assert.equal(planResult.promptPlanningMode, "ai-batch");
      assert.equal(planResult.imageCount, 20);
      assert.match(planResult.items[2].prompt, /右侧 "标称容量 500 mL"/u);
      assert.ok(planResult.items.every(({ prompt, marketingAssignment }) =>
        prompt.includes(marketingAssignment.authoredPrompt) && prompt.includes(`方案 ${scheme.index}：`)));
      queued.push(planResult);
    },
  });
  assert.equal(state.enqueuedCount, 2, JSON.stringify(state.schemes.map(({ error }) => error)));
  assert.equal(queued.length, 2);
});

test("a simplified 20-slot glove plan carries distinct actions, thermal evidence and shared typography into rendering", async () => {
  const gloveFacts = [...facts,
    { id: "heat", text: "Battery heating", kind: "function", source: "reference", reference_indexes: [4] },
    { id: "zone", text: "Heat zone shown on the back of the hand", kind: "appearance", source: "reference", reference_indexes: [4] },
    { id: "expose", text: "The fingertip can be uncovered and used to tap the screen", kind: "usage", source: "reference", reference_indexes: [3] },
  ];
  const heatEffect = "Render translucent amber heat flow over the indicated area on the back of the hand as an illustrative effect.";
  const phoneAction = "Bend the index finger to tap the phone with one exposed fingertip. No added text.";
  const plan = await requestCreationMarketingCarouselPlan({
    input: { ...input, targetLanguage: "en", imageCount: 20, productInsights: { confirmed_facts: gloveFacts } },
    referenceImages: references, config, fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      const { repair_request: repair } = planningContext(body);
      if (!repair) return modelResponse({ items: [] });
      assert.equal(repair.simplified, true);
      assert.equal(repair.original_task_count, 20);
      const items = repair.targets.map(({ item_id, source_index }) => {
        const heat = source_index === 14;
        const touch = source_index === 5;
        const ids = heat ? ["heat", "zone"] : touch ? ["expose"] : ["identity"];
        return { item_id, image_type: heat ? "comparison-proof" : touch ? "creator-demo" : "detail-macro",
          fact_ids: ids, prompt: heat || touch ? "Rebuild the black five-finger glove in ribbed fabric with a silver control dial." : "",
          reference_needs: heat || touch ? [{ reference_index: heat ? 4 : 3, purpose: heat ? "view" : "state", fact_ids: ids, reason: "Show the verified source evidence." }] : [],
          creative_brief: { scene: "Soft directional light", framing: heat ? "Three-quarter view of the back of the hand" : touch ? "Overhead handheld close-up" : "Studio close-up",
            action: heat ? "Rotate the wrist outward and relax the fingers" : touch ? phoneAction : directions[source_index - 1],
            effect_visual: heat ? heatEffect : "",
            canvas_copy: heat ? [copy("Battery-powered warmth", "heat")] : touch ? [copy("Tap with an exposed fingertip", "expose")] : [],
          },
        };
      });
      return modelResponse({ suite_strategy: { core_buying_reason: "See where active warmth is applied", primary_fact_ids: ["heat", "zone"],
        key_image_ids: [items[13].item_id], proposal_kind: "distinct" }, items });
    },
  });
  assert.equal(plan.imageCount, 20, JSON.stringify(plan.marketingPlan.quality));
  assert.equal(plan.marketingPlan.quality.repairs[0].simplified, true);
  assert.ok(!plan.marketingPlan.quality.issues.some(({ code }) => code === "unsupported-functional-render" || code === "functional-effect-not-planned"));
  const [touch, heat] = [plan.items[4], plan.items[13]];
  assert.notEqual(touch.marketingAssignment.creativeBrief.action, heat.marketingAssignment.creativeBrief.action);
  assert.match(touch.prompt, /Bend the index finger to tap/u);
  assert.ok(heat.prompt.includes(heatEffect));
  assert.doesNotMatch(touch.prompt, /No added text/u);
  const design = (item) => item.prompt.split("\n").find((line) => line.startsWith("SERIES DESIGN:"));
  assert.match(design(heat), /white sans-serif on solid deep charcoal/u);
  assert.equal(design(touch), design(heat));
  for (const [item, support, caption] of [[touch, 3, "Tap with an exposed fingertip"], [heat, 4, "Battery-powered warmth"]]) {
    const images = buildCreationItemReferenceImages(item, references, roles);
    const labels = buildCreationGenerationReferenceImageLabels(images, roles, item);
    const prompt = buildCreationItemGenerationPrompt(item.prompt, { targetLanguage: "en" }, item, { hasReferenceImages: true });
    assert.deepEqual(item.marketingAssignment.referenceIndexes, [2, support]);
    assert.deepEqual(images.map(({ filename }) => filename), [references[1].filename, references[support - 1].filename]);
    assert.equal(labels[0], "Attachment 1.");
    assert.match(labels[1], /assigned evidence/u);
    assert.equal(prompt.split("The first attachment is the subject.").length, 2);
    assert.doesNotMatch([prompt, ...labels].join("\n"), /black five-finger glove|ribbed fabric|silver control dial|primary subject directly/u);
    assert.ok(prompt.includes(JSON.stringify(caption)));
  }
});

test("a mixed repair keeps usable returned slots even if another row is invalid or unsolicited", async () => {
  const original = draft(6);
  let calls = 0;
  const plan = await requestCreationMarketingCarouselPlan({ input, referenceImages: references, config,
    fetchImpl: async (_url, init) => {
      if (++calls === 1) return modelResponse({ ...original, items: original.items.slice(0, 4) });
      const { repair_request } = planningContext(JSON.parse(init.body));
      const itemId = repair_request.targets.find(({ source_index }) => source_index === 5)?.item_id;
      return modelResponse({ ...original, items: itemId ? [
        { ...original.items[4], item_id: itemId },
        { ...original.items[1], item_id: "unsolicited" },
      ] : [] });
    },
  });
  assert.equal(plan.imageCount, 6);
  assert.equal(plan.items[1].marketingAssignment.authoredPrompt, original.items[1].prompt);
});

test("optional attribution and unused attachment indexes do not invalidate an otherwise supported photograph", async () => {
  const original = draft(6);
  original.items[4].audience_ids = ["unknown"];
  original.items[4].reference_indexes.push(99);
  let calls = 0;
  const plan = await requestCreationMarketingCarouselPlan({ input, referenceImages: references, config,
    fetchImpl: async () => {
      calls += 1;
      return modelResponse(original);
    },
  });
  assert.equal(calls, 1);
  assert.equal(plan.imageCount, 6);
  assert.deepEqual(plan.items[4].marketingAssignment.referenceIndexes, [2]);
  assert.deepEqual(plan.items[4].marketingAssignment.audienceIds, []);
});

test("a batch with no extracted facts can still author photographs of the attached subject", async () => {
  const analysis = { recommendations: roles, productInsights: null, audienceStrategy: null, skuSubjects: [] };
  const plan = await requestCreationMarketingCarouselPlan({
    input: { ...input, productInsights: null, productDescription: "", analysisValidated: false, marketingBatchId: "subject-only" },
    referenceImages: references.map((image) => ({ ...image, base64: image.buffer.toString("base64") })),
    config, loadBatchAnalysis: async () => ({ analysis }),
    fetchImpl: async (_url, init) => {
      const context = planningContext(JSON.parse(init.body));
      const targets = context.repair_request?.targets;
      if (!targets) {
        assert.equal(context.reuse_analysis, false);
        return modelResponse({ items: [] });
      }
      assert.equal(context.repair_request.simplified, true);
      const [{ id }] = context.product_insights.confirmedFacts;
      return modelResponse({
        suite_strategy: { core_buying_reason: "核对实际商品", primary_fact_ids: [id], key_image_ids: [targets[0].item_id], proposal_kind: "variant" },
        items: targets.map(({ item_id, source_index }) => ({ item_id, fact_ids: [id], image_type: "detail-macro",
          title: directions[source_index - 1], marketing_goal: `核对实物视面 ${source_index}`, prompt: `使用主体，${directions[source_index - 1]}。` })),
      });
    },
  });
  assert.equal(plan.imageCount, 6);
  assert.ok(plan.items.every(({ referenceSelection }) => referenceSelection.referenceIndexes.join() === "2"));
});

test("a batch fills all slots after an empty draft and two empty repairs", async () => {
  const original = draft(20);
  let calls = 0;
  const plan = await requestCreationMarketingCarouselPlan({
    input: { ...input, imageCount: 20, marketingBatchId: "empty-ai-batch", variationSeed: "empty-ai-one" },
    referenceImages: references, config,
    fetchImpl: async () => { calls += 1; return modelResponse({ ...original, items: [] }); },
  });
  assert.equal(calls, 3);
  assert.equal(plan.imageCount, 20);
  assert.equal(plan.marketingPlan.validation.missingCount, 0);
});

test("missing third state and a copied subject description are repaired without changing valid slots", async () => {
  const payload = draft(6);
  const first = structuredClone(payload);
  first.items[1].creative_brief.panels.pop();
  first.items[3].prompt += facts[0].text;
  let calls = 0;
  const plan = await requestCreationMarketingCarouselPlan({ input, referenceImages: references, config,
    fetchImpl: async (_url, init) => {
      if (++calls === 1) return modelResponse(first);
      const { repair_request } = planningContext(JSON.parse(init.body));
      assert.deepEqual(repair_request.targets.map(({ source_index }) => source_index), [2, 4]);
      const [steps, detail] = repair_request.targets;
      const revised = { ...first.items[1], item_id: steps.item_id };
      revised.creative_brief = { ...revised.creative_brief, layout_kind: "diptych", layout: "双联，上格与下格" };
      revised.fact_ids = ["lid", "fill"];
      revised.reference_needs = [{ ...revised.reference_needs[0], fact_ids: revised.fact_ids }];
      return modelResponse({
        suite_strategy: { ...payload.suite_strategy, primary_fact_ids: revised.fact_ids, key_image_ids: [steps.item_id] },
        items: [revised, { ...payload.items[3], item_id: detail.item_id }],
      });
    },
  });
  assert.equal(calls, 2);
  assert.equal(plan.imageCount, 6);
  assert.match(plan.items[1].prompt, /One image with 2 clearly separated panels/);
  assert.doesNotMatch(plan.items[3].prompt, /金色杯身/);
});

test("frozen server submission sends the previewed assignment and copy without a new model plan", { timeout: 90000 }, async (t) => {
  let planningCalls = 0;
  let sharedAnalysisCalls = 0;
  const generated = [];
  const upstream = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200).end(); return; }
    const parts = [];
    for await (const part of request) parts.push(part);
    const raw = Buffer.concat(parts).toString();
    const body = JSON.parse(raw);
    if (body.text?.format?.name === "creation_reference_analysis_json") {
      sharedAnalysisCalls += 1;
      assert.match(contents(body)[0].text, /候选成交主张/);
      assert.doesNotMatch(contents(body)[0].text, /标志画面逐件|三张带字/);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ output_text: JSON.stringify({
        summary: "杯具分析", product_name: "便携杯", reference_roles: roles,
        product_insights: { confirmed_facts: facts, storyboard_openings: [
          { slot: 1, buying_reason: "打开即可补充饮品", signature_visual: "俯拍操作过程", opening: "依序呈现开盖和加饮品", fact_ids: ["lid", "fill"] },
        ] },
      }) }));
      return;
    }
    if (!body.tools?.some(({ type }) => type === "image_generation")) {
      planningCalls += 1;
      const context = planningContext(body);
      if (context.batch_position) {
        assert.equal(context.primary_reference_index, 2);
        assert.equal(context.reuse_analysis, true);
        assert.ok(context.candidate_claims[0]?.buying_reason);
        assert.equal(context.storyboard_start, undefined);
        assert.equal(contents(body).filter(({ type }) => type === "input_image").length, 0);
      }
      response.writeHead(200, { "content-type": "application/json" });
      const value = draft(context.repair_request?.original_task_count || context.task_count);
      if (context.batch_position && context.repair_request?.simplified && context.repair_request.original_task_count === 20) {
        const targets = context.repair_request.targets;
        value.items = targets.map(({ item_id, source_index }) => ({
          ...(context.batch_position === 1 ? { item_id } : { source_index }),
          fact_ids: [source_index === 3 ? "nominal" : "identity"], image_prompt: `AI 批次 ${context.batch_position}：使用主体，${directions[source_index - 1]}。`,
          image_type: source_index === 3 ? "spec-table" : "generic-hero",
          creative_brief: { canvas_copy: context.batch_position === 1 && source_index === 3 ? [copy("标称容量 500 mL", "nominal", "右侧")] : [] },
        }));
        value.suite_strategy = { core_buying_reason: "核对实物", primary_fact_ids: ["identity"], key_image_ids: [targets[0].item_id], proposal_kind: "variant" };
      } else if (context.task_count === 20) {
        value.items = value.items.map((item) => ({ ...item, prompt: "", fact_ids: ["unknown"] }));
      } else if (context.repair_request?.original_task_count === 20) {
        value.items = [];
      }
      if (context.batch_position === 2 && context.task_count !== 20 && context.repair_request?.original_task_count !== 20) {
        value.items = context.repair_request ? [] : value.items.slice(0, 3);
      }
      if (context.batch_position === 3 && context.task_count !== 20 && context.repair_request?.original_task_count !== 20) value.items = [];
      response.end(JSON.stringify({ output_text: JSON.stringify(value) }));
      return;
    }
    generated.push(body);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output: [{ type: "image_generation_call", result: png }] } })}\n\n`);
  });
  await new Promise((done) => upstream.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { upstream.closeAllConnections(); upstream.close(done); }));
  const portFinder = createServer();
  await new Promise((done) => portFinder.listen(0, "127.0.0.1", done));
  const port = portFinder.address().port;
  await new Promise((done) => portFinder.close(done));
  const folder = await mkdtemp(join(tmpdir(), "creation-marketing-carousel-"));
  const child = spawn(process.execPath, ["server.mjs"], { windowsHide: true, cwd: join(import.meta.dirname, ".."),
    env: { ...process.env, PORT: String(port), IMAGE_STUDIO_OUTPUT_DIR: join(folder, "out"), IMAGE_STUDIO_LOCAL_DATA_DIR: join(folder, "data") },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let diagnostics = "";
  child.stderr.on("data", (chunk) => { diagnostics += chunk; });
  t.after(async () => {
    if (child.exitCode === null) { const stopped = once(child, "exit"); child.kill(); await stopped; }
    await rm(folder, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt += 1) {
    try { if ((await fetch(origin + "/api/creation/sets")).ok) { ready = true; break; } } catch {}
    await delay(50);
  }
  assert.ok(ready, diagnostics);
  const form = (overrides = {}) => {
    const data = new FormData();
    const fields = { ...input, ...config, baseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, imageRoute: "a",
      selectedRoles: [], generationStartDelayMs: 200, generationConcurrency: 6, clientSessionId: "new-marketing-carousel-test", ...overrides };
    for (const [key, value] of Object.entries(fields)) data.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    for (const image of references) data.append("referenceImages", new File([image.buffer], image.filename, { type: image.mimeType }));
    return data;
  };
  const preview = await fetch(origin + "/api/creation/plan", { method: "POST", body: form() });
  const previewBody = await preview.json();
  assert.equal(preview.status, 200, JSON.stringify(previewBody));
  const plan = previewBody.plan;
  assert.equal(plan.marketingPlan.contractVersion, 39);
  assert.equal(planningCalls, 1);
  const generation = await fetch(origin + "/api/creation/generate", { method: "POST", body: form({ effectivePlan: plan }) });
  const result = await generation.text();
  assert.doesNotMatch(result, /event: error/u);
  assert.equal(planningCalls, 1);
  assert.equal(generated.length, 6, result.slice(-2500));
  const panelRequest = generated.find((body) => contents(body).some(({ text }) => text?.includes("One image with 3 clearly separated panels")));
  const rawImages = (body) => contents(body).filter(({ type }) => type === "input_image").map(({ image_url }) => image_url);
  const imageData = (image) => "data:image/png;base64," + image.buffer.toString("base64");
  assert.deepEqual(rawImages(panelRequest), [imageData(references[1]), imageData(references[2])]);
  assert.ok(generated.filter((body) => body !== panelRequest).every((body) => rawImages(body).length === 1));
  assert.ok(generated.every((body) => !JSON.stringify(body).includes("金色杯身外观描述")));
  const complete = result.split(/\r?\n\r?\n/u).find((event) => event.startsWith("event: complete"));
  const { set } = JSON.parse(complete.match(/^data: (.+)$/mu)[1]);
  const store = createCreationSetStore({ outputDir: join(folder, "out"), publicBasePath: "/output" });
  const manifest = await store.readManifest(set.setId);
  await store.saveManifest({ ...manifest, items: manifest.items.map((item) => item.itemId === "image-2" ? { ...item, status: "failed" } : item) });
  const repair = await fetch(origin + "/api/creation/repair", { method: "POST", body: form({ setId: set.setId, itemId: "image-2" }) });
  const repaired = await repair.text();
  assert.doesNotMatch(repaired, /event: (?:error|item_failed)/u);
  assert.equal(planningCalls, 1);
  assert.equal(generated.length, 7);
  assert.deepEqual(rawImages(generated.at(-1)), rawImages(panelRequest));
  assert.deepEqual(contents(generated.at(-1)), contents(panelRequest));
  const changed = await fetch(origin + "/api/creation/generate", { method: "POST", body: form({ effectivePlan: plan, productDescription: "不同的资料" }) });
  assert.match(await changed.text(), /商品资料或规划条件已变化/);
  assert.equal(generated.length, 7);
  const legacyForm = form({ imageCount: 1, variationSeed: "legacy-frozen" });
  const legacyBase = buildCreationPlan({ ...input, imageCount: 1 });
  const legacy = applyCreationMarketingPlan(legacyBase, { items: [{
    item_id: "legacy-hero", title: "旧首图", image_type: "generic-hero", marketing_goal: "商品展示",
    prompt: "完整主体在木台上自然展示。", fact_ids: ["identity"], reference_indexes: [2],
  }] }, { count: 1, referenceCount: references.length, primaryIndex: 2, referenceImages: references });
  Object.assign(legacy.marketingPlan, { version: 53, primaryReferenceIndex: 2,
    inputFingerprint: creationMarketingInputFingerprint(Object.fromEntries(legacyForm), references, { planningContractVersion: 38 }) });
  legacyForm.set("effectivePlan", JSON.stringify(legacy));
  const legacyGeneration = await fetch(origin + "/api/creation/generate", { method: "POST", body: legacyForm });
  const legacyEvents = await legacyGeneration.text();
  assert.doesNotMatch(legacyEvents, /event: (?:error|item_failed)/u);
  assert.equal(planningCalls, 1);
  assert.equal(generated.length, 8);
  assert.match(JSON.stringify(generated.at(-1)), /完整主体在木台上自然展示/u);
  const batchResponse = await fetch(origin + "/api/creation/plan", { method: "POST", body: form({
    marketingBatchId: "new-carousel-batch", marketingBatchPosition: 1, marketingBatchSize: 3,
    variationSeed: "batch-one", analysisValidated: false,
  }) });
  const batch = await batchResponse.json();
  assert.equal(batchResponse.status, 200, JSON.stringify(batch));
  assert.equal(sharedAnalysisCalls, 1);
  assert.equal(planningCalls, 2);
  assert.equal(batch.plan.imageCount, 6);
  assert.equal(batch.plan.marketingPlan.requestTrace.analysis.source, "batch");
  const options = { marketingBatchId: "new-carousel-batch", marketingBatchPosition: 2, marketingBatchSize: 3, variationSeed: "batch-short", analysisValidated: false };
  const shortResponse = await fetch(origin + "/api/creation/plan", { method: "POST", body: form(options) });
  const shortBody = await shortResponse.json();
  assert.equal(shortResponse.status, 200, JSON.stringify(shortBody));
  const previewed = shortBody.plan;
  assert.equal(previewed.promptPlanningMode, "ai-batch");
  assert.equal(previewed.imageCount, 6);
  const beforePlanning = planningCalls;
  const beforeImages = generated.length;
  const submitted = await fetch(origin + "/api/creation/generate", { method: "POST", body: form({
    ...options, imageCount: previewed.imageCount, effectivePlan: previewed,
    selectedRoles: previewed.marketingPlan.effectiveSelectedRoles || [],
  }) });
  const events = await submitted.text();
  assert.doesNotMatch(events, /event: (?:error|item_failed)/u);
  assert.equal(planningCalls, beforePlanning);
  assert.equal(generated.length - beforeImages, 6, events.slice(-1800));
  assert.match(JSON.stringify(generated.slice(beforeImages)), /上方俯拍操作步骤/u);

  const failed = await fetch(origin + "/api/creation/plan", { method: "POST", headers: { Accept: "text/event-stream" }, body: form({
    ...options, marketingBatchPosition: 3, variationSeed: "batch-zero",
  }) });
  const failedEvents = await failed.text();
  assert.doesNotMatch(failedEvents, /event: error/u);
  assert.match(failedEvents, /event: complete/u);
  assert.equal(generated.length - beforeImages, 6);

  const eightSuites = Array.from({ length: 8 }, (_, index) => index + 1).map((position) => ({ ...options, imageCount: 20, marketingBatchId: "recovered-carousel-batch",
    marketingBatchPosition: position, marketingBatchSize: 8, variationSeed: `recovered-${position}` }));
  const plans = await Promise.all(eightSuites.map(async (batchOptions) => {
    const response = await fetch(origin + "/api/creation/plan", { method: "POST", body: form(batchOptions) });
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.plan.imageCount, 20);
    assert.equal(body.plan.promptPlanningMode, "ai-batch");
    return body.plan;
  }));
  const planningBeforeSubmission = planningCalls;
  const imagesBeforeSubmission = generated.length;
  await Promise.all(plans.map(async (effectivePlan, index) => {
    const response = await fetch(origin + "/api/creation/generate", { method: "POST", body: form({
      ...eightSuites[index], effectivePlan, selectedRoles: effectivePlan.marketingPlan.effectiveSelectedRoles,
    }) });
    const events = await response.text();
    assert.doesNotMatch(events, /event: (?:error|item_failed)/u);
    assert.match(events, /event: complete/u);
  }));
  assert.equal(planningCalls, planningBeforeSubmission);
  const sent = generated.slice(imagesBeforeSubmission);
  assert.equal(sent.length, 160);
  assert.equal(sent.filter((body) => contents(body).some(({ text }) => text?.includes('右侧 "标称容量 500 mL"'))).length, 1);
  const uncaptionedSpec = sent.find((body) => contents(body).some(({ text }) => text?.includes(plans[1].items[2].marketingAssignment.authoredPrompt)));
  assert.doesNotMatch(JSON.stringify(uncaptionedSpec), /free of added words|CANVAS TEXT POLICY/u);
  for (const effectivePlan of plans) {
    for (const item of effectivePlan.items) {
      const matches = sent.filter((body) => contents(body).some(({ text }) => text?.includes(item.marketingAssignment.authoredPrompt)));
      assert.equal(matches.length, 1);
      assert.deepEqual(rawImages(matches[0]), [imageData(references[1])]);
    }
  }
});
