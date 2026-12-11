import test from "node:test";
import assert from "node:assert/strict";
import { buildCreationPlan, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import { applyCreationMarketingPlan, buildCreationMarketingContext, CREATION_MARKETING_PLAN_INSTRUCTION } from "../lib/creation-marketing-plan.mjs";
import { creationMarketingInputFingerprint, requestCreationMarketingPlan } from "../lib/creation-marketing-agent.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";

function fixture(count = 3) {
  const { input, payload } = marketingPlanFixture(count);
  input.dimensionSpecs = "Length 22 cm; Height 17.5 cm; Depth 6 cm; Weight 426 g";
  input.productInsights.confirmed_facts.push({ id: "measurements", kind: "spec", text: input.dimensionSpecs, source: "reference", reference_indexes: [1] });
  for (const item of payload.items) item.fact_ids.push("measurements");
  return { input, payload };
}
const apply = ({ input, payload }, options = {}) => applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: payload.items.length, referenceCount: 1, primaryIndex: 1, ...options });

test("an automatic capacity macro renders the scope and value together without contradicting the crop", () => {
  const data = fixture();
  data.input.targetLanguage = "fr";
  const item = data.payload.items[1];
  item.image_type = "detail-macro";
  item.creative_brief.visual_form = "macro-evidence";
  item.creative_brief.effect_visual = "";
  item.prompt = "Gros plan de la manchette, doigts hors champ. Afficher « 3000 mAh » puis « Par gant ou par paire : non précisé ».";
  const { prompt } = apply(data, { storyboardStart: { sourceIndex: 2 } }).items[1];
  assert.match(prompt, /CAPACITY LABEL: Render the complete assigned capacity label/u);
  assert.match(prompt, /Keep any assigned scope qualification on a separate readable line/u);
  assert.match(prompt, /« 3000 mAh » puis « Par gant ou par paire : non précisé »/u);
  assert.match(prompt, /Do not add dimension lines/u);
  assert.doesNotMatch(prompt, /not a dimension or specification image|use that label alone/u);

  item.prompt = "Gros plan de la manchette, doigts hors champ.";
  assert.doesNotMatch(apply(data, { storyboardStart: { sourceIndex: 2 } }).items[1].prompt, /CAPACITY LABEL:|3000 mAh/u);
});

test("ordinary marketing roles do not inherit dimension labels from shared evidence", () => {
  const types = ["generic-hero", "scene-application", "creator-demo", "detail-macro", "in-box", "selling-point-stack", "variant-comparison", "multi-angle"];
  const data = fixture(types.length);
  data.payload.items.forEach((item, index) => { item.image_type = types[index]; item.creative_brief.text_density = index === 7 ? "none" : "minimal"; });
  const plan = apply(data);
  assert.equal(plan.items.length, types.length);
  for (const item of plan.items) {
    assert.doesNotMatch(item.prompt, /MEASUREMENT DISPLAY|Assigned measurement equivalents|22 cm|17[.]5 cm|426 g/u);
    assert.ok(item.prompt.includes("MEASUREMENT BOUNDARY:"));
    assert.ok(item.prompt.includes("Do not add dimension lines, measurement arrows, rulers, size charts or size/weight badges"));
    assert.ok(item.prompt.includes("Preserve existing physical product and packaging markings"));
    assert.ok(item.marketingAssignment.factIds.includes("measurements"));
  }
  assert.ok(plan.productInsights.confirmedFacts.some((fact) => fact.id === "measurements"));
});

test("dedicated dimension and specification roles retain assigned dual-unit labels", () => {
  const data = fixture(2);
  data.payload.items.forEach((item, index) => { item.image_type = index ? "spec-table" : "dimension-fit"; item.creative_brief.text_density = "structured"; item.prompt += " Add dimension lines and measurement labels."; });
  const plan = apply(data);
  assert.equal(plan.items.length, 2);
  for (const item of plan.items) {
    for (const value of ["MEASUREMENT DISPLAY (both):", "22 cm (8.66 in)", "426 g (15.03 oz)"]) assert.ok(item.prompt.includes(value), value);
    assert.ok(!item.prompt.includes("MEASUREMENT BOUNDARY:"));
  }
});

test("an automatic fusion render reserves size information for the dedicated sizing image", () => {
  const data = fixture();
  const [, fusion, dimensions] = data.payload.items;
  fusion.image_type = "spec-table";
  Object.assign(fusion.creative_brief, { visual_form: "functional-render", text_density: "structured", functional_role: "fusion", focus_fact_id: "heat", typography: "Headline above the product" });
  fusion.prompt = 'Show the supported heat effect on the product. Add “3000 mAh” and “Standard size”.';
  dimensions.image_type = "dimension-fit";
  dimensions.creative_brief.text_density = "structured";
  dimensions.prompt = 'Show the product beside a sizing block with “22 cm”.';
  const references = [{ referenceIndex: 1, filename: "subject.png" }, { referenceIndex: 2, filename: "size-guide.png" }];
  const { items } = apply(data, { functionalRenders: true, referenceCount: 2, referenceImages: references });

  assert.deepEqual(items[1].referenceSelection.referenceIndexes, [1, 2]);
  assert.match(items[1].prompt, /Omit all newly added product dimensions, size names and codes/u);
  assert.match(items[1].prompt, /Leave any quoted size or fit copy for the separate sizing image/u);
  assert.match(items[1].prompt, /3000 mAh/u);
  assert.doesNotMatch(items[1].prompt, /MEASUREMENT DISPLAY|Assigned measurement equivalents|22 cm/u);
  assert.match(items[2].prompt, /MEASUREMENT DISPLAY[^\n]*22 cm/u);
  assert.doesNotMatch(items[2].prompt, /MARKETING COPY LAYOUT:/u);
});

test("automatic fit follow-ups keep measurement facts as evidence without repeating canvas labels", () => {
  const data = fixture();
  data.input.targetLanguage = "fr";
  const opening = data.payload.items[1];
  opening.image_type = "dimension-fit";
  opening.creative_brief.visual_form = "information-layout";
  opening.creative_brief.effect_visual = "";
  opening.creative_brief.text_density = "structured";
  opening.prompt = "Montrer le produit sur un établi en bois. Placer les mesures dans une seule légende à droite : 22 cm, 17,5 cm et 6 cm.";
  const followUp = data.payload.items[2];
  followUp.image_type = "dimension-fit";
  followUp.creative_brief.visual_form = "information-layout";
  followUp.creative_brief.text_density = "minimal";
  followUp.prompt = "Montrer deux contours de main, un sous chaque gant, avec les noms de tailles. Aucune autre donnée.";
  const options = { storyboardStart: { sourceIndex: 2 } };
  const plan = apply(data, options);
  assert.match(plan.items[1].prompt, /Assigned measurement equivalents/u);
  assert.match(plan.items[1].prompt, /MEASUREMENT LAYOUT/u);
  assert.match(plan.items[1].prompt, /use that text as the sole measurement display/u);
  assert.match(plan.items[1].prompt, /Leave out measurement lines, arrows and rulers even if the shot also mentions them/u);
  assert.match(plan.items[2].prompt, /Only render measurement values explicitly assigned as canvas labels/u);
  assert.doesNotMatch(plan.items[2].prompt, /Assigned measurement equivalents|MEASUREMENT LAYOUT|22 cm|426 g/u);
  assert.ok(plan.items[2].marketingAssignment.factIds.includes("measurements"));

  const manual = apply(data, { ...options, selectedRoles: ["", "", "size-capacity-fit"] });
  assert.match(manual.items[2].prompt, /Assigned measurement equivalents/u);
});

test("a storyboard fit opening without numeric labels does not inherit the size chart", () => {
  const data = fixture();
  data.input.targetLanguage = "fr";
  const opening = data.payload.items[1];
  opening.image_type = "dimension-fit";
  opening.creative_brief.visual_form = "product-photograph";
  opening.creative_brief.text_density = "minimal";
  opening.prompt = "Deux gants noirs à plat avec un mètre ruban souple. Ajouter « Deux tailles à comparer ». Aucun autre texte.";

  const item = apply(data, { storyboardStart: { sourceIndex: 2 } }).items[1];
  assert.match(item.prompt, /un mètre ruban souple/u);
  assert.match(item.prompt, /Only render measurement values explicitly assigned as canvas labels/u);
  assert.doesNotMatch(item.prompt, /Assigned measurement equivalents|22 cm|426 g/u);
  assert.ok(item.marketingAssignment.factIds.includes("measurements"));
});

test("an assigned measurement endpoint detail keeps the crop and its nonnumeric diagram", () => {
  const data = fixture();
  data.input.targetLanguage = "fr";
  const followUp = data.payload.items[2];
  followUp.image_type = "dimension-fit";
  followUp.creative_brief.visual_form = "information-layout";
  followUp.creative_brief.text_density = "minimal";
  followUp.creative_brief.framing = "Deux recadrages du poignet et du bout du majeur";
  followUp.prompt = "Montrer les deux points de mesure dans des recadrages séparés avec les libellés « Poignet » et « Bout du majeur », sans valeur numérique.";
  const plan = apply(data, { storyboardStart: { sourceIndex: 2 } });
  const { prompt } = plan.items[2];
  assert.match(prompt, /Follow the authored crop and subject count/u);
  assert.match(prompt, /When the frame assigns an endpoint diagram without values, keep its assigned lines, arrows and nonnumeric labels/u);
  assert.doesNotMatch(prompt, /and complete sellable unit|When none are assigned, do not add measurement numbers, lines|Assigned measurement equivalents|22 cm/u);
});

for (const overlay of [" Add dimension lines labelled 22 cm and 17.5 cm and a weight badge showing 426 g.", " Surround the product with measurement arrows and size callouts.", " 添加长宽高尺寸标注，右下角显示重量标签426g。", " Add labels Length 22 cm and Weight 426 g.", " Keep original product markings and add dimension lines.", " Ajouter sur la toile : « +2 cm en longueur, +1 cm en largeur »."]) {
  test("non-measurement tasks reject explicit measurement overlays: " + overlay, () => {
    const data = fixture();
    data.payload.items[2].image_type = "scene-application";
    data.payload.items[2].prompt += overlay;
    const plan = apply(data);
    assert.equal(plan.items.length, 2);
    assert.equal(plan.marketingPlan.validation.removedItems[0].sourceIndex, 3);
    assert.match(plan.marketingPlan.validation.removedItems[0].reason, /尺寸|重量/u);
  });
}

test("negative instructions, piece counts and original product markings are preserved", () => {
  const data = fixture();
  data.payload.items[2].prompt = "Show one intact 260 PCS kit in a desk drawer. Preserve the printed 426 g marking on the physical product. Do not add dimension lines, measurement arrows or weight badges.";
  const plan = apply(data);
  assert.equal(plan.items.length, 3);
  assert.ok(plan.items[2].prompt.includes(data.payload.items[2].prompt));
  assert.deepEqual(buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) }).items.map((item) => item.prompt), plan.items.map((item) => item.prompt));
  const locked = { item_id: data.payload.items[2].item_id, image_type: data.payload.items[2].image_type, prompt: "Show the user-selected size chart with dimension lines." };
  data.payload.items[2].prompt = locked.prompt;
  assert.equal(apply(data, { lockedItems: [locked] }).items[2].prompt, locked.prompt);
});

for (const instruction of ["Avoid dimension lines and weight badges.", "Never add measurement arrows.", "不添加尺寸标注和重量标签。", "保留实物原有印刷的尺寸图。", "Preserve the printed size chart and weight label on the physical packaging.", "Add labels LIGHTWEIGHT and 260 PCS.", "Add a lightweight badge.", "This is not a size chart.", "Preserve the printed size chart and do not add measurement arrows.", "Ne pas ajouter de lignes de mesure.", "Aucun autre texte, aucune ligne de mesure, aucun texte de capacité.", "Doivent rester visibles les zips, sans ligne de mesure."]) {
  test("measurement scope preserves negative instructions and physical print: " + instruction, () => {
    const data = fixture();
    data.payload.items[2].prompt += " " + instruction;
    assert.equal(apply(data).items.length, 3);
  });
}

test("planning scopes unit conversion to measurement tasks and invalidates the old cached contract", () => {
  const data = fixture();
  const context = buildCreationMarketingContext(data.input, buildCreationPlan(data.input));
  assert.ok(context.dimensionSpecs.includes("22 cm (8.66 in)"));
  assert.ok(context.prompt_contract.dimension_units.includes("Only dedicated dimension-fit and spec-table tasks"));
  assert.ok(CREATION_MARKETING_PLAN_INSTRUCTION.includes("单位换算规则不是新增尺寸标注的要求"));
  assert.notEqual(creationMarketingInputFingerprint(data.input), creationMarketingInputFingerprint(data.input, [], { planningContractVersion: 15 }));
});

test("a scene with copied dimensions repairs only that image", async () => {
  const data = fixture(4);
  const row = data.payload.items[3];
  row.prompt += " Add dimension lines and a weight badge.";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input: data.input,
    referenceImages: [{ filename: "gloves.png", mimeType: "image/png", base64: "eA==" }],
    config: { baseUrl: "https://example.test/v1", responsesModel: "measurement-scope-test", apiKey: "test" },
    fetchImpl: async (_url, init) => {
      calls += 1;
      if (calls === 1) return Response.json({ output_text: JSON.stringify(data.payload) });
      const context = JSON.parse(JSON.parse(init.body).input[0].content[1].text);
      assert.deepEqual(context.repair_request.target_item_ids, [row.item_id]);
      assert.equal(context.repair_request.accepted_items.length, 3);
      return Response.json({ output_text: JSON.stringify({ suite_strategy: data.payload.suite_strategy, items: [{ ...row, prompt: row.prompt.replace(" Add dimension lines and a weight badge.", "") }] }) });
    },
  });
  assert.equal(calls, 2);
  assert.equal(plan.imageCount, 4);
  assert.equal(plan.marketingPlan.validation.removedItems.length, 0);
  assert.ok(plan.items.every((item) => item.prompt.includes("MEASUREMENT BOUNDARY:")));
});

test("unrepaired measurement overlays never reach the effective generation plan", async () => {
  const data = fixture(4);
  const row = data.payload.items[3];
  row.prompt += " Add dimension lines and a weight badge.";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input: data.input,
    referenceImages: [{ filename: "gloves.png", mimeType: "image/png", base64: "eA==" }],
    config: { baseUrl: "https://example.test/v1", responsesModel: "measurement-scope-test", apiKey: "test" },
    fetchImpl: async () => {
      calls += 1;
      return Response.json({ output_text: JSON.stringify(calls === 1 ? data.payload : { suite_strategy: data.payload.suite_strategy, items: [row] }) });
    },
  });
  assert.equal(calls, 3);
  assert.equal(plan.imageCount, 3);
  assert.deepEqual(plan.marketingPlan.validation.removedItems.map((item) => item.itemId), [row.item_id]);
  assert.ok(!buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) }).items.some((item) => item.itemId === row.item_id));
});
