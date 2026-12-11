import test from "node:test";
import assert from "node:assert/strict";
import { buildCreationPlan, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import {
  buildCreationItemGenerationPrompt,
  resolveCreationItemGenerationParameters,
} from "../lib/creation-generation-parameters.mjs";
import { gloveAnalysisInput } from "./fixtures/creation-glove-insights.mjs";

function assertEnglishCanvasBoundary(prompt, item = {}) {
  const parameters = resolveCreationItemGenerationParameters({ ...item, targetLanguage: "en" }, { imageRoute: "a" });
  const runtimePrompt = buildCreationItemGenerationPrompt(prompt, parameters, item);
  if (item.textPolicy === "none") {
    assert.match(runtimePrompt, /Use existing product or packaging markings only/i);
    assert.match(runtimePrompt, /If any non-product text is unavoidable, use English \(en\)/i);
    assert.match(runtimePrompt, /never render reference annotations, filenames, or internal notes/i);
    assert.doesNotMatch(runtimePrompt, /new text in English|English \(en\) for new text/i);
    return;
  }
  assert.match(runtimePrompt, /(?:new text in English|English \(en\) for new text)/i);
  assert.match(runtimePrompt, /Translate supplied source facts before using them as canvas text/i);
  assert.match(runtimePrompt, /role titles, task names, filenames, and reference annotations are internal metadata/i);
  assert.match(runtimePrompt, /physical text in its original language|physical product and packaging text stays unchanged|original characters and language/i);
}

test("ordinary English Creation prompts keep Chinese planning metadata out of canvas text", () => {
  const plan = buildCreationPlan({
    productName: "Portable glove",
    productDescription: "中文参考资料 describes the supplied product.",
    targetLanguage: "en",
    selectedRoles: ["hero"],
    skuGenerationEnabled: false,
    referenceImageRoles: [{ index: 1, filename: "中文标注.png", role: "product", note: "手套的中文参考标注" }],
  });

  assertEnglishCanvasBoundary(plan.items[0].prompt, plan.items[0]);
});

test("analyzed English Creation prompts keep Chinese facts and task titles out of canvas text", () => {
  const plan = buildCreationPlan(gloveAnalysisInput({ targetLanguage: "en", imageCount: 8 }));
  const analyzedItems = plan.items.filter((item) => item.contentAssignment && item.contentAssignment.kind !== "manual");
  assert.ok(analyzedItems.length > 0);
  for (const item of analyzedItems) assertEnglishCanvasBoundary(item.prompt, item);
});

test("runtime adds the same language and metadata boundary to historical prompts", () => {
  const item = { role: "hero", targetLanguage: "en", ratio: "1:1", resolutionTier: "1K" };
  const parameters = resolveCreationItemGenerationParameters(item, { imageRoute: "a" });
  assertEnglishCanvasBoundary(buildCreationItemGenerationPrompt("Reference annotations: 多角度产品展示图", parameters, item));
});

test("direct template generation requests distinct readable captions for analyzed scenes", () => {
  const plan = buildCreationSubmittedPlan(gloveAnalysisInput({ targetLanguage: "en", imageCount: 8 }));
  const scenes = plan.items.filter((item) => item.enabled && item.contentAssignment?.kind === "scene");
  assert.ok(scenes.length >= 2);
  assert.equal(new Set(scenes.map((item) => item.sceneAssignment.action)).size, scenes.length);
  for (const item of scenes) {
    const parameters = resolveCreationItemGenerationParameters(item, { imageRoute: "a" });
    const runtimePrompt = buildCreationItemGenerationPrompt(item.prompt, parameters, item, { hasReferenceImages: true });
    assert.ok(runtimePrompt.includes(item.sceneAssignment.action));
    assert.match(runtimePrompt, /CANVAS TEXT: new text in English.*prominent short headline with one or two smaller supporting lines/i);
    assert.match(runtimePrompt, /high-contrast.*mobile.*open space.*product and key action/i);
    assert.match(runtimePrompt, /exact use, setting or supported buyer benefit shown in this frame/i);
    assert.doesNotMatch(runtimePrompt, /Keep added text minimal/i);
  }
  const functional = plan.items.find((item) => item.contentAssignment?.kind === "functional-render");
  assert.match(functional?.prompt || "", /short buyer-facing headline or a concise factual label/i);
  for (const item of plan.items.filter(({ role }) => ["multi-angle", "atmosphere"].includes(role))) {
    assert.equal(item.textPolicy, "none");
    assert.match(item.prompt, /CANVAS TEXT: existing product markings only/i);
    assert.doesNotMatch(item.prompt, /supporting lines|with factual labels/i);
  }
  const legacy = buildCreationSubmittedPlan(gloveAnalysisInput({ platform: undefined, targetLanguage: "en", imageCount: 8 }));
  const views = legacy.items.find(({ role }) => role === "multi-angle");
  assert.match(views?.prompt || "", /reference-supported views on one clean sheet/i);
  assert.match(views?.prompt || "", /CANVAS TEXT: existing product markings only/i);
});

test("text-only template scenes use the selected language and respect custom and frozen prompts", () => {
  const input = {
    platform: "universal", targetLanguage: "de", skuGenerationEnabled: false,
    productName: "Winterhandschuhe", productDescription: "Handschuhe für den Arbeitsweg im Winter",
    selectedRoles: ["scene-fit-1", "scene-fit-2"], imageCount: 2,
    planOverrides: [{ role: "scene-fit-2", prompt: "Handschuhe am Fahrradlenker fotografieren." }],
  };
  const plan = buildCreationSubmittedPlan(input);
  const scene = plan.items.find(({ role }) => role === "scene-fit-1");
  assert.match(scene?.prompt || "", /CANVAS TEXT: new text in German.*prominent short headline with one or two smaller supporting lines/i);
  const edited = plan.items.find(({ role }) => role === "scene-fit-2");
  assert.equal(edited?.prompt, input.planOverrides[0].prompt);

  const frozenPrompt = "A saved photograph direction with no added captions.";
  const frozenPlan = { ...plan, items: plan.items.map((item) => item === scene ? { ...scene, prompt: frozenPrompt } : item) };
  const submitted = buildCreationSubmittedPlan({ ...input, effectivePlan: JSON.stringify(frozenPlan) });
  assert.equal(submitted.items.find(({ role }) => role === "scene-fit-1")?.prompt, frozenPrompt);
});

test("hand-selected no-text roles keep their canvas policy in slots that normally allow text", () => {
  const plan = buildCreationSubmittedPlan({
    platform: "universal", targetLanguage: "en", skuGenerationEnabled: false,
    productName: "Winter riding gloves", productDescription: "Gloves for winter cycling",
    selectedRoles: ["scene-fit-1", "multi-angle", "atmosphere"], imageCount: 3,
  });
  assert.deepEqual(plan.items.map(({ role, textPolicy }) => [role, textPolicy]), [
    ["scene-fit-1", "concise"], ["multi-angle", "none"], ["atmosphere", "none"],
  ]);
  assert.match(plan.items[0].prompt, /short headline with one or two smaller supporting lines/i);
  for (const item of plan.items.slice(1)) {
    assert.match(item.prompt, /CANVAS TEXT: existing product markings only/i);
    assert.doesNotMatch(item.prompt, /smaller supporting lines/i);
  }
});
