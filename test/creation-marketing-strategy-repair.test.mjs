import test from "node:test";
import assert from "node:assert/strict";
import { requestCreationMarketingPlan } from "../lib/creation-marketing-agent.mjs";
import { applyCreationMarketingPlan } from "../lib/creation-marketing-plan.mjs";
import { auditCreationMarketingQuality, createCreationMarketingBatchReview } from "../lib/creation-marketing-quality.mjs";
import { applyCreationPlanEvidenceRequirements, buildCreationPlan, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import { normalizeCreationProductInsights } from "../lib/creation-product-insights.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";

const referenceImages = [{ filename: "gloves.png", mimeType: "image/png", base64: "eA==", buffer: Buffer.from("x") }];
const config = { baseUrl: "https://example.test/v1", responsesModel: "strategy-test", apiKey: "test" };
const response = (payload) => Response.json({ output_text: JSON.stringify(payload) });
const contextOf = (init) => JSON.parse(JSON.parse(init.body).input[0].content[1].text);

for (const [name, corrupt] of [
  ["unknown primary facts", (strategy) => { strategy.primary_fact_ids = ["invented-temperature"]; }],
  ["missing buying reason", (strategy) => { strategy.core_buying_reason = ""; }],
  ["appearance facts used as a function", (strategy) => { strategy.functional_proofs[0].fact_ids = ["appearance"]; }],
  ["missing strategy", (_strategy, payload) => { delete payload.suite_strategy; }],
  ["missing function notes with a valid functional image", (strategy) => { strategy.functional_proofs = []; }],
]) {
  test(`${name} repairs the strategy and preserves every accepted image`, async () => {
    const { input, payload } = marketingPlanFixture(4);
    const initial = structuredClone(payload);
    corrupt(initial.suite_strategy, initial);
    const events = [];
    let calls = 0;
    const plan = await requestCreationMarketingPlan({ input, referenceImages, config, onProgress: (event) => events.push(event), fetchImpl: async (_url, init) => {
      calls += 1;
      if (calls === 1) return response(initial);
      const context = contextOf(init);
      assert.equal(context.task_count, 0);
      assert.equal(context.repair_request.strategy_only, true);
      assert.deepEqual(context.repair_request.target_item_ids, []);
      assert.equal(context.repair_request.accepted_items.length, 4);
      const schema = JSON.parse(init.body).text.format.schema;
      assert.equal(schema.properties.items.minItems, 0);
      assert.equal(schema.properties.items.maxItems, 0);
      return response({ suite_strategy: payload.suite_strategy, items: [] });
    } });
    assert.equal(calls, 2);
    const expected = applyCreationPlanEvidenceRequirements(applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 4, referenceCount: 1, primaryIndex: 1, creativeAgent: plan.marketingPlan.creativeAgent }));
    assert.equal(plan.marketingPlan.quality.repairRounds, 1);
    assert.deepEqual(plan.marketingPlan.quality.issues, []);
    assert.deepEqual(plan.items, expected.items);
    assert.deepEqual(plan.marketingPlan.suiteStrategy, expected.marketingPlan.suiteStrategy);
    assert.ok(events.some((event) => event.stage === "repairing" && /策略/.test(event.message)));
    assert.equal(events.at(-1).stage, "complete");
    assert.deepEqual(buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) }).items, plan.items);
  });
}

test("strategy-only repair cannot rewrite accepted images and shares the two-round budget", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const initial = structuredClone(payload);
  initial.suite_strategy.primary_fact_ids = ["invented-temperature"];
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return response(initial);
    if (calls === 2) return response({ suite_strategy: payload.suite_strategy, items: [payload.items[0]] });
    assert.match(contextOf(init).repair_request.previous_rejection, /指定图片 ID/);
    return response({ suite_strategy: payload.suite_strategy, items: [] });
  } });
  assert.equal(calls, 3);
  assert.equal(plan.marketingPlan.quality.repairRounds, 2);
  assert.match(plan.marketingPlan.quality.repairs[0].rejection, /指定图片 ID/);
});

test("an accepted storyboard opening restores its assigned buying facts without rewriting proofs or images", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const storyboard = { slot: 1, buying_reason: "下单前确认腕口缝线的样式", signature_visual: "佩戴手套时近摄腕口缝线。",
    opening: "用腕口近景交代缝线。", fact_ids: ["appearance"] };
  Object.assign(input, { analysisValidated: true, marketingBatchId: "assigned-reason", marketingBatchPosition: 1,
    selectedRoles: ["", "", "", "scene"] });
  input.productInsights.storyboard_openings = [storyboard];
  payload.items[1].prompt = storyboard.signature_visual + payload.items[1].prompt;
  payload.suite_strategy.primary_fact_ids = ["appearance", "heat"];
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => {
    calls += 1;
    return response(payload);
  } });
  assert.equal(calls, 1);
  assert.deepEqual(plan.marketingPlan.suiteStrategy.primaryFactIds, ["appearance"]);
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, storyboard.buying_reason);
  assert.deepEqual(plan.marketingPlan.suiteStrategy.functionalProofs[0].factIds, payload.suite_strategy.functional_proofs[0].fact_ids);
  assert.ok(plan.items[1].marketingAssignment.authoredPrompt.startsWith(storyboard.signature_visual));
  assert.equal(plan.marketingPlan.quality.functionalCoverage.covered, true);
  assert.deepEqual(plan.marketingPlan.quality.issues, []);
});

test("an existing invalid proof does not discard a valid image repair", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const initial = structuredClone(payload);
  initial.suite_strategy.functional_proofs[0].fact_ids = ["appearance"];
  initial.items[3].fact_ids = ["unavailable-fact"];
  const repairedItemIds = [];
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return response(initial);
    const repair = contextOf(init).repair_request;
    repairedItemIds.push(repair.target_item_ids);
    if (calls === 2) return response({ suite_strategy: initial.suite_strategy, items: [payload.items[3]] });
    return response({ suite_strategy: payload.suite_strategy, items: [] });
  } });
  assert.deepEqual(repairedItemIds, [[payload.items[3].item_id], []]);
  assert.equal(plan.imageCount, 4);
  assert.equal(plan.marketingPlan.quality.repairs[0].rejection, undefined);
  assert.deepEqual(plan.marketingPlan.quality.issues, []);
});

test("an evidenced appearance reason can introduce a suite with independent heat proof", async () => {
  const { input, payload } = marketingPlanFixture(4);
  payload.suite_strategy.core_buying_reason = "下单前确认腕口的外形与覆盖";
  payload.suite_strategy.primary_fact_ids = ["appearance"];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config,
    fetchImpl: async (_url, init) => {
      assert.ok(!contextOf(init).repair_request);
      return response(payload);
    },
  });
  const { suiteStrategy, quality } = plan.marketingPlan;
  assert.deepEqual(suiteStrategy.primaryFactIds, ["appearance"]);
  assert.equal(quality.functionalCoverage.covered, true);
  assert.equal(quality.repairRounds, 0);
});

test("a repeated buying reason revises the editable opening with the strategy", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const batchReview = createCreationMarketingBatchReview();
  const prior = applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 4, referenceCount: 1, primaryIndex: 1 });
  batchReview.accept({ ...prior, items: [prior.items[0], prior.items[2]] }, "previous");
  const draft = structuredClone(payload);
  draft.items[0].prompt = "在木质换装长凳上俯拍双手套，对角线错位摆放。";
  draft.items[2].prompt = "近距离斜拍纤维与掌面接触位置，左侧留白。";
  const patched = structuredClone(draft.items[1]);
  patched.prompt = `侧向平视拍手套收在折叠袖口旁，突出有据的腕口缝线。${patched.creative_brief.effect_visual}。`;
  patched.creative_brief.framing = "手套与袖口侧向平视，局部放大腕口";
  const suiteStrategy = { ...draft.suite_strategy, core_buying_reason: "下单前确认腕口缝线的外形与覆盖", primary_fact_ids: ["appearance"] };
  const plan = await requestCreationMarketingPlan({ input: { ...input, variationSeed: "current" }, referenceImages, config, batchReview,
    fetchImpl: async (_url, init) => {
      const context = contextOf(init);
      if (!context.repair_request) return response(draft);
      assert.deepEqual(context.repair_request.target_item_ids, ["ai-2"]);
      assert.ok(context.repair_request.issues.some(({ code }) => code === "batch-duplicate-reason"));
      return response({ suite_strategy: suiteStrategy, items: [patched] });
    },
  });
  assert.equal(plan.marketingPlan.quality.repairRounds, 1, JSON.stringify(plan.marketingPlan.quality.repairs));
  assert.ok(!plan.marketingPlan.quality.issues.some(({ code }) => code === "batch-duplicate-reason"));
  assert.equal(plan.marketingPlan.quality.functionalCoverage.covered, true);
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, suiteStrategy.core_buying_reason);
  assert.ok(plan.items[1].prompt.includes(patched.prompt));
  const initial = applyCreationMarketingPlan(buildCreationPlan(input), draft, {
    count: 4, referenceCount: 1, primaryIndex: 1, creativeAgent: plan.marketingPlan.creativeAgent,
  });
  for (const index of [0, 2, 3]) assert.equal(plan.items[index].prompt, initial.items[index].prompt);
});

test("the actual glove phone-message and navigation reasons collide despite different wording", () => {
  const { input, payload } = marketingPlanFixture(4);
  const makePlan = (reason, primaryFacts, action, framing) => {
    const candidate = structuredClone(payload);
    candidate.suite_strategy.core_buying_reason = reason;
    candidate.suite_strategy.primary_fact_ids = primaryFacts;
    candidate.items[0].image_type = "clean-catalog-main";
    const opening = candidate.items[1];
    opening.image_type = "scene-application";
    Object.assign(opening.creative_brief, { action, framing, visual_form: "use-scene" });
    opening.prompt = action + "。" + framing + "。";
    return applyCreationMarketingPlan(buildCreationPlan(input), candidate, { count: 4, referenceCount: 1, primaryIndex: 1 });
  };
  const first = makePlan("清晨低温通勤停靠时，不想摘手套也能回消息，同时手背和五指仍被暖流包住。",
    ["fingers", "heat"], "露出指尖点按手机回消息", "中近景，手部与手机为焦点");
  const same = makePlan("冬季骑行者在路口停下查看导航时，无需摘下手套，露出的拇指和食指可直接点按手机，同时五指与手背保持可见暖区。",
    ["fingers", "heat", "control"], "露出拇指和食指在手机上查看导航", "中景侧向低机位");
  const different = makePlan("在低温下拨动相机转盘时，仍能用露出的指尖感知细小的控制件。",
    ["fingers", "heat"], "戴手套捏住相机的转盘", "中景侧向低机位");
  const review = createCreationMarketingBatchReview();
  review.accept(first, "prior");
  assert.ok(review.audit(same, "current").some(({ code, itemId }) => code === "batch-duplicate-reason" && itemId === "ai-2"));
  assert.ok(!review.audit(different, "different").some(({ code }) => code === "batch-duplicate-reason"));
});

test("the same purchase decision can span a use scene and a comparison made with the same facts", () => {
  const plan = (coreBuyingReason, action, visualForm, factIds = ["whole-glove", "finger-openings"]) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason, primaryFactIds: factIds } },
    items: [
      { itemId: "catalog", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: visualForm === "use-scene" ? "target-shopper-resonance" : "comparison-proof",
        prompt: action, marketingAssignment: { sourceIndex: 2, factIds, creativeBrief: { action, visual_form: visualForm } } },
    ],
  });
  const scene = plan("Can I answer a call without removing the gloves?", "Un doigt découvert touche le smartphone", "use-scene");
  const comparison = plan("可否在全指覆盖与需要时使用屏幕之间切换", "左全包，右露出食指和拇指触屏", "functional-render");
  const review = createCreationMarketingBatchReview();
  review.accept(scene, "scene");
  assert.ok(review.audit(comparison, "comparison").some(({ code }) => code === "batch-duplicate-reason"));
  const fit = plan("Confirm how the cuff sits over a winter sleeve", "Show the cuff closed over a sleeve", "functional-render");
  assert.ok(!review.audit(fit, "fit").some(({ code }) => code === "batch-duplicate-reason"));
});

test("opening review catches the recorded front-and-back glove pose across different visual forms", () => {
  const plan = (coreBuyingReason, authoredPrompt, visualForm, framing) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro", prompt: authoredPrompt,
        marketingAssignment: { sourceIndex: 2, authoredPrompt, creativeBrief: { visual_form: visualForm, framing } } },
    ],
  });
  const prior = plan("确认是否为左右一双", "Une paire de gants noirs : le gant droit complet au premier plan, dos vers l'objectif, l'autre gant décalé en arrière-plan et incliné pour montrer son module.", "product-photograph", "前后错落，手背朝镜头");
  const review = createCreationMarketingBatchReview();
  review.accept(prior, "prior");
  const audit = (reason, prompt, form, framing) => review.audit(plan(reason, prompt, form, framing), "current")
    .map(({ code, itemId }) => [code, itemId]);
  const duplicate = [["batch-duplicate-task", "opening"]];
  assert.deepEqual(audit("核对温度档位",
    "Macro du module de commande sur le dos d'un gant noir, écran bleu « 55 » net, bouton rond dessous. La paire reste identifiable : le gant droit occupe le premier plan, dos face caméra, cinq doigts couverts, marquage blanc « HOT » hors du module ; le gant gauche est dans l'ombre derrière, dos visible avec son second module et son bouton.",
    "macro-evidence", "微距近景，屏幕与按钮清晰"), duplicate);
  assert.deepEqual(audit("核对手背与五指覆盖",
    "Gant noir unique, dos face caméra, cinq doigts écartés, bord chaud ambré ; deuxième gant flou en arrière. Sur les deux gants complets, une lueur chaude couvre le dos et les cinq doigts ; le gant net au premier plan montre son module.",
    "functional-render", "Macro proche, module et cinq doigts lisibles"), duplicate);
  assert.deepEqual(audit("核对档位与读数",
    "Le gant droit est au premier plan, dos de main vers le haut, contrôleur net ; le gant gauche est flou à l'arrière-plan.",
    "macro-evidence", "极近微距"), duplicate);
  assert.deepEqual(audit("核对腕口拉链",
    "Détail du poignet : gant noir debout, petit tiret visible ; second poignet en léger retrait. Le gant droit est debout au premier plan, côté extérieur du poignet vers l'objectif ; le gant gauche reste en retrait, seul son poignet est visible.",
    "macro-evidence", "近距腕口特写"), []);
  assert.deepEqual(audit("辨认两个独立模块",
    "Vue en plan : deux gants croisés dos vers le haut, le gant droit au premier plan, le gauche derrière.",
    "information-layout", "俯拍平铺，编号围绕两个模块"), []);
  assert.deepEqual(audit("实际穿戴时调整盖片",
    "Le gant droit au premier plan, dos vers l'objectif ; le gant gauche derrière. Une main gantée saisit le rabat de l'autre.",
    "use-scene", "中近景侧向"), []);
  assert.deepEqual(audit("核对容量",
    "Nature morte : gant noir posé sur pierre sombre, module tourné vers l'objectif ; autre gant en arrière. Le gant droit complet est au premier plan, dos vers l'objectif ; le gant gauche complet est derrière, posé en diagonale.",
    "product-photograph", "nature morte diagonale"), []);
});

test("a repeated shared effect does not occupy the later storyboard evidence frames", () => {
  const story = { sourceIndex: 2, buyingReason: "确认暖区的范围", factIds: ["heat"] };
  const zone = "Contour translucide orange sur les cinq doigts et le dos de la main gauche, sans lignes internes, contrôleur affichant 55.";
  const opposite = "Contour translucide orange sur les cinq doigts et le dos de la main droite, sans lignes internes, contrôleur affichant 55.";
  const item = (sourceIndex, action, effect) => {
    const prompt = action + " " + effect;
    return { itemId: String(sourceIndex), itemKind: "carousel", imageType: "comparison-proof", prompt,
      marketingAssignment: { sourceIndex, factIds: ["heat"], authoredPrompt: prompt,
        creativeBrief: { action, effect_visual: effect, visual_form: "functional-render" } } };
  };
  const plan = {
    productInsights: { confirmedFacts: [{ id: "heat", kind: "function", text: "五指和手背加热" }], primaryFunctionFactIds: ["heat"] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: story.buyingReason, primaryFactIds: ["heat"], functionalProofs: [] } },
    items: [
      { itemId: "1", itemKind: "carousel", imageType: "clean-catalog-main" },
      item(2, "Isoler le dos du gant dans un cadre moyen.", zone),
      item(3, "Porter l'autre gant devant une porte.", opposite),
      item(4, "Montrer une comparaison de régions.", "Les zones chauffantes documentées apparaissent en aplat, dans un schéma frontal légendé."),
    ],
  };
  const repeated = (options) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...options }).issues
    .filter(({ code }) => code === "duplicate-functional-proof").map(({ itemId, similarItemId }) => [itemId, similarItemId]);
  assert.deepEqual(repeated({}), [["3", "2"]]);
  assert.deepEqual(repeated({ selectedRoles: ["", "", "effect-comparison"] }), []);
  assert.deepEqual(repeated({ userSupplement: "让每张都用同类暖区标记" }), []);
});

test("localized evidence and labels stay distinct from repeated full warm-area overlays", () => {
  const coverage = { sourceIndex: 2, buyingReason: "核对加热是否覆盖五指和手背", factIds: ["heat"] };
  const battery = { sourceIndex: 2, buyingReason: "核对标称电池容量", factIds: ["capacity"] };
  const item = (sourceIndex, effect) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: "comparison-proof", prompt: effect,
    marketingAssignment: { sourceIndex, factIds: ["heat", "capacity"], authoredPrompt: effect,
      creativeBrief: { effect_visual: effect, visual_form: "functional-render" } },
  });
  const items = [
    item(2, "calque ambré semi-transparent limité aux cinq doigts et au panneau du dos de la main"),
    item(3, "libellés français « pouce », « index », « majeur », « annulaire », « auriculaire » et « dos de la main » sur le dos du gant, sans tracé interne"),
    item(4, "Un repère relie le bouton et une zone ambrée limitée au dos du gant noir, avec les doigts hors cadre."),
    item(5, "voile ambré diffus sous le tissu noir, limité aux cinq doigts et au panneau du dos de la main, sans flammes"),
    item(6, "liseré ambré discret sur les cinq doigts et le panneau du dos, visible à travers la matière noire, sans flammes"),
    item(7, "Des traits pointillés plats suivent les cinq doigts et le dos de la main, sans lignes internes ni flammes."),
    item(8, "Sur le gant noir fermé à gauche, une teinte ambrée douce et diffuse couvre le dos de la main et les cinq doigts, ses bords s'arrêtant aux coutures, sans lignes internes ni flammes ; rendu créatif, non une mesure."),
    item(9, "Une lueur chaude continue sur les cinq doigts et le dos des deux mains, sans flamme"),
    item(10, "tracés vert lime délimitant les cinq doigts et le dos de la main, sans lueur orange"),
    item(11, "Une faible lueur chaude locale sous le contrôleur ; les cinq doigts et le dos de la main restent visibles sans autre effet."),
    item(12, "Sur les deux gants, des repères orange plats restent limités aux cinq doigts et au dos de chaque main, sans halo sur les autres surfaces."),
    item(13, "une zone colorée translucide couvre chaque doigt et le dos de la main en suivant le contour réel, sans lignes internes ni lueur"),
    item(14, "les cinq doigts et le dos de la main sont reliés par des lignes fines à la mention « zones chauffantes : cinq doigts + dos », sans ligne interne ni composant dessiné"),
    item(15, "Gant droit complet, dos vers le haut, cinq doigts couverts et écran du contrôleur affichant 55, avec une lueur chaude très localisée au dos de la main et à la base du pouce, sans tracé interne ni contour lumineux."),
    item(16, "Sur le gant gauche tenu, dos vers le haut, une zone rouge douce et localisée souligne le dos de la main et les cinq doigts sans toucher le poignet, les coutures ni le contrôleur."),
    item(17, "Zone de chaleur douce et localisée sur le dos de la moufle noire et sur les cinq doigts couverts, contrôleur au poignet intact."),
    item(18, "Zone orange translucide limitée au dos et aux cinq doigts, arrêt avant le boîtier, la fermeture et la manchette."),
    item(19, "Zone orange translucide couvrant le dos et le dessus des cinq doigts, bord au contour du gant."),
    item(20, "Halo chaud diffus sur le dos et les cinq doigts, module visible de biais; autre gant hors cadre."),
    item(21, "Remplissage de surface ambré semi-transparent sur les cinq doigts et le dos d’un gant noir, sans composants internes."),
    item(22, "Chaque dos et chaque doigt des deux gants portent le voile orange translucide, avec la maille noire visible."),
  ];
  const audit = (storyboardStart, options = {}) => auditCreationMarketingQuality({ items,
    productInsights: { confirmedFacts: [{ id: "heat", kind: "function", text: "标示加热覆盖五指和手背" },
      { id: "capacity", kind: "function", text: "标称3000mAh" }],
    primaryFunctionFactIds: ["heat"], storyboardOpenings: [coverage, battery] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: storyboardStart.buyingReason, primaryFactIds: storyboardStart.factIds, functionalProofs: [] } },
  }, { storyboardStart, ...options }).issues.filter(({ code }) => ["duplicate-functional-proof", "full-area-effect-off-theme"].includes(code))
    .map(({ code, itemId, similarItemId }) => [code, itemId, similarItemId]);
  const repeatedSources = [5, 6, 7, 8, 9, 10, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22];
  assert.deepEqual(audit(coverage), repeatedSources.map((index) => ["duplicate-functional-proof", String(index), "2"]));
  assert.deepEqual(audit(battery), [2, ...repeatedSources].map((index) => ["full-area-effect-off-theme", String(index), undefined]));
  assert.deepEqual(audit(battery, { selectedRoles: ["", "effect-comparison", "", "", "", "effect-comparison", "effect-comparison", "effect-comparison", "effect-comparison", "effect-comparison"],
    lockedItems: [5, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22].map((index) => ({ item_id: String(index) })) }), []);
});

test("a changed pose does not turn repeated dorsal heat tint into new evidence", () => {
  const storyboardStart = { sourceIndex: 2, buyingReason: "核对加热是否覆盖五指和手背", factIds: ["heat"] };
  const area = "Teinte orange translucide sur le dos de la main et les cinq doigts visibles, arrêt au poignet, sans halo.";
  const item = (sourceIndex, authoredPrompt, effect_visual) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: "comparison-proof", prompt: authoredPrompt, textPolicy: "none",
    marketingAssignment: { sourceIndex, factIds: ["heat"], authoredPrompt,
      creativeBrief: { effect_visual, visual_form: "macro-evidence" } },
  });
  const items = [
    item(2, area, area),
    item(3, "La paume reste noire sans teinte; un fin liseré orange marque le bord dorsal du pouce et de l'index.", "La paume reste noire."),
    item(4, "La teinte orange translucide suit le dos de la main et les cinq doigts visibles, s'arrête au poignet.", "La teinte orange suit la courbure des cinq doigts fléchis."),
    item(5, "La teinte orange translucide couvre uniquement la face dorsale et les doigts, avec un arrêt au poignet.", "En profil, la teinte orange reste sur la face dorsale et les doigts."),
    item(6, "Une teinte orange translucide couvre seulement le dos de l'index; les autres doigts et le dos de la main restent noirs.", "Coloration locale sur l'index."),
    item(7, "Une teinte orange translucide couvre une zone locale du dos de la main; les cinq doigts restent noirs.", "Coloration locale au dos."),
  ];
  const audit = (options) => auditCreationMarketingQuality({ items,
    productInsights: { confirmedFacts: [{ id: "heat", kind: "function", text: "资料标示五指和手背加热。" }],
      primaryFunctionFactIds: ["heat"], storyboardOpenings: [storyboardStart] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: storyboardStart.buyingReason, primaryFactIds: ["heat"], functionalProofs: [] } },
  }, { storyboardStart, ...options }).issues.filter(({ code }) => code === "duplicate-functional-proof")
    .map(({ itemId, similarItemId }) => [itemId, similarItemId]);
  assert.deepEqual(audit(), [["4", "2"], ["5", "2"]]);
  assert.deepEqual(audit({ lockedItems: [{ item_id: "4" }], selectedRoles: ["", "", "", "", "effect-comparison"] }), []);
});

test("complete heat coverage in canvas copy follows the same division as a coverage map", () => {
  const coverage = { sourceIndex: 2, buyingReason: "确认加热覆盖范围", factIds: ["heat"] };
  const fit = { sourceIndex: 2, buyingReason: "选择合适尺码", factIds: ["fit"] };
  const item = (index, prompt, factIds = ["heat"], effect_visual = "") => ({
    itemId: String(index), itemKind: "carousel", imageType: "selling-point-stack", prompt,
    marketingAssignment: { sourceIndex: index, factIds, authoredPrompt: prompt, creativeBrief: { effect_visual } },
  });
  const effect = "Fins repères graphiques plats sur les cinq doigts et le dos.";
  const reversedEffect = "Un voile translucide rouge orangé posé sur le dos et les cinq zones de doigts visibles.";
  const items = [
    item(2, effect + " Étiquette « chauffage : cinq doigts + dos de la main ». ", ["heat", "fit"], effect),
    item(3, "Titre « Couverture chauffante déclarée : cinq doigts et dos de la main ; effet non mesuré. »"),
    item(4, "Texte « chauffage cinq doigts + dos ».", ["fit"]),
    item(5, "Texte « Chaleur locale au dos de l’index »."),
    item(6, "Ne pas afficher « chauffage cinq doigts + dos »."),
    item(7, "Ajouter « cinq doigts couverts, couture au dos »."),
    item(8, reversedEffect, ["heat"], reversedEffect),
    item(9, "Écrire « Chaleur sur le dos et les cinq doigts »."),
    item(10, "Ajouter « Dos et cinq doigts chauffants »."),
    item(11, "Ajouter « ZONES CHAUFFANTES ILLUSTRÉES : 5 DOIGTS + DOS »."),
    item(12, "Ajouter « Zone de chauffe : cinq doigts et dos »."),
  ];
  const audit = (storyboardStart, options) => auditCreationMarketingQuality({ items,
    productInsights: { confirmedFacts: [{ id: "heat", kind: "function", text: "五指与手背加热" },
      { id: "fit", kind: "spec", text: "两个尺码" }],
    primaryFunctionFactIds: ["heat"], storyboardOpenings: [coverage, fit] },
  }, { storyboardStart, ...options }).issues.filter(({ code }) =>
    ["full-area-effect-off-theme", "duplicate-functional-proof"].includes(code))
    .map(({ itemId }) => itemId);
  assert.deepEqual(audit(coverage), ["3", "4", "8", "9", "10", "11", "12"]);
  assert.deepEqual(audit(fit), ["2", "3", "4", "8", "9", "10", "11", "12"]);
  assert.deepEqual(audit(fit, { selectedRoles: ["", "effect-comparison"], lockedItems: [3, 4, 8, 9, 10, 11, 12].map((index) => ({ item_id: String(index) })) }), []);
});

test("controller counts and annotated readouts stay with their buying question", () => {
  const controller = { id: "control", kind: "appearance", text: "一双手套左右各有一个控制器。" };
  const settings = { id: "levels", kind: "function", text: "提供45°C、50°C、55°C三档，当前显示55。" };
  const pair = { sourceIndex: 2, buyingReason: "核对一双手套是否两只都带控制器", factIds: ["control"] };
  const modes = { sourceIndex: 2, buyingReason: "怎么选择三档，戴着怎么读屏", factIds: ["levels"] };
  const item = (index, prompt) => ({
    itemId: String(index), itemKind: "carousel", imageType: "selling-point-stack", prompt,
    marketingAssignment: { sourceIndex: index, factIds: ["control", "levels"], authoredPrompt: prompt },
  });
  const items = [
    item(2, "Placer « Un module sur chaque gant » près des mains."),
    item(3, "L'écran affiche « 55 » sur le contrôleur réel."),
    item(4, "Placer « Un module par gant — deux écrans 55 » sur le fond."),
    item(5, "Placer « Module visible — écran 55 » au-dessus de la main."),
    item(6, "Ajouter « Lire le niveau 55 sans retirer le gant »."),
  ];
  const audit = (storyboardStart, options) => auditCreationMarketingQuality({ items,
    productInsights: { confirmedFacts: [controller, settings] },
  }, { storyboardStart, ...options }).issues.filter(({ code }) =>
    ["off-storyboard-copy", "duplicate-storyboard-copy"].includes(code))
    .map(({ code, sourceIndex }) => [code, sourceIndex]);
  assert.deepEqual(audit(pair), [["duplicate-storyboard-copy", 4], ["off-storyboard-copy", 4], ["off-storyboard-copy", 5], ["off-storyboard-copy", 6]]);
  assert.deepEqual(audit(modes), [["off-storyboard-copy", 2], ["off-storyboard-copy", 4], ["duplicate-storyboard-copy", 5], ["duplicate-storyboard-copy", 6]]);
  items[0].marketingAssignment.authoredPrompt = items[0].prompt =
    "Placer « Un contrôleur au dos de chaque poignet » près des mains.";
  assert.deepEqual(audit(modes).find(([, index]) => index === 2), ["off-storyboard-copy", 2]);
  assert.deepEqual(audit(pair, { selectedRoles: ["", "", "", "selling-point-stack"], lockedItems: [{ item_id: "5" }, { item_id: "6" }] }), []);

  items[0].marketingAssignment.authoredPrompt = items[0].prompt =
    "Placer l'étiquette '1 paire, 2 commandes' en haut.";
  items[2].marketingAssignment.authoredPrompt = items[2].prompt =
    "Ajouter 'Chaque poignet garde sa commande.' L'écran réel reste affiché.";
  items[3].marketingAssignment.authoredPrompt = items[3].prompt =
    "En bas, écrire ‘Deux gants portés ensemble, deux commandes.’";
  assert.deepEqual(audit(pair), [["duplicate-storyboard-copy", 4], ["duplicate-storyboard-copy", 5], ["off-storyboard-copy", 6]]);
  items[0].marketingAssignment.authoredPrompt = items[0].prompt =
    "Une main gantée levée avec son module, l’autre gant posé montre son propre module. Aucun texte ajouté.";
  items[0].marketingAssignment.creativeBrief = { evidence_focus: "每只各有一个控制器" };
  items[2].marketingAssignment.authoredPrompt = items[2].prompt =
    "Deux gants portés ensemble, les poignets décalés. Texte « Une paire, deux modules de commande ».";
  assert.deepEqual(audit(pair).find(([, index]) => index === 4), ["duplicate-storyboard-copy", 4]);
  items[2].marketingAssignment.authoredPrompt = items[2].prompt =
    "Ajouter le texte « Un module par poignet, sur chaque gant. » Ne pas mentionner la capacité.";
  assert.deepEqual(audit(modes).find(([, index]) => index === 4), ["off-storyboard-copy", 4]);
  items[2].marketingAssignment.authoredPrompt = items[2].prompt =
    "Petites étiquettes : «1 contrôleur par poignet», «Écrans : 55», «HOT en miroir».";
  assert.deepEqual(audit(modes).find(([, index]) => index === 4), ["off-storyboard-copy", 4]);
  items[2].marketingAssignment.authoredPrompt = items[2].prompt = "Petite étiquette : «Écrans : 55».";
  assert.deepEqual(audit(pair).find(([, index]) => index === 4), ["off-storyboard-copy", 4]);

  items[3].marketingAssignment.creativeBrief = { purpose: "确认双控制器关系", action: "deux contrôleurs côte à côte" };
  items[3].marketingAssignment.authoredPrompt = items[3].prompt = "Macro sur les deux contrôleurs côte à côte, sans texte.";
  const hasOffThemePairFrame = (storyboardStart, options) => auditCreationMarketingQuality({ items,
    productInsights: { confirmedFacts: [controller, settings] },
  }, { storyboardStart, ...options }).issues.some(({ code, sourceIndex }) => code === "off-storyboard-evidence" && sourceIndex === 5);
  assert.equal(hasOffThemePairFrame(modes), true);
  assert.equal(hasOffThemePairFrame(pair), false);
  assert.equal(hasOffThemePairFrame(modes, { selectedRoles: ["", "", "", "", "product-detail"] }), false);
  items[3].marketingAssignment.creativeBrief.purpose = "从左右不同角度展示腕部穿戴状态";
  assert.equal(hasOffThemePairFrame(modes), false);

  controller.text = "一双手套左右各一只；每只腕背外侧有带显示屏与圆形按钮的控制器。";
  items[3].title = "双腕控制器成对展示";
  items[3].marketingAssignment.creativeBrief.action = "两只手套腕背朝上、袖口外展平放。";
  assert.equal(hasOffThemePairFrame(modes), true);
  assert.equal(hasOffThemePairFrame(pair), false);
  assert.equal(hasOffThemePairFrame(modes, { lockedItems: [{ item_id: "5" }] }), false);

  items[3].title = "掌面与背面多角度图";
  items[3].marketingAssignment.creativeBrief.new_information = "确认两只手套各有独立腕背控制器。";
  assert.equal(hasOffThemePairFrame(modes), true);
  items[3].title = "佩戴中的腕部控制器位置";
  items[3].marketingAssignment.creativeBrief = {
    purpose: "在佩戴动作中补充控制器位置，避免重复成对归属。",
    action: "单只左手套整理外套袖口。",
    new_information: "佩戴时控制器仍在腕背可见，另一只手套不入镜。",
  };
  assert.equal(hasOffThemePairFrame(modes), false);
  items[3].marketingAssignment.creativeBrief.purpose = "避免重复按键，交代成对归属。";
  assert.equal(hasOffThemePairFrame(modes), true);
});

test("a follow-up specification page without storyboard evidence requests a new shot", () => {
  const storyboardStart = { slot: 2, sourceIndex: 2, buyingReason: "裸指直接操作手机", factIds: ["touch"] };
  const caption = "Ajouter « 45 °C / 50 °C / 55 °C » et « 3000 mAh ».";
  const items = [{
    itemId: "spec", itemKind: "carousel", imageType: "spec-table", textPolicy: "required", prompt: caption,
    marketingAssignment: { sourceIndex: 5, factIds: ["settings", "capacity"], authoredPrompt: caption },
  }];
  const plan = {
    items, targetLanguage: "fr", productInsights: { primaryFunctionFactIds: ["heat"], confirmedFacts: [
      { id: "touch", kind: "usage", text: "裸露食指直接接触手机屏幕。" },
      { id: "heat", kind: "function", text: "五指和手背加热。" },
      { id: "settings", kind: "function", text: "三档温度选择：45℃、50℃、55℃。" },
      { id: "capacity", kind: "spec", text: "标称 3000 mAh，按件还是按套未注明。" },
    ] },
  };
  const offTheme = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "off-storyboard-evidence");
  assert.deepEqual(offTheme().map(({ sourceIndex, factIds }) => [sourceIndex, factIds]), [[5, ["settings", "capacity"]]]);
  assert.deepEqual(offTheme({ selectedRoles: ["", "", "", "", "spec-table"] }), []);
});

test("a button demonstration assigned to a different storyboard stays out of later free frames", () => {
  const capacity = { slot: 1, sourceIndex: 2, buyingReason: "确认容量标称口径", opening: "戴手套握车把，保留可见屏显。", factIds: [] };
  const settings = { slot: 2, sourceIndex: 2, buyingReason: "确认三档温度如何选择", opening: "用食指按压圆形按钮一次。", factIds: [] };
  const item = (index, action) => ({
    itemId: String(index), itemKind: "carousel", imageType: "detail-macro", prompt: action,
    marketingAssignment: { sourceIndex: index, factIds: [], authoredPrompt: action, creativeBrief: { action } },
  });
  const items = [
    item(2, "手套竖立，左侧单独留出容量图例。"),
    item(3, "佩戴手套握车把，保持腕背控制器亮起。"),
    item(4, "一只手套佩戴，裸指按压一次圆形按钮。"),
  ];
  const detected = (storyboardStart, storyboardOpenings, options) => auditCreationMarketingQuality({
    items, productInsights: { storyboardOpenings },
  }, { storyboardStart, ...options }).issues.filter(({ code }) => code === "off-storyboard-evidence")
    .map(({ sourceIndex }) => sourceIndex);
  assert.deepEqual(detected(capacity, [capacity, settings]), [4]);
  assert.deepEqual(detected(settings, [capacity, settings]), []);
  assert.deepEqual(detected(capacity, [capacity]), []);
  assert.deepEqual(detected(capacity, [capacity, settings], { selectedRoles: ["", "", "", "product-detail"] }), []);
  for (const action of ["裸食指指腹接触腕部圆形按钮。", "L’index dénudé vient en contact avec le bouton rond du contrôleur."]) {
    items[3] = item(4, action);
    assert.deepEqual(detected(capacity, [capacity, settings]), [4], action);
  }
});

test("a batch opening's specific action repairs later free frames without excluding incidental props", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const owner = {
    slot: 2, buying_reason: "核对戴着手套是否能弯曲手指",
    signature_visual: "Main gantée serrant une clé entre le pouce et l’index.",
    opening: "接着握拳再松手。", fact_ids: ["fingers"],
  };
  const story = {
    slot: 1, buying_reason: payload.suite_strategy.core_buying_reason,
    signature_visual: "腕背加热作用近景。", opening: "继续用手套捏一把钥匙。",
    fact_ids: ["heat", "fingers"],
  };
  Object.assign(input, { analysisValidated: true, marketingBatchId: "action-reservation", marketingBatchPosition: 1, marketingBatchSize: 2 });
  input.productInsights.storyboard_openings = [story, owner];
  payload.suite_strategy.primary_fact_ids = story.fact_ids;
  payload.items[1].prompt = story.signature_visual + payload.items[1].prompt;
  const original = structuredClone(payload.items[3]);
  payload.items[3].creative_brief.action = "Les doigts tiennent un petit objet.";
  payload.items[3].prompt = "Le pouce et l’index nus pincent une petite clé en laiton.";
  const contexts = [];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    contexts.push(context);
    return response(context.repair_request ? { suite_strategy: payload.suite_strategy, items: [original] } : payload);
  } });
  assert.equal(contexts.length, 2, JSON.stringify(contexts.map(({ repair_request }) => repair_request?.issues)));
  assert.deepEqual(contexts[0].quality_requirements.reservedOpeningActions,
    [{ id: "key-pinch", action: "拇指和食指捏取钥匙", slot: 2 }]);
  assert.equal(contexts[1].storyboard_start.opening, undefined);
  assert.deepEqual(contexts[1].repair_request.target_item_ids, [original.item_id]);
  assert.deepEqual(contexts[1].repair_request.issues.map(({ code }) => code), ["reserved-opening-action"]);
  assert.equal(plan.items[3].marketingAssignment.authoredPrompt, original.prompt);
  assert.deepEqual(plan.marketingPlan.quality.issues, []);

  const start = plan.marketingPlan.storyboardStart;
  const item = { ...plan.items[3], marketingAssignment: { ...plan.items[3].marketingAssignment } };
  const withItem = { ...plan, items: [...plan.items.slice(0, 3), item] };
  const reservedIssues = (options) => auditCreationMarketingQuality(withItem, { storyboardStart: start, batchSize: 2, ...options })
    .issues.filter(({ code }) => code === "reserved-opening-action");
  for (const prompt of ["Une clé posée en arrière-plan.", "Main ouverte, sans pincer une clé.", "La paume saisit une clé entière."]) {
    item.prompt = item.marketingAssignment.authoredPrompt = prompt;
    assert.deepEqual(reservedIssues(), []);
  }
  item.prompt = item.marketingAssignment.authoredPrompt = payload.items[3].prompt;
  assert.equal(reservedIssues().length, 1);
  assert.deepEqual(reservedIssues({ lockedItems: [{ item_id: original.item_id }] }), []);
  assert.deepEqual(reservedIssues({ selectedRoles: ["", "", "", "scene-application"] }), []);
  assert.deepEqual(reservedIssues({ batchSize: 1 }), []);

  withItem.productInsights = { ...withItem.productInsights, storyboardOpenings: [
    ...withItem.productInsights.storyboardOpenings,
    { slot: 3, signatureVisual: "Une main nue tire la tirette du poignet." },
  ] };
  item.prompt = item.marketingAssignment.authoredPrompt = "La main gantée ajuste la fermeture éclair du poignet.";
  assert.equal(reservedIssues({ batchSize: 3 }).length, 1);
  item.prompt = item.marketingAssignment.authoredPrompt = "Le pouce ferme la fermeture éclair du poignet.";
  assert.equal(reservedIssues({ batchSize: 3 }).length, 1);
  for (const prompt of ["Fermeture éclair et tirette visibles sur le poignet fermé.", "Tirette et fermeture éclair visibles.", "Vue de la main près du poignet, sans tirer la tirette.", "手套袖口静置，侧拉链半开。"]) {
    item.prompt = item.marketingAssignment.authoredPrompt = prompt;
    assert.deepEqual(reservedIssues({ batchSize: 3 }), [], prompt);
  }
  withItem.productInsights.storyboardOpenings[2] = {
    slot: 3, buyingReason: "买家要确认腕口是否有拉链、拉片在哪一侧。",
    signatureVisual: "Macro latéral d'un gant noir : fermeture à glissière fermée.",
  };
  item.prompt = item.marketingAssignment.authoredPrompt = "Le pouce et l’index pincent la tirette du poignet opposé.";
  assert.equal(reservedIssues({ batchSize: 3 }).length, 1);
  item.prompt = item.marketingAssignment.authoredPrompt = "Le gant repose sur le côté, fermeture éclair fermée.";
  assert.deepEqual(reservedIssues({ batchSize: 3 }), []);
  item.marketingAssignment.creativeBrief = { ...item.marketingAssignment.creativeBrief, evidence_focus: "圆钮、屏幕、腕口拉链同区可见。" };
  assert.deepEqual(reservedIssues({ batchSize: 3 }), []);
  item.marketingAssignment.creativeBrief.evidence_focus = "左、右各一条拉链及各自拉链头。";
  assert.equal(reservedIssues({ batchSize: 3 }).length, 1);
});

test("a static readout can appear incidentally without repeating the assigned readout task", () => {
  const story = { sourceIndex: 2, buyingReason: "确认三档温度如何选择", factIds: ["levels"] };
  const makeFrame = (sourceIndex, prompt, brief) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: sourceIndex === 2 ? "detail-macro" : "scene-application", prompt,
    marketingAssignment: { sourceIndex, factIds: ["levels"], authoredPrompt: prompt, creativeBrief: brief },
  });
  const items = [
    makeFrame(2, "Le pouce appuie sur le bouton. Bandeau « 45 °C / 50 °C / 55 °C ».",
      { action: "拇指按下按钮", evidence_focus: "按钮动作、单一读数55、三档数值" }),
    makeFrame(3, "La main gauche ajuste la manche; écran 55 visible.",
      { new_information: "确认实物佩戴时袖口的覆盖关系" }),
    makeFrame(4, "Photo à la lumière naturelle. L'écran indique 55.",
      { new_information: "首次展示不按压时仍可查看当前55档" }),
    makeFrame(5, "En extérieur, la main tournée vers la caméra montre le niveau.",
      { new_information: "抓握时控制器仍在腕背可见，屏幕读数不被遮挡。" }),
    makeFrame(6, "La main saisit un bâton, écran 55 visible.",
      { new_information: "Le contrôleur reste orienté vers le porteur et lisible quand la main saisit un objet." }),
  ];
  const plan = { items, productInsights: { confirmedFacts: [{ id: "levels", kind: "function", text: "45°C、50°C、55°C 三档" }] } };
  const duplicates = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...options }).issues
    .filter(({ code, confidence }) => code === "duplicate-task" && confidence === "high")
    .map(({ sourceIndex, similarItemId }) => [sourceIndex, similarItemId]);
  assert.deepEqual(duplicates(), [[4, "2"], [5, "2"], [6, "2"]]);
  assert.deepEqual(duplicates({ selectedRoles: ["", "", "", "scene-application"], lockedItems: [{ item_id: "5" }, { item_id: "6" }] }), []);
  const commute = { sourceIndex: 2, buyingReason: "确认通勤佩戴与恒温设计标称", factIds: [] };
  items[4].marketingAssignment.creativeBrief.new_information =
    "Après usage, les deux contrôleurs restent fixés aux poignets et affichent la même valeur 55, avec les impressions HOT en miroir.";
  assert.ok(auditCreationMarketingQuality(plan, { storyboardStart: commute }).issues.some(({ code, sourceIndex }) =>
    code === "off-storyboard-evidence" && sourceIndex === 6));
});

test("static setting readouts and post-press persistence do not replace the selection action", () => {
  const story = { sourceIndex: 2, buyingReason: "想知道有几个温度档、各是多少度，能否按需切换。", factIds: ["levels"] };
  const frame = (sourceIndex, prompt, new_information) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: "detail-macro", prompt,
    marketingAssignment: { sourceIndex, factIds: ["levels"], authoredPrompt: prompt,
      creativeBrief: { evidence_focus: "按钮、屏幕显示", new_information } },
  });
  const plan = {
    items: [
      frame(2, "Trois niveaux : « 45 °C · 50 °C · 55 °C ». Aucun doigt ne presse le bouton.", "对照可选档位"),
      frame(3, "« L’écran reste allumé après la sélection. »", "确认松开按钮后屏显仍保持点亮"),
      frame(4, "« Écran : niveau en cours ».", "确认按钮负责选择、屏幕显示当前档位的对应关系"),
    ],
    productInsights: { confirmedFacts: [{ id: "levels", kind: "function", text: "45°C、50°C、55°C 三档，可通过按钮选择。" }] },
  };
  const issues = () => auditCreationMarketingQuality(plan, { storyboardStart: story, batchSize: 10 }).issues;
  assert.ok(issues().some(({ code, itemId }) => code === "off-storyboard-copy" && itemId === "3"));
  assert.ok(issues().some(({ code, itemId }) => code === "duplicate-task" && itemId === "4"));
  plan.items[2].marketingAssignment.authoredPrompt = plan.items[2].prompt = "L’index appuie sur le bouton rond.";
  plan.items[2].marketingAssignment.creativeBrief.new_information = "食指实际按下圆钮";
  assert.ok(!issues().some(({ code, itemId }) => code === "duplicate-task" && itemId === "4"));

  plan.items = [
    frame(2, "L’index appuie sur le bouton rond. L’écran bleu est allumé sans chiffre lisible.", "指腹接触圆钮"),
    frame(3, "Le doigt nu vient de quitter le bouton rond. L'écran bleu affiche 55.", "指尖离开圆钮"),
    frame(4, "L’écran bleu du contrôleur affiche 55. Texte « 45 °C · 50 °C · 55 °C ».", "对照可选档位"),
    frame(5, "Le poignet est tourné vers la caméra et le contrôleur affiche 55.", "确认佩戴中可自然查看当前55档"),
    frame(6, "La main tient une tasse, écran bleu affichant 55.", "杯把与戴手套的手接触"),
  ];
  assert.deepEqual(issues().filter(({ code }) => ["off-storyboard-evidence", "duplicate-task"].includes(code))
    .map(({ code, sourceIndex, similarItemId }) => [code, sourceIndex, similarItemId]), [
    ["off-storyboard-evidence", 3, undefined], ["duplicate-task", 5, "4"],
  ]);

  plan.items = [
    frame(2, "Un doigt ganté presse le bouton. Tableau « 45 °C · 50 °C · 55 °C ».", "按键及档位对照"),
    frame(3, "Macro sur un bouton rond unique et l’écran affichant 55.", "单手近景确认唯一圆钮与屏显55"),
    frame(4, "Une main tient une gourde; le contrôleur est visible.", "持水壶手指与瓶身的接触位置，控制器自然入镜"),
    frame(5, "Vue de côté sur le module au poignet.", "从侧面确认控制器只有一个圆钮"),
    frame(6, "Les deux écrans sont nets et lisibles en faible lumière.", "低光棚拍中，成对控制器屏显仍清晰可认"),
  ];
  assert.deepEqual(issues().filter(({ code }) => code === "off-storyboard-evidence")
    .map(({ sourceIndex }) => sourceIndex), [3, 5, 6]);

  plan.productInsights.confirmedFacts.push({ id: "control", kind: "appearance", source: "reference",
    text: "每只手套手背近腕部各有一个控制器，含圆形按键与蓝色数字屏。" });
  plan.items = [
    frame(2, "Macro d’un doigt ganté appuyant sur le bouton rond du module noir.", "食指按压圆钮"),
    frame(3, "Etiquettes « 45 °C », « 50 °C », « 55 °C » à côté du gant.", "一次列清三档"),
    frame(4, "Vue de trois quarts sur le boîtier et le bord de fermeture.", "Sous un angle non utilisé."),
    frame(5, "Macro latérale sur le bouton rond et sa saillie sur le bord du module.", "按键位置侧视"),
    { ...frame(6, "Deux mains tiennent la tasse, modules visibles de profil.", "手指与杯把接触"), imageType: "scene-application" },
  ];
  Object.assign(plan.items[2], { imageType: "multi-angle", title: "单只手套斜角展示模块与袖口" });
  plan.items[2].marketingAssignment.creativeBrief.purpose = "用单只斜角展示模块与袖口关系";
  for (const item of plan.items) item.marketingAssignment.factIds.push("control");
  assert.deepEqual(issues().filter(({ code }) => code === "off-storyboard-evidence")
    .map(({ sourceIndex }) => sourceIndex), [4, 5]);
});

test("a settings decision that promises all values needs a comparison frame", () => {
  const story = { sourceIndex: 2, buyingReason: "想确认有哪些温度档以及如何切换。",
    opening: "按下按钮，然后列出45°C、50°C、55°C三档。", factIds: ["levels"] };
  const frame = (sourceIndex, prompt, action) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: "selling-point-stack", prompt,
    marketingAssignment: { sourceIndex, factIds: ["levels"], authoredPrompt: prompt, creativeBrief: { action } },
  });
  const plan = { productInsights: { confirmedFacts: [
    { id: "levels", kind: "function", text: "图1标注45°C、50°C、55°C三档温度选择。" },
  ] }, items: [
    frame(2, "L’index touche le bouton rond. L'écran affiche 55.", "指腹接触圆钮，屏显55"),
    frame(5, "L’écran indique 55. Afficher « Réglage direct au poignet ».", "转腕读屏"),
  ] };
  const missing = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart: story, batchSize: 10, ...options }).issues
    .filter(({ code }) => code === "missing-setting-comparison").map(({ itemId }) => itemId);
  assert.deepEqual(missing(), ["5"]);
  assert.deepEqual(missing({ selectedRoles: ["", "", "", "", "selling-point-stack"] }), []);
  plan.items[1].marketingAssignment.authoredPrompt = plan.items[1].prompt =
    "Sur fond clair, texte plat : « 45 °C · 50 °C · 55 °C ».";
  assert.deepEqual(missing(), []);
});

test("an internal temperature chip claim appears once and does not locate the chip", () => {
  const fact = { id: "chip", kind: "function", source: "reference", text: "图1文字标注内置thermostat chip（温控芯片）；为资料说明，未见芯片实物或实测。" };
  const story = { sourceIndex: 2, buyingReason: "想确认是否有温控芯片来维持温度。", factIds: [fact.id] };
  const frame = (sourceIndex, prompt) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: "selling-point-stack", prompt,
    marketingAssignment: { sourceIndex, factIds: [fact.id], authoredPrompt: prompt },
  });
  const plan = { productInsights: { confirmedFacts: [fact] }, items: [
    frame(2, "Note « Puce de régulation thermique intégrée — information fabricant »."),
    frame(5, "Texte « Puce de régulation intégrée au poignet — mention fabricant. »"),
  ] };
  const issues = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...options }).issues;
  assert.ok(issues().some(({ code, itemId }) => code === "duplicate-storyboard-copy" && itemId === "5"));
  assert.ok(issues().some(({ code, itemId }) => code === "off-storyboard-copy" && itemId === "5"));
  assert.ok(!issues({ selectedRoles: ["", "", "", "", "selling-point-stack"] }).some(({ itemId }) => itemId === "5"));
  plan.items[1].marketingAssignment.authoredPrompt = plan.items[1].prompt =
    "Le boîtier de commande au poignet est visible. Aucun texte ajouté.";
  assert.ok(!issues().some(({ code, itemId }) => itemId === "5"
    && ["duplicate-storyboard-copy", "off-storyboard-copy"].includes(code)));
});

test("paired module ownership stays a single visible proof across follow-up layouts", () => {
  const story = { sourceIndex: 2, buyingReason: "确认一双手套的左右手各有控制器", factIds: ["pair"] };
  const frame = (sourceIndex, prompt, newInformation) => ({
    itemId: `pair-${sourceIndex}`, itemKind: "carousel", imageType: "scene-application", prompt,
    marketingAssignment: { sourceIndex, authoredPrompt: prompt, factIds: ["pair"], creativeBrief: { new_information: newInformation } },
  });
  const plan = {
    productInsights: { confirmedFacts: [{ id: "pair", kind: "appearance", text: "一双手套左右各有一个控制模块。" }] },
    items: [
      frame(2, "Un gant porté, l’autre posé, les deux dos visibles.", "同时看到佩戴件和平放件，确认每只各有一个独立模块。"),
      frame(3, "Petite étiquette « Un module par gant. »", "近景可数清左右腕各一个模块。"),
      frame(4, "Texte « Une paire complète, un module par main. »", "双手抬起展示佩戴姿态。"),
      frame(5, "Libellés « Gauche — 1 module » et « Droite — 1 module ».", "展示左右手套手性。"),
      frame(6, "Les deux gants sont posés devant la caméra. Aucun texte ajouté.", "用低角度前景腕口确认两只独立模块与拉链拉片。"),
      frame(7, "Pour le cadrage, garder « Gauche — 1 module » comme seule étiquette.", "展示左手套的掌背方向。"),
      frame(8, "Une paire portée, les modules restent visibles.", "双手分别握住保温杯两侧。"),
    ],
  };
  const issues = (opts = {}) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...opts }).issues
    .filter(({ code }) => code === "duplicate-task" || code === "duplicate-storyboard-copy")
    .map(({ code, sourceIndex }) => [code, sourceIndex]);
  assert.deepEqual(issues(), [
    ["duplicate-task", 3], ["duplicate-storyboard-copy", 3], ["duplicate-storyboard-copy", 4],
    ["duplicate-storyboard-copy", 5], ["duplicate-task", 6],
  ]);
  assert.deepEqual(issues({ lockedItems: [{ item_id: "pair-3" }, { item_id: "pair-6" }],
    selectedRoles: ["", "", "", "scene-application", "spec-table"] }), []);

  plan.items = [
    frame(2, "Un gant porté, l’autre posé, les deux dos visibles.", "确认一只佩戴、另一只平放时，两只控制器仍分别归属各自腕背。"),
    frame(3, "Deux gants décalés, chacun a son contrôleur au poignet.", "以两件前后错位同框确认每个腕背各有一个控制器。"),
    frame(4, "Texte « Chaque gant garde son contrôleur ». Aucun autre texte.", "提起袖口展示织物自然垂坠。"),
    frame(5, "Une paire portée, les modules restent visibles.", "双手同时佩戴，左右腕各自控制器同时可见。"),
  ];
  assert.deepEqual(issues(), [["duplicate-task", 3], ["duplicate-storyboard-copy", 4]]);
});

test("manufacturer-stated temperature stability remains a claim, not a one-frame proof", () => {
  const stability = { id: "stability", kind: "function", text: "资料称内置恒温芯片，提供恒温体验。" };
  const heat = { id: "heat", kind: "function", text: "有加热功能" };
  const story = { sourceIndex: 2, buyingReason: "确认是否标称恒温", factIds: ["stability"] };
  const description = "Contrôleur au poignet visible et cadre plat « puce thermostatique intégrée — mention fabricant ».";
  const proof = { factIds: ["stability"], visualEvidence: description, buyerBenefit: "核对来源标称" };
  const items = [{
    itemId: "opening", itemKind: "carousel", imageType: "selling-point-stack", prompt: description,
    marketingAssignment: { sourceIndex: 2, factIds: ["stability"], authoredPrompt: description,
      creativeBrief: { effect_visual: description, visual_form: "information-layout", action: "定位控制器" } },
  }];
  const plan = { items, productInsights: { confirmedFacts: [stability, heat], primaryFunctionFactIds: ["heat"] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: story.buyingReason, primaryFactIds: ["stability"], functionalProofs: [proof] } } };
  const audit = (options) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...options }).issues
    .filter(({ code }) => code === "strategy-proof-unsupported" || code === "unverified-functional-proof")
    .map(({ code, itemId }) => [code, itemId]);
  assert.deepEqual(audit(), [["strategy-proof-unsupported", ""], ["unverified-functional-proof", "opening"]]);
  assert.deepEqual(audit({ lockedItems: [{ item_id: "opening" }] }), [["strategy-proof-unsupported", ""]]);
  plan.marketingPlan.suiteStrategy.functionalProofs = [];
  items[0].marketingAssignment.creativeBrief.effect_visual = "";
  assert.deepEqual(audit(), []);
});

test("automatic marketing copy attributes a nominal claim once and stays on the buying decision", () => {
  const story = { sourceIndex: 2, buyingReason: "确认厂商是否标称恒温", factIds: ["stability"] };
  const stability = { id: "stability", kind: "function", text: "资料称内置恒温芯片，提供恒温体验。" };
  const labelFrame = (sourceIndex, label) => {
    const prompt = `Texte plat en français : « ${label} ».`;
    return { itemId: `frame-${sourceIndex}`, itemKind: "carousel", imageType: "detail-macro", prompt,
      marketingAssignment: { sourceIndex, factIds: ["stability"], authoredPrompt: prompt, creativeBrief: {} } };
  };
  const opening = labelFrame(2, "Puce à température constante intégrée : expérience de chaleur stable.");
  const repeated = labelFrame(6, "Puce à température constante intégrée : expérience de chaleur stable.");
  const chip = labelFrame(5, "Puce chauffante intégrée");
  const plan = { items: [opening, chip, repeated], productInsights: { confirmedFacts: [stability] } };
  const copyIssues = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...options }).issues
    .filter(({ code }) => ["off-storyboard-copy", "duplicate-storyboard-copy"].includes(code))
    .map(({ code, sourceIndex }) => [code, sourceIndex]);
  assert.deepEqual(copyIssues(), [["off-storyboard-copy", 2], ["off-storyboard-copy", 5], ["duplicate-storyboard-copy", 6]]);
  plan.items[0] = labelFrame(2, "Selon le fabricant : puce à température constante.");
  assert.deepEqual(copyIssues({ selectedRoles: ["", "", "", "", "selling-points"] }), [["duplicate-storyboard-copy", 6]]);
  stability.text = "图1、2文字称内置恒温芯片与恒温体验。";
  plan.items[0] = labelFrame(2, "Source fabricant : puce à température constante intégrée — expérience de chaleur constante.");
  assert.deepEqual(copyIssues({ selectedRoles: ["", "", "", "", "selling-points"] }), [["duplicate-storyboard-copy", 6]]);
  plan.items[0] = labelFrame(2, "Données fabricant : puce thermostatique intégrée.");
  assert.deepEqual(copyIssues({ selectedRoles: ["", "", "", "", "selling-points"] }), [["duplicate-storyboard-copy", 6]]);
  plan.items[0] = labelFrame(2, "Puce thermostatique intégrée — maintien de la température selon la documentation fabricant, non mesuré ici.");
  assert.deepEqual(copyIssues({ selectedRoles: ["", "", "", "", "selling-points"] }), [["duplicate-storyboard-copy", 6]]);
  assert.deepEqual(copyIssues({ userSupplement: "Comparer les annotations du fabricant." }), []);

  story.buyingReason = "对照三档温度与当前档位";
  stability.text = "信息图文字标出3档温度选择：45°C、50°C、55°C，并称可锁定温度/恒温体验。";
  plan.items = [labelFrame(4, "45 °C / 50 °C / 55 °C — trois niveaux de température ; verrouillage de température selon les données du fabricant")];
  assert.deepEqual(copyIssues(), [["off-storyboard-copy", 4]]);
  plan.items = [labelFrame(4, "45 °C / 50 °C / 55 °C — trois niveaux de température")];
  assert.deepEqual(copyIssues(), []);
});

test("a promised manufacturer claim cannot be replaced by a controller readout", () => {
  const storyboardStart = { sourceIndex: 2, buyingReason: "核对恒温标称", opening: "后续在留白处补充厂商的恒温芯片说明。", factIds: ["chip"] };
  const frame = (itemId, sourceIndex, textPolicy, prompt) => ({
    itemId, itemKind: "carousel", imageType: "scene-application", textPolicy, prompt,
    marketingAssignment: { sourceIndex, authoredPrompt: prompt, factIds: ["appearance"] },
  });
  const plan = {
    productInsights: { confirmedFacts: [
      { id: "chip", kind: "function", source: "reference", text: "参考图1宣称内置恒温芯片。" },
      { id: "appearance", kind: "appearance", text: "腕背屏显可见为55。" },
    ] },
    items: [
      frame("opening", 2, "none", "Deux mains gantées tiennent une tasse dehors."),
      frame("label", 3, "factual-only", "Texte plat « Affichage du contrôleur : 55 »."),
    ],
  };
  const issues = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "missing-stability-copy").map(({ itemId, factIds }) => [itemId, factIds]);
  assert.deepEqual(issues(), [["label", ["chip"]]]);
  assert.deepEqual(issues({ lockedItems: [{ item_id: "label" }] }), []);
  assert.deepEqual(issues({ selectedRoles: ["", "", "spec-table"] }), []);
  plan.items[1] = frame("label", 3, "factual-only", "Texte plat « Selon le fabricant : puce thermostatique intégrée ».");
  assert.deepEqual(issues(), []);
  plan.items[1] = frame("label", 3, "factual-only", "Texte plat « Puce de thermorégulation intégrée (données fabricant) ».");
  plan.items[1].marketingAssignment.factIds.push("chip");
  assert.deepEqual(issues(), []);
  assert.ok(!auditCreationMarketingQuality(plan, { storyboardStart }).issues.some(({ code, itemId }) => code === "off-storyboard-copy" && itemId === "label"));
  plan.items[1].prompt = plan.items[1].marketingAssignment.authoredPrompt = "Texte plat « Puce de régulation intégrée (données fabricant). »";
  assert.deepEqual(issues(), []);
  plan.items[1].prompt = plan.items[1].marketingAssignment.authoredPrompt = "Texte plat « Puce de thermorégulation intégrée ».";
  assert.ok(auditCreationMarketingQuality(plan, { storyboardStart }).issues.some(({ code, itemId }) => code === "off-storyboard-copy" && itemId === "label"));
});

test("a palm-only opening cannot show heat coverage assigned to the back of the same glove", () => {
  const prompt = "Vue de la paume d'un gant noir posé à plat, motif alvéolaire visible, halos de chaleur stylisés sur les cinq doigts et le dos de la main, fond orange chaud, éclairage frontal. Un seul gant est représenté, l'autre gant reste hors champ.";
  const item = {
    itemId: "heat", itemKind: "carousel", imageType: "selling-point-stack", prompt,
    marketingAssignment: { sourceIndex: 2, factIds: ["heat"], authoredPrompt: prompt, creativeBrief: {} },
  };
  const fact = { id: "heat", kind: "function", source: "reference", text: "五指和手背均可加热" };
  const storyboardStart = { sourceIndex: 2, buyingReason: "核对加热覆盖的区域", factIds: ["heat"] };
  const plan = { items: [item], productInsights: { confirmedFacts: [fact] } };
  const issues = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "product-state-conflict");
  assert.deepEqual(issues().map(({ sourceIndex }) => sourceIndex), [2]);
  assert.deepEqual(issues({ lockedItems: [{ item_id: "heat" }] }), []);
  item.marketingAssignment.authoredPrompt = item.prompt =
    "Un gant, dos vers le haut, halo orange translucide sur les cinq doigts et le dos du gant.";
  assert.deepEqual(issues(), []);
});

test("a palm-only glove cannot show its back-mounted controller readout", () => {
  const realPrompt = "Vue de la paume d’un gant droit porté, main légèrement inclinée, pouce et index dénudés, les trois autres doigts couverts ; la texture alvéolée de la paume est visible, le contrôleur au poignet affiche 55 et la fermeture à glissière reste visible sur le côté. Le gant gauche est hors cadre.";
  const issues = (prompt, options = {}, { factIds = ["control"], displayReferences = [4], controlKind = "appearance", referenceSelection,
    controlFact = "每只手套腕背外侧各有一个黑色控制器，带圆形按钮，当前显示蓝色55。" } = {}) => auditCreationMarketingQuality({
    productInsights: { confirmedFacts: [
      { id: "control", kind: controlKind, source: "reference", referenceIndexes: [4],
        text: controlFact },
      { id: "display", kind: "appearance", source: "reference", referenceIndexes: displayReferences,
        text: "每只控制器均有蓝色数字屏和屏下圆形按钮；图4中屏幕显示55。" },
    ] },
    items: [{ itemId: "palm", itemKind: "carousel", prompt, referenceSelection, marketingAssignment: {
      sourceIndex: 5, factIds, authoredPrompt: prompt,
    } }],
  }, { storyboardStart: { sourceIndex: 2, factIds: [] }, ...options }).issues
    .filter(({ code }) => code === "product-state-conflict").map(({ itemId }) => itemId);
  assert.deepEqual(issues(realPrompt), ["palm"]);
  const overheadPalm = "Macro en plongée sur la paume d’un gant chauffant noir, identique au SKU, retournée vers l’objectif. Le contrôleur ovale et l’écran 55 restent visibles au poignet en bord de cadre.";
  assert.deepEqual(issues(overheadPalm), ["palm"]);
  assert.deepEqual(issues(overheadPalm.replace("restent visibles", "restent hors champ")), []);
  assert.deepEqual(issues("Un seul gant, paume vers le haut ; le contrôleur du dos du poignet entre depuis le côté supérieur, bouton rond et écran orientés vers l’extérieur, écran affichant 55. L’autre gant est hors cadre.", {},
    { controlFact: "控制器位于腕背，圆形按键和屏显朝外；掌面无控制器。" }), ["palm"]);
  assert.deepEqual(issues(realPrompt.replace("le contrôleur au poignet affiche 55 et ", "")), []);
  assert.deepEqual(issues("Vue de la paume d’un gant droit ; le second gant, dos vers la caméra, montre le contrôleur au poignet qui affiche 55."), []);
  const twoPalms = "Un gant noir porté, paume face caméra. Le module noir et son écran 55 restent visibles au bord du poignet. Le second gant est posé à droite, paume vers le haut.";
  assert.deepEqual(issues(twoPalms, {}, { controlKind: "package" }), ["palm"]);
  assert.deepEqual(issues(twoPalms.replace("paume vers le haut", "dos vers le haut"), {}, { controlKind: "package" }), []);
  const croppedPalm = "Macro basse du bord de la paume d'un gant noir porté, paume vers l'objectif ; le contrôleur au poignet affiche 55 en arrière-plan ; un seul gant visible, l'autre hors cadre.";
  assert.deepEqual(issues(croppedPalm, {}, { factIds: ["display"] }), ["palm"]);
  assert.deepEqual(issues(croppedPalm, {}, { factIds: ["display"], displayReferences: [2] }), []);
  assert.deepEqual(issues("Photo produit macro : gros plan sur la paume d'un gant noir de chauffage, dos de la main incliné pour laisser voir au bord supérieur le contrôleur unique du poignet avec écran bleu affichant 55 et bouton rond. Les cinq doigts restent couverts par le même gant ; aucun second gant ni second contrôleur."), ["palm"]);
  assert.deepEqual(issues("Vue de la paume d’un gant droit ; l’autre gant reste hors cadre ; le contrôleur au poignet affiche 55."), ["palm"]);
  assert.deepEqual(issues("Vue de la paume d’un gant droit ; panneau indépendant consacré au dos du gant, le contrôleur au poignet affiche 55."), []);
  assert.deepEqual(issues("Vue de la paume d’un gant droit, sans montrer le contrôleur au poignet ni l’écran affichant 55."), []);
  assert.deepEqual(issues("Vue de la paume d’un gant droit. Le contrôleur reste installé au poignet, derrière la paume."), []);
  assert.deepEqual(issues(realPrompt, { selectedRoles: ["", "", "", "", "product-detail"] }), []);
  assert.deepEqual(issues("Un seul gant noir posé paume vers le haut ; le poignet laisse voir le boîtier de commande noir oval avec écran bleu et bouton rond."), ["palm"]);
  const componentFact = { controlFact: "一双黑色手套，左右两只，手背朝上，每只腕部各有一个显示屏和圆形按键，两只均显示55。" };
  const casingOnEdge = "Gros plan latéral d’un seul gant noir retourné paume vers l’objectif ; le boîtier de commande du poignet demeure sur le bord gauche visible avec son bouton rond et l’écran 55.";
  const turnedPalm = "Une seule main gantée, paume tournée vers l’objectif, doigts légèrement fléchis ; l’écran du contrôleur au dos du poignet affiche naturellement 55 sans commentaire de niveau.";
  assert.deepEqual(issues(casingOnEdge, {}, componentFact), ["palm"]);
  assert.deepEqual(issues(turnedPalm, {}, componentFact), ["palm"]);
  assert.deepEqual(issues(turnedPalm.replace("affiche naturellement 55", "reste hors champ"), {}, componentFact), []);
  assert.deepEqual(issues(turnedPalm, {}, { controlFact: componentFact.controlFact.replace("手背朝上，", "") }), []);
  assert.deepEqual(issues("La paume tournée vers le bas repose sur le bord d'une table. Prise de vue en contre-plongée latérale serrée sur la zone texturée sous le talon de la paume ; le boîtier de poignet et le marquage HOT au bord du cadre restent visibles.",
    {}, { factIds: [], referenceSelection: { referenceIndexes: [4] } }), ["palm"]);
  assert.deepEqual(issues(realPrompt, { lockedItems: [{ item_id: "palm" }] }), []);
});

test("batch context compares the shared function frame beyond the opening and the first scene", () => {
  const functionVisual = "A warm halo traces the five fingers of the glove in profile.";
  const item = (itemId, sourceIndex, imageType, creativeBrief, factIds = ["appearance"]) => ({
    itemId, itemKind: "carousel", imageType, prompt: creativeBrief.effect_visual || creativeBrief.action,
    marketingAssignment: { sourceIndex, creativeBrief, factIds },
  });
  const review = createCreationMarketingBatchReview();
  review.accept({
    marketingPlan: {
      storyboardStart: { sourceIndex: 2 },
      suiteStrategy: { coreBuyingReason: "Check the wrist shape", functionalProofs: [{ factIds: ["heat"] }] },
    },
    items: [
      item("catalog", 1, "clean-catalog-main", { action: "Paired gloves on white" }),
      item("opening", 2, "detail-macro", { action: "Inspect the cuff" }),
      item("scene", 3, "lifestyle-scene", { action: "Operate a phone", action_group: "phone-operation", visual_form: "use-scene" }),
      item("proof", 4, "comparison-proof", { action: "Spread gloved fingers", framing: "Side view", effect_visual: functionVisual }, ["heat"]),
    ],
  }, "prior");
  const [prior] = review.recent("current");
  assert.deepEqual(prior.key_images.map(({ action }) => action), ["Inspect the cuff", "Spread gloved fingers"]);
  assert.ok(prior.other_use_actions.includes("Operate a phone"));
});

test("two supporting shots repeating the rail grip and localized heating are compared across plans", () => {
  const plan = (reason, action, scene, effect) => ({
    productInsights: { primaryFunctionFactIds: ["heat"] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason } },
    items: [
      { itemId: "catalog", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro",
        marketingAssignment: { sourceIndex: 2, creativeBrief: { action: reason } } },
      { itemId: "proof", itemKind: "carousel", imageType: "scene-application", prompt: action + " " + effect,
        marketingAssignment: { sourceIndex: 3, factIds: ["heat"], creativeBrief: {
          scene, action, framing: "Plan moyen", visual_form: "use-scene", effect_visual: effect,
        } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("确认资料容量", "Le gant gauche agrippe la rambarde.", "Extérieur froid.", "Une lueur ambrée localisée sur le dos de la main."), "prior");
  const current = (action) => plan("恒温厂商标示", action, "户外金属扶手，第二只手套平放", "Une petite lueur ambrée localisée sur le dos de la main.");
  assert.deepEqual(review.audit(current("右手握住横杆"), "current").map(({ code, itemId }) => [code, itemId]),
    [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(review.audit(current("右手拉合腕侧拉链"), "current"), []);
});

test("rephrasing a flat pair with the same function does not create a new composition", () => {
  const effect = "Un halo ambré couvre les cinq doigts et le dos des deux gants.";
  const plan = (reason, action, framing, fact = "heat") => ({
    productInsights: { primaryFunctionFactIds: [fact] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro",
        marketingAssignment: { sourceIndex: 2, creativeBrief: { action: reason } } },
      { itemId: "proof", itemKind: "carousel", imageType: "comparison-proof", prompt: `${action} ${effect}`,
        marketingAssignment: { sourceIndex: 4, factIds: [fact], creativeBrief: { action, framing, visual_form: "functional-render", effect_visual: effect } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("确认收到左右一双", "两只手套背面朝上并列，外显热区光晕", "近景俯拍，完整覆盖双手套"), "prior");
  const current = (action, framing = "完整双只中景，手背和五指全入画", fact) => plan("需要查看三档温度", action, framing, fact);
  const check = (candidate) => review.audit(candidate, "current").map(({ code, itemId }) => [code, itemId]);
  assert.deepEqual(check(current("双只背面朝上，五指与手背覆盖均匀暖色光晕")), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(check(current("双件并排背面朝镜头，外部暖光轮廓", "双件全貌")), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(check(current("两件手背朝前并排，外部热区覆盖五指与手背", "两件正面满画幅")), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(check(current("双只背面呈V形静置并显示热区光晕")), []);
  assert.deepEqual(check(current("一只戴手套的手提住另一只腕口，双背面可见")), []);
  assert.deepEqual(check(current("双只背面朝上，五指与手背覆盖均匀暖色光晕", "双只中景，完整入画", "other-function")), []);

  const flat = current("双只手套平放并显示可见暖区。");
  flat.items[2].marketingAssignment.authoredPrompt = "Vue de dessus : les deux gants noirs sont posés à plat, dos vers l’objectif. " + effect;
  flat.items[2].prompt = flat.items[2].marketingAssignment.authoredPrompt;
  assert.deepEqual(check(flat), [["batch-duplicate-task", "proof"]]);
  flat.items[2].marketingAssignment.authoredPrompt = "Les deux gants noirs sont posés à plat, dos vers l’objectif, décalés en diagonale. " + effect;
  flat.items[2].prompt = flat.items[2].marketingAssignment.authoredPrompt;
  assert.deepEqual(check(flat), []);

  const cameraAngle = current("paire à plat sous halo externe", "diagonale rapprochée");
  cameraAngle.items[2].marketingAssignment.authoredPrompt = "Sur un établi, la paire est posée à plat, les deux dos visibles. Vue en diagonale rapprochée. " + effect;
  cameraAngle.items[2].prompt = cameraAngle.items[2].marketingAssignment.authoredPrompt;
  assert.deepEqual(check(cameraAngle), [["batch-duplicate-task", "proof"]]);

  const supportedPair = current("完整双只手套展示表面热区光效", "斜俯视近景");
  const proof = supportedPair.items[2];
  const updateAuthored = (opening) => {
    proof.marketingAssignment.authoredPrompt = proof.prompt = opening + " " + effect;
  };
  updateAuthored("Paire de gants noirs complète, dos visible, posée sur un plan gris chaud.");
  assert.deepEqual(check(supportedPair), [["batch-duplicate-task", "proof"]]);
  updateAuthored("Paire complète, posée sur un plan gris, un dos visible et une paume vers le haut.");
  assert.deepEqual(check(supportedPair), []);
  updateAuthored("Paire complète, dos visible, posée sur un plan gris, les deux gants dressés.");
  assert.deepEqual(check(supportedPair), []);
  updateAuthored("Paire complète, dos visible, posée sur un plan gris, les deux gants décalés.");
  assert.deepEqual(check(supportedPair), []);

  const infographic = current("两只手套背面朝上并列，右只五指标注", "俯视并排结构与编号标注");
  const numbered = infographic.items[2];
  numbered.marketingAssignment.creativeBrief.visual_form = "information-layout";
  numbered.marketingAssignment.authoredPrompt = numbered.prompt =
    "Les deux gants sont posés dos vers le haut côte à côte, le droit légèrement incliné. " + effect;
  assert.deepEqual(check(infographic), [["batch-duplicate-task", "proof"]]);

  const angled = current("两只并排斜放，右手套热区发光，左手套完整", "斜俯中近景，右手套前景");
  const angledProof = angled.items[2];
  angledProof.marketingAssignment.authoredPrompt = angledProof.prompt =
    "Une paire de deux gants noirs posés en biais : le gant droit au premier plan à droite, dos vers l’objectif ; le gant gauche complet à gauche, dos visible. " + effect;
  assert.deepEqual(check(angled), [["batch-duplicate-task", "proof"]]);
  angledProof.marketingAssignment.authoredPrompt = angledProof.prompt =
    "Les deux gants sont posés côte à côte, dos vers le haut, mais nettement décalés en profondeur. " + effect;
  assert.deepEqual(check(angled), []);
});

test("single flat function proofs repeat while suspension and wearing stay distinct", () => {
  const effect = "Une lueur ambrée couvre le dos et les cinq doigts du gant noir.";
  const make = (action, framing, authored) => {
    const prompt = authored + " " + effect;
    return {
      productInsights: { primaryFunctionFactIds: ["heat"] },
      items: [
        { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
        { itemId: "proof", itemKind: "carousel", imageType: "comparison-proof", prompt,
          marketingAssignment: { sourceIndex: 4, factIds: ["heat"], authoredPrompt: prompt, creativeBrief: {
            action, framing, visual_form: "functional-render", effect_visual: effect,
          } } },
      ],
    };
  };
  const review = createCreationMarketingBatchReview();
  review.accept(make("完整右手套平放", "完整实物俯视", "Un seul gant droit de la paire est posé à plat, dos vers le haut."), "prior");
  const flat = make("右手套平放", "俯视完整单只", "Un gant droit noir complet, posé à plat, dos vers le haut.");
  const duplicateIds = (candidate, lockedIds, selectedRoles) =>
    review.audit(candidate, "current", lockedIds, undefined, selectedRoles).map(({ itemId }) => itemId);
  assert.deepEqual(duplicateIds(flat), ["proof"]);
  assert.deepEqual(duplicateIds(flat, new Set(["proof"])), []);
  assert.deepEqual(duplicateIds(flat, new Set(), ["", "", "", "effect-comparison"]), []);
  assert.deepEqual(duplicateIds(make("单只右手套悬空，手背朝上", "完整实物近景",
    "Un gant noir unique, suspendu, dos vers la caméra.")), []);
  assert.deepEqual(duplicateIds(make("佩戴右手套屈指，手背向上", "近景",
    "Un gant droit noir porté, dos vers le haut, les doigts à demi pliés.")), []);
  assert.deepEqual(duplicateIds(make("两只并排平放，手背朝上", "俯视完整双只",
    "Deux gants noirs à plat, dos vers le haut.")), []);
});

test("front-facing static pairs repeat common function framing across languages", () => {
  const plan = (action, framing, effect) => ({
    productInsights: { primaryFunctionFactIds: ["heat"] },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "proof", itemKind: "carousel", imageType: "comparison-proof", prompt: `${action} ${effect}`,
        marketingAssignment: { sourceIndex: 4, factIds: ["heat"],
          creativeBrief: { action, framing, visual_form: "functional-render", effect_visual: effect } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("两只手套张开五指背面朝前", "正面全景，暖棕底",
    "Un halo ambré continu couvre les cinq doigts et le dos des deux gants."), "prior");
  const effect = "Sur la paire complète noire, un halo chaud couvre les doigts et le dos.";
  const repeated = plan("Paire complète dos face caméra, cinq doigts écartés.", "Plan produit large, fond noir.", effect);
  assert.deepEqual(review.audit(repeated, "repeat").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(review.audit(repeated, "locked", new Set(["proof"])), []);
  assert.deepEqual(review.audit(repeated, "manual", new Set(), undefined, ["", "", "", "effect-comparison"]), []);
  assert.deepEqual(review.audit(plan("两只手套竖立，手背朝镜头", "近景", effect), "upright")
    .map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(review.audit(plan("两只手套背面朝前，一前一后", "俯视交错摆放", effect), "staggered"), []);
  assert.deepEqual(review.audit(plan("两只手套并排，一只掌心朝前，另一只背面朝前", "紧凑棚拍", effect), "mixed"), []);
  assert.deepEqual(review.audit(plan("两只手套手背朝镜头，一只握住扶手", "户外实拍中景", effect), "grip"), []);
});

test("a stationary worn-and-resting pair repeats across function frames and languages", () => {
  const plan = (reason, action, framing, effect) => ({
    productInsights: { primaryFunctionFactIds: ["heat"] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro",
        marketingAssignment: { sourceIndex: 2, creativeBrief: { action: reason } } },
      { itemId: "proof", itemKind: "carousel", imageType: "comparison-proof", prompt: `${action} ${effect}`,
        marketingAssignment: { sourceIndex: 4, factIds: ["heat"],
          creativeBrief: { action, framing, visual_form: "functional-render", effect_visual: effect } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("选合适的尺码", "一只手戴右手套背面朝前，另一只平放旁边。", "俯拍手部",
    "Un halo orange sur le dos du gant."), "prior");
  const effect = "Un gant noir porté, dos vers l’objectif, une lueur ambrée sur les doigts ; l’autre gant repose flou à l’arrière-plan.";
  const repeated = plan("手套能否露指出入", "五指微曲下垂，暖光沿手背与五指均匀示意。", "低角度中近景", effect);
  assert.deepEqual(review.audit(repeated, "repeat").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(review.audit(repeated, "locked", new Set(["proof"])), []);
  const behind = plan("查看腕口拉链", "右手佩戴并手背朝上五指张开，左手套放在后方。", "侧面近景",
    "Une lueur ambrée chaude couvre visiblement les cinq doigts et le dos de la main du gant noir droit porté, sans montrer de composant interne.");
  assert.deepEqual(review.audit(behind, "behind").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "proof"]]);
  const useScene = plan("看清当前读数", "右手佩戴、手背朝上、手指微张；左手套完整平放右侧。", "室内中景",
    "Une lueur ambrée chaude couvre visiblement les cinq doigts et le dos de la main du gant noir porté, sans montrer de composant interne.");
  useScene.items[2].imageType = "human-handheld";
  useScene.items[2].marketingAssignment.creativeBrief.visual_form = "use-scene";
  assert.deepEqual(review.audit(useScene, "use-scene").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "proof"]]);
  const different = plan("看看握把时的热感", "一只佩戴的手套握住扶手，另一只平放。", "低角度中近景",
    "Les doigts agrippent une barre froide et le dos diffuse une lueur.");
  assert.deepEqual(review.audit(different, "different"), []);

  review.accept(plan("确认可加热的部位", "deux mains ouvertes, dos vers l’objectif", "mains cadrées à mi-corps",
    "Une lueur ambrée suit le dos et les cinq doigts des deux gants noirs."), "both-worn");
  const openHands = plan("看清掌面纹理", "双手抬起，五指张开，手背朝镜头", "正面中近景，两只完整可见",
    "Un halo ambré continu couvre le dos de chaque main et les cinq doigts des deux gants noirs portés.");
  openHands.items[2].marketingAssignment.creativeBrief.visual_form = "use-scene";
  assert.deepEqual(review.audit(openHands, "both-open").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "proof"]]);
  assert.deepEqual(review.audit(openHands, "manual", new Set(), { sourceIndex: 2 }, ["", "", "", "human-handheld"]), []);
  assert.deepEqual(review.audit(openHands, "locked-both-open", new Set(["proof"])), []);
});

test("verifying one control per side repeats the same purchase decision across layouts", () => {
  const makePlan = (reason, action, framing) => ({
    productInsights: { confirmedFacts: [{ id: "pair", kind: "appearance", text: "两只手背各有一个控制模块" }] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: ["pair"] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "selling-point-stack",
        marketingAssignment: { sourceIndex: 2, factIds: ["pair"], creativeBrief: { action, framing, visual_form: "information-layout" } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(makePlan("下单前确认是否为一双且左右手背各有控制模块；图4可见一双与两个模块。", "前后错位", "平视完整双只"), "prior");
  const repeated = makePlan("想确认左右手是否各有一个控制模块；图4两只手背各见一个模块与按钮。", "两只手套交叉", "俯拍编号标注");
  assert.deepEqual(review.audit(repeated, "repeat").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-reason", "opening"]]);
  const distinct = makePlan("想确认腕背模块的按键位置，佩戴时快速找到圆形按钮。", "单手佩戴", "腕口微距");
  assert.deepEqual(review.audit(distinct, "different"), []);
  assert.deepEqual(review.audit(repeated, "locked", new Set(["opening"])), []);
});

test("a shared setting comparison can repeat a decision with a different type of opening", () => {
  const facts = [{ id: "levels", kind: "function", text: "有 45°C、50°C、55°C 三档供选择" },
    { id: "thermostat", kind: "function", text: "资料标示锁温功能" }];
  const plan = (reason, label, atOpening) => {
    const factIds = facts.map(({ id }) => id);
    const item = (itemId, sourceIndex, imageType, evidence) => ({
      itemId, itemKind: "carousel", imageType,
      marketingAssignment: { sourceIndex, factIds, creativeBrief: { action: reason, evidence_focus: evidence, visual_form: "information-layout" } },
    });
    return {
      productInsights: { confirmedFacts: facts },
      marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds } },
      items: [
        { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
        item("opening", 2, "detail-macro", atOpening ? label : "按钮和温控说明"),
        item("follow-up", 4, "spec-table", atOpening ? "" : label),
      ],
    };
  };
  const review = createCreationMarketingBatchReview();
  review.accept(plan("选择适合的温档", "同一模块分别显示45、50、55", true), "prior");
  const repeated = plan("确认产品标示的锁温功能", "45/50/55三档、锁温字样、模块", false);
  assert.ok(review.audit(repeated, "current").some(({ code, itemId }) => code === "batch-duplicate-reason" && itemId === "opening"));
  const independent = plan("确认产品标示的锁温功能", "控制器与55°C的锁温说明", false);
  assert.ok(!review.audit(independent, "different").some(({ code }) => code === "batch-duplicate-reason"));
  assert.ok(!review.audit(repeated, "locked", new Set(["follow-up"])).some(({ code }) => code === "batch-duplicate-reason"));
});

test("unrelated setting comparisons in opening and follow-up canvas copy go to repair", () => {
  const storyboardStart = {
    sourceIndex: 2, buyingReason: "确认标示容量", factIds: ["capacity"],
    signatureVisual: "Paire de gants disposée en diagonale sur un fond gris.",
  };
  const makePlan = (label, prompt = `${storyboardStart.signatureVisual} Écran affichant 55. Afficher « ${label} ».`) => ({
    productInsights: { primaryFunctionFactIds: ["heat"], confirmedFacts: [
      { id: "heat", kind: "function", text: "五指及手背可加热" },
      { id: "capacity", kind: "spec", text: "标示容量 3000 mAh" },
      { id: "levels", kind: "function", text: "有 45°C、50°C、55°C 三档供选择" },
    ] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: storyboardStart.buyingReason, primaryFactIds: ["capacity"], functionalProofs: [] } },
    items: [{
      itemId: "opening", itemKind: "carousel", role: "usage-suggestion", imageType: "use-guide",
      prompt, marketingAssignment: { sourceIndex: 2, factIds: ["capacity"], authoredPrompt: prompt,
        creativeBrief: { visual_form: "product-photograph" } },
    }],
  });
  const issues = (value, options = {}) => auditCreationMarketingQuality(value, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "off-storyboard-evidence").map(({ itemId, factIds }) => [itemId, factIds]);
  const unrelated = makePlan("Capacité 3000 mAh, trois niveaux 45/50/55 °C");
  assert.deepEqual(issues(unrelated), [["opening", ["levels"]]]);
  assert.deepEqual(issues(unrelated, { selectedRoles: ["", "usage-suggestion"] }), []);
  assert.deepEqual(issues(makePlan("Capacité 3000 mAh")), []);

  const repeated = makePlan("Capacité 3000 mAh");
  const followUp = (itemId, sourceIndex, imageType, prompt) => ({
    ...repeated.items[0], itemId, imageType, prompt,
    marketingAssignment: { sourceIndex, factIds: ["capacity"], authoredPrompt: prompt, creativeBrief: {} },
  });
  repeated.items.push(
    followUp("spec", 3, "spec-table", "Cartouche « Capacité indiquée : 3000mAh »."),
    followUp("function", 4, "comparison-proof", 'Afficher "3 000 mAh" à côté du gant.'),
    followUp("real-readout", 5, "multi-angle", "Écran affichant « 55 » sur le module."),
    followUp("summary", 6, "selling-point-stack", "Trois blocs courts : « Cinq doigts + dos », « 45 / 50 / 55 °C », « Pouce et index dégagés »."),
  );
  repeated.items[4].marketingAssignment.factIds.push("levels");
  assert.deepEqual(issues(repeated), [["summary", ["levels"]]]);
  assert.deepEqual(issues(repeated, { lockedItems: [{ item_id: "summary" }] }), []);
  assert.deepEqual(issues(repeated, { selectedRoles: ["", "", "", "", "", "usage-suggestion"] }), []);

  const heatOpening = {
    ...storyboardStart, buyingReason: "确认五指和手背是否都能发热", factIds: ["heat", "levels"],
    signatureVisual: "Gants portés, écran 55 visible, halo autour des doigts.",
  };
  const mixedFact = makePlan("Capacité 3000 mAh");
  const heatFollowUp = followUp("heat-effect", 4, "comparison-proof",
    "Les deux contrôleurs affichent 55 ; place à droite les repères 45°C, 50°C, 55°C.");
  heatFollowUp.marketingAssignment.factIds = ["heat", "levels"];
  mixedFact.items = [{ ...mixedFact.items[0], prompt: heatOpening.signatureVisual,
    marketingAssignment: { ...mixedFact.items[0].marketingAssignment, authoredPrompt: heatOpening.signatureVisual, factIds: ["heat", "levels"] } }, heatFollowUp];
  mixedFact.marketingPlan.suiteStrategy.coreBuyingReason = heatOpening.buyingReason;
  mixedFact.marketingPlan.suiteStrategy.primaryFactIds = heatOpening.factIds;
  assert.deepEqual(issues(mixedFact, { storyboardStart: heatOpening }), [["heat-effect", ["levels"]]]);
  heatFollowUp.prompt = "Le contrôleur affiche 55. Étiquettes « 45 °C », « 50 °C » et « 55 °C ».";
  heatFollowUp.marketingAssignment.authoredPrompt = heatFollowUp.prompt;
  assert.deepEqual(issues(mixedFact, { storyboardStart: heatOpening }), [["heat-effect", ["levels"]]]);
  heatFollowUp.prompt = "Les deux contrôleurs affichent 55. Ne pas afficher les repères 45°C, 50°C, 55°C.";
  heatFollowUp.marketingAssignment.authoredPrompt = heatFollowUp.prompt;
  assert.deepEqual(issues(mixedFact, { storyboardStart: heatOpening }), []);

  const readoutOpening = { ...storyboardStart, buyingReason: "戴着手套要快速看清当前温度档位，确认腕背屏幕是否可读", factIds: ["levels"] };
  const readoutPlan = makePlan("Écran lisible au poignet");
  readoutPlan.marketingPlan.suiteStrategy.coreBuyingReason = readoutOpening.buyingReason;
  readoutPlan.marketingPlan.suiteStrategy.primaryFactIds = ["levels"];
  readoutPlan.items[0].marketingAssignment.factIds = ["levels"];
  const settingsTable = followUp("readout-table", 6, "spec-table",
    "Libellés « 45 °C », « 50 °C », « 55 °C » sous les écrans.");
  settingsTable.marketingAssignment.factIds = ["levels"];
  readoutPlan.items.push(settingsTable);
  assert.deepEqual(issues(readoutPlan, { storyboardStart: readoutOpening }), [["readout-table", ["levels"]]]);
  settingsTable.prompt = settingsTable.marketingAssignment.authoredPrompt = "L’écran affiche 55.";
  assert.deepEqual(issues(readoutPlan, { storyboardStart: readoutOpening }), []);
  const label = followUp("readout-label", 5, "use-guide", "Texte « Niveau 55 °C visible ».");
  readoutPlan.items.splice(1, 0, label);
  const repeatedReadouts = () => auditCreationMarketingQuality(readoutPlan, { storyboardStart: readoutOpening }).issues
    .filter(({ code }) => code === "duplicate-storyboard-copy").map(({ itemId }) => itemId);
  assert.deepEqual(repeatedReadouts(), []);
  settingsTable.prompt = settingsTable.marketingAssignment.authoredPrompt = "Texte « Écran actuel : 55 °C ».";
  assert.deepEqual(repeatedReadouts(), ["readout-table"]);

  const repeatedCapacity = (options = {}) => auditCreationMarketingQuality(repeated, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "duplicate-capacity-copy").map(({ itemId }) => itemId);
  assert.deepEqual(repeatedCapacity(), ["spec", "function"]);
  assert.deepEqual(repeatedCapacity({ lockedItems: [{ item_id: "spec" }], selectedRoles: ["", "", "", "effect-comparison"] }), []);

  const levelsOpening = { ...storyboardStart, buyingReason: "比较三个温度档位", factIds: ["levels"] };
  const levels = makePlan("3 niveaux : 45 °C, 50 °C et 55 °C");
  levels.marketingPlan.suiteStrategy.coreBuyingReason = levelsOpening.buyingReason;
  levels.marketingPlan.suiteStrategy.primaryFactIds = ["levels"];
  levels.items[0].marketingAssignment.factIds = ["levels"];
  levels.items.push(
    followUp("levels-table", 3, "selling-point-stack", "Afficher « 45 °C, 50 °C et 55 °C » à droite."),
    followUp("readout", 4, "multi-angle", "L'écran affiche 55. Ne pas afficher « 45 °C, 50 °C et 55 °C »."),
  );
  const repeatedLevels = (options = {}) => auditCreationMarketingQuality(levels, { storyboardStart: levelsOpening, ...options }).issues
    .filter(({ code }) => code === "duplicate-setting-copy").map(({ itemId, factIds }) => [itemId, factIds]);
  assert.deepEqual(repeatedLevels(), [["levels-table", ["levels"]]]);
  assert.deepEqual(repeatedLevels({ lockedItems: [{ item_id: "levels-table" }] }), []);
  assert.deepEqual(repeatedLevels({ selectedRoles: ["", "", "benefit"] }), []);

  levels.productInsights.confirmedFacts.find(({ id }) => id === "levels").text = "提供3个温度选择：45°C、50°C、55°C。";
  assert.deepEqual(repeatedLevels(), [["levels-table", ["levels"]]]);

  const temperatureTable = levels.items[1];
  temperatureTable.marketingAssignment.authoredPrompt = temperatureTable.prompt =
    "Trois étiquettes : 45, 50 ou 55 °C à côté du bouton. L'écran affiche 55.";
  assert.deepEqual(repeatedLevels(), [["levels-table", ["levels"]]]);

  levels.productInsights.confirmedFacts.find(({ id }) => id === "levels").text = "Trois sélections de température sont indiquées : 45°C, 50°C et 55°C.";
  levels.items[0].marketingAssignment.authoredPrompt = levels.items[0].prompt =
    "Macro sur le contrôleur d'un gant, écran affichant 55; à droite, trois pastilles '45°C', '50°C', '55°C'.";
  temperatureTable.marketingAssignment.authoredPrompt = temperatureTable.prompt =
    "Aligner les cartes « 45°C », « 50°C », « 55°C » ; l'écran affiche 55.";
  assert.deepEqual(repeatedLevels(), [["levels-table", ["levels"]]]);

  temperatureTable.marketingAssignment.authoredPrompt = temperatureTable.prompt =
    "Les écrans affichent 55; trois lignes : « Niveau 1 — 45 °C », « Niveau 2 — 50 °C », « Niveau 3 — 55 °C ».";
  assert.deepEqual(repeatedLevels(), [["levels-table", ["levels"]]]);
  temperatureTable.marketingAssignment.authoredPrompt = temperatureTable.prompt =
    "Trois lignes : « Niveau 1 — 45 °C », « Niveau 2 — 50 °C »; l’écran fixe affiche « 55 ».";
  assert.deepEqual(repeatedLevels(), []);

  levels.productInsights.confirmedFacts.find(({ id }) => id === "levels").text =
    "信息图列出3 temperature selections：45°C、50°C、55°C，控制器近景显示55。";
  temperatureTable.marketingAssignment.authoredPrompt = temperatureTable.prompt =
    "Autour du cadran, écrire 'Réglage 1 : 45 °C', 'Réglage 2 : 50 °C' et 'Réglage 3 : 55 °C'. L'écran bleu affiche 55.";
  assert.deepEqual(repeatedLevels(), [["levels-table", ["levels"]]]);
  levels.items[0].marketingAssignment.authoredPrompt = levels.items[0].prompt =
    "Un doigt ganté touche le bouton rond. L'écran affiche 55. Aucun texte ajouté.";
  levels.items.push(followUp("levels-repeat", 6, "spec-table", "Ajouter « 45 °C · 50 °C · 55 °C » sous le titre."));
  assert.deepEqual(repeatedLevels(), [["levels-repeat", ["levels"]]]);
  assert.deepEqual(repeatedLevels({ lockedItems: [{ item_id: "levels-repeat" }] }), [["levels-table", ["levels"]]]);

  const scope = makePlan("3000 mAh");
  scope.targetLanguage = "fr";
  scope.productInsights.confirmedFacts.find(({ id }) => id === "capacity").text =
    "图2标注3000mAh；未注明按件或按套，未给续航或充电时间。";
  const scopeIssues = (options = {}) => auditCreationMarketingQuality(scope, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "unspecified-capacity-scope").map(({ itemId, factIds }) => [itemId, factIds]);
  const scopeItem = scope.items[0];
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    `${storyboardStart.signatureVisual} Texte plat « Capacité nominale : 3000 mAh ». La valeur n’est liée ni au gant ni à la paire.`;
  assert.deepEqual(scopeIssues(), [["opening", ["capacity"]]]);
  assert.deepEqual(scopeIssues({ selectedRoles: ["", "usage-suggestion"] }), []);
  assert.deepEqual(scopeIssues({ lockedItems: [{ item_id: "opening" }] }), []);
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    `${storyboardStart.signatureVisual} Texte plat « 3000 mAh — par gant ou par paire : non précisé ».`;
  assert.deepEqual(scopeIssues(), []);
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    `${storyboardStart.signatureVisual} Texte plat «3000 mAh — capacité indiquée sans préciser si par pièce ou par paire.»`;
  assert.deepEqual(scopeIssues(), []);
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    `${storyboardStart.signatureVisual} Texte plat « Capacité de la batterie : 3000 mAh, la source ne précise pas si cette valeur s'applique à la paire ou à un seul gant. »`;
  assert.deepEqual(scopeIssues(), []);
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    `${storyboardStart.signatureVisual} Texte plat « 3000mAh ; le conditionnement (un gant, une paire ou le lot) n'est pas précisé. »`;
  assert.deepEqual(scopeIssues(), []);
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    `${storyboardStart.signatureVisual} Texte plat « Capacité de la batterie : 3000 mAh par gant. »`;
  assert.deepEqual(scopeIssues(), [["opening", ["capacity"]]]);

  scope.productInsights.confirmedFacts.push({ id: "wrist-display", kind: "appearance", source: "reference", text: "手背靠腕部的控制器带数字屏和圆形按钮。" });
  scopeItem.imageType = "spec-table";
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    "Profil d'un seul gant noir posé sur fond gris. Le contrôleur latéral affiche 55. Texte plat « 3000 mAh par gant ou par paire : non précisé ».";
  const profileIssues = (options = {}) => auditCreationMarketingQuality(scope, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "off-storyboard-evidence").map(({ itemId }) => itemId);
  assert.deepEqual(profileIssues(), ["opening"]);
  assert.deepEqual(profileIssues({ selectedRoles: ["", "size-capacity-fit"] }), []);
  assert.deepEqual(profileIssues({ lockedItems: [{ item_id: "opening" }] }), []);
  scopeItem.imageType = "detail-macro";
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    "Le contrôleur tourné vers l’objectif, une main soutient le gant. Les cinq doigts couverts restent visibles. Texte plat « 3000 mAh par gant ou par paire : non précisé ».";
  assert.deepEqual(profileIssues(), ["opening"]);
  scopeItem.marketingAssignment.authoredPrompt = scopeItem.prompt =
    "Manchette seule, posée en diagonale sur une étagère. Texte plat « 3000 mAh par gant ou par paire : non précisé ».";
  assert.deepEqual(profileIssues(), []);

  scope.items.push(followUp("scope-table", 3, "spec-table",
    "Un gant sur fond ivoire, écran affichant 55 ; indiquer 'Répartition de capacité' et 'non précisée : par gant ou par paire'."));
  scope.items.push(followUp("scope-incidental", 4, "multi-angle",
    "Prendre un gant, écran affichant 55, sans afficher « Répartition de capacité non précisée : par gant ou par paire »."));
  assert.deepEqual(auditCreationMarketingQuality(scope, { storyboardStart }).issues
    .filter(({ code }) => code === "duplicate-capacity-copy").map(({ itemId }) => itemId), ["scope-table"]);
});

test("a completed size comparison is repaired when an automatic follow-up repeats its full measurements", () => {
  const storyboardStart = {
    sourceIndex: 2, buyingReason: "对照标准款和加大款选择尺码", factIds: ["standard", "large"],
    signatureVisual: "Deux paires posées à plat.",
  };
  const item = (itemId, sourceIndex, imageType, prompt, factIds = storyboardStart.factIds) => ({
    itemId, itemKind: "carousel", imageType, textPolicy: "structured", prompt,
    marketingAssignment: { sourceIndex, factIds, authoredPrompt: prompt },
  });
  const plan = {
    productInsights: { confirmedFacts: [
      { id: "standard", kind: "spec", text: "标准款手套长22 cm（8.66 in），宽11 cm（4.33 in）。" },
      { id: "large", kind: "spec", text: "加大款手套长24 cm（9.45 in），宽12 cm（4.72 in）。" },
    ] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: storyboardStart.buyingReason, primaryFactIds: storyboardStart.factIds, functionalProofs: [] } },
    items: [
      item("opening", 2, "dimension-fit", `${storyboardStart.signatureVisual} Annotations : 22 cm/11 cm et 24 cm/12 cm.`),
      item("table", 3, "spec-table", "Standard 22 cm (8.66 in) × 11 cm (4.33 in) et Plus grand 24 cm × 12 cm."),
      item("scale-in-use", 4, "dimension-fit", "Une main nue à côté de la paire. Ne pas afficher 22 cm, 11 cm, 24 cm ou 12 cm."),
      item("partial", 5, "spec-table", "Longueurs seulement : 22 cm et 24 cm."),
    ],
  };
  const repeated = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "duplicate-dimension-copy").map(({ itemId, factIds }) => [itemId, factIds]);
  assert.deepEqual(repeated(), [["table", ["standard", "large"]]]);
  assert.deepEqual(repeated({ lockedItems: [{ item_id: "table" }] }), []);
  assert.deepEqual(repeated({ selectedRoles: ["", "", "spec-table"] }), []);

  plan.items[0].marketingAssignment.authoredPrompt = plan.items[0].prompt =
    "Texte plan 'Standard 22 × 11 cm (8.66 × 4.33 in)' à gauche et 'Grande taille 24 × 12 cm (9.45 × 4.72 in)' à droite.";
  assert.deepEqual(repeated(), [["table", ["standard", "large"]]]);
  plan.items[0].marketingAssignment.authoredPrompt = plan.items[0].prompt =
    `${storyboardStart.signatureVisual} Un mètre ruban indique où mesurer la paume. Aucun texte ajouté.`;
  plan.items.push(item("table-repeat", 6, "spec-table", "Deux colonnes « 22 cm × 11 cm » et « 24 cm × 12 cm » sur fond clair."));
  assert.deepEqual(repeated(), [["table-repeat", ["standard", "large"]]]);
  assert.deepEqual(repeated({ lockedItems: [{ item_id: "table-repeat" }] }), [["table", ["standard", "large"]]]);
});

test("default appearance and common heating do not split one phone operation into two purchasing decisions", () => {
  const plan = (reason, action, scene, factIds) => ({
    productInsights: { primaryFunctionFactIds: ["heat"], confirmedFacts: [
      { id: "touch", kind: "function", text: "露出食指可以操作手机" },
      { id: "closed", kind: "appearance", text: "默认五指闭合" },
      { id: "heat", kind: "function", text: "五指及手背可加热" },
      { id: "levels", kind: "function", text: "三档温度可选" },
    ] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", role: "human-handheld", imageType: "lifestyle-scene",
        prompt: `${action} ${scene}`, marketingAssignment: { sourceIndex: 2, factIds,
          creativeBrief: { action, scene, visual_form: "use-scene" } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("戴手套时能否露出食指操作手机", "拇指和食指露出触屏，其余三指保持闭合", "浅木办公桌，佩戴持手机", ["touch"]), "prior");
  const contrast = (facts) => plan("确认两种状态来自同款商品", "左手套闭合，右手套露拇指食指持手机", "浅色影棚", facts);
  const repeatedReason = (issues) => issues.some(({ code }) => code === "batch-duplicate-reason");
  assert.ok(repeatedReason(review.audit(contrast(["touch", "closed"]), "similar")));
  const outdoors = plan("买家需要冬天户外手冷时仍能接电话或看手机", "食指从指端露出点按屏幕，五指和手背示意发热", "雪地中拿手机", ["heat", "touch"]);
  assert.ok(repeatedReason(review.audit(outdoors, "outdoors")));
  const commute = (reason) => plan(reason, "personne marche, deux mains gantées contre la poitrine", "rue hivernale", ["heat", "touch"]);
  assert.ok(repeatedReason(review.audit(commute("冬季通勤要暖手并露指触屏，确认一副手套能否兼顾"), "commute")));
  assert.ok(!repeatedReason(review.audit(commute("冬季通勤时确认手指的覆盖状态"), "covered")));
  const screenContact = plan("想确认默认是否全指包覆、何时露指", "À gauche gant fermé ; à droite pouce et index nus sur l’écran", "Table en bois", ["touch", "closed"]);
  screenContact.items[1].imageType = "comparison-proof";
  screenContact.items[1].marketingAssignment.creativeBrief.visual_form = "functional-render";
  screenContact.items[1].prompt += " ; la main droite tient un smartphone.";
  assert.ok(repeatedReason(review.audit(screenContact, "screen-contact")));
  screenContact.items[1].marketingAssignment.creativeBrief.action = "À gauche gant fermé ; à droite pouce et index nus, sans contact avec l’écran";
  assert.ok(!repeatedReason(review.audit(screenContact, "cover-only")));
  assert.ok(!repeatedReason(review.audit(outdoors, "locked", new Set(["opening"]))));
  assert.ok(!repeatedReason(review.audit(contrast(["touch", "heat", "levels"]), "other")));
  assert.ok(!repeatedReason(review.audit(contrast(["touch", "closed"]), "manual", new Set(), { sourceIndex: 2 }, ["", "human-handheld"])));
});

test("close button interactions repeat the opening across macro and use-scene briefs", () => {
  const plan = (reason, fact, action, framing, visualForm) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact, "button"] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: visualForm === "use-scene" ? "creator-demo" : "detail-macro",
        prompt: action, marketingAssignment: { sourceIndex: 2, factIds: [fact, "button"],
          creativeBrief: { action, framing, visual_form: visualForm } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("比较三档温度", "levels", "右手套食指按圆钮，屏显55。", "紧框右手背模块，左手虚化。", "macro-evidence"), "prior");
  const pressing = plan("确认对侧腕部按键触达", "pair", "右手套横跨按压左腕模块圆钮。", "紧框双手腕、手指和按钮。", "macro-evidence");
  const reading = plan("弱光下读清屏幕", "marking", "一只手套抬起，另一只手套的食指接近圆钮。", "竖构图紧框手背模块与按钮", "use-scene");
  const repeated = (candidate, lockedIds, roles) => review.audit(candidate, "current", lockedIds, undefined, roles)
    .map(({ code, itemId }) => [code, itemId]);
  assert.deepEqual(repeated(pressing), [["batch-duplicate-task", "opening"]]);
  assert.deepEqual(repeated(reading), [["batch-duplicate-task", "opening"]]);
  assert.deepEqual(repeated(reading, new Set(["opening"])), []);
  assert.deepEqual(repeated(reading, new Set(), ["", "creator-demo"]), []);
  reading.items[1].marketingAssignment.creativeBrief.framing = "夜间停车场远景，人物和双手完整入镜";
  assert.deepEqual(repeated(reading), []);
});

test("static single-glove back openings repeat across photographs and broadly framed macros", () => {
  const plan = (reason, fact, action, framing, visualForm, prompt) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro", prompt,
        marketingAssignment: { sourceIndex: 2, factIds: [fact], authoredPrompt: prompt,
          creativeBrief: { action, framing, visual_form: visualForm } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("担心手套过厚影响灵活性", "lining", "单只手套平放，手背略皱，旁边平面文字 doublure fine",
    "完整单只与旁白文字", "product-photograph", "Un gant noir unique posé à plat, dos légèrement froissé; texte plat « doublure fine » à côté."), "lining");
  const marking = plan("核对黑色HOT印字和数显款式", "marking", "单只手套三/四分之三背面，腕口拉链闭合",
    "裁切至手腕的近景，HOT与55屏同框", "macro-evidence",
    "Vue trois-quarts d'un seul gant noir, dos visible : marquage vertical HOT près de l'index et contrôleur avec écran 55; cadrage serré sur le dos; fond gris froid.");
  const issues = (candidate, lockedIds, roles) => review.audit(candidate, "marking", lockedIds, undefined, roles)
    .map(({ code, itemId }) => [code, itemId]);
  assert.deepEqual(issues(marking), [["batch-duplicate-task", "opening"]]);
  assert.deepEqual(issues(marking, new Set(["opening"])), []);
  assert.deepEqual(issues(marking, new Set(), ["", "detail-macro"]), []);

  const cuff = plan("确认腕口拉链位置", "cuff", "单只手套平放，手背朝上", "腕口满裁微距", "macro-evidence",
    "Gros plan sur la tirette et la couture latérale du poignet; les doigts restent hors champ.");
  assert.deepEqual(issues(cuff), []);
  const diagonal = plan("核对标称容量", "capacity", "一双中的单只斜放手背朝外", "单只完整，文字留白在背景", "product-photograph",
    "Un gant noir posé en diagonale sur fond graphite, dos visible; texte plat « 3000 mAh ».");
  assert.deepEqual(issues(diagonal), []);

  const temperature = plan("有哪些温档", "settings", "单只佩戴，手背朝上，控制器可见", "竖构图，手部中近景", "use-scene",
    "Un seul gant noir est porté, dos vers le haut, doigts écartés, pouce et index nus et contrôleur au poignet visibles.");
  const flexibility = plan("薄内衬与弯指", "lining", "一只佩戴手套五指缓慢屈伸", "手部中近景，左上留注记", "use-scene",
    "Main gantée, dos vers le haut, les cinq doigts se plient puis s’ouvrent; un seul gant porté, pouce et index dégagés, contrôleur au dos du poignet.");
  temperature.items[1].marketingAssignment.creativeBrief.scene = "浅色棚拍背景";
  flexibility.items[1].marketingAssignment.creativeBrief.scene = "浅色柔光棚拍";
  const studio = createCreationMarketingBatchReview();
  studio.accept(temperature, "settings");
  assert.deepEqual(studio.audit(flexibility, "flexibility").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-task", "opening"]]);
  flexibility.items[1].marketingAssignment.creativeBrief.framing = "手部侧面近景，固定半握";
  assert.deepEqual(studio.audit(flexibility, "flexibility"), []);

  const heatAndCapacity = createCreationMarketingBatchReview();
  const heat = plan("核对资料标称发热区域", "heat", "gant droit seul, dos vers le haut, cinq doigts écartés",
    "serré du poignet aux doigts", "functional-render",
    "Plan serré sur un gant droit noir, dos vers le haut, cinq doigts écartés. Une zone translucide chaude couvre les cinq doigts et le dos de la main. Le gant droit complet est seul dans le cadre.");
  const capacity = plan("核对容量的适用口径", "capacity", "单只右手套背面朝上",
    "腕到指根平铺特写", "information-layout",
    "Plan à plat, fond gris clair : un gant droit noir, dos vers le haut. Texte en réserve : « 3000 mAh ». Conserver ce seul plan à plat et ce seul gant.");
  heatAndCapacity.accept(heat, "heat");
  assert.deepEqual(heatAndCapacity.audit(capacity, "capacity").map(({ code }) => code), ["batch-duplicate-task"]);
  const detail = capacity.items[1].marketingAssignment;
  detail.creativeBrief.framing = "腕口满裁微距";
  detail.authoredPrompt = capacity.items[1].prompt =
    "Gros plan sur le poignet d'un seul gant, dos vers le haut. Les doigts restent hors champ. Texte « 3000 mAh ».";
  assert.deepEqual(heatAndCapacity.audit(capacity, "capacity").map(({ code }) => code), []);

  const levels = plan("核对档位", "levels", "单只手套佩戴，控制器朝向镜头",
    "控制器近景，手背与五指可见，右侧留白放平面表格", "product-photograph",
    "Plan rapproché d'un seul gant noir porté, le dos de la main et les cinq doigts visibles, contrôleur au poignet tourné vers l'objectif.");
  const coverage = plan("核对发热区域", "heat", "单只佩戴并抬起手背",
    "手背与五指充满画面，控制器同框", "functional-render",
    "Vue dorsale d'un gant unique porté, main levée, les cinq doigts et le dos de la main occupent le cadre.");
  const wornPortraits = createCreationMarketingBatchReview();
  wornPortraits.accept(levels, "levels");
  assert.deepEqual(wornPortraits.audit(coverage, "coverage").map(({ code }) => code), ["batch-duplicate-task"]);
  coverage.items[1].marketingAssignment.creativeBrief.action = "单只佩戴，斜向握住门把，手背与门把紧靠";
  assert.deepEqual(wornPortraits.audit(coverage, "coverage").map(({ code }) => code), []);
});

test("a raised single wrist portrait repeats across chip and warmth claims", () => {
  const plan = (reason, fact, action, framing, visualForm, prompt) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "usage-suggestion", prompt,
        marketingAssignment: { sourceIndex: 2, factIds: [fact], authoredPrompt: prompt,
          creativeBrief: { visual_form: visualForm, action, framing } } },
    ],
  });
  const chip = plan("核对厂商资料的内置温控芯片", "chip", "戴手套的手抬起，手腕转向镜头，拇指离开按钮",
    "中近景，单手入镜，右侧留白放附注", "information-layout",
    "Main gantée levée vers l’objectif, poignet pivoté pour présenter le boîtier ovale. Un seul gant est porté, le second reste hors champ ; les cinq doigts sont couverts.");
  const warmth = plan("锁温资料与外套袖口覆盖", "warmth", "单只戴手套抬腕，拉链闭合，袖口覆盖",
    "紧凑前臂与手背", "use-scene",
    "Avant-bras levé, gant noir au poignet fermé, manche ajustée au-dessus ; dos de la main vers l’objectif. Un seul gant visible, la main est légèrement refermée et les cinq doigts restent couverts.");
  const review = createCreationMarketingBatchReview();
  review.accept(chip, "chip");
  assert.deepEqual(review.audit(warmth, "warmth").map(({ code }) => code), ["batch-duplicate-task"]);
  warmth.items[1].marketingAssignment.creativeBrief.action = "侧拍戴手套的手握住外套袖口向上拉";
  assert.deepEqual(review.audit(warmth, "warmth"), []);
});

test("a worn glove with its resting counterpart repeats across different buying reasons", () => {
  const plan = (reason, fact, action, framing, prompt) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "usage-suggestion", prompt,
        marketingAssignment: { sourceIndex: 2, factIds: [fact], authoredPrompt: prompt,
          creativeBrief: { visual_form: "use-scene", action, framing } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("核对左右手与各自控制器归属", "pair", "左手佩戴，右手平放", "斜向中近景",
    "Un gant porté à la main gauche au premier plan, l'autre posé à plat sur une table en arrière-plan."), "pair");
  const thermostat = plan("了解厂商标称的恒温体验", "thermostat", "左手戴手套扶栏杆，右手套放长椅", "宽景，有平面附注",
    "Le gant gauche est porté sur une rampe. Le gant droit est posé sur le banc.");
  const issues = (candidate, lockedIds, roles) => review.audit(candidate, "thermostat", lockedIds, undefined, roles)
    .map(({ code, itemId }) => [code, itemId]);
  assert.deepEqual(issues(thermostat), [["batch-duplicate-task", "opening"]]);
  assert.deepEqual(issues(thermostat, new Set(["opening"])), []);
  assert.deepEqual(issues(thermostat, new Set(), ["", "creator-demo"]), []);

  const single = plan("了解厂商标称的恒温体验", "thermostat", "左手戴手套扶栏杆", "宽景，有平面附注",
    "Le gant gauche porté repose sur une rampe. Le gant droit est posé hors cadre.");
  assert.deepEqual(issues(single), []);
});

test("a named macro still repeats a whole glove when the shot shows fingers and wrist", () => {
  const review = createCreationMarketingBatchReview();
  const makePlan = (reason, fact, visualForm, action, framing, prompt) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro", prompt,
        marketingAssignment: { sourceIndex: 2, factIds: [fact], authoredPrompt: prompt,
          creativeBrief: { visual_form: visualForm, action, framing } } },
    ],
  });
  const heat = makePlan("核对资料标称发热区域", "heat", "functional-render", "单只左手套平铺，五指张开。", "单只顶视，控制器可见。",
    "Gant gauche seul posé dos vers le haut sur un tissu anthracite, cinq doigts écartés. Contrôleur au poignet affichant 55.");
  const capacity = makePlan("核对容量的适用口径", "capacity", "information-layout", "左手套背面朝上静置，右侧留白放文字。", "单只中景，右侧实物、左侧文字留白。",
    "Gant gauche seul, dos vers le haut, posé à droite ; cinq doigts couverts ; contrôleur au poignet visible. Le gant droit reste hors cadre.");
  const thermostat = makePlan("核对资料标称恒温", "thermostat", "macro-evidence", "Gant gauche seul posé dos vers le haut.", "Macro sur le gant et le contrôleur, texte en haut à droite.",
    "Gant gauche seul, dos vers le haut, posé sur un comptoir clair. Le gant garde cinq doigts fermés, le contrôleur au dos du poignet.");
  review.accept(heat, "heat");
  for (const [name, plan] of [["capacity", capacity], ["thermostat", thermostat]]) {
    assert.deepEqual(review.audit(plan, name).map(({ code, sourceIndex }) => [code, sourceIndex]), [["batch-duplicate-task", 2]]);
  }
  thermostat.items[1].marketingAssignment.authoredPrompt += " Les doigts restent hors champ.";
  assert.deepEqual(review.audit(thermostat, "thermostat"), []);
});

test("a new setting does not split heat coverage into a second buying decision", () => {
  const plan = (reason, action, factIds) => ({
    productInsights: { primaryFunctionFactIds: ["heat"], confirmedFacts: [
      { id: "heat", kind: "function", text: "五指和手背加热" },
      { id: "module", kind: "appearance", text: "手背有显示模块" },
      { id: "grip", kind: "function", text: "掌面有可见的握持纹路" },
    ] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "scene-application", prompt: action,
        marketingAssignment: { sourceIndex: 2, factIds, creativeBrief: { action, visual_form: "use-scene" } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("买家想确认加热范围是否包括五指和手背", "一只掌面在前，一只手背在后，显示暖色示意光。", ["heat"]), "prior");
  const repeated = (issues) => issues.some(({ code }) => code === "batch-duplicate-reason");
  const riding = (factIds) => plan("冬季骑车时想确认五指和手背覆盖加热是否可见", "双手握住车把，显示手背和模块。", factIds);
  assert.ok(repeated(review.audit(riding(["heat", "module"]), "riding")));
  assert.ok(!repeated(review.audit(riding(["heat", "module", "grip"]), "grip")));
  assert.ok(!repeated(review.audit(riding(["heat", "module"]), "locked", new Set(["opening"]))));
  assert.ok(!repeated(review.audit(riding(["heat", "module"]), "manual", new Set(), { sourceIndex: 2 }, ["", "scene"])));
});

test("different buying reasons do not differentiate the same static cuff crop", () => {
  const makePlan = (reason, fact, action, framing, prompt) => ({
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact] } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "detail-macro", prompt,
        marketingAssignment: { sourceIndex: 2, factIds: [fact], authoredPrompt: prompt,
          creativeBrief: { visual_form: "macro-evidence", action, framing } } },
    ],
  });
  const review = createCreationMarketingBatchReview();
  const closure = makePlan("确认腕口拉链位置", "closure", "Manchette de profil, zip fermé.", "Macro latérale serrée.",
    "Macro latéral d'un gant noir : fermeture à glissière le long de la manchette, le reste du gant sortant du cadre ; fond clair.");
  const capacity = makePlan("核对容量计量口径", "capacity", "Le gant repose en diagonale, manchette nette.", "Macro diagonale sur manchette et bas du poignet.",
    "Un gant noir arrive en diagonale depuis le bord gauche du cadre. Seule la manchette est nette, le reste du gant reste hors champ.");
  review.accept(closure, "closure");
  assert.deepEqual(review.audit(capacity, "capacity").map(({ code, sourceIndex }) => [code, sourceIndex]), [["batch-duplicate-task", 2]]);
  capacity.items[1].marketingAssignment.creativeBrief.visual_form = "product-photograph";
  capacity.items[1].marketingAssignment.creativeBrief.framing = "Cadrage serré diagonal, main et doigts hors champ.";
  assert.deepEqual(review.audit(capacity, "capacity").map(({ code, sourceIndex }) => [code, sourceIndex]), [["batch-duplicate-task", 2]]);
  assert.deepEqual(review.audit(capacity, "capacity", new Set(["opening"])), []);
  capacity.items[1].marketingAssignment.authoredPrompt = "Une main gantée tient le guidon, la manchette au premier plan, le reste du gant hors champ.";
  assert.deepEqual(review.audit(capacity, "capacity"), []);
});

test("the assigned opening is reviewed when two suites frame the same facts in a macro", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const setup = (reason, signature, action, framing) => {
    const draft = structuredClone(payload);
    Object.assign(draft.suite_strategy, { core_buying_reason: reason, primary_fact_ids: ["control", "heat"] });
    draft.items[0].image_type = "clean-catalog-main";
    const image = draft.items[1];
    image.image_type = "detail-macro";
    Object.assign(image.creative_brief, { visual_form: "macro-evidence", action, framing });
    image.prompt = `${signature}${image.creative_brief.effect_visual}。`;
    return draft;
  };
  const prior = setup("买家想确认三档切换是否直观", "从深色台面侧拍数字控制窗，手指降到按钮上方看档位。", "手指按压按键，聚焦显示窗", "满幅微距");
  const storyboard = { slot: 2, buying_reason: "冬季户外要能读清蓝色数显", signature_visual: "虚化雪景前的特写，戴手套的指尖靠近圆形按钮，蓝色读数清晰。",
    opening: "依次显示蓝色数值和按键位置。", fact_ids: ["control", "heat"] };
  const draft = setup(storyboard.buying_reason, storyboard.signature_visual, "指尖接近单圆钮", "低角度极近特写");
  Object.assign(input, { analysisValidated: true, marketingBatchId: "assigned-review", marketingBatchPosition: 2,
    variationSeed: "current", selectedRoles: ["", "", "", "scene"] });
  input.productInsights.storyboard_openings = [storyboard];
  const review = createCreationMarketingBatchReview();
  const accepted = applyCreationMarketingPlan(buildCreationPlan(input), prior, { count: 4, referenceCount: 1, primaryIndex: 1, selectedRoles: input.selectedRoles });
  accepted.marketingPlan.storyboardStart = { sourceIndex: 2 };
  review.accept({ ...accepted, items: accepted.items.slice(0, 2) }, "previous");
  const contextBefore = { ...storyboard, sourceIndex: 2 };
  const candidate = applyCreationMarketingPlan(buildCreationPlan(input), draft, { count: 4, referenceCount: 1, primaryIndex: 1, selectedRoles: input.selectedRoles });
  assert.ok(review.audit(candidate, "current", new Set(), contextBefore).some(({ code, itemId }) => code === "batch-duplicate-reason" && itemId === "ai-2"));
  const wide = structuredClone(candidate);
  wide.items[1].marketingAssignment.creativeBrief.framing = "戴着手套从玄关走到户外的广角全景";
  assert.ok(!review.audit(wide, "wide", new Set(), contextBefore).some(({ code }) => code === "batch-duplicate-reason"));
  const patched = structuredClone(draft.items[1]);
  patched.prompt = `平视手套腕口的灰色纹理，露出自然缝线及其与袖口的即视差异。${patched.creative_brief.effect_visual}。`;
  Object.assign(patched.creative_brief, { framing: "水平近景", action: "对照灰色纹理和袖口缝线" });
  const suiteStrategy = { ...draft.suite_strategy, core_buying_reason: "下单前确认腕口缝线与掌心纹理的外观", primary_fact_ids: ["appearance"] };
  draft.items[1].prompt = draft.items[1].prompt.replace("虚化雪景", "浅灰棚景");
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, batchReview: review, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    if (!context.repair_request) return response(draft);
    assert.deepEqual(context.repair_request.target_item_ids, ["ai-2"]);
    assert.equal(context.storyboard_start, undefined);
    assert.ok(context.repair_request.issues.some(({ code }) => code === "batch-duplicate-reason"));
    assert.ok(!context.repair_request.issues.some(({ code }) => code === "storyboard-signature"));
    return response({ suite_strategy: suiteStrategy, items: [patched] });
  } });
  assert.equal(plan.marketingPlan.quality.repairRounds, 1, JSON.stringify(plan.marketingPlan.quality.repairs));
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, suiteStrategy.core_buying_reason);
  assert.deepEqual(plan.marketingPlan.storyboardStart, { slot: 2, sourceIndex: 2, factIds: [] });
  assert.ok(plan.items[1].prompt.includes(patched.prompt));
});

test("two different buying reasons can reframe the same module closeup without changing the strategy", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const draft = structuredClone(payload);
  const original = draft.items[1];
  const signature = "炭黑背景下正面极近特写，蓝色读数与圆形按键居中，旁边放三档标签。";
  const strategy = { ...draft.suite_strategy, core_buying_reason: "先核对手套可以选哪些温度", primary_fact_ids: ["temperature-modes"] };
  const storyboard = { slot: 2, buying_reason: strategy.core_buying_reason, signature_visual: signature,
    opening: "控制器入画，随后复核对应标签。", fact_ids: ["temperature-modes"] };
  input.productInsights.confirmed_facts.push({ id: "temperature-modes", text: "三档温度是45°C、50°C和55°C", kind: "function", source: "reference", reference_indexes: [1] });
  draft.suite_strategy = strategy;
  draft.items[0].image_type = "clean-catalog-main";
  draft.items[3].fact_ids.push("heat");
  draft.items[3].creative_brief.effect_visual = strategy.functional_proofs[0].visual_evidence;
  draft.items[3].prompt += draft.items[3].creative_brief.effect_visual;
  original.image_type = "detail-macro";
  original.fact_ids.push("temperature-modes");
  Object.assign(original.creative_brief, { action: "控制器屏幕55与圆形按钮无遮挡特写", framing: "极近控制器，袖口和拉链留边", evidence_focus: "屏幕55、按钮与45/50/55标签", visual_form: "macro-evidence" });
  original.creative_brief.effect_visual = "";
  original.prompt = signature;
  Object.assign(input, { analysisValidated: true, marketingBatchId: "module-closeup", marketingBatchPosition: 2, variationSeed: "new" });
  input.productInsights.storyboard_openings = [storyboard];
  const apply = (candidate) => applyCreationMarketingPlan(buildCreationPlan(input), candidate, { count: 4, referenceCount: 1, primaryIndex: 1 });
  const prior = apply(draft);
  prior.marketingPlan.storyboardStart = { sourceIndex: 2 };
  prior.marketingPlan.suiteStrategy.coreBuyingReason = "快速找到腕部的单按钮与读数位置";
  prior.marketingPlan.suiteStrategy.primaryFactIds = ["control"];
  const priorOpening = prior.items[1];
  priorOpening.prompt = "黑色渐变棚拍，控制器无遮挡正面特写，屏幕55、圆形按钮、腕口拉链清晰可见。";
  priorOpening.marketingAssignment.authoredPrompt = priorOpening.prompt;
  Object.assign(priorOpening.marketingAssignment.creativeBrief, { scene: "黑色渐变棚拍微距", action: "控制器无遮挡正面特写", framing: "紧特写", evidence_focus: "屏幕55、圆形按钮、腕口拉链" });
  const review = createCreationMarketingBatchReview();
  review.accept({ ...prior, items: prior.items.slice(0, 2) }, "prior");
  const replacement = structuredClone(original);
  replacement.image_type = "selling-point-stack";
  replacement.prompt = `手套横跨浅色纸板全景，左侧三档标签用纵向间距区分，右侧留出实体腕口。${replacement.creative_brief.effect_visual}`;
  Object.assign(replacement.creative_brief, { action: "整只商品与三档卡片分列", framing: "俯视完整实物和三档说明", visual_form: "product-photograph" });
  const plan = await requestCreationMarketingPlan({ input, config, referenceImages, batchReview: review, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    if (!context.repair_request) return response(draft);
    assert.deepEqual(context.repair_request.issues.map(({ code }) => code), ["batch-duplicate-task"]);
    assert.deepEqual(context.repair_request.target_item_ids, ["ai-2"]);
    assert.deepEqual(context.batch_directions, review.recent(input.variationSeed));
    assert.equal(context.storyboard_start.buyingReason, strategy.core_buying_reason);
    assert.equal(context.storyboard_start.signatureVisual, "");
    return response({ suite_strategy: strategy, items: [replacement] });
  } });
  assert.equal(plan.marketingPlan.quality.repairRounds, 1, JSON.stringify(plan.marketingPlan.quality.repairs));
  assert.deepEqual(plan.marketingPlan.quality.issues, []);
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, strategy.core_buying_reason);
  assert.ok(plan.items[1].prompt.includes(replacement.prompt));
  for (const index of [0, 2, 3]) assert.ok(plan.items[index].prompt.includes(draft.items[index].prompt));
});

test("paired controller delivery and left-right identification share the same mirrored evidence", () => {
  const plan = (reason, factIds, action, prompt) => ({
    productInsights: { confirmedFacts: ["pair", "controller", "print", "box"].map((id) => ({
      id, kind: id === "box" ? "package" : "appearance",
    })) },
    marketingPlan: { suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds }, storyboardStart: { sourceIndex: 2 } },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "opening", itemKind: "carousel", imageType: "generic-hero", prompt,
        marketingAssignment: { sourceIndex: 2, factIds, authoredPrompt: prompt,
          creativeBrief: { action, visual_form: "product-photograph" } } },
    ],
  });
  const prior = plan("下单前确认收到的是一双、左右手各有一个控制器，而不是单只装。", ["pair", "controller", "box"],
    "两只手套垂直悬挂并被拉开间距", "Deux gants noirs suspendus verticalement par les manchettes, dos vers la caméra.");
  const repeat = plan("戴之前要确认左右手方向、HOT印字位置和控制器都在手背侧。", ["pair", "print", "controller"],
    "两只手套背面朝上镜像平放", "Deux gants noirs posés dos vers le haut, pouces tournés vers l'extérieur, en miroir.");
  const review = createCreationMarketingBatchReview();
  review.accept(prior, "prior");
  assert.ok(review.audit(repeat, "repeat").some(({ code }) => code === "batch-duplicate-reason"));
  const independent = plan("戴着时单手按腕背控制器看清温度", ["pair", "print", "controller"],
    "一个拇指按住控制器", "Une main gantée appuie sur le bouton du contrôleur de l'autre.");
  assert.ok(!review.audit(independent, "different").some(({ code }) => code === "batch-duplicate-reason"));
  assert.ok(!review.audit(repeat, "manual", new Set(), repeat.marketingPlan.storyboardStart, ["", "generic-hero"])
    .some(({ code }) => code === "batch-duplicate-reason"));
});

test("an automatic contents frame needs new evidence after the opening confirms both controllers", () => {
  const reason = "买家要确认收到的是一双且两只各带控制器。";
  const opening = {
    itemId: "opening", itemKind: "carousel", imageType: "generic-hero", textPolicy: "none",
    marketingAssignment: { sourceIndex: 2, factIds: ["pair", "heat"], creativeBrief: {
      action: "两只手套背面朝上并排", evidence_focus: "左右各一只控制器",
    } },
  };
  const followUp = {
    itemId: "contents", itemKind: "carousel", imageType: "in-box", textPolicy: "none",
    marketingAssignment: { sourceIndex: 6, factIds: ["pair"], creativeBrief: {
      action: "两只手套并排摆放，袖口和控制器朝外", evidence_focus: "两件手套、两个控制器",
    } },
  };
  const plan = {
    productInsights: { confirmedFacts: [
      { id: "pair", kind: "appearance", text: "两只手套每只各有一个控制器。" },
      { id: "heat", kind: "function", text: "手套有加热作用。" },
      { id: "box", kind: "package", text: "包装内有随附收纳袋。" },
    ] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: reason, primaryFactIds: ["pair", "heat"], functionalProofs: [] } },
    items: [opening, followUp],
  };
  const storyboardStart = { sourceIndex: 2, buyingReason: reason, factIds: ["pair", "heat"] };
  const repeatsPair = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .some(({ code, itemId, similarItemId, confidence }) => code === "duplicate-task"
      && itemId === "contents" && similarItemId === "opening" && confidence === "high");
  assert.equal(repeatsPair(), true);
  assert.equal(repeatsPair({ selectedRoles: [null, null, null, null, null, "in-box"] }), false);
  assert.equal(repeatsPair({ lockedItems: [{ item_id: "contents" }] }), false);
  followUp.marketingAssignment.factIds = ["pair", "box"];
  assert.equal(repeatsPair(), false);
  followUp.imageType = "detail-macro";
  followUp.marketingAssignment.factIds = ["pair"];
  followUp.marketingAssignment.creativeBrief.new_information = "腕部近景显示每只各带控制器。";
  assert.equal(repeatsPair(), true);
  followUp.marketingAssignment.creativeBrief.new_information = "单只右手佩戴时可见另一只手套的独立腕背控制器。";
  assert.equal(repeatsPair(), true);
  followUp.marketingAssignment.creativeBrief.new_information = "侧面近景展示拉链和袖口的位置关系。";
  assert.equal(repeatsPair(), false);
  followUp.textPolicy = "optional";
  followUp.prompt = followUp.marketingAssignment.authoredPrompt = "Afficher « L'autre gant a aussi son contrôleur ».";
  assert.equal(repeatsPair(), false);
  assert.ok(auditCreationMarketingQuality(plan, { storyboardStart }).issues.some(({ code, itemId }) =>
    code === "duplicate-storyboard-copy" && itemId === "contents"));
});

test("a full-finger activity storyboard keeps exposed digits out of automatic frames", () => {
  const reason = "核对五指全指结构下如何弯曲和接触物件。";
  const storyboardStart = { sourceIndex: 2, buyingReason: reason, factIds: ["closed"] };
  const exposedPrompt = "Le pouce et l’index nus sont visibles aux extrémités.";
  const plan = {
    productInsights: { confirmedFacts: [
      { id: "closed", kind: "appearance", source: "reference", text: "手套为五指全指款。" },
      { id: "open", kind: "appearance", source: "reference", text: "拇指和食指的指尖可露出。" },
    ] },
    marketingPlan: { suiteStrategy: { coreBuyingReason: reason, primaryFactIds: ["closed"], functionalProofs: [] } },
    items: [{
      itemId: "signature", itemKind: "carousel", imageType: "scene-application",
      marketingAssignment: { sourceIndex: 2, factIds: ["closed", "open"], creativeBrief: {
        action: "单只佩戴，裸露拇指捏住钥匙。",
      } },
    }, {
      itemId: "follow-up", itemKind: "carousel", imageType: "detail-macro", prompt: exposedPrompt,
      marketingAssignment: { sourceIndex: 3, factIds: ["closed"],
        authoredPrompt: exposedPrompt,
        creativeBrief: { action: "指尖接触桌缘。" },
      },
    }],
  };
  const conflicts = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "product-state-conflict").map(({ itemId }) => itemId);
  assert.deepEqual(conflicts(), ["signature", "follow-up"]);
  assert.deepEqual(conflicts({ lockedItems: [{ item_id: "signature" }], selectedRoles: ["", "", "detail-macro"] }), []);
  assert.deepEqual(conflicts({ storyboardStart: { ...storyboardStart, buyingReason: "对照全指包覆与露指状态。" } }), []);
  plan.items[0].marketingAssignment.creativeBrief.action = "五指在手套内弯曲，不露出指尖。";
  plan.items[1].prompt = plan.items[1].marketingAssignment.authoredPrompt = "Le gant fermé couvre les cinq doigts, sans pouce ni index nus.";
  assert.deepEqual(conflicts(), []);
});

test("automatic size labels cannot make a second static pair composition distinct", () => {
  const build = (reason, facts, imageType, action, framing, prompt, visual_form) => {
    const factIds = facts.map(({ id }) => id);
    return {
      productInsights: { confirmedFacts: facts },
      marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds } },
      items: [{ itemId: "catalog", itemKind: "carousel", imageType: "clean-catalog-main" }, {
        itemId: imageType, itemKind: "carousel", imageType, prompt,
        marketingAssignment: { sourceIndex: 2, factIds, authoredPrompt: prompt, creativeBrief: { action, framing, visual_form } },
      }],
    };
  };
  const pair = build("核对一双两只及各自的控制器", [{ id: "pair", kind: "appearance", text: "一双两只各有控制器" }],
    "generic-hero", "两只手套左右对称背面朝上", "正俯拍全双平铺", "Vue à plat sur fond blanc, paire de gants, dos vers le haut.", "product-photograph");
  const fit = build("在标准和加大中比较长宽", [
    { id: "standard", kind: "spec", text: "标准款：22 cm × 11 cm" },
    { id: "large", kind: "spec", text: "加大款：24 cm × 12 cm" },
  ], "dimension-fit", "标准与加大各一只并排平铺并标注长宽", "正俯拍双只同框，标签靠近对应标线",
  "Un gant standard et un gant grande taille, dos vers le haut, côte à côte, avec deux lignes de mesure.", "information-layout");
  const review = createCreationMarketingBatchReview();
  review.accept(pair, "pair");
  const tasks = (locked, roles) => review.audit(fit, "fit", locked, fit.marketingPlan.storyboardStart, roles)
    .filter(({ code }) => code === "batch-duplicate-task").map(({ itemId }) => itemId);
  assert.deepEqual(tasks(), ["dimension-fit"]);
  assert.deepEqual(tasks(new Set(["dimension-fit"])), []);
  assert.deepEqual(tasks(undefined, ["", "dimension-fit"]), []);
  fit.items[1].marketingAssignment.creativeBrief.action = "左侧单只沿量尺平放，右侧为前景透明轮廓叠放";
  fit.items[1].marketingAssignment.authoredPrompt = "Un seul gant sur la règle, avec deux silhouettes superposées.";
  assert.deepEqual(tasks(), []);
});

test("separate wrist screens and round buttons count as paired control hardware", () => {
  const fact = { id: "hardware", kind: "appearance", text: "左右两只，手背朝上，每只腕部各有一个显示屏和圆形按键，两只均显示55。" };
  const storyboardStart = { sourceIndex: 2, buyingReason: "确认一双两只，且每只腕背都有控制器", factIds: [fact.id] };
  const frame = (sourceIndex, new_information, authoredPrompt = "") => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType: "multi-angle", prompt: authoredPrompt,
    marketingAssignment: { sourceIndex, factIds: [fact.id], authoredPrompt, creativeBrief: { new_information } },
  });
  const items = [
    frame(2, "同时看见两只完整手套及各自腕背控制器。"),
    frame(3, "内转腕口后能分别看清左右件各自的控制器和HOT印字。"),
    frame(4, "佩戴时分别从画面两边伸手握住横杆。", "Ajouter « Chaque poignet a son boîtier : écran et bouton rond. »."),
    frame(5, "近看可见两个腕口各自都有独立屏幕和圆形按钮。"),
    frame(6, "对比两手握持时腕背和手掌的方向。"),
  ];
  const audit = (options = {}) => auditCreationMarketingQuality({ items, productInsights: { confirmedFacts: [fact] } },
    { storyboardStart, ...options }).issues.filter(({ code }) => ["duplicate-task", "duplicate-storyboard-copy"].includes(code))
    .map(({ sourceIndex, code }) => [sourceIndex, code]);
  assert.deepEqual(audit(), [[3, "duplicate-task"], [4, "duplicate-storyboard-copy"], [5, "duplicate-task"]]);
  assert.deepEqual(audit({ selectedRoles: ["", "", "multi-angle"], lockedItems: [{ item_id: "5" }] }), [[4, "duplicate-storyboard-copy"]]);
  fact.text = "左手手套腕部可见一个显示屏和圆形按键。";
  assert.deepEqual(audit(), []);
});

test("a free size comparison keeps its facts but cannot repeat the white paired catalog arrangement", () => {
  const facts = [{ id: "standard", kind: "spec", text: "标准款：22 cm × 11 cm" },
    { id: "xl", kind: "spec", text: "加大款：24 cm × 12 cm" }];
  const storyboardStart = { sourceIndex: 2, buyingReason: "核对两种尺码的长宽", factIds: ["standard", "xl"] };
  const pose = "Vue à plat, deux gants noirs de tailles différentes, un seul par variante, alignés par le poignet avec un net décalage de longueur et de largeur ; fond clair.";
  const labels = " Placer à gauche « Taille standard : 22 cm × 11 cm » et à droite « Taille XL : 24 cm × 12 cm », en texte plat.";
  const item = (sourceIndex, imageType, textPolicy, prompt, brief) => ({
    itemId: String(sourceIndex), itemKind: "carousel", imageType, textPolicy, prompt,
    marketingAssignment: { sourceIndex, factIds: storyboardStart.factIds, authoredPrompt: prompt, creativeBrief: brief },
  });
  const main = item(1, "clean-catalog-main", "none", "Une paire de gants à plat, dos vers l'objectif, sur fond blanc pur.",
    { scene: "studio blanc pur", action: "paire posée, dos de main vers l'objectif", visual_form: "product-photograph", text_density: "none" });
  const fit = item(2, "dimension-fit", "factual-only", pose + labels,
    { scene: "fond clair neutre", action: "deux gants alignés par le poignet", framing: "plan large avec marges d'étiquettes",
      visual_form: "information-layout", text_density: "structured" });
  const audit = (catalog, opening, options = {}) => auditCreationMarketingQuality({ items: [catalog, opening],
    productInsights: { confirmedFacts: facts },
    marketingPlan: { suiteStrategy: { coreBuyingReason: storyboardStart.buyingReason, primaryFactIds: storyboardStart.factIds, functionalProofs: [] } },
  }, { storyboardStart, ...options }).issues.filter(({ code }) => code === "catalog-like-opening").map(({ sourceIndex }) => sourceIndex);
  assert.deepEqual(audit(main, fit), [2]);
  assert.deepEqual(audit(main, fit, { selectedRoles: ["", "dimension-fit"] }), []);
  assert.deepEqual(audit(main, fit, { lockedItems: [{ item_id: "2" }] }), []);
  assert.deepEqual(audit(main, fit, { userSupplement: "两只同面并列" }), []);
  const verticalSizes = "Deux gants noirs, un standard et un plus grand, posés verticalement côte à côte sur fond blanc, poignets alignés en bas, dos visibles.";
  assert.deepEqual(audit(main, item(2, "dimension-fit", "factual-only", verticalSizes + labels,
    { scene: "纯白摄影棚，中性光。", action: "两只不同尺码手套垂直并排，腕口底边齐平，轻微间隔。",
      framing: "产品正面紧取景，两只完整入镜。", visual_form: "variant-layout", text_density: "minimal" })), [2]);
  const samePlane = "Deux gants noirs, un modèle standard et un modèle plus grand, posés verticalement sur un plan clair, légèrement décalés en hauteur, dos vers le haut et poignets alignés.";
  assert.deepEqual(audit(main, item(2, "dimension-fit", "factual-only", samePlane + labels,
    { ...fit.marketingAssignment.creativeBrief, scene: "浅色平面", action: "两只不同尺码手套垂直平铺，袖口对齐，高度错位" })), [2]);
  const sameBaseline = "Vue de dessus, deux gants noirs de tailles différentes, un échantillon par taille, alignés sur la même ligne de poignet; écart de longueur et de largeur visible; fond gris clair, lumière neutre.";
  assert.deepEqual(audit(main, item(2, "dimension-fit", "factual-only", sameBaseline + labels,
    { ...fit.marketingAssignment.creativeBrief, scene: "浅灰中性棚拍。", action: "两码各一只样品并排，腕口同基线。",
      framing: "俯拍双样品全貌，下方留文字区。" })), [2]);
  const photoBrief = { ...fit.marketingAssignment.creativeBrief, scene: "冷白棚拍平铺",
    action: "两只不同尺码手套一左一右微错位静置", framing: "俯拍全景，上方与左侧留白放标签", visual_form: "product-photograph" };
  const photoPose = "Vue à plat sur fond blanc froid, deux gants noirs isolés de tailles différentes, l’un plus court à gauche et l’autre plus grand à droite, légèrement décalés en profondeur. Deux gants noirs différents : un de taille standard à gauche et un de grande taille à droite, dos vers le haut.";
  assert.deepEqual(audit(main, item(2, "dimension-fit", "factual-only", photoPose + labels, photoBrief)), [2]);
  const noCopy = "Vue à plat sur fond clair, un gant noir de chaque taille posé côte à côte avec un léger décalage en profondeur. Sans texte ajouté, dos vers le haut.";
  assert.deepEqual(audit(main, item(2, "variant-comparison", "none", noCopy,
    { ...photoBrief, action: "Deux gants posés côte à côte, léger décalage.", scene: "Studio fond clair.",
      framing: "Vue à plat large.", visual_form: "variant-layout", text_density: "none" })), [2]);
  const twoSurfaces = "Vue à plat sur fond blanc froid, deux gants noirs de tailles différentes côte à côte, une paume vers le haut et un dos vers le haut.";
  assert.deepEqual(audit(main, item(2, "dimension-fit", "factual-only", twoSurfaces + labels, photoBrief)), []);
  const newPose = "Vue à plat, deux gants de tailles différentes superposés, poignets alignés, pour dégager les deux extrémités.";
  assert.deepEqual(audit(main, item(2, "dimension-fit", "factual-only", newPose + labels,
    { ...fit.marketingAssignment.creativeBrief, action: "两只沿腕口叠放" })), []);
  const single = item(1, "clean-catalog-main", "none", "Un seul gant posé à plat sur fond blanc pur.",
    { ...main.marketingAssignment.creativeBrief, action: "un seul gant posé à plat" });
  assert.deepEqual(audit(single, fit), []);
});

test("automatic size openings on the same size chart share a buying decision", () => {
  const sizePlan = (reason, id, claim, referenceIndex = 3) => ({
    productInsights: { confirmedFacts: [{ id, text: claim, kind: "spec", referenceIndexes: [referenceIndex] }] },
    marketingPlan: {
      suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [id] },
      storyboardStart: { sourceIndex: 2 },
    },
    items: [
      { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
      { itemId: "sizing", itemKind: "carousel", imageType: "dimension-fit", marketingAssignment: { sourceIndex: 2, factIds: [id] } },
    ],
  });
  const standard = sizePlan("手围中等，下单前要确认标准款尺寸", "standard", "标准款：长22 cm (8.66 in)，宽11 cm (4.33 in)。");
  const large = sizePlan("手较大或冬季内搭，需确认加大款尺寸", "large", "加大款：长24 cm (9.45 in)，宽12 cm (4.72 in)。");
  const review = createCreationMarketingBatchReview();
  review.accept(standard, "prior");
  assert.deepEqual(review.audit(large, "draft").map(({ code, itemId }) => [code, itemId]), [["batch-duplicate-reason", "sizing"]]);
  assert.deepEqual(review.audit(large, "locked", new Set(["sizing"])), []);
  assert.deepEqual(review.audit(large, "manual", new Set(), large.marketingPlan.storyboardStart, ["", "size-capacity-fit"]), []);
  const folded = sizePlan("收纳时要确认折叠后的大小", "folded", "折叠后：长20 cm (7.87 in)，宽10 cm (3.94 in)。");
  assert.deepEqual(review.audit(folded, "folded"), []);
  const otherSource = sizePlan("较厚的冬装需要更大的内部空间", "other", "加大款：长36 cm (14.17 in)，宽19 cm (7.48 in)。", 4);
  assert.deepEqual(review.audit(otherSource, "other"), []);
});

test("equivalent size groups from the same chart share a buying decision across fact IDs", () => {
  const plan = (coreBuyingReason, facts, referenceIndex = 3) => {
    const factIds = facts.map(([id]) => id);
    return {
      productInsights: { confirmedFacts: facts.map(([id, text]) => ({ id, text, kind: "spec", referenceIndexes: [referenceIndex] })) },
      marketingPlan: { suiteStrategy: { coreBuyingReason, primaryFactIds: factIds }, storyboardStart: { sourceIndex: 2 } },
      items: [
        { itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" },
        { itemId: "sizing", itemKind: "carousel", imageType: "dimension-fit", marketingAssignment: { sourceIndex: 2, factIds } },
      ],
    };
  };
  const prior = plan("买家按实际长宽判断哪款更合适，比较两件样品的轮廓。", [
    ["F07", "标准码：长22cm（8.66in），宽11cm（4.33in）。"],
    ["F08", "加大码：长24cm（9.45in），宽12cm（4.72in）。"],
  ]);
  const sameOptions = [
    ["S3", "加大款尺寸：12 × 24 厘米（4,72 × 9,45 po）。"],
    ["S2", "标准款尺寸：22 × 11 cm（8.66 × 4.33 in）。"],
  ];
  const current = plan("两种可买规格分别多宽多长，下单前同时核对。", sameOptions);
  const review = createCreationMarketingBatchReview();
  review.accept(prior, "prior");
  assert.deepEqual(review.audit(current, "draft").map(({ code, sourceIndex }) => [code, sourceIndex]), [["batch-duplicate-reason", 2]]);
  assert.deepEqual(review.audit(current, "locked", new Set(["sizing"])), []);
  assert.deepEqual(review.audit(current, "manual", new Set(), current.marketingPlan.storyboardStart, ["", "size-capacity-fit"]), []);
  assert.deepEqual(review.audit(plan("比较另一张尺寸表的两款长宽。", sameOptions, 4), "different-source"), []);
  assert.deepEqual(review.audit(plan("确认加大款能否单独装入柜内。", [["S3", "加大款：长24cm，宽12cm。"]]), "single-use"), []);
  assert.deepEqual(review.audit(plan("比较改版后的两档规格。", [sameOptions[1], ["S4", "加大码：26 × 14 cm。"]]), "different-range"), []);
});

test("a separate coverage storyboard releases the phone suite from proving heating", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const signature = "近处拍桌面亮屏，露出的拇指与食指滑屏，焦点落在指尖。";
  const initial = structuredClone(payload);
  initial.suite_strategy.core_buying_reason = "戴手套时还能用露出的指尖操作手机";
  initial.suite_strategy.primary_fact_ids = ["fingers"];
  initial.items[0].image_type = "clean-catalog-main";
  const proof = initial.items[1];
  const opening = initial.items[3];
  [initial.items[1], initial.items[2], initial.items[3]] = [opening, proof, initial.items[2]];
  opening.prompt = signature;
  Object.assign(opening.creative_brief, { action: "露出的拇指食指滑屏", action_group: "手机操作", framing: "俯拍手部近景" });
  const offTheme = "Un fin halo ambré reste localisé au centre du dos de la main.";
  proof.creative_brief.effect_visual = offTheme;
  proof.prompt += offTheme;
  initial.suite_strategy.functional_proofs[0].visual_evidence = offTheme;
  const nextEvidence = structuredClone(proof);
  nextEvidence.image_type = "detail-macro";
  nextEvidence.fact_ids = ["fingers"];
  nextEvidence.prompt = "腕部离开画面，侧面近摄拍清露指拇指开口和边缘的黑色织物。";
  Object.assign(nextEvidence.creative_brief, {
    action: "露出拇指开口", framing: "侧面贴近开口", evidence_focus: "拇指开口边缘",
    new_information: "辨认拇指开口的织物边缘", effect_visual: "", visual_form: "macro-evidence",
  });
  const repeat = initial.items[3];
  const repair = structuredClone(repeat);
  repeat.image_type = "scene-application";
  repeat.prompt = "侧面拍戴手套的裸露食指点按车内手机屏幕。";
  Object.assign(repeat.creative_brief, { action: "食指按下亮屏接听键", action_group: "手机接听", visual_form: "use-scene", framing: "侧面手部特写" });
  input.productInsights.primary_function_fact_ids = ["heat", "fingers"];
  input.productInsights.storyboard_openings = [{ slot: 1, buying_reason: initial.suite_strategy.core_buying_reason, signature_visual: signature,
    opening: "展示露指操作，然后核对手指开口。", fact_ids: ["fingers"] },
  { slot: 2, buying_reason: "买家要知道哪些部位会加热；效果图标注五手指与手背范围可回应。", signature_visual: "仅展示手套手背的范围信息图。",
    opening: "先看标称范围，再看实际佩戴状态。", fact_ids: ["heat"] }];
  Object.assign(input, { marketingBatchId: "shared-function", marketingBatchSize: 2, marketingBatchPosition: 1, variationSeed: "later" });
  const productInsights = normalizeCreationProductInsights(input.productInsights, { referenceCount: 1 });
  const loadBatchAnalysis = async () => ({ analysis: { productInsights, recommendations: input.referenceImageRoles, skuSubjects: [] } });
  const plan = await requestCreationMarketingPlan({ input, config, referenceImages, loadBatchAnalysis, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    assert.deepEqual(context.quality_requirements.primaryFunctionFactIds, ["heat"]);
    assert.deepEqual(context.quality_requirements.localizedEffectFactIds, ["heat"]);
    assert.deepEqual(context.quality_requirements.batchCoveredFunctionFactIds, ["heat"]);
    if (!context.repair_request) return response(initial);
    assert.equal(context.storyboard_start.opening, undefined);
    assert.ok(context.storyboard_start.signatureVisual);
    assert.deepEqual(context.repair_request.target_item_ids, [proof.item_id, repeat.item_id]);
    assert.ok(context.repair_request.issues.some(({ code, itemId }) => code === "batch-function-off-theme" && itemId === proof.item_id));
    assert.equal(context.repair_request.issues.find(({ code }) => code === "duplicate-task").comparison.action, opening.creative_brief.action);
    return response({ suite_strategy: { ...initial.suite_strategy, functional_proofs: [] }, items: [nextEvidence, repair] });
  } });
  assert.equal(plan.marketingPlan.quality.repairRounds, 1, JSON.stringify(plan.marketingPlan.quality.repairs));
  assert.deepEqual(plan.marketingPlan.quality.functionalCoverage.requiredFactIds, []);
  assert.deepEqual(plan.marketingPlan.suiteStrategy.functionalProofs, []);
  assert.deepEqual(plan.marketingPlan.quality.issues, []);
  assert.ok(plan.items[1].prompt.includes(signature));
  assert.ok(plan.items[2].prompt.includes(nextEvidence.prompt));
  assert.ok(plan.items[3].prompt.includes(repair.prompt));
});

test("new uploads defer their default roles to shared analysis while an explicit subject stays fixed", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const images = [
    { ...referenceImages[0], filename: "promotion.png" },
    { ...referenceImages[0], filename: "catalog.png" },
  ];
  const productInsights = normalizeCreationProductInsights(input.productInsights, { referenceCount: 2 });
  const recommendations = [
    { index: 1, role: "feature", note: "功能海报" },
    { index: 2, role: "product", note: "白底完整商品" },
  ];
  for (const explicit of [false, true]) {
    const roles = images.map(({ filename }, i) => ({ index: i + 1, filename, role: "product" }));
    if (explicit) roles[0].roleManuallyEdited = true;
    const expectedPrimary = explicit ? 1 : 2;
    const plan = await requestCreationMarketingPlan({
      input: { ...input, referenceImageRoles: roles },
      referenceImages: images,
      config,
      loadBatchAnalysis: async ({ primaryIndex }) => {
        assert.equal(primaryIndex, explicit ? 1 : 0);
        return { analysis: { productInsights, recommendations, skuSubjects: [] } };
      },
      fetchImpl: async (_url, init) => {
        assert.equal(contextOf(init).primary_reference_index, expectedPrimary);
        return response(payload);
      },
    });
    assert.equal(plan.marketingPlan.primaryReferenceIndex, expectedPrimary);
    assert.equal(plan.items[0].referenceSelection.needs[0].referenceIndex, expectedPrimary);
  }
});

test("a light catalog-like flat lay is reframed in a free storyboard opening", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const storyboard = {
    slot: 1, buying_reason: "下单前确认左右各一只", fact_ids: ["appearance"],
    signature_visual: "Deux gants noirs posés de dos côte à côte sur fond clair.",
    opening: "依次核对成对外观和腕口。",
  };
  input.productInsights.storyboard_openings = [storyboard];
  Object.assign(input, { analysisValidated: true, marketingBatchId: "catalog-opening", marketingBatchPosition: 1,
    selectedRoles: ["", "", "", "scene"] });
  Object.assign(payload.suite_strategy, { core_buying_reason: storyboard.buying_reason, primary_fact_ids: storyboard.fact_ids });
  payload.items[0].image_type = "clean-catalog-main";
  [payload.items[1], payload.items[2]] = [payload.items[2], payload.items[1]];
  const opening = payload.items[1];
  opening.image_type = "multi-angle";
  opening.prompt = storyboard.signature_visual;
  Object.assign(opening.creative_brief, { visual_form: "product-photograph", text_density: "minimal",
    scene: "浅色台面平铺", action: "两只手套并排，屏幕点亮", framing: "俯拍全貌" });
  const corrected = structuredClone(opening);
  corrected.prompt = "Une paire de gants noirs côte à côte, posée sur deux niveaux d'une table anthracite, lumière latérale.";
  corrected.creative_brief.scene = "深灰台面、侧光";
  corrected.creative_brief.action = "高低错层，前只露掌、后只露背";
  const contexts = [];
  const plan = await requestCreationMarketingPlan({ input, config, referenceImages, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    contexts.push(context);
    const invalidStrategy = { ...payload.suite_strategy, core_buying_reason: "改成触屏使用",
      functional_proofs: [{ fact_ids: ["appearance"], buyer_benefit: "外观", visual_evidence: "黑色" }] };
    return response(context.repair_request ? { suite_strategy: invalidStrategy, items: [corrected] } : payload);
  } });
  assert.equal(contexts.length, 2, JSON.stringify(plan.marketingPlan.quality));
  assert.equal(contexts[1].storyboard_start.signatureVisual, "");
  assert.deepEqual(contexts[1].repair_request.issues.map(({ code }) => code), ["catalog-like-opening"]);
  assert.match(plan.items[0].prompt, /simple setting with materials and lighting/i);
  assert.ok(plan.items[1].prompt.includes(corrected.prompt));
  assert.deepEqual(plan.marketingPlan.quality.issues, []);
  assert.deepEqual(auditCreationMarketingQuality({
    ...plan, items: [plan.items[0], { ...plan.items[1], prompt: opening.prompt, marketingAssignment: {
      ...plan.items[1].marketingAssignment, authoredPrompt: opening.prompt, creativeBrief: opening.creative_brief,
    } }, ...plan.items.slice(2)],
  }, { storyboardStart: plan.marketingPlan.storyboardStart, selectedRoles: ["", "multi-angle", "", "scene"] }).issues, []);
});

test("a sourced exposed-finger operation overrides an incompatible storyboard signature", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const storyboard = {
    slot: 1, buying_reason: "确认拇指和食指如何接触手机屏幕", fact_ids: ["fingers"],
    signature_visual: "Gros plan : pouce et index gantés touchent l'écran d'un smartphone.",
    opening: "先用包覆的拇指和食指触屏，再放大袖口。",
  };
  Object.assign(input.productInsights.confirmed_facts.find((fact) => fact.id === "fingers"), {
    text: "图1显示露出的拇指和食指接触手机屏幕，旁文 Thumb and index finger can reveal design。",
  });
  input.productInsights.storyboard_openings = [storyboard];
  Object.assign(input, { analysisValidated: true, marketingBatchId: "state-repair", marketingBatchPosition: 1 });
  Object.assign(payload.suite_strategy, { core_buying_reason: storyboard.buying_reason, primary_fact_ids: storyboard.fact_ids });
  payload.items[0].image_type = "clean-catalog-main";
  [payload.items[1], payload.items[3]] = [payload.items[3], payload.items[1]];
  const opening = payload.items[1];
  opening.prompt = storyboard.signature_visual;
  const corrected = structuredClone(opening);
  corrected.prompt = "Gros plan latéral : le bout nu de l'index touche l'écran du smartphone, capuchon d'origine replié. « Pouce et index dégagés pour l'écran, trois doigts couverts. »";
  const contexts = [];
  const plan = await requestCreationMarketingPlan({ input, config, referenceImages, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    contexts.push(context);
    return response(context.repair_request ? { suite_strategy: payload.suite_strategy, items: [corrected] } : payload);
  } });
  assert.equal(contexts.length, 2, JSON.stringify(plan.marketingPlan.quality));
  assert.equal(contexts[0].storyboard_start.signatureVisual, storyboard.signature_visual);
  assert.equal(contexts[1].storyboard_start.signatureVisual, "");
  assert.equal(contexts[1].storyboard_start.opening, undefined);
  assert.deepEqual(contexts[1].repair_request.target_item_ids, [opening.item_id]);
  assert.ok(contexts[1].repair_request.issues.some(({ code }) => code === "product-state-conflict"));
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, storyboard.buying_reason);
  assert.equal(plan.marketingPlan.quality.issues.length, 0, JSON.stringify(plan.marketingPlan.quality.issues));
  assert.ok(plan.items[1].prompt.includes(corrected.prompt));
});

test("a covered phone opener and two repetitions of the same bare touch enter one repair", () => {
  const storyboardStart = { sourceIndex: 2, buyingReason: "佩戴时用裸露拇指接触手机屏幕", factIds: ["touch"] };
  const items = [
    ["target-shopper-resonance", "Une main sur le guidon, l’autre tient le téléphone",
      "Le gant couvre tous les doigts et tient le téléphone. Texte « Pouce libre pour l’écran tactile »."],
    ["scene-application", "Pouce nu sur écran, index écarté", "Le pouce nu touche directement l’écran du téléphone."],
    ["detail-macro", "食指与拇指夹持手机侧边", "Macro sur le gant. Le pouce et l’index nus restent en contact avec le bord et l’écran allumé du smartphone."],
    ["detail-macro", "食指夹持手机的侧边，不触屏", "L’index nu tient le bord sans toucher l’écran."],
  ].map(([imageType, action, prompt], index) => ({
    itemId: String(index + 2), itemKind: "carousel", imageType, prompt,
    marketingAssignment: { sourceIndex: index + 2, factIds: ["touch"], authoredPrompt: prompt,
      creativeBrief: { action, visual_form: index === 1 ? "use-scene" : "macro-evidence" } },
  }));
  const plan = { items, productInsights: { confirmedFacts: [{ id: "touch", kind: "usage", source: "reference",
    text: "图中裸露拇指指尖直接接触手机屏幕；未显示织物接触或屏幕响应。" }] } };
  const operationIssues = ({ issues }) => issues.filter(({ code, confidence }) => confidence === "high"
    && ["product-state-conflict", "duplicate-task"].includes(code))
    .map(({ code, sourceIndex }) => [code, sourceIndex]);
  assert.deepEqual(operationIssues(auditCreationMarketingQuality(plan, { storyboardStart })), [
    ["product-state-conflict", 2], ["duplicate-task", 3], ["duplicate-task", 4],
  ]);
  assert.deepEqual(operationIssues(auditCreationMarketingQuality(plan, { storyboardStart, selectedRoles: ["", "", "", "detail-macro"] })), [
    ["product-state-conflict", 2], ["duplicate-task", 3],
  ]);
});

test("a sourced phone-contact opener keeps the phone out of later automatic frames", () => {
  const storyboardStart = { sourceIndex: 2, buyingReason: "佩戴时用裸露食指接触手机屏幕", factIds: ["touch", "opening"] };
  const items = [
    ["L’index nu touche l’écran du smartphone.", ["touch"]],
    ["Bouts des doigts dégagés, téléphone dessous sans contact.", ["opening"]],
    ["Gant porté tient le smartphone par la tranche.", ["opening"], "戴一只持机，另一只平放待用。"],
    ["Montrer le bout de l’index, téléphone hors du cadre. Texte « Compatible avec votre téléphone ».", ["opening"], "展示食指尖。"],
  ].map(([prompt, factIds, action = prompt], index) => ({
    itemId: String(index + 2), itemKind: "carousel", imageType: "detail-macro", prompt,
    marketingAssignment: { sourceIndex: index + 2, factIds, authoredPrompt: prompt, creativeBrief: { action } },
  }));
  const plan = { items, productInsights: { confirmedFacts: [
    { id: "touch", kind: "usage", source: "reference", text: "裸露的食指接触手机屏幕。" },
    { id: "opening", kind: "appearance", source: "reference", text: "食指指尖外露。" },
  ] } };
  const repeated = (options) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code, similarItemId }) => code === "duplicate-task" && similarItemId === "2")
    .map(({ sourceIndex }) => sourceIndex);
  assert.deepEqual(repeated(), [3, 4]);
  assert.deepEqual(repeated({ selectedRoles: ["", "", "", "detail-macro"] }), [3]);
});

test("pinching the same thin card repeats one proof and belongs to the small-object suite", () => {
  const smallObject = { slot: 9, sourceIndex: 2, buyingReason: "确认裸指能否捏取钥匙、卡片等小物", factIds: ["opening"],
    signatureVisual: "Deux mains gantées pincent une petite clé." };
  const phone = { slot: 2, sourceIndex: 2, buyingReason: "确认裸指接触手机", factIds: ["opening"] };
  const items = [
    ["pouce et index nus pincent une carte fine", "Le pouce et l’index nus pincent le bord supérieur d’une carte fine verticale."],
    ["état de pince sur carte fine", "Le pouce et l’index nus serrent une carte fine verticale."],
  ].map(([action, prompt], index) => ({
    itemId: String(index + 3), itemKind: "carousel", imageType: "detail-macro", prompt,
    marketingAssignment: { sourceIndex: index + 3, factIds: ["opening"], authoredPrompt: prompt, creativeBrief: { action } },
  }));
  const productInsights = { storyboardOpenings: [phone, smallObject], confirmedFacts: [
    { id: "opening", kind: "appearance", text: "拇指和食指指尖可露出。" },
  ] };
  const audit = (planItems, storyboardStart, options) => auditCreationMarketingQuality({ items: planItems, productInsights },
    { storyboardStart, ...options }).issues;
  assert.ok(audit(items, smallObject).some(({ code, sourceIndex, similarItemId }) =>
    code === "duplicate-task" && sourceIndex === 4 && similarItemId === "3"));
  assert.ok(audit([items[0]], phone).some(({ code, sourceIndex }) => code === "reserved-opening-action" && sourceIndex === 3));
  assert.ok(!audit([items[0]], phone, { selectedRoles: ["", "", "product-detail"] })
    .some(({ code }) => code === "reserved-opening-action"));
  const staticCard = { ...items[0], prompt: "Une carte fine reste posée sur la table.",
    marketingAssignment: { ...items[0].marketingAssignment, authoredPrompt: "Une carte fine reste posée sur la table.",
      creativeBrief: { action: "卡片放在一旁" } } };
  assert.ok(!audit([staticCard], phone).some(({ code }) => code === "reserved-opening-action"));
  const scarf = { ...items[1], prompt: "Le pouce et l’index nus pincent le bord d’une écharpe.",
    marketingAssignment: { ...items[1].marketingAssignment, authoredPrompt: "Le pouce et l’index nus pincent le bord d’une écharpe.",
      creativeBrief: { action: "裸拇指和裸食指捏住围巾" } } };
  assert.ok(audit([items[0], scarf], smallObject).some(({ code, sourceIndex, similarItemId }) =>
    code === "duplicate-task" && sourceIndex === 4 && similarItemId === "3"));
});

test("batch reserves rail contact and labeled size comparison even outside their owners' opening shots", () => {
  const wrist = { slot: 2, sourceIndex: 2, buyingReason: "确认温度能否分档选择", factIds: ["levels"] };
  const texture = { slot: 6, sourceIndex: 2, buyingReason: "确认掌心是否有防滑纹理", factIds: ["texture"],
    signatureVisual: "Macro du motif alvéolé de la paume." };
  const sizing = { slot: 1, sourceIndex: 2, buyingReason: "在标准与加大之间选码", factIds: ["standard", "large"],
    signatureVisual: "Deux échantillons superposés partiellement." };
  const productInsights = { storyboardOpenings: [sizing, wrist, texture], confirmedFacts: [
    { id: "levels", kind: "function", text: "三档温度为45°C、50°C、55°C。" },
    { id: "texture", kind: "appearance", text: "标准款和加大款的掌面均有蜂窝纹理。" },
    { id: "standard", kind: "spec", text: "标准款：长22cm、宽11cm。", referenceIndexes: [3] },
    { id: "large", kind: "spec", text: "加大款：长24cm、宽12cm。", referenceIndexes: [3] },
  ] };
  const makeItem = (prompt, action, factIds) => ({
    itemId: "follow-up", itemKind: "carousel", imageType: "variant-comparison", prompt,
    marketingAssignment: { sourceIndex: 3, factIds, authoredPrompt: prompt, creativeBrief: { action } },
  });
  const borrowed = (item, storyboardStart, options) =>
    auditCreationMarketingQuality({ items: [item], productInsights }, { storyboardStart, batchSize: 6, ...options })
      .issues.filter(({ code }) => code === "reserved-opening-action");
  const grip = makeItem("La main gantée agrippe la perche métallique, aucun doigt sur le bouton.", "", ["levels"]);
  assert.equal(borrowed(grip, wrist).length, 1);
  assert.equal(borrowed(grip, texture).length, 0);
  assert.equal(borrowed(makeItem("La perche reste en arrière-plan.", "手套佩戴", ["levels"]), wrist).length, 0);
  texture.buyingReason = "需要抓握车把或工具时，想确认掌面是否有蜂窝纹理。";
  texture.signatureVisual = "Les doigts légèrement repliés autour d'une fine barre métallique.";
  wrist.signatureVisual = "La main agrippe la perche métallique.";
  const curledAroundRail = makeItem(texture.signatureVisual, "", ["levels"]);
  assert.match(borrowed(curledAroundRail, wrist)[0]?.message || "", /第 6 套/u);
  assert.equal(borrowed(curledAroundRail, texture).length, 0);
  const railDeparture = makeItem("La main ne touche plus la barre.", "手离开金属扶手", ["levels"]);
  assert.equal(borrowed(railDeparture, wrist).length, 1);
  assert.equal(borrowed(railDeparture, wrist, { selectedRoles: ["", "", "scene-application"] }).length, 0);
  const labels = makeItem("Deux paumes à plat, avec les étiquettes « Taille standard » et « Grande taille ».", "两只掌面朝上", ["texture"]);
  assert.equal(borrowed(labels, texture).length, 1);
  assert.equal(borrowed(labels, sizing).length, 0);
  assert.equal(borrowed(labels, texture, { selectedRoles: ["", "", "variant-comparison"] }).length, 0);
  assert.equal(borrowed(makeItem("Une paume à plat avec l’étiquette « Taille standard ».", "单只掌面朝上", ["texture"]), texture).length, 0);
  const auditSamples = (prompt) => {
    const item = makeItem(prompt, "前后各一只样品", ["standard", "large"]);
    item.marketingAssignment.sourceIndex = 2;
    return auditCreationMarketingQuality({ items: [item], productInsights }, { storyboardStart: sizing })
      .issues.filter(({ code, message }) => code === "off-storyboard-evidence" && message.includes("件数"));
  };
  assert.equal(auditSamples("Deux paires de gants noirs. Seuls deux échantillons sont visibles, un par taille.").length, 1);
  assert.equal(auditSamples("Deux gants noirs visibles, un par taille, posés en profondeur.").length, 0);
});

test("two controller housings do not establish independent temperature selection", () => {
  const control = { id: "control", kind: "appearance", source: "reference",
    text: "每只手套手背近腕部各有一个黑色控制器，含圆形按键与蓝色数字屏，原图两块屏均显示55。" };
  const levels = { id: "levels", kind: "function", source: "reference", text: "控制器提供3档温度选择，标注45°C、50°C、55°C。" };
  const story = { slot: 1, sourceIndex: 2, factIds: ["control"], buyingReason: "想确认到手是一双、每只是否都有控制器。",
    opening: "后续一只手轻触另一只腕部控制器，定位部件归属。" };
  const makeFrame = (sourceIndex, title, authoredPrompt) => ({ itemId: String(sourceIndex), itemKind: "carousel", imageType: "selling-point-stack",
    title, prompt: authoredPrompt, marketingAssignment: { sourceIndex, factIds: ["control", "levels"], authoredPrompt } });
  const plan = { items: [
    makeFrame(2, "同时看左右模块", "Un écran sur chaque gant, une main portée et l’autre posée."),
    makeFrame(3, "Réglage indépendant des deux modules", "Texte « Réglage indépendant de chaque gant ». Une paire avec les deux écrans."),
  ], productInsights: { confirmedFacts: [control, levels], storyboardOpenings: [story, {
    slot: 2, signatureVisual: "Macro d’un doigt ganté appuyant sur le bouton rond.",
  }] }, marketingPlan: { suiteStrategy: {
    coreBuyingReason: story.buyingReason, primaryFactIds: ["control"],
    functionalProofs: [{ factIds: ["control", "levels"], buyerBenefit: "Les deux modules peuvent afficher des réglages différents.",
      visualEvidence: "Les deux écrans bleus sur les gants." }],
  } } };
  const issues = () => auditCreationMarketingQuality(plan, { storyboardStart: story, batchSize: 10 }).issues;
  assert.ok(issues().some(({ code, sourceIndex }) => code === "off-storyboard-evidence" && sourceIndex === 3));
  assert.ok(issues().some(({ code }) => code === "strategy-proof-unsupported"));
  const press = makeFrame(4, "Appui sur le bouton", "La pulpe de l’index touche doucement le bouton rond et l’écran affiche 55.");
  plan.items.push(press);
  assert.ok(issues().some(({ code, sourceIndex }) => code === "off-storyboard-evidence" && sourceIndex === 4));
  levels.text += " Chaque gant dispose d’un réglage indépendant.";
  assert.ok(!issues().some(({ code }) => code === "strategy-proof-unsupported"));
  assert.ok(!issues().some(({ code, sourceIndex }) => code === "off-storyboard-evidence" && sourceIndex === 3));
});

test("a second controller press repeats the evidence across image types and suite reasons", () => {
  const control = { id: "control", kind: "appearance", source: "reference", text: "每只手套手背有一个控制器和一个圆形按钮。" };
  const levels = { id: "levels", kind: "function", source: "reference", text: "标称三档温度：45°C、50°C、55°C。" };
  const build = (reason, factIds, imageType, action, prompt) => {
    const storyboardStart = { sourceIndex: 2, buyingReason: reason, factIds };
    return {
      productInsights: { confirmedFacts: [control, levels] },
      marketingPlan: { storyboardStart, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds, functionalProofs: [] } },
      items: [{ itemId: "catalog", itemKind: "carousel", imageType: "clean-catalog-main" }, {
        itemId: "opening", itemKind: "carousel", imageType, prompt,
        marketingAssignment: { sourceIndex: 2, factIds, authoredPrompt: prompt,
          creativeBrief: { action, visual_form: imageType === "detail-macro" ? "macro-evidence" : "use-scene" } },
      }],
    };
  };
  const temperature = build("确认几个温档以及怎么操作", ["control", "levels"], "detail-macro",
    "Le pouce nu appuie sur le bouton", "Macro froide. Un pouce appuie sur le bouton du contrôleur.");
  const access = build("戴着手套时是否够得到腕背圆键", ["control"], "creator-demo",
    "Une autre main appuie sur le bouton", "Dans la rue, la main opposée appuie sur le bouton au poignet.");
  const followUp = { ...access.items[1], itemId: "follow-up",
    marketingAssignment: { ...access.items[1].marketingAssignment, sourceIndex: 4 } };
  assert.ok(auditCreationMarketingQuality({ ...temperature, items: [...temperature.items, followUp] },
    { storyboardStart: temperature.marketingPlan.storyboardStart }).issues
    .some(({ code, itemId, confidence }) => code === "duplicate-task" && itemId === "follow-up" && confidence === "high"));
  const review = createCreationMarketingBatchReview();
  review.accept(temperature, "temperature");
  assert.ok(review.audit(access, "access").some(({ code }) => code === "batch-duplicate-reason"));
  const wrist = build("核对容量标称口径", ["control"], "detail-macro", "手腕微屈，控制器贴腕",
    "Le poignet est légèrement fléchi ; le contrôleur reste net. Aucun doigt ne presse le bouton, aucune pression, aucun geste de réglage.");
  wrist.marketingPlan.storyboardStart.slot = 6;
  wrist.productInsights.storyboardOpenings = [{ slot: 2, signatureVisual: temperature.items[1].prompt }];
  const wristFollowUp = { ...wrist.items[1], itemId: "wrist", marketingAssignment: { ...wrist.items[1].marketingAssignment, sourceIndex: 3 } };
  const wristIssues = (candidate) => auditCreationMarketingQuality({ ...wrist, items: [...wrist.items, candidate] },
    { storyboardStart: wrist.marketingPlan.storyboardStart, batchReview: review }).issues;
  assert.ok(!wristIssues(wristFollowUp).some(({ code, itemId }) => code === "off-storyboard-evidence" && itemId === "wrist"));
  for (const prompt of [
    "Un seul contrôleur visible, aucun doigt sur le bouton, aucun autre texte.",
    "L’index nu et le pouce nu pincent une carte d’accès. Aucun doigt n’appuie sur le bouton.",
  ]) {
    const noPress = { ...wristFollowUp, prompt,
      marketingAssignment: { ...wristFollowUp.marketingAssignment, authoredPrompt: prompt } };
    assert.ok(!wristIssues(noPress).some(({ code, itemId }) => code === "off-storyboard-evidence" && itemId === "wrist"), prompt);
  }
  const pressPrompt = "Le pouce presse le bouton. Aucun autre doigt ne presse le bouton.";
  const press = { ...wristFollowUp, prompt: pressPrompt,
    marketingAssignment: { ...wristFollowUp.marketingAssignment, authoredPrompt: pressPrompt } };
  assert.ok(wristIssues(press).some(({ code, itemId }) => code === "off-storyboard-evidence" && itemId === "wrist"));
  press.prompt = press.marketingAssignment.authoredPrompt = "Index nu en contact avec le bouton circulaire sous l’écran.";
  assert.ok(wristIssues(press).some(({ code, itemId }) => code === "off-storyboard-evidence" && itemId === "wrist"));
  const approach = build("戴着手套时是否够得到腕背圆键", ["control"], "creator-demo",
    "Le pouce dénudé s’approche du bouton", "Plan diagonal du poignet, le pouce s’approche du bouton.");
  assert.ok(review.audit(approach, "approach").some(({ code }) => code === "batch-duplicate-reason"));
  const byValues = build("确认可选温档的标称数值", ["control", "levels"], "spec-table", "三列对照可选温度",
    "Sur une carte d’information « 45 °C / 50 °C / 55 °C » avec le gant posé à droite.");
  assert.ok(!review.audit(byValues, "by-values").some(({ code }) => code === "batch-duplicate-reason"));
});

test("two layouts that confirm the same palm texture repeat the buying decision", () => {
  const fact = { id: "palm", kind: "appearance", text: "掌面有六边形蜂窝纹理，手背可见控制器与袖口拉链。" };
  const plan = (reason, imageType, action) => ({
    productInsights: { confirmedFacts: [fact] },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: [fact.id] } },
    items: [{ itemId: "main", itemKind: "carousel", imageType: "clean-catalog-main" }, {
      itemId: "opening", itemKind: "carousel", imageType, prompt: action,
      marketingAssignment: { sourceIndex: 2, factIds: [fact.id], authoredPrompt: action, creativeBrief: { action } },
    }],
  });
  const review = createCreationMarketingBatchReview();
  review.accept(plan("买家想确认掌心是否有防滑纹理，图3掌面清楚显示六边形蜂窝纹理。", "detail-macro",
    "炭黑背景下，侧光只照亮举起的单只掌面微距。"), "unica");
  const repeated = plan("买家想确认掌面是否有真实可见的防滑蜂窝纹理，图3掌面清楚显示六边形纹理。", "multi-angle",
    "两只掌面手套在浅色背景上并排，前后略错位。");
  assert.ok(review.audit(repeated, "current").some(({ code }) => code === "batch-duplicate-reason"));
  const zipper = plan("买家要确认袖口是否有拉链结构，图3掌面清楚显示六边形蜂窝纹理与拉链。", "detail-macro",
    "裸指捏住袖口拉头，裁切其余手套。");
  assert.ok(!review.audit(zipper, "zipper").some(({ code }) => code === "batch-duplicate-reason"));
});

test("temperature comparison and changing between confirmed levels answer the same buying decision", () => {
  const levels = { id: "levels", kind: "function", text: "3档温度选择：45°C、50°C、55°C；控制模块屏幕可显示当前温度值，图1和图4显示55。" };
  const facts = [levels, { id: "usage", kind: "usage", text: "通过圆形按钮选择3档温度。" }];
  const plan = (reason, factIds, imageType, action, evidence, prompt, textPolicy = "allowed") => ({
    productInsights: { confirmedFacts: facts },
    marketingPlan: { storyboardStart: { sourceIndex: 2 }, suiteStrategy: { coreBuyingReason: reason, primaryFactIds: factIds } },
    items: [{ itemId: "catalog", itemKind: "carousel", imageType: "clean-catalog-main" }, {
      itemId: imageType, itemKind: "carousel", imageType, textPolicy, prompt,
      marketingAssignment: { sourceIndex: 2, factIds, authoredPrompt: prompt, creativeBrief: { action, evidence_focus: evidence } },
    }],
  });
  const comparison = plan("一次看清45°C、50°C、55°C三档选项及当前显示值，判断哪一档适合自己", ["levels"], "comparison-proof",
    "三竖列各放同款黑手套视图，无手无按键；55°C列手套背部局部暖感", "三档标签、模块屏幕与55°C列局部暖感",
    "Cartouches « 45 °C », « 50 °C », « 55 °C » centrés au-dessus de chaque colonne.");
  const switcher = plan("确认控制器如何按下、切换并读取当前温度", ["levels", "usage"], "detail-macro",
    "左手裸露食指按压右手套圆形按钮", "按钮被压住、屏幕由55变50",
    "L’index dénudé appuie sur le bouton et l’écran passe de 55 à 50.", "none");
  const readout = plan("看清控制器当前温度读数", ["levels"], "creator-demo",
    "抬手朝向镜头，展示屏显55", "屏幕55可读", "L’écran bleu affiche 55.", "none");
  const replay = (prior, current, locked = new Set(), roles = []) => {
    const review = createCreationMarketingBatchReview();
    review.accept(prior, "prior");
    return review.audit(current, "current", locked, current.marketingPlan.storyboardStart, roles)
      .filter(({ code }) => code === "batch-duplicate-reason").map(({ itemId }) => itemId);
  };
  assert.deepEqual(replay(comparison, switcher), ["detail-macro"]);
  assert.deepEqual(replay(switcher, comparison), ["comparison-proof"]);
  assert.deepEqual(replay(comparison, readout), []);
  assert.deepEqual(replay(comparison, switcher, new Set(["detail-macro"])), []);
  assert.deepEqual(replay(comparison, switcher, new Set(), ["", "detail-macro"]), []);
  const tableOpening = structuredClone(comparison);
  tableOpening.items[1].imageType = tableOpening.items[1].itemId = "spec-table";
  assert.deepEqual(replay(switcher, tableOpening), ["spec-table"]);

  const chartPrompt = "Sur une bande à droite du gros plan, afficher « 45 °C / 50 °C / 55 °C ». Le poignet est dans l’ombre.";
  const chart = { ...comparison.items[1], itemId: "follow-up", imageType: "spec-table", prompt: chartPrompt,
    marketingAssignment: { sourceIndex: 5, factIds: ["levels"], authoredPrompt: chartPrompt } };
  const withChart = { ...switcher, items: [...switcher.items, chart] };
  const review = createCreationMarketingBatchReview();
  review.accept(comparison, "prior");
  const chartRepairs = (locked = new Set()) => review.audit(withChart, "current", locked)
    .filter(({ code, itemId }) => code === "batch-duplicate-task" && itemId === "follow-up");
  assert.equal(chartRepairs().length, 1);
  assert.equal(chartRepairs(new Set(["follow-up"])).length, 0);
});

test("automatic specification storyboard openings participate in cross-suite layout review", () => {
  const build = ({ itemId, imageType, visualForm, reason, action, framing, prompt }) => ({
    marketingPlan: {
      storyboardStart: { sourceIndex: 2 },
      selectedRoles: [],
      suiteStrategy: { coreBuyingReason: reason, primaryFactIds: ["pair"] },
    },
    items: [{ itemId: "catalog", itemKind: "carousel", imageType: "clean-catalog-main" }, {
      itemId, itemKind: "carousel", imageType, prompt,
      marketingAssignment: { sourceIndex: 2, factIds: ["pair"], authoredPrompt: prompt,
        creativeBrief: { action, framing, visual_form: visualForm } },
    }],
  });
  const prior = build({
    itemId: "pair-opening", imageType: "generic-hero", visualForm: "product-photograph",
    reason: "确认一双手套的左右件配置",
    action: "两只黑手套背面朝上、袖口朝外并排", framing: "整对平铺入镜",
    prompt: "Flat lay, a pair of black gloves side by side, backs facing up on a dark surface.",
  });
  const current = build({
    itemId: "capacity-opening", imageType: "spec-table", visualForm: "information-layout",
    reason: "确认3000mAh没有注明按件还是按套",
    action: "一双黑手套置右，控制器可见但不与数字相连", framing: "大景，右侧实物左侧留白",
    prompt: "Plan large, a pair of black gloves is placed on the right, both gloves backs up, with whitespace at left.",
  });
  const review = createCreationMarketingBatchReview();
  review.accept(prior, "prior");
  const repeated = review.audit(current, "current");
  assert.ok(repeated.some(({ code, itemId }) => code === "batch-duplicate-task" && itemId === "capacity-opening"));
  assert.deepEqual(review.audit(current, "locked", new Set(["capacity-opening"])), []);
  assert.deepEqual(review.audit(current, "manual", new Set(), current.marketingPlan.storyboardStart, ["", "spec-table"]), []);

  const sizing = build({
    itemId: "sizing-opening", imageType: "dimension-fit", visualForm: "information-layout",
    reason: "根据已知长宽选择标准或加大尺码",
    action: "deux gants verticaux côte à côte, dos vers l’objectif",
    framing: "plan produit entier avec lignes de mesure",
    prompt: "Deux gants noirs dressés verticalement côte à côte, un Standard à gauche, un Grand à droite, dos vers l’objectif.",
  });
  const dualControl = build({
    itemId: "control-opening", imageType: "generic-hero", visualForm: "functional-render",
    reason: "确认一双的每只手套各有控制器",
    action: "两只手套对称平放，手背朝镜头",
    framing: "整双同面平铺，底部留文案位",
    prompt: "Deux gants noirs posés à plat côte à côte, dos vers l’objectif, symétriques, chaque contrôleur au poignet visible.",
  });
  for (const [earlier, later] of [[sizing, dualControl], [dualControl, sizing]]) {
    const comparison = createCreationMarketingBatchReview();
    comparison.accept(earlier, "earlier");
    assert.deepEqual(comparison.audit(later, "later").map(({ code, itemId }) => [code, itemId]),
      [["batch-duplicate-task", later.items[1].itemId]]);
  }

  const frenchSizing = build({
    itemId: "french-sizing", imageType: "dimension-fit", visualForm: "information-layout",
    reason: "选择标准码还是加大码",
    action: "两码各一只，腕口底边对齐", framing: "两码水平对照",
    prompt: "Une paire de gants noirs est disposée à plat, dos vers le haut : un exemplaire standard à gauche, un exemplaire plus grand à droite.",
  });
  const frenchCapacity = build({
    itemId: "french-capacity", imageType: "spec-table", visualForm: "product-photograph",
    reason: "核对标称容量适用口径",
    action: "paire posée en bas à droite", framing: "large réserve en haut à gauche",
    prompt: "Une paire de gants noirs est posée en bas à droite sur un fond gris clair, dos vers le haut. Texte « Capacité 3000 mAh ».",
  });
  const frenchReview = createCreationMarketingBatchReview();
  frenchReview.accept(frenchSizing, "sizing");
  assert.deepEqual(frenchReview.audit(frenchCapacity, "capacity").map(({ code, itemId }) => [code, itemId]),
    [["batch-duplicate-task", "french-capacity"]]);
  frenchCapacity.items[1].marketingAssignment.creativeBrief.action = "paire décalée en hauteur";
  frenchCapacity.items[1].marketingAssignment.authoredPrompt = frenchCapacity.items[1].prompt =
    "Une paire de gants noirs est posée en bas à droite, dos vers le haut. Les deux pièces sont décalées en hauteur.";
  assert.deepEqual(frenchReview.audit(frenchCapacity, "capacity"), []);

  const staggeredSizing = build({
    itemId: "staggered-sizing", imageType: "dimension-fit", visualForm: "information-layout",
    reason: "根据已知长宽选择标准或加大尺码",
    action: "两只手套手背朝镜头，高低错落",
    framing: "斜向前后构图",
    prompt: "Deux gants noirs décalés en hauteur, dos vers l’objectif, avec les lignes de mesure.",
  });
  const comparison = createCreationMarketingBatchReview();
  comparison.accept(dualControl, "control");
  assert.deepEqual(comparison.audit(staggeredSizing, "sizing"), []);
});

test("parameter-copy repair omits a conflicting follow-up cue from the shared storyboard", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const storyboard = {
    slot: 1, buying_reason: "对照三档温度选出合适的档位", fact_ids: ["levels", "heat"],
    signature_visual: "正面特写控制器，旁边列出45°C、50°C、55°C。",
    opening: "先看控制器，再在后续信息图复列45/50/55小字。",
  };
  input.productInsights.confirmed_facts.push({ id: "levels", kind: "function", source: "reference", text: "提供3个温度选择：45°C、50°C、55°C。", reference_indexes: [1] });
  input.productInsights.confirmed_facts.push({ id: "stability", kind: "function", source: "reference", text: "资料标注内置恒温芯片。", reference_indexes: [1] });
  input.productInsights.storyboard_openings = [storyboard];
  Object.assign(input, { analysisValidated: true, marketingBatchId: "repeat-parameter-repair", marketingBatchPosition: 1 });
  Object.assign(payload.suite_strategy, { core_buying_reason: storyboard.buying_reason, primary_fact_ids: storyboard.fact_ids });
  const repairedStrategy = { ...structuredClone(payload.suite_strategy), core_buying_reason: "出门前核对腕背模块位置", primary_fact_ids: ["control"] };
  payload.suite_strategy.functional_proofs.push({ fact_ids: ["stability"], buyer_benefit: "温度稳定", visual_evidence: "让实体控制器的单帧读数证明恒温" });
  payload.items[0].image_type = "clean-catalog-main";
  payload.items[1].prompt = storyboard.signature_visual + payload.items[1].prompt;
  payload.items[1].fact_ids.push("levels");
  const duplicate = payload.items[3];
  Object.assign(duplicate, { image_type: "selling-point-stack", fact_ids: ["levels"], prompt: "在商品旁新增“45°C、50°C、55°C”三档选择标签。" });
  Object.assign(duplicate.creative_brief, { visual_form: "information-layout", text_density: "structured" });
  const corrected = structuredClone(duplicate);
  Object.assign(corrected, { image_type: "detail-macro", fact_ids: ["control"], prompt: "从侧面近拍真实控制器上的圆形按钮和屏显55，突出手指接触的位置。" });
  Object.assign(corrected.creative_brief, { visual_form: "macro-evidence", text_density: "none", action: "近拍真实圆形按键和屏显" });
  const contexts = [];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    contexts.push(context);
    return response(context.repair_request ? { suite_strategy: repairedStrategy, items: [corrected] } : payload);
  } });
  assert.equal(contexts.length, 2, JSON.stringify(plan.marketingPlan.quality));
  assert.equal(contexts[0].storyboard_start.opening, storyboard.opening);
  assert.equal(contexts[1].storyboard_start.opening, undefined);
  assert.equal(contexts[1].storyboard_start.signatureVisual, storyboard.signature_visual);
  assert.deepEqual(new Set(contexts[1].repair_request.issues.map(({ code }) => code)), new Set(["duplicate-setting-copy", "strategy-proof-unsupported"]));
  assert.ok(contexts[1].repair_request.accepted_items.some((item) => item.action && item.evidence_focus));
  assert.deepEqual(plan.marketingPlan.quality.issues, []);
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, storyboard.buying_reason);
  assert.deepEqual(plan.marketingPlan.suiteStrategy.primaryFactIds, storyboard.fact_ids);
  assert.match(plan.items[3].prompt, /屏显55/);
});

test("an isolated repeated capacity caption cannot reach generation after two unsuccessful repairs", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const storyboard = {
    slot: 1, buying_reason: "确认资料的电池容量和标称口径", fact_ids: ["battery", "heat"],
    signature_visual: "一只手套斜向入镜，画边裁去指尖。",
    opening: "容量只在标志图说明，下一张近拍真实手套结构。",
  };
  Object.assign(input, { analysisValidated: true, marketingBatchId: "capacity-copy-guard", marketingBatchPosition: 1 });
  input.productInsights.storyboard_openings = [storyboard];
  Object.assign(payload.suite_strategy, { core_buying_reason: storyboard.buying_reason, primary_fact_ids: storyboard.fact_ids });
  payload.items[0].image_type = "clean-catalog-main";
  payload.items[1].prompt = storyboard.signature_visual + payload.items[1].prompt + "在画布留白写“标称 3000 mAh，按件或按套未注明”。";
  const duplicate = payload.items[2];
  duplicate.fact_ids.push("battery");
  duplicate.prompt = "斜向近摄手套腕口，保留 HOT 印字和实物屏显 55。画布右侧写“电池容量 3000 mAh”。";
  duplicate.creative_brief.text_density = "minimal";
  const calls = [];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    const context = contextOf(init);
    calls.push(context);
    return response(context.repair_request ? {
      suite_strategy: payload.suite_strategy,
      items: context.repair_request.target_item_ids.map((id) => payload.items.find((item) => item.item_id === id)),
    } : payload);
  } });
  assert.equal(calls.length, 3);
  assert.ok(calls[2].repair_request.issues.some(({ code, itemId }) => code === "duplicate-capacity-copy" && itemId === duplicate.item_id));
  assert.deepEqual(plan.marketingPlan.quality.captionCorrections, [{ itemId: duplicate.item_id, sourceIndex: 3 }]);
  assert.equal(plan.imageCount, 4);
  assert.match(plan.items[1].prompt, /3000 mAh/);
  assert.match(plan.items[2].prompt, /HOT 印字和实物屏显 55/);
  assert.doesNotMatch(plan.items[2].prompt, /3000\s*mAh/);
  assert.equal(plan.items[2].textPolicy, "none");
});

test("an assigned storyboard repairs the drifted reason and actual signature image only", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const storyboard = { slot: 1, buying_reason: "下单前确认腕口缝线的样式", signature_visual: "手套腕口靠在针织边沿，俯拍两种织物的接触处，侧光凸显缝线。",
    opening: "先看手背外形，再演示有据的加热功能。", fact_ids: ["appearance"] };
  input.analysisValidated = true;
  input.marketingBatchId = "storyboard-test";
  input.marketingBatchPosition = 1;
  input.productInsights.storyboard_openings = [storyboard];
  input.selectedRoles = ["", "", "", "scene"];
  // The signature shares a slot with independent function evidence in this short fixture.
  const corrected = structuredClone(payload.items[1]);
  corrected.prompt = storyboard.signature_visual + corrected.prompt;
  const strategy = { ...payload.suite_strategy, core_buying_reason: storyboard.buying_reason, primary_fact_ids: ["appearance"] };
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    const body = JSON.parse(init.body);
    const context = contextOf(init);
    assert.equal(context.storyboard_start.sourceIndex, 2);
    assert.equal(context.storyboard_start.signatureVisual, storyboard.signature_visual);
    if (calls === 1) {
      assert.match(body.input[0].content[0].text, /prompt 首句逐字复制 signatureVisual/);
      return response(payload);
    }
    assert.deepEqual(context.repair_request.target_item_ids, ["ai-2"]);
    assert.deepEqual(new Set(context.repair_request.issues.map(({ code }) => code)), new Set(["storyboard-reason", "storyboard-signature"]));
    return response({ suite_strategy: strategy, items: [corrected] });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.marketingPlan.suiteStrategy.coreBuyingReason, storyboard.buying_reason);
  assert.ok(plan.items[1].marketingAssignment.authoredPrompt.startsWith(storyboard.signature_visual));
  assert.ok(plan.items[1].prompt.includes(storyboard.signature_visual));
  assert.match(plan.items[1].prompt, /VISIBLE PRODUCT SURFACES:.*hidden in a palm-only or front-only view/u);
  assert.equal(buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) }).items[1].prompt, plan.items[1].prompt);
  assert.equal(plan.marketingPlan.quality.functionalCoverage.covered, true);
  assert.equal(plan.marketingPlan.quality.issues.length, 0);
  const original = applyCreationMarketingPlan(buildCreationPlan(input), payload, {
    count: 4, referenceCount: 1, primaryIndex: 1, creativeAgent: plan.marketingPlan.creativeAgent, selectedRoles: input.selectedRoles,
    storyboardStart: { sourceIndex: 2 },
  });
  for (const index of [0, 2, 3]) assert.equal(plan.items[index].prompt, original.items[index].prompt);
});

test("unresolved strategy references become visible advice while valid images remain usable", async () => {
  const { input, payload } = marketingPlanFixture(4);
  payload.suite_strategy.primary_fact_ids = ["invented-temperature"];
  const events = [];
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, onProgress: (event) => events.push(event), fetchImpl: async () => {
    calls += 1;
    return response(calls === 1 ? payload : { suite_strategy: payload.suite_strategy, items: [] });
  } });
  assert.equal(plan.marketingPlan.quality.repairRounds, 2);
  assert.equal(plan.marketingPlan.quality.status, "warning");
  assert.equal(plan.marketingPlan.suiteStrategy, null);
  assert.ok(plan.warnings.some((warning) => /invented-temperature/.test(warning.message)));
  assert.equal(calls, 3);
  assert.equal(events.at(-1).stage, "complete");
});

test("an empty initial suite still fails instead of being accepted as strategy repair", async () => {
  const { input, payload } = marketingPlanFixture(4);
  let calls = 0;
  await assert.rejects(requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => {
    calls += 1;
    return response({ suite_strategy: payload.suite_strategy, items: [] });
  } }), /缺少非空 items/);
  assert.equal(calls, 2);
});

test("strategy-only repair accepts streamed output without accepting an empty initial suite", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const initial = structuredClone(payload);
  initial.suite_strategy.core_buying_reason = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => {
    calls += 1;
    if (calls === 1) return response(initial);
    const text = JSON.stringify({ suite_strategy: payload.suite_strategy, items: [] });
    return new Response(`event: response.output_text.done\ndata: ${JSON.stringify({ type: "response.output_text.done", text })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.items.length, 4);
  assert.equal(plan.marketingPlan.quality.issues.length, 0);
});

test("strategy and image issues are repaired within the same two-round budget", async () => {
  const { input, payload } = marketingPlanFixture(4);
  const initial = structuredClone(payload);
  initial.suite_strategy.primary_fact_ids = ["invented-temperature"];
  initial.items[1].creative_brief.effect_visual = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return response(initial);
    const context = contextOf(init);
    assert.equal(context.repair_request.round, calls - 1);
    assert.deepEqual(context.repair_request.target_item_ids, ["ai-2"]);
    assert.equal(context.repair_request.accepted_items.length, 3);
    return response({ suite_strategy: payload.suite_strategy, items: [calls === 2 ? initial.items[1] : payload.items[1]] });
  } });
  assert.equal(calls, 3);
  assert.equal(plan.marketingPlan.quality.repairRounds, 2);
  assert.equal(plan.marketingPlan.quality.issues.length, 0);
});

test("strategy-only repair works when every adjustable image is locked", async () => {
  const { input, payload } = marketingPlanFixture(4);
  input.selectedRoles = ["hero", "effect-comparison", "product-detail", "scene"];
  const base = buildCreationPlan(input);
  input.platformItemOverrides = base.items.map((item) => ({ slotKey: item.slotKey, imageType: payload.items[item.slotIndex - 1].image_type, prompt: payload.items[item.slotIndex - 1].prompt }));
  const locked = buildCreationPlan(input).items.filter((item) => item.contentAssignment?.kind === "manual");
  for (const item of locked) {
    const row = payload.items[item.slotIndex - 1];
    row.item_id = item.itemId;
    row.image_type = item.imageType;
    row.prompt = item.prompt;
  }
  const initial = structuredClone(payload);
  initial.suite_strategy.core_buying_reason = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return response(initial);
    const context = contextOf(init);
    assert.equal(context.repair_request.strategy_only, true);
    assert.equal(context.locked_items.length, input.platformItemOverrides.length);
    assert.equal(context.repair_request.accepted_items.length, 4);
    return response({ suite_strategy: payload.suite_strategy, items: [] });
  } });
  assert.equal(calls, 2);
  for (const item of locked) assert.equal(plan.items.find((entry) => entry.itemId === item.itemId).prompt, item.prompt);
});

test("appearance-only products repair erroneous functional strategy without inventing a function", async () => {
  const input = { productName: "装饰摆件", productDescription: "圆形木质外观", skuGenerationEnabled: false, imageCount: 1, analysisValidated: true,
    productInsights: { confirmed_facts: [{ id: "look", text: "圆形木质外观", kind: "appearance", source: "user", reference_indexes: [] }] } };
  const { payload } = marketingPlanFixture(1);
  const item = { ...payload.items[0], fact_ids: ["look"], audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], reference_indexes: [],
    prompt: "在展示桌上拍摄完整圆形木质摆件，突出有依据的外形与材质。",
    creative_brief: { ...payload.items[0].creative_brief, visual_form: "product-photograph", effect_visual: "" } };
  const strategy = { core_buying_reason: "圆形木质外观带来的装饰价值", primary_fact_ids: ["look"], functional_proofs: [] };
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return response({ suite_strategy: { ...strategy, functional_proofs: [{ fact_ids: ["look"], buyer_benefit: "装饰", visual_evidence: "外观" }] }, items: [item] });
    const context = contextOf(init);
    assert.equal(context.repair_request.strategy_only, true);
    assert.deepEqual(context.quality_requirements.primaryFunctionFactIds, []);
    return response({ suite_strategy: strategy, items: [] });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.marketingPlan.quality.functionalCoverage.required, false);
  assert.deepEqual(plan.marketingPlan.suiteStrategy.functionalProofs, []);
  assert.ok(plan.items[0].prompt.startsWith(item.prompt));
});

test("cancelling strategy repair prevents further model requests", async () => {
  const { input, payload } = marketingPlanFixture(4);
  payload.suite_strategy.core_buying_reason = "";
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(requestCreationMarketingPlan({ input, referenceImages, config, signal: controller.signal,
    onProgress: (event) => { if (event.stage === "reviewing") controller.abort(); },
    fetchImpl: async () => { calls += 1; return response(payload); },
  }), { name: "AbortError" });
  assert.equal(calls, 1);
});
