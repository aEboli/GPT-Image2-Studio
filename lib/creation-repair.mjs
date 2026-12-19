import { resolveCreationPlanCounts } from "./creation-plan-counts.mjs";
import { normalizeDirectImageModelMappings } from "./direct-image-model-mapping.mjs";
import { normalizeImageRoute } from "./image-route-config.mjs";
import { getCreationMissingMarketingSlots } from "./creation-item-display.mjs";
import { applyCreationMarketingCarousel, buildCreationMarketingCarouselContext } from "./creation-marketing-carousel.mjs";

function cleanString(value) {
  return String(value || "").trim();
}

function normalizeName(value) {
  return cleanString(value).toLowerCase();
}

function isIncompleteCreationItem(item = {}, { manual = false } = {}) {
  if (!manual && (item.evidenceBlocked || item.status === "skipped")) return false;
  return item.missingAsset || item.missing_asset || cleanString(item.status) !== "completed" || !cleanString(item.filename) || !hasCompletedCreationAsset(item);
}

function isFailedCreationItem(item = {}) {
  return cleanString(item.status) === "failed";
}

function hasCompletedCreationAsset(item = {}) {
  return Boolean(
    cleanString(item.relativePath) ||
      cleanString(item.imageUrl) ||
      cleanString(item.thumbnailUrl) ||
      cleanString(item.storageKey),
  );
}

const SKU_SERIES_CONSISTENCY_LOCK_MARKER = "SKU SERIES CONSISTENCY LOCK";

export function needsCreationRepairPlanRefresh(items = []) {
  const skuItems = (Array.isArray(items) ? items : []).filter((item) => cleanString(item.role) === "sku");
  return skuItems.length > 1 && skuItems.some((item) => !cleanString(item.prompt).includes(SKU_SERIES_CONSISTENCY_LOCK_MARKER));
}

function getCreationRepairSelectedRoles(creationSet = {}) {
  if (Array.isArray(creationSet.selectedRoles) && creationSet.selectedRoles.length > 0) {
    return creationSet.selectedRoles.map(cleanString).filter(Boolean);
  }

  return (Array.isArray(creationSet.items) ? creationSet.items : [])
    .map((item) => cleanString(item.role))
    .filter((role) => role && role !== "sku" && role !== "infographic-rebuild");
}

function normalizeSavedBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  return !["false", "0", "off", "no"].includes(cleanString(value).toLowerCase());
}

function markFrozenCreationRepairPlan(plan = {}) {
  Object.defineProperty(plan, "__frozenEffectivePlan", {
    configurable: true,
    enumerable: false,
    value: true,
  });
  return plan;
}

function buildLegacyCreationRepairPlan(creationSet = {}) {
  const items = Array.isArray(creationSet.items) ? structuredClone(creationSet.items) : [];
  const plan = {
    productName: creationSet.productName,
    productDescription: creationSet.productDescription,
    productInsights: creationSet.productInsights,
    promptPlanningMode: creationSet.promptPlanningMode,
    marketingPlan: creationSet.marketingPlan,
    sellingPoints: structuredClone(creationSet.sellingPoints || []),
    dimensionSpecs: creationSet.dimensionSpecs,
    dimensionSpecGroups: structuredClone(
      creationSet.dimensionSpecGroups || creationSet.dimension_spec_groups || [],
    ),
    dimensionUnitMode: creationSet.dimensionUnitMode,
    dimensionUnitModeLabel: creationSet.dimensionUnitModeLabel,
    targetLanguage: creationSet.targetLanguage,
    targetLanguageLabel: creationSet.targetLanguageLabel,
    platform: creationSet.platform,
    platformLabel: creationSet.platformLabel,
    platformPolicyId: creationSet.platformPolicyId,
    platformEvidenceLevel: creationSet.platformEvidenceLevel,
    platformProvenance: creationSet.platformProvenance || "legacy-missing",
    strategyVersion: creationSet.strategyVersion,
    platformSetOverrides: structuredClone(creationSet.platformSetOverrides || {}),
    platformItemOverrides: structuredClone(creationSet.platformItemOverrides || []),
    scenario: creationSet.scenario,
    scenarioLabel: creationSet.scenarioLabel,
    visualLanguage: creationSet.visualLanguage,
    visualLanguageLabel: creationSet.visualLanguageLabel,
    industryTemplate: creationSet.industryTemplate,
    industryTemplateLabel: creationSet.industryTemplateLabel,
    industryTemplatePath: creationSet.industryTemplatePath,
    selectedRoles: getCreationRepairSelectedRoles(creationSet),
    referenceImageRoles: structuredClone(creationSet.referenceImageRoles || []),
    skuGenerationEnabled: normalizeSavedBoolean(creationSet.skuGenerationEnabled, true),
    infographicRebuildEnabled: normalizeSavedBoolean(
      creationSet.infographicRebuildEnabled,
      items.some((item) => cleanString(item.itemKind) === "infographic-rebuild" || cleanString(item.role) === "infographic-rebuild"),
    ),
    skuSubjects: structuredClone(creationSet.skuSubjects || []),
    skuBundleCount: creationSet.skuBundleCount,
    skuGenerationRule: creationSet.skuGenerationRule,
    skuGenerationRuleLabel: creationSet.skuGenerationRuleLabel,
    logo: structuredClone(creationSet.logo || null),
    validation: structuredClone(creationSet.validation || { isValid: true, errors: [], warnings: [] }),
    warnings: structuredClone(creationSet.warnings || []),
    errors: structuredClone(creationSet.errors || []),
    canGenerate: creationSet.canGenerate !== false,
    items,
  };
  return { ...plan, ...resolveCreationPlanCounts(plan) };
}

export function hasCreationRepairPlanningOverride(creationSet = {}, overrides = {}) {
  return [
    "productName",
    "productDescription",
    "sellingPoints",
    "dimensionSpecs",
    "dimensionUnitMode",
    "targetLanguage",
    "platform",
    "scenario",
    "visualLanguage",
    "industryTemplate",
    "skuGenerationEnabled",
    "infographicRebuildEnabled",
    "skuBundleCount",
    "skuGenerationRule",
  ].some((key) => {
    const value = cleanString(overrides[key]);
    return Boolean(value) && value !== cleanString(creationSet[key]);
  });
}

export function buildCreationRepairPlan(creationSet = {}, _overrides = {}) {
  if (creationSet.effectivePlan && typeof creationSet.effectivePlan === "object") {
    const frozenPlan = structuredClone(creationSet.effectivePlan);
    delete frozenPlan.effectivePlan;
    delete frozenPlan.effective_plan;
    delete frozenPlan.__frozenEffectivePlan;
    const normalizedPlan = {
      ...frozenPlan,
      ...resolveCreationPlanCounts(frozenPlan),
    };
    if (normalizedPlan.skuGenerationEnabled === undefined) {
      normalizedPlan.skuGenerationEnabled = normalizeSavedBoolean(creationSet.skuGenerationEnabled, true);
    }
    if (normalizedPlan.infographicRebuildEnabled === undefined) {
      normalizedPlan.infographicRebuildEnabled = normalizeSavedBoolean(creationSet.infographicRebuildEnabled, false);
    }
    return markFrozenCreationRepairPlan(normalizedPlan);
  }
  return markFrozenCreationRepairPlan(buildLegacyCreationRepairPlan(creationSet));
}

export function restoreCreationMissingMarketingSlots(set, plan, referenceImages) {
  const missing = getCreationMissingMarketingSlots(set);
  if (!missing.length) return [];
  const marketingPlan = set.marketingPlan;
  const context = buildCreationMarketingCarouselContext({ ...plan, imageCount: Number(marketingPlan.validation.requestedCount),
    selectedRoles: marketingPlan.selectedRoles || [], marketingSupplement: marketingPlan.marketingSupplement,
    carouselTextPolicy: marketingPlan.carouselTextPolicy || "legacy",
  }, plan, referenceImages);
  if (Array.isArray(marketingPlan.lockedItems)) context.locked_items = marketingPlan.lockedItems;
  const sourceIndexes = new Set(missing.map(({ sourceIndex }) => sourceIndex));
  const { slots } = applyCreationMarketingCarousel(plan, { items: [] }, { context, referenceImages, fillMissing: true, sourceIndexes });
  const usedIds = new Set(set.items.map(({ itemId }) => itemId));
  const snapshot = set.items.find((item) => item.itemKind === "carousel") || set.items[0] || {};
  const savedSettings = Object.fromEntries(["baseUrl", "imageRoute", "responsesModel", "imageModel", "endpointPath",
    "directImageModelMappings", "selectedImageModel", "requestImageModel", "imageOptions", "requestedSize",
    "effectiveSize", "format", "quality", "reasoningEffort"].filter((key) => snapshot[key] !== undefined)
    .map((key) => [key, snapshot[key]]));
  const restored = slots.map((slot) => {
    let itemId = slot.itemId;
    while (usedIds.has(itemId)) itemId += "-restored";
    usedIds.add(itemId);
    return { ...savedSettings, ...slot, itemId, slotIndex: slot.marketingAssignment.sourceIndex, status: "queued" };
  });
  const items = [...set.items, ...restored];
  plan.items = [...plan.items, ...restored];
  plan.slots = [...(plan.slots || []), ...restored];
  Object.assign(plan, resolveCreationPlanCounts({ items }));
  plan.platformSetOverrides = { ...plan.platformSetOverrides, imageCount: plan.imageCount };
  plan.marketingPlan = { ...marketingPlan, validation: { ...marketingPlan.validation, acceptedCount: plan.imageCount, missingCount: 0,
    removedItems: (marketingPlan.validation.removedItems || []).filter((entry) => entry && !sourceIndexes.has(entry.sourceIndex)),
  } };
  return restored;
}

function normalizeRepairProviderUrl(value) {
  const url = cleanString(value).replace(/\/+$/, "");
  try {
    return new URL(url).toString().replace(/\/+$/, "");
  } catch {
    return url;
  }
}

export function resolveCreationRepairGenerationConfig(item = {}, fallback = {}) {
  if (cleanString(fallback.apiKey) && (
    (cleanString(item.baseUrl) && normalizeRepairProviderUrl(item.baseUrl) !== normalizeRepairProviderUrl(fallback.baseUrl)) ||
    (cleanString(item.imageRoute) && cleanString(fallback.imageRoute) && normalizeImageRoute(item.imageRoute) !== normalizeImageRoute(fallback.imageRoute))
  )) {
    const error = new Error("当前生图配置与图片保存的服务商地址或路由不一致，请切换到原配置后重试。");
    error.code = "CREATION_REPAIR_PROVIDER_MISMATCH";
    throw error;
  }
  const resolved = { ...fallback };
  if (item.directImageModelMappings !== undefined || fallback.directImageModelMappings !== undefined) {
    resolved.directImageModelMappings = normalizeDirectImageModelMappings(item.directImageModelMappings);
  }
  for (const key of ["selectedImageModel", "requestImageModel"]) {
    const savedValue = cleanString(item[key]);
    if (savedValue) resolved[key] = savedValue;
    else delete resolved[key];
  }
  // 缺项的历史记录不继承当前高级设置；新记录保留提交时的完整快照。
  if (item.imageOptions || fallback.imageOptions) resolved.imageOptions = item.imageOptions ? structuredClone(item.imageOptions) : {};
  for (const key of ["baseUrl", "imageRoute", "responsesModel", "imageModel", "endpointPath"]) {
    const savedValue = cleanString(item[key]);
    if (savedValue) resolved[key] = savedValue;
  }
  return resolved;
}

function findPlannedRepairItem(item = {}, planItems = []) {
  const itemId = cleanString(item.itemId);
  const role = cleanString(item.role);
  const slotIndex = Number(item.slotIndex) || 0;

  return (
    planItems.find((entry) => cleanString(entry.itemId) === itemId) ||
    planItems.find((entry) => Number(entry.slotIndex) === slotIndex && cleanString(entry.role) === role) ||
    planItems.find((entry) => cleanString(entry.role) === role)
  );
}

export function refreshCreationRepairItemsFromPlan(items = [], plan = {}) {
  const planItems = Array.isArray(plan.items) ? plan.items : [];
  return (Array.isArray(items) ? items : []).map((item) => {
    const planned = findPlannedRepairItem(item, planItems);
    if (!planned) {
      return item;
    }

    if (plan.__frozenEffectivePlan) {
      return {
        ...item,
        evidenceBlocked: planned.evidenceBlocked === true,
        evidenceRequirement: planned.evidenceRequirement || null,
        ...(planned.imageType !== undefined && item.imageType === undefined ? { imageType: planned.imageType } : {}),
        ...(planned.role !== undefined && item.role === undefined ? { role: planned.role } : {}),
        ...(planned.ratio !== undefined && item.ratio === undefined ? { ratio: planned.ratio } : {}),
        ...(planned.effectiveSize !== undefined && item.effectiveSize === undefined ? { effectiveSize: planned.effectiveSize } : {}),
        ...(planned.targetLanguage !== undefined && item.targetLanguage === undefined ? { targetLanguage: planned.targetLanguage } : {}),
        ...(planned.constraints !== undefined && item.constraints === undefined ? { constraints: planned.constraints } : {}),
        ...(planned.conversionIntent !== undefined && item.conversionIntent === undefined ? { conversionIntent: structuredClone(planned.conversionIntent) } : {}),
        ...(planned.sceneAssignment !== undefined && item.sceneAssignment === undefined ? { sceneAssignment: structuredClone(planned.sceneAssignment) } : {}),
        ...(planned.contentAssignment !== undefined && item.contentAssignment === undefined ? { contentAssignment: structuredClone(planned.contentAssignment) } : {}),
      };
    }

    return {
      ...item,
      evidenceBlocked: planned.evidenceBlocked === true,
      evidenceRequirement: planned.evidenceRequirement || null,
      title: planned.title || item.title,
      filenameToken: planned.filenameToken || item.filenameToken,
      prompt: planned.prompt || item.prompt,
      marketingCopy: planned.marketingCopy || item.marketingCopy,
      sourceFocus: planned.sourceFocus || item.sourceFocus,
      conversionIntent: planned.conversionIntent || item.conversionIntent,
      ...(planned.skuSubject ? { skuSubject: planned.skuSubject } : {}),
      ...(planned.sourceInfographic ? { sourceInfographic: planned.sourceInfographic } : {}),
    };
  });
}

export function applyCreationRepairOverrides(
  item = {},
  { promptOverride = "", marketingCopyOverride = "" } = {},
) {
  const prompt = cleanString(promptOverride);
  const marketingCopy = cleanString(marketingCopyOverride);

  return {
    ...item,
    ...(prompt && prompt !== item.prompt && item.marketingAssignment?.sizeComparison
      ? { marketingAssignment: { ...item.marketingAssignment, sizeComparison: null } } : {}),
    ...(prompt ? { prompt } : {}),
    ...(marketingCopy ? { marketingCopy } : {}),
  };
}

export function selectCreationRepairItems(creationSet = {}, { itemId = "", scope = "", manual = false } = {}) {
  const items = Array.isArray(creationSet.items) ? creationSet.items : [];
  const requestedItemId = cleanString(itemId);

  if (requestedItemId) {
    return items.filter((item) => cleanString(item.itemId) === requestedItemId);
  }

  if (cleanString(scope).toLowerCase() === "incomplete") {
    return items.filter((item) => isIncompleteCreationItem(item, { manual }));
  }

  return items.filter(isFailedCreationItem);
}

function normalizeRepairSkuSubject(entry = {}) {
  const filenames = Array.isArray(entry.filenames) ? entry.filenames.map(cleanString).filter(Boolean) : [];
  const referenceIndexes = Array.isArray(entry.referenceIndexes)
    ? entry.referenceIndexes.map((item) => Number.parseInt(cleanString(item), 10)).filter((item) => Number.isFinite(item) && item > 0)
    : Array.isArray(entry.reference_indexes)
      ? entry.reference_indexes.map((item) => Number.parseInt(cleanString(item), 10)).filter((item) => Number.isFinite(item) && item > 0)
      : [];
  const id = cleanString(entry.id || entry.subjectId || entry.subject_id || filenames[0]);
  const dimensionGroups = Array.isArray(entry.dimensionGroups)
    ? structuredClone(entry.dimensionGroups)
    : Array.isArray(entry.dimension_groups)
      ? structuredClone(entry.dimension_groups)
      : [];

  return {
    id,
    title: cleanString(entry.title || entry.name || id),
    referenceIndexes,
    filenames,
    note: cleanString(entry.note || entry.description || entry.summary),
    bundleCount: Number.parseInt(cleanString(entry.bundleCount || entry.bundle_count || entry.quantity || entry.count), 10) || 1,
    ...(dimensionGroups.length > 0 ? { dimensionGroups } : {}),
  };
}

function getSkuSubjectIndexFromTitle(item = {}) {
  const match = cleanString(item.title).match(/\bSKU\s+image\s+(\d+)\b/i);
  if (!match) {
    return -1;
  }
  const index = Number.parseInt(match[1], 10) - 1;
  return Number.isFinite(index) ? index : -1;
}

function findRepairSkuSubject(item = {}, creationSet = {}) {
  const subjects = Array.isArray(creationSet.skuSubjects)
    ? creationSet.skuSubjects.map(normalizeRepairSkuSubject).filter((subject) => subject.id || subject.filenames.length)
    : [];
  if (subjects.length === 0) {
    return null;
  }

  const itemId = normalizeName(item.itemId);
  const matchByItemId = subjects.find((subject) => {
    const subjectId = normalizeName(subject.id);
    return subjectId && (itemId.endsWith(`-sku-${subjectId}`) || itemId.includes(`sku-${subjectId}`));
  });
  if (matchByItemId) {
    return matchByItemId;
  }

  const titleIndex = getSkuSubjectIndexFromTitle(item);
  if (titleIndex >= 0 && subjects[titleIndex]) {
    return subjects[titleIndex];
  }

  const slotIndex = Number.parseInt(cleanString(item.slotIndex), 10);
  const carouselCount = Number.parseInt(cleanString(creationSet.imageCount), 10);
  const slotSubjectIndex = slotIndex - carouselCount - 1;
  if (Number.isFinite(slotSubjectIndex) && slotSubjectIndex >= 0 && subjects[slotSubjectIndex]) {
    return subjects[slotSubjectIndex];
  }

  return subjects.length === 1 ? subjects[0] : null;
}

export function hydrateCreationRepairSkuSubject(item = {}, creationSet = {}) {
  const existingSubject = normalizeRepairSkuSubject(item.skuSubject || item.sku_subject || {});
  if (existingSubject.id || existingSubject.filenames.length || cleanString(item.role) !== "sku") {
    return existingSubject.id || existingSubject.filenames.length ? { ...item, skuSubject: existingSubject } : item;
  }

  const matchedSubject = findRepairSkuSubject(item, creationSet);
  return matchedSubject ? { ...item, skuSubject: matchedSubject } : item;
}

export function hydrateCreationRepairSkuSubjects(items = [], creationSet = {}) {
  return Array.isArray(items) ? items.map((item) => hydrateCreationRepairSkuSubject(item, creationSet)) : [];
}
