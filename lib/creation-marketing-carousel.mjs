import { CREATION_PLATFORM_IMAGE_TYPE_REGISTRY } from "./creation-platform-policies.mjs";
import { buildCreationCanvasLanguageInstruction, CREATION_MARKETING_SUBJECT_BINDING } from "./creation-generation-parameters.mjs";
import { validateCreationPlatformPlan } from "./creation-platform-resolver.mjs";
import { formatCreationDimensionSpecsForMode } from "./creation-planner.mjs";
import { resolveCreationPlanCounts } from "./creation-plan-counts.mjs";
import { buildCreationVisualReferenceAssignment } from "./creation-reference-labels.mjs";
import { CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE } from "./creation-suite-content-plan.mjs";
import {
  CREATION_MARKETING_ITEMS_SCHEMA, CREATION_MARKETING_RESTRICTED_TERMS, findRestrictedTerm,
  MAX_CREATION_MARKETING_IMAGES,
} from "./creation-marketing-plan.mjs";

export const CREATION_MARKETING_CAROUSEL_CONTRACT = 39;
const text = (value) => typeof value === "string" ? value.trim() : "";
const firstText = (...values) => values.map(text).find(Boolean) || "";
const list = (value) => Array.isArray(value) ? value : [];
const unique = (values) => [...new Set(values)];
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
const captionPlanningInstruction = "有已确认资料且有多个可配文图位时，把不同的购买信息分配到多张辅图。整套存在有据且可视化的核心功能时，安排图位直接表现其作用，使用实际操作或有来源的示意。15 或 20 张套图应从成交主视觉到后段细节选取多张合适的图。用 targetLanguage，第一条写简短买家标题，第二条最多补一项说明；规格图按需逐行保留原数值、单位和条件。每条写准确原文、文字区和事实 ID。整套统一左对齐无衬线、白字深炭底、相同字号层级和边距。全局文案用上方留白，分格文案放各格底部。标题讲本图实际画出的操作、效果或购买利益，避免重复部件名和来源注释。保留实物原字。禁字、锁定和用户要求优先，适合纯画面表达时可留空。";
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
  const { storyboardOpenings, usageScenarios, marketingRecommendations = [], ...facts } = insights;
  const locked = list(basePlan.items).flatMap((item, index) => item.itemKind === "carousel"
    && item.contentAssignment?.kind === "manual" && (item.textPolicy !== "none" || item.role === "atmosphere")
    && !blockingAt(basePlan, index) ? [{ item_id: item.itemId, image_type: item.imageType, prompt: item.prompt, source_index: index + 1 }] : []);
  return {
    planning_contract_version: CREATION_MARKETING_CAROUSEL_CONTRACT, task_count: count,
    productName: input.productName, productDescription: input.productDescription, sellingPoints: input.sellingPoints,
    targetLanguage: basePlan.targetLanguage, platform: basePlan.platform, scenario: input.scenario || basePlan.scenario,
    dimensionUnitMode: basePlan.dimensionUnitMode,
    visualLanguage: input.visualLanguage || basePlan.visualLanguage, user_supplement: text(input.marketingSupplement),
    dimensionSpecs: formatCreationDimensionSpecsForMode(input.dimensionSpecs || basePlan.dimensionSpecs, basePlan.dimensionUnitMode, basePlan.targetLanguage),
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
    locked_items: locked, selected_roles: list(input.selectedRoles),
    mandatory_slots: list(basePlan.platformProfile?.slots).flatMap((slot, index) => blockingAt(basePlan, index)
      ? [{ source_index: index + 1, slotKey: slot.slotKey, image_type: slot.imageType, textPolicy: slot.textPolicy,
        scenePolicy: slot.scenePolicy, constraints: slot.constraints }] : []),
  };
}

function normalizeCopy(values, factIds, terms = []) {
  return list(values).flatMap((entry) => {
    const wording = text(entry?.text);
    if (!wording || findRestrictedTerm(wording, terms)) return [];
    return { text: wording, position: text(entry.position),
      fact_ids: unique(list(entry.fact_ids).filter((id) => factIds.includes(id))) };
  });
}

function normalizeBrief(raw, factIds, selected, type, terms, { goal, title }) {
  const buyer_question = firstText(raw?.buyer_question, goal);
  const evidence_focus = firstText(raw?.evidence_focus, raw?.effect_visual, raw?.action, raw?.framing, title);
  const new_information = firstText(raw?.new_information, raw?.effect_visual, raw?.action, goal);
  const layout = firstText(raw?.layout, "Follow the framing and subject placement in the prompt.");
  const rawPanels = list(raw?.panels);
  const layout_kind = firstText(raw?.layout_kind, layoutKinds.find((kind) => panelCounts[kind] === rawPanels.length));
  if (!layoutKinds.includes(layout_kind) || (raw?.panels != null && !Array.isArray(raw.panels)) || rawPanels.length !== panelCounts[layout_kind]) {
    throw new Error("分格数量与所选画面结构不一致。");
  }
  const panels = rawPanels.map((panel) => {
    const panelFacts = unique(list(panel?.fact_ids));
    const refs = unique(list(panel?.reference_indexes));
    if (!text(panel?.position) || !text(panel.visual) || !panelFacts.length || panelFacts.some((id) => !factIds.includes(id))
      || !Array.isArray(panel.reference_indexes) || refs.some((index) => !selected.includes(index))) {
      throw new Error("每个分格须指定位置、可见证据、有效事实和已选参考。");
    }
    return { position: text(panel.position), visual: text(panel.visual), fact_ids: panelFacts, reference_indexes: refs,
      copy: type.textPolicy === "none" ? [] : normalizeCopy(panel.copy, panelFacts, terms) };
  });
  const normalizeVisual = (value) => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
  if (new Set(panels.map(({ position }) => normalizeVisual(position))).size !== panels.length
    || new Set(panels.map(({ visual }) => normalizeVisual(visual))).size !== panels.length) {
    throw new Error("分格位置或画面重复，请合并或补充不同证据。");
  }
  const canvas_copy = type.textPolicy === "none" ? [] : normalizeCopy(raw?.canvas_copy, factIds, terms);
  if (["clean-catalog-main", "ownership-atmosphere"].includes(type.imageType) && panels.length) throw new Error("该图型需要单幅画面。");
  const shot = Object.fromEntries(Object.keys(shotProperties).map((field) => [field, text(raw?.[field])]));
  return { buyer_question, evidence_focus, new_information, layout, layout_kind, ...shot, canvas_copy, panels };
}

const rawSourceReference = /(?:参考(?:图|图片)|\b(?:reference|ref)(?:\s+image)?)\s*#?\s*\d+/iu;
const identityRedescription = /(?:appearance\s+lock|product\s+fidelity|product\s+appearance|subject\s+appearance|商品外观描述|主体外观描述)\s*[:：]/iu;

const captionFallbackTypes = new Set([
  "generic-hero", "target-shopper-resonance", "scene-application", "pain-solution", "selling-point-stack",
  "creator-demo", "comparison-proof", "spec-table", "dimension-fit",
]);

function compilePrompt({ prompt, brief, type, language, useReference, references, itemFacts, restrictedTerms }) {
  const directives = [prompt, brief.layout, ...brief.panels.map(({ visual }) => visual)];
  if (useReference && directives.some((value) => rawSourceReference.test(value) || identityRedescription.test(value))) {
    throw new Error("请直接使用绑定主体和辅助参考，将上传编号与主体外观描述从画面指令中移除。");
  }
  const placement = (copy) => copy.map(({ text, position }) => [position, JSON.stringify(text)].filter(Boolean).join(" ")).join("\n");
  const textAllowed = brief.canvas_copy.length || brief.panels.some(({ copy }) => copy.length);
  const withoutCopyBan = (value) => textAllowed ? value.replace(/\b(?:no (?:added|new|overlay) (?:text|captions)|(?:do not|don't) add (?:any )?(?:text|captions))\b[.!]?|(?:不添加|不要添加|禁止添加|不加)(?:任何)?(?:新增)?(?:文字|文案)[。！]?/giu, "").trim() : value;
  const fallbackCopy = !textAllowed && type.textPolicy !== "none" && captionFallbackTypes.has(type.imageType)
    ? [
      "Honor an explicit text-free direction. Otherwise use any exact wording already assigned above. If no wording is assigned, compose and render one short, legible caption in the target language for the specific feature, action or parameter shown.",
      "Base the caption on the result or operation visible in this image and any confirmed facts below. Preserve qualifications and units.",
      ...itemFacts.filter(({ kind }) => kind !== "appearance").map(({ text }) => text),
      restrictedTerms.length ? `Avoid these terms in the caption: ${restrictedTerms.join(", ")}.` : "",
    ].filter(Boolean).join("\n") : "";
  const panelDirections = brief.panels.map(({ position, visual, reference_indexes, copy }, index) =>
    [`Panel ${index + 1} (${position}): ${withoutCopyBan(visual)}`,
      reference_indexes.length ? `Follow the applicable evidence in attached image(s) ${reference_indexes.map((ref) => references.indexOf(ref) + 1).join(", ")}.` : "",
      placement(copy)].filter(Boolean).join("\n"));
  return [
    useReference ? CREATION_MARKETING_SUBJECT_BINDING : "",
    type.imageType === "clean-catalog-main" ? CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE : "",
    withoutCopyBan(prompt), `Layout: ${withoutCopyBan(brief.layout)}`,
    panelDirections.length ? `One image with ${panelDirections.length} clearly separated panels. Follow the reading order below.\n${panelDirections.join("\n")}` : "",
    textAllowed || fallbackCopy ? suiteDesign : "",
    textAllowed || fallbackCopy ? buildCreationCanvasLanguageInstruction(language) : "",
    textAllowed
      ? `Render the assigned wording verbatim within the series text zones. Follow the listed order and use position cues within those zones. Keep original physical markings.\n${placement(brief.canvas_copy)}`.trim()
      : type.textPolicy === "none" ? "Keep the canvas free of added words, labels and badges. Preserve physical markings." : fallbackCopy,
  ].filter(Boolean).join("\n");
}

function normalizeStrategy(value, factMap) {
  const primaryFactIds = unique(list(value?.primary_fact_ids));
  const keyImageIds = unique(list(value?.key_image_ids));
  const coreBuyingReason = text(value?.core_buying_reason);
  if (!coreBuyingReason || !primaryFactIds.length || primaryFactIds.some((id) => !factMap.has(id))
    || !keyImageIds.length || keyImageIds.some((id) => !text(id)) || !["distinct", "variant"].includes(value.proposal_kind)) {
    throw new Error("整套策略须有可核对的成交主张、事实和关键图位。");
  }
  return { coreBuyingReason, primaryFactIds, keyImageIds, proposalKind: value.proposal_kind, functionalProofs: [] };
}

export function applyCreationMarketingCarousel(basePlan, payload, { context, referenceImages = [], validateItem } = {}) {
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
  let suiteStrategy = null;
  let strategyIssue = "";
  try { suiteStrategy = normalizeStrategy(payload?.suite_strategy, factMap); } catch (error) { strategyIssue = error.message; }

  function buildItem(row, index) {
    const required = blockingAt(basePlan, index);
    const slot = basePlan.platformProfile?.slots?.[index];
    const locked = context.locked_items.find(({ source_index }) => source_index === index + 1);
    const selected = context.selected_roles[index];
    const selectedRole = selected?.role || selected;
    const rawType = firstText(row?.image_type, row?.imageType, row?.role);
    const typeKey = rawType.toLowerCase().replace(/[\s_]+/gu, "-");
    const identifiedType = imageTypes.find(({ imageType, imageTypeLabel }) => imageType === typeKey || imageTypeLabel === rawType)
      || CREATION_PLATFORM_IMAGE_TYPE_REGISTRY[locked?.image_type || (required ? slot.imageType : "")]
      || imageTypes.find(({ role }) => role === selectedRole)
      || imageTypes.find(({ role }) => role === typeKey);
    const type = identifiedType || CREATION_PLATFORM_IMAGE_TYPE_REGISTRY["generic-hero"];
    const rawBrief = row?.creative_brief ?? row?.creativeBrief;
    const rawPrompt = firstText(row?.prompt, row?.image_prompt, row?.imagePrompt, row?.visual_prompt, row?.visualPrompt,
      row?.generation_prompt, row?.generationPrompt, row?.render_prompt, row?.renderPrompt, rawBrief?.prompt, rawBrief?.visual, locked?.prompt,
    );
    const shot = Object.keys(shotProperties).map((field) => text(rawBrief?.[field])).filter(Boolean).join("\n");
    const hasFramedAction = text(rawBrief?.framing) || text(rawBrief?.action);
    const prompt = locked ? rawPrompt : primaryIndex && hasFramedAction ? shot : unique([rawPrompt, shot]).filter(Boolean).join("\n");
    if (!prompt) throw new Error("本图没有可执行的画面提示词。");
    const title = firstText(row?.title, rawBrief?.evidence_focus, rawBrief?.new_information,
      identifiedType ? `第 ${index + 1} 张 · ${type.imageTypeLabel}` : `第 ${index + 1} 张营销图`);
    const goal = firstText(row?.marketing_goal, row?.marketingGoal, rawBrief?.buyer_question, rawBrief?.new_information, title);
    let id = firstText(row?.item_id, row?.itemId, locked?.item_id);
    if (required && slot.imageType !== type.imageType || selectedRole && selectedRole !== type.role) throw new Error("规划未保留平台或用户指定的图型。");
    if (locked && (locked.item_id !== id || locked.image_type !== type.imageType || locked.prompt !== prompt || occupied.has(id))) throw new Error("规划未保留锁定的任务内容。");
    const reserved = (value) => occupied.has(value) || (!locked && context.locked_items.some(({ item_id }) => item_id === value));
    if (!id || reserved(id)) {
      id = `marketing-slot-${index + 1}`;
      while (reserved(id)) id += "-item";
    }
    const factIds = unique(list(row.fact_ids ?? row.factIds)).filter((id) => factMap.has(id));
    if (!factIds.length) throw new Error("本图缺少已确认且无冲突的商品事实。");
    const itemFacts = factIds.map((id) => factMap.get(id));
    const attributed = Object.fromEntries([["audience", "audienceSegments"], ["selling_point", "sellingPoints"],
      ["pain_point", "painPoints"], ["recommendation", "marketingRecommendations"]].map(([key, source]) => {
      return [source, unique(list(row[`${key}_ids`])).filter((id) =>
        list(insights?.[source]).some((entry) => entry.id === id && list(entry.factIds).every((fact) => factIds.includes(fact))))];
    }));
    const referenceSelection = buildCreationVisualReferenceAssignment({
      item: type, facts: itemFacts, referenceCount: referenceImages.length, primaryIndex,
      referenceImages, referenceImageRoles: basePlan.referenceImageRoles, variantSubjects: basePlan.skuSubjects,
      referenceNeeds: locked ? undefined : row.reference_needs ?? [],
    });
    const referenceIndexes = referenceSelection.referenceIndexes;
    const effectiveType = { ...type, ...(required ? { textPolicy: slot.textPolicy, scenePolicy: slot.scenePolicy, logoPolicy: slot.logoPolicy } : {}) };
    const creativeBrief = locked ? null : normalizeBrief(rawBrief, factIds, referenceIndexes, effectiveType, context.restricted_terms, { goal, title });
    if (!locked && creativeBrief.panels.some((panel) => panel.reference_indexes.some((ref) => ref !== primaryIndex
      && !panel.fact_ids.some((factId) => factMap.get(factId).referenceIndexes.includes(ref))))) {
      throw new Error("分格的参考图须支持该格的事实。");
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
    const finalPrompt = locked ? prompt : compilePrompt({ prompt, brief: creativeBrief, type: effectiveType, language: basePlan.targetLanguage,
      useReference: primaryIndex > 0, references: referenceIndexes, itemFacts, restrictedTerms: context.restricted_terms });
    const referenceSources = unique(itemFacts.flatMap(({ referenceIndexes }) => referenceIndexes)).map((ref) => ({
      index: ref, note: itemFacts.filter((fact) => fact.referenceIndexes.includes(ref)).map(({ text }) => text).join("；"),
    }));
    return {
      ...effectiveType, ...(required ? { required: slot.required, constraints: structuredClone(slot.constraints), sourceIds: slot.sourceIds } : {}),
      itemId: id, slotKey: required ? slot.slotKey : id, slotIndex: items.length + 1, itemKind: "carousel", title, prompt: finalPrompt,
      ratio: (required ? slot.ratio : "") || defaults.ratio || basePlan.platformSetOverrides?.ratio || "1:1",
      resolutionTier: defaults.resolutionTier || "1K", targetLanguage: basePlan.targetLanguage, enabled: true,
      referenceSelection, recommendationSource: "ai-marketing",
      marketingAssignment: {
        contractVersion: CREATION_MARKETING_CAROUSEL_CONTRACT, primaryReferenceIndex: primaryIndex,
        subjectFromReference: Boolean(primaryIndex && !locked), goal, creativeBrief, authoredPrompt: prompt,
        sourceIndex: index + 1, audienceIds: attributed.audienceSegments, sellingPointIds: attributed.sellingPoints,
        painPointIds: attributed.painPoints, recommendationIds: attributed.marketingRecommendations, factIds, referenceIndexes,
      },
      contentAssignment: { taskKey: id, kind: "marketing", role: type.role, imageType: type.imageType, title, summary: goal, factIds,
        sellingPointIds: attributed.sellingPoints, painPointIds: attributed.painPoints, format: type.composition, referenceSources },
    };
  }

  for (let index = 0; index < Math.max(count, rows.length); index += 1) {
    const row = rows[index];
    try {
      if (index >= count) throw new Error("图位超出所选张数。");
      if (!row) {
        if (blockingAt(basePlan, index) || context.locked_items.some(({ source_index }) => source_index === index + 1)) throw new Error("模型遗漏必需图位。");
        continue;
      }
      const item = buildItem(row, index);
      const validation = validateCreationPlatformPlan({ items: [item] });
      if (!validation.isValid) throw new Error(validation.errors.map(({ message }) => message).join("；"));
      validateItem?.(item);
      occupied.add(item.itemId);
      items.push(item);
    } catch (error) {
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
    marketingPlan: { contractVersion: CREATION_MARKETING_CAROUSEL_CONTRACT, suiteStrategy, strategyIssue,
      validation: { requestedCount: count, returnedCount: rows.length, acceptedCount: carousel.length,
        missingCount: Array.from({ length: count }, (_, index) => rows[index]).filter((row) => !row).length, removedItems }, duplicateRisks: [] },
    warnings: list(basePlan.warnings).filter(({ code }) => !/^suite-|^item-missing-evidence$|^image-count-extension-limited$|^creation-prompt-budget$/u.test(code)),
  };
}
