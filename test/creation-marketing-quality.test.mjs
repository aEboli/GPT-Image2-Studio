import test from "node:test";
import assert from "node:assert/strict";
import { buildCreationPlan } from "../lib/creation-planner.mjs";
import { applyCreationMarketingPlan } from "../lib/creation-marketing-plan.mjs";
import { assignCreationIndependentRenderFocus, buildCreationMarketingQualityRequirements, auditCreationMarketingQuality, createCreationMarketingBatchReview, finalizeCreationMarketingQuality, showsPhoneInAction } from "../lib/creation-marketing-quality.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";
import { requestCreationMarketingPlan } from "../lib/creation-marketing-agent.mjs";
import { applyCreationPlanEvidenceRequirements, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import { normalizeCreationSetManifest } from "../lib/creation-store.mjs";
import { buildCreationRepairPlan } from "../lib/creation-repair.mjs";
import { REFERENCE_ANALYSIS_LANGUAGE_OPTIONS } from "../lib/reference-analysis-language.mjs";

function draft(count = 4) {
  const { input, payload } = marketingPlanFixture(count);
  payload.suite_strategy = {
    core_buying_reason: "用有依据的加热功能回应冬季手部温暖需求",
    primary_fact_ids: ["heat"],
    functional_proofs: [{ fact_ids: ["heat", "battery", "runtime"], buyer_benefit: "主动加热带来温暖", visual_evidence: "完整手套表面叠加半透明暖色热流示意，保留真实布料，示意不是热成像测量" }],
  };
  payload.items.forEach((item, index) => {
    item.marketing_goal = ["记住主购买理由", "看见加热作用", "核对掌心细节", "理解指尖操作"][index];
    item.creative_brief = {
      purpose: item.marketing_goal, scene: "当前商品适用环境", action: ["完整商品陈列", "手套处于加热状态", "近距离观察掌心补片", "指尖操作手机"][index],
      framing: ["完整产品留白", "一个完整手套主体上的功能效果", "局部微距", "操作中的手部近景"][index],
      evidence_focus: ["商品整体外观", "加热芯片的已确认功能", "掌心灰色纹理", "露出指尖结构"][index],
      visual_form: ["product-photograph", "functional-render", "macro-evidence", "use-scene"][index],
      text_density: ["minimal", "minimal", "none", "minimal"][index],
      new_information: ["整体身份与主购买理由", "加热作用如何转为温暖收益", "补片的可见质感", "使用设备时的指尖关系"][index],
      effect_visual: index === 1 ? "完整手套表面半透明暖色热流示意，表示加热带来的温暖，不是热成像实测" : "",
    };
  });
  payload.items[1].image_type = "comparison-proof";
  payload.items[1].fact_ids = ["heat", "battery", "runtime"];
  payload.items[1].selling_point_ids = ["heat-benefit"];
  payload.items[1].pain_point_ids = [];
  payload.items[1].recommendation_ids = [];
  payload.items[1].audience_ids = [];
  payload.items[1].prompt = "以一个完整手套主体展示加热功能：完整手套表面半透明暖色热流示意，表示加热带来的温暖，不是热成像实测。保留真实布料、控制器与原有数字，不展示未知内部线路，不补造温度、续航或发热区域。";
  return { input, payload, plan: applyCreationMarketingPlan(buildCreationPlan(input), payload, { count, referenceCount: 1, primaryIndex: 1 }) };
}

test("heated gloves require the actual heating fact, not just finger operation", () => {
  const { plan } = draft();
  const requirements = buildCreationMarketingQualityRequirements(plan);
  assert.ok(requirements.primaryFunctionFactIds.includes("heat"));
  assert.equal(auditCreationMarketingQuality(plan).issues.length, 0);
  plan.items[1].marketingAssignment.factIds = ["fingers"];
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"));
});

test("captioned renders count independently of total slots and protected work keeps its place", () => {
  const { plan } = draft();
  const [hero, fusion, first, second] = plan.items;
  const assign = (item, functional_role, focus_fact_id, typography, effect_visual, copy) => {
    item.textPolicy = "concise";
    const assignment = item.marketingAssignment;
    Object.assign(assignment.creativeBrief, { functional_role, focus_fact_id, typography, effect_visual,
      visual_form: "functional-render", text_density: "structured" });
    assignment.factIds = [focus_fact_id];
    item.prompt = assignment.authoredPrompt = effect_visual + '。画布文字：“' + copy + '”。' + typography;
  };
  assign(fusion, "fusion", "heat", "左上角粗字标题，下方用细体写热量说明", "半透明橙色热流覆盖手套外层布面且保留纤维细节", "主动加热");
  assign(first, "independent", "heat", "右边栏竖排短标题，底部对齐效果说明", "用暖色光带表现手套在弯曲时仍能看到的外表热效", "弯曲状态");
  assign(second, "independent", "fingers", "居中底栏使用圆体字，副文靠右单行", "在实际接触位置用定向光照亮指尖和按钮之间的接触状态", "露出指尖");
  const options = { functionalRenderSlots: [3, 4], lockedItems: [{ item_id: fusion.itemId }] };
  const full = auditCreationMarketingQuality(plan, options);
  assert.deepEqual(full.functionalRenders.accepted.map(({ itemId }) => itemId), [fusion.itemId, first.itemId, second.itemId]);
  assert.deepEqual(full.functionalRenders.missing, []);
  assert.equal(full.functionalCoverage.covered, true);
  assert.ok(!full.functionalRenders.accepted.some(({ itemId }) => itemId === hero.itemId));

  first.marketingAssignment.creativeBrief.action = "拇指按下手套控制器";
  second.marketingAssignment.creativeBrief.action = "侧视裸指按压圆形按钮";
  const repeatedAction = auditCreationMarketingQuality(plan, options);
  assert.ok(repeatedAction.issues.some(({ code, itemId, similarItemId, functionalRole }) =>
    code === "functional-render-repeated-action" && itemId === second.itemId && similarItemId === first.itemId && functionalRole === "independent"));
  second.marketingAssignment.creativeBrief.action = "食指露出后捏住牵引绳";
  assert.ok(!auditCreationMarketingQuality(plan, options).issues.some(({ code }) => code === "functional-render-repeated-action"));

  assign(second, "independent", "fingers", "居中底栏使用圆体字，副文靠右单行", "在实际接触位置用定向光照亮指尖和按钮之间的接触状态", "耐受 −20 °C");
  const badCopy = auditCreationMarketingQuality(plan, options);
  assert.deepEqual(badCopy.functionalRenders.missing, ["independent"]);
  assert.ok(badCopy.issues.some(({ code, itemId }) => code === "functional-render-unconfirmed-copy" && itemId === second.itemId));
  assert.ok(badCopy.issues.some(({ code, itemId }) => code === "functional-render-missing" && itemId === second.itemId));

  assign(second, "independent", "fingers", "居中底栏使用圆体字，副文靠右单行", "在实际接触位置用定向光照亮指尖和按钮之间的接触状态", "Pouce et index dégagés");
  second.marketingAssignment.authoredPrompt += '。小字：“Téléphone hors cadre”。';
  second.prompt = second.marketingAssignment.authoredPrompt;
  const stageCopy = auditCreationMarketingQuality(plan, options);
  assert.deepEqual(stageCopy.functionalRenders.missing, ["independent"]);
  assert.ok(stageCopy.issues.some(({ code, itemId }) => code === "functional-render-staging-copy" && itemId === second.itemId));

  plan.productInsights.confirmedFacts.push({ id: "nominal-stability", kind: "function", source: "reference", referenceIndexes: [1],
    text: "图 1 厂商标称恒温。" });
  assign(second, "independent", "nominal-stability", "右侧下方细体标题加单行说明", "蓝色屏显亮出当前读数并保留实体控制器轮廓", "Température constante selon le fabricant");
  const nominalFocus = auditCreationMarketingQuality(plan, options);
  assert.deepEqual(nominalFocus.functionalRenders.missing, ["independent"]);
  const repair = nominalFocus.issues.find(({ code, itemId }) => code === "functional-render-missing" && itemId === second.itemId);
  assert.ok(repair.allowedFocusFactIds.includes("fingers"));
  assert.ok(!repair.allowedFocusFactIds.includes("nominal-stability"));
  assert.ok(repair.allowedFocusFactIds.indexOf("fingers") < repair.allowedFocusFactIds.indexOf("heat"));

  fusion.marketingAssignment.creativeBrief.typography = "";
  fusion.marketingAssignment.creativeBrief.effect_visual = "";
  const openingRepair = auditCreationMarketingQuality(plan, { functionalRenderSlots: [2, 3, 4], storyboardStart: { sourceIndex: 2, factIds: [] } });
  assert.ok(openingRepair.issues.some(({ code, itemId, functionalRole }) => code === "functional-render-missing"
    && itemId === fusion.itemId && functionalRole === "fusion"));

  const noSlots = auditCreationMarketingQuality(plan, { ...options, functionalRenderSlots: [] });
  assert.ok(noSlots.issues.some(({ code, itemId, message }) => code === "functional-render-missing" && !itemId && message.includes("图位不足")));
  assert.equal(plan.items.length, 4);
});

test("paired heated gloves require a visible untreated comparison in automatic fusion images", () => {
  const { plan } = draft();
  plan.productInsights.confirmedFacts = plan.productInsights.confirmedFacts.filter(({ id }) => !["battery", "runtime"].includes(id));
  const fusion = plan.items[1];
  fusion.textPolicy = "concise";
  const assignment = fusion.marketingAssignment;
  plan.productInsights.confirmedFacts.find(({ id }) => id === "heat").text = "图2标称五指与手背发热。";
  plan.productInsights.confirmedFacts.push({ id: "pair", kind: "appearance", source: "reference", referenceIndexes: [1],
    text: "黑色五指手套一双，左右各一只。" });
  assignment.factIds = ["heat"];
  const effect = "Remplissage translucide corail sur les cinq doigts et le dos de la main, dans le contour du tissu.";
  const typography = "Bloc à gauche, titre sans-serif condensé et lignes de détail alignées.";
  Object.assign(assignment.creativeBrief, { functional_role: "fusion", focus_fact_id: "heat", typography,
    effect_visual: effect, visual_form: "functional-render", text_density: "structured",
    action: "Un gant dos visible, cinq doigts écartés.", framing: "Gant unique centré, légende à gauche, second gant hors cadre." });
  const setPrompt = (pose) => {
    fusion.prompt = assignment.authoredPrompt = `${pose} ${effect} ${typography} Titre « Chaleur sur les cinq doigts et le dos de la main ».`;
  };
  const options = { functionalRenderSlots: [2, 3, 4] };
  setPrompt("Un gant noir unique, dos de la main face caméra. Le second gant reste hors cadre.");
  const rejected = auditCreationMarketingQuality(plan, options);
  assert.ok(rejected.issues.some(({ code, itemId, functionalRole }) => code === "functional-render-missing"
    && itemId === fusion.itemId && functionalRole === "fusion"));
  assert.ok(!rejected.functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId));
  assert.ok(auditCreationMarketingQuality(plan, { ...options, lockedItems: [{ item_id: fusion.itemId }] })
    .functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId));

  assignment.creativeBrief.action = "Deux gants de la même paire, un gant en usage, l’autre gant posé à plat.";
  assignment.creativeBrief.framing = "Les deux gants sont visibles, en diagonale, avec une colonne de texte à gauche.";
  setPrompt("Un gant noir unique, dos de la main face caméra.");
  assert.ok(!auditCreationMarketingQuality(plan, options).functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId));
  for (const comparison of ["L’autre gant repose à gauche sans coloration.", "Le gant posé à gauche reste sans coloration.",
    "Le gant de droite reste naturel.", "Le gant suspendu reste non coloré.",
    "Le gant droit reste entièrement noir, sans lavis ni effet.",
    "Le gant arrière droit reste noir, matière d'origine, aucun effet.",
    "L’autre gant reste noir mat.",
    "Le gant naturel à droite reste sans effet coloré, avec le pouce et l’index dégagés.",
    "Le gant porté à droite reste noir naturel, sans teinte.",
    "Le gant arrière reste noir mat, sans effet.",
    "Le gant témoin reste non coloré.",
    "Le gant opposé reste noir sans effet."]) {
    setPrompt(`Deux gants dans un même plan. Le gant droit dos visible montre le remplissage. ${comparison}`);
    assert.ok(auditCreationMarketingQuality(plan, options).functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId), comparison);
  }
  setPrompt("Le gant gauche est porté, avant-bras hors cadre. Le gant droit reste noir naturel, sans effet.");
  assert.ok(auditCreationMarketingQuality(plan, options).functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId));
  for (const pose of [
    "Le gant avant gauche remplit le cadre. Le gant arrière droit, noir et sans effet, reste hors cadre.",
    "Le gant avant est seul dans le cadre. Le gant arrière reste noir mat mais hors cadre.",
    "Seul le gant chauffant remplit le cadre. Texte « Le gant opposé reste noir sans effet ».",
  ]) {
    setPrompt(pose);
    assert.ok(!auditCreationMarketingQuality(plan, options).functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId), pose);
  }
});

test("English fusion recognizes evidence and comparison wording from the fencing batch", () => {
  const { plan } = draft();
  plan.targetLanguage = "en";
  plan.productInsights.primaryFunctionFactIds = ["heat"];
  plan.productInsights.confirmedFacts = [
    ["pair", "appearance", "主图为一双黑色手套。", [1]],
    ["heat", "function", "图片标注内置加热芯片、五指和手背加热、3000mAh 电池。", [4]],
    ["fingers", "usage", "拇指和食指可露出，用于操作手机。", [3, 5]],
  ].map(([id, kind, text, referenceIndexes]) => ({ id, kind, text, source: "reference", referenceIndexes }));
  const item = plan.items[1];
  item.textPolicy = "concise";
  const assignment = item.marketingAssignment;
  assignment.factIds = ["heat", "fingers"];
  const effect = "A semi-transparent amber fill follows the back of the glove and all five closed fingertips.";
  const typography = "Condensed headline above the gloves, short supporting lines on the right.";
  Object.assign(assignment.creativeBrief, { functional_role: "fusion", focus_fact_id: "heat", effect_visual: effect,
    typography, visual_form: "functional-render", text_density: "structured" });
  const options = { functionalRenderSlots: [2, 3, 4] };
  const render = (comparison, heat, screen, chip) => {
    item.prompt = assignment.authoredPrompt = `${effect} ${comparison} ${typography} On-image copy: "${heat}". "${screen}". "${chip}". "3000mAh".`;
    return auditCreationMarketingQuality(plan, options);
  };
  const variations = [
    ["The second glove stays matte black with no heat effect.", "Nominal back-of-hand and five-finger heat zone.",
      "Flip thumb and index covers for phone use.", "Built-in heating chip (manufacturer information)"],
    ["The other glove lies lower, original black with no fill or glow.", "Nominal heat zone: back + five fingers",
      "Flip thumb & index for phone use", "Built-in heating chip (manufacturer-stated)"],
    ["The paired glove lies palm-up, matte black original with no glow and natural material.", "Heat across the back and five fingers",
      "Thumb + index tips fold open for phone use", "Built-in heating chip (manufacturer-labeled)"],
    ["The paired glove stays matte black with no heat.", "Five-Finger & Back-of-Hand Heat",
      "Flip-back thumb & index for phone use", "Built-in heating chip (manufacturer-labeled)"],
  ];
  for (const variation of variations) {
    const quality = render(...variation);
    assert.ok(quality.functionalRenders.accepted.some(({ itemId }) => itemId === item.itemId),
      JSON.stringify(quality.issues.filter(({ itemId }) => itemId === item.itemId)));
  }
  const [comparison, heat, screen, chip] = variations[3];
  const missingFusion = (quality) => quality.issues.find(({ itemId, code }) => itemId === item.itemId && code === "functional-render-missing");
  assert.match(missingFusion(render(`${comparison} The paired glove remains off-frame.`, heat, screen, chip)).message, /画外/u);
  assert.ok(missingFusion(render(comparison, "Four-Finger & Back-of-Hand Heat", "Phone-friendly gloves", "Built-in heating chip"))
    .missingFusionInformation.length >= 3);
});

test("German fusion reports incomplete coverage without disabling the frame", () => {
  const { plan } = draft();
  plan.targetLanguage = "de";
  plan.productInsights.primaryFunctionFactIds = ["settings"];
  plan.productInsights.confirmedFacts = [
    ["pair", "appearance", "主图展示一双黑色手套。", [12]],
    ["settings", "function", "三档加热温度设定为45°C、50°C、55°C。", [3, 8]],
    ["heat", "function", "五指与手背区域可加热，图片标注Built-in Heating Chip。", [6, 9]],
    ["runtime", "function", "45°C下最长约6小时，55°C下约3小时。", [1, 3]],
    ["battery", "function", "标注3000mAh；未注明按件或按套。", [5, 9]],
    ["fingers", "usage", "拇指与食指可翻开，裸露指尖用于使用手机。", [10]],
    ["riding", "usage", "资料标注充电后佩戴冬季骑行，适用于电动滑板车、摩托车和自行车。", [7]],
  ].map(([id, kind, text, referenceIndexes]) => ({ id, kind, text, source: "reference", referenceIndexes }));
  const item = plan.items[1];
  const assignment = item.marketingAssignment;
  const effect = "Durchgehende halbtransparente Wärmezonen auf dem Handrücken und allen fünf geschlossenen Fingern bis zu den Fingerspitzen.";
  Object.assign(assignment.creativeBrief, {
    functional_role: "fusion", focus_fact_id: "settings", typography: "Titel über dem Produkt, kompakte Zeilen links und rechts.",
    effect_visual: effect, visual_form: "functional-render", text_density: "structured",
  });
  const options = { functionalRenderSlots: [2, 3, 4] };
  const render = (copy) => {
    item.prompt = assignment.authoredPrompt = `Zwei Handschuhe liegen auf Schnee. Der linke Handschuh bleibt im Originalton ohne Wärmeeffekt. ${effect} ${copy.map((line) => `Text „${line}“.`).join(" ")}`;
  };
  assignment.factIds = ["settings", "runtime", "battery", "fingers", "heat"];
  render(["Wärme in drei Stufen", "45 °C · 50 °C · 55 °C", "Bis zu ca. 6 h bei 45 °C, ca. 3 h bei 55 °C",
    "3000-mAh-Akku", "Daumen und Zeigefinger offen fürs Smartphone"]);
  assert.equal(buildCreationMarketingQualityRequirements(plan, { functionalRenders: true }).primaryFunctionFactIds[0], "heat");
  const quality = auditCreationMarketingQuality(plan, options);
  const issue = quality.issues.find(({ code, itemId, functionalRole }) => code === "functional-render-missing"
    && itemId === item.itemId && functionalRole === "fusion");
  assert.deepEqual(new Set(issue?.factIds), new Set(["heat", "battery", "riding"]));
  assert.match(issue.message, /参考图 6、9/);
  assert.match(issue.message, /参考图 7/);
  const result = applyCreationPlanEvidenceRequirements(finalizeCreationMarketingQuality(plan, quality, options));
  assert.equal(result.marketingPlan.validation.pendingCount, 0);
  assert.deepEqual(result.marketingPlan.quality.blockedItemIds, []);
  assert.ok(result.warnings.some(({ code, itemId }) => code === "marketing-quality-functional-render-missing" && itemId === item.itemId));
  assert.equal(result.items[1].slotIndex, item.slotIndex);
  assert.equal(result.imageCount, 4);
  const legacy = structuredClone(result);
  Object.assign(legacy.items[1], { enabled: false, evidenceBlocked: true, evidenceRequirement: { code: "fusion-information", message: issue.message } });
  Object.assign(legacy.marketingPlan.quality, { status: "needs-adjustment", blockedItemIds: [item.itemId] });
  Object.assign(legacy.marketingPlan.validation, { pendingCount: 1, acceptedCount: 3 });
  const frozen = buildCreationSubmittedPlan({ effectivePlan: legacy });
  assert.equal(frozen.items.find(({ itemId }) => itemId === item.itemId).evidenceBlocked, false);
  assert.equal(frozen.marketingPlan.validation.pendingCount, 0);
  assert.equal(frozen.imageCount, 4);

  const other = legacy.items[2];
  Object.assign(other, { enabled: false, evidenceBlocked: true, referenceSelection: { ...other.referenceSelection, version: 1 },
    evidenceRequirement: { code: "duplicate-task", message: "画面任务重复" } });
  legacy.marketingPlan.quality.blockedItemIds.push(other.itemId);
  const mixed = buildCreationSubmittedPlan({ effectivePlan: legacy });
  assert.deepEqual(mixed.marketingPlan.quality.blockedItemIds, [other.itemId]);
  assert.equal(mixed.marketingPlan.validation.pendingCount, 1);
  assert.equal(mixed.items.find(({ itemId }) => itemId === other.itemId).evidenceRequirement.code, "duplicate-task");
  assert.equal(mixed.imageCount, 3);

  assignment.creativeBrief.focus_fact_id = "heat";
  assignment.factIds.push("riding");
  const complete = ["Wärme an allen fünf Fingern und am Handrücken", "Integrierter Heizchip laut Produktangabe",
    "45 °C · 50 °C · 55 °C", "Bis zu ca. 6 h bei 45 °C, ca. 3 h bei 55 °C", "3000-mAh-Akku",
    "Kapazität pro Handschuh oder Paar nicht angegeben", "Daumen und Zeigefinger offen fürs Smartphone",
    "Aufladen, anziehen und losfahren", "Für E-Scooter, Motorrad und Fahrrad"];
  render(complete);
  const repaired = auditCreationMarketingQuality(plan, options);
  assert.ok(repaired.functionalRenders.accepted.some(({ itemId }) => itemId === item.itemId),
    JSON.stringify(repaired.issues.filter(({ itemId }) => itemId === item.itemId)));

  for (const invalid of ["Bis zu ca. 6 h bei 55 °C, ca. 3 h bei 45 °C", "Bis zu 6 h bei 45 °C, ca. 3 h bei 55 °C"]) {
    render(complete.map((line) => line === complete[3] ? invalid : line));
    assert.ok(auditCreationMarketingQuality(plan, options).issues.some(({ itemId, factIds }) => itemId === item.itemId && factIds?.includes("runtime")), invalid);
  }
  assert.equal(finalizeCreationMarketingQuality(plan, auditCreationMarketingQuality(plan, {
    ...options, selectedRoles: ["", "benefit"],
  }), options).marketingPlan.validation.pendingCount, 0);
});

test("heating fusion validates localized units, quotes and visible glove comparisons", async (t) => {
  const examples = {
    "zh-CN": ["6 小时", "3 小时", "3000mAh", "45℃ · 50℃ · 55℃", "另一只手套保持原色，无热效", "另一只手套留在画外", "“”"],
    en: ["6 hours", "3 hours", "3000 mAh", "45 °C · 50 °C · 55 °C", "The other glove stays in its natural color without heat effect", "The other glove stays out of the frame", '""'],
    ja: ["6時間", "3時間", "３０００ミリアンペア時", "45 ℃ · 50 ℃ · 55 ℃", "左の手袋は元の色のまま、発熱効果なし", "左の手袋は画面外", "「」"],
    ko: ["6시간", "3시간", "3000 밀리암페어시", "45 °C · 50 °C · 55 °C", "왼쪽 장갑은 열 효과 없이 원래 색상을 유지", "왼쪽 장갑은 화면 밖에 둔다", "“”"],
    fr: ["6 heures", "3 heures", "3 000 mA·h", "45 °C · 50 °C · 55 °C", "L’autre gant garde son aspect naturel sans effet thermique", "L’autre gant reste hors du cadre", "«»"],
    de: ["6 Std.", "3 Std.", "3 000-mAh", "45 °C · 50 °C · 55 °C", "Der linke Handschuh bleibt im Originalton ohne Wärmeeffekt", "Der linke Handschuh bleibt außerhalb des Bildes", "„“"],
    es: ["6 horas", "3 horas", "3000 mAh", "45 °C · 50 °C · 55 °C", "El otro guante mantiene su color original sin efecto térmico", "El otro guante queda fuera de cuadro", "«»"],
    it: ["6 ore", "3 ore", "3000 mAh", "45 °C · 50 °C · 55 °C", "L’altro guanto resta del colore originale senza effetto termico", "L’altro guanto resta fuori dall’inquadratura", "«»"],
    pt: ["6 horas", "3 horas", "3000 mAh", "45 °C · 50 °C · 55 °C", "A outra luva mantém a cor original sem efeito térmico", "A outra luva fica fora do enquadramento", "“”"],
    nl: ["6 uur", "3 u", "3000 mAh", "45 °C · 50 °C · 55 °C", "De andere handschoen houdt zijn oorspronkelijke kleur zonder warmte-effect", "De andere handschoen blijft buiten beeld", "“”"],
    pl: ["6 godzin", "3 godz.", "3000 mAh", "45 °C · 50 °C · 55 °C", "Druga rękawica zachowuje oryginalny kolor bez efektu cieplnego", "Druga rękawica pozostaje poza kadrem", "„”"],
    uk: ["6 год", "3 години", "3000 мА·год", "45 °С · 50 °С · 55 °С", "Ліва рукавичка зберігає природний чорний колір без теплового ефекту", "Ліва рукавичка залишається поза кадром", "«»"],
    ru: ["6 часов", "3 ч", "3000 мА·ч", "45 °С · 50 °С · 55 °С", "Другая перчатка сохраняет исходный цвет без теплового эффекта", "Другая перчатка остаётся за пределами кадра", "«»"],
  };
  assert.deepEqual(Object.keys(examples), REFERENCE_ANALYSIS_LANGUAGE_OPTIONS.map(({ value }) => value));
  const qualifiers = {
    "zh-CN": ["最长", "约"], en: ["up to", "about"], ja: ["最大", "約"], ko: ["최대", "약"],
    fr: ["jusqu’à", "environ"], de: ["bis zu", "ca."], es: ["hasta", "aprox."], it: ["fino a", "circa"],
    pt: ["até", "aproximadamente"], nl: ["tot maximaal", "ongeveer"], pl: ["maksymalnie", "około"],
    uk: ["до", "приблизно"], ru: ["до", "примерно"],
  };

  for (const [language, [longRun, shortRun, capacity, temperatures, visible, hidden, quotes]] of Object.entries(examples)) {
    await t.test(language, () => {
      const { plan } = draft();
      plan.targetLanguage = language;
      plan.productInsights.primaryFunctionFactIds = ["heat"];
      plan.productInsights.confirmedFacts = [
        ["pair", "appearance", "主图展示一双黑色手套。"],
        ["heat", "function", "五指与手背区域可加热。"],
        ["settings", "function", "三档加热温度设定为45°C、50°C、55°C。"],
        ["runtime", "function", "45°C时最长约6小时，55°C时约3小时。"],
        ["battery", "function", "标称3000mAh。"],
      ].map(([id, kind, text]) => ({ id, kind, text, source: "reference", referenceIndexes: [1] }));
      const item = plan.items[1];
      const assignment = item.marketingAssignment;
      const effect = "A translucent heat effect covers the back and all five closed fingertips.";
      Object.assign(assignment.creativeBrief, { functional_role: "fusion", focus_fact_id: "heat",
        typography: "Large title above the product, small lettering beside the pair.",
        effect_visual: effect, visual_form: "functional-render", text_density: "structured" });
      assignment.factIds = ["heat", "settings", "runtime", "battery"];
      const [firstTemperature, , lastTemperature] = temperatures.split(" · ");
      const [maximum, approximate] = qualifiers[language];
      const longer = [maximum, approximate, longRun].join(" ");
      const shorter = [approximate, shortRun].join(" ");
      const runtimeLabel = (temperature, duration) => [temperature, duration].join(": ");
      const copy = ["Five-Finger & Back-of-Hand Heat", temperatures, runtimeLabel(firstTemperature, longer), runtimeLabel(lastTemperature, shorter), capacity];
      const options = { functionalRenderSlots: [2, 3, 4] };
      const audit = (lines, directions = visible) => {
        item.prompt = assignment.authoredPrompt = `${effect} ${directions}. ${lines.map((line) => `${quotes[0]}${line}${quotes[1]}.`).join(" ")}`;
        return auditCreationMarketingQuality(plan, options);
      };
      const fusionIssue = ({ issues }) => issues.find(({ code, itemId, functionalRole }) =>
        code === "functional-render-missing" && itemId === item.itemId && functionalRole === "fusion");
      const accepted = audit(copy);
      assert.ok(accepted.functionalRenders.accepted.some(({ itemId }) => itemId === item.itemId), fusionIssue(accepted)?.message);
      const compact = "45 / 50 / " + lastTemperature;
      const compactResult = audit(copy.with(1, compact));
      assert.ok(compactResult.functionalRenders.accepted.some(({ itemId }) => itemId === item.itemId), fusionIssue(compactResult)?.message);
      const wrongCompact = audit(copy.with(1, compact.replace("50", "51")));
      assert.ok(wrongCompact.issues.some(({ code, itemId }) => code === "functional-render-unconfirmed-copy" && itemId === item.itemId));
      assert.ok(audit([copy[0], temperatures, [copy[2], copy[3]].join(","), capacity]).functionalRenders.accepted.some(({ itemId }) => itemId === item.itemId));
      assert.ok(audit(copy, `${visible}. ${hidden}`).issues.some(({ message }) => /同一画面要看到相配的两只实物手套/u.test(message)));
      assert.ok(audit([...copy, visible], "").issues.some(({ message }) => /同一画面要看到相配的两只实物手套/u.test(message)));
      const swapped = audit(copy.with(2, runtimeLabel(lastTemperature, longer)).with(3, runtimeLabel(firstTemperature, shorter)));
      const missingMaximum = audit(copy.with(2, runtimeLabel(firstTemperature, [approximate, longRun].join(" "))));
      for (const result of [swapped, missingMaximum]) {
        assert.deepEqual(fusionIssue(result)?.missingFusionInformation.map(({ id }) => id), ["runtime"]);
      }
      if (language === "uk") {
        const liveUnit = copy.with(4, "3000 мА·г");
        assert.ok(audit(liveUnit.with(3, "55 °С: ≈ 3 год")).functionalRenders.accepted.some(({ itemId }) => itemId === item.itemId));
        const missingApproximation = audit(liveUnit.with(3, "До 3 год при 55 °С"));
        assert.deepEqual(fusionIssue(missingApproximation)?.missingFusionInformation.map(({ id }) => id), ["runtime"]);
      }
      const wrongNumbers = audit(copy.with(1, temperatures.replace("50", "51")).with(3, runtimeLabel(lastTemperature, shorter.replace("3", "4")))
        .with(4, capacity.replace(/(?:3000|3[  ]000|３０００)/u, "3100")));
      assert.deepEqual(fusionIssue(wrongNumbers)?.missingFusionInformation.map(({ id }) => id), ["settings", "runtime", "battery"]);
      assert.ok(wrongNumbers.issues.some(({ code, itemId }) => code === "functional-render-unconfirmed-copy" && itemId === item.itemId));
      assert.ok(fusionIssue(audit(copy.slice(0, -1)))?.missingFusionInformation.some(({ id }) => id === "battery"));
    });
  }
});

test("automatic heating fusion captions carry the known settings, capacity scope and exposed-finger use", () => {
  const { plan } = draft();
  plan.productInsights.confirmedFacts = plan.productInsights.confirmedFacts.filter(({ id }) => !["battery", "runtime"].includes(id));
  plan.targetLanguage = "fr-FR";
  const fusion = plan.items[1];
  const assignment = fusion.marketingAssignment;
  plan.productInsights.confirmedFacts.find(({ id }) => id === "heat").text = "图2标称五指与手背发热。";
  for (const [id, kind, text] of [
    ["pair", "appearance", "主图展示一双黑色手套。"],
    ["settings", "function", "控制器标注3档温度选择45℃、50℃、55℃，当前屏显55℃。"],
    ["capacity", "spec", "标注3000mAh；未注明按件或按套。"],
    ["contact", "usage", "裸露的食指接触手机屏幕，未验证屏幕响应。"],
  ]) plan.productInsights.confirmedFacts.push({ id, kind, text, source: "reference", referenceIndexes: [1] });
  const effect = "Remplissage translucide corail sur les cinq doigts et le dos de la main, dans le contour du tissu.";
  const typography = "Bloc à gauche, titre sans-serif condensé et lignes de détail alignées.";
  Object.assign(assignment.creativeBrief, { functional_role: "fusion", focus_fact_id: "heat", typography,
    effect_visual: effect, visual_form: "functional-render", text_density: "structured" });
  fusion.textPolicy = "concise";
  const options = { functionalRenderSlots: [2, 3, 4] };
  const setCopy = (factIds, captions) => {
    assignment.factIds = factIds;
    fusion.prompt = assignment.authoredPrompt = `Deux gants sur le même plan. L’autre gant reste naturel. ${effect} ${typography} ${captions.map((line) => `Texte « ${line} ».`).join(" ")}`;
  };
  const audit = (optionsOverride = options) => auditCreationMarketingQuality(plan, optionsOverride);
  const missingFusion = () => audit().issues.find(({ code, itemId, functionalRole }) =>
    code === "functional-render-missing" && itemId === fusion.itemId && functionalRole === "fusion");
  const heat = "Chaleur sur les cinq doigts et le dos de la main";
  const settings = "3 niveaux : 45 °C / 50 °C / 55 °C";
  const capacity = "Capacité indiquée : 3 000 mAh";
  const scope = "Non précisée par gant ou par paire";
  const contact = "Pouce et index dégagés pour toucher l’écran";
  setCopy(["heat", "settings"], [heat, settings]);
  assert.deepEqual(missingFusion()?.factIds, ["capacity", "contact"]);

  const allFacts = ["heat", "settings", "capacity", "contact"];
  setCopy(allFacts, [heat, "3 niveaux : 45 °C / 55 °C", capacity, contact]);
  assert.deepEqual(missingFusion()?.factIds, ["settings", "capacity"]);
  assert.ok(audit({ ...options, lockedItems: [{ item_id: fusion.itemId }] })
    .functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId));

  for (const [scopeCaption, exposedFingerCaption] of [
    [scope, contact],
    [scope, "Pouce et index dénudés touchent l'écran"],
    [scope, "Bouts de pouce et d’index découverts pour toucher l’écran"],
    [scope, "Pouce et index dégageables pour un contact réel avec l'écran"],
    ["Capacité nominale ; conditionnement non précisé (pièce, paire ou boîtier)", contact],
    ["Répartition non précisée entre un gant, la paire ou le boîtier de commande", contact],
    ["Capacité indiquée sans préciser si elle vise une main, le contrôleur ou la paire", contact],
  ]) {
    setCopy(allFacts, [heat, settings, capacity, scopeCaption, exposedFingerCaption]);
    const complete = audit();
    assert.ok(complete.functionalRenders.accepted.some(({ itemId }) => itemId === fusion.itemId),
      JSON.stringify(complete.issues.filter(({ itemId }) => itemId === fusion.itemId)));
  }
  setCopy(allFacts, ["Couverture annoncée : cinq doigts et dos", settings, capacity, scope, contact]);
  assert.equal(missingFusion(), undefined);
  setCopy(allFacts, ["Couverture thermique indiquée : dos de la main et cinq doigts", settings, capacity, scope, contact]);
  assert.equal(missingFusion(), undefined);
  const appendStaging = (line) => {
    fusion.prompt = assignment.authoredPrompt += " " + line;
  };
  appendStaging("Le remplissage s’arrête au bord du poignet et à la base des doigts.");
  assert.ok(audit().issues.some(({ code, itemId }) => code === "functional-render-heat-boundary" && itemId === fusion.itemId));
  assert.ok(missingFusion());

  setCopy(allFacts, [heat, settings, capacity, scope, contact]);
  appendStaging("Les cinq doigts restent fermés et hors du foyer coloré pour ne pas répéter la vue complète de la zone.");
  assert.ok(audit().issues.some(({ code, itemId }) => code === "functional-render-heat-boundary" && itemId === fusion.itemId));
  assert.ok(missingFusion());

  setCopy(allFacts, [heat, settings, capacity, scope, contact]);
  const nonScreenOpening = { sourceIndex: 2, factIds: [], buyingReason: "买家需要看标准和加大两个尺码" };
  const phoneIssue = (storyboardStart) => audit({ ...options, storyboardStart }).issues.some(({ code, itemId }) =>
    code === "functional-render-off-theme-phone" && itemId === fusion.itemId);
  assert.equal(phoneIssue(nonScreenOpening), false, "screen use caption alone is allowed");
  appendStaging("Pas de téléphone, pas d'action tactile.");
  appendStaging("Aucun téléphone, aucun écran de téléphone, aucun geste tactile sur téléphone.");
  assignment.creativeBrief.framing = "竖向构图，不出现手机或触屏动作";
  assert.equal(phoneIssue(nonScreenOpening), false, "French and Chinese exclusions keep the prop outside the scene");
  assignment.creativeBrief.framing = "左侧竖向标题";
  appendStaging("Pas de téléphone sur la table, le gant de droite tient un smartphone.");
  assert.equal(phoneIssue(nonScreenOpening), true, "a negative mention cannot hide another phone in frame");
  setCopy(allFacts, [heat, settings, capacity, scope, contact]);
  appendStaging("Le second gant tient un téléphone avec son pouce dénudé.");
  assert.equal(phoneIssue(nonScreenOpening), true);
  assert.equal(phoneIssue({ ...nonScreenOpening, buyingReason: "买家想确认能否用裸露指尖接触屏幕" }), false);
  setCopy(allFacts, [heat, settings, capacity, scope, "Pouce et index recouverts devant l’écran"]);
  assert.deepEqual(missingFusion()?.factIds, ["contact"]);
  setCopy(allFacts.filter((id) => id !== "contact"), [heat, settings, capacity, scope, contact]);
  assert.deepEqual(missingFusion()?.factIds, ["contact"]);
});

test("close independent proofs of the same controller press enter batch repair", () => {
  const previous = draft().plan;
  const current = draft().plan;
  const prepare = (plan, framing, prompt, typography) => {
    const item = plan.items[2];
    item.marketingAssignment.factIds = ["control"];
    Object.assign(item.marketingAssignment.creativeBrief, {
      action: "", framing, visual_form: "functional-render", functional_role: "independent", focus_fact_id: "control", typography,
    });
    item.prompt = item.marketingAssignment.authoredPrompt = prompt;
    return item;
  };
  prepare(previous, "手腕近景从右前方取景", "用户按下控制器按钮。白色摄影背景，袖口竖向靠左，明暗反差突出读数。", "标题狭长粗体，横排数字靠右");
  const item = prepare(current, "Gros plan oblique sur le poignet", "Un doigt nu appuie sur le bouton rond. Gant incliné à droite devant un décor gris, niveaux empilés à gauche.", "Titre fin en haut, cartouche vertical des chiffres");
  const review = createCreationMarketingBatchReview();
  review.accept(previous, "first");
  const repeats = () => review.audit(current, "second").some(({ code, itemId, functionalRole }) =>
    code === "batch-duplicate-task" && itemId === item.itemId && functionalRole === "independent");
  assert.equal(repeats(), true);
  item.marketingAssignment.creativeBrief.framing = "Plan moyen, cadrage des deux mains et du vélo";
  assert.equal(repeats(), false);
});

test("repeated independent screen contact close-ups enter batch repair across fact labels", () => {
  const previous = draft().plan;
  const current = draft().plan;
  const prepare = (plan, focus_fact_id, framing, prompt, typography) => {
    const item = plan.items[2];
    item.marketingAssignment.factIds = [focus_fact_id];
    Object.assign(item.marketingAssignment.creativeBrief, {
      action: "", framing, visual_form: "functional-render", functional_role: "independent", focus_fact_id,
      typography,
    });
    item.prompt = item.marketingAssignment.authoredPrompt = prompt;
    return item;
  };
  prepare(previous, "fingers", "Gros plan côté écran", "Le pouce nu touche l’écran. Main gantée, bureau et téléphone orienté en diagonale.", "Texte court en haut à droite, contraste élevé");
  const item = prepare(current, "touch", "Plan rapproché de la main", "L’index nu glisse sur l’écran. Une main gantée tient le smartphone au-dessus de la table.", "Petite capitale serif répartie dans la marge inférieure");
  const review = createCreationMarketingBatchReview();
  review.accept(previous, "first");
  const repeats = () => review.audit(current, "second").some(({ code, itemId, functionalRole }) =>
    code === "batch-duplicate-task" && itemId === item.itemId && functionalRole === "independent");
  assert.equal(repeats(), true);
  item.marketingAssignment.creativeBrief.framing = "Plan moyen des deux personnes de profil";
  assert.equal(repeats(), false);
});

test("repeated independent phone-holding visuals enter batch repair without proving screen contact", () => {
  const previous = draft().plan;
  const current = draft().plan;
  const prepare = (plan, action, framing, prompt, typography) => {
    const item = plan.items[2];
    item.marketingAssignment.factIds = ["grip"];
    Object.assign(item.marketingAssignment.creativeBrief, {
      action, framing, visual_form: "functional-render", functional_role: "independent", focus_fact_id: "grip", typography,
    });
    item.prompt = item.marketingAssignment.authoredPrompt = prompt;
    return item;
  };
  prepare(previous, "单只佩戴手套持手机，拇指和食指接触，其余手指弯曲", "俯拍对角近景，文字在右上",
    "一只戴手套的手持手机。拇指和食指贴合手机边缘，画面从上方取景。", "题头用细长竖字");
  const item = prepare(current, "Un gant porté tient un smartphone, l’autre repose.",
    "Vue de dessus à plat, titre centré", "Le téléphone est au bord du cadre. L’autre gant repose sur le lin.",
    "Petites capitales serif en bas");
  const review = createCreationMarketingBatchReview();
  review.accept(previous, "first");
  const duplicate = () => review.audit(current, "second").find(({ code, itemId, functionalRole }) =>
    code === "batch-duplicate-task" && itemId === item.itemId && functionalRole === "independent");
  assert.match(duplicate()?.message || "", /持手机/u);

  item.marketingAssignment.creativeBrief.action = "Le gant est à plat. Le téléphone reste hors champ.";
  item.prompt = item.marketingAssignment.authoredPrompt = "Montrez le grain de la paume du gant posé, sans tenir le téléphone.";
  assert.equal(duplicate(), undefined);
});

test("a thin traced line does not count as planned heat coverage", () => {
  const { plan } = draft();
  const opening = plan.items[1];
  const story = { sourceIndex: 2, factIds: ["heat"], buyingReason: "核对标称发热区域" };
  plan.marketingPlan.suiteStrategy.coreBuyingReason = story.buyingReason;
  const check = (effect) => {
    const brief = opening.marketingAssignment.creativeBrief;
    opening.prompt = opening.marketingAssignment.authoredPrompt = brief.effect_visual = effect;
    plan.marketingPlan.suiteStrategy.functionalProofs[0].visualEvidence = effect;
    return auditCreationMarketingQuality(plan, { storyboardStart: story }).functionalCoverage.covered;
  };
  assert.equal(check("Une fine ligne de contour indique les cinq doigts et le dos de la main, sans flammes ni circuit interne."), false);
  assert.equal(check("Une lueur chaude translucide couvre les cinq doigts et le dos de la main, sans circuit interne."), false);
  assert.equal(check("Une lueur chaude avec un aplat translucide colore les cinq doigts et le dos de la main."), true);
  assert.equal(check("Un calque ambré translucide recouvre les cinq doigts et le dos de la main, sans flammes ni circuit interne."), true);
});

test("a source-backed dorsal surface diagram matches the strategy even when the wording differs", () => {
  const { plan } = draft();
  const opening = plan.items[1];
  const story = { sourceIndex: 2, factIds: ["heat"], buyingReason: "核对标称发热区域" };
  plan.productInsights.confirmedFacts.find(({ id }) => id === "heat").text = "产品说明标注内置加热芯片，五指与手背加热。";
  plan.marketingPlan.suiteStrategy.coreBuyingReason = story.buyingReason;
  plan.marketingPlan.suiteStrategy.functionalProofs[0].visualEvidence = "Un gant noir vu de dos, cinq doigts écartés, remplissage de surface orange chaud semi-transparent limité au dos et aux cinq doigts, textile visible; contrôleur et écran visibles.";
  const tint = "Le remplissage de surface est une teinte chaude semi-transparente qui couvre le dos de la main et les cinq doigts en laissant voir la texture du tissu.";
  opening.textPolicy = "none";
  opening.marketingAssignment.creativeBrief.effect_visual = tint;
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Un gant noir, dos de la main vers l’objectif. " + tint;
  const audit = () => auditCreationMarketingQuality(plan, { storyboardStart: story });
  assert.ok(audit().functionalCoverage.covered);

  opening.prompt = "Un gant noir, dos de la main vers l’objectif, fond orange.";
  assert.equal(audit().functionalCoverage.covered, false);

  opening.prompt = opening.marketingAssignment.authoredPrompt = "Macro sur la paume d’un gant noir. " + tint;
  const conflicting = audit();
  assert.equal(conflicting.functionalCoverage.covered, false);
  assert.ok(conflicting.issues.some((issue) => issue.code === "product-state-conflict" && issue.itemId === opening.itemId));

  const surface = "Un voile orange semi-transparent couvre les cinq doigts et le dos de la main à l'intérieur du contour du tissu, aucun halo hors silhouette.";
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Un gant noir, dos de la main vers l’objectif. " + surface;
  opening.marketingAssignment.creativeBrief.effect_visual = surface;
  const followUp = plan.items[3];
  followUp.marketingAssignment.factIds.push("heat");
  followUp.prompt = followUp.marketingAssignment.authoredPrompt =
    "Un gant tient une tasse. Texte « Couverture indiquée : cinq doigts et dos de la main ».";
  assert.ok(audit().functionalCoverage.covered);
  assert.ok(audit().issues.some(({ code, itemId }) => code === "duplicate-functional-proof" && itemId === followUp.itemId));
  followUp.prompt = followUp.marketingAssignment.authoredPrompt =
    "Un gant tient une tasse. Pas de nouveau texte ni d’illustration de la zone de chauffe.";
  assert.ok(!audit().issues.some(({ code, itemId }) => code === "duplicate-functional-proof" && itemId === followUp.itemId));
});

test("a caption on a catalog pose does not make it a distinct storyboard opening", () => {
  const { plan } = draft();
  const [catalog, opening] = plan.items;
  catalog.textPolicy = "none";
  Object.assign(opening.marketingAssignment.creativeBrief, {
    scene: "白底影棚", action: "两只手背朝上并排，轻微前后错位", framing: "完整双件正面产品构图",
    visual_form: "product-photograph", text_density: "minimal",
  });
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"], buyingReason: plan.marketingPlan.suiteStrategy.coreBuyingReason };
  const hasCatalogOpening = (options) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .some(({ code, sourceIndex }) => code === "catalog-like-opening" && sourceIndex === 2);
  assert.equal(hasCatalogOpening(), true);
  assert.equal(hasCatalogOpening({ selectedRoles: ["", "multi-angle"] }), false);

  Object.assign(opening.marketingAssignment.creativeBrief, {
    scene: "fond blanc cassé", action: "paire en miroir, dos vers le haut", framing: "vue à plat avec espace de légende",
  });
  assert.equal(hasCatalogOpening(), true);

  Object.assign(opening.marketingAssignment.creativeBrief, { action: "一只掌面一只手背朝镜头，错层摆放", framing: "两种视面核对" });
  assert.equal(hasCatalogOpening(), false);
  Object.assign(opening.marketingAssignment.creativeBrief, { action: "两个控制器并列", framing: "仅腕口微距，其余商品保持画外" });
  assert.equal(hasCatalogOpening(), false);

  Object.assign(opening.marketingAssignment.creativeBrief, {
    scene: "浅灰摄影棚", action: "两只完整平铺对称展示", framing: "正俯拍全双", text_density: "none",
  });
  assert.equal(hasCatalogOpening(), true);
  opening.marketingAssignment.creativeBrief.action = "一只佩戴一只放在桌面，两只腕背控制器都可见";
  assert.equal(hasCatalogOpening(), false);
});

test("light gray size comparisons still need a different product arrangement", () => {
  const { plan } = draft();
  const [catalog, opening] = plan.items;
  catalog.imageType = "clean-catalog-main";
  catalog.textPolicy = "none";
  catalog.marketingAssignment.creativeBrief.action = "两只手背朝上并排平放";
  opening.imageType = "dimension-fit";
  Object.assign(opening.marketingAssignment.creativeBrief, {
    scene: "浅灰底俯拍", action: "两码各一只平放并标尺寸", framing: "两区域分离",
    visual_form: "product-photograph", text_density: "structured",
  });
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"], buyingReason: plan.marketingPlan.suiteStrategy.coreBuyingReason };
  const check = (prompt) => {
    opening.prompt = opening.marketingAssignment.authoredPrompt = prompt;
    return auditCreationMarketingQuality(plan, { storyboardStart }).issues
      .some(({ code, sourceIndex }) => code === "catalog-like-opening" && sourceIndex === 2);
  };
  assert.equal(check("Photo produit : chaque gant est posé à plat. Deux pièces physiques, une seule par taille, dos vers le haut."), true);
  assert.equal(check("Deux pièces physiques, une seule par taille, la première paume vers le haut, la seconde dos vers le haut."), false);
  catalog.marketingAssignment.creativeBrief.action = "两只手套并排，一只背面朝上，一只掌面斜朝上";
  assert.equal(check("Deux pièces physiques, une seule par taille, la première paume vers le haut, la seconde dos vers le haut."), true);
  opening.marketingAssignment.creativeBrief.action = "两只手套并排带测量线";
  assert.equal(check("Sur fond blanc, un gant noir standard et un gant noir de grande taille posés côte à côte, vus de dos."), true);

  catalog.marketingAssignment.creativeBrief.action = "présenter la paire complète à plat";
  opening.imageType = "variant-comparison";
  opening.marketingAssignment.factIds = ["size"];
  storyboardStart.factIds = ["size"];
  plan.productInsights.confirmedFacts.push({ id: "size", kind: "spec", text: "标准码长22 cm，宽11 cm。" });
  Object.assign(opening.marketingAssignment.creativeBrief, {
    scene: "studio gris clair diffus", action: "deux tailles côte à côte, poignets alignés",
    framing: "vue de dessus, deux gants entiers", visual_form: "variant-layout", text_density: "none",
  });
  assert.equal(check("Vue du dessus, deux gants noirs disposés côte à côte sur fond gris clair, un par taille, poignets alignés sur une même ligne de base."), true);
  assert.equal(check("Vue du dessus, deux gants noirs superposés sur fond gris clair, un par taille, poignets alignés."), false);
});

test("a size comparison opens with both verified measurements despite an older text-free cue", () => {
  const { plan } = draft();
  const opening = plan.items[1];
  const story = {
    sourceIndex: 2,
    factIds: ["standard", "large"],
    buyingReason: "比较标准码与加大码的长宽",
    signatureVisual: "Vue à plat sur fond gris clair, repères de mesure, sans texte ni chiffres.",
  };
  plan.productInsights.confirmedFacts.push(
    { id: "standard", kind: "spec", text: "标准码（Standard）：长度22 cm（8.66 in），宽度11 cm（4.33 in）。", referenceIndexes: [3] },
    { id: "large", kind: "spec", text: "加大码（Größer）：长度24 cm（9.45 in），宽度12 cm（4.72 in）。", referenceIndexes: [3] },
  );
  opening.imageType = "dimension-fit";
  opening.textPolicy = "none";
  opening.marketingAssignment.factIds = story.factIds;
  opening.prompt = opening.marketingAssignment.authoredPrompt = story.signatureVisual;
  const missingLabels = (options) => auditCreationMarketingQuality(plan, { storyboardStart: story, ...options }).issues
    .filter(({ code }) => code === "missing-opening-dimension-copy")
    .map(({ sourceIndex, factIds }) => [sourceIndex, factIds]);
  assert.deepEqual(missingLabels(), [[2, story.factIds]]);
  assert.deepEqual(missingLabels({ selectedRoles: ["", "size-capacity-fit"] }), []);
  assert.deepEqual(missingLabels({ lockedItems: [{ item_id: opening.itemId }] }), []);

  opening.textPolicy = "factual-only";
  plan.productInsights.confirmedFacts.find(({ id }) => id === "standard").text = "尺码Standard：长度22 cm（8.66 in），宽度11 cm（4.33 in）。";
  plan.productInsights.confirmedFacts.find(({ id }) => id === "large").text = "尺码Größer：长度24 cm（9.45 in），宽度12 cm（4.72 in）。";
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Étiquettes « Taille standard » et « Taille grande », aucun chiffre de dimension.";
  assert.deepEqual(missingLabels(), [[2, story.factIds]]);
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Texte « Standard : 22 × 11 cm ».";
  assert.deepEqual(missingLabels(), [[2, story.factIds]]);
  opening.prompt = opening.marketingAssignment.authoredPrompt =
    "La plus grande taille repose sur une marche, l'autre sur le sol. Texte « Standard : 22 × 11 cm » et « Grande taille : 24 × 12 cm ».";
  assert.deepEqual(missingLabels(), []);
});

test("localizing a drafted canvas label does not require repeating the old signature", () => {
  const { plan } = draft();
  const opening = plan.items[1];
  const composition = "Vue à plat, un gant par taille, dos vers la caméra.";
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"],
    buyingReason: plan.marketingPlan.suiteStrategy.coreBuyingReason,
    signatureVisual: `${composition} Étiquettes « Standard 22 cm » et « Größer 24 cm ».` };
  opening.marketingAssignment.authoredPrompt = `${composition} Afficher « Taille standard 22 cm » et « Grande taille 24 cm ». Garder le marquage physique HOT.`;
  const signatureIssue = (start = storyboardStart) => auditCreationMarketingQuality(plan, { storyboardStart: start }).issues
    .some(({ code }) => code === "storyboard-signature");
  assert.equal(signatureIssue(), false);
  assert.equal(signatureIssue({ ...storyboardStart, signatureVisual: "Vue latérale du gant." }), true);
  opening.marketingAssignment.factIds = [];
  assert.equal(signatureIssue(), true);
});

test("automatic size follow-ups localize common labels and keep one measurement layout", () => {
  const { plan } = draft();
  const frame = plan.items[2];
  const buyingReason = "按手长与掌宽在标准码和加大码之间选择。";
  const storyboardStart = { sourceIndex: 2, factIds: ["size-standard", "size-large"], buyingReason };
  plan.targetLanguage = "fr";
  plan.marketingPlan.suiteStrategy.coreBuyingReason = buyingReason;
  plan.marketingPlan.suiteStrategy.primaryFactIds = storyboardStart.factIds;
  plan.productInsights.confirmedFacts.push(
    { id: "size-standard", kind: "spec", text: "Standard款：长度22 cm，宽度11 cm。" },
    { id: "size-large", kind: "spec", text: "Größer款 (XL)：长度24 cm，宽度12 cm。" },
  );
  frame.imageType = "dimension-fit";
  frame.textPolicy = "factual-only";
  frame.marketingAssignment.factIds = storyboardStart.factIds;
  const check = (prompt, options) => {
    frame.prompt = frame.marketingAssignment.authoredPrompt = prompt;
    return auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
      .filter(({ code, sourceIndex }) => sourceIndex === 3 && ["off-storyboard-copy", "mixed-measurement-layout"].includes(code))
      .map(({ code }) => code);
  };
  const mixedLayout = "Un bloc de texte plan : « Größer — Longueur 24 cm » ; de fines lignes de mesure sont ancrées aux bords.";
  assert.deepEqual(check(mixedLayout), ["off-storyboard-copy", "mixed-measurement-layout"]);
  assert.deepEqual(check(mixedLayout, { selectedRoles: ["", "", frame.role] }), []);
  assert.deepEqual(check(mixedLayout, { lockedItems: [{ item_id: frame.itemId }] }), []);
  assert.deepEqual(check("Un bloc de texte : « Grande taille XL — Longueur 24 cm », sans lignes de mesure. Garder l’inscription d’origine « Größer »."), []);
  assert.deepEqual(check("Tracer une ligne de mesure et l’annoter « Grande taille XL — Longueur 24 cm »."), []);
});

test("a storyboard reviews off-topic automatic scenes and specs while honoring explicit choices", () => {
  const { plan } = draft();
  const [, signature, sizing, phone] = plan.items;
  sizing.imageType = "dimension-fit";
  sizing.marketingAssignment.factIds = ["appearance", "size", "heat"];
  phone.marketingAssignment.factIds = ["appearance", "fingers", "heat"];
  const storyboardStart = {
    sourceIndex: 2,
    factIds: ["heat"],
    buyingReason: plan.marketingPlan.suiteStrategy.coreBuyingReason,
    signatureVisual: signature.marketingAssignment.authoredPrompt,
  };
  const offTopic = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "off-storyboard-evidence");
  assert.deepEqual(offTopic().map(({ sourceIndex, factIds }) => [sourceIndex, factIds]), [[3, ["size"]], [4, ["fingers"]]]);
  assert.deepEqual(offTopic({ lockedItems: [{ item_id: phone.itemId }], selectedRoles: ["", "", "size-capacity-fit"] }), []);
  assert.deepEqual(offTopic({ userSupplement: "同时演示触屏和尺码。" }), []);
  const proof = plan.marketingPlan.suiteStrategy.functionalProofs[0].visualEvidence;
  sizing.marketingAssignment.creativeBrief.effect_visual = proof;
  sizing.prompt = proof;
  phone.marketingAssignment.creativeBrief.effect_visual = proof;
  phone.prompt = proof;
  assert.deepEqual(offTopic().map(({ sourceIndex }) => sourceIndex), [3]);

  const sizeFocus = { ...storyboardStart, factIds: ["size"] };
  plan.marketingPlan.suiteStrategy.primaryFactIds = ["size"];
  signature.marketingAssignment.factIds.push("size");
  sizing.marketingAssignment.factIds = ["appearance", "size", "heat", "fingers"];
  assert.deepEqual(offTopic({ storyboardStart: sizeFocus }).map(({ sourceIndex, factIds }) => [sourceIndex, factIds]), [[3, ["fingers"]]]);
  assert.deepEqual(offTopic({ storyboardStart: sizeFocus, selectedRoles: ["", "", "size-capacity-fit"] }), []);
  sizing.marketingAssignment.factIds = ["appearance", "size"];
  assert.deepEqual(offTopic({ storyboardStart: sizeFocus }), []);
});

test("a functional image type or cited fact alone does not prove visible heating", () => {
  const { plan } = draft();
  plan.items[1].prompt = "商品居中，温暖的米黄色背景，周围是参数文字和四个圆形卖点框。";
  plan.items[1].marketingAssignment.creativeBrief.effect_visual = "";
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"));
});

test("an automatic comparison can prove heating in a use scene or text-free render", () => {
  const { plan } = draft();
  const [, signature, , scene] = plan.items;
  signature.marketingAssignment.creativeBrief.effect_visual = "";
  scene.imageType = "comparison-proof";
  scene.role = "effect-comparison";
  scene.marketingAssignment.factIds = ["heat"];
  const effect = "une lueur ambrée localisée sur le dos de la main près du poignet";
  scene.marketingAssignment.creativeBrief.action = "Doigts fléchis sur la poignée.";
  scene.marketingAssignment.creativeBrief.effect_visual = effect;
  scene.prompt = `Le gant porté serre la poignée, ${effect}.`;
  const strategy = plan.marketingPlan.suiteStrategy;
  strategy.functionalProofs[0].visualEvidence = effect;
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"], buyingReason: strategy.coreBuyingReason };
  const coverage = (options) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).functionalCoverage.covered;
  assert.equal(coverage(), true);
  assert.equal(coverage({ selectedRoles: ["", "", "", "effect-comparison"] }), false);
  scene.textPolicy = "none";
  scene.marketingAssignment.creativeBrief.visual_form = "functional-render";
  assert.equal(coverage(), true);
  assert.equal(coverage({ selectedRoles: ["", "", "", "effect-comparison"] }), false);
  scene.prompt = "Le gant porté serre la poignée devant un fond de couleur chaude.";
  assert.equal(coverage(), false);
});

test("off-theme French screen readout copy is distinct from a genuine display on the product", () => {
  const { plan } = draft();
  const followUp = plan.items[2];
  plan.productInsights.confirmedFacts.push({ id: "levels", kind: "function", text: "三档可调温度为45/50/55°C" });
  const strategy = plan.marketingPlan.suiteStrategy;
  strategy.coreBuyingReason = "确认标称电池容量的适用口径";
  strategy.primaryFactIds = ["battery"];
  const storyboardStart = { sourceIndex: 2, factIds: ["battery"], buyingReason: strategy.coreBuyingReason };
  const issues = () => auditCreationMarketingQuality(plan, { storyboardStart }).issues.filter(({ sourceIndex, code }) =>
    sourceIndex === 3 && ["off-storyboard-copy", "off-storyboard-evidence"].includes(code));
  const brief = followUp.marketingAssignment.creativeBrief;
  brief.purpose = "核对控制器屏幕内容";
  brief.new_information = "买家确认屏幕只显示当前55状态，不能从中读取电池容量。";
  followUp.textPolicy = "factual-short";
  const scene = "Macro du poignet : écran bleu affichant 55 et couture visible.";
  followUp.prompt = followUp.marketingAssignment.authoredPrompt = scene + " Dans la marge, texte « L’écran affiche 55 ».";
  assert.deepEqual(issues().map(({ code }) => code), ["off-storyboard-copy", "off-storyboard-evidence"]);
  brief.purpose = "观察外套袖口的覆盖";
  brief.new_information = "搭配外套时，袖口止于腕部缝线。";
  followUp.prompt = followUp.marketingAssignment.authoredPrompt = scene;
  assert.deepEqual(issues(), []);
});

test("a declared thermostat chip does not make controller placement a new proof", () => {
  const { plan } = draft();
  const [, opening, followUp] = plan.items;
  plan.productInsights.confirmedFacts.push({ id: "chip", kind: "function", text: "信息图文字标注内置温控芯片，宣传为恒温体验。" });
  const buyingReason = "厂商是否标称有内置温控芯片？";
  plan.marketingPlan.suiteStrategy.coreBuyingReason = buyingReason;
  plan.marketingPlan.suiteStrategy.primaryFactIds = ["chip"];
  const storyboardStart = { sourceIndex: 2, factIds: ["chip"], buyingReason };
  opening.marketingAssignment.factIds.push("chip");
  opening.textPolicy = "factual-short";
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Un gant posé sur une table. Texte « Puce de régulation thermique intégrée (données du fabricant) ».";
  const brief = followUp.marketingAssignment.creativeBrief;
  brief.new_information = "买家可确认日常持物时控制器仍处于可见位置。";
  const issue = (options) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues.find(({ sourceIndex, message }) =>
    sourceIndex === 3 && message.includes("作为温控芯片证据"));
  assert.equal(issue()?.confidence, "high");
  assert.equal(issue({ selectedRoles: ["", "", followUp.role] }), undefined);
  assert.equal(issue({ lockedItems: [{ item_id: followUp.itemId }] }), undefined);
  brief.new_information = "买家可观察持杯时五指的包覆和腕口接缝。";
  assert.equal(issue(), undefined);

  const afterNote = plan.items[3];
  followUp.textPolicy = "factual-short";
  followUp.prompt = followUp.marketingAssignment.authoredPrompt = opening.marketingAssignment.authoredPrompt;
  opening.prompt = opening.marketingAssignment.authoredPrompt = "La main gantée tient une tasse.";
  afterNote.marketingAssignment.creativeBrief.new_information = "Le module reste visible au dos du poignet.";
  assert.ok(auditCreationMarketingQuality(plan, { storyboardStart }).issues.some(({ sourceIndex, message }) =>
    sourceIndex === 4 && message.includes("作为温控芯片证据")));
});

test("a phone explicitly outside the frame is absent from the shot", () => {
  assert.equal(showsPhoneInAction("Le poignet, le smartphone et l’autre gant restent hors champ ; l’index touche le bord d’une écharpe."), false);
  assert.equal(showsPhoneInAction("腕口和手机出画，食指接触围巾边缘。"), false);
  assert.equal(showsPhoneInAction("Le pouce nu touche l’écran du smartphone ; l’autre gant reste hors champ."), true);
});

test("a question about how many temperature levels permits the assigned comparison", () => {
  const { plan } = draft();
  const opening = plan.items[1];
  plan.productInsights.confirmedFacts.push({
    id: "levels", kind: "function", text: "图1文字标注3档温度选择：45°C、50°C、55°C，并显示控制器按钮与数字屏。",
  });
  const buyingReason = "想知道有几个温度档、各是多少度，能否按需切换。";
  plan.marketingPlan.suiteStrategy.coreBuyingReason = buyingReason;
  plan.marketingPlan.suiteStrategy.primaryFactIds = ["levels"];
  opening.marketingAssignment.factIds = ["levels"];
  opening.textPolicy = "factual-short";
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Étiquette « 45 °C · 50 °C · 55 °C » à côté du bouton rond.";
  const storyboardStart = { sourceIndex: 2, factIds: ["levels"], buyingReason };
  const { issues } = auditCreationMarketingQuality(plan, { storyboardStart });
  assert.equal(issues.some(({ code, itemId, factIds }) =>
    code === "off-storyboard-evidence" && itemId === opening.itemId && factIds?.includes("levels")), false);
});

test("a reassigned storyboard opening cannot keep an unrelated dimension comparison", () => {
  const { plan } = draft();
  const [, signature] = plan.items;
  const size = plan.productInsights.confirmedFacts.find(({ id }) => id === "size");
  size.text = "Standard : 22 cm × 11 cm. Grande taille : 24 cm × 12 cm.";
  signature.imageType = "dimension-fit";
  signature.marketingAssignment.factIds.push("size");
  const storyboardStart = { slot: 4, sourceIndex: 2, factIds: [] };
  const offTopic = (selectedRoles = []) => auditCreationMarketingQuality(plan, { storyboardStart, selectedRoles }).issues
    .filter(({ code, sourceIndex }) => code === "off-storyboard-evidence" && sourceIndex === 2)
    .map(({ factIds }) => factIds);
  assert.deepEqual(offTopic(), [["size"]]);
  assert.deepEqual(offTopic(["", "size-capacity-fit"]), []);
});

test("automatic package layout serves a package decision or an explicit image selection", () => {
  const { plan } = draft();
  const opening = plan.items[1];
  const packageLayout = plan.items[2];
  packageLayout.imageType = "in-box";
  packageLayout.marketingAssignment.factIds = ["appearance"];
  const strategy = plan.marketingPlan.suiteStrategy;
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"], buyingReason: strategy.coreBuyingReason,
    signatureVisual: opening.marketingAssignment.authoredPrompt };
  const audit = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code, itemId }) => code === "off-storyboard-evidence" && itemId === packageLayout.itemId);
  assert.equal(audit().length, 1);
  assert.equal(audit({ selectedRoles: ["", "", "in-box"] }).length, 0);
  assert.equal(audit({ lockedItems: [{ item_id: packageLayout.itemId }] }).length, 0);
  storyboardStart.buyingReason = strategy.coreBuyingReason = "确认到手包含哪些商品";
  assert.equal(audit().length, 0);
});

test("a confirmed product effect cannot justify an unrelated phone operation", () => {
  const { plan } = draft();
  const [, opening, , scene] = plan.items;
  const fingers = plan.productInsights.confirmedFacts.find(({ id }) => id === "fingers");
  fingers.text = "拇指和食指指尖露出裸露皮肤并接触手机屏幕，其余手指由手套覆盖。";
  fingers.kind = "usage";
  scene.marketingAssignment.factIds = ["fingers", "heat"];
  const proof = plan.marketingPlan.suiteStrategy.functionalProofs[0].visualEvidence;
  scene.marketingAssignment.creativeBrief.effect_visual = proof;
  scene.prompt = proof;
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"],
    buyingReason: plan.marketingPlan.suiteStrategy.coreBuyingReason,
    signatureVisual: opening.marketingAssignment.authoredPrompt };
  const issues = auditCreationMarketingQuality(plan, { storyboardStart }).issues;
  assert.deepEqual(issues.filter(({ code }) => code === "off-storyboard-evidence").map(({ itemId, factIds }) => [itemId, factIds]),
    [[scene.itemId, ["fingers"]]]);
});

test("an automatic macro cannot use an unrelated specification as its evidence", () => {
  const { plan } = draft(3);
  const [, opening, detail] = plan.items;
  plan.marketingPlan.suiteStrategy.primaryFactIds = ["appearance"];
  opening.marketingAssignment.factIds.push("appearance");
  detail.imageType = "detail-macro";
  detail.marketingAssignment.factIds = ["appearance", "size"];
  detail.marketingAssignment.creativeBrief.evidence_focus = "手套参数 20 × 10 cm";
  const storyboardStart = { sourceIndex: 2, factIds: ["appearance"] };
  const audit = (options = {}) => auditCreationMarketingQuality(plan, { storyboardStart, ...options }).issues
    .filter(({ code }) => code === "off-storyboard-evidence");
  assert.deepEqual(audit().map(({ itemId, factIds }) => [itemId, factIds]), [[detail.itemId, ["size"]]]);
  assert.deepEqual(audit({ selectedRoles: ["", "", "detail"] }), []);
  assert.deepEqual(audit({ lockedItems: [{ item_id: detail.itemId }] }), []);
  assert.deepEqual(audit({ userSupplement: "保留尺寸细节。" }), []);
  detail.marketingAssignment.creativeBrief.evidence_focus = "手套掌心纹理";
  assert.deepEqual(audit(), []);
  detail.marketingAssignment.factIds = ["appearance"];
  assert.deepEqual(audit(), []);
});

test("a storyboard reserves dedicated controller and exposed-finger details for their purchase questions", () => {
  const { plan } = draft();
  const [, opening, controller, fingers] = plan.items;
  const storyboardStart = {
    slot: 1, sourceIndex: 2, factIds: ["heat"],
    buyingReason: plan.marketingPlan.suiteStrategy.coreBuyingReason,
    signatureVisual: opening.marketingAssignment.authoredPrompt,
  };
  plan.productInsights.storyboardOpenings = [storyboardStart, { slot: 2, factIds: ["exposed"] }];
  plan.productInsights.confirmedFacts.push(
    { id: "control", kind: "appearance", source: "reference", text: "手腕的控制器带屏幕和按钮" },
    { id: "exposed", kind: "appearance", source: "reference", text: "食指和拇指可露出" },
  );
  controller.marketingAssignment.factIds = ["control"];
  controller.marketingAssignment.creativeBrief.evidence_focus = "屏幕55与屏下按钮";
  fingers.marketingAssignment.factIds = ["exposed"];
  Object.assign(fingers.marketingAssignment.creativeBrief, {
    action: "戴手套并露出食指和拇指", evidence_focus: "拇指指尖露出",
  });
  const audit = (options) => auditCreationMarketingQuality(plan, { storyboardStart, batchSize: 2, ...options }).issues
    .filter(({ code }) => code === "off-storyboard-evidence")
    .map(({ itemId, factIds }) => [itemId, factIds]);
  assert.deepEqual(audit(), [[controller.itemId, ["control"]], [fingers.itemId, ["exposed"]]]);
  fingers.marketingAssignment.creativeBrief.evidence_focus = "两指裸露、三指覆盖、翻开的指套位置";
  assert.deepEqual(audit(), [[controller.itemId, ["control"]], [fingers.itemId, ["exposed"]]]);
  assert.deepEqual(audit({ selectedRoles: ["", "", "detail"], lockedItems: [{ item_id: fingers.itemId }] }), []);
  controller.marketingAssignment.factIds.push("heat");
  assert.deepEqual(audit({ batchSize: 1 }), []);
});

test("a translated dimension label preserves a size code only if the source confirms it", () => {
  const { plan } = draft(3);
  const opening = plan.items[1];
  opening.imageType = "dimension-fit";
  opening.textPolicy = "factual-only";
  opening.marketingAssignment.factIds = ["size"];
  opening.prompt = opening.marketingAssignment.authoredPrompt = "Étiquette : « Taille XL, longueur 20 cm, largeur 10 cm ».";
  const size = plan.productInsights.confirmedFacts.find(({ id }) => id === "size");
  size.text = "加大码：20 cm × 10 cm";
  const storyboardStart = { sourceIndex: 2, factIds: ["size"], buyingReason: "按长宽选码" };
  const audit = () => auditCreationMarketingQuality(plan, { storyboardStart }).issues
    .filter(({ code, itemId }) => code === "off-storyboard-copy" && itemId === opening.itemId);
  assert.ok(audit().some(({ factIds }) => factIds.includes("size")));
  size.text = "加大码 XL：20 cm × 10 cm";
  assert.deepEqual(audit(), []);
  const followUp = plan.items[2];
  followUp.textPolicy = "factual-only";
  followUp.prompt = followUp.marketingAssignment.authoredPrompt = "Deux étiquettes plates « Standard » et « XL » sous les pièces.";
  size.text = "加大码：20 cm × 10 cm";
  assert.ok(auditCreationMarketingQuality(plan, { storyboardStart }).issues.some(({ code, itemId }) =>
    code === "off-storyboard-copy" && itemId === followUp.itemId));
});

test("a real operation can prove a function when the visible result reaches the final prompt", () => {
  const { plan } = draft();
  const fact = plan.productInsights.confirmedFacts.find((entry) => entry.id === "fingers");
  plan.productInsights.confirmedFacts = [fact];
  plan.productName = "露指手套";
  const visual = "佩戴者露出的指尖捏住一张车票的边缘，手掌仍由原手套包覆。";
  plan.marketingPlan.suiteStrategy = { primaryFactIds: ["fingers"], functionalProofs: [{ factIds: ["fingers"], visualEvidence: visual }] };
  const item = plan.items[3];
  item.marketingAssignment.factIds = ["fingers"];
  Object.assign(item.marketingAssignment.creativeBrief, { action: "露出指尖捏车票", effect_visual: visual });
  item.prompt = visual;
  assert.equal(auditCreationMarketingQuality(plan).functionalCoverage.covered, true);
  item.prompt = "将手套平放桌面，旁边写出露指功能和商品参数。";
  assert.equal(auditCreationMarketingQuality(plan).functionalCoverage.covered, false);
});

test("an effect claimed only in metadata cannot substitute for an executable visual prompt", () => {
  const { plan } = draft();
  plan.items[1].prompt = "商品白底陈列，侧边写加热功能文字。";
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"));
});

test("Chinese analysis and an English executable effect can cover the same supported function", () => {
  const { input, payload } = draft();
  input.targetLanguage = "en";
  payload.items[1].creative_brief.effect_visual = "Show a subtle translucent heat-flow illustration around the complete glove while preserving its real fabric, color and structure.";
  payload.items[1].prompt = `Create one complete heated glove as the dominant subject. ${payload.items[1].creative_brief.effect_visual} Treat the overlay as a conceptual illustration, with numerical claims limited to supplied evidence.`;
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 4, referenceCount: 1, primaryIndex: 1 });
  assert.equal(auditCreationMarketingQuality(plan).functionalCoverage.covered, true);
  assert.match(plan.marketingPlan.suiteStrategy.functionalProofs[0].visualEvidence, /热流/);
});

test("a specification card cannot masquerade as the functional image via metadata", () => {
  const { input, payload } = draft();
  payload.items[1].image_type = "spec-table";
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 4, referenceCount: 1, primaryIndex: 1 });
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"));
});

test("a storyboard can show matched function evidence on a selling-point page, detail or automatic scene", () => {
  const { plan } = draft();
  const proof = plan.items[1];
  const effect = "Une faible lueur chaude limitée à une petite zone sur le dos du gant près du contrôleur.";
  const strategyProof = plan.marketingPlan.suiteStrategy.functionalProofs[0];
  strategyProof.visualEvidence = effect;
  proof.marketingAssignment.creativeBrief.effect_visual = effect;
  proof.prompt = `Le gant noir est visible du bout des doigts au poignet. ${effect}`;
  const storyboardStart = { sourceIndex: 2, factIds: ["heat"] };
  const covered = () => auditCreationMarketingQuality(plan, { storyboardStart }).functionalCoverage.covered;

  proof.role = "usage-suggestion";
  proof.imageType = "selling-point-stack";
  assert.equal(covered(), true);
  proof.role = "product-detail";
  proof.imageType = "detail-macro";
  assert.equal(covered(), true);
  proof.role = proof.imageType = "scene-fit-1";
  assert.equal(covered(), true);
  assert.equal(auditCreationMarketingQuality(plan, { storyboardStart, selectedRoles: ["", "scene-fit-1"] }).functionalCoverage.covered, false);
  proof.role = "product-detail";
  proof.imageType = "spec-table";
  assert.equal(covered(), false);
  proof.imageType = "detail-macro";
  proof.prompt = "Photographie du gant noir sur fond orange chaud avec les paramètres et fonctionnalités à droite.";
  assert.equal(covered(), false);
  proof.prompt = effect;
  strategyProof.visualEvidence = "Schéma des cinq doigts et du dos de la main avec des repères orange sur chaque partie.";
  assert.equal(covered(), false);
});

test("a forbidden effect in the negative prompt is not visible functional evidence", () => {
  const { plan } = draft();
  plan.items[1].prompt = `商品白底陈列。不要${plan.items[1].marketingAssignment.creativeBrief.effect_visual}。`;
  assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"));
});

test("same action and evidence in the same layout remains duplicate after changing purpose", () => {
  const { plan } = draft();
  const left = plan.items[2].marketingAssignment;
  const right = plan.items[3].marketingAssignment;
  right.creativeBrief = { ...left.creativeBrief, purpose: "从另一个买家角度说明", scene: "换到户外营地", new_information: "再次介绍商品细节" };
  right.factIds = [...left.factIds];
  const report = auditCreationMarketingQuality(plan);
  assert.ok(report.issues.some((issue) => issue.code === "duplicate-task" && issue.itemId === plan.items[3].itemId));
});

test("one fact may support a close detail and a distinct use action", () => {
  const { plan } = draft();
  plan.items[3].marketingAssignment.factIds = [...plan.items[2].marketingAssignment.factIds];
  assert.equal(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "duplicate-task"), false);
});

for (const [name, functionText, appearance] of [
  ["防水背包", "面料可防水", "背包正面外观"],
  ["照明灯", "灯具提供照明", "灯体外壳"],
  ["清洁刷", "刷头可以清洁表面污渍", "刷毛与手柄外观"],
  ["收纳盒", "隔层可以分类收纳物品", "盒体外观"],
]) {
  test(`${name} derives a functional requirement from its own facts`, () => {
    const plan = buildCreationPlan({ productName: name, productDescription: `${appearance}，${functionText}`, skuGenerationEnabled: false, imageCount: 4,
      productInsights: { confirmed_facts: [
        { id: "look", text: appearance, kind: "appearance", source: "user", reference_indexes: [] },
        { id: "own-function", text: functionText, kind: "function", source: "user", reference_indexes: [] },
      ], selling_points: [{ id: "main-benefit", text: functionText, fact_ids: ["own-function"] }] } });
    assert.deepEqual(buildCreationMarketingQualityRequirements(plan).primaryFunctionFactIds, ["own-function"]);
    assert.ok(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"));
  });
}

test("appearance-only products acquire no invented functional requirement", () => {
  const plan = buildCreationPlan({ productName: "装饰摆件", productDescription: "圆形木质摆件", skuGenerationEnabled: false, imageCount: 1,
    productInsights: { confirmed_facts: [{ id: "look", text: "圆形木质外观", kind: "appearance", source: "user", reference_indexes: [] }] } });
  assert.deepEqual(buildCreationMarketingQualityRequirements(plan).primaryFunctionFactIds, []);
  assert.equal(auditCreationMarketingQuality(plan).issues.some((issue) => issue.code === "functional-proof-missing"), false);
});

test("quality metadata cannot cite unconfirmed facts", () => {
  const { input, payload } = draft();
  payload.suite_strategy.primary_fact_ids = ["invented-temperature"];
  assert.throws(() => applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 4, referenceCount: 1, primaryIndex: 1 }), /策略.*事实/);
});

const referenceImages = [{ filename: "gloves.png", mimeType: "image/png", base64: "eA==", buffer: Buffer.from("x") }];
const config = { baseUrl: "https://example.test/v1", responsesModel: "quality-test", apiKey: "test" };
const modelResponse = (payload) => Response.json({ output_text: JSON.stringify(payload) });
const requestContext = (init) => JSON.parse(JSON.parse(init.body).input[0].content[1].text);

const operationFacts = [
  { id: "palm", kind: "appearance", text: "掌面可见蜂窝纹理", source: "reference", referenceIndexes: [1] },
  { id: "zip", kind: "appearance", text: "袖口外侧可见拉链与拉片", source: "reference", referenceIndexes: [1] },
  { id: "tip", kind: "appearance", text: "拇指和食指可露出", source: "reference", referenceIndexes: [1] },
  { id: "grip", kind: "usage", text: "手持手机，手机屏幕未被触碰", source: "reference", referenceIndexes: [1] },
  { id: "contact", kind: "usage", text: "裸露的拇指接触手机屏幕", source: "reference", referenceIndexes: [1] },
];

test("reference-backed structures diversify independent focus while holding a phone does not prove an extra capability", () => {
  const storyboardOpenings = [
    { slot: 1, factIds: ["zip"] },
    { slot: 2, factIds: ["palm"] },
    { slot: 3, factIds: ["tip", "contact"] },
  ];
  const insights = { confirmedFacts: operationFacts, storyboardOpenings };
  const pairs = storyboardOpenings.map((opening) => assignCreationIndependentRenderFocus(insights, opening));
  assert.deepEqual(pairs, [["palm", "zip"], ["palm", "tip"], ["tip", "contact"]]);
  assert.deepEqual(assignCreationIndependentRenderFocus(insights, { slot: 3, factIds: ["grip"] }), ["zip", "tip"]);
  const pairedControl = {
    id: "pair-control", kind: "appearance", text: "每只手套腕部各有一个带圆形按钮的黑色控制器，屏幕显示55。",
    source: "reference", referenceIndexes: [1],
  };
  assert.ok(assignCreationIndependentRenderFocus({ ...insights, confirmedFacts: [...operationFacts, pairedControl] },
    { slot: 1, factIds: [pairedControl.id] }).includes(pairedControl.id));
});

test("batch repair restores assigned independent focus and keeps the accepted fusion", async () => {
  const { input, payload } = draft(6);
  Object.assign(input, { aiMarketingEnabled: true, analysisValidated: true, marketingBatchId: "render-focus", marketingBatchSize: 3, marketingBatchPosition: 2 });
  const keep = ["appearance", "control", "heat", "fingers"];
  input.productInsights.confirmed_facts = [
    ...input.productInsights.confirmed_facts.filter(({ id }) => keep.includes(id)),
    ...operationFacts,
  ];
  input.productInsights.storyboardOpenings = [
    { slot: 1, opening: "确认露指位置", factIds: ["tip"] },
    { slot: 2, opening: "查看袖口拉片", factIds: ["zip"] },
  ];
  payload.suite_strategy.functional_proofs[0].fact_ids = ["heat"];
  payload.items[1].fact_ids = ["heat"];
  const render = (row, functional_role, focus_fact_id, action, effect_visual, typography, copy) => ({
    ...row, fact_ids: [focus_fact_id], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
    marketing_goal: action, image_type: "selling-point-stack",
    creative_brief: { ...row.creative_brief, purpose: action, framing: action, action, evidence_focus: action, new_information: action,
      visual_form: "functional-render", functional_role, focus_fact_id, effect_visual, typography, text_density: "structured" },
    prompt: action + "。" + effect_visual + "。画布文字：“" + copy + "”。" + typography,
  });
  const fusion = render(payload.items[2], "fusion", "heat", "一只斜向架起另一只平放", "整只手套布面叠加暖色半透明光流来表现有据热效", "底栏居中宽体大字，辅文以小号等宽字靠右", "主动加热");
  const oldTip = render(payload.items[3], "independent", "tip", "佩戴后从侧面观察拇指开口", "冷色窄光擦亮拇指盖片边缘并保留真实织物", "上方两行衬线大字，副文贴近左边界", "拇指可露出");
  const unsupported = render(payload.items[4], "independent", "tip", "侧拍裸露的食指接触手机屏幕", "以侧光照亮食指接触手机屏幕的位置", "右侧竖栏用窄体字，上端单行短标题", "裸指接触屏幕");
  const contexts = [];
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    const context = JSON.parse(JSON.parse(init.body).input[0].content.find(({ text }) => text?.startsWith('{"task_count"')).text);
    contexts.push(context);
    if (!context.repair_request) {
      const initial = structuredClone(payload);
      initial.items.splice(2, 3, fusion, oldTip, unsupported);
      return modelResponse(initial);
    }
    const { accepted_items, targets } = context.repair_request;
    const items = targets.map(({ item_id, source_index }) => {
      const row = { ...payload.items[source_index - 1], item_id };
      if (item_id === oldTip.item_id || item_id === unsupported.item_id) {
        const byId = {
          appearance: ["斜向微距取景沿掌面查看灰色补片", "侧向柔光突出掌面织物补片可见的纹理", "掌面纹理"],
          palm: ["斜向微距取景沿掌面查看蜂窝", "侧向柔光突出掌面蜂窝纹理且保留黑色实物", "掌面蜂窝纹理"],
          zip: ["低角度近摄腕口拉片和缝线", "突出袖口拉片轮廓及其真实相邻结构", "可见袖口拉片"],
          fingers: ["正侧面静态展示指尖开口", "用微距侧光照清拇指盖片及露出的皮肤", "可露指尖"],
          tip: ["正侧面静态展示指尖开口", "用微距侧光照清拇指盖片及露出的皮肤", "拇指可露出"],
          heat: ["斜视弯曲手套上的暖色范围", "用半透明暖色覆盖弯曲手套的外层面料", "加热示意"],
        };
        const focus = context.independent_render_focus.find((id) => !accepted_items.some((item) => item.focus_fact_id === id)
          && (item_id === oldTip.item_id ? id !== "zip" : id === "zip")) || context.independent_render_focus[0];
        const [action, effect, copy] = byId[focus];
        return render(row, "independent", focus, action, effect,
          item_id === oldTip.item_id ? oldTip.creative_brief.typography : unsupported.creative_brief.typography, copy);
      }
      return row;
    });
    return modelResponse({ suite_strategy: payload.suite_strategy, items });
  } });
  assert.ok(contexts[0].independent_render_focus.includes("zip"));
  assert.equal(contexts[0].product_insights.storyboardOpenings, undefined);
  assert.ok(contexts[1].repair_request.issues.some(({ code, itemId }) => code === "functional-render-screen-evidence" && itemId === unsupported.item_id));
  assert.ok(contexts[1].repair_request.accepted_items.some(({ item_id, functional_role }) => item_id === fusion.item_id && functional_role === "fusion"));
  const { accepted } = plan.marketingPlan.quality.functionalRenders;
  assert.equal(accepted.find(({ role }) => role === "fusion")?.itemId, fusion.item_id);
  assert.deepEqual(accepted.filter(({ role }) => role === "independent").map(({ focusFactId }) => focusFactId).sort(),
    [...contexts[0].independent_render_focus].sort());
});

test("a valid draft needs one call and freezes quality with the exact prompts", async () => {
  const { input, payload } = draft();
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => { calls += 1; return modelResponse(payload); } });
  assert.equal(calls, 1);
  assert.equal(plan.marketingPlan.quality.repairRounds, 0);
  assert.equal(plan.marketingPlan.quality.functionalCoverage.covered, true);
  const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
  const stored = normalizeCreationSetManifest({ ...plan, setId: "quality-loop-test", effectivePlan: frozen });
  for (const candidate of [frozen, stored, buildCreationRepairPlan(stored)]) {
    assert.deepEqual(candidate.items.map((item) => item.prompt), plan.items.map((item) => item.prompt));
    assert.deepEqual(candidate.marketingPlan.quality, plan.marketingPlan.quality);
    assert.deepEqual(candidate.marketingPlan.suiteStrategy, plan.marketingPlan.suiteStrategy);
  }
});

test("missing functional expression is repaired locally without touching accepted items", async () => {
  const { input, payload } = draft();
  const initial = structuredClone(payload);
  initial.items[1].creative_brief.effect_visual = "";
  initial.items[1].prompt = "商品陈列并写加热两个字，米黄色温暖背景。";
  let calls = 0; let context;
  const events = [];
  let acceptedPlan;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, onProgress: (event) => events.push(event), fetchImpl: async (_url, init) => {
    calls += 1; context = requestContext(init);
    if (calls === 1) {
      acceptedPlan = applyCreationMarketingPlan(buildCreationPlan(input), initial, { count: 4, referenceCount: 1, primaryIndex: 1, creativeAgent: context.creative_agent });
      return modelResponse(initial);
    }
    assert.equal(context.task_count, 1);
    assert.equal(context.reuse_analysis, true);
    assert.deepEqual(context.repair_request.target_item_ids, ["ai-2"]);
    assert.equal(context.repair_request.accepted_items.length, 3);
    return modelResponse({ suite_strategy: payload.suite_strategy, items: [payload.items[1]] });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.marketingPlan.quality.repairRounds, 1);
  assert.equal(plan.marketingPlan.quality.issues.length, 0);
  assert.ok(events.some((event) => event.stage === "repairing"));
  for (const index of [0, 2, 3]) assert.equal(plan.items[index].prompt, acceptedPlan.items[index].prompt);
  assert.ok(plan.items[1].prompt.includes(payload.items[1].prompt));
});

test("fusion caption priority includes a missing independent render in the same repair", async () => {
  const { input, payload } = marketingPlanFixture(6);
  Object.assign(input, { aiMarketingEnabled: true, analysisValidated: true });
  input.productInsights.confirmed_facts.find(({ id }) => id === "heat").text = "资料标明手背和五指加热";
  input.productInsights.confirmed_facts.find(({ id }) => id === "battery").text = "标称3000mAh，未注明按件或按套";
  const render = (row, role, focus, effect, typography, copy) => ({
    ...row, image_type: "selling-point-stack", selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
    fact_ids: [focus], prompt: `${effect}。${typography}。画布文字：“${copy}”。`,
    creative_brief: { ...row.creative_brief, visual_form: "functional-render", text_density: "structured",
      functional_role: role, focus_fact_id: focus, effect_visual: effect, typography },
  });
  const fusion = render(payload.items[1], "fusion", "heat", "一只手套的手背和五指采用轮廓内的暖色半透明填色，另一只手套保持原色", "左边竖排标题加两段等宽字", "手背与五指热区加热示意");
  const first = render(payload.items[2], "independent", "fingers", "食指盖片翻起后露出指尖，放大呈现开口边缘", "下方小字一行靠右，主标题靠左", "食指开口");
  const second = render(payload.items[3], "independent", "appearance", "掌面灰色掌心纹理在侧光下清楚可见", "右边窄体大标题配顶部一行细字", "掌心纹理");
  payload.items.splice(1, 3, fusion, first, { ...second, creative_brief: { ...second.creative_brief, effect_visual: "" } });
  const repairedFusion = { ...fusion, fact_ids: ["heat", "battery", "runtime"],
    prompt: fusion.prompt + "容量文字：“标称3000mAh，未注明按件或按套”。续航文字：“45°C时约6小时”。" };
  let repair;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    const context = requestContext(init);
    if (!context.repair_request) return modelResponse(payload);
    repair ??= context.repair_request;
    return modelResponse({ suite_strategy: payload.suite_strategy, items: context.repair_request.targets.map(({ item_id, source_index }) =>
      [repairedFusion, second].find((row) => row.item_id === item_id) || payload.items[source_index - 1]) });
  } });
  assert.ok(repair.issues.some(({ itemId, functionalRole, factIds }) => itemId === fusion.item_id && functionalRole === "fusion" && factIds?.includes("battery")));
  assert.ok(repair.issues.some(({ itemId, functionalRole }) => itemId === second.item_id && functionalRole === "independent"));
  assert.ok(repair.accepted_items.some(({ item_id }) => item_id === first.item_id));
  assert.equal(plan.marketingPlan.quality.functionalRenders.accepted.length, 3,
    JSON.stringify(plan.marketingPlan.quality.issues.filter(({ code }) => code.startsWith("functional-render"))));
});

test("failed quality repair stops after two rounds and preserves a usable draft with advice", async () => {
  const { input, payload } = draft();
  payload.items[1].creative_brief.effect_visual = "";
  payload.items[1].prompt = "暖色商品陈列与参数卡。";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => {
    calls += 1;
    return modelResponse(calls === 1 ? payload : { suite_strategy: payload.suite_strategy, items: [payload.items[1]] });
  } });
  assert.equal(plan.marketingPlan.quality.repairRounds, 2);
  assert.equal(plan.marketingPlan.quality.status, "warning");
  assert.equal(plan.imageCount, 4);
  assert.ok(plan.warnings.some((warning) => warning.code === "marketing-quality-functional-proof-missing"));
  assert.equal(calls, 3);
});

test("repair output cannot replace accepted images or discard a target on invalid evidence", async () => {
  const { input, payload } = draft();
  const initial = structuredClone(payload);
  initial.items[1].creative_brief.effect_visual = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return modelResponse(initial);
    if (calls === 2) {
      const invalid = structuredClone(payload.items[1]); invalid.fact_ids = ["made-up-performance"];
      return modelResponse({ suite_strategy: payload.suite_strategy, items: [invalid] });
    }
    assert.match(requestContext(init).repair_request.previous_rejection, /商品事实/);
    return modelResponse({ suite_strategy: payload.suite_strategy, items: [payload.items[1]] });
  } });
  assert.equal(calls, 3);
  assert.equal(plan.items.length, 4);
  assert.match(plan.marketingPlan.quality.repairs[0].rejection, /商品事实/);
});

test("a repair that returns unrequested IDs is rejected rather than overwriting good work", async () => {
  const { input, payload } = draft();
  payload.items[1].creative_brief.effect_visual = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => {
    calls += 1; return modelResponse(calls === 1 ? payload : { suite_strategy: payload.suite_strategy, items: [payload.items[0]] });
  } });
  assert.ok(plan.marketingPlan.quality.repairs.every((record) => /指定图片 ID/.test(record.rejection)));
  assert.equal(plan.marketingPlan.quality.status, "warning");
  assert.equal(plan.imageCount, 4);
  assert.equal(calls, 3);
});

test("cancellation prevents the next quality repair request", async () => {
  const { input, payload } = draft();
  const controller = new AbortController();
  payload.items[1].creative_brief.effect_visual = "";
  let calls = 0;
  await assert.rejects(requestCreationMarketingPlan({ input, referenceImages, config, signal: controller.signal,
    onProgress: (event) => { if (event.stage === "validating") controller.abort(); },
    fetchImpl: async () => { calls += 1; return modelResponse(payload); },
  }), /abort/i);
  assert.equal(calls, 1);
});

test("same evidence and layout with a renamed purpose produces a warning", async () => {
  const { input, payload } = draft();
  const initial = structuredClone(payload);
  initial.items[3].creative_brief = { ...initial.items[2].creative_brief, purpose: "面向另一种买家", scene: "换个地点" };
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    return modelResponse(initial);
  } });
  assert.equal(calls, 1);
  assert.ok(plan.marketingPlan.quality.issues.some((issue) => issue.code === "duplicate-task" && issue.severity === "warning"));
});

test("manual image types without a functional image remain usable without being overwritten", async () => {
  const { input, payload } = draft();
  input.selectedRoles = ["product-detail", "product-detail", "product-detail", "product-detail"];
  payload.items.forEach((item) => { item.image_type = "detail-macro"; item.creative_brief.visual_form = "macro-evidence"; item.creative_brief.effect_visual = ""; });
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => { calls += 1; return modelResponse(payload); } });
  assert.equal(plan.marketingPlan.quality.status, "warning");
  assert.equal(plan.imageCount, 4);
  assert.ok(plan.items.every((item) => item.imageType === "detail-macro"));
  assert.equal(calls, 1);
});

test("an unchanged locked user prompt survives repair of a different frame", async () => {
  const { input, payload } = draft();
  const base = buildCreationPlan(input);
  input.platformItemOverrides = [{ slotKey: base.items[0].slotKey, prompt: "用户锁定的完整主体摄影，不添加文字。" }];
  const locked = buildCreationPlan(input).items[0];
  payload.items[0].item_id = locked.itemId;
  payload.items[0].image_type = locked.imageType;
  payload.items[0].prompt = locked.prompt;
  const initial = structuredClone(payload);
  initial.items[1].creative_brief.effect_visual = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return modelResponse(initial);
    assert.ok(requestContext(init).locked_items.some((item) => item.prompt === locked.prompt));
    return modelResponse({ suite_strategy: payload.suite_strategy, items: [payload.items[1]] });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.items[0].prompt, locked.prompt);
});

for (const [name, fact, visual] of [
  ["防水背包", "面料可防水", "在完整背包外表展示水珠沿表面滑落，保留真实面料，水珠关系作为防水功能示意"],
  ["照明灯", "灯具提供照明", "完整灯具发出可见光束并照亮旁边工作表面，用光照范围的创意示意表达照明收益"],
  ["清洁刷", "刷头可以清洁表面污渍", "完整刷子与待清洁表面接触，刷毛接触位置表现局部污渍移除过程，保持一个连续动作画面"],
  ["收纳盒", "隔层可以分类收纳物品", "在完整收纳盒中把物品分别放入参考支持的隔层，清楚展示容纳与分类关系和实际放入动作"],
]) {
  test(`${name} repairs its own functional expression without heating-specific logic`, async () => {
    const input = { productName: name, productDescription: `已知外观；${fact}`, imageCount: 2, skuGenerationEnabled: false, analysisValidated: true,
      productInsights: { confirmed_facts: [
        { id: "look", text: "已知外观", kind: "appearance", source: "user", reference_indexes: [] },
        { id: "function", text: fact, kind: "function", source: "user", reference_indexes: [] },
      ], selling_points: [{ id: "benefit", text: fact, fact_ids: ["function"] }] } };
    const suite_strategy = { core_buying_reason: fact, primary_fact_ids: ["function"], functional_proofs: [{ fact_ids: ["function"], buyer_benefit: fact, visual_evidence: visual }] };
    const items = [
      { item_id: "identity", image_type: "generic-hero", title: "商品整体外观", marketing_goal: "核对完整商品身份", fact_ids: ["look"], prompt: "以真实外观展示完整商品主体，保持简单留白。",
        creative_brief: { purpose: "认识商品", scene: "简洁陈列环境", action: "完整商品静态展示", framing: "整体留白摄影", evidence_focus: "外观比例", visual_form: "product-photograph", text_density: "minimal", new_information: "建立商品身份", effect_visual: "" } },
      { item_id: "function", image_type: "comparison-proof", title: "核心功能表现", marketing_goal: "看见实际功能作用和收益", fact_ids: ["function"], prompt: visual,
        creative_brief: { purpose: "理解功能作用", scene: "功能适用环境", action: "展示当前商品功能", framing: "完整主体与可见作用关系", evidence_focus: fact, visual_form: "functional-render", text_density: "minimal", new_information: "功能如何实际发生", effect_visual: visual } },
    ].map((item) => ({ audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [], reference_indexes: [], ...item }));
    const bad = structuredClone(items); bad[1].prompt = "商品居中加功能文字说明。"; bad[1].creative_brief.effect_visual = "";
    let calls = 0;
    const plan = await requestCreationMarketingPlan({ input, referenceImages: [], config, fetchImpl: async (_url, init) => {
      calls += 1;
      if (calls === 1) return modelResponse({ suite_strategy, items: bad });
      assert.deepEqual(requestContext(init).quality_requirements.primaryFunctionFactIds, ["function"]);
      return modelResponse({ suite_strategy, items: [items[1]] });
    } });
    assert.equal(calls, 2);
    assert.equal(plan.marketingPlan.quality.functionalCoverage.covered, true);
    assert.ok(plan.items[1].prompt.startsWith(visual));
    assert.doesNotMatch(plan.items[1].prompt, /加热|热流/);
  });
}

test("identical framing and text density across non-opening images triggers layout advice", () => {
  const { input, payload } = marketingPlanFixture(6);
  for (const item of payload.items) {
    item.creative_brief.framing = "商品居中，周围四个圆形信息框，底部卖点条";
    item.creative_brief.visual_form = "information-layout";
    item.creative_brief.text_density = "structured";
  }
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 6, referenceCount: 1, primaryIndex: 1 });
  assert.equal(plan.items[0].marketingAssignment.creativeBrief.text_density, "none");
  assert.equal(auditCreationMarketingQuality(plan).issues.filter((issue) => issue.code === "layout-repetition").length, 3);
});

test("English product names prioritize their evidenced main function over secondary operation", () => {
  const plan = { productName: "Heated Gloves", productInsights: { confirmedFacts: [
    { id: "finger", text: "Gloves allow finger operation", kind: "function" },
    { id: "heat", text: "Gloves use a heated element", kind: "function" },
  ], sellingPoints: [] } };
  assert.deepEqual(buildCreationMarketingQualityRequirements(plan).primaryFunctionFactIds, ["heat"]);
});

test("multiple explicitly named core functions are not satisfied by showing just one", () => {
  const { input, payload } = draft();
  input.productName = "防水加热手套";
  input.productInsights.confirmed_facts.push({ id: "waterproof", text: "面料支持防水", kind: "function", source: "reference", reference_indexes: [1] });
  const plan = applyCreationMarketingPlan(buildCreationPlan(input), payload, { count: 4, referenceCount: 1, primaryIndex: 1 });
  const report = auditCreationMarketingQuality(plan);
  assert.ok(report.requirements.primaryFunctionFactIds.includes("heat"));
  assert.ok(report.requirements.primaryFunctionFactIds.includes("waterproof"));
  assert.ok(report.issues.some((issue) => issue.code === "functional-proof-missing" && issue.factIds.includes("waterproof")));
});

test("local patches merge by the original position even when a rejected row reused a valid ID", async () => {
  const { input, payload } = draft();
  const initial = structuredClone(payload);
  initial.items[0].item_id = initial.items[2].item_id;
  initial.items[0].fact_ids = ["unconfirmed"];
  initial.items[2].creative_brief.new_information = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async (_url, init) => {
    calls += 1;
    if (calls === 1) return modelResponse(initial);
    const context = requestContext(init);
    assert.deepEqual(context.repair_request.targets.map((row) => row.source_index), [1, 3]);
    return modelResponse({ suite_strategy: payload.suite_strategy, items: context.repair_request.targets.map((row) => ({ ...payload.items[row.source_index - 1], item_id: row.item_id })) });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.items.find((item) => item.itemId === "ai-3").marketingAssignment.sourceIndex, 3);
  assert.equal(plan.marketingPlan.validation.removedItems.length, 0);
  assert.equal(plan.items[0].marketingAssignment.sourceIndex, 1);
  assert.notEqual(plan.items[0].itemId, "ai-3");
  assert.equal(plan.imageCount, 4);
});

test("a repaired prompt cannot displace an already accepted task via prompt deduplication", async () => {
  const { input, payload } = draft();
  const initial = structuredClone(payload);
  initial.items[0].creative_brief.new_information = "";
  let calls = 0;
  const plan = await requestCreationMarketingPlan({ input, referenceImages, config, fetchImpl: async () => {
    calls += 1;
    if (calls === 1) return modelResponse(initial);
    const item = structuredClone(payload.items[0]);
    if (calls === 2) item.prompt = payload.items[3].prompt;
    return modelResponse({ suite_strategy: payload.suite_strategy, items: [item] });
  } });
  assert.equal(calls, 2);
  assert.equal(plan.imageCount, 4);
  assert.ok(plan.items[3].prompt.includes(payload.items[3].prompt));
});
