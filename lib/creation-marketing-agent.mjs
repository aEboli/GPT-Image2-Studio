import { createHash } from "node:crypto";
import { DEFAULT_REASONING_EFFORT } from "./studio-constants.mjs";
import { isPromptAgentOutputError, requestPromptAgentAnalysis } from "./prompt-agent.mjs";
import { applyCreationPlanEvidenceRequirements, buildCreationPlan, normalizeCreationReferenceAnalysis, normalizeCreationReferenceRoles } from "./creation-planner.mjs";
import { applyCreationMarketingPlan, buildCreationMarketingContext, CREATION_MARKETING_PLAN_MODE } from "./creation-marketing-plan.mjs";
import { buildCreationItemReferenceImages } from "./creation-reference-labels.mjs";
import { readCreationMarketingPartialJson, summarizeCreationMarketingProgress } from "./creation-marketing-progress.mjs";
import { assignCreationIndependentRenderFocus, auditCreationMarketingQuality, buildCreationMarketingQualityRequirements, creationFusionScreenContext, creationMarketingStoryboardRequirements, finalizeCreationMarketingQuality, normalizeCreationMarketingStrategy, recoverAppliedHeatingRidingEvidence, removeRepeatedCreationCapacityCaption } from "./creation-marketing-quality.mjs";
import { MAX_CREATION_STORYBOARD_OPENINGS } from "./creation-product-insights.mjs";
import { recordTextModelCall, runWithTextModelRequest } from "./text-model-stream.mjs";
import { selectCreationMarketingAgent } from "./creation-marketing-personas.mjs";
import { applyCreationMarketingCarousel, buildCreationMarketingCarouselContext, CREATION_MARKETING_CAROUSEL_CONTRACT } from "./creation-marketing-carousel.mjs";
import { auditCreationMarketingCarousel } from "./creation-marketing-carousel-review.mjs";

const parse = (value, fallback) => { if (typeof value !== "string") return value ?? fallback; try { return JSON.parse(value); } catch { return fallback; } };

export const CREATION_MARKETING_PLAN_VERSION = 53;
export const CREATION_MARKETING_CONTRACT_VERSION = 38;
export const CREATION_MARKETING_CAROUSEL_PLAN_VERSION = 61;

const functionalFrameDirections = [
  "俯拍对角摆放，标题用编辑式衬线，两组短说明沿相对边缘分布",
  "低机位前后错开，紧凑竖向标题和清楚的等宽规格小字",
  "用真实使用中景和非对称留白，细无衬线标题置底，关键数据单独放大",
  "两件平视平行陈列，左上大字与横跨画面的底部细字分区",
  "近大远小的三分之四视角，等宽数字领读，衬线说明靠近留白边缘",
  "宽松俯拍，两件分处对角的不同方向，圆体小标题与短句置于中央留白",
  "深浅对照的侧光中景，左侧细长的纵向文字栏和单行标题",
  "布料或其它符合商品的自然承托错落陈列，斜体标题和错位短说明留在右下",
  "正上方平面布局，主标题居中，等宽信息格沿底边排开",
  "斜上方双件同框，留一侧通栏空间给宽字面标题和小号层叠说明",
];

export function creationMarketingInputFingerprint(input = {}, referenceImages = [], { planningContractVersion = CREATION_MARKETING_CONTRACT_VERSION } = {}) {
  const fields = ["productName", "productDescription", "dimensionSpecs", "dimensionUnitMode", "targetLanguage", "imageCount", "ratio", "resolutionTier", "platform", "scenario", "visualLanguage", "industryTemplate", "skuGenerationEnabled", "infographicRebuildEnabled", "skuGenerationRule", "marketingSupplement", "variationSeed"];
  const snapshot = Object.fromEntries(fields.map((key) => [key, String(input[key] ?? "")]));
  if (Object.prototype.hasOwnProperty.call(input, "carouselTextPolicy")) snapshot.carouselTextPolicy = String(input.carouselTextPolicy ?? "");
  snapshot.planningContractVersion = planningContractVersion;
  snapshot.manualReferences = normalizeCreationReferenceRoles(input.referenceImageRoles).filter((entry) => entry.roleManuallyEdited || entry.role === "reference-product").map(({ index, filename, role, note }) => ({ index, filename, role, note }));
  snapshot.selectedRoles = parse(input.selectedRoles, []);
  snapshot.references = referenceImages.map((image) => ({ filename: image.filename || image.name, content: image.base64 || image.buffer?.toString("base64") || "" }));
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

export function requestCreationMarketingPlan(options) {
  return runWithTextModelRequest(() => runCreationMarketingPlan(options));
}

export function requestCreationMarketingCarouselPlan(options) {
  return runWithTextModelRequest(() => runCreationMarketingCarouselPlan(options));
}

function resolveAnalyzedReferenceRoles(referenceImages, suppliedRoles, analysis, primaryIndex) {
  // 分析可以补充分工，不能把请求开始时选定的主体换成辅助图。
  return referenceImages.map((image, index) => {
    const supplied = suppliedRoles.find((entry) => entry.index === index + 1);
    const analyzed = analysis.recommendations.find((entry) => entry.index === index + 1);
    const entry = supplied && (supplied.roleManuallyEdited || supplied.role === "reference-product") ? supplied : analyzed || supplied || {};
    const role = index + 1 === primaryIndex ? (supplied?.role === "reference-product" ? "reference-product" : "product") : entry.role === "reference-product" ? "product" : entry.role || "other";
    const dimensions = entry.role === "dimensions" && analyzed && supplied ? {
      note: entry.note || analyzed.note || supplied.note,
      dimensionGroups: entry.dimensionGroups || analyzed.dimensionGroups || supplied.dimensionGroups,
    } : {};
    return { ...entry, ...dimensions, index: index + 1, filename: image.filename || image.name, role };
  });
}

function plannerInsights(insights) {
  const { storyboardOpenings, usageScenarios, marketingRecommendations = [], ...facts } = insights || {};
  return { ...facts, marketingRecommendations: marketingRecommendations.map(({ id, factIds }) => ({ id, factIds })) };
}

async function runCreationMarketingCarouselPlan({ input, referenceImages = [], config, fetchImpl = fetch, onProgress, signal, loadBatchAnalysis, batchReview }) {
  const count = Number(input.imageCount);
  const startedAt = Date.now();
  const requestTrace = { calls: [], validationMs: 0, requests: 0 };
  const report = (event) => onProgress?.({ total: count, elapsedMs: Date.now() - startedAt, requestTrace: structuredClone(requestTrace), ...event });
  const variationSeed = String(input.variationSeed || "");
  try {
    report({ stage: "preparing", message: "正在整理商品资料和轮播图位。" });
    const countForPlatform = Math.min(count, 18);
    const requestedOverrides = { ...parse(input.platformSetOverrides, {}) };
    const carouselTextPolicy = requestedOverrides.textPolicy === "none" || input.carouselTextPolicy === "none"
      ? "none" : input.carouselTextPolicy === "legacy" ? "legacy" : "scene-copy";
    delete requestedOverrides.textPolicy;
    const baseInput = { ...input, imageCount: countForPlatform,
      platformSetOverrides: { ...requestedOverrides, imageCount: countForPlatform } };
    const suppliedRoles = normalizeCreationReferenceRoles(input.referenceImageRoles);
    const contextInput = { ...input, carouselTextPolicy, selectedRoles: parse(input.selectedRoles, []) };
    let basePlan = buildCreationPlan(baseInput);
    let context = buildCreationMarketingCarouselContext(contextInput, basePlan, referenceImages);
    let primaryIndex = context.primary_reference_index;
    function applyAnalysis(analysis) {
      const referenceImageRoles = resolveAnalyzedReferenceRoles(referenceImages, suppliedRoles, analysis, primaryIndex);
      basePlan = buildCreationPlan({ ...baseInput, referenceImageRoles, productInsights: analysis.productInsights,
        audienceStrategy: analysis.audienceStrategy, skuSubjects: parse(input.skuSubjects, []).length ? input.skuSubjects : analysis.skuSubjects });
      context = { ...buildCreationMarketingCarouselContext({ ...contextInput, analysisValidated: true }, basePlan, referenceImages),
        primary_reference_index: primaryIndex };
    }
    const hasExplicitSubject = suppliedRoles.some(({ role, roleManuallyEdited }) => role === "reference-product" || role === "product" && roleManuallyEdited);
    function selectAnalyzedSubject(analysis) {
      if (hasExplicitSubject || !referenceImages.length) return;
      const subject = analysis.recommendations.find(({ role }) => role === "reference-product")
        || analysis.recommendations.find(({ role }) => role === "product");
      primaryIndex = subject?.index || primaryIndex;
    }
    requestTrace.prepareMs = Date.now() - startedAt;
    requestTrace.analysis = { source: context.reuse_analysis ? "applied" : "combined" };
    if (!context.reuse_analysis && loadBatchAnalysis) {
      const analysisStartedAt = Date.now();
      report({ stage: "waiting", message: "正在准备批次共用的商品事实与候选成交主张。" });
      try {
        const result = await loadBatchAnalysis({ signal, primaryIndex: hasExplicitSubject ? primaryIndex : 0 });
        selectAnalyzedSubject(result.analysis);
        applyAnalysis(result.analysis);
        requestTrace.analysis = { source: context.reuse_analysis ? "batch" : "combined", waitMs: Date.now() - analysisStartedAt, requestTrace: result.requestTrace };
      } catch (error) {
        if (signal?.aborted || !isPromptAgentOutputError(error)) throw error;
        requestTrace.analysis = { source: "combined", waitMs: Date.now() - analysisStartedAt };
      }
    }
    const recent = () => batchReview?.recent(variationSeed, CREATION_MARKETING_CAROUSEL_CONTRACT) || [];
    const batchContext = () => {
      const directions = recent();
      return {
        ...(directions.length ? { batch_directions: directions } : {}),
        ...(input.marketingBatchId ? { batch_position: Number(input.marketingBatchPosition),
          candidate_claims: (basePlan.productInsights?.storyboardOpenings || []).map(({ slot, buyingReason, signatureVisual, factIds }) =>
            ({ slot, buying_reason: buyingReason, evidence: signatureVisual, fact_ids: factIds })) } : {}),
      };
    };
    let lastOutputAt = 0;
    async function requestDraft(requestContext) {
      signal?.throwIfAborted();
      requestTrace.requests += 1;
      return requestPromptAgentAnalysis({
        ...config, images: requestContext.reuse_analysis ? [] : referenceImages, mode: CREATION_MARKETING_PLAN_MODE,
        contextPrompt: JSON.stringify({ ...requestContext, allow_empty_items: true }),
        reasoningEffort: input.reasoningEffort || config?.reasoningEffort || DEFAULT_REASONING_EFFORT,
        fetchImpl, signal, onProgress(event) {
          const repairRound = requestContext.repair_request?.round || 0;
          recordTextModelCall(requestTrace, event, { repairRound });
          requestTrace.postCount = requestTrace.calls.length;
          if (event.stage === "receiving") {
            if (Date.now() - lastOutputAt < 150) return;
            lastOutputAt = Date.now();
            report({ ...event, stage: repairRound ? "repairing" : "receiving", receivedCharacters: event.text.length,
              ...(repairRound ? {} : summarizeCreationMarketingProgress(readCreationMarketingPartialJson(event.text))) });
          } else {
            lastOutputAt = 0;
            report(event);
          }
        },
      });
    }
    let json = { items: [] };
    let draftError;
    try {
      json = await requestDraft({ ...context, ...batchContext() });
    } catch (error) {
      if (signal?.aborted || !isPromptAgentOutputError(error)) throw error;
      draftError = error;
    }
    let validationStartedAt = Date.now();
    report({ stage: "validating", ...summarizeCreationMarketingProgress(json), message: "正在核对逐图证据、文案和参考图。" });
    if (!context.reuse_analysis) {
      const analysis = normalizeCreationReferenceAnalysis(json, referenceImages.map((image) => image.filename || image.name), {
        referenceImageRoles: suppliedRoles, userFacts: [input.productName, input.productDescription, input.sellingPoints].filter(Boolean).join("\n"),
      });
      // 单次合并请求在写图位前已经看到此索引，附件按同一索引解释。
      applyAnalysis(analysis);
    }
    if (!context.reuse_analysis) {
      const userIdentity = [basePlan.productName, basePlan.productDescription].find((value) => value?.trim());
      const identity = primaryIndex
        ? { text: "所选主体参考图提供本商品的可见外观。", source: "reference", referenceIndexes: [primaryIndex] }
        : userIdentity ? { text: userIdentity, source: "user", referenceIndexes: [] } : null;
      if (identity) {
        const productInsights = { ...basePlan.productInsights, confirmedFacts: [{ id: "marketing-subject", kind: "appearance", ...identity }] };
        basePlan = { ...basePlan, productInsights };
        context = { ...context, product_insights: { ...context.product_insights, confirmedFacts: productInsights.confirmedFacts }, reuse_analysis: true };
      }
    }
    const apply = (payload, fillMissing = false) => applyCreationMarketingCarousel(basePlan, payload, {
      context, referenceImages, fillMissing, validateItem: (item) => buildCreationItemReferenceImages(item, referenceImages, basePlan.referenceImageRoles),
    });
    const audit = (plan) => auditCreationMarketingCarousel(plan, { lockedItems: context.locked_items, batchReview, variationSeed });
    let plan = apply(json);
    const sizeSlot = plan.slots.find(item => item.marketingAssignment.sizeComparison);
    if (sizeSlot) context.size_comparison_slot = sizeSlot.marketingAssignment.sourceIndex;
    let quality = audit(plan);
    requestTrace.validationMs += Date.now() - validationStartedAt;
    const repairs = [];
    for (let round = 1; round <= 2; round += 1) {
      signal?.throwIfAborted();
      const byIndex = new Map(plan.items.filter(({ itemKind }) => itemKind === "carousel")
        .map((item) => [item.marketingAssignment.sourceIndex, item]));
      const requested = new Map();
      for (const item of plan.marketingPlan.validation.removedItems) {
        if (item.sourceIndex <= count) requested.set(item.sourceIndex, item.reason);
      }
      for (let sourceIndex = 1; sourceIndex <= count; sourceIndex += 1) {
        if (!byIndex.has(sourceIndex)) requested.set(sourceIndex, requested.get(sourceIndex) || "需要一项可执行的画面任务。");
      }
      for (const issue of quality.issues) {
        if (issue.sourceIndex && issue.itemId && issue.code !== "unsupported-functional-render"
          && (byIndex.get(issue.sourceIndex)?.marketingAssignment?.factIds?.length
            || issue.code === "carousel-invalid-facts" && context.product_insights.confirmedFacts?.length)
          && !byIndex.get(issue.sourceIndex)?.marketingAssignment?.sizeComparison
          && !context.locked_items.some(({ source_index }) => source_index === issue.sourceIndex)
          && !byIndex.get(issue.sourceIndex)?.constraints?.some(({ level }) => level === "blocking")) {
          requested.set(issue.sourceIndex, issue.message);
        }
      }
      const missing = [...requested.keys()].filter((index) => !byIndex.has(index));
      const simplified = missing.length > 0 && context.reuse_analysis
        && (missing.length === count || round === 2);
      if (simplified) {
        const missingSet = new Set(missing);
        for (const index of requested.keys()) if (!missingSet.has(index)) requested.delete(index);
      }
      const strategyOnly = !requested.size && quality.issues.some(({ itemId }) => !itemId);
      if (!requested.size && !strategyOnly) break;
      const usedIds = new Set(plan.items.map(({ itemId }) => itemId));
      const targets = [...requested].sort(([a], [b]) => a - b).map(([source_index, reason]) => {
        const locked = context.locked_items.find((entry) => entry.source_index === source_index);
        let item_id = byIndex.get(source_index)?.itemId || locked?.item_id;
        if (!item_id) {
          item_id = `marketing-repair-${source_index}`;
          while (usedIds.has(item_id)) item_id += "-repair";
        }
        usedIds.add(item_id);
        return { ...json.items?.[source_index - 1], item_id, source_index, reason };
      });
      const targeted = new Set(targets.map(({ source_index }) => source_index));
      const record = { round, targetItemIds: targets.map(({ item_id }) => item_id), beforeIssues: quality.issues.length,
        ...(simplified ? { simplified: true } : {}) };
      report({ stage: "repairing", repairRound: round, quality,
        message: simplified ? `正在用单幅实物画面重新策划 ${targets.length} 个图位。`
          : targets.length ? `正在复核并修正 ${targets.length} 个图位。` : "正在修正整套成交主张。" });
      try {
        const patch = await requestDraft({ ...context, ...batchContext(), task_count: targets.length, reuse_analysis: true,
          suite_strategy: json.suite_strategy, repair_request: {
            round, strategy_only: strategyOnly, original_task_count: count,
            ...(simplified ? { simplified: true } : { issues: quality.issues }),
            targets: simplified ? targets.map(({ item_id, source_index, reason }) => ({ item_id, source_index, reason,
              selected_role: context.selected_roles[source_index - 1] || "",
              required_image_type: context.mandatory_slots.find((slot) => slot.source_index === source_index)?.image_type || "",
            })) : targets,
            accepted_items: [...byIndex].filter(([index]) => !targeted.has(index)).map(([index, item]) => ({
              item_id: item.itemId, image_type: item.imageType, source_index: index, fact_ids: item.marketingAssignment.factIds,
              prompt: item.marketingAssignment.authoredPrompt, creative_brief: item.marketingAssignment.creativeBrief,
            })),
          } });
        validationStartedAt = Date.now();
        const returned = Array.isArray(patch.items) ? patch.items : [];
        const expected = new Map(targets.map(({ item_id, source_index }) => [item_id, source_index]));
        const targetIdsByIndex = new Map(targets.map(({ item_id, source_index }) => [source_index, item_id]));
        const items = Array.isArray(json.items) ? [...json.items] : [];
        const edited = new Set();
        for (const item of returned) {
          const itemId = item?.item_id || item?.itemId || targetIdsByIndex.get(Number(item?.source_index ?? item?.sourceIndex));
          const index = expected.get(itemId);
          if (!index || edited.has(index)) continue;
          const brief = item.creative_brief ?? item.creativeBrief;
          items[index - 1] = simplified ? { ...item, item_id: itemId,
            creative_brief: { ...brief, layout_kind: "single", panels: [] } } : { ...item, item_id: itemId };
          edited.add(index);
        }
        if (returned.length && !edited.size) throw new Error("局部修复未返回指定图位。");
        const candidateJson = { ...json, items, suite_strategy: patch.suite_strategy || json.suite_strategy };
        let candidate = apply(candidateJson);
        let candidateQuality = audit(candidate);
        const validEdits = new Set(candidate.items.filter(({ itemKind }) => itemKind === "carousel")
          .map(({ marketingAssignment }) => marketingAssignment.sourceIndex));
        for (const index of edited) {
          const prior = byIndex.get(index);
          if (prior && !prior.marketingAssignment.factIds.length
            && candidateQuality.issues.some(issue => issue.sourceIndex === index && issue.code === "carousel-invalid-facts")) validEdits.delete(index);
          if (!validEdits.has(index)) candidateJson.items[index - 1] = json.items?.[index - 1];
        }
        if ([...edited].some((index) => !validEdits.has(index))) {
          candidate = apply(candidateJson);
          candidateQuality = audit(candidate);
        }
        const preserved = new Map(candidate.items.filter(({ itemKind }) => itemKind === "carousel").map((item) => [item.marketingAssignment.sourceIndex, item]));
        if ([...byIndex].some(([index, item]) => !preserved.has(index) || !targeted.has(index) && preserved.get(index).prompt !== item.prompt)) {
          throw new Error("局修未保留原有有效图位。");
        }
        const beforeCount = byIndex.size;
        const afterCount = preserved.size;
        if (afterCount < beforeCount || afterCount === beforeCount && candidateQuality.issues.length > quality.issues.length) {
          throw new Error("局修未改善现有证据或轮播编排。");
        }
        json = candidateJson;
        plan = candidate;
        quality = candidateQuality;
        requestTrace.validationMs += Date.now() - validationStartedAt;
      } catch (error) {
        if (signal?.aborted) throw error;
        record.rejection = error.message;
      }
      record.afterIssues = quality.issues.length;
      repairs.push(record);
    }
    if (plan.imageCount < count) {
      if (draftError && !plan.imageCount && repairs.every(({ rejection }) => rejection)) throw draftError;
      const fallbackIndexes = new Set(plan.items.map(({ marketingAssignment }) => marketingAssignment?.sourceIndex));
      plan = apply(json, true);
      quality = audit(plan);
      for (const item of plan.items) {
        const sourceIndex = item.marketingAssignment?.sourceIndex;
        if (sourceIndex && !fallbackIndexes.has(sourceIndex)) quality.issues.push({
          code: "fallback-shot", itemId: item.itemId, sourceIndex, message: "本图使用当前商品资料补齐画面规划。",
        });
      }
    } else {
      quality = audit(plan);
    }
    if (quality.issues.some(({ code }) => code === "batch-duplicate-reason") && plan.marketingPlan.suiteStrategy) {
      plan.marketingPlan.suiteStrategy.proposalKind = "variant";
    }
    const items = plan.items;
    const carousel = items.filter(({ itemKind }) => itemKind === "carousel");
    const validation = plan.marketingPlan.validation;
    const accepted = new Set(carousel.map(({ marketingAssignment }) => marketingAssignment.sourceIndex));
    validation.acceptedCount = carousel.length;
    if (!carousel.length) {
      const reasons = [...new Set(validation.removedItems.filter(({ sourceIndex }) => sourceIndex <= count).map(({ reason }) => reason))].slice(0, 2);
      const detail = validation.returnedCount ? reasons.join("；") : draftError?.message || "模型未返回轮播图位。";
      const lastRepairError = repairs.at(-1)?.rejection;
      const message = `AI 营销规划校验失败（0/${count} 张可用）。${detail}${lastRepairError ? ` 局部修复也未完成：${lastRepairError}` : ""}`;
      throw Object.assign(new Error(message), {
        marketingValidation: validation, marketingQuality: { ...quality, repairRounds: repairs.length, repairs },
      });
    }
    if (context.mandatory_slots.some(({ source_index }) => !accepted.has(source_index))
      || context.locked_items.some(({ source_index }) => !accepted.has(source_index))) {
      throw Object.assign(new Error("平台必需图或用户锁定图位未通过校验。"), { marketingValidation: validation, marketingQuality: quality });
    }
    const removedIndexes = new Set(validation.removedItems.map(({ sourceIndex }) => sourceIndex));
    for (let index = 1; index <= count; index += 1) {
      if (!accepted.has(index) && !removedIndexes.has(index)) validation.removedItems.push({ sourceIndex: index, title: `第 ${index} 张`, reason: "未取得可核对且独立的画面规划。" });
    }
    Object.assign(validation, { missingCount: 0, pendingCount: 0 });
    const effectiveRoles = context.selected_roles.length ? carousel.map(({ marketingAssignment }) => context.selected_roles[marketingAssignment.sourceIndex - 1] || "") : [];
    const warnings = quality.issues.map(({ code, itemId, message }) => ({ code: `marketing-quality-${code}`, itemId, level: "warning", message }));
    const result = applyCreationPlanEvidenceRequirements({ ...plan, items, slots: carousel, warnings: [...plan.warnings, ...warnings],
      selectedRoles: carousel.map(({ role }) => role), platformSetOverrides: { ...plan.platformSetOverrides, imageCount: carousel.length },
      marketingPlan: { ...plan.marketingPlan, version: CREATION_MARKETING_CAROUSEL_PLAN_VERSION, primaryReferenceIndex: primaryIndex,
        inputFingerprint: creationMarketingInputFingerprint({ ...input, imageCount: carousel.length, selectedRoles: effectiveRoles, carouselTextPolicy: context.carousel_text_policy }, referenceImages,
          { planningContractVersion: CREATION_MARKETING_CAROUSEL_CONTRACT }), requestTrace, model: config?.responsesModel, createdAt: new Date().toISOString(),
        marketingSupplement: context.user_supplement, variationSeed, selectedRoles: context.selected_roles, effectiveSelectedRoles: effectiveRoles,
        lockedItems: context.locked_items, quality: { ...quality, repairRounds: repairs.length, repairs, status: warnings.length ? "warning" : "passed", blockedItemIds: [] } },
    });
    requestTrace.totalMs = Date.now() - startedAt;
    signal?.throwIfAborted();
    const partial = result.imageCount !== count;
    if (!partial || input.marketingBatchId) batchReview?.accept(result, variationSeed, new Set(context.locked_items.map(({ item_id }) => item_id)));
    report({ stage: partial ? "partial" : "complete", ...summarizeCreationMarketingProgress(result),
      message: partial ? `计划请求 ${count} 张，其中 ${result.imageCount} 张可生成。` : `${count} 条已确认图位可生成。` });
    return result;
  } catch (error) {
    requestTrace.totalMs = Date.now() - startedAt;
    report({ stage: signal?.aborted ? "interrupted" : "error", validation: error.marketingValidation, quality: error.marketingQuality, message: error.message });
    throw error;
  }
}

async function runCreationMarketingPlan({ input, referenceImages = [], config, fetchImpl = fetch, onProgress, signal, agentSelector = selectCreationMarketingAgent, loadBatchAnalysis, batchReview }) {
  const count = Number(input.imageCount);
  const startedAt = Date.now();
  let lastOutputAt = 0;
  let attempt = 0;
  const requestTrace = { calls: [], validationMs: 0 };
  const report = (event) => onProgress?.({ ...event, requestTrace: structuredClone(requestTrace), productName: String(input.productName || "").slice(0, 160), attempt, total: count, elapsedMs: Date.now() - startedAt });
  report({ stage: "preparing", message: `正在整理商品资料与 ${referenceImages.length} 张参考图。` });
  try {
    const originalOverrides = parse(input.platformSetOverrides, {});
    const baseInput = { ...input, imageCount: Math.min(count, 18), platformSetOverrides: { ...originalOverrides, imageCount: Math.min(count, 18) } };
    let initial = buildCreationPlan(baseInput);
    const contextInput = { ...input, selectedRoles: parse(input.selectedRoles, []) };
    let context = buildCreationMarketingContext(contextInput, initial, referenceImages);
    if (context.reuse_analysis && context.quality_requirements.fusionInformation?.length) {
      const productInsights = recoverAppliedHeatingRidingEvidence(initial, referenceImages);
      if (productInsights !== initial.productInsights) {
        initial = buildCreationPlan({ ...baseInput, productInsights });
        context = buildCreationMarketingContext(contextInput, initial, referenceImages);
      }
    }
    let primaryIndex = context.primary_reference_index;
    const suppliedRoles = normalizeCreationReferenceRoles(input.referenceImageRoles);
    let analysis = context.reuse_analysis
      ? { productInsights: initial.productInsights, audienceStrategy: initial.audienceStrategy, skuSubjects: initial.skuSubjects, recommendations: suppliedRoles }
      : null;
    const buildAnalyzedPlan = (resolvedAnalysis) => {
      const referenceImageRoles = resolveAnalyzedReferenceRoles(referenceImages, suppliedRoles, resolvedAnalysis, primaryIndex);
      return buildCreationPlan({ ...baseInput, referenceImageRoles, productInsights: resolvedAnalysis.productInsights,
        audienceStrategy: resolvedAnalysis.audienceStrategy, skuSubjects: parse(input.skuSubjects, []).length ? input.skuSubjects : resolvedAnalysis.skuSubjects });
    };
    const variationSeed = String(input.variationSeed || "");
    const creativeAgent = agentSelector(variationSeed ? `${input.clientSessionId || ""}:${creationMarketingInputFingerprint(input, referenceImages)}` : "");
    let analyzedPlan;
    requestTrace.prepareMs = Date.now() - startedAt;
    requestTrace.analysis = { source: analysis ? "applied" : "combined" };
    if (!analysis && loadBatchAnalysis) {
      const analysisStartedAt = Date.now();
      report({ stage: "waiting", message: "正在准备本批次共用的商品分析。" });
      const knownSubject = suppliedRoles.find((entry) => entry.role === "reference-product")
        || suppliedRoles.find((entry) => entry.role === "product" && entry.roleManuallyEdited);
      if (knownSubject) primaryIndex = knownSubject.index;
      const resolved = await loadBatchAnalysis({ signal, primaryIndex: knownSubject?.index || 0 });
      requestTrace.analysis = { source: "batch", waitMs: Date.now() - analysisStartedAt, requestTrace: resolved.requestTrace };
      analysis = resolved.analysis;
      if (!analysis.productInsights?.confirmedFacts?.length) throw new Error("商品分析没有取得可用事实，请检查商品资料或重新识别。");
      if (!knownSubject && referenceImages.length) {
        const available = analysis.recommendations.filter((entry) => !suppliedRoles.some((supplied) => supplied.index === entry.index && supplied.roleManuallyEdited));
        const subject = available.find((entry) => entry.role === "reference-product") || available.find((entry) => entry.role === "product");
        primaryIndex = subject?.index || primaryIndex;
      }
      analyzedPlan = buildAnalyzedPlan(analysis);
      analyzedPlan.productInsights.primaryFunctionFactIds = buildCreationMarketingQualityRequirements(analyzedPlan, {
        functionalRenders: Boolean(context.functional_render_slots),
      }).primaryFunctionFactIds.slice(0, 1);
      context = buildCreationMarketingContext({ ...contextInput, analysisValidated: true }, analyzedPlan, referenceImages);
      context.primary_reference_index = primaryIndex;
      if (!context.reuse_analysis) throw new Error("共享商品分析没有可用于规划的已校验事实，请核对商品资料。");
    }
    context.creative_agent = creativeAgent;
    const batchDirections = batchReview?.recent(variationSeed);
    if (batchDirections?.length) context.batch_directions = batchDirections;
    if (context.reuse_analysis) {
      context.sku_subjects = analyzedPlan?.skuSubjects || initial.skuSubjects;
      const position = Number(input.marketingBatchPosition);
      const openings = context.product_insights.storyboardOpenings || [];
      const start = input.marketingBatchId && openings.find((entry) => entry.slot === position);
      const sourceIndex = context.suite_content?.information_slots[0];
      if (start) {
        context.storyboard_start = start.buyingReason && sourceIndex ? { ...start, sourceIndex } : start;
      } else if (sourceIndex && loadBatchAnalysis && requestTrace.analysis.source === "batch"
        && Number.isInteger(position) && position > 0 && position <= MAX_CREATION_STORYBOARD_OPENINGS) {
        const usedIds = new Set(openings.flatMap((entry) => entry.factIds));
        const unused = context.product_insights.confirmedFacts.filter(({ id }) => !usedIds.has(id));
        const gapIndex = position - 1 - openings.filter(({ slot }) => slot < position).length;
        const fact = unused[gapIndex];
        context.storyboard_start = { slot: position, sourceIndex, factIds: fact ? [fact.id] : [] };
      }
      context.quality_requirements = creationMarketingStoryboardRequirements(context.quality_requirements, openings,
        context.storyboard_start, { batchSize: input.marketingBatchSize, userSupplement: context.user_supplement, selectedRoles: context.selected_roles,
          functionalRenders: Boolean(context.functional_render_slots) });
    }
    const position = Number(input.marketingBatchPosition);
    const independentRenderFocus = context.functional_render_slots?.length >= 3 && input.marketingBatchId
      && Number(input.marketingBatchSize) > 1 && !context.user_supplement && !context.locked_items.length
      && !context.selected_roles.some(Boolean)
      ? assignCreationIndependentRenderFocus(context.product_insights, context.storyboard_start) : [];
    if (context.reuse_analysis) context.product_insights = plannerInsights(context.product_insights);
    if (independentRenderFocus.length) context.independent_render_focus = independentRenderFocus;
    if (context.functional_render_slots && input.marketingBatchId && functionalFrameDirections[position - 1] && !context.user_supplement) {
      context.functional_frame_directions = {
        fusion: functionalFrameDirections[position - 1],
        independent: [functionalFrameDirections[(position + 2) % functionalFrameDirections.length],
          functionalFrameDirections[(position + 5) % functionalFrameDirections.length]],
      };
    }
    const fusionScreenDemo = creationFusionScreenContext(context.storyboard_start, context.user_supplement);
    if (fusionScreenDemo !== undefined) context.fusion_screen_demo = fusionScreenDemo;
    const requestDraft = async (requestContext) => {
      signal?.throwIfAborted();
      requestTrace.requests = (requestTrace.requests || 0) + 1;
      return requestPromptAgentAnalysis({ ...config, images: requestContext.reuse_analysis ? [] : referenceImages, mode: CREATION_MARKETING_PLAN_MODE, contextPrompt: JSON.stringify(requestContext), reasoningEffort: input.reasoningEffort || config?.reasoningEffort || DEFAULT_REASONING_EFFORT, fetchImpl, signal,
      onProgress: (event) => {
        attempt = event.attempt || attempt || 1;
        recordTextModelCall(requestTrace, { ...event, attempt }, { repairRound: requestContext.repair_request?.round || 0 });
        requestTrace.postCount = requestTrace.calls.length;
        if (event.requestId) requestTrace.requestId = event.requestId;
        requestTrace.attempts = attempt;
        if (Number.isFinite(event.firstTextMs)) requestTrace.firstTextMs = event.firstTextMs;
        if (event.stage === "retrying") requestTrace.retryReason = event.message;
        if (!onProgress) return;
        if (event.stage === "receiving") {
          if (Date.now() - lastOutputAt < 150) return;
          lastOutputAt = Date.now();
          report({ stage: requestContext.repair_request ? "repairing" : "receiving", receivedCharacters: event.text.length,
            text: event.text, requestId: event.requestId, firstTextMs: event.firstTextMs, transport: event.transport,
            callId: event.callId, timing: event.timing, usage: event.usage,
            ...(requestContext.repair_request ? {} : summarizeCreationMarketingProgress(readCreationMarketingPartialJson(event.text))),
            message: requestContext.repair_request ? "正在接收问题图片的修复，合格项保持不变。" : "正在接收模型的营销规划，条目尚待校验。" });
        } else {
          lastOutputAt = 0;
          report({ ...event, attempt });
        }
      },
      });
    };
    let json = await requestDraft(context);
    let validationStartedAt = Date.now();
    report({ stage: "validating", ...summarizeCreationMarketingProgress(json), message: `正在校验 ${count} 条提示词、商品事实与参考图分配。` });
    analysis ||= normalizeCreationReferenceAnalysis(json, referenceImages.map((image) => image.filename || image.name), { referenceImageRoles: primaryIndex ? [{ index: primaryIndex, role: "reference-product" }] : suppliedRoles, userFacts: [input.productName, input.productDescription, input.sellingPoints].filter(Boolean).join("\n") });
    const basePlan = analyzedPlan || buildAnalyzedPlan(analysis);
    const referenceImageRoles = basePlan.referenceImageRoles;
    const reviewOptions = { lockedItems: context.locked_items, selectedRoles: context.selected_roles, batchReview, variationSeed,
      storyboardStart: context.storyboard_start, userSupplement: context.user_supplement, batchSize: input.marketingBatchSize,
      functionalRenderSlots: context.functional_render_slots, independentRenderFocus, fusionScreenDemo };
    const apply = (payload, allowStrategyRepair = false) => applyCreationMarketingPlan(basePlan, payload, { count, referenceCount: referenceImages.length, primaryIndex, referenceImages, creativeAgent, storyboardStart: context.storyboard_start, lockedItems: context.locked_items, selectedRoles: context.selected_roles, allowStrategyRepair, allowEmpty: true,
      functionalRenders: Boolean(context.functional_render_slots), fusionScreenDemo, userSupplement: context.user_supplement,
      validateItem: (item) => buildCreationItemReferenceImages(item, referenceImages, referenceImageRoles),
    });
    let plan = apply(json, true);
    let quality = auditCreationMarketingQuality(plan, reviewOptions);
    requestTrace.validationMs += Date.now() - validationStartedAt;
    const repairs = [];
    for (let round = 1; round <= 2; round += 1) {
      signal?.throwIfAborted();
      const draftRows = Array.isArray(json.items) ? json.items : [];
      const rejected = new Map(plan.marketingPlan.validation.removedItems.filter((entry) => entry.sourceIndex <= count).map((entry) => [entry.sourceIndex, entry]));
      for (let index = plan.marketingPlan.validation.returnedCount + 1; index <= count; index += 1) {
        rejected.set(index, { sourceIndex: index, reason: "模型未返回本张图片的完整规划。" });
      }
      const missingRenders = quality.issues.filter(({ code, itemId }) => code === "functional-render-missing" && itemId);
      const priorityRenders = round === 2 ? missingRenders
        : missingRenders.filter(({ functionalRole, factIds }) => functionalRole === "fusion" && factIds?.length);
      // Repair missing buyer facts before spending the remaining round on stylistic revisions.
      const priorityRenderIds = new Set([...missingRenders, ...quality.issues.filter(({ code, itemId }) =>
        itemId && ["functional-render-focus-assignment", "functional-render-screen-evidence"].includes(code))].map(({ itemId }) => itemId));
      const reviewIssues = !rejected.size && priorityRenders.length
        ? quality.issues.filter(({ itemId }) => priorityRenderIds.has(itemId)) : quality.issues;
      const strategyIssues = reviewIssues.filter((issue) => ["strategy-missing", "strategy-invalid", "strategy-proof-missing",
        "strategy-proof-unsupported", "storyboard-reason", "batch-duplicate-reason"].includes(issue.code));
      const storyboard = reviewOptions.storyboardStart;
      const repairable = reviewIssues.filter((issue) => {
        if (issue.code === "layout-repetition") return false;
        if (issue.code !== "duplicate-task") return true;
        if (issue.functionalRole) return true;
        return storyboard?.sourceIndex && issue.sourceIndex > storyboard.sourceIndex && issue.confidence === "high"
          && !context.user_supplement && !context.selected_roles[issue.sourceIndex - 1];
      });
      const reassignStoryboard = Boolean(storyboard?.sourceIndex
        && (storyboard.buyingReason || storyboard.factIds?.length)
        && strategyIssues.some((issue) => issue.code === "batch-duplicate-reason" && issue.sourceIndex === storyboard.sourceIndex)
        && (!quality.issues.some((issue) => issue.code === "storyboard-reason")
          || storyboard.factIds?.length === plan.marketingPlan.suiteStrategy?.primaryFactIds.length
            && storyboard.factIds.every((id) => plan.marketingPlan.suiteStrategy.primaryFactIds.includes(id))));
      const repairStateConflict = Boolean(storyboard?.signatureVisual
        && repairable.some((issue) => issue.code === "product-state-conflict" && issue.sourceIndex === storyboard.sourceIndex));
      const reframeStoryboard = repairStateConflict || Boolean(storyboard?.signatureVisual && !reassignStoryboard
        && repairable.some((issue) => ["batch-duplicate-task", "catalog-like-opening", "full-area-effect-off-theme", "batch-function-off-theme",
          "off-storyboard-copy", "off-storyboard-evidence", "reserved-opening-action", "unspecified-capacity-scope", "mixed-measurement-layout",
          "missing-opening-dimension-copy"].includes(issue.code) && issue.sourceIndex === storyboard.sourceIndex)
        && !context.selected_roles[storyboard.sourceIndex - 1]);
      const repairStoryboard = reframeStoryboard ? { ...storyboard, signatureVisual: "",
        ...(repairStateConflict ? { opening: undefined } : {}) } : storyboard;
      const targets = plan.items.filter((item) => repairable.some((issue) => issue.itemId === item.itemId)
        && !context.locked_items.some((locked) => locked.item_id === item.itemId)
        && !item.constraints?.some((rule) => rule.level === "blocking")
        && (!context.selected_roles[item.marketingAssignment.sourceIndex - 1]
          || repairable.some((issue) => issue.itemId === item.itemId && issue.functionalRole === undefined))
        && !(quality.issues.some((issue) => issue.itemId === item.itemId && issue.code === "functional-proof-missing")
          && context.selected_roles[item.marketingAssignment.sourceIndex - 1] && !["hero", "effect-comparison"].includes(item.role)));
      const usedIds = new Set(plan.items.map((item) => item.itemId));
      for (const [sourceIndex, entry] of rejected) {
        const row = draftRows[sourceIndex - 1];
        let itemId = typeof row?.item_id === "string" ? row.item_id.trim() : "";
        if (!itemId || usedIds.has(itemId) || draftRows.filter((item) => item?.item_id === itemId).length > 1) {
          itemId = `marketing-repair-${sourceIndex}`;
          while (usedIds.has(itemId) || draftRows.some((item) => item?.item_id === itemId)) itemId += "-repair";
        }
        usedIds.add(itemId);
        targets.push({ itemId, marketingAssignment: { sourceIndex }, rejectionReason: entry.reason, constraints: basePlan.platformProfile?.slots?.[sourceIndex - 1]?.constraints || [] });
      }
      targets.sort((left, right) => left.marketingAssignment.sourceIndex - right.marketingAssignment.sourceIndex);
      const targetIds = targets.map((item) => item.itemId);
      const strategyOnly = !targets.length && strategyIssues.length > 0;
      if (!targets.length && !strategyOnly) break;
      const restoreAssignedReason = strategyOnly && storyboard?.buyingReason
        && strategyIssues.every(({ code }) => code === "storyboard-reason");
      const excessRenderIds = new Set(repairable.filter(({ code }) => code === "functional-render-conflict").map(({ itemId }) => itemId));
      const missingRenderIds = new Set(repairable.filter(({ code, itemId }) => code === "functional-render-missing" && itemId).map(({ itemId }) => itemId));
      const repairIssues = [...repairable.filter((issue) => !(reassignStoryboard && ["storyboard-signature", "storyboard-reason"].includes(issue.code))
        && !(issue.code === "off-storyboard-evidence" && missingRenderIds.has(issue.itemId))
        && (targetIds.includes(issue.itemId) || strategyIssues.includes(issue))),
        ...targets.filter((item) => item.rejectionReason).map((item) => ({ code: "item-invalid", itemId: item.itemId, sourceIndex: item.marketingAssignment.sourceIndex, message: item.rejectionReason }))]
        .map((issue) => excessRenderIds.has(issue.itemId) && issue.functionalRole ? { ...issue, functionalRole: "" } : issue);
      const repairsRepeatedEvidence = repairIssues.some(({ code }) =>
        ["duplicate-capacity-copy", "duplicate-setting-copy", "duplicate-dimension-copy", "missing-opening-dimension-copy", "duplicate-functional-proof",
          "full-area-effect-off-theme", "batch-function-off-theme", "duplicate-storyboard-copy", "off-storyboard-copy", "unverified-functional-proof"].includes(code));
      const repairsFollowup = repairIssues.some(({ code, sourceIndex }) => code === "reserved-opening-action"
        || sourceIndex > storyboard?.sourceIndex && ["duplicate-task", "batch-duplicate-task", "off-storyboard-evidence"].includes(code));
      // The old follow-up cue can reinstate the evidence being repaired.
      const storyboardForRequest = repairStoryboard && (repairsRepeatedEvidence || repairsFollowup)
        ? { ...repairStoryboard, opening: undefined } : repairStoryboard;
      const repairBatchDirections = repairIssues.some(({ code }) => code !== "item-invalid")
        ? batchReview?.recent(variationSeed) : undefined;
      const repairsFunctionalRender = repairIssues.some(({ functionalRole }) => functionalRole !== undefined)
        || targets.some((item) => item.marketingAssignment.creativeBrief?.functional_role);
      report({ stage: "reviewing", ...summarizeCreationMarketingProgress(plan), quality, message: `正在修复 ${rejected.size} 张不可用规划及策略、功能或分工问题。` });
      const repairContext = {
        task_count: targets.length, reuse_analysis: true, targetLanguage: context.targetLanguage,
        productName: basePlan.productName, visualLanguage: context.visualLanguage, scenario: context.scenario,
        user_supplement: context.user_supplement, restricted_terms: context.restricted_terms, platform: context.platform,
        prompt_contract: context.prompt_contract, allowed_image_types: context.allowed_image_types, dimensionSpecs: context.dimensionSpecs,
        primary_reference_index: primaryIndex, sku_subjects: basePlan.skuSubjects,
        references: referenceImageRoles.map(({ index, filename, role, note }) => ({ index, filename, role, note })),
        locked_items: context.locked_items, creative_agent: creativeAgent,
        product_insights: plannerInsights(basePlan.productInsights),
        ...(repairBatchDirections?.length ? { batch_directions: repairBatchDirections } : {}),
        ...(storyboardForRequest && !reassignStoryboard ? { storyboard_start: storyboardForRequest } : {}),
        ...(context.suite_content ? { suite_content: context.suite_content } : {}),
        ...(context.functional_render_slots ? { functional_render_slots: context.functional_render_slots } : {}),
        ...(context.functional_frame_directions ? { functional_frame_directions: context.functional_frame_directions } : {}),
        ...(independentRenderFocus.length ? { independent_render_focus: independentRenderFocus } : {}),
        ...(fusionScreenDemo !== undefined ? { fusion_screen_demo: fusionScreenDemo } : {}),
        quality_requirements: quality.requirements, suite_strategy: json.suite_strategy || null,
        selected_roles: targets.map((item) => context.selected_roles[item.marketingAssignment.sourceIndex - 1] || ""),
        repair_request: {
          round, max_rounds: 2, original_task_count: count, strategy_only: strategyOnly, target_item_ids: targetIds, issues: repairIssues,
          targets: targets.map((item) => ({ ...json.items?.[item.marketingAssignment.sourceIndex - 1], item_id: item.itemId, source_index: item.marketingAssignment.sourceIndex,
            ...(item.rejectionReason ? { rejected: true, rejection_reason: item.rejectionReason } : {}),
            selected_role: context.selected_roles[item.marketingAssignment.sourceIndex - 1] || "", constraints: item.constraints || [] })),
          accepted_items: plan.items.filter((item) => item.itemKind === "carousel" && !targetIds.includes(item.itemId)).map((item) => ({
            item_id: item.itemId, marketing_goal: item.marketingAssignment.goal, fact_ids: item.marketingAssignment.factIds,
            ...(item.marketingAssignment.creativeBrief?.functional_role ? {
              functional_role: item.marketingAssignment.creativeBrief.functional_role,
              focus_fact_id: item.marketingAssignment.creativeBrief.focus_fact_id,
              ...(repairsFunctionalRender ? {
                action: item.marketingAssignment.creativeBrief.action,
                typography: item.marketingAssignment.creativeBrief.typography,
                framing: item.marketingAssignment.creativeBrief.framing,
                effect_visual: item.marketingAssignment.creativeBrief.effect_visual,
              } : {}),
            } : {}),
            ...(repairsRepeatedEvidence || repairsFollowup || reframeStoryboard ? {
              action: item.marketingAssignment.creativeBrief?.action, evidence_focus: item.marketingAssignment.creativeBrief?.evidence_focus,
              effect_visual: item.marketingAssignment.creativeBrief?.effect_visual,
            } : {}),
            ...(context.locked_items.some((locked) => locked.item_id === item.itemId) ? { prompt: item.prompt } : {}),
          })),
          previous_rejection: repairs.at(-1)?.rejection || "",
        },
      };
      report({ stage: "repairing", repairRound: round, quality, message: strategyOnly ? `第 ${round}/2 轮：正在修复整套营销策略，全部已通过图片保持不变。` : `第 ${round}/2 轮：只修复 ${targets.length} 张问题图片，其余已通过图片保持不变。` });
      const record = { round, targetItemIds: targets.map((item) => item.itemId), beforeIssues: repairIssues.length };
      let repairValidationStartedAt;
      try {
        const patch = restoreAssignedReason ? {
          items: [],
          suite_strategy: {
            core_buying_reason: storyboard.buyingReason,
            primary_fact_ids: storyboard.factIds,
            functional_proofs: plan.marketingPlan.suiteStrategy.functionalProofs.filter(({ factIds }) =>
              basePlan.productInsights.confirmedFacts.some(({ id, kind }) => kind === "function" && factIds.includes(id)
                && !quality.requirements.batchCoveredFunctionFactIds?.includes(id)))
              .map(({ factIds, buyerBenefit, visualEvidence }) =>
                ({ fact_ids: factIds, buyer_benefit: buyerBenefit, visual_evidence: visualEvidence })),
          },
        } : await requestDraft(repairContext);
        repairValidationStartedAt = Date.now();
        const rows = Array.isArray(patch.items) ? patch.items : [];
        if (rows.length !== targets.length || rows.some((row) => !row || typeof row !== "object" || !record.targetItemIds.includes(row.item_id))
          || new Set(rows.map((row) => row.item_id)).size !== targets.length) throw new Error("局部修复必须完整返回指定图片 ID，不能返回、改写或遗漏其他图片。");
        const replacements = new Map(targets.map((item) => [item.marketingAssignment.sourceIndex, rows.find((row) => row.item_id === item.itemId)]));
        const previousStrategyIssue = plan.marketingPlan.strategyIssue;
        let suiteStrategy = patch.suite_strategy || json.suite_strategy;
        if (patch.suite_strategy && storyboard?.buyingReason && !reassignStoryboard) {
          suiteStrategy = { ...suiteStrategy, core_buying_reason: storyboard.buyingReason, primary_fact_ids: storyboard.factIds };
        }
        if (patch.suite_strategy && (storyboard?.buyingReason && !reassignStoryboard || repairsFunctionalRender && !previousStrategyIssue)) {
          try {
            normalizeCreationMarketingStrategy(suiteStrategy, basePlan.productInsights);
          } catch {
            suiteStrategy = json.suite_strategy;
          }
        }
        const candidateJson = { ...json, suite_strategy: suiteStrategy,
          items: Array.from({ length: Math.max(json.items?.length || 0, ...replacements.keys()) }, (_, index) => replacements.get(index + 1) || json.items?.[index] || null) };
        const normalizedCandidate = apply(candidateJson, targets.length > 0 && Boolean(previousStrategyIssue));
        if (normalizedCandidate.marketingPlan.strategyIssue && normalizedCandidate.marketingPlan.strategyIssue !== previousStrategyIssue) {
          throw new Error(normalizedCandidate.marketingPlan.strategyIssue);
        }
        const acceptedItemsById = new Map(plan.items
          .filter((item) => item.itemKind === "carousel" && !targetIds.includes(item.itemId))
          .map((item) => [item.itemId, item]));
        const preserveAcceptedItem = (item) => {
          const accepted = acceptedItemsById.get(item.itemId);
          return accepted && accepted.marketingAssignment?.sourceIndex === item.marketingAssignment?.sourceIndex
            ? accepted
            : item;
        };
        const candidateItems = normalizedCandidate.items.map(preserveAcceptedItem);
        const candidate = {
          ...normalizedCandidate,
          items: candidateItems,
          slots: candidateItems.filter((item) => item.itemKind === "carousel"),
        };
        if (plan.items.filter((item) => item.itemKind === "carousel").some((item) => !candidate.items.some((next) => next.itemId === item.itemId && next.marketingAssignment?.sourceIndex === item.marketingAssignment.sourceIndex
          && (targetIds.includes(item.itemId) || next.prompt === item.prompt && next.imageType === item.imageType)))) {
          throw new Error(candidate.marketingPlan.validation.removedItems.map((item) => item.reason).join("；") || "局部修复未通过原有事实与图型校验。");
        }
        const candidateOptions = { ...reviewOptions, storyboardStart: reassignStoryboard
          ? { slot: storyboard.slot, sourceIndex: storyboard.sourceIndex, factIds: [] }
          : reframeStoryboard ? repairStoryboard : reviewOptions.storyboardStart };
        const candidateQuality = auditCreationMarketingQuality(candidate, candidateOptions);
        const incompleteFusion = quality.issues.find(({ itemId, missingFusionInformation }) =>
          targetIds.includes(itemId) && missingFusionInformation?.length);
        if (incompleteFusion && candidateQuality.functionalRenders?.missing.includes("fusion")
          && !candidate.items.some((item) => item.itemId === incompleteFusion.itemId
            && item.marketingAssignment?.creativeBrief?.functional_role === "fusion")) {
          throw new Error("局部修复取消了待补齐的融合图。请在原图位补齐关键信息。");
        }
        const lostRender = quality.functionalRenders?.accepted.find(({ itemId, role }) =>
          !candidateQuality.functionalRenders?.accepted.some((entry) => entry.itemId === itemId && entry.role === role));
        if (lostRender) throw new Error(`局部修复使第 ${lostRender.sourceIndex} 张丢失已通过的功能分工。保留原分工、可见效果和事实后再修复构图或排版。`);
        json = candidateJson; plan = candidate; quality = candidateQuality;
        reviewOptions.storyboardStart = candidateOptions.storyboardStart;
        record.afterIssues = quality.issues.length;
      } catch (error) {
        if (signal?.aborted) throw error;
        record.rejection = error.message;
        record.afterIssues = quality.issues.length;
      }
      if (repairValidationStartedAt !== undefined) requestTrace.validationMs += Date.now() - repairValidationStartedAt;
      repairs.push(record);
    }
    // 上一轮修复可能等待模型，期间另一槽位可能已接受新的套图。
    if (batchReview) quality = auditCreationMarketingQuality(plan, reviewOptions);
    validationStartedAt = Date.now();
    const captionCorrections = [];
    for (const { code, itemId, sourceIndex, factIds } of quality.issues) {
      if (code !== "duplicate-capacity-copy") continue;
      const row = json.items[sourceIndex - 1];
      if (row?.item_id !== itemId || !row.creative_brief || row.creative_brief.effect_visual) continue;
      const facts = basePlan.productInsights.confirmedFacts.filter(({ id }) => factIds.includes(id));
      const prompt = removeRepeatedCreationCapacityCaption(row.prompt, facts);
      if (!prompt) continue;
      const items = json.items.with(sourceIndex - 1, {
        ...row, prompt, creative_brief: { ...row.creative_brief, text_density: "none" },
      });
      const normalized = apply({ ...json, items }, true).items.find((item) => item.itemId === itemId);
      if (!normalized || normalized.textPolicy !== "none") continue;
      const candidates = plan.items.map((item) => item.itemId === itemId ? normalized : item);
      plan = { ...plan, items: candidates, slots: candidates.filter((item) => item.itemKind === "carousel") };
      captionCorrections.push({ itemId, sourceIndex });
    }
    const renderCorrections = [];
    if (quality.functionalRenders?.accepted.length === 3) {
      const appearance = basePlan.productInsights.confirmedFacts.filter(({ kind }) => kind === "appearance");
      const detailShots = [
        { title: "商品外观细节", action: "商品以原有状态平稳放在台面，露出参考资料能确认的表面细节", framing: "自然侧光下的单幅近景" },
        { title: "商品侧面细节", action: "使用单件实物，在不改变结构的情况下斜向靠在符合用途的支撑面上，露出同一部位的相邻边缘", framing: "取斜侧中近景，保留商品与支撑面的接触点" },
      ];
      const detailShotsByFact = new Map();
      for (const { code, itemId, sourceIndex } of quality.issues) {
        if (code !== "functional-render-conflict" || !context.functional_render_slots.includes(sourceIndex)) continue;
        const item = plan.items.find((entry) => entry.itemId === itemId);
        if (!item || item.constraints?.some(({ level }) => level === "blocking")
          || context.locked_items.some((locked) => locked.item_id === itemId)) continue;
        const usedFacts = new Set(plan.items.filter((entry) => entry.itemId !== itemId).flatMap((entry) => entry.marketingAssignment?.factIds || []));
        const fact = appearance.find(({ id }) => !usedFacts.has(id) && !detailShotsByFact.has(id))
          || appearance.find(({ id }) => !detailShotsByFact.has(id))
          || appearance.find(({ id }) => detailShotsByFact.get(id).size < detailShots.length);
        if (!fact) continue;
        const usedShots = detailShotsByFact.get(fact.id) || new Set();
        const preferredShot = renderCorrections.length % detailShots.length;
        const shotIndex = usedShots.has(preferredShot) ? detailShots.findIndex((_, index) => !usedShots.has(index)) : preferredShot;
        const { title, action, framing } = detailShots[shotIndex];
        const prompt = `${action}。${framing}。只展示参考资料可确认的细节：${fact.text}。保留实物原有标记，省略新增画布文案和功能光效。`;
        const items = json.items.with(sourceIndex - 1, {
          item_id: itemId, title, image_type: "multi-angle", prompt,
          marketing_goal: "补充商品外观证据", fact_ids: [fact.id], reference_indexes: primaryIndex ? [primaryIndex] : [],
          creative_brief: { purpose: "核对商品外观", scene: "自然光下的实物细节", action,
            framing, evidence_focus: fact.text, new_information: fact.text,
            visual_form: "macro-evidence", text_density: "none", effect_visual: "" },
        });
        const replacement = apply({ ...json, items }, true).items.find((entry) => entry.itemId === itemId);
        if (!replacement) continue;
        const candidates = plan.items.map((entry) => entry.itemId === itemId ? replacement : entry);
        plan = { ...plan, items: candidates, slots: candidates.filter((entry) => entry.itemKind === "carousel") };
        json = { ...json, items };
        usedShots.add(shotIndex);
        detailShotsByFact.set(fact.id, usedShots);
        renderCorrections.push({ itemId, sourceIndex });
      }
    }
    if (captionCorrections.length || renderCorrections.length) quality = auditCreationMarketingQuality(plan, reviewOptions);
    quality = { ...quality, repairRounds: repairs.length, repairs,
      ...(captionCorrections.length ? { captionCorrections } : {}),
      ...(renderCorrections.length ? { renderCorrections } : {}) };
    if (!plan.items.some((item) => item.itemKind === "carousel")) throw Object.assign(new Error(`AI 营销规划没有可用条目：${plan.marketingPlan.validation.removedItems.map((item) => item.reason).join("；") || "模型未返回有效图片任务。"}`), { marketingValidation: plan.marketingPlan.validation, marketingQuality: quality });
    plan = finalizeCreationMarketingQuality(plan, quality, reviewOptions);
    const effectiveRoles = context.selected_roles.length ? plan.items.filter((item) => item.marketingAssignment).map((item) => context.selected_roles[item.marketingAssignment.sourceIndex - 1] || "") : [];
    plan.marketingPlan = { ...plan.marketingPlan, requestTrace, version: CREATION_MARKETING_PLAN_VERSION, creativeAgent,
    ...(reviewOptions.storyboardStart ? { storyboardStart: reviewOptions.storyboardStart } : {}),
      inputFingerprint: creationMarketingInputFingerprint({ ...input, imageCount: plan.imageCount, selectedRoles: effectiveRoles }, referenceImages), primaryReferenceIndex: primaryIndex, model: config.responsesModel, createdAt: new Date().toISOString(), marketingSupplement: String(input.marketingSupplement || ""), variationSeed: String(input.variationSeed || ""), selectedRoles: context.selected_roles, effectiveSelectedRoles: effectiveRoles, lockedItems: context.locked_items.filter((locked) => plan.items.some((item) => item.itemId === locked.item_id)) };
    const result = applyCreationPlanEvidenceRequirements(plan);
    requestTrace.validationMs += Date.now() - validationStartedAt;
    requestTrace.totalMs = Date.now() - startedAt;
    const validation = result.marketingPlan.validation;
    const partial = validation.removedItems.length || validation.missingCount;
    signal?.throwIfAborted();
    if (!partial && result.imageCount === count) {
      batchReview?.accept(result, variationSeed, new Set(context.locked_items.map((item) => item.item_id)));
    }
    const advice = result.marketingPlan.quality.issues.length ? `另有 ${result.marketingPlan.quality.issues.length} 条优化建议，不影响有效图片生成。` : "";
    const renderIssues = quality.issues.filter(({ code }) => ["functional-render-missing", "functional-render-conflict", "functional-render-focus-assignment"].includes(code));
    report({ stage: partial ? "partial" : "complete", ...summarizeCreationMarketingProgress(result), message: (partial ? `可生成 ${result.imageCount} 张。` : `${count} 条营销提示词可生成，可查看逐图预览。`) + advice
      + (renderIssues.length ? "功能图缺项或冲突：" + renderIssues.map(({ message }) => message).join("；") : "") });
    return result;
  } catch (error) {
    report({ stage: signal?.aborted ? "interrupted" : "error", validation: error.marketingValidation, quality: error.marketingQuality, message: error.message || "营销规划未完成，请查看错误详情。" });
    throw error;
  }
}
