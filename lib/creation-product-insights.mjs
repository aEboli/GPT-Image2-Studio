import { selectCreationPromptFacts } from "./creation-prompt-budget.mjs";

const text = (value) => typeof value === "string" ? value.trim().slice(0, 600) : "";
const list = (value) => Array.isArray(value) ? value.slice(0, 32) : [];
const strings = (value) => [...new Set(list(value).map(text).filter(Boolean))];
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
export const MAX_CREATION_STORYBOARD_OPENINGS = 10;
const FACT_KINDS = ["appearance", "function", "spec", "package", "usage"];
const FACT_KIND_ALIASES = new Map([
  ["visual", "appearance"], ["外观", "appearance"],
  ["feature", "function"], ["functional", "function"], ["功能", "function"],
  ["specification", "spec"], ["dimensions", "spec"], ["规格", "spec"], ["尺寸", "spec"],
  ["packaging", "package"], ["包装", "package"], ["使用", "usage"],
]);

function normalizeFactKind(entry) {
  for (const field of [entry?.kind, entry?.type, entry?.category]) {
    const value = text(field).toLowerCase();
    const kind = FACT_KIND_ALIASES.get(value) || value;
    if (FACT_KINDS.includes(kind)) return kind;
  }
  return "appearance";
}

export function getCreationSceneActionGroup(scene = {}) {
  // 旧分析没有操作组；常见交互先合并，不能用换环境或换手机应用绕过去。
  const action = text(scene.action).replace(/(?:不操作|不出现|不展示|不使用|不握|没有|不要|避免|\b(?:do not|don't|without|no)\s+)[^，,。.;；\n]*/giu, "");
  const explicit = text(scene.actionGroup || scene.action_group).toLowerCase().replace(/[\s_]+/gu, "-");
  if (/手机|smartphone|\bphone\b|téléphone/iu.test(`${action} ${explicit}`)) return "phone-operation";
  if (/相机|camera|appareil photo/iu.test(action)) return "camera-operation";
  if (/牵引绳|遛狗|\bleash\b|\blaisse\b|walking (?:a |the )?dog/iu.test(action)) return "leash-holding";
  if (/车把|(?:骑行|自行车|摩托车|电动车)[^，,。.;；]{0,16}握把|handlebar|\bguidon\b/iu.test(action)) return "handlebar-grip";
  if (/(?:抬|搬|托)[^，,。.;；]{0,12}(?:箱|周转筐)|\b(?:lift|carry|hold)\w*\b[^,.;]{0,25}\b(?:box|crate|bin)\b|\b(?:soulèv|port)\w*\b[^,.;]{0,25}\b(?:bac|carton|caisse)\b/iu.test(action)) return "box-handling";
  if (/(?:按下|按压|点按|操作|调节|调整|切换)[^，,。.;；]{0,16}(?:控制器|按键|按钮)|(?:控制器|按键|按钮)[^，,。.;；]{0,16}(?:按下|按压|点按|操作|调节|调整|切换)|\b(?:press|tap|adjust|operate|switch)\w*\b[^,.;]{0,30}\b(?:controller|button|control)\b/iu.test(action)) return "control-operation";
  if (explicit) return explicit;
  return action.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
}

function parseInsights(value) {
  if (typeof value !== "string") return object(value);
  try { return object(JSON.parse(value)); } catch { return {}; }
}

function hasComparableConflict(comparisons) {
  const groups = new Map();
  const key = (value) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  for (const entry of comparisons) {
    if (!entry.subject || !entry.attribute || !entry.value) continue;
    const group = JSON.stringify([entry.subject, entry.attribute, entry.condition].map(key));
    const values = groups.get(group) || new Set();
    values.add(key(entry.value));
    groups.set(group, values);
  }
  return [...groups.values()].some((values) => values.size > 1);
}

function isUnverifiedRelationship(value) {
  const uncertain = /(?:无法|不能|尚未|难以|未能).{0,32}(?:核实|核对|确认|验证|对应|绑定)|(?:缺少|缺乏|缺失).{0,16}(?:对应关系|关联|资料|证据)|(?:cannot|unable to|not independently).{0,32}(?:verify|confirm)/iu;
  const contradiction = /不一致|互斥|(?:互相|相互)(?:冲突|矛盾)|(?:数值|数字|结构)冲突|contradict|incompatible|inconsistent/iu;
  return uncertain.test(value) && !contradiction.test(value);
}

// 分析结果只能引用本次输入；没有来源的推断不能升级成商品事实。
export function normalizeCreationProductInsights(value, { referenceCount = 0, userFacts = "" } = {}) {
  const source = parseInsights(value);
  if (!Object.keys(source).length) return null;
  const indexes = (entry) => [...new Set(list(entry.referenceIndexes || entry.reference_indexes)
    .filter((index) => Number.isInteger(index) && index > 0 && index <= referenceCount))];
  const unknowns = strings(source.unknowns);
  const conflicts = list(source.conflicts).map((entry) => ({
    text: text(entry?.text),
    factIds: strings(entry?.factIds || entry?.fact_ids),
    claims: strings(entry?.claims),
    referenceIndexes: indexes(object(entry)),
    ...(Object.hasOwn(object(entry), "comparisons") ? {
      comparisons: list(entry.comparisons).map((comparison) => ({
        subject: text(comparison?.subject), attribute: text(comparison?.attribute),
        condition: text(comparison?.condition), value: text(comparison?.value),
      })),
    } : {}),
  })).filter((entry) => {
    if (!entry.text) return false;
    // 跨图互补、不同款式或不同档位的数值不能互相否定。
    if (entry.comparisons) return hasComparableConflict(entry.comparisons);
    if (!isUnverifiedRelationship(entry.text)) return true;
    unknowns.push(entry.text);
    return false;
  });
  const disputed = new Set(conflicts.flatMap((entry) => entry.factIds));
  const ids = new Set();
  const confirmedFacts = list(source.confirmedFacts || source.confirmed_facts).map((entry) => ({
    id: text(entry?.id), text: typeof entry?.text === "string" ? entry.text.trim() : "",
    kind: normalizeFactKind(entry),
    source: entry?.source === "user" ? "user" : "reference",
    referenceIndexes: indexes(object(entry)),
  })).filter((entry) => {
    if (!entry.id || !entry.text || ids.has(entry.id) || disputed.has(entry.id)) return false;
    if (entry.source === "user" ? !String(userFacts).includes(entry.text) : !entry.referenceIndexes.length) return false;
    if (conflicts.some((conflict) => conflict.claims.some((claim) => entry.text.includes(claim)))) return false;
    ids.add(entry.id);
    return true;
  });
  const factIds = (entry) => strings(entry?.factIds || entry?.fact_ids).filter((id) => ids.has(id));
  const primaryFunctionFactIds = strings(source.primaryFunctionFactIds || source.primary_function_fact_ids)
    .filter((id) => confirmedFacts.some((fact) => fact.id === id && fact.kind === "function")).slice(0, 3);
  const groundedPoints = (entries, prefix) => {
    const seen = new Set();
    return list(entries).map((entry, index) => ({ id: text(entry?.id) || `${prefix}-${index + 1}`, text: text(entry?.text), factIds: factIds(entry) }))
      .filter((entry) => entry.text && entry.factIds.length && !seen.has(entry.id) && seen.add(entry.id));
  };
  const painPoints = groundedPoints(source.painPoints || source.pain_points, "pain");
  const usedSlots = new Set();
  const usedOpenings = new Set();
  const usedReasons = new Set();
  const usedVisuals = new Set();
  const storyboardOpenings = list(source.storyboardOpenings || source.storyboard_openings).flatMap((entry) => {
    const slot = typeof entry?.slot === "string" && /^\d+$/u.test(entry.slot.trim()) ? Number(entry.slot) : entry?.slot;
    const opening = text(entry?.opening).slice(0, 160);
    const buyingReason = text(entry?.buyingReason || entry?.buying_reason).slice(0, 150);
    const signatureVisual = text(entry?.signatureVisual || entry?.signature_visual).slice(0, 420);
    const refs = strings(entry?.factIds || entry?.fact_ids);
    if (!Number.isInteger(slot) || slot < 1 || slot > MAX_CREATION_STORYBOARD_OPENINGS || usedSlots.has(slot)
      || !opening || usedOpenings.has(opening) || !refs.length || !refs.every((id) => ids.has(id))) return [];
    const structured = buyingReason && signatureVisual;
    if (structured && (usedReasons.has(buyingReason) || usedVisuals.has(signatureVisual))) return [];
    usedSlots.add(slot);
    usedOpenings.add(opening);
    if (structured) {
      usedReasons.add(buyingReason);
      usedVisuals.add(signatureVisual);
    }
    return [{ slot, opening, factIds: refs, ...(structured ? { buyingReason, signatureVisual } : {}) }];
  });
  const audienceSegments = list(source.audienceSegments || source.audience_segments).map((entry, index) => ({
    id: text(entry?.id) || `audience-${index + 1}`, name: text(entry?.name),
    context: text(entry?.context), need: text(entry?.need),
    purchaseTrigger: text(entry?.purchaseTrigger || entry?.purchase_trigger), objection: text(entry?.objection),
    priority: entry?.priority === "primary" ? "primary" : "secondary", factIds: factIds(entry),
  })).filter((entry, index, entries) => entry.name && entry.context && entry.need && entry.factIds.length
    && entries.findIndex((other) => other.id === entry.id || other.name === entry.name) === index).slice(0, 6);
  const painIds = new Set(painPoints.map((entry) => entry.id));
  const seenScenes = new Set();
  const usageScenarios = list(source.usageScenarios || source.usage_scenarios).map((entry, index) => ({
    id: text(entry?.id) || `scene-${index + 1}`, title: text(entry?.title),
    environment: text(entry?.environment), action: text(entry?.action), framing: text(entry?.framing),
    actionGroup: getCreationSceneActionGroup(object(entry)),
    actionGroupInferred: entry?.actionGroupInferred === true || !text(entry?.actionGroup || entry?.action_group),
    people: ["none", "hands", "partial-body"].includes(entry?.people) ? entry.people : "hands",
    factIds: factIds(entry),
    painPointIds: strings(entry?.painPointIds || entry?.pain_point_ids).filter((id) => painIds.has(id)),
    source: "analysis-suggestion",
  })).filter((entry) => {
    const key = `${entry.environment}|${entry.action}`.toLowerCase().replace(/\s+/g, "");
    if (!entry.environment || !entry.action || !entry.factIds.length || seenScenes.has(key)) return false;
    seenScenes.add(key);
    return true;
  }).slice(0, 12);
  const marketingRecommendations = groundedPoints(list(source.marketingRecommendations || source.marketing_recommendations).filter((entry) => {
    const references = strings(entry?.factIds || entry?.fact_ids);
    return references.length && references.every((id) => ids.has(id));
  }), "marketing").filter((entry) => !conflicts.some((conflict) => conflict.claims.some((claim) => entry.text.toLowerCase().includes(claim.toLowerCase())))).slice(0, 6);
  return {
    version: 1, confirmedFacts, ...(storyboardOpenings.length ? { storyboardOpenings } : {}),
    ...(primaryFunctionFactIds.length ? { primaryFunctionFactIds } : {}),
    sellingPoints: groundedPoints(source.sellingPoints || source.selling_points, "selling"),
    audienceSegments, marketingRecommendations, painPoints, usageScenarios, unknowns: strings(unknowns), conflicts,
  };
}

// 原文也可能包含冲突值，不能只过滤结构化事实后又从描述/参考备注引入。
export function excludeCreationConflictingClaims(value, insights) {
  const claims = insights?.conflicts?.flatMap((entry) => entry.claims) || [];
  if (!claims.length) return String(value || "");
  return String(value || "").split(/(?<=[。；;\n])|\s*\/\s*/u)
    .filter((part) => !claims.some((claim) => part.toLowerCase().includes(claim.toLowerCase())))
    .join(" ").trim();
}

const SCENE_ROLES = new Set(["benefit", "scene", "brand-story", "scene-fit-1", "scene-fit-2", "scene-fit-3", "after-sales", "human-handheld", "human-wearable"]);

export function isCreationUseSceneTask(item = {}) {
  const brief = item.marketingAssignment?.creativeBrief || item.creative_brief || {};
  if (brief.visual_form === "use-scene") return true;
  if (brief.visual_form && brief.visual_form !== "product-photograph") return false;
  return Boolean(item.sceneAssignment) || item.contentAssignment?.kind === "scene" || SCENE_ROLES.has(item.role)
    || ["authentic-use", "multi-context"].includes(item.scenePolicy);
}

export const CREATION_SUPPORTED_VIEWS_INSTRUCTION = "Show only reference-supported views on one clean sheet; use observed surfaces and detail crops. Preserve the complete sellable unit, surface-specific parts, markings and opening states; unseen surfaces stay unspecified.";

export function allocateCreationProductScenes(roles = [], insights, scenePresets = {}, seed = 0) {
  if (!insights?.usageScenarios?.length && !insights?.confirmedFacts?.length) {
    return roles.map(() => null);
  }
  const scenes = insights?.usageScenarios || [];
  const usedGroups = new Set();
  const usedActions = new Set();
  const candidates = scenes.filter((scene) => {
    const group = getCreationSceneActionGroup(scene);
    const action = getCreationSceneActionGroup({ action: scene.action });
    if (!group || usedGroups.has(group) || usedActions.has(action)) return false;
    usedGroups.add(group);
    usedActions.add(action);
    return true;
  });
  const offset = candidates.length ? Math.abs(seed) % candidates.length : 0;
  const available = [...candidates.slice(offset), ...candidates.slice(0, offset)];
  let ordinal = 0;
  return roles.map((entry) => {
    const role = entry.role;
    const slot = entry.platformSlot || entry;
    if (!SCENE_ROLES.has(role) || ["product-only", "none", "white-background"].includes(slot.scenePolicy)) return null;
    const scene = available[ordinal++];
    if (!scene) return null;
    return {
      ...scene,
      actionGroup: getCreationSceneActionGroup(scene),
      people: role === "human-wearable" ? "partial-body" : role === "human-handheld" ? "hands" : scene.people,
    };
  });
}

export function buildCreationProductInsightPrompt(insights, { role = "", index = 0, sceneAssignment = null, includeScene = true, includeMarketingRecommendations = true, contentAssignment = null, referenceIndexes } = {}) {
  if (!insights && !sceneAssignment) return "";
  const facts = insights?.confirmedFacts || [];
  const selling = insights?.sellingPoints || [];
  const pain = insights?.painPoints || [];
  let focus = [];
  let task = "";
  if (contentAssignment) {
    focus = contentAssignment.kind === "commercial-cg"
      ? contentAssignment.factIds.map((id) => facts.find((fact) => fact.id === id)).filter(Boolean)
      : facts.filter((fact) => contentAssignment.factIds.includes(fact.id));
    const assignedPoints = selling.filter((point) => contentAssignment.sellingPointIds.includes(point.id));
    task = assignedPoints.length ? `BUYING REASONS: ${assignedPoints.map((point) => point.text).join("; ")}.` : "";
  } else if (sceneAssignment?.factIds?.length) {
    focus = facts.filter((fact) => sceneAssignment.factIds.includes(fact.id)).slice(0, 2);
  } else {
    const kinds = ["product-detail", "ingredient-material", "craft-process", "multi-angle"].includes(role) ? ["appearance"]
      : role === "accessory-gift" ? ["package"] : ["function", "usage", "appearance"];
    const candidates = facts.filter((fact) => kinds.includes(fact.kind));
    if (candidates.length) focus = [candidates[index % candidates.length]];
  }
  const point = (role === "after-sales" ? pain : selling)[index % ((role === "after-sales" ? pain : selling).length || 1)];
  const scenePain = insights?.painPoints?.filter((entry) => sceneAssignment?.painPointIds?.includes(entry.id)).slice(0, 1) || [];
  if (!contentAssignment && point && ["hero", "benefit", "usage-suggestion", "after-sales", "effect-comparison"].includes(role)) {
    focus = facts.filter((fact) => point.factIds.includes(fact.id));
    task = `${role === "after-sales" ? "Buyer concern to address visually" : "Single buying reason"}: ${point.text}. Express it through supplied visual evidence and concise labels.`;
  }
  if (!["size-capacity-fit", "spec-table", "accessory-gift"].includes(role) && contentAssignment?.taskKey !== "usage-sequence") focus = selectCreationPromptFacts(focus, { role });
  const focusIds = new Set(focus.map((fact) => fact.id));
  if (!contentAssignment && point && !point.factIds.every((id) => focusIds.has(id))) task = "";
  const recommendations = includeMarketingRecommendations && !["manual", "gap"].includes(contentAssignment?.kind)
    ? (insights?.marketingRecommendations || []).filter((entry) => entry.factIds.length && entry.factIds.every((id) => focusIds.has(id))).slice(0, role === "usage-suggestion" ? 6 : 2)
    : [];
  return [
    task,
    recommendations.length ? `ANALYST MARKETING RECOMMENDATIONS FOR THIS FRAME: ${recommendations.map((entry) => entry.text).join("; ")}.` : "",
    scenePain.length ? `PAIN-POINT CONTEXT: ${scenePain[0].text}.` : "",
    focus.length ? `FRAME EVIDENCE: ${focus.map((fact) => {
      const attached = fact.referenceIndexes.filter((index) => !referenceIndexes || referenceIndexes.includes(index));
      const source = fact.source === "user" ? "user" : attached.length ? "ref " + attached.join(",") : "verified source text";
      return `[${fact.id}; ${source}] ${fact.text}`;
    }).join("; ")}.` : "",
    includeScene && sceneAssignment ? `SCENE TASK: ${sceneAssignment.environment}; ${sceneAssignment.action}; framing ${sceneAssignment.framing || "product-focused action crop"}; people ${sceneAssignment.people}. Keep the product central and the interaction physically plausible for its actual scale, structure and use conditions. Props are context only.` : "",
  ].filter(Boolean).join("\n");
}

// strict JSON schema 与运行时规范化共用字段，兼容 Responses 和 Chat Completions。
const stringSchema = { type: "string" };
const stringListSchema = { type: "array", items: stringSchema };
const indexSchema = { type: "array", items: { type: "integer", minimum: 1 } };
const strictObject = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const arrayOf = (properties, maxItems) => ({ type: "array", maxItems, items: strictObject(properties) });
const pointProperties = { id: stringSchema, text: stringSchema, fact_ids: stringListSchema };
export const CREATION_PRODUCT_INSIGHTS_JSON_SCHEMA = strictObject({
  confirmed_facts: arrayOf({ id: stringSchema, text: stringSchema, kind: { type: "string", enum: FACT_KINDS }, source: { type: "string", enum: ["reference", "user"] }, reference_indexes: indexSchema }, 24),
  primary_function_fact_ids: { ...stringListSchema, maxItems: 3 },
  selling_points: arrayOf(pointProperties, 8),
  audience_segments: arrayOf({ id: stringSchema, name: stringSchema, context: stringSchema, need: stringSchema, purchase_trigger: stringSchema, objection: stringSchema, priority: { type: "string", enum: ["primary", "secondary"] }, fact_ids: stringListSchema }, 6),
  marketing_recommendations: arrayOf(pointProperties, 6),
  storyboard_openings: arrayOf({ slot: { type: "integer", minimum: 1, maximum: MAX_CREATION_STORYBOARD_OPENINGS }, buying_reason: stringSchema, signature_visual: stringSchema, opening: stringSchema, fact_ids: stringListSchema }, MAX_CREATION_STORYBOARD_OPENINGS),
  pain_points: arrayOf(pointProperties, 8),
  usage_scenarios: arrayOf({ id: stringSchema, title: stringSchema, environment: stringSchema, action: stringSchema, action_group: stringSchema, framing: stringSchema, people: { type: "string", enum: ["none", "hands", "partial-body"] }, fact_ids: stringListSchema, pain_point_ids: stringListSchema }, 12),
  unknowns: stringListSchema,
  conflicts: arrayOf({
    text: stringSchema, fact_ids: stringListSchema, claims: stringListSchema, reference_indexes: indexSchema,
    comparisons: { type: "array", minItems: 2, maxItems: 12, items: strictObject({ subject: stringSchema, attribute: stringSchema, condition: stringSchema, value: stringSchema }) },
  }, 12),
});
