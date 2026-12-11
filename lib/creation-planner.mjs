import {
  CREATION_INDUSTRY_TEMPLATE_OPTIONS,
  getCreationIndustryTemplateRolePreset,
  normalizeCreationIndustryTemplate as normalizeCreationIndustryTemplateOption,
} from "./creation-category-templates.mjs";
import { getCreationReferenceAnalysisDisplayRoleLabel } from "./creation-reference-analysis-view.mjs";
import {
  CREATION_PAIRED_SINGLE_UNIT_NOTE,
  buildCreationPairedMultiUnitNote,
  collapseCreationPairedSubjectColorLabels,
  isCreationPairedSellableSubject,
  normalizeCreationPairedSubjectUnitCount,
  resolveCreationSubjectUnitCount,
} from "./creation-paired-subject-units.mjs";
import { CREATION_REFERENCE_PRODUCT_ROLE, isCreationSubjectReferenceRole, isCreationVariantPresentationRole } from "./creation-reference-roles.mjs";
import {
  formatCreationSkuItemColorNames,
  getCreationSkuColorNames,
  normalizeCreationSkuColorLabels,
} from "./creation-sku-colors.mjs";
import { CREATION_PLATFORM_OPTIONS, getCreationPlatformImageType, getCreationPlatformProfile } from "./creation-platform-policies.mjs";
import {
  buildCreationInfographicRebuildPrompt,
  buildCreationSubjectContentProtectionPrompt,
  replaceCreationCanvasLanguageInstruction,
} from "./creation-generation-parameters.mjs";
import {
  normalizeCreationAudienceStrategy,
  normalizeCreationConversionIntent,
  normalizeCreationPlatformItemOverrides,
  normalizeCreationPlatformSetOverrides,
  resolveCreationPlatformPlan,
  validateCreationPlatformPlan,
} from "./creation-platform-resolver.mjs";
import { MAX_CREATION_REFERENCE_IMAGES } from "./studio-constants.mjs";
import { resolveCreationPlanCounts } from "./creation-plan-counts.mjs";
import { getCreationEvidenceVariantLabels, getCreationItemEvidenceRequirement, hasCreationMultipleSourcedSkuEvidence } from "./creation-item-requirements.mjs";
import { getCreationScenePresets } from "./creation-scene-presets.mjs";
import { normalizeCreationProductInsights, excludeCreationConflictingClaims, allocateCreationProductScenes, buildCreationProductInsightPrompt, isCreationUseSceneTask, CREATION_SUPPORTED_VIEWS_INSTRUCTION } from "./creation-product-insights.mjs";
import { buildCreationPromptSections, selectCreationPromptFacts } from "./creation-prompt-budget.mjs";
import { getCreationCategoryDetailFocus } from "./creation-category-templates.mjs";
import { CREATION_CANVAS_CLAIM_POLICY, stripCreationCanvasClaims } from "./creation-canvas-claim-guard.mjs";
import { buildCreationSuiteContentPlan, buildCreationContentAssignmentPrompt, CREATION_COMMERCIAL_CG_DIRECTIVE, CREATION_CONTEXT_RENDER_DIRECTIVE, CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE } from "./creation-suite-content-plan.mjs";
import { buildCreationVisualReferenceAssignment, getPrimaryProductReferenceImage, selectCreationReferenceImages } from "./creation-reference-labels.mjs";

export { CREATION_INDUSTRY_TEMPLATE_OPTIONS };
export { CREATION_PLATFORM_OPTIONS };

export const MAX_CREATION_EFFECTIVE_PLAN_BYTES = 4 * 1024 * 1024;
export const MAX_CREATION_EFFECTIVE_PLAN_ITEMS = 64;

export const CREATION_TARGET_LANGUAGE_OPTIONS = [
  {
    value: "zh-CN",
    label: "简体中文",
    promptInstruction: "Use concise Simplified Chinese for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "en",
    label: "英语",
    promptInstruction: "Use concise English for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "ja",
    label: "日语",
    promptInstruction: "Use concise Japanese for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "ko",
    label: "韩语",
    promptInstruction: "Use concise Korean for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "fr",
    label: "法语",
    promptInstruction: "Use concise French for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "de",
    label: "德语",
    promptInstruction: "Use concise German for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "es",
    label: "西班牙语",
    promptInstruction: "Use concise Spanish for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "it",
    label: "意大利语",
    promptInstruction: "Use concise Italian for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "pt",
    label: "葡萄牙语",
    promptInstruction: "Use concise Portuguese for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "nl",
    label: "荷兰语",
    promptInstruction: "Use concise Dutch for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "pl",
    label: "波兰语",
    promptInstruction: "Use concise Polish for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "uk",
    label: "乌克兰语",
    promptInstruction: "Use concise Ukrainian for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
  {
    value: "ru",
    label: "俄语",
    promptInstruction: "Use concise Russian for new canvas text; keep existing text on the physical product or packaging in its original language, and preserve brand names, model names, numbers, and units exactly.",
  },
];

export const CREATION_IMAGE_COUNT_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const CREATION_TARGET_LANGUAGE_PROMPT_NAMES = {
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
const DEFAULT_CREATION_IMAGE_COUNT = 18;
const CREATION_FINAL_UPLOAD_IMAGE_LIMIT = 10;
const DEFAULT_CREATION_TARGET_LANGUAGE = "en";
const DEFAULT_CREATION_DIMENSION_UNIT_MODE = "both";
const DEFAULT_CREATION_PLATFORM = "universal";
const DEFAULT_CREATION_VISUAL_LANGUAGE = "classic-commercial";
const DEFAULT_CREATION_LOGO_PLACEMENT = "top-left";
const DEFAULT_CREATION_SKU_BUNDLE_COUNT = 1;
const MAX_CREATION_SKU_BUNDLE_COUNT = 20;
export const CREATION_SKU_GENERATION_RULE_OPTIONS = [
  {
    value: "color-name-under-subject",
    label: "显示颜色",
    includePackageList: false,
    includeDimensions: false,
    showColorNameUnderSubject: true,
  },
  {
    value: "none",
    label: "无",
    includePackageList: false,
    includeDimensions: false,
  },
  {
    value: "package-list",
    label: "显示清单",
    includePackageList: true,
    includeDimensions: false,
  },
  {
    value: "dimensions",
    label: "显示尺寸",
    includePackageList: false,
    includeDimensions: true,
  },
  {
    value: "package-list-dimensions",
    label: "显示清单和尺寸",
    includePackageList: true,
    includeDimensions: true,
  },
  {
    value: "white-effect-render",
    label: "SKU 功能渲染图",
    includePackageList: false,
    includeDimensions: false,
  },
];

export const CREATION_DIMENSION_UNIT_MODE_OPTIONS = [
  {
    value: "metric",
    label: "公制",
    promptInstruction: "Render all recognized dimension values in metric units only.",
  },
  {
    value: "imperial",
    label: "英制",
    promptInstruction: "Render all recognized dimension values in imperial units only.",
  },
  {
    value: "both",
    label: "公制和英制",
    promptInstruction: "Render each recognized dimension value with metric first and imperial in parentheses.",
  },
];

export const CREATION_LOGO_PLACEMENT_OPTIONS = [
  { value: "top-left", label: "左上", promptPosition: "top-left corner" },
  { value: "top-center", label: "上中", promptPosition: "top-center edge" },
  { value: "top-right", label: "右上", promptPosition: "top-right corner" },
  { value: "center-left", label: "左中", promptPosition: "center-left edge" },
  { value: "center", label: "居中", promptPosition: "center of the image" },
  { value: "center-right", label: "右中", promptPosition: "center-right edge" },
  { value: "bottom-left", label: "左下", promptPosition: "bottom-left corner" },
  { value: "bottom-center", label: "下中", promptPosition: "bottom-center edge" },
  { value: "bottom-right", label: "右下", promptPosition: "bottom-right corner" },
];

export const CREATION_LOGO_BACKGROUND_OPTIONS = [
  {
    value: "transparent",
    label: "透明底，直接放置",
    promptInstruction: "Treat the supplied reference as a transparent logo and place the transparent logo directly.",
  },
  {
    value: "remove-background",
    label: "非透明底，先抠图",
    promptInstruction: "First remove the logo reference background and isolate only the logo mark, then place it.",
  },
];

export const CREATION_SCENARIO_OPTIONS = [
  {
    value: "standard",
    label: "标准电商",
    promptInstruction: "Balanced ecommerce scenario: cover hero, benefits, lifestyle, and trust-building product proof for a marketplace listing.",
  },
  {
    value: "detail-page",
    label: "详情页转化",
    promptInstruction: "Detail-page conversion scenario: build modular images for product-detail pages, with clear feature hierarchy and purchase confidence.",
  },
  {
    value: "social-seeding",
    label: "社媒种草",
    promptInstruction: "Social seeding scenario: make the set feel native to lifestyle feeds while keeping the product accurate and commercially useful.",
  },
  {
    value: "launch",
    label: "新品发布",
    promptInstruction: "New product launch scenario: create a launch-ready visual story with discovery, key promise, usage context, and credibility.",
  },
  {
    value: "promotion",
    label: "活动促销",
    promptInstruction: "Promotion campaign scenario: create campaign assets with offer clarity, urgency, product value, and clean conversion-focused layouts.",
  },
  {
    value: "livestream",
    label: "直播电商",
    promptInstruction: "Live commerce scenario: prioritize clear selling points, demo-ready composition, host callouts, urgency, and product proof without clutter.",
  },
  {
    value: "gift-guide",
    label: "礼品推荐",
    promptInstruction: "Gift guide scenario: frame the product as a thoughtful gift with occasion, recipient fit, package appeal, and purchase confidence.",
  },
  {
    value: "marketplace-search",
    label: "平台搜索",
    promptInstruction: "Marketplace search scenario: make the product instantly understandable in crowded listings, with strong subject separation and quick benefit recognition.",
  },
  {
    value: "brand-story",
    label: "品牌故事",
    promptInstruction: "Brand story scenario: connect product craft, material, origin, values, and everyday usage into a coherent ecommerce visual narrative.",
  },
];

export const CREATION_VISUAL_LANGUAGE_OPTIONS = [
  {
    value: "classic-commercial",
    label: "经典商业摄影",
    promptInstruction:
      "Style: classic commercial product photography, neutral light, clean surfaces, restrained props.",
  },
  {
    value: "premium-studio",
    label: "高端棚拍",
    promptInstruction:
      "Style: premium studio, softbox shaping, rim highlights, seamless sweep, luxury catalog mood.",
  },
  {
    value: "clean-marketplace",
    label: "简洁商品摄影",
    promptInstruction:
      "Style: clean product photography with a simple setting and material suited to the specific product, clear silhouette separation, soft contact shadows and restrained props.",
  },
  {
    value: "lifestyle-editorial",
    label: "生活方式杂志",
    promptInstruction:
      "Style: lifestyle editorial, lived-in room, window light, curated props, shallow depth.",
  },
  {
    value: "social-ugc",
    label: "社媒实拍",
    promptInstruction:
      "Style: phone-camera UGC, casual framing, everyday room, imperfect natural light.",
  },
  {
    value: "detail-infographic",
    label: "详情页信息图",
    promptInstruction:
      "Style: modular ecommerce information layout, panel blocks, callout lines, clear label zones.",
  },
  {
    value: "macro-material",
    label: "微距材质",
    promptInstruction:
      "Use a texture-led macro crop with close-range surface detail, raking side light, tactile material emphasis, shallow depth of field, and frame-filling craft or finish cues.",
  },
  {
    value: "outdoor-context",
    label: "户外场景",
    promptInstruction:
      "Use real outdoor environmental light with natural shadows, terrain or weather-aware surfaces, practical usage placement, credible activity context, and clear scale cues from the environment.",
  },
  {
    value: "minimal-luxury",
    label: "极简奢华",
    promptInstruction:
      "Use quiet luxury negative space with restrained neutral palettes, precise asymmetrical composition, refined stone/acrylic/metal surfaces, soft premium shadows, and minimal high-value presentation.",
  },
  {
    value: "bold-campaign",
    label: "活动海报",
    promptInstruction:
      "Use a poster-grade campaign composition with bolder graphic hierarchy, saturated accent fields, dynamic product angles, decisive silhouettes, energetic rim light, and campaign-ready copy zones.",
  },
  {
    value: "warm-handcrafted",
    label: "手作温度",
    promptInstruction:
      "Use a warm tactile handcrafted setting with wood, linen, paper, clay, or handmade surfaces, amber window light, gentle imperfections, human craft cues, and small-brand ecommerce warmth.",
  },
];

export const CREATION_REFERENCE_ROLE_OPTIONS = [
  {
    value: "product",
    label: "商品主体",
    promptLabel: "product subject",
    promptInstruction: "Preserve the product shape, proportions, color, markings, and visible structure.",
  },
  {
    value: "reference-product",
    label: "参考主体",
    promptLabel: "reference subject",
    promptInstruction: "Use it as the primary subject anchor with the same subject-generation mode as a product subject; preserve shape, proportions, color, markings, and visible structure.",
  },
  {
    value: "package",
    label: "包装清单",
    promptLabel: "package-list content and included items",
    promptInstruction: "Use it to read package-list content, bundle contents, included accessories, quantities, and what the shopper receives. In a package/list image, keep the contents unpacked on an open surface and show confirmed packaging as one separate secondary inventory item beside them. Other roles use it as a fact source only.",
  },
  {
    value: "material",
    label: "材质结构细节",
    promptLabel: "detail and structure reference",
    promptInstruction: "Use it for material texture, finish, seams, surface detail, visible external structure, craft, and annotated detail accuracy as supporting evidence for the product subject.",
  },
  {
    value: "feature",
    label: "功能卖点",
    promptLabel: "feature and functional benefit reference",
    promptInstruction: "Use it for visibly supported feature selling points, mechanisms, functional effects, benefit evidence, runtime, temperature or mode settings, and charging benefits as product evidence.",
  },
  {
    value: "dimensions",
    label: "尺寸规格",
    promptLabel: "dimensions and specifications",
    promptInstruction: "Use it for physical size charts, measurements, weight, container capacity, model, fit, and compatibility values, as a fact source rather than a sellable product subject. Runtime, heating temperature, mode count, battery life, and charging benefits belong to feature evidence unless they are merely one row inside a broader specification table.",
  },
  {
    value: "usage",
    label: "使用说明",
    promptLabel: "usage instructions",
    promptInstruction: "Use it to read actual setup, operation, charging, connection, assembly, safety steps, and instruction callouts as source facts, rather than as a sellable product subject. A feature headline that merely says fast charging, Type-C support, or one-button control is feature evidence, not a usage procedure.",
  },
  {
    value: "scene",
    label: "使用场景",
    promptLabel: "usage scene",
    promptInstruction: "Use it as context for realistic placement, scale, environment, and usage behavior.",
  },
  {
    value: "other",
    label: "其他",
    promptLabel: "supporting reference",
    promptInstruction: "Use it where it helps product accuracy or ecommerce composition.",
  },
];

export const CREATION_ITEM_ROLES = [
  {
    role: "hero",
    title: "首图成交主视觉",
    filenameToken: "hero",
    brief: "a product-first conversion hero built around one memorable buying reason",
    question: "what is this product and why should I care at first glance?",
    directive:
      "Use one dominant complete product and one memorable source-grounded buying reason. Choose a simple uninterrupted studio or contextual composition for this product, with deliberate negative space and restrained text.",
  },
  {
    role: "benefit",
    title: "目标人群共鸣图",
    filenameToken: "benefit",
    brief: "a target-shopper resonance image built around one recognizable buyer",
    question: "which target shopper will feel understood by this product right now?",
    directive:
      "Show one recognizable buyer need in a real use scene. Let the concrete action, product and environment carry the value in one uninterrupted photograph, with hands or a relevant partial body.",
  },
  {
    role: "scene",
    title: "适用多场景图",
    filenameToken: "scene",
    brief: "a multi-scenario application image with advertising campaign energy",
    question: "which real scenarios make this product feel useful and worth buying?",
    directive: "Show a specific source-grounded use moment with the product visibly engaged in its real task. Choose one uninterrupted photograph and framing that adds information beyond the other images.",
    lureDirective: "Show the lure in river or lake water, pursued or struck by a fish.",
  },
  {
    role: "multi-angle",
    title: "多角度产品展示图",
    filenameToken: "angles",
    brief: "a reference-supported product inspection display",
    question: "can I understand the product from every important side before ordering?",
    directive:
      CREATION_SUPPORTED_VIEWS_INSTRUCTION,
  },
  {
    role: "atmosphere",
    title: "商业 CG 渲染图",
    filenameToken: "mood",
    brief: "a commercial 3D/CG product render",
    question: "can I feel this product's supported benefit through a text-free dimensional render?",
    directive:
      CREATION_COMMERCIAL_CG_DIRECTIVE,
  },
  {
    role: "product-detail",
    title: "产品细节特写图",
    filenameToken: "detail",
    brief: "a product detail proof image",
    question: "are the visible details trustworthy enough to buy?",
    directive: "Surfaces and structure fill the frame at close range.",
  },
  {
    role: "brand-story",
    title: "品牌质感/礼品价值图",
    filenameToken: "brand",
    brief: "a real ownership or use moment that carries the product's brand feeling",
    question: "does this product feel like something I want in my life?",
    directive:
      "Show one real ownership or use moment where hands, a partial body, or an observable active product state interacts with the product. Let the place, action, and restrained styling carry the brand feeling; keep the product engaged in the action rather than presented as a centered decorative object or a tabletop still life.",
  },
  {
    role: "size-capacity-fit",
    title: "尺寸容量适配图",
    filenameToken: "size",
    brief: "a dimension, capacity, or fit verification image",
    question: "will the size, capacity, or fit work for my space, body, device, package, or use case?",
    directive:
      "Accurate measurement callouts and a scale reference on a plain background; every number matches the supplied specs.",
  },
  {
    role: "effect-comparison",
    title: "功能效果渲染图",
    filenameToken: "compare",
    brief: "a single-product functional effect rendering",
    question: "can I see everything this product function actually does?",
    directive:
      "Create a unified functional rendering around one complete dominant product. Make its main supported function and buyer benefit visibly readable through appropriate effect, flow or action cues in a single uninterrupted composition. Strengthen the product's volume with material-specific light response and contact shadows; give the function effect spatial depth, foreground/background occlusion, directional flow and plausible local light interaction instead of flat arrows or decorative glowing outlines. Preserve the real surface, structure, color and reference-supported viewing angles; explanatory overlays are conceptual illustrations. Every depicted internal component, affected region and numerical value must match supplied evidence. Keep the visible effect itself as the main proof and use only task-relevant supporting text.",
  },
  {
    role: "scene-fit-1",
    title: "场景适配图一",
    filenameToken: "scene-fit-1",
    brief: "a single-scene adaptation image for the product's primary setting",
    question: "can I picture this product fitting naturally into my own setting?",
    directive:
      "Environment-fit photograph: place the product in its real working position at true scale, with natural light, functional context, and a small supporting detail that proves where it belongs.",
  },
  {
    role: "scene-fit-2",
    title: "场景适配图二",
    filenameToken: "scene-fit-2",
    brief: "a single-scene adaptation image for a second distinct setting",
    question: "can I picture this product fitting naturally into my own setting?",
    directive:
      "Action-fit photograph: show the exact product completing one concrete category-specific operation with the necessary hands or partial body, true scale, natural light, and a small detail inset tied to that action.",
  },
  {
    role: "accessory-gift",
    title: "到手清单/配件图",
    filenameToken: "accessories",
    brief: "an unpacked included-items and accessory checklist",
    question: "what exactly comes with this product?",
    directive:
      "Every included item and accessory laid out fully visible on a clean open surface, quantities readable.",
  },
  {
    role: "series-showcase",
    title: "多款式/SKU选择图",
    filenameToken: "series",
    brief: "a variant and SKU choice image",
    question: "which variant, color, size, bundle, or SKU should I choose?",
    directive:
      "The supplied variants arranged as one comparable set, each labelled with its supplied colour or size name.",
  },
  {
    role: "scene-fit-3",
    title: "场景适配图三",
    filenameToken: "scene-fit-3",
    brief: "a single-scene adaptation image for a third distinct setting",
    question: "can I picture this product fitting naturally into my own setting?",
    directive:
      "Context-fit photograph: use a wider environmental view that shows one real ownership or use moment at a different distance, time, or weather condition, with the exact product recognizable and active in the scene.",
  },
  {
    role: "after-sales",
    title: "痛点图",
    filenameToken: "pain-point",
    brief: "a photographic before-and-after pain-point comparison",
    question: "what problem does this product solve for me?",
    directive:
      "Two panels of the same buyer situation, before and after; hands or the relevant body area carry the action, the face stays outside the crop, and the product clearly visible and unchanged in the second panel.",
  },
  {
    role: "usage-suggestion",
    title: "卖点图",
    filenameToken: "selling-point",
    brief: "a selling-point image",
    question: "what clear benefits will I get after buying it?",
    directive:
      "Build a dense selling-point infographic with 3-5 supplied selling points, visible product evidence, short labels, connector lines, and small supporting panels around one unchanged product.",
    lureDirective:
      "Keep the belly and tail treble hooks on their original underside and tail hangers, and attach the fishing line through the exact visible line-tie, tow eye, or split ring already on the reference lure, using that same point in the main image and every evidence panel.",
  },
  {
    role: "human-handheld",
    title: "真人手持展示图",
    filenameToken: "human-handheld",
    brief: "a real-person handheld demonstration image",
    question: "what does this product look like in a real person's hands or in actual use?",
    directive:
      "A real person holding or presenting the product close to the camera; the product is sharp, hands lead the frame, and the face stays outside the crop.",
    lureDirective: "Keep hooks, body shape, markings, hardware, and the supplied line attachment point exactly as referenced.",
  },
  {
    role: "human-wearable",
    title: "真人穿戴场景图",
    filenameToken: "human-wearable",
    brief: "a real-person worn or carried demonstration image",
    question: "how does this product look on a real body or when carried in a real scene?",
    directive:
      "A real person wearing or carrying the product so fit and scale read clearly; show only the body area needed, keep the product sharp, and keep the face outside the crop. If it is not wearable, show it packed or stored.",
  },
  {
    role: "spec-table",
    title: "参数规格图",
    filenameToken: "specs",
    brief: "a product-led key-specification explainer",
    question: "which few key specifications affect my choice, and where do they apply on the product?",
    directive:
      "Up to four supplied specifications anchored to the product they describe, each value exact.",
  },
  {
    role: "craft-process",
    title: "品质工艺证明图",
    filenameToken: "craft",
    brief: "a quality and craft proof image",
    question: "why should I trust the making quality?",
    directive:
      "A staged sequence showing how the product is made, assembled, or tested, with short step labels.",
  },
  {
    role: "ingredient-material",
    title: "材质成分解析图",
    filenameToken: "ingredients",
    brief: "a material or ingredient analysis image",
    question: "what is it made of and why does that matter?",
    directive:
      "Material or ingredient callouts with swatches and short labels showing what the product is made of.",
  },
];

export const CREATION_SCENARIO_ROLE_PRESETS = {
  standard: ["hero", "benefit", "scene", "multi-angle"],
  "detail-page": [
    "hero",
    "benefit",
    "product-detail",
    "size-capacity-fit",
    "effect-comparison",
    "spec-table",
    "accessory-gift",
    "usage-suggestion",
  ],
  "social-seeding": ["hero", "scene", "atmosphere", "benefit", "brand-story", "usage-suggestion"],
  launch: ["hero", "benefit", "atmosphere", "multi-angle", "product-detail", "brand-story", "series-showcase", "accessory-gift"],
  promotion: ["hero", "benefit", "effect-comparison", "after-sales", "accessory-gift", "usage-suggestion"],
  livestream: [
    "hero",
    "benefit",
    "scene",
    "usage-suggestion",
    "product-detail",
    "effect-comparison",
    "accessory-gift",
    "after-sales",
    "spec-table",
    "size-capacity-fit",
  ],
  "gift-guide": ["hero", "accessory-gift", "scene", "benefit", "brand-story", "after-sales"],
  "marketplace-search": ["hero", "benefit", "effect-comparison", "size-capacity-fit", "product-detail", "spec-table"],
  "brand-story": [
    "hero",
    "scene",
    "brand-story",
    "craft-process",
    "ingredient-material",
    "product-detail",
    "atmosphere",
    "series-showcase",
    "usage-suggestion",
    "after-sales",
  ],
};

export const CREATION_INDUSTRY_ROLE_PRESETS = {
  general: [],
  apparel: ["hero", "human-wearable", "scene", "product-detail", "size-capacity-fit", "benefit", "series-showcase", "after-sales"],
  beauty: ["hero", "benefit", "product-detail", "usage-suggestion", "ingredient-material", "atmosphere", "accessory-gift", "after-sales"],
  food: ["hero", "benefit", "scene", "accessory-gift", "ingredient-material", "atmosphere", "effect-comparison", "after-sales"],
  electronics: ["hero", "benefit", "spec-table", "usage-suggestion", "product-detail", "effect-comparison", "accessory-gift", "after-sales"],
  home: ["hero", "scene", "size-capacity-fit", "product-detail", "usage-suggestion", "benefit", "effect-comparison", "after-sales"],
};

export const CREATION_SCENARIO_ROLE_INSTRUCTIONS = {
  standard: {
    default: "Role focus: keep this image aligned with the selected ecommerce scenario and this role's conversion job.",
  },
  "detail-page": {
    default: "Role focus: read as a modular detail-page section with clear hierarchy and a clean conversion path.",
    "product-detail": "Role focus: give the detail page close proof of structure, material, and quality.",
    "size-capacity-fit": "Role focus: make specifications, scale, capacity, and compatibility easy to compare in one detail-page module.",
    "spec-table": "Role focus: turn a few key parameters into a product-led annotated explanation.",
    benefit: "Role focus: create one detail-page resonance moment where a recognizable buyer with a concrete hesitation finds the product credible.",
    "usage-suggestion": "Role focus: turn 3-5 core selling points into a benefit-evidence-payoff module.",
  },
  "social-seeding": {
    default: "Role focus: feel native to a lifestyle feed while keeping the product accurate and purchase intent clear.",
    scene: "Role focus: stage an authentic, shareable everyday moment with a light editorial touch.",
    benefit: "Role focus: make one target shopper feel seen in a specific everyday need, with the product naturally becoming the choice.",
    atmosphere: "Role focus: create a feed-native commercial CG product render whose sculptural volume, true material response and deliberate light make the product's quality tangible.",
    "usage-suggestion": "Role focus: keep 3-5 supplied benefits feed-native, with product evidence and buyer payoff.",
  },
  launch: {
    default: "Role focus: create launch-ready energy with discovery, novelty, and a clear reason to look now.",
    hero: "Role focus: make the product feel newly released, memorable, and instantly recognizable as the launch anchor.",
    benefit: "Role focus: express the launch through one target shopper recognizing the product fits a concrete need or moment.",
    "accessory-gift": "Role focus: present unboxing, bundle appeal, or included items as a premium first-touch moment.",
  },
  promotion: {
    default: "Role focus: emphasize offer clarity, urgency, product value, and a conversion-focused campaign layout.",
    "effect-comparison": "Role focus: make the supported product value easy to grasp through one dominant product in a unified functional rendering.",
    "after-sales": "Role focus: show the campaign pain point, the supplied solution path, and the payoff that makes the offer easy to choose.",
  },
  livestream: {
    default: "Role focus: stay host-ready with clear talking points, demo rhythm, and fast shopper understanding.",
    benefit: "Role focus: give the host one resonance moment to describe: who needs it, which situation triggers interest, and why the product is credible.",
    "usage-suggestion": "Role focus: build a host-ready stack of 3-5 supported benefits with product evidence and buyer payoff.",
    "after-sales": "Role focus: answer which real-use problem the product solves, using supplied pain, solution, and payoff facts.",
    "size-capacity-fit": "Role focus: make size, capacity, and compatibility instantly explainable during a live demo.",
  },
  "gift-guide": {
    default: "Role focus: position the product as a thoughtful gift with occasion, recipient fit, packaging appeal, and buying confidence.",
    "accessory-gift": "Role focus: make the package, included items, and gift-ready presentation feel complete and desirable.",
    scene: "Role focus: show a gifting occasion or recipient lifestyle context with the product still clear.",
    "after-sales": "Role focus: show the recipient pain, the product solution, and the resulting confidence or delight.",
  },
  "marketplace-search": {
    default: "Role focus: optimize for fast scanning in crowded search results with strong subject separation.",
    hero: "Role focus: stay readable as a thumbnail-first listing image with instant category recognition.",
    benefit: "Role focus: make the intended shopper and one familiar need readable at search-card speed, with the product resolving it.",
    "effect-comparison": "Role focus: make one dominant product and its functional effect instantly readable with a unified hierarchy.",
    "size-capacity-fit": "Role focus: keep scale, size, and key specs readable at listing-card size.",
    "product-detail": "Role focus: show one high-confidence material or quality cue that stands out in search thumbnails.",
  },
  "brand-story": {
    default: "Role focus: connect product craft, material, origin, values, and everyday usage into a coherent brand narrative.",
    scene: "Role focus: place the product in a lived-in scene that supports brand values and everyday relevance.",
    "craft-process": "Role focus: let material, craft, surface finish, or origin detail carry the brand story visually.",
    "brand-story": "Role focus: prove through the collage that the product fits many occasions, environments, users, and handling styles.",
    "ingredient-material": "Role focus: let materials, ingredients, or composition cues support the brand story from supplied facts.",
    "accessory-gift": "Role focus: use packaging or included items to communicate brand care, ritual, and perceived value.",
    "after-sales": "Role focus: connect the real buyer problem, the supplied solution, and the payoff to the brand story.",
  },
};

const CREATION_CONTENT_ALLOCATION_STRATEGY = "deterministic-rules";

const CREATION_CONTENT_SENTENCE_SPLIT_RE = /([\n;；。!?！？]+|(?<!\d)\.(?!\d))/u;
const CREATION_CONTENT_CLAUSE_SPLIT_RE = /[,，、]+/u;
const MAX_CREATION_SOURCE_FACT_CHARS = 180;
const MAX_CREATION_PRODUCT_LINE_CHARS = 180;

const CREATION_DESCRIPTION_FACT_TYPES = [
  { category: "care", kind: "usage", pattern: /清洗方法|先(?:取|拆)下电池|机洗|手洗|水洗|\b(?:machine|hand)[ -]wash(?:able|ed)?\b/iu },
  { category: "charging", kind: "spec", pattern: /(?:USB[-‑ ]?C|Type[-‑ ]?C)[^,，。]{0,12}(?:输入|充电(?!线))|(?:适配器|充电器)(?:的)?输出\s*(?:为|[:：])?\s*\d|\b(?:USB[-‑ ]?C|Type[-‑ ]?C)\s+(?:charging\s+(?:port|input)|input)\b|\b(?:adapter|charger)\s+output\s*:?\s*\d/iu },
  { category: "control", kind: "function", pattern: /\bApp\s*(?:可(?:以)?|支持)(?:开关|调|控|定时|查看)|(?:通过|支持)\s*(?:手机|蓝牙|App)\s*(?:远程)?(?:控制|调温)|(?:手机|\bApp)\s*控制\s*[:：]|\b(?:app|bluetooth)[ -](?:control(?:led)?|operated)\b|\bapp\s+can\s+(?:adjust|control|switch|set|check)\b/iu },
  { category: "settings", kind: "function", pattern: /[一二两三四五六七八九十\d]+档(?:加热|调温|温度)|(?:参考|标称|设定)温度.{0,40}\d\s*(?:°\s*[CF]|℃|℉)|\b(?:heat(?:ing)?|temperature|speed|brightness)\s+(?:settings?|levels?|modes?)\b/iu },
];

const CREATION_ROLE_DESCRIPTION_PRIORITIES = {
  hero: ["settings", "control"],
  benefit: ["settings", "control"],
  "effect-comparison": ["settings", "control"],
  "usage-suggestion": ["control", "care", "charging"],
  "spec-table": ["charging", "settings"],
};

const CREATION_CONTENT_CATEGORY_PATTERNS = {
  identity: [/product|subject|sku|\u5546\u54c1|\u4ea7\u54c1|\u4e3b\u4f53|sku/i],
  "visible-copy": [/visible\s*text|headline|slogan|caption|copy|font|typography|\u753b\u9762\u6587\u5b57|\u6587\u5b57|\u6807\u9898|\u6587\u6848|\u5b57\u4f53/i],
  benefit: [/benefit|selling|pain|problem|visibility|visible|stable|action|cast|stiff|power|noise|portable|easy|\bled\b|light|flash|\u5356\u70b9|\u75db\u70b9|\u8fa8\u8bc6|\u53ef\u89c1|\u7a33\u5b9a|\u6cf3\u59ff|\u50f5\u786c|\u8fdc\u6295|\u6025\u6551|\u6b62\u8840|\u521b\u53e3\u8d34|\u7ef7\u5e26|\u6577\u6599|\u7eb1\u5e03|\u5438\u529b|\u4f4e\u566a|\u5f3a\u52b2|\u8f7b\u4fbf|\u591a\u573a\u666f|\u9002\u7528|\u7701\u529b|\u9ad8\u6548|\u706f|\u53d1\u5149|\u95ea\u5149/i],
  material: [/material|texture|surface|structure|detail|filter|nozzle|fabric|finish|steel|rattle|bead|abs|body|propeller|hook|hardware|\u6750\u8d28|\u7eb9\u7406|\u8d28\u611f|\u8868\u9762|\u7ed3\u6784|\u7ec6\u8282|\u6ee4\u82af|\u5438\u5634|\u505a\u5de5|\u94a2\u73e0|\u54cd\u73e0|\u94a2\u7403|\u73e0|\u672c\u4f53|\u6868\u53f6|\u9c7c\u94a9|\u4e94\u91d1/i],
  scene: [/scene|usage|context|environment|lifestyle|car interior|outdoor|indoor|\u4f7f\u7528\u573a\u666f|\u573a\u666f|\u8f66\u5185|\u6237\u5916|\u529e\u516c\u5ba4|\u65c5\u884c|\u53a8\u623f|\u751f\u6d3b/i],
  usage: [/step|setup|install|operation|how to|recharge|charging|usb|cable|\u4f7f\u7528\u6b65\u9aa4|\u6b65\u9aa4|\u5b89\u88c5|\u64cd\u4f5c|\u6e05\u6d01|\u7ec4\u88c5|\u5145\u7535|\u7535\u7ebf|\u6570\u636e\u7ebf/i],
  dimensions: [/dimension|size|spec|capacity|height|width|\d+(?:\.\d+)?\s*(?:cm|mm|kg|g|oz|lb|ml|in)\b|\bcm\b|\bmm\b|\bg\b|\boz\b|\u5c3a\u5bf8|\u89c4\u683c|\u5bb9\u91cf|\u9ad8\u5ea6|\u5bbd\u5ea6|\u91cd\u91cf/i],
  package: [/package|bundle|included|accessor|storage bag|first aid kit|bandages?|blankets?|cotton swabs?|safety pins?|non-woven tape|tourniquets?|whistles?|dressings?|soap wipes?|tweezers?|scissors?|usb|cable|\*\s*\d+\b|\u914d\u7f6e|\u5305\u88c5|\u6e05\u5355|\u5957\u88c5|\u6536\u7eb3\u888b|\u914d\u4ef6|\u521b\u53e3\u8d34|\u7ef7\u5e26|\u6577\u6599|\u68c9\u7b7e|\u80f6\u5e26|\u4e09\u89d2\u5dfe|\u6025\u6551\u6bef|\u7eb1\u5e03|\u522b\u9488|\u6b62\u8840\u5e26|\u6e7f\u5dfe|\u7eb1\u5e03\u526a|\u7535\u7ebf|\u6570\u636e\u7ebf/i],
  trust: [/trust|quality|proof|safe|cert|warranty|durable|review|reliable|steel|rattle|bead|\u4fe1\u4efb|\u8d28\u91cf|\u5b89\u5168|\u8ba4\u8bc1|\u8d28\u4fdd|\u8010\u7528|\u8bc4\u4ef7|\u53e3\u7891|\u9632\u6c34|\u94a2\u73e0|\u54cd\u73e0/i],
};

const CREATION_ROLE_CONTENT_CATEGORIES = {
  hero: ["identity", "visible-copy", "benefit", "material", "usage", "scene", "package", "trust"],
  benefit: ["benefit", "trust", "visible-copy"],
  scene: ["scene", "usage", "benefit"],
  "multi-angle": ["identity", "material", "dimensions"],
  atmosphere: ["identity", "material", "benefit", "trust"],
  "product-detail": ["material", "trust", "benefit"],
  "brand-story": ["scene", "usage", "benefit", "visible-copy"],
  "size-capacity-fit": ["dimensions", "identity"],
  "effect-comparison": ["benefit", "trust", "dimensions"],
  "spec-table": ["dimensions", "visible-copy"],
  "craft-process": ["material", "usage", "trust"],
  "accessory-gift": ["package", "trust", "visible-copy"],
  "series-showcase": ["identity", "benefit", "dimensions"],
  "ingredient-material": ["material", "package", "trust"],
  "after-sales": ["benefit", "usage", "trust", "scene"],
  "usage-suggestion": ["benefit", "material", "usage", "trust"],
  "human-handheld": ["scene", "usage", "material"],
  "human-wearable": ["scene", "benefit", "dimensions"],
  "scene-fit-1": ["scene", "usage", "benefit"],
  "scene-fit-2": ["scene", "usage", "benefit"],
  "scene-fit-3": ["scene", "usage", "benefit"],
};

const CREATION_CONTENT_CATEGORY_ROLE_BUDGETS = {
  dimensions: {
    maxRoles: 2,
    preferredRoles: ["size-capacity-fit", "spec-table"],
  },
  material: {
    maxRoles: 2,
    preferredRoles: ["product-detail", "ingredient-material"],
  },
  usage: {
    maxRoles: 2,
    preferredRoles: ["usage-suggestion", "scene"],
  },
};

const CREATION_REFERENCE_COVERAGE_ROLE_TARGETS = {
  usage: ["usage-suggestion"],
  scene: ["scene"],
  material: ["product-detail", "ingredient-material"],
  feature: ["effect-comparison", "usage-suggestion"],
  dimensions: ["size-capacity-fit", "spec-table"],
  package: ["accessory-gift"],
};

const CREATION_REQUIRED_REFERENCE_COVERAGE_ROLES = new Set(["usage", "scene"]);
const CREATION_COVERAGE_REPLACEMENT_PRIORITY = [
  "multi-angle",
  "series-showcase",
  "brand-story",
  "after-sales",
  "craft-process",
  "effect-comparison",
  "atmosphere",
  "benefit",
  "product-detail",
  "size-capacity-fit",
  "spec-table",
  "ingredient-material",
  "accessory-gift",
  "scene",
  "usage-suggestion",
];

const CREATION_ROLE_SOURCE_FACT_LIMITS = {
  "accessory-gift": 32,
  hero: 10,
};

const CREATION_DIMENSION_IMAGE_ROLES = new Set(["size-capacity-fit", "spec-table"]);
const CREATION_ART_DIRECTED_ROLES = new Set([
  "benefit",
  "scene",
  "atmosphere",
  "usage-suggestion",
  "brand-story",
  "after-sales",
  "human-handheld",
  "human-wearable",
]);
const CREATION_CONVERSION_ART_DIRECTED_ROLES = new Set([
  "atmosphere",
  "brand-story",
  "after-sales",
  "effect-comparison",
  "human-handheld",
  "human-wearable",
]);
const CREATION_CHARGING_SIGNAL_RE =
  /charge|charging|recharge|rechargeable|usb|usb-c|battery|power\s*bank|cable|\u5145\u7535|\u5145\u96fb|\u7535\u6c60|\u96fb\u6c60|\u6570\u636e\u7ebf|\u6578\u64da\u7dda|\u5145\u7535\u7ebf|\u5145\u96fb\u7dda|\u7535\u7ebf|\u96fb\u7dda/i;

function cleanString(value) {
  return String(value || "").trim();
}

function normalizeDefaultEnabledBoolean(value, fallback = true) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  const normalized = cleanString(value).toLowerCase();
  if (
    value === false ||
    value === 0 ||
    normalized === "false" ||
    normalized === "0" ||
    normalized === "off" ||
    normalized === "no"
  ) {
    return false;
  }
  return true;
}

function isCreationDimensionImageRole(roleValue) {
  return CREATION_DIMENSION_IMAGE_ROLES.has(cleanString(roleValue));
}

function truncateCreationSourceFact(value, maxChars = MAX_CREATION_SOURCE_FACT_CHARS) {
  const text = cleanString(value);
  if (text.length <= maxChars) {
    return text;
  }
  const clipped = text.slice(0, maxChars);
  const lastSpace = clipped.lastIndexOf(" ");
  return (lastSpace >= Math.floor(maxChars * 0.55) ? clipped.slice(0, lastSpace) : clipped).trim();
}

function splitLongCreationContentFact(value) {
  const text = cleanString(value);
  if (!text) {
    return [];
  }
  if (text.length <= MAX_CREATION_SOURCE_FACT_CHARS) {
    return [text];
  }

  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    const chunks = [];
    for (let index = 0; index < text.length; index += MAX_CREATION_SOURCE_FACT_CHARS) {
      chunks.push(text.slice(index, index + MAX_CREATION_SOURCE_FACT_CHARS));
    }
    return chunks.map(cleanString).filter(Boolean);
  }

  const chunks = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > MAX_CREATION_SOURCE_FACT_CHARS && current) {
      chunks.push(current);
      current = truncateCreationSourceFact(word);
    } else {
      current = next;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function stripCreationContentListMarker(value) {
  return cleanString(value)
    .replace(/^\d+[\u3001)]\s*/u, "")
    .replace(/^\d+\.(?=(?:\d+\.)|\d+\*|[^\d\s])\s*/u, "")
    .trim();
}

function isGenericCreationContentHeader(value) {
  return /^(?:product description|description|selling points?|pain points?|\u5546\u54c1\u63cf\u8ff0|\u4ea7\u54c1\u63cf\u8ff0|\u914d\u7f6e\u6e05\u5355|\u5356\u70b9|\u75db\u70b9)[:\uFF1A]?$/iu.test(cleanString(value));
}

const CREATION_SKU_BUNDLE_COUNT_WORDS = new Map([
  ["单", 1],
  ["一", 1],
  ["二", 2],
  ["两", 2],
  ["三", 3],
  ["四", 4],
  ["五", 5],
  ["六", 6],
  ["七", 7],
  ["八", 8],
  ["九", 9],
  ["十", 10],
]);
const ENGLISH_UNIT_COUNT_WORDS = new Map([
  ["one", 1],
  ["two", 2],
  ["three", 3],
  ["four", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
]);
const CHINESE_UNIT_COUNT_WORDS = new Map([
  ["一", 1],
  ["二", 2],
  ["两", 2],
  ["三", 3],
  ["四", 4],
  ["五", 5],
  ["六", 6],
  ["七", 7],
  ["八", 8],
  ["九", 9],
  ["十", 10],
]);
function clampCreationSkuBundleCount(value) {
  if (!Number.isFinite(value)) {
    return DEFAULT_CREATION_SKU_BUNDLE_COUNT;
  }
  return Math.min(MAX_CREATION_SKU_BUNDLE_COUNT, Math.max(DEFAULT_CREATION_SKU_BUNDLE_COUNT, Math.round(value)));
}

export function normalizeCreationSkuBundleCount(value, fallback = DEFAULT_CREATION_SKU_BUNDLE_COUNT) {
  const fallbackCount = clampCreationSkuBundleCount(Number.parseInt(cleanString(fallback), 10));
  const raw = cleanString(value);
  if (!raw) {
    return fallbackCount;
  }

  const digitMatch = raw.match(/\d+/);
  if (digitMatch) {
    return clampCreationSkuBundleCount(Number.parseInt(digitMatch[0], 10));
  }

  if (raw.includes("十")) {
    const [left, right] = raw.split("十");
    const tens = CREATION_SKU_BUNDLE_COUNT_WORDS.get(left) || 1;
    const ones = CREATION_SKU_BUNDLE_COUNT_WORDS.get(right) || 0;
    return clampCreationSkuBundleCount(tens * 10 + ones);
  }

  for (const [word, count] of CREATION_SKU_BUNDLE_COUNT_WORDS) {
    if (raw.includes(word)) {
      return clampCreationSkuBundleCount(count);
    }
  }

  return fallbackCount;
}

function normalizeCreationSubjectUnitCount(value) {
  const count = Number.parseInt(cleanString(value), 10);
  return Number.isFinite(count) && count > 1 ? Math.min(MAX_CREATION_SKU_BUNDLE_COUNT, Math.round(count)) : 0;
}

function parseCreationUnitCountToken(value) {
  const token = cleanString(value);
  const digitCount = Number.parseInt(token, 10);
  if (Number.isFinite(digitCount)) {
    return normalizeCreationSubjectUnitCount(digitCount);
  }
  if (CHINESE_UNIT_COUNT_WORDS.has(token)) {
    return normalizeCreationSubjectUnitCount(CHINESE_UNIT_COUNT_WORDS.get(token));
  }
  if (token.includes("十")) {
    const [left, right] = token.split("十");
    const tens = left ? CHINESE_UNIT_COUNT_WORDS.get(left) || 0 : 1;
    const ones = right ? CHINESE_UNIT_COUNT_WORDS.get(right) || 0 : 0;
    return normalizeCreationSubjectUnitCount(tens * 10 + ones);
  }
  return 0;
}

function inferCreationSubjectUnitCount(value = "") {
  const text = cleanString(value).toLowerCase();
  const digitMatch = text.match(/\b(\d+)\s+(?:complete\s+)?(?:visible\s+)?(?:product\s+)?(?:units?|bodies|colorways|lures?)\b/i);
  if (digitMatch) {
    return normalizeCreationSubjectUnitCount(digitMatch[1]);
  }
  const wordMatch = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:complete\s+)?(?:visible\s+)?(?:product\s+)?(?:units?|bodies|colorways|lures?)\b/i);
  if (wordMatch) {
    return normalizeCreationSubjectUnitCount(ENGLISH_UNIT_COUNT_WORDS.get(wordMatch[1].toLowerCase()));
  }
  const chineseMatch = text.match(/([一二两三四五六七八九十]|\d{1,2})\s*(?:个|件|只|条|款|种|组|套)?\s*(?:完整|可见|完整可见|可售|不同|独立)?\s*(?:商品|产品|主体|单位|单元|色款|配色|款式|路亚|鱼饵|拟饵)/u);
  return chineseMatch ? parseCreationUnitCountToken(chineseMatch[1]) : 0;
}

export function normalizeCreationSkuGenerationRule(value) {
  const normalized = cleanString(value);
  return (
    CREATION_SKU_GENERATION_RULE_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_SKU_GENERATION_RULE_OPTIONS[0]
  );
}

function trimTerminalSentencePunctuation(value) {
  return cleanString(value).replace(/[.!?。！？]+$/u, "").trim();
}

function normalizeSellingPoints(value) {
  if (Array.isArray(value)) {
    return value.map(cleanString).filter(Boolean);
  }

  return String(value || "")
    .split(/[\n,，；、]+/)
    .map(cleanString)
    .filter(Boolean);
}

function normalizeDimensionSpecs(value) {
  if (Array.isArray(value)) {
    return value.map(cleanString).filter(Boolean);
  }

  return String(value || "")
    .split(/[\n,，；、]+/)
    .map(cleanString)
    .filter(Boolean);
}

function uniqueCleanStrings(values = []) {
  const seen = new Set();
  return values
    .map(cleanString)
    .filter(Boolean)
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

function splitCreationContentFacts(value) {
  const sentences = String(value || "").split(CREATION_CONTENT_SENTENCE_SPLIT_RE);
  const facts = [];
  for (let index = 0; index < sentences.length; index += 2) {
    const sentence = sentences[index];
    const type = getCreationDescriptionFactType(sentence);
    if (!type) {
      facts.push(...sentence.split(CREATION_CONTENT_CLAUSE_SPLIT_RE).flatMap(splitLongCreationContentFact));
      continue;
    }
    // 同一段洗护方法中的准备步骤、水温限制和禁忌应跟随洗护功能一起使用。
    let fact = sentence;
    while (type.category === "care" && getCreationDescriptionFactType(sentences[index + 2] || "") === type) {
      const combined = fact + sentences[index + 1] + sentences[index + 2];
      if (combined.length > MAX_CREATION_SOURCE_FACT_CHARS) break;
      fact = combined;
      index += 2;
    }
    facts.push(fact);
  }
  return uniqueCleanStrings(
    facts
      .map(stripCreationContentListMarker)
      .filter((value) => !isGenericCreationContentHeader(value))
      .filter(Boolean),
  );
}

function getCreationDescriptionFactType(text) {
  if (CREATION_CONTENT_CATEGORY_PATTERNS["visible-copy"].some((pattern) => pattern.test(text))) return undefined;
  if (/注意事项|不应使用|不支持|不具备|不可使用|禁止使用|\b(?:does not support|no (?:app control|temperature settings))\b/iu.test(text)) return undefined;
  return CREATION_DESCRIPTION_FACT_TYPES.find(({ pattern }) => pattern.test(text));
}

function categorizeCreationContentFact(text, fallbackCategory) {
  const categories = Object.entries(CREATION_CONTENT_CATEGORY_PATTERNS)
    .filter(([, patterns]) => patterns.some((pattern) => pattern.test(text)))
    .map(([category]) => category);
  if (categories.includes("visible-copy")) {
    return ["visible-copy"];
  }
  return categories.length > 0 ? categories : [fallbackCategory];
}

function buildCategorizedCreationContentFacts(facts, fallbackCategory) {
  return uniqueCleanStrings(facts).map((text) => ({
    text,
    categories: categorizeCreationContentFact(text, fallbackCategory),
  }));
}

export function buildCreationContentAllocation({ productDescription = "", sellingPoints = [] } = {}) {
  const descriptionFacts = buildCategorizedCreationContentFacts(splitCreationContentFacts(productDescription), "identity");
  for (const fact of descriptionFacts) {
    const type = getCreationDescriptionFactType(fact.text);
    if (type) fact.categories.unshift(type.category);
  }
  return {
    strategy: CREATION_CONTENT_ALLOCATION_STRATEGY,
    agentRequired: false,
    descriptionFacts,
    sellingPointFacts: buildCategorizedCreationContentFacts(sellingPoints, "benefit"),
  };
}

function addCreationDescriptionFacts(insights, description) {
  if (!insights?.confirmedFacts.length || typeof description !== "string" || !description.trim()) return insights;
  const confirmedFacts = insights.confirmedFacts;
  const disputedClaims = insights.conflicts.flatMap(({ claims }) => claims.map((claim) => claim.toLowerCase()));
  // 复用逐字来源校验，避免只含参考图事实的旧分析漏掉用户补充的功能。
  const additions = splitCreationContentFacts(description).flatMap((text, index) => {
    const type = getCreationDescriptionFactType(text);
    const id = `description-fact-${index + 1}`;
    if (!type || !description.includes(text) || stripCreationCanvasClaims(text).claims.length
      || disputedClaims.some((claim) => text.toLowerCase().includes(claim))
      || confirmedFacts.some((fact) => fact.id === id || fact.text.includes(text))) return [];
    return [{ id, text, kind: type.kind, source: "user", referenceIndexes: [] }];
  });
  return additions.length ? { ...insights, confirmedFacts: [...confirmedFacts, ...additions].slice(0, 32) } : insights;
}

function selectCreationDescriptionPriorityFacts(facts, role) {
  const priorities = CREATION_ROLE_DESCRIPTION_PRIORITIES[role] || [];
  return priorities.flatMap((category) => facts
    .filter((fact) => fact.categories.includes(category) && !fact.categories.includes("dimensions"))
    .map((fact) => fact.text));
}

function getBaseCreationRoleContentCategories(role) {
  return CREATION_ROLE_CONTENT_CATEGORIES[role] || CREATION_ROLE_CONTENT_CATEGORIES.hero;
}

function buildCreationContentCategoryBudget(plannedRoles = []) {
  const roleValues = plannedRoles.map((role) => cleanString(role?.role || role)).filter(Boolean);
  const roleSet = new Set(roleValues);
  const allowedByCategory = new Map();

  Object.entries(CREATION_CONTENT_CATEGORY_ROLE_BUDGETS).forEach(([category, budget]) => {
    const naturalRoles = roleValues.filter((role) => getBaseCreationRoleContentCategories(role).includes(category));
    const preferredRoles = budget.preferredRoles.filter((role) => roleSet.has(role) && naturalRoles.includes(role));
    const fallbackRoles = naturalRoles.filter((role) => !preferredRoles.includes(role));
    const allowedRoles = [...preferredRoles, ...fallbackRoles].slice(0, budget.maxRoles);
    if (allowedRoles.length > 0) {
      allowedByCategory.set(category, new Set(allowedRoles));
    }
  });

  return { allowedByCategory };
}

function getCreationRoleContentCategories(role, categoryBudget) {
  const baseCategories = getBaseCreationRoleContentCategories(role);
  if (!categoryBudget?.allowedByCategory) {
    return baseCategories;
  }
  return baseCategories.filter((category) => {
    const allowedRoles = categoryBudget.allowedByCategory.get(category);
    return !allowedRoles || allowedRoles.has(role);
  });
}

function isCreationContentFactAllowedForRole(fact = {}, role = "", categoryBudget) {
  if (!categoryBudget?.allowedByCategory) {
    return true;
  }
  const factCategories = fact.categories || [];
  const blockedCategories = factCategories.filter((category) => {
    const allowedRoles = categoryBudget.allowedByCategory.get(category);
    return allowedRoles && !allowedRoles.has(role);
  });
  if (blockedCategories.length === 0) {
    return true;
  }

  const roleCategories = getBaseCreationRoleContentCategories(role);
  return (
    roleCategories.includes("benefit") &&
    factCategories.includes("benefit") &&
    blockedCategories.every((category) => category === "material")
  );
}

function selectCreationContentFacts(facts, categories, maxCount = 3, options = {}) {
  const categorySet = new Set(categories);
  return facts
    .filter((fact) => isCreationContentFactAllowedForRole(fact, options.role, options.categoryBudget))
    .filter((fact) => fact.categories.some((category) => categorySet.has(category)))
    .map((fact) => fact.text)
    .slice(0, maxCount);
}

function selectFallbackCreationContentFacts(facts, maxCount = 3, options = {}) {
  const categorySet = new Set(options.categories || []);
  return facts
    .filter((fact) => isCreationContentFactAllowedForRole(fact, options.role, options.categoryBudget))
    .filter((fact) => categorySet.size === 0 || fact.categories.some((category) => categorySet.has(category)))
    .map((fact) => fact.text)
    .slice(0, maxCount);
}

function formatCreationContentFacts(facts, maxChars = Number.POSITIVE_INFINITY) {
  const values = uniqueCleanStrings(facts)
    .map(trimTerminalSentencePunctuation)
    .map((value) => value.replace(/^(?:and|or)\s+/iu, ""))
    .filter(Boolean);
  if (!Number.isFinite(maxChars) || maxChars <= 0) {
    return values.join(" / ");
  }
  const selected = [];
  let usedChars = 0;
  for (const value of values) {
    const separatorLength = selected.length > 0 ? 3 : 0;
    const nextLength = usedChars + separatorLength + value.length;
    if (nextLength > maxChars) continue;
    selected.push(value);
    usedChars = nextLength;
  }
  return selected.join(" / ");
}

function buildCreationRoleSourceFocus({
  role,
  allocation,
  descriptionLine,
  sellingPointLine,
  sellingPoints,
  categoryBudget,
}) {
  const heroOwnsAllNonDimensionFacts = role === "hero";
  const categories = heroOwnsAllNonDimensionFacts
    ? getBaseCreationRoleContentCategories(role)
    : getCreationRoleContentCategories(role, categoryBudget);
  const selectionOptions = { role, categoryBudget: heroOwnsAllNonDimensionFacts ? null : categoryBudget };
  const eligibleDescriptionFacts = heroOwnsAllNonDimensionFacts
    ? allocation.descriptionFacts.filter((fact) => !(fact.categories || []).includes("dimensions"))
    : allocation.descriptionFacts;
  const eligibleSellingPointFacts = heroOwnsAllNonDimensionFacts
    ? allocation.sellingPointFacts.filter((fact) => !(fact.categories || []).includes("dimensions"))
    : allocation.sellingPointFacts;
  const sourceFactLimit = heroOwnsAllNonDimensionFacts
    ? 5
    : CREATION_ROLE_SOURCE_FACT_LIMITS[role] || 3;
  const sourceFactCharBudget = heroOwnsAllNonDimensionFacts
    ? 420
    : role === "accessory-gift"
      ? Number.POSITIVE_INFINITY
      : 240;
  const priorityFacts = selectCreationDescriptionPriorityFacts(eligibleDescriptionFacts, role);
  const descriptionFacts = uniqueCleanStrings([
    ...priorityFacts,
    ...selectCreationContentFacts(eligibleDescriptionFacts, categories, sourceFactLimit, selectionOptions),
  ]).slice(0, sourceFactLimit);
  const sellingPointFacts = selectCreationContentFacts(eligibleSellingPointFacts, categories, sourceFactLimit, selectionOptions);
  const selectedSellingPoints = formatCreationContentFacts(sellingPointFacts, sourceFactCharBudget);
  const fallbackDescriptionFacts = formatCreationContentFacts(
    selectFallbackCreationContentFacts(eligibleDescriptionFacts, sourceFactLimit, {
      ...selectionOptions,
      categories,
    }),
    sourceFactCharBudget,
  );
  const fallbackSellingPointFacts = formatCreationContentFacts(
    selectFallbackCreationContentFacts(eligibleSellingPointFacts, sourceFactLimit, {
      ...selectionOptions,
      categories,
    }),
    sourceFactCharBudget,
  );
  const canUseFullSellingLine =
    sellingPoints.length <= 2 &&
    eligibleSellingPointFacts.every((fact) =>
      isCreationContentFactAllowedForRole(fact, role, heroOwnsAllNonDimensionFacts ? null : categoryBudget),
    );
  const description = formatCreationContentFacts(descriptionFacts, sourceFactCharBudget);
  const selling =
    sellingPoints.length > 0
      ? sellingPoints.length <= 2
        ? selectedSellingPoints || (canUseFullSellingLine ? sellingPointLine : "")
        : selectedSellingPoints || fallbackSellingPointFacts
      : selectedSellingPoints || description || fallbackDescriptionFacts || sellingPointLine;

  return {
    strategy: allocation.strategy,
    categories,
    description,
    selling,
  };
}

function buildCreationProductLine({ productName = "", productDescription = "", sellingPoints = [] } = {}) {
  const namedProduct = truncateCreationSourceFact(productName, MAX_CREATION_PRODUCT_LINE_CHARS);
  if (namedProduct) {
    return namedProduct;
  }

  const descriptionFacts = splitCreationContentFacts(productDescription);
  const descriptionProduct = truncateCreationSourceFact(descriptionFacts[0] || productDescription, MAX_CREATION_PRODUCT_LINE_CHARS);
  if (descriptionProduct) {
    return descriptionProduct;
  }

  return truncateCreationSourceFact(sellingPoints[0], MAX_CREATION_PRODUCT_LINE_CHARS);
}

export function normalizeCreationDimensionUnitMode(value) {
  const normalized = cleanString(value);
  return (
    CREATION_DIMENSION_UNIT_MODE_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_DIMENSION_UNIT_MODE_OPTIONS.find((option) => option.value === DEFAULT_CREATION_DIMENSION_UNIT_MODE) ||
    CREATION_DIMENSION_UNIT_MODE_OPTIONS[0]
  );
}

export function normalizeCreationLogoPlacement(value) {
  const normalized = cleanString(value);
  return (
    CREATION_LOGO_PLACEMENT_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_LOGO_PLACEMENT_OPTIONS.find((option) => option.value === DEFAULT_CREATION_LOGO_PLACEMENT) ||
    CREATION_LOGO_PLACEMENT_OPTIONS[0]
  );
}

export function normalizeCreationLogoBackground(value) {
  const normalized = cleanString(value);
  return (
    CREATION_LOGO_BACKGROUND_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_LOGO_BACKGROUND_OPTIONS[0]
  );
}

export function normalizeCreationLogoOptions(value = {}) {
  let source = value;
  if (typeof value === "string") {
    try {
      source = JSON.parse(value);
    } catch (_error) {
      source = {};
    }
  }

  if (!source || typeof source !== "object") {
    source = {};
  }

  const filename = cleanString(source.filename || source.name || source.logoFilename);
  const placement = normalizeCreationLogoPlacement(source.placement || source.logoPlacement);
  const background = normalizeCreationLogoBackground(source.background || source.backgroundMode || source.logoBackground);
  const enabledValue = source.enabled ?? source.logoEnabled ?? Boolean(filename);
  const enabled =
    filename &&
    (enabledValue === true ||
      enabledValue === "true" ||
      enabledValue === "1" ||
      enabledValue === "on" ||
      enabledValue === 1);

  return {
    enabled: Boolean(enabled),
    filename: enabled ? filename : "",
    placement: placement.value,
    placementLabel: placement.label,
    promptPosition: placement.promptPosition,
    background: background.value,
    backgroundLabel: background.label,
    backgroundInstruction: background.promptInstruction,
  };
}

const DIMENSION_UNIT_LOOKUP = new Map([
  ["mm", { kind: "length", system: "metric", unit: "mm", toBase: (value) => value }],
  ["毫米", { kind: "length", system: "metric", unit: "mm", toBase: (value) => value }],
  ["cm", { kind: "length", system: "metric", unit: "cm", toBase: (value) => value * 10 }],
  ["厘米", { kind: "length", system: "metric", unit: "cm", toBase: (value) => value * 10 }],
  ["m", { kind: "length", system: "metric", unit: "m", toBase: (value) => value * 1000 }],
  ["米", { kind: "length", system: "metric", unit: "m", toBase: (value) => value * 1000 }],
  ["in", { kind: "length", system: "imperial", unit: "in", toBase: (value) => value * 25.4 }],
  ["inch", { kind: "length", system: "imperial", unit: "in", toBase: (value) => value * 25.4 }],
  ["inches", { kind: "length", system: "imperial", unit: "in", toBase: (value) => value * 25.4 }],
  ["英寸", { kind: "length", system: "imperial", unit: "in", toBase: (value) => value * 25.4 }],
  ["ft", { kind: "length", system: "imperial", unit: "ft", toBase: (value) => value * 304.8 }],
  ["foot", { kind: "length", system: "imperial", unit: "ft", toBase: (value) => value * 304.8 }],
  ["feet", { kind: "length", system: "imperial", unit: "ft", toBase: (value) => value * 304.8 }],
  ["英尺", { kind: "length", system: "imperial", unit: "ft", toBase: (value) => value * 304.8 }],
  ["yd", { kind: "length", system: "imperial", unit: "yd", toBase: (value) => value * 914.4 }],
  ["yard", { kind: "length", system: "imperial", unit: "yd", toBase: (value) => value * 914.4 }],
  ["yards", { kind: "length", system: "imperial", unit: "yd", toBase: (value) => value * 914.4 }],
  ["ml", { kind: "volume", system: "metric", unit: "ml", toBase: (value) => value }],
  ["毫升", { kind: "volume", system: "metric", unit: "ml", toBase: (value) => value }],
  ["l", { kind: "volume", system: "metric", unit: "L", toBase: (value) => value * 1000 }],
  ["liter", { kind: "volume", system: "metric", unit: "L", toBase: (value) => value * 1000 }],
  ["liters", { kind: "volume", system: "metric", unit: "L", toBase: (value) => value * 1000 }],
  ["litre", { kind: "volume", system: "metric", unit: "L", toBase: (value) => value * 1000 }],
  ["litres", { kind: "volume", system: "metric", unit: "L", toBase: (value) => value * 1000 }],
  ["升", { kind: "volume", system: "metric", unit: "L", toBase: (value) => value * 1000 }],
  ["fl oz", { kind: "volume", system: "imperial", unit: "fl oz", toBase: (value) => value * 29.5735295625 }],
  ["fluid ounce", { kind: "volume", system: "imperial", unit: "fl oz", toBase: (value) => value * 29.5735295625 }],
  ["fluid ounces", { kind: "volume", system: "imperial", unit: "fl oz", toBase: (value) => value * 29.5735295625 }],
  ["液量盎司", { kind: "volume", system: "imperial", unit: "fl oz", toBase: (value) => value * 29.5735295625 }],
  ["g", { kind: "weight", system: "metric", unit: "g", toBase: (value) => value }],
  ["克", { kind: "weight", system: "metric", unit: "g", toBase: (value) => value }],
  ["kg", { kind: "weight", system: "metric", unit: "kg", toBase: (value) => value * 1000 }],
  ["公斤", { kind: "weight", system: "metric", unit: "kg", toBase: (value) => value * 1000 }],
  ["千克", { kind: "weight", system: "metric", unit: "kg", toBase: (value) => value * 1000 }],
  ["lb", { kind: "weight", system: "imperial", unit: "lb", toBase: (value) => value * 453.59237 }],
  ["lbs", { kind: "weight", system: "imperial", unit: "lb", toBase: (value) => value * 453.59237 }],
  ["pound", { kind: "weight", system: "imperial", unit: "lb", toBase: (value) => value * 453.59237 }],
  ["pounds", { kind: "weight", system: "imperial", unit: "lb", toBase: (value) => value * 453.59237 }],
  ["磅", { kind: "weight", system: "imperial", unit: "lb", toBase: (value) => value * 453.59237 }],
  ["oz", { kind: "weight", system: "imperial", unit: "oz", toBase: (value) => value * 28.349523125 }],
  ["ounce", { kind: "weight", system: "imperial", unit: "oz", toBase: (value) => value * 28.349523125 }],
  ["ounces", { kind: "weight", system: "imperial", unit: "oz", toBase: (value) => value * 28.349523125 }],
  ["盎司", { kind: "weight", system: "imperial", unit: "oz", toBase: (value) => value * 28.349523125 }],
]);

const DIMENSION_ADJACENT_LABEL_RE_SOURCE = String.raw`(?:diameter|height|width|depth|thickness|length|weight|capacity|volume|\u76f4\u5f84|\u76f4\u5f91|\u9ad8(?:\u5ea6)?|\u5bbd(?:\u5ea6)?|\u5bec(?:\u5ea6)?|\u539a(?:\u5ea6)?|\u6df1(?:\u5ea6)?|\u957f(?:\u5ea6)?|\u9577(?:\u5ea6)?|\u91cd\u91cf|\u51c0\u91cd|\u6de8\u91cd|\u91cd|\u5bb9\u91cf|\u51c0\u542b\u91cf|\u5c3a\u5bf8|\u89c4\u683c)`;
const DIMENSION_MEASUREMENT_RE = new RegExp(
  String.raw`(^|[^\p{L}\p{N}_.]|${DIMENSION_ADJACENT_LABEL_RE_SOURCE})([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*)(fl\.?\s*oz|fluid\s*ounces?|inches?|inch|in\.?|ft\.?|feet|foot|yards?|yard|yd\.?|\u6beb\u7c73|\u5398\u7c73|\u82f1\u5bf8|\u82f1\u5c3a|\u6beb\u5347|\u6db2\u91cf\u76ce\u53f8|\u5343\u514b|\u516c\u65a4|\u514b|\u78c5|\u76ce\u53f8|\u5347|mm|cm|kg|g|ml|lb|lbs|oz|m|l)(?=$|[^\p{L}\p{N}_]|(?=${DIMENSION_ADJACENT_LABEL_RE_SOURCE}))`,
  "giu",
);
const DIMENSION_LABEL_CONTEXT_RE = /(?:diameter|dia\.?|height|width|depth|thickness|length|long|weight|capacity|volume|直径|直徑|高(?:度)?|宽(?:度)?|寬(?:度)?|厚(?:度)?|深(?:度)?|长(?:度)?|長(?:度)?|重量|净重|淨重|重|容量|净含量|淨含量|尺寸|规格)\s*[:：-]?\s*$/iu;
const DIMENSION_SPEC_INTENT_RE =
  /dimension(s)?\s*(chart|guide|card|table|sheet|info|information|specifications?|feel|reference|focus|value|values)|size\s*(chart|guide|card|table|sheet|feel|reference|focus|value|values)|spec(ification)?\s*(table|chart|card|sheet|info|information|feel|reference|focus|value|values)|measurement\s*(chart|guide|card|table)|尺寸\s*(图|表|卡|规格|信息|参数|感|参考|依据|值|数值|重点|焦点)|规格\s*(图|表|卡|信息|参数|感|参考|依据|值|数值|重点|焦点)|尺码\s*(图|表|卡|信息|指南)|实物握持尺度|规格信息|尺寸规格|规格感|尺寸感/iu;
const DIMENSION_SIGNAL_RE =
  /dimension|size|measurement|capacity|length|width|height|weight|hook|尺寸|规格|尺码|容量|长度|宽度|高度|重量|比例|尺度|钩/iu;
const DIMENSION_SPEC_VALUE_RE = /#\s*\d+|\d+\s*#\s*(?:hook|hooks|钩)?|\d+\s*(?:号|號)\s*钩|size\s*#?\s*\d+\s*hooks?/iu;
const USAGE_INSTRUCTION_SIGNAL_RE =
  /usage\s*(guide|manual|instructions?|steps?|diagram|method)|user\s*(guide|manual|instructions?)|operation\s*(guide|manual|instructions?|steps?|method|diagram)|instruction(s)?|manual|tutorial|step[-\s]?by[-\s]?step|how\s*to|setup\s*(guide|instructions?|steps?)|assembly\s*(guide|instructions?|steps?)|install(?:ation)?\s*(guide|instructions?|steps?)|charging\s*(guide|instructions?|steps?|method|connection|diagram)|connection\s*(guide|instructions?|steps?|method|diagram)|polarity|positive\s*(pole|terminal|electrode)|negative\s*(pole|terminal|electrode)|使用\s*(指南|说明|教程|步骤|方法|方式|指引)|操作\s*(指南|说明|教程|步骤|方法|流程)|安装\s*(指南|说明|教程|步骤|方法|流程)|装配\s*(指南|说明|教程|步骤|方法|流程)|充电\s*(指南|说明|教程|步骤|方式|方法|连接|接线)|连接\s*(指南|说明|教程|步骤|方式|方法|示意|接线)|接线|正负极|正极|负极|请按照|注意事项|说明书|教程图|步骤图/iu;
const DETAIL_REFERENCE_SIGNAL_RE =
  /detail|close.?up|callout|structure\s*(callout|breakdown|detail|annotation|notes?)|component\s*(callout|breakdown|detail|annotation)|material|texture|surface|fabric|finish|seams?|craft|细节|质感|纹理|表面|工艺|外观结构|结构表现|结构说明|结构标注|部件标注|结构拆解/iu;
const FEATURE_REFERENCE_SIGNAL_RE =
  /feature\s*(callout|breakdown|point|annotation|benefit|effect|demo|diagram)|functional\s*(benefit|effect|feature|proof|callout|diagram)|selling\s*point|benefit\s*(callout|diagram|proof)|功能(?:图|内容|卖点|效果|展示|说明|拆解|证据|亮点|对比|演示|结构(?:表现|说明|标注)?)|卖点(?:图|说明|拆解|展示|证据)|效果(?:图|说明|展示|证据|对比|演示)/iu;
const PRODUCT_SUBJECT_REFERENCE_RE =
  /product\s*(subject|photo|main|hero)|hero\s*product|sku\s*subject|sellable\s*(product|sku|subject)|商品主体|主体图|主图|白底主图|正面主体|可售|色款|配色|整体轮廓/iu;
const PACKAGE_REFERENCE_SIGNAL_RE = /package|packaging|box|bundle|included\s*(items?|contents?)?|contents?|accessor(?:y|ies)|in\s+the\s+box|what'?s\s+included|包装|包装清单|清单|套装|配件|盒|到手|收到|内含物/iu;
const PACKAGE_CONTENT_REFERENCE_RE = /included\s*(items?|contents?)?|contents?|accessor(?:y|ies)|in\s+the\s+box|comes?\s+with|what'?s\s+included|包装清单|清单包含|包装内容|到手内容|实际收到|用户实际收到|配件清单|套装内容|内含物|标配清单|附带配件|随附配件|(?:includes?|included|comes?\s+with|包含|内含|含有|附带|随附|标配)[^。.;；\n]{0,40}(?:usb|cables?|charging\s*cable|charger|manual|accessor(?:y|ies)|propeller|eva|float|充电线|数据线|线缆|螺旋桨|叶片|漂浮|浮漂|说明书|配件|收纳袋|备用)/iu;
const DIMENSION_MODEL_RE = /(?:\b(model|sku|item\s*no\.?)|(型号|型號))\s*[:：#]?\s*([A-Z0-9][A-Z0-9-]{2,})\b/giu;
const DIMENSION_HOOK_PATTERNS = [
  /((?:hook(?:\s*size)?|hooks?|fish\s*hook|钩号|鉤號|鱼钩|魚鉤|钩|鉤))\s*[:：]?\s*#?\s*(\d+)\s*#?/giu,
  /#\s*(\d+)\s*(?:hooks?|hook|钩|鉤)?/giu,
  /\b(\d+)\s*#\s*(?:hooks?|hook|钩|鉤)?/giu,
];
const DIMENSION_FACT_LABEL_ORDER = new Map([
  ["model", 0],
  ["length", 10],
  ["height", 11],
  ["width", 12],
  ["diameter", 13],
  ["depth", 14],
  ["weight", 20],
  ["capacity", 30],
  ["hook size", 40],
  ["sinking rate", 50],
]);
const CREATION_DIMENSION_SPEC_ALLOWED_LABELS = new Set(["length", "height", "width", "depth", "weight"]);

const DIMENSION_ENGLISH_LABELS = new Map([
  ["model", "Model"],
  ["length", "Length"],
  ["height", "Height"],
  ["width", "Width"],
  ["diameter", "Diameter"],
  ["depth", "Depth"],
  ["weight", "Weight"],
  ["capacity", "Capacity"],
  ["hook size", "Hook Size"],
  ["sinking rate", "Sinking Rate"],
]);

function normalizeDimensionUnitToken(value) {
  return cleanString(value).toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
}

function formatDimensionNumber(value) {
  if (!Number.isFinite(value)) {
    return "";
  }

  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded.toFixed(2).replace(/\.00$/u, "").replace(/(\.\d)0$/u, "$1");
}

function formatMetricDimensionValue(kind, baseValue) {
  if (kind === "length") {
    return `${formatDimensionNumber(baseValue / 10)} cm`;
  }
  if (kind === "volume") {
    return `${formatDimensionNumber(baseValue)} ml`;
  }
  if (kind === "weight") {
    return baseValue >= 1000
      ? `${formatDimensionNumber(baseValue / 1000)} kg`
      : `${formatDimensionNumber(baseValue)} g`;
  }
  return "";
}

function formatImperialDimensionValue(kind, baseValue) {
  if (kind === "length") {
    return `${formatDimensionNumber(baseValue / 25.4)} in`;
  }
  if (kind === "volume") {
    return `${formatDimensionNumber(baseValue / 29.5735295625)} fl oz`;
  }
  if (kind === "weight") {
    return baseValue >= 453.59237
      ? `${formatDimensionNumber(baseValue / 453.59237)} lb`
      : `${formatDimensionNumber(baseValue / 28.349523125)} oz`;
  }
  return "";
}

function formatDimensionMeasurementForTarget(value, spacing, rawUnit, unit, targetLanguageValue = "") {
  const original = `${value}${spacing}${rawUnit}`;
  if (!unit || !shouldUseEnglishDimensionLabels(targetLanguageValue)) {
    return original;
  }

  const normalizedRawUnit = normalizeDimensionUnitToken(rawUnit);
  const normalizedCanonicalUnit = normalizeDimensionUnitToken(unit.unit);
  if (normalizedRawUnit === normalizedCanonicalUnit) {
    return `${value}${spacing}${unit.unit}`;
  }

  return `${value} ${unit.unit}`;
}

function convertDimensionMeasurement(value, spacing, rawUnit, mode, targetLanguageValue = "") {
  const parsedValue = Number.parseFloat(value);
  const unit = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(rawUnit));
  const original = formatDimensionMeasurementForTarget(value, spacing, rawUnit, unit, targetLanguageValue);

  if (!unit || !Number.isFinite(parsedValue)) {
    return original;
  }

  const baseValue = unit.toBase(parsedValue);
  const metricValue = unit.system === "metric"
    ? original
    : formatMetricDimensionValue(unit.kind, baseValue);
  const imperialValue = unit.system === "imperial"
    ? original
    : formatImperialDimensionValue(unit.kind, baseValue);

  if (mode === "both") {
    return metricValue && imperialValue ? `${metricValue} (${imperialValue})` : original;
  }

  if (mode === "imperial") {
    return unit.system === "imperial" ? original : imperialValue || original;
  }

  return unit.system === "metric" ? original : metricValue || original;
}

function getDimensionMeasurementMatchStart(match) {
  return (match.index || 0) + match[1].length;
}

function getDimensionMeasurementMatchEnd(match) {
  return getDimensionMeasurementMatchStart(match) + match[2].length + match[3].length + match[4].length;
}

function getDimensionMeasurementLabelContext(text, match, { before = false } = {}) {
  const start = getDimensionMeasurementMatchStart(match);
  if (before) {
    return text.slice(Math.max(0, start - 32), start);
  }
  return text.slice(Math.max(0, (match.index || 0) - 32), (match.index || 0) + match[1].length);
}

function hasExplicitDimensionLabel(value) {
  return DIMENSION_LABEL_CONTEXT_RE.test(cleanString(value));
}

function areEquivalentDimensionMeasurements(previousMatch, currentMatch) {
  const previousUnit = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(previousMatch?.[4]));
  const currentUnit = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(currentMatch?.[4]));
  const previousValue = Number.parseFloat(previousMatch?.[2]);
  const currentValue = Number.parseFloat(currentMatch?.[2]);
  if (!previousUnit || !currentUnit || previousUnit.kind !== currentUnit.kind || !Number.isFinite(previousValue) || !Number.isFinite(currentValue)) {
    return false;
  }
  const previousBaseValue = previousUnit.toBase(previousValue);
  const currentBaseValue = currentUnit.toBase(currentValue);
  const tolerance = Math.max(0.6, Math.abs(previousBaseValue) * 0.01, Math.abs(currentBaseValue) * 0.01);
  return Math.abs(previousBaseValue - currentBaseValue) <= tolerance;
}

function isPairedDimensionMeasurement(text, previousMatch, currentMatch) {
  if (!previousMatch || !currentMatch) {
    return false;
  }
  const previousUnit = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(previousMatch[4]));
  const currentUnit = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(currentMatch[4]));
  if (!previousUnit || !currentUnit || previousUnit.kind !== currentUnit.kind) {
    return false;
  }

  const previousEnd = getDimensionMeasurementMatchEnd(previousMatch);
  const currentStart = getDimensionMeasurementMatchStart(currentMatch);
  const between = text.slice(previousEnd, currentStart);
  const hasExplicitCurrentLabel = hasExplicitDimensionLabel(getDimensionMeasurementLabelContext(text, currentMatch, { before: true }));
  if (hasExplicitCurrentLabel) {
    return false;
  }

  const isUnitCopy =
    previousUnit.system !== currentUnit.system && areEquivalentDimensionMeasurements(previousMatch, currentMatch);
  return isUnitCopy && (/^\s*\(/u.test(between) || /^\s*\/\s*/u.test(between));
}

function convertDimensionSpecLine(line, mode, targetLanguageValue = "") {
  const text = cleanString(line);
  if (!text) {
    return "";
  }

  DIMENSION_MEASUREMENT_RE.lastIndex = 0;
  const matches = [...text.matchAll(DIMENSION_MEASUREMENT_RE)];
  DIMENSION_MEASUREMENT_RE.lastIndex = 0;
  if (matches.length === 0) {
    return text;
  }

  let previousMatch = null;
  let cursor = 0;
  let output = "";
  for (const match of matches) {
    const matchStart = match.index || 0;
    const matchEnd = getDimensionMeasurementMatchEnd(match);
    if (isPairedDimensionMeasurement(text, previousMatch, match)) {
      // The separator belongs to the duplicate unit copy. Remove it through the
      // closing parenthesis (when present), while retaining the first field.
      let pairedEnd = matchEnd;
      const after = text.slice(pairedEnd);
      if (/^\s*\)/u.test(after)) {
        pairedEnd += after.match(/^\s*\)/u)[0].length;
      }
      cursor = pairedEnd;
      continue;
    }

    output += text.slice(cursor, matchStart);
    output += `${match[1]}${convertDimensionMeasurement(match[2], match[3], match[4], mode, targetLanguageValue)}`;
    cursor = matchEnd;
    previousMatch = match;
  }
  output += text.slice(cursor);
  return output;
}

function normalizeDimensionFactLabel(label) {
  const text = cleanString(label).toLowerCase();
  if (/^(?:直径|直徑|diameter)$/.test(text)) {
    return "diameter";
  }
  if (/^(?:高度|高|height)$/.test(text)) {
    return "height";
  }
  if (/^(?:宽度|寬度|宽|寬|width)$/.test(text)) {
    return "width";
  }
  if (/^(?:厚度|厚|depth)$/.test(text)) {
    return "depth";
  }
  if (/^(?:长度|長度|长|長|length)$/.test(text)) {
    return "length";
  }
  if (/^(?:重量|净重|淨重|重|weight)$/.test(text)) {
    return "weight";
  }
  if (/^(?:容量|净含量|淨含量|capacity)$/.test(text)) {
    return "capacity";
  }
  if (/^(?:钩号|鉤號|hook size)$/.test(text)) {
    return "hook size";
  }
  return text;
}

function shouldUseEnglishDimensionLabels(targetLanguageValue = "") {
  return cleanString(targetLanguageValue).toLowerCase().startsWith("en");
}

function formatDimensionFactLabelForTarget(label, targetLanguageValue = "") {
  const normalizedLabel = normalizeDimensionFactLabel(label);
  if (shouldUseEnglishDimensionLabels(targetLanguageValue)) {
    return DIMENSION_ENGLISH_LABELS.get(normalizedLabel) || label;
  }
  return label;
}

function inferDimensionMeasurementLabel(beforeMeasurement, unit) {
  const before = cleanString(beforeMeasurement).toLowerCase();
  const normalizedUnit = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(unit));

  if (/(?:直径|直徑)\s*[:：-]?$/.test(before)) {
    return "直径";
  }
  if (/(?:diameter|dia\.?)\s*[:：-]?$/.test(before)) {
    return "Diameter";
  }
  if (/(?:高(?:度)?)\s*[:：-]?$/.test(before)) {
    return "高度";
  }
  if (/(?:height)\s*[:：-]?$/.test(before)) {
    return "Height";
  }
  if (/(?:宽(?:度)?|寬(?:度)?)\s*[:：-]?$/.test(before)) {
    return "宽度";
  }
  if (/(?:width)\s*[:：-]?$/.test(before)) {
    return "Width";
  }
  if (/(?:厚(?:度)?)\s*[:：-]?$/.test(before)) {
    return "厚度";
  }
  if (/(?:depth)\s*[:：-]?$/.test(before)) {
    return "Depth";
  }
  if (/(?:长(?:度)?|長(?:度)?)\s*[:：-]?$/.test(before)) {
    return "长度";
  }
  if (/(?:length|long)\s*[:：-]?$/.test(before)) {
    return "Length";
  }
  if (/(?:净重|淨重|重量|重)\s*[:：-]?$/.test(before)) {
    return "重量";
  }
  if (/(?:weight)\s*[:：-]?$/.test(before)) {
    return "Weight";
  }
  if (/(?:容量|净含量|淨含量)\s*[:：-]?$/.test(before)) {
    return "容量";
  }
  if (/(?:capacity|volume)\s*[:：-]?$/.test(before)) {
    return "Capacity";
  }

  if (normalizedUnit?.kind === "weight") {
    return "Weight";
  }
  if (normalizedUnit?.kind === "volume") {
    return "Capacity";
  }
  return "Length";
}

function makeDimensionMeasurementFact({ label, value, spacing, unit, mode, targetLanguageValue }) {
  const parsedValue = Number.parseFloat(value);
  const unitInfo = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(unit));
  if (!unitInfo || !Number.isFinite(parsedValue)) {
    return null;
  }

  const baseValue = unitInfo.toBase(parsedValue);
  const normalizedLabel = cleanString(label);
  const displayLabel = formatDimensionFactLabelForTarget(normalizedLabel, targetLanguageValue);
  const displayValue = convertDimensionMeasurement(value, spacing, unit, mode, targetLanguageValue);
  return {
    type: "measurement",
    label: displayLabel,
    normalizedLabel: normalizeDimensionFactLabel(normalizedLabel),
    kind: unitInfo.kind,
    baseValue,
    text: `${displayLabel} ${displayValue}`,
  };
}

function isDimensionRateMeasurementContext(text, measurementStart, measurementEnd, unit) {
  const unitInfo = DIMENSION_UNIT_LOOKUP.get(normalizeDimensionUnitToken(unit));
  if (unitInfo?.kind !== "length") {
    return false;
  }

  const before = text.slice(Math.max(0, measurementStart - 48), measurementStart).toLowerCase();
  const after = text.slice(measurementEnd, measurementEnd + 28).toLowerCase();
  return (
    /(?:sinking|sink|dive|fall|rate|speed|velocity|\u4e0b\u6c89|\u6c89\u964d|\u6c89\u6c34|\u901f\u5ea6|\u901f\u7387)\s*[:\uFF1A]?\s*$/iu.test(
      before,
    ) ||
    /^\s*(?:\/\s*(?:s|sec(?:ond)?s?|min(?:ute)?s?|h|hr|hours?|\u79d2|\u5206\u949f|\u5c0f\u65f6)(?=$|[^\p{L}\p{N}_])|per\s+(?:s|sec(?:ond)?s?|min(?:ute)?s?|h|hr|hours?)(?=$|[^\p{L}\p{N}_]))/iu.test(
      after,
    )
  );
}

function extractDimensionMeasurementFacts(text, mode, targetLanguageValue = "") {
  DIMENSION_MEASUREMENT_RE.lastIndex = 0;
  const matches = [...text.matchAll(DIMENSION_MEASUREMENT_RE)];
  DIMENSION_MEASUREMENT_RE.lastIndex = 0;

  const facts = [];
  let previousAcceptedMatch = null;
  matches.forEach((match) => {
      const [, prefix, value, spacing, unit] = match;
      const measurementStart = getDimensionMeasurementMatchStart(match);
      const measurementEnd = getDimensionMeasurementMatchEnd(match);
      if (isDimensionRateMeasurementContext(text, measurementStart, measurementEnd, unit)) {
        return;
      }
      const before = text.slice(Math.max(0, measurementStart - 32), measurementStart);
      if (isPairedDimensionMeasurement(text, previousAcceptedMatch, match)) {
        return;
      }
      const fact = makeDimensionMeasurementFact({
        label: inferDimensionMeasurementLabel(before, unit),
        value,
        spacing,
        unit,
        mode,
        targetLanguageValue,
      });
      if (fact) {
        facts.push(fact);
        previousAcceptedMatch = match;
      }
    });
  return facts;
}

function extractDimensionModelFacts(text, targetLanguageValue = "") {
  return [...text.matchAll(DIMENSION_MODEL_RE)]
    .map((match) => {
      const sourceLabel = cleanString(match[2]) ? "型号" : "Model";
      const label = formatDimensionFactLabelForTarget(sourceLabel, targetLanguageValue);
      const model = cleanString(match[3]).toUpperCase();
      return { label, model };
    })
    .filter((entry) => entry.model)
    .map(({ label, model }) => ({
      type: "model",
      normalizedLabel: "model",
      value: model,
      text: `${label} ${model}`,
    }));
}

function extractDimensionHookFacts(text, targetLanguageValue = "") {
  return DIMENSION_HOOK_PATTERNS.flatMap((pattern) =>
    [...text.matchAll(pattern)]
      .map((match) => {
        const explicitLabel = cleanString(match[1]);
        const size = cleanString(match[2] || match[1]);
        const sourceLabel = /[钩鉤鱼魚]/u.test(explicitLabel) ? "钩号" : "Hook Size";
        const label = formatDimensionFactLabelForTarget(sourceLabel, targetLanguageValue);
        return { label, size };
      })
      .filter((entry) => entry.size)
      .map(({ label, size }) => ({
        type: "hook",
        normalizedLabel: "hook size",
        value: size,
        text: `${label} ${size}#`,
      })),
  );
}

function extractDimensionActionAttributeFacts(text, targetLanguageValue = "") {
  const raw = cleanString(text);
  const attributes = [];
  if (/(?:\u7f13\u6c89|\u6162\u6c89|slow[-\s]?sink(?:ing)?)/iu.test(raw)) {
    attributes.push(shouldUseEnglishDimensionLabels(targetLanguageValue) ? "slow sinking" : "\u7f13\u6c89");
  }
  if (/(?:\u5feb\u6c89|fast[-\s]?sink(?:ing)?)/iu.test(raw)) {
    attributes.push(shouldUseEnglishDimensionLabels(targetLanguageValue) ? "fast sinking" : "\u5feb\u6c89");
  }
  if (/(?:\u60ac\u6d6e|suspend(?:ing)?)/iu.test(raw)) {
    attributes.push(shouldUseEnglishDimensionLabels(targetLanguageValue) ? "suspending" : "\u60ac\u6d6e");
  }
  if (/(?:\u6d6e\u6c34|float(?:ing)?)/iu.test(raw)) {
    attributes.push(shouldUseEnglishDimensionLabels(targetLanguageValue) ? "floating" : "\u6d6e\u6c34");
  }

  const label = shouldUseEnglishDimensionLabels(targetLanguageValue) ? "Sinking Rate" : "\u5c5e\u6027";
  return [...new Set(attributes)].map((value) => ({
    type: "attribute",
    normalizedLabel: "sinking rate",
    value,
    text: `${label} ${value}`,
  }));
}

function dimensionFactsEquivalent(left, right) {
  if (left.type !== right.type) {
    return false;
  }
  if (left.type === "measurement") {
    if (left.normalizedLabel !== right.normalizedLabel || left.kind !== right.kind) {
      return false;
    }
    const tolerance = Math.max(0.6, Math.abs(left.baseValue) * 0.01);
    return Math.abs(left.baseValue - right.baseValue) <= tolerance;
  }
  return cleanString(left.value || left.text).toLowerCase() === cleanString(right.value || right.text).toLowerCase();
}

function dimensionFactOrder(fact) {
  return DIMENSION_FACT_LABEL_ORDER.get(fact.normalizedLabel) ?? 99;
}

function collectUniqueDimensionFacts(targetFacts, sourceFacts) {
  for (const fact of sourceFacts) {
    if (!targetFacts.some((existing) => dimensionFactsEquivalent(existing, fact))) {
      targetFacts.push(fact);
    }
  }
  return targetFacts;
}

function isAllowedCreationDimensionFact(fact = {}) {
  return fact.type === "measurement" && CREATION_DIMENSION_SPEC_ALLOWED_LABELS.has(fact.normalizedLabel);
}

function formatDimensionFactsAsLines(facts = []) {
  return facts
    .filter(isAllowedCreationDimensionFact)
    .sort((left, right) => dimensionFactOrder(left) - dimensionFactOrder(right))
    .map((fact) => fact.text);
}

function parseCreationDimensionGroupInput(value) {
  if (typeof value === "string") {
    try {
      return parseCreationDimensionGroupInput(JSON.parse(value));
    } catch (_error) {
      return value ? [value] : [];
    }
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (!value || typeof value !== "object") {
    return [];
  }

  const descriptorKeys = new Set([
    "id",
    "key",
    "groupId",
    "group_id",
    "label",
    "name",
    "title",
    "variant",
    "variantLabel",
    "variant_label",
    "color",
    "colorName",
    "color_name",
    "size",
    "sizeLabel",
    "size_label",
    "referenceIndexes",
    "reference_indexes",
    "reference_indices",
    "indexes",
    "indices",
    "referenceIndex",
    "reference_index",
    "filenames",
    "filename",
    "referenceFilenames",
    "reference_filenames",
    "specs",
    "specifications",
    "dimensions",
    "dimensionSpecs",
    "dimension_specs",
    "sizeSpecs",
    "size_specs",
    "lines",
    "values",
    "facts",
    "note",
    "description",
  ]);
  if (Object.keys(value).some((key) => descriptorKeys.has(key))) {
    return [value];
  }

  return Object.entries(value).map(([label, specs]) => {
    if (specs && typeof specs === "object" && !Array.isArray(specs) && Object.keys(specs).some((key) => descriptorKeys.has(key))) {
      const hasOwnLabel = [
        specs.label,
        specs.name,
        specs.title,
        specs.variant,
        specs.variantLabel,
        specs.variant_label,
        specs.color,
        specs.colorName,
        specs.color_name,
        specs.size,
        specs.sizeLabel,
        specs.size_label,
      ].some((entry) => cleanString(entry));
      return {
        ...specs,
        ...(!hasOwnLabel ? { label } : {}),
      };
    }
    return { label, specs };
  });
}

function normalizeCreationDimensionGroupSpecLines(value) {
  if (value === undefined || value === null || value === "") {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const text = cleanString(entry.text || entry.raw || entry.original);
        if (text) {
          return [text];
        }
        const label = cleanString(entry.label || entry.name || entry.key);
        const itemValue = cleanString(entry.value || entry.spec || entry.measurement);
        if (label && itemValue) {
          return [`${label}: ${itemValue}`];
        }
      }
      return normalizeCreationDimensionGroupSpecLines(entry);
    });
  }
  if (typeof value === "object") {
    const text = cleanString(value.text || value.raw || value.original);
    if (text) {
      return [text];
    }
    const label = cleanString(value.label || value.name || value.key);
    const itemValue = cleanString(value.value || value.spec || value.measurement);
    if (label && itemValue) {
      return [`${label}: ${itemValue}`];
    }
    return Object.entries(value).flatMap(([label, spec]) => {
      const normalizedSpec = cleanString(spec);
      return normalizedSpec ? [`${label}: ${normalizedSpec}`] : [];
    });
  }
  return normalizeDimensionSpecs(value);
}

function normalizeCreationDimensionGroup(value = {}, index = 0) {
  const source = value && typeof value === "object" ? value : { specs: value };
  const variant = cleanString(source.variant || source.variantLabel || source.variant_label);
  const color = cleanString(source.color || source.colorName || source.color_name);
  const size = cleanString(source.size || source.sizeLabel || source.size_label);
  const referenceIndexes = normalizeNumberArray(
    source.referenceIndexes ||
      source.reference_indexes ||
      source.reference_indices ||
      source.indexes ||
      source.indices ||
      source.referenceIndex ||
      source.reference_index,
  );
  const filenames = uniqueCleanStrings([
    ...(Array.isArray(source.filenames) ? source.filenames : [source.filenames]),
    ...(Array.isArray(source.referenceFilenames) ? source.referenceFilenames : [source.referenceFilenames]),
    ...(Array.isArray(source.reference_filenames) ? source.reference_filenames : [source.reference_filenames]),
    source.filename,
  ]);
  const explicitLabel = cleanString(source.label || source.name || source.title);
  const variantLabel = explicitLabel || uniqueCleanStrings([
    source.variantLabel,
    source.variant_label,
    source.variant,
    source.colorName,
    source.color_name,
    source.color,
    source.sizeLabel,
    source.size_label,
    source.size,
  ]).join(" / ");
  const explicitId = cleanString(source.id || source.key || source.groupId || source.group_id);
  const specs = normalizeCreationDimensionGroupSpecLines(
    source.specs ??
      source.specifications ??
      source.dimensions ??
      source.dimensionSpecs ??
      source.dimension_specs ??
      source.sizeSpecs ??
      source.size_specs ??
      source.lines ??
      source.values ??
      source.facts,
  );
  const note = cleanString(source.note || source.description);
  if (!explicitId && !variantLabel && specs.length === 0 && referenceIndexes.length === 0 && filenames.length === 0 && !note) {
    return null;
  }
  const id = explicitId || variantLabel || `dimension-group-${index + 1}`;
  return {
    id,
    label: variantLabel,
    referenceIndexes,
    filenames,
    specs,
    note,
    ...(variant ? { variant } : {}),
    ...(color ? { color } : {}),
    ...(size ? { size } : {}),
  };
}

export function normalizeCreationDimensionGroups(value) {
  return parseCreationDimensionGroupInput(value)
    .map((entry, index) => normalizeCreationDimensionGroup(entry, index))
    .filter(Boolean);
}

const CREATION_KEY_SPEC_LABEL_PRIORITY = ["length", "height", "width", "weight", "depth"];

function getCreationDimensionLineLabel(line = "") {
  const text = cleanString(line);
  const firstNumberIndex = text.search(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/u);
  const labelText = firstNumberIndex >= 0 ? text.slice(0, firstNumberIndex).trim() : text;
  return normalizeDimensionFactLabel(labelText);
}

function selectCreationKeySpecLines(lines = [], maxCount = 4) {
  const firstByLabel = new Map();
  for (const line of Array.isArray(lines) ? lines : []) {
    const normalizedLine = cleanString(line);
    if (!normalizedLine) {
      continue;
    }
    const label = getCreationDimensionLineLabel(normalizedLine);
    if (!firstByLabel.has(label)) {
      firstByLabel.set(label, normalizedLine);
    }
  }

  const selected = CREATION_KEY_SPEC_LABEL_PRIORITY
    .map((label) => firstByLabel.get(label))
    .filter(Boolean);
  const remaining = [...firstByLabel.entries()]
    .filter(([label]) => !CREATION_KEY_SPEC_LABEL_PRIORITY.includes(label))
    .map(([, line]) => line);
  return [...selected, ...remaining].slice(0, Math.max(0, maxCount));
}

function buildDimensionSpecLinesFromText(value, mode, targetLanguageValue = "") {
  const facts = [];
  normalizeDimensionSpecs(value).forEach((line) => {
    collectUniqueDimensionFacts(
      facts,
      extractDimensionMeasurementFacts(line, mode, targetLanguageValue).filter(isAllowedCreationDimensionFact),
    );
  });
  return formatDimensionFactsAsLines(facts);
}

function getDecimalWeightMeasurements(value = "") {
  const matches = [...cleanString(value).matchAll(/([+-]?(?:\d+\.\d+|\.\d+))(\s*)(kg|g|lb|lbs|oz)\b/giu)];
  return matches.map((match) => ({
    value: match[1],
    spacing: match[2] || "",
    unit: match[3],
    text: `${match[1]}${match[2] || ""}${match[3]}`,
  }));
}

function buildCreationExactNumericValueLock(dimensionSpecSummary = "") {
  const decimalWeights = getDecimalWeightMeasurements(dimensionSpecSummary);
  const lines = ["Copy every digit, decimal point, leading zero, space, parenthesis, and unit exactly."];
  if (decimalWeights.length === 0) {
    return lines.join(" ");
  }

  lines.push(`That includes ${decimalWeights.map((entry) => entry.text).join(", ")} character for character.`);

  return lines.join(" ");
}

function extractReferenceDimensionFacts(note, mode, targetLanguageValue = "") {
  return [
    ...extractDimensionModelFacts(note, targetLanguageValue),
    ...extractDimensionMeasurementFacts(note, mode, targetLanguageValue),
    ...extractDimensionHookFacts(note, targetLanguageValue),
    ...extractDimensionActionAttributeFacts(note, targetLanguageValue),
  ];
}

export function formatCreationDimensionSpecsForMode(value, mode, targetLanguageValue = "") {
  const dimensionUnitMode = normalizeCreationDimensionUnitMode(mode);
  return normalizeDimensionSpecs(value)
    .map((line) => convertDimensionSpecLine(line, dimensionUnitMode.value, targetLanguageValue))
    .filter(Boolean)
    .join("\n");
}

function hasDimensionMeasurement(value) {
  const text = cleanString(value);
  if (!text) {
    return false;
  }

  DIMENSION_MEASUREMENT_RE.lastIndex = 0;
  const matched = DIMENSION_MEASUREMENT_RE.test(text);
  DIMENSION_MEASUREMENT_RE.lastIndex = 0;
  return matched;
}

function hasDimensionSpecificationValue(value) {
  const text = cleanString(value);
  return Boolean(text) && (hasDimensionMeasurement(text) || DIMENSION_SPEC_VALUE_RE.test(text));
}

function hasDimensionSpecIntent(value) {
  return DIMENSION_SPEC_INTENT_RE.test(cleanString(value).toLowerCase());
}

function hasDimensionReferenceSignal(value) {
  const text = cleanString(value).toLowerCase();
  if (!text) {
    return false;
  }

  return hasDimensionSpecIntent(text) || (hasDimensionSpecificationValue(text) && DIMENSION_SIGNAL_RE.test(text));
}

function hasUsageInstructionSignal(value) {
  return USAGE_INSTRUCTION_SIGNAL_RE.test(cleanString(value).toLowerCase());
}

function hasDetailReferenceSignal(value) {
  return DETAIL_REFERENCE_SIGNAL_RE.test(cleanString(value).toLowerCase());
}

function hasFeatureReferenceSignal(value) {
  return FEATURE_REFERENCE_SIGNAL_RE.test(cleanString(value).toLowerCase());
}

function hasProductSubjectReferenceSignal(value) {
  return PRODUCT_SUBJECT_REFERENCE_RE.test(cleanString(value).toLowerCase());
}

function hasPackageReferenceSignal(value) {
  return PACKAGE_REFERENCE_SIGNAL_RE.test(cleanString(value).toLowerCase());
}

function hasPackageContentReferenceSignal(value) {
  return PACKAGE_CONTENT_REFERENCE_RE.test(cleanString(value).toLowerCase());
}

function buildReferenceDimensionSpecGroups(referenceImageRoles = [], mode, targetLanguageValue = "") {
  const entries = Array.isArray(referenceImageRoles) ? referenceImageRoles : [];
  const eligibleEntries = entries.filter((entry) => {
    const note = cleanString(entry?.note);
    const hasStructuredGroups = normalizeCreationDimensionGroups(entry?.dimensionGroups ?? entry?.dimension_groups).length > 0;
    if (!hasStructuredGroups && !hasDimensionSpecificationValue(note)) {
      return false;
    }
    return cleanString(entry?.role) === "dimensions" || hasDimensionReferenceSignal(note) || hasStructuredGroups;
  });
  const dimensionEntries = eligibleEntries.filter((entry) => cleanString(entry?.role) === "dimensions");
  const sourceEntries = dimensionEntries.length > 0 ? dimensionEntries : eligibleEntries;
  const groups = [];

  sourceEntries.forEach((entry, entryIndex) => {
    const entryIndexValue = getCreationReferenceEntryIndex(entry, entryIndex);
    const entryFilename = cleanString(entry?.filename);
    const structuredGroups = normalizeCreationDimensionGroups(entry?.dimensionGroups ?? entry?.dimension_groups);
    const sourceGroups = structuredGroups.length > 0
      ? structuredGroups
      : [{ id: `reference-${entryIndexValue}`, label: "", referenceIndexes: [], filenames: [], specs: [], note: cleanString(entry?.note) }];

    sourceGroups.forEach((group, groupIndex) => {
      const rawLines = group.specs.length > 0 ? group.specs : [group.note || cleanString(entry?.note)];
      const facts = [];
      rawLines.forEach((line) => {
        collectUniqueDimensionFacts(
          facts,
          extractReferenceDimensionFacts(line, mode, targetLanguageValue).filter(isAllowedCreationDimensionFact),
        );
      });
      if (facts.length === 0) {
        return;
      }
      const explicitGroupIndexes = normalizeNumberArray(group.referenceIndexes);
      const explicitGroupFilenames = uniqueCleanStrings(group.filenames);
      const hasExplicitGroupBinding = explicitGroupIndexes.length > 0 || explicitGroupFilenames.length > 0;
      const canUseLegacyEntryBinding = structuredGroups.length <= 1;
      const referenceIndexes = hasExplicitGroupBinding
        ? explicitGroupIndexes
        : canUseLegacyEntryBinding
          ? [entryIndexValue]
          : [];
      const filenames = hasExplicitGroupBinding
        ? explicitGroupFilenames
        : canUseLegacyEntryBinding
          ? [entryFilename]
          : [];
      const label = cleanString(group.label) || (
        structuredGroups.length > 1
          ? explicitGroupFilenames[0] || entryFilename || `尺寸组 ${groupIndex + 1}`
          : ""
      );
      groups.push({
        id: cleanString(group.id || `${entryIndexValue}-${groupIndex + 1}`),
        label,
        referenceIndexes,
        filenames,
        ...(group.variant ? { variant: group.variant } : {}),
        ...(group.color ? { color: group.color } : {}),
        ...(group.size ? { size: group.size } : {}),
        hasStructuredSource: structuredGroups.length > 0,
        hasExplicitSkuBinding: hasExplicitGroupBinding,
        facts,
        lines: formatDimensionFactsAsLines(facts),
        note: cleanString(group.note),
      });
    });
  });

  return groups;
}

function formatCreationDimensionSpecGroups(groups = [], { keyOnly = false } = {}) {
  return (Array.isArray(groups) ? groups : [])
    .map((group, index) => {
      const lines = keyOnly ? selectCreationKeySpecLines(group.lines || []) : group.lines || [];
      if (lines.length === 0) {
        return "";
      }
      const label = cleanString(group.label) || `Dimension group ${index + 1}`;
      return `${label}: ${lines.map(trimTerminalSentencePunctuation).join(" / ")}`;
    })
    .filter(Boolean)
    .join("; ");
}

function buildReferenceDimensionSpecLines(referenceImageRoles = [], mode, targetLanguageValue = "") {
  const groups = buildReferenceDimensionSpecGroups(referenceImageRoles, mode, targetLanguageValue);
  const facts = [];
  groups.forEach((group) => collectUniqueDimensionFacts(facts, group.facts));
  return formatDimensionFactsAsLines(facts);
}

function buildCreationDimensionPromptInstruction({
  dimensionSpecSummary = "",
  dimensionSpecGroups = [],
  dimensionUnitMode,
  operatingSpecSummary = "",
  source = "",
  role = "",
} = {}) {
  const hasDimensionGroups = Array.isArray(dimensionSpecGroups) && dimensionSpecGroups.length > 1;
  const groupedSummary = hasDimensionGroups
    ? formatCreationDimensionSpecGroups(dimensionSpecGroups, { keyOnly: cleanString(role) === "spec-table" })
    : "";
  const effectiveDimensionSpecSummary = groupedSummary || dimensionSpecSummary;
  const groupLock = hasDimensionGroups
    ? "Show every bound variant or size group as its own clearly separated product/card or row. Keep each value with its matching color, size, or product unit; preserve the supplied group boundaries and use only values with reliable group evidence."
    : "";
  if (cleanString(role) === "spec-table") {
    if (!effectiveDimensionSpecSummary) {
        return `${dimensionUnitMode.promptInstruction} Keep the product dominant; show visible structure, scale, capacity, or fit cues, with numeric labels sourced from supplied specifications.`;
    }

    const dualUnitLock =
      dimensionUnitMode.value === "both"
        ? "Each label carries the metric and imperial pair together, as in Length 10 cm (3.94 in)."
        : "";
    return [
      `Visible key ${operatingSpecSummary ? "dimensions" : "specifications, the complete set for this image"}: ${effectiveDimensionSpecSummary}.`,
      dimensionUnitMode.promptInstruction,
      dualUnitLock,
      buildCreationExactNumericValueLock(effectiveDimensionSpecSummary),
      groupLock,
      "Other supplied measurements remain background evidence.",
      operatingSpecSummary ? `Use these supplied operating specifications. Keep each value with its stated unit and condition: ${operatingSpecSummary}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  if (effectiveDimensionSpecSummary) {
    const heading =
      source === "reference"
        ? "Dimension specifications recognized from reference notes"
        : "Dimension specifications for this size chart";
    const mandatory =
      "Render every listed value as its own legible label here; other images carry broad size comparison. These listed values are the only specification labels on this canvas; other wording printed on the references stays off it.";
    const dualUnitLock =
      dimensionUnitMode.value === "both"
        ? "Each callout carries the metric and imperial pair together, as in Length 10 cm (3.94 in)."
        : "";

    return `${heading}: ${effectiveDimensionSpecSummary}. ${dimensionUnitMode.promptInstruction} ${dualUnitLock} ${buildCreationExactNumericValueLock(effectiveDimensionSpecSummary)} ${groupLock} ${mandatory}`;
  }

  return `${dimensionUnitMode.promptInstruction} Apply that unit mode to length, height, width, depth, and weight values from supplied references or product input. Use scale or fit cues when exact measurement evidence is absent.`;
}

function buildCreationNonDimensionSpecBoundaryInstruction(hasReservedDimensionSpecs) {
  return hasReservedDimensionSpecs
    ? "Exact size and weight values belong to the dimension image; show scale through proportion."
    : "";
}

export function normalizeCreationTargetLanguage(value) {
  const normalized = cleanString(value);
  return (
    CREATION_TARGET_LANGUAGE_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_TARGET_LANGUAGE_OPTIONS.find((option) => option.value === DEFAULT_CREATION_TARGET_LANGUAGE) ||
    CREATION_TARGET_LANGUAGE_OPTIONS[0]
  );
}

export function normalizeCreationImageCount(value) {
  const normalized = Number.parseInt(String(value ?? "").trim(), 10);
  return CREATION_IMAGE_COUNT_OPTIONS.includes(normalized) ? normalized : DEFAULT_CREATION_IMAGE_COUNT;
}

export function normalizeCreationSelectedRoles(value) {
  let entries = value;
  if (typeof value === "string") {
    try {
      entries = JSON.parse(value);
    } catch (_error) {
      entries = value.split(/[\n,，；;]+/);
    }
  }

  if (!Array.isArray(entries)) {
    return [];
  }

  const seen = new Set();
  return entries
    .map((entry) => cleanString(typeof entry === "string" ? entry : entry?.role || entry?.value))
    .map((roleValue) => CREATION_ITEM_ROLES.find((role) => role.role === roleValue))
    .filter(Boolean)
    .filter((role) => {
      if (seen.has(role.role)) {
        return false;
      }

      seen.add(role.role);
      return true;
    });
}

export function normalizeCreationScenario(value) {
  const normalized = cleanString(value);
  return CREATION_SCENARIO_OPTIONS.find((option) => option.value === normalized) || CREATION_SCENARIO_OPTIONS[0];
}

export function normalizeCreationPlatform(value) {
  const normalized = cleanString(value);
  return (
    CREATION_PLATFORM_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_PLATFORM_OPTIONS.find((option) => option.value === DEFAULT_CREATION_PLATFORM) ||
    CREATION_PLATFORM_OPTIONS[0]
  );
}

export function normalizeCreationVisualLanguage(value) {
  const normalized = cleanString(value);
  return (
    CREATION_VISUAL_LANGUAGE_OPTIONS.find((option) => option.value === normalized) ||
    CREATION_VISUAL_LANGUAGE_OPTIONS.find((option) => option.value === DEFAULT_CREATION_VISUAL_LANGUAGE) ||
    CREATION_VISUAL_LANGUAGE_OPTIONS[0]
  );
}

export function normalizeCreationIndustryTemplate(value) {
  return normalizeCreationIndustryTemplateOption(value);
}

export function getCreationScenarioRolePreset(value) {
  const normalized = cleanString(value);
  return normalizeCreationSelectedRoles(CREATION_SCENARIO_ROLE_PRESETS[normalized] || CREATION_SCENARIO_ROLE_PRESETS.standard);
}

export function getCreationIndustryRolePreset(value) {
  return normalizeCreationSelectedRoles(getCreationIndustryTemplateRolePreset(value));
}

export function getCreationScenarioRoleInstruction(scenarioValue, roleValue) {
  const scenario = normalizeCreationScenario(scenarioValue);
  const role = cleanString(roleValue);
  const scenarioInstructions = CREATION_SCENARIO_ROLE_INSTRUCTIONS[scenario.value] || CREATION_SCENARIO_ROLE_INSTRUCTIONS.standard;
  if (scenarioInstructions[role]) {
    return scenarioInstructions[role];
  }
  if (isCreationDimensionImageRole(role)) {
    return "Role focus: keep this hard information image factual, verification-led, and easy to compare; prioritize exact dimensions, capacity, fit, compatibility, or parameter values over generic scenario or persuasion copy.";
  }
  return scenarioInstructions.default || CREATION_SCENARIO_ROLE_INSTRUCTIONS.standard.default;
}

const CREATION_LURE_SIGNAL_RE =
  /\blure|\bbait\b|crankbait|swimbait|jerkbait|spinnerbait|treble|鱼钩|鱼饵|饼饵|路亚|假饵|饶料/i;

function hasCreationLureContext(productContext = "") {
  return CREATION_LURE_SIGNAL_RE.test(cleanString(productContext));
}

function getCreationRoleDirective(roleValue, productContext = "") {
  const definition = getCreationItemRoleDefinition(roleValue);
  if (!definition) {
    return "";
  }
  return [
    `Create ${cleanString(definition.brief)}. ${cleanString(definition.directive)}`,
    hasCreationLureContext(productContext) ? cleanString(definition.lureDirective) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function buildCreationScenarioPromptInstruction(scenario, roleValue) {
  const normalized = normalizeCreationScenario(scenario?.value || scenario);
  if (isCreationDimensionImageRole(roleValue) && normalized.value === "standard") {
    return "Keep this information image focused on factual verification and readable comparison of accurate values.";
  }
  const roleFocus = buildCreationScenarioRoleFocus(scenario, roleValue);
  if (!roleFocus && normalized.value === "standard") {
    return "";
  }
  return roleFocus
    ? roleFocus.replace(/^Role focus:\s*/iu, "")
    : normalized.promptInstruction;
}

function buildCreationScenarioRoleFocus(scenario, roleValue) {
  const roleFocus = getCreationScenarioRoleInstruction(scenario?.value || scenario, roleValue);
  const scenarioDefault = (CREATION_SCENARIO_ROLE_INSTRUCTIONS[normalizeCreationScenario(scenario?.value || scenario).value] || {}).default;
  return roleFocus === scenarioDefault ? "" : roleFocus;
}

function buildCreationPlatformPromptInstruction(platform, industryTemplate, roleValue, { includeStrategy = true } = {}) {
  const normalizedPlatform = normalizeCreationPlatform(platform?.value || platform);
  const category = cleanString(industryTemplate?.value);

  return [
    normalizedPlatform.value !== "universal" ? `Platform fit: ${normalizedPlatform.value}.` : "",
    category && category !== "general" && !/^category:/iu.test(category) ? `Product category: ${category}.` : "",
    includeStrategy && normalizedPlatform.value !== "universal" ? "Use its marketplace gallery conventions." : "",
    cleanString(roleValue) === "hero" ? "Keep it legible at thumbnail size." : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function getCreationPlatformPolicyRoleDirective() {
  return "Present the exact supplied product in one clean product-first composition that follows the platform's required framing, scene, visible-text, and branding policy.";
}

function getCreationPlatformPolicyRoleDirectiveForRole(roleValue) {
  if (cleanString(roleValue) === "multi-angle") {
    return `${CREATION_SUPPORTED_VIEWS_INSTRUCTION} Follow the platform's background and existing-markings-only policy.`;
  }
  return getCreationPlatformPolicyRoleDirective();
}

function compactCreationPositiveInstruction(value) {
  return cleanString(value)
    .replace(/\bdo not compare [^.]+/giu, "keep one unified product-led rendering around the same dominant product")
    .replace(/\bwithout impossible body shapes\b/giu, "with natural body proportions")
    .replace(/\bwithout inventing numbers\b/giu, "using supplied numbers")
    .replace(/\bwithout fake UI or unsupplied logos\b/giu, "with supplied UI and product markings")
    .replace(/\bwithout fake approval marks\b/giu, "with the markings supplied on the product")
    .replace(/\bwithout medical claims\b/giu, "with evidence-based product information")
    .replace(/\bwithout treatment promises\b/giu, "with evidence-based product information")
    .replace(/\bwithout fabricating certificates\b/giu, "with supplied product information")
    .replace(/\bwithout unsupported health claims\b/giu, "with evidence-based product information")
    .replace(/\bwithout unsafe demonstrations\b/giu, "with a supported in-use demonstration")
    .replace(/\bwithout unsafe usage\b/giu, "with a supported in-use context")
    .replace(/\bwithout clutter\b/giu, "with a clean composition")
    .replace(/\band avoid fake UI or unsupplied logos\b/giu, "with supplied UI and product markings")
    .replace(/\band avoid unsafe health claims\b/giu, "with evidence-based product information")
    .replace(/\band avoid diagnosis, cure, or unsupported medical claims\b/giu, "with evidence-based product information")
    .replace(/\s+and avoid [^.]+/giu, "")
    .replace(/\s+avoid [^.]+/giu, "")
    .replace(/\s+without [^.]+/giu, "")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:])/gu, "$1")
    .trim();
}

function getCreationIndustryTemplateRoleInstruction(industryTemplate, roleValue) {
  const role = cleanString(roleValue);
  const roleInstructions = industryTemplate?.rolePromptInstructions || {};
  const isCategoryCodeTemplate = /^category:/iu.test(cleanString(industryTemplate?.value));
  const templateInstruction = cleanString(industryTemplate?.value) === "general" || isCategoryCodeTemplate
    ? ""
    : compactCreationPositiveInstruction(industryTemplate?.promptInstruction)
      .replace(/^[^.]*industry template:\s*/iu, "");
  const roleInstruction = compactCreationPositiveInstruction(roleInstructions[role] || roleInstructions.default || "");
  // 类目编码模板的角色说明里，首段最具体；其后的 "Role category focus:" 段落是同义重复。
  const [leadFocus = "", firstLabeledFocus = ""] = roleInstruction.split(/\s*Role category focus:\s*/iu);
  return [
    templateInstruction,
    isCategoryCodeTemplate
      ? cleanString(cleanString(leadFocus) || firstLabeledFocus).replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
      : roleInstruction,
  ]
    .filter(Boolean)
    .join(" ");
}

function buildCreationVisualLanguageGuidance(visualLanguage, role = "") {
  const option = normalizeCreationVisualLanguage(visualLanguage?.value || visualLanguage);
  if (role === "effect-comparison") return `${option.promptInstruction} Apply this palette and mood to a functional CG composition with sculpted product volume and actual material response; the rendering task takes precedence over photographic or information-layout styling. Supported functional effects determine their own local light and color, including warm emissive heat effects when confirmed; the base palette must not suppress them.`;
  if (role === "atmosphere") return `${option.promptInstruction} Adapt this visual language to a text-free commercial CG composition with three-dimensional volume and actual material response. Supported functional effects determine their own local light and color, including warm emissive heat effects when confirmed; the base palette must not suppress them.`;
  return option.promptInstruction;
}

function buildCreationSkuBackgroundInstruction(visualLanguage) {
  const option = normalizeCreationVisualLanguage(visualLanguage?.value || visualLanguage);
  if (option.value === DEFAULT_CREATION_VISUAL_LANGUAGE) {
    return "Replace the uploaded plain photo background with a clean classic-commercial ecommerce background using polished neutral lighting and controlled shadow, matching the rest of the SKU series.";
  }

  return "Replace the uploaded plain photo background with a new ecommerce setting following the selected visual language, changing only the scene, surface, light, and layout mood.";
}

function buildCreationSkuQualityLine(visualLanguage) {
  const option = normalizeCreationVisualLanguage(visualLanguage?.value || visualLanguage);
  if (option.value === DEFAULT_CREATION_VISUAL_LANGUAGE) {
    return "Ecommerce SKU quality: clear centered subject, clean background separation, realistic product details.";
  }

  return "Ecommerce SKU quality: clear subject recognition and realistic product details within the selected visual language.";
}

function buildCreationSkuSeriesConsistencyInstruction(skuSubjects = []) {
  const subjects = Array.isArray(skuSubjects) ? skuSubjects : [];
  if (subjects.length <= 1) {
    return "";
  }

  const subjectList = subjects
    .map((subject, index) => cleanString(subject.title || subject.id || subject.filenames?.[0] || `SKU ${index + 1}`))
    .filter(Boolean)
    .join("; ");

  return [
    "SKU series consistency: retries included, shares one locked blueprint for camera height, scale, margins, background, lighting, and typography; only the subject and colorway vary.",
    subjectList ? `Series subjects: ${subjectList}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function buildCreationSkuFidelityInstruction(skuSubject = {}) {
  const subjectName = cleanString(skuSubject.filenames?.[0] || skuSubject.title || skuSubject.id);
  if (!subjectName) {
    return "";
  }

  return `PRODUCT FIDELITY: ${subjectName} is this SKU's primary product reference. Match its exact shape, proportions, colors, materials, markings, identifiers, hardware, and visible structure; use its own references.`;
}

function buildCreationSkuSourceTextBoundaryInstruction() {
  return "Visible text consists of this SKU template's required product code or color label plus supplied package or dimension facts in the selected language; source-card badges, stickers, price tags, captions, and watermarks are omitted, and source-card layout stays out. Keep original-language text only when physically printed on the product or packaging.";
}

function getCreationReferenceNotesByRole(referenceImageRoles = [], role = "") {
  return (Array.isArray(referenceImageRoles) ? referenceImageRoles : [])
    .filter((entry) => cleanString(entry?.role) === role)
    .map((entry) => cleanString(entry.note || entry.analysisNote || entry.description))
    .filter(Boolean);
}

function buildCreationSkuPackageListSummary(contentAllocation, referenceImageRoles = []) {
  const packageFacts = [
    ...selectCreationContentFacts(contentAllocation.descriptionFacts, ["package"], 16),
    ...selectCreationContentFacts(contentAllocation.sellingPointFacts, ["package"], 8),
    ...getCreationReferenceNotesByRole(referenceImageRoles, "package"),
  ];
  return formatCreationContentFacts(packageFacts);
}

function buildCreationSkuDimensionSummary(dimensionSpecSummary = "", referenceImageRoles = [], dimensionUnitMode, targetLanguageValue = "") {
  const referenceDimensionLines = getCreationReferenceNotesByRole(referenceImageRoles, "dimensions")
    .flatMap((note) => extractDimensionMeasurementFacts(note, dimensionUnitMode?.value || dimensionUnitMode, targetLanguageValue)
      .map((fact) => fact.text));
  return formatCreationContentFacts(uniqueCleanStrings([dimensionSpecSummary, ...referenceDimensionLines]));
}

function getCreationDimensionGroupMatchesSubject(
  dimensionGroups = [],
  skuSubject = {},
  { requireExplicitBinding = false } = {},
) {
  const subjectIndexes = new Set(normalizeNumberArray(skuSubject.referenceIndexes).map((value) => Number(value)));
  const subjectFilenames = new Set(uniqueCleanStrings(skuSubject.filenames).map((value) => value.toLowerCase()));
  if (subjectIndexes.size === 0 && subjectFilenames.size === 0) {
    return [];
  }
  const bindingCounts = getCreationDimensionGroupBindingCounts(dimensionGroups);
  return (Array.isArray(dimensionGroups) ? dimensionGroups : []).filter((group) => {
    if (requireExplicitBinding && group.hasExplicitSkuBinding !== true) {
      return false;
    }
    const groupIndexes = getReliableCreationDimensionGroupBindingSet(group, "referenceIndexes", bindingCounts);
    const groupFilenames = getReliableCreationDimensionGroupBindingSet(group, "filenames", bindingCounts);
    return (
      [...groupIndexes].some((value) => subjectIndexes.has(value)) ||
      [...groupFilenames].some((filename) => subjectFilenames.has(filename))
    );
  });
}

function buildCreationSkuDimensionSummaryForSubject({
  dimensionSpecSummary = "",
  dimensionSpecGroups = [],
  referenceImageRoles = [],
  skuSubject = {},
  skuSubjectCount = 0,
  dimensionUnitMode,
  targetLanguageValue = "",
} = {}) {
  const subjectDimensionGroups = normalizeCreationDimensionGroups(skuSubject.dimensionGroups ?? skuSubject.dimension_groups);
  const formatSubjectDimensionSummary = () => formatCreationContentFacts(
    subjectDimensionGroups.map((group, index) => {
      const label = cleanString(group.label) || `Dimension group ${index + 1}`;
      const lines = dimensionUnitMode?.value
        ? formatCreationDimensionSpecsForMode(group.specs || [], dimensionUnitMode.value, targetLanguageValue).split("\n").filter(Boolean)
        : group.specs || [];
      return `${label}: ${lines.map(trimTerminalSentencePunctuation).join(" / ")}`;
    }).filter((value) => !/:\s*$/u.test(value)),
  );
  if ((!Array.isArray(dimensionSpecGroups) || dimensionSpecGroups.length === 0) && subjectDimensionGroups.length > 0) {
    return formatSubjectDimensionSummary();
  }
  if (!Array.isArray(dimensionSpecGroups) || dimensionSpecGroups.length === 0) {
    // A flat summary has no reliable variant boundary. Keep it available for a
    // single SKU, but never copy a multi-variant input into every SKU subject.
    if (Number(skuSubjectCount) > 1) {
      return "";
    }
    return buildCreationSkuDimensionSummary(dimensionSpecSummary, referenceImageRoles, dimensionUnitMode, targetLanguageValue);
  }

  const matchingGroups = getCreationDimensionGroupMatchesSubject(dimensionSpecGroups, skuSubject, {
    requireExplicitBinding: Number(skuSubjectCount) > 1,
  });
  if (matchingGroups.length === 0) {
    if (subjectDimensionGroups.length > 0) {
      return formatSubjectDimensionSummary();
    }
    if (Number(skuSubjectCount) <= 1 && dimensionSpecGroups.length === 1) {
      const [group] = dimensionSpecGroups;
      if (group.hasExplicitSkuBinding === true) {
        return "";
      }
      const label = cleanString(group.label) || "Dimension group 1";
      return formatCreationContentFacts([
        `${label}: ${(group.lines || []).map(trimTerminalSentencePunctuation).join(" / ")}`,
      ]);
    }
    return "";
  }
  return formatCreationContentFacts(
    matchingGroups.map((group, index) => {
      const label = cleanString(group.label) || `Dimension group ${index + 1}`;
      return `${label}: ${(group.lines || []).map(trimTerminalSentencePunctuation).join(" / ")}`;
    }),
  );
}

function getCreationSkuSupportingReferenceRoles(skuGenerationRule) {
  const roles = [];
  if (skuGenerationRule.includeDimensions) {
    roles.push("dimensions");
  }
  return roles;
}

function buildCreationSkuColorNameInstruction({ skuSubject, targetLanguage } = {}) {
  const subjectUnitCount = resolveCreationSubjectUnitCount(
    [skuSubject.title, skuSubject.note].join(" "),
    normalizeCreationSubjectUnitCount(skuSubject.subjectUnitCount) ||
      inferCreationSubjectUnitCount([skuSubject.title, skuSubject.note].join(" ")),
  ).count;
  const colorNames = getCreationSkuColorNames(skuSubject, targetLanguage);
  const colorName = subjectUnitCount > 1 ? "" : colorNames.join(" ");
  const groupedColorLabels = subjectUnitCount > 1 && colorNames.length === subjectUnitCount
    ? colorNames.join("\n")
    : "";
  return [
    subjectUnitCount > 1
      ? "SKU generation rule: each complete visible product unit carries its own centered color-name label directly below it, in the selected target language."
      : "SKU generation rule: one short centered color-name label sits directly below the product subject, in the selected target language.",
    "The label holds color words only, space-separated; preserve compound names such as off-white and keep a hyphen inside a compound name such as off-white.",
    groupedColorLabels
      ? `Color label lines in product-unit order follow.\n${groupedColorLabels}\nPlace each line's color words below its matching unit.`
      : colorName
      ? `Color label line under the subject follows.\n${colorName}\nRender that exact color-only line below the product subject.`
      : "The exact SKU color name is unavailable, so this image stays free of any color-name label.",
  ].filter(Boolean).join(" ");
}

function buildCreationSkuGenerationRuleInstruction({
  skuGenerationRule,
  skuSubject,
  targetLanguage,
  packageListSummary,
  dimensionSummary,
  functionalEvidence,
} = {}) {
  const rule = normalizeCreationSkuGenerationRule(skuGenerationRule?.value || skuGenerationRule);
  if (rule.value === "white-effect-render") {
    return [
      "SKU generation rule: render the complete matched SKU product in a clean, product-appropriate setting with credible physical support. Keep its original appearance, colors, physical markings and sellable unit count.",
      "Make a supported product function and its benefit visible through restrained, localized three-dimensional effects interacting with the intact product, with coherent depth, occlusion and local illumination. Use only functions explicitly supported by supplied facts applicable to this SKU or its own subject references; without function evidence, render material and volume only.",
      functionalEvidence ? "SKU effect evidence: " + functionalEvidence + "." : "",
      "Keep effects localized around the product. Choose background materials and lighting that suit the product and separate its contours. Use coherent contact shadows. Do not present context props as SKU contents.",
      "No added text, color-name labels, package lists, dimension annotations, icons, badges, marketing copy or watermarks; preserve original physical product markings only. Do not invent functions, internal structures, performance numbers, certifications or measured results.",
    ].filter(Boolean).join(" ");
  }
  if (rule.showColorNameUnderSubject) {
    return buildCreationSkuColorNameInstruction({ skuSubject, targetLanguage });
  }
  if (rule.value === "none") {
    return "";
  }

  const scope =
    rule.includePackageList && rule.includeDimensions
      ? "add package-list content and dimensions"
      : rule.includePackageList
        ? "add package-list content"
        : "add dimensions";
  const lines = [
    `SKU generation rule: ${scope}.`,
    rule.includePackageList && packageListSummary
      ? `Package-list content as facts only: ${packageListSummary}.`
      : "",
    rule.includePackageList
      ? "Show the included-item inventory as translated text around the SKU subject."
      : "",
    rule.includeDimensions && dimensionSummary
      ? `Dimension/specification content to keep accurate when useful: ${dimensionSummary}.`
      : "",
    rule.includeDimensions
      ? "Use matched size and specification values as factual callouts for scale, capacity, and compatibility."
      : "",
    rule.includeDimensions
      ? "Match dimensions to this SKU subject's reference indexes or filenames; matched dimensions stay with their supplied variant group and each variant group remains separate."
      : "",
  ];
  return lines.filter(Boolean).join(" ");
}

function buildCreationSkuReferenceScopeInstruction(skuGenerationRule) {
  const rule = normalizeCreationSkuGenerationRule(skuGenerationRule?.value || skuGenerationRule);
  if (rule.includePackageList || rule.includeDimensions) {
    return [
      "Compose from the SKU subject reference alone.",
      rule.includePackageList ? "Package references add included-item and quantity facts in the selected language." : "",
      rule.includeDimensions ? "Dimension references add matched size and specification values in the selected language." : "",
    ].filter(Boolean).join(" ");
  }
  return "Compose from the SKU subject reference alone.";
}

function buildCreationSkuSubjectUnitCountInstruction(skuSubject = {}, { bundleCount = 1 } = {}) {
  const subjectText = [skuSubject.title, skuSubject.note].join(" ");
  const unitResolution = resolveCreationSubjectUnitCount(
    subjectText,
    normalizeCreationSubjectUnitCount(skuSubject.subjectUnitCount) || inferCreationSubjectUnitCount(subjectText),
  );
  const subjectUnitCount = unitResolution.count;
  if (subjectUnitCount <= 1) {
    return unitResolution.paired
      ? "Matched pair unit: this sellable subject is one matched left-plus-right pair, so both pieces stay in the same image, neither piece is split off, and no extra pair is added."
      : "";
  }

  const evidence = cleanString(skuSubject.note);
  const groupedSetInstruction =
    Number.isFinite(Number(bundleCount)) && Number(bundleCount) > 1
      ? `Keep ${subjectUnitCount} complete visible product units inside each duplicated grouped set.`
      : "Keep the same number of complete visible product units as the supplied SKU subject reference.";
  return [
    `SKU subject unit count: this grouped subject holds ${subjectUnitCount} complete visible product units in one sellable SKU image.`,
    groupedSetInstruction,
    "Keep all of those units together in this single image.",
    evidence ? `Visible unit evidence: ${evidence}.` : "",
  ].filter(Boolean).join(" ");
}

export function normalizeCreationReferenceRole(value) {
  const normalized = cleanString(value);
  if (normalized === "style") {
    return CREATION_REFERENCE_ROLE_OPTIONS.find((option) => option.value === "other");
  }
  return CREATION_REFERENCE_ROLE_OPTIONS.find((option) => option.value === normalized) || CREATION_REFERENCE_ROLE_OPTIONS[0];
}

export function normalizeCreationReferenceRoles(value) {
  let entries = value;
  if (typeof value === "string") {
    try {
      entries = JSON.parse(value);
    } catch (_error) {
      entries = [];
    }
  }

  if (!Array.isArray(entries)) {
    return [];
  }

  return entries
    .map((entry, index) => {
      if (cleanString(entry?.role) === "style") {
        return null;
      }
      const role = normalizeCreationReferenceRole(entry?.role);
      const filename = cleanString(entry?.filename || entry?.name || `reference-image-${index + 1}`);
      const note = cleanString(entry?.note || entry?.analysisNote || entry?.description);
      const requestedIndex = Number.parseInt(cleanString(entry?.index || entry?.referenceIndex || entry?.reference_index), 10);
      const dimensionGroups = normalizeCreationDimensionGroups(entry?.dimensionGroups ?? entry?.dimension_groups);
      return {
        index: Number.isFinite(requestedIndex) && requestedIndex > 0 ? requestedIndex : index + 1,
        filename,
        role: role.value,
        roleLabel: role.label,
        rolePromptLabel: role.promptLabel,
        promptInstruction: role.promptInstruction,
        note,
        ...(entry?.roleManuallyEdited === true ? { roleManuallyEdited: true } : {}),
        ...(dimensionGroups.length > 0 ? { dimensionGroups } : {}),
      };
    })
    .filter((entry) => entry?.filename);
}

function parseArrayInput(value) {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_error) {
      return [];
    }
  }

  return Array.isArray(value) ? value : [];
}

function normalizeNumberArray(value) {
  const entries = Array.isArray(value) ? value : value ? [value] : [];
  const seen = new Set();
  return entries
    .map((entry) => Number.parseInt(cleanString(entry), 10))
    .filter((entry) => Number.isFinite(entry) && entry > 0)
    .filter((entry) => {
      if (seen.has(entry)) {
        return false;
      }
      seen.add(entry);
      return true;
    });
}

function getSkuSubjectReferenceIndexes(source = {}) {
  return normalizeNumberArray(
    source.referenceIndexes ||
      source.reference_indices ||
      source.reference_indexes ||
      source.indexes ||
      source.indices ||
      source.index ||
      source.referenceIndex,
  );
}

function getSkuSubjectFilenames(source = {}, referenceImageRoles = []) {
  const explicitFilenames = uniqueCleanStrings([
    ...(Array.isArray(source.filenames) ? source.filenames : []),
    ...(Array.isArray(source.referenceFilenames) ? source.referenceFilenames : []),
    ...(Array.isArray(source.reference_filenames) ? source.reference_filenames : []),
    source.filename,
    source.name,
  ]);
  const indexFilenames = getSkuSubjectReferenceIndexes(source)
    .map((index) => referenceImageRoles[index - 1]?.filename)
    .filter(Boolean);

  return uniqueCleanStrings([...explicitFilenames, ...indexFilenames]);
}

function isSkuSubjectAccessoryLike(source = {}, filenames = [], referenceImageRoles = []) {
  const filenameSet = new Set(filenames.map((filename) => filename.toLowerCase()));
  const matchingRoles = referenceImageRoles.filter((entry) => filenameSet.has(cleanString(entry.filename).toLowerCase()));
  if (matchingRoles.length > 0) {
    return matchingRoles.every((entry) => !isCreationSubjectReferenceRole(entry.role));
  }

  const text = [
    source.kind,
    source.type,
    source.role,
    source.title,
    source.name,
    source.note,
    source.description,
  ]
    .map(cleanString)
    .join(" ")
    .toLowerCase();
  if (/\b(accessory|accessories|package|packaging|included|material|feature|scene|style|support)\b|功能卖点|功能效果|卖点/.test(text)) {
    return true;
  }
  if (hasUsageInstructionSignal(text)) {
    return true;
  }
  return false;
}

function normalizeCreationSkuSubjectEntry(entry = {}, index = 0, referenceImageRoles = []) {
  const source = entry && typeof entry === "object" ? entry : {};
  const referenceIndexes = getSkuSubjectReferenceIndexes(source);
  const filenames = getSkuSubjectFilenames(source, referenceImageRoles);
  const title = cleanString(source.title || source.name || source.label || filenames[0] || `SKU ${index + 1}`);
  const id = cleanString(source.id || source.subjectId || source.subject_id || source.groupId || source.group_id || filenames[0] || title || `sku-${index + 1}`);
  const note = cleanString(source.note || source.description || source.summary || source.reason);
  const rawBundleCount = source.bundleCount ?? source.bundle_count ?? source.quantity ?? source.count ?? source.skuBundleCount;
  const bundleCount = rawBundleCount === undefined || rawBundleCount === null || cleanString(rawBundleCount) === ""
    ? 0
    : normalizeCreationSkuBundleCount(rawBundleCount);
  const rawSubjectUnitCount =
    source.subjectUnitCount ??
    source.subject_unit_count ??
    source.visibleUnitCount ??
    source.visible_unit_count ??
    source.unitCount ??
    source.unit_count;
  const subjectText = [title, note].join(" ");
  const subjectUnitCount = normalizeCreationPairedSubjectUnitCount(
    subjectText,
    normalizeCreationSubjectUnitCount(rawSubjectUnitCount) || inferCreationSubjectUnitCount(subjectText),
  );
  const structuredColorSource = Array.isArray(source.colorNames)
    ? source.colorNames
    : Array.isArray(source.color_names)
      ? source.color_names
      : null;
  const colorNames = collapseCreationPairedSubjectColorLabels(
    subjectText,
    normalizeCreationSkuColorLabels(
      structuredColorSource ?? source.colorNames ?? source.color_names ?? source.colorName ?? source.color_name ?? source.color ?? source.colour ?? source.colors ?? source.colours,
      subjectUnitCount > 1,
    ),
    subjectUnitCount,
  );
  const colorName = colorNames.join(" ");
  const dimensionGroups = normalizeCreationDimensionGroups(source.dimensionGroups ?? source.dimension_groups);

  if (!id || filenames.length === 0 || isSkuSubjectAccessoryLike(source, filenames, referenceImageRoles)) {
    return null;
  }

  return {
    id,
    title,
    referenceIndexes,
    filenames,
    note,
    ...(structuredColorSource !== null || colorName ? { colorNames } : {}),
    ...(colorName ? { colorName } : {}),
    ...(bundleCount ? { bundleCount } : {}),
    ...(subjectUnitCount ? { subjectUnitCount } : {}),
    ...(dimensionGroups.length > 0 ? { dimensionGroups } : {}),
  };
}

function getCreationReferenceEntryIndex(entry = {}, fallbackIndex = 0) {
  const requestedIndex = Number.parseInt(
    cleanString(entry?.index || entry?.referenceIndex || entry?.reference_index),
    10,
  );
  return Number.isFinite(requestedIndex) && requestedIndex > 0 ? requestedIndex : fallbackIndex + 1;
}

function getSkuReferenceSubjectEntries(referenceImageRoles = []) {
  return referenceImageRoles
    .map((entry, index) => ({
      ...entry,
      referenceIndex: getCreationReferenceEntryIndex(entry, index),
    }))
    .filter((entry) => isCreationSubjectReferenceRole(entry.role) && cleanString(entry.filename));
}

function buildSkuSubjectsFromReferenceEntries(entries = []) {
  return entries.map((entry, index) => ({
      id: cleanString(entry.filename || `sku-${index + 1}`),
      title: cleanString(entry.filename || `SKU ${index + 1}`),
      referenceIndexes: [entry.referenceIndex || index + 1],
      filenames: [cleanString(entry.filename)],
      note: cleanString(entry.note),
    }));
}

function buildFallbackSkuSubjects(referenceImageRoles = []) {
  return buildSkuSubjectsFromReferenceEntries(getSkuReferenceSubjectEntries(referenceImageRoles));
}

function getMatchingSkuReferenceRoles(subject = {}, referenceImageRoles = []) {
  const filenames = new Set(
    uniqueCleanStrings(subject.filenames).map((filename) => filename.toLowerCase()),
  );
  if (filenames.size === 0) {
    return [];
  }

  return (Array.isArray(referenceImageRoles) ? referenceImageRoles : [])
    .map((entry, index) => ({
      ...entry,
      referenceIndex: getCreationReferenceEntryIndex(entry, index),
    }))
    .filter((entry) => isCreationSubjectReferenceRole(entry.role) && filenames.has(cleanString(entry.filename).toLowerCase()));
}

function normalizeCreationDimensionGroupIdentityText(value) {
  return cleanString(value).toLowerCase();
}

function getCreationDimensionGroupSpecKey(group = {}) {
  return uniqueCleanStrings(group.specs)
    .map((spec) => normalizeCreationDimensionGroupIdentityText(spec))
    .sort()
    .join("\u001f");
}

function getCreationDimensionGroupBindingSet(group = {}, field) {
  const values = field === "referenceIndexes"
    ? normalizeNumberArray(group.referenceIndexes)
    : uniqueCleanStrings(group.filenames).map((filename) => filename.toLowerCase());
  return new Set(values);
}

function getCreationDimensionGroupBindingCounts(groups = []) {
  const indexCounts = new Map();
  const filenameCounts = new Map();
  (Array.isArray(groups) ? groups : []).forEach((group) => {
    getCreationDimensionGroupBindingSet(group, "referenceIndexes").forEach((value) => {
      indexCounts.set(value, (indexCounts.get(value) || 0) + 1);
    });
    getCreationDimensionGroupBindingSet(group, "filenames").forEach((value) => {
      filenameCounts.set(value, (filenameCounts.get(value) || 0) + 1);
    });
  });
  return { indexCounts, filenameCounts };
}

function getReliableCreationDimensionGroupBindingSet(group = {}, field, bindingCounts = {}) {
  const values = getCreationDimensionGroupBindingSet(group, field);
  const counts = field === "referenceIndexes" ? bindingCounts.indexCounts : bindingCounts.filenameCounts;
  if (!(counts instanceof Map)) {
    return values;
  }
  return new Set([...values].filter((value) => counts.get(value) === 1));
}

function hasCreationDimensionGroupBindingOverlap(left, right) {
  for (const value of left) {
    if (right.has(value)) {
      return true;
    }
  }
  return false;
}

function canMergeCreationDimensionGroups(left = {}, right = {}) {
  const semanticFields = ["label", "variant", "color", "size"];
  if (!semanticFields.every((field) => {
    const leftValue = normalizeCreationDimensionGroupIdentityText(left[field]);
    const rightValue = normalizeCreationDimensionGroupIdentityText(right[field]);
    return !leftValue || !rightValue || leftValue === rightValue;
  })) {
    return false;
  }

  const hasSharedSemanticIdentity = semanticFields.some((field) => {
    const leftValue = normalizeCreationDimensionGroupIdentityText(left[field]);
    const rightValue = normalizeCreationDimensionGroupIdentityText(right[field]);
    return leftValue && rightValue && leftValue === rightValue;
  });

  const leftIndexes = getCreationDimensionGroupBindingSet(left, "referenceIndexes");
  const rightIndexes = getCreationDimensionGroupBindingSet(right, "referenceIndexes");
  const leftFilenames = getCreationDimensionGroupBindingSet(left, "filenames");
  const rightFilenames = getCreationDimensionGroupBindingSet(right, "filenames");
  const leftHasBinding = leftIndexes.size > 0 || leftFilenames.size > 0;
  const rightHasBinding = rightIndexes.size > 0 || rightFilenames.size > 0;
  const leftSpecs = getCreationDimensionGroupSpecKey(left);
  const rightSpecs = getCreationDimensionGroupSpecKey(right);
  if (!leftHasBinding && !rightHasBinding && hasSharedSemanticIdentity && leftSpecs && rightSpecs && leftSpecs !== rightSpecs) {
    return false;
  }
  if (!hasSharedSemanticIdentity && leftSpecs && rightSpecs && leftSpecs !== rightSpecs) {
    return false;
  }

  if (leftIndexes.size > 0 && rightIndexes.size > 0 && !hasCreationDimensionGroupBindingOverlap(leftIndexes, rightIndexes)) {
    return false;
  }
  if (leftFilenames.size > 0 && rightFilenames.size > 0 && !hasCreationDimensionGroupBindingOverlap(leftFilenames, rightFilenames)) {
    return false;
  }

  return hasSharedSemanticIdentity || Boolean(leftSpecs && rightSpecs && leftSpecs === rightSpecs);
}

function mergeCreationDimensionGroupPair(left = {}, right = {}) {
  const referenceIndexes = normalizeNumberArray([
    ...normalizeNumberArray(left.referenceIndexes),
    ...normalizeNumberArray(right.referenceIndexes),
  ]);
  const filenames = uniqueCleanStrings([
    ...uniqueCleanStrings(left.filenames),
    ...uniqueCleanStrings(right.filenames),
  ]);
  const specs = uniqueCleanStrings([
    ...uniqueCleanStrings(left.specs),
    ...uniqueCleanStrings(right.specs),
  ]);
  const note = uniqueCleanStrings([left.note, right.note]).join(" | ");
  return {
    ...left,
    ...(left.label || right.label ? { label: left.label || right.label } : {}),
    referenceIndexes,
    filenames,
    specs,
    ...(left.variant || right.variant ? { variant: left.variant || right.variant } : {}),
    ...(left.color || right.color ? { color: left.color || right.color } : {}),
    ...(left.size || right.size ? { size: left.size || right.size } : {}),
    ...(note ? { note } : {}),
  };
}

function getCreationDimensionGroupsForMatchedSubject(subject = {}, matchedRoles = []) {
  const subjectIndexes = getCreationDimensionGroupBindingSet(subject, "referenceIndexes");
  const subjectFilenames = getCreationDimensionGroupBindingSet(subject, "filenames");
  const entries = (Array.isArray(matchedRoles) ? matchedRoles : []).map((entry) => ({
    entry,
    groups: normalizeCreationDimensionGroups(entry.dimensionGroups ?? entry.dimension_groups),
  }));
  const bindingCounts = getCreationDimensionGroupBindingCounts(entries.flatMap(({ groups }) => groups));
  return entries.flatMap(({ entry, groups }) => {
    if (groups.length === 0) {
      return [];
    }

    const effectiveIndexes = new Set(subjectIndexes);
    const entryIndex = Number.parseInt(cleanString(entry.referenceIndex), 10);
    if (Number.isFinite(entryIndex) && entryIndex > 0) {
      effectiveIndexes.add(entryIndex);
    }
    const boundGroups = groups.filter((group) =>
      getCreationDimensionGroupBindingSet(group, "referenceIndexes").size > 0 ||
      getCreationDimensionGroupBindingSet(group, "filenames").size > 0,
    );
    const reliableBoundGroups = groups.filter((group) =>
      getReliableCreationDimensionGroupBindingSet(group, "referenceIndexes", bindingCounts).size > 0 ||
      getReliableCreationDimensionGroupBindingSet(group, "filenames", bindingCounts).size > 0,
    );
    const matchingBoundGroups = reliableBoundGroups.filter((group) =>
      hasCreationDimensionGroupBindingOverlap(getReliableCreationDimensionGroupBindingSet(group, "referenceIndexes", bindingCounts), effectiveIndexes) ||
      hasCreationDimensionGroupBindingOverlap(getReliableCreationDimensionGroupBindingSet(group, "filenames", bindingCounts), subjectFilenames),
    );
    if (matchingBoundGroups.length > 0) {
      return matchingBoundGroups;
    }
    if (boundGroups.length > 0 || groups.length !== 1) {
      return [];
    }
    return groups;
  });
}

function mergeCreationDimensionGroups(...values) {
  const merged = [];
  values.forEach((value) => {
    normalizeCreationDimensionGroups(value).forEach((group) => {
      const existingIndex = merged.findIndex((existing) => canMergeCreationDimensionGroups(existing, group));
      if (existingIndex < 0) {
        merged.push(group);
        return;
      }
      merged[existingIndex] = mergeCreationDimensionGroupPair(merged[existingIndex], group);
    });
  });
  return merged;
}

function enrichCreationSkuSubjectFromReferenceRoles(subject = {}, referenceImageRoles = []) {
  const matchedRoles = getMatchingSkuReferenceRoles(subject, referenceImageRoles);
  if (matchedRoles.length === 0) {
    return subject;
  }

  const ownNote = cleanString(subject.note);
  const referenceNote = uniqueCleanStrings(matchedRoles.map((entry) => entry.note)).join(" | ");
  const inferenceNote = uniqueCleanStrings([ownNote, referenceNote]).join(" | ");
  const note = !ownNote || (referenceNote && referenceNote.length > ownNote.length)
    ? uniqueCleanStrings([ownNote, referenceNote]).join(" | ")
    : ownNote;
  const referenceIndexes = normalizeNumberArray([
    ...(Array.isArray(subject.referenceIndexes) ? subject.referenceIndexes : []),
    ...matchedRoles.map((entry) => entry.referenceIndex),
  ]);
  const subjectUnitCount = normalizeCreationPairedSubjectUnitCount(
    [subject.title, inferenceNote].join(" "),
    Math.max(
      normalizeCreationSubjectUnitCount(subject.subjectUnitCount),
      ...matchedRoles.map((entry) => normalizeCreationSubjectUnitCount(entry.subjectUnitCount ?? entry.subject_unit_count)),
      inferCreationSubjectUnitCount([subject.title, inferenceNote].join(" ")),
    ),
  );
  const dimensionGroups = mergeCreationDimensionGroups(
    subject.dimensionGroups ?? subject.dimension_groups,
    getCreationDimensionGroupsForMatchedSubject(subject, matchedRoles),
  );

  return {
    ...subject,
    ...(referenceIndexes.length > 0 ? { referenceIndexes } : {}),
    ...(note ? { note } : {}),
    ...(subjectUnitCount ? { subjectUnitCount } : {}),
    ...(dimensionGroups.length > 0 ? { dimensionGroups } : {}),
  };
}

export function normalizeCreationSkuSubjects(value, referenceImageRoles = []) {
  const normalizedReferenceImageRoles = normalizeCreationReferenceRoles(referenceImageRoles);
  const entries = parseArrayInput(value);
  const subjectSource = entries.length > 0 ? entries : buildFallbackSkuSubjects(normalizedReferenceImageRoles);
  const subjects = subjectSource
    .map((entry, index) => normalizeCreationSkuSubjectEntry(entry, index, normalizedReferenceImageRoles))
    .filter(Boolean);
  const enrichedSubjects = subjects.map((subject) =>
    enrichCreationSkuSubjectFromReferenceRoles(subject, normalizedReferenceImageRoles),
  );
  const seen = new Set();

  return enrichedSubjects.filter((subject) => {
    const key = (subject.id || subject.filenames.join("|")).toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function inferCreationReferenceRole(value) {
  const raw = cleanString(value).toLowerCase();

  if (hasPackageContentReferenceSignal(raw)) {
    return "package";
  }
  if (hasDimensionReferenceSignal(raw)) {
    return "dimensions";
  }
  if (hasUsageInstructionSignal(raw)) {
    return "usage";
  }
  if (hasFeatureReferenceSignal(raw)) {
    return "feature";
  }
  if (hasDetailReferenceSignal(raw) && !hasProductSubjectReferenceSignal(raw)) {
    return "material";
  }
  if (hasPackageReferenceSignal(raw)) {
    return "package";
  }
  if (/material|texture|surface|fabric|finish|detail|close.?up|材质|纹理|质感|表面|细节|工艺/.test(raw)) {
    return "material";
  }
  if (/scene|usage|context|environment|lifestyle|使用|场景|环境|生活|摆放/.test(raw)) {
    return "scene";
  }
  if (/style|lighting|composition|mood|background|风格|光线|构图|背景|调性/.test(raw)) {
    return "style";
  }
  if (/other|support|其它|其他|辅助/.test(raw)) {
    return "other";
  }

  return "product";
}

function normalizeCreationReferenceAnalysisEntry(entry, index, filenames) {
  const source = typeof entry === "string" ? { note: entry, role: inferCreationReferenceRole(entry) } : entry || {};
  const resolvedIndex = Math.max(1, Number(source.index) || index + 1);
  const filename = cleanString(source.filename || source.name || filenames[resolvedIndex - 1] || filenames[index] || `reference-image-${resolvedIndex}`);
  const roleText = [source.roleLabel, source.title, source.note, source.description, source.reason, source.summary, filename]
    .filter(Boolean)
    .join(" ");
  const evidenceText = [source.title, source.note, source.description, source.reason, source.summary, filename]
    .filter(Boolean)
    .join(" ");
  const rawExplicitRole = cleanString(source.role);
  const hasKnownExplicitRole = CREATION_REFERENCE_ROLE_OPTIONS.some((option) => option.value === rawExplicitRole);
  const explicitRole = hasKnownExplicitRole ? normalizeCreationReferenceRole(rawExplicitRole) : null;
  const inferredRole = inferCreationReferenceRole(roleText);
  const shouldUseDimensionRole =
    hasDimensionReferenceSignal(roleText) &&
    (!explicitRole || explicitRole.value === "other" || (explicitRole.value === "product" && hasDimensionSpecIntent(roleText)));
  const shouldUseUsageRole =
    hasUsageInstructionSignal(roleText) &&
    (!explicitRole || explicitRole.value === "other" || explicitRole.value === "product" || explicitRole.value === "scene");
  const shouldUseFeatureRole =
    hasFeatureReferenceSignal(evidenceText) &&
    (!explicitRole || explicitRole.value === "other" || explicitRole.value === "product");
  const shouldUseDetailRole =
    hasDetailReferenceSignal(evidenceText) &&
    (!explicitRole || explicitRole.value === "other" || (explicitRole.value === "product" && !hasProductSubjectReferenceSignal(evidenceText)));
  const shouldUsePackageRole =
    (hasPackageContentReferenceSignal(evidenceText) &&
      (!explicitRole || explicitRole.value === "other" || explicitRole.value === "product" || explicitRole.value === "dimensions")) ||
    (hasPackageReferenceSignal(evidenceText) &&
      (!explicitRole || explicitRole.value === "other" || explicitRole.value === "product"));
  const role = normalizeCreationReferenceRole(
    shouldUsePackageRole
      ? "package"
      : shouldUseDimensionRole
        ? "dimensions"
        : shouldUseUsageRole
          ? "usage"
          : shouldUseFeatureRole
            ? "feature"
            : shouldUseDetailRole
              ? "material"
              : explicitRole?.value || inferredRole,
  );
  const note = cleanString(source.note || source.description || source.reason || source.summary);
  const dimensionGroups = normalizeCreationDimensionGroups(source.dimensionGroups ?? source.dimension_groups);

  if (!filename) {
    return null;
  }

  return {
    index: resolvedIndex,
    filename,
    role: role.value,
    roleLabel: role.label,
    rolePromptLabel: role.promptLabel,
    promptInstruction: role.promptInstruction,
    ...(dimensionGroups.length > 0 ? { dimensionGroups } : {}),
    note,
  };
}

function getCreationReferenceAnalysisSubjectUnitResolution(entry = {}, skuSubjects = []) {
  const filename = cleanString(entry.filename).toLowerCase();
  const referenceIndex = Number(entry.index) || 0;
  const entryText = [entry.title, entry.note, entry.description, entry.reason, entry.summary]
    .map(cleanString)
    .filter(Boolean)
    .join(" ");
  const counts = [inferCreationSubjectUnitCount(entryText)];
  const texts = [entryText, filename];

  (Array.isArray(skuSubjects) ? skuSubjects : []).forEach((subject = {}) => {
    const filenames = uniqueCleanStrings(subject.filenames).map((item) => item.toLowerCase());
    const referenceIndexes = Array.isArray(subject.referenceIndexes) ? subject.referenceIndexes : [];
    const matchesFilename = filename && filenames.includes(filename);
    const matchesIndex = referenceIndex > 0 && referenceIndexes.includes(referenceIndex);
    if (!matchesFilename && !matchesIndex) {
      return;
    }
    const subjectText = [subject.title, subject.note].map(cleanString).filter(Boolean).join(" ");
    counts.push(
      normalizeCreationSubjectUnitCount(subject.subjectUnitCount),
      inferCreationSubjectUnitCount(subjectText),
    );
    texts.push(subjectText);
  });

  const unitCount = Math.max(0, ...counts);
  return resolveCreationSubjectUnitCount(texts.filter(Boolean).join(" "), unitCount);
}

function getCreationReferenceAnalysisGroupedSubjectUnitCount(entry = {}, skuSubjects = []) {
  return getCreationReferenceAnalysisSubjectUnitResolution(entry, skuSubjects).count;
}

function shouldDowngradeReferenceProductAnalysisRole(entry = {}, subjectUnitCount = 0) {
  if (cleanString(entry.role) !== CREATION_REFERENCE_PRODUCT_ROLE) {
    return false;
  }
  const text = [entry.filename, entry.roleLabel, entry.title, entry.note, entry.description, entry.reason, entry.summary]
    .map(cleanString)
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (
    /primary subject anchor|set-wide primary|main subject anchor|full-set main subject|selected by user|user-selected|explicitly selected|用户选择|用户指定|主锚点|主主体锚点|全套主体锚点|全套主主体/.test(
      text,
    )
  ) {
    return false;
  }
  return subjectUnitCount > 1 || /ordinary|white-background|sku|colorway|sellable|白底|色款|配色|可售/.test(text);
}

function getCreationReferenceAnalysisRoleCorrectionReason(entry = {}, subjectUnitCount = 0) {
  const existingReason = cleanString(entry.roleCorrectionReason || entry.role_correction_reason);
  if (existingReason) {
    return existingReason;
  }
  if (!shouldDowngradeReferenceProductAnalysisRole(entry, subjectUnitCount)) {
    return "";
  }
  if (subjectUnitCount > 1) {
    return `已从 reference-product 调整为 product：识别到 ${subjectUnitCount} 个完整产品单位。只有用户明确指定的单一全套主主体锚点才保留 reference-product；普通白底 SKU、色款图或多单位可售商品图应使用 product。`;
  }
  return "已从 reference-product 调整为 product：该图是普通白底 SKU、色款图或可售商品图。只有用户明确指定的单一全套主主体锚点才保留 reference-product。";
}

const CREATION_REFERENCE_ANALYSIS_ANY_UNIT_COUNT_PATTERN =
  /(?:[，,；;\s]*)?(?:图中|画面中|图片中|画面|图片)?\s*(?:一共|共|为|是|仅|只有|包含|展示|显示|呈现)?\s*(?:[一二两三四五六七八九十]|\d{1,2})\s*(?:个|件|只|条|款)?\s*完整(?:可见)?(?:产品|商品)?(?:单位|单体|单元|主体)[。.]?/gu;
const CREATION_REFERENCE_ANALYSIS_SINGULAR_UNIT_COUNT_PATTERN =
  /(?:[，,；;\s]*)?(?:图中|画面中|图片中|画面|图片)?\s*(?:一共|共|为|是|仅|只有|包含|展示|显示|呈现)?\s*(?:一|1)\s*(?:个|件|只|条|款)?\s*完整(?:可见)?(?:产品|商品)?(?:单位|单体|单元|主体)[。.]?/gu;

function normalizeCreationReferenceAnalysisNotePunctuation(note = "") {
  return cleanString(note).replace(/[，,；;\s]+$/u, "").trim();
}

function normalizeCreationReferenceAnalysisUnitCountNote(note = "", subjectUnitCount = 0) {
  const rawNote = cleanString(note);
  const resolved = resolveCreationSubjectUnitCount(rawNote, subjectUnitCount);
  const pairProbe = resolved.paired ? resolved : resolveCreationSubjectUnitCount(rawNote, 2);
  const pairedSubject = pairProbe.paired;
  const unitCount = resolved.paired ? resolved.count : subjectUnitCount;
  const noteWithoutSingularCount = normalizeCreationReferenceAnalysisNotePunctuation(
    rawNote.replace(CREATION_REFERENCE_ANALYSIS_SINGULAR_UNIT_COUNT_PATTERN, ""),
  );
  if (unitCount <= 1) {
    if (!pairedSubject) {
      return noteWithoutSingularCount;
    }
    const pairPrefix = normalizeCreationReferenceAnalysisNotePunctuation(
      noteWithoutSingularCount.replace(CREATION_REFERENCE_ANALYSIS_ANY_UNIT_COUNT_PATTERN, ""),
    );
    const trimmedPairPrefix = trimTerminalSentencePunctuation(pairPrefix);
    return trimmedPairPrefix ? trimmedPairPrefix + "；" + CREATION_PAIRED_SINGLE_UNIT_NOTE : CREATION_PAIRED_SINGLE_UNIT_NOTE;
  }
  const cleanedNote = noteWithoutSingularCount
    .replace(CREATION_REFERENCE_ANALYSIS_ANY_UNIT_COUNT_PATTERN, "")
    .replace(/(?:^|([，,；;\s]))(?:单个|单件|单只|单条|单款|单一|一个|一件|一只|一条|一款|1\s*(?:个|件|只|条|款))\s*(?=[^，,；;。.!?！？]{0,24}(?:商品|产品|主体|单位|单元|色款|配色|款式|路亚|鱼饵|拟饵|主图|主体图|白底主体图))/gu, "$1")
    .trim();
  const countNote = pairedSubject
    ? buildCreationPairedMultiUnitNote(unitCount)
    : "图中共 " + unitCount + " 个完整产品单位。";
  const cleanedPrefix = normalizeCreationReferenceAnalysisNotePunctuation(trimTerminalSentencePunctuation(cleanedNote));
  return cleanedPrefix ? cleanedPrefix + "；" + countNote : countNote;
}

function enrichCreationReferenceAnalysisEntryFromSkuSubjects(entry = {}, skuSubjects = []) {
  const unitResolution = getCreationReferenceAnalysisSubjectUnitResolution(entry, skuSubjects);
  const subjectUnitCount = unitResolution.count;
  const roleCorrectionReason = getCreationReferenceAnalysisRoleCorrectionReason(entry, subjectUnitCount);
  const role = roleCorrectionReason
    ? normalizeCreationReferenceRole("product")
    : normalizeCreationReferenceRole(entry.role);
  return {
    ...entry,
    role: role.value,
    roleLabel: getCreationReferenceAnalysisDisplayRoleLabel({
      role: role.value,
      roleLabel: role.label,
      subjectUnitCount,
    }),
    rolePromptLabel: role.promptLabel,
    promptInstruction: role.promptInstruction,
    ...(subjectUnitCount ? { subjectUnitCount } : {}),
    ...(roleCorrectionReason ? { roleCorrectionReason } : {}),
    ...(unitResolution.ambiguity ? { unitCountAmbiguity: unitResolution.ambiguity } : {}),
    note: normalizeCreationReferenceAnalysisUnitCountNote(entry.note, subjectUnitCount),
  };
}

function getCreationReferenceAnalysisVisualLanguageSource(source = {}) {
  const direct =
    source.visualLanguage ||
    source.visual_language ||
    source.visualLanguageRecommendation ||
    source.visual_language_recommendation ||
    source.visualLanguageSuggestion ||
    source.visual_language_suggestion;
  if (direct && typeof direct === "object") {
    return direct.value || direct.visualLanguage || direct.visual_language || direct.id || direct.mode;
  }
  return direct;
}

function getCreationReferenceAnalysisVisualLanguageReason(source = {}) {
  const direct = source.visualLanguageSuggestion || source.visual_language_suggestion;
  return cleanString(
    source.visualLanguageReason ||
      source.visual_language_reason ||
      source.visualLanguageNote ||
      source.visual_language_note ||
      (direct && typeof direct === "object" ? direct.reason || direct.note || direct.description : ""),
  );
}

export function normalizeCreationReferenceAnalysis(value = {}, filenames = [], context = {}) {
  const source = value && typeof value === "object" ? value : {};
  const referenceRoles = Array.isArray(source.reference_roles)
    ? source.reference_roles
    : Array.isArray(source.recommendations)
      ? source.recommendations
      : Array.isArray(source.image_roles)
        ? source.image_roles
        : [];
  const normalizedFilenames = Array.isArray(filenames) ? filenames.map(cleanString).filter(Boolean) : [];
  const preliminaryRecommendations = referenceRoles
    .map((entry, index) => normalizeCreationReferenceAnalysisEntry(entry, index, normalizedFilenames))
    .filter(Boolean)
    .slice(0, MAX_CREATION_REFERENCE_IMAGES);
  const visualLanguage = normalizeCreationVisualLanguage(getCreationReferenceAnalysisVisualLanguageSource(source));
  const skuSubjects = normalizeCreationSkuSubjects(source.skuSubjects || source.sku_subjects, preliminaryRecommendations);
  const productInsights = normalizeCreationProductInsights(source.productInsights || source.product_insights, {
    referenceCount: normalizedFilenames.length || preliminaryRecommendations.length,
    primaryIndex: Number(context.referenceImageRoles?.find((entry) => entry.role === "reference-product")?.index) || preliminaryRecommendations.find((entry) => isCreationSubjectReferenceRole(entry.role))?.index || 1,
    userFacts: context.userFacts || "",
  });
  const recommendations = preliminaryRecommendations.map((entry) =>
    enrichCreationReferenceAnalysisEntryFromSkuSubjects(entry, skuSubjects),
  );
  const audienceStrategy = normalizeCreationAudienceStrategy(source.audienceStrategy || source.audience_strategy, { defaultSource: "analysis-suggestion" });

  return {
    summary: cleanString(source.summary || source.relationship || source.title),
    productName: cleanString(
      source.productName ||
        source.product_name ||
        source.subjectName ||
        source.subject_name ||
        source.productTitle ||
        source.product_title,
    ),
    categoryHint: cleanString(source.categoryHint || source.category_hint || source.category || source.categoryName),
    categoryPath: cleanString(source.categoryPath || source.category_path),
    visualLanguage: visualLanguage.value,
    visualLanguageLabel: visualLanguage.label,
    visualLanguageReason: getCreationReferenceAnalysisVisualLanguageReason(source),
    recommendations,
    skuSubjects,
    audienceStrategy,
    productInsights,
    risks: Array.isArray(source.risks) ? source.risks.map(cleanString).filter(Boolean) : [],
  };
}

function getCreationPrimarySubjectReferenceRole(referenceImageRoles = []) {
  const entries = Array.isArray(referenceImageRoles) ? referenceImageRoles : [];
  return (
    entries.find((entry) => cleanString(entry?.role) === "reference-product" && cleanString(entry?.filename)) ||
    entries.find((entry) => isCreationSubjectReferenceRole(entry?.role) && cleanString(entry?.filename)) ||
    null
  );
}

export function buildCreationProductFidelityInstruction(referenceImageRoles = [], { compact = false, role = "", plannedView = false } = {}) {
  const primarySubject = getCreationPrimarySubjectReferenceRole(referenceImageRoles);
  if (isCreationVariantPresentationRole(role)) {
    const variantView = plannedView
      ? "parts and controls. Follow the authored crop and subject count, including partial product views and separate crops of measurement endpoints."
      : "parts, controls and complete sellable unit.";
    return `PRODUCT FIDELITY: ${primarySubject?.filename || "supplied product"} is the default product reference. Preserve each supplied variant from its own matching reference: exact shape, colors, proportions, materials, markings, ${variantView} Keep each variant's dimensions, labels and quantity with that variant. Follow this image's assigned comparison or specification groups; the default reference does not recolor, merge or replace other supplied variants. Keep physical text in its original language; auxiliary non-product sources add assigned facts only.`;
  }
  const anchor = primarySubject ? `${primarySubject.filename} is the product: match` : "Match the product:";
  if (compact) return `PRODUCT FIDELITY: ${primarySubject?.filename || "supplied product"}. Match shape, color, proportions, materials, markings, parts, controls, seams and opening states; supporting sources add facts only.`;
  if (plannedView) return `PRODUCT FIDELITY: ${anchor} the shape, proportions, colors, materials, and original markings of the surfaces in this shot. Follow the authored crop and subject count. Preserve the actual placement and state of any visible parts, controls, seams and closures. Keep visible physical text in its original language. Use the reference for identity within the planned frame.`;
  return `PRODUCT FIDELITY: ${anchor} exact shape, colors, proportions, materials, markings, parts, controls, seams, coverage, openings, closures, component placement, and physical product or packaging artwork and text; keep physical text in its original language. The primary product reference defines identity and part count across every panel; supporting references add assigned facts only.`;
}

function buildCreationSkuPrompt({
  skuSubject,
  skuSubjects,
  productLine,
  productInsights,
  contentAllocation,
  targetLanguage,
  platform,
  industryTemplate,
  visualLanguage,
  logoOptions,
  skuGenerationRule,
  packageListSummary,
  dimensionSummary,
}) {
  const whiteEffectRender = skuGenerationRule.value === "white-effect-render";
  const functionalFacts = !whiteEffectRender ? [] : productInsights
    ? productInsights.confirmedFacts.filter((fact) => fact.kind === "function" && (fact.referenceIndexes.length
      ? fact.referenceIndexes.some((index) => skuSubject.referenceIndexes.includes(index))
      : fact.source === "user")).map((fact) => fact.text)
    : collectCreationFunctionalCoverageFacts(contentAllocation);
  const subjectTitle = cleanString(skuSubject.title || skuSubject.id || "SKU subject");
  const referenceList = skuSubject.filenames.join(", ");
  const bundleCount = normalizeCreationSkuBundleCount(skuSubject.bundleCount);
  const subjectUnitCount = resolveCreationSubjectUnitCount(
    [skuSubject.title, skuSubject.note].join(" "),
    normalizeCreationSubjectUnitCount(skuSubject.subjectUnitCount) ||
      inferCreationSubjectUnitCount([skuSubject.title, skuSubject.note].join(" ")),
  ).count;
  let bundleInstruction = "";
  if (bundleCount > 1 && subjectUnitCount > 1) {
    const totalUnitCount = bundleCount * subjectUnitCount;
    bundleInstruction = [
      `Combination count: copy and arrange the supplied ${subjectUnitCount}-unit grouped subject into ${bundleCount} identical grouped sets, so the image shows exactly ${totalUnitCount} complete visible product units of this same subject.`,
      "Every copy keeps the same shape, proportions, colors, materials, intrinsic markings, model identifiers, hooks, hardware, and visible structure as the supplied subject.",
    ].join(" ");
  } else if (bundleCount > 1) {
    bundleInstruction = [
      `Combination count: copy and arrange the supplied SKU subject into ${bundleCount} identical units, so the image shows exactly ${bundleCount} complete visible product units of this same subject.`,
      "Every copy keeps the same shape, proportions, colors, materials, intrinsic markings, model identifiers, hooks, hardware, and visible structure as the supplied subject.",
    ].join(" ");
  }

  return buildCreationItemPrompt(
    [
      `SKU image: ${subjectTitle}.`,
      buildCreationSkuFidelityInstruction(skuSubject),
      `Product: ${productLine}.`,
      `Subject references: ${referenceList}.`,
      bundleInstruction,
      buildCreationSkuSubjectUnitCountInstruction(skuSubject, { bundleCount }),
      buildCreationSkuGenerationRuleInstruction({
        skuGenerationRule,
        skuSubject,
        targetLanguage,
        packageListSummary,
        dimensionSummary,
        functionalEvidence: formatCreationContentFacts(selectCreationPromptFacts(functionalFacts)),
      }),
      buildCreationSubjectContentProtectionPrompt(),
      buildCreationFinalTargetLanguageBoundary(targetLanguage, whiteEffectRender ? "none" : "concise"),
    ],
    [
      buildCreationSkuSeriesConsistencyInstruction(skuSubjects),
      skuSubject.note ? `Subject note: ${skuSubject.note}.` : "",
      buildCreationSkuReferenceScopeInstruction(skuGenerationRule),
      whiteEffectRender ? "" : buildCreationSkuSourceTextBoundaryInstruction(),
      buildCreationPlatformPromptInstruction(platform, industryTemplate, "sku"),
      whiteEffectRender ? "" : buildCreationSkuBackgroundInstruction(visualLanguage),
      whiteEffectRender ? "" : buildCreationVisualLanguageGuidance(visualLanguage),
      buildCreationSkuQualityLine(visualLanguage),
    ],
  );
}

function buildCreationSkuItemDisplayName(skuSubject = {}, index = 0, targetLanguage = {}) {
  const skuIndex = index + 1;
  const colorName = formatCreationSkuItemColorNames(skuSubject, targetLanguage);
  return colorName ? `SKU image ${skuIndex} - ${colorName}` : `SKU image ${skuIndex}`;
}

function collectCreationFunctionalCoverageFacts(allocation, referenceImageRoles = []) {
  const roleCategories = ["benefit", "material", "usage", "trust"];
  const contentFacts = [
    ...selectFallbackCreationContentFacts(allocation?.descriptionFacts || [], 12, { categories: roleCategories }),
    ...selectFallbackCreationContentFacts(allocation?.sellingPointFacts || [], 12, { categories: roleCategories }),
  ];
  const referenceFacts = (Array.isArray(referenceImageRoles) ? referenceImageRoles : [])
    .filter((entry) => ["usage", "material", "feature"].includes(cleanString(entry?.role)))
    .map((entry) => cleanString(entry?.note))
    .filter((note) => !hasDimensionReferenceSignal(note) && !hasDimensionSpecificationValue(note))
    .filter(Boolean);
  return uniqueCleanStrings([...contentFacts, ...referenceFacts]);
}

function buildCreationFunctionalCoverageGuidance(allocation, referenceImageRoles = []) {
  const facts = [
    ...selectCreationDescriptionPriorityFacts(allocation.descriptionFacts, "effect-comparison"),
    ...collectCreationFunctionalCoverageFacts(allocation, referenceImageRoles),
  ];
  const coverage = formatCreationContentFacts(selectCreationPromptFacts(facts), 360) || facts[0] || "";
  if (!coverage) {
    return "Show the product's visibly supported mechanism or effect cues as the functional content of this image.";
  }
  return `Build the visible functional effect and buyer benefit from these supplied facts: ${coverage}. Prioritize one clear main effect; include other supplied facts only when they support the same task, without forcing every feature into the frame.`;
}

function collectCreationHeroCoverageFacts(allocation, referenceImageRoles = []) {
  const roleCategories = ["identity", "visible-copy", "benefit", "material", "usage", "scene", "package", "trust"];
  const contentFacts = [
    ...selectFallbackCreationContentFacts(allocation?.descriptionFacts || [], 24, { categories: roleCategories }),
    ...selectFallbackCreationContentFacts(allocation?.sellingPointFacts || [], 24, { categories: roleCategories }),
  ];
  const referenceFacts = (Array.isArray(referenceImageRoles) ? referenceImageRoles : [])
    .filter((entry) => cleanString(entry?.role) !== "dimensions")
    .map((entry) => cleanString(entry?.note))
    .filter((note) => !hasDimensionReferenceSignal(note) && !hasDimensionSpecificationValue(note))
    .filter(Boolean);
  return uniqueCleanStrings([...contentFacts, ...referenceFacts]);
}

function buildCreationHeroInformationCoverageGuidance(allocation, referenceImageRoles = []) {
  const facts = [
    ...selectCreationDescriptionPriorityFacts(allocation.descriptionFacts, "hero"),
    ...collectCreationHeroCoverageFacts(allocation, referenceImageRoles),
  ];
  const coverage = formatCreationContentFacts(selectCreationPromptFacts(facts, { role: "hero" }), 420) || facts[0] || "";
  if (!coverage) {
    return "Keep the hero product-first and built from the supplied product identity alone.";
  }
  return `Build the hero hierarchy from these supplied facts: ${coverage}.`;
}

function buildCreationSkuItemFilenameToken(skuSubject = {}, index = 0, targetLanguage = {}) {
  const skuIndex = index + 1;
  const colorToken = formatCreationSkuItemColorNames(skuSubject, targetLanguage)
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return colorToken ? `sku-${skuIndex}-${colorToken}` : `sku-${skuIndex}`;
}

function getCreationInfographicRebuildSources(referenceImageRoles = []) {
  return (Array.isArray(referenceImageRoles) ? referenceImageRoles : [])
    .filter((entry) => entry?.filename && !isCreationSubjectReferenceRole(entry?.role))
    .map((entry) => ({
      index: Number(entry.index) || 0,
      filename: cleanString(entry.filename),
      role: cleanString(entry.role) || "other",
      roleLabel: cleanString(entry.roleLabel),
      rolePromptLabel: cleanString(entry.rolePromptLabel),
      promptInstruction: cleanString(entry.promptInstruction),
      note: cleanString(entry.note),
    }))
    .filter((entry) => entry.filename);
}

function buildCreationInfographicRebuildItems({
  sources = [],
  startIndex = 0,
  targetLanguage,
} = {}) {
  return sources.map((source, index) => {
    const slotIndex = startIndex + index + 1;
    const sourceTitle = cleanString(source.roleLabel || source.rolePromptLabel || source.role || source.filename);
    return {
      itemId: `${slotIndex}-infographic-rebuild-${index + 1}`,
      slotIndex,
      role: "infographic-rebuild",
      title: `信息图重构 - ${sourceTitle}`,
      filenameToken: `infographic-${slotIndex}`,
      marketingCopyLanguage: targetLanguage.value,
      sourceInfographic: source,
      prompt: buildCreationInfographicRebuildPrompt({ targetLanguage: targetLanguage.value }),
    };
  });
}

function buildCreationTargetLanguageTextGuidance(targetLanguage) {
  const language = CREATION_TARGET_LANGUAGE_PROMPT_NAMES[cleanString(targetLanguage?.value)] || "the selected language";
  return `CANVAS LANGUAGE: Use concise ${language} for new text outside the product or packaging; preserve existing subject text, brand/model names, numbers, and units. Translate supplied names, facts, and labels into that language before they appear as canvas text.`;
}

function buildCreationFinalTargetLanguageBoundary(targetLanguage, textPolicy = "", copyDirection = "") {
  if (cleanString(textPolicy).toLowerCase() === "none") {
    return "CANVAS TEXT: existing product markings only.";
  }
  const language = CREATION_TARGET_LANGUAGE_PROMPT_NAMES[cleanString(targetLanguage?.value)] || "the target language";
  return [
    `CANVAS TEXT: new text in ${language}; use concise source-grounded labels for supplied facts, features, specifications, and scene context.`,
    copyDirection,
    `Translate supplied source facts into ${language} before using them as canvas text; role titles, task names, filenames, and reference annotations are internal metadata, not canvas copy. Physical product and packaging text stays unchanged in its original language.`,
  ].filter(Boolean).join(" ");
}

function buildCreationCarouselCopyDirection(isUseScene) {
  const hierarchy = isUseScene
    ? "Render one prominent short headline with one or two smaller supporting lines. Explain the exact use, setting or supported buyer benefit shown in this frame."
    : "Render a short buyer-facing headline or a concise factual label for this frame, with brief supporting copy where useful.";
  return `${hierarchy} Use only facts supported for this frame, with any confirmed values and their applicable conditions together. Set the copy in high-contrast, mobile-readable type in open space outside the product and key action.`;
}

function collectCreationContentFactsByCategories(allocation, categories, maxCount = 4) {
  return uniqueCleanStrings([
    ...selectCreationContentFacts(allocation.descriptionFacts, categories, maxCount),
    ...selectCreationContentFacts(allocation.sellingPointFacts, categories, maxCount),
  ]).slice(0, maxCount);
}

function buildCreationSuiteSplitGuidance(role, slotIndex, totalCount) {
  return "";
}

function buildCreationCandidatePoolGuidance() {
  return "";
}

function buildCreationConversionIntentGuidance(intent = {}, role = "") {
  const objectionFocus = cleanString(intent.objectionFocus);
  const conversionGoal = cleanString(intent.conversionGoal);
  if (!conversionGoal && !objectionFocus) return "";
  if (role === "hero" && conversionGoal === "create instant product recognition and connect it to the primary purchase motivation") return "";
  return `Decision cue: ${conversionGoal || objectionFocus}.`;
}

function replaceCreationConversionIntentGuidance(prompt, intent = {}) {
  const basePrompt = cleanString(prompt)
    .replace(
      /\s*(?:CONVERSION INTENT:[\s\S]*?\.|Conversion intent:[\s\S]*?\.|Buyer goal:[\s\S]*?Decision cue:[\s\S]*?Use supplied product and reference evidence\.)/giu,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  return [basePrompt, buildCreationConversionIntentGuidance(intent)].filter(Boolean).join(" ");
}

function buildCreationAppendedConversionIntent(role, index, strategy = {}) {
  const motivations = Array.isArray(strategy.purchaseMotivations) ? strategy.purchaseMotivations : [];
  const objections = Array.isArray(strategy.purchaseObjections) ? strategy.purchaseObjections : [];
  const evidence = Array.isArray(strategy.evidenceBasis) ? strategy.evidenceBasis : [];
  let conversionGoal = "answer a distinct buyer decision question with supplied evidence";
  if (role === "sku") conversionGoal = "reduce variant and product-choice uncertainty";
  else if (role === "infographic-rebuild") conversionGoal = "preserve source facts while making the decision evidence easier to understand";
  else if (role === "hero") conversionGoal = "create instant product recognition and connect it to the primary purchase motivation";
  else if (["benefit", "usage-suggestion", "effect-comparison"].includes(role)) conversionGoal = "turn supplied product evidence into a clear buyer outcome";
  else if (role === "atmosphere") conversionGoal = "make the supported product benefit, real materials and dimensional effects tangible through text-free commercial CG";
  else if (["scene", "human-handheld", "human-wearable", "scene-fit-1", "scene-fit-2", "scene-fit-3"].includes(role)) conversionGoal = "help the buyer imagine a believable ownership or use moment";
  else if (["size-capacity-fit", "spec-table", "multi-angle", "product-detail", "ingredient-material", "craft-process"].includes(role)) conversionGoal = "reduce product, fit, specification, or quality uncertainty with factual evidence";
  else if (["series-showcase", "accessory-gift"].includes(role)) conversionGoal = "reduce choice and package-completeness uncertainty";
  return {
    audienceFocus: cleanString(strategy.targetAudience) || "buyers evaluating this product category",
    motivationFocus: motivations[index % Math.max(motivations.length, 1)] || "make a confident product choice",
    objectionFocus: objections[index % Math.max(objections.length, 1)] || "unclear product fit",
    conversionGoal,
    evidenceFocus: evidence[index % Math.max(evidence.length, 1)] || "use only supplied product and reference evidence",
  };
}

function collectCreationUsageReferenceFacts(referenceImageRoles = [], maxCount = 4) {
  return uniqueCleanStrings(
    referenceImageRoles
      .filter((entry) => entry.role === "usage" || CREATION_CHARGING_SIGNAL_RE.test(entry.note))
      .map((entry) => entry.note),
  ).slice(0, maxCount);
}

function buildCreationUseSceneOpportunityInstruction(role, allocation, referenceImageRoles = []) {
  const usageFacts = [
    ...collectCreationContentFactsByCategories(allocation, ["usage", "scene"], 5),
    ...collectCreationUsageReferenceFacts(referenceImageRoles, 4),
  ];
  const chargingFacts = uniqueCleanStrings(usageFacts.filter((fact) => CREATION_CHARGING_SIGNAL_RE.test(fact)));
  const chargingCue = formatCreationContentFacts(chargingFacts);
  if (!chargingCue) {
    return "";
  }

  if (role === "scene") {
    return `Use context: show a grounded charging or connection moment. Source cues: ${chargingCue}.`;
  }
  if (role === "usage-suggestion") {
    return `Selling-point cue: connect charging or connection ease to a buyer payoff with source evidence. Cues: ${chargingCue}.`;
  }
  return "";
}

const CREATION_ROLE_VISUAL_DIRECTION_VARIANTS = {
  hero: [
    "Visual format: one large product view with deliberate negative space and one concise main buying reason, legible at thumbnail size.",
    "Visual format: full-bleed product hero in a relevant environment, directional light and one restrained headline zone.",
    "Visual format: sculptural studio product photograph with clear material separation and a simple asymmetric hierarchy.",
  ],
  benefit: [
    "Visual format: one product-led use photograph where the visible action communicates a concrete buyer benefit.",
    "Visual format: over-the-shoulder use scene with a clear product interaction.",
    "Visual format: wide environmental photograph with the product and hands sharp, expressing one recognizable buyer need.",
  ],
  scene: [
    "Visual format: one immersive environmental use photograph with a concrete action and true product scale.",
    "Visual format: eye-level working scene where product placement, interaction and real shadows explain the use.",
    "Visual format: a candid lifestyle use moment with environmental depth and one clear product action.",
  ],
  "multi-angle": [
    "Visual format: text-free studio sheet of reference-supported views, with detail crops for surfaces that lack another reliable angle.",
    "Visual format: text-free separated product views on one seamless backdrop, each view the same scale and showing the complete sellable unit.",
    "Visual format: text-free catalog sheet of observed product surfaces and detail crops, with generous spacing between views.",
  ],
  atmosphere: [
    "Visual format: text-free sculptural commercial CG product render, material-specific reflections, shaped light, contact shadows and spatial interaction with the supported function effect.",
    "Visual format: text-free commercial CG product render at a reference-supported angle, dimensional edge light, coherent reflected depth and a visibly readable supported benefit.",
    "Visual format: text-free close commercial CG product render with one complete product, tactile surface response, volumetric depth and source-grounded functional effects where confirmed.",
  ],
  "product-detail": [
    "Visual format: two tight macro crops of the same surface from different angles with a small locator inset and concise labels.",
    "Visual format: two stacked macro bands with a whole-product locator and short factual labels.",
    "Visual format: one large macro crop plus one small product locator inset and a concise evidence label.",
  ],
  "brand-story": [
    "Visual format: one premium lifestyle use moment with visible hand or partial-body interaction, warm window light, and one small mood or detail inset.",
    "Visual format: a calm editorial ownership moment where the product is picked up, worn, carried, opened, or used.",
    "Visual format: a bright interior use moment with an observable active product state, relevant body area, and a small context inset.",
  ],
  "size-capacity-fit": [
    "Visual format: clean technical measurement diagram on a plain background.",
    "Visual format: product photographed against a gridded light background with dimension arrows drawn at 45 degrees.",
    "Visual format: product beside a silhouette scale reference on a plain seamless background, with measurements stacked in one column.",
  ],
  "effect-comparison": [
    "Visual format: one intact product with a source-grounded visible functional effect in a unified composition.",
    "Visual format: cinematic product rendering with explanatory effect or flow cues appropriate to the assigned function and minimal copy.",
    "Visual format: product-centered functional visualization whose action, effect or spatial relationship makes the supported benefit immediately readable.",
  ],
  "scene-fit-1": [
    "Visual format: environment-fit photograph showing the product in its real working position at true scale, with a small environment detail.",
    "Visual format: product in functional context at eye level, natural light, and scale established by the setting.",
    "Visual format: low-angle working-position photograph with product-environment interaction and one supporting detail window.",
  ],
  "scene-fit-2": [
    "Visual format: hands-only concrete action close-up with a small operation detail inset.",
    "Visual format: hands-only overhead close-up catching one real operation mid-motion.",
    "Visual format: hands-only side close-up from a low angle, one hand using or adjusting the product and one supporting detail window.",
  ],
  "scene-fit-3": [
    "Visual format: wide contextual use photograph with the product active and recognizable inside the environment, plus a small context inset.",
    "Visual format: wide establishing shot at dawn in cool light, with a user or relevant body area performing the assigned action.",
    "Visual format: wide environmental use moment under overcast light or a different season, with the product integrated into the activity and a supporting detail window.",
  ],
  "accessory-gift": [
    "Visual format: top-down flat lay on a clean surface.",
    "Visual format: top-down flat lay on a textured neutral surface with items spaced on a loose grid.",
    "Visual format: flat lay shot from 45 degrees with items arranged in a fan and shadows falling away from camera.",
  ],
  "series-showcase": [
    "Visual format: evenly spaced lineup on one unified backdrop with short variant labels.",
    "Visual format: staggered lineup on one backdrop with each variant stepped slightly forward and a short label beneath it.",
    "Visual format: grid of variant squares on one backdrop, each labelled, with identical light across every cell.",
  ],
  "after-sales": [
    "Visual format: two-panel photographic before-and-after comparison led by the product and hands, with short before/after labels and one locator detail.",
    "Visual format: two-panel before-and-after from the same tripod position and light, with concise evidence labels beside the relevant body area and product.",
    "Visual format: three-panel left-to-right sequence at one distance, with short captions and a small product detail inset.",
  ],
  "usage-suggestion": [
    "Visual format: annotated selling-point infographic with 3-5 short labels, callout lines, and small evidence panels around the intact product.",
    "Visual format: numbered benefit layout with 3-4 supplied reasons, a main product photo, and one small supporting thumbnail beside each reason.",
    "Visual format: one annotated product photograph with compact labels, feature icons, and 2-3 circular close-up insets connected to visible evidence.",
  ],
  "human-handheld": [
    "Visual format: close handheld photograph with the product nearest the lens, hands sharp, and a small use-detail inset.",
    "Visual format: close handheld frame at chest height with the product sharp, relevant body area, and a concise handling label.",
    "Visual format: over-the-shoulder handheld frame with hands and product in the foreground and one supporting detail window.",
  ],
  "human-wearable": [
    "Visual format: cropped lifestyle photograph showing the product on the relevant body area, with a small fit or scale inset.",
    "Visual format: three-quarter body crop during the product's actual action, product sharp, background secondary, and one concise fit label.",
    "Visual format: partial-body frame in a real setting under soft directional light, with a supporting scale or carrying detail.",
  ],
  "spec-table": [
    "Visual format: product-anchored specification diagram with aligned value cards and a small locator detail.",
    "Visual format: specification table beside the product with thin rules, aligned values, and a compact evidence inset.",
    "Visual format: product at the top with specification chips in a two-column list and one small scale or interface detail.",
  ],
  "craft-process": [
    "Visual format: horizontal step-sequence photo strip with short labels and a small finished-product inset.",
    "Visual format: vertical step sequence with a thin connector line and compact material or tool callouts.",
    "Visual format: four-square grid of process stages with identical crop and light, plus a short quality summary band.",
  ],
  "ingredient-material": [
    "Visual format: material swatch board with the product centered, 2-4 labeled swatches, and a texture close-up.",
    "Visual format: material swatches pinned in a loose arc with the product at the centre and concise composition labels.",
    "Visual format: swatch board shot from a low angle with shallow depth, the product on the nearest swatch, and one macro inset.",
  ],
};

const CREATION_PERSON_LED_ROLE_DROP_ORDER = Object.freeze([
  "human-wearable",
  "human-handheld",
  "after-sales",
  "benefit",
]);

const CREATION_PERSON_ROLE_REPLACEMENTS = Object.freeze(["structure-cutaway"]);

const CREATION_PERSON_ROLE_BUDGET_BY_PREFIX = Object.freeze({
  C01: 5,
  C02: 5,
  C03: 5,
  C09: 4,
  C06: 3,
  C07: 3,
  C16: 3,
  C17: 2,
  C04: 3,
  C05: 3,
  C08: 3,
  C10: 3,
  C11: 3,
  C12: 3,
  C13: 3,
  C14: 3,
  C15: 3,
  C18: 3,
  C19: 3,
});

const CREATION_PERSON_ROLE_BUDGET_BY_TEMPLATE = Object.freeze({
  apparel: 5,
  beauty: 5,
  electronics: 3,
  home: 3,
  food: 3,
  general: 5,
});

const CREATION_PERSON_ROLE_BUDGET_DEFAULT = 5;

function getCreationPersonRoleBudget(industryTemplate) {
  const budget = CREATION_PERSON_ROLE_BUDGET_BY_PREFIX[industryTemplate?.profileKey] ??
    CREATION_PERSON_ROLE_BUDGET_BY_TEMPLATE[industryTemplate?.value];
  return Number.isFinite(budget) ? budget : CREATION_PERSON_ROLE_BUDGET_DEFAULT;
}

const CREATION_PERSON_UNSUITABLE_TEMPLATES = new Set(["C04", "C07", "C11", "C16", "C17", "C18"]);

const CREATION_PERSON_UNSUITABLE_PATTERN = /(笼|柜|桌|椅|床|沙发|货架|机柜|冰箱|洗衣机|空调|热水器|水槽|马桶|浴缸|围栏|棚|梯|机床|发电机|锅炉|管道|泵|展架|展柜|货架)/u;

function isCreationPersonSuitable({ productName, productDescription, industryTemplate } = {}) {
  const text = `${cleanString(productName)} ${cleanString(productDescription)}`;
  if (CREATION_PERSON_UNSUITABLE_PATTERN.test(text)) return false;
  if (CREATION_PERSON_UNSUITABLE_TEMPLATES.has(industryTemplate?.profileKey)) return false;
  return true;
}

const CREATION_NO_INVENTION_RULES = [
  {
    role: "accessory-gift",
    signal: /(清单|包含|内含|配件|附件|套装|赠品|礼盒|包装|included|includes|package|contents|accessor)/iu,
    clause: "Use the confirmed visible package contents, accessories, gifts, packaging, and stated quantities only.",
  },
  {
    role: "usage-suggestion",
    signal: /(卖点|功能|操作|使用|安装|清洁|保养|充电|use|setup|operation|clean|charge)/iu,
    clause: "Label the supplied selling points; when none are supplied, use factual product text only.",
  },
  {
    role: "effect-comparison",
    signal: /(功能|效果|性能|模式|档位|机制|升温|加热|function|feature|mode|performance|mechanism)/iu,
    clause: "Show mechanisms visible in the references and use supplied performance facts, with internal structure and part count matching the evidence.",
  },
  {
    role: "craft-process",
    signal: /(工艺|做工|材质|面料|缝|组装|生产|结构|craft|stitch|assembly|manufactur)/iu,
    clause: "Show visible construction details and supplied manufacturing or assembly steps.",
  },
  {
    role: "ingredient-material",
    signal: /(材质|面料|成分|材料|配方|material|fabric|composition|ingredient)/iu,
    clause: "Name materials and composition stated in the supplied facts.",
  },
];

const CREATION_CATEGORY_DETAIL_ROLES = new Set(["product-detail", "scene", "usage-suggestion"]);

function buildCreationCategoryDetailLine(industryTemplate, roleValue) {
  if (!CREATION_CATEGORY_DETAIL_ROLES.has(cleanString(roleValue))) return "";
  const focus = getCreationCategoryDetailFocus(industryTemplate?.value, { detailLimit: 3, contextLimit: 0 });
  const detail = Array.isArray(focus?.detail) ? focus.detail.filter(Boolean) : [];
  return detail.length > 0 ? `Detail: ${detail.join("、")}.` : "";
}

function buildCreationNoInventionGuard(roleValue, factText) {
  const role = cleanString(roleValue);
  const rule = CREATION_NO_INVENTION_RULES.find((entry) => entry.role === role);
  if (!rule) return "";
  return rule.signal.test(factText) ? "" : rule.clause;
}

function applyCreationPersonSuitability(items, suitable) {
  if (suitable || !Array.isArray(items) || items.length === 0) return items;
  const presentRoles = new Set(items.map((item) => cleanString(item.role)));
  if (!presentRoles.has("human-handheld")) return items;
  const definition = getCreationPlatformImageType("structure-cutaway");
  if (!definition || presentRoles.has(cleanString(definition.role))) return items;
  return items.map((item) => {
    if (cleanString(item.role) !== "human-handheld") return item;
    return {
      ...item,
      slotKey: `${item.slotKey}-structure-cutaway`,
      itemId: `${item.itemId || item.slotKey}-structure-cutaway`,
      imageType: "structure-cutaway",
      imageTypeLabel: definition.imageTypeLabel,
      role: definition.role,
      composition: definition.composition,
      textPolicy: definition.textPolicy,
      scenePolicy: definition.scenePolicy,
      logoPolicy: definition.logoPolicy,
      constraints: [],
      required: false,
      recommendationSource: "person-suitability",
    };
  });
}

function applyCreationPersonRoleBudget(items, industryTemplate) {
  if (!Array.isArray(items) || items.length === 0) return items;
  const budget = getCreationPersonRoleBudget(industryTemplate);
  const presentRoles = new Set(items.map((item) => cleanString(item.role)));
  let personCount = items.filter((item) => CREATION_PERSON_LED_ROLE_DROP_ORDER.includes(cleanString(item.role))).length;
  if (personCount <= budget) return items;

  const replacements = CREATION_PERSON_ROLE_REPLACEMENTS.filter((imageType) => {
    const definition = getCreationPlatformImageType(imageType);
    return definition && !presentRoles.has(cleanString(definition.role));
  });

  const next = [...items];
  for (const role of CREATION_PERSON_LED_ROLE_DROP_ORDER) {
    if (personCount <= budget) break;
    const index = next.findIndex((item) => cleanString(item.role) === role && item.required !== true);
    if (index < 0) continue;
    const imageType = replacements.shift();
    if (!imageType) break;
    const definition = getCreationPlatformImageType(imageType);
    if (!definition) break;
    const base = next[index];
    next[index] = {
      ...base,
      slotKey: `${base.slotKey}-${imageType}`,
      itemId: `${base.itemId || base.slotKey}-${imageType}`,
      imageType,
      imageTypeLabel: definition.imageTypeLabel,
      role: definition.role,
      composition: definition.composition,
      textPolicy: definition.textPolicy,
      scenePolicy: definition.scenePolicy,
      logoPolicy: definition.logoPolicy,
      constraints: [],
      required: false,
      recommendationSource: "category-person-budget",
    };
    presentRoles.add(cleanString(definition.role));
    personCount -= 1;
  }
  return next;
}

const CREATION_ROLE_LOOK_BIAS = {
  hero: "Look: information-rich ecommerce hierarchy, dominant product, contextual background, circular scene insets, compact feature footer.",
  benefit: "Look: warm ambient light, relaxed subject, softly blurred room.",
  scene: "Look: information-rich scenario collage, clear scene separation, natural light, compact labels.",
  "multi-angle": "Look: structured inspection layout, even soft light, consistent scale, clear detail zones.",
  atmosphere: "Look: commercial CG volume, material-specific highlights, shaped key and rim light, contact shadows and coherent reflections.",
  "product-detail": "Look: raking side light across surfaces, extreme close range, no full-product view.",
  "brand-story": "Look: warm window light, lived-in styling, visible human interaction, shallow depth, generous negative space.",
  "size-capacity-fit": "Look: technical diagram clarity, thin uniform line weights, neutral field.",
  "effect-comparison": "Look: product-led functional visualization, clear effect-to-benefit relationship, source-grounded explanatory overlays.",
  "scene-fit-1": "Look: environment dominant, product small but sharp, natural window light.",
  "scene-fit-2": "Look: hands in frame, warm skin light, shallow depth on the action.",
  "scene-fit-3": "Look: wide frame, atmospheric depth, product small in the near foreground.",
  "accessory-gift": "Look: top-down flat lay, even soft light, generous spacing between items.",
  "series-showcase": "Look: identical framing per variant, one light setup, neutral backdrop.",
  "after-sales": "Look: matched camera position and light across panels, realistic not idealized.",
  "usage-suggestion": "Look: dense ecommerce infographic hierarchy, clear label zones, evidence insets, restrained palette.",
  "human-handheld": "Look: natural handheld framing, product sharp, background soft.",
  "human-wearable": "Look: full-body lifestyle, natural daylight, real environment.",
  "spec-table": "Look: clean technical layout, aligned values, thin rules.",
  "craft-process": "Look: consistent crop and light per step, hands or tools in frame.",
  "ingredient-material": "Look: tactile macro surface, raking light, shallow depth.",
};

const CREATION_SITUATION_POOLS = Object.freeze({
  place: [
    "a sunlit kitchen counter",
    "a wooden desk beside a window",
    "an outdoor cafe table",
    "a tiled bathroom shelf",
    "a car passenger seat",
    "a park bench under trees",
    "a bare studio plinth",
    "a hotel nightstand",
    "a workshop bench with tools",
    "a balcony with plants",
    "a living-room rug in daylight",
    "a packed travel bag on the floor",
  ],
  time: ["early morning", "midday", "late afternoon", "golden hour", "blue hour", "warm lamp lit night"],
  camera: ["eye level", "slightly above", "low angle", "close and personal", "wide and environmental"],
});

const CREATION_SITUATION_ROLES = new Set([
  "scene",
  "human-handheld",
  "human-wearable",
  "brand-story",
]);

function buildCreationSituationLine(roleValue, ordinal, seed, scenePresets) {
  const role = cleanString(roleValue);
  if (!CREATION_SITUATION_ROLES.has(role)) return "";
  const presets = scenePresets || CREATION_SITUATION_POOLS;
  const base = Math.abs(Number(seed) || 0);
  const index = Math.abs(Number(ordinal) || 0);
  const pick = (pool, offset) => (pool && pool.length ? pool[(base + index + offset * 3) % pool.length] : "");
  const place = pick(presets.places, 0);
  const time = pick(presets.times, 1);
  const camera = pick(presets.cameras, 3);
  return `Situation: ${[place, time, camera ? `camera ${camera}` : ""].filter(Boolean).join(", ")}.`;
}

const CREATION_ROLE_LOOK_BIAS_SUPPRESSED = new Set(["hero", "scene", "product-detail"]);

function getCreationRoleLookBias(roleValue) {
  const role = cleanString(roleValue);
  if (CREATION_ROLE_LOOK_BIAS_SUPPRESSED.has(role)) return "";
  return CREATION_ROLE_LOOK_BIAS[role] || "";
}

const CREATION_ROLE_MIX_ALTERNATES = Object.freeze(["structure-cutaway"]);

const CREATION_ROLE_MIX_PROTECTED_ROLES = new Set([
  "hero",
  "size-capacity-fit",
  "spec-table",
  "product-detail",
  "scene",
  "multi-angle",
]);

function applyCreationRoleMixVariation(items, seed) {
  if (!Array.isArray(items) || items.length === 0) return items;
  if (seed == null) return items;
  const base = Math.abs(Number(seed) || 0);
  const presentRoles = new Set(items.map((item) => cleanString(item.role)));
  const candidates = CREATION_ROLE_MIX_ALTERNATES.filter((imageType) => {
    const definition = getCreationPlatformImageType(imageType);
    return definition && !presentRoles.has(cleanString(definition.role));
  });
  if (candidates.length === 0) return items;

  const next = [...items];
  const swappable = next
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !CREATION_ROLE_MIX_PROTECTED_ROLES.has(cleanString(item.role)) && item.required !== true);

  const wanted = Math.min(candidates.length, base % (candidates.length + 1));
  let applied = 0;
  for (let step = 0; step < candidates.length && applied < wanted; step += 1) {
    const imageType = candidates[step];
    const definition = getCreationPlatformImageType(imageType);
    if (!definition) continue;
    const target = swappable[(base + step * 5) % swappable.length];
    if (!target) continue;
    if (presentRoles.has(cleanString(definition.role))) continue;
    const slot = next[target.index];
    next[target.index] = {
      ...slot,
      slotKey: `${slot.slotKey}-${imageType}`,
      itemId: `${slot.itemId || slot.slotKey}-${imageType}`,
      imageType,
      imageTypeLabel: definition.imageTypeLabel,
      role: definition.role,
      composition: definition.composition,
      textPolicy: definition.textPolicy,
      scenePolicy: definition.scenePolicy,
      logoPolicy: definition.logoPolicy,
      constraints: [],
      required: false,
      recommendationSource: "role-mix-variation",
    };
    presentRoles.add(cleanString(definition.role));
    applied += 1;
  }
  return next;
}

function hashCreationVariantSeed(value) {
  const text = String(value ?? "");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getCreationRoleVisualDirection(roleValue, ordinal = 0, seed = 0) {
  const variants = CREATION_ROLE_VISUAL_DIRECTION_VARIANTS[cleanString(roleValue)];
  if (!Array.isArray(variants) || variants.length === 0) return "";
  const offset = Math.abs(Number(seed) || 0) + Math.abs(Number(ordinal) || 0);
  return variants[offset % variants.length] || "";
}

const CREATION_SCENE_FIT_FALLBACK_SETTINGS = [
  "the setting where this product's main function is used most often",
  "a second real setting implied by this product's function or buyer, different from the first",
  "a seasonal, gifting, or special-occasion moment that genuinely fits this product",
];
const CREATION_GROUNDED_DIVERGENCE_GUIDANCE =
  "Creative range: extend ideas from this product's own category, function, visible features, and likely buyer; every added prop, person, setting, or line of text serves that product's real use. Keep interactions physically plausible for the product's structure, scale and use conditions; use only confirmed environmental and protective capabilities.";

const CREATION_DIVERGENCE_ROLES = new Set([
  "scene",
  "scene-fit-1",
  "scene-fit-2",
  "scene-fit-3",
  "human-handheld",
  "human-wearable",
  "brand-story",
]);
const CREATION_SCENE_FIT_SHOTS = [
  "Shot: active working-position photograph; the product is being used or operated in its real environment, with hands, a partial body, or an observable working state proving the action and scale.",
  "Shot: hands-only action close-up; hands and forearms use the product mid-action, with the face outside the frame.",
  "Shot: wide establishing view at a different time of day, weather, or season, with a small human figure and the product clearly readable in the foreground.",
];

function buildCreationSceneFitAssignment(role, allocation) {
  const match = /^scene-fit-(\d)$/.exec(cleanString(role));
  if (!match) return "";
  const index = Number(match[1]) - 1;
  const sceneFacts = collectCreationContentFactsByCategories(allocation, ["scene"], 6);
  const setting = sceneFacts[index] || CREATION_SCENE_FIT_FALLBACK_SETTINGS[index];
  return setting
    ? `Setting: ${trimTerminalSentencePunctuation(setting)}.`
    : "";
}

function buildCreationDynamicSceneRoleInstruction(roleValue) {
  const role = cleanString(roleValue);
  if (role === "brand-story") {
    return "Dynamic brand-story requirement: show a real ownership or use moment with visible interaction, a supporting environment, and one small detail or mood inset when useful. Brand feeling comes from the person, place, and action.";
  }
  if (role === "scene-fit-1") {
    return "Dynamic environment-fit requirement: show the product in its working position with visible interaction or active state, true scale, and a supporting environment detail that proves where it belongs.";
  }
  if (role === "scene-fit-2") {
    return "Dynamic action-fit requirement: capture one concrete operation mid-action with hands or the relevant partial body, plus a close detail that makes the operation easy to understand.";
  }
  if (role === "scene-fit-3") {
    return "Dynamic context-fit requirement: show a wide real ownership or use moment with the product active, a clear user-environment relationship, and one smaller contextual scene or detail when it improves understanding.";
  }
  if (role === "scene") {
    return "Dynamic use requirement: make the product part of a real action or ownership moment with visible interaction, supported by concise scene or detail evidence.";
  }
  return "";
}

function getCreationItemRoleDefinition(roleValue = "") {
  const normalized = cleanString(roleValue);
  return CREATION_ITEM_ROLES.find((role) => role.role === normalized) || null;
}

function getCreationCoverageTargetRoles(sourceRole = "") {
  return CREATION_REFERENCE_COVERAGE_ROLE_TARGETS[cleanString(sourceRole)] || [];
}

function getCreationCoverageReferenceSources(referenceImageRoles = []) {
  return (Array.isArray(referenceImageRoles) ? referenceImageRoles : [])
    .filter((entry) => getCreationCoverageTargetRoles(entry?.role).length > 0)
    .map((entry) => ({
      index: Number(entry.index) || 0,
      filename: cleanString(entry.filename),
      role: cleanString(entry.role),
      roleLabel: cleanString(entry.roleLabel),
      rolePromptLabel: cleanString(entry.rolePromptLabel),
      promptInstruction: cleanString(entry.promptInstruction),
      note: cleanString(entry.note),
    }))
    .filter((entry) => entry.filename);
}

function findCreationCoverageReplacementIndex(roleValues = [], protectedRoles = new Set()) {
  for (const role of CREATION_COVERAGE_REPLACEMENT_PRIORITY) {
    const index = roleValues.findIndex((value) => value === role && !protectedRoles.has(value));
    if (index >= 0) {
      return index;
    }
  }

  for (let index = roleValues.length - 1; index >= 0; index -= 1) {
    const role = roleValues[index];
    if (role && !protectedRoles.has(role)) {
      return index;
    }
  }

  return -1;
}

function applyCreationReferenceCoverageRolePlan(plannedRoles = [], referenceImageRoles = []) {
  const roleValues = plannedRoles.map((role) => role.role).filter(Boolean);
  const requiredSourceRoles = [
    ...new Set(
      getCreationCoverageReferenceSources(referenceImageRoles)
        .map((source) => source.role)
        .filter((role) => CREATION_REQUIRED_REFERENCE_COVERAGE_ROLES.has(role)),
    ),
  ];
  const protectedRoles = new Set(["hero"]);

  requiredSourceRoles.forEach((sourceRole) => {
    const targetRoles = getCreationCoverageTargetRoles(sourceRole);
    if (targetRoles.some((role) => roleValues.includes(role))) {
      return;
    }

    const preferredRole = targetRoles.find((role) => getCreationItemRoleDefinition(role));
    if (!preferredRole || roleValues.includes(preferredRole)) {
      return;
    }

    const replacementIndex = findCreationCoverageReplacementIndex(roleValues, protectedRoles);
    if (replacementIndex >= 0) {
      roleValues[replacementIndex] = preferredRole;
    }
  });

  return roleValues.map(getCreationItemRoleDefinition).filter(Boolean);
}

function buildCreationReferenceCoveragePlan(plannedRoles = [], referenceImageRoles = []) {
  const roleSet = new Set(plannedRoles.map((role) => role.role));
  const coverageByRole = new Map(plannedRoles.map((role) => [role.role, []]));
  const unassignedSources = [];

  getCreationCoverageReferenceSources(referenceImageRoles).forEach((source) => {
    const targetRoles = getCreationCoverageTargetRoles(source.role).filter((role) => roleSet.has(role));
    if (targetRoles.length === 0) {
      unassignedSources.push(source);
      return;
    }

    targetRoles.forEach((role) => {
      coverageByRole.get(role)?.push(source);
    });
  });

  return { coverageByRole, unassignedSources };
}

function formatCreationReferenceCoverageSource(source = {}, options = {}) {
  const filename = cleanString(source.filename);
  const label = cleanString(source.rolePromptLabel || source.roleLabel || source.role || "supporting reference");
  const role = cleanString(source.role);
  const rawNote = cleanString(source.note);
  const note =
    role === "dimensions" && cleanString(options.dimensionSpecSummary)
      ? "dimension values are carried by the dedicated specification line above"
      : role === "package" && (hasDimensionReferenceSignal(rawNote) || hasDimensionSpecificationValue(rawNote))
        ? "package/list content reference; ignore size, weight, hook, or specification values for this non-dimension role"
        : rawNote;
  const roleText = [role, label].filter(Boolean).join(" / ");
  return `${filename}${roleText ? ` (${roleText})` : ""}${note ? `: ${note}` : ""}`;
}

function buildCreationReferenceCoverageSummary(sources = [], options = {}) {
  if (!sources.length) {
    return "";
  }
  return `Carries reference coverage: ${sources.map((source) => formatCreationReferenceCoverageSource(source, options)).join("; ")}.`;
}

function buildCreationReferenceCoverageWarnings(role = "", sources = [], coveragePlan = {}) {
  const warnings = [];
  const roleValue = cleanString(role);
  if (!sources.length && Array.isArray(coveragePlan.unassignedSources)) {
    const missed = coveragePlan.unassignedSources.filter((source) =>
      getCreationCoverageTargetRoles(source.role).includes(roleValue),
    );
    if (missed.length > 0) {
      warnings.push(`No available ${roleValue} slot could carry ${missed.map((source) => source.filename).join(", ")}.`);
    }
  }
  return warnings;
}

function buildCreationReferenceCoverageSourceInstruction(source = {}, itemRole = "") {
  const role = cleanString(source.role);
  const filename = cleanString(source.filename);
  if (role === "scene" && cleanString(itemRole) !== "scene") {
    return `Use scene source ${filename} for environment and activity cues; create a fresh pose, camera angle, and moment around the current product.`;
  }
  if (role === "scene") {
    return `Use scene source ${filename} for environment, action, placement, angle, scale, and spatial relationships; recompose around the current product.`;
  }
  if (role === "usage") {
    return `Use usage source ${filename} for supplied setup, operation, charging, connection, care, and buyer payoff facts.`;
  }
  return "";
}

function buildCreationReferenceCoveragePromptInstruction(sources = [], options = {}) {
  if (!sources.length) {
    return "";
  }

  const sourceLines = sources
    .map((source) => formatCreationReferenceCoverageSource(options.referenceIndexes && !options.referenceIndexes.includes(Number(source.index))
      ? { ...source, filename: "Verified " + source.role + " facts" } : source, options))
    .join("; ");
  const sourceInstructions = sources
    .map((source) => options.referenceIndexes && source.role === "scene"
      ? "Use verified scene facts as context only; create a distinct supported action, product pose, camera and framing. Do not copy the source canvas or repeat the same interaction."
      : options.referenceIndexes && source.role === "usage"
        ? "Use verified setup, operation, charging, connection, care and buyer payoff facts; the source layout is not an output template."
        : buildCreationReferenceCoverageSourceInstruction(source, options.role))
    .filter(Boolean)
    .join(" ");
  return [
    `Reference coverage: ${sourceLines}.`,
    sourceInstructions,
    "Use assigned source facts and scene relationships; translate concise surrounding labels into the target language and keep physical product or packaging text unchanged.",
  ].filter(Boolean).join(" ");
}

function normalizeCreationPlanOverrideEntry(entry = {}) {
  const slotIndex = Number.parseInt(cleanString(entry?.slotIndex), 10);
  const itemId = cleanString(entry?.itemId || entry?.id);
  const role = cleanString(entry?.role || entry?.value);
  const prompt = cleanString(entry?.prompt || entry?.promptOverride);
  const marketingCopy = cleanString(entry?.marketingCopy || entry?.copy || entry?.marketingCopyOverride);
  const title = cleanString(entry?.title);

  if (!itemId && !role && !Number.isFinite(slotIndex)) {
    return null;
  }

  if (!prompt && !marketingCopy && !title) {
    return null;
  }

  return {
    itemId,
    role,
    slotIndex: Number.isFinite(slotIndex) ? slotIndex : 0,
    prompt,
    marketingCopy,
    title,
  };
}

export function normalizeCreationPlanOverrides(value) {
  let entries = value;
  if (typeof value === "string") {
    try {
      entries = JSON.parse(value);
    } catch (_error) {
      entries = [];
    }
  }

  if (!Array.isArray(entries)) {
    return [];
  }

  return entries.map(normalizeCreationPlanOverrideEntry).filter(Boolean);
}

function getCreationEffectivePlanByteLength(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? {});
  return new TextEncoder().encode(text).byteLength;
}

function hasCreationBlockingConstraints(value = {}) {
  return Array.isArray(value.constraints) && value.constraints.some((constraint) => constraint.level === "blocking");
}

function getCreationSubmittedCanonicalSlot(profile = {}, item = {}, index = 0) {
  if (cleanString(item.itemKind) !== "carousel") return null;
  const slots = Array.isArray(profile.slots) ? profile.slots : [];
  const explicitSlot = slots.find((slot) => slot.slotKey === cleanString(item.slotKey || item.itemId));
  if (hasCreationBlockingConstraints(explicitSlot)) return explicitSlot;
  const sourceIndex = Number(item.marketingAssignment?.sourceIndex);
  const positionalSlot = slots[Number.isInteger(sourceIndex) && sourceIndex > 0 ? sourceIndex - 1 : index];
  return hasCreationBlockingConstraints(positionalSlot) ? positionalSlot : null;
}

function normalizeCreationSubmittedEffectiveAudienceStrategy(value, profile = {}) {
  const normalized = normalizeCreationAudienceStrategy(value, { defaultSource: "platform-default" });
  if (Object.keys(normalized).length === 0) return null;
  const rawProvenance = value?.provenance && typeof value.provenance === "object" && !Array.isArray(value.provenance) ? value.provenance : {};
  const provenance = {};
  for (const field of ["targetAudience", "purchaseMotivations", "purchaseObjections", "desiredOutcome", "evidenceBasis"]) if (cleanString(rawProvenance[field])) provenance[field] = cleanString(rawProvenance[field]);
  return { ...normalized, marketingContext: structuredClone(profile.marketingContext || {}), provenance };
}

function creationConversionIntentWasSanitized(value = {}, normalized = null) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return [["audienceFocus", "audience_focus"], ["motivationFocus", "motivation_focus"], ["objectionFocus", "objection_focus"], ["conversionGoal", "conversion_goal"], ["evidenceFocus", "evidence_focus"]].some(([camel, snake]) => cleanString(source[camel] || source[snake]) !== cleanString(normalized?.[camel]));
}

function parseCreationEffectivePlanSnapshot(value, input = {}) {
  if (!hasCreationInputValue(value)) return null;
  if (getCreationEffectivePlanByteLength(value) > MAX_CREATION_EFFECTIVE_PLAN_BYTES) {
    throw new Error("提交的冻结计划过大，请重新生成套图计划后再试。");
  }
  let source = value;
  if (typeof value === "string") {
    try {
      source = JSON.parse(value);
    } catch (_error) {
      throw new Error("提交的冻结计划不是有效 JSON。");
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new Error("提交的冻结计划格式无效。");
  }
  const normalizedPlatform = normalizeCreationPlatform(source.platform || source.platformPolicyId || source.platform_policy_id || input.platform || DEFAULT_CREATION_PLATFORM);
  const canonicalProfile = getCreationPlatformProfile(normalizedPlatform.value);
  const sourceItems = Array.isArray(source.items) ? source.items : [];
  if (sourceItems.length === 0 || sourceItems.length > MAX_CREATION_EFFECTIVE_PLAN_ITEMS) {
    throw new Error(`提交的冻结计划项数量必须在 1 到 ${MAX_CREATION_EFFECTIVE_PLAN_ITEMS} 之间。`);
  }
  const items = sourceItems.map((rawItem, index) => {
    const item = rawItem && typeof rawItem === "object" && !Array.isArray(rawItem) ? structuredClone(rawItem) : {};
    const requiredTextFields = ["itemId", "prompt", "ratio", "resolutionTier", "targetLanguage"];
    for (const field of requiredTextFields) {
      if (!cleanString(item[field])) {
        throw new Error(`冻结计划项 ${index + 1} 缺少 ${field}。`);
      }
      item[field] = cleanString(item[field]);
    }
    item.slotIndex = index + 1;
    item.itemKind = cleanString(item.itemKind) || "carousel";
    item.enabled = true;
    delete item.effectivePlan;
    delete item.effective_plan;
    const rawConversionIntent = item.conversionIntent || item.conversion_intent;
    const conversionIntent = normalizeCreationConversionIntent(rawConversionIntent);
    const conversionIntentChanged = creationConversionIntentWasSanitized(rawConversionIntent, conversionIntent);
    delete item.conversion_intent;
    if (conversionIntent) {
      item.conversionIntent = conversionIntent;
      if (conversionIntentChanged) item.prompt = replaceCreationConversionIntentGuidance(item.prompt, conversionIntent);
    } else {
      delete item.conversionIntent;
      if (conversionIntentChanged) item.prompt = replaceCreationConversionIntentGuidance(item.prompt);
    }
    const canonicalSlot = getCreationSubmittedCanonicalSlot(canonicalProfile, item, index);
    if (canonicalSlot) {
      item.slotKey = canonicalSlot.slotKey;
      item.imageType = canonicalSlot.imageType;
      item.imageTypeLabel = canonicalSlot.imageTypeLabel;
      item.role = canonicalSlot.role;
      item.required = canonicalSlot.required;
      item.advisory = canonicalSlot.advisory;
      item.constraints = structuredClone(canonicalSlot.constraints || []);
      item.sourceIds = structuredClone(canonicalSlot.sourceIds || []);
    } else {
      const imageTypeDefinition = getCreationPlatformImageType(item.imageType);
      item.constraints = imageTypeDefinition ? structuredClone(imageTypeDefinition.constraints || []) : [];
    }
    return item;
  });
  const validation = validateCreationPlatformPlan({ items });
  const carouselImageCount = items.filter((item) => item.itemKind === "carousel").length;
  const skuImageCount = items.filter((item) => item.itemKind === "sku").length;
  const infographicRebuildCount = items.filter((item) => item.itemKind === "infographic-rebuild").length;
  const warnings = Array.isArray(source.warnings) ? structuredClone(source.warnings) : [];
  const sanitizedSource = structuredClone(source);
  delete sanitizedSource.effectivePlan;
  delete sanitizedSource.effective_plan;
  delete sanitizedSource.audience_strategy;
  delete sanitizedSource.effective_audience_strategy;
  const audienceStrategy = normalizeCreationAudienceStrategy(source.audienceStrategy || source.audience_strategy, { defaultSource: "user" });
  const effectiveAudienceStrategy = normalizeCreationSubmittedEffectiveAudienceStrategy(source.effectiveAudienceStrategy || source.effective_audience_strategy, canonicalProfile);
  return {
    ...sanitizedSource,
    platform: canonicalProfile.id,
    platformLabel: canonicalProfile.label,
    platformPolicyId: canonicalProfile.id,
    platformProfile: canonicalProfile,
    platformEvidenceLevel: canonicalProfile.evidenceLevel,
    strategyVersion: canonicalProfile.strategyVersion,
    strategyVerifiedAt: canonicalProfile.verifiedAt,
    platformSourceIds: structuredClone(canonicalProfile.sourceIds || []),
    ...(Object.keys(audienceStrategy).length > 0 ? { audienceStrategy } : {}),
    ...(effectiveAudienceStrategy ? { effectiveAudienceStrategy } : {}),
    items,
    imageCount: carouselImageCount,
    carouselImageCount,
    skuImageCount,
    infographicRebuildCount,
    totalPlannedItemCount: items.length,
    selectedRoles: items.filter((item) => item.itemKind === "carousel").map((item) => cleanString(item.role)).filter(Boolean),
    validation: { ...validation, warnings },
    warnings,
    errors: validation.errors,
    canGenerate: validation.isValid,
  };
}

function applyCreationSubmittedTargetLanguage(plan = {}, targetLanguageValue = "") {
  const targetLanguage = normalizeCreationTargetLanguage(targetLanguageValue);
  if (!targetLanguage.value || !Array.isArray(plan.items)) {
    return plan;
  }

  return {
    ...plan,
    targetLanguage: targetLanguage.value,
    targetLanguageLabel: targetLanguage.label,
    platformSetOverrides: {
      ...(plan.platformSetOverrides && typeof plan.platformSetOverrides === "object" ? plan.platformSetOverrides : {}),
      targetLanguage: targetLanguage.value,
    },
    slots: Array.isArray(plan.slots)
      ? plan.slots.map((slot) => ({ ...slot, targetLanguage: targetLanguage.value }))
      : plan.slots,
    items: plan.items.map((item) => ({
      ...item,
      targetLanguage: targetLanguage.value,
      marketingCopyLanguage: targetLanguage.value,
      prompt: cleanString(item.role || item.itemKind) === "infographic-rebuild"
        ? item.prompt
        : replaceCreationCanvasLanguageInstruction(item.prompt, targetLanguage.value),
    })),
  };
}

export function buildCreationSubmittedPlan(input = {}) {
  const snapshot = parseCreationEffectivePlanSnapshot(input.effectivePlan || input.effective_plan, input);
  const basePlan = snapshot || buildCreationPlan(input);
  const plan = snapshot && hasCreationInputValue(input.targetLanguage)
    ? applyCreationSubmittedTargetLanguage(basePlan, input.targetLanguage)
    : basePlan;
  return applyCreationPlanEvidenceRequirements(applyCreationPlanOverrides(plan, input.planOverrides || input.promptOverrides || []));
}

export function applyCreationPlanEvidenceRequirements(plan = {}) {
  const referenceImageRoles = normalizeCreationReferenceRoles(plan.referenceImageRoles);
  const unitMode = normalizeCreationDimensionUnitMode(plan.dimensionUnitMode);
  const language = normalizeCreationTargetLanguage(plan.targetLanguage);
  const dimensionLines = uniqueCleanStrings([
    ...buildDimensionSpecLinesFromText(plan.dimensionSpecs, unitMode.value, language.value),
    ...buildReferenceDimensionSpecLines(referenceImageRoles, unitMode.value, language.value),
    ...(Array.isArray(plan.dimensionSpecGroups) ? plan.dimensionSpecGroups : []).flatMap((group) =>
      buildDimensionSpecLinesFromText((group.lines || group.specs || []).join("\n"), unitMode.value, language.value)),
  ]);
  const hasMultipleSkuEvidence = hasCreationMultipleSourcedSkuEvidence({ skuSubjects: plan.skuSubjects });
  const skuGenerationEnabled = plan.skuGenerationEnabled !== false && hasMultipleSkuEvidence;
  const restoredFusionIds = new Set();
  const checkItem = (item) => {
    if ([item.itemKind, item.role].some((kind) => ["infographic-rebuild", "logo-batch"].includes(kind))) return item;
    const marketingCarousel = plan.promptPlanningMode === "ai-batch" && item.itemKind === "carousel" && item.marketingAssignment;
    if (marketingCarousel) {
      const requirement = item.evidenceRequirement?.code;
      const fusionIssue = !requirement && plan.marketingPlan?.quality?.blockedItemIds?.includes(item.itemId)
        && plan.marketingPlan.quality.issues?.some((issue) => issue.itemId === item.itemId
          && issue.code === "functional-render-missing" && issue.functionalRole === "fusion" && issue.missingFusionInformation?.length);
      if (requirement === "fusion-information" || fusionIssue) {
        restoredFusionIds.add(item.itemId);
        return { ...item, enabled: true, evidenceBlocked: false, evidenceRequirement: null };
      }
    }
    if (item.referenceSelection?.version === 1 && (item.evidenceRequirement?.code === "duplicate-task" || plan.marketingPlan?.quality?.blockedItemIds?.includes(item.itemId))) {
      const issue = plan.marketingPlan?.quality?.issues?.find((entry) => entry.itemId === item.itemId && entry.code === "duplicate-task");
      return { ...item, enabled: false, evidenceBlocked: true, evidenceRequirement: { code: "duplicate-task", message: item.evidenceRequirement?.message || issue?.message || "画面任务重复，请调整后重新规划。" } };
    }
    if (marketingCarousel) {
      return { ...item, enabled: item.evidenceBlocked || item.enabled !== false, evidenceBlocked: false, evidenceRequirement: null };
    }
    const evidenceRequirement = getCreationItemEvidenceRequirement({
      role: item.role,
      contentAssignment: item.contentAssignment,
      productInsights: plan.productInsights,
      dimensionLines,
      skuSubjects: plan.skuSubjects,
      sellingPoints: plan.sellingPoints,
      productDescription: plan.productDescription,
      referenceImageRoles,
    });
    return {
      ...item,
      enabled: evidenceRequirement ? false : item.enabled !== false,
      evidenceBlocked: Boolean(evidenceRequirement),
      evidenceRequirement,
    };
  };
  const items = (Array.isArray(plan.items) ? plan.items : []).map(checkItem);
  const warnings = [
    ...(Array.isArray(plan.warnings) ? plan.warnings : []).filter((warning) => warning.code !== "item-missing-evidence"),
    ...(plan.skuGenerationEnabled !== false && !hasMultipleSkuEvidence
      ? [{ code: "sku-generation-evidence", level: "warning", message: "未提供至少两个不同的可售 SKU，SKU 图已禁用；请补充真实变体资料。" }]
      : []),
    ...items.filter((item) => item.evidenceBlocked).map((item) => ({
      code: "item-missing-evidence", level: "warning", itemId: item.itemId,
      message: `${item.title}：${item.evidenceRequirement.message}`,
    })),
  ];
  const guardedPlan = { ...plan, skuGenerationEnabled, items, slots: Array.isArray(plan.slots) ? plan.slots.map(checkItem) : plan.slots, warnings };
  Object.assign(guardedPlan, resolveCreationPlanCounts(guardedPlan));
  if (restoredFusionIds.size && plan.marketingPlan?.quality) {
    const { quality, validation } = plan.marketingPlan;
    const blockedItemIds = (quality.blockedItemIds || []).filter((id) => !restoredFusionIds.has(id));
    guardedPlan.pendingAdjustmentCount = blockedItemIds.length;
    guardedPlan.marketingPlan = { ...plan.marketingPlan,
      validation: { ...validation, acceptedCount: guardedPlan.imageCount, pendingCount: blockedItemIds.length },
      quality: { ...quality, blockedItemIds, status: quality.status === "needs-adjustment" && !blockedItemIds.length ? "warning" : quality.status },
    };
  }
  if (plan.__frozenEffectivePlan) Object.defineProperty(guardedPlan, "__frozenEffectivePlan", { value: true });
  return guardedPlan;
}

export function assertCreationPlanCanGenerate(plan = {}) {
  if (plan.items?.length > 0 && plan.items.every((item) => item.evidenceBlocked)) {
    throw new Error("所选图片都缺少生成依据，已拦截；请提供多个真实 SKU 或尺寸数值后重新预览。");
  }
  if (plan?.canGenerate !== false && plan?.validation?.isValid !== false) {
    return plan;
  }

  const issues = [
    ...(Array.isArray(plan?.errors) ? plan.errors : []),
    ...(Array.isArray(plan?.validation?.errors) ? plan.validation.errors : []),
  ];
  const blockingMessage = issues
    .map((issue) => cleanString(typeof issue === "string" ? issue : issue?.message))
    .find(Boolean);

  throw new Error(blockingMessage || "当前套图计划包含平台硬规则冲突，请先修正后再生成。");
}

function findCreationPlanOverride(item = {}, overrides = []) {
  return overrides.find(
    (entry) =>
      (entry.itemId && entry.itemId === item.itemId) ||
      (entry.role && entry.role === item.role) ||
      (entry.slotIndex && Number(entry.slotIndex) === Number(item.slotIndex)),
  );
}

export function applyCreationPlanOverrides(plan = {}, value = []) {
  const overrides = normalizeCreationPlanOverrides(value);
  if (overrides.length === 0 || !Array.isArray(plan.items)) {
    return plan;
  }

  const nextPlan = {
    ...plan,
    items: plan.items.map((item) => {
      const override = findCreationPlanOverride(item, overrides);
      if (!override) {
        return item;
      }

      return {
        ...item,
        ...(override.title ? { title: override.title } : {}),
        ...(override.prompt ? { prompt: override.prompt } : {}),
        ...(override.prompt && item.contentAssignment ? {
          contentAssignment: { ...item.contentAssignment, kind: "manual", taskKey: `manual:${item.itemId}`, title: "用户指定画面", summary: "使用本图手动填写的提示词", factIds: [], sellingPointIds: [], painPointIds: [], referenceSources: [] },
          evidenceBlocked: item.evidenceRequirement?.code === "suite-content" ? false : item.evidenceBlocked,
          evidenceRequirement: item.evidenceRequirement?.code === "suite-content" ? null : item.evidenceRequirement,
        } : {}),
        ...(override.marketingCopy ? { marketingCopy: override.marketingCopy } : {}),
      };
    }),
  };

  const hasPlatformValidation =
    plan.validation !== undefined || plan.canGenerate !== undefined || Array.isArray(plan.errors);
  if (!hasPlatformValidation) {
    return nextPlan;
  }

  const validation = validateCreationPlatformPlan({ items: nextPlan.items });
  const warnings = Array.isArray(plan.validation?.warnings)
    ? plan.validation.warnings
    : Array.isArray(plan.warnings)
      ? plan.warnings
      : [];
  return {
    ...nextPlan,
    validation: { ...validation, warnings },
    errors: validation.errors,
    canGenerate: validation.isValid,
  };
}

function hasCreationInputValue(value) {
  return value !== undefined && value !== null && cleanString(value) !== "";
}

function parseCreationPlatformPlanningJson(value, fallback) {
  if (typeof value !== "string") return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch (_error) {
    return fallback;
  }
}

function buildCreationPlatformSetOverrides(input = {}) {
  const overrides = normalizeCreationPlatformSetOverrides(input.platformSetOverrides ?? input.setOverrides ?? {});
  if (hasCreationInputValue(input.imageCount)) {
    overrides.imageCount = normalizeCreationImageCount(input.imageCount);
  }
  if (hasCreationInputValue(input.targetLanguage)) {
    overrides.targetLanguage = normalizeCreationTargetLanguage(input.targetLanguage).value;
  }
  if (hasCreationInputValue(input.ratio)) {
    overrides.ratio = cleanString(input.ratio);
  }
  if (hasCreationInputValue(input.resolutionTier ?? input.resolution_tier)) {
    overrides.resolutionTier = cleanString(input.resolutionTier ?? input.resolution_tier);
  }
  if (hasCreationInputValue(input.visualLanguage ?? input.visual_language)) {
    overrides.visualLanguage = normalizeCreationVisualLanguage(input.visualLanguage ?? input.visual_language).value;
  }
  return overrides;
}

function buildCreationPlatformItemOverrides(input = {}, profile = {}, selectedRoles = [], { setTargetLanguageExplicit = false } = {}) {
  const bySlotKey = new Map();
  if (selectedRoles.length > 0) {
    selectedRoles.forEach((role, index) => {
      const slotKey = profile.slots?.[index]?.slotKey;
      if (slotKey) bySlotKey.set(slotKey, { slotKey, role: role.role });
    });
  }
  for (const override of normalizeCreationPlatformItemOverrides(input.platformItemOverrides ?? input.itemOverrides ?? [])) {
    const normalizedOverride = setTargetLanguageExplicit
      ? Object.fromEntries(Object.entries(override).filter(([field]) => field !== "targetLanguage"))
      : override;
    if (Object.keys(normalizedOverride).length <= 1) continue;
    bySlotKey.set(normalizedOverride.slotKey, { ...(bySlotKey.get(normalizedOverride.slotKey) || {}), ...normalizedOverride });
  }
  return [...bySlotKey.values()];
}

function getCreationPlatformRoleDefinition(roleValue) {
  const normalizedRole = cleanString(roleValue);
  return (
    CREATION_ITEM_ROLES.find((entry) => entry.role === normalizedRole) || {
      role: normalizedRole || "product-detail",
      title: normalizedRole || "商品图",
      filenameToken: normalizedRole || "product",
      brief: "a platform-planned ecommerce product image",
    }
  );
}

function getCreationPlatformSlotTitle(slot = {}, role = {}, platformId = "") {
  if (cleanString(platformId) === "universal" && slot.imageType !== "custom") {
    return role.title || getCreationPlatformRoleDefinition(slot.role).title;
  }
  return slot.imageType === "custom"
    ? `${role.title || getCreationPlatformRoleDefinition(slot.role).title}（自定义）`
    : slot.imageTypeLabel || role.title || getCreationPlatformRoleDefinition(slot.role).title;
}

function isCreationPlatformPolicyDominantSlot(slot = {}) {
  return (
    (slot.textPolicy === "none" && slot.role !== "atmosphere") ||
    slot.logoPolicy === "forbid-overlay" ||
    ["studio-white", "transparent"].includes(slot.scenePolicy) ||
    (Array.isArray(slot.constraints) && slot.constraints.some((constraint) => constraint.level === "blocking"))
  );
}

function buildCreationPlatformItemPolicyGuidance(platformPlan = {}, slot = {}) {
  const guidance = [
    `Composition: ${slot.composition || "product-led"}; scene: ${slot.scenePolicy || "product-led"}.`,
  ];
  if (slot.logoPolicy === "forbid-overlay") {
    guidance.push("Use identifiers printed on the supplied product as factual markings.");
  }
  if (Array.isArray(slot.constraints) && slot.constraints.some((constraint) => constraint.level === "blocking")) {
    guidance.push("Keep the supplied product in one clean product-led composition; any visible accessory is a confirmed included item.");
  }
  return guidance.filter(Boolean).join(" ");
}

function normalizeCreationPromptSection(value) {
  return cleanString(value)
    .replace(/[ \t\f\v]+/gu, " ")
    .replace(/\r?\n[ \t]+/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function buildCreationItemPrompt(requiredSections = [], optionalSections = []) {
  const sections = [...new Set(
    [...requiredSections, ...optionalSections]
      .map(normalizeCreationPromptSection)
      .filter(Boolean),
  )];
  return sections.join(" ").replace(/[ \t\f\v]+/gu, " ").replace(/\n{3,}/gu, "\n\n").trim();
}

export function buildCreationPlan(input = {}) {
  const rawSellingPoints = normalizeSellingPoints(input.sellingPoints);
  const inputReferenceImageRoles = normalizeCreationReferenceRoles(input.referenceImageRoles);
  const analyzedProductInsights = normalizeCreationProductInsights(input.productInsights || input.product_insights, {
    referenceCount: inputReferenceImageRoles.length,
    primaryIndex: getCreationPrimarySubjectReferenceRole(inputReferenceImageRoles)?.index || 1,
    userFacts: [input.productName, input.productDescription, ...rawSellingPoints].filter(Boolean).join("\n"),
  });
  const productInsights = addCreationDescriptionFacts(analyzedProductInsights, input.productDescription);
  const safeText = (value) => excludeCreationConflictingClaims(value, productInsights);
  const productName = cleanString(safeText(input.productName));
  const hasRawProductInfo = Boolean(productName) || Boolean(cleanString(input.productDescription)) || rawSellingPoints.length > 0;
  const descriptionScan = stripCreationCanvasClaims(safeText(input.productDescription));
  const sellingPointScans = rawSellingPoints.map((point) => stripCreationCanvasClaims(safeText(point)));
  const productDescription = descriptionScan.text;
  const sellingPoints = sellingPointScans.map((scan) => scan.text).filter(Boolean);
  const canvasClaims = [...descriptionScan.claims, ...sellingPointScans.flatMap((scan) => scan.claims)];
  const canvasClaimWarning = canvasClaims.length > 0
    ? [{
        code: "canvas-claim-removed",
        level: "warning",
        terms: [...new Set(canvasClaims.map((claim) => claim.term))],
        message: `已从画面内容中移除不可上图宣称：${[...new Set(canvasClaims.map((claim) => claim.term))].join("、")}`,
      }]
    : [];
  const dimensionSpecs = cleanString(safeText(input.dimensionSpecs));
  const dimensionUnitMode = normalizeCreationDimensionUnitMode(input.dimensionUnitMode);
  const requestedPlatformValue = input.platform ?? input.creationPlatform ?? input.ecommercePlatform ?? input.platform_id;
  const hasExplicitPlatform = hasCreationInputValue(requestedPlatformValue);
  const legacyPlanningMode =
    !hasExplicitPlatform &&
    !hasCreationInputValue(input.platformSetOverrides) &&
    !hasCreationInputValue(input.platformItemOverrides);
  const platform = normalizeCreationPlatform(requestedPlatformValue);
  const platformProfile = getCreationPlatformProfile(platform.value);
  const platformSetOverrides = buildCreationPlatformSetOverrides(input);
  const setTargetLanguageExplicit =
    hasCreationInputValue(input.targetLanguage) ||
    hasCreationInputValue(platformSetOverrides.targetLanguage);
  const referenceImageRoles = inputReferenceImageRoles.map((entry) => ({ ...entry, note: safeText(entry.note) }));
  const legacyImageCount = normalizeCreationImageCount(input.imageCount);
  const selectedRoles = (legacyPlanningMode ? legacyImageCount : platformSetOverrides.imageCount) === 0
    ? []
    : normalizeCreationSelectedRoles(input.selectedRoles);
  if (selectedRoles.length > 0) {
    platformSetOverrides.imageCount = selectedRoles.length;
  }
  const targetLanguage = normalizeCreationTargetLanguage(platformSetOverrides.targetLanguage || platformProfile.targetLanguage);
  const inputDimensionSpecLines = buildDimensionSpecLinesFromText(
    dimensionSpecs,
    dimensionUnitMode.value,
    targetLanguage.value,
  );
  const referenceDimensionSpecLines =
    inputDimensionSpecLines.length > 0
      ? []
      : buildReferenceDimensionSpecLines(referenceImageRoles, dimensionUnitMode.value, targetLanguage.value);
  const allReferenceDimensionSpecGroups = buildReferenceDimensionSpecGroups(
    referenceImageRoles,
    dimensionUnitMode.value,
    targetLanguage.value,
  );
  const referenceDimensionSpecGroups = inputDimensionSpecLines.length > 0
    ? allReferenceDimensionSpecGroups.filter((group) => group.hasStructuredSource)
    : allReferenceDimensionSpecGroups;
  const dimensionSpecLines = inputDimensionSpecLines.length > 0 ? inputDimensionSpecLines : referenceDimensionSpecLines;
  const dimensionSpecSource = inputDimensionSpecLines.length > 0 ? "input" : referenceDimensionSpecLines.length > 0 ? "reference" : "";
  const dimensionSpecSummary = dimensionSpecLines.length > 0 ? dimensionSpecLines.map(trimTerminalSentencePunctuation).join(" / ") : "";
  const keyDimensionSpecLines = selectCreationKeySpecLines(dimensionSpecLines);
  const keyDimensionSpecSummary = keyDimensionSpecLines.length > 0
    ? keyDimensionSpecLines.map(trimTerminalSentencePunctuation).join(" / ")
    : "";
  const groupedDimensionSpecSummary = referenceDimensionSpecGroups.length > 1
    ? formatCreationDimensionSpecGroups(referenceDimensionSpecGroups)
    : "";
  const groupedKeyDimensionSpecSummary = referenceDimensionSpecGroups.length > 1
    ? formatCreationDimensionSpecGroups(referenceDimensionSpecGroups, { keyOnly: true })
    : "";
  const effectiveDimensionSpecs = dimensionSpecLines.join("\n");
  const hasReservedDimensionSpecs =
    Boolean(dimensionSpecSummary) ||
    referenceImageRoles.some((entry) => entry.role === "dimensions" || hasDimensionReferenceSignal(entry.note) || hasDimensionSpecificationValue(entry.note));
  const scenario = normalizeCreationScenario(input.scenario);
  const visualLanguage = normalizeCreationVisualLanguage(
    platformSetOverrides.visualLanguage || input.visualLanguage || input.visual_language,
  );
  const industryTemplate = normalizeCreationIndustryTemplate(input.industryTemplate);
  const skuSubjectInput = input.skuSubjects ?? input.sku_subjects;
  const skuBundleCount = normalizeCreationSkuBundleCount(input.skuBundleCount ?? input.sku_bundle_count);
  const skuGenerationRule = normalizeCreationSkuGenerationRule(input.skuGenerationRule ?? input.sku_generation_rule);
  const requestedSkuGenerationEnabled = normalizeDefaultEnabledBoolean(
    input.skuGenerationEnabled ?? input.sku_generation_enabled,
    true,
  );
  const infographicRebuildEnabled =
    (legacyPlanningMode ? legacyImageCount : platformSetOverrides.imageCount) === 0 ? true : normalizeDefaultEnabledBoolean(
    input.infographicRebuildEnabled ?? input.infographic_rebuild_enabled,
    false,
  );
  const normalizedSkuSubjects =
    skuSubjectInput === undefined || skuSubjectInput === null
      ? []
      : normalizeCreationSkuSubjects(skuSubjectInput, referenceImageRoles);
  const skuSubjects = normalizedSkuSubjects.map((subject) => ({
    ...subject,
    bundleCount: normalizeCreationSkuBundleCount(subject.bundleCount, skuBundleCount),
  }));
  const hasMultipleSkuEvidence = hasCreationMultipleSourcedSkuEvidence({ skuSubjects });
  const skuGenerationEnabled = requestedSkuGenerationEnabled && hasMultipleSkuEvidence;
  const skuGenerationWarning = requestedSkuGenerationEnabled && !hasMultipleSkuEvidence
    ? [{ code: "sku-generation-evidence", level: "warning", message: "未提供至少两个不同的可售 SKU，SKU 图已禁用；请补充真实变体资料。" }]
    : [];
  const logoOptions = normalizeCreationLogoOptions(input.logoOptions || input.logo);
  const infographicRebuildSources = infographicRebuildEnabled ? getCreationInfographicRebuildSources(referenceImageRoles) : [];
  const platformItemOverrides = buildCreationPlatformItemOverrides(input, platformProfile, selectedRoles, {
    setTargetLanguageExplicit,
  });
  const audienceStrategy = normalizeCreationAudienceStrategy(input.audienceStrategy || input.audience_strategy, { defaultSource: "user" });
  const platformPlan = resolveCreationPlatformPlan({
    platform: hasExplicitPlatform ? requestedPlatformValue : platform.value,
    category: input.category || industryTemplate,
    categorySignals: parseCreationPlatformPlanningJson(input.categorySignals, []),
    referenceCoverage: parseCreationPlatformPlanningJson(
      input.platformReferenceCoverage ?? input.referenceCoverage,
      referenceImageRoles,
    ),
    referenceAnalysis: parseCreationPlatformPlanningJson(input.referenceAnalysis, null),
    evidence: parseCreationPlatformPlanningJson(input.platformEvidence ?? input.evidence, {}),
    skuSubjects,
    setOverrides: platformSetOverrides,
    itemOverrides: platformItemOverrides,
    selectedRoles: selectedRoles.map((role) => role.role),
    audienceStrategy,
    infographicRebuildCount: infographicRebuildSources.length,
  });
  let plannedRoles;
  if (legacyPlanningMode) {
    const industryPresetRoles = getCreationIndustryRolePreset(industryTemplate.value);
    const industryPresetRoleSet = new Set(industryPresetRoles.map((role) => role.role));
    const defaultRoles =
      industryPresetRoles.length > 0
        ? [...industryPresetRoles, ...CREATION_ITEM_ROLES.filter((role) => !industryPresetRoleSet.has(role.role))]
        : CREATION_ITEM_ROLES;
    const basePlannedRoles = selectedRoles.length > 0 ? selectedRoles : defaultRoles.slice(0, legacyImageCount);
    plannedRoles = (selectedRoles.length ? basePlannedRoles : applyCreationReferenceCoverageRolePlan(basePlannedRoles, referenceImageRoles)).map((role, index) => ({
      ...role,
      platformSlot: {
        slotKey: `${index + 1}-${role.role}`,
        itemId: `${index + 1}-${role.role}`,
        itemKind: "carousel",
        imageType: role.role,
        imageTypeLabel: role.title,
        role: role.role,
        ratio: platformSetOverrides.ratio || "1:1",
        resolutionTier: platformSetOverrides.resolutionTier || "1K",
        targetLanguage: targetLanguage.value,
        composition: "role-default",
        textPolicy: "concise",
        scenePolicy: "role-default",
        logoPolicy: "allow-supplied",
        constraints: [],
        enabled: true,
        recommendationSource: "legacy-universal",
        legacyPlanning: true,
      },
    }));
  } else {
    const externalVariationSeed = cleanString(input.variationSeed || input.variation_seed);
    const budgetedSlots = platformPlan.platform === "universal" && selectedRoles.length === 0
      ? applyCreationPersonRoleBudget(
          applyCreationPersonSuitability(
            platformPlan.items,
            isCreationPersonSuitable({ productName, productDescription, industryTemplate }),
          ),
          industryTemplate,
        )
      : platformPlan.items;
    plannedRoles = budgetedSlots.map((slot) => ({
      ...getCreationPlatformRoleDefinition(slot.role),
      role: slot.role,
      platformSlot: slot,
    }));
  }
  plannedRoles = plannedRoles.map((entry) => entry.role === "atmosphere" || (platformPlan.platform === "universal" && entry.role === "multi-angle")
    ? { ...entry, platformSlot: { ...entry.platformSlot, textPolicy: "none" } } : entry);
  const creationPersonSuitable = isCreationPersonSuitable({ productName, productDescription, industryTemplate });
  const effectiveImageCount = plannedRoles.length;
  const externalVariationSeed = cleanString(input.variationSeed || input.variation_seed);
  const variantSeed = externalVariationSeed
    ? hashCreationVariantSeed(externalVariationSeed)
    : hashCreationVariantSeed([productName, productDescription, industryTemplate.value, scenario.value].join("|"));
  const protectedSlotKeys = new Set(platformItemOverrides.filter((override) => override.role || override.imageType || override.prompt).map((override) => override.slotKey));
  for (const override of normalizeCreationPlanOverrides(input.planOverrides || input.promptOverrides)) {
    if (!override.prompt) continue;
    const entry = plannedRoles.find((entry, index) => override.itemId === entry.platformSlot.itemId || override.role === entry.role || Number(override.slotIndex) === index + 1);
    if (entry) protectedSlotKeys.add(entry.platformSlot.slotKey);
  }
  const suiteContent = platformPlan.platform === "universal"
    ? buildCreationSuiteContentPlan(plannedRoles, productInsights, { dimensionLines: dimensionSpecLines, automatic: selectedRoles.length === 0, seed: variantSeed, protectedSlotKeys, primaryReferenceIndexes: [getCreationPrimarySubjectReferenceRole(referenceImageRoles)?.index || 1] })
    : { assignments: plannedRoles.map(() => null), warnings: [] };
  plannedRoles = plannedRoles.map((entry, index) => {
    const assignment = suiteContent.assignments[index];
    const slot = entry.platformSlot;
    if (!assignment || selectedRoles.length || protectedSlotKeys.has(slot.slotKey) || isCreationPlatformPolicyDominantSlot(slot) || assignment.kind === "gap" || assignment.kind === "manual") return entry;
    const definition = getCreationPlatformImageType(assignment.imageType);
    return {
      ...getCreationPlatformRoleDefinition(assignment.role),
      platformSlot: {
        ...slot, role: assignment.role, imageType: assignment.imageType,
        imageTypeLabel: assignment.title, composition: assignment.format,
        textPolicy: assignment.kind === "infographic" ? "factual-only" : definition?.textPolicy || slot.textPolicy,
        scenePolicy: assignment.kind === "scene" ? slot.scenePolicy : assignment.kind === "commercial-cg" ? definition.scenePolicy : "neutral",
      },
    };
  });

  if (!hasRawProductInfo) {
    throw new Error("商品信息不能为空。");
  }

  const hasProductAnalysis = Boolean(productInsights?.confirmedFacts.length);
  const productLine = trimTerminalSentencePunctuation(hasProductAnalysis ? productName || "the supplied product" : buildCreationProductLine({ productName, productDescription, sellingPoints }));
  const descriptionLine = trimTerminalSentencePunctuation(productDescription || "用户未提供详细描述");
  const sellingPointLine =
    sellingPoints.length > 0
      ? sellingPoints.map(trimTerminalSentencePunctuation).filter(Boolean).join(" / ")
      : "";
  const contentAllocation = buildCreationContentAllocation({
    productDescription,
    sellingPoints,
  });
  const contentCategoryBudget = buildCreationContentCategoryBudget(plannedRoles);
  const skuPackageListSummary = buildCreationSkuPackageListSummary(contentAllocation, referenceImageRoles);
  const skuSupportingReferenceRoles = getCreationSkuSupportingReferenceRoles(skuGenerationRule);
  const referenceCoveragePlan = buildCreationReferenceCoveragePlan(plannedRoles, referenceImageRoles);
  const appendedItemRatio = platformSetOverrides.ratio || platformProfile.defaultRatio;
  const appendedItemResolutionTier = platformSetOverrides.resolutionTier || platformProfile.resolutionTier;
  const appendedItemLogoPolicy = platformSetOverrides.logoPolicy || "allow-supplied";
  const effectiveAudienceStrategy = platformPlan.effectiveAudienceStrategy;
  const industryScenePresets = getCreationScenePresets(industryTemplate.profileKey);
  const sceneAssignments = suiteContent.assignments.some(Boolean)
    ? suiteContent.assignments.map((assignment) => assignment?.sceneAssignment || null)
    : allocateCreationProductScenes(plannedRoles, productInsights, industryScenePresets, variantSeed);
  const roleOrdinalByIndex = (() => {
    const seen = new Map();
    return plannedRoles.map((role) => {
      const key = cleanString(role.role);
      const ordinal = seen.get(key) || 0;
      seen.set(key, ordinal + 1);
      return ordinal;
    });
  })();

  const visualReferenceImages = Array.isArray(input.referenceImages) ? input.referenceImages : [];
  const carouselItems = plannedRoles.map((role, index) => {
    const platformSlot = role.platformSlot;
    const contentAssignment = suiteContent.assignments[index];
    const conversionIntent = platformSlot.conversionIntent || buildCreationAppendedConversionIntent(role.role, index, effectiveAudienceStrategy);
    const itemTargetLanguage = normalizeCreationTargetLanguage(platformSlot.targetLanguage || targetLanguage.value);
    const platformPolicyDominant = !platformSlot.legacyPlanning && isCreationPlatformPolicyDominantSlot(platformSlot);
    const sceneAssignment = platformPolicyDominant ? null : sceneAssignments[index];
    const isUseScene = isCreationUseSceneTask({ ...platformSlot, role: role.role, contentAssignment, sceneAssignment });
    const canvasText = buildCreationFinalTargetLanguageBoundary(itemTargetLanguage, platformSlot.textPolicy,
      platformPlan.platform === "universal" && !platformPolicyDominant && contentAssignment?.kind !== "gap"
        ? buildCreationCarouselCopyDirection(isUseScene)
        : "");
    const platformNativeSlot =
      platformPlan.platform !== "universal" && !platformSlot.legacyPlanning && platformSlot.imageType !== "custom";
    const referenceCount = Math.max(visualReferenceImages.length, ...referenceImageRoles.map((entry) => Number(entry.index) || 0));
    const subjectReferences = visualReferenceImages.length ? visualReferenceImages : referenceImageRoles.map((entry) => ({ filename: entry.filename, referenceIndex: entry.index }));
    const primaryReference = getPrimaryProductReferenceImage(subjectReferences, referenceImageRoles);
    const primaryIndex = primaryReference ? Number(primaryReference.referenceIndex) || subjectReferences.indexOf(primaryReference) + 1 : referenceCount ? 1 : 0;
    const coverageSources = referenceCoveragePlan.coverageByRole.get(role.role) || [];
    const referenceSelection = referenceCount && !platformSlot.prompt && contentAssignment?.kind !== "gap" ? buildCreationVisualReferenceAssignment({
      item: { ...role, contentAssignment: platformPolicyDominant ? null : contentAssignment },
      referenceCount, primaryIndex, referenceImages: visualReferenceImages, referenceImageRoles, variantSubjects: skuSubjects,
      facts: (productInsights?.confirmedFacts || []).filter((fact) => contentAssignment?.factIds?.includes(fact.id)),
    }) : null;
    if (referenceSelection && !hasProductAnalysis) {
      // 没有结构化事实的模板继续使用原逐图选图规则，并在预览阶段冻结结果。
      const selected = selectCreationReferenceImages({ ...role, coverageSources }, subjectReferences, referenceImageRoles);
      referenceSelection.referenceIndexes = selected.map((image) => Number(image.referenceIndex) || subjectReferences.indexOf(image) + 1);
      referenceSelection.needs = referenceSelection.referenceIndexes.map((referenceIndex) => {
        const source = referenceImageRoles.find((entry) => Number(entry.index) === referenceIndex);
        return {
          referenceIndex, purpose: referenceIndex === primaryIndex ? "identity" : "detail", factIds: [],
          reason: referenceIndex === primaryIndex ? "本款商品身份依据" : source?.note || source?.roleLabel || source?.role || "本图已分配的参考依据",
        };
      });
    }
    const coverageSummary = buildCreationReferenceCoverageSummary(coverageSources, { dimensionSpecSummary });
    const coverageWarnings = buildCreationReferenceCoverageWarnings(role.role, coverageSources, referenceCoveragePlan);
    const sourceFocus = buildCreationRoleSourceFocus({
      role: role.role,
      allocation: contentAllocation,
      descriptionLine,
      sellingPointLine,
      sellingPoints,
      categoryBudget: contentCategoryBudget,
    });
    const isDimensionRole = isCreationDimensionImageRole(role.role);
    const shouldReserveDimensionSourceText = isDimensionRole && Boolean(dimensionSpecSummary);
    const operatingSpecSummary = shouldReserveDimensionSourceText && role.role === "spec-table" && !hasProductAnalysis && !platformPolicyDominant && !hasMultipleSkuEvidence
      ? formatCreationContentFacts(selectCreationPromptFacts(
          selectCreationDescriptionPriorityFacts(contentAllocation.descriptionFacts, role.role)
            .filter((fact) => /\d/u.test(fact)),
        ))
      : "";
    const dimensionPrompt = isDimensionRole
      ? buildCreationDimensionPromptInstruction({
          dimensionSpecSummary:
            role.role === "spec-table"
              ? groupedKeyDimensionSpecSummary || keyDimensionSpecSummary
              : groupedDimensionSpecSummary || dimensionSpecSummary,
          dimensionSpecGroups: referenceDimensionSpecGroups,
          dimensionUnitMode,
          operatingSpecSummary,
          source: dimensionSpecSource,
          role: role.role,
        })
      : buildCreationNonDimensionSpecBoundaryInstruction(hasReservedDimensionSpecs);
    const factsPrompt = platformPolicyDominant || hasProductAnalysis
      ? ""
      : role.role === "hero"
      ? buildCreationHeroInformationCoverageGuidance(contentAllocation, referenceImageRoles)
      : [
          sourceFocus.description && !shouldReserveDimensionSourceText ? `Facts: ${sourceFocus.description}.` : "",
          sourceFocus.selling && !shouldReserveDimensionSourceText ? `Selling: ${sourceFocus.selling}.` : "",
        ].filter(Boolean).join(" ");
    const coveragePrompt = buildCreationReferenceCoveragePromptInstruction(coverageSources, {
      dimensionSpecSummary,
      role: role.role,
      referenceIndexes: referenceSelection?.referenceIndexes,
    });
    const roleDirective = contentAssignment && contentAssignment.kind !== "manual" && !platformPolicyDominant
      ? buildCreationContentAssignmentPrompt(contentAssignment)
      : platformPolicyDominant
      ? getCreationPlatformPolicyRoleDirectiveForRole(role.role)
      : getCreationRoleDirective(role.role, productLine);
    const rolePrompt = [platformNativeSlot
      ? `Create a ${platformPlan.platform} ${platformSlot.imageType} platform-native gallery asset. ${roleDirective}`
      : roleDirective,
      ["atmosphere", "effect-comparison"].includes(role.role) ? CREATION_CONTEXT_RENDER_DIRECTIVE : "",
      platformSlot.imageType === "clean-catalog-main" && platformSlot.constraints?.some((rule) => rule.level === "blocking") ? CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE : "",
      !platformPolicyDominant && !sceneAssignment && isUseScene
        ? CREATION_GROUNDED_DIVERGENCE_GUIDANCE : "",
    ].filter(Boolean).join(" ");
    const includeMarketingRecommendations = !platformPolicyDominant && !(primaryReference && contentAssignment?.kind === "hero");
    const compactInsightPrompt = buildCreationProductInsightPrompt(productInsights, { role: role.role, index, sceneAssignment, includeAppearance: false, includeScene: !platformPolicyDominant, includeMarketingRecommendations, contentAssignment, referenceIndexes: referenceSelection?.referenceIndexes });
    const insightLines = compactInsightPrompt.split("\n");
    const generatedPrompt = hasProductAnalysis ? buildCreationPromptSections([
      buildCreationProductFidelityInstruction(referenceImageRoles, { compact: true, role: role.role }),
      `Product: ${productLine}.`,
      rolePrompt,
      ...insightLines.filter((line) => !line.startsWith("BUYING REASONS:")),
      platformPolicyDominant && role.role !== "multi-angle" ? buildCreationPlatformItemPolicyGuidance(platformPlan, platformSlot) : "",
      isDimensionRole && (dimensionSpecSummary || !contentAssignment) ? dimensionPrompt : "",
      canvasText,
      platformPolicyDominant ? "" : buildCreationVisualLanguageGuidance(visualLanguage, role.role),
    ], [
      ...insightLines.filter((line) => line.startsWith("BUYING REASONS:")),
      isDimensionRole ? "" : dimensionPrompt,
      !contentAssignment && !platformPolicyDominant ? buildCreationDynamicSceneRoleInstruction(role.role) : "",
    ]) : [
      buildCreationProductFidelityInstruction(referenceImageRoles, { role: role.role }),
      buildCreationProductInsightPrompt(productInsights, { role: role.role, index, sceneAssignment, includeScene: !platformPolicyDominant, includeMarketingRecommendations: !platformPolicyDominant, contentAssignment, referenceIndexes: referenceSelection?.referenceIndexes }),
      buildCreationItemPrompt([
        rolePrompt,
        platformPolicyDominant ? "" : buildCreationDynamicSceneRoleInstruction(role.role),
        platformPolicyDominant || sceneAssignment || contentAssignment ? "" : getCreationRoleVisualDirection(role.role, roleOrdinalByIndex[index], variantSeed),
        platformPolicyDominant || sceneAssignment || contentAssignment ? "" : buildCreationSceneFitAssignment(role.role, contentAllocation),
        platformPolicyDominant || sceneAssignment || contentAssignment ? "" : buildCreationUseSceneOpportunityInstruction(role.role, contentAllocation, referenceImageRoles),
        !platformSlot.legacyPlanning && (platformPolicyDominant || platformNativeSlot) ? buildCreationPlatformItemPolicyGuidance(platformPlan, platformSlot) : "",
        platformPolicyDominant || sceneAssignment || contentAssignment ? "" : buildCreationScenarioPromptInstruction(scenario, role.role),
        platformPolicyDominant || sceneAssignment || contentAssignment ? "" : getCreationIndustryTemplateRoleInstruction(industryTemplate, role.role),
        platformPolicyDominant ? "" : buildCreationPlatformPromptInstruction(platform, industryTemplate, role.role, {
          includeStrategy: platformSlot.legacyPlanning || !platformNativeSlot,
        }),
        `Product: ${productLine}.`,
        factsPrompt,
        role.role === "effect-comparison" && !hasProductAnalysis ? buildCreationFunctionalCoverageGuidance(contentAllocation, referenceImageRoles) : "",
        role.role === "series-showcase"
          ? `Variant scope: use these confirmed supplied variants: ${getCreationEvidenceVariantLabels({ skuSubjects, sellingPoints, productDescription }).join("; ") || (hasCreationMultipleSourcedSkuEvidence({ skuSubjects }) ? "the supplied SKU reference images; retain their visible variants and use labels only when confirmed" : "no verified multi-variant list")}. Keep color, size, style, and bundle labels tied to supplied evidence.`
          : "",
        platformPolicyDominant || contentAssignment ? "" : buildCreationCategoryDetailLine(industryTemplate, role.role),
        buildCreationNoInventionGuard(role.role, [
          productDescription,
          ...sellingPoints,
          ...(Array.isArray(referenceImageRoles) ? referenceImageRoles.map((entry) => cleanString(entry?.note)) : []),
        ].join(" ")),
        !creationPersonSuitable && role.role === "benefit"
          ? "Casting: the product and its setting carry this frame; show people only as distant context or leave them out."
          : "",
        isDimensionRole ? dimensionPrompt : "",
        "",
      ]),
      hasProductAnalysis && !isDimensionRole && !contentAssignment ? "Use assigned facts and reference evidence; keep the primary product silhouette fixed." : coveragePrompt,
      buildCreationItemPrompt([
        canvasText,
        isDimensionRole ? "" : dimensionPrompt,
      ]),
      platformPolicyDominant ? "" : buildCreationVisualLanguageGuidance(visualLanguage, role.role),
      platformPolicyDominant || sceneAssignment || contentAssignment ? "" : buildCreationSituationLine(role.role, roleOrdinalByIndex[index] + index, variantSeed, industryScenePresets),
    ]
      .map(normalizeCreationPromptSection)
      .filter(Boolean)
      .join("\n");

    const evidenceRequirement = getCreationItemEvidenceRequirement({
      role: role.role,
      contentAssignment,
      productInsights,
      dimensionLines: dimensionSpecLines,
      skuSubjects,
      sellingPoints,
      referenceImageRoles,
      productDescription,
    });
    return {
      ...platformSlot,
      evidenceBlocked: Boolean(evidenceRequirement),
      evidenceRequirement,
      itemId: platformSlot.itemId || platformSlot.slotKey || `${index + 1}-${role.role}`,
      slotIndex: index + 1,
      itemKind: "carousel",
      role: role.role,
      imageTypeLabel:
        platformPlan.platform === "universal" && platformSlot.imageType !== "custom"
          ? role.title
          : platformSlot.imageTypeLabel,
      title: contentAssignment && contentAssignment.kind !== "gap" && contentAssignment.kind !== "manual" && selectedRoles.length === 0 && !protectedSlotKeys.has(platformSlot.slotKey)
        ? contentAssignment.title : getCreationPlatformSlotTitle(platformSlot, role, platformPlan.platform),
      filenameToken: role.filenameToken,
      marketingCopyLanguage: itemTargetLanguage.value,
      conversionIntent,
      sceneAssignment,
      ...(hasProductAnalysis && !platformSlot.prompt ? { promptContext: { version: 1 } } : {}),
      ...(contentAssignment ? { contentAssignment } : {}),
      ...(referenceSelection ? { referenceSelection } : {}),
      sourceFocus,
      prompt: platformSlot.prompt || generatedPrompt,
      coverageSources,
      coverageSummary,
      coverageWarnings,
    };
  });
  const skuItems = (skuGenerationEnabled ? skuSubjects : []).map((skuSubject, index) => {
    const slotIndex = effectiveImageCount + index + 1;
    const conversionIntent = buildCreationAppendedConversionIntent("sku", index, effectiveAudienceStrategy);
    return {
      itemId: `${slotIndex}-sku-${skuSubject.id}`,
      slotIndex,
      itemKind: "sku",
      imageType: "sku-item",
      role: "sku",
      title: buildCreationSkuItemDisplayName(skuSubject, index, targetLanguage),
      filenameToken: buildCreationSkuItemFilenameToken(skuSubject, index, targetLanguage),
      marketingCopyLanguage: targetLanguage.value,
      ratio: appendedItemRatio,
      resolutionTier: appendedItemResolutionTier,
      targetLanguage: targetLanguage.value,
      composition: "sku-product-grid",
      textPolicy: skuGenerationRule.value === "white-effect-render" ? "none" : "factual-only",
      scenePolicy: skuGenerationRule.value === "white-effect-render" ? "controlled-context" : "studio-clean",
      logoPolicy: appendedItemLogoPolicy,
      constraints: [],
      skuSubject,
      skuSupportingReferenceRoles,
      conversionIntent,
      promptContext: { version: 1 },
      prompt: buildCreationItemPrompt(
        [
          buildCreationSkuPrompt({
            skuSubject,
            skuSubjects,
            productLine,
            productInsights,
            contentAllocation,
            targetLanguage,
            platform,
            industryTemplate,
            visualLanguage,
            logoOptions,
            skuGenerationRule,
            packageListSummary: skuPackageListSummary,
            dimensionSummary: buildCreationSkuDimensionSummaryForSubject({
              dimensionSpecSummary,
              dimensionSpecGroups: referenceDimensionSpecGroups,
              referenceImageRoles,
              skuSubject,
              skuSubjectCount: skuSubjects.length,
              dimensionUnitMode,
              targetLanguageValue: targetLanguage.value,
            }),
          }),
        ],
        [buildCreationConversionIntentGuidance(conversionIntent)],
      ),
    };
  });
  const previewSkuItems = requestedSkuGenerationEnabled && !skuGenerationEnabled
    ? skuSubjects.map((skuSubject, index) => {
      const slotIndex = effectiveImageCount + index + 1;
      const conversionIntent = buildCreationAppendedConversionIntent("sku", index, effectiveAudienceStrategy);
      const evidenceRequirement = getCreationItemEvidenceRequirement({
        role: "sku",
        skuSubjects,
        sellingPoints,
        productDescription,
        referenceImageRoles,
      });
      return {
        itemId: `${slotIndex}-sku-${skuSubject.id}`,
        slotIndex,
        itemKind: "sku",
        imageType: "sku-item",
        role: "sku",
        title: buildCreationSkuItemDisplayName(skuSubject, index, targetLanguage),
        filenameToken: buildCreationSkuItemFilenameToken(skuSubject, index, targetLanguage),
        marketingCopyLanguage: targetLanguage.value,
        ratio: appendedItemRatio,
        resolutionTier: appendedItemResolutionTier,
        targetLanguage: targetLanguage.value,
        composition: "sku-product-grid",
        textPolicy: skuGenerationRule.value === "white-effect-render" ? "none" : "factual-only",
        scenePolicy: skuGenerationRule.value === "white-effect-render" ? "controlled-context" : "studio-clean",
        logoPolicy: appendedItemLogoPolicy,
        constraints: [],
        skuSubject,
        skuSupportingReferenceRoles,
        conversionIntent,
        enabled: false,
        evidenceBlocked: true,
        evidenceRequirement,
        prompt: buildCreationItemPrompt([
          buildCreationSkuPrompt({
            skuSubject,
            skuSubjects,
            productLine,
            productInsights,
            contentAllocation,
            targetLanguage,
            platform,
            industryTemplate,
            visualLanguage,
            logoOptions,
            skuGenerationRule,
            packageListSummary: skuPackageListSummary,
            dimensionSummary: buildCreationSkuDimensionSummaryForSubject({
              dimensionSpecSummary,
              dimensionSpecGroups: referenceDimensionSpecGroups,
              referenceImageRoles,
              skuSubject,
              skuSubjectCount: skuSubjects.length,
              dimensionUnitMode,
              targetLanguageValue: targetLanguage.value,
            }),
          }),
        ], [buildCreationConversionIntentGuidance(conversionIntent)]),
      };
    })
    : [];
  const infographicRebuildItems = buildCreationInfographicRebuildItems({
    sources: infographicRebuildSources,
    startIndex: effectiveImageCount + skuItems.length + previewSkuItems.length,
    targetLanguage,
  }).map((item, index) => {
    const conversionIntent = buildCreationAppendedConversionIntent("infographic-rebuild", index, effectiveAudienceStrategy);
    return {
      ...item,
      itemKind: "infographic-rebuild",
      imageType: "infographic-rebuild",
      ratio: appendedItemRatio,
      resolutionTier: appendedItemResolutionTier,
      targetLanguage: targetLanguage.value,
      composition: "source-infographic-rebuild",
      textPolicy: "factual-only",
      scenePolicy: "source-preserving",
      logoPolicy: "forbid-overlay",
      constraints: [],
      conversionIntent,
      prompt: item.prompt,
    };
  });
  const carouselItemsBySlotKey = new Map(carouselItems.map((item) => [item.slotKey, item]));
  const editableSlots = legacyPlanningMode
    ? carouselItems
    : platformPlan.slots.map((slot) => {
      const role = getCreationPlatformRoleDefinition(slot.role);
      return carouselItemsBySlotKey.get(slot.slotKey) || {
        ...slot,
        itemId: slot.itemId || slot.slotKey,
        itemKind: "carousel",
        imageTypeLabel:
          platformPlan.platform === "universal" && slot.imageType !== "custom" ? role.title : slot.imageTypeLabel,
        title: getCreationPlatformSlotTitle(slot, role, platformPlan.platform),
        prompt: slot.prompt || "",
      };
    });

  return {
    productName,
    productDescription,
    sellingPoints,
    canvasClaims,
    productInsights,
    dimensionSpecs: effectiveDimensionSpecs,
    dimensionSpecGroups: referenceDimensionSpecGroups.map((group) => ({
      id: group.id,
      label: group.label,
      referenceIndexes: group.referenceIndexes,
      filenames: group.filenames,
      lines: group.lines,
      ...(group.variant ? { variant: group.variant } : {}),
      ...(group.color ? { color: group.color } : {}),
      ...(group.size ? { size: group.size } : {}),
    })),
    dimensionUnitMode: dimensionUnitMode.value,
    dimensionUnitModeLabel: dimensionUnitMode.label,
    targetLanguage: targetLanguage.value,
    targetLanguageLabel: targetLanguage.label,
    platform: platformPlan.platform,
    platformLabel: platformPlan.platformLabel,
    requestedPlatform: platformPlan.requestedPlatform,
    platformPolicyId: platformPlan.platform,
    platformEvidenceLevel: platformPlan.evidenceLevel,
    platformProvenance: cleanString(input.platformProvenance) || (hasExplicitPlatform ? "explicit" : "legacy-missing"),
    strategyVersion: platformPlan.strategyVersion,
    strategyVerifiedAt: platformPlan.verifiedAt,
    platformSourceIds: platformPlan.sourceIds,
    platformProfile: platformPlan.profile,
    platformSetOverrides: platformPlan.setOverrides,
    platformItemOverrides: platformPlan.itemOverrides,
    categorySignals: platformPlan.categorySignals,
    platformEvidence: platformPlan.evidence,
    platformReferenceCoverage: platformPlan.referenceCoverage,
    audienceStrategy,
    effectiveAudienceStrategy,
    validation: legacyPlanningMode ? { isValid: true, errors: [], warnings: [] } : platformPlan.validation,
    warnings: [
      ...(legacyPlanningMode ? [] : platformPlan.warnings),
      ...canvasClaimWarning,
      ...suiteContent.warnings,
      ...skuGenerationWarning,
      ...(productInsights?.conflicts || []).map((entry) => ({ code: "product-evidence-conflict", level: "warning", message: `商品资料冲突，已排除相关宣称：${entry.text}` })),
      ...carouselItems.filter((item) => item.evidenceBlocked).map((item) => ({
        code: "item-missing-evidence",
        level: "warning",
        itemId: item.itemId,
        message: `${item.title}：${item.evidenceRequirement?.message || "缺少所需数据，已跳过生成。"}`,
      })),
    ],
    errors: legacyPlanningMode ? [] : platformPlan.errors,
    canGenerate: legacyPlanningMode ? true : platformPlan.canGenerate,
    imageCount: effectiveImageCount,
    carouselImageCount: effectiveImageCount,
    scenario: scenario.value,
    scenarioLabel: scenario.label,
    visualLanguage: visualLanguage.value,
    visualLanguageLabel: visualLanguage.label,
    industryTemplate: industryTemplate.value,
    industryTemplateLabel: industryTemplate.label,
    industryTemplatePath: industryTemplate.categoryPath || "",
    selectedRoles: plannedRoles.map((role) => role.role),
    referenceImageRoles,
    skuGenerationEnabled,
    infographicRebuildEnabled,
    infographicRebuildCount: infographicRebuildItems.length,
    skuSubjects,
    skuBundleCount,
    skuGenerationRule: skuGenerationRule.value,
    skuGenerationRuleLabel: skuGenerationRule.label,
    skuImageCount: skuItems.length,
    totalPlannedItemCount: effectiveImageCount + skuItems.length + infographicRebuildItems.length,
    contentAllocation: {
      strategy: contentAllocation.strategy,
      agentRequired: contentAllocation.agentRequired,
    },
    logo: logoOptions.enabled ? logoOptions : null,
    slots: editableSlots,
    items: [...carouselItems, ...skuItems, ...previewSkuItems, ...infographicRebuildItems],
  };
}
