import { createHash } from "node:crypto";
import { CREATION_MARKETING_SUBJECT_BINDING, getCreationSizeComparison } from "./creation-generation-parameters.mjs";
import { CREATION_REFERENCE_PRODUCT_ROLE, isCreationSubjectReferenceRole, isCreationVariantPresentationRole } from "./creation-reference-roles.mjs";

function cleanString(value) {
  return String(value || "").trim();
}

function normalizeImages(referenceImages = []) {
  if (!Array.isArray(referenceImages)) {
    return referenceImages ? [referenceImages] : [];
  }
  return referenceImages.filter(Boolean);
}

function getReferenceImageName(image = {}, index = 0) {
  return cleanString(image.filename || image.name || `reference-image-${index + 1}`);
}

function getExplicitReferenceIndex(image = {}) {
  const parsed = Number.parseInt(
    cleanString(
      image?.referenceIndex ||
        image?.originalReferenceIndex ||
        image?.reference_index ||
        image?.original_reference_index,
    ),
    10,
  );
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getStableReferenceIndex(image = {}, index = 0) {
  return getExplicitReferenceIndex(image) || index + 1;
}

function normalizeReferenceName(value) {
  return cleanString(value).toLowerCase();
}

function getSkuSubjectReferenceNames(item = {}) {
  const subject = item?.skuSubject || item?.sku_subject || {};
  return [
    ...(Array.isArray(subject.filenames) ? subject.filenames : []),
    ...(Array.isArray(subject.referenceFilenames) ? subject.referenceFilenames : []),
    ...(Array.isArray(subject.reference_filenames) ? subject.reference_filenames : []),
    subject.filename,
    subject.name,
  ]
    .map(normalizeReferenceName)
    .filter(Boolean);
}

function getSkuSubjectReferenceIndexes(item = {}) {
  const subject = item?.skuSubject || item?.sku_subject || {};
  const values = [
    ...(Array.isArray(subject.referenceIndexes) ? subject.referenceIndexes : []),
    ...(Array.isArray(subject.reference_indexes) ? subject.reference_indexes : []),
    subject.referenceIndex,
    subject.reference_index,
    subject.index,
  ];
  return values
    .map((value) => Number.parseInt(cleanString(value), 10))
    .filter((value) => Number.isFinite(value) && value > 0);
}

function matchesSkuSubjectReference(image, index, subjectNames, subjectIndexes) {
  const originalIndex = getExplicitReferenceIndex(image);
  if (originalIndex && subjectIndexes.size) return subjectIndexes.has(originalIndex);
  return subjectNames.has(normalizeReferenceName(getReferenceImageName(image, index))) || subjectIndexes.has(index + 1);
}

function getSkuSupportingReferenceRoles(item = {}) {
  const values = Array.isArray(item?.skuSupportingReferenceRoles)
    ? item.skuSupportingReferenceRoles
    : Array.isArray(item?.sku_supporting_reference_roles)
      ? item.sku_supporting_reference_roles
      : [];
  return values
    .map(cleanString)
    .filter((role) => role && role !== "package");
}

function getInfographicSource(item = {}) {
  const source = item?.sourceInfographic || item?.source_infographic || item?.infographicSource || item?.infographic_source || {};
  return source && typeof source === "object" ? source : {};
}

function getInfographicSourceReferenceNames(item = {}) {
  const source = getInfographicSource(item);
  return [
    source.filename,
    source.name,
    source.referenceFilename,
    source.reference_filename,
  ]
    .map(normalizeReferenceName)
    .filter(Boolean);
}

function getInfographicSourceReferenceIndexes(item = {}) {
  const source = getInfographicSource(item);
  const values = [source.index, source.referenceIndex, source.reference_index];
  return values
    .map((value) => Number.parseInt(cleanString(value), 10))
    .filter((value) => Number.isFinite(value) && value > 0);
}

// Reference selection has no fixed image-count cap; large uploads still stop at the byte budget.
export const MAX_CREATION_ITEM_REFERENCE_BYTES = 6 * 1024 * 1024;
export const CREATION_REFERENCE_SELECTION_MAX_BYTES = MAX_CREATION_ITEM_REFERENCE_BYTES;

const DEFAULT_REFERENCE_IMAGE_BYTES = 512 * 1024;
const MIN_REFERENCE_CANDIDATE_SCORE = 0.22;
const CREATION_SCENE_DETAIL_ROLES = new Set(["feature", "usage", "material", "scene"]);
export const CREATION_VISUAL_REFERENCE_VERSION = 1;

function referenceContentIdentity(image) {
  const bytes = image?.buffer || image?.bytes;
  if (bytes && (ArrayBuffer.isView(bytes) || bytes instanceof ArrayBuffer)) {
    return createHash("sha256").update(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes).digest("hex");
  }
  const encoded = cleanString(image?.base64).replace(/^data:[^;]+;base64,/iu, "").replace(/\s+/gu, "");
  return encoded ? createHash("sha256").update(Buffer.from(encoded, "base64")).digest("hex") : "";
}

function getCreationSceneVisualFacts(item, facts) {
  const scene = item.contentAssignment?.sceneAssignment;
  if (item.contentAssignment?.kind !== "scene" || !scene) return [];
  return facts.filter((fact) => fact.kind === "appearance" && fact.source === "reference" && scene.factIds.includes(fact.id));
}

// 普通图只取必要视面和状态，融合图保留全部上传来源。
export function buildCreationVisualReferenceAssignment({ item = {}, facts = [], referenceCount = 0, primaryIndex = 0, referenceNeeds, referenceImages = [], referenceImageRoles = [], variantSubjects = [], preferProductEvidence = false, includeAllReferences = false, sizeGroups = [] } = {}) {
  const validIndex = (index) => Number.isInteger(index) && index > 0 && index <= referenceCount;
  if (referenceCount && !validIndex(primaryIndex)) throw new Error("必要视觉参考缺少有效主体。");
  const factMap = new Map(facts.map((fact) => [fact.id, fact]));
  const role = cleanString(item.role);
  const sourceRoleAt = (index) => referenceImageRoles.find((entry) => Number(entry.index) === index)?.role;
  const needs = [];
  const addNeed = (indexes, purpose, factIds, reason, key) => needs.push({ indexes, purpose, factIds, reason, key });
  if (referenceNeeds !== undefined) {
    if (!Array.isArray(referenceNeeds)) throw new Error("reference_needs 必须是视觉需求数组。");
    for (const need of referenceNeeds) {
      const index = need?.reference_index ?? need?.referenceIndex;
      const purpose = cleanString(need?.purpose);
      const reason = cleanString(need?.reason);
      const factIds = need?.fact_ids ?? need?.factIds;
      const sourceRole = sourceRoleAt(index);
      if (!validIndex(index) || !["identity", "detail", "view", "state", "variant", "scene"].includes(purpose) || !reason || !Array.isArray(factIds)
        || factIds.some((id) => !factMap.has(id) || !factMap.get(id).referenceIndexes.includes(index))
        || (purpose === "identity" && index !== primaryIndex)
        || (purpose !== "identity" && !factIds.length && !(purpose === "variant" && isCreationVariantPresentationRole(role) && isCreationSubjectReferenceRole(sourceRole)))) {
        throw new Error("必要视觉参考的用途或事实来源无效（reference_needs）。");
      }
      if (purpose === "identity") continue;
      const ids = [...new Set(factIds)];
      if (includeAllReferences && purpose === "variant" && !isCreationVariantPresentationRole(role)) continue;
      // 尺码表上的数值可证实规格，不能单独证明画面需要另一款实物附件。
      if (preferProductEvidence && purpose === "variant" && sourceRole === "dimensions"
        && ids.every((id) => factMap.get(id).kind === "spec")) continue;
      // 自动版型对照按分镜摆放；尺码表里的拼图不提供这类画面的局部细节。
      if (preferProductEvidence && sourceRole === "dimensions" && purpose === "detail"
        && item.imageType === "variant-comparison") continue;
      if (purpose === "variant" && !isCreationVariantPresentationRole(role)) throw new Error("当前画面不需要额外款式视觉来源。");
      const key = purpose + ":" + [...ids].sort().join(",") + ":" + reason.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
      let indexes = [index];
      if (preferProductEvidence && !includeAllReferences && index !== primaryIndex && purpose !== "variant") {
        const visualFacts = ids.map((id) => factMap.get(id))
          .filter((fact) => fact.kind === "appearance" || purpose === "state" && ["function", "usage"].includes(fact.kind));
        if (!visualFacts.length) continue;
        // 同一事实有多个来源时，只有明确选定的状态图能保证展示该开合状态。
        if (purpose !== "state") {
          const alternatives = visualFacts[0].referenceIndexes.filter((alternative) => validIndex(alternative) && (alternative === primaryIndex
            || isCreationSubjectReferenceRole(sourceRoleAt(alternative)) || sourceRoleAt(alternative) === "material")
            && visualFacts.every((fact) => fact.referenceIndexes.includes(alternative)));
          if (alternatives.length) indexes = alternatives;
        }
        addNeed(indexes, purpose, visualFacts.map((fact) => fact.id), reason, key);
        continue;
      }
      addNeed(indexes, purpose, ids, reason, key);
    }
  } else {
    for (const fact of getCreationSceneVisualFacts(item, facts)) {
      if (fact.referenceIndexes.includes(primaryIndex)) continue;
      const index = fact.referenceIndexes.find((source) => validIndex(source) && CREATION_SCENE_DETAIL_ROLES.has(sourceRoleAt(source)));
      if (index) addNeed([index], "detail", [fact.id], fact.text, fact.id);
    }
    if (!preferProductEvidence && ["product-detail", "multi-angle", "craft-process", "atmosphere"].includes(role)) {
      for (const fact of facts.filter((fact) => fact.kind === "appearance")) {
        if (fact.referenceIndexes.includes(primaryIndex)) continue;
        const indexes = fact.referenceIndexes.filter(validIndex);
        if (indexes.length) addNeed(indexes, role === "multi-angle" ? "view" : "detail", [fact.id], fact.text, fact.id);
      }
      if (!facts.length && role !== "multi-angle") {
        const material = referenceImageRoles.find((entry) => entry.index !== primaryIndex && entry.role === "material" && cleanString(entry.note));
        if (material) addNeed([material.index], "detail", [], material.note, "material-detail");
      }
    }
    if (isCreationVariantPresentationRole(role) && variantSubjects.length > 1) {
      const variantIndexes = new Set(variantSubjects.flatMap((subject) => [
        ...getSkuSubjectReferenceIndexes({ skuSubject: subject }),
        ...referenceImageRoles.filter((entry) => getSkuSubjectReferenceNames({ skuSubject: subject }).includes(normalizeReferenceName(entry.filename))).map((entry) => entry.index),
      ]));
      for (const entry of referenceImageRoles.filter((entry) => entry.index !== primaryIndex && variantIndexes.has(entry.index))) {
        const ids = facts.filter((fact) => fact.referenceIndexes.includes(entry.index)).map((fact) => fact.id);
        addNeed([entry.index], "variant", ids, cleanString(entry.note) || "本图展示的独立款式", "variant:" + entry.index);
      }
    }
  }
  const imageAt = (index) => referenceImages.find((image, position) => getStableReferenceIndex(image, position) === index);
  const chosenNeeds = primaryIndex ? [{ referenceIndex: primaryIndex, purpose: "identity", factIds: [], reason: "本款商品身份依据" }] : [];
  if (includeAllReferences && primaryIndex) {
    const supporting = Array.from({ length: referenceCount }, (_, index) => index + 1).filter((index) => index !== primaryIndex);
    if (referenceImages.length && [primaryIndex, ...supporting].some((index) => !imageAt(index))) throw new Error("信息融合功能渲染缺少上传原图。");
    for (const referenceIndex of supporting) {
      const stateNeeds = needs.filter((need) => need.purpose === "state" && need.indexes.includes(referenceIndex));
      chosenNeeds.push({ referenceIndex, purpose: "source", factIds: facts.filter((fact) => fact.referenceIndexes.includes(referenceIndex)).map((fact) => fact.id), reason: "融合图的商品信息参考" });
      chosenNeeds.push(...stateNeeds.map(({ purpose, factIds, reason }) => ({ referenceIndex, purpose, factIds, reason })));
    }
    return { version: CREATION_VISUAL_REFERENCE_VERSION, allReferences: true, referenceIndexes: [primaryIndex, ...supporting], needs: chosenNeeds };
  }
  const canonical = new Map();
  const identities = new Map();
  for (const index of [...new Set(needs.length ? [primaryIndex, ...needs.flatMap((need) => need.indexes)] : [])].filter(validIndex)) {
    const identity = referenceContentIdentity(imageAt(index));
    if (identity && !identities.has(identity)) identities.set(identity, index);
    canonical.set(index, identity ? identities.get(identity) : index);
  }
  const selected = primaryIndex ? [primaryIndex] : [];
  const covered = new Set();
  const remaining = [...needs];
  while (remaining.some((need) => !covered.has(need.key))) {
    const usedBytes = selected.reduce((sum, index) => sum + getReferenceImageByteLength(imageAt(index)), 0);
    const candidates = [...new Set(remaining.filter((need) => !covered.has(need.key)).flatMap((need) => need.indexes.map((index) => canonical.get(index) || index)))]
      .filter((index) => !referenceImages.length || selected.includes(index) || usedBytes + getReferenceImageByteLength(imageAt(index)) <= MAX_CREATION_ITEM_REFERENCE_BYTES);
    if (!candidates.length) throw new Error("必要视觉参考图超过字节预算，请压缩来源或调整任务。");
    candidates.sort((left, right) => {
      const gain = (index) => remaining.filter((need) => !covered.has(need.key) && need.indexes.some((source) => (canonical.get(source) || source) === index)).length;
      return Number(selected.includes(right)) - Number(selected.includes(left)) || gain(right) - gain(left) || left - right;
    });
    const index = candidates[0];
    if (!validIndex(index)) throw new Error("必要视觉来源缺失，请补充资料后重新规划。");
    if (!selected.includes(index)) selected.push(index);
    for (const need of remaining) {
      if (covered.has(need.key) || !need.indexes.some((source) => (canonical.get(source) || source) === index)) continue;
      covered.add(need.key);
      chosenNeeds.push({ referenceIndex: index, purpose: need.purpose, factIds: need.factIds, reason: need.reason });
    }
  }
  // 标注数据与实物附件独立保留，预算内优先补齐不同款式的视面。
  const distinctColors = new Set();
  const views = sizeGroups.filter(group => validIndex(group.viewIndex) && imageAt(group.viewIndex));
  const firstViews = views.filter(({ color }) => {
    if (color && distinctColors.has(color)) return false;
    distinctColors.add(color);
    return true;
  });
  const included = new Set(selected);
  let bytes = selected.reduce((sum, index) => sum + getReferenceImageByteLength(imageAt(index)), 0);
  for (const { viewIndex: index } of [...firstViews, ...views]) {
    const length = getReferenceImageByteLength(imageAt(index));
    if (included.has(index) || bytes + length > MAX_CREATION_ITEM_REFERENCE_BYTES) continue;
    included.add(index);
    bytes += length;
  }
  for (const group of views) {
    const index = group.viewIndex;
    if (selected.includes(index) || !included.has(index)) continue;
    selected.push(index);
    chosenNeeds.push({ referenceIndex: index, purpose: "view", factIds: group.factIds.filter(id => factMap.get(id)?.referenceIndexes.includes(index)), reason: "核对对应款式的实物视面" });
  }
  if (referenceImages.length && selected.some((index) => !imageAt(index))) throw new Error("必要视觉参考图缺失。");
  if (referenceImages.length && selected.reduce((sum, index) => sum + getReferenceImageByteLength(imageAt(index)), 0) > MAX_CREATION_ITEM_REFERENCE_BYTES) {
    throw new Error("必要视觉参考图超过字节预算，请压缩必要来源或调整本图任务后重新规划。");
  }
  return { version: CREATION_VISUAL_REFERENCE_VERSION, referenceIndexes: selected, needs: chosenNeeds };
}

// These are relevance hints, not quotas. The scheduler may take several images from one
// role when they are useful and fit the shared count/byte budget, and may skip a role when a
// stronger item-specific coverage source is available.
const ITEM_REFERENCE_ROLE_PRIORITIES = {
  hero: [],
  benefit: [],
  scene: ["scene"],
  "multi-angle": [],
  atmosphere: ["material"],
  "product-detail": ["material"],
  "brand-story": [],
  "size-capacity-fit": ["dimensions"],
  "effect-comparison": ["feature"],
  "spec-table": ["dimensions"],
  "craft-process": ["material", "usage"],
  "accessory-gift": ["package"],
  "series-showcase": ["product"],
  "ingredient-material": ["material", "package"],
  "after-sales": ["usage", "material"],
  "usage-suggestion": ["feature", "usage"],
  "human-handheld": [],
  "human-wearable": [],
  sku: ["dimensions", "feature", "material", "usage", "scene"],
};

function getItemReferenceRolePriorities(role = "") {
  return ITEM_REFERENCE_ROLE_PRIORITIES[cleanString(role)] || [];
}

function normalizeSelectionLimit(value, fallback, maximum) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(maximum, Math.max(1, Math.floor(parsed)));
}

function getReferenceSelectionLimits(item = {}, options = {}) {
  const itemOptions = item?.referenceSelection || item?.reference_selection || item?.referenceImageSelection || {};
  return {
    maxImages: normalizeSelectionLimit(
      options.maxImages ?? itemOptions.maxImages ?? itemOptions.max_images,
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ),
    maxBytes: normalizeSelectionLimit(
      options.maxBytes ?? itemOptions.maxBytes ?? itemOptions.max_bytes,
      MAX_CREATION_ITEM_REFERENCE_BYTES,
      MAX_CREATION_ITEM_REFERENCE_BYTES,
    ),
  };
}

function getReferenceRoleForImage(
  referenceImageRoles = [],
  index = 0,
  filename = "",
  { preferIndex = false, referenceIndex = 0 } = {},
) {
  const roles = Array.isArray(referenceImageRoles) ? referenceImageRoles : [];
  const normalizedFilename = cleanString(filename).toLowerCase();
  const stableIndex = Number.parseInt(cleanString(referenceIndex), 10);
  const hasStableIndex = stableIndex > 0;
  const roleIndex = (entry) => Number.parseInt(cleanString(entry?.index || entry?.referenceIndex || entry?.reference_index), 10);
  const indexedRole = roles.find((entry) => roleIndex(entry) === (hasStableIndex ? stableIndex : index + 1));
  if ((preferIndex || hasStableIndex) && indexedRole) {
    return indexedRole;
  }
  // Match a name only against legacy roles without an index, or when the upload itself has no index.
  const matchedRole = roles.find((entry) => (!hasStableIndex || !(roleIndex(entry) > 0))
    && cleanString(entry?.filename || entry?.name).toLowerCase() === normalizedFilename);
  if (matchedRole) {
    return matchedRole;
  }
  if (indexedRole) {
    return indexedRole;
  }
  const hasNamedRoles = roles.some((entry) => cleanString(entry?.filename || entry?.name));
  const legacyRole = roles[hasStableIndex ? stableIndex - 1 : index];
  return hasNamedRoles || (hasStableIndex && roleIndex(legacyRole) > 0) ? null : legacyRole || null;
}

function buildRoleText(role = null) {
  if (!role) {
    return "";
  }

  const label = cleanString(role.rolePromptLabel || role.promptLabel || role.roleLabel || role.role);
  const instruction = cleanString(role.promptInstruction || role.instruction);
  const note = cleanString(role.note || role.analysisNote || role.description);
  const parts = [];

  if (label || instruction) {
    parts.push(`Role: ${label || "supporting reference"}.${instruction ? ` ${instruction}` : ""}`);
  }
  if (note) {
    parts.push(`Note: ${note}.`);
  }

  return parts.join(" ");
}

function getReferenceRoleIdentityInstruction(role = null, { primaryAnchor = false, variantPresentation = false } = {}) {
  const roleValue = cleanString(role?.role).toLowerCase();
  const roleLabel = cleanString(role?.rolePromptLabel || role?.promptLabel || role?.roleLabel || roleValue).toLowerCase();
  const subjectRole = isCreationSubjectReferenceRole(roleValue) || roleLabel.includes("product subject") || roleLabel.includes("reference subject");
  if (subjectRole && variantPresentation) {
    return "Supplied variant identity reference. Preserve this variant's own visible color, construction, markings and complete unit in its assigned group.";
  }
  if (primaryAnchor) return "Primary product identity anchor. Its exact visible construction, colors, openings, closures, controls, and part placement take priority over every supporting illustration.";
  if (subjectRole) return "Supporting product evidence only; keep the primary identity fixed.";
  if (!role) return "";
  return variantPresentation
    ? "Assigned reference evidence only. Keep each specification, quantity and fact with its matching supplied variant."
    : "Assigned reference evidence only. Use readable facts for this role while the primary product identity remains fixed.";
}

function getReferenceCanvasInstruction(role = null) {
  return role
    ? "Source canvas wording and graphic layout are evidence, not output copy; preserve original-language text only when physically printed on the product or packaging."
    : "";
}

function getReferenceRoleValue(referenceImageRoles = [], image = {}, index = 0) {
  return cleanString(
    getReferenceRoleForImage(referenceImageRoles, index, getReferenceImageName(image, index), {
      preferIndex: true,
      referenceIndex: getExplicitReferenceIndex(image),
    })?.role,
  );
}

const WHITE_BACKGROUND_PRODUCT_NOTE_HINTS = [
  "白底",
  "纯白",
  "商品主体",
  "主图",
  "white background",
  "white bg",
  "plain white",
  "cutout",
  "isolated",
];

const WHITE_BACKGROUND_PRODUCT_FILENAME_HINTS = ["white", "白底", "主图"];
const WHITE_BACKGROUND_PRODUCT_FILENAME_TOKENS = new Set(["wb", "main", "hero", "sku"]);

function normalizeReferenceSignalText(value) {
  return cleanString(value)
    .toLowerCase()
    .replace(/[\s_-]+/gu, " ")
    .trim();
}

function hasExplicitSubjectReferenceRole(referenceImageRoles = []) {
  return (
    Array.isArray(referenceImageRoles) &&
    referenceImageRoles.some((entry) => isCreationSubjectReferenceRole(cleanString(entry?.role)))
  );
}

function getReferenceRoleEntryForImage(referenceImageRoles = [], image = {}, index = 0) {
  return getReferenceRoleForImage(referenceImageRoles, index, getReferenceImageName(image, index), {
    preferIndex: true,
    referenceIndex: getExplicitReferenceIndex(image),
  });
}

function getReferenceImageNoteValues(image = {}, role = null) {
  return [
    image?.note,
    image?.analysisNote,
    image?.description,
    role?.note,
    role?.analysisNote,
    role?.description,
  ]
    .map(cleanString)
    .filter(Boolean);
}

function hasWhiteBackgroundProductNoteSignal(image = {}, role = null) {
  return getReferenceImageNoteValues(image, role).some((note) => {
    const normalizedNote = normalizeReferenceSignalText(note);
    return WHITE_BACKGROUND_PRODUCT_NOTE_HINTS.some((hint) => normalizedNote.includes(hint));
  });
}

function hasWhiteBackgroundProductFilenameSignal(image = {}, index = 0) {
  const normalizedName = normalizeReferenceSignalText(getReferenceImageName(image, index));
  if (!normalizedName) {
    return false;
  }
  if (WHITE_BACKGROUND_PRODUCT_FILENAME_HINTS.some((hint) => normalizedName.includes(hint))) {
    return true;
  }
  const tokens = normalizedName.split(/[^a-z0-9\u4e00-\u9fff]+/u).filter(Boolean);
  return tokens.some(
    (token) => WHITE_BACKGROUND_PRODUCT_FILENAME_TOKENS.has(token) || /^sku\d+$/u.test(token),
  );
}

function getWhiteBackgroundProductReferenceIndex(images = [], referenceImageRoles = []) {
  const noteIndex = images.findIndex((image, index) => {
    const role = getReferenceRoleEntryForImage(referenceImageRoles, image, index);
    return hasWhiteBackgroundProductNoteSignal(image, role);
  });
  if (noteIndex >= 0) {
    return noteIndex;
  }
  return images.findIndex((image, index) => hasWhiteBackgroundProductFilenameSignal(image, index));
}

export function getPrimaryProductReferenceImage(images = [], referenceImageRoles = []) {
  const lockedSubjectReference = images.find((image, index) => getReferenceRoleValue(referenceImageRoles, image, index) === "reference-product");
  const productReference = images.find((image, index) => getReferenceRoleValue(referenceImageRoles, image, index) === "product");
  if (lockedSubjectReference || productReference) return lockedSubjectReference || productReference;

  // An explicitly assigned subject role always wins. Only when it is absent do we infer a
  // white-background product anchor from the upload's note or filename, in upload order.
  if (hasExplicitSubjectReferenceRole(referenceImageRoles)) {
    return null;
  }
  const fallbackIndex = getWhiteBackgroundProductReferenceIndex(images, referenceImageRoles);
  return fallbackIndex >= 0 ? images[fallbackIndex] || null : null;
}

function getPrimaryReferenceImageIndex(images = [], referenceImageRoles = []) {
  const referenceProductIndex = images.findIndex((image, index) =>
    getReferenceRoleValue(referenceImageRoles, image, index) === CREATION_REFERENCE_PRODUCT_ROLE,
  );
  if (referenceProductIndex >= 0) {
    return referenceProductIndex;
  }

  const productIndex = images.findIndex((image, index) =>
    getReferenceRoleValue(referenceImageRoles, image, index) === "product",
  );
  if (productIndex >= 0) {
    return productIndex;
  }
  if (hasExplicitSubjectReferenceRole(referenceImageRoles)) {
    return -1;
  }
  return getWhiteBackgroundProductReferenceIndex(images, referenceImageRoles);
}

export function getCreationItemProductAnchor(item, images, referenceImageRoles = [], sourceIndexes) {
  const role = cleanString(item?.role || item?.itemKind);
  if (!images.length || role === "infographic-rebuild") return null;
  if (item?.marketingAssignment?.contractVersion === 39) {
    const primaryReferenceIndex = item.marketingAssignment.primaryReferenceIndex;
    return images.find((image) => getExplicitReferenceIndex(image) === primaryReferenceIndex) || null;
  }
  if (role === "sku") return images[0];
  const identity = item.referenceSelection?.needs?.find((need) => need.purpose === "identity");
  if (identity) {
    if (sourceIndexes) return images[sourceIndexes.indexOf(identity.referenceIndex)] || null;
    const anchor = images.find((image) => getExplicitReferenceIndex(image) === identity.referenceIndex);
    return anchor || (images.some((image) => getExplicitReferenceIndex(image)) ? null : images[0]);
  }
  const primary = getPrimaryProductReferenceImage(images, referenceImageRoles);
  return primary || (referenceImageRoles.some((entry) => cleanString(entry?.role)) ? null : images[0]);
}

function getReferenceImageByteLength(image = {}) {
  const directValues = [image?.byteLength, image?.size, image?.bytes?.byteLength, image?.buffer?.byteLength];
  for (const value of directValues) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.max(1, Math.floor(parsed));
    }
  }

  if (typeof image?.base64 === "string" && image.base64.trim()) {
    const normalized = image.base64.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
    if (normalized) {
      const padding = normalized.endsWith("==") ? 2 : normalized.endsWith("=") ? 1 : 0;
      const estimated = Math.floor((normalized.length * 3) / 4) - padding;
      if (Number.isFinite(estimated) && estimated > 0) {
        return estimated;
      }
    }
  }

  return DEFAULT_REFERENCE_IMAGE_BYTES;
}

function getCoverageSources(item = {}) {
  if (item.contentAssignment && item.contentAssignment.kind !== "manual") return item.contentAssignment.referenceSources || [];
  const sources = Array.isArray(item?.coverageSources)
    ? item.coverageSources
    : Array.isArray(item?.coverage_sources)
      ? item.coverage_sources
      : [];
  return sources.filter((source) => source && typeof source === "object");
}

function getCoverageMatch(source, image, index) {
  const sourceIndex = Number.parseInt(cleanString(source?.index || source?.referenceIndex || source?.reference_index), 10);
  const imageIndex = getExplicitReferenceIndex(image);
  if (sourceIndex > 0 && imageIndex) return sourceIndex === imageIndex;
  const sourceName = normalizeReferenceName(source?.filename || source?.name);
  const imageName = normalizeReferenceName(getReferenceImageName(image, index));
  if (sourceName && sourceName === imageName) {
    return true;
  }
  return Number.isFinite(sourceIndex) && sourceIndex > 0 && sourceIndex === getStableReferenceIndex(image, index);
}

function getReferenceRolePriority(role, priorities = []) {
  const normalizedRole = cleanString(role);
  const index = priorities.indexOf(normalizedRole);
  if (index < 0) {
    return 0;
  }
  // The values are relevance scores, not quotas. Keeping a non-zero floor allows a useful
  // lower-priority role to be selected when the high-priority role has no remaining evidence.
  return Math.max(0.35, 1.7 - index * 0.22);
}

function getReferenceCandidateScore(candidate, selectedRoleCounts, priorities) {
  const roleCount = selectedRoleCounts.get(candidate.role) || 0;
  const roleScore = getReferenceRolePriority(candidate.role, priorities);
  const coverageScore = candidate.coverageMatch ? 3.4 : 0;
  const noteScore = Math.min(0.35, cleanString(candidate.roleEntry?.note || candidate.coverageSource?.note).length / 180);
  const diversityBonus = roleCount === 0 ? 0.42 : -Math.min(0.42, roleCount * 0.12);
  const sizePenalty = Math.min(0.55, Math.log2(Math.max(1, candidate.byteLength) / DEFAULT_REFERENCE_IMAGE_BYTES) * 0.08);
  const sizeBonus = Number.isFinite(sizePenalty) ? -sizePenalty : 0;
  return coverageScore + roleScore + noteScore + diversityBonus + sizeBonus;
}

function buildReferenceCandidates({ images, referenceImageRoles, item, anchorIndex, explicitSubjectNames = new Set(), explicitSubjectIndexes = new Set() }) {
  const role = cleanString(item?.role || item?.itemKind);
  const priorities = getItemReferenceRolePriorities(role);
  const skuSupportingRoles = new Set(getSkuSupportingReferenceRoles(item));
  const coverageSources = getCoverageSources(item);
  const hasAfterSalesUsageEvidence =
    role === "after-sales" &&
    images.some((image, index) => getReferenceRoleValue(referenceImageRoles, image, index) === "usage");
  const candidates = [];

  images.forEach((image, index) => {
    const name = normalizeReferenceName(getReferenceImageName(image, index));
    const roleEntry = getReferenceRoleForImage(
      referenceImageRoles,
      index,
      getReferenceImageName(image, index),
      { preferIndex: true, referenceIndex: getExplicitReferenceIndex(image) },
    );
    const referenceRole = getReferenceRoleValue(referenceImageRoles, image, index);
    const subjectMatch = matchesSkuSubjectReference(image, index, explicitSubjectNames, explicitSubjectIndexes);
    const coverageSource = coverageSources.find((source) => getCoverageMatch(source, image, index)) || null;
    const coverageMatch = Boolean(coverageSource);
    // A filename is display metadata, not a unique image identity. Different uploads can
    // legitimately share a name, so keep the chosen anchor scoped to its source position.
    const isAnchor = index === anchorIndex;
    if (!name || isAnchor) {
      return;
    }
    const variantSource = role === "series-showcase" && isCreationSubjectReferenceRole(referenceRole);
    if (item.contentAssignment && item.contentAssignment.kind !== "manual" && !coverageMatch && !subjectMatch && !variantSource) return;

    const isSubjectRole = isCreationSubjectReferenceRole(referenceRole);
    // Material is a useful after-sales fallback when no usage guide exists, but when a usage
    // source is present it would duplicate the same proof and make the item noisy.
    if (role === "after-sales" && referenceRole === "material" && hasAfterSalesUsageEvidence && !coverageMatch) {
      return;
    }
    // Product variants are supporting evidence only for roles that explicitly rank product;
    // the selected primary subject remains the sole anchor for all other roles.
    if (
      !coverageMatch &&
      !subjectMatch &&
      (role === "sku"
        ? !skuSupportingRoles.has(referenceRole)
        : !priorities.includes(referenceRole) && !(priorities.includes("product") && isSubjectRole))
    ) {
      return;
    }
    if (!coverageMatch && !subjectMatch && isSubjectRole && !priorities.includes("product")) {
      return;
    }

    candidates.push({
      image,
      index,
      name,
      role: referenceRole || (subjectMatch ? "product" : "other"),
      roleEntry,
      coverageSource,
      coverageMatch,
      subjectMatch,
      byteLength: getReferenceImageByteLength(image),
    });
  });

  return { candidates, priorities };
}

function selectSmartReferenceImages({
  images = [],
  referenceImageRoles = [],
  item = {},
  anchor = null,
  explicitSubjectNames = new Set(),
  explicitSubjectIndexes = new Set(),
  options = {},
} = {}) {
  const normalizedImages = normalizeImages(images);
  if (normalizedImages.length === 0) {
    return [];
  }
  const requestedAnchorIndex = anchor ? normalizedImages.indexOf(anchor) : -1;
  const anchorIndex = requestedAnchorIndex >= 0 ? requestedAnchorIndex : -1;
  const selectedAnchor = anchorIndex >= 0 ? normalizedImages[anchorIndex] : null;
  const limits = getReferenceSelectionLimits(item, options);
  const { candidates, priorities } = buildReferenceCandidates({
    images: normalizedImages,
    referenceImageRoles,
    item,
    anchorIndex,
    explicitSubjectNames,
    explicitSubjectIndexes,
  });
  const selectedIndexes = new Set();
  const selectedRoleCounts = new Map();
  let usedBytes = 0;

  const add = (image, index) => {
    if (!Number.isInteger(index) || index < 0 || selectedIndexes.has(index)) {
      return false;
    }
    selectedIndexes.add(index);
    usedBytes += getReferenceImageByteLength(image);
    return true;
  };

  if (selectedAnchor) {
    add(selectedAnchor, anchorIndex);
  }
  const remaining = [...candidates];
  while (remaining.length > 0 && selectedIndexes.size < limits.maxImages) {
    let bestIndex = -1;
    let bestScore = -Infinity;
    remaining.forEach((candidate, index) => {
      if (usedBytes + candidate.byteLength > limits.maxBytes) {
        return;
      }
      const score = getReferenceCandidateScore(candidate, selectedRoleCounts, priorities) + (candidate.subjectMatch ? 2.2 : 0);
      if (
        score > bestScore + 1e-9 ||
        (Math.abs(score - bestScore) <= 1e-9 && candidate.index < (remaining[bestIndex]?.index ?? Number.POSITIVE_INFINITY))
      ) {
        bestIndex = index;
        bestScore = score;
      }
    });

    if (bestIndex < 0) {
      break;
    }
    const [candidate] = remaining.splice(bestIndex, 1);
    const isExplicit = candidate.coverageMatch || candidate.subjectMatch;
    if (!isExplicit && bestScore < MIN_REFERENCE_CANDIDATE_SCORE) {
      break;
    }
    if (add(candidate.image, candidate.index)) {
      selectedRoleCounts.set(candidate.role, (selectedRoleCounts.get(candidate.role) || 0) + 1);
    }
  }

  // Keep the anchor first so the model establishes product identity before reading supporting
  // evidence. The remaining references retain their original upload order, which keeps the
  // numbered labels stable across generation and repair.
  const supporting = normalizedImages.filter((image, index) => selectedIndexes.has(index) && index !== anchorIndex);
  return selectedAnchor ? [selectedAnchor, ...supporting] : supporting;
}

const CREATION_ANCHOR_ONLY_ROLES = new Set([
  "hero",
  "multi-angle",
]);

export function selectCreationReferenceImages(item = {}, referenceImages = [], referenceImageRoles = [], options = {}) {
  const images = normalizeImages(referenceImages);
  if (images.length === 0) {
    return [];
  }
  const anchor = getPrimaryProductReferenceImage(images, referenceImageRoles);
  if (anchor && CREATION_ANCHOR_ONLY_ROLES.has(cleanString(item?.role))) {
    return [anchor];
  }
  const hasRoleMetadata = Array.isArray(referenceImageRoles) && referenceImageRoles.some((entry) => cleanString(entry?.role));
  const hasExplicitCoverage = getCoverageSources(item).some(
    (source) => normalizeReferenceName(source?.filename || source?.name) || Number(source?.index || source?.referenceIndex || source?.reference_index) > 0,
  );
  if (!hasRoleMetadata && !hasExplicitCoverage) {
    const fallback = anchor || images[0];
    return fallback ? [fallback] : [];
  }
  return selectSmartReferenceImages({ images, referenceImageRoles, item, anchor, options });
}

function selectMarketingRenderReferences(item, images, options) {
  const assignment = item.marketingAssignment;
  const primaryIndex = assignment.primaryReferenceIndex;
  const selection = item.referenceSelection;
  const needs = selection?.needs || [];
  const neededIndexes = needs.map((need) => need.referenceIndex);
  const assignedIndexes = assignment.referenceIndexes ?? selection?.referenceIndexes ?? [...new Set(neededIndexes)];
  const validIndex = (index) => Number.isInteger(index) && index > 0;
  if (!Array.isArray(assignedIndexes) || assignedIndexes.some((index) => !validIndex(index)) || new Set(assignedIndexes).size !== assignedIndexes.length) {
    throw new Error("冻结的视觉参考分配不一致，请重新规划。");
  }
  if (!images.length && !assignedIndexes.length && !neededIndexes.length && !primaryIndex && assignment.subjectFromReference !== true) return [];
  if (!validIndex(primaryIndex)) throw new Error("AI 营销图缺少有效的主体参考索引，请重新规划。");

  const orderedIndexes = [primaryIndex, ...assignedIndexes.filter((index) => index !== primaryIndex)];
  const selectionIndexes = selection?.referenceIndexes;
  const hasConflictingSelection = selectionIndexes !== undefined && (
    !Array.isArray(selectionIndexes) || new Set(selectionIndexes).size !== selectionIndexes.length
    || selectionIndexes.some((index) => !orderedIndexes.includes(index))
    || orderedIndexes.some((index) => index !== primaryIndex && !selectionIndexes.includes(index))
  );
  if (hasConflictingSelection || neededIndexes.some((index) => !orderedIndexes.includes(index))
    || needs.some((need) => need.purpose === "identity" && need.referenceIndex !== primaryIndex)) {
    throw new Error("冻结的视觉参考分配不一致，请重新规划。");
  }

  const indexedImages = new Map();
  for (const image of images) {
    const index = getExplicitReferenceIndex(image);
    if (!index) continue;
    if (indexedImages.has(index) && orderedIndexes.includes(index)) {
      throw new Error("冻结的视觉参考索引重复，请重新提供原图。");
    }
    indexedImages.set(index, image);
  }
  const selected = orderedIndexes.map((index) => {
    if (indexedImages.size) return indexedImages.get(index);
    const image = images[index - 1];
    return image && { ...image, referenceIndex: index };
  });
  const limits = getReferenceSelectionLimits(item, options);
  if (selected.some((image) => !image) || selected.length > limits.maxImages
    || selected.reduce((total, image) => total + getReferenceImageByteLength(image), 0) > limits.maxBytes) {
    throw new Error(`「${item.title || item.itemId}」的 AI 参考图缺失或超出预算，请重新规划参考分配。`);
  }
  return selected;
}

export function buildCreationItemReferenceImages(item = {}, referenceImages = [], referenceImageRoles = [], options = {}) {
  const images = normalizeImages(referenceImages);
  if (item.marketingAssignment?.contractVersion === 39) return selectMarketingRenderReferences(item, images, options);
  if (item.referenceSelection?.version === CREATION_VISUAL_REFERENCE_VERSION || item.marketingAssignment) {
    const indexes = item.referenceSelection?.referenceIndexes || item.marketingAssignment.referenceIndexes || [];
    if (new Set(indexes).size !== indexes.length || indexes.some((index) => !Number.isInteger(index) || index < 1)
      || (item.referenceSelection?.version === CREATION_VISUAL_REFERENCE_VERSION && item.marketingAssignment && JSON.stringify(indexes) !== JSON.stringify(item.marketingAssignment.referenceIndexes))) {
      throw new Error("冻结的视觉参考分配不一致，请重新规划。");
    }
    const selected = indexes.map((value) => images.find((image, index) => getStableReferenceIndex(image, index) === value));
    const limits = getReferenceSelectionLimits(item, options);
    const fullFusion = item.referenceSelection?.allReferences === true && item.marketingAssignment?.creativeBrief?.functional_role === "fusion";
    if (fullFusion && (!selected.length || selected.some((image) => !image))) throw new Error("信息融合功能渲染缺少上传原图，请重新提供本套全部原图。");
    if (!fullFusion && (selected.some((image) => !image) || selected.length > limits.maxImages || selected.reduce((total, image) => total + getReferenceImageByteLength(image), 0) > limits.maxBytes)) {
      throw new Error(`「${item.title || item.itemId}」的 AI 参考图缺失或超出预算，请重新规划参考分配。`);
    }
    const anchor = getCreationItemProductAnchor(item, selected, referenceImageRoles, indexes);
    return anchor && anchor !== selected[0] ? [anchor, ...selected.filter((image) => image !== anchor)] : selected;
  }
  const itemRole = cleanString(item?.role || item?.itemKind);
  if (itemRole !== "sku") {
    const role = itemRole;
    if (role === "infographic-rebuild") {
      const sourceNames = new Set(getInfographicSourceReferenceNames(item));
      const indexedSource = getInfographicSourceReferenceIndexes(item)
        .map((sourceIndex) => images.find((image, index) => getStableReferenceIndex(image, index) === sourceIndex))
        .find(Boolean);
      if (indexedSource) {
        return [indexedSource];
      }
      const namedSource = images.find((image, index) =>
        sourceNames.has(normalizeReferenceName(getReferenceImageName(image, index))),
      );
      if (namedSource) {
        return [namedSource];
      }
      const source = getInfographicSource(item);
      const sourceLabel = cleanString(source.filename || source.name || source.index || "unknown");
      throw new Error(`信息图重构源图缺失：${sourceLabel}`);
    }

    return selectCreationReferenceImages(item, images, referenceImageRoles, options);
  }

  const subjectNames = new Set(getSkuSubjectReferenceNames(item));
  const subjectIndexes = new Set(getSkuSubjectReferenceIndexes(item));
  if (subjectNames.size === 0 && subjectIndexes.size === 0) {
    return [];
  }

  const subject = images.find((image, index) => matchesSkuSubjectReference(image, index, subjectNames, subjectIndexes));
  if (!subject) {
    return [];
  }

  // A SKU uses its own matched subject; the carousel anchor must not replace another variant.
  return selectSmartReferenceImages({
    images,
    referenceImageRoles,
    item,
    anchor: subject,
    explicitSubjectNames: subjectNames,
    explicitSubjectIndexes: subjectIndexes,
    options,
  });
}

export function buildCreationReferenceImageLabels(referenceImages = [], referenceImageRoles = [], { variantPresentation = false, itemAnchor } = {}) {
  const images = normalizeImages(referenceImages);
  if (images.length === 0) {
    return [];
  }

  const names = images.map((image, index) => getReferenceImageName(image, index));
  const generationLabels = itemAnchor !== undefined;
  const primaryIndex = generationLabels ? images.indexOf(itemAnchor) : getPrimaryReferenceImageIndex(images, referenceImageRoles);

  return names.map((name, index) => {
    const image = images[index];
    const role = getReferenceRoleForImage(referenceImageRoles, index, name, {
      referenceIndex: getExplicitReferenceIndex(image),
    });
    const roleValue = cleanString(role?.role).toLowerCase();
    const roleLabel = roleValue === "reference-product"
      ? "reference subject"
      : roleValue || cleanString(role?.rolePromptLabel || role?.promptLabel || role?.roleLabel || "supporting reference");
    const note = cleanString(role?.note || role?.analysisNote || role?.description)
      .replace(/[.!?。！？]+$/u, "");
    const isPrimary = index === primaryIndex;
    const customInstruction = !cleanString(role?.role)
      ? cleanString(role?.promptInstruction || role?.instruction).replace(/[.!?。！？]+$/u, "")
      : "";
    const identityInstruction = getReferenceRoleIdentityInstruction(role, { primaryAnchor: isPrimary, variantPresentation });
    const canvasInstruction = getReferenceCanvasInstruction(role);
    const referenceIndex = generationLabels ? getExplicitReferenceIndex(image) || Number(role?.index) || index + 1 : index + 1;
    const roleSummary = role
      ? `Role: ${roleLabel}.${customInstruction ? ` ${customInstruction}.` : ""}${note ? ` Note: ${note}.` : ""}`
      : "";
    return [
      `Reference ${referenceIndex}: ${name}.`,
      generationLabels ? `Attachment ${index + 1}.` : "",
      roleSummary,
      identityInstruction,
      canvasInstruction,
    ]
      .filter(Boolean)
      .join(" ");
  });
}

const MARKETING_REFERENCE_PURPOSES = {
  detail: "Use only the assigned detail shown here.",
  view: "Use only the assigned view shown here.",
  state: "Use only the verified state of the matching part shown here.",
  scene: "Use this as supporting evidence for the assigned setting or interaction only.",
};

const MARKETING_LOCKED_REFERENCE_ROLES = {
  product: "product evidence",
  [CREATION_REFERENCE_PRODUCT_ROLE]: "product evidence",
  package: "package contents",
  material: "detail and structure",
  feature: "feature evidence",
  dimensions: "dimensions and specifications",
  usage: "usage instructions",
  scene: "scene context",
  other: "assigned supporting evidence",
};

function buildMarketingRenderReferenceLabels(images, referenceImageRoles, item) {
  const primaryIndex = item.marketingAssignment.primaryReferenceIndex;
  const subjectInPrompt = item.prompt?.startsWith(CREATION_MARKETING_SUBJECT_BINDING);
  const needs = item.referenceSelection?.needs || [];
  const variantPresentation = isCreationVariantPresentationRole(item.role || item.itemKind);
  return images.map((image, position) => {
    const index = getExplicitReferenceIndex(image);
    const label = `${index ? `Reference ${index}. ` : ""}Attachment ${position + 1}.`;
    const groups = getCreationSizeComparison(item)?.views?.flatMap((source, i) => source === index ? [i + 1] : []);
    if (groups?.length) return label + " Use the actual product shown for group " + groups.join(", ") + " only. Preserve its color and view. Omit all source graphics and labels.";
    if (index === primaryIndex && subjectInPrompt) return `Attachment ${position + 1}.`;
    if (index === primaryIndex) return `${label} Use this attachment directly for the primary subject. Keep each visible instance faithful to it.`;

    const role = getReferenceRoleEntryForImage(referenceImageRoles, image, position);
    const lockedRole = role?.roleManuallyEdited === true ? MARKETING_LOCKED_REFERENCE_ROLES[role.role] : "";
    const purposes = new Set(needs.filter((need) => need.referenceIndex === index).map((need) => need.purpose));
    const variant = variantPresentation && purposes.has("variant") && (!lockedRole || isCreationSubjectReferenceRole(role?.role));
    const guidance = [...purposes].map((purpose) => MARKETING_REFERENCE_PURPOSES[purpose]).filter(Boolean);
    return [
      label,
      variant ? "Use this attachment directly for the separately assigned variant in its own group." : subjectInPrompt
        ? "Use this attachment only as assigned evidence." : "Use this attachment only as assigned evidence. Keep the primary subject from attachment 1.",
      lockedRole ? `Use this attachment within its assigned role for ${lockedRole}.` : "",
      ...guidance,
      "Keep source layouts and unassigned captions off the canvas.",
    ].filter(Boolean).join(" ");
  });
}

export function buildCreationGenerationReferenceImageLabels(
  referenceImages = [],
  referenceImageRoles = [],
  item = {},
) {
  if (cleanString(item?.role || item?.itemKind) === "infographic-rebuild") {
    return [];
  }
  const images = normalizeImages(referenceImages);
  if (item.marketingAssignment?.contractVersion === 39) return buildMarketingRenderReferenceLabels(images, referenceImageRoles, item);
  const variantPresentation = isCreationVariantPresentationRole(item?.role || item?.itemKind);
  const itemAnchor = getCreationItemProductAnchor(item, images, referenceImageRoles);
  if (item.promptContext?.version === 1) {
    const sources = item.contentAssignment?.referenceSources || [];
    const referenceNeeds = item.referenceSelection?.needs || [];
    const scopedVisualEvidence = item.referenceSelection?.version === CREATION_VISUAL_REFERENCE_VERSION;
    const fullFusion = scopedVisualEvidence && item.marketingAssignment && item.referenceSelection.allReferences === true;
    return images.map((image, index) => {
      const role = getReferenceRoleForImage(referenceImageRoles, index, getReferenceImageName(image, index), { referenceIndex: getExplicitReferenceIndex(image), preferIndex: Boolean(scopedVisualEvidence) });
      const originalIndex = getExplicitReferenceIndex(image) || Number(role?.index) || index + 1;
      const assigned = sources.find((source) => source.index === originalIndex);
      const needs = referenceNeeds.filter((need) => need.referenceIndex === originalIndex);
      const primary = image === itemAnchor;
      const variant = variantPresentation && isCreationSubjectReferenceRole(role?.role);
      const state = scopedVisualEvidence && needs.some((need) => need.purpose === "state");
      const purposes = needs.map((need) => cleanString(need.reason)).filter(Boolean);
      const primaryNote = cleanString(role?.note || role?.analysisNote || role?.description);
      return [
        `Reference ${originalIndex}: ${getReferenceImageName(image, index)}. Attachment ${index + 1}.`,
        fullFusion ? primary ? "Primary subject reference; retain the true product identity, geometry, surfaces, markings and supported states."
          : "Supporting evidence for the fusion image. Read the confirmed facts and visible product evidence. Use the planned shot for the subject count, pose, background, props and text. Keep this source's graphic layout and unassigned text off the canvas."
          : variant ? "Supplied variant identity reference; preserve this variant's own colors, parts and complete unit in its assigned group." : primary ? "Product identity; retain observed surfaces and opening states by default. Match parts and markings on each visible piece separately."
          : scopedVisualEvidence && needs.length ? "Use only the assigned detail, view or state. Keep the primary product's part count, shape, side, attachment points and markings. Leave the source graphics and layout off the canvas. Transfer an alternate state where this attachment clearly shows it on the matching part."
            : isCreationSubjectReferenceRole(role?.role) ? "Supporting product evidence only; keep the primary identity fixed." : `Supporting ${role?.role || "reference"} facts only.`,
        primaryNote && primary && !variant ? `Primary photo notes (visible product only): ${primaryNote.replace(/[.!?。！？]+$/u, "")}.` : "",
        state ? "Extract the assigned physical state only. Match the shape, attachment and folded or stowed position of any movable part; never remove a part to simulate opening. If that cannot be seen clearly, retain the observed resting state and use a compatible action. Use the shot prompt for the gesture, props and counts of hands and products, including what stays outside the frame." : "",
        (!primary || variant) && !state && assigned?.note && (fullFusion || variant || !purposes.length) ? `Assigned evidence: ${assigned.note}.` : "",
        purposes.length ? "Visual purpose: " + [...new Set(purposes)].join("; ") + "." : "",
      ].filter(Boolean).join(" ");
    });
  }
  if (!item.contentAssignment || item.contentAssignment.kind === "manual") return buildCreationReferenceImageLabels(images, referenceImageRoles, { variantPresentation, itemAnchor });
  const assignedSources = item.contentAssignment.referenceSources || [];
  return buildCreationReferenceImageLabels(images, referenceImageRoles.map((role, index) => {
    const assigned = assignedSources.find((source) => source.index === (Number(role.index) || index + 1));
    return { ...role, note: assigned?.note || (isCreationSubjectReferenceRole(role.role) ? role.note : ""), analysisNote: "", description: "" };
  }), { variantPresentation, itemAnchor });
}
