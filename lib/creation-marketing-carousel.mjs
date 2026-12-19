import { CREATION_PLATFORM_IMAGE_TYPE_REGISTRY } from "./creation-platform-policies.mjs";
import { buildCreationCanvasLanguageInstruction, CREATION_MARKETING_SUBJECT_BINDING } from "./creation-generation-parameters.mjs";
import { validateCreationPlatformPlan } from "./creation-platform-resolver.mjs";
import { formatCreationDimensionSpecsForMode } from "./creation-planner.mjs";
import { buildSizeComparison, collectMarketingSizeGroups, marketingSizeSourceCount, sizeComparisonPrompt, sizeShot } from "./creation-marketing-size-comparison.mjs";
import { resolveCreationPlanCounts } from "./creation-plan-counts.mjs";
import { buildCreationVisualReferenceAssignment } from "./creation-reference-labels.mjs";
import { CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE } from "./creation-suite-content-plan.mjs";
import { isCreationUseSceneTask } from "./creation-product-insights.mjs";
import { detectCreationCanvasClaims } from "./creation-canvas-claim-guard.mjs";
import {
  CREATION_MARKETING_ITEMS_SCHEMA, CREATION_MARKETING_RESTRICTED_TERMS, findRestrictedTerm,
  MAX_CREATION_MARKETING_IMAGES,
} from "./creation-marketing-plan.mjs";

export const CREATION_MARKETING_CAROUSEL_CONTRACT = 39;
const text = (value) => typeof value === "string" ? value.trim() : "";
const firstText = (...values) => values.map(text).find(Boolean) || "";
const list = (value) => Array.isArray(value) ? value : [];
const unique = (values) => [...new Set(values)];
const SCENE_COPY_POLICY = "scene-copy";
const LEGACY_COPY_POLICY = "legacy";
const addedCopyDirection = /(?:画布(?:文案|文字)|标题文案|新增(?:文案|文字)|(?:顶部|底部|左侧|右侧|主|副)?标题|字幕|角标文案|标签文案)\s*[:：]\s*[^。！？；;.!?\n]*|(?:加上|添加|写上|排上|印上|叠加|加字|用字|标注|配字|配文|写明|绘制|留出|预留|放置)[^。！？；;.!?\n]{0,48}(?:文字|文案|标题|字幕|角标|标签|标语|徽标|水印|logo|Logo)|\b(?:then\s+|and\s+)?(?:add|write|overlay|insert|typeset|place|include|render|print|display|put|leave|reserve)\b[^.!?;\n]{0,88}\b(?:text|headline|caption|subtitle|badge|label|logo|watermark|slogan|callout|typography|lettering)\b[^.!?;\n]*/giu;
const unverifiedEnglishClaims = /\b(?:best[- ]?seller|best[- ]?selling|number\s+(?:one|1)|#\s*1|top[- ]rated|clinically\s+proven|guaranteed|waterproof|water[- ]resistant|leak[- ]proof|leak[- ]tight|touchscreen[- ]compatible)\b/giu;
const copyDirections = (value) => {
  let cleaned = text(value);
  for (const phrase of [...cleaned.matchAll(addedCopyDirection)].map(({ 0: match }) => match)) cleaned = cleaned.replace(phrase, " ");
  return cleaned.replace(/[\s,，;；:：-]+$/u, "").trim();
};
function hasUnsupportedMarketingClaims(value, factIds, factMap) {
  const source = text(value);
  const supportedFacts = unique(list(factIds)).map((id) => factMap.get(id)).filter(Boolean);
  const supportsClaim = (claim) => supportedFacts.some(({ text: factText }) =>
    text(factText).normalize("NFKC").toLowerCase().includes(text(claim).normalize("NFKC").toLowerCase()));
  const claims = [
    ...detectCreationCanvasClaims(source).map(({ term }) => term),
    ...(source.match(new RegExp(unverifiedEnglishClaims.source, "giu")) || []),
  ];
  return claims.some((claim) => !supportsClaim(claim));
}

function removeUnsupportedMarketingClaims(value, factIds, factMap) {
  let cleaned = text(value);
  const supportedFacts = unique(list(factIds)).map((id) => factMap.get(id)).filter(Boolean);
  const supportsClaim = (claim) => supportedFacts.some(({ text: factText }) =>
    text(factText).normalize("NFKC").toLowerCase().includes(text(claim).normalize("NFKC").toLowerCase()));
  const claims = [
    ...detectCreationCanvasClaims(cleaned).map(({ term, index }) => ({ term, index })),
    ...[...cleaned.matchAll(new RegExp(unverifiedEnglishClaims.source, "giu"))].map(({ 0: term, index }) => ({ term, index })),
  ].filter(({ term }) => !supportsClaim(term)).sort((left, right) => right.index - left.index);
  for (const { term, index } of claims) cleaned = `${cleaned.slice(0, index)} ${cleaned.slice(index + term.length)}`;
  return cleaned.replace(/\s{2,}/gu, " ").replace(/\s+([,.!?;:])/gu, "$1").replace(/([.。!?！？])\1+/gu, "$1").trim();
}
const indexList = { type: "array", items: { type: "integer", minimum: 1 } };
const strings = { type: "array", items: { type: "string" } };
const string = { type: "string" };
const object = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const copySchema = object({ text: string, position: string, fact_ids: strings });
const canvasCopySchema = { type: "array", items: copySchema };
const layoutKinds = ["single", "diptych", "triptych"];
const panelCounts = { single: 0, diptych: 2, triptych: 3 };
const panelSchema = object({ position: string, visual: string, fact_ids: strings, reference_indexes: indexList, copy: { type: "array", items: copySchema } });
const imageTypes = Object.values(CREATION_PLATFORM_IMAGE_TYPE_REGISTRY);
const sharedProperties = CREATION_MARKETING_ITEMS_SCHEMA.items.properties;
const shotProperties = { scene: string, framing: string, action: string, effect_visual: string };
export const CREATION_MARKETING_CAROUSEL_ITEMS_SCHEMA = {
  ...CREATION_MARKETING_ITEMS_SCHEMA,
  items: object({
    ...sharedProperties,
    reference_needs: { type: "array", items: object({
      reference_index: { type: "integer", minimum: 1 },
      purpose: { type: "string", enum: ["identity", "detail", "view", "state", "variant", "scene"] },
      fact_ids: strings, reason: string,
    }) },
    creative_brief: object({
      ...shotProperties,
      buyer_question: string, new_information: string, evidence_focus: string, layout: string,
      layout_kind: { type: "string", enum: layoutKinds },
      panels: { type: "array", items: panelSchema, maxItems: 3 },
      canvas_copy: canvasCopySchema,
    }),
  }),
};
export const CREATION_MARKETING_CAROUSEL_SIMPLE_ITEMS_SCHEMA = {
  ...CREATION_MARKETING_CAROUSEL_ITEMS_SCHEMA,
  items: object({
    item_id: sharedProperties.item_id, fact_ids: sharedProperties.fact_ids, prompt: sharedProperties.prompt,
    image_type: sharedProperties.image_type,
    reference_needs: CREATION_MARKETING_CAROUSEL_ITEMS_SCHEMA.items.properties.reference_needs,
    creative_brief: object({ ...shotProperties, canvas_copy: canvasCopySchema }),
  }),
};
const suiteDesign = "SERIES DESIGN: Use one shared editorial grid, tonal backgrounds, restrained lighting and consistent spacing. Put global copy in an unobstructed upper band and panel captions in matching lower strips. Use left-aligned white sans-serif on solid deep charcoal (#18212B) with 6% horizontal inset. Set the title in bold at about 6% of the shorter image edge and supporting copy in medium weight at about 4%. Wrap at word boundaries. Keep copy outside the subject and keep decorative badges and fine print off the canvas.";
const shotPlanningInstruction = "creative_brief.scene 写场地、道具和光线，framing 写实际可拍的机位、视面和景别，action 写主体与手或道具如何接触、运动方向及最后状态；静物写摆放朝向。重复握持、触碰或同一视面时改为不同的操作步骤、动作、状态或视面。只换背景、裁切或配文不会改变动作。effect_visual 写有依据的可见功能结果和画法，明确效果的落点、范围与变化。功能效果图应画出作用发生在何处、如何可见。只有档位、参数、按键或背景色时改用规格或细节图。来源明确显示作用范围时可做区域示意，例如用局部柔和体积热流表现加热，保留主体表面，避免实测色标、无依据的覆盖范围或内部结构。无可见效果则填空字符串。主体图缺少必要的视面、动作状态或效果位置时，用 reference_needs 绑定对应实物图和事实 ID。纯文字规格来源不用作视觉附件。有主体参考时自动图的 prompt 填空字符串，四个画面字段只写拍法、动作与效果，统一称主体，不写品名、颜色、材质、部件清单、标记等外观描述。只有文字资料时，prompt 可补充已确认且画面必需的外观。锁定项的 prompt 原样照录。";
const captionPlanningInstruction = "有已确认资料且有多个可配文图位时，把不同的购买信息分配到多张辅图。整套存在有据且可视化的核心功能时，安排图位直接表现其作用，使用实际操作或有来源的示意。15 或 20 张套图应从成交主视觉到后段细节选取多张合适的图。用 targetLanguage，第一条写简短买家标题，第二条最多补一项说明；规格图按需逐行保留原数值、单位和条件。每条写准确原文、文字区和事实 ID。整套统一左对齐无衬线、白字深炭底、相同字号层级和边距。全局文案用上方留白，分格文案放各格底部。标题讲本图实际画出的操作、效果或购买利益，避免重复部件名和来源注释。保留实物原字。禁字、锁定和用户要求优先，适合纯画面表达时可留空。带字轮播有多组商品尺寸时，在一张 dimension-fit 中对照全部 dimension_groups，逐款绑定实物来源，其他图不重复分配尺寸文案和测量线。";
export const CREATION_MARKETING_CAROUSEL_SIMPLE_INSTRUCTION = `重新策划指定图位。复制 repair_request.targets 对应的 item_id，优先遵守指定图型。每张只用单幅。${shotPlanningInstruction}${captionPlanningInstruction}新增字句只写在 creative_brief.canvas_copy；无新增文字时填空数组。使用已确认事实 ID。参考 accepted_items 的具体动作、视面及证据，为每张图安排独立任务。资料不足时优先返回能可靠完成的图位。只返回 suite_strategy 和 items 的紧凑 JSON。`;
export const CREATION_MARKETING_CAROUSEL_STRATEGY_SCHEMA = object({
  core_buying_reason: string, primary_fact_ids: strings, key_image_ids: strings,
  proposal_kind: { type: "string", enum: ["distinct", "variant"] },
});

export const CREATION_MARKETING_CAROUSEL_INSTRUCTION = `策划完整的电商商品页轮播。先定一个有可核对依据、能影响购买的主张，然后安排前段关键证据。每张图解决一个清楚的购买问题，形成一个可独立展示的文件。15 或 20 张按全部图位编排，从认款、关键成交证据、使用或局部、规格及下单判断中按证据分配。短套合并能一起读懂的信息。位置和数量随资料、平台及用户要求决定。选码、共通规格和到手清单可在同一套内补齐。多套以可独立成立的同级成交主张及真正不同的关键证据区分，允许共享商品识别、选码和基础规格。资料只能支撑同一主张时标记 variant。suite_strategy 的 key_image_ids 按图位顺序列出实际证明主张的图。候选主张仅供选择。
每个 items 按图位顺序填写。creative_brief 包含主要购买问题 buyer_question、单图新增信息 new_information、可见证据 evidence_focus、商品及重点位置 layout。layout_kind 用 single、diptych 或 triptych。单幅 panels 留空，双联和三分图分别给出两格和三格，按正常阅读顺序填写各格的位置、可见状态或动作、支持事实和必要参考序号。每格要有不同的可核对证据，共同回答同一问题。资料不足或小屏难辨时选更少分格。同款在各格使用同一件实际商品及有依据的状态。适合识别的首图优先保持商品醒目，可选择干净白底。严格白底首图保持单幅、纯白和无新增文字。
${captionPlanningInstruction}用 canvas_copy 写独立标题或说明，用各 panels.copy 写对应格文案。无新增文字填空数组。数值、单位与适用条件一同准确呈现。阅读顺序清楚，手机端关键字可读。新增字句仅填在文案字段。仅在尺寸和规格图使用尺寸标线，且要求资料明确测量端点。文字结论与实际实物及示意图各自保持准确，适用的功能示意可说明作用范围。
${shotPlanningInstruction}已有主体参考以 primary_reference_index 为身份依据。layout 只写主体和重点的位置，panels.visual 只写该格的动作、取景或状态。上传序号只填参考图相关字段。
优先原样保留 locked_items，遵守 selected_roles、mandatory_slots、平台和用户指定。使用有据的功能、可售款式和配件。真实功能与示意严格对应已分配事实。若素材不足，能画的独立图优先，不能形成独立有据任务的末尾图位允许缺项，给出实际可用条目。局修时只返回 repair_request.targets 指定条目，全套策略仍须与保留图位一致。仅修策略时 items 为 []。只返回紧凑 JSON。`;

const blockingAt = (plan, index) => list(plan.platformProfile?.slots?.[index]?.constraints).some(({ level }) => level === "blocking");

export function buildCreationMarketingCarouselContext(input, basePlan, referenceImages = []) {
  const count = Number(input.imageCount ?? basePlan.imageCount);
  if (!Number.isInteger(count) || count < 1 || count > MAX_CREATION_MARKETING_IMAGES) throw new Error("AI 营销套图数量必须为 1–20 张。");
  const roles = list(basePlan.referenceImageRoles);
  const primary = roles.find(({ role }) => role === "reference-product")
    || roles.find(({ role, roleManuallyEdited }) => role === "product" && roleManuallyEdited)
    || roles.find(({ role }) => role === "product");
  const insights = basePlan.productInsights || {};
  const sizeGroups = collectMarketingSizeGroups(basePlan, referenceImages.length);
  const { storyboardOpenings, usageScenarios, marketingRecommendations = [], ...facts } = insights;
  const overrides = new Map(list(basePlan.platformItemOverrides).map((entry) => [entry.slotKey, entry]));
  const locked = list(basePlan.items).flatMap((item, index) => item.itemKind === "carousel"
    && (overrides.get(item.slotKey)?.prompt || item.contentAssignment?.kind === "manual" && (item.textPolicy !== "none" || item.role === "atmosphere"))
    && !blockingAt(basePlan, index) ? [{ item_id: item.itemId, image_type: item.imageType, prompt: item.prompt, source_index: index + 1 }] : []);
  const selectedRoles = list(input.selectedRoles);
  const selectedTypes = list(basePlan.items).filter((item) => item.itemKind === "carousel")
    .map(({ slotKey }) => overrides.get(slotKey)?.imageType || null);
  return {
    planning_contract_version: CREATION_MARKETING_CAROUSEL_CONTRACT, task_count: count,
    productName: input.productName, productDescription: input.productDescription, sellingPoints: input.sellingPoints,
    targetLanguage: basePlan.targetLanguage, platform: basePlan.platform, scenario: input.scenario || basePlan.scenario,
    dimensionUnitMode: basePlan.dimensionUnitMode,
    carousel_text_policy: basePlan.platformSetOverrides?.textPolicy === "none" || text(input.carouselTextPolicy) === "none" ? "none"
      : text(input.carouselTextPolicy) === LEGACY_COPY_POLICY ? LEGACY_COPY_POLICY : SCENE_COPY_POLICY,
    visualLanguage: input.visualLanguage || basePlan.visualLanguage, user_supplement: text(input.marketingSupplement),
    dimensionSpecs: formatCreationDimensionSpecsForMode(input.dimensionSpecs || basePlan.dimensionSpecs, basePlan.dimensionUnitMode, basePlan.targetLanguage),
    ...(sizeGroups.length ? { dimension_groups: sizeGroups } : {}),
    restricted_terms: basePlan.platform === "shein" ? CREATION_MARKETING_RESTRICTED_TERMS : [],
    product_insights: { ...facts, marketingRecommendations: marketingRecommendations.map(({ id, factIds }) => ({ id, factIds })) },
    audience_strategy: basePlan.audienceStrategy, sku_subjects: basePlan.skuSubjects,
    reuse_analysis: [true, "true"].includes(input.analysisValidated) && Boolean(insights.confirmedFacts?.length),
    primary_reference_index: referenceImages.length ? Number(primary?.index) || 1 : 0,
    references: referenceImages.map((image, index) => {
      const role = roles.find((entry) => Number(entry.index) === index + 1);
      return { index: index + 1, filename: image.filename || image.name, role: role?.role || "", note: role?.note || "" };
    }),
    allowed_image_types: imageTypes.map(({ imageType, imageTypeLabel, role, textPolicy, scenePolicy }) =>
      ({ image_type: imageType, title: imageTypeLabel, role, textPolicy, scenePolicy })),
    locked_items: locked, selected_roles: selectedRoles,
    ...(selectedTypes.some(Boolean) ? { selected_types: selectedTypes } : {}),
    mandatory_slots: list(basePlan.platformProfile?.slots).flatMap((slot, index) => blockingAt(basePlan, index)
      ? [{ source_index: index + 1, slotKey: slot.slotKey, image_type: slot.imageType, textPolicy: slot.textPolicy,
        scenePolicy: slot.scenePolicy, constraints: slot.constraints }] : []),
  };
}

function normalizeCopy(values, factIds, terms = [], factMap = new Map()) {
  return list(values).flatMap((entry) => {
    const wording = text(entry?.text);
    const supportedFacts = unique(list(entry?.fact_ids).filter((id) => factIds.includes(id)));
    if (!wording || findRestrictedTerm(wording, terms) || hasUnsupportedMarketingClaims(wording, supportedFacts, factMap)) return [];
    return { text: wording, position: text(entry.position), fact_ids: supportedFacts };
  });
}

function normalizeBrief(raw, factIds, selected, type, terms, factMap, { goal, title }) {
  const clean = (value) => removeUnsupportedMarketingClaims(value, factIds, factMap);
  const buyer_question = clean(firstText(raw?.buyer_question, goal));
  const evidence_focus = clean(firstText(raw?.evidence_focus, raw?.effect_visual, raw?.action, raw?.framing, title));
  const new_information = clean(firstText(raw?.new_information, raw?.effect_visual, raw?.action, goal));
  const layout = copyDirections(clean(firstText(raw?.layout, "Follow the framing and subject placement in the prompt.")));
  const rawPanels = list(raw?.panels);
  const layout_kind = firstText(raw?.layout_kind, layoutKinds.find((kind) => panelCounts[kind] === rawPanels.length));
  if (!layoutKinds.includes(layout_kind) || (raw?.panels != null && !Array.isArray(raw.panels)) || rawPanels.length !== panelCounts[layout_kind]) {
    throw new Error("分格数量与所选画面结构不一致。");
  }
  const panels = rawPanels.map((panel) => {
    const panelFacts = unique(list(panel?.fact_ids)).filter((id) => factIds.includes(id));
    const refs = unique(list(panel?.reference_indexes)).filter((index) => selected.includes(index));
    const visual = copyDirections(removeUnsupportedMarketingClaims(panel?.visual, panelFacts, factMap));
    if (!text(panel?.position) || !visual) throw new Error("每个分格须指定位置和可见画面。");
    return { position: text(panel.position), visual, fact_ids: panelFacts, reference_indexes: refs,
      copy: type.textPolicy === "none" ? [] : normalizeCopy(panel.copy, panelFacts, terms, factMap) };
  });
  const normalizeVisual = (value) => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
  if (new Set(panels.map(({ position }) => normalizeVisual(position))).size !== panels.length
    || new Set(panels.map(({ visual }) => normalizeVisual(visual))).size !== panels.length) {
    throw new Error("分格位置或画面重复，请合并或补充不同证据。");
  }
  const canvas_copy = type.textPolicy === "none" ? [] : normalizeCopy(raw?.canvas_copy, factIds, terms, factMap);
  if (["clean-catalog-main", "ownership-atmosphere"].includes(type.imageType) && panels.length) throw new Error("该图型需要单幅画面。");
  const shot = Object.fromEntries(Object.keys(shotProperties).map((field) => [field, clean(raw?.[field])]));
  return { buyer_question, evidence_focus, new_information, layout, layout_kind, ...shot, canvas_copy, panels };
}

function needsSceneCopyCompletion(brief) {
  return brief.panels.length
    ? !brief.canvas_copy.length || brief.panels.some(({ copy }) => !copy.length)
    : brief.canvas_copy.length < 2;
}

const rawSourceReference = /(?:参考(?:图|图片)|\b(?:reference|ref)(?:\s+image)?)\s*#?\s*\d+/iu;
const identityRedescription = /(?:appearance\s+lock|product\s+fidelity|product\s+appearance|subject\s+appearance|商品外观描述|主体外观描述)\s*[:：]/iu;

const captionFallbackTypes = new Set([
  "generic-hero", "target-shopper-resonance", "scene-application", "pain-solution", "selling-point-stack",
  "creator-demo", "comparison-proof", "spec-table", "dimension-fit",
]);

function compilePrompt({ prompt, brief, type, language, useReference, references, itemFacts, restrictedTerms, sceneCopyRequired }) {
  const directives = [prompt, brief.layout, ...brief.panels.map(({ visual }) => visual)];
  if (useReference && directives.some((value) => rawSourceReference.test(value) || identityRedescription.test(value))) {
    throw new Error("请直接使用绑定主体和辅助参考，将上传编号与主体外观描述从画面指令中移除。");
  }
  const placement = (copy) => copy.map(({ text, position }) => [position, JSON.stringify(text)].filter(Boolean).join(" ")).join("\n");
  const textAllowed = brief.canvas_copy.length || brief.panels.some(({ copy }) => copy.length);
  const sceneFallback = sceneCopyRequired
    ? brief.panels.length
      ? "SCENE COPY COMPLETION: Use one shared short headline for this real use scene and one concise supporting sentence for each panel. Each sentence must name that panel’s visible action or a benefit directly supported by the assigned facts. Render assigned wording verbatim; compose and render only missing complementary line(s), do not repeat assigned wording, and keep the action and product clear at mobile size."
      : "SCENE COPY COMPLETION: Render a short target-language headline and one concise supporting sentence. The headline names this scene’s specific use or benefit; the sentence describes the visible action or a benefit directly supported by the assigned facts. Render assigned wording verbatim; compose and render the missing complementary line(s) only, do not repeat assigned wording, and keep both lines clear and mobile-readable without covering the product or key action."
    : "";
  const fallbackCopy = sceneFallback || (!textAllowed && type.textPolicy !== "none" && captionFallbackTypes.has(type.imageType)
    ? [
      "Honor an explicit text-free direction. Otherwise use any exact wording already assigned above. If no wording is assigned, compose and render one short, legible caption in the target language for the specific feature, action or parameter shown.",
      "Base the caption on the result or operation visible in this image and any confirmed facts below. Preserve qualifications and units. Do not invent performance, safety, certification, popularity, price or superiority claims.",
      ...itemFacts.filter(({ kind }) => kind !== "appearance").map(({ text }) => text),
      restrictedTerms.length ? `Avoid these terms in the caption: ${restrictedTerms.join(", ")}.` : "",
    ].filter(Boolean).join("\n") : "");
  const willRenderText = Boolean(textAllowed || fallbackCopy);
  const withoutCopyBan = (value) => willRenderText ? value.replace(/\b(?:no (?:added|new|overlay) (?:text|captions)|(?:do not|don't) add (?:any )?(?:text|captions))\b[.!]?|(?:不添加|不要添加|禁止添加|不加)(?:任何)?(?:新增)?(?:文字|文案)[。！]?/giu, "").trim() : value;
  const directions = (value) => type.textPolicy === "none" ? copyDirections(value) : value;
  const panelDirections = brief.panels.map(({ position, visual, reference_indexes, copy }, index) =>
    [`Panel ${index + 1} (${position}): ${directions(withoutCopyBan(visual))}`,
      reference_indexes.length ? `Follow the applicable evidence in attached image(s) ${reference_indexes.map((ref) => references.indexOf(ref) + 1).join(", ")}.` : "",
      placement(copy)].filter(Boolean).join("\n"));
  return [
    useReference ? CREATION_MARKETING_SUBJECT_BINDING : "",
    type.imageType === "clean-catalog-main" ? CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE : "",
    type.role === "hero" && type.imageType !== "clean-catalog-main" ? "PRODUCT HERO IMAGE: Keep the complete sellable product as the clear single-image subject. Use a clean, uncluttered composition; a white background is preferred when suitable. Do not add words, logos, badges, collages or props that are not included in the product." : "",
    directions(withoutCopyBan(prompt)), `Layout: ${directions(withoutCopyBan(brief.layout))}`,
    panelDirections.length ? `One image with ${panelDirections.length} clearly separated panels. Follow the reading order below.\n${panelDirections.join("\n")}` : "",
    willRenderText ? suiteDesign : "",
    willRenderText ? buildCreationCanvasLanguageInstruction(language) : "",
    textAllowed ? [`Render the assigned wording verbatim within the series text zones. Follow the listed order and use position cues within those zones. Keep original physical markings.\n${placement(brief.canvas_copy)}`.trim(), sceneFallback].filter(Boolean).join("\n") : fallbackCopy,
    type.textPolicy === "none" ? "Keep the canvas free of added words, labels, logos, badges and promotional graphics. Preserve original physical product and packaging markings." : "",
  ].filter(Boolean).join("\n");
}

function normalizeStrategy(value, factMap, terms = []) {
  const primaryFactIds = unique(list(value?.primary_fact_ids));
  const keyImageIds = unique(list(value?.key_image_ids));
  const coreBuyingReason = removeUnsupportedMarketingClaims(value?.core_buying_reason, primaryFactIds, factMap);
  if (terms.some((entry) => findRestrictedTerm(coreBuyingReason, [entry]))) throw new Error("整套策略命中受限词。");
  if (!coreBuyingReason || !primaryFactIds.length || primaryFactIds.some((id) => !factMap.has(id))
    || !keyImageIds.length || keyImageIds.some((id) => !text(id)) || !["distinct", "variant"].includes(value.proposal_kind)) {
    throw new Error("整套策略须有可核对的成交主张、事实和关键图位。");
  }
  return { coreBuyingReason, primaryFactIds, keyImageIds, proposalKind: value.proposal_kind, functionalProofs: [] };
}

function draftImageType(row) {
  const raw = firstText(row?.image_type, row?.imageType, row?.role);
  const key = raw.toLowerCase().replace(/[\s_]+/gu, "-");
  return imageTypes.find(({ imageType, imageTypeLabel }) => imageType === key || imageTypeLabel === raw)
    || imageTypes.find(({ role }) => role === key);
}

export function applyCreationMarketingCarousel(basePlan, payload, { context, referenceImages = [], validateItem, fillMissing = false, sourceIndexes } = {}) {
  const count = context.task_count;
  const primaryIndex = context.primary_reference_index;
  const insights = basePlan.productInsights;
  const conflicts = new Set(list(insights?.conflicts).flatMap(({ factIds }) => list(factIds)));
  const factMap = new Map(list(insights?.confirmedFacts).filter(({ id }) => !conflicts.has(id)).map((fact) => [fact.id, fact]));
  const extras = basePlan.items.filter(({ itemKind }) => itemKind !== "carousel");
  const occupied = new Set(extras.map(({ itemId }) => itemId));
  const defaults = basePlan.items.find(({ itemKind }) => itemKind === "carousel") || {};
  const items = [];
  const removedItems = [];
  const rows = list(payload?.items);
  const groups = sourceIndexes ? [] : list(context.dimension_groups);
  const comparison = groups.length > 1 && context.carousel_text_policy !== "none"
    ? buildSizeComparison(groups, basePlan.targetLanguage) : null;
  const multipleSizes = groups.length > 1 || marketingSizeSourceCount(basePlan.referenceImageRoles) > 1;
  const guardSizes = !sourceIndexes && (multipleSizes || context.carousel_text_policy === "none");
  const canEdit = index => !blockingAt(basePlan, index)
    && !context.locked_items.some(entry => entry.source_index === index + 1);
  const selectedType = index => context.selected_types?.[index]
    || imageTypes.find(type => type.role === (context.selected_roles[index]?.role || context.selected_roles[index]))?.imageType;
  const candidates = comparison ? Array.from({ length: count }, (_, i) => i).filter(index => (index >= 2 || selectedType(index)) && canEdit(index)
    && (!selectedType(index) || selectedType(index) === "dimension-fit")) : [];
  const automaticDetails = candidates.filter(i => !selectedType(i) && draftImageType(rows[i])?.imageType === "detail-macro");
  const comparisonIndex = candidates.find(i => i + 1 === context.size_comparison_slot)
    ?? candidates.find(i => selectedType(i) === "dimension-fit")
    ?? candidates.find(i => draftImageType(rows[i])?.imageType === "dimension-fit")
    ?? candidates.find(i => sizeShot(rows[i]))
    ?? automaticDetails[2]
    ?? candidates.find(i => !rows[i])
    ?? candidates.filter(i => i < 10 && !list(payload?.suite_strategy?.key_image_ids).includes(rows[i]?.item_id)).at(-1)
    ?? candidates.at(-1);
  let suiteStrategy = null;
  let strategyIssue = "";
  try { suiteStrategy = normalizeStrategy(payload?.suite_strategy, factMap, context.restricted_terms); } catch (error) { strategyIssue = error.message; }

  function buildItem(row, index, fallback = false) {
    const table = index === comparisonIndex ? comparison : null;
    if (table) {
      row = {
        item_id: row?.item_id || row?.itemId || "marketing-slot-" + (index + 1),
        image_type: "dimension-fit", title: "多款尺寸对照", marketing_goal: "核对每款商品的实际尺寸",
        fact_ids: unique(groups.flatMap(group => group.factIds)),
        creative_brief: {
          framing: "正面完整取景，按同一比例展示各款实物。", action: "各款依次并排，共用基线。",
          new_information: table.rows.map(values => values.join(" · ")).join("\n"),
          evidence_focus: "各款实物与已核实的尺寸分组逐一对应", layout: "上方商品实拍，下方尺寸对照表。",
          canvas_copy: table.rows.map((values, i) => ({ position: "第 " + (i + 1) + " 行", text: values.join(" · "), fact_ids: groups[i].factIds })),
        },
      };
    } else if (guardSizes && canEdit(index) && (sizeShot(row)
      || draftImageType(row)?.imageType === "dimension-fit" && multipleSizes)) {
      const imageType = selectedType(index);
      const identity = [...factMap.values()].find(fact => fact.kind === "appearance" && fact.referenceIndexes.includes(primaryIndex));
      row = { item_id: row.item_id || row.itemId, image_type: imageType || "ownership-atmosphere",
        fact_ids: identity ? [identity.id] : [], creative_brief: { framing: "以完整商品的体积、真实材质与受光变化呈现使用价值。", layout: "单幅，保留完整主体和环境层次。" } };
    }
    const required = blockingAt(basePlan, index);
    const slot = basePlan.platformProfile?.slots?.[index];
    const locked = context.locked_items.find(({ source_index }) => source_index === index + 1);
    const selected = context.selected_roles[index];
    const selectedRole = selected?.role || selected;
    const rawType = firstText(row?.image_type, row?.imageType, row?.role);
    const rawTypeKey = rawType.toLowerCase().replace(/[\s_]+/gu, "-");
    const typeKey = rawTypeKey === "selling-point-stack" ? "target-shopper-resonance" : rawTypeKey;
    const identifiedType = imageTypes.find(({ imageType, imageTypeLabel }) => imageType === typeKey || imageTypeLabel === rawType)
      || CREATION_PLATFORM_IMAGE_TYPE_REGISTRY[locked?.image_type || (required ? slot.imageType : "")]
      || imageTypes.find(({ role }) => role === selectedRole)
      || imageTypes.find(({ role }) => role === typeKey);
    const type = identifiedType || CREATION_PLATFORM_IMAGE_TYPE_REGISTRY["generic-hero"];
    const rawBrief = row?.creative_brief ?? row?.creativeBrief;
    const rawPrompt = firstText(row?.prompt, row?.image_prompt, row?.imagePrompt, row?.visual_prompt, row?.visualPrompt,
      row?.generation_prompt, row?.generationPrompt, row?.render_prompt, row?.renderPrompt, rawBrief?.prompt, rawBrief?.visual, locked?.prompt,
    );
    const factIds = unique(list(row.fact_ids ?? row.factIds)).filter((id) => factMap.has(id));
    const itemFacts = factIds.map((id) => factMap.get(id));
    const shot = Object.keys(shotProperties).map((field) => removeUnsupportedMarketingClaims(rawBrief?.[field], factIds, factMap)).filter(Boolean).join("\n");
    const hasFramedAction = text(rawBrief?.framing) || text(rawBrief?.action);
    const draftPrompt = primaryIndex && hasFramedAction ? shot : unique([rawPrompt, shot]).filter(Boolean).join("\n");
    const prompt = locked ? rawPrompt : removeUnsupportedMarketingClaims(draftPrompt, factIds, factMap);
    if (!prompt) throw new Error("本图没有可执行的画面提示词。");
    const title = removeUnsupportedMarketingClaims(firstText(row?.title, rawBrief?.evidence_focus, rawBrief?.new_information,
      identifiedType ? `第 ${index + 1} 张 · ${type.imageTypeLabel}` : `第 ${index + 1} 张营销图`), factIds, factMap);
    const goal = removeUnsupportedMarketingClaims(firstText(row?.marketing_goal, row?.marketingGoal, rawBrief?.buyer_question, rawBrief?.new_information, title), factIds, factMap);
    let id = firstText(row?.item_id, row?.itemId, locked?.item_id);
    if (required && slot.imageType !== type.imageType || selectedRole && selectedRole !== type.role) throw new Error("规划未保留平台或用户指定的图型。");
    if (locked && (locked.item_id !== id || locked.image_type !== type.imageType || locked.prompt !== prompt || occupied.has(id))) throw new Error("规划未保留锁定的任务内容。");
    const reserved = (value) => occupied.has(value) || (!locked && context.locked_items.some(({ item_id }) => item_id === value));
    if (!id || reserved(id)) {
      id = `marketing-slot-${index + 1}`;
      while (reserved(id)) id += "-item";
    }
    if (!factIds.length && !fallback && !prompt) throw new Error("本图缺少可执行的商品画面信息。");
    const attributed = Object.fromEntries([["audience", "audienceSegments"], ["selling_point", "sellingPoints"],
      ["pain_point", "painPoints"], ["recommendation", "marketingRecommendations"]].map(([key, source]) => {
      return [source, unique(list(row[`${key}_ids`])).filter((id) =>
        list(insights?.[source]).some((entry) => entry.id === id && list(entry.factIds).every((fact) => factIds.includes(fact))))];
    }));
    const referenceNeeds = list(row.reference_needs).flatMap((need) => {
      if (!need || typeof need !== "object") return [];
      const referenceIndex = need.reference_index ?? need.referenceIndex;
      const suppliedIds = list(need.fact_ids ?? need.factIds);
      const ids = unique(suppliedIds).filter((id) => factIds.includes(id)
        && factMap.get(id)?.referenceIndexes?.includes(referenceIndex));
      return ids.length || !suppliedIds.length ? [{ ...need, fact_ids: ids }] : [];
    });
    const referenceSelection = buildCreationVisualReferenceAssignment({
      item: type, facts: itemFacts, referenceCount: referenceImages.length, primaryIndex,
      referenceImages, referenceImageRoles: basePlan.referenceImageRoles, variantSubjects: basePlan.skuSubjects,
      referenceNeeds: locked ? undefined : referenceNeeds, sizeGroups: table ? groups : [],
    });
    const referenceIndexes = referenceSelection.referenceIndexes;
    const suiteTextFree = context.carousel_text_policy === "none";
    const hardTextFree = type.textPolicy === "none" || required && slot.textPolicy === "none";
    const effectiveType = { ...type, ...(required ? { textPolicy: slot.textPolicy, scenePolicy: slot.scenePolicy, logoPolicy: slot.logoPolicy } : {}),
      ...(suiteTextFree || hardTextFree || type.role === "hero" ? { textPolicy: "none" } : {}) };
    const creativeBrief = locked ? null : normalizeBrief(rawBrief, factIds, referenceIndexes, effectiveType, context.restricted_terms, factMap, { goal, title });
    if (!locked) {
      for (const panel of creativeBrief.panels) {
        panel.reference_indexes = panel.reference_indexes.filter((ref) => ref === primaryIndex
          || panel.fact_ids.some((factId) => factMap.get(factId)?.referenceIndexes?.includes(ref)));
      }
    }
    const normalizeIdentity = (value) => text(value).normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
    if (primaryIndex && !locked) {
      const identity = list(insights?.appearanceLocks).flatMap(({ text, referenceIndexes }) => referenceIndexes?.includes(primaryIndex) ? [text] : []);
      const locks = unique([...identity, ...list(insights?.confirmedFacts).filter(({ kind, referenceIndexes }) =>
        kind === "appearance" && referenceIndexes?.includes(primaryIndex)).map(({ text }) => text)])
        .map(normalizeIdentity).filter((value) => value.length >= 8);
      const visualInstructions = [prompt, creativeBrief.layout, ...creativeBrief.panels.map(({ visual }) => visual)].map(normalizeIdentity);
      if (visualInstructions.some((value) => locks.some((lock) => value.includes(lock)))) {
        throw new Error("画面指令复述了主参考图的外观描述，请直接使用所选主体，只写取景和动作。");
      }
    }
    const sceneCopyRequired = !locked && context.carousel_text_policy !== LEGACY_COPY_POLICY && effectiveType.textPolicy !== "none"
      && isCreationUseSceneTask({ role: effectiveType.role, scenePolicy: effectiveType.scenePolicy })
      && needsSceneCopyCompletion(creativeBrief);
    const separateSizes = groups.length > 1 && !required && !locked && !table;
    const finalPrompt = table ? sizeComparisonPrompt(table, referenceIndexes) : locked ? prompt : compilePrompt({ prompt, brief: creativeBrief, type: effectiveType, language: basePlan.targetLanguage,
      useReference: primaryIndex > 0, references: referenceIndexes,
      itemFacts: separateSizes ? itemFacts.filter(fact => !groups.some(group => group.factIds.includes(fact.id))) : itemFacts,
      restrictedTerms: context.restricted_terms, sceneCopyRequired });
    const referenceSources = unique(itemFacts.flatMap(({ referenceIndexes }) => referenceIndexes)).map((ref) => ({
      index: ref, note: itemFacts.filter((fact) => fact.referenceIndexes.includes(ref)).map(({ text }) => text).join("；"),
    }));
    return {
      ...effectiveType, ...(required ? { required: slot.required, constraints: structuredClone(slot.constraints), sourceIds: slot.sourceIds } : {}),
      itemId: id, slotKey: required ? slot.slotKey : id, slotIndex: items.length + 1, itemKind: "carousel", title,
      prompt: separateSizes ? finalPrompt + "\nKeep all added product measurements and sizing graphics off this image." : finalPrompt,
      ratio: (required ? slot.ratio : "") || defaults.ratio || basePlan.platformSetOverrides?.ratio || "1:1",
      resolutionTier: defaults.resolutionTier || "1K", targetLanguage: basePlan.targetLanguage, enabled: true,
      referenceSelection, recommendationSource: "ai-marketing",
      marketingAssignment: {
        ...(table ? { sizeComparison: table } : {}),
        contractVersion: CREATION_MARKETING_CAROUSEL_CONTRACT, primaryReferenceIndex: primaryIndex,
        subjectFromReference: Boolean(primaryIndex && !locked), goal, creativeBrief, authoredPrompt: prompt,
        sourceIndex: index + 1, ...(sceneCopyRequired ? { sceneCopyNeedsFill: true } : {}), audienceIds: attributed.audienceSegments, sellingPointIds: attributed.sellingPoints,
        painPointIds: attributed.painPoints, recommendationIds: attributed.marketingRecommendations, factIds, referenceIndexes,
      },
      contentAssignment: { taskKey: id, kind: "marketing", role: type.role, imageType: type.imageType, title, summary: goal, factIds,
        sellingPointIds: attributed.sellingPoints, painPointIds: attributed.painPoints, format: type.composition, referenceSources },
    };
  }

  const accept = (item) => {
    const validation = validateCreationPlatformPlan({ items: [item] });
    if (!validation.isValid) throw new Error(validation.errors.map(({ message }) => message).join("；"));
    validateItem?.(item);
    occupied.add(item.itemId);
    items.push(item);
  };
  const draftIds = new Set(rows.map((row) => firstText(row?.item_id, row?.itemId)).filter(Boolean));
  for (let index = 0; index < Math.max(count, rows.length); index += 1) {
    if (sourceIndexes && !sourceIndexes.has(index + 1)) continue;
    const row = rows[index];
    try {
      if (index >= count) throw new Error("图位超出所选张数。");
      if (!row && index !== comparisonIndex) {
        if (fillMissing) throw new Error("模型遗漏此图位。");
        if (blockingAt(basePlan, index) || context.locked_items.some(({ source_index }) => source_index === index + 1)) throw new Error("模型遗漏必需图位。");
        continue;
      }
      accept(buildItem(row, index));
    } catch (error) {
      if (fillMissing && index < count) {
        const fallback = buildCreationMarketingFallbackDraft(basePlan, context, index);
        if (!context.locked_items.some(({ source_index }) => source_index === index + 1)) {
          while (draftIds.has(fallback.item_id) || occupied.has(fallback.item_id)) fallback.item_id += "-fallback";
        }
        accept(buildItem(fallback, index, true));
        continue;
      }
      removedItems.push({ sourceIndex: index + 1, itemId: text(row?.item_id), title: text(row?.title) || `第 ${index + 1} 张`, reason: error.message });
    }
  }
  const carousel = [...items];
  items.push(...extras.map((item, index) => ({ ...item, slotIndex: carousel.length + index + 1 })));
  const counts = resolveCreationPlanCounts({ items });
  const validation = validateCreationPlatformPlan({ items });
  return {
    ...basePlan, ...counts, items, slots: carousel, promptPlanningMode: "ai-batch",
    selectedRoles: carousel.map(({ role }) => role),
    platformSetOverrides: { ...basePlan.platformSetOverrides, imageCount: counts.imageCount },
    validation, errors: validation.errors, canGenerate: validation.isValid,
    marketingPlan: { contractVersion: CREATION_MARKETING_CAROUSEL_CONTRACT, carouselTextPolicy: context.carousel_text_policy, suiteStrategy, strategyIssue,
      validation: { requestedCount: count, returnedCount: rows.length, acceptedCount: carousel.length,
        missingCount: Array.from({ length: count }, (_, index) => rows[index]).filter((row) => !row).length, removedItems }, duplicateRisks: [] },
    warnings: list(basePlan.warnings).filter(({ code }) => !/^suite-|^item-missing-evidence$|^image-count-extension-limited$|^creation-prompt-budget$/u.test(code)),
  };
}

function buildCreationMarketingFallbackDraft(plan, context, index) {
  const locked = context.locked_items.find(({ source_index }) => source_index === index + 1);
  const required = context.mandatory_slots.find(({ source_index }) => source_index === index + 1);
  const selected = context.selected_roles[index];
  const local = plan.items.filter(({ itemKind }) => itemKind === "carousel")[index];
  const imageType = locked?.image_type || required?.image_type
    || imageTypes.find(({ role }) => role === (selected?.role || selected))?.imageType
    || local?.imageType || "detail-macro";
  const type = CREATION_PLATFORM_IMAGE_TYPE_REGISTRY[imageType];
  const shots = [
    "使用正面视角清楚拍摄完整商品", "斜侧取景，突出商品和承托面的关系", "近摄参考图中可见的细节与质感",
    "以自然光呈现商品的摆放或使用场景", "使用俯拍构图，留出自然的画面空间", "从较低机位展示商品的轮廓和比例",
  ];
  const product = [context.productName, context.productDescription, ...list(plan.sellingPoints)].map(text).filter(Boolean).join("。 ");
  const prompt = [product && "商品资料：" + product, context.user_supplement,
    "图型：" + (type?.imageTypeLabel || "商品展示图") + "。" + shots[index % shots.length] + "。",
    "有参考图片时按所附实物呈现商品，按当前资料构图。",
  ].filter(Boolean).join("\n");
  return { item_id: locked?.item_id || ("marketing-fallback-" + (index + 1)), image_type: imageType,
    prompt: locked?.prompt || prompt, fact_ids: [], creative_brief: { layout_kind: "single", panels: [] } };
}
