import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CREATION_EFFECTIVE_PLAN_BYTES,
  assertCreationPlanCanGenerate,
  buildCreationPlan,
  buildCreationSubmittedPlan,
} from "../lib/creation-planner.mjs";
import {
  buildCreationInfographicRebuildPrompt,
  buildCreationItemGenerationPrompt,
  resolveCreationItemGenerationParameters,
} from "../lib/creation-generation-parameters.mjs";

test("text-only marketing generation uses the authored scene and exact copy, with manual and reference prompts preserved", () => {
  const authoredPrompt = 'Create a blue 500 mL bottle in a tote. Add the headline "Ready to go".';
  const effect = "Show the bottle upright in the side pocket.";
  const prompt = [
    "INFORMATION FUSION: Read every attached subject and information image.",
    authoredPrompt,
    "VISUAL ART DIRECTION (internal execution rules, never on-image text):",
    effect,
  ].join("\n");
  const item = { marketingAssignment: { authoredPrompt, creativeBrief: { effect_visual: effect } } };
  const parameters = { ratioOption: { value: "1:1" }, targetLanguage: "en" };
  const options = { hasReferenceImages: false };
  const textOnly = buildCreationItemGenerationPrompt(prompt, parameters, item, options);
  assert.match(textOnly, /^TEXT-ONLY GENERATION:/u);
  assert.ok(textOnly.includes(`${authoredPrompt}\n${effect}`));
  assert.doesNotMatch(textOnly, /INFORMATION FUSION|VISUAL ART DIRECTION|The primary product image defines appearance/u);
  assert.ok(buildCreationItemGenerationPrompt(prompt, parameters, item).startsWith(prompt));
  assert.ok(buildCreationItemGenerationPrompt(prompt, parameters, item, { ...options, useAuthoredBrief: false }).includes(prompt));
  assert.ok(buildCreationItemGenerationPrompt(prompt, parameters, { ...item, contentAssignment: { kind: "manual" } }, options).includes(prompt));
  assert.ok(buildCreationItemGenerationPrompt(prompt, parameters, { ...item, constraints: [{ level: "blocking" }] }, options).includes(prompt));
});

function normalizedPlatformInput() {
  return {
    productName: "Trail Bottle",
    productDescription: "Insulated bottle with a supplied carry loop",
    sellingPoints: JSON.stringify(["keeps drinks cool", "leak resistant"]),
    platform: "xiaohongshu",
    industryTemplate: "outdoor",
    platformSetOverrides: JSON.stringify({ imageCount: 4 }),
    audienceStrategy: JSON.stringify({
      targetAudience: "需要户外补水的通勤与轻徒步使用者",
      purchaseMotivations: ["便携补水"],
      purchaseObjections: ["担心携带时洒漏"],
      desiredOutcome: "在移动场景中放心携带饮品",
      evidenceBasis: ["supplied carry loop", "leak resistant"],
      confidence: "high",
      source: "user",
    }),
    platformItemOverrides: JSON.stringify([
      { slotKey: "xiaohongshu:cover", ratio: "1:1", resolutionTier: "2K", targetLanguage: "zh-CN" },
      { slotKey: "xiaohongshu:lifestyle", ratio: "4:5", resolutionTier: "1.5K", targetLanguage: "en" },
    ]),
    infographicRebuildEnabled: "false",
  };
}

test("mixed square and portrait items resolve independent effective request parameters", () => {
  const square = resolveCreationItemGenerationParameters(
    { ratio: "1:1", resolutionTier: "2K", targetLanguage: "zh-CN" },
    { imageRoute: "a" },
  );
  const portrait = resolveCreationItemGenerationParameters(
    { ratio: "4:5", resolutionTier: "1.5K", targetLanguage: "en" },
    { imageRoute: "a" },
  );

  assert.deepEqual(
    { ratio: square.ratioOption.value, requestedSize: square.requestedSize, finalSize: square.finalSize, language: square.targetLanguage },
    { ratio: "1:1", requestedSize: "2K", finalSize: "2048x2048", language: "zh-CN" },
  );
  assert.deepEqual(
    { ratio: portrait.ratioOption.value, requestedSize: portrait.requestedSize, finalSize: portrait.finalSize, language: portrait.targetLanguage },
    { ratio: "4:5", requestedSize: "1.5K", finalSize: "1536x1920", language: "en" },
  );
});

test("an unsupported effective size falls back to the nearest supported size with the same ratio", () => {
  const parameters = resolveCreationItemGenerationParameters(
    { ratio: "4:5", resolutionTier: "1.5K", effectiveSize: "1600x2000", targetLanguage: "en" },
    { imageRoute: "a" },
  );

  assert.equal(parameters.requestedSize, "1600x2000");
  assert.equal(parameters.finalSize, "1536x1920");
  assert.equal(parameters.usedFallback, true);
});

test("per-item generation prompt carries matching ratio and target-language guidance", () => {
  const parameters = resolveCreationItemGenerationParameters(
    { ratio: "4:5", resolutionTier: "1.5K", targetLanguage: "en" },
    { imageRoute: "a" },
  );
  const prompt = buildCreationItemGenerationPrompt("Create a lifestyle product image.", parameters);

  assert.match(prompt, /4:5/);
  assert.match(prompt, /CANVAS LANGUAGE: Use concise English \(en\) for new text outside the product or packaging/i);
  assert.match(prompt, /preserve existing subject text, brand\/model names, numbers, and units/i);
});

test("runtime replaces stale canvas-language guidance from a frozen prompt", () => {
  const item = {
    role: "size-capacity-fit",
    prompt: "Create a product specification image. CANVAS LANGUAGE: Use concise Simplified Chinese (zh-CN) for new text outside the product or packaging; preserve existing subject text, brand/model names, numbers, and units.",
    ratio: "1:1",
    resolutionTier: "1K",
    targetLanguage: "en",
  };
  const prompt = buildCreationItemGenerationPrompt(
    item.prompt,
    resolveCreationItemGenerationParameters(item, { imageRoute: "a" }),
    item,
  );

  assert.match(prompt, /CANVAS LANGUAGE: Use concise English \(en\) for new text outside the product or packaging/i);
  assert.doesNotMatch(prompt, /Simplified Chinese \(zh-CN\)/i);
});

test("ordinary runtime prompts protect subject graphics, original text, and language for current and historical plans", () => {
  const historicalItem = {
    role: "hero",
    prompt: "Historical frozen prompt that asks for concise English marketing copy.",
    ratio: "1:1",
    resolutionTier: "1K",
    targetLanguage: "en",
  };
  const historicalParameters = resolveCreationItemGenerationParameters(historicalItem, { imageRoute: "a" });
  const historicalPrompt = buildCreationItemGenerationPrompt(
    historicalItem.prompt,
    historicalParameters,
    historicalItem,
  );

  assert.match(historicalPrompt, /SUBJECT CONTENT LOCK:/);
  assert.match(historicalPrompt, /Preserve supplied product or packaging artwork, symbols, logos, surface text, shape/i);
  assert.match(historicalPrompt, /original characters and language/i);
  assert.match(historicalPrompt, /Treat supplied details and references as source facts/i);
  assert.match(historicalPrompt, /CANVAS LANGUAGE: Use concise English \(en\) for new text outside the product or packaging/i);
  assert.ok(historicalPrompt.lastIndexOf("CANVAS LANGUAGE:") > historicalPrompt.lastIndexOf("SUBJECT CONTENT LOCK:"));

  const staleItem = {
    ...historicalItem,
    prompt: "Create an English product graphic. Keep all source names and corner text unchanged.",
  };
  const stalePrompt = buildCreationItemGenerationPrompt(
    staleItem.prompt,
    resolveCreationItemGenerationParameters(staleItem, { imageRoute: "a" }),
    staleItem,
  );
  assert.ok(stalePrompt.lastIndexOf("CANVAS LANGUAGE:") > stalePrompt.indexOf("Keep all source names and corner text unchanged."));

  const currentItem = buildCreationPlan({
    productName: "Cooling patch package",
    productDescription: "A supplied retail package with Japanese artwork and printed text.",
    sellingPoints: "cooling sensation",
    targetLanguage: "en",
    selectedRoles: ["hero"],
    referenceImageRoles: [{ filename: "package.png", role: "product" }],
  }).items[0];
  const currentParameters = resolveCreationItemGenerationParameters(currentItem, { imageRoute: "a" });
  const currentPrompt = buildCreationItemGenerationPrompt(currentItem.prompt, currentParameters, currentItem);

  assert.equal([...currentPrompt.matchAll(/PRODUCT FIDELITY:/g)].length, 1);
  assert.equal([...currentPrompt.matchAll(/SUBJECT (?:CONTENT|IDENTITY) LOCK:/g)].length, 0);

  const noTextItem = { ...historicalItem, textPolicy: "none" };
  const noTextPrompt = buildCreationItemGenerationPrompt(
    noTextItem.prompt,
    resolveCreationItemGenerationParameters(noTextItem, { imageRoute: "a" }),
    noTextItem,
  );
  assert.match(noTextPrompt, /SUBJECT CONTENT LOCK:/);
  assert.match(noTextPrompt, /SUBJECT IDENTITY LOCK:/);
  assert.match(noTextPrompt, /CANVAS TEXT POLICY: Use existing product or packaging markings only/i);
  assert.doesNotMatch(noTextPrompt, /Newly added marketing copy target language:/i);
});

test("runtime subject locks are independently completed without duplicating explicit locks", () => {
  const parameters = resolveCreationItemGenerationParameters(
    { ratio: "1:1", resolutionTier: "1K", targetLanguage: "en" },
    { imageRoute: "a" },
  );
  const count = (prompt, pattern) => [...prompt.matchAll(pattern)].length;

  const contentOnly = buildCreationItemGenerationPrompt(
    "Create a product image.\nSUBJECT CONTENT LOCK: frozen content guidance.",
    parameters,
  );
  assert.equal(count(contentOnly, /SUBJECT CONTENT LOCK:/g), 1);
  assert.equal(count(contentOnly, /SUBJECT IDENTITY LOCK:/g), 1);

  const identityOnly = buildCreationItemGenerationPrompt(
    "Create a product image.\nSUBJECT IDENTITY LOCK: frozen identity guidance.",
    parameters,
  );
  assert.equal(count(identityOnly, /SUBJECT CONTENT LOCK:/g), 1);
  assert.equal(count(identityOnly, /SUBJECT IDENTITY LOCK:/g), 1);

  const both = buildCreationItemGenerationPrompt(
    "Create a product image.\nSUBJECT IDENTITY LOCK: frozen identity guidance.\nSUBJECT CONTENT LOCK: frozen content guidance.",
    parameters,
  );
  assert.equal(count(both, /SUBJECT CONTENT LOCK:/g), 1);
  assert.equal(count(both, /SUBJECT IDENTITY LOCK:/g), 1);

  const legacyContent = buildCreationItemGenerationPrompt(
    "Create a product image.\nSubject content: keep the package artwork unchanged.",
    parameters,
  );
  assert.equal(count(legacyContent, /SUBJECT CONTENT LOCK:/g), 1);
  assert.equal(count(legacyContent, /SUBJECT IDENTITY LOCK:/g), 1);
  assert.match(legacyContent, /Subject content: keep the package artwork unchanged\./);
});

test("infographic rebuild runtime prompt honors only the four selected output controls", () => {
  const item = {
    role: "infographic-rebuild",
    prompt: "OTHER_FROZEN_PROMPT_SENTINEL with suite facts, source notes, and platform styling.",
    ratio: "4:5",
    resolutionTier: "1.5K",
    targetLanguage: "en",
  };
  const parameters = resolveCreationItemGenerationParameters(item, {
    imageRoute: "a",
    fallbackRatio: "1:1",
    fallbackSize: "1024x1024",
    fallbackTargetLanguage: "zh-CN",
    fallbackFormat: "jpg",
  });
  const prompt = buildCreationItemGenerationPrompt(item.prompt, parameters, item);

  assert.equal(prompt, buildCreationInfographicRebuildPrompt({
    targetLanguage: "en",
    ratio: "4:5",
    requestedSize: "1.5K",
    effectiveSize: "1536x1920",
    format: "jpg",
  }));
  assert.match(prompt, /target language:\s*English \(en\)/i);
  assert.match(prompt, /all off-product text uses Latin letters only/i);
  assert.match(prompt, /Translate clear source-script labels into English and preserve factual values/i);
  assert.match(prompt, /keep physical product text unchanged/i);
  assert.match(prompt, /format:\s*JPG/i);
  assert.match(prompt, /canvas:\s*requested 1\.5K; effective canvas 1536x1920/i);
  assert.match(prompt, /ratio:\s*4:5/i);
  assert.doesNotMatch(prompt, /\p{Script=Han}/u);
  assert.doesNotMatch(prompt, /OTHER_FROZEN_PROMPT_SENTINEL/);
  assert.doesNotMatch(prompt, /SUBJECT CONTENT LOCK:/);
  assert.doesNotMatch(prompt, /SUBJECT IDENTITY LOCK:/);
  assert.deepEqual(
    {
      ratio: parameters.ratioOption.value,
      requestedSize: parameters.requestedSize,
      finalSize: parameters.finalSize,
      targetLanguage: parameters.targetLanguage,
      format: parameters.format,
    },
    {
      ratio: "4:5",
      requestedSize: "1.5K",
      finalSize: "1536x1920",
      targetLanguage: "en",
      format: "jpg",
    },
  );
});

test("infographic rebuild prompt requires substantial visual redesign while locking source facts", () => {
  const prompt = buildCreationInfographicRebuildPrompt();

  assert.match(prompt, /Reconstruct the attached source infographic as a faithful information graphic/i);
  assert.match(prompt, /faithful information graphic with a new grid and architecture/i);
  assert.match(prompt, /change at least three of layout, background, typography, color, spacing, grouping, icons, or callouts/i);

  assert.match(prompt, /attached source infographic/i);
  assert.match(prompt, /closed inventory/i);
  assert.match(prompt, /Each output element maps to source element\(s\) with the same meaning and scope/i);
  assert.match(prompt, /Off-product wording is layout content, not product data/i);
  assert.match(prompt, /Appearance guides depiction only; a written property or benefit needs source text or a qualifying derivation/i);
  assert.doesNotMatch(prompt, /\b\d+(?:\.\d+)?\s*(?:°\s*[CF]\b|h\b)|\bthree settings\b/i);
  assert.match(prompt, /at least two readable facts from the attached source support one direct, unambiguous inference/i);
  assert.match(prompt, /use the target-language equivalent of Approx\.\/Estimated and round conservatively/i);
  assert.match(prompt, /Omit weak, conflicting, or ambiguous inferences; use no outside facts/i);
  assert.match(prompt, /Every caption, benefit label, badge, side panel, icon, arrow, callout, and grouping maps to source element\(s\) or a qualifying derivation/i);
  assert.match(prompt, /Leave unreadable wording as clean space/i);
  assert.match(prompt, /Keep the layout text-free when the source has no readable wording/i);
  assert.match(prompt, /All headings, labels, captions, specifications, badges, and corner graphics use only the target language/i);
  assert.match(prompt, /Translate readable source wording/i);
  assert.match(prompt, /Preserve text physically on the product or packaging/i);
  assert.match(prompt, /Keep physical product shape, variant, colors, parts, quantities, and surface text exact/i);
  assert.doesNotMatch(prompt, /preserve identifiers/i);
  assert.doesNotMatch(prompt, /\blogos?\b/i);

  assert.doesNotMatch(prompt, /preserve every visible element unchanged/i);
  assert.doesNotMatch(prompt, /do not .*redesign or restyle/i);
  assert.doesNotMatch(prompt, /extend only the existing background or margins/i);
});

test("creation planning keeps unsafe analysis personas and unsupported claims out of prompts", () => {
  const plan = buildCreationPlan({ productName: "Plain Bottle", platform: "amazon", audienceStrategy: { targetAudience: "Black buyers age 25-34", purchaseMotivations: ["FDA certified health effects", "$19.99 lowest price", "3x faster", "4.9/5 stars", "over 1 million sold", "销量第一"], purchaseObjections: ["patients with diabetes", "Chinese consumers"], desiredOutcome: "clinically proven treatment", evidenceBasis: [], confidence: "high", source: "analysis-suggestion" } });
  const promptText = plan.items.map((item) => item.prompt).join("\n");
  assert.equal(plan.effectiveAudienceStrategy.targetAudience, "buyers evaluating this product category");
  assert.equal(plan.effectiveAudienceStrategy.confidence, "low");
  assert.doesNotMatch(promptText, /Black buyers|25-34|Chinese consumers|FDA certified|\$19\.99|3x faster|4\.9\/5|million sold|销量第一|diabetes|clinically proven treatment/i);
});

test("submitted effective plans are bounded, normalized, and recounted", () => {
  const input = normalizedPlatformInput();
  const preview = buildCreationPlan(input);
  const submitted = buildCreationSubmittedPlan({
    ...input,
    effectivePlan: JSON.stringify({
      ...preview,
      canGenerate: false,
      carouselImageCount: 999,
      totalPlannedItemCount: 999,
    }),
  });

  assert.equal(submitted.canGenerate, true);
  assert.equal(submitted.carouselImageCount, submitted.items.filter((item) => item.itemKind === "carousel").length);
  assert.equal(submitted.totalPlannedItemCount, submitted.items.length);
  assert.deepEqual(submitted.items.map((item) => item.prompt), preview.items.map((item) => item.prompt));

  // None of the 20 surviving image types declares a blocking hard rule, so a frozen plan can no
  // longer smuggle an archived blocking constraint in for revalidation. The assertions below keep
  // the normalization guarantees that still apply: spoofed constraints are replaced by the
  // registry definition and a submitted item cannot stay disabled.
  const universal = buildCreationPlan({ productName: "Bottle", platform: "universal" });
  const tamperedItems = universal.items.map((item, index) => index === 0
    ? { ...item, constraints: [{ id: "spoofed-advisory", level: "advisory", field: "textPolicy", operator: "equals", value: "moderate", message: "spoofed" }], enabled: false, textPolicy: "moderate", prompt: `${item.prompt} Add visible marketing text.` }
    : item);
  const tampered = buildCreationSubmittedPlan({
    effectivePlan: JSON.stringify({ ...universal, items: tamperedItems, canGenerate: true, validation: { isValid: true } }),
  });
  assert.equal(tampered.items[0].imageType, "generic-hero");
  assert.equal(tampered.items[0].enabled, true);
  assert.equal(tampered.items[0].constraints.some((constraint) => constraint.id === "spoofed-advisory"), false);
  assert.equal(assertCreationPlanCanGenerate(tampered), tampered);

  const nestedPlan = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify({ ...universal, effectivePlan: { ...universal, items: universal.items.map((item) => ({ ...item, prompt: "unvalidated nested prompt" })) } }) });
  assert.equal(Object.hasOwn(nestedPlan, "effectivePlan"), false);
  assert.deepEqual(nestedPlan.items.map((item) => item.prompt), universal.items.map((item) => item.prompt));

  assert.throws(
    () => buildCreationSubmittedPlan({ effectivePlan: "x".repeat(MAX_CREATION_EFFECTIVE_PLAN_BYTES + 1) }),
    /冻结计划.*过大/,
  );
  assert.throws(
    () => buildCreationSubmittedPlan({ effectivePlan: JSON.stringify({ items: [{ itemId: "broken" }] }) }),
    /缺少.*prompt|冻结计划项/,
  );
});

test("submitted zero-carousel infographic rebuild stays source-only under strict platform slots", () => {
  const input = {
    productName: "Bottle",
    platform: "amazon",
    imageCount: "0",
    skuGenerationEnabled: "false",
    infographicRebuildEnabled: "true",
    referenceImageRoles: [
      { index: 1, filename: "product.png", role: "product" },
      { index: 2, filename: "size-card.png", role: "dimensions" },
    ],
  };
  const preview = buildCreationPlan(input);
  const submitted = buildCreationSubmittedPlan({
    ...input,
    effectivePlan: JSON.stringify(preview),
  });

  assert.equal(submitted.items.length, 1);
  assert.equal(submitted.items[0].itemKind, "infographic-rebuild");
  assert.equal(submitted.items[0].role, "infographic-rebuild");
  assert.equal(submitted.items[0].imageType, "infographic-rebuild");
  assert.equal(submitted.items[0].prompt, buildCreationInfographicRebuildPrompt({ targetLanguage: "en" }));
  assert.deepEqual(submitted.items[0].sourceInfographic, preview.items[0].sourceInfographic);
});
