import test from "node:test";
import assert from "node:assert/strict";
import { applyCreationMarketingCarousel, buildCreationMarketingCarouselContext } from "../lib/creation-marketing-carousel.mjs";
import { getCreationItemMarketingBriefRows } from "../lib/creation-item-display.mjs";
import { buildCreationPlan } from "../lib/creation-planner.mjs";
import { CREATION_MARKETING_CAROUSEL_CONTRACT } from "../lib/creation-marketing-carousel.mjs";
import { creationMarketingInputFingerprint } from "../lib/creation-marketing-agent.mjs";
import { restoreCreationMissingMarketingSlots } from "../lib/creation-repair.mjs";

const facts = [{ id: "flip", text: "食指指套可翻开。", kind: "usage", source: "user", reference_indexes: [] }];
const roles = ["scene-fit-1", "scene-fit-2", "scene-fit-3", "brand-story", "benefit", "scene", "after-sales", "human-handheld"];
const types = ["scene-fit-1", "scene-fit-2", "scene-fit-3", "use-style-story", "target-shopper-resonance", "scene-application", "pain-solution", "creator-demo"];

function planFor(role, { textPolicy = "scene-copy", copy = [], panels = [], prompt = "Flip open the index-finger cover to expose the fingertip.", layout = "Single image; keep the hand action clear." } = {}) {
  const selectedRoles = [role];
  const platformSetOverrides = {};
  const input = {
    platform: "universal", productName: "翻指手套", productDescription: "食指指套可翻开。",
    targetLanguage: "en", imageCount: 1, aiMarketingEnabled: true, skuGenerationEnabled: false,
    selectedRoles, platformSetOverrides, carouselTextPolicy: textPolicy, analysisValidated: true,
    productInsights: { confirmed_facts: facts },
  };
  const basePlan = buildCreationPlan(input);
  const context = buildCreationMarketingCarouselContext(input, basePlan);
  const roleIndex = roles.indexOf(role);
  const type = roleIndex < 0 ? "generic-hero" : types[roleIndex];
  const payload = {
    suite_strategy: { core_buying_reason: "翻开指套露出手指", primary_fact_ids: ["flip"], key_image_ids: ["scene-1"], proposal_kind: "distinct" },
    items: [{ item_id: "scene-1", image_type: type, title: "A clearer fingertip", marketing_goal: "Use the exposed fingertip to tap the phone.",
      prompt, fact_ids: ["flip"], creative_brief: {
        buyer_question: "How do I tap the screen?", evidence_focus: "Expose the index fingertip.", new_information: "Flip the finger cover to use the fingertip.",
        layout, action: "Flip open the index-finger cover to expose the fingertip that taps the phone screen.",
        layout_kind: panels.length ? "diptych" : "single", panels, canvas_copy: copy,
      } }],
  };
  const plan = applyCreationMarketingCarousel(basePlan, payload, { context });
  return { plan, item: plan.items[0], context };
}

test("default AI scene roles require a target-language headline and a concrete action explanation", () => {
  for (const role of roles) {
    const { item } = planFor(role);
    assert.equal(item.marketingAssignment.contractVersion, CREATION_MARKETING_CAROUSEL_CONTRACT, role);
    assert.match(item.prompt, /short target-language headline/u, role);
    assert.match(item.prompt, /one concise supporting sentence/u, role);
    assert.match(item.prompt, /visible action or a benefit directly supported by the assigned facts/u, role);
    assert.match(item.prompt, /mobile-readable/u, role);
    assert.doesNotMatch(item.prompt, /no added (?:words|text|captions)/iu, role);
    const rows = getCreationItemMarketingBriefRows(item);
    assert.ok(rows.some(([label, value]) => label === "画布文案" && /生图时补齐/u.test(value)), role);
  }
});

test("scene captions retain assigned wording and ask only for missing copy", () => {
  const title = { text: "Tap without removing the glove", position: "Upper left", fact_ids: ["flip"] };
  const full = planFor("scene-fit-1", { copy: [title, { text: "Flip open the index-finger cover to expose the fingertip.", position: "Lower left", fact_ids: ["flip"] }] });
  assert.ok(full.item.prompt.includes(JSON.stringify(title.text)));
  assert.ok(full.item.prompt.includes(JSON.stringify("Flip open the index-finger cover to expose the fingertip.")));
  assert.doesNotMatch(full.item.prompt, /compose and render the missing/u);
  assert.doesNotMatch(full.item.prompt, /unassigned (?:marketing|promotional) claim/iu);

  const partial = planFor("human-handheld", { copy: [title] });
  assert.ok(partial.item.prompt.includes(JSON.stringify(title.text)));
  assert.match(partial.item.prompt, /compose and render the missing complementary line/u);
  assert.match(partial.item.prompt, /do not repeat (?:the )?assigned wording/u);
  assert.match(partial.item.prompt, /one concise supporting sentence/u);
});

test("a diptych scene gets one shared headline and action-specific copy for each panel", () => {
  const panels = [
    { position: "Left", visual: "Flip the cover open and expose the fingertip.", fact_ids: ["flip"], reference_indexes: [], copy: [] },
    { position: "Right", visual: "Use the exposed fingertip to touch the phone screen.", fact_ids: ["flip"], reference_indexes: [], copy: [] },
  ];
  const { item } = planFor("scene-fit-2", { panels });
  assert.match(item.prompt, /one shared short headline/u);
  assert.match(item.prompt, /one concise supporting sentence for each panel/u);
  assert.match(item.prompt, /Each sentence must name that panel’s visible action/u);
});

test("an automatic product hero stays a clean single-subject image without new text", () => {
  const { item } = planFor("hero");
  assert.equal(item.imageType, "generic-hero");
  assert.match(item.prompt, /Keep the complete sellable product as the clear single-image subject/u);
  assert.match(item.prompt, /Keep the canvas free of added words, labels, logos, badges and promotional graphics/u);
  assert.doesNotMatch(item.prompt, /compose and render/u);
});

test("suite no-text mode removes generated copy and conflicting artwork directions but retains scene explanation", () => {
  const panels = [
    { position: "Left", visual: "A hand lifts the lid, then add the caption ‘Refill anywhere’. ",
      fact_ids: ["flip"], reference_indexes: [], copy: [{ text: "Refill anywhere", position: "Lower left", fact_ids: ["flip"] }] },
    { position: "Right", visual: "Show the cup after opening.", fact_ids: ["flip"], reference_indexes: [], copy: [] },
  ];
  const { plan, item } = planFor("scene-fit-1", { textPolicy: "none", prompt: "Show a lifestyle scene. Add a headline ‘Best Seller’ and a new logo badge.",
    layout: "Leave an upper band for promotional text.", panels,
    copy: [{ text: "Best Seller", position: "Upper left", fact_ids: ["flip"] }] });
  assert.equal(item.textPolicy, "none");
  assert.deepEqual(item.marketingAssignment.creativeBrief.canvas_copy, []);
  assert.deepEqual(item.marketingAssignment.creativeBrief.panels[0].copy, []);
  assert.match(item.marketingAssignment.creativeBrief.panels[0].visual, /lifts the lid/u);
  for (const phrase of ["Best Seller", "Refill anywhere", "new logo", "promotional text", "compose and render", "SERIES DESIGN:"]) {
    assert.doesNotMatch(item.prompt, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "iu"));
  }
  assert.match(item.marketingAssignment.creativeBrief.action, /expose the fingertip/u);
  assert.match(item.prompt, /Keep the canvas free of added words/u);
  assert.equal(plan.platformSetOverrides.textPolicy, undefined);
});

test("unsubstantiated ranking, safety and performance copy is not sent as canvas wording", () => {
  for (const wording of ["Best Seller", "100% Safe & Leakproof", "Waterproof for every storm"]) {
    const { item } = planFor("scene-fit-1", { copy: [{ text: wording, position: "Upper left", fact_ids: ["flip"] }] });
    assert.ok(!item.prompt.includes(wording), wording);
    assert.ok(!item.marketingAssignment.creativeBrief.canvas_copy.some(({ text }) => text === wording), wording);
    assert.match(item.prompt, /compose and render/u, wording);
  }
});

test("unsupported sales claims in freeform visual directions are removed before image generation", () => {
  for (const claim of ["Best Seller", "100% Safe & Leakproof", "Waterproof for every storm", "销量第一，百分百安全"]) {
    const { item } = planFor("scene-fit-1", { prompt: `Show the glove in a clear usage scene. ${claim}.` });
    assert.ok(!item.prompt.includes(claim), claim);
  }
});

test("text policy participates in the frozen planning fingerprint", () => {
  const common = { productName: "翻指手套", imageCount: 6, targetLanguage: "en" };
  assert.notEqual(
    creationMarketingInputFingerprint({ ...common, carouselTextPolicy: "scene-copy" }),
    creationMarketingInputFingerprint({ ...common, carouselTextPolicy: "none" }),
  );
});

test("local missing-slot repair preserves the suite no-text policy without a model call", () => {
  const basePlan = buildCreationPlan({
    platform: "universal", productName: "翻指手套", productDescription: "食指指套可翻开。",
    targetLanguage: "en", imageCount: 2, aiMarketingEnabled: true, skuGenerationEnabled: false,
    selectedRoles: ["scene-fit-1", "scene-fit-2"], analysisValidated: true,
    productInsights: { confirmed_facts: facts },
  });
  const context = buildCreationMarketingCarouselContext({ ...basePlan, carouselTextPolicy: "none" }, basePlan);
  const initial = applyCreationMarketingCarousel(basePlan, {
    suite_strategy: { core_buying_reason: "翻开指套露出手指", primary_fact_ids: ["flip"], key_image_ids: ["scene-1"], proposal_kind: "distinct" },
    items: [{ item_id: "scene-1", image_type: "scene-fit-1", title: "A clearer fingertip", prompt: "Flip open the cover.", fact_ids: ["flip"], creative_brief: { action: "Flip open the cover.", canvas_copy: [], layout_kind: "single", panels: [] } }],
  }, { context });
  const marketingPlan = { ...initial.marketingPlan, selectedRoles: ["scene-fit-1", "scene-fit-2"],
    validation: { ...initial.marketingPlan.validation, requestedCount: 2, removedItems: [{ sourceIndex: 2, reason: "missing" }] } };
  const set = { items: [initial.items[0]], marketingPlan };
  const restored = restoreCreationMissingMarketingSlots(set, structuredClone(initial), []);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].textPolicy, "none");
  assert.match(restored[0].prompt, /Keep the canvas free of added words/u);
  assert.doesNotMatch(restored[0].prompt, /compose and render/u);
});

test("selected scene in the first slot is not converted into a no-text product hero", () => {
  const { item } = planFor("scene-fit-1");
  assert.equal(item.role, "scene-fit-1");
  assert.match(item.prompt, /one concise supporting sentence/u);
  assert.doesNotMatch(item.prompt, /PRODUCT HERO IMAGE/u);
});
