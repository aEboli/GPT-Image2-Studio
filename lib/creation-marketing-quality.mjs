import { createHash } from "node:crypto";
import { MAX_CREATION_MARKETING_BATCH_COPIES, MAX_CREATION_MARKETING_BATCH_SCHEMES } from "./creation-marketing-batch.mjs";
import { resolveCreationPlanCounts } from "./creation-plan-counts.mjs";
import { getCreationSceneActionGroup, isCreationUseSceneTask } from "./creation-product-insights.mjs";
import { CREATION_MARKETING_CAROUSEL_REVIEW_CONTRACT, creationMarketingCarouselReviewContext, summarizeCreationMarketingCarousel } from "./creation-marketing-carousel-review.mjs";

const list = (value) => Array.isArray(value) ? value : [];
const text = (value) => typeof value === "string" ? value.trim() : "";
const ids = (value) => [...new Set(list(value).map(text).filter(Boolean))];

export const CREATION_MARKETING_VISUAL_FORMS = ["product-photograph", "use-scene", "macro-evidence", "functional-render", "commercial-cg", "information-layout", "contents-layout", "variant-layout"];
export const CREATION_MARKETING_TEXT_DENSITIES = ["none", "minimal", "structured"];
const MAX_SIMILAR_IMAGES = 2;
const string = { type: "string" };
const factIds = { type: "array", items: string };
export const CREATION_MARKETING_STRATEGY_SCHEMA = {
  type: "object", additionalProperties: false, required: ["core_buying_reason", "primary_fact_ids", "functional_proofs"],
  properties: {
    core_buying_reason: string, primary_fact_ids: factIds,
    functional_proofs: { type: "array", maxItems: 3, items: {
      type: "object", additionalProperties: false, required: ["fact_ids", "buyer_benefit", "visual_evidence"],
      properties: { fact_ids: factIds, buyer_benefit: string, visual_evidence: string },
    } },
  },
};

function normalize(value) {
  return text(value).toLowerCase().replace(/展示|呈现|体现|突出|强调|show|display/gu, "").replace(/[\p{P}\p{Z}\d\s]/gu, "");
}

function visualPromptContent(value) {
  return text(value).toLowerCase()
    .replace(/(?:画布文案|画布文字|标题文案|新增文案|overlay text|on-image text|headline|caption)\s*[:：]\s*(?:"[^"]*"|“[^”]*”|«[^»]*»|'[^']*'|[^\n。.;；]+)/gu, "")
    .replace(/(?:第\s*\d+\s*(?:张|个|幅)|\b(?:image|scene|option|variation)\s*(?:#|no\.?)?\s*\d+)\s*(?:独立营销画面)?/gu, "");
}

function visualPromptKey(value) {
  return visualPromptContent(value).replace(/[\p{P}\p{Z}\s]/gu, "");
}

function authoredPromptOf(item) {
  const authored = text(item.marketingAssignment?.authoredPrompt);
  return authored && text(item.prompt).includes(authored) ? authored : "";
}

function nearScenePrompts(left, right) {
  const a = visualPromptContent(authoredPromptOf(left));
  const b = visualPromptContent(authoredPromptOf(right));
  if (!a || !b || !isCreationUseSceneTask(left) || !isCreationUseSceneTask(right)) return false;
  const numbers = (value) => (value.match(/\d+(?:[.,]\d+)?/gu) || []).sort().join("|");
  if (numbers(a) !== numbers(b)) return false;
  // 共同保真描述可能很长；双方都改写了实际内容时，不凭全文重叠率作高置信判断。
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start += 1;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  if (normalize(a.slice(start, endA)) && normalize(b.slice(start, endB))) return false;
  const action = getCreationSceneActionGroup({ action: a });
  return Boolean(action && action === getCreationSceneActionGroup({ action: b }) && similarity(a, b) >= 0.8);
}

function tokens(value) {
  const content = normalize(value);
  const common = new Set(["the", "and", "with", "from", "this", "that", "product", "show", "display", "image", "for", "into"]);
  const result = new Set((text(value).toLowerCase().match(/[a-z]{2,}/gu) || []).filter((token) => !common.has(token)));
  for (const part of content.match(/[\p{Script=Han}]+/gu) || []) {
    for (let index = 0; index < part.length - 1; index += 1) result.add(part.slice(index, index + 2));
  }
  return result;
}

function similarity(left, right) {
  if (!normalize(left) || !normalize(right)) return 0;
  if (normalize(left) === normalize(right)) return 1;
  const a = tokens(left); const b = tokens(right);
  const shared = [...a].filter((token) => b.has(token)).length;
  return shared / Math.max(1, a.size + b.size - shared);
}

function framingSignature(value) {
  const raw = text(value).toLowerCase();
  const match = (rules) => rules.findIndex((rule) => rule.test(raw));
  return {
    distance: match([/微距|macro/u, /近景|特写|紧框|近距离|极近|close[ -]?up|rapproch[ée]|gros plan|plan serré/u, /中景|medium shot|plan moyen/u, /全景|远景|wide|establishing|plan large/u, /完整|全貌|full product/u]),
    angle: match([/俯拍|俯视|top[ -]?down|overhead|(?:en |légère )plongée/u, /侧面|侧向|side view|latéral/u, /正面|正视|front view|de face/u, /过肩|over[ -]the[ -]shoulder/u]),
    layout: match([/拼图|多格|多面板|collage|multi[ -]?panel/u, /分屏|左右对比|split[ -]?screen/u]),
  };
}

function framingMatches(left, right) {
  const a = framingSignature(left); const b = framingSignature(right);
  if (a.distance >= 0 && b.distance >= 0 && a.distance !== b.distance
    || a.angle >= 0 && b.angle >= 0 && a.angle !== b.angle || a.layout !== b.layout) return false;
  if (similarity(left, right) >= 0.8) return true;
  return a.distance >= 0 && a.distance === b.distance && a.layout === b.layout
    && (a.angle === b.angle || a.angle < 0 || b.angle < 0);
}

function isCatalogOpening(brief, opening, first, campaignFacts, confirmedFacts) {
  const photograph = brief.visual_form === "product-photograph";
  const sizeComparison = opening.imageType === "dimension-fit" && (photograph || ["information-layout", "variant-layout"].includes(brief.visual_form))
    || opening.imageType === "variant-comparison" && ["product-photograph", "variant-layout"].includes(brief.visual_form)
      && list(confirmedFacts).some(({ id, kind, text: claim }) => kind === "spec" && campaignFacts.includes(id) && dimensionValues(claim).size);
  if (!photograph && !sizeComparison) return false;
  const whiteBackdrop = /纯白|白底|\bfond blanc\b|\bwhite (?:background|backdrop|studio)\b/iu.test(brief.scene);
  if (photograph && !sizeComparison && brief.text_density === "none" && whiteBackdrop) return true;
  const scene = sizeComparison ? [brief.scene, ...positiveCopyClauses(authoredPromptOf(opening)).slice(0, 2)].join(" ") : brief.scene;
  if (!whiteBackdrop && !/浅色(?:背景|台面|平面)|浅灰(?:中性)?(?:底|背景|摄影棚|棚拍)|浅底|冷白棚拍|\b(?:fond|plan) (?:gris )?clair\b|\bfond blanc\b|\blight (?:(?:gray|grey) )?(?:background|backdrop|surface)\b/iu.test(scene)) return false;
  const { distance, layout } = framingSignature(brief.framing);
  if (distance === 0 || distance === 1 || layout >= 0) return false;
  const paired = /两[只件个款]|双只|成对|一双|\b(?:pair|paire|two (?:gloves|samples|products)|deux (?:gants|modèles|produits|échantillons))\b/iu;
  if (sizeComparison) {
    const catalogPose = first.marketingAssignment?.creativeBrief?.action || "";
    if (!["clean-catalog-main", "generic-hero"].includes(first.imageType) || !paired.test(catalogPose)) return false;
    const pose = [brief.action, brief.framing, ...positiveCopyClauses(authoredPromptOf(opening)).slice(0, 2)].join(" ");
    const twoSizes = paired.test(pose) || /(?:两码|两种尺码)各[一1][只件]/u.test(pose);
    const opposingViews = /不同视面|一正一反|一掌一背|掌背对照|掌面(?:斜)?朝上|\bpaume vers (?:le haut|l[’']objectif)\b/iu;
    return twoSizes && /平放|平铺|俯拍|\b(?:laid flat|flat lay|vue (?:à plat|du dessus|de dessus)|top[ -]down|pos[ée]e?s? (?:verticalement|côte à côte))\b|(?<!\p{L})à plat\b/iu.test(pose)
      && /并排|并列|并放|对齐|一左一右|手背朝上|背面朝上|\b(?:side[ -]by[ -]side|aligned|align[ée]e?s?|côte à côte|dos vers le haut)\b/iu.test(pose)
      && !/叠放|交叠|套叠|错层|佩戴|手持|托住|\b(?:overlap\w*|layered|held|worn|superpos[ée]e?s?|deux niveaux)\b/iu.test(pose)
      && (!opposingViews.test(pose) || opposingViews.test(catalogPose));
  }
  return ["none", "minimal"].includes(brief.text_density) && paired.test(brief.action)
    && /并排|并列|左右对称|平铺对称|对称平铺|镜像|\b(?:side[ -]by[ -]side|mirrored|côte à côte|en miroir)\b/iu.test(brief.action)
    && !/佩戴|手持|错层|掌背对照|一正一反|一掌一背|\b(?:worn|held|different heights|deux niveaux)\b/iu.test(brief.action);
}

const BATCH_COMPARISON_LIMIT = 4;
const BATCH_SHARED_IMAGE_TYPES = new Set(["clean-catalog-main", "spec-table", "dimension-fit"]);
const briefText = (value) => text(value).slice(0, 160);

function sizeVariantDecision(plan, factIds) {
  if (!factIds.length) return "";
  const facts = list(plan.productInsights?.confirmedFacts);
  const sizes = [];
  for (const id of factIds) {
    const fact = facts.find((entry) => entry.id === id && entry.kind === "spec");
    const references = list(fact?.referenceIndexes);
    const label = text(fact?.text).match(/^(?:尺码\s*)?(?:(标准|加大|特大|小型|中型|大型)(?:款|码)?(?:尺寸)?|(standard|small|medium|large|extra[ -]large|gr[öo](?:ß|ss|ess)er)(?:\s+size)?)(?:\s*[（(][^）)\n]{1,40}[）)])?\s*[:：]\s*(.+)$/iu);
    if (!references.length || !label) return "";
    const [, chinese, english, claim] = label;
    if (factIds.length === 1) {
      if ((claim.match(/\d+(?:[.,]\d+)?\s*(?:[cm]m\b|in\b|厘米|毫米|英寸)/giu) || []).length < 2) return "";
      return `${[...references].sort().join(",")}:${normalize(claim)}`;
    }
    const dimensions = dimensionValues(claim);
    if (![...dimensions.values()].some((values) => values.size >= 2)) return "";
    const measurements = [...dimensions].map(([unit, values]) => [unit, [...values].sort((a, b) => a - b)]).sort();
    const size = normalize(english);
    const name = chinese || (size === "standard" ? "标准" : germanLargerSize.test(english) ? "加大" : size);
    sizes.push({ name, references, measurements });
  }
  if (new Set(sizes.map(({ name }) => name)).size !== sizes.length) return "";
  const sharedReferences = [...new Set(sizes[0].references)].filter((index) => sizes.every(({ references }) => references.includes(index)));
  if (!sharedReferences.length) return "";
  return JSON.stringify([sharedReferences.sort(), sizes.map(({ name, measurements }) => [name, measurements]).sort()]);
}

const railGrip = /(?:握(?:住|紧|持|着)?|抓住|(?:指|掌)[^，,。.;；\n]{0,9}(?:环绕|围绕))[^，,。.;；\n]{0,16}(?:扶手|栏杆|横杆|直杆|金属杆|圆柱(?:把手|握把))|\b(?:grasp|grip|hold|saisit|agrippe|serre)\w*\b[^,.;\n]{0,40}\b(?:rambarde|rampe|perche|barre (?:métallique|verticale)|poign[ée]e cylindrique|handrails?|railings?|cylindrical handle)\b|\bdoigts?[^,.;\n]{0,32}\b(?:repli[ée]\w*|enroul[ée]\w*|fl[ée]chi\w*) autour (?:d[’']une|de la) (?:fine |petite )?(?:barre|rampe|rambarde|perche)\b/iu;
const wornGlove = /穿戴|佩戴|手戴|一只戴|\bworn\b|\bportée?s?(?!\p{L})/iu;
const restingOtherGlove = /(?:另一只|第二只|[左右]手套)[^，。；\n]{0,16}(?:平放|静置)|(?:另一只|第二只|[左右]手(?:完整)?手套|[左右]手套)(?:完整)?(?:放在|在)后(?:方|景)?|\b(?:other|second) [^,.;\n]{1,36}\b(?:rests?|lies|laid flat)\b|\bl[’']autre [^,.;\n]{1,36}\b(?:repose|posée?s?)(?!\p{L})|\b(?:le|un) gant posé(?!\p{L})/iu;

function commonFunctionPose(brief, authored) {
  const action = text(brief.action);
  const framing = text(brief.framing);
  const pose = action + "\n" + text(brief.effect_visual);
  const worn = wornGlove.test(pose);
  const interaction = /提住|握住|夹持|开合|拉动|按下|按压|触屏|\b(?:grips?|grasp\w*|press\w*|saisit|serre|appuie|agripp\w*)\b/iu.test(action);
  const openHands = /双手[^。；\n]{0,28}(?:张开|微张|展开)|\b(?:both|two) hands[^.;\n]{0,25}(?:open|spread)\w*|\bdeux mains ouvertes\b/iu.test(action);
  const facingCamera = /(?:手背|背面)朝(?:向?镜头|前)|背朝镜头|\b(?:backs?|dorsal sides?)\s+(?:facing|towards?)\s+(?:the\s+)?(?:camera|viewer)|\bdos (?:vers l[’']objectif|face (?:à la )?caméra)|\bdos de chaque main\b/iu;
  const offset = /交错|错位|一前一后|[vＶ]\s*形|\b(?:staggers?|staggered|décalé\w*|chevauch\w*)\b/iu;
  const diagonal = /斜放|\b(?:placed|arranged|aligned|laid) diagonally\b|\bdiagonally (?:placed|arranged|aligned|laid)\b|\b(?:pos|dispos|plac|align)é\w* en diagonale\b/iu;
  const actionFrame = action + "\n" + framing;
  if (railGrip.test(action + "\n" + authored)
    && /(?:手背|腕背|\bdos (?:du gant|de la main)\b|\bback of (?:the )?(?:hand|glove)\b)/iu.test(brief.effect_visual)
    && /局部(?:暖光|热区)|\blueur ambrée localisée\b|\blueur ambrée[^.;]{0,24}\blocalisée\b|\blocali[sz]ed (?:amber|warm)\b/iu.test(brief.effect_visual)) return "rail-grip-local-back-effect";
  if (openHands && facingCamera.test(pose) && !interaction && !offset.test(actionFrame) && !diagonal.test(actionFrame)) return "paired-worn-back-facing";
  if (worn && restingOtherGlove.test(pose) && !interaction) return "paired-worn-and-resting";
  const render = ["functional-render", "commercial-cg"].includes(brief.visual_form);
  if (!render && brief.visual_form !== "information-layout") return "";
  const paired = /两[只件]|双[只件]|一对|一双|\b(?:both|two|pair|deux|paire)\b/iu;
  const laidFlat = /平放|\b(?:laid|lying|placed) flat\b|(?<!\p{L})à plat\b|\bposé(?:e|s|es)? dos vers le haut\b/iu;
  const backUp = /背面朝上|手背朝上|\b(?:backs?|dorsal sides?)\s*(?:facing\s*)?up\b|\bdos (?:vers le haut|en haut)\b/iu;
  const differentArrangement = /佩戴|戴手套|提住|握|悬|开合|前后|\b(?:wear\w*|worn|hold\w*|held|float\w*)\b|\b(?:porté\w*|suspend\w*)\b/iu;
  const frame = action + "\n" + authored;
  if (differentArrangement.test(action) || offset.test(frame + "\n" + framing)) return "";
  const pairedAction = paired.test(action);
  const palmFacing = /掌[面心]朝(?:向?镜头|前)|\bpalms?\s+(?:facing|towards?)\s+(?:the\s+)?(?:camera|viewer)|\bpaume[s]? (?:vers l[’']objectif|face (?:à la )?caméra)/iu;
  const palmUp = /掌面朝上|掌心朝上|正面朝上|\b(?:palm|front|face)\s*(?:facing\s*)?up\b|\bpaume (?:vers le haut|en haut)\b/iu;
  const visibleBack = /\bdos (?:vers l[’']objectif|visibles?)\b/iu.test(authored);
  const sideBySide = /并排|并列|\bside[ -]by[ -]side\b|\bcôte à côte\b/iu;
  const upright = /竖立|\bupright\b|\b(?:dressé|debout|verticalement)/iu;
  // A numbered overlay or a slight tilt can leave the same side-by-side silhouette.
  if (pairedAction && sideBySide.test(frame) && (backUp.test(frame) || visibleBack || facingCamera.test(frame))
    && !worn && !interaction && !differentArrangement.test(authored) && !upright.test(frame)
    && !palmFacing.test(frame) && !palmUp.test(frame) && framingSignature(framing).layout < 0) return "paired-back-up";
  if (!render || diagonal.test(frame)) return "";
  if (pairedAction && facingCamera.test(action) && !palmFacing.test(action) && !worn && !interaction && !laidFlat.test(frame)) {
    return "paired-static-back-facing";
  }
  if (/竖立|\bupright\b/iu.test(action)) return "";
  if (pairedAction) {
    if (backUp.test(action)) return "paired-back-up";
    if (palmUp.test(action)) return "paired-front-up";
  }
  const supportedPair = pairedAction && visibleBack && !worn && !interaction
    && /\bposé(?:e?s?) sur (?:un plan|une surface|une table)\b/iu.test(authored)
    && !upright.test(frame);
  if ((laidFlat.test(frame) || supportedPair) && (backUp.test(frame) || visibleBack)
    && !palmFacing.test(frame) && !palmUp.test(frame)) {
    const single = /单只|\b(?:un seul gant|(?:one|a single) glove)\b/iu;
    if (!pairedAction && !paired.test(framing) && single.test(frame + "\n" + framing)) return "single-back-up";
    if (paired.test(frame)) return "paired-back-up";
  }
  return "";
}

// Normalize measurement characters for comparisons while retaining the authored copy.
const measurementText = (value) => text(value).replace(/[０-９Ａ-Ｚａ-ｚ．，＋－℃℉]/gu, (character) => character.normalize("NFKC"));
const measurementNumber = (value) => value.replace(/[−–]/gu, "-").replace(/\s/gu, "").replace(",", ".").replace(/^\+/u, "");
const measurementStart = /(?<!\d)(?<!\d[.,])/u.source;
const signedAmount = /[−–+-]?[^\S\r\n]*\d+(?:\p{Zs}\d{3})*(?:[.,]\d+)?/u.source;
const measurementAmount = measurementStart + "(" + signedAmount + ")";
const temperatureUnit = /°\s*[CFС]/iu;
const temperatureSeparator = /\s*[/／、]\s*|,\p{Zs}+/u;
const temperaturePattern = new RegExp(measurementStart + "(" + signedAmount
  + "(?:(?:" + temperatureSeparator.source + ")" + signedAmount + ")*)\\s*(" + temperatureUnit.source + ")", "giu");
const temperatureReadings = (value) => Array.from(measurementText(value).matchAll(temperaturePattern)).flatMap(([, amounts, unit]) => {
  const normalizedUnit = unit.toLowerCase().replace(/\s/gu, "").replace("с", "c");
  return amounts.split(temperatureSeparator).map((amount) => ({ amount: measurementNumber(amount), unit: normalizedUnit }));
});
const settingNumbers = (value) => [...new Set((measurementText(value).match(/\d+(?:[.,]\d+)*/gu) || []).map(measurementNumber))];
const temperatureValues = (value) => temperatureReadings(value).map(({ amount }) => amount);
const QUOTED_COPY = /"([^"]+)"|„([^“”]+)[“”]|“([^”]+)”|«([^»]+)»|»([^«]+)«|「([^」]+)」|『([^』]+)』|(?<![\p{L}\p{N}])'([^\r\n]+?)'(?![\p{L}\p{N}])|‘([^\r\n]+?)’(?![\p{L}\p{N}])/gu;
const COPY_CLAUSES = new RegExp("(?:" + QUOTED_COPY.source + String.raw`|[^"„“«»「『。；;.!?\n]|(?<=\d)\.(?=\d))+`, "gu");

function quotedCopy(prompt) {
  return Array.from(prompt.matchAll(QUOTED_COPY), (match) => match.slice(1).find(Boolean));
}

function positiveCopyClauses(prompt) {
  // A period inside the closing quote also separates a following instruction.
  const clauses = prompt.replace(QUOTED_COPY, (quote) => /[.!?。]\s*["“”»«」』'’]$/u.test(quote) ? quote + "." : quote)
    .match(COPY_CLAUSES) || [];
  return clauses
    .filter((clause) => !/不要|禁止|不(?:列出|添加|展示|显示)|\b(?:do not|don't|without showing|ne pas|sans (?:afficher|ajouter|indiquer|lister))\b/iu.test(clause));
}

function settingCopyLabels(prompt) {
  const temperatureList = /(?:\d+(?:[.,]\d+)?\s*(?:°\s*[CFС])?\s*(?:[,/、]\s*(?:(?:and|et|or|ou)\s+)?|\b(?:and|et|or|ou)\s+|和\s*))+\d+(?:[.,]\d+)?\s*(?:°\s*[CFС])?/giu;
  return positiveCopyClauses(prompt).flatMap((clause) => {
    const labels = quotedCopy(clause);
    // A table can quote each numbered row separately. Only combine unit-bearing values, not row numbers or physical screen digits.
    const temperatureRows = labels.flatMap(temperatureValues);
    const lists = (measurementText(clause).replace(/["„“”«»「」『』'‘’]/gu, "").match(temperatureList) || [])
      .filter((group) => temperatureUnit.test(group));
    return [...[...labels, ...lists].map(settingNumbers), temperatureRows];
  });
}

const cyrillicHour = /(?:год(?:ина|ини|ин)?|ч(?:ас(?:а|ов)?)?)/u.source;
const capacitySeparator = /\s*[·⋅.]?\s*/u.source;
const alphabeticUnitEnd = /(?![\p{Script=Latin}\p{Script=Cyrillic}\p{N}_])/u.source;
const capacityPattern = new RegExp(measurementAmount + "\\s*-?\\s*(?:(?:m\\s*a" + capacitySeparator + "h|м\\s*а" + capacitySeparator + cyrillicHour + "|м\\s*а\\s*[·⋅]\\s*г"
  + "|(?<amp>a" + capacitySeparator + "h|а" + capacitySeparator + cyrillicHour + ")"
  + "|(?<watt>w" + capacitySeparator + "h|вт" + capacitySeparator + cyrillicHour + "))" + alphabeticUnitEnd
  + "|毫安[时時]|ミリアンペア時|밀리암페어\\s*시)", "giu");

function capacityValues(value) {
  return Array.from(measurementText(value).matchAll(capacityPattern), (match) =>
    measurementNumber(match[1]) + (match.groups.amp ? "ah" : match.groups.watt ? "wh" : "mah"));
}

export function hasAssignedCreationCapacityCopy(prompt, facts) {
  const values = new Set(facts.flatMap(({ text: claim }) => capacityValues(claim)));
  return values.size > 0 && positiveCopyClauses(prompt).some((clause) => {
    const canvasValues = /画布(?:上)?(?:标注|写|显示)|\b(?:on.canvas|on.image|flat text|texte plat|sur la toile)\b/iu.test(clause)
      ? capacityValues(clause) : quotedCopy(clause).flatMap(capacityValues);
    return canvasValues.some((value) => values.has(value));
  });
}

const unknownCapacityScope = /\b(?:not (?:specif(?:ied|y)|stat(?:ed|e)|indicat(?:ed|e))|unspecified|non pr[ée]cis[ée]e?|non sp[ée]cifi[ée]e?|sans (?:pr[ée]ciser|sp[ée]cifier)|ne (?:pr[ée]cise|sp[ée]cifie|dit|indique) pas|n['’]est pas (?:pr[ée]cis[ée]e?|sp[ée]cifi[ée]e?))(?!\p{L})|未注明|未说明|未明确|不清楚|不明确|未知/iu;
const capacityScopeUnits = /按件|按套|单只|每只|单件|每件|整套|每双|每对|\bper (?:item|unit|piece|glove|pair|set)\b|\bpar (?:article|unit[ée]|pi[èe]ce|gant|paire|lot|ensemble)\b|(?<!\p{L})[àa] (?:la paire|une paire|un seul gant)\b|\bfor (?:the pair|a single glove)\b/iu;
const unknownCapacityScopeIn = (value) => positiveCopyClauses(value).some((clause) =>
  /(?:nicht (?:angegeben|spezifiziert)|ohne Angabe)/iu.test(clause) && /(?:pro|je|für) (?:Handschuh|Paar|Stück)/iu.test(clause)
  || unknownCapacityScope.test(clause) && (capacityScopeUnits.test(clause)
    || /\b(?:un gant|pi[èe]ce|une main)(?:,\s*(?:ou\s+)?|\s+ou\s+|,\s+le contr[ôo]leur ou\s+)(?:(?:une|la) )?paire\b/iu.test(clause)));

export function assignedCreationCapacityCaption(prompt, facts) {
  const values = new Set(facts.flatMap(({ text: claim }) => capacityValues(claim)));
  const copy = positiveCopyClauses(prompt).flatMap(quotedCopy).map(text);
  const value = copy.find((line) => capacityValues(line).some((entry) => values.has(entry)));
  const scope = copy.find(unknownCapacityScopeIn);
  return value && scope ? [...new Set([value, scope])] : [];
}

const repeatsCapacityScope = (label) => /容量|(?<![\p{L}\p{N}])(?:capacity|capacit[ée])(?![\p{L}\p{N}])/iu.test(label) && capacityScopeUnits.test(label)
  && (unknownCapacityScope.test(label) || /\b(?:[àa] pr[ée]ciser|to be confirmed)\b/iu.test(label));

function capacityOpeningNeedsReframe(item) {
  const clauses = positiveCopyClauses(authoredPromptOf(item).split("\nSCENE DIRECTION:", 1)[0])
    .map((clause) => clause.replace(QUOTED_COPY, ""));
  const angles = clauses.join(" ");
  const sideReadout = /侧视|侧面|\b(?:side view|side profile|de profil|profil d['’]un)\b/iu.test(angles)
    && !/三分之四|四分之三|斜俯|3\s*\/\s*4|\b(?:three.quarter|oblique)\b/iu.test(angles)
    && clauses.some((clause) => /(?:屏显|显示屏|屏幕|控制器)[^，。]{0,14}(?:显示|读数|清晰|可读|\d)|\b(?:[ée]cran|contr[ôo]leur|screen|display)\b[^,]{0,32}(?:\b(?:affiche|affichant|lisible|readable|show(?:s|ing))\b|\d)/iu.test(clause));
  const frontal = /(?:控制器|腕背|手背)[^。；]{0,20}(?:正对|朝向?镜头)|\b(?:contr[ôo]leur|screen|controller|dos) (?:tourn[ée]|face|facing|faces?)[^.;]{0,16}(?:objectif|cam[ée]ra|lens)\b/iu;
  const fullFingers = /五指[^。；]{0,12}(?:全(?:部)?可见|全部入镜)|\b(?:cinq doigts|five fingers)[^.;]{0,30}(?:visibles?|in (?:the )?frame)\b/iu;
  const catalogPose = /整只[^。；]{0,18}(?:平放|平铺)|(?:完整|整只)[^。；]{0,14}(?:手背|腕背)朝上|\b(?:complete|entire|full) (?:black )?(?:glove|product)\b[^.;]{0,36}\b(?:laid flat|back facing up)\b|\b(?:gant|produit)[^.;]{0,22}\bcomplet\b[^.;]{0,30}\bpos[ée] à plat\b/iu;
  return sideReadout || catalogPose.test(angles) || clauses.some((clause) => frontal.test(clause)) && clauses.some((clause) => fullFingers.test(clause));
}

export function removeRepeatedCreationCapacityCaption(prompt, facts) {
  const values = new Set(facts.flatMap(({ text: claim }) => capacityValues(claim)));
  const labels = quotedCopy(prompt);
  if (!values.size || !labels.length || labels.some((label) => {
    const found = capacityValues(label);
    return found.length ? !found.every((value) => values.has(value)) : !repeatsCapacityScope(label);
  })) return "";
  const segments = new RegExp(COPY_CLAUSES.source + "[。；;.!?\\n]*", "gu");
  const trimmed = prompt.replace(segments, (segment) => {
    if (!quotedCopy(segment).length || !positiveCopyClauses(segment).length
      || !/画布|排版|\b(?:text|texte|typographie|typography|caption|libell[ée])\b/iu.test(segment)) return segment;
    return "";
  }).trim();
  if (!trimmed || trimmed === prompt || quotedCopy(trimmed).length || capacityValues(trimmed).length) return "";
  return trimmed;
}

const countsPairedControls = (label) => /(?:每只|每件|各有|各带|各一只|各一个|各自带有|两只(?:手套)?均带)[^。；]{0,16}(?:控制器|控制模块)|(?:两只|两个|两枚|双腕?)(?:独立)?(?:腕背|腕部)?(?:控制器|控制模块)|\b(?:deux|two|2)\s+(?:independent\s+)?(?:contr[ôo]leurs?|controllers?|commandes|modules? de commande|control modules?)\b|\b(?:un|one|1) (?:independent )?(?:contr[ôo]leur|controller|(?:module|bo[îi]tier)(?: de contr[ôo]le)?)(?: ind[ée]pendant| et une fermeture [^;:.]{0,16})? (?:par|per|sur chaque|au dos de chaque) (?:gant|poignet|main|glove|wrist|hand|unit)\b|\b(?:chaque (?:gant|poignet) (?:a|garde)(?: bien)?|chacun avec) (?:son (?:propre )?(?:contr[ôo]leur|bo[îi]tier)|sa commande)\b/iu.test(label);
const describesPairedControlHardware = (value) => positiveCopyClauses(text(value)).some((clause) =>
  /(?:每只|每件|各自)[^，,。；;]{0,20}(?:显示屏|屏显|屏幕)[^，,。；;]{0,12}圆形?(?:按钮|按键|钮)/u.test(clause));
const describesPairedModuleCount = (value) => countsPairedControls(value)
  || describesPairedControlHardware(value)
  || /(?:左右(?:手|腕)?各|每只(?:手套)?各?)[有带]?(?:一[个枚]?|1\s*)(?:独立)?(?:腕部)?模块|(?:两只|两个)独立(?:腕部)?模块|(?:两只(?:手套)?均有|两个)(?:独立)?腕背控制器|(?:另一只|第二只)(?:手套)?(?:的|也有|也带)(?:独立)?(?:腕背)?(?:控制器|控制模块)|各自(?:的(?:腕背|腕部|腕口)?|腕背|腕部|腕口)(?:控制器|控制模块)|\b(?:chacun (?:avec )?(?:son|un) (?:propre )?contr[ôo]leur|chaque (?:gant|poignet) (?:montre|porte) son (?:propre )?contr[ôo]leur|l[’']autre gant a (?:aussi|[ée]galement) son (?:propre )?contr[ôo]leur|the other glove (?:also has|has) its own controller)\b/iu.test(text(value));
const pairedControlLabelSide = /\b(gauche|droite)\s*[:—–-]\s*(?:un|1)\s+module\b/iu;
const countsPairedControlLabels = (labels) => labels.some(countsPairedControls)
  || labels.some((label) => /\b(?:2|deux|two) (?:gants|gloves)\s*(?:=|,|[–—:]|avec|with)\s*(?:2|deux|two) modules\b/iu.test(label))
  || new Set(labels.map((label) => pairedControlLabelSide.exec(label)?.[1].toLowerCase()).filter(Boolean)).size === 2;
const pairedControlFocus = (value) => positiveCopyClauses(text(value))
  .flatMap((clause) => clause.split(/[，,]/u))
  .some((clause) => !/避免|无需|不(?:再|重复)/u.test(clause)
    && /(?:成对|一双|双件)归属|(?:双模块|双控)(?:归属|件数|对照)|(?:成对|一双|双件)[^。；]{0,14}(?:腕背)?(?:控制器|控制模块|模块)(?:展示|归属|件数)|(?:两只|每只)[^。；]{0,14}各自(?:拥有|配有|带有)[^。；]{0,12}(?:控制模块|控制器)|(?:两只|两件|两[个枚]?)(?:手套)?(?:的)?(?:控制器|控制模块|模块)[^。；]{0,12}(?:归属|独立)|\b(?:comparer|confirmer?|v[ée]rifier)[^.!?;]{0,45}\bdeux modules\b|^modules sym[ée]triques\b/iu.test(clause));
const verifiesSeparateControls = (reason) => /左右|两只|双手|一双/u.test(reason)
  && /(?:各有|各见|各带|各自|每只|每件|两个|两枚|都带|都有)[^，。；\n]{0,14}(?:模块|控制器|按[钮键])/u.test(reason);
const isSettingsDecision = (reason) => /(?:几(?:个)?|哪些)(?:温度?)?档|[一二两三四五六七八九十\d]\s*档|(?:温度|档位)选择|选[^。；]{0,8}温(?:度)?|(?:比较|对照|选择|切换|调节)[^。；]{0,10}(?:档位|温度)|\b(?:how many|compare|choose|switch|select|combien de|comparer|choisir|changer)[^.;]{0,32}\b(?:settings|niveaux|paliers|temperature levels)\b/iu.test(reason);
const independentPairedSettings = /(?:独立|分别)(?:调温|调节温度|设置温度|选档|设档)|(?:左右|两只|双控|每只)[^。；]{0,25}(?:不同温度|不同档位)|\br[ée]glages? ind[ée]pendants?\b|\b(?:deux|les) (?:modules|contr[ôo]leurs|[ée]crans)\b[^.!?;]{0,55}\br[ée]glages? diff[ée]rents?\b|\bindependent(?:ly adjustable)? (?:temperature|heat) (?:settings?|controls?)\b/iu;
const readoutCopy = /(?:读数|屏显|显示)(?:为|[:：])?\s*\d+|(?<!\p{L})(?:niveau|level|readout|[ée]crans?(?: actuel| bleu)?(?: du contr[ôo]leur)?|affichage(?: r[ée]el| actuel| en cours)?|lecture actuelle)\s*(?:(?:affiche|indique)\s+)?[:：]?\s*\d+/iu;
const confirmsReadout = /读屏|(?:查看|读取|看清|看懂)[^。；]{0,12}(?:显示|屏显|屏幕|数字|读数|当前档位)|(?:读数|屏显|显示|当前档位)[^。；]{0,10}如何(?:看|读)|如何[^。；]{0,10}(?:读数|读屏|看屏)|\b(?:read (?:the )?(?:display|screen)|lire l[’']affichage)\b/iu;
const readoutFocus = /(?:查看|读取|看清)当前\s*\d+\s*档|(?:核对|确认)(?:控制器)?(?:屏幕|屏显)(?:内容|读数|[只仅]显示)|(?:屏显|读数|当前档位)[^。；\n]{0,10}(?:可读|不被遮挡)|\b(?:affichage|[ée]cran|niveau actuel)(?:\s+\d+)? (?:est )?lisible\b|\b(?:affichage|[ée]cran|contr[ôo]leur) reste [^.!?;\n]{0,52}\blisible\b|\blisible d[’']un coup d[’']œil\b|\b(?:affichent|indiquent) (?:la m[êe]me valeur|chacun)\s+\d+|\blecture\s+\d+\b|\b(?:montrer|lire|v[ée]rifier) la lecture du module\b/iu;
const settingReadoutFocus = /(?:屏显|屏幕)[^。；\n]{0,14}(?:仍|继续|保持)(?:然)?(?:亮|点亮|显示|可读|可查)|(?:屏显|屏幕)[^。；\n]{0,8}(?:显示|点亮)[^。；\n]{0,8}当前档位|(?:转腕|转动手腕)[^。；\n]{0,14}(?:看屏|读屏|读数)|(?:确认|查看|核对)[^。；\n]{0,20}(?:读数(?:角度)?|当前\s*\d*\s*档)|(?<!\p{L})(?:[ée]cran (?:allum[ée] )?reste (?:allum[ée]|consultable)|(?:display|screen) stays? lit)\b/iu;
const postSelectionDisplayClaim = /(?:松开|选择|切换)[^。；\n]{0,12}后[^。；\n]{0,18}(?:屏幕|屏显)[^。；\n]{0,12}(?:仍|保持)|(?:松开|选择|切换)[^。；\n]{0,12}后[^。；\n]{0,12}(?:仍|保持)[^。；\n]{0,8}(?:显示|亮屏)|\bl[’'][ée]cran reste (?:allum[ée]|activ[ée]) apr[èe]s (?:la )?(?:s[ée]lection|rel[âa]chement|pression)\b|\b(?:screen|display) stays (?:on|lit) after (?:releasing|selection|pressing)\b/iu;
const releasedControl = /(?:松开|离开)[^，。；\n]{0,12}(?:按钮|按键|圆钮)|\b(?:doigt|index)(?: nu)? (?:vient de )?quitter? le bouton\b|\b(?:finger|thumb) (?:just )?(?:left|leaves|released?) (?:the )?button\b/iu;
const readoutWithMarking = /\d+\s*(?:读数|屏显)[^。；\n]{0,26}(?:同框|同时可见)/u;
const controllerPlacementFocus = /(?:确认|验证|展示|看见)[^，。；\n]{0,15}(?:控制器|控制模块)[^，。；\n]{0,14}(?:位于|位置|可见|固定在)|(?:控制器|控制模块)[^，。；\n]{0,12}(?:固定在|仍处于可见|仍然可见)|展示(?:腕背|腕部)?(?:控制器|模块)与(?:腕口|袖口)(?:的)?关系|\b(?:controller|contr[ôo]leur) (?:remains visible|stays visible|reste visible|est fix[ée] au poignet)\b/iu;
const controllerVisibilityFocus = /^(?:单[只件])?(?:(?:腕背|手背|腕部|腕口)(?:的)?)?(?:模块|控制器|控制模块)(?:位置|可见性|多角度)|^(?:(?:le|les|the) )?(?:(?:deux|two) )?(?:modules?|contr[ôo]leurs?|controllers?) (?:au dos du poignet |at the wrist )?(?:reste(?:nt)? visibles?|remain(?:s)? visible|stay(?:s)? visible|visibles?)|^sym[ée]trie des modules\b/iu;
const controllerVerificationFocus = /(?:确认|核对)[^，,。；]{0,12}(?:唯一|单一|只有一个)(?:的)?(?:圆钮|圆形按键|圆形按钮)|^(?:成对|双件|两只)[^，,。；]{0,8}(?:屏显|屏幕)(?:仍(?:然)?|保持|均|都)?(?:清晰|可读|可见)|^(?:le )?contr[ôo]leur au poignet est (?:confirm[ée]|montr[ée]) en gros plan\b/iu;
const controllerEvidenceFocus = /控制器|控制模块|屏显|屏幕|圆形按键|(?<!\p{L})(?:controller|display|readout|round button|contr[ôo]leur|bo[îi]tier|[ée]cran|bouton rond)(?!\p{L})/iu;
const exposedDigitState = /露指|裸(?:露的?)?(?:拇指|食指|指尖)|两指(?:露出|裸露|外露)|(?:拇指|食指|指尖)[^，。；;]{0,16}(?:可露|露出|裸露|外露)|(?:露出|裸露|外露)[^，。；;]{0,16}(?:拇指|食指|指尖)|\b(?:bare|exposed) (?:thumb|index|fingertips?)\b|\b(?:pouce|index|doigts?)[^,.!?;]{0,24}\b(?:nus?|d[ée](?:gag(?:[ée]|eable)|nud[ée]|couvert)s?|expos[ée]s?)\b/iu;
const fullFingerCoverage = /全指(?:款|结构|包覆|覆盖|状态)|五指(?:全部|均)?(?:包覆|覆盖)|\b(?:full[ -]finger|all (?:five )?fingers (?:are )?covered|(?:cinq|tous les) doigts (?:sont )?couverts)\b/iu;
const alphaSizeCode = /\b(?:X{1,3}[SL]|[2-9]X[SL])\b/gu;
const genericSizeSourceAlias = /(?:taille (?:standard|grande|sup[ée]rieure)|\b(?:standard|larger?)(?: size)?|(?:标准|加大)(?:款|码)?)\s*[（(]\s*(?:standard|gr[öo](?:ß|ss|ess)er)\s*[）)]/iu;
const germanLargerSize = /(?<!\p{L})gr(?:[öo](?:ß|ss)|oess)er(?=款|码|[^\p{L}]|$)/iu;
const existingSizeMarking = /(?:(?:实体|实物)(?:的)?(?:原有|原)?印字|\b(?:marquage|inscription) (?:d[’']origine|physique|imprim[ée]e?)|\b(?:original|physical|existing) (?:size )?(?:marking|print|label))\s*[:：]?\s*$/iu;
const stabilityClaim = /恒温|锁温|锁定温度|温度(?:是否)?稳定|热量(?:是否)?锁住|锁住热量|\b(?:thermostat\w*|puce de (?:thermor[ée]gulation|r[ée]gulation(?: thermique)?)|lock[ -]in temperature|verrouillage de (?:la )?temp[ée]rature|temp[ée]rature constante|maintien de la chaleur|chaleur stable|temperature stability|constant (?:temperature|heat))\b/iu;

const DIMENSION_VALUES = /(?<![\d.,])(\d+(?:[.,]\d+)?(?:\s*[×x]\s*\d+(?:[.,]\d+)?)*)\s*(cm\b|mm\b|in\b|po\b|厘米|毫米|英寸)/giu;
const DIMENSION_UNIT_ALIASES = { "厘米": "cm", "毫米": "mm", "英寸": "in", po: "in" };
const measurementGuides = /尺寸(?:线|标线|箭头)|测量(?:标线|线|箭头)|\b(?:dimension|measurement) (?:lines?|arrows?)\b|\b(?:lignes?|fl[èe]ches?) de mesure\b/iu;
const measurementTextBlock = /图例|尺寸表|(?:样品|商品|手套)[^。；]{0,10}(?:下方|旁边)[^。；]{0,10}(?:文字|标注|标签)|\b(?:legend|tableau|l[ée]gende|text block|bloc de texte)\b|\b(?:texte plat pr[èe]s des bords mesur[ée]s|dans la marge (?:gauche|droite))\b|\b(?:under|below|beside|sous|[àa] c[ôo]t[ée] d[eu]) [^.;«“"]{1,55}\b(?:text|label|texte|libell[ée])\b/iu;
function dimensionValues(value) {
  const byUnit = new Map();
  for (const [, numbers, unit] of text(value).matchAll(DIMENSION_VALUES)) {
    const normalizedUnit = unit.toLowerCase();
    const key = DIMENSION_UNIT_ALIASES[normalizedUnit] || normalizedUnit;
    if (!byUnit.has(key)) byUnit.set(key, new Set());
    for (const number of numbers.split(/\s*[×x]\s*/iu)) {
      byUnit.get(key).add(Number(number.replace(",", ".")));
    }
  }
  return byUnit;
}

export function hasAssignedCreationMeasurementCopy(prompt) {
  return positiveCopyClauses(text(prompt)).some((clause) => dimensionValues(clause).size
    || /\d+(?:[.,]\d+)?\s*(?:kg|g|oz|lbs?|千克|公斤|克)(?![\p{L}])/iu.test(clause));
}

export function hasMixedCreationMeasurementLayout(prompt) {
  const clauses = positiveCopyClauses(text(prompt));
  return clauses.some((clause) => clause.replace(QUOTED_COPY, "").split(/[,，]/u).some((part) =>
    measurementGuides.test(part.split(/\b(?:sans|pas de|aucun(?:e|es|s)?|without|no|omit)\b|无需|不画|不加|省略|无(?:尺寸|测量)/iu, 1)[0])))
    && clauses.some((clause) => measurementTextBlock.test(clause) && dimensionValues(quotedCopy(clause).join(" ")).size);
}

function showsFullDimensions(assigned, shown) {
  return [...assigned].some(([unit, values]) => values.size >= 2
    && [...values].every((value) => shown.get(unit)?.has(value)));
}

function settingOptionValues(fact) {
  if (!["function", "spec"].includes(fact.kind)
    || !/档位|档温|档供|温度(?:选择|选项)|\d\s*档|[一二两三四五六七八九十]档|\b(?:temperature selections?|settings|levels|niveaux|paliers|sélections? de température)\b/iu.test(fact.text)) return [];
  const temperatureOptions = [...new Set(temperatureValues(fact.text))];
  if (temperatureOptions.length >= 2) return temperatureOptions;
  return settingNumbers(fact.text
    .replace(/(?:图|\b(?:fig(?:ure)?\.?|image)\s*#?)\s*\d+|\d+\s*(?:档|(?:个\s*)?温度(?:选择|选项)|(?:settings|levels|niveaux|paliers|sélections? de température)\b)/giu, ""));
}

function sharedSettingDecision(plan, reasonFactIds, supporting, selectedRoles, sourceIndex) {
  const settings = list(plan.productInsights?.confirmedFacts)
    .filter((fact) => reasonFactIds.includes(fact.id))
    .map((fact) => ({ id: fact.id, values: settingOptionValues(fact) }))
    .filter(({ values }) => values.length >= 2);
  const decisions = new Map();
  if (!settings.length) return decisions;
  const reason = text(plan.marketingPlan?.suiteStrategy?.coreBuyingReason);
  const switching = /切换|切档|\b(?:switch(?:ing)?|chang(?:e|ing|er))\b[^.;]{0,32}\b(?:settings?|levels?|temperature|niveaux?|paliers?|température)\b/iu.test(reason);
  const transition = /(?:从|由)\s*\d+(?:[.,]\d+)?\s*(?:°\s*[CF]|[℃℉])?\s*(?:切换?到|变为?|转为?|到|至)\s*\d+(?:[.,]\d+)?|\b(?:from|de)\s+\d+(?:[.,]\d+)?\s*(?:°\s*[CF]|[℃℉])?\s*(?:to|à)\s+\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*(?:°\s*[CF]|[℃℉])?\s*→\s*\d+(?:[.,]\d+)?/iu;
  for (const item of supporting) {
    const { factIds, creativeBrief, sourceIndex: index } = item.marketingAssignment || {};
    if (!index || index < sourceIndex || selectedRoles[index - 1]) continue;
    const briefClauses = [creativeBrief?.action, creativeBrief?.evidence_focus].flatMap((value) => positiveCopyClauses(text(value)));
    const prompt = authoredPromptOf(item);
    const labels = item.textPolicy === "none" ? [] : settingCopyLabels(prompt);
    const transitions = switching && index === sourceIndex
      ? [...briefClauses, ...positiveCopyClauses(prompt)].flatMap((clause) => clause.match(transition)?.[0] || [])
      : [];
    for (const { id, values } of settings) {
      if (!list(factIds).includes(id)) continue;
      const compares = [...labels, ...briefClauses.map(settingNumbers)].some((shown) => values.every((value) => shown.includes(value)));
      const switches = transitions.some((change) => settingNumbers(change).filter((value) => values.includes(value)).length >= 2);
      if (!compares && !switches) continue;
      const decision = decisions.get(id) || {};
      const position = index === sourceIndex ? "opening" : "followUp";
      decision[position] ||= { itemId: item.itemId, sourceIndex: index };
      decisions.set(id, decision);
    }
  }
  return decisions;
}

function summarizeBatchDirection(plan, lockedIds = new Set(), storyboardStart = plan.marketingPlan?.storyboardStart, selectedRoles = plan.marketingPlan?.selectedRoles || []) {
  const carousel = list(plan.items).filter((item) => item.itemKind === "carousel" && !item.evidenceBlocked);
  const strategy = plan.marketingPlan?.suiteStrategy;
  const reasonFactIds = ids(strategy?.primaryFactIds);
  const canEdit = (item) => item && !lockedIds.has(item.itemId)
    && !list(item.constraints).some((rule) => rule.level === "blocking");
  const first = carousel[0];
  const sizeOpening = storyboardStart?.sourceIndex && !selectedRoles[storyboardStart.sourceIndex - 1]
    && carousel.slice(1).find((item) => item.imageType === "dimension-fit" && canEdit(item)
      && item.marketingAssignment?.sourceIndex === storyboardStart.sourceIndex);
  const sizeDecision = sizeOpening && sizeVariantDecision(plan, reasonFactIds);
  const storyboardOpeningCandidate = storyboardStart?.sourceIndex && !selectedRoles[storyboardStart.sourceIndex - 1]
    && carousel.slice(1).find((item) => item.imageType !== "clean-catalog-main" && canEdit(item)
      && item.marketingAssignment?.sourceIndex === storyboardStart.sourceIndex);
  const editable = (item) => canEdit(item)
    && !(item === first && item.imageType === "generic-hero" && item.textPolicy === "none")
    && (!BATCH_SHARED_IMAGE_TYPES.has(item.imageType) || item === sizeOpening || item === storyboardOpeningCandidate);
  const supporting = carousel.slice(1).filter(editable);
  const storyboardOpening = storyboardOpeningCandidate;
  const useScene = supporting.find((item) => item.role !== "hero" && isCreationUseSceneTask(item)) || supporting.find(isCreationUseSceneTask);
  const opening = storyboardOpening || supporting.find((item) => item.marketingAssignment?.suitePage === "creative") || useScene || supporting[0];
  const commonFunctionIds = list(plan.productInsights?.primaryFunctionFactIds);
  const proofFactIds = new Set(commonFunctionIds.length ? commonFunctionIds : list(strategy?.functionalProofs).flatMap((proof) => list(proof.factIds)));
  const functionFrame = supporting.find((item) => list(item.marketingAssignment?.factIds).some((id) => proofFactIds.has(id))
    && visibleInPrompt(item.marketingAssignment?.creativeBrief?.effect_visual, item.prompt));
  const keyImages = [...new Set([first, opening, functionFrame, useScene, ...supporting])].filter(editable).slice(0, editable(first) ? 3 : 2);
  const images = carousel.filter(editable).map((item) => {
    const brief = item.marketingAssignment?.creativeBrief || {};
    const authored = authoredPromptOf(item);
    const prompt = visualPromptContent(authored || item.prompt);
    const visualKey = visualPromptKey(prompt);
    const key = visualKey ? createHash("sha256").update(visualKey).digest("hex") : "";
    const useAction = isCreationUseSceneTask(item) ? getCreationSceneActionGroup(brief) : "";
    const factIds = ids(item.marketingAssignment?.factIds);
    const proofIds = selectedRoles[item.marketingAssignment?.sourceIndex - 1]
      ? [] : factIds.filter((id) => commonFunctionIds.includes(id));
    const functionPose = proofIds.length && visibleInPrompt(brief.effect_visual, item.prompt)
      ? commonFunctionPose(brief, authored ? prompt : "") : "";
    return {
      itemId: item.itemId,
      sourceIndex: item.marketingAssignment?.sourceIndex || 0,
      scene: briefText(brief.scene), action: briefText(brief.action), framing: briefText(brief.framing),
      evidence: briefText(brief.evidence_focus), prompt: prompt.slice(0, 1600), hasAuthoredPrompt: Boolean(authored), key, useAction,
      visualForm: brief.visual_form, directOperation: describeDirectOperation(item),
      functionalRole: brief.functional_role, focusFactId: brief.focus_fact_id,
      typography: briefText(brief.typography), effect: briefText(brief.effect_visual),
      manualRole: Boolean(selectedRoles[item.marketingAssignment?.sourceIndex - 1]),
      factIds, proofIds, functionPose,
      framingKey: framingSignature(brief.framing),
      attachments: list(item.referenceSelection?.referenceIndexes).slice(1),
    };
  });
  const reason = briefText(strategy?.coreBuyingReason);
  const proofs = list(strategy?.functionalProofs).map((proof) => briefText(proof.visualEvidence));
  const signals = new Set([reason, ...proofs, ...images.flatMap(({ scene, action, framing, evidence, useAction }) => [scene, action, framing, evidence, useAction])].map(normalize).filter(Boolean));
  const byId = new Map(images.map((image) => [image.itemId, image]));
  const settingOpening = storyboardStart?.sourceIndex && !selectedRoles[storyboardStart.sourceIndex - 1]
    && carousel.slice(1).some((item) => canEdit(item) && item.marketingAssignment?.sourceIndex === storyboardStart.sourceIndex);
  const settings = settingOpening
    ? sharedSettingDecision(plan, reasonFactIds, carousel.slice(1).filter(canEdit), selectedRoles, storyboardStart.sourceIndex) : new Map();
  const decisionFactIds = storyboardOpening && !selectedRoles[storyboardStart.sourceIndex - 1]
    ? reasonFactIds.filter((id) => !commonFunctionIds.includes(id)
      && !list(plan.productInsights?.confirmedFacts).some((fact) => fact.id === id && fact.kind === "appearance")) : [];
  const stabilitySources = storyboardOpening && !selectedRoles[storyboardStart.sourceIndex - 1] && stabilityClaim.test(reason)
    ? list(plan.productInsights?.confirmedFacts).filter(({ id, kind, source, text: claim }) => reasonFactIds.includes(id)
      && kind === "function" && source === "reference" && stabilityClaim.test(claim)).flatMap(({ referenceIndexes }) => list(referenceIndexes)) : [];
  return { reason, reasonFactIds, decisionFactIds, sizeDecision, stabilitySources, proofs, images, signals, promptKeys: new Set(images.map((image) => image.key).filter(Boolean)),
    keyImages: keyImages.map((item) => byId.get(item.itemId)), firstImage: byId.get(first?.itemId), opening: byId.get(opening?.itemId),
    assignedOpening: Boolean(storyboardOpening), settings };
}

function batchTokenOverlap(left, right, minShared) {
  const a = tokens(left);
  const b = tokens(right);
  const shared = [...a].filter((token) => b.has(token)).length;
  return shared >= minShared ? shared / Math.min(a.size, b.size) : 0;
}

function sameEffectDescription(left, right) {
  const effectClause = (value) => text(value).split(/[,，;；。]/u, 1)[0];
  return fullAreaEffect(left) && fullAreaEffect(right)
    || similarity(left, right) >= 0.72
    || batchTokenOverlap(left, right, 9) >= 0.9
    || batchTokenOverlap(effectClause(left), effectClause(right), 6) >= 0.85;
}

function fullAreaLocations(value, abbreviated = false) {
  const fingers = /五(?:根?手)?指|全部手指|\b(?:all|five) (?:glove )?fingers\b|\b(?:(?:cinq|5) (?:zones? de )?doigts|chaque doigt)\b|\b(?:fünf|5) (?:geschlossenen? )?Finger[n]?\b/iu.test(value);
  const back = /手背|\b(?:dorsal|backs? of (?:the )?(?:gloves?|hands?))\b|\bdos (?:du gant|des gants|d['’]un gant|de (?:la|chaque) main|de la moufle|des (?:deux )?mains)\b|\b(?:panneau du dos|chaque dos)\b/iu.test(value)
    || /\bHandrücken\b/iu.test(value)
    || abbreviated && /(?:\bet|\+)\s*(?:le )?dos\b|\bdos\s*(?:et\b|\+)\s*(?:(?:les|aux|le dessus des)\s+)?(?:cinq|5)\b/iu.test(value);
  return fingers && back;
}

function fullHeatingCoverageCopy(label) {
  const englishLocations = /\b(?:back(?:[ -]of[ -](?:the[ -])?hand)?\s*(?:and|[+&])\s*(?:all )?(?:five|5)[ -]fingers?|(?:all )?(?:five|5)[ -]fingers?\s*(?:and|[+&])\s*back[ -]of[ -](?:the[ -])?hand)\b/iu;
  return (fullAreaLocations(label, true) || englishLocations.test(label))
    && /发热|加热|热区|暖区|\b(?:Wärme(?:zonen?)?|beheizt\p{L}*|Heizzonen?|heating|heated|heat|chaleur|chauffage|zones? de chauffe|chauffantes?|chauffants?|couverture (?:annonc[ée]e|revendiqu[ée]e|continue|thermique))\b/iu.test(label);
}

const positiveHeatEffectClauses = (value) => positiveCopyClauses(text(value))
  .map((clause) => clause.split(/\b(?:without|sans|no|aucun(?:e)?)\b|不出现|没有|无|不加|未填色|不填色/iu, 1)[0]);

function fullAreaEffect(value) {
  return positiveHeatEffectClauses(value).some((effect) => {
    const fullArea = fullAreaLocations(effect.replace(/(?<!sur les )\bcinq doigts (?:restent )?couverts(?=\s*(?:[,.;]|et [ée]cran|$))/giu, ""), true);
    const warm = /暖色|橙色|琥珀色|红色|暖光|热区着色|\b(?:warm|amber|orange|red|chaude?s?|rouges?)\b|ambr[ée]|orang[ée]/iu.test(effect)
      && /光[晕效边]|叠色|覆盖|半透明|着色|\b(?:tint|glow|halo|overlay|veil|outline|contour|wash)\b|\b(?:calque|voile|liseré|halo|contour|lueur|teinte|zones?|repères?|remplissage)(?!\p{L})/iu.test(effect);
    const outline = /虚线|(?:描|勾)(?:边|勒)|\b(?:dotted|dashed) (?:lines?|outlines?)\b|\b(?:traits?|lignes?|contours?) pointill[ée]s?(?!\p{L})|\btrac[ée]s?\b[^.,]{0,30}\bd[ée]limitant\b/iu.test(effect);
    const callouts = /\b(?:reli[ée]s?|indiqu[ée]s?) par des lignes(?: fines)?\b|(?:标线|引线)(?:连接|标出|指向)/iu.test(effect);
    const tint = /\bzone[s]? color[ée]e[s]? translucide[s]?\b|半透明色块/iu.test(effect);
    const annotated = /\bannot[ée]s? comme zones? de chauffe\b/iu.test(effect);
    return fullArea && (warm || outline || callouts || tint || annotated || /\b(?:zone|halos?) de chaleur\b/iu.test(effect));
  });
}

function isHeatCoverageDecision(value) {
  const reason = text(value);
  return /(?:发热|加热|热量|暖区)[^。；]{0,12}(?:范围|覆盖|区域)|(?:覆盖|范围|(?:哪些|什么)(?:部位|区域))[^。；]{0,12}(?:发热|加热|暖区)|\b(?:heat(?:ing)? coverage|zones? chauffantes?)\b/iu.test(reason)
    || positiveCopyClauses(reason).some(fullHeatingCoverageCopy)
    || /发热|加热|暖手背|\b(?:heating|chauffage)\b/iu.test(reason)
      && /覆盖|完整区域|\b(?:covers?|couverture|couvre)\b/iu.test(reason) && fullAreaLocations(reason, true);
}

function hasWeakHeatCoverage(value) {
  return positiveHeatEffectClauses(value).some((effect) => fullAreaLocations(effect, true)
    && /细(?:线|轮廓)|描边|暖光|光晕|\b(?:thin (?:line|outline)|fine ligne de contour|fin contour|fin liser[ée]|glow|halo|lueur)\b/iu.test(effect));
}

function heatSurfaceFillClauses(value) {
  return positiveHeatEffectClauses(value)
    .filter((clause) => /色块|面状(?:着色|填色)|表面(?:着色|填色)|暖色填色|\b(?:surface (?:tint|fill)|filled (?:areas?|regions?)|tinted fabric|aplat(?:s)?|zones? color[ée]es?|voile color[ée]|voile (?:\p{L}+ )?(?:semi[- ]?)?(?:translucide|transparent)|tissu teint[ée]|remplissage de surface|teinte (?:\p{L}+ )?(?:semi[- ]?)?translucide)\b/iu.test(clause));
}

export const hasCreationHeatSurfaceFill = (value) => heatSurfaceFillClauses(value).length > 0;

const showsFullHeatSurfaceFill = (value) => heatSurfaceFillClauses(value).some((clause) =>
  fullAreaLocations(clause, true)
  || /\b(?:couvre|recouvre|suit|reste sur) (?:uniquement )?(?:la face dorsale|le dos de la main) et les doigts(?=\s*(?:[,.;]|$))/iu.test(clause));

export function isCreationDorsalHeatingFact(fact) {
  return fact?.kind === "function" && fullHeatingCoverageCopy(fact.text)
    && !/掌[心面]|腕[口部]|袖口|\b(?:palms?|paumes?|wrists?|poignets?|cuffs?|manchettes?)\b/iu.test(fact.text);
}

function creationMarketingLocalizedEffectFacts(openings, buyingReason, primaryFactIds) {
  if (isHeatCoverageDecision(buyingReason)) return [];
  return primaryFactIds.filter((id) => list(openings).some((entry) =>
    isHeatCoverageDecision(entry.buyingReason) && list(entry.factIds).includes(id)));
}

const keyPinching = /(?:捏|夹)[^，,。.;；]{0,16}钥匙|\b(?:pinc\w*|serr\w*) (?:une?|la|cette) (?:petite )?cl[ée](?!\p{L})|\bcl[ée](?!\p{L})[^，,。.;；]{0,22}entre le pouce et l[’']index|\bpinch\w*\b[^，,。.;；]{0,28}\bkey\b/iu;
const cardPinching = /(?:捏|夹)[^，,。.;；]{0,16}(?:薄卡|门禁卡|卡片)|\b(?:pinc\w*|serr\w*|pinch\w*)\b[^，,。.;；]{0,48}\b(?:carte|card)\b/iu;
const digitPinching = /(?:捏|夹)(?:取|持|住|着)|\b(?:pinc\w*|pinch\w*)\b/iu;
const palmTexture = /(?:掌面|掌心)[^，,。.;；\n]{0,24}(?:防滑|蜂窝|纹理)|\b(?:palm|paume)\b[^,.;\n]{0,32}\b(?:grip|texture|honeycomb|alvéol|antidérapant)|\b(?:textured palm|motif alvéolé|texture alvéolée|texture en nid d[’']abeille)\b/iu;
const palmTextureFocus = /^(?:(?:确认|展示|补充|核对|放大)\s*)?(?:(?:标准|加大)(?:尺码|码|款))?掌[面心](?:的)?(?:蜂窝|纹理|防滑)|^(?:macro (?:du |de la )?)?(?:motif alvéolé|texture (?:de la paume|alvéolée|en nid d[’']abeille)|palm texture|textured palm)\b/iu;
const railDeparture = /(?:离开|松开)[^，,。.;；\n]{0,12}(?:扶手|栏杆|横杆|直杆|金属杆)|\b(?:quitte?r?|releases?|lets? go of)\b[^,.;\n]{0,28}\b(?:rampe|rambarde|barre|perche|handrails?|railings?)\b/iu;
const cuffZip = /(?:腕口|袖口|腕侧)[^，,。；;\n]{0,12}(?:拉链|拉片)|\b(?:cuff zipper|(?:zip|tirette|fermeture (?:[ée]clair|à glissière)) (?:lat[ée]ral[es]*e? )?(?:de la |du |au |de )?(?:manchette|poignet))\b/iu;
const cuffZipTravel = /(?:拉开|拉合|拉上|拉到底)[^，,。；;\n]{0,14}(?:拉链|拉片|袖口|腕口)|(?:拉片|拉链)[^，,。；;\n]{0,14}(?:拉开|拉合|打开|移动|拉到底)|(?:袖口|腕口|开口)[^，,。；;\n]{0,12}(?:拉开|撑开|张开|敞开)|\b(?:tir(?:e|er) (?:la |sur la )?tirette|(?:ouvre|ferme|remonte) le zip|zip (?:est )?(?:ouvert|ferm[ée] jusqu)|(?:ouverture|manchette) s[’'](?:[ée]carte|ouvre|agrandit)|ouverture (?:est )?(?:largement )?[ée]cart[ée]e|(?:open|close|slide) the (?:cuff )?zipper|zipper (?:fully |partially )?open)\b/iu;
const cuffFitClaim = /穿脱(?:省力|方便|轻松)|(?:轻松|容易)(?:穿脱|套入|戴入)|不费力|无(?:间隙|缝隙)|\b(?:enfil\w* sans forcer|ouverture souple|(?:geste|retrait) facile|(?:main|poignet) rentre facilement|sans b[âa]iller|easy to (?:put on|take off|don)|effortless)\b/iu;
const outerSleeveOverlap = /(?:腕口|腕部|手腕|拉片)[^，,。；;]{0,16}(?:靠近|叠放|(?:伸|滑|塞)入|伸出|贴着)[^，,。；;]{0,16}袖口|袖口[^，,。；;]{0,14}(?:遮住|盖住|叠放|覆盖关系)|\b(?:poignets?|tirettes?)\b[^,.;]{0,32}\b(?:approch[ée]s? du bord |gliss[ée]s? dans |sort(?:ant|ent|i[es]*) )(?:d(?:u |e |es |[’'])|)(?:la |une |deux )?manches?\b|\b(?:wrist|cuff)\b[^,.;]{0,24}\b(?:tucked into|emerges? from|aligned with the edge of) (?:a |the )?sleeve\b/iu;
const standardLargeComparison = /标准(?:款|码)?[^，,。.;；\n]{0,30}加大(?:款|码)?|加大(?:款|码)?[^，,。.;；\n]{0,30}标准(?:款|码)?|\b(?:taille standard|standard size)\b[^，,。.;；\n]{0,36}\b(?:grande taille|large(?:r)? size)\b|\b(?:grande taille|large(?:r)? size)\b[^，,。.;；\n]{0,36}\b(?:taille standard|standard size)\b/iu;
const storyboardOpeningActions = [
  { id: "key-pinch", action: "拇指和食指捏取钥匙", pattern: keyPinching },
  { id: "card-pinch", action: "拇指和食指捏取卡片", pattern: cardPinching,
    decision: /(?:捏取|夹取)[^，,。.;；]{0,20}(?:卡片|薄卡|小物)|\b(?:pinch|pick up)\b[^,.!?;]{0,28}\b(?:cards?|small objects?)\b|\b(?:pincer|saisir)\b[^,.!?;]{0,28}\b(?:cartes?|petits objets?)\b/iu },
  { id: "handlebar-grip", action: "手握车把",
    pattern: /(?:握|抓|扶)[^，,。.;；]{0,18}(?:车把|(?:自行车|摩托车|电动车)握把)|\b(?:ten\w*|saisi\w*|prend\w*|mains? sur)\b[^，,。.;；]{0,35}\b(?:guidon|poign[ée]e d[eu] v[ée]lo)\b|\b(?:hold\w*|grip\w*|hands? on)\b[^，,。.;；]{0,35}\bhandlebars?\b|\b(?:autour d[’']une|autour de la) poign[ée]e de v[ée]lo\b/iu },
  { id: "rail-grip", action: "手握扶手或直杆", pattern: railGrip, departure: railDeparture,
    decision: palmTexture },
  { id: "outer-sleeve-overlap", action: "展示外套袖口与腕部的覆盖关系", pattern: outerSleeveOverlap,
    decision: /(?:腕背|腕部)?(?:控制器|控制模块)[^，,。；;]{0,26}袖口[^，,。；;]{0,10}(?:叠放|遮|覆盖)|(?:外套|大衣)?袖口[^，,。；;]{0,16}(?:遮|盖)[^，,。；;]{0,12}(?:控制器|控制模块)/iu },
  { id: "size-variant-comparison", action: "按标准与加大尺码分组对照",
    pattern: standardLargeComparison, copy: standardLargeComparison,
    decision: /选码|(?:比较|对照|选择)[^，,。.;；\n]{0,18}尺码|尺码[^，,。.;；\n]{0,16}(?:对比|对照|差异)|\b(?:choisir|comparer|choose|compare)\b[^,.;\n]{0,28}\b(?:tailles?|sizes?)\b/iu },
  { id: "zip-pull", action: "抓住或拉动袖口拉链头",
    pattern: /(?:捏(?:住|着)?|拉(?:动|开|合|上|住)|调整)[^，,。.;；]{0,18}(?:拉链(?:头|拉片)?|拉头|拉片)|\b(?:(?:tir|pinc|ferm|ajust)(?:e|er|ent|ant)|saisi(?:t|r|ssent|ssant))\b[^，,。.;；]{0,28}\b(?:tirette|curseur (?:du zip|de la (?:petite )?fermeture)|fermeture (?:[ée]clair|à glissière)|zip)\b|\b(?:pull\w*|pinch\w*|grasp\w*)\b[^，,。.;；]{0,28}\bzipper(?: pull| tab| slider)?\b/iu,
    decision: cuffZip,
    focus: /^(?:(?:腕口|袖口|腕侧)(?:侧边|侧面)?(?:的)?|左、?右各一条)?(?:拉链|拉片)|^(?:tirette|zip(?:per)?|deux fermetures|fermeture (?:[ée]clair|à glissière))\b/iu,
    foreground: /\b(?:zip|tirette|fermeture)(?: [a-zàâéèêîôûç-]+){0,4} au premier plan\b/iu },
];

function describesStoryboardOpeningAction(value, pattern) {
  const action = text(value).replace(QUOTED_COPY, "");
  return positiveCopyClauses(action).some((clause) => clause.split(/[，,]/u).some((part) =>
    !/没有|不用|避免|不再|不握|不捏|不拉|不露|\b(?:aucun|no|never)\b|\bne [^.;]{0,28}\bpas\b/iu.test(part)
    && pattern.test(part.split(/\b(?:without|sans)\b/iu, 1)[0])));
}

export function creationMarketingStoryboardRequirements(requirements, openings, storyboard, { batchSize, userSupplement, selectedRoles = [], functionalRenders = false } = {}) {
  if (!storyboard?.sourceIndex || text(userSupplement)) return requirements;
  const activeOpenings = list(openings).filter(({ slot }) => !Number(batchSize) || slot <= Number(batchSize));
  const localizedEffectFactIds = creationMarketingLocalizedEffectFacts(activeOpenings, storyboard.buyingReason, requirements.primaryFunctionFactIds);
  const batchCoveredFunctionFactIds = functionalRenders || selectedRoles.includes("effect-comparison") || !list(storyboard.factIds).length
    ? [] : localizedEffectFactIds.filter((id) => !storyboard.factIds.includes(id));
  const reservedOpeningActions = storyboard.slot && !selectedRoles[storyboard.sourceIndex - 1]
    ? storyboardOpeningActions.flatMap(({ id, action, pattern, decision }) => {
      const hasDecision = (entry) => decision && describesStoryboardOpeningAction(entry.buyingReason, decision);
      const showsAction = (entry) => describesStoryboardOpeningAction(entry.signatureVisual, pattern);
      const owner = activeOpenings.find(hasDecision)
        || (!showsAction(storyboard) && activeOpenings.find((entry) => entry.slot !== storyboard.slot && showsAction(entry)));
      if (owner?.slot === storyboard.slot || hasDecision(storyboard)) return [];
      return owner ? [{ id, action, slot: owner.slot }] : [];
    }) : [];
  return { ...requirements, localizedEffectFactIds, batchCoveredFunctionFactIds,
    ...(reservedOpeningActions.length ? { reservedOpeningActions } : {}) };
}

function sameBatchImage(left, right) {
  if (left.key && left.key === right.key) return true;
  if (sameFunctionPose(left, right)) return true;
  if (sameIndependentOperation(left, right)) return true;
  if (left.functionalRole === "fusion" && right.functionalRole === "fusion"
    && left.focusFactId && left.focusFactId === right.focusFactId
    && left.framing.length >= 32 && normalize(left.framing) === normalize(right.framing)
    && similarity(left.action, right.action) >= 0.65) return true;
  if (left.functionalRole && right.functionalRole && left.typography && right.typography
    && similarity(left.typography, right.typography) >= 0.85) return true;
  const sharedAttachment = left.attachments.some((index) => right.attachments.includes(index));
  const sameFraming = framingMatches(left.framing, right.framing);
  if (batchFramingOverlap(left, right) && (sharedAttachment || batchTokenOverlap(left.scene, right.scene, 2) >= 0.4)) return true;
  if (left.useAction && left.useAction === right.useAction && (sameFraming || sharedAttachment)
    && batchTokenOverlap(left.scene, right.scene, 2) >= 0.4
    && batchTokenOverlap(left.prompt, right.prompt, 6) >= (sharedAttachment ? 0.33 : 0.5)) return true;
  if (!sameFraming || similarity(left.action, right.action) < 0.75) return false;
  const sameScene = similarity(left.scene, right.scene) >= 0.75;
  const sameEvidence = similarity(left.evidence, right.evidence) >= 0.8;
  return (sameScene || sameEvidence && sharedAttachment)
    && similarity(left.prompt, right.prompt) >= (sharedAttachment ? 0.65 : 0.8);
}

function sameIndependentOperation(left, right) {
  const operation = left.directOperation;
  if (!left.focusFactId || !right.focusFactId || ![left, right].every((image) =>
    image.functionalRole === "independent" && image.directOperation === operation)) return false;
  if (operation === "phone-hold") return true;
  if (operation !== "screen-contact" && (operation !== "control-operation" || left.focusFactId !== right.focusFactId)) return false;
  return [left, right].every((image) => image.framingKey.distance <= 1 && image.framingKey.layout < 0);
}

function sameFunctionPose(left, right) {
  return Boolean(left.functionPose && left.functionPose === right.functionPose
    && left.proofIds.some((id) => right.proofIds.includes(id)));
}

function batchFramingOverlap(left, right) {
  const a = left.framingKey;
  const b = right.framingKey;
  return left.useAction && left.useAction === right.useAction && a.distance >= 0 && a.distance === b.distance
    && a.layout === b.layout && (a.angle === b.angle || a.angle < 0 || b.angle < 0);
}

function batchImageSignalScore(left, right) {
  if (sameIndependentOperation(left, right)) return 110;
  if (left.functionalRole && right.functionalRole && sameBatchImage(left, right)) return 100;
  if (left.key && left.key === right.key) return 4;
  if (sameFunctionPose(left, right)) return 3;
  if (batchFramingOverlap(left, right)) return 3;
  if (left.useAction && left.useAction === right.useAction) return 2;
  return 0;
}

function repeatedSetting(left, right) {
  return [...left.settings].find(([id]) => right.settings.has(id));
}

function batchImageContext({ scene, action, framing, evidence, attachments }) {
  return { scene, action, framing, evidence, auxiliary_reference_indexes: attachments };
}

function hasStaggeredGloveOpening(image) {
  if (!image?.hasAuthoredPrompt || image.manualRole || image.useAction || image.visualForm === "use-scene" || image.framingKey.layout >= 0) return false;
  const prompt = image.prompt.replace(/"[^"]*"|“[^”]*”|«[^»]*»/gu, "");
  const front = /前景|前方|\b(?:premier plan|foreground|in front)\b/iu;
  const rearGlove = /(?:另[一只]|第二只|左手套|左只)[^。；\n]{0,28}(?:后景|后方)|\b(?:(?:autre|deuxième|second) gant|gant gauche|(?:other|second|left) glove)\b[^.,;\n]{0,48}\b(?:arrière[ -]plan|en arrière|derrière|background|behind)\b/iu;
  const dorsal = /(?:手背|背面)朝(?:向?镜头|前|上)|\bdos (?:vers l[’']objectif|face (?:à la )?caméra|(?:de (?:la )?main )?vers le haut)|\bback (?:facing|toward) (?:the )?camera\b/iu;
  const differentPose = /交叉|平放|仅(?:露|显示)出?腕口|腕口特写|\b(?:croisés?|crossed|laid flat|lying flat|posé(?:e?s?) sur (?:une? )?(?:pierre|table|plan|surface))\b|\bseul son poignet est visible\b|\b(?:wrist|cuff) (?:detail|close-up)\b/iu;
  return front.test(prompt) && rearGlove.test(prompt) && dorsal.test(prompt)
    && !differentPose.test(prompt + "\n" + image.framing);
}

function comparableMacroOpenings(left, right) {
  const closeMacro = (image) => image?.visualForm === "macro-evidence" && [0, 1].includes(image.framingKey.distance);
  if (!left.assignedOpening || !right.assignedOpening || !closeMacro(left.opening) || !closeMacro(right.opening)) return false;
  const a = left.opening.framingKey;
  const b = right.opening.framingKey;
  return a.layout === b.layout && (a.angle < 0 || b.angle < 0 || a.angle === b.angle);
}

function hasSingleBackPortraitOpening(image) {
  if (!image?.hasAuthoredPrompt || image.manualRole || image.directOperation || image.framingKey.layout >= 0
    || !["product-photograph", "macro-evidence", "information-layout", "functional-render", "use-scene"].includes(image.visualForm)) return false;
  const description = `${image.action}\n${image.framing}\n${image.prompt.replace(/"[^"]*"|“[^”]*”|«[^»]*»/gu, "")}`;
  const single = /单只|单件|单手|一只[^，。；\n]{0,8}手套|\b(?:un seul gant|une seule main gant[ée]e|un gant [^.,;\n]{0,18}(?:unique|enfil[ée])|gant (?:droit|gauche) (?:complet est )?seul|(?:one|a single) (?:glove|unit))(?!\p{L})/iu;
  const dorsal = /手背|腕背|背面|\bvue? de dos\b|\bdos (?:de la main|visible|l[ée]g[èe]rement froiss[ée]|vers le haut)|(?:\bback|\bdorsal side) (?:up|visible|facing)\b|手腕转向镜头|\bpoignet pivot[ée] pour pr[ée]senter le bo[îi]tier\b/iu;
  const otherPose = /斜放|交叉|悬浮|握住|握持|手持|托住|翻转|掌面朝|\b(?:en diagonale|diagonally|crossed|floating|held|grips?|gripping|holding|saisit|serre|tient|retournement)\b/iu;
  if (!single.test(description) || !dorsal.test(description) || otherPose.test(description)) return false;
  const cropsFingers = /(?:手指|指[尖端])[^，。；\n]{0,8}(?:画外|出框)|\bdoigts (?:restent )?hors (?:du cadre|champ)\b|\b(?:fingers|fingertips) (?:are )?(?:cropped out|out of frame)\b/iu;
  if (cropsFingers.test(description)) return false;
  const allFingers = /五指|\b(?:cinq doigts|five fingers)\b/iu.test(description);
  const wristVisible = /腕[部口背]|(?:控制器|模块)同框|\b(?:poignet|wrist|cuff)\b/iu.test(description);
  if (/佩戴|穿戴|戴[着]?手套|\b(?:worn|port[ée]|enfil[ée]|main gant[ée]e)(?!\p{L})/iu.test(description)) {
    const neutralStudio = /浅色|暖灰|柔光棚拍|fond clair|light (?:studio )?background/iu.test(image.scene);
    const portraitFraming = image.framingKey.distance === 1 && image.framingKey.angle < 0;
    if (neutralStudio && portraitFraming && wristVisible && exposedDigitState.test(description)
      && !/固定[^，。；]{0,12}(?:弯指|半握)|侧视|vue de profil|fixed (?:bend|half-fist)/iu.test(description)) return true;
    const vertical = /竖向|竖幅|竖构图|\b(?:cadrage vertical|vertical framing)\b/iu.test(description);
    const facesCamera = /(?:手背|背面)朝(?:向?镜头|前)|\bdos (?:de la main )?(?:face (?:à la )?cam[ée]ra|vers (?:l[’']objectif|la cam[ée]ra))|\b(?:back|dorsal side) (?:facing|toward) (?:the )?camera/iu.test(description);
    const fingerAndWrist = /指侧|食指|HOT|(?:完整单[只件]|单[只件](?:手背)?全身)|\b(?:côté index|gant entier)\b/iu.test(description);
    return (allFingers || vertical && (facesCamera || fingerAndWrist)) && wristVisible && image.framingKey.angle !== 1
      && !/弯指|指节弯|屈指|捏住|\b(?:bent|flexed|fl[ée]chis|recourb[ée]s|pincer)\b/iu.test(description);
  }
  const wholeGlovePose = /平铺|平放|静置|\bpos[ée] (?:sur|[àa](?: plat)?)\b|\b(?:laid flat|lying flat)\b/iu.test(description)
    && /五指|\b(?:cinq doigts|five fingers)\b/iu.test(description)
    && /腕[部口背]|\b(?:poignet|wrist|cuff)\b/iu.test(description);
  if (wholeGlovePose) return true;
  if (image.visualForm === "product-photograph") return image.framingKey.distance === 4
    || /\bgant entier\b|整只入画|单[只件](?:手背)?全身/iu.test(image.framing);
  if (["information-layout", "functional-render"].includes(image.visualForm)) {
    return /完整单[只件]|单[只件]完整|单[只件]全貌|腕[部口]?到指(?:根|端|尖)|\bgant (?:noir |droit |gauche )?complet\b|\bdu poignet aux doigts\b/iu.test(description);
  }
  // A view wide enough to show markings near the finger and the wrist reads as the back of the glove.
  return image.framingKey.distance !== 0 && /食指|指侧|\b(?:l[’']index|index finger)\b/iu.test(description)
    && /手腕|腕口|腕部|\b(?:poignet|wrist)\b/iu.test(description);
}

function hasWornAndRestingPair(image) {
  if (!image?.hasAuthoredPrompt || image.manualRole || image.framingKey.layout >= 0) return false;
  const descriptions = [image.action, ...positiveCopyClauses(image.prompt.split("\nscene direction:", 1)[0])
    .map((clause) => clause.replace(/"[^"]*"|“[^”]*”|«[^»]*»/gu, ""))];
  const worn = /(?:左手|右手|一[只件]|单[只件])[^，,。；;\n]{0,12}(?:佩戴|戴[着上]?手套)|\b(?:gant(?: [^,;.!?\n]{0,22})? port[ée]|main [^,;.!?\n]{0,22}gant[ée]e|worn glove|gloved hand|glove (?:worn|is worn))(?!\p{L})/iu;
  const restingSpare = /(?:另[一只件]|[左右](?:手套|只|手))[^，,。；;\n]{0,12}(?:平铺|平放|摆在|静置|放(?:在|长椅|桌|台|一旁))|\b(?:l[’']autre|(?:le )?gant (?:gauche|droit)|(?:the )?(?:other|spare|second) glove)\b[^,;.!?\n]{0,26}\b(?:pos[ée]|repose|rests?|lies|laid|lying)(?!\p{L})/iu;
  const spareOutside = /(?:另一[只件]|[左右](?:手套|只))[^，,。；;\n]{0,16}(?:不入镜|在画外|画外)|\b(?:hors (?:du )?cadre|hors champ|off[ -]screen|out of (?:the )?(?:frame|shot))\b/iu;
  if (!descriptions.some((part) => worn.test(part))) return false;
  return descriptions.some((part) => {
    const resting = part.match(restingSpare);
    return resting && !worn.test(resting[0]) && !spareOutside.test(part.slice(resting.index));
  });
}

function hasStaticCuffMacroOpening(image) {
  if (!image?.hasAuthoredPrompt || image.manualRole || image.useAction || image.directOperation
    || !["macro-evidence", "information-layout", "product-photograph"].includes(image.visualForm)) return false;
  const shot = [image.action, image.framing, image.prompt.replace(QUOTED_COPY, "")].join("\n");
  return /腕口|袖口|腕部|\b(?:manchette|poignet|cuff|wrist)\b/iu.test(shot)
    && /特写|微距|紧裁|近摄|cadrage serré|\b(?:macro|gros plan|close[ -]?up)\b/iu.test(shot)
    && /(?:其余|其[他它]部位|手指|指尖)[^。；]{0,14}(?:画外|出框|不入镜)|\b(?:reste du gant|doigts)\b[^.;]{0,24}(?:hors champ|hors (?:du )?cadre|sortant du cadre)|\b(?:fingers|rest of the glove)\b[^.;]{0,24}(?:out of (?:the )?frame|offscreen|cropped out)/iu.test(shot)
    && !/佩戴|穿戴|握持|手持|两只|双件|对照面板|\b(?:worn|wearing|held|gloved hand|main gant[ée]e|deux gants|two gloves|split[ -]?screen)\b/iu.test(shot);
}

function sameOpeningVisual(left, right) {
  const staticPairLayout = (image) => {
    if (!image?.hasAuthoredPrompt || image.manualRole || image.useAction
      || !["product-photograph", "information-layout", "commercial-cg", "functional-render"].includes(image.visualForm)) return false;
    const pose = [image.action, image.framing, image.prompt.replace(/"[^"]*"|“[^”]*”|«[^»]*»/gu, "")].join("\n");
    if (!/两只|双只|成对|一双|\b(?:pair|paire|two gloves|deux gants)\b/iu.test(pose)
      || !/并排|并列|左右对称|\b(?:side.by.side|sym[ée]triques?)\b|\bcôte à côte\b/iu.test(pose)
      || /错落|错位|交错|叠放|一前一后|手持|佩戴|\b(?:offset|staggered|overlap\w*|held|worn|décalé\w*|superposé\w*)\b/iu.test(pose)) return "";
    if (/手背朝向?镜头|背面朝向?镜头|\bdos vers l[’']objectif\b|\bbacks? (?:facing|toward) (?:the )?camera\b/iu.test(pose)
      && !/掌[面心]朝|腕[部口]特写|仅(?:露|显示)出?腕|\b(?:paumes? vers|wrist close-up|gros plan (?:du|sur le) poignet|one behind)\b/iu.test(pose)) return "camera-facing-back";
    return /平放|平铺|俯拍|\b(?:laid flat|top.down|vue à plat)\b/iu.test(pose)
      && /(?:手背|背面)朝上|掌[面心]朝上|\b(?:dos|paumes?) vers le haut\b|\b(?:backs?|palms?) (?:facing )?up\b/iu.test(pose) ? "flat" : "";
  };
  const staticBackPair = (image) => {
    if (!image?.hasAuthoredPrompt || image.manualRole || image.useAction
      || !["product-photograph", "information-layout", "commercial-cg", "functional-render"].includes(image.visualForm)) return false;
    const pose = [image.action, image.framing, image.prompt].join("\n");
    return /两只|双只|成对|一双|\b(?:pair|paire|two gloves|deux gants)\b/iu.test(pose)
      && /背面朝上|手背朝上|\b(?:backs? (?:facing )?up|dos vers le haut)\b/iu.test(pose)
      && /平放|平铺|置[左右]|摆放|放置|放在|\b(?:laid flat|flat lay|placed|positioned|resting on)\b|\b(?:dis)?pos[ée]e?s? (?:[àa]|sur|en|dans)(?!\p{L})/iu.test(pose)
      && !/错落|错位|交叠|叠放|一前一后|佩戴|穿戴|握持|手持|交握|悬浮|\b(?:staggered|overlap\w*|held|worn|gripped|wearing|crossed)\b|\b(?:crois|d[ée]cal|superpos)[ée]e?s?(?!\p{L})/iu.test(pose);
  };
  if (left.assignedOpening && right.assignedOpening) {
    const pairLayout = staticPairLayout(left.opening);
    if (hasStaggeredGloveOpening(left.opening) && hasStaggeredGloveOpening(right.opening)
      || pairLayout && pairLayout === staticPairLayout(right.opening)
      || staticBackPair(left.opening) && staticBackPair(right.opening)
      || hasSingleBackPortraitOpening(left.opening) && hasSingleBackPortraitOpening(right.opening)
      || hasWornAndRestingPair(left.opening) && hasWornAndRestingPair(right.opening)
      || hasStaticCuffMacroOpening(left.opening) && hasStaticCuffMacroOpening(right.opening)) return true;
  }
  const isControlCloseup = (image) => image && !image.manualRole
    && ["macro-evidence", "use-scene"].includes(image.visualForm)
    && [0, 1].includes(image.framingKey.distance) && image.framingKey.layout < 0
    && /圆[形]?钮|按钮|按键|\b(?:button|bouton)\b/iu.test(image.action)
    && /按[压下动]|按(?:圆|按钮|键)|接近|靠近|\b(?:press(?:es|ing)?|approach(?:es|ing)?|appuie|approche)\b/iu.test(image.action);
  if (left.assignedOpening && right.assignedOpening && isControlCloseup(left.opening) && isControlCloseup(right.opening)
    && left.opening.factIds.some((id) => right.opening.factIds.includes(id))) {
    const { angle } = left.opening.framingKey;
    const otherAngle = right.opening.framingKey.angle;
    if (angle < 0 || otherAngle < 0 || angle === otherAngle) return true;
  }
  if (!comparableMacroOpenings(left, right)) return false;
  const actionOverlap = batchTokenOverlap(left.opening.action, right.opening.action, 2);
  const evidenceOverlap = batchTokenOverlap(left.opening.evidence, right.opening.evidence, 2);
  if (actionOverlap >= 0.2 && evidenceOverlap >= 0.45) return true;
  return actionOverlap >= 0.5 && evidenceOverlap >= 0.3
    && left.opening.factIds.some((id) => right.opening.factIds.includes(id));
}

function showsPhoneOperation(image) {
  return image.useAction === "phone-operation"
    || showsScreenContact(image.action)
    || /触屏|触控|点按屏幕|\btouch[ -]?screen\b|écran tactile|\b(?:touchent|nus sur|en contact avec) l[’']écran\b/iu.test(image.action)
      && /手机|\b(?:phone|smartphone|téléphone)\b/iu.test(image.scene + " " + image.prompt);
}

function showsScreenContact(value) {
  const action = text(value).replace(/(?:不(?:再|会|直接)?|未)(?:触屏|触控|(?:触碰|接触|点按)(?:手机)?屏幕)|\b(?:without (?:touching|tapping)|sans (?:toucher|effleurer)|ne touche pas)\s+(?:[ld][’']|the )?(?:[ée]cran|screen)\b/giu, "");
  return /触屏|触控|(?:碰|触碰|接触|点按|滑动)(?:手机)?屏幕|(?:\b(?:pouce|index|doigt|thumb|finger)\b[^,;.!?\n]{0,55}(?:touche(?:nt)?|effleure|glisse|sur|touch(?:es|ing)?|tap(?:s|ping)?|swipe(?:s|d)?|in contact with|en contact avec))\s+(?:(?:directement|directly)\s+)?(?:(?:le bord et|the edge and)\s+)?(?:[ld][’']|(?:the|un) )?(?:[ée]cran|screen)\b/iu.test(action);
}

export function showsPhoneInAction(value) {
  const absentPhone = /(?:不[拿用放带]|不(?:出现|使用|入镜)|无|没有|移走|移开|移除)[^，,。；;]{0,8}手机|手机[^，,。；;]{0,12}(?:画外|出画|不入镜)|(?<!\p{L})(?:no|without|sans|aucun|pas de) (?:the |le |de |[ée]cran de |geste tactile sur )?(?:smartphone|phone|t[ée]l[ée]phone)(?!\p{L})|(?:smartphone|phone|t[ée]l[ée]phone)(?:\s+(?:et|and)\s+[^,;]{1,32})?[^,;]{0,24}(?:out of frame|offscreen|hors (?:du )?cadre|hors champ)/giu;
  return positiveCopyClauses(text(value)).some((clause) =>
    /手机|(?<!\p{L})(?:smartphone|phone|t[ée]l[ée]phone)(?!\p{L})/iu.test(clause.replace(absentPhone, "")));
}

export function creationFusionScreenContext(storyboard, userSupplement) {
  if (!storyboard?.buyingReason || text(userSupplement)) return undefined;
  return [storyboard.buyingReason, storyboard.signatureVisual].some(showsScreenContact);
}

function showsControlOperation(value) {
  const action = text(value).replace(/(?:不|未)(?:按下|按压|点按|轻触)[^，,。；;.!?\n]{0,18}(?:控制器|按键|按钮|圆键)|\b(?:aucun(?:e)? [^,.!?;:\n]{1,25}? (?:ne (?:presse|appuie|touche)|n[’']appuie|sur)|(?:ne (?:presse|appuie|touche)|n[’']appuie) (?:pas|jamais)|sans (?:presser|appuyer|toucher|appui)|without (?:pressing|tapping)|(?:does not|do not|never) (?:press|tap))\b[^,.!?;:\n]{0,32}\b(?:bouton|button)\b/giu, "");
  return /(?:按下|按压|点按|轻触|指尖接近|拇指靠近|指腹离开|松开)[^，。；\n]{0,18}(?:控制器|按键|按钮|圆键)|指腹(?:接触|离开|轻触)[^，。；\n]{0,12}(?:圆钮|按键|按钮)|\b(?:appuie|appuy(?:ant|ez)|press(?:e|es|ing|ant)?|touch(?:e|es|ing)|taps?|approche|approaches|s[’']écarte|releases?|moves? away)\b[^,.!?;\n]{0,32}\b(?:bouton|button)\b|\b(?:appui|pulpe) sur le bouton\b|\b(?:index|doigt)(?: nu| dénudé| ganté)? (?:(?:vient )?en contact avec le|sur le) bouton\b/iu.test(action);
}

function describeDirectOperation(item) {
  const brief = item.marketingAssignment?.creativeBrief;
  const directions = positiveCopyClauses(authoredPromptOf(item).split("\nSCENE DIRECTION:", 1)[0])
    .map((clause) => clause.replace(/"[^"]*"|“[^”]*”|«[^»]*»/gu, ""));
  const actions = [brief?.action || "", ...directions];
  if (actions.some(showsScreenContact)) return "screen-contact";
  if (actions.some(showsControlOperation)) return "control-operation";
  if (brief?.functional_role === "independent" && actions.some(showsPhoneHold)) return "phone-hold";
  const pinchesCard = actions.some((value) => describesStoryboardOpeningAction(value, cardPinching));
  const pinchesKey = actions.some((value) => describesStoryboardOpeningAction(value, keyPinching));
  if (actions.some((value) => exposedDigitState.test(value)
    && (pinchesCard || pinchesKey || describesStoryboardOpeningAction(value, digitPinching)))) return "exposed-digit-pinch";
  if (pinchesCard) return "card-pinch";
  return pinchesKey ? "key-pinch" : "";
}

function showsPhoneHold(value) {
  if (!showsPhoneInAction(value)) return false;
  const action = text(value).replace(/(?:不|无需|避免)(?:单手|双手)?(?:握持|抓握|手持|持握|持|拿|握)(?:住|着)?[^，。；,.!?]{0,10}(?:手机|智能手机)|\b(?:sans|without|ne pas|avoid|never) (?:tenir|saisir|hold(?:ing)?|grip(?:ping)?)\b[^,.!?;]{0,26}\b(?:smartphone|phone|t[ée]l[ée]phone)\b/giu, "");
  return /(?:握持|抓握|手持|持握|持|拿|握)(?:住|着)?(?:一部|一台|一只|的)?(?:智能)?手机|\b(?:tient|tenant|saisit|holds?|holding|grips?|gripping|cradles?) (?:fermement |upright )?(?:(?:un|le|son|an?|the|his|her) )?(?:smartphone|phone|t[ée]l[ée]phone)\b/iu.test(action);
}

function coveredFingersOperateScreen(value) {
  const screenOperation = value.replace(/\b(?:trois|3) (?:autres )?doigts (?:gantés?|couverts?)\b/giu, "");
  return showsScreenContact(value)
    && /(?:包覆|覆盖|戴着手套的)[^。；;]{0,12}(?:拇指|食指|指尖)|\b(?:pouce|index|doigts?) (?:et index )?(?:gantés?|couverts?)\b|\b(?:gloved|covered) (?:thumb|index finger|fingertips?)\b/iu.test(screenOperation);
}

function sameBuyingReason(left, right) {
  if (!left.reason || !right.reason) return false;
  if (left.sizeDecision && left.sizeDecision === right.sizeDecision) return true;
  if (repeatedSetting(left, right)) return true;
  if (left.stabilitySources.some((index) => right.stabilitySources.includes(index))) return true;
  const overlap = similarity(left.reason, right.reason);
  if (overlap >= 0.72 || overlap >= 0.54 && batchTokenOverlap(left.reason, right.reason, 10) >= 0.86) return true;
  const opening = left.opening;
  const other = right.opening;
  if (!opening || !other) return false;
  const shared = left.reasonFactIds.filter((id) => right.reasonFactIds.includes(id)
    && opening.factIds.includes(id) && other.factIds.includes(id));
  const verifiesPairedOrientation = ({ reason, opening: image }) => /左右手(?:的)?(?:方向|朝向|手性)/u.test(reason)
    && /(?:手背|腕背)|\bdos (?:de la main|du poignet)\b/iu.test(reason)
    && /控制器|控制模块|\b(?:controller|contrôleur)\b/iu.test(reason)
    && /镜像|对称|\bin mirror\b|\ben miroir\b/iu.test(image.action + " " + image.prompt)
    && !image.useAction;
  if (shared.length && left.assignedOpening && right.assignedOpening && !opening.manualRole && !other.manualRole) {
    const confirmsPalmTexture = (reason) => /掌[面心][^，,。；;\n]{0,28}(?:纹理|纹路)|\b(?:palm|paume)\b[^,.!?;\n]{0,36}\b(?:texture|motif|pattern)\b|\b(?:texture|motif|pattern)\b[^,.!?;\n]{0,36}\b(?:palm|paume)\b/iu
      .test(reason.split(/[，,。；;]/u, 1)[0]);
    if (left.reasonFactIds.length === 1 && right.reasonFactIds.length === 1
      && confirmsPalmTexture(left.reason) && confirmsPalmTexture(right.reason)) return true;
    const leftControls = verifiesSeparateControls(left.reason);
    const rightControls = verifiesSeparateControls(right.reason);
    if (leftControls && rightControls || shared.length >= 2 && (
      leftControls && verifiesPairedOrientation(right) || rightControls && verifiesPairedOrientation(left))) return true;
    if (opening.directOperation === "control-operation" && other.directOperation === "control-operation") return true;
  }
  if (left.assignedOpening && right.assignedOpening && !left.decisionFactIds.length && !right.decisionFactIds.length
    && shared.some((id) => opening.proofIds.includes(id) && other.proofIds.includes(id))) {
    if (isHeatCoverageDecision(left.reason) && isHeatCoverageDecision(right.reason)) return true;
  }
  const samePrimaryFacts = shared.length >= 2 && shared.length === left.reasonFactIds.length && shared.length === right.reasonFactIds.length;
  if (samePrimaryFacts && comparableMacroOpenings(left, right)) return true;
  const phoneDecision = ({ reason, opening: image }) => showsPhoneOperation(image)
    || /(?:露指|露出|裸指)[^。；;]{0,18}(?:触屏|触控|点按屏幕|操作手机)/u.test(reason);
  if (left.decisionFactIds.length && left.decisionFactIds.length === right.decisionFactIds.length
    && left.decisionFactIds.every((id) => shared.includes(id) && right.decisionFactIds.includes(id))
    && phoneDecision(left) && phoneDecision(right)) return true;
  if (samePrimaryFacts && left.assignedOpening && right.assignedOpening) {
    const phoneScene = [opening, other].find((image) => image.useAction === "phone-operation");
    const counterpart = phoneScene === opening ? other : opening;
    if (phoneScene && !counterpart.useAction && /触屏|点按屏幕|\btouch[ -]?screen\b|écran tactile/iu.test(counterpart.action)) return true;
  }
  if (!opening.useAction || opening.useAction !== other.useAction) return false;
  return shared.length >= 2 || shared.length === 1
    && left.reasonFactIds.length === 1 && right.reasonFactIds.length === 1
    && (overlap >= 0.35 || framingMatches(opening.framing, other.framing));
}

export function createCreationMarketingBatchReview({ limit = MAX_CREATION_MARKETING_BATCH_COPIES * MAX_CREATION_MARKETING_BATCH_SCHEMES } = {}) {
  const directions = new Map();
  const carouselDirections = new Map();
  const otherCarousels = (seed) => [...carouselDirections].reverse().filter(([id]) => id !== seed).map(([, direction]) => direction);
  return {
    carouselDirections: otherCarousels,
    recent(seed, contractVersion) {
      if (contractVersion === CREATION_MARKETING_CAROUSEL_REVIEW_CONTRACT) {
        return otherCarousels(seed).slice(0, BATCH_COMPARISON_LIMIT).map(creationMarketingCarouselReviewContext);
      }
      return [...directions].reverse().filter(([id]) => id !== seed).slice(0, BATCH_COMPARISON_LIMIT)
        .map(([, direction]) => ({ core_buying_reason: direction.reason, functional_evidence: direction.proofs,
          key_images: direction.keyImages.map(batchImageContext),
          functional_images: direction.images.filter(({ functionalRole }) => functionalRole)
            .map((image) => ({ ...batchImageContext(image), role: image.functionalRole, focus_fact_id: image.focusFactId,
              typography: image.typography, effect: image.effect })),
          other_use_actions: [...new Map(direction.images.filter((image) => image.useAction && !direction.keyImages.includes(image))
            .map((image) => [image.useAction, image.action])).values()].slice(0, 5) }));
    },
    audit(plan, seed, lockedIds, storyboardStart, selectedRoles) {
      const current = summarizeBatchDirection(plan, lockedIds, storyboardStart, selectedRoles);
      // Score only short summaries. Exact visual prompt signatures take priority over shared cues.
      const candidates = [...directions].reverse().filter(([id]) => id !== seed).map(([, direction]) => ({ direction,
        score: [...current.promptKeys].filter((key) => direction.promptKeys.has(key)).length * 100
          + [...current.signals].filter((key) => direction.signals.has(key)).length
          + Number(current.keyImages.some((image) => direction.keyImages.some((other) => sameFunctionPose(image, other)))) * 10,
        repeatedReason: sameBuyingReason(current, direction),
        repeatedOpening: sameOpeningVisual(current, direction),
      })).sort((a, b) => Number(b.repeatedReason) - Number(a.repeatedReason)
        || Number(b.repeatedOpening) - Number(a.repeatedOpening) || b.score - a.score).slice(0, BATCH_COMPARISON_LIMIT);
      const currentCandidates = current.images.map((image) => {
        const matches = candidates.flatMap(({ direction }) => {
          let bestScore = 0;
          let bestMatch;
          for (const other of direction.images) {
            const score = batchImageSignalScore(image, other);
            if (score <= bestScore) continue;
            bestScore = score;
            bestMatch = other;
          }
          return bestMatch ? [{ score: bestScore, image: bestMatch }] : direction.keyImages.map((other) => ({ score: 0, image: other }));
        }).sort((a, b) => b.score - a.score).slice(0, BATCH_COMPARISON_LIMIT);
        return { image, matches, score: matches[0]?.score || 0 };
      });
      const repeated = candidates.find(({ repeatedReason }) => repeatedReason)?.direction;
      const repeatedOpening = candidates.find(({ repeatedOpening }) => repeatedOpening)?.direction.opening;
      const setting = repeated && repeatedSetting(current, repeated)?.[1];
      const settingFollowUp = setting?.followUp;
      const reviewedOpening = setting?.opening || current.opening;
      const openingAlreadyReviewed = Boolean(reviewedOpening && (repeated || repeatedOpening));
      const supporting = currentCandidates.filter(({ image }) => image !== current.firstImage)
        .filter(({ image }) => !openingAlreadyReviewed || image.itemId !== reviewedOpening.itemId)
        .sort((a, b) => b.score - a.score || Number(current.keyImages.includes(b.image)) - Number(current.keyImages.includes(a.image)))
        .slice(0, openingAlreadyReviewed ? Number(!settingFollowUp) : 2);
      const keyImages = [...new Set([...currentCandidates.filter(({ image }) => image === current.firstImage
        || image.functionalRole && !image.manualRole && (!openingAlreadyReviewed || image.itemId !== reviewedOpening.itemId)), ...supporting])];
      const issues = keyImages.flatMap(({ image, matches }) => {
        const match = matches.find(({ image: other }) => sameBatchImage(image, other))?.image;
        if (!match) return [];
        return [{ code: "batch-duplicate-task", itemId: image.itemId, sourceIndex: image.sourceIndex, confidence: "high",
          ...(image.functionalRole ? { functionalRole: image.functionalRole } : {}),
          message: sameFunctionPose(image, match)
            ? "两套用相同的主体摆法表现共通功能。采用本套有据的新操作或新的主体关系，保留商品身份、真实视面和可见效果。更换灯色或拍摄距离仍是相同摆法。"
            : sameIndependentOperation(image, match) ? (image.directOperation === "phone-hold"
              ? "另一套已用持手机表现功能。保留本套购买理由和独立图分工，改用另一项有据的可见能力，或拍清能直接证明本套能力的结构和状态。持机只证明握持，只有来源可核对的裸指直接接触才可画触屏动作。"
              : `另一套已用同类${image.directOperation === "screen-contact" ? "裸指接触屏幕" : "控制器按压"}近景。保留本套购买理由和功能分工。开场换一种有据的主体关系和可见结果，其它独立图也可改用另一项有据能力。只换手指、底色或文字位置不算新画面。`)
              : image.functionalRole ? "与其它套功能图的画面或排版相似。改写主体关系、效果和逐图字体布局，保留角色及真实证据。"
              : "与同商品近期套图的实际画面高度相似。重新安排动作与空间关系，或改用不同的可见证据和布局。保留指定图型、事实和商品身份。",
          comparison: { ...batchImageContext(match), ...(match.typography ? { typography: match.typography } : {}), prompt_excerpt: match.prompt.slice(0, 260) },
        }];
      });
      const opening = reviewedOpening || current.firstImage;
      if (repeated && opening) {
        const related = repeated.opening || repeated.firstImage;
        issues.push({
          code: "batch-duplicate-reason", itemId: opening.itemId, sourceIndex: opening.sourceIndex, confidence: "high",
          message: "这套仍用相同购买理由开场。改为另一个有据的买家顾虑或使用收益，并重写关联画面的动作和构图。其它功能继续作为支持证据。",
          comparison: { core_buying_reason: repeated.reason, ...(related ? batchImageContext(related) : {}) },
        });
        if (settingFollowUp) {
          issues.push({ code: "batch-duplicate-task", ...settingFollowUp,
            confidence: "high", message: "这张仍在展示另一套负责的同组档位选择。用新购买理由对应的证据重写这张，保留实物屏显。" });
        }
      } else if (repeatedOpening && opening) {
        issues.push({ code: "batch-duplicate-task", itemId: opening.itemId, sourceIndex: opening.sourceIndex, confidence: "high",
          message: "标志画面与同商品另一套的主体摆法或局部特写重复。保留本套有据的购买问题，改用不同的主体关系、实际操作或信息版式展示它。",
          comparison: { ...batchImageContext(repeatedOpening), prompt_excerpt: repeatedOpening.prompt.slice(0, 560) },
        });
      }
      return issues;
    },
    accept(plan, seed, lockedIds) {
      if (plan.marketingPlan?.contractVersion === CREATION_MARKETING_CAROUSEL_REVIEW_CONTRACT) {
        carouselDirections.delete(seed);
        carouselDirections.set(seed, summarizeCreationMarketingCarousel(plan, lockedIds));
        if (carouselDirections.size > limit) carouselDirections.delete(carouselDirections.keys().next().value);
        return;
      }
      directions.set(seed, summarizeBatchDirection(plan, lockedIds));
      if (directions.size > limit) {
        directions.delete(directions.keys().next().value);
      }
    },
  };
}

function similarVisualTask(left, right, functionFactIds) {
  const a = left.marketingAssignment?.creativeBrief || {};
  const b = right.marketingAssignment?.creativeBrief || {};
  if (isCreationUseSceneTask(left) || isCreationUseSceneTask(right)) return false;
  if (!framingMatches(a.framing, b.framing)) return false;
  const renderForms = ["functional-render", "commercial-cg"];
  if (renderForms.includes(a.visual_form) && renderForms.includes(b.visual_form)) {
    const floating = (brief) => /悬浮|漂浮|悬空|\b(?:float\w*|suspend\w*|levitat\w*)\b/iu.test(text(brief.action)
      .replace(/(?:不要|禁止|不能|避免|不|\b(?:do not|don't|without|no|not)\s+)[^，,。.;；\n]*/giu, ""));
    const sharedFunction = list(left.marketingAssignment?.factIds).some((id) => functionFactIds.has(id) && list(right.marketingAssignment?.factIds).includes(id));
    if (floating(a) && floating(b) && sharedFunction && similarity(a.effect_visual, b.effect_visual) >= 0.45) return true;
  }
  if (!a.visual_form || a.visual_form !== b.visual_form) return false;
  const dimensions = (brief) => /尺寸|尺码|长宽|宽度|高度|选码|dimension|measurement|size/iu.test(text(brief.action) + " " + text(brief.evidence_focus));
  return similarity(a.action, b.action) >= 0.75 || similarity(a.evidence_focus, b.evidence_focus) >= 0.8
    || a.visual_form === "information-layout" && dimensions(a) && dimensions(b);
}

function visibleInPrompt(visual, prompt) {
  const positive = (value) => text(value).replace(/(?:不要|禁止|不可|不能|避免|不显示|不展示|不渲染|do not|don't|without)[^。.;；\n]*/giu, "");
  const expected = tokens(positive(visual));
  const actual = tokens(positive(prompt));
  return expected.size >= 3 && [...expected].filter((token) => actual.has(token)).length / expected.size >= 0.6;
}

function isPalmOnlyView(description) {
  const separateView = description.replace(/\b(?:aucun|sans|no|without) (?:second(?:e)? |other )?(?:gloves?|gants?)\b|\b(?:l[’']autre gant|le second gant)\b[^,.;]{0,28}\bhors (?:du )?(?:cadre|champ)\b/giu, "");
  const separateBack = /\bpanneaux?\b|\bpanels?\b|一掌一背|掌背对照|(?:手背|背面)朝(?:上|向?镜头)|\bdos vers (?:le haut|la caméra|l[’']objectif)\b|\bback (?:facing up|toward (?:the )?camera)\b/iu;
  if (separateBack.test(separateView)) return false;
  const twoUnits = /\b(?:deux gants|une paire|l[’']autre gant|second gant|(?:second|two) gloves?)\b|两只|双[手只]/iu;
  const palmView = /掌[面心]朝(?:上|向?镜头)|\bpalm(?:-only| view| facing (?:the )?camera)|\b(?:vue de|gros plan sur|macro (?:en plongée )?sur) la paume d[’']un gant\b|\bpaume (?:tournée )?(?:vers (?:le haut|l[’']objectif)|face (?:caméra|à l[’']objectif))/iu;
  if (twoUnits.test(separateView) && positiveCopyClauses(separateView).filter((clause) => palmView.test(clause)).length < 2) return false;
  return palmView.test(description) || /\bpaume tourn[ée]e vers le bas\b/iu.test(description)
    && /\bcontre[ -]plong[ée]e\b/iu.test(description) && /\bsous le talon de la paume\b/iu.test(description);
}

function palmOnlyShowsController(prompt) {
  const description = positiveCopyClauses(prompt)
    .map((clause) => clause.replace(/(?:\bsans (?:montrer|rendre visible)|\bwithout (?:showing|revealing))[^,]*/iu, ""))
    .join(". ");
  const visibleWristControl = /\bbo[îi]tier de commande(?: du poignet)? (?:est|reste|demeure)\b[^.;]{0,30}\bvisible\b|(?<!\p{L})[ée]cran du contr[ôo]leur au dos du poignet affiche\b/iu;
  return isPalmOnlyView(description)
    && (visibleWristControl.test(description)
      || /(?:控制器|模块)[^。.;]{0,14}(?:显示|可见|读数)|\b(?:controller|contrôleur)(?: au poignet)? (?:is visible|displays?|affiche|reste visible)\b|\bcontrôleur (?:unique )?(?:au|du) poignet avec [ée]cran[^.;]{0,16}\baffichant\b|\bcontrôleur du dos du poignet entre\b[^.;]{0,90}(?<!\p{L})[ée]cran affichant\b|\b(?:module|contrôleur)\b[^.;]{0,24}(?<!\p{L})[ée]cran\b[^.;]{0,20}\brestent visibles\b|\blaisse voir le bo[îi]tier de commande\b[^.;]{0,60}(?<!\p{L})[ée]cran\b|\bbo[îi]tier de poignet et le marquage\b[^.;]{0,40}\brestent visibles\b/iu.test(description));
}

const isReferenceGlovePair = ({ kind, source, text: claim }) => ["appearance", "package"].includes(kind) && source === "reference"
  && /(?:一双|一对|成对)[^，。；]{0,18}手套|手套[^，。；]{0,6}(?:一双|一对)|\b(?:pair of (?:heated )?gloves|paire de gants|Paar (?:beheizbare[rn]? )?Handschuhe)\b/iu.test(claim);

export function buildCreationMarketingQualityRequirements(plan = {}, { functionalRenders = false } = {}) {
  const facts = list(plan.productInsights?.confirmedFacts);
  const functions = facts.filter((fact) => fact.kind === "function");
  const analyzedPrimaryIds = ids(plan.productInsights?.primaryFunctionFactIds).filter((id) => functions.some((fact) => fact.id === id));
  const name = tokens(plan.productName);
  const selling = list(plan.productInsights?.sellingPoints);
  const frequency = new Map();
  for (const fact of functions) for (const token of tokens(fact.text)) frequency.set(token, (frequency.get(token) || 0) + 1);
  const ranked = functions.map((fact, index) => ({ fact, index,
    nameScore: [...tokens(fact.text)].filter((token) => name.has(token)).reduce((score, token) => score + 1 / frequency.get(token), 0),
    score: [...tokens(fact.text)].filter((token) => name.has(token)).reduce((score, token) => score + 10 / frequency.get(token), 0)
      + (selling.findIndex((point) => list(point.factIds).includes(fact.id)) >= 0
        ? 1 / (selling.findIndex((point) => list(point.factIds).includes(fact.id)) + 1) : 0),
  })).sort((a, b) => b.score - a.score || a.index - b.index);
  const namedFunctions = ranked.filter((entry) => ranked[0]?.nameScore > 0 && entry.nameScore >= ranked[0].nameScore * 0.8).slice(0, 3);
  const rankedIds = analyzedPrimaryIds.length ? analyzedPrimaryIds : (namedFunctions.length ? namedFunctions : ranked.slice(0, 1)).map(({ fact }) => fact.id);
  const pairedHeat = functionalRenders && facts.some(isReferenceGlovePair) && functions.find(isCreationDorsalHeatingFact);
  const primaryId = pairedHeat?.id || rankedIds[0];
  const fusionInformation = functionalRenders && isCreationDorsalHeatingFact(functions.find(({ id }) => id === primaryId))
    ? heatingFusionInformation(facts, primaryId) : [];
  return {
    maxSimilarImages: MAX_SIMILAR_IMAGES,
    sceneDivergence: "creative-context",
    maxImagesPerScene: 1,
    primaryFunctionFactIds: pairedHeat ? [pairedHeat.id, ...rankedIds.filter((id) => id !== pairedHeat.id)] : rankedIds,
    ...(fusionInformation.length ? { fusionInformation } : {}),
    functionalFacts: functions.map(({ id, text }) => ({ id, text })),
    note: "依据商品功能和购买理由安排可见表现；功能名称、参数卡和事实引用不能代替功能画面。保留实物身份，效果是创意示意而非实测，不补造内部结构、数值或认证。",
  };
}

export function normalizeCreationMarketingStrategy(value, insights = {}) {
  if (!value) return null;
  const facts = list(insights.confirmedFacts);
  const validIds = new Set(facts.map((fact) => fact.id));
  const primary = ids(value.primary_fact_ids || value.primaryFactIds);
  const proofs = list(value.functional_proofs || value.functionalProofs).map((proof) => ({
    factIds: ids(proof.fact_ids || proof.factIds), buyerBenefit: text(proof.buyer_benefit || proof.buyerBenefit),
    visualEvidence: text(proof.visual_evidence || proof.visualEvidence),
  }));
  if (!text(value.core_buying_reason || value.coreBuyingReason)) throw new Error("整套营销策略缺少核心购买理由（core_buying_reason）。");
  if (!primary.length) throw new Error("整套营销策略缺少主要商品事实（primary_fact_ids）。");
  const invalidIds = [...new Set([...primary, ...proofs.flatMap((proof) => proof.factIds)].filter((id) => !validIds.has(id)))];
  if (invalidIds.length) throw new Error(`整套营销策略引用了无效商品事实：${invalidIds.join("、")}。请使用已确认事实 ID。`);
  if (proofs.length > 3) throw new Error("整套营销策略的功能表现超过 3 项，请保留核心功能。");
  for (const [index, proof] of proofs.entries()) {
    if (!proof.factIds.some((id) => facts.some((fact) => fact.id === id && fact.kind === "function"))) {
      throw new Error(`整套营销策略第 ${index + 1} 项功能表现未绑定已确认的功能事实（fact_ids）。`);
    }
    if (!proof.buyerBenefit || !proof.visualEvidence) throw new Error(`整套营销策略第 ${index + 1} 项功能表现缺少买家收益或画面说明。`);
  }
  return { coreBuyingReason: text(value.core_buying_reason || value.coreBuyingReason), primaryFactIds: primary, functionalProofs: proofs };
}

const FUNCTIONAL_RENDER_COUNTS = [["fusion", 1], ["independent", 2]];
const functionalRoleOf = (item) => item.marketingAssignment?.creativeBrief?.functional_role;
const renderCopyOf = (item) => positiveCopyClauses(authoredPromptOf(item)).flatMap(quotedCopy);
const renderStagingCopy = /(?:画面|镜头|取景框)外|不入镜|\b(?:hors (?:du )?(?:cadre|champ)|out of (?:the )?(?:frame|shot)|outside (?:the )?frame)\b/iu;

function isReferenceOperationStructure(fact) {
  return fact.kind === "appearance" && fact.source === "reference" && list(fact.referenceIndexes).length > 0
    && (exposedDigitState.test(fact.text) || palmTexture.test(fact.text) || cuffZip.test(fact.text)
      || describesPairedModuleCount(fact.text));
}

function isIndependentRenderEvidence(fact) {
  return fact.kind === "function" ? !stabilityClaim.test(fact.text)
    : fact.kind === "usage" ? !showsPhoneHold(fact.text) || isReferenceScreenContact(fact)
      : isReferenceOperationStructure(fact);
}

function isReferenceScreenContact(fact) {
  return fact.kind === "usage" && fact.source === "reference" && list(fact.referenceIndexes).length > 0
    && exposedDigitState.test(fact.text) && showsScreenContact(fact.text);
}

export function assignCreationIndependentRenderFocus(insights, storyboard) {
  if (!Number.isInteger(storyboard?.slot) || storyboard.slot < 1
    || storyboard.slot > MAX_CREATION_MARKETING_BATCH_COPIES * MAX_CREATION_MARKETING_BATCH_SCHEMES) return [];
  const facts = list(insights?.confirmedFacts).filter(isIndependentRenderEvidence);
  if (facts.length < 3) return [];
  const screenFacts = new Set(facts.filter(isReferenceScreenContact).map(({ id }) => id));
  const openings = new Map(list(insights.storyboardOpenings).map((opening) => [opening.slot, opening]));
  const usedPairs = new Set();
  const useCount = new Map();
  let assigned = [];
  for (let slot = 1; slot <= storyboard.slot; slot += 1) {
    const featured = list((slot === storyboard.slot ? storyboard : openings.get(slot))?.factIds);
    const candidates = facts.filter(({ id }) => !screenFacts.has(id) || featured.includes(id));
    const pairs = candidates.flatMap(({ id: first }, index) =>
      candidates.slice(index + 1).map(({ id: second }) => {
        const focus = [first, second];
        const key = JSON.stringify(focus);
        const theme = focus.filter((id) => featured.includes(id)).length;
        const contact = focus.some((id) => screenFacts.has(id));
        return { focus, key, theme, contact, used: usedPairs.has(key),
          count: (useCount.get(first) || 0) + (useCount.get(second) || 0) };
      }));
    pairs.sort((a, b) => Number(b.contact) - Number(a.contact) || Number(b.theme > 0) - Number(a.theme > 0)
      || Number(a.used) - Number(b.used) || b.theme - a.theme || a.count - b.count);
    const best = pairs[0];
    if (!best) continue;
    usedPairs.add(best.key);
    assigned = best.focus;
    for (const id of assigned) useCount.set(id, (useCount.get(id) || 0) + 1);
  }
  return assigned;
}

export function separateCreationRenderStaging(prompt) {
  const staging = [];
  const copy = prompt.replace(QUOTED_COPY, (quote) => {
    const caption = quotedCopy(quote)[0];
    const [buyerCopy, ...instructions] = caption.split(/[;；]/u).map(text);
    if (!buyerCopy || renderStagingCopy.test(buyerCopy) || !instructions.length
      || !instructions.every((instruction) => renderStagingCopy.test(instruction))) return quote;
    staging.push(...instructions);
    const captionText = caption.split(/[;；]/u, 1)[0].trimEnd() + (caption.endsWith(" ") ? " " : "");
    return quote.replace(caption, captionText);
  });
  return staging.length ? `${copy}\nSTAGING ONLY: ${staging.map((line) => line.replace(/[.!?。]+$/u, "") + ".").join(" ")}` : prompt;
}
const hourUnit = /(?:h|hours?|heures?|std|stunden?|horas?|ore|u(?:ur)?|godz(?:ina|iny|in|inom)?)/u.source;
const hourPattern = new RegExp(measurementAmount + "\\s*(?:(?:" + hourUnit + "|" + cyrillicHour + ")" + alphabeticUnitEnd + "|小[时時]|時間|시간)", "giu");
const hourValues = (value) => Array.from(measurementText(value).matchAll(hourPattern), ([, amount]) =>
  measurementNumber(amount) + "h");
const renderMeasurements = (value) => [...uniqueTemperatures(value), ...hourValues(value), ...capacityValues(value)];

const heatChip = /(?:加热|发热|恒温|温控)芯片|\b(?:heating chip|Heizchip|thermostat(?:ic)? chip|Thermostatchip|puce chauffante|puce thermostatique)\b/iu;
const chipAttribution = /据(?:商品|厂商|厂家|资料)|标称|资料(?:标注|注明)|\b(?:laut (?:Produkt|Hersteller)\p{L}*|Herstellerangabe\p{L}*|manufacturer[ -](?:stated|labelled|labeled|information)|according to (?:the )?(?:manufacturer|product (?:information|specifications?))|selon (?:le fabricant|la fiche)|du fabricant)\b/iu;
const charge = /充电|\b(?:auf(?:zu)?laden|geladen|charge|charger|recharg\p{L}*)\b/iu;
const wear = /佩戴|戴上|\b(?:anziehen|tragen|wear|put on|enfiler|porter)\b/iu;
const riding = /骑行|\b(?:winterfahrten?|radfahren|riding|rides?|en roulant)\b/iu;
const vehicles = [
  /电动滑板车|\b(?:E[- ]?Scooters?|electric scooters?|trottinettes? électriques?)\b/iu,
  /摩托车|\b(?:Motorr(?:ad|äder)(?:en)?|motorcycles?|motos?)\b/iu,
  /自行车|\b(?:Fahrr(?:ad|äder)(?:n)?|bicycles?|vélos?)\b/iu,
];
const screenUse = /手机|屏幕|(?<!\p{L})(?:phone|smartphone|screen|téléphone|écran|Display|Touchscreen)(?!\p{L})/iu;
const exposedForScreen = (value) => screenUse.test(value) && (exposedDigitState.test(value)
  || /\b(?:flip(?:[- ]back| open)? (?:the )?thumb\s*(?:and|[+&])\s*index|thumb\s*(?:and|[+&])\s*index (?:tips?|covers?) (?:flip|fold) (?:open|back))\b/iu.test(value)
  || /(?:拇指|食指|指尖)[^。；;]{0,18}翻开|\b(?:Daumen|Zeigefinger|Fingerspitzen?)\b[^.!?]{0,36}\b(?:offen|frei\p{L}*|umklapp\p{L}*)\b/iu.test(value));
const uniqueTemperatures = (value) => [...new Set(temperatureReadings(value).map(({ amount, unit }) => amount + unit))];

export function recoverAppliedHeatingRidingEvidence(plan, referenceImages) {
  const insights = plan.productInsights;
  const facts = insights.confirmedFacts;
  if (insights.conflicts.length || facts.some(({ kind, source, text: claim }) =>
    kind === "usage" && source === "reference" && charge.test(claim) && wear.test(claim)
    && vehicles.every((vehicle) => vehicle.test(claim)))) return insights;

  // 旧识别把这组原图文字留在分工备注里。只迁移明确转述的文案，场景描述继续单独处理。
  const sourceCaption = /(?:英文|文字|文案)(?:写着?|标注|注明)\s*[:：]?\s*即充即戴即走[、，,；]\s*适用于电动滑板车\s*[/／、]\s*摩托车?\s*[/／、]\s*自行车(?=\s*[、，,；。（(]|$)/u;
  const sources = plan.referenceImageRoles.filter(({ index, filename, role, roleManuallyEdited, note }) => {
    const image = referenceImages[index - 1];
    return image && (image.filename || image.name) === filename && ["scene", "usage"].includes(role)
      && !roleManuallyEdited && sourceCaption.test(note);
  });
  if (!sources.length) return insights;
  const referenceIndexes = sources.map(({ index }) => index);
  const id = `reference-riding-${referenceIndexes[0]}`;
  if (facts.some((fact) => fact.id === id)) return insights;
  return { ...insights, confirmedFacts: [...facts, { id, kind: "usage", source: "reference", referenceIndexes,
    text: "资料标注充电后佩戴骑行，适用于电动滑板车、摩托车和自行车。" }] };
}

const maximumRuntime = /最长|最多|至多|最大|最長|최대|(?<!\p{L})(?:bis zu|up to|jusqu[’' ]?à|hasta|fino a|até|tot(?: maximaal)?|maksymalnie|до|щонайбільше|не более)(?!\p{L})/iu;
const approximateRuntime = /[≈约約약]|(?<!\p{L})(?:ca|etwa|ungefähr|rund|approx(?:imately)?|about|environ|circa|alrededor de|aprox(?:imadamente)?|ongeveer|omstreeks|około|ok|прибл|приблизно|близько|орієнтовно|примерно|около|приблизительно)(?!\p{L})/iu;

function runtimeConditions(value) {
  return measurementText(value).split(/(?<!\d),|,(?!\d)|[;；·・•|。]|\s+\/\s+/u).flatMap((clause) => {
    const temperatures = uniqueTemperatures(clause);
    const hours = [...new Set(hourValues(clause))];
    if (temperatures.length !== 1 || hours.length !== 1) return [];
    return [{ temperature: temperatures[0], duration: hours[0],
      maximum: maximumRuntime.test(clause), approximate: approximateRuntime.test(clause) }];
  });
}

function heatingFusionInformation(facts, primaryId) {
  const primary = facts.find(({ id }) => id === primaryId);
  const cited = facts.filter(({ source, referenceIndexes }) => source === "reference" && list(referenceIndexes).length);
  const parameterFacts = facts.filter(({ kind }) => ["function", "spec"].includes(kind));
  const screen = cited.filter(({ kind, text: claim }) => ["function", "usage"].includes(kind) && exposedForScreen(claim));
  const make = (kind, label, entries) => entries.length
    ? [{ kind, label, facts: entries.map(({ id, text, referenceIndexes }) => ({ id, text, referenceIndexes })) }] : [];
  const chips = cited.filter(({ kind, text: claim }) => kind === "function" && heatChip.test(claim));
  return [
    ...make("heat", "标称手背与五指热区", [primary]),
    ...make("settings", "全部已确认温档及单位", parameterFacts.filter((fact) => settingOptionValues(fact).length >= 2 && uniqueTemperatures(fact.text).length >= 2)),
    ...make("runtime", "各档位对应的续航及限定词", parameterFacts.filter(({ text: claim }) => runtimeConditions(claim).length)),
    ...make("capacity", "标称容量及按件或按套的口径", parameterFacts.filter(({ text: claim }) => capacityValues(claim).length)),
    ...make("screen", "翻开有据指端使用手机", screen),
    ...make("chip", "来源标注的内置发热芯片", [chips.find(({ id }) => id === primaryId) || chips[0]].filter(Boolean)),
    ...make("riding", "来源标注的充电后佩戴方式及骑行用途", cited.filter(({ kind, text: claim }) =>
      kind === "usage" && (riding.test(claim) || vehicles.some((vehicle) => vehicle.test(claim))))),
  ];
}

function missingHeatingFusionCopy(factIds, copy, information, targetLanguage) {
  const supportedLanguage = /^(?:zh|en|fr|de)(?:-|$)/iu.test(targetLanguage);
  const joinedCopy = copy.join(" ");
  const modes = copy.filter((line) => !runtimeConditions(line).length).flatMap(uniqueTemperatures);
  const runtime = copy.flatMap(runtimeConditions);
  const capacities = copy.flatMap(capacityValues);
  const hasCopy = {
    heat: () => !supportedLanguage || copy.some(fullHeatingCoverageCopy),
    settings: (claim) => uniqueTemperatures(claim).every((value) => modes.includes(value)),
    runtime: (claim) => runtimeConditions(claim).every(({ temperature, duration, maximum, approximate }) =>
      runtime.some((line) => line.temperature === temperature && line.duration === duration
        && (!maximum || line.maximum) && (!approximate || line.approximate))),
    capacity: (claim) => capacityValues(claim).every((value) => capacities.includes(value))
      && (!supportedLanguage || !unknownCapacityScopeIn(claim) || copy.some(unknownCapacityScopeIn)),
    screen: () => !supportedLanguage || copy.some(exposedForScreen),
    chip: () => !supportedLanguage || copy.some((line) => heatChip.test(line) && chipAttribution.test(line)),
    riding: (claim) => !supportedLanguage || (riding.test(joinedCopy) || vehicles.some((vehicle) => vehicle.test(joinedCopy)))
      && vehicles.every((vehicle) => !vehicle.test(claim) || vehicle.test(joinedCopy))
      && (!charge.test(claim) || charge.test(joinedCopy)) && (!wear.test(claim) || wear.test(joinedCopy)),
  };
  return information.flatMap(({ kind, label, facts }) => {
    const shown = ({ id, text }) => factIds.includes(id) && hasCopy[kind](text);
    const key = { settings: uniqueTemperatures, runtime: runtimeConditions,
      capacity: (claim) => [capacityValues(claim), unknownCapacityScopeIn(claim)] }[kind];
    const groups = new Map();
    for (const fact of facts) {
      const signature = key ? JSON.stringify(key(fact.text)) : fact.text;
      groups.set(signature, [...(groups.get(signature) || []), fact]);
    }
    const missing = kind === "screen"
      ? (facts.some(shown) ? [] : [facts.find((fact) => factIds.includes(fact.id)) || facts[0]])
      : [...groups.values()].filter((matching) => !matching.some(shown)).map((matching) => ({
        id: matching.find(({ id }) => factIds.includes(id))?.id || matching[0].id,
        referenceIndexes: [...new Set(matching.flatMap(({ referenceIndexes }) => list(referenceIndexes)))],
      }));
    return missing.map(({ id, referenceIndexes }) => ({ id, label, referenceIndexes }));
  });
}

const untreatedGloveCounterparts = [
  /另一只|第二只|[左右](?:手)?手套|(?:もう一方|もう片方|反対側|左右|左|右)(?:側)?の?手袋|(?:다른|두 번째|반대쪽|왼쪽|오른쪽) (?:손의 )?장갑/iu,
  /\b(?:andere[rn]?|zweite[rn]?|linke[rn]?|rechte[rn]?) Handschuh\b|\b(?:other|second|paired|left|right) glove\b|\b(?:l[’']autre gant|(?:second|deuxi[èe]me) gant|gant (?:avant (?:gauche|droit)|gauche|droit|arri[èe]re|t[ée]moin|(?:(?:naturel|port[ée]) )?(?:de|[àa]) (?:gauche|droite)|pos[ée]|suspendu|oppos[ée]))(?!\p{L})/iu,
  /(?<!\p{L})(?:(?:otro|segundo) guante|guante (?:izquierdo|derecho|opuesto)|(?:altro|secondo) guanto|guanto (?:sinistro|destro|opposto)|(?:outra|segunda) luva|luva (?:esquerda|direita|oposta)|(?:andere |tweede |linker ?|rechter ?)handschoen|(?:drug[aiąę]|lew[aąę]|praw[aąę]) rękawic\p{L}*)(?!\p{L})/iu,
  /(?<!\p{L})(?:(?:інш|друг|лів|прав|парн)(?:а|у|ої|ою|ій) (?:чорн\p{L}* )?рукавич\p{L}*|рукавич\p{L}* (?:зліва|справа)|(?:друг|втор|лев|прав|парн)(?:ая|ую|ой) (?:ч[её]рн\p{L}* )?перчат\p{L}*|перчат\p{L}* (?:слева|справа))(?!\p{L})/iu,
];
const untreatedGloveAppearances = [
  /原色|自然(?:外观|色泽|材质|呈现|陈列)|无(?:热效|着色|填色)|未(?:着色|填色)|不(?:加|做|显示)(?:热效|着色|填色)|元の(?:色|外観)|自然な(?:色|外観|質感)|(?:発熱|加熱|熱)(?:効果)?(?:が|は)?なし|(?:色|熱効果)を加えない|(?:원래|자연스러운|본래) (?:색|외관|질감)|열\s*효과\s*(?:없이|없)|가열하지 않/iu,
  /\b(?:untreated|uncolored|unheated|(?:natural|original) (?:appearance|colou?r|material)|(?:without|no) (?:heat effect|overlay|tint|fill or glow)|no heat\s*$|sans (?:effet(?: thermique)?|coloration|teinte|remplissage|surimpression|halo|lavis)|aucun effet|au naturel|(?:reste|laiss[ée]) (?:naturel|noir (?:naturel|mat))|(?:conserve|garde) son aspect naturel|port[ée] naturellement|non color[ée])(?!\p{L})|\b(?:Originalton|Naturfarbe|unverfärbt|ohne (?:Wärmeeffekt|Wärmefärbung|Tönung))\b/iu,
  /(?<!\p{L})(?:(?:color|colore|cor) (?:originale?|natural[e]?)|(?:sin|senza|sem) (?:efecto|effetto|efeito) (?:t[ée]rmic[oa]|termico|de calor)|(?:oorspronkelijke|natuurlijke) kleur|zonder warmte[ -]?effect|onverwarmd|(?:oryginaln[ayąe]|naturaln[ayąe]) (?:kolor|barw\p{L}*|wygląd)|bez (?:efektu (?:cieplnego|termicznego)|podgrzewania))(?!\p{L})/iu,
  /(?<!\p{L})(?:(?:природн|оригінальн|початков|вихідн)\p{L}* (?:чорн\p{L}* )?(?:колір|вигляд)|(?:исходн|естественн|оригинальн)\p{L}* (?:ч[её]рн\p{L}* )?(?:цвет|вид)|без (?:теплов\p{L}* (?:ефект\p{L}*|эффект\p{L}*)|підігріву|нагріву|подогрева|нагрева)|(?:ненагріт|ненагрет)\p{L}+)(?!\p{L})/iu,
];
const hiddenGloveDirections = [
  /画外|不入镜|不出镜|不(?:予|要)?显示|(?:画面|フレーム|構図)(?:の)?外|(?:画面|フレーム)に(?:入れない|映さない)|화면\s*(?:밖|에\s*보이지\s*않)|프레임\s*밖/iu,
  /\b(?:off[- ](?:frame|screen)|out(?:side)? of (?:the )?frame|hors (?:du )?cadre|außerhalb (?:des (?:Bildes|Bildausschnitts|Rahmens)|der Aufnahme)|nicht im Bild)\b/iu,
  /(?<!\p{L})(?:fuera (?:de(?:l)? (?:cuadro|encuadre|plano)|de la imagen)|fuori (?:dall[’']inquadratura|dal quadro|campo)|fora (?:do (?:enquadramento|quadro)|da imagem)|buiten (?:beeld|het kader)|poza (?:kadrem|obrazem))(?!\p{L})/iu,
  /(?<!\p{L})(?:поза кадром|за кадром|поза межами кадру|за межами кадру|за пределами кадра|вне кадра|не (?:в кадрі|в кадре|потрапляє в кадр|попадает в кадр))(?!\p{L})/iu,
];
const forearm = /前臂|前腕|팔뚝|전완|(?<!\p{L})(?:avant-bras|forearm|Unterarm|antebrazo|avambraccio|antebraço|onderarm|przedrami\p{L}*|передплічч\p{L}*|предплечь\p{L}*)(?!\p{L})/iu;
const forearmCrop = /前臂(?:在|留在)?(?:画外|不入镜)|\b(?:avant-bras (?:reste |est )?hors (?:du )?(?:cadre|champ)|forearm (?:remains |is )?(?:off[- ]frame|out of (?:the )?frame))\b/giu;

function hasUntreatedGloveComparison(brief, prompt) {
  const splitClauses = (value) => text(value).split(/[\n。！？.!?；;]/u);
  const promptClauses = splitClauses(visualPromptContent(prompt.replace(QUOTED_COPY, '""')).replace(/""/gu, ""));
  const counterpart = (clause) => untreatedGloveCounterparts.some((pattern) => pattern.test(clause));
  return promptClauses.some((clause) => counterpart(clause) && untreatedGloveAppearances.some((pattern) => pattern.test(clause)))
    && ![...splitClauses(brief.action), ...splitClauses(brief.framing), ...promptClauses].some((clause) => {
      if (!counterpart(clause)) return false;
      return clause.replace(forearmCrop, "").split(/[,，、]/u)
        .some((part) => (!forearm.test(part) || counterpart(part)) && hiddenGloveDirections.some((pattern) => pattern.test(part)));
    });
}

function reviewCaptionedFunctionalRenders(items, { slots, editable, signatureIndex, primaryId, confirmedFacts, nominalIds, conflicts,
  fusionInformation = [], targetLanguage, fusionScreenDemo, independentRenderFocus, userSupplement, add }) {
  const isAutomatic = (item) => editable(item) && slots.includes(item.marketingAssignment?.sourceIndex);
  const evidence = new Map(confirmedFacts.filter(({ kind, id }) => ["function", "usage"].includes(kind)
    && !nominalIds.includes(id)).map((fact) => [fact.id, fact]));
  const independentEvidence = new Map(confirmedFacts.filter(isIndependentRenderEvidence).map((fact) => [fact.id, fact]));
  const confirmedGlovePair = confirmedFacts.some(isReferenceGlovePair);
  const entries = items.flatMap((item) => {
    const { creativeBrief: brief = {}, factIds = [], sourceIndex } = item.marketingAssignment || {};
    const copy = renderCopyOf(item);
    const compatible = sourceIndex > 1 && item.textPolicy !== "none" && brief.visual_form === "functional-render";
    const explicitRole = functionalRoleOf(item);
    const layout = text(brief.typography) || (!isAutomatic(item) && text(brief.framing));
    const inferredRole = !isAutomatic(item) && compatible && layout && copy.length
      ? copy.length > 1 && factIds.includes(primaryId) ? "fusion" : "independent"
      : "";
    const role = explicitRole || inferredRole;
    if (!role && !compatible) return [];
    const allowedEvidence = role === "independent" ? independentEvidence : evidence;
    const focus = brief.focus_fact_id || (!isAutomatic(item) && (role === "fusion" ? primaryId : factIds.find((id) => allowedEvidence.has(id))));
    const effect = text(brief.effect_visual);
    const facts = confirmedFacts.filter(({ id }) => factIds.includes(id));
    const knownMeasurements = new Set(facts.flatMap(({ text: claim }) => renderMeasurements(claim)));
    const unconfirmed = copy.flatMap(renderMeasurements).filter((value) => !knownMeasurements.has(value));
    const stagingCopy = copy.some((line) => renderStagingCopy.test(line));
    const automaticHeatingFusion = role === "fusion" && isAutomatic(item) && fusionInformation.length > 0;
    const authored = authoredPromptOf(item);
    const visual = authored.replace(QUOTED_COPY, "");
    const missingGloveComparison = automaticHeatingFusion && confirmedGlovePair && !hasUntreatedGloveComparison(brief, authored);
    const offThemePhone = automaticHeatingFusion && confirmedGlovePair && fusionScreenDemo === false
      && [brief.action, brief.framing, visual].some(showsPhoneInAction);
    const unsupportedScreenContact = role === "independent" && isAutomatic(item)
      && [brief.action, visual].some(showsScreenContact) && !facts.some(isReferenceScreenContact);
    const interruptedHeat = automaticHeatingFusion && confirmedGlovePair
      && /(?:s[’']arr[êe]te|en arr[êe]tant|arr[êe]t)[^.;。\n]{0,70}\s[àa] la base des doigts\b|(?:stops?|ends?|cut off)[^.;。\n]{0,42}\bat (?:the )?base of (?:the )?fingers\b|(?:止于|截至|停在)[^。；\n]{0,14}指根|\bcinq doigts\b[^.;。\n]{0,32}\bhors (?:du foyer color[ée]|de la zone color[ée]e)(?!\p{L})|\b(?:all )?five fingers\b[^.;。\n]{0,24}\boutside the (?:heated|tinted) area\b|五指[^，。；\n]{0,12}(?:留在|位于)[^，。；\n]{0,6}(?:着色|热效)区外/iu.test(visual);
    const missingCopy = automaticHeatingFusion
      ? missingHeatingFusionCopy(factIds, copy, fusionInformation, targetLanguage) : [];
    if (role && compatible && isAutomatic(item) && !text(userSupplement)) {
      if (!text(brief.scene) || /纯白|无背景|\bpure white\b|\bblank white\b|\bfond blanc pur\b/iu.test(text(brief.scene))) {
        add("functional-render-background", item,
          "按商品和本图用途重做背景。让 scene 与 prompt 一致，写明可辨认的环境或材质、承托、光线与留白。纯白识别棚只留给相应图型。",
          { functionalRole: role, confidence: "high" });
      }
      if (/项目符号|编号清单|规格表|参数卡堆叠|\b(?:bulleted|numbered) list\b|\b(?:four|five|six|[4-9]) short lines\b|\bliste à puces\b/iu.test(layout)
        && !/避免|禁止|不要|不用|无项目符号|\b(?:avoid|omit|without|no|sans)\b/iu.test(layout)) {
        add("functional-render-copy-layout", item,
          "保留原有有效文案、数值和适用口径。将等权小字清单改为主标题、贴合画面证据的短辅文或有独立留白的重点数字，写明字号、字重与位置，并同步更新 typography 和 prompt。",
          { functionalRole: role, confidence: "high" });
      }
    }
    if (role && unconfirmed.length) add("functional-render-unconfirmed-copy", item,
      "逐字核对画布中的数值、单位和适用条件。移除没有本图商品事实支持的数值，保留有据的功能效果与排版。",
      { functionalRole: role, confidence: "high" });
    if (role && stagingCopy) add("functional-render-staging-copy", item,
      "将镜头取景和道具是否入镜留在画面指令中。引号只写给买家的功能标题和有来源的商品说明，保留原功能、可见效果和排版。",
      { functionalRole: role, confidence: "high" });
    if (offThemePhone) add("functional-render-off-theme-phone", item,
      "保留裸指接触屏幕的买家文案及事实引用。当前购买主题无需操作手机，画面移除手机和触屏动作。替原色对照手套选择服务本套主题的姿态、承托或视面。",
      { functionalRole: role, confidence: "high" });
    if (unsupportedScreenContact) add("functional-render-screen-evidence", item,
      "露指开口和持机照片不能证明裸指接触屏幕。只展示本图已确认的结构或握持，移除未获证实的接触动作及文案。",
      { functionalRole: role, confidence: "high" });
    if (interruptedHeat) add("functional-render-heat-boundary", item,
      "热效应从手背连续覆盖五根闭合手指至每根指尖，包括拇指。只在织物外缘和腕口边界停止，删除在指根或关节截断热效的指令。",
      { functionalRole: role, confidence: "high" });
    const countable = compatible && ["minimal", "structured"].includes(brief.text_density) && effect.length >= 12
      && visibleInPrompt(effect, authoredPromptOf(item)) && visibleInPrompt(effect, item.prompt)
      && allowedEvidence.has(focus) && factIds.includes(focus) && (role !== "fusion" || focus === primaryId)
      && !conflicts.has(item) && !unconfirmed.length && !stagingCopy && !missingGloveComparison && !missingCopy.length
      && !interruptedHeat && !unsupportedScreenContact
      && copy.length > 0 && layout.length >= 12;
    return [{ item, role, focus, effect, layout, countable, missingGloveComparison, missingCopy, interruptedHeat, automatic: isAutomatic(item) }];
  });
  const accepted = [];
  const replacements = [];
  const missing = [];
  for (const [role, count] of FUNCTIONAL_RENDER_COUNTS) {
    const qualifying = entries.filter((entry) => entry.role === role && entry.countable)
      .sort((left, right) => Number(left.automatic) - Number(right.automatic));
    const before = accepted.length;
    for (const entry of qualifying) {
      const duplicate = role === "independent" && accepted.some((other) => other.role === role && entry.focus === other.focus
        && (sameEffectDescription(entry.effect, other.effect)
          || similarity(entry.item.marketingAssignment.creativeBrief.action, other.item.marketingAssignment.creativeBrief.action) >= 0.85));
      if (!duplicate && accepted.length - before < count) accepted.push(entry);
    }
    for (let index = accepted.length - before; index < count; index += 1) missing.push(role);
  }
  const used = new Set(accepted.map(({ item }) => item));
  const usedFocuses = new Set(accepted.map(({ focus }) => focus));
  const independentFacts = [...independentEvidence.keys()].sort((left, right) =>
    Number(!independentRenderFocus.includes(left)) - Number(!independentRenderFocus.includes(right))
    || Number(usedFocuses.has(left)) - Number(usedFocuses.has(right)));
  const free = items.filter((item) => isAutomatic(item) && !used.has(item));
  const label = (role) => role === "fusion" ? "融合功能渲染" : "独立功能渲染";
  const unplaced = new Map();
  for (const role of missing) {
    const incompleteFusion = role === "fusion"
      ? entries.find(({ item, missingGloveComparison, missingCopy, interruptedHeat }) => (missingGloveComparison || missingCopy.length || interruptedHeat) && free.includes(item))
      : undefined;
    const fusionNotes = [
      incompleteFusion?.missingGloveComparison ? "同一画面要看到相配的两只实物手套：一只用手背织物上的半透明填色说明五指与手背热区，另一只保持真实颜色与材质、无热效。替换单只或把另一只排在画外的构图。" : "",
      incompleteFusion?.missingCopy.length ? "保留已通过的构图、效果和排版。补齐本图 fact_ids 和目标语言画布引文：" + incompleteFusion.missingCopy.map(({ label, referenceIndexes }) =>
        list(referenceIndexes).length ? label + "（参考图 " + referenceIndexes.join("、") + "）" : label).join("；") + "。标称、适用条件和未注明的口径随文保留。" : "",
    ].filter(Boolean).join(" ");
    const followups = free.filter((item) => item.marketingAssignment.sourceIndex !== signatureIndex);
    const unassigned = followups.filter((item) => !functionalRoleOf(item));
    const candidate = evidence.size && (role !== "fusion" || evidence.has(primaryId))
      ? incompleteFusion?.item || followups.find((item) => functionalRoleOf(item) === role)
        || free.find((item) => functionalRoleOf(item) === role)
        || unassigned.find((item) => item.marketingAssignment.creativeBrief?.visual_form === "functional-render")
        || unassigned[0] || free.find((item) => !functionalRoleOf(item)) || free[0]
      : undefined;
    const reason = !evidence.size || role === "fusion" && !evidence.has(primaryId)
      ? "商品资料缺少可展示该角色的功能证据。"
      : fusionNotes ? fusionNotes
        : !candidate ? "可配文的自动图位不足，首图及指定图位优先保留。"
        : "补齐有依据的可见效果、独立构图、目标语言引文和逐图排版。证据不足以支持不同可见结果时，保留有据画面。";
    if (candidate) {
      add("functional-render-missing", candidate, "缺少一张" + label(role) + "。" + reason, {
        functionalRole: role, allowedFocusFactIds: role === "fusion" ? [primaryId] : independentFacts, confidence: "high",
        ...(incompleteFusion?.missingCopy.length ? { factIds: [...new Set(incompleteFusion.missingCopy.map(({ id }) => id))], missingFusionInformation: incompleteFusion.missingCopy } : {}),
      });
      replacements.push(candidate);
      free.splice(free.indexOf(candidate), 1);
    } else {
      unplaced.set(role, { count: (unplaced.get(role)?.count || 0) + 1, reason });
    }
  }
  for (const [role, { count, reason }] of unplaced) add("functional-render-missing", null,
    "缺少 " + count + " 张" + label(role) + "。" + reason, { functionalRole: role, confidence: "high" });
  const independent = accepted.filter(({ role }) => role === "independent");
  const unusedFocuses = independentRenderFocus.filter((id) => !independent.some(({ focus }) => focus === id));
  const matchedFocuses = new Set();
  for (const entry of independent) {
    if (independentRenderFocus.includes(entry.focus) && !matchedFocuses.has(entry.focus)) {
      matchedFocuses.add(entry.focus);
      continue;
    }
    if (!unusedFocuses.length || !entry.automatic) continue;
    const assigned = unusedFocuses.shift();
    add("functional-render-focus-assignment", entry.item,
      "本方案已分配不同的独立功能证据。按指定事实重做可见动作、结构或结果和买家文案，同步替换题外证据与附件，沿用本图的构图及字体方向。",
      { functionalRole: "independent", allowedFocusFactIds: [assigned], confidence: "high" });
  }
  for (const entry of entries) {
    if (used.has(entry.item) || replacements.includes(entry.item)) continue;
    add("functional-render-conflict", entry.item, entry.automatic
      ? "本图不属于已计入的三张功能图。改为服务本套购买理由的有据画面，并清除功能图分工字段。"
      : "指定画面与三张功能图的分工冲突，保留指定画面和限制。",
    { functionalRole: "", confidence: "high" });
  }
  for (const [index, current] of accepted.entries()) {
    if (!current.automatic) continue;
    const previous = accepted.slice(0, index);
    const similar = previous.find((other) => current.layout && other.layout
      && similarity(current.layout, other.layout) >= 0.85);
    if (similar) add("functional-render-repeated-layout", current.item,
      "三张功能图需要可辨的版式。改变本图文字区域、字体处理和信息层级，保留功能事实及可见效果。",
      { functionalRole: current.role, similarItemId: similar.item.itemId, confidence: "high" });
    const brief = current.item.marketingAssignment.creativeBrief;
    const action = getCreationSceneActionGroup({ action: brief.action });
    const sameAction = action && [...previous, ...accepted.slice(index + 1).filter((entry) => !entry.automatic)].find(({ item }) => {
      const other = item.marketingAssignment.creativeBrief.action;
      return action === getCreationSceneActionGroup({ action: other }) || similarity(brief.action, other) >= 0.85;
    });
    if (sameAction) add("functional-render-repeated-action", current.item,
      `与第 ${sameAction.item.marketingAssignment.sourceIndex} 张使用相同的主体动作。保留本图分工和功能依据，改用有据的另一操作、主体状态或承托关系，并把动作写入最终提示词。`,
      { functionalRole: current.role, similarItemId: sameAction.item.itemId, confidence: "high" });
  }
  return { requested: 3, accepted: accepted.map(({ item, role, focus }) => ({ itemId: item.itemId, sourceIndex: item.marketingAssignment.sourceIndex, role, focusFactId: focus })), missing };
}

export function auditCreationMarketingQuality(plan = {}, { lockedItems = [], selectedRoles = [], batchReview, variationSeed, storyboardStart, userSupplement, batchSize, functionalRenderSlots, independentRenderFocus = [], fusionScreenDemo = creationFusionScreenContext(storyboardStart, userSupplement) } = {}) {
  const items = list(plan.items).filter((item) => item.itemKind === "carousel" && !item.evidenceBlocked);
  const functionalRenders = Array.isArray(functionalRenderSlots);
  const requirements = creationMarketingStoryboardRequirements(buildCreationMarketingQualityRequirements(plan, { functionalRenders }),
    plan.productInsights?.storyboardOpenings, storyboardStart, { batchSize, userSupplement, selectedRoles, functionalRenders });
  const strategy = plan.marketingPlan?.suiteStrategy;
  const lockedIds = new Set(lockedItems.map((item) => item.item_id));
  const editable = (item) => !lockedIds.has(item.itemId) && !list(item.constraints).some((rule) => rule.level === "blocking");
  const issues = [];
  const add = (code, item, message, extra = {}) => {
    const issue = { code, itemId: item?.itemId || "", sourceIndex: item?.marketingAssignment?.sourceIndex || 0, message, ...extra };
    const index = issues.findIndex((entry) => entry.code === code && entry.itemId === issue.itemId
      && entry.functionalRole === issue.functionalRole);
    if (index < 0) issues.push(issue);
    else if (extra.confidence === "high") issues[index] = issue;
  };
  const briefOf = (item) => item.marketingAssignment?.creativeBrief || {};
  const exposedFingerOperations = list(plan.productInsights?.confirmedFacts).filter(({ text: evidence, source }) => source === "reference"
    && /(?:露出|裸露|外露)[^。；;]{0,18}(?:指尖|拇指|食指)|(?:指尖|拇指|食指)(?:露出|裸露)|(?:指尖|拇指|食指)[^。；;]{0,18}(?:可露出|外露)|\bfinger can reveal design\b|\b(?:bare|exposed) (?:thumb|index finger|fingertips?)\b/iu.test(evidence)
    && /手机|屏幕|\b(?:phone|smartphone|screen|téléphone|écran)\b/iu.test(evidence));
  const referenceAppearances = list(plan.productInsights?.confirmedFacts).filter(({ kind, source }) => kind === "appearance" && source === "reference");
  const backControls = list(plan.productInsights?.confirmedFacts).filter(({ kind, source, text: evidence }) =>
    source === "reference" && ["appearance", "package"].includes(kind)
    && (/(?:手背|腕背|back of (?:the )?(?:hand|wrist)|dos (?:de la main|du poignet))[^。.;；]{0,30}(?:控制器|控制模块|controller|contrôleur)|(?:控制器|控制模块)(?:位于|装在|安装于)(?:手背|腕背)/iu.test(evidence)
      || /(?:手背朝上|腕背)[^。.;；]{0,34}(?:显示屏|屏显|屏幕)/u.test(evidence) && describesPairedControlHardware(evidence)));
  const controlDisplays = referenceAppearances.filter(({ text: evidence }) => /控制器|控制模块|\b(?:controller|contrôleur)\b/iu.test(evidence)
    && /屏幕|数字屏|屏显|读数|\b(?:display|screen|readout|écran)\b/iu.test(evidence));
  const reviewStoryboardOperations = Boolean(storyboardStart?.sourceIndex && !text(userSupplement));
  const heatSurfaceConflicts = new Set();
  const storyboardOperations = reviewStoryboardOperations ? new Map(items.filter((item) => item.marketingAssignment?.sourceIndex >= storyboardStart.sourceIndex)
    .map((item) => [item, describeDirectOperation(item)])) : new Map();
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]; const brief = briefOf(item);
    const promptKey = visualPromptKey(item.prompt);
    const authoredKey = visualPromptKey(authoredPromptOf(item));
    const exposedFingerFacts = exposedFingerOperations.filter(({ id }) => list(item.marketingAssignment?.factIds).includes(id));
    const authored = authoredPromptOf(item);
    const storyboardContact = reviewStoryboardOperations && storyboardStart.sourceIndex === item.marketingAssignment?.sourceIndex
      && !selectedRoles[storyboardStart.sourceIndex - 1] && showsScreenContact(storyboardStart.buyingReason)
      && /五指包覆|全指覆盖|(?:cinq|tous les) doigts[^.;\n]{0,16}(?:couverts|gant[ée]s)|couvre tous les doigts|\b(?:all (?:five )?fingers covered|fully covered fingers)\b/iu.test(authored)
      && storyboardOperations.get(item) !== "screen-contact";
    if (editable(item) && exposedFingerFacts.length
      && (storyboardContact || positiveCopyClauses(authored).some(coveredFingersOperateScreen))) {
      add("product-state-conflict", item, "附带来源只显示裸露指尖接触屏幕。本图若用该证据，按来源呈现露出的指尖和仍相连的盖片，保留可见的实际接触，不承诺屏幕响应。看不清盖片或无法核对同款时，采用主参考可见状态及其它有据动作。", {
        factIds: exposedFingerFacts.map(({ id }) => id), confidence: "high",
      });
      if (storyboardContact) storyboardOperations.set(item, "screen-contact");
    }
    const assignedFacts = list(item.marketingAssignment?.factIds);
    const backControlFacts = backControls.filter(({ id, referenceIndexes }) => assignedFacts.includes(id)
      || list(referenceIndexes).some((index) => list(item.referenceSelection?.referenceIndexes).includes(index))
      || controlDisplays.some((fact) => assignedFacts.includes(fact.id)
        && list(fact.referenceIndexes).some((reference) => list(referenceIndexes).includes(reference))));
    if (storyboardStart?.sourceIndex && editable(item) && !selectedRoles[item.marketingAssignment?.sourceIndex - 1]
      && backControlFacts.length && palmOnlyShowsController(authored)) {
      add("product-state-conflict", item, "原资料的控制器安装在手背。单件掌面主视角只显示可见掌面及腕口边缘，隐藏手背屏幕。需要核对屏幕时，另用手背视面或让另一件实物转向镜头。", {
        factIds: backControlFacts.map(({ id }) => id), confidence: "high",
      });
    }
    const hasBackCoverageSource = list(plan.productInsights?.confirmedFacts).some((fact) => assignedFacts.includes(fact.id)
      && isCreationDorsalHeatingFact(fact));
    const sourceIndex = item.marketingAssignment?.sourceIndex;
    const captionedRender = functionalRenders && Boolean(brief.functional_role);
    if ((captionedRender && hasBackCoverageSource && [brief.effect_visual, authored].some(hasCreationHeatSurfaceFill)
      || reviewStoryboardOperations && sourceIndex >= storyboardStart.sourceIndex
        && editable(item) && !selectedRoles[sourceIndex - 1] && isHeatCoverageDecision(storyboardStart.buyingReason)
        && (sourceIndex === storyboardStart.sourceIndex && [brief.effect_visual, authored].some(fullAreaEffect)
          || hasBackCoverageSource && [brief.effect_visual, authored].some(hasCreationHeatSurfaceFill)))
      && isPalmOnlyView(positiveCopyClauses(authored).join(". "))) {
      heatSurfaceConflicts.add(item);
      add("product-state-conflict", item, "标称热区位于五指和手背。让手背朝镜头，把有边界的半透明范围示意放到该视面。若保留掌面纹理，将它放入后续图或独立视面，不把手背热区移到掌心。", {
        factIds: assignedFacts, confidence: "high",
      });
    }
    if ((brief.visual_form === "functional-render" || (item.role === "atmosphere" || brief.visual_form === "commercial-cg") && text(brief.effect_visual)) && !list(plan.productInsights?.confirmedFacts).some((fact) => assignedFacts.includes(fact.id)
      && (fact.kind === "function" || captionedRender && brief.functional_role === "independent" && isIndependentRenderEvidence(fact)))) {
      add("unsupported-functional-render", item, "本图没有已确认的功能依据，不能添加功能光效或编造性能；请改为有来源的外观或用途任务。");
    }
    if (!lockedIds.has(item.itemId) && plan.promptPlanningMode === "ai-batch"
      && (!CREATION_MARKETING_VISUAL_FORMS.includes(brief.visual_form) || !CREATION_MARKETING_TEXT_DENSITIES.includes(brief.text_density) || !text(brief.new_information))) {
      add("brief-incomplete", item, "请明确本图视觉形式、文字密度和相对整套新增的信息。");
    }
    for (const previous of items.slice(0, index)) {
      const old = briefOf(previous);
      const repeatedPrompt = Boolean(promptKey && promptKey === visualPromptKey(previous.prompt)
        || authoredKey && authoredKey === visualPromptKey(authoredPromptOf(previous)) || nearScenePrompts(item, previous));
      const sameGoal = similarity(item.marketingAssignment?.goal, previous.marketingAssignment?.goal) >= 0.85;
      const sameActionEvidence = similarity(brief.action, old.action) >= 0.75 && similarity(brief.evidence_focus, old.evidence_focus) >= 0.75
        && (brief.visual_form === old.visual_form || similarity(brief.framing, old.framing) >= 0.75);
      const sameInformation = similarity(brief.new_information, old.new_information) >= 0.85
        && similarity(brief.evidence_focus, old.evidence_focus) >= 0.6;
      const actionGroup = getCreationSceneActionGroup(brief);
      const action = getCreationSceneActionGroup({ action: brief.action });
      const sameFraming = framingMatches(brief.framing, old.framing);
      const bothUseScenes = isCreationUseSceneTask(item) && isCreationUseSceneTask(previous);
      const repeatedUse = bothUseScenes
        && (actionGroup && actionGroup === getCreationSceneActionGroup(old)
          || action && action === getCreationSceneActionGroup({ action: old.action }));
      const operation = storyboardOperations.get(item);
      const repeatedOperation = operation && operation === storyboardOperations.get(previous)
        && !selectedRoles[item.marketingAssignment?.sourceIndex - 1]
        && list(item.marketingAssignment?.factIds).some((id) => list(previous.marketingAssignment?.factIds).includes(id));
      const renderForms = ["functional-render", "commercial-cg"];
      const repeatedRender = renderForms.includes(brief.visual_form) && renderForms.includes(old.visual_form) && sameFraming
        && similarity(brief.action, old.action) >= 0.85 && similarity(brief.effect_visual, old.effect_visual) >= 0.8;
      if (repeatedPrompt || !bothUseScenes && (sameGoal || sameActionEvidence || sameInformation) || repeatedUse || repeatedOperation || repeatedRender) {
        const target = editable(item) ? item : editable(previous) ? previous : item;
        const similar = target === item ? previous : item;
        add("duplicate-task", target, repeatedPrompt
          ? `与第 ${similar.marketingAssignment?.sourceIndex || index + 1} 张的实际画面提示词相同或高度近似，仍在描绘同一操作；改序号、修饰词或画布文案不能形成新画面。请在提示词阶段重写具体场景、动作或镜头，不能只改分工摘要。`
          : repeatedUse || repeatedOperation ? `与第 ${similar.marketingAssignment?.sourceIndex || index + 1} 张重复同一核心操作；保留已经展示的那张，改用另一个有据的动作、状态或部件关系补充购买证据。`
          : `与第 ${similar.marketingAssignment?.sourceIndex || index + 1} 张的购买问题、动作或证据表达重复；改变背景或用途措辞不能算新增任务。`, {
          similarItemId: similar.itemId, confidence: repeatedPrompt || repeatedUse || repeatedOperation || repeatedRender ? "high" : "advisory",
          ...(functionalRenders && functionalRoleOf(target) && (repeatedPrompt || repeatedOperation || repeatedRender)
            ? { functionalRole: functionalRoleOf(target) } : {}),
          ...(repeatedUse || repeatedOperation ? { comparison: { action: briefOf(similar).action, framing: briefOf(similar).framing } } : {}),
          ...(repeatedPrompt ? { basis: "prompt" } : {}),
        });
        if (repeatedPrompt || repeatedUse || repeatedOperation || repeatedRender) break;
      }
    }
  }
  const visualGroups = [];
  const functionFactIds = new Set(requirements.functionalFacts.map((fact) => fact.id));
  for (const item of items) {
    const group = visualGroups.find((entries) => entries.every((entry) => similarVisualTask(item, entry, functionFactIds)));
    if (group) group.push(item); else visualGroups.push([item]);
  }
  for (const group of visualGroups) {
    if (group.length <= MAX_SIMILAR_IMAGES) continue;
    // 锁定项和平台必需项优先占位，超出的自动项必须换成不同画面任务。
    const ordered = [...group.filter((item) => !editable(item)), ...group.filter(editable)];
    const retained = ordered.slice(0, MAX_SIMILAR_IMAGES);
    for (const item of ordered.slice(MAX_SIMILAR_IMAGES)) {
      add("duplicate-task", item, "相同商品静物姿态、同功能同姿态渲染或近似尺寸版式最多保留两张备选；首图、功能图与商业 CG 共用近似画面预算。本图须改为不同的证据展示，场景创意不适用此配额，不能只换标题或文案。", {
        similarItemId: retained[0].itemId, confidence: "high", maxSimilarImages: MAX_SIMILAR_IMAGES,
      });
    }
  }
  if (items.length >= 5 && !selectedRoles.length) {
    const scenes = items.filter(isCreationUseSceneTask);
    if (scenes.length >= 5) {
      const groups = new Map();
      for (const item of scenes) {
        const camera = framingSignature(briefOf(item).framing);
        if (camera.distance < 0 || camera.layout >= 0) continue;
        const group = groups.get(camera.distance) || [];
        group.push(item);
        groups.set(camera.distance, group);
      }
      const budget = Math.ceil(scenes.length / 2);
      for (const group of groups.values()) {
        const ordered = [...group.filter((item) => !editable(item)), ...group.filter(editable)];
        for (const item of ordered.slice(budget).filter(editable)) {
          add("layout-repetition", item, "不同使用动作仍过度集中于相同景别；请按本图任务改变主体占比、人物与环境关系或拍摄距离，并写进实际提示词。保留真实用途与商品结构，不靠换道具、背景或文案制造差异。", { similarItemId: ordered[0].itemId });
        }
      }
    }
    const layouts = [];
    for (const item of items) {
      const brief = briefOf(item);
      if (!brief.visual_form || !brief.framing || isCreationUseSceneTask(item)) continue;
      const group = layouts.find((entries) => {
        const first = briefOf(entries[0]);
        return brief.visual_form === first.visual_form && brief.text_density === first.text_density && similarity(brief.framing, first.framing) >= 0.65;
      });
      if (group) group.push(item); else layouts.push([item]);
    }
    for (const group of layouts) {
      const budget = MAX_SIMILAR_IMAGES;
      if (group.length <= budget) continue;
      for (const item of group.filter(editable).slice(-(group.length - budget))) add("layout-repetition", item, "整套过多图片使用相同构图和文字密度；请按任务换成真实使用、局部证据或简洁产品表现，不能只换颜色。");
    }
  }
  const replacement = () => {
    const candidates = items.filter((item) => editable(item) && item.textPolicy !== "none" && item.logoPolicy !== "forbid-overlay");
    const allowed = candidates.filter((item) => !selectedRoles[item.marketingAssignment?.sourceIndex - 1]
      || ["hero", "effect-comparison"].includes(item.role));
    return allowed.find((item) => item.role === "effect-comparison")
      || allowed.find((item) => issues.some((issue) => issue.itemId === item.itemId)) || allowed.at(-1);
  };
  if (plan.marketingPlan?.strategyIssue) add("strategy-invalid", null, plan.marketingPlan.strategyIssue);
  else if (plan.promptPlanningMode === "ai-batch" && !strategy) add("strategy-missing", null, "请补齐整套主购买理由、主要事实和功能的可见表现，保留已通过的图片任务。");
  const primary = requirements.primaryFunctionFactIds;
  const batchCovered = list(requirements.batchCoveredFunctionFactIds);
  const requiredFunctionIds = functionalRenders ? primary.slice(0, 1) : primary.filter((id) => !batchCovered.includes(id));
  const declaredBySource = /标称|(?:厂家|厂商|资料|文字)(?:声称|称|标示|标明|说明|宣称|标注)|\b(?:manufacturer[ -]stated|(?:mentions?|source|information(?:s)?|documentation|donn[ée]es) (?:du )?fabricant|claimed|selon (?:le fabricant|la fiche|les informations du fabricant)|(?:indiqu[ée]e?|annonc[ée]e?) par le fabricant)\b/iu;
  const declaredInFact = ({ source, text: claim, referenceIndexes }) => declaredBySource.test(claim)
    || source === "reference" && (list(referenceIndexes).length > 0 || /(?:参考)?图\s*\d+\s*(?:声称|宣称|标注|标示)/u.test(claim));
  const regulatingChipClaim = /(?:温控|恒温|温度调节)芯片|\b(?:thermostat(?:ic)? chip|temperature[ -](?:regulation|control) chip|puce (?:thermostatique|de (?:r[ée]gulation(?: thermique)?|thermor[ée]gulation)))\b/iu;
  const chipLocation = /芯片[^。；]{0,14}(?:位于|装在|安装在|埋在)|\b(?:puce|chip)\b[^.;]{0,45}\b(?:au poignet|dans le bo[îi]tier|at the wrist|in the (?:controller|module))\b/iu;
  const nominalStabilityIds = functionalRenders || storyboardStart?.sourceIndex && !text(userSupplement)
    ? list(plan.productInsights?.confirmedFacts).filter((fact) =>
      fact.kind === "function" && stabilityClaim.test(fact.text) && declaredInFact(fact)).map(({ id }) => id)
    : [];
  const nominalProofs = list(strategy?.functionalProofs).filter((proof) => proof.factIds.some((id) => nominalStabilityIds.includes(id)));
  if (nominalProofs.length) {
    add("strategy-proof-unsupported", null, "资料标称的温度稳定性可作为说明文案。单帧实体读数只证明当前显示，移除对应的功能证明条目，保留已确认功能的可见证据。",
      { factIds: nominalStabilityIds });
  }
  const thinCoverageOutlines = new Set();
  const showsPrimaryFunction = (item, id) => {
    const brief = briefOf(item);
    if (nominalStabilityIds.includes(id) || thinCoverageOutlines.has(item) || heatSurfaceConflicts.has(item)
      || !list(item.marketingAssignment?.factIds).includes(id) || text(brief.effect_visual).length < 12) return false;
    const sourceIndex = item.marketingAssignment.sourceIndex;
    const storyboardItem = storyboardStart?.sourceIndex && sourceIndex >= storyboardStart.sourceIndex;
    const automaticStoryboardItem = storyboardItem && editable(item) && !selectedRoles[sourceIndex - 1];
    const fullDorsalFill = automaticStoryboardItem && reviewStoryboardOperations && isHeatCoverageDecision(storyboardStart.buyingReason)
      && list(plan.productInsights?.confirmedFacts).some((fact) => fact.id === id && isCreationDorsalHeatingFact(fact))
      && showsFullHeatSurfaceFill(brief.effect_visual)
      && text(item.prompt).includes(brief.effect_visual);
    const matchesStrategyProof = () => text(brief.action) && strategy?.functionalProofs.some((proof) => proof.factIds.includes(id)
      && (visibleInPrompt(proof.visualEvidence, brief.effect_visual)
        || fullDorsalFill && showsFullHeatSurfaceFill(proof.visualEvidence)));
    const render = (["hero", "effect-comparison"].includes(item.role) && brief.visual_form === "functional-render"
      && (item.textPolicy !== "none" || sourceIndex === 1 && item.imageType === "generic-hero"
        || automaticStoryboardItem && item.imageType === "comparison-proof" && matchesStrategyProof()))
      || (item.imageType === "ownership-atmosphere" && brief.visual_form === "commercial-cg")
      || (storyboardItem && brief.visual_form === "functional-render" && (["selling-point-stack", "detail-macro"].includes(item.imageType)
        || automaticStoryboardItem && isCreationUseSceneTask({ role: item.role, scenePolicy: item.scenePolicy })) && matchesStrategyProof());
    const automaticComparisonScene = automaticStoryboardItem && item.imageType === "comparison-proof" && brief.visual_form === "use-scene";
    const demonstration = ["use-scene", "product-photograph", "macro-evidence", "information-layout"].includes(brief.visual_form)
      && (automaticComparisonScene || !["clean-catalog-main", "comparison-proof", "ownership-atmosphere"].includes(item.imageType))
      && matchesStrategyProof();
    return Boolean((render || demonstration) && visibleInPrompt(brief.effect_visual, item.prompt));
  };
  if (storyboardStart?.sourceIndex) {
    const { buyingReason: assignedReason, factIds, signatureVisual, sourceIndex } = storyboardStart;
    if (strategy && (assignedReason && (strategy.coreBuyingReason !== assignedReason || strategy.primaryFactIds.length !== factIds.length)
      || !factIds.every((id) => strategy.primaryFactIds.includes(id)))) {
      add("storyboard-reason", null, "按 storyboard_start 恢复本套购买理由的已分配事实，保留独立的功能证明。");
    }
    const signature = items.find((item) => item.marketingAssignment?.sourceIndex === sourceIndex);
    const buyingReason = assignedReason || strategy?.coreBuyingReason || "";
    const campaignFacts = assignedReason ? factIds : [...new Set([...factIds, ...list(strategy?.primaryFactIds)])];
    const literalSignature = signatureVisual && !quotedCopy(signatureVisual).length;
    if (signature && editable(signature) && (literalSignature && !authoredPromptOf(signature).startsWith(signatureVisual)
      || !campaignFacts.every((id) => signature.marketingAssignment.factIds.includes(id)))) {
      add("storyboard-signature", signature, literalSignature
        ? "本图偏离了本套的标志画面。用 storyboard_start.signatureVisual 作为最终画面指令的首句，并按该画面的动作与构图重写本图。"
        : "标志画面要呈现本套主购买理由，并绑定 suite_strategy.primary_fact_ids 中的事实。");
    }
    if (signature && editable(signature) && sourceIndex > 1 && !selectedRoles[sourceIndex - 1] && !text(userSupplement)
      && items[0]?.marketingAssignment?.sourceIndex === 1 && items[0].textPolicy === "none"
      && isCatalogOpening(briefOf(signature), signature, items[0], campaignFacts, plan.productInsights?.confirmedFacts)) {
      add("catalog-like-opening", signature, "首图已经承担商品识别。保留本套购买理由，用有据的近远景、人物或道具关系、部件局部或信息布局设计标志画面。改变主体空间关系，避免只换背景颜色。", { confidence: "high" });
    }
    if (!text(userSupplement)) {
      const focus = new Set([...campaignFacts, ...requiredFunctionIds]);
      const facts = list(plan.productInsights?.confirmedFacts);
      const decisionFacts = facts
        .filter((fact) => fact.kind !== "appearance").map((fact) => fact.id);
      const related = new Set(decisionFacts.filter((id) => focus.has(id)));
      const optional = new Set(decisionFacts.filter((id) => !focus.has(id)));
      const packageFactIds = facts.filter(({ kind }) => kind === "package").map(({ id }) => id);
      const packageDecision = packageFactIds.some((id) => campaignFacts.includes(id))
        || /到手|实收|收到|包装清单|配件清单|\b(?:in the box|package contents|contenu (?:de la boîte|du colis))\b/iu.test(buyingReason);
      const openingCapacities = new Set(signature ? quotedCopy(authoredPromptOf(signature)).flatMap(capacityValues) : []);
      const repeatedCapacityFacts = facts.filter((fact) => campaignFacts.includes(fact.id)
        && ["spec", "function"].includes(fact.kind)).flatMap((fact) => {
        const values = new Set(capacityValues(fact.text));
        const [value] = values;
        return values.size === 1 && openingCapacities.has(value)
          ? [{ id: fact.id, value, scopeUnknown: unknownCapacityScopeIn(fact.text) }] : [];
      });
      const unspecifiedCapacityFacts = facts.filter(({ kind, text: claim }) => ["spec", "function"].includes(kind)
        && unknownCapacityScopeIn(claim));
      const hasWristBackDisplay = backControls.some(({ id }) => controlDisplays.some((fact) => fact.id === id));
      if (signature && repeatedCapacityFacts.length && hasWristBackDisplay
        && editable(signature) && !selectedRoles[sourceIndex - 1] && capacityOpeningNeedsReframe(signature)) {
        add("off-storyboard-evidence", signature,
          "本图旨在说明容量口径。改用有据的斜向局部，明确哪个部位从画边出框，让屏显按机位自然入镜。保留容量数值和口径说明的两行排版区。",
          { confidence: "high", factIds: repeatedCapacityFacts.map(({ id }) => id) });
      }
      const settingsDecision = isSettingsDecision(buyingReason);
      const openingShowsPhoneContact = signature && describeDirectOperation(signature) === "screen-contact"
        && exposedFingerOperations.some(({ id }) => list(signature.marketingAssignment.factIds).includes(id))
        && showsPhoneInAction(authoredPromptOf(signature).split("\nSCENE DIRECTION:", 1)[0]);
      const exposedDigitFacts = facts.filter(({ id, text: claim }) => !focus.has(id) && exposedDigitState.test(claim)
        && list(plan.productInsights?.storyboardOpenings).some(({ slot, factIds }) => slot !== storyboardStart.slot
          && (!Number(batchSize) || slot <= Number(batchSize)) && list(factIds).includes(id)));
      const palmTextureFacts = facts.filter(({ id, text: claim }) => !focus.has(id) && palmTexture.test(claim)
        && list(plan.productInsights?.storyboardOpenings).some(({ slot, factIds, buyingReason: reason }) => slot !== storyboardStart.slot
          && (!Number(batchSize) || slot <= Number(batchSize)) && list(factIds).includes(id) && palmTexture.test(reason)));
      const cuffZipFacts = cuffZip.test(buyingReason) ? facts.filter(({ id, text: claim }) =>
        campaignFacts.includes(id) && cuffZip.test(claim)) : [];
      const supportedZipTravel = facts.some(({ text: claim }) => describesStoryboardOpeningAction(claim, cuffZipTravel));
      const supportedCuffFit = facts.some(({ text: claim }) => describesStoryboardOpeningAction(claim, cuffFitClaim));
      const fullCoverageFacts = fullFingerCoverage.test(buyingReason) && !exposedDigitState.test(buyingReason)
        ? facts.filter(({ id, kind, text: claim }) => kind === "appearance" && campaignFacts.includes(id) && fullFingerCoverage.test(claim)) : [];
      const controlOperationAssignedElsewhere = buyingReason && !settingsDecision
        && !showsControlOperation(storyboardStart.signatureVisual)
        && list(plan.productInsights?.storyboardOpenings).some((story) => story.slot !== storyboardStart.slot
          && (!Number(batchSize) || story.slot <= Number(batchSize))
          && (showsControlOperation(story.signatureVisual) || isSettingsDecision(story.buyingReason) && showsControlOperation(story.opening)));
      const settingReasonNumbers = settingNumbers(buyingReason);
      const settings = facts.map((fact) => ({ id: fact.id, values: settingOptionValues(fact) }))
        .filter(({ values }) => values.length >= 2);
      const promisedValues = settingNumbers(storyboardStart.opening);
      const copyFrames = items.filter((item) => item.marketingAssignment?.sourceIndex >= sourceIndex && item.textPolicy !== "none");
      const proofPriority = (item) => item === signature ? 0 : !editable(item) || selectedRoles[item.marketingAssignment.sourceIndex - 1] ? 1 : 2;
      const orderedCopyFrames = [...copyFrames].sort((left, right) => proofPriority(left) - proofPriority(right)
        || left.marketingAssignment.sourceIndex - right.marketingAssignment.sourceIndex);
      const settingLabelsByFrame = new Map(copyFrames.map((item) => [item, settingCopyLabels(authoredPromptOf(item))]));
      const showsSettings = (item, values) => settingLabelsByFrame.get(item)?.some((label) => values.every((value) => label.includes(value)));
      for (const { id, values } of settings) {
        if (!settingsDecision || !campaignFacts.includes(id) || !values.every((value) => promisedValues.includes(value))) continue;
        if (copyFrames.some((item) => showsSettings(item, values))) continue;
        const followUp = copyFrames.find((item) => item !== signature && editable(item)
          && !selectedRoles[item.marketingAssignment.sourceIndex - 1] && list(item.marketingAssignment.factIds).includes(id)
          && storyboardOperations.get(item) !== "control-operation");
        if (followUp) add("missing-setting-comparison", followUp,
          "本套承诺列清各档数值，实体单档读数无法交代可选项。在本图一次完整列出分镜已确认的档位和单位，使用平面标签。保留已通过的按键动作及实物读数。",
          { factIds: [id], confidence: "high" });
      }
      const optionalSettings = settings.filter(({ id, values }) => optional.has(id)
        || buyingReason && !settingsDecision && campaignFacts.includes(id) && !primary.includes(id)
          && !values.every((value) => settingReasonNumbers.includes(value)));
      const repeatedSettings = settings.filter(({ id }) => campaignFacts.includes(id) && !optionalSettings.some((setting) => setting.id === id))
        .map(({ id, values }) => ({ id, values, proofFrame: orderedCopyFrames.find((item) => showsSettings(item, values)) }))
        .filter(({ proofFrame }) => proofFrame);
      const settingAction = settingsDecision && items.find((item) => storyboardOperations.get(item) === "control-operation");
      const settingProofIndex = settingAction && repeatedSettings.length
        ? Math.max(settingAction.marketingAssignment.sourceIndex, repeatedSettings[0].proofFrame.marketingAssignment.sourceIndex)
        : Infinity;
      const dimensionFacts = facts.filter(({ kind, id }) => kind === "spec" && campaignFacts.includes(id))
        .map(({ id, text }) => ({ id, values: dimensionValues(text) }));
      const dimensionCopies = new Map(copyFrames.filter((item) => ["dimension-fit", "spec-table", "variant-comparison"].includes(item.imageType)).map((item) => {
        const shown = dimensionValues(positiveCopyClauses(authoredPromptOf(item)).join(" "));
        return [item, dimensionFacts.filter(({ id, values }) => list(item.marketingAssignment.factIds).includes(id)
          && showsFullDimensions(values, shown)).map(({ id }) => id)];
      }));
      const dimensionFactIds = dimensionFacts.map(({ id }) => id);
      if (signature && sourceIndex > 1 && editable(signature) && !selectedRoles[sourceIndex - 1]
        && dimensionFactIds.length > 1 && sizeVariantDecision(plan, dimensionFactIds)
        && dimensionCopies.get(signature)?.length !== dimensionFactIds.length
        && !copyFrames.some((item) => (!editable(item) || selectedRoles[item.marketingAssignment.sourceIndex - 1])
          && dimensionCopies.get(item)?.length === dimensionFactIds.length)) {
        add("missing-opening-dimension-copy", signature,
          "用一张可配文的开场对照各个已确认尺码。用有依据的样品层次、视面或测量端点区分构图。在同一画布以目标语言一次列齐每码已确认的尺寸和所选单位，数字对应样品，删除原分镜的无字指令。后续使用端点、比例或视面补充。",
          { factIds: dimensionFactIds, confidence: "high" });
      }
      const commonProofs = items.filter((item) => {
        const effect = text(briefOf(item).effect_visual);
        return effect.length >= 12 && visibleInPrompt(effect, authoredPromptOf(item))
          && primary.some((id) => list(item.marketingAssignment?.factIds).includes(id));
      });
      const localizedEffectFactIds = list(requirements.localizedEffectFactIds);
      const establishedProofs = commonProofs.filter((item) => item === signature || !editable(item)
        || selectedRoles[item.marketingAssignment.sourceIndex - 1]);
      const canvasCopy = new Map(items.map((item) => [item, item.textPolicy === "none" ? []
        : positiveCopyClauses(authoredPromptOf(item)).flatMap(quotedCopy)]));
      const stabilityFacts = campaignFacts.filter((id) => nominalStabilityIds.includes(id));
      const stabilityDecision = Boolean(stabilityFacts.length && stabilityClaim.test(buyingReason));
      const hasStabilityCopy = (item) => canvasCopy.get(item)?.some((label) => stabilityClaim.test(label));
      let stabilityFrame = [signature, ...items.filter((item) => !editable(item) || selectedRoles[item.marketingAssignment?.sourceIndex - 1])]
        .find(hasStabilityCopy);
      if (stabilityDecision && stabilityClaim.test(storyboardStart.opening) && !copyFrames.some(hasStabilityCopy)) {
        const candidates = copyFrames.filter((item) => item !== signature && editable(item)
          && !selectedRoles[item.marketingAssignment.sourceIndex - 1]);
        const followUp = candidates.find((item) => item.marketingAssignment.factIds?.some((id) => stabilityFacts.includes(id))) || candidates.at(-1);
        if (followUp) add("missing-stability-copy", followUp,
          "本套承诺回应厂商的恒温或内置温控说明。用一次明确归因于厂商资料的目标语言画布文案替代重复屏显说明，补入该事实 ID。实体屏显自然入镜即可，不把单帧读数当作恒温证据。",
          { factIds: stabilityFacts, confidence: "high" });
      }
      const heatingChipClaim = /加热芯片|发热芯片|\b(?:heating chip|puce chauffante|puce de chauffe)\b/iu;
      const chipDecision = heatingChipClaim.test(buyingReason);
      const regulatingChipFacts = facts.filter((fact) =>
        fact.kind === "function" && campaignFacts.includes(fact.id) && regulatingChipClaim.test(fact.text) && declaredInFact(fact));
      const hasChipCopy = (item) => canvasCopy.get(item)?.some((label) => regulatingChipClaim.test(label));
      const declaredStabilityFrame = (stabilityDecision || regulatingChipFacts.length && regulatingChipClaim.test(buyingReason))
        && orderedCopyFrames.find((item) => canvasCopy.get(item).some((label) =>
          (stabilityClaim.test(label) || regulatingChipClaim.test(label)) && declaredBySource.test(label)));
      let chipFrame = [signature, ...items.filter((item) => !editable(item) || selectedRoles[item.marketingAssignment?.sourceIndex - 1])]
        .find(hasChipCopy);
      const heatCoverageDecision = isHeatCoverageDecision(buyingReason);
      const dorsalCoverageIds = new Set(facts.filter((fact) => primary.includes(fact.id) && isCreationDorsalHeatingFact(fact)).map(({ id }) => id));
      const completeAreas = new Set(items.filter((item) => {
        const effect = briefOf(item).effect_visual;
        const labels = canvasCopy.get(item);
        const assignedFacts = list(item.marketingAssignment?.factIds);
        const hasPrimaryFact = primary.some((id) => assignedFacts.includes(id));
        return commonProofs.includes(item) && fullAreaEffect(effect)
          || (heatCoverageDecision || localizedEffectFactIds.length) && fullHeatingCoverageCopy(labels.join(" "))
          || (heatCoverageDecision || localizedEffectFactIds.length) && assignedFacts.some((id) => dorsalCoverageIds.has(id))
            && !heatSurfaceConflicts.has(item) && showsFullHeatSurfaceFill(authoredPromptOf(item))
          || heatCoverageDecision && hasPrimaryFact
            && (showsFullHeatSurfaceFill(effect) && text(item.prompt).includes(effect) && !heatSurfaceConflicts.has(item)
              || labels.some((label) => fullAreaLocations(label, true) && /\b(?:sont couverts|couverture (?:indiqu[ée]e|annonc[ée]e))\b/iu.test(label)));
      }));
      let firstCompleteArea = [...completeAreas].find((item) => item === signature || !editable(item)
        || selectedRoles[item.marketingAssignment?.sourceIndex - 1]);
      const controlCountFacts = facts.filter(({ kind, text: claim }) => ["appearance", "package"].includes(kind)
        && (countsPairedControls(claim) || describesPairedControlHardware(claim)));
      const pairDecision = verifiesSeparateControls(buyingReason);
      const unconfirmedIndependentSettings = pairDecision && controlCountFacts.length && settings.length
        && !facts.some(({ text: claim }) => positiveCopyClauses(claim).some((clause) => independentPairedSettings.test(clause)
          && !/未(?:能|有|注明|说明|确认|展示)|不明确|\b(?:not (?:confirmed|specified)|non (?:confirm[ée]s?|pr[ée]cis[ée]s?))\b/iu.test(clause)));
      if (unconfirmedIndependentSettings && list(strategy?.functionalProofs).some(({ buyerBenefit, visualEvidence }) =>
        independentPairedSettings.test(buyerBenefit) || independentPairedSettings.test(visualEvidence))) {
        add("strategy-proof-unsupported", null, "资料分别确认控制器件数和可选温档。去掉左右可独立设档或同时显示不同温度的证明，保留左右件及各自控制器。");
      }
      const readoutDecision = settingsDecision || pairDecision || confirmsReadout.test(buyingReason);
      let hasControlCount = pairDecision && signature && countsPairedControlLabels(canvasCopy.get(signature));
      const signatureFacts = list(signature?.marketingAssignment?.factIds);
      const shownControlCountFacts = signature && pairDecision && (hasControlCount
        || [briefOf(signature).evidence_focus, briefOf(signature).new_information].some(describesPairedModuleCount))
        ? controlCountFacts.filter(({ id }) => signatureFacts.includes(id)) : [];
      hasControlCount ||= shownControlCountFacts.length > 0;
      const pairPose = (item) => [briefOf(item).action, authoredPromptOf(item).split("\nSCENE DIRECTION:", 1)[0].replace(QUOTED_COPY, "")].join("\n");
      const openingPairPose = shownControlCountFacts.length ? pairPose(signature) : "";
      let hasReadoutCopy = false;
      let firstReadoutTask = signature && repeatedSettings.some(({ proofFrame }) => proofFrame === signature)
        && /(?:屏幕|屏显|显示窗|读数)|(?<!\p{L})(?:[ée]cran|screen|display|readout)(?!\p{L})/iu.test(briefOf(signature).evidence_focus) ? signature : undefined;
      firstReadoutTask ||= repeatedSettings.map(({ proofFrame }) => proofFrame).find((frame) =>
        positiveCopyClauses(authoredPromptOf(frame).split("\nSCENE DIRECTION:", 1)[0].replace(QUOTED_COPY, ""))
          .some((clause) => readoutCopy.test(clause)));
      for (const item of items) {
        const { sourceIndex, factIds } = item.marketingAssignment || {};
        if (!(sourceIndex >= storyboardStart.sourceIndex) || !editable(item) || selectedRoles[sourceIndex - 1]) continue;
        const labels = canvasCopy.get(item);
        const brief = briefOf(item);
        const authored = authoredPromptOf(item).split("\nSCENE DIRECTION:", 1)[0];
        if (functionalRenders && functionalRoleOf(item)) {
          const missingScope = unspecifiedCapacityFacts.filter(({ id }) => list(factIds).includes(id))
            .filter((fact) => capacityValues(fact.text).some((value) => labels.flatMap(capacityValues).includes(value)));
          if (missingScope.length && !labels.some(unknownCapacityScopeIn)) add("unspecified-capacity-scope", item,
            "在同一排版区保留标称容量和口径未注明两行文案。保留原有功能效果和事实。",
            { factIds: missingScope.map(({ id }) => id), confidence: "high" });
          if (unconfirmedIndependentSettings && labels.some((label) => independentPairedSettings.test(label))) {
            add("off-storyboard-copy", item, "移除未证实的独立调档说明，保留原有功能渲染分工。", { confidence: "high" });
          }
          continue;
        }
        if (fullCoverageFacts.length && [brief.action, brief.evidence_focus, authored]
          .some((value) => describesStoryboardOpeningAction(value, exposedDigitState))) {
          add("product-state-conflict", item,
            "本套要展示全指包覆下的动作。按闭合状态的来源保持五个指尖都由手套覆盖，用可见的弯曲、支撑或接触推进证据。同步改写分镜、成图提示与状态附件，露指来源留给明确的露指专题。",
            { confidence: "high", factIds: fullCoverageFacts.map(({ id }) => id) });
        }
        const detail = item.imageType === "detail-macro" || brief.visual_form === "macro-evidence";
        const useScene = isCreationUseSceneTask(item);
        if (unconfirmedIndependentSettings
          && [item.title, brief.purpose, brief.new_information, ...labels].some((value) => independentPairedSettings.test(value))) {
          add("off-storyboard-evidence", item, "核对实际左右件及各自的控制器。删除独立调档文案及两只同时显示不同温度的演示，用另一种有据的双件视面或穿戴关系补充本套。", { confidence: "high" });
        }
        const unsupportedZip = cuffZipFacts.length && !supportedZipTravel
          && [item.title, brief.action, brief.new_information, authored, ...labels]
            .some((value) => describesStoryboardOpeningAction(value, cuffZipTravel));
        const unsupportedFit = cuffZipFacts.length && !supportedCuffFit
          && [brief.new_information, authored, ...labels].some((value) =>
            positiveCopyClauses(text(value)).some((clause) => cuffFitClaim.test(clause)));
        if (unsupportedZip || unsupportedFit) {
          add("off-storyboard-evidence", item, "当前来源只确认腕口侧边的拉片及可见边缘。沿参考保持原有位置和外观，用裁切、侧视或接触定位补充结构证据。删除无来源的拉动轨迹、开口幅度、穿脱省力或贴合承诺。",
            { confidence: "high" });
        }
        if (item !== signature && detail && isHeatCoverageDecision(buyingReason)
          && /^(?:[一单]只[^，。]{0,8})?(?:腕口|袖口|腕部).{0,12}拉链|^(?:闭合|打开|半开)(?:的)?拉链/iu.test(brief.evidence_focus)
          && list(plan.productInsights?.storyboardOpenings).some(({ slot, buyingReason }) =>
            slot !== storyboardStart.slot && /(?:腕口|袖口|腕侧)[^。；]{0,12}拉链/iu.test(buyingReason))) {
          add("off-storyboard-evidence", item, "袖口开合由另一套单独说明。用五指或手背的包覆与活动关系推进本套，保留该视角自然可见的拉链。",
            { confidence: "high" });
        }
        if (requirements.reservedOpeningActions?.length) {
          const reserved = requirements.reservedOpeningActions.find(({ id }) => {
            const { decision, pattern, departure, copy, focus, foreground } = storyboardOpeningActions.find((rule) => rule.id === id);
            return (item !== signature || decision)
              && ([brief.action, authored].some((value) => describesStoryboardOpeningAction(value, pattern))
                || item !== signature && departure && describesStoryboardOpeningAction(brief.action, departure)
                || copy?.test(labels.join(" "))
                || [brief.evidence_focus, ...labels].some((value) => focus?.test(text(value)))
                || foreground && describesStoryboardOpeningAction(authored, foreground));
          });
          if (reserved) add("reserved-opening-action", item,
            "「" + reserved.action + "」已归到第 " + reserved.slot + " 套的购买证据。移除题外动作或分组标签及仅用于它的事实和附件。用本套的新动作、部件关系或状态重构，保留自然入镜的部件。",
            { confidence: "high" });
        }
        if (isHeatCoverageDecision(buyingReason) && hasWeakHeatCoverage(brief.effect_visual)
          && primary.some((id) => list(factIds).includes(id))
          && ![brief.effect_visual, authoredPromptOf(item)].some(hasCreationHeatSurfaceFill)) {
          thinCoverageOutlines.add(item);
          add("off-storyboard-evidence", item, "将细轮廓换成清晰可见的半透明区域示意，让有依据的五指及手背区和未标示部位一眼可辨。保留织物细节，不画内部线路，不示意实测。",
            { confidence: "high", factIds: list(factIds).filter((id) => primary.includes(id)) });
        }
        if (!text(userSupplement) && hasStabilityCopy(item)) {
          if (!stabilityDecision) add("off-storyboard-copy", item, "删除本套购买问题之外的恒温说明，保留本套需要的档位信息、商品及实体屏显。");
          else if (stabilityFrame && stabilityFrame !== item) {
            add("duplicate-storyboard-copy", item, "恒温标称在本套只写一次。本图改用尚未呈现的状态或动作，保留实物部件。");
          } else {
            stabilityFrame = item;
            if (labels.some((label) => stabilityClaim.test(label) && !declaredBySource.test(label))) {
              add("off-storyboard-copy", item, "在恒温画布文案中明确标注这是厂商资料所称，避免将屏显或示意声称为实测结果。");
            }
          }
        }
        if (!chipDecision && labels.some((label) => heatingChipClaim.test(label))) {
          add("off-storyboard-copy", item, "共通功能图保留有据的局部暖感示意。删除与本套购买问题无关的加热芯片文案，文案只讲本图的新证据。");
        }
        const regulatingChipLabels = labels.filter((label) => regulatingChipClaim.test(label));
        if (regulatingChipLabels.length) {
          if (!(regulatingChipClaim.test(buyingReason) || stabilityDecision) || !regulatingChipFacts.length) {
            add("off-storyboard-copy", item, "删除不属于本套购买问题或缺少来源的温控芯片文案，保留自然入镜的实体控制器。");
          } else {
            if (chipFrame && chipFrame !== item) {
              add("duplicate-storyboard-copy", item, "已说明厂商标称的内置温控芯片。此图改用尚未呈现的可见证据，清除重复芯片文案。");
            }
            chipFrame ||= item;
            if (regulatingChipLabels.some((label) => chipLocation.test(label)) && !regulatingChipFacts.some(({ text }) => chipLocation.test(text))
              || regulatingChipLabels.some((label) => !declaredBySource.test(label))) {
              add("off-storyboard-copy", item, "仅引用可核对的厂商内置芯片说明。删除资料未确认的位置及验证措辞，并在画布文字注明厂商资料。");
            }
          }
        }
        const sharesControlCount = item !== signature && shownControlCountFacts.some(({ id }) => list(factIds).includes(id));
        const usedSizeCodes = labels.flatMap((label) => label.match(alphaSizeCode) || []);
        const hasSizeAlias = ["fr", "en", "zh-CN"].includes(plan.targetLanguage)
          && labels.some((label) => genericSizeSourceAlias.test(label));
        const hasGermanSizeLabel = ["fr", "en", "zh-CN"].includes(plan.targetLanguage) && labels.some((label) => germanLargerSize.test(label))
          && positiveCopyClauses(authoredPromptOf(item)).some((clause) =>
            Array.from(clause.matchAll(QUOTED_COPY)).some((match) => germanLargerSize.test(match[0])
              && !existingSizeMarking.test(clause.slice(0, match.index))));
        if (usedSizeCodes.length || hasSizeAlias || hasGermanSizeLabel) {
          const assignedDimensions = facts.filter(({ kind, id, text: claim }) => kind === "spec"
            && (campaignFacts.includes(id) || list(factIds).includes(id)) && dimensionValues(claim).size);
          const sourceCodes = new Set(assignedDimensions.flatMap(({ text: claim }) => claim.match(alphaSizeCode) || []));
          const sizeAliasFacts = hasSizeAlias ? facts.filter(({ kind, id, text: claim }) => kind === "spec"
            && list(factIds).includes(id) && genericSizeSourceAlias.test(claim)) : [];
          const hasTranslatedGenericSize = hasGermanSizeLabel && assignedDimensions.some(({ text: claim }) => germanLargerSize.test(claim));
          if (sizeAliasFacts.length || assignedDimensions.length
            && (hasSizeAlias || hasTranslatedGenericSize || usedSizeCodes.some((code) => !sourceCodes.has(code)))) {
            add("off-storyboard-copy", item, "将新增尺码标签中的源语言通用词改为目标语言，删除同义括注和无依据代号。保留构图、已确认的实体印字、各件样品与原有长宽数值的对应关系。",
              { factIds: ids([...assignedDimensions, ...sizeAliasFacts].map(({ id }) => id)), confidence: "high" });
          }
        }
        if (["dimension-fit", "spec-table"].includes(item.imageType)
          && labels.some((label) => dimensionValues(label).size) && hasMixedCreationMeasurementLayout(authoredPromptOf(item))) {
          add("mixed-measurement-layout", item, "保留样品对照与目标语言的尺寸数值，所有数值只在样品旁或下方的文字区显示一遍。删除提示词和分镜里要求画测量线、箭头和尺的描述。",
            { confidence: "high" });
        }
        if (item === signature && dimensionFacts.length > 1 && sizeVariantDecision(plan, dimensionFacts.map(({ id }) => id))
          && /^(?:两双|两对|2\s*双|\b(?:two|2) pairs of\b|\b(?:deux|2) paires de\b)/iu.test(authoredPromptOf(item))) {
          add("off-storyboard-evidence", item, "修正开场第一句的可见件数。每个尺码仅拍单件样品，用支持的前后、叠放或局部关系区分，保留各尺码与数值对应。省去整双或成套的摆放指令。",
            { confidence: "high" });
        }
        if (nominalProofs.some((proof) => proof.factIds.some((id) => list(factIds).includes(id))
          && visibleInPrompt(proof.visualEvidence, briefOf(item).effect_visual))) {
          add("unverified-functional-proof", item, "保留标称说明和实体读数。清空代表恒温实测或效果的 effect_visual，后续图改为有关的可见动作或状态。");
        }
        if (buyingReason && item !== signature && item.imageType === "in-box") {
          const addsPackageEvidence = packageFactIds.some((id) => list(factIds).includes(id) && !signatureFacts.includes(id));
          const repeatsPair = pairDecision && campaignFacts.length > 0 && !addsPackageEvidence
            && (sharesControlCount || campaignFacts.every((id) => signatureFacts.includes(id) && list(factIds).includes(id)));
          if (repeatsPair) {
            add("duplicate-task", item, "标志画面已确认成对件数和控制器归属。这张清单未增加包装或配件证据，请改用不同视面、操作或状态推进本套购买问题。保留实物件数和原有部件。",
              { similarItemId: signature.itemId, confidence: "high" });
          } else if (!packageDecision) {
            add("off-storyboard-evidence", item, "本套购买问题不需要到手清单。改用直接补充本套购买问题的可见动作、状态或部件关系；保留实物件数和已有部件。", { confidence: "high" });
          }
        } else if (sharesControlCount && ([brief.purpose, brief.new_information].some(pairedControlFocus)
          || [brief.purpose, brief.new_information].some(describesPairedModuleCount)
          || wornGlove.test(openingPairPose) && restingOtherGlove.test(openingPairPose)
            && positiveCopyClauses(pairPose(item)).some((clause) => restingOtherGlove.test(clause)
              && !/^\s*(?:aucun|sans|no|without|无|没有)/iu.test(clause)) && wornGlove.test(pairPose(item)))) {
          add("duplicate-task", item, "标志画面已说明每只的控制器归属。本图请改用尚未展示的双件视面、状态或部件关系，避免继续一戴一放或再次标注归属。自然入镜的控制器照实保留。",
            { similarItemId: signature.itemId, confidence: "high" });
        }
        const offThemeHeatFacts = commonProofs.includes(item) && positiveCopyClauses(brief.effect_visual).some((clause) =>
          /暖光|热晕|热区|热感|热流|发热示意|\b(?:warm glow|heat (?:glow|halo|overlay)|(?:lueur|teinte) (?:chaude|ambr[ée]e|orang[ée]e)|halo (?:chaud|ambr[ée]|orang[ée])|zone de chaleur)(?!\p{L})/iu.test(clause))
          ? batchCovered.filter((id) => list(factIds).includes(id)) : [];
        if (completeAreas.has(item) && localizedEffectFactIds.length) {
          add("full-area-effect-off-theme", item,
            "完整发热范围已分给本批另一套。移除本图复述完整范围的画布文案、图解或光效。保留本套动作与构图，只有本图承担共通功能证据时才画一处有据局部示意。",
            { confidence: "high" });
        } else if (offThemeHeatFacts.length) {
          add("batch-function-off-theme", item,
            "本批已将加热范围证明分配给对应专题。保留本图有据的动作和真实部件，移除分配给另一套的暖光、热区示意、画布文案及相关附件。用本套新增的可见证据替换；实体读数照实保留。",
            { confidence: "high", factIds: offThemeHeatFacts });
        } else if (completeAreas.has(item) && !firstCompleteArea) {
          firstCompleteArea = item;
        } else if (item !== signature && completeAreas.has(item) && firstCompleteArea !== item) {
          add("duplicate-functional-proof", item, "本套已展示完整作用范围。去除本图复述同一范围的文案、标注或效果，展示有区别的局部、动作或商品关系。",
            { similarItemId: firstCompleteArea.itemId, confidence: "high" });
        } else if (item !== signature && commonProofs.includes(item) && !establishedProofs.includes(item)) {
          const previous = establishedProofs.find((other) => primary.some((id) =>
            list(factIds).includes(id) && other.marketingAssignment.factIds.includes(id))
            && sameEffectDescription(briefOf(item).effect_visual, briefOf(other).effect_visual));
          if (previous) add("duplicate-functional-proof", item,
            "本套已有同一功能的同类可见效果。去掉这张重复的效果示意，让这一图位展示本套的新证据或真实操作。保留已确定的共通功能证明、真实部件和实体读数。",
            { similarItemId: previous.itemId, confidence: "high" });
          else establishedProofs.push(item);
        }
        let unrelatedSettings = [];
        if (buyingReason && controlCountFacts.length && (countsPairedControlLabels(labels) || labels.some(describesPairedModuleCount))) {
          if (!pairDecision) add("off-storyboard-copy", item, "删去题外的成对控制器计数文案或对照。控制器照实出现在可见面，画面继续回答本套购买问题。");
          else if (item !== signature && hasControlCount) {
            add("duplicate-storyboard-copy", item, "一双的控制器件数已核对。删除重复计数文案。可以保留有新证据的双手佩戴构图，改用尚未展示的使用状态或可见部件关系。");
          } else hasControlCount = true;
        }
        if (item !== signature && openingShowsPhoneContact
          && [brief.action, authoredPromptOf(item).split("\nSCENE DIRECTION:", 1)[0].replace(QUOTED_COPY, "")].some(showsPhoneInAction)) {
          add("duplicate-task", item, "标志画面已展示裸指和手机的接触关系。后续把手机移出构图，用局部开口、有据指位或另一种合理道具清楚表现本图的新证据。",
            { similarItemId: signature.itemId, confidence: "high" });
        }
        if (item !== signature && controlOperationAssignedElsewhere && storyboardOperations.get(item) === "control-operation") {
          add("off-storyboard-evidence", item, pairDecision
            ? "按键演示已分配给另一套。本图换成开场和已通过画面尚未使用的双件状态，让左右件各自的腕背控制器自然同框。删除按键动作、调节说明及单独标注的读数，保留实物屏显。"
            : "按键演示已分配给另一套。保留自然入镜的控制器与读数，把主动按键改为本套需要的使用动作或有据状态。",
            { confidence: "high" });
        }
        const assignedControlCount = controlCountFacts.filter(({ id }) => list(factIds).includes(id));
        if (buyingReason && !pairDecision && assignedControlCount.length
          && (countsPairedControls(item.title) || countsPairedControls(brief.new_information)
            || item !== signature && [item.title, brief.new_information, brief.purpose, brief.evidence_focus].some(pairedControlFocus)
            || countsPairedControlLabels(positiveCopyClauses(authoredPromptOf(item)).flatMap(quotedCopy))
            || countsPairedControls(brief.purpose) && countsPairedControls(brief.action))) {
          add("off-storyboard-evidence", item, "双控制器的件数和归属是另一项购买证据。删除专项对照和计数文字，换成本套尚未呈现的动作、状态或关系，保留正常入镜的控制器。",
            { confidence: "high", factIds: assignedControlCount.filter(({ kind }) => kind === "package").map(({ id }) => id) });
        }
        if (buyingReason && settings.length && labels.some((label) => readoutCopy.test(label))) {
          if (!confirmsReadout.test(buyingReason)) add("off-storyboard-copy", item, "删去题外的屏显读数或档位画布文案，保留实体显示。");
          else if (item !== signature && hasReadoutCopy) {
            add("duplicate-storyboard-copy", item, "当前读数已说明。后续图保留实体显示，去掉重复读数文案，补充另一种实际状态或有据证据。");
          } else hasReadoutCopy = true;
        }
        const visualInstructions = positiveCopyClauses(authored.replace(QUOTED_COPY, ""));
        const displayAfterSelection = [item.title, brief.new_information, ...labels].some((value) => postSelectionDisplayClaim.test(value))
          || visualInstructions.some((clause) => postSelectionDisplayClaim.test(clause))
          || visualInstructions.some((clause) => releasedControl.test(clause)) && visualInstructions.some((clause) => readoutCopy.test(clause));
        const unsupportedDisplay = settingsDecision && displayAfterSelection
          && !facts.some(({ text: claim }) => postSelectionDisplayClaim.test(claim));
        if (unsupportedDisplay) {
          add("off-storyboard-copy", item, "参考只能确认当前实体显示。删除松开或切换后持续亮屏的未证实文案。以实际按到圆钮的动作补足切换方式，保留来源支持的状态。");
          if ([item.title, brief.new_information, ...visualInstructions].some((value) =>
            postSelectionDisplayClaim.test(value) || releasedControl.test(value))) {
            add("off-storyboard-evidence", item, "来源只有单帧读数。去掉手离开圆钮后仍显示某档的前后关系，用本套已有按键及数值对照以外的有据可见内容补图。",
              { confidence: "high" });
          }
        }
        const evidenceClauses = positiveCopyClauses(text(brief.evidence_focus)).filter((clause) =>
          !/^\s*(?:无|未|不|sans\b|no\b|without\b)/iu.test(clause));
        const controllerDetail = detail && controlDisplays.some(({ id }) => list(factIds).includes(id))
          && evidenceClauses.some((clause) => controllerEvidenceFocus.test(clause));
        const placementTask = [brief.purpose, brief.new_information].some((value) =>
          positiveCopyClauses(text(value)).some((clause) => controllerPlacementFocus.test(clause)))
          || [item.title, brief.new_information, brief.evidence_focus, ...labels].some((value) =>
            positiveCopyClauses(text(value)).flatMap((clause) => clause.split(/[，,]/u))
              .some((part) => controllerVisibilityFocus.test(part.trim()) || controllerVerificationFocus.test(part.trim())));
        if (declaredStabilityFrame && sourceIndex > declaredStabilityFrame.marketingAssignment.sourceIndex
          && !readoutDecision && (placementTask || controllerDetail)) {
          add("off-storyboard-evidence", item, "本套已给出厂商资料。后续不以腕背控制器的位置、可见性或当前读数作为温控芯片证据。实物部件照常入镜，改用尚未呈现的有据使用状态；不标示芯片位置或实测恒温。", { confidence: "high" });
        } else if (sourceIndex > settingProofIndex && (placementTask || controllerDetail || labels.some(showsControlOperation))
          && storyboardOperations.get(item) !== "control-operation") {
          add("off-storyboard-evidence", item, "已交代档位和圆钮触点。删去重复的按键说明和以腕背部件位置、读数或计数为主的构图，用尚未呈现的真实佩戴状态或动作补充本套。真实部件和单帧读数随视角保留。", { confidence: "high" });
        } else if (item !== signature && repeatedCapacityFacts.length && placementTask && !readoutDecision) {
          add("off-storyboard-evidence", item, "本套已交代标称容量及口径。保留该视角自然出现的部件，用新的实际用品接触、承托或使用状态替代单拍控制器。", { confidence: "high" });
        } else if (!unsupportedDisplay && buyingReason && settings.length && [brief.purpose, brief.new_information].some((value) =>
          confirmsReadout.test(value) || readoutFocus.test(value) || readoutWithMarking.test(value)
          || settingsDecision && settingReadoutFocus.test(value))) {
          if (!readoutDecision) {
            add("off-storyboard-evidence", item, "本套不以看清屏显为购买证据。保留有据的实体显示，把本图的主要构图和文案改为本套需要的动作、状态或可见关系。",
              { confidence: "high" });
          } else if (!firstReadoutTask) {
            firstReadoutTask = item;
          } else if (firstReadoutTask !== item && (storyboardOperations.get(item) !== "control-operation"
            || storyboardOperations.get(firstReadoutTask) === "control-operation")) {
            add("duplicate-task", item, "已有画面说明怎样读取当前显示。保留实物屏显，改用本套尚未呈现的购买证据。改变背景或景别不能增加读数证据。",
              { confidence: "high", similarItemId: firstReadoutTask.itemId });
          }
        }
        const borrowedPalm = palmTextureFacts.filter(({ id }) => list(factIds).includes(id));
        const smallObject = ["key-pinch", "card-pinch", "exposed-digit-pinch"].includes(storyboardOperations.get(item));
        const borrowedDigit = smallObject ? exposedDigitFacts.filter(({ id }) => list(factIds).includes(id)) : [];
        if (item !== signature && !unsupportedZip && !unsupportedFit
          && (borrowedPalm.length && [item.title, brief.purpose, brief.new_information].some((value) => palmTextureFocus.test(text(value)))
          || borrowedDigit.length && [brief.action, brief.new_information, brief.evidence_focus].some((value) => exposedDigitState.test(value)))) {
          add("off-storyboard-evidence", item, "本图把另一套主讲的掌纹或露指操作当作新增证据。按本套购买问题改用尚未展示的动作、状态或关系。该视面上自然出现的纹理和指尖状态照实保留。",
            { confidence: "high", factIds: [...borrowedPalm, ...borrowedDigit].map(({ id }) => id) });
        }
        if (buyingReason && item !== signature && campaignFacts.length
          && !campaignFacts.some((id) => list(factIds).includes(id))) {
           const controllerMacro = controllerDetail && !readoutDecision;
          const revealedDigits = exposedDigitFacts.filter(({ id }) => list(factIds).includes(id)
            && exposedDigitState.test(brief.action) && exposedDigitState.test(brief.evidence_focus));
          if (controllerMacro || revealedDigits.length && (detail || useScene)) {
            add("off-storyboard-evidence", item, "本图的主要画面是另一购买问题的部件或操作状态。用与本套相关且尚未呈现的新动作、可见状态或部件关系补图，保留自然入镜的真实部件。",
              { factIds: controllerMacro ? controlDisplays.filter(({ id }) => list(factIds).includes(id)).map(({ id }) => id)
                : revealedDigits.map(({ id }) => id), confidence: "high" });
          }
        }
        if (item.textPolicy !== "none" && ["fr", "en", "zh-CN"].includes(plan.targetLanguage) && unspecifiedCapacityFacts.length) {
          const printed = labels.flatMap(capacityValues);
          const missingScope = unspecifiedCapacityFacts.filter(({ id, text: claim }) => list(factIds).includes(id)
            && capacityValues(claim).some((value) => printed.includes(value)));
          if (missingScope.length && !labels.some(unknownCapacityScopeIn)) {
            add("unspecified-capacity-scope", item,
              "保留本图构图和标称容量。在引号内给出目标语言的画布文字，明确按件还是按套未注明。数值只写一次，不指定单件或整套的容量。",
              { factIds: missingScope.map(({ id }) => id), confidence: "high" });
          }
        }
        if (item.textPolicy !== "none" && (optionalSettings.length || item !== signature && (repeatedSettings.length || repeatedCapacityFacts.length))) {
          unrelatedSettings = optionalSettings.filter(({ values }) => showsSettings(item, values)).map(({ id }) => id);
          if (unrelatedSettings.length) add("off-storyboard-evidence", item,
            "删去本图画布文案中的题外档位对照及相应事实。保留本套购买理由、画面动作和构图，以及实体模块和参考中的显示读数。",
            { factIds: unrelatedSettings });
          if (item !== signature && repeatedSettings.length) {
            const repeated = repeatedSettings.filter(({ values, proofFrame }) => item !== proofFrame && showsSettings(item, values)).map(({ id }) => id);
            if (repeated.length) add("duplicate-setting-copy", item,
              "本套已有画面列出完整档位。去掉本图重复的档位标签，继续展示新的实际操作、状态或本套证据，保留实体屏显和标记。",
              { factIds: repeated, confidence: "high" });
          }
          if (item !== signature && repeatedCapacityFacts.length) {
            const shown = new Set(labels.flatMap(capacityValues));
            const repeated = repeatedCapacityFacts.filter(({ value, scopeUnknown }) =>
              shown.has(value) || scopeUnknown && repeatsCapacityScope(labels.join(" "))).map(({ id }) => id);
            if (repeated.length) add("duplicate-capacity-copy", item,
              "标志画面已完整呈现这一容量。去掉本图重复的容量画布文案，采用本套相关的新用法或共通功能证据，保留商品实体标记、真实读数和可见功能。",
              { factIds: repeated, confidence: "high" });
          }
        }
        const specPage = ["dimension-fit", "spec-table"].includes(item.imageType);
        if (item === signature) {
          const unrelatedDimensions = specPage ? facts.filter(({ id, kind, text: claim }) => kind === "spec" && optional.has(id)
            && list(factIds).includes(id) && dimensionValues(claim).size).map(({ id }) => id) : [];
          if (buyingReason && unrelatedDimensions.length) {
            add("off-storyboard-evidence", item, "标志画面需要展示实际分配的购买证据，移除本套问题之外的尺寸项目、测量标线和附件，再补对应题目的动作或构图。",
              { factIds: unrelatedDimensions, confidence: "high" });
          }
          continue;
        }
        const sizeCopy = dimensionCopies.get(item);
        if (sizeCopy?.length) {
          const earlier = orderedCopyFrames.slice(0, orderedCopyFrames.indexOf(item));
          if (earlier.some((frame) => sizeCopy.every((id) => dimensionCopies.get(frame)?.includes(id)))) {
            add("duplicate-dimension-copy", item,
              "本套已有画面列出这组尺寸。去掉本图重复的长宽标注和表格，用有据的比例、选码或使用证据推进分镜，保留真实商品和已有标记。",
              { factIds: sizeCopy, confidence: "high" });
          }
        }
        if (!specPage && !detail && !useScene) continue;
        const evidence = ids(factIds);
        if (specPage && !evidence.some((id) => campaignFacts.includes(id) && related.has(id))) {
          const unrelatedSpecs = evidence.filter((id) => optional.has(id) || unrelatedSettings.includes(id));
          if (unrelatedSpecs.length) {
            add("off-storyboard-evidence", item,
              "本图没有支持本套购买决定的规格证据。把整个规格页换成尚未呈现的相关动作、可见状态或部件关系，可更换图型。同步移除题外规格的构图、文案、事实和附件，保留该视面自然可见的商品部件及原有标记。",
              { factIds: unrelatedSpecs, confidence: "high" });
            continue;
          }
        }
        const unrelated = evidence.filter((id) => optional.has(id) && !unrelatedSettings.includes(id));
        const offTopicPhoneFacts = unrelated.filter((id) => exposedFingerOperations.some((fact) => fact.id === id));
        const offTopicPhone = (useScene || storyboardOperations.get(item) === "screen-contact") && offTopicPhoneFacts.length
          && showsPhoneOperation({ useAction: getCreationSceneActionGroup(briefOf(item)), action: briefOf(item).action,
            scene: briefOf(item).scene, prompt: authoredPromptOf(item) });
        const hasStoryEvidence = !specPage && evidence.some((id) => related.has(id)
          && (!primary.includes(id) || showsPrimaryFunction(item, id)));
        const detailNumbers = detail ? settingNumbers(`${briefOf(item).action} ${briefOf(item).evidence_focus}`) : [];
        const detailSpecs = facts.filter((fact) => unrelated.includes(fact.id)
          && (fact.kind === "spec" || fact.kind === "function" && /\d\s*(?:°\s*[CF]\b|℃|℉|档|mAh\b|Wh\b)/iu.test(fact.text))
          && settingNumbers(fact.text).some((value) => detailNumbers.includes(value))).map((fact) => fact.id);
        if (offTopicPhone || detailSpecs.length || unrelated.length && (specPage || useScene) && !hasStoryEvidence) {
          const message = specPage
            ? "本图混入分镜之外的功能或规格。只呈现回答本套购买问题的规格，并同步移除其它规格或功能的画面、文案、事实和附件。"
            : "本图单独讲了分镜之外的功能或规格。依据本套购买理由和已通过图的分工，补充可见的下一状态、接触位置或部件关系。仅缺共同功能证明时用本图补齐。同步调整画面、事实和附件。";
          const issueFacts = detail && !specPage && !useScene
            ? [...new Set([...detailSpecs, ...(offTopicPhone ? offTopicPhoneFacts : [])])] : unrelated;
          add("off-storyboard-evidence", item, message, { factIds: issueFacts });
        }
      }
    }
  }
  const functionalRendersReview = functionalRenders ? reviewCaptionedFunctionalRenders(items, {
    slots: functionalRenderSlots.filter((slot) => !selectedRoles[slot - 1]), editable, signatureIndex: storyboardStart?.sourceIndex, primaryId: primary[0],
    confirmedFacts: list(plan.productInsights?.confirmedFacts), nominalIds: nominalStabilityIds,
    fusionInformation: requirements.fusionInformation, targetLanguage: plan.targetLanguage, fusionScreenDemo, independentRenderFocus, userSupplement,
    conflicts: new Set([...thinCoverageOutlines, ...heatSurfaceConflicts]), add,
  }) : null;
  const coveredFactIds = requiredFunctionIds.filter((id) => functionalRenders
    ? functionalRendersReview.accepted.some((frame) => frame.role === "fusion" && frame.focusFactId === id)
    : items.some((item) => showsPrimaryFunction(item, id)));
  const missing = requiredFunctionIds.filter((id) => !coveredFactIds.includes(id));
  const covered = !missing.length;
  if (!covered && !functionalRenders) add("functional-proof-missing", replacement(), "缺少核心功能的可见表现：需要完整商品上的作用、效果或收益表达，不能只列名称、参数或使用温暖背景；画面示意不能冒充实测。", { factIds: missing });
  if (strategy && requiredFunctionIds.some((id) => !strategy.functionalProofs.some((proof) => !nominalProofs.includes(proof) && proof.factIds.includes(id)))) {
    add("strategy-proof-missing", null, "整套策略缺少核心功能的买家收益或画面说明，请补齐策略并保留已有功能画面。", { factIds: requiredFunctionIds });
  }
  return { version: 1, requirements, functionalCoverage: { required: Boolean(requiredFunctionIds.length), covered, requiredFactIds: requiredFunctionIds, coveredFactIds },
    ...(functionalRendersReview ? { functionalRenders: functionalRendersReview } : {}),
    issues: [...issues, ...(batchReview?.audit(plan, variationSeed, lockedIds, storyboardStart, selectedRoles) || [])] };
}

export function finalizeCreationMarketingQuality(plan, quality, options = {}) {
  const unsupported = new Map(quality.issues.filter((issue) => issue.code === "unsupported-functional-render").map((issue) => [issue.itemId, issue]));
  const excluded = plan.items.filter((item) => unsupported.has(item.itemId));
  const required = excluded.find((item) => list(item.constraints).some((rule) => rule.level === "blocking"));
  if (required) throw Object.assign(new Error(`平台必需图“${required.title}”没有已确认的功能依据，请补充资料或更换图型。`), { marketingQuality: quality });
  const locked = excluded.find((item) => list(options.lockedItems).some((entry) => entry.item_id === item.itemId));
  if (locked) throw Object.assign(new Error(`用户锁定的图片“${locked.title}”没有已确认的功能依据，请补充资料或解除锁定后重新规划。`), { marketingQuality: quality });
  if (excluded.length) {
    const items = plan.items.filter((item) => !unsupported.has(item.itemId)).map((item, index) => ({ ...item, slotIndex: index + 1 }));
    const carousel = items.filter((item) => item.itemKind === "carousel");
    const validation = { ...plan.marketingPlan.validation, acceptedCount: carousel.length,
      removedItems: [...list(plan.marketingPlan.validation?.removedItems), ...excluded.map((item) => ({
        sourceIndex: item.marketingAssignment.sourceIndex, itemId: item.itemId, title: item.title, reason: unsupported.get(item.itemId).message,
      }))] };
    if (!carousel.length) throw Object.assign(new Error("AI 营销规划没有可用图片：功能表现缺少已确认依据，请补充资料或更换图型。"), { marketingValidation: validation, marketingQuality: quality });
    const counts = resolveCreationPlanCounts({ items });
    plan = { ...plan, ...counts, items, slots: carousel, selectedRoles: carousel.map((item) => item.role),
      platformSetOverrides: { ...plan.platformSetOverrides, imageCount: counts.imageCount },
      marketingPlan: { ...plan.marketingPlan, validation,
        duplicateRisks: list(plan.marketingPlan.duplicateRisks).filter((risk) => !unsupported.has(risk.itemId) && !unsupported.has(risk.similarItemId)) } };
    quality = { ...quality, ...auditCreationMarketingQuality(plan, options) };
  }
  const items = plan.items;
  const counts = resolveCreationPlanCounts({ items });
  const issues = quality.issues.map((issue) => ({ ...issue, severity: "warning" }));
  const warnings = issues.map((issue) => ({ code: `marketing-quality-${issue.code}`, level: "warning", itemId: issue.itemId, message: issue.message }));
  for (const item of excluded) warnings.push({ code: "marketing-item-excluded", level: "warning", itemId: item.itemId,
    message: `第 ${item.marketingAssignment.sourceIndex} 张“${item.title}”缺少功能依据，已单独跳过，其余有效图片可以继续生成。` });
  return { ...plan, ...counts, items, slots: items.filter((item) => item.itemKind === "carousel"), pendingAdjustmentCount: 0,
    platformSetOverrides: { ...plan.platformSetOverrides, imageCount: counts.imageCount },
    marketingPlan: { ...plan.marketingPlan, validation: { ...plan.marketingPlan.validation, acceptedCount: counts.imageCount, pendingCount: 0 }, quality: { ...quality, version: 3, issues,
    status: warnings.length ? "warning" : "passed", blockedItemIds: [], excludedItemIds: excluded.map((item) => item.itemId) } },
    warnings: [...list(plan.warnings).filter((warning) => !/^marketing-quality-|^marketing-item-excluded$/u.test(warning.code)), ...warnings] };
}
