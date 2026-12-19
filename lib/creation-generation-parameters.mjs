import { resolveAspectRatioOption } from "./aspect-ratios.mjs";
import { isCreationVariantPresentationRole } from "./creation-reference-roles.mjs";
import {
  getDefaultGenerationSize,
  getDefaultModelProtocolImageSize,
  getGenerationSizeOptions,
  normalizeModelProtocolImageSize,
} from "./generation-size-options.mjs";

const MODEL_PROTOCOL_SIZES = ["512", "1K", "2K", "4K"];
const CREATION_TARGET_LANGUAGE_NAMES = {
  "zh-CN": "Simplified Chinese",
  en: "English",
  ja: "Japanese",
  ko: "Korean",
  fr: "French",
  de: "German",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  nl: "Dutch",
  pl: "Polish",
  uk: "Ukrainian",
  ru: "Russian",
};

const CREATION_SUBJECT_CONTENT_PROTECTION_PROMPT =
  "SUBJECT CONTENT LOCK: Preserve supplied product or packaging artwork, symbols, logos, surface text, shape, colors, placement, orientation, and proportions. Keep printed, engraved, embossed, or embroidered text in its original characters and language. Treat supplied details and references as source facts.";

const CREATION_SUBJECT_IDENTITY_LOCK_PROMPT =
  "SUBJECT IDENTITY LOCK: Preserve the supplied product and variant as the primary subject, including material, hardware, visible structure, true proportions, correct part count, coverage, openings, closures, seams, control placement, and physical product or packaging artwork and text. The primary product image defines appearance; supporting references provide assigned evidence only.";

const CREATION_PRIMARY_ATTACHMENT_GUIDANCE = [
  "Use the product in attachment 1 as the visual authority for this shot. Place that same physical product in the scene with its exact variant, silhouette, proportions, colors and materials.",
  "Check each visible piece separately against the corresponding piece in attachment 1, including matching left and right pieces. Keep every component and marking on the correct piece and surface at its original scale, orientation and placement, even when the brief calls out that detail on only one piece.",
  "Keep the planned crop, pose and subject count. Show all original details on exposed surfaces. A part can be hidden by the angle, crop or physical occlusion.",
  "Use the assigned state reference or assigned visual detail to change only the part whose alternate state is clearly shown. Keep the source construction, including how each movable piece attaches or stows. Use the state shown in attachment 1 wherever the attachments leave the requested change unclear.",
].join(" ");

const CREATION_TEXT_ONLY_GENERATION_PROMPT =
  "TEXT-ONLY GENERATION: Generate the image directly from the written product description and art direction. Use the stated appearance, parts, quantities and markings. Proceed with the available text.";

export const CREATION_MARKETING_SUBJECT_BINDING = "The first attachment is the subject.";
export const CREATION_SIZE_PHOTO_MARKER = "SIZE COMPARISON PHOTO.";

export function getCreationSizeComparison(item) {
  if (item?.itemKind !== "carousel" || item.imageType !== "dimension-fit" || item.textPolicy === "none"
    || item.contentAssignment?.kind === "manual" || !item.prompt?.includes(CREATION_SIZE_PHOTO_MARKER)) return null;
  return item.marketingAssignment?.sizeComparison || null;
}

const MARKETING_SUBJECT_ATTACHMENT_GUIDANCE = [
  "Use the primary subject directly from attachment 1. Keep the same subject in each planned view or panel and preserve its original physical markings and text.",
  "Use other attachments only for their assigned evidence, including a verified alternate view or state. Use a separately assigned variant only in its own comparison or specification group.",
].join(" ");

const CREATION_SUBJECT_IDENTITY_LOCK_PATTERN = /\b(?:SUBJECT\s+IDENTITY\s+LOCK|PRODUCT\s+FIDELITY)\s*:/i;
const CREATION_SUBJECT_CONTENT_LOCK_PATTERN = /\b(?:SUBJECT\s+CONTENT\s+LOCK|PRODUCT\s+FIDELITY)\s*:/i;
const LEGACY_SUBJECT_PROMPT_LINE = /^[ \t]*(?:PRODUCT\s+FIDELITY|SUBJECT\s+(?:IDENTITY|CONTENT)\s+LOCK)\s*:[^\r\n]*(?:\r?\n|$)/gim;

function clean(value) {
  return String(value ?? "").trim();
}

function resolveCreationTextOnlyBrief(prompt, item) {
  const assignment = item.marketingAssignment;
  const authored = clean(assignment?.authoredPrompt);
  if (!authored || item.contentAssignment?.kind === "manual" || item.constraints?.some((rule) => rule.level === "blocking")) return prompt;
  const index = `\n${prompt}\n`.indexOf(`\n${authored}\n`);
  // Only use the source brief when the prompt still has Studio's generated directions.
  if (index < 0 || !prompt.slice(index + authored.length).includes("\nVISUAL ART DIRECTION (internal execution rules, never on-image text):")) return prompt;
  const effect = clean(assignment.creativeBrief?.effect_visual);
  return effect && !authored.includes(effect) && prompt.includes(effect) ? `${authored}\n${effect}` : authored;
}

const CREATION_INFOGRAPHIC_REBUILD_BASE_PROMPT = [
  "INFOGRAPHIC REBUILD: Reconstruct the attached source infographic as a faithful information graphic with a new grid and architecture; change at least three of layout, background, typography, color, spacing, grouping, icons, or callouts.",
  "CONTENT: Treat the source as a closed inventory. Each output element maps to source element(s) with the same meaning and scope. A derived value is allowed only when at least two readable facts from the attached source support one direct, unambiguous inference; use the target-language equivalent of Approx./Estimated and round conservatively. Omit weak, conflicting, or ambiguous inferences; use no outside facts.",
  "SOURCE: Preserve product identity, facts, measurements, units, values, quantities, and relationships. Off-product wording is layout content, not product data. Appearance guides depiction only; a written property or benefit needs source text or a qualifying derivation.",
  "LANGUAGE: All headings, labels, captions, specifications, badges, and corner graphics use only the target language. Translate readable source wording. Preserve text physically on the product or packaging. Leave unreadable wording as clean space. Keep the layout text-free when the source has no readable wording.",
  "COMPONENTS: Every caption, benefit label, badge, side panel, icon, arrow, callout, and grouping maps to source element(s) or a qualifying derivation. Preserve meaning, conditions, strength, and relationships; symbols carry the same meaning.",
  "PRODUCT: Keep physical product shape, variant, colors, parts, quantities, and surface text exact; reflow the layout legibly for the selected ratio and resolution.",
].join("\n");

function formatCreationTargetLanguage(value) {
  const targetLanguage = clean(value);
  const languageName = CREATION_TARGET_LANGUAGE_NAMES[targetLanguage] || targetLanguage;
  return targetLanguage && languageName ? `${languageName} (${targetLanguage})` : "";
}

export function buildCreationCanvasLanguageInstruction(targetLanguage = "") {
  const languageText = formatCreationTargetLanguage(targetLanguage);
  return languageText
    ? `CANVAS LANGUAGE: Use concise ${languageText} for new text outside the product or packaging; preserve existing subject text, brand/model names, numbers, and units. Translate supplied source facts before using them as canvas text; role titles, task names, filenames, and reference annotations are internal metadata, not canvas copy.`
    : "";
}

export function replaceCreationCanvasLanguageInstruction(prompt = "", targetLanguage = "") {
  const source = clean(prompt);
  const instruction = buildCreationCanvasLanguageInstruction(targetLanguage);
  if (!source || !instruction) {
    return source;
  }

  const staleInstruction = /CANVAS LANGUAGE:\s*Use concise [\p{L}\p{N} ()-]{1,80} for new text outside the product or packaging;\s*preserve existing subject text, brand\/model names, numbers, and units\.(?:\s*Translate supplied source facts before using them as canvas text; role titles, task names, filenames, and reference annotations are internal metadata, not canvas copy\.)?/iu;
  return staleInstruction.test(source) ? source.replace(staleInstruction, instruction) : source;
}

export function buildCreationSubjectContentProtectionPrompt() {
  return CREATION_SUBJECT_CONTENT_PROTECTION_PROMPT;
}

export function buildCreationInfographicRebuildPrompt({
  targetLanguage = "",
  ratio = "",
  requestedSize = "",
  effectiveSize = "",
  format = "",
} = {}) {
  const targetLanguageText = formatCreationTargetLanguage(targetLanguage);
  const requestedResolution = clean(requestedSize);
  const effectiveResolution = clean(effectiveSize);
  const resolutionText = [
    requestedResolution ? `requested ${requestedResolution}` : "",
    effectiveResolution ? `effective canvas ${effectiveResolution}` : "",
  ].filter(Boolean).join("; ");
  const targetLanguageInstruction = targetLanguageText
    ? clean(targetLanguage).toLowerCase() === "en"
      ? `TARGET LANGUAGE: ${targetLanguageText}; all off-product text uses Latin letters only. Translate clear source-script labels into English and preserve factual values; keep physical product text unchanged.`
      : `TARGET LANGUAGE: ${targetLanguageText}; rewrite off-product wording in this language, use standard unit symbols, and preserve values.`
    : "";
  const outputControls = [
    clean(format) ? `FORMAT: ${clean(format).toUpperCase()}.` : "",
    resolutionText ? `CANVAS: ${resolutionText}.` : "",
    clean(ratio) ? `RATIO: ${clean(ratio)}.` : "",
    targetLanguageInstruction,
  ].filter(Boolean);
  return [
    CREATION_INFOGRAPHIC_REBUILD_BASE_PROMPT,
    outputControls.length > 0 ? `OUTPUT CONTROLS: ${outputControls.join(" ")}` : "",
  ].filter(Boolean).join("\n");
}

function parseDimensions(value) {
  const match = clean(value).toLowerCase().match(/^(\d+)x(\d+)$/);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}

function tierPixels(value) {
  const normalized = clean(value).toLowerCase();
  if (normalized === "max" || normalized === "maximum") return Number.POSITIVE_INFINITY;
  if (normalized === "512") return 512;
  const match = normalized.match(/^(\d+(?:\.\d+)?)k$/);
  return match ? Number(match[1]) * 1024 : null;
}

function distanceFromTarget(option, target) {
  const dimensions = parseDimensions(option.value);
  if (!dimensions) return Number.POSITIVE_INFINITY;
  if (target.dimensions) {
    return Math.hypot(dimensions.width - target.dimensions.width, dimensions.height - target.dimensions.height);
  }
  return Math.abs(Math.min(dimensions.width, dimensions.height) - target.pixels);
}

function resolveDimensionRouteSize(ratio, requestedSize) {
  const options = getGenerationSizeOptions(ratio).filter((option) => option.value !== "auto");
  const exact = options.find((option) => option.value.toLowerCase() === requestedSize.toLowerCase());
  if (exact) return { finalSize: exact.value, usedFallback: false };

  const dimensions = parseDimensions(requestedSize);
  const pixels = tierPixels(requestedSize);
  if (!dimensions && pixels === null) {
    return { finalSize: options[0].value, usedFallback: true };
  }
  if (pixels === Number.POSITIVE_INFINITY) {
    return { finalSize: options.at(-1).value, usedFallback: false };
  }

  const target = { dimensions, pixels };
  const nearest = options.reduce((best, option) =>
    distanceFromTarget(option, target) < distanceFromTarget(best, target) ? option : best,
  );
  return { finalSize: nearest.value, usedFallback: Boolean(dimensions) };
}

function resolveModelProtocolSize(requestedSize) {
  const normalized = requestedSize.toLowerCase();
  const exact = MODEL_PROTOCOL_SIZES.find((size) => size.toLowerCase() === normalized);
  if (exact) return { finalSize: exact, usedFallback: false };
  if (normalized === "max" || normalized === "maximum") {
    return { finalSize: MODEL_PROTOCOL_SIZES.at(-1), usedFallback: true };
  }

  const pixels = tierPixels(requestedSize) ?? (() => {
    const dimensions = parseDimensions(requestedSize);
    return dimensions ? Math.min(dimensions.width, dimensions.height) : 1024;
  })();
  const nearest = MODEL_PROTOCOL_SIZES.reduce((best, size) =>
    Math.abs((tierPixels(size) || 1024) - pixels) < Math.abs((tierPixels(best) || 1024) - pixels) ? size : best,
  );
  return { finalSize: nearest, usedFallback: true };
}

export function resolveCreationItemGenerationParameters(
  item = {},
  {
    imageRoute = "",
    fallbackRatio = "1:1",
    fallbackSize = "",
    fallbackTargetLanguage = "",
    fallbackFormat = "",
  } = {},
) {
  const ratioOption = resolveAspectRatioOption(clean(item.ratio) || clean(fallbackRatio) || "1:1");
  const rawRequestedSize = clean(item.effectiveSize) || clean(item.resolutionTier) || clean(fallbackSize);
  const isAutomaticSize = !rawRequestedSize || rawRequestedSize.toLowerCase() === "auto";
  const requestedSize = isAutomaticSize
    ? imageRoute === "c"
      ? getDefaultModelProtocolImageSize()
      : getDefaultGenerationSize(ratioOption.value)
    : rawRequestedSize;
  const targetLanguage = clean(item.targetLanguage) || clean(fallbackTargetLanguage);
  const format = clean(item.format) || clean(fallbackFormat);
  const resolved = imageRoute === "c"
    ? resolveModelProtocolSize(normalizeModelProtocolImageSize(requestedSize))
    : resolveDimensionRouteSize(ratioOption.value, requestedSize);

  return {
    ratioOption,
    requestedSize,
    finalSize: resolved.finalSize,
    targetLanguage,
    format,
    resolutionTier: clean(item.resolutionTier).toLowerCase() === "auto"
      ? resolved.finalSize
      : clean(item.resolutionTier) || requestedSize,
    usedFallback: resolved.usedFallback,
  };
}

export function buildCreationItemGenerationPrompt(prompt = "", parameters = {}, item = {}, { hasReferenceImages = true, hasPrimaryProductImage = false, useAuthoredBrief = true } = {}) {
  if (clean(item.role || item.itemKind) === "infographic-rebuild") {
    return buildCreationInfographicRebuildPrompt({
      targetLanguage: parameters.targetLanguage,
      ratio: parameters.ratioOption?.value,
      requestedSize: parameters.resolutionTier || parameters.requestedSize,
      effectiveSize: parameters.finalSize,
      format: parameters.format,
    });
  }
  const ratioOption = parameters.ratioOption || resolveAspectRatioOption("1:1");
  const targetLanguage = clean(parameters.targetLanguage);
  const source = clean(prompt);
  const marketingAssignment = item.marketingAssignment;
  const newMarketing = marketingAssignment?.contractVersion === 39;
  let sourcePrompt = source;
  if (newMarketing && hasReferenceImages && marketingAssignment.subjectFromReference === true) {
    sourcePrompt = source.replace(LEGACY_SUBJECT_PROMPT_LINE, "").trim();
  } else if (!newMarketing && !hasReferenceImages && useAuthoredBrief) {
    sourcePrompt = resolveCreationTextOnlyBrief(source, item);
  }
  const ratioPrompt = `${sourcePrompt}\n\nAspect ratio: ${ratioOption.value}.`;
  const controlledPrompt = replaceCreationCanvasLanguageInstruction(ratioPrompt, targetLanguage);
  const allowsAddedText = clean(item.textPolicy).toLowerCase() !== "none";
  const hasCanvasLanguageGuidance = /\bCANVAS LANGUAGE\s*:/i.test(controlledPrompt);
  const canvasTextBoundary = targetLanguage && !hasCanvasLanguageGuidance
    ? allowsAddedText
      ? buildCreationCanvasLanguageInstruction(targetLanguage)
      : `CANVAS TEXT POLICY: Use existing product or packaging markings only. If any non-product text is unavoidable, use ${formatCreationTargetLanguage(targetLanguage)}; never render reference annotations, filenames, or internal notes.`
    : "";
  if (newMarketing) {
    const subjectGuidance = hasReferenceImages
      ? (sourcePrompt.startsWith(CREATION_MARKETING_SUBJECT_BINDING) ? "" : MARKETING_SUBJECT_ATTACHMENT_GUIDANCE)
      : CREATION_TEXT_ONLY_GENERATION_PROMPT;
    return [subjectGuidance, controlledPrompt, getCreationSizeComparison(item) ? "" : canvasTextBoundary]
      .filter(Boolean).join("\n\n");
  }
  const additions = [];
  if (hasReferenceImages && !CREATION_SUBJECT_IDENTITY_LOCK_PATTERN.test(controlledPrompt)) {
    additions.push(CREATION_SUBJECT_IDENTITY_LOCK_PROMPT);
  }
  if (hasReferenceImages && !CREATION_SUBJECT_CONTENT_LOCK_PATTERN.test(controlledPrompt)) {
    additions.push(CREATION_SUBJECT_CONTENT_PROTECTION_PROMPT);
  }
  const attachmentGuidance = hasPrimaryProductImage && !isCreationVariantPresentationRole(item.role || item.itemKind)
    ? CREATION_PRIMARY_ATTACHMENT_GUIDANCE
    : "";
  return [hasReferenceImages ? attachmentGuidance : CREATION_TEXT_ONLY_GENERATION_PROMPT, controlledPrompt, additions.join("\n"), canvasTextBoundary].filter(Boolean).join("\n\n");
}
