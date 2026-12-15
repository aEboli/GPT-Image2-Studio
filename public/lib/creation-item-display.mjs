const TARGET_SHOPPER_RESONANCE_TITLE = "目标人群共鸣图";
const EVIDENCE_BRIEF_CONTRACT_VERSION = 39;

const LEGACY_TARGET_SHOPPER_ITEM_IDS = new Set([
  "universal:benefit-proof",
  "universal:target-shopper-resonance",
  "2-benefit",
  "2-benefit-proof",
  "2-target-shopper-resonance",
]);

const LEGACY_TARGET_SHOPPER_IMAGE_TYPES = new Set([
  "benefit-proof",
  "info-benefit",
  "target-shopper-resonance",
]);

const LEGACY_TARGET_SHOPPER_TITLES = new Set([
  "卖点图",
  "核心信息融合图",
  "卖点证据图",
  "信息卖点图",
  "目标人群共鸣图",
]);

function cleanString(value) {
  return String(value ?? "").trim();
}

function isSecondCreationSlot(item = {}) {
  const slotIndex = Number(item.slotIndex);
  const itemId = cleanString(item.itemId).toLowerCase();
  return slotIndex === 2 || /^(?:2[-_:])/.test(itemId);
}

export function isCreationTargetShopperResonanceItem(item = {}) {
  if (item.marketingAssignment?.contractVersion >= EVIDENCE_BRIEF_CONTRACT_VERSION) return false;
  const itemId = cleanString(item.itemId).toLowerCase();
  const role = cleanString(item.role);
  const imageType = cleanString(item.imageType);
  if (LEGACY_TARGET_SHOPPER_ITEM_IDS.has(itemId)) {
    return true;
  }
  if (!isSecondCreationSlot(item)) {
    return false;
  }
  return role === "benefit" || LEGACY_TARGET_SHOPPER_IMAGE_TYPES.has(imageType);
}

export function getCreationItemDisplayTitle(item = {}, fallbackTitle = "") {
  const title = cleanString(item.title) || cleanString(fallbackTitle);
  if (!isCreationTargetShopperResonanceItem(item)) {
    return title;
  }

  // Preserve explicit custom titles; only migrate generic historical labels in the UI.
  if (!title || LEGACY_TARGET_SHOPPER_TITLES.has(title) || cleanString(item.role) === "benefit") {
    return TARGET_SHOPPER_RESONANCE_TITLE;
  }
  return title;
}

export function getCreationItemCardTitle(item = {}, fallbackTitle = "") {
  const title = getCreationItemDisplayTitle(item, fallbackTitle);
  const assignment = item.marketingAssignment;
  const brief = assignment?.creativeBrief;
  if (assignment?.contractVersion >= EVIDENCE_BRIEF_CONTRACT_VERSION) {
    const panelCount = Array.isArray(brief?.panels) ? brief.panels.length : 0;
    if (panelCount < 2) return title;
    const label = panelCount === 3 ? "三分图" : `${panelCount} 格图`;
    if (title.startsWith(label)) return title;
    return title ? `${label} · ${title}` : label;
  }
  if (brief?.visual_form !== "functional-render") return title;
  const label = brief.functional_role === "fusion" ? "信息融合图" : brief.functional_role === "independent" ? "功能渲染图" : "";
  if (!label || title.startsWith(label)) return title;
  return title ? `${label} · ${title}` : label;
}

function formatCanvasCopy(entry) {
  if (typeof entry?.text !== "string" || !entry.text.trim()) return "";
  return [entry.position, `「${entry.text}」`].filter((value) => typeof value === "string" && value.trim()).join(" · ");
}

export function getCreationItemMarketingBriefRows(item = {}) {
  const assignment = item.marketingAssignment;
  const brief = assignment?.creativeBrief;
  if (!(assignment?.contractVersion >= EVIDENCE_BRIEF_CONTRACT_VERSION) || !brief) return [];

  const rows = [
    ["购买问题", brief.buyer_question],
    ["版式", brief.layout],
    ["新增信息", brief.new_information],
  ].filter(([, value]) => typeof value === "string" && value.trim());

  let hasPanelCopy = false;
  if (Array.isArray(brief.panels)) {
    brief.panels.forEach((panel, index) => {
      if (!panel) return;
      const references = Array.isArray(panel.reference_indexes)
        ? panel.reference_indexes.filter((reference) => Number.isInteger(reference) && reference > 0)
        : [];
      const copy = Array.isArray(panel.copy) ? panel.copy.map(formatCanvasCopy).filter(Boolean) : [];
      if (copy.length) hasPanelCopy = true;
      const description = [
        panel.position,
        panel.visual,
        references.length ? `参考${references.map((reference) => `图 ${reference}`).join("、")}` : "",
        ...copy,
      ].filter((value) => typeof value === "string" && value.trim());
      if (description.length) rows.push([`分格 ${index + 1}`, description.join(" · ")]);
    });
  }

  if (Array.isArray(brief.canvas_copy)) {
    for (const entry of brief.canvas_copy) {
      const copy = formatCanvasCopy(entry);
      if (copy) rows.push(["画布文案", copy]);
    }
    if (assignment.sceneCopyNeedsFill === true) rows.push(["画布文案", "生图时补齐缺少的场景说明"]);
    else if (brief.canvas_copy.length === 0 && !hasPanelCopy) rows.push(["画布文案", "无新增画布文案"]);
  }
  return rows;
}

export { TARGET_SHOPPER_RESONANCE_TITLE };

export function getCreationMissingMarketingSlots(set = {}) {
  const validation = set?.marketingPlan?.validation;
  const requestedCount = Math.min(20, Math.max(0, Math.trunc(Number(validation?.requestedCount)) || 0));
  const items = Array.isArray(set?.items) ? set.items : [];
  const occupied = new Set(items.filter((item) => item.itemKind === "carousel" || item.marketingAssignment)
    .map((item) => item.marketingAssignment?.sourceIndex || item.slotIndex));
  const diagnostics = new Map((Array.isArray(validation?.removedItems) ? validation.removedItems : []).filter(Boolean)
    .map((entry) => [entry.sourceIndex, entry]));
  return Array.from({ length: requestedCount }, (_, index) => index + 1).filter((index) => !occupied.has(index))
    .map((sourceIndex) => ({ sourceIndex, ...diagnostics.get(sourceIndex) }));
}

export function getCreationMarketingDisplayItems(set = {}) {
  const items = Array.isArray(set.items) ? set.items : [];
  const missing = getCreationMissingMarketingSlots(set);
  if (!set.marketingPlan?.validation) return items;
  const requestedCount = Number(set.marketingPlan.validation.requestedCount) || 0;
  const usedIds = new Set(items.map((item) => item.itemId));
  const placeholders = missing.map((entry) => {
    let itemId = `marketing-missing-${entry.sourceIndex}`;
    while (usedIds.has(itemId)) itemId += "-missing";
    usedIds.add(itemId);
    return { itemId, itemKind: "carousel", title: entry.title || `第 ${entry.sourceIndex} 张`, slotIndex: entry.sourceIndex, status: "missing", enabled: false, error: entry.reason || "模型未返回本张图片的完整规划。", marketingAssignment: { sourceIndex: entry.sourceIndex } };
  });
  const position = (item) => item.itemKind === "carousel" ? item.marketingAssignment?.sourceIndex || item.slotIndex : requestedCount + (item.slotIndex || 1);
  return [...items, ...placeholders].sort((left, right) => position(left) - position(right));
}
