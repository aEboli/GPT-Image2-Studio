export const CREATION_MARKETING_CAROUSEL_REVIEW_CONTRACT = 39;
const SHARED_TYPES = new Set(["clean-catalog-main", "dimension-fit", "spec-table", "in-box"]);
const PANEL_COUNTS = new Map([["single", 0], ["diptych", 2], ["triptych", 3]]);
const list = (value) => Array.isArray(value) ? value : [];
const text = (value) => typeof value === "string" ? value.trim() : "";
const ids = (value) => [...new Set(list(value).map(text).filter(Boolean))];
const entries = (value) => Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
const key = (value) => text(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const intersects = (left, right) => left.some((value) => right.includes(value));
const covers = (left, right) => right.every((value) => left.includes(value));
const sameSet = (left, right) => left.length > 0 && covers(left, right) && covers(right, left);
const briefOf = (item) => item.marketingAssignment?.creativeBrief || {};
const sourceOf = (item) => item.marketingAssignment?.sourceIndex ?? item.slotIndex ?? 0;
const itemFacts = (item) => ids(item.marketingAssignment?.factIds);
const strategyOf = (plan) => plan.marketingPlan?.suiteStrategy;
const keyImageIdsOf = (strategy) => ids(strategy?.keyImageIds ?? strategy?.key_image_ids);
const carouselOf = (plan) => list(plan.items).filter((item) => item?.itemKind === "carousel" && !item.evidenceBlocked);
const lockedSet = (items) => new Set([...items].map((item) => typeof item === "string" ? item : item?.item_id ?? item?.itemId));
const protectedItem = (item, locked) => locked.has(item.itemId) || list(item.constraints).some((rule) => rule.level === "blocking");
const authoredOf = (item) => {
  const authored = text(item.marketingAssignment?.authoredPrompt);
  return authored && text(item.prompt).includes(authored) ? authored : text(item.prompt);
};

function terms(value) {
  const words = text(value).normalize("NFKC").toLowerCase().match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu) || [];
  return new Set(words.flatMap((word) => /^\p{Script=Han}{2,}$/u.test(word)
    ? Array.from({ length: word.length - 1 }, (_, index) => word.slice(index, index + 2)) : [word]));
}

function similar(left, right) {
  const a = key(left);
  const b = key(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const leftTerms = terms(left);
  const rightTerms = terms(right);
  const shared = [...leftTerms].filter((term) => rightTerms.has(term)).length;
  return shared >= 3 && shared / (leftTerms.size + rightTerms.size - shared) >= 0.7;
}

function copyEntries(brief) {
  return [...entries(brief.canvas_copy), ...list(brief.panels).flatMap((panel) => entries(panel?.copy ?? panel?.canvas_copy))];
}

function visualOf(item) {
  const brief = briefOf(item);
  let prompt = authoredOf(item);
  for (const copy of copyEntries(brief)) {
    const label = text(copy?.text);
    if (label) prompt = prompt.replaceAll(label, "");
  }
  return {
    itemId: item.itemId, sourceIndex: sourceOf(item), factIds: itemFacts(item),
    buyerQuestion: text(brief.buyer_question), evidence: text(brief.evidence_focus),
    information: text(brief.new_information), action: text(brief.action),
    framing: text(brief.framing), effect: text(brief.effect_visual),
    panels: list(brief.panels).map((panel) => text(panel?.visual)).filter(Boolean),
    prompt: prompt.slice(0, 1200),
  };
}

function sameVisualEvidence(left, right) {
  if (left.panels.length || right.panels.length) {
    return left.panels.length === right.panels.length
      && left.panels.every((visual) => right.panels.some((other) => similar(visual, other)))
      && right.panels.every((visual) => left.panels.some((other) => similar(visual, other)));
  }
  return similar(left.prompt, right.prompt) || similar(left.action, right.action);
}

function repeatsTask(left, right) {
  const sameEvidence = similar(left.evidence, right.evidence);
  const sameInformation = similar(left.information, right.information);
  if (!left.panels.length && !right.panels.length && similar(left.action, right.action)
    && similar(left.framing, right.framing) && ((!left.effect && !right.effect) || similar(left.effect, right.effect))) return true;
  if (!intersects(left.factIds, right.factIds)) {
    return sameEvidence && sameInformation && sameVisualEvidence(left, right);
  }
  if (!left.panels.length && !right.panels.length && sameSet(left.factIds, right.factIds)
    && key(left.prompt) && key(left.prompt) === key(right.prompt)) return true;
  if (!left.panels.length && !right.panels.length && similar(left.buyerQuestion, right.buyerQuestion) && sameEvidence && sameInformation) return true;
  return (sameEvidence || sameInformation) && sameVisualEvidence(left, right);
}

function isSharedSupport(item, keyIds, primaryFactIds) {
  const brief = briefOf(item);
  if (keyIds.includes(item.itemId) && intersects(itemFacts(item), primaryFactIds)) return false;
  return SHARED_TYPES.has(item.imageType) || item.imageType === "generic-hero" && sourceOf(item) === 1
    && !text(brief.effect_visual) && !list(brief.panels).length
    && (!brief.visual_form || brief.visual_form === "product-photograph") && !copyEntries(brief).length;
}

export function summarizeCreationMarketingCarousel(plan, lockedItems = []) {
  const locked = lockedSet(lockedItems);
  const strategy = strategyOf(plan);
  const keyIds = keyImageIdsOf(strategy);
  const primaryFactIds = ids(strategy?.primaryFactIds);
  const images = carouselOf(plan).filter((item) => !protectedItem(item, locked) && !isSharedSupport(item, keyIds, primaryFactIds)).map(visualOf);
  return {
    coreBuyingReason: text(strategy?.coreBuyingReason),
    primaryFactIds,
    proposalKind: text(strategy?.proposalKind ?? strategy?.proposal_kind),
    functionalEvidence: list(strategy?.functionalProofs).map((proof) => text(proof?.visualEvidence)).filter(Boolean),
    keyImages: images.filter((image) => keyIds.includes(image.itemId)),
    images,
  };
}

export function creationMarketingCarouselReviewContext(direction) {
  return {
    core_buying_reason: direction.coreBuyingReason,
    primary_fact_ids: direction.primaryFactIds,
    proposal_kind: direction.proposalKind,
    functional_evidence: direction.functionalEvidence,
    key_images: direction.keyImages.map(({ itemId, sourceIndex, buyerQuestion, evidence, information, action, factIds, panels }) => ({
      item_id: itemId, source_index: sourceIndex, buyer_question: buyerQuestion, evidence, new_information: information,
      action, fact_ids: factIds, panels,
    })),
  };
}

function layoutPanelCount(layout) {
  if (/三分|三联|三区|三格|上大下二|triptych|\b(?:three|3)[ -](?:panel|way|column)/iu.test(layout)) return 3;
  if (/双联|两格|双栏|两栏|二分|diptych|\b(?:two|2)[ -](?:panel|way|column)/iu.test(layout)) return 2;
  if (/\b(?:single|one[ -]panel)\b|单图|单画面|单幅/iu.test(layout)) return 0;
  return undefined;
}

const QUOTED = /"(?:\\.|[^"\\])*"|“[^”]*”|「[^」]*」|『[^』]*』|«[^»]*»|‘[^’]*’|(?<!\p{L})'[^'\n]+'(?!\p{L})/gu;
const CLAUSES = /(?:[^。！？；;!?\n.,，]|(?<=\d)[.,](?=\d))+/gu;
const NEGATED = /不要|不得|禁止|无需|不(?:添加|加字|显示|展示|渲染|使用|宣称|是|支持|具备)|\b(?:not|don't|never|no|without|avoid|omit)\b|\bne pas\b/iu;
const MARKING = /(?:实物|原有|原印|包装原有)[^。；\n]{0,10}(?:印字|文字|标记|刻度|读数|标签)|\b(?:existing|original|physical|factory[- ]printed|molded|engraved|embossed)\s+(?:product\s+|packaging\s+)?(?:marks?|markings|lettering|labels?|text|digits|logo|scale|readout)\b/iu;
const NEW_COPY = /(?:新增|另加|额外)(?:的)?\s*(?:文案|文字|标题|角标|标签)|\b(?:add|overlay|insert|place)\s+(?:a\s+)?(?:new|extra|additional|separate)\s+(?:headline|caption|badge|text|label)\b/iu;
const COPY_FIELD = /(?:画布(?:文案|文字)|标题文案|新增(?:文案|文字)|(?:顶部|底部|左侧|右侧|主|副)?标题|标签文案|角标文案|\b(?:canvas (?:copy|text)|overlay (?:copy|text)|text overlay|on-image (?:copy|text)|headline|caption|badge|label))\s*[:：]\s*(\S.*)/iu;
const COPY_ACTION = /(?:加上|添加|写上|排上|印上|叠加|加字|用字|标注|配字|配文|写明|绘制)[^。；\n]{0,20}(?:文字|文案|标题|字幕|角标|标签|标语)|(?:配字|配文|写上|标注)\s*[:：]?\s*[“"「『«]|\b(?:add|overlay|insert|typeset|write|render|print|display|place)\b[^.;\n]{0,32}\b(?:a headline|headline|caption|badge|overlay text|on-image text|marketing copy|visible text|text reading|text saying|label(?:s)? (?:reading|saying))\b/iu;

function positiveClauses(value) {
  // Mask quoted wording while splitting and checking instruction negation.
  const matches = [...text(value).matchAll(QUOTED)];
  const masked = text(value).replace(QUOTED, (_, index) => `\u0001${index}\u0002`);
  const quotes = new Map(matches.map(({ 0: value, index }) => [String(index), value]));
  return (masked.match(CLAUSES) || []).filter((part) => !NEGATED.test(part))
    .map((part) => part.replace(/\u0001(\d+)\u0002/gu, (_, index) => quotes.get(index)));
}

function requestsCopy(part) {
  const instruction = part.replace(QUOTED, '"');
  return (!MARKING.test(instruction) || NEW_COPY.test(instruction))
    && !/\b(?:copy language|exact assigned text|indicated location)\b/iu.test(instruction)
    && (COPY_FIELD.test(part) || COPY_ACTION.test(instruction));
}

// Match explicit performance language, not the presence of props or a product name.
const PERFORMANCE = [
  /主动加热|加热(?:功能|效果|范围|区域)|发热|热区|热流|\b(?:active heating|heated area|heat(?:ing)? (?:zone|coverage|effect|distribution|flow)|generat(?:e|es|ing) heat)\b/iu,
  /防水|防浸水|\b(?:waterproof(?:ing)?|submersion[- ]proof)\b/iu,
  /防溅|耐水|防泼水|\b(?:water[- ]resistan\w*|splash[- ]?(?:resistan\w*|proof))\b/iu,
  /防漏|不漏液|\b(?:leak[- ]?proof|leak[- ]?tight|no leaks|prevents? leak(?:s|age)?)\b/iu,
  /防滑|止滑|\b(?:anti[- ]?slip|non[- ]?slip|slip[- ]?resistan\w*)\b/iu,
  /触屏(?:功能|兼容|灵敏)|\b(?:touchscreen[- ]compatible|touchscreen (?:compatibility|sensitivity))\b/iu,
  /降噪|主动消噪|\b(?:noise[- ]cancell?ation|noise reduction)\b/iu,
];

const isFunctionalRender = (item, brief) => item.imageType === "comparison-proof" || item.role === "effect-comparison" || brief.visual_form === "functional-render";

function missingRenderEvidence(item, brief, facts, { locked = false } = {}) {
  const render = isFunctionalRender(item, brief);
  const assigned = itemFacts(item).map((id) => facts.get(id)).filter(Boolean);
  const functions = assigned.filter((fact) => fact.kind === "function" && text(fact.text));
  if (render && !functions.length) return true;
  if (locked) return false;

  const claims = (requested, allowed) => {
    const supported = allowed.filter(({ kind }) => kind === "function" || kind === "spec").flatMap((fact) => positiveClauses(fact.text));
    const heating = PERFORMANCE[0];
    const supportedHeating = allowed.some(({ kind, text }) => kind === "function"
      && positiveClauses(text).some((part) => /电池加热|battery(?:[- ]powered)? heating/iu.test(part)))
      || functions.length && allowed.some((fact) => fact.kind === "appearance"
        && positiveClauses(fact.text).some((part) => heating.test(part))
        && list(item.referenceSelection?.needs).some(({ purpose, referenceIndex, factIds }) =>
          ["detail", "view", "state"].includes(purpose) && list(factIds).includes(fact.id) && list(fact.referenceIndexes).includes(referenceIndex)));
    return PERFORMANCE.some((pattern) => requested.some((part) => pattern.test(part))
      && !supported.some((part) => pattern.test(part)) && !(pattern === heating && supportedHeating));
  };
  const visualClaims = (values) => values.flatMap(positiveClauses).filter((part) => {
    const instruction = part.replace(QUOTED, "");
    return !requestsCopy(part) && !MARKING.test(instruction);
  });
  const unsupportedDrawing = (values, local) => claims(visualClaims(values), local);
  const whole = [authoredOf(item), brief.action, brief.effect_visual, brief.layout,
    ...(render ? [brief.evidence_focus, brief.new_information] : [])];
  if (text(brief.effect_visual) && positiveClauses(brief.effect_visual).length && !functions.length) return true;
  if (unsupportedDrawing(whole, assigned)) return true;
  return list(brief.panels).some((panel) => {
    const local = panel?.fact_ids === undefined ? assigned : assigned.filter(({ id }) => list(panel?.fact_ids).includes(id));
    return unsupportedDrawing([panel?.visual], local);
  });
}

function auditItem(item, facts, marketing, add) {
  const assignment = item.marketingAssignment || {};
  const brief = briefOf(item);
  const rawFacts = list(assignment.factIds);
  const panels = list(brief.panels);
  const layout = text(brief.layout);
  const count = PANEL_COUNTS.get(brief.layout_kind) ?? layoutPanelCount(layout);
  const attached = list(assignment.referenceIndexes ?? item.referenceSelection?.referenceIndexes);
  const primary = marketing.primaryReferenceIndex || assignment.primaryReferenceIndex;
  const validIndex = (index) => Number.isInteger(index) && index >= 1;
  if (isFunctionalRender(item, brief) && (text(brief.action) || text(brief.framing)) && !text(brief.effect_visual)) {
    add("functional-effect-not-planned", item, "画出功能实际改变的可见结果、作用位置和范围，或把只含部件、档位和参数的画面改为相应的细节或规格图。");
  }
  if (!text(item.prompt) || ![brief.buyer_question, brief.evidence_focus, brief.new_information, layout].every(text)) {
    add("carousel-brief-incomplete", item, "补齐本图购买问题、新增信息、可见证据、成图布局和最终提示词。");
  }
  const sizeSources = list(assignment.sizeComparison?.sources);
  const sizeEvidence = item.imageType === "dimension-fit" && sizeSources.length >= 2
    && sizeSources.length === list(assignment.sizeComparison.rows).length && sizeSources.every(validIndex);
  if (!rawFacts.length && !sizeEvidence || rawFacts.some((id) => !facts.has(id))) {
    add("carousel-invalid-facts", item, "逐图绑定本图实际使用的已确认商品事实 ID。");
  }
  if (brief.panels !== undefined && !Array.isArray(brief.panels)
    || brief.layout_kind !== undefined && !PANEL_COUNTS.has(brief.layout_kind)
    || count !== undefined && panels.length !== count || panels.length === 1 || panels.length > 3) {
    add("carousel-panel-count", item, "让成图布局注明的分格数与实际分格一致。缺少第三项证据时改用双格或单画面。");
  }
  if (panels.some((panel) => !text(panel?.position) || !text(panel?.visual) || !Array.isArray(panel?.reference_indexes)
    || panel.fact_ids !== undefined && (!list(panel.fact_ids).length || !covers(rawFacts, list(panel.fact_ids))))
    || new Set(panels.map((panel) => key(panel?.position))).size < panels.length
    || panels.some((panel, index) => panels.slice(0, index).some((other) => similar(panel?.visual, other?.visual)))) {
    add("carousel-panel-evidence", item, "为每格写清不同位置、可见的独立证据和必要参考图索引。文字资料只作溯源时可留空视觉附件。");
  }
  if (["clean-catalog-main", "ownership-atmosphere"].includes(item.imageType) && (panels.length || count > 0)) {
    add("carousel-layout-conflict", item, "本图型要求完整单画面。请把分格说明安排到兼容的辅图位。");
  }
  const selected = item.referenceSelection?.referenceIndexes;
  if (attached.some((index) => !validIndex(index)) || new Set(attached).size !== attached.length
    || primary && assignment.primaryReferenceIndex && primary !== assignment.primaryReferenceIndex
    || (assignment.subjectFromReference || primary) && (!validIndex(primary) || !attached.includes(primary))
    || Array.isArray(selected) && (!covers(attached, selected) || !covers(selected, attached.filter((index) => index !== primary)))
    || panels.some((panel) => list(panel?.reference_indexes).some((index) => !validIndex(index) || !attached.includes(index)
      || index !== primary && panel.fact_ids !== undefined && !list(panel.fact_ids).some((id) => list(facts.get(id)?.referenceIndexes).includes(index))))) {
    add("carousel-invalid-references", item, "确认所选主体已绑定，并将各分格声明需要的实物视面、状态或细节依据加入本图实际附件。");
  }
}

function flexibleItem(plan, item, locked) {
  if (protectedItem(item, locked) || list(plan.marketingPlan?.selectedRoles)[sourceOf(item) - 1]) return false;
  const slotKey = plan.platformProfile?.slots?.[sourceOf(item) - 1]?.slotKey;
  return !slotKey || !list(plan.platformItemOverrides).some((override) => override.slotKey === slotKey && (override.role || override.imageType));
}

function auditStrategy(plan, items, facts, locked, unsupported, add) {
  const strategy = strategyOf(plan);
  if (text(plan.marketingPlan?.strategyIssue)) {
    add("strategy-invalid", null, plan.marketingPlan.strategyIssue);
    return;
  }
  if (!strategy) {
    add("strategy-missing", null, "请提供主购买理由、主要事实、关键图位和方案类型。");
    return;
  }
  const { coreBuyingReason, primaryFactIds, functionalProofs } = strategy;
  const proposalKind = strategy.proposalKind ?? strategy.proposal_kind;
  const keyIds = keyImageIdsOf(strategy);
  const keyImages = items.filter((item) => keyIds.includes(item.itemId));
  if (!text(coreBuyingReason) || !list(primaryFactIds).length || list(primaryFactIds).some((id) => !facts.has(id))
    || !["distinct", "variant"].includes(proposalKind) || !keyIds.length || keyImages.length !== keyIds.length) {
    add("strategy-invalid", null, "主购买理由须绑定已确认主要事实和有效关键图位，方案类型须标明独立主张或同主张变体。");
    return;
  }
  const viableKeys = keyImages.filter((item) => !unsupported.has(item.itemId));
  const keyFacts = viableKeys.flatMap(itemFacts);
  if (!covers(keyFacts, primaryFactIds)) {
    add("strategy-proof-missing", null, "关键图位须实际承担本套主购买理由所引用的主要事实，换入其他主张的图片后不能只靠标题成立。");
  }
  const requested = plan.marketingPlan?.validation?.requestedCount ?? items.length;
  const earlyLimit = Math.max(3, Math.ceil(requested / 2));
  const earlyImages = items.filter((item) => sourceOf(item) <= earlyLimit && !unsupported.has(item.itemId));
  if (covers(keyFacts, primaryFactIds) && !viableKeys.some((item) => sourceOf(item) <= earlyLimit && intersects(itemFacts(item), primaryFactIds))) {
    const free = earlyImages.filter((item) => flexibleItem(plan, item, locked));
    const candidate = free.find((item) => intersects(itemFacts(item), primaryFactIds))
      || free.find((item) => sourceOf(item) > 1);
    if (candidate) {
      add("strategy-proof-late", candidate, "将一张能直接证明主购买理由的画面安排到前段，并更新关键图位。优先复用前段已有的对应证据。", { confidence: "medium" });
    }
  }
  const viableFacts = items.filter((item) => !unsupported.has(item.itemId)).flatMap(itemFacts);
  for (const proof of list(functionalProofs)) {
    const factIds = list(proof?.factIds);
    if (!factIds.some((id) => facts.get(id)?.kind === "function") || factIds.some((id) => !facts.has(id))
      || !text(proof?.buyerBenefit) || !text(proof?.visualEvidence)
      || !covers(viableFacts, factIds)) {
      add("strategy-proof-unsupported", null, "功能证明须绑定已确认的功能事实、画面证据、买家收益及能够落实该证据的有效图位。");
      break;
    }
  }
}

function reviewOtherSuites(current, previous, add) {
  const sameClaimSuites = [];
  for (const other of previous) {
    const keyMatches = current.keyImages.filter((image) => other.keyImages.some((candidate) => repeatsTask(image, candidate)));
    const sameKeyEvidence = keyMatches.length > 0 && keyMatches.length === current.keyImages.length
      && other.keyImages.every((image) => keyMatches.some((candidate) => repeatsTask(image, candidate)));
    const sameReason = similar(current.coreBuyingReason, other.coreBuyingReason)
      || sameSet(current.primaryFactIds, other.primaryFactIds) && keyMatches.some((image) =>
        other.keyImages.some((candidate) => repeatsTask(image, candidate) && similar(image.buyerQuestion, candidate.buyerQuestion)));
    const comparison = creationMarketingCarouselReviewContext(other);
    if (sameReason || sameKeyEvidence) sameClaimSuites.push(other);
    if (current.proposalKind === "distinct" && (sameReason || sameKeyEvidence)) {
      add("batch-duplicate-reason", current.keyImages[0], "另一套已有相同的成交主张或关键证据。改用有据的新主张和关键图，或标明同主张变体并提供新的可核对信息。", { comparison });
    }
    if (current.proposalKind === "variant" && (sameReason || sameKeyEvidence)) continue;
    for (const image of keyMatches) {
      add("batch-duplicate-task", image, "本套关键图重复了另一套的购买任务和可见证据。请用能直接支撑本套主张的画面。", { comparison });
    }
  }
  if (current.proposalKind === "variant" && sameClaimSuites.length && current.images.length
    && current.images.every((image) => sameClaimSuites.some((other) => other.images.some((candidate) => repeatsTask(image, candidate))))) {
    add("batch-variant-no-new-information", current.keyImages[0] || current.images[0],
      "同主张变体仍需增加买家可核对的信息。更换标题、布景、裁切、顺序或重组已有画面无法补充证据。",
      { comparison: creationMarketingCarouselReviewContext(sameClaimSuites[0]) });
  }
}

export function auditCreationMarketingCarousel(plan = {}, { lockedItems = [], batchReview, variationSeed } = {}) {
  const issues = [];
  const requirements = {
    contractVersion: CREATION_MARKETING_CAROUSEL_REVIEW_CONTRACT,
    requiredBriefFields: ["buyer_question", "evidence_focus", "new_information", "layout"],
    note: "保留商品与事实来源。只按买家问题和实际证据规划分格、画上原文与必要参考。套图按成交主张和关键图实际表现区分。",
  };
  if (plan.marketingPlan?.contractVersion !== CREATION_MARKETING_CAROUSEL_REVIEW_CONTRACT) return { version: 1, requirements, issues };
  const items = carouselOf(plan);
  const locked = lockedSet(lockedItems);
  const conflicts = new Set(list(plan.productInsights?.conflicts).flatMap((entry) => list(entry?.factIds)));
  const facts = new Map(list(plan.productInsights?.confirmedFacts).filter((fact) => fact && !conflicts.has(fact.id)).map((fact) => [fact.id, fact]));
  const add = (code, item, message, detail = {}) => {
    const itemId = item?.itemId || "";
    if (!issues.some((issue) => issue.code === code && issue.itemId === itemId)) {
      issues.push({ code, itemId, sourceIndex: item?.sourceIndex ?? (item ? sourceOf(item) : 0), confidence: "high", message, ...detail });
    }
  };
  const unsupported = new Set();
  for (const item of items) {
    if (missingRenderEvidence(item, briefOf(item), facts, { locked: locked.has(item.itemId) })) unsupported.add(item.itemId);
  }
  const viable = items.filter((item) => !unsupported.has(item.itemId));
  auditStrategy(plan, items, facts, locked, unsupported, add);
  const earlier = [];
  for (const item of items) {
    if (!locked.has(item.itemId)) auditItem(item, facts, plan.marketingPlan, add);
    if (unsupported.has(item.itemId)) {
      add("unsupported-functional-render", item, "本图的功能效果或性能宣称缺少对应的已确认商品事实。使用本图有依据的实际表现，或改为可核对的实物展示。");
      continue;
    }
    const visual = visualOf(item);
    const match = !protectedItem(item, locked) && earlier.find((candidate) => repeatsTask(visual, candidate));
    if (match) add("duplicate-task", item, "本图重复了已规划的购买任务和证据。请补充买家此前看不到的操作、状态、部位或信息。", { similarItemId: match.itemId });
    earlier.push(visual);
  }
  if (batchReview?.carouselDirections) {
    const current = summarizeCreationMarketingCarousel({ ...plan, items: viable }, locked);
    reviewOtherSuites(current, batchReview.carouselDirections(variationSeed), add);
  }
  return { version: 1, requirements, issues };
}
