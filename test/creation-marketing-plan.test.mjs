import test from "node:test";
import assert from "node:assert/strict";
import { applyCreationPlanEvidenceRequirements, buildCreationPlan, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import { normalizeCreationProductInsights } from "../lib/creation-product-insights.mjs";
import { requestCreationMarketingPlan, creationMarketingInputFingerprint } from "../lib/creation-marketing-agent.mjs";
import { applyCreationMarketingPlan, buildCreationMarketingContext, CREATION_MARKETING_PLAN_MODE } from "../lib/creation-marketing-plan.mjs";
import { createPromptAgentRequestBody, extractPromptAgentJson, requestPromptAgentAnalysis, consumePromptAgentSse } from "../lib/prompt-agent.mjs";
import { normalizeCreationSetManifest } from "../lib/creation-store.mjs";
import { buildCreationRepairPlan } from "../lib/creation-repair.mjs";
import { buildCreationItemReferenceImages, buildCreationGenerationReferenceImageLabels } from "../lib/creation-reference-labels.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";

const referenceImages = [{ filename: "gloves.png", mimeType: "image/png", base64: "Z2xvdmVz", buffer: Buffer.from("gloves") }];
const config = { baseUrl: "http://localhost:9/v1", endpointPath: "/responses", imageRoute: "a", apiKey: "secret-local-test-only", responsesModel: "test-vision-model" };

test("new functional renders keep staging out of captions and bind capacity to its qualifier", () => {
  const { input, payload } = marketingPlanFixture(4);
  input.targetLanguage = "fr-FR";
  const row = payload.items[1];
  const effect = "Lumière chaude translucide sur le tissu, texture et contour visibles.";
  Object.assign(row.creative_brief, { functional_role: "fusion", focus_fact_id: "heat", typography: "Titre large, données en deux lignes sur le bord droit.", effect_visual: effect });
  row.prompt = `${effect} Titre « Chaleur visible ». Légende « Zone illustrée sur un gant ; le second gant reste hors cadre. ». Texte « 3000 mAh » ; « Capacité par gant ou par paire non précisée ».`;
  const opts = { count: 4, referenceCount: 1, primaryIndex: 1, functionalRenders: true };
  const result = applyCreationMarketingPlan(buildCreationPlan(input), payload, opts);
  const rendered = result.items[1];
  assert.match(rendered.marketingAssignment.authoredPrompt, /« Zone illustrée sur un gant »/u);
  assert.doesNotMatch(rendered.marketingAssignment.authoredPrompt, /«[^»]*hors cadre/u);
  assert.match(rendered.prompt, /le second gant reste hors cadre/u);
  assert.match(rendered.prompt, /CAPACITY COPY:[^\n]*3000 mAh[^\n]*Capacité par gant ou par paire non précisée/u);
  assert.match(rendered.prompt, /FRAME TYPOGRAPHY:[^\n]*only the exact quoted on-image copy[^\n]*Leave out all other wording/u);
  assert.match(rendered.prompt, /MARKETING COPY LAYOUT:[^\n]*key number[^\n]*qualifier[^\n]*dense single column/u);
});

test("only the new fusion render freezes the full upload set even above the scoped byte budget", () => {
  const { input, payload } = marketingPlanFixture(4);
  const images = ["information.png", "effect.png", "size-guide.png", "subject.png"].map((filename, index) => ({
    filename, referenceIndex: index + 1, byteLength: 2 * 1024 * 1024,
  }));
  const base = buildCreationPlan(input);
  base.referenceImageRoles = images.map(({ filename, referenceIndex }) => ({ index: referenceIndex, filename, role: ["feature", "feature", "dimensions", "reference-product"][referenceIndex - 1] }));
  for (const [index, role] of [[1, "fusion"], [2, "independent"], [3, "independent"]]) {
    const row = payload.items[index];
    row.image_type = "selling-point-stack";
    row.reference_indexes = [4];
    row.reference_needs = [];
    Object.assign(row.creative_brief, { visual_form: "functional-render", text_density: "minimal", functional_role: role, focus_fact_id: "heat", typography: `Layout direction ${index}`, scene: `Winter equipment bench ${index}` });
  }
  const plan = applyCreationMarketingPlan(base, payload, { count: 4, referenceCount: 4, primaryIndex: 4, functionalRenders: true, referenceImages: images });
  const [, fusion, ...independent] = plan.items;
  assert.deepEqual(fusion.marketingAssignment.referenceIndexes, [4, 1, 2, 3]);
  assert.equal(fusion.referenceSelection.allReferences, true);
  assert.deepEqual(buildCreationItemReferenceImages(fusion, images), [images[3], ...images.slice(0, 3)]);
  assert.throws(() => buildCreationItemReferenceImages(fusion, images.filter((image) => image.referenceIndex !== 3)), /全部原图/u);
  assert.match(fusion.prompt, /INFORMATION FUSION:[^\n]+Read every attached subject and information image/u);
  for (const item of independent) {
    assert.deepEqual(item.marketingAssignment.referenceIndexes, [4]);
    assert.match(item.prompt, /FOCUSED FUNCTION:/u);
    assert.doesNotMatch(item.prompt, /INFORMATION FUSION:/u);
  }
  for (const [index, item] of plan.items.slice(1).entries()) {
    assert.ok(item.prompt.includes(`Planned setting: Winter equipment bench ${index + 1}`));
    assert.match(item.prompt, /FUNCTIONAL RENDER SET:[^\n]+credible physical support[^\n]+relevant surface or environmental cue/u);
    assert.doesNotMatch(item.prompt, /If this frame has no background direction, use seamless pure white/u);
    assert.ok(item.prompt.includes(`FRAME TYPOGRAPHY: Layout direction ${index + 1}`));
    assert.match(item.prompt, /MARKETING COPY LAYOUT:/u);
  }
  assert.doesNotMatch(plan.items[0].prompt, /FUNCTIONAL RENDER SET:|MARKETING COPY LAYOUT:/u);
});

test("marketing schema supports a complete batch and text-only product input", () => {
  const body = createPromptAgentRequestBody({ images: [], mode: CREATION_MARKETING_PLAN_MODE, responsesModel: "test-model" });
  assert.equal(body.text.format.name, "creation_marketing_plan_json");
  assert.equal(body.text.format.schema.properties.items.maxItems, 20);
  assert.ok(body.text.format.schema.required.includes("product_insights"));
  assert.ok(body.text.format.schema.required.includes("items"));
  assert.match(body.input[0].content[0].text, /电商视觉营销专家/);
  assert.match(body.input[0].content[0].text, /一次回答.*完整的 task_count/);
  assert.match(body.input[0].content[0].text, /image_type 必须逐字使用 allowed_image_types 中的 image_type 值/);
  assert.match(body.input[0].content[0].text, /每条 marketing_goal 描述本张的具体用途/);
  assert.equal(body.text.format.schema.properties.items.items.properties.reference_indexes.maxItems, undefined);
});

test("audience segments retain concrete contexts and reject invalid evidence", () => {
  const { input } = marketingPlanFixture();
  const normalized = normalizeCreationProductInsights(input.productInsights, { referenceCount: 1 });
  assert.equal(normalized.audienceSegments.length, 3);
  assert.equal(normalized.audienceSegments[0].priority, "primary");
  assert.match(normalized.audienceSegments[0].context, /骑车通勤/);
  assert.equal(normalized.painPoints.length, 1);
  const invalid = structuredClone(input.productInsights);
  invalid.audience_segments[0].fact_ids = ["missing"];
  assert.equal(normalizeCreationProductInsights(invalid, { referenceCount: 1 }).audienceSegments.length, 2);
});

test("storyboard slots discard invalid facts, repeated openings and overflow without reassigning them", () => {
  const { input } = marketingPlanFixture();
  const start = { slot: 2, opening: "并肩站在窗边观察商品", fact_ids: ["appearance"] };
  const insights = normalizeCreationProductInsights({ ...input.productInsights, storyboard_openings: [
    { ...start, slot: 1, fact_ids: ["appearance", "unknown"] }, start,
    { ...start, slot: 3 }, { ...start, opening: "相同位置" },
    { ...start, slot: 10, opening: "第十套的采购核对镜头" }, { ...start, slot: 11, opening: "超出分析预算" },
  ] }, { referenceCount: 1 });
  assert.deepEqual(insights.storyboardOpenings, [
    { slot: 2, opening: start.opening, factIds: ["appearance"] },
    { slot: 10, opening: "第十套的采购核对镜头", factIds: ["appearance"] },
  ]);
});

test("a free storyboard auxiliary render follows its planned background with a product-specific opening", () => {
  const { input, payload } = marketingPlanFixture(3);
  const effect = payload.items[1];
  effect.image_type = "comparison-proof";
  const surfaceTint = "A faint amber surface tint on the back and fingers, without a glowing outline.";
  effect.prompt = `Entire closed glove over a midnight-blue backdrop. ${surfaceTint}`;
  effect.creative_brief.visual_form = "functional-render";
  effect.creative_brief.effect_visual = surfaceTint;
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, {
    count: 3, referenceCount: 1, primaryIndex: 1, storyboardStart: { sourceIndex: 2 },
  });
  assert.match(plan.items[0].prompt, /OPENING IMAGE/);
  assert.match(plan.items[1].prompt, /midnight-blue backdrop[\s\S]+AUXILIARY RENDER/);
  assert.match(plan.items[1].prompt, /preserve the authored subject count, pose, orientation, arrangement, camera angle and physical support/i);
  assert.ok(plan.items[1].prompt.includes(surfaceTint));
  assert.match(plan.items[1].prompt, /Use the planned effect treatment, boundary and intensity/);
  assert.match(plan.items[1].prompt, /distinct translucent diagram layer[\s\S]+boundary legible[\s\S]+true base color/);
  assert.doesNotMatch(plan.items[1].prompt, /warm emissive heat flow|shaped key and rim lighting/);
  assert.doesNotMatch(plan.items[1].prompt, /choose a new reference-supported pose|arrangement of the complete sellable unit/i);
  assert.doesNotMatch(plan.items[1].prompt, /WHITE RENDER:/);
  const legacy = applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 3, referenceCount: 1, primaryIndex: 1 });
  assert.match(legacy.items[1].prompt, /CONTEXTUAL RENDER:/);
  assert.match(legacy.items[1].prompt, /choose a new reference-supported pose/i);
});

test("the retired catalog option is absent in new planning and available for a platform hard requirement", () => {
  const { input, payload } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  const options = { count: 1, referenceCount: 1, primaryIndex: 1 };
  const catalog = payload.items[0];
  catalog.image_type = "clean-catalog-main";
  catalog.prompt = "Show the complete product on a charcoal workbench with restrained side light.";
  const types = (plan) => buildCreationMarketingContext(input, plan, referenceImages).allowed_image_types.map(({ image_type }) => image_type);
  assert.ok(!types(base).includes("clean-catalog-main"));
  const opened = applyCreationMarketingPlan(base, payload, options).items[0];
  assert.equal(opened.imageType, "generic-hero");
  assert.match(opened.prompt, /charcoal workbench/);
  assert.doesNotMatch(opened.prompt, /RGB 255|STRICT WHITE PRODUCT|WHITE RENDER/);

  base.platformProfile = { ...base.platformProfile, slots: [{ imageType: "clean-catalog-main", constraints: [{ level: "blocking" }] }] };
  catalog.creative_brief.visual_form = "product-photograph";
  assert.ok(types(base).includes("clean-catalog-main"));
  const required = applyCreationMarketingPlan(base, payload, options).items[0];
  assert.equal(required.imageType, "clean-catalog-main");
  assert.match(required.prompt, /STRICT WHITE PRODUCT.*RGB 255/);
});

test("new marketing drafts send unrequested white settings to repair, including selected render roles", () => {
  const { input, payload } = marketingPlanFixture(4);
  const [opening, cg, detail, acceptable] = payload.items;
  opening.image_type = "clean-catalog-main";
  opening.prompt = "Pure white RGB 255/255/255 studio background. Frame the entire pair on a matte platform.";
  cg.image_type = "ownership-atmosphere";
  cg.creative_brief.visual_form = "commercial-cg";
  cg.creative_brief.text_density = "none";
  cg.creative_brief.scene = "纯白商业CG棚拍台面";
  detail.image_type = "comparison-proof";
  detail.prompt = "Vue de près sur fond blanc, cadrée sur le gant.";
  acceptable.prompt = "在试戴长凳旁展示操作，白色 HOT 印字保持原样，避免白底。";
  const base = buildCreationPlan(input);
  const options = { count: 4, referenceCount: 1, primaryIndex: 1, selectedRoles: ["hero", "atmosphere", "effect-comparison"] };
  const plan = applyCreationMarketingPlan(base, payload, { ...options, userSupplement: "突出操作结构" });
  assert.deepEqual(plan.marketingPlan.validation.removedItems.map(({ sourceIndex }) => sourceIndex), [1, 2, 3]);
  assert.ok(plan.marketingPlan.validation.removedItems.every(({ reason }) => /按商品用途重做背景/u.test(reason)));
  assert.equal(plan.items[0].marketingAssignment.authoredPrompt, acceptable.prompt);

  const explicit = applyCreationMarketingPlan(base, payload, { ...options, userSupplement: "请用纯白棚拍背景。" });
  assert.equal(explicit.items[0].marketingAssignment.authoredPrompt, opening.prompt);
  assert.equal(explicit.items[1].marketingAssignment.creativeBrief.scene, cg.creative_brief.scene);

  const locked = applyCreationMarketingPlan(base, payload, { ...options, lockedItems: [opening] });
  assert.equal(locked.items[0].prompt, opening.prompt);
  const frozen = applyCreationMarketingPlan(locked, { items: [opening] }, { count: 1, referenceCount: 1, primaryIndex: 1, allowPartial: false });
  assert.equal(frozen.items[0].prompt, opening.prompt);
  assert.equal(frozen.items[0].imageType, "clean-catalog-main");
});

test("automatic storyboard information layouts receive no heat rendering directive", () => {
  const { input, payload } = marketingPlanFixture(3);
  const detail = payload.items[2];
  detail.image_type = "comparison-proof";
  detail.prompt = "Photograph the palm texture and glove fit in neutral light.";
  Object.assign(detail.creative_brief, { visual_form: "information-layout", effect_visual: "" });
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, {
    count: 3, referenceCount: 1, primaryIndex: 1, storyboardStart: { sourceIndex: 2 },
  });
  assert.match(plan.items[2].prompt, /VISIBLE PRODUCT SURFACES:/u);
  assert.match(plan.items[2].prompt, /Follow the authored crop and subject count/u);
  assert.doesNotMatch(plan.items[2].prompt, /AUXILIARY RENDER:|warm emissive heat flow/u);
});

test("source-backed heat fills stay on dorsal fabric in full and cropped views", () => {
  const { input, payload } = marketingPlanFixture(3);
  payload.product_insights.confirmed_facts.find(({ id }) => id === "heat").text = "产品说明标注内置加热芯片，五指与手背加热。";
  const [hero, coverage, detail] = payload.items;
  coverage.image_type = "comparison-proof";
  coverage.creative_brief.visual_form = "functional-render";
  coverage.creative_brief.effect_visual = "Un remplissage de surface orange translucide couvre le dos de la main et les cinq doigts.";
  coverage.prompt = "Une main vue de dos, fond sombre, halo orange doux. " + coverage.creative_brief.effect_visual;
  detail.image_type = "detail-macro";
  detail.fact_ids.push("heat");
  detail.creative_brief.visual_form = "macro-evidence";
  detail.creative_brief.effect_visual = "Le remplissage de surface s’arrête au bord du tissu de l’index.";
  detail.prompt = "L’index est vu de dos, la paume reste hors champ. " + detail.creative_brief.effect_visual;
  const options = { count: 3, referenceCount: 1, primaryIndex: 1, storyboardStart: { sourceIndex: 2 } };
  const basePlan = buildCreationPlan(input);
  const plan = applyCreationMarketingPlan(basePlan, payload, options);
  assert.equal(plan.items[0].itemId, hero.item_id);
  assert.doesNotMatch(plan.items[0].prompt, /HEAT AREA DIAGRAM/u);
  assert.match(plan.items[1].prompt, /HEAT AREA DIAGRAM:[^\n]+Interpret any authored halo as this bounded overlay/u);
  assert.match(plan.items[2].prompt, /MACRO CROP:[\s\S]+HEAT AREA DIAGRAM:[^\n]+edges of the actual fabric[^\n]+opposite palm/u);
  assert.match(plan.items[2].prompt, /Match the original tip coverage in the reference/u);
  assert.doesNotMatch(plan.items[2].prompt, /AUXILIARY RENDER:/u);
  const manual = applyCreationMarketingPlan(basePlan, payload, { ...options, selectedRoles: ["", "effect-comparison"] });
  assert.doesNotMatch(manual.items[1].prompt, /HEAT AREA DIAGRAM/u);
  Object.assign(coverage.creative_brief, { functional_role: "fusion", focus_fact_id: "heat", typography: "Titre en haut et légende discrète" });
  const fusion = applyCreationMarketingPlan(basePlan, payload, { ...options, functionalRenders: true, fusionScreenDemo: false });
  const fusionPrompt = fusion.items[1].prompt;
  assert.match(fusionPrompt, /thumb, index, middle, ring, and little fingers through all five closed fabric tips/u);
  assert.match(fusionPrompt, /SCREEN USE IN COPY ONLY/u);
  assert.equal(buildCreationSubmittedPlan({ effectivePlan: fusion }).items[1].prompt, fusionPrompt);
});

test("storyboard partial photographs and macros keep the planned frame boundaries", () => {
  const { input, payload } = marketingPlanFixture(3);
  const [, photo, macro] = payload.items;
  photo.image_type = "detail-macro";
  photo.prompt = "Photograph the glove from the fingers to the base of the wrist, with the controller out of frame.";
  photo.creative_brief.visual_form = "product-photograph";
  photo.creative_brief.effect_visual = "";
  macro.prompt = "Photograph the wrist controller and wrist seam in macro, with all fingers out of frame.";
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, {
    count: 3, referenceCount: 1, primaryIndex: 1, storyboardStart: { sourceIndex: 2 },
  });
  assert.doesNotMatch(plan.items[0].prompt, /FRAME BOUNDARIES:/u);
  assert.match(plan.items[1].prompt, /FRAME BOUNDARIES:.*match the visible structure and markings within the crop\.[\s\S]*controller out of frame/u);
  assert.match(plan.items[1].prompt, /^PRODUCT FIDELITY:.*surfaces in this shot/u);
  assert.match(plan.items[1].prompt, /let the product continue beyond the frame edge/u);
  assert.match(plan.items[1].prompt, /show the point of contact.*bend visible at the relevant joints/u);
  assert.match(plan.items[2].prompt, /MACRO CROP:[\s\S]*fingers out of frame/u);
});

async function planned(count = 20, modify = (value) => value) {
  const { input, payload } = marketingPlanFixture(count);
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    const request = JSON.parse(init.body);
    assert.equal(request.text.format.name, "creation_marketing_plan_json");
    assert.ok(!JSON.stringify(request.input).includes(config.apiKey));
    return new Response(JSON.stringify({ output_text: JSON.stringify(modify(payload)) }), { headers: { "content-type": "application/json" } });
  } });
  return { input, plan, calls };
}

test("one model call returns 20 final prompts without the template slot limit", async () => {
  const { plan, calls } = await planned();
  assert.equal(calls, 1);
  assert.equal(plan.promptPlanningMode, "ai-batch");
  assert.equal(plan.items.length, 20);
  assert.equal(plan.carouselImageCount, 20);
  assert.equal(plan.platformSetOverrides.imageCount, 20);
  assert.equal(new Set(plan.items.map((item) => item.prompt)).size, 20);
  assert.equal(plan.items.some((item) => item.evidenceBlocked), false);
  assert.equal(plan.productInsights.audienceSegments.length, 3);
  assert.equal(plan.items[0].imageTypeLabel, "首图成交主视觉");
  assert.equal(plan.items[2].imageTypeLabel, "产品细节特写图");
});

test("AI marketing prompts ignore legacy appearance locks and retain primary-reference fidelity", () => {
  const { input, payload } = marketingPlanFixture(1);
  const wrongLock = "APPEARANCE LOCK: analyst guessed a red open lid and the wrong controls.";
  input.productInsights.appearance_locks = [{ text: wrongLock, reference_indexes: [1] }];
  payload.items[0].prompt += `\n${wrongLock}`;
  const basePlan = buildCreationPlan(input);
  const context = buildCreationMarketingContext(input, basePlan, referenceImages);
  assert.equal(context.prompt_contract.subject_lock, undefined);
  assert.doesNotMatch(JSON.stringify(context), /appearance_locks|analyst guessed a red open lid/);
  const plan = applyCreationMarketingPlan(basePlan, payload, { count: 1, referenceCount: 1, primaryIndex: 1 });
  assert.match(plan.items[0].prompt, /^PRODUCT FIDELITY: gloves\.png is the product:/);
  assert.doesNotMatch(plan.items[0].prompt, /APPEARANCE LOCK|analyst guessed a red open lid/);
  assert.equal(plan.items[0].promptContext?.subjectLock, undefined);
});

test("marketing fidelity names the selected primary even when another product appears first", () => {
  const { input, payload } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  base.referenceImageRoles = [{ index: 1, filename: "support.png", role: "product" }, { index: 2, filename: "chosen.png", role: "reference-product" }];
  const plan = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 2, primaryIndex: 2 });
  assert.match(plan.items[0].prompt, /^PRODUCT FIDELITY: chosen\.png is the product:/);
  assert.equal(plan.items[0].prompt.match(/PRODUCT FIDELITY:/gu).length, 1);
});

test("user-locked prompts and legacy frozen marketing prompts retain their exact text", () => {
  const { input, payload } = marketingPlanFixture(1);
  payload.items[0].prompt += "\r\nAPPEARANCE LOCK: frozen user content.";
  const base = buildCreationPlan(input);
  const lockedItems = [{ item_id: payload.items[0].item_id, image_type: payload.items[0].image_type, prompt: payload.items[0].prompt }];
  const plan = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 1, primaryIndex: 1, lockedItems });
  assert.equal(plan.items[0].prompt, payload.items[0].prompt);
  const frozen = applyCreationMarketingPlan(plan, payload, { count: 1, referenceCount: 1, primaryIndex: 1, allowPartial: false });
  assert.equal(frozen.items[0].prompt, payload.items[0].prompt);
});

test("an analysis lock alone cannot become a usable image prompt", () => {
  const { input, payload } = marketingPlanFixture(1);
  payload.items[0].prompt = "APPEARANCE LOCK: wrong product.";
  assert.throws(() => applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 1, referenceCount: 1, primaryIndex: 1 }), /缺少有效的画面提示词/);
});

test("restricted safe term removes only the matching item after bounded repair fails", async () => {
  const { input, payload } = marketingPlanFixture(2);
  payload.items[0].prompt += " Safe use instructions.";
  let calls = 0;
  let requestContext;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    requestContext = JSON.parse(JSON.parse(init.body).input[0].content[1].text);
    return new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } });
  } });

  assert.equal(calls, 3);
  assert.deepEqual(requestContext.restricted_terms, [{ term: "safe", match: "standalone-word" }]);
  assert.equal(plan.items.length, 1);
  assert.equal(plan.marketingPlan.validation.removedItems[0].sourceIndex, 1);
  assert.match(plan.marketingPlan.validation.removedItems[0].reason, /prompt.*safe/i);
});

test("restricted term matches standalone safe case-insensitively without matching substrings", async () => {
  for (const [promptText, shouldRemove] of [["SAFE product", true], ["unsafe product", false], ["safely packed", false]]) {
    const { input, payload } = marketingPlanFixture(2);
    payload.items[0].prompt += ` ${promptText}`;
    const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => (
      new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } })
    ) });
    assert.equal(plan.items.length, shouldRemove ? 1 : 2, promptText);
  }
});

test("restricted term validation covers all generated marketing text fields", async () => {
  for (const [field, expectedField] of [["title", "title"], ["marketing_goal", "marketing_goal"], ["creative_brief", "creative_brief.purpose"]]) {
    const { input, payload } = marketingPlanFixture(2);
    if (field === "creative_brief") payload.items[0].creative_brief = { purpose: "safe use", scene: "", action: "", framing: "", evidence_focus: "" };
    else payload.items[0][field] += " safe";
    const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => (
      new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } })
    ) });
    assert.equal(plan.items.length, 1, field);
    assert.match(plan.marketingPlan.validation.removedItems[0].reason, new RegExp(expectedField.replaceAll(".", "\\."), "u"));
  }
});

test("restricted term is enforced independently of legacy platform metadata", async () => {
  for (const platform of ["universal", "shein", "amazon"]) {
    const { input, payload } = marketingPlanFixture(2);
    input.platform = platform;
    payload.items[0].prompt += " safe handling.";
    const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => (
      new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } })
    ) });
    assert.equal(plan.items.length, 1, platform);
    assert.match(plan.marketingPlan.validation.removedItems[0].reason, /safe/u);
  }
});

for (const imageType of ["variant-comparison", "dimension-fit", "in-box", "spec-table"]) {
  test(`AI marketing ${imageType} is not blocked by local evidence requirements`, async () => {
    const { input, payload } = marketingPlanFixture(1);
    input.dimensionSpecs = "";
    payload.product_insights.confirmed_facts = payload.product_insights.confirmed_facts.filter((fact) => !["spec", "package"].includes(fact.kind));
    payload.product_insights.confirmed_facts = payload.product_insights.confirmed_facts.filter((fact) => fact.kind === "appearance");
    for (const key of ["selling_points", "pain_points", "marketing_recommendations", "audience_segments"]) payload.product_insights[key] = [];
    payload.suite_strategy = { core_buying_reason: "核对当前任务所需的商品外观", primary_fact_ids: ["appearance"], functional_proofs: [] };
    Object.assign(payload.items[0], { fact_ids: ["appearance"], audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], prompt: "展示参考支持的完整商品外观。" });
    payload.items[0].creative_brief.visual_form = "product-photograph";
    payload.items[0].creative_brief.effect_visual = "";
    payload.items[0].image_type = imageType;
    const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => (
      new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } })
    ) });
    const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
    const stored = normalizeCreationSetManifest({ ...plan, setId: "ai-marketing-evidence-test", effectivePlan: frozen });
    const repair = applyCreationPlanEvidenceRequirements(buildCreationRepairPlan(stored));
    const previouslyBlocked = structuredClone(frozen);
    for (const item of [...previouslyBlocked.items, ...previouslyBlocked.slots]) {
      item.enabled = false;
      item.evidenceBlocked = true;
      item.evidenceRequirement = { code: "specifications", message: "旧依据限制" };
    }
    const restored = applyCreationPlanEvidenceRequirements(previouslyBlocked);
    assert.notEqual(stored.items[0].evidenceBlocked, true);
    assert.equal(stored.items[0].prompt, plan.items[0].prompt);
    assert.deepEqual(stored.items[0].marketingAssignment, plan.items[0].marketingAssignment);
    for (const candidate of [plan, frozen, repair, restored]) {
      assert.equal(candidate.items[0].imageType, imageType);
      assert.equal(candidate.items[0].enabled, true);
      assert.equal(candidate.items[0].evidenceBlocked, false);
      assert.equal(candidate.items[0].evidenceRequirement, null);
      assert.equal(candidate.items[0].prompt, plan.items[0].prompt);
      assert.deepEqual(candidate.items[0].marketingAssignment, plan.items[0].marketingAssignment);
      assert.ok(!candidate.warnings?.some((warning) => warning.code === "item-missing-evidence"));
      if (candidate.slots) assert.equal(candidate.slots[0].evidenceBlocked, false);
    }
  });
}

test("marketing assignments repair omitted facts from their grounded analysis entries", async () => {
  const { input, payload } = marketingPlanFixture(3);
  payload.items.forEach((item) => {
    item.fact_ids = ["appearance"];
    item.audience_ids = ["commute"];
  });
  payload.items[1].selling_point_ids = ["heat-benefit", "finger-benefit"];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => (
    new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } })
  ) });
  assert.ok(plan.items.every((item) => item.marketingAssignment.factIds.includes("fingers")));
});

test("grounded marketing tasks keep a rich evidence chain instead of failing on fact count", async () => {
  const { input, payload } = marketingPlanFixture(3);
  payload.items[0].fact_ids = ["appearance", "control", "fingers"];
  payload.items[0].selling_point_ids = ["detail-benefit"];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => (
    new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } })
  ) });
  assert.deepEqual(plan.items[0].marketingAssignment.factIds, ["appearance", "control", "fingers"]);
});

test("text-only planning grounds marketing in the supplied product description", async () => {
  const { input, payload } = marketingPlanFixture(3);
  input.productDescription = "棉质手套，腕口有调节带";
  delete input.productInsights;
  input.referenceImageRoles = [];
  payload.reference_roles = [];
  payload.product_insights = { confirmed_facts: [{ id: "description", text: input.productDescription, kind: "appearance", source: "user", reference_indexes: [] }], selling_points: [], pain_points: [], marketing_recommendations: [], audience_segments: [] };
  payload.suite_strategy = { core_buying_reason: "核对棉质外观和腕口调节带", primary_fact_ids: ["description"], functional_proofs: [] };
  payload.items.forEach((item) => { item.fact_ids = ["description"]; item.reference_indexes = []; item.audience_ids = []; item.selling_point_ids = []; item.pain_point_ids = []; item.recommendation_ids = []; });
  payload.items[1].creative_brief.visual_form = "product-photograph";
  payload.items[1].creative_brief.effect_visual = "";
  payload.items[1].prompt = "以参考支持的外观展示棉质手套和腕口调节带。";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages: [], config, fetchImpl: async () => {
    calls += 1;
    return new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } });
  } });
  assert.equal(calls, 1);
  assert.equal(plan.items.length, 3);
  assert.equal(plan.productInsights.confirmedFacts[0].source, "user");
});

test("frozen plans, stored items and repair retain exact prompts and reference assignments", async () => {
  const { plan } = await planned();
  const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
  const stored = normalizeCreationSetManifest({ ...plan, setId: "ai-marketing-test", effectivePlan: frozen });
  const repair = buildCreationRepairPlan(stored);
  for (const candidate of [frozen, stored, repair]) {
    assert.equal(candidate.items.length, 20);
    assert.deepEqual(candidate.items.map((item) => item.prompt), plan.items.map((item) => item.prompt));
    assert.deepEqual(candidate.items.map((item) => item.marketingAssignment), plan.items.map((item) => item.marketingAssignment));
    assert.equal(candidate.marketingPlan.inputFingerprint, plan.marketingPlan.inputFingerprint);
  }
  const selected = buildCreationItemReferenceImages(plan.items[0], referenceImages, plan.referenceImageRoles);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].filename, "gloves.png");
  assert.throws(() => buildCreationItemReferenceImages(plan.items[0], [], plan.referenceImageRoles), /参考图缺失/);
});

for (const [name, mutation, error] of [
  ["short batch", (payload) => { payload.items.pop(); }, /20 条.*19 条/],
  ["duplicate id", (payload) => { payload.items[2].item_id = payload.items[0].item_id; }, /独立任务/],
  ["unknown fact", (payload) => { payload.items[0].fact_ids.push("missing"); }, /商品事实/],
  ["unknown buyer", (payload) => { payload.items[0].audience_ids = ["missing"]; }, /audience_ids/],
  ["unknown reference", (payload) => { payload.items[0].reference_indexes = [2]; }, /参考图分配无效/],
  ["duplicate reference", (payload) => { payload.items[0].reference_indexes = [1, 1]; }, /参考图分配无效/],
  ["empty prompt", (payload) => { payload.items[0].prompt = ""; }, /完整提示词/],
  ["unknown type", (payload) => { payload.items[0].image_type = "not-a-type"; }, /有效图型/],
  ["missing title", (payload) => { payload.items[8].title = ""; }, /第 9 条缺少图片标题/],
  ["role instead of image type", (payload) => { payload.items[8].image_type = "effect-comparison"; }, /第 9 条没有有效图型（effect-comparison）/],
]) {
  test(`invalid AI ${name} removes only the unusable task after bounded repair`, async () => {
    const { plan, calls } = await planned(20, (payload) => { mutation(payload); return payload; });
    assert.equal(calls, 3);
    assert.equal(plan.imageCount, 19);
    assert.equal(plan.items.length, 19);
    assert.equal(plan.platformSetOverrides.imageCount, 19);
    const validation = plan.marketingPlan.validation;
    assert.equal(validation.requestedCount, 20);
    assert.equal(validation.acceptedCount, 19);
    if (name === "short batch") assert.equal(validation.missingCount, 1);
    else assert.match(validation.removedItems[0].reason, error);
  });
}

test("twenty valid tasks with shared goals and prompts stay available after one planning request", async () => {
  const { plan, calls } = await planned(20, (payload) => {
    payload.items[2].prompt = payload.items[0].prompt;
    payload.items[8].marketing_goal = payload.items[0].marketing_goal;
    return payload;
  });
  assert.equal(calls, 1);
  assert.equal(plan.imageCount, 20);
  assert.ok(plan.marketingPlan.quality.issues.some((issue) => issue.code === "duplicate-task" && issue.severity === "warning"));
});

test("planning context preserves user locks and a changed product invalidates the fingerprint", () => {
  const { input, payload } = marketingPlanFixture(6);
  const base = buildCreationPlan(input);
  base.items[0].contentAssignment = { kind: "manual" };
  const context = buildCreationMarketingContext(input, base, referenceImages);
  assert.equal(context.allowed_image_types.find((entry) => entry.image_type === "generic-hero").title, "首图成交主视觉");
  assert.equal(context.locked_items[0].prompt, base.items[0].prompt);
  assert.throws(() => applyCreationMarketingPlan(base, payload, { count: 6, referenceCount: 1, primaryIndex: 1, lockedItems: context.locked_items }), /锁定/);
  const partial = applyCreationMarketingPlan(base, payload, { count: 6, referenceCount: 1, primaryIndex: 1, selectedRoles: ["multi-angle"] });
  assert.equal(partial.items.length, 5);
  assert.match(partial.marketingPlan.validation.removedItems[0].reason, /用户选择的图片类型/);
  assert.notEqual(creationMarketingInputFingerprint(input, referenceImages), creationMarketingInputFingerprint({ ...input, productDescription: "改变商品资料" }, referenceImages));
  assert.notEqual(creationMarketingInputFingerprint(input, referenceImages), creationMarketingInputFingerprint(input, [{ ...referenceImages[0], base64: "Y2hhbmdl" }]));
});

test("known primary and fact sources repair omitted AI reference indexes", async () => {
  const { input, payload } = marketingPlanFixture(3);
  payload.items.forEach((item) => { item.reference_indexes = []; });
  const result = await requestCreationMarketingPlan({
    input,
    referenceImages,
    config,
    fetchImpl: async () => new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } }),
  });
  assert.deepEqual(result.items.map((item) => item.marketingAssignment.referenceIndexes), [[1], [1], [1]]);
});

test("reference repair uses distinct fact sources and keeps the chosen primary first", () => {
  const { input, payload } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  base.productInsights.confirmedFacts = base.productInsights.confirmedFacts.map((fact) => ({ ...fact, referenceIndexes: fact.id === "fingers" ? [3] : [2] }));
  payload.items[0].reference_indexes = [3];
  payload.items[0].reference_needs = [{ reference_index: 3, purpose: "state", fact_ids: ["fingers"], reason: "本图展示的露指操作状态" }];
  const result = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 3, primaryIndex: 2 });
  assert.deepEqual(result.items[0].marketingAssignment.referenceIndexes, [2, 3]);
  assert.deepEqual(result.items[0].contentAssignment.referenceSources.map((source) => source.index), [2, 3]);
});

test("a missing primary does not turn redundant fact sources into mandatory attachments", () => {
  const { input, payload } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  payload.items[0].reference_indexes = [2, 3, 4, 5, 6, 7, 8, 9];
  const result = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 9, primaryIndex: 1 });
  assert.deepEqual(result.items[0].marketingAssignment.referenceIndexes, [1]);
  assert.deepEqual(result.items[0].contentAssignment.referenceSources.map((source) => source.index), [1]);
  base.productInsights.confirmedFacts.forEach((fact) => { fact.referenceIndexes = [1, 2, 3, 4, 5, 6, 7, 8, 9]; });
  payload.items[0].reference_indexes = [];
  const restoredSources = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 9, primaryIndex: 1 });
  assert.deepEqual(restoredSources.items[0].marketingAssignment.referenceIndexes, result.items[0].marketingAssignment.referenceIndexes);
  payload.items[0].reference_indexes = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const explicit = applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 9, primaryIndex: 1 });
  assert.deepEqual(explicit.items[0].marketingAssignment.referenceIndexes, result.items[0].marketingAssignment.referenceIndexes);
});

test("frozen-plan validation preserves the previewed final prompt exactly", async () => {
  const { plan } = await planned(3);
  const { payload } = marketingPlanFixture(3);
  payload.items.forEach((item, index) => { item.prompt = plan.items[index].prompt; });
  const validated = applyCreationMarketingPlan(plan, payload, { count: 3, referenceCount: 1, primaryIndex: 1 });
  assert.deepEqual(validated.items.map((item) => item.prompt), plan.items.map((item) => item.prompt));
});

test("primary reference outside the uploaded set remains a hard failure", () => {
  const { input, payload } = marketingPlanFixture(1);
  const base = buildCreationPlan(input);
  assert.throws(
    () => applyCreationMarketingPlan(base, payload, { count: 1, referenceCount: 1, primaryIndex: 2 }),
    /不存在的主主体或商品事实来源图/,
  );
});

test("planning keeps the same primary subject before and after model analysis", async () => {
  const { input, payload } = marketingPlanFixture(3);
  input.referenceImageRoles[0].role = "product";
  const images = [...referenceImages, { ...referenceImages[0], filename: "alternate.png" }];
  input.referenceImageRoles.push({ index: 2, filename: "alternate.png", role: "feature" });
  payload.reference_roles = [
    { index: 2, filename: "alternate.png", role: "product", note: "另一角度" },
    { index: 1, filename: "gloves.png", role: "material", note: "主体和材质细节" },
  ];
  let calls = 0;
  const result = await requestCreationMarketingPlan({ input, referenceImages: images, config, fetchImpl: async (_url, init) => {
    calls += 1;
    const context = JSON.parse(JSON.parse(init.body).input[0].content.find((entry) => entry.text?.startsWith('{"task_count"')).text);
    assert.equal(context.primary_reference_index, 1);
    return new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } });
  } });
  assert.equal(calls, 1);
  assert.equal(result.referenceImageRoles.find((entry) => entry.role === "product").index, 1);
  assert.equal(result.marketingPlan.primaryReferenceIndex, 1);
  assert.deepEqual(result.items[0].marketingAssignment.referenceIndexes, [1]);
});

test("a truncated marketing JSON cannot masquerade as its first nested fact object", () => {
  assert.throws(() => extractPromptAgentJson('{"summary":"规划","product_insights":{"confirmed_facts":[{"id":"one","text":"商品"}]}', "", CREATION_MARKETING_PLAN_MODE), /JSON|items|提示词/);
});

test("an SSE completion containing only nested truncated JSON fails instead of returning zero items", async () => {
  const text = '{"summary":"规划","product_insights":{"confirmed_facts":[{"id":"one","text":"商品"}]}';
  const stream = new Response(`event: response.output_text.done\ndata: ${JSON.stringify({ type: "response.output_text.done", text })}\n\ndata: [DONE]\n\n`).body;
  await assert.rejects(() => consumePromptAgentSse(stream, CREATION_MARKETING_PLAN_MODE), /JSON|items/);
});

test("analysis-only response gets one whole-plan repair with an explicit output schema", async () => {
  const { payload } = marketingPlanFixture(20);
  const analysisOnly = structuredClone(payload);
  delete analysisOnly.items;
  const bodies = [];
  const result = await requestPromptAgentAnalysis({ ...config, images: referenceImages, mode: CREATION_MARKETING_PLAN_MODE, contextPrompt: JSON.stringify({ task_count: 20 }), fetchImpl: async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ output_text: JSON.stringify(bodies.length === 1 ? analysisOnly : payload) }), { headers: { "content-type": "application/json" } });
  } });
  assert.equal(bodies.length, 2);
  assert.equal(result.items.length, 20);
  assert.equal(bodies[1].text.format.schema.properties.items.minItems, 20);
  assert.equal(bodies[1].text.format.schema.properties.items.maxItems, 20);
  assert.ok(bodies[1].input[0].content.some((part) => part.text?.includes('"reference_indexes"') && part.text?.includes('"items"')));
});

test("empty marketing response retries only once and reports missing tasks clearly", async () => {
  let calls = 0;
  await assert.rejects(() => requestPromptAgentAnalysis({ ...config, images: referenceImages, mode: CREATION_MARKETING_PLAN_MODE, contextPrompt: JSON.stringify({ task_count: 20 }), fetchImpl: async () => {
    calls += 1;
    return new Response(JSON.stringify({ output_text: '{"items":[]}' }), { headers: { "content-type": "application/json" } });
  } }), /AI 未返回整套图片任务/);
  assert.equal(calls, 2);
});

test("a gateway without structured-output support still receives the complete planning schema", async () => {
  const { payload } = marketingPlanFixture(20);
  const bodies = [];
  const result = await requestPromptAgentAnalysis({ ...config, images: referenceImages, mode: CREATION_MARKETING_PLAN_MODE, contextPrompt: JSON.stringify({ task_count: 20 }), fetchImpl: async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    return bodies.length === 1
      ? new Response(JSON.stringify({ error: { message: "json_schema unsupported" } }), { status: 400 })
      : new Response(JSON.stringify({ output_text: JSON.stringify(payload) }), { headers: { "content-type": "application/json" } });
  } });
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].text, undefined);
  assert.ok(bodies[1].input[0].content.some((part) => part.text?.includes('"reference_indexes"') && part.text?.includes('"items"')));
  assert.equal(result.items.length, 20);
});

test("explicit reference assignments keep original upload numbers and enforce their byte budget", async () => {
  const { plan } = await planned(3);
  const images = [1, 2, 3].map((referenceIndex) => ({ ...referenceImages[0], referenceIndex, filename: `reference-${referenceIndex}.png` }));
  const roles = images.map((image, index) => ({ index: index + 1, filename: image.filename, role: index ? "feature" : "reference-product" }));
  const item = structuredClone(plan.items[0]);
  item.marketingAssignment.referenceIndexes = [1, 3];
  item.referenceSelection.referenceIndexes = [1, 3];
  item.contentAssignment.referenceSources = [{ index: 1, note: "主主体" }, { index: 3, note: "本图证据" }];
  const selected = buildCreationItemReferenceImages(item, images, roles);
  assert.deepEqual(selected.map((image) => image.referenceIndex), [1, 3]);
  const labels = buildCreationGenerationReferenceImageLabels(selected, roles, item);
  assert.match(labels[1], /^Reference 3:/);
  assert.ok(labels[1].includes("本图证据"));
  assert.throws(() => buildCreationItemReferenceImages(item, images, roles, { maxBytes: 1 }), /超出预算/);
});
