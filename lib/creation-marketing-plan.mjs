import { CREATION_PLATFORM_IMAGE_TYPE_REGISTRY, getCreationPlatformImageType } from "./creation-platform-policies.mjs";
import { buildCreationProductFidelityInstruction, formatCreationDimensionSpecsForMode, normalizeCreationDimensionUnitMode } from "./creation-planner.mjs";
import { CREATION_COMMERCIAL_CG_DIRECTIVE, CREATION_CONTEXT_RENDER_DIRECTIVE, CREATION_PLANNED_RENDER_DIRECTIVE, CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE } from "./creation-suite-content-plan.mjs";
import { buildCreationVisualReferenceAssignment } from "./creation-reference-labels.mjs";
import { isCreationUseSceneTask } from "./creation-product-insights.mjs";
import { resolveCreationPlanCounts } from "./creation-plan-counts.mjs";
import { buildCreationMarketingQualityRequirements, normalizeCreationMarketingStrategy, hasAssignedCreationCapacityCopy, hasAssignedCreationMeasurementCopy, hasMixedCreationMeasurementLayout, hasCreationHeatSurfaceFill, isCreationDorsalHeatingFact, showsPhoneInAction, assignedCreationCapacityCaption, separateCreationRenderStaging, CREATION_MARKETING_VISUAL_FORMS, CREATION_MARKETING_TEXT_DENSITIES } from "./creation-marketing-quality.mjs";
import { buildCreationMarketingArtDirection } from "./creation-marketing-personas.mjs";

export const CREATION_MARKETING_PLAN_MODE = "creation-marketing-plan";
export const MAX_CREATION_MARKETING_IMAGES = 20;
const text = (value) => String(value ?? "").trim();
const array = (value) => Array.isArray(value) ? value : [];
const strings = (value) => [...new Set(array(value).map(text).filter(Boolean))];
export const isCreationAiMarketingEnabled = (value) => value === true || value === "true" || value === "ai-batch";
const VISUAL_FORM_ALIASES = new Map([
  ["功能效果表现", "functional-render"],
  ["功能效果渲染图", "functional-render"],
  ["商业CG渲染", "commercial-cg"],
  ["商业CG渲染图", "commercial-cg"],
  ["info-layout", "information-layout"],
  ["infographic", "information-layout"],
  ["clean-catalog", "product-photograph"],
  ["product-photography", "product-photograph"],
  ["lifestyle-photography", "use-scene"],
  ["macro-product-photography", "macro-evidence"],
  ["flat-lay-product-board", "product-photograph"],
  ["scene-photograph", "use-scene"],
]);
const TEXT_DENSITY_ALIASES = new Map([["factual-short", "minimal"]]);
const BRIEF_FIELDS = ["purpose", "scene", "action", "action_group", "framing", "evidence_focus", "visual_form", "text_density", "new_information", "effect_visual"];
const FUNCTION_RENDER_FIELDS = ["functional_role", "focus_fact_id", "typography"];
const MARKETING_BRIEF_CONTRACT = `每张 items 内用 creative_brief 对象，包含 ${BRIEF_FIELDS.join("、")}。visual_form 必须逐字使用 ${CREATION_MARKETING_VISUAL_FORMS.join("、")} 中的一项，text_density 必须逐字使用 ${CREATION_MARKETING_TEXT_DENSITIES.join("、")} 中的一项。new_information 必填，用一个短句说明这张图独自提供的体验或证据。无功能示意才将 effect_visual 设为空字符串。新增规格用画布上的平面文字、标注或表格；只有来源明确显示的真实部件、配件或实体标签才可出现在场景中。`;
const MARKETING_MEASUREMENT_BOUNDARY = "MEASUREMENT BOUNDARY: Do not add dimension lines, measurement arrows, rulers, size charts or size/weight badges, and do not copy those overlays from a reference canvas. Show scale and portability naturally through the planned product, person or environment. Preserve existing physical product and packaging markings exactly as shown.";

function hasWhiteStudioBackground(value) {
  const clauses = text(value).replace(/255,\s*255,\s*255/gu, "255/255/255").split(/[，,。；;.!?！？\n]/u);
  const negation = /避免|不要|禁止|不用|不使用|不采用|去掉|移除|取消|非\s*$|\b(?:avoid|no|without|not|remove|omit|skip|sans|[ée]viter|pas de)\b/iu;
  const background = /白底|(?:纯白|全白|白色)(?:背景|底色|无缝|台面|[^。\n]{0,14}(?:棚拍|摄影棚|影棚))|\bwhite(?:[\s-]+(?:rgb\s*255\/255\/255|functional[- ]render|commercial(?: cg)?|seamless|studio))*[\s-]+(?:background|backdrop|sweep|cyclorama|studio(?!\s+light))\b|\b(?:background|backdrop)\s*(?:is|in|:)?\s*(?:pure |plain |seamless )?(?:white\b|#f{3}(?:f{3})?\b|rgb\s*\(?255\/255\/255)|\b(?:fond|arri[eè]re-plan) blanc(?:he)?\b(?!\s+cass[eé])/iu;
  return clauses.some((clause) => {
    const match = background.exec(clause);
    return match && !negation.test(clause.slice(0, match.index));
  });
}

export function hasMarketingMeasurementOverlay(value) {
  const positive = text(value)
    .replace(/(?:不要|禁止|不可|不能|不得|避免|不显示|不展示|不渲染|不添加|不加|不含|不出现|(?<![a-z])(?:do not|don't|without|no|not|avoid|never|exclude|omit|ne pas|sans (?:afficher|ajouter|indiquer))[ ]+)[^。.;；\n]*/giu, "")
    .replace(/(?<!\p{L})(?:sans|pas de|aucun(?:e|es|s)?|[ée]viter les)\s+(?:lignes?|fl[èe]ches?) de mesure\b/giu, "")
    .replace(/(?:preserve|retain|keep|保留)[^。.;；\n]*(?:physical|printed|existing|original|实物|原有|印字|印刷)[^。.;；\n]*/giu,
      (clause) => /(?<![a-z])(?:add|draw|overlay|include|annotate|surround)(?![a-z])|添加|绘制|叠加|并标注/iu.test(clause) ? clause : "");
  return /(?<![a-z])(?:(?:dimension|measurement)[ -]?(?:lines?|arrows?|labels?|callouts?|diagrams?)|(?:size|weight)[ -]?(?:charts?|labels?|badges?|callouts?))|尺寸(?:标注|标线|箭头|线|图)|(?:长宽高|重量)(?:标注|标签|角标|卡片)/iu.test(positive)
    || /(?:add|draw|overlay|include|show)[ ]+(?:labels?|callouts?|badges?)[^。.;；]*(?:(?<![a-z])(?:length|width|height|depth|weight)(?![a-z])|[0-9][ ]*(?:cm|mm|kg|oz)(?![a-z]))|(?:标注|标签|角标)[^。.;；]*[0-9][ ]*(?:cm|mm|kg|oz|厘米|毫米|克)/iu.test(positive)
    || /尺寸标签|长宽标线|尺寸对照|尺码表|选码表|长度与宽度标线/u.test(positive)
    || /\b(?:lignes?|fl[èe]ches?) de mesure\b|\b(?:ajouter|inscrire|afficher) sur la toile\b[^。.;；]*\d\s*(?:cm|mm|po|kg|oz)\b/iu.test(positive);
}

function buildMarketingMeasurementInstruction(mode, facts = [], targetLanguage = "", explicitLabelsOnly = false, textBlockOnly = false) {
  const unitMode = normalizeCreationDimensionUnitMode(mode);
  const equivalents = explicitLabelsOnly || textBlockOnly ? [] : facts.flatMap((fact) => {
    const source = text(fact.text);
    const converted = formatCreationDimensionSpecsForMode([source], unitMode.value, targetLanguage);
    return converted !== source ? [converted] : [];
  });
  return [
    `MEASUREMENT DISPLAY (${unitMode.value}): ${unitMode.promptInstruction}`,
    "Only dedicated dimension-fit and spec-table tasks may add measurement labels. Translate added labels into the target language, preserving values and conditions for each variant. A measurement fact used as background evidence does not require a visible label in other images.",
    textBlockOnly ? "Keep the approved size labels in the text blocks as the only display of measurements. Omit guides, arrows and rulers mentioned anywhere else in this frame."
      : "When the authored composition assigns measurement lines, anchor them to the exact object measured; for a single-piece measurement use the edges of one piece.",
    unitMode.value === "both" ? "Every displayed numeric measurement label must keep the metric and imperial pair together; a single-unit source value is not a complete label. Unit equivalents are the same fact, not extra specifications." : "New measurement values must use only the selected unit system, even when source evidence uses another system.",
    explicitLabelsOnly && !textBlockOnly ? "Only render measurement values explicitly assigned as canvas labels in this frame's authored composition. When the frame assigns an endpoint diagram without values, keep its assigned lines, arrows and nonnumeric labels. Keep unassigned graduations on a measuring prop unreadable. Omit measurement numbers, lines, arrows or charts not assigned to this frame. Use only assigned size names or codes." : "",
    equivalents.length ? `Assigned measurement equivalents (retain values and conditions, localize canvas labels): ${equivalents.join("; ")}` : "",
    "Preserve physical product and packaging markings exactly as shown. This rule applies only when adding measurement text; it does not require new callouts on a text-free image.",
  ].filter(Boolean).join(" ");
}

export const CREATION_MARKETING_RESTRICTED_TERMS = Object.freeze([
  { term: "safe", match: "standalone-word", source: "user-reported-shein" },
]);

export function findRestrictedTerm(value, terms) {
  const content = String(value ?? "");
  for (const rule of terms) {
    const escaped = rule.term.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const pattern = rule.match === "standalone-word"
      ? new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, "iu")
      : new RegExp(escaped, "iu");
    const match = pattern.exec(content);
    if (match) return { term: match[0], rule };
  }
  return null;
}

const stringSchema = { type: "string" };
const idsSchema = { type: "array", items: stringSchema };
const properties = {
  item_id: stringSchema, image_type: { type: "string", enum: Object.keys(CREATION_PLATFORM_IMAGE_TYPE_REGISTRY) },
  title: stringSchema, marketing_goal: stringSchema,
  audience_ids: idsSchema, selling_point_ids: idsSchema, pain_point_ids: idsSchema,
  recommendation_ids: idsSchema, fact_ids: idsSchema,
  reference_indexes: { type: "array", items: { type: "integer", minimum: 1 } },
  reference_needs: { type: "array", items: { type: "object", additionalProperties: false, required: ["reference_index", "purpose", "fact_ids", "reason"], properties: {
    reference_index: { type: "integer", minimum: 1 }, purpose: { type: "string", enum: ["identity", "detail", "view", "state", "variant"] }, fact_ids: idsSchema, reason: stringSchema,
  } } },
  prompt: stringSchema,
  creative_brief: { type: "object", additionalProperties: false, required: [...BRIEF_FIELDS, ...FUNCTION_RENDER_FIELDS], properties: { purpose: stringSchema, scene: stringSchema, action: stringSchema, action_group: stringSchema, framing: stringSchema, evidence_focus: stringSchema,
    visual_form: { type: "string", enum: CREATION_MARKETING_VISUAL_FORMS }, text_density: { type: "string", enum: CREATION_MARKETING_TEXT_DENSITIES }, new_information: stringSchema, effect_visual: stringSchema,
    functional_role: { type: "string", enum: ["", "fusion", "independent"] }, focus_fact_id: stringSchema, typography: stringSchema } },
};
export const CREATION_MARKETING_ITEMS_SCHEMA = {
  type: "array", minItems: 1, maxItems: MAX_CREATION_MARKETING_IMAGES,
  items: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
};

const FUNCTION_RENDER_SCENE_INSTRUCTION = "给三张功能图分别设计与商品及本图用途有关的背景，在 creative_brief.scene 和最终 prompt 里写明具体环境、可辨认的表面或环境线索、实际承托、光线和文字留白。微距也通过背景材质或虚焦中的环境线索交代用途。可选真实使用场景，或用与用途有关的材质与光线做简洁棚景。纯白识别棚、空白底和只换底色的通用棚拍不作为这三张的自动设计。让商品和功能效果保持醒目，道具仅作为有用的环境线索。每图分别决定景别、文字区、标题字形及说明层级，用户明确指定的背景和平台约束优先。";
const FUNCTION_RENDER_ACTION_INSTRUCTION = "三张图分别指定可看见的主体动作、商品状态或承托关系，同步写进 action 和最终 prompt。融合图与独立图也要区分。例如手套可分别呈现伸展状态、按下控制器或弯指抓握。商品不能做人体动作时，改变它与实际支撑、道具或操作者的关系。换背景、机位、文字或光色无法替代动作变化。独立图的功能效果可用与商品作用一致的前后层次和流动方向围绕主体。热区、接触和部件标引仍须贴合已确认位置。";
const MARKETING_BACKGROUND_INSTRUCTION = "逐图根据商品、用途和画面任务决定背景。首图、商业 CG、功能图和手选图都在 scene 与 prompt 写入一致的环境、承托材质或使用线索。参考图的白底仅用于识别主体，纯白棚拍只有用户明确要求或平台强制时才使用。";
const MARKETING_COPY_LAYOUT_INSTRUCTION = "自动可配文的营销图以一个清楚的短标题为主，按画面安排短辅文或突出关键数字，按字号、字重、对齐和留白形成层级并保证手机端能读。用画面证明能直接看懂的作用，将仍需写出的已确认信息组织成自然短句、与画面证据关联的少量标注或独立的数字焦点，保留已分配的必要信息、数值、单位及口径。即使融合图有多项信息，也不要堆成一列等权小字、项目符号、编号清单、规格表或重复参数卡。按每张画面独立变化字形、标题位置和留白。专用尺寸图和规格对照页可按任务呈现必要标线、标签和对照，用户指定的版式及平台要求优先。";
const FUSION_DIMENSION_INSTRUCTION = "自动融合图的画布文案与排版省略尺寸数值、尺码名称和选码对照，画面省略尺码对照与尺寸标线。尺寸原图仍作为附件供核对外形与比例。需要呈现已确认的尺寸或选码信息时，在现有轮播中用一张独立尺寸图说明。温档、容量等功能参数继续按各自证据呈现。";

export const CREATION_MARKETING_FUNCTION_RENDER_INSTRUCTION = `三张带字功能渲染分工优先于旧分镜的功能避让、可用动作省略渲染、无字后续图和普通参数去重。它们占现有 task_count 内的三个可配文非首图位置，普通信息页单独计数。functional_render_slots 是自动可编辑的候选位置，编号对应成图。其它位置如果手选或锁定内容原本就符合要求，可按原提示词计入；保留首图、手选、锁定、平台约束和商业 CG 无字要求。尽量保留独立的购买开场，图位不足时让与购买理由相符的功能图兼任开场。
${FUNCTION_RENDER_SCENE_INSTRUCTION}
${FUNCTION_RENDER_ACTION_INSTRUCTION}
融合图参考范围优先于常规按需附件规则。把全部上传参考图作为同一张融合功能渲染的输入，逐张核对其商品信息，主体原图定义实物，信息图、效果图与规格图提供不同证据。把已确认且影响选购的功能、结构、规格及使用方式组织为一个新的商品画面，主要效果直接可见，辅助信息按事实用短文案分组。只有事实支持且为本图分配的状态或物件可以入镜。保留各款参数的适用条件；避免把参考图原版式、背景、整张表格或无关道具拼进画面。
${FUSION_DIMENSION_INSTRUCTION}
功能图设置 creative_brief.visual_form="functional-render"，text_density 为 minimal 或 structured。另填 functional_role（fusion 或 independent）、focus_fact_id（画面中心的已确认功能或用途事实，列入本图 fact_ids）和 typography（用目标语言写本图的文字位置、字形/字重及标题和说明层级）。在 prompt 用引号标出要画的目标语言标题和辅文，把各自的位置与层级写在引号外，并写入有事实依据的 effect_visual 原文。引号只写买家能读懂并用于选购的标题或商品说明。取景、灯位、道具是否入镜是画面指令，均留在引号外。明确不同商品朝向、件数、承托和效果落点。非功能图将这三个字段设为空字符串。
fusion 恰好一张，优先使用 quality_requirements.primaryFunctionFactIds 的第一条。汇总影响购买且有来源的主作用、控制方式、规格与用途，逐项分配短文案，即使其它图也会展开其中一项。加热手套按证据分层说明标称热区、温档、露指用途和标称容量的已知口径。用清楚的主标题和短辅文保持可读。资料明确是一双手套且五指与手背发热时，自动融合图选 selling-point-stack 等兼容图型，同一连续构图内同时看见两只。左右采用参考对应的实物，一只显示贴合织物的热区，另一只保留原色和自然材质，无热效。把两只的站位、可见面与效果分别写入 action、framing 和 prompt，即使开场线索是单只手套也要补全这张图的自然对照。保留用户手选、锁定及平台硬要求。五指与手背热效贴合镜头可见的手背织物，缩略图可辨、边界清晰并保留材质。该视面原有的控制器和印字若入镜，保留在同一手背的原位，并避开着色。纯热区画面优先采用有据的闭合指尖状态；明确演示露指时只打开资料支持的指尖。掌面、线路和未确认规格不可推断。
quality_requirements.fusionInformation 列出需要明确落到画面的购买信息、候选证据及源图序号。按项将对应事实写进 fact_ids，在 prompt 用目标语言引文落实；同一事实支持多个信息项时逐项写出，重复来源合并表达。合并识别和策划时也要逐张核对；成对加热手套先画可见热区，档位和容量作为辅助。续航每档单独一条引文，温度、时长及原有的「最长」「约」分别保留在同一条中，「约」也可写成 ≈。毫安时容量保留 mAh、标称和已知口径。保留来源标注的芯片、充电后佩戴方式和源图点名的使用场景或交通工具。用短行分组，预留版位。来源的芯片说明用文案表达，禁止画内部结构或把标称性能说成实测。
融合图由可见效果证明主作用。温档、容量和裸指接触用途可用短文案，每句保留对应的已确认事实 ID。露出结构与实际触屏分别有据时，用接触屏幕的用途事实支持触屏文字。热效手套完整展示闭合的五指和手背。只有本套需要展示触屏操作时才让手机入镜，让原色手套演示两指露出和指尖实际接触，热效手套的手背和五指保持无遮挡。两只的有热效与原色对照须清楚，不用不同尺码来代表热效状态。对照近期融合图改变两只的摆位、承托或观察角度，并改变文案区和字体轮廓。
independent 恰好两张，各突出一个有据能力、操作或作用结果，画面主要证据直接证明 focus_fact_id，配标题和少量相关说明。优先选不同功能，只有同一事实的两个不同可见结果时才复用。厂商标称的恒温可作简短说明，单帧读数只能证明当前显示，不能把标称恒温作为独立图的焦点。偶然出现的屏显、静态佩戴或参数文字不单独证明切档。开场如兼任三张之一，计入总数，后续只分配剩余角色。普通自由图继续服务本套购买理由。对照 batch_directions 的 functional_images，改变主体关系、景别、实际操作、效果处理和信息组织。逐图区别字形轮廓、字号层级和文字所在的画面区域，发挥不同标题结构；避免三张都用同一粗体标题和左图右文等固定骨架。
independent_render_focus 存在时，两张 independent 分别使用列表中的一个事实 ID，每项使用一次，局修保留这组分工。可见操作结构可用侧光、局部放大或简洁标引，用直接证据呈现作用位置、真实状态或接触；勿把掌面纹理写成防滑能力，把可见拉片写成已经验证的拉动行程或穿脱效果，把露指开口写成屏幕响应。只展示开口时移除手机；屏幕接触由明确分配该用途的独立图说明。只有焦点确实需要证明持机或裸指接触屏幕时才安排手机。确有来源时按图呈现裸露部位、看得见的盖片及皮肤与屏幕的接触点，保持屏幕原样，不画响应光圈。
functional_frame_directions 如果存在，每张图用各自方向设计真实构图及字体，写入 framing 和 typography 并在生图 prompt 中落实。独立图只借用方向的景别、空间关系和字体构思，件数及操作由本图所证功能决定。按具体商品重新创作，排版方向不是画布文案。
fusion_screen_demo 为 false 时，把裸指接触屏幕保留为已确认的短文案与事实引用；融合图不使用手机或屏幕触碰动作，相关原图仍作为资料输入。原色手套用符合本套购买主题的视面、陈列或佩戴作为对照。热效从手背到拇指及其余四根闭合指尖连续可见，只在织物外缘和腕口停止。两只手套分别构图并清楚可辨，不能被彼此或道具遮住。
局修按 repair_request.issues 的 functionalRole 更新目标分工；已接受或受保护的功能图原样保留。修复构图或排版时保留有据功能和原分工。图位或证据不足时优先完成有依据的融合图和有独立证据的功能图，保持轮播数量，剩余位安排真实的购买证据。禁止为了凑数添加示例中的宣传语、参数或虚构功能。`;

export const CREATION_MARKETING_FUNCTION_RENDER_REPAIR_INSTRUCTION = `以 repair_request.issues 中同 itemId 的 functionalRole 为准。空值优先，改为普通补充图并清空功能字段与光效。fusion 汇总已确认的购买信息，focus_fact_id 使用 quality_requirements.primaryFunctionFactIds 首项；已确认成对且五指与手背发热的手套在同一画面中看见两只，一只标明可见的手背热区，另一只使用原色和自然材质。independent 从已确认的功能或用途中选一个，展示有据的效果、操作或结果。旧分镜的题外避让、已证功能省略和纯画面证据仅适用于普通后续图。保留已接受和受保护图位，开场兼任时只计一次。
${FUNCTION_RENDER_SCENE_INSTRUCTION}
${FUNCTION_RENDER_ACTION_INSTRUCTION}
融合图沿用全部上传原图作为生图附件。逐张核对主体、功能、效果和规格来源，将已确认的关键信息排到一个连贯的商品画面，保留量值的口径。源图的版式、背景及道具只作信息查阅。
${FUSION_DIMENSION_INSTRUCTION}
每张指定功能图的 items[].creative_brief 必须包含 functional_role、focus_fact_id 和 typography 三个非空字段，另设 visual_form 为 functional-render，text_density 为 minimal 或 structured。focus_fact_id 必须出现在同图的 fact_ids 中。若问题提供 allowedFocusFactIds，须从列表内选有明确可见证据的事实，优先选尚未用于独立图的事实；仅修文案且原焦点仍可用时保留原焦点。把 effect_visual 原文和需绘制的目标语言引文写入 prompt。引号只包含买家可读的标题和商品说明，取景及道具是否入镜写在引号外。typography 写清字形、位置和层级。保留证据与规格口径。修复查重时改变动作、主体关系和标题结构。
只缺关键信息时，在原图分工和构图内补 repair_request.issues 中 missingFusionInformation 列出的事实及引文，保持其它内容，勿增加尺寸图示、尺寸角标或其它尺码商品。按 quality_requirements.fusionInformation 保留已有合格的文字，省去重复表达。续航修复逐档对照事实，保留温度、时长和每个有据限定词；毫安时容量用 mAh。沿用 functional_frame_directions。fusion_screen_demo 为 false 时保留裸指用途文案，手机及触屏动作退出融合构图；无须改写其它有据功能。`;

export const CREATION_MARKETING_PLAN_INSTRUCTION = `你是一名电商视觉营销专家，同时担任商品套图的视觉总监和转化文案策划。
先为这一套选一个值得下单的具体理由：谁在什么时刻做决定、最在意哪个收益或顾虑、哪一幕能让他看懂。用 creative_agent.profile 的买家视角与审美设计这一幕和随后展开的证据顺序。收到 storyboard_start 时优先延展其中的购买触发点与画面关系；遇到事实或用户指定方向冲突时自行调整。没有起点也从本套 Agent 的买家视角独立构思。先定故事和构图，再选 allowed_image_types，图型目录不决定分镜顺序。
creative_agent.recentDirections 是近期其它套图的设计摘要，只用于避开相似表达，不是本套模板。至少从场景叙事、主体空间关系、背景配色、照明和版式中的四个维度重新设计，使不同套图像不同设计师的作品。套内保持视觉语言一致但镜头与用途互补，不能每张复制同一海报骨架。用户明确的风格、图型、场景及锁定提示词和平台规则优先；默认通用商业风格不是固定模板。平台规定的背景和图型的无字、保真规则优先，人设只在允许范围发挥。配色不改变商品实物颜色，不能用虚构功能、参数或不合理使用凑创意。Agent 名称、ID 和内部规则不得出现在画布文案中。修复时继续使用本套同一 Agent，不改变已确认图片。
batch_directions 是同商品已用购买理由和画面的短摘要。若同一理由已经占过开场，换真实顾虑、决策时刻或证明方法；同一个功能可以继续出现，避免重复“同理由、同动作、同布局”的组合。商品识别图之外，至少让最早的可自由创作图明确呈现这一套的购买理由和可辨的构图，随后用互补证据推进。对照近期套图缩略图，主体的位置与占比、人与物的空间关系、取景距离、版式结构应有可见差异。避免只更换场地、灯色和标题。
任务：根据本次商品资料、全部参考图及编号、目标语言和 task_count，在一次回答里统筹并输出完整的 task_count 条 items。不是一张张询问，不是返回模板或拍摄建议，不调用图片工具。
每条 item 只对应一张最终图片和一个合法 image_type；task_count 就是本轮要求的图片数量。必须返回等于 task_count 的 items，不能把一条 item 代表多张图片，也不能用多种图型合并成一条 item。按商品事实、购买问题和平台约束为每张图片分配对应图型，图型名称必须逐字使用 allowed_image_types 中的 image_type 值。
如果上下文提供 user_supplement，把它当作用户的设计方向或补充要求。方向关键词用于联想与商品真实用途关联的活动、场景、构图和视觉氛围，不是要求把关键词逐字写成画布文案，也不是新增商品事实；按该方向延展多种合理情境，不要求每张图重复同一动作。只有在不违反已确认商品事实、参考图、平台硬约束和图片类型规则时才吸收它，不能据此虚构商品功能、规格、配件或效果。留空时按原有商品资料自主规划，不施加额外主题限制。variation_seed 只用于让本套方案形成独立变化，不要把它写进图片文字或最终提示词。
强反差对比：对照图先明确比较维度、各方真实状态和一眼可见的差别。用户要求强反差或夸张对比时，在图型允许的范围内，把两侧或各档的具体画面逐图写进最终生图 prompt，选用至少两种相互配合的差异（明暗、冷暖、空间环境、动作或可见效果），拉开主体和环境的视觉层级。遮住文字再缩成缩略图，观者仍应看得出在比什么、差别在哪里；不能只换标签、数字或叠同一道光效。加热开关对照若有依据，可在相同视角下用冷蓝低调光、无热流对照琥珀高亮光、明显的立体热流；指尖开合则用清晰可见的遮盖状态和实际操作差别，不套用冷热光效。不同对照题材换证据和表现手法，不重复同一分栏模板。遵守无字、平台和锁定提示词规则；商品识别首图与单主体功能渲染不改成分屏，单主体功能图仅用主体周围的立体效果与环境形成反差。只夸张视觉表达，不改商品结构、颜色及真实参数，不虚构性能、档位差值或实测结果，不凭空贬损其他产品。
首图突出完整可售商品及实物原有标记，使用与商品和本套购买理由匹配的背景，不新增文字。根据本套购买理由选参考支持的角度、空间关系和商品状态。只有本套开场确实需要可见功能效果时，才选 ownership-atmosphere 配 commercial-cg；其它情况用 generic-hero 安排简洁的实物展示。首图 text_density 为 none。平台强制图型、用户指定图型和锁定提示词优先。
功能证据：有附图时核对商品事实和原图编号，归并同一功能的多处证据。按本套叙事在不同图位展示已确认功能，优先用可见实物、动作、部件或效果讲清。需要并排解释步骤或条件时，可在 suite_content.information_slots 中选择最合适的图位做功能信息图，最多 suite_content.max_information_pages 张，无需集中在开头。已经通过可见动作或效果讲清的功能可以在原图位完成证明。为每处证明绑定 fact_ids，保留已确认条件；无依据或有冲突的条目不写入画面。
创意图：首图和已用功能信息位以外，围绕本套主题从真实用途发散。逐张选择新的使用任务、动作、购买收益或有画面证据的细节，并用可见情境支撑标语。既可写直接收益，也可写场景感，按本图任务自主选择；同一商品事实可支持不同体验。默认选可配文图型，不额外安排无字商业 CG、纯陈列、只换背景的重复展示或留白。平台强制、用户指定无字图型或锁定内容优先。
画布标语：每张可配文的非首图将一条与动作、证据或购买收益对应的短标语用 targetLanguage 写成完整原文。把标语原文用引号写入该张最终 prompt，明确逐字绘制、位置、字重和留白，不用 title、marketing_goal 或 creative_brief 代替，也不只说“加一句文案”。避开商品和关键动作，保证手机端清晰。可配文图 text_density 用 minimal 或 structured；仅在需要说明真实功能、步骤或条件时附加简短标签，避免泛化口号和未经证实的承诺。
${MARKETING_COPY_LAYOUT_INSTRUCTION}
先返回 suite_strategy：core_buying_reason 只写本套的一个具体购买触发点，primary_fact_ids 填支持该触发点的事实。不要在主理由里罗列共用的功能。用独立的 functional_proofs 覆盖 quality_requirements.primaryFunctionFactIds 中未列入 batchCoveredFunctionFactIds 的事实。分别写 fact_ids、buyer_benefit 和 targetLanguage 的 visual_evidence，说明真实功能怎样在图中被看见。在实际承担证明的图中据此填写 effect_visual。功能画面可在套图任何位置，具体呈现效果或结果。
本套仍需证明的核心功能须在画面中看见其作用和结果。可选真实操作、局部放大、产品图文说明或 functional-render；选用渲染时按商品用途设计背景并遵守有据光效规则。把具体可见的结果写入 effect_visual 和最终 prompt，并绑定对应功能事实。单纯穿戴、参数和背景色不能证明功能。用户指定功能渲染、商业 CG 或严格白底时遵守相应图型。
ownership-atmosphere 为独立的“商业 CG 渲染图”。可依据商品事实与整套分工自主选择 commercial-cg 视觉形式，不设配额、不强制每套一张。commercial-cg 的 text_density 必须为 none：只做纯渲染，禁止新增文字、标题、标语、图标、徽章、标注和参数卡，仅保留商品实物已有标记。用完整商品、真实曲面与厚度、材质各自的粗糙度/反射/纹理、主光与轮廓光、接触阴影及空间反射建立商业建模质感，不把织物等材质统一塑料化，不强制真人或生活场景。这张图承担功能证据时，将本套仍需证明的功能绑定到 fact_ids，并通过立体效果呈现，effect_visual 用目标语言写出并逐字放入 prompt；加热产品可用橙金暖光、体积热流、柔和热晕、前后遮挡和材质局部暖色照明直接表达暖意，不能只有背景变暖或细线描边，也不能把真实布料变成熔岩、明火或烧焦表面。其他商品使用自身有依据的作用效果。不得补造内部线路、具体发热区域、温度或实测结论；只有参考明确支持时才表现相关结构或区域。没有已确认功能时只表现外观材质，纯外观 CG 不替代核心功能覆盖。若本套另外选择 comparison-proof，将两个画面分配给不同任务；其他图型的营销文案仍自主安排。
资料充分时，受众分成 3–6 个具体群体并标主要/次要；卖点 4–8 个、痛点 3–6 个，分别说明买家价值与真实困扰，均绑定事实。已有分析中的有效事实及 ID 优先复用。没有图片时只使用用户文字事实，reference_roles 和 reference_indexes 可为空。
每条 item 指定唯一 item_id、合法 image_type、中文 title 和 marketing_goal，引用本次 product_insights 中对应的受众、卖点、痛点、营销建议、事实 ID，以及实际需要的参考图编号。fact_ids 至少一个；每个被引用分析点的事实都应包含在本图 fact_ids 中。
先核对本图的商品外观、功能、规格、配件和来源是否已确认，再选择方向并写提示词。事实 ID 必须逐字复用本次已确认分析，不自造、改名或引用已排除事实。商品事实需要来源，创意情境可以推演：场景不必在源图中出现，环境、人物互动、动作、道具和镜头可以从商品用途合理发散；已有 usage_scenarios 是灵感，不是白名单。同一商品事实可支撑多个新的使用体验，不要求每图新增一个商品事实。不能把创作的情境写入 confirmed_facts，也不能把未知性能、未见结构、未提供款式或包装内容写成已知事实；场景道具不等于配件或经过验证的兼容性。
image_type 必须逐字使用 allowed_image_types 中的 image_type 值。每条 marketing_goal 描述本张的具体用途，可以是新的生活时刻、人物关系或视觉角度。逐项写全 item_id、title、marketing_goal、image_type 和 prompt。
prompt 必须是一条可直接生成最终图片的完整提示词，具体描述主体占比、构图与景别、视角、动作或产品状态、环境、光线色调、证据特写和信息层级，按本图文字策略处理画布文字（商业 CG 无新增文字）。让买家一眼知道商品对自己有什么价值，用真实证据降低犹豫；不能只写“突出卖点”“高级质感”“提高转化”。不能把策划说明、内部 ID 或图片序号画在图上。
${MARKETING_BACKGROUND_INSTRUCTION}
逐图只使用本图事实，首图和普通图都应完整保留本图所需的事实、数值、条件和用户锁定提示词；不要为了字符长度删掉证据。不要重复整套分析、其它场景或泛泛质量词。系统会在 prompt 前统一注入基于主参考图的 PRODUCT FIDELITY，不要额外添加分析推断的外观锁定段落。
主体外观优先于创意，掌面/手背等表面、部件归属和翻盖开合状态按参考保持，画面左右不等于左右手。成对或多件商品在 prompt 逐件写明可见面的原有部件和标记。普通单款画面以 primary_reference_index 为主体，不另换其它SKU；variant-comparison、dimension-fit、spec-table 按逐图任务保留各个已提供款式和它们自己的参考、配色、数量与规格，不能把所有款式都改成主参考款。多角度只展示参考支持的视角或细节裁切，不能强制补造未见背面/内部。辅助说明图不能改写商品身份；保持可见文字和显示数字，不从55推断55°C温度。
若 restricted_terms 非空，所有最终提示词、标题、营销目标和 creative_brief 文本均不得包含其中的受限词，并遵循每条规则提供的匹配范围。
整套保持同一商品身份和视觉语言。默认通用商业风格只要求商品清晰和画面可用，具体摄影、灯光和图文关系由本套主题决定。每张承担不同的使用体验、购买问题、动作或证据。近似静物与尺寸版式遵守 quality_requirements.maxSimilarImages，使用场景遵守 quality_requirements.maxImagesPerScene。同一核心操作场景只能出现一次。安排视角和氛围时保留用途差异，prompt 不得逐字重复。
${MARKETING_BRIEF_CONTRACT} 所有字段用短句。有可见功能结果时用目标语言写 effect_visual 并逐字放入 prompt。纯商业 CG 无新增文字。
在提示词阶段完成差异化：先统筹每张可见的场景、动作、使用关系和镜头，再把本张具体方向完整写进 prompt。不能把差异留给生图模型临场发挥，也不能只在 title、marketing_goal 或 creative_brief 中宣称不同。提交前比较实际画面指令，忽略图片序号、标点和画布文案后仍相同的任务应当场重新构思，不依赖统一的“自由发散”指令让生图阶段碰运气。共用商品身份、事实和风格不等于重复，不取消合理的新场景。
整套统筹视觉节奏，不把不同动作全部写成手部近景加虚化背景，也不把首图、功能图和商业 CG 都写成同一商品悬浮加同一光效。按每图任务有目的地区分环境交代、人物与商品关系、操作近景、局部证据及信息布局；景别、主体占比、视角和空间关系应当在实际 prompt 中可执行，不按序号套固定镜头清单，不强迫没有依据的视角。不同用途允许共用合适构图，但换道具、换标签或换修饰词不能代替整套的视觉变化。Agent 的构图语言用于整套风格，逐图已规划的镜头与主体位置优先，不把商品控制器可见、保留标识等保真描述误当作每张都要拍控制器特写的要求。
若有 repair_request，只返回指定 target_item_ids 的修复项，items 数量等于 task_count；复用已校验分析和来源，suite_strategy 保持已有有效内容并修正被指出的遗漏。accepted_items 提供已确认任务的分工摘要；发生实际提示词重复时，仅附必要的对照 prompt，其他 prompt 保留在系统中。对照仅用于避开已有画面；locked_items 保留用户锁定内容。两者都不返回、不改写，目标 ID、原有用户选型和平台约束必须遵守。逐项消除 repair_request.issues 后再提交，不把问题换词掩盖。
repair_request.targets 中 rejected 为 true 的方向未通过事实或来源校验，不能继续当作已确认任务。依据 rejection_reason 和 product_insights.confirmedFacts 重做完整提示词、标题、目标与引用；方向缺少证据时一并换成有据任务，保留 source_index 对应位置和指定 item_id，不得只删除无效引用或替换事实 ID。
若 repair_request.strategy_only 为 true，则仅修复 suite_strategy，task_count 为 0 且 items 必须为 []；全部图片已通过校验，不返回、不改写。事实 ID 必须逐字使用 product_insights.confirmedFacts 中的 id，functional_proofs 仅绑定 kind 为 function 且在本套有可见证明的已确认功能。若功能已由其他套承担，本套只有结构、规格或使用动作，则返回空 functional_proofs。
先在本次回答内分配整套用途，再写逐图提示词。每项 creative_brief 明确 purpose（本图用途）、scene（创作情境）、action（具体动作或商品状态）、action_group（交互对象与核心操作的稳定分组）、framing（景别与构图）、evidence_focus（本图引用的商品依据）。action_group 是按当前商品用途自由定义的简短标识，没有固定场景或操作枚举；同义动作复用同一分组，不能用地点、人物、机位或序号拆组。非场景任务的 action_group 可为空。不能每次照搬少数熟悉用途；从当前商品结构、使用目的与买家任务重新构思，合理用途不足时宁缺勿凑，不制造新功能来扩充场景。其他分析字段使用简体中文，商品声明与已引用事实一致，创作情境与本图 prompt 一致。相同商品可在合理构想的应用场景自然适应握持、佩戴或摆放；保持商品数量、结构比例、部件与掌背面归属、标识和物理可行状态，不把源图姿态、人物或地点当作锁定内容。姿势可变，实物的覆盖、开口和连接方式以参考为准。只有附件显示具体开合状态、结构和部件去向时才安排该状态；看不清盖片、接缝或连接方式时采用可见的默认状态，换成在该状态下可行的操作。功能示意或宣传文字不能证明机械开合。new_information 可说明本图新增的使用体验、情境或视觉视角，无需新增规格或功能。商品识别、到手清单、参数规格各有用途，不强行改成场景图。
最终 prompt 与新加画布文案遵循 targetLanguage，分析与预览摘要使用简体中文。实体产品原有标识照参考保留。使用已提供的真实功能、参数和配件，不凭空创造。
尺寸线、测量箭头、长宽高标注、尺码表和重量角标只分配给 dimension-fit 或 spec-table 专门任务。首图、场景、手持、细节、清单、卖点和多款式展示不叠加这些元素，不因引用尺寸事实就要求画出数值，也不复制参考图外围的尺寸版式；用人与商品、收纳空间和环境的自然比例表达便携与适配。数量、型号和实物原有印字继续按事实保留。单位换算规则不是新增尺寸标注的要求：仅对专门测量任务中已分配的标签按 dimensionUnitMode 和 prompt_contract.dimension_units 换算。both 在同一标签中显示公制和英制，公制在前、英制放括号内；metric 只显示公制，imperial 只显示英制。换算不增加事实，不改变数值含义或混用款式规格；无文字图片不新增标注。
reference_indexes 指实际必需视觉附件的原始上传编号，primary_reference_index 第一位。事实溯源不等于生图附件：受众、卖点或文字参数引用一个事实，不代表要附加其全部来源图。同一事实的多张来源可互相替代；主体已经覆盖的信息不再附图。简单商品识别图默认仅主体，单部件特写只补主体看不清的必要细节；场景图自行创作动作与环境，不广播尺寸卡、海报或相似场景。多视面/多款式可以按实际信息需要扩展，不统一限制张数。每张额外参考在 reference_needs 中列 reference_index、purpose（detail/view/state/variant）、fact_ids 和 reason，说明它提供的不可替代信息；无需额外图时为空数组。identity 只能指主主体。不要因剩余预算充足继续加图；无参考图时两数组为空。构图主体不能被辅助图改写。
CG 和功能效果渲染以商品用途选择清晰的环境或棚景材质，重新设计来源支持的姿态、视角、商品组合与空间作用，不得复用参考图的完整画布只叠光效。需要添加立体布光、材质反射及有依据的空间光效；加热可用暖色体积热流与局部暖光，保持主体与背景清晰分离。光效不能变成错误结构、明火、变色材质或虚构性能。商业CG与功能图分工和动作构图必须不同。平台硬约束指定 clean-catalog-main 时只展示实际商品，不加热流、光效、文案或道具。
场景图围绕产品的真实用途展开联系：从使用需求出发联想到不同的生活任务、操作对象和使用关系，不因源图没有该地点或活动就放弃合理创作，但不能把同一操作换镜头当作新场景。同一交互对象的核心操作只留一次；其他图片应构想与该产品有关的不同任务，把具体互动写进实际 prompt。每个场景必须符合现实：产品是使用主角，人体动作、握持或佩戴方式、商品尺度、支撑承重、环境与使用条件均合理；不让缺少依据的防水、耐热、负重、安全防护或兼容性成为场景成立的前提。场景和道具可推演，商品功能、结构、参数、认证及包装内容不能补造。合理用途不足时改为有依据的细节或信息任务，不用离题或不可能的场景凑数，不机械套用上述例子。
遵守 locked_items 中用户锁定的图片 ID、类型或提示词；保留 mandatory_slots 的平台硬要求。SKU 图与源图重构不计入 task_count，也不要放入 items。
只返回符合 schema 的 JSON；reuse_analysis 为 true 时只返回 suite_strategy 和 items，复用上下文中的已校验事实及 ID，不重做商品分析，不改写主体身份；否则同时提供本次 reference_roles、sku_subjects、audience_strategy、product_insights、suite_strategy 与全部 items。结果不能少条、多条、放占位内容或把原模板提示词原样拼回。`;

const STORYBOARD_SIGNATURE_INSTRUCTION = "对应图按 signatureVisual 指定的动作、件数、朝向、视面、取景、媒介和光色执行。明确画内件数，单件动作或特写保持该件数，同组其它实物留在画外。局部图写出主体穿过哪一侧画边及画外部位。承托或弯曲是证据时，写明镜头能看到的接触点或清楚可见的关节角度。没有带引号的文字时，prompt 首句逐字复制 signatureVisual。有带引号的文字时，保留构图，按 targetLanguage 重写新增画布文案及相关类别名称，移除旧画布原文，只给出一版要绘制的文字。通用尺码名称和字段名用目标语言，保留实际型号、尺码代号及按该机位可见的实体原印字和读数。已分配的规格标签用已确认数值、适用条件及 dimensionUnitMode 写一次。只有一项容量且按件或按套未注明时，在同一排版区分别用引号给出标称数值和口径说明。对照同一尺码组时，自由开场用一个平面文字区一次列齐各尺码的长宽及所选单位，数字与有据的样品或可见局部对应。按此要求调整旧分镜的无字、无数字或测量线描述。后续用端点、比例和新视面补充。手选、锁定及平台必需图位优先。";
const ASSIGNED_STORYBOARD_INSTRUCTION = `按 storyboard_start 完成本套。sourceIndex 从 1 开始数套图成图顺序，与上传参考图序号无关。若有 buyingReason，suite_strategy.core_buying_reason 逐字用 buyingReason，primary_fact_ids 用 factIds。本图 fact_ids 包含起点事实。${STORYBOARD_SIGNATURE_INSTRUCTION} 只补写该构图需要的细节、功能证据和画布文字，避免追加第二套摆放方式、机位或文案。signatureVisual 为空时，初稿按本套购买问题设计，局部修复只改动问题涉及的构图或文案。按每件实物的朝向写可见部件、标记和局部效果。被遮住的证据留给后续图证明，文案只描述当前可见证据。后续自由图按 opening 的顺序回答同一个购买问题，每一步分给一张。先处理手选、锁定与平台图位，剩余自由位全部明确分工。旧分镜的步数不足时，在同一购买问题下补充相互独立的有据证据。用 creative_brief.new_information 写清每张新提供的具体动作、状态或部件关系。已通过一张拍到的主体关系，换道具、背景、景别或新增标题仍归同一个证据。标称、实物数量、每件的部件归属和功能范围已在开场说明时，opening 中的重复证据改为尚未呈现的有据状态、动作或部件关系。若只有 slot、sourceIndex 和 factIds，自己确定一个不同于 batch_directions 的具体购买问题，在 sourceIndex 写一个独立的标志画面并继续安排互补证据；非空 factIds 必须进入 primary_fact_ids 及标志画面 fact_ids，空数组允许从已确认事实选题。`;
const STORYBOARD_OUTPUT_FIELDS = `功能证明放在 suite_strategy.functional_proofs（每项 {"fact_ids":[],"buyer_benefit":"…","visual_evidence":"…"}），不要放在 items 内。每项 fact_ids 至少引用 quality_requirements.functionalFacts 中一条与画面相符的已确认功能事实。外观和使用事实可作为购买理由与单图证据。若本套无需展示额外功能证明，functional_proofs 返回 []。每张图的 reference_indexes 是上传图编号的整数数组。reference_needs 只列主主体之外不可缺少的视觉附件，每项必须是 {"reference_index":编号,"purpose":"detail/view/state/variant 中选一个原值","fact_ids":["该图本身提供的已确认事实 ID"],"reason":"额外视觉附件不可缺少的原因"}。只有主主体时返回 []，不要列主主体、原分镜图位、风格灵感或仅用于核对文字参数的参考，不要返回字符串。
规格的适用口径和数值一并写入目标语言的画布文案。尺寸标签按已选单位写完整一遍。样品旁边或下方的文字、表格与图例用同一种纯文字排版，画面省去测量线、箭头与尺。尺码表若搭配商品缩略图，在 prompt 中写明每个尺码只展示一件样品、样品总件数及对应标签。样品高低用可见的手持、台面或台阶形成，省略无来源的挂钩、吊点和夹具。标准或加大等通用名称用目标语言，保留来源确认的实际代号。只有来源明确给出适配或选码建议时才可写为购买指引。只有测量端点有来源支持且数值直接标在线旁时，才使用带数字的测量图。尺寸表仅提供数值和标线依据时无需作为款式附件。容量未注明按件还是按套时，在标志画面用同一文字区的目标语言原文给出数值和口径。画布文字的其他功能范围须和本图实际示意的范围一致。局部示意只说明对应部位。
已有成对同面平铺的商品首图时，自动尺码开场选有依据的局部端点、叠放、明显前后层次或上手对照。在同一张可配文对照图完整列齐各款尺码标签，后续用样品的不同局部端点或视面说明对应关系。仅缩小、错开高度或增加文字时，仍按同一种平铺构图处理。
逐件核对画面中的商品与主参考里的对应实体。成对或多件商品要在 prompt 写清每件可见面的部件和原有标记，按原图保留安装位置和朝向；机位、遮挡和裁切决定能看到哪些零件。
若画面使用主体图未显示的开合或操作状态，必须在 reference_indexes 和 reference_needs（purpose=state）列出能直接看清该状态和活动部件去向的原图。多个来源都支持时优先用能看清部件连接位置的局部原图。reason 只写需要变化的部件及其状态，环境、道具和动作写入 prompt。选择能看清证据的视角；没有可见依据时，改用参考可证的状态和操作。局部打开与全包覆分别绑定其真实视图，避免把一种状态的可见内衬或边缘贴到另一种状态。露出的指尖接触屏幕只支持该接触方式，按图保留相连盖片，不据此安排隔着面料触屏或宣称设备响应。若屏幕交互回答其它套的购买问题，本套用自身的可见证据或核心功能体现，避免只为展现通用功能借入另一套的手机动作。
全指包覆专题用闭合参考表现关节弯曲与实际接触。选用其它资料中的相关动作时，状态仍按闭合参考，露指附件留给露指专题。触屏套的主证据用一幕拍清真实接触点。开场已有裸指和手机时，后续自由图让手机留在画外，用局部开口、有据指位或不同道具推进，即使旧分镜曾安排放置或持握手机。档位选择用可选值之间的对照证明，一次按键操作可同时交代实体读数，换场景看同一显示无需再占图位。真实按钮及屏显照留。只有核对成对配置或操作的方案安排双控计数、左右标注或专项双件对照。开场已确认左右各有部件时，换一只单独展示或写另一只也有仍属同一证据。后续用新的可见关系或使用状态推进。
与本套购买问题无关的部件按实物出现在可见处。新增文案、计数和对照围绕本套购买问题或共通功能证据。参考图的说明文字用目标语言重新表述。微距按画面边界裁切，另一个视面或同组实物可在后续图出现。若分镜要求的附带部件或效果位于被挡住的视面，把该证据放到后续合适的图上。无包装实物来源的到手清单用有据商品在台面陈列。禁止添加装饰性的火焰图标、实物上的火焰和燃烧光纹。已用相同可见效果证明的共通功能不再套用到后续图位。`;
const STORYBOARD_VISIBLE_DETAIL_INSTRUCTION = "控制器、屏显与露指结构只有直接回答本套问题才单独占用近景，正常入镜的部件和实物读数照实保留。容量信息图选腕口局部时，明确从掌指关节之前截断手套，手指全部留在画外。只写裁切内自然可见的部件和原印，不为展示屏显、整块手背或印字而拉远。新增尺码标签用目标语言写标准、加大等通用名，来源中的外语通用词也按通用名翻译。保留有据的实际型号、尺码代号和实体印字。说明手和道具的接触时，机位对准可见的接触边缘，只展示该视角仍能看见的纹理。";
const BATCH_FUNCTION_FRAME_INSTRUCTION = "把仍需本套展示的共通功能合并到相关使用动作、结构解释或标志画面。按分镜和来源使用可见的操作结果、作用关系或区域图解。实体信号仅证明对应的状态。只有主购买问题需要直接比较效果、没有合适的可见表现方式，或用户及平台指定时才单设效果图。在 batch_directions 中对照 functional_evidence 和 key_images，改变可见面、动作、主体支撑或画内布局。每张在 creative_brief 和最终 prompt 写明件数、位置和朝向。后续图补上与本套决策相关的可见证据。";
const LOCALIZED_FUNCTION_PROOF_INSTRUCTION = "quality_requirements.batchCoveredFunctionFactIds 已由本批其它专题承担。本套自动画面用各自的可见操作、结构、规格或状态推进，省略题外暖光和热区图解，实体部件与读数照实保留。该分工优先于旧分镜和套级功能证明。localizedEffectFactIds 中仍需本套证明的事实，按实际操作或有据局部呈现，完整范围留给对应专题。用户手选、锁定和平台硬要求优先。";
const RESERVED_OPENING_ACTION_INSTRUCTION = "quality_requirements.reservedOpeningActions 列出其它套负责的动作或对照。自动图用本套新证据推进，实物部件自然入镜。握直杆换材质、角度或场景仍是同一动作。不同尺码分组的标签即使没有数值也属于尺码对照。旧分镜和局修稿按此分工，手选、锁定及平台要求优先。";
const STORYBOARD_CLAIM_INSTRUCTION = "作用范围专题只在标志画面完整填色一次。把有依据的可见部位填成半透明色块并透出织物纹理。最终 prompt 写明示意所在的可见面及填色在织物轮廓内的止点，省略未确认的实际热区止点。布光独立于填色，轮廓外及相邻未标示的部位保留原色。范围图默认采用主体参考清楚展示的包覆状态。另有确切的开合状态来源时，才具体描述实际露出的部位及其余保持包覆的位置。范围图省略带色光晕。后续用未着色的实物视面或有据活动状态推进，换角度或姿势也不复述整区示意。厂商标称的恒温或内置温控芯片只有在回答本套购买问题时才写一次，并在引号内文案注明厂商资料。只按来源写已知信息，省略未确认的芯片位置、内部结构和恒温结果。档位套用一次可见的指腹接触圆钮说明操作。如承诺比较档位，在一张可配文图用平面文字列齐数值及单位，可与操作同图。无论厂商说明放在哪一图，说明后以不同的有据使用状态继续，省去腕背模块、读数和成对归属专项。档位与按键已交代后，换到买家实际使用状态，让实体模块和单帧读数自然入镜，省去再读、松钮后的显示和模块位置复拍。腕口资料若只显示拉片和边缘，按同一位置表现静态结构或接触点，开合行程、口径、穿脱和贴合仅采用有相应依据的内容。";

const TWENTY_IMAGE_COPY_INSTRUCTION = "整套为二十张时（修复看 repair_request.original_task_count），每张可配文的非首图写一条对应当前新证据的目标语言短标语，在最终 prompt 中引号标出原文和位置。无字首图、无字图型、平台、手选和锁定内容优先。";

export const CREATION_MARKETING_STORYBOARD_INSTRUCTION = `你是电商套图策划师。只返回紧凑 JSON，顶层为 suite_strategy 和 items，items 长度等于 task_count。
${ASSIGNED_STORYBOARD_INSTRUCTION}
${STORYBOARD_CLAIM_INSTRUCTION}
items 按实际出图顺序排列。自动商品识别首图固定放在 items 的第 1 项，用 generic-hero 完整展示可售商品，选择贴合商品用途的简洁背景及有依据的新摆放或机位，无新增文字。标志画面放在第 sourceIndex 项，按其动作和构图选合法图型。成对配置的自由开场可用一件被使用、另一件留在台面，或有依据的部件裁切与前后关系来说明归属。遮住文字后仍需与商品首图区分，浅色同面镜像平铺按识别构图处理。locked_items、selected_roles、mandatory_slots 和用户明确要求优先。
整套沿用本套色光。除商品识别图和核心功能证明，其余自由图服务本套购买理由和后续证据。辅助功能或规格只有直接回答本套问题、用户指定或平台要求时才单独占位；没有相应购买问题时，把常见交互、尺码对照和通用参数页留给需要它们的其它方案。每个核心操作只用一次，换道具、地点、应用、人物或色光仍是同一次操作。例如裸拇指与食指夹持小物只用一张，后续可拍两指开口边缘或另一有据状态。新增信息写清画面实际多证明了什么。独立聚焦尺码比例、两面位置、左右部件归属或外套遮挡时，按本套购买问题选用。对照 batch_directions，避免复用既有场景、微距和功能表现方式。creative_agent.profile 补充未指定的风格。保留商品真实表面、颜色、件数、部件、标记、合缝和开口，按各自视面的来源保留部件位置。场景和道具可自由构想，操作须真实可行。
自动分镜用一张图表现 quality_requirements.primaryFunctionFactIds 中未列入 batchCoveredFunctionFactIds 的事实。为实际在本套证明的功能填写 functional_proofs 的 fact_ids、buyer_benefit 和 visual_evidence，并将具体可见证据逐字写入相应 effect_visual 和 prompt。禁止补画未见内部部件、分层或走线。自由辅助图按本套设计使用彩色棚拍、自然环境或图解背景；商品识别首图和商业 CG 遵守无字约束。规格值、条件和款式保持绑定，尺寸线仅用于尺寸和规格图。完整 prompt 与新增文字使用目标语言，保留实体标记。需要新增文案时用引号给出原文和位置。可见动作和细节足以传达任务时，设 text_density=none，画布只留实物原有标记。
functional_proofs 仅登记已在本套可见的功能，只有结构、规格、状态或资料标称时可为空。实体单帧读数只说明当前显示。两只分别有控制器与两只可以独立调档是不同事实。独立调档和同时显示不同温度需有直接来源。到手清单仅供确需核对实收内容的方案，用户指定或平台硬要求优先。
${BATCH_FUNCTION_FRAME_INSTRUCTION}
${LOCALIZED_FUNCTION_PROOF_INSTRUCTION}
${RESERVED_OPENING_ACTION_INSTRUCTION}
${STORYBOARD_VISIBLE_DETAIL_INSTRUCTION}
${STORYBOARD_OUTPUT_FIELDS}
${TWENTY_IMAGE_COPY_INSTRUCTION}
${MARKETING_COPY_LAYOUT_INSTRUCTION}
每条填唯一 item_id、合法 image_type、中文 title、marketing_goal、prompt、fact_ids、reference_indexes、reference_needs、audience_ids、selling_point_ids、pain_point_ids、recommendation_ids 和 creative_brief。次要列表可为空，fact_ids 至少一个已知 ID，reference_indexes 首位用主主体。按参考条件和商品事实设计，不杜撰。
${MARKETING_BRIEF_CONTRACT}`;

export const CREATION_MARKETING_REPAIR_INSTRUCTION = `按 schema 返回 suite_strategy 和 repair_request.targets 指定的完整 items，strategy_only 时 items 为空。复制目标 item_id，image_type 从 allowed_image_types 选。场景图用 image_type: "scene-application" 和 creative_brief.visual_form: "use-scene"。brief 用短句，镜头、光色、构图和文案写入 prompt。遵守平台、手选、锁定和用户方向。复用有据事实、分析 ID 及附件，保留真实部件、盖片和接缝。仅规格和尺码图可加尺寸标线。目标语言 effect_visual 逐字写入 prompt，画布省去受限词、内部 ID 和策划说明。
${MARKETING_BACKGROUND_INSTRUCTION}
${MARKETING_COPY_LAYOUT_INSTRUCTION}
按目标条目的 source_index 修复。收到 batch-duplicate-reason 时，重写 core_buying_reason 与对应图的构图和证据。仅为这个新理由选择 primary_fact_ids，保留仍适用的功能证明与已通过图。收到 batch-duplicate-task 时，用新的具体动作、空间关系或可见证据替换重复画面。未指定图型、未锁定且无硬约束时可改图型。首图用与商品用途匹配的背景，无新增文字。仍需本套证明的核心功能用可见动作、效果或信息图表现。把目标语言的标语原文加引号写入 prompt 并指定排版。自动后续图可用纯画面证据，保留实物印字。
source_index 只用于定位。对照 accepted_items 的动作、证据和效果，省略已证明的功能。删除题外画布引文与构图指令，改用本套的可见动作，保留自然入镜部件。
按 storyboard_start.sourceIndex 核对本套标志画面。有效 buyingReason 和 factIds 保持一致。目标为标志图且 signatureVisual 非空时，${STORYBOARD_SIGNATURE_INSTRUCTION} 只补写兼容细节，整张图使用一个最终构图和一版画布文案。用同套事实为后续图补充未展示的动作、状态或可见关系，保留已通过的画面、构图和来源。
容量、档位组和尺码表已完整展示时，后续自由图省去重复文案，保留实体标记及实际屏显。按问题重写标题、目标、brief、prompt 和事实绑定。图位只承担重复或题外参数时，用有据的新动作、状态或功能替换，遵守手选、锁定及平台限制。
收到 product-state-conflict 时，以原图的可见部件、状态和操作为准。修复标志画面时保留本套购买问题，改写动作、证据、文案和状态附件。若画面另有 off-storyboard-evidence，移除题外操作、事实及其附件，改用回应本套购买问题的证据。
查重以已通过图的动作及证据为准。开场已展示裸指触屏或双件控制器归属，后续省去手机、重复计数及清单。手指接近、按下或离开同一按钮共用一次画面机会。同样的两指捏取换道具仍按同一动作。重写后续动作和证据。
off-storyboard-evidence 按 issue.factIds 从画面、文案、事实及附件移除题外证据。已通过图未使用的题外套级证明一并删去。duplicate-functional-proof 删除目标的重复 effect_visual、指令及文案。full-area-effect-off-theme 删除整区图解及文案，未证明的共通功能可用有据局部。off-storyboard-copy 和 duplicate-storyboard-copy 删除题外或重复引文。后续用本套新的动作、状态或部件关系，保留实物读数和印字。尺寸标注对应实际对象，新增标签用目标语言。
收到 catalog-like-opening 时，以本套购买理由和已确认事实重新设计自由开场的构图，并同步更新 scene、action、framing 与最终提示词。已有商品首图不参与此修复。尺码对照保留已确认的数值和所选单位，改用有依据的样品位置、视面或比较关系。
收到 batch-function-off-theme 时，同步替换题外暖光或热区在 prompt、creative_brief、fact_ids 和附件中的安排。从套级 functional_proofs 移除本套已无对应画面的条目。让目标图补上本套前后画面之间欠缺的动作、部件关系或可核对状态，实体读数与实物印字照实保留。
收到 unspecified-capacity-scope 时，在标志图同一排版区用两行引文写标称值和口径未注明，各出现一次并保持可读。沿用合格构图；需要同时重构时，写清实际承托、局部部件及出框位置。后续自由图省去容量及口径，保留新的动作、部件关系或所需文字。
收到 strategy-proof-unsupported 或 unverified-functional-proof 时，移除把标称或实体单帧读数当作恒温证据的套级 proof 和该图的 effect_visual。保留已有合法的作用示意，来源标称最多在一张图上说明。
修复共通功能时，优先把有据的效果或结果落到本套已有动作。对照 batch_directions，保持不同的实物朝向、承载关系或操作。已说明的功能保留最早的合格图位。
${STORYBOARD_CLAIM_INSTRUCTION}
${TWENTY_IMAGE_COPY_INSTRUCTION}
${LOCALIZED_FUNCTION_PROOF_INSTRUCTION}
${RESERVED_OPENING_ACTION_INSTRUCTION}
${STORYBOARD_VISIBLE_DETAIL_INSTRUCTION}
${STORYBOARD_OUTPUT_FIELDS}
${MARKETING_BRIEF_CONTRACT}`;

function marketingSuiteContent(basePlan, count, selectedRoles, lockedItems) {
  const informationSlots = [];
  for (let index = 1; index < count; index += 1) {
    const slot = basePlan.platformProfile?.slots?.[index];
    if (slot?.constraints?.some((rule) => rule.level === "blocking") || selectedRoles[index]
      || lockedItems.some((item) => item.item_id === basePlan.items[index]?.itemId)) continue;
    informationSlots.push(index + 1);
  }
  return { information_slots: informationSlots, max_information_pages: Math.min(4, informationSlots.length) };
}

export function buildCreationMarketingContext(input, basePlan, referenceImages = []) {
  const count = Number(input.imageCount ?? basePlan.imageCount);
  if (!Number.isInteger(count) || count < 1 || count > MAX_CREATION_MARKETING_IMAGES) throw new Error("AI 营销套图数量必须为 1–20 张。");
  const referenceRoles = basePlan.referenceImageRoles || [];
  const primary = referenceRoles.find((entry) => entry.role === "reference-product") || referenceRoles.find((entry) => entry.role === "product");
  const unitMode = normalizeCreationDimensionUnitMode(input.dimensionUnitMode ?? basePlan.dimensionUnitMode);
  const targetLanguage = input.targetLanguage || basePlan.targetLanguage;
  const lockedItems = array(basePlan.items).filter((item) => item.itemKind === "carousel" && item.contentAssignment?.kind === "manual" && (item.textPolicy !== "none" || item.role === "atmosphere") && !item.constraints?.some((rule) => rule.level === "blocking")).map((item) => ({ item_id: item.itemId, image_type: item.imageType, prompt: item.prompt }));
  return {
    task_count: count, productName: input.productName, productDescription: input.productDescription,
    ...(isCreationAiMarketingEnabled(input.aiMarketingEnabled) ? {
      functional_render_slots: marketingSuiteContent(basePlan, count, input.selectedRoles || [], lockedItems).information_slots,
    } : {}),
    ...(referenceImages.length ? { suite_content: marketingSuiteContent(basePlan, count, input.selectedRoles || [], lockedItems) } : {}),
    user_supplement: String(input.marketingSupplement || "").trim(), variation_seed: String(input.variationSeed || "").trim(),
    targetLanguage: input.targetLanguage || basePlan.targetLanguage,
    platform: basePlan.platform, visualLanguage: input.visualLanguage || basePlan.visualLanguage,
    restricted_terms: CREATION_MARKETING_RESTRICTED_TERMS.map(({ term, match }) => ({ term, match })),
    scenario: input.scenario || basePlan.scenario, dimensionUnitMode: unitMode.value,
    dimensionSpecs: formatCreationDimensionSpecsForMode(input.dimensionSpecs || basePlan.dimensionSpecs, unitMode.value, targetLanguage),
    product_insights: basePlan.productInsights, audience_strategy: basePlan.audienceStrategy,
    quality_requirements: buildCreationMarketingQualityRequirements(basePlan, {
      functionalRenders: isCreationAiMarketingEnabled(input.aiMarketingEnabled),
    }),
    reuse_analysis: (input.analysisValidated === true || input.analysisValidated === "true") && Boolean(basePlan.productInsights?.confirmedFacts?.length),
    primary_reference_index: referenceImages.length ? Number(primary?.index) || 1 : 0,
    prompt_contract: { product_fidelity: referenceImages.length ? buildCreationProductFidelityInstruction(referenceRoles) : "", dimension_units: buildMarketingMeasurementInstruction(unitMode.value), note: referenceImages.length
      ? "product_fidelity 用于普通单款图；variant-comparison、dimension-fit、spec-table 按各款原图保真，系统逐图注入对应约束。分析名称仅供参考，完整保留本图所需事实和条件。"
      : "本次只有文字资料。每张提示词须写清实际要画的商品外观、数量、动作和构图，依据已有文字事实直接生成。不要要求上传、查看或匹配未提供的图片。" },
    references: referenceImages.map((image, index) => {
      const reference = referenceRoles.find((entry) => Number(entry.index) === index + 1);
      return { index: index + 1, filename: image.filename || image.name, role: reference?.role || "", note: reference?.note || "" };
    }),
    allowed_image_types: Object.values(CREATION_PLATFORM_IMAGE_TYPE_REGISTRY)
      .filter(({ imageType }) => imageType !== "clean-catalog-main"
        || lockedItems.some(({ image_type }) => image_type === imageType)
        || array(basePlan.platformProfile?.slots).some((slot) => slot.imageType === imageType && slot.constraints?.some((rule) => rule.level === "blocking")))
      .map(({ imageType, imageTypeLabel, role, textPolicy, scenePolicy }) => ({ image_type: imageType, title: imageTypeLabel, role, textPolicy, scenePolicy })),
    locked_items: lockedItems,
    selected_roles: input.selectedRoles || [],
    mandatory_slots: array(basePlan.platformProfile?.slots).filter((slot) => array(slot.constraints).some((rule) => rule.level === "blocking")).map(({ slotKey, imageType, role, composition, textPolicy, scenePolicy, constraints }) => ({ slotKey, imageType, role, composition, textPolicy, scenePolicy, constraints })),
  };
}

export function applyCreationMarketingPlan(basePlan, payload, { count, referenceCount = 0, primaryIndex = 0, referenceImages = [], creativeAgent, storyboardStart, lockedItems = [], selectedRoles = [], validateItem, allowPartial = true, sourceIndexes = [], constraintCount = count, allowStrategyRepair = false, allowEmpty = false, functionalRenders = false, fusionScreenDemo, userSupplement } = {}) {
  const rows = array(payload?.items);
  if (!Number.isInteger(count) || count < 1 || count > MAX_CREATION_MARKETING_IMAGES) throw new Error("AI 营销套图数量必须为 1–20 张。");
  if (!Number.isInteger(constraintCount) || constraintCount < count || constraintCount > MAX_CREATION_MARKETING_IMAGES) throw new Error("营销计划原始数量无效，请重新预览。");
  if ((!rows.length && !(allowPartial && allowEmpty)) || (!allowPartial && rows.length !== count)) throw new Error(`AI 需要一次返回 ${count} 条完整提示词，本次返回 ${rows.length} 条，请重新规划。`);
  if (!Number.isInteger(primaryIndex) || primaryIndex < 0 || primaryIndex > referenceCount || (referenceCount && !primaryIndex)) throw new Error("引用了不存在的主主体或商品事实来源图。");
  const insights = basePlan.productInsights;
  let suiteStrategy = null;
  let strategyIssue = "";
  try {
    suiteStrategy = normalizeCreationMarketingStrategy(payload?.suite_strategy || basePlan.marketingPlan?.suiteStrategy, insights);
    if (suiteStrategy && [suiteStrategy.coreBuyingReason, ...suiteStrategy.functionalProofs.flatMap((proof) => [proof.buyerBenefit, proof.visualEvidence])]
      .some((value) => findRestrictedTerm(value, CREATION_MARKETING_RESTRICTED_TERMS))) throw new Error("整套营销策略命中受限词，请重新规划。");
  } catch (error) {
    if (!allowStrategyRepair) throw error;
    suiteStrategy = null;
    strategyIssue = error.message;
  }
  const restrictedTerms = CREATION_MARKETING_RESTRICTED_TERMS;
  const facts = array(insights?.confirmedFacts);
  const factMap = new Map(facts.map((fact) => [fact.id, fact]));
  const sources = {
    audience_ids: array(insights?.audienceSegments), selling_point_ids: array(insights?.sellingPoints),
    pain_point_ids: array(insights?.painPoints), recommendation_ids: array(insights?.marketingRecommendations),
  };
  const itemIds = new Set(basePlan.items.filter((item) => item.itemKind !== "carousel").map((item) => item.itemId));
  const suiteContent = referenceCount ? marketingSuiteContent(basePlan, count, selectedRoles, lockedItems) : null;
  const defaults = basePlan.items.find((item) => item.itemKind === "carousel") || {};
  const carouselItems = [];
  const removedItems = [];
  const requiredSlot = (index) => array(basePlan.platformProfile?.slots?.[index]?.constraints).some((rule) => rule.level === "blocking");
  const userRequestedWhite = hasWhiteStudioBackground(userSupplement);
  const buildItem = (row, index) => {
    if ([row.item_id ?? row.itemId, row.prompt, row.marketing_goal ?? row.marketingGoal, row.image_type ?? row.imageType, row.title].some((value) => value != null && typeof value !== "string")) throw new Error(`AI 第 ${index + 1} 条必填字段类型无效。`);
    const id = text(row.item_id || row.itemId);
    const prompt = text(row.prompt);
    const goal = text(row.marketing_goal || row.marketingGoal);
    const requestedType = row.image_type || row.imageType;
    const locked = lockedItems.find((item) => item.item_id === id);
    const preservePrompt = locked || (!allowPartial && basePlan.promptPlanningMode === "ai-batch" && basePlan.marketingPlan);
    const type = getCreationPlatformImageType(requestedType === "clean-catalog-main" && !requiredSlot(index) && !preservePrompt
      ? "generic-hero" : requestedType);
    const invalidReason = !id ? "缺少独立任务 ID"
      : itemIds.has(id) ? "独立任务 ID 重复"
      : !prompt ? "缺少完整提示词"
      : !text(row.title) ? "缺少图片标题"
      : !goal ? "缺少营销目标"
      : !type ? `没有有效图型（${text(row.image_type || row.imageType).slice(0, 80) || "未提供"}）`
      : "";
    if (invalidReason) throw new Error(`AI 第 ${index + 1} 条${invalidReason}，请重新规划。`);
    const selectedRole = typeof selectedRoles[index] === "string" ? selectedRoles[index] : selectedRoles[index]?.role;
    if (selectedRole && type.role !== selectedRole) throw new Error(`AI 第 ${index + 1} 条没有保留用户选择的图片类型。`);
    const declaredFactIds = strings(row.fact_ids || row.factIds);
    if (!declaredFactIds.length || declaredFactIds.some((factId) => !factMap.has(factId))) throw new Error(`AI 第 ${index + 1} 条引用了缺失或失效的商品事实。`);
    const assignments = {};
    for (const [field, entries] of Object.entries(sources)) {
      const ids = strings(row[field]);
      if (ids.some((value) => !entries.some((entry) => entry.id === value))) throw new Error(`AI 第 ${index + 1} 条 ${field} 与商品分析不匹配。`);
      assignments[field] = ids;
    }
    const referenceNeeds = row.reference_needs;
    const visualFactIds = array(referenceNeeds).flatMap((need) => strings(need?.fact_ids ?? need?.factIds)
      .filter((id) => factMap.get(id)?.referenceIndexes.includes(need.reference_index ?? need.referenceIndex)));
    // 补齐条目已通过分析或视觉出处绑定的事实。附件用途和必要性仍逐项校验。
    const factIds = [...new Set([
      ...declaredFactIds,
      ...Object.entries(assignments).flatMap(([field, ids]) => ids.flatMap((id) => sources[field].find((entry) => entry.id === id)?.factIds || [])),
      ...visualFactIds,
    ])];
    if (factIds.some((factId) => !factMap.has(factId))) throw new Error(`AI 第 ${index + 1} 条引用的分析包含失效商品事实。`);
    const suppliedRefs = array(row.reference_indexes || row.referenceIndexes);
    if (new Set(suppliedRefs).size !== suppliedRefs.length || suppliedRefs.some((value) => !Number.isInteger(value) || value < 1 || value > referenceCount)) throw new Error(`AI 第 ${index + 1} 条参考图分配无效。`);
    const requiredRefs = [...new Set([...(primaryIndex ? [primaryIndex] : []), ...factIds.flatMap((factId) => factMap.get(factId).referenceIndexes)])];
    if (requiredRefs.some((value) => !Number.isInteger(value) || value < 1 || value > referenceCount)) throw new Error(`AI 第 ${index + 1} 条引用了不存在的主主体或商品事实来源图。`);
    // 兼容部分网关漏写已知来源编号：只补回分析已经证明的来源，未知来源仍拦截。
    let refs = [...new Set([...requiredRefs, ...suppliedRefs])];
    for (const [field, entries] of Object.entries(sources)) {
      const ids = strings(row[field]);
      if (ids.some((value) => !entries.some((entry) => entry.id === value && entry.factIds.every((factId) => factIds.includes(factId))))) throw new Error(`AI 第 ${index + 1} 条 ${field} 与商品事实不匹配。`);
    }
    const mandatory = basePlan.platformProfile?.slots?.[index];
    if (array(mandatory?.constraints).some((rule) => rule.level === "blocking") && mandatory.imageType !== type.imageType) throw new Error(`AI 第 ${index + 1} 条不符合平台必需图型。`);
    if (locked && (locked.prompt !== prompt || locked.image_type !== type.imageType)) throw new Error("AI 改写了用户锁定的图片，请重新规划。");
    const primaryRoles = array(basePlan.referenceImageRoles).filter((entry) => Number(entry.index) === primaryIndex);
    const rawBrief = row.creative_brief || row.creativeBrief || row.marketingAssignment?.creativeBrief || {};
    const captionedRender = functionalRenders && index > 0 && type.textPolicy !== "none" && type.role !== "atmosphere"
      && rawBrief.visual_form === "functional-render" && rawBrief.text_density !== "none"
      && ["fusion", "independent"].includes(rawBrief.functional_role);
    const usePlannedRenderBackground = captionedRender || Boolean(storyboardStart?.sourceIndex && suiteContent?.information_slots.includes(index + 1));
    const prefix = referenceCount ? buildCreationProductFidelityInstruction(primaryRoles, { role: type.role, plannedView: usePlannedRenderBackground }) : "";
    const withoutPrefix = prefix && prompt.startsWith(`${prefix}\n`) ? prompt.slice(prefix.length + 1) : prompt;
    let authoredPrompt = withoutPrefix.split(/\r?\n/u).filter((line) => !/^\s*APPEARANCE LOCK\s*:/iu.test(line)).join("\n").trim();
    const automaticCaptionedRender = captionedRender && !preservePrompt && !requiredSlot(index) && !selectedRole;
    const fusionRender = automaticCaptionedRender && rawBrief.functional_role === "fusion";
    if (automaticCaptionedRender) authoredPrompt = separateCreationRenderStaging(authoredPrompt);
    const savedItem = basePlan.items.find((item) => item.itemId === id);
    const sourcePrompt = preservePrompt ? savedItem?.marketingAssignment?.authoredPrompt || authoredPrompt : authoredPrompt;
    if (!preservePrompt && !authoredPrompt) throw new Error(`AI 第 ${index + 1} 条缺少有效的画面提示词。`);
    // 已通过营销项和事实来源校验的事实全部保留到证据链，不能因文本较长而拒绝整套计划。
    const creativeBrief = Object.fromEntries(BRIEF_FIELDS.map((key) => {
      const alias = key.replace(/_([a-z])/gu, (_, letter) => letter.toUpperCase());
      return [key, text(rawBrief[key] || rawBrief[alias])];
    }));
    if (functionalRenders || preservePrompt) {
      for (const key of FUNCTION_RENDER_FIELDS) {
        const value = text(rawBrief[key]);
        if (value) creativeBrief[key] = value;
      }
    }
    if (!creativeBrief.action_group) delete creativeBrief.action_group;
    if (!preservePrompt) {
      creativeBrief.visual_form = VISUAL_FORM_ALIASES.get(creativeBrief.visual_form.replace(/\s+/gu, "")) || creativeBrief.visual_form;
      if (type.role === "effect-comparison" && creativeBrief.visual_form === "comparison-render") creativeBrief.visual_form = "functional-render";
      creativeBrief.text_density = TEXT_DENSITY_ALIASES.get(creativeBrief.text_density) || creativeBrief.text_density;
    }
    const commercialCg = type.role === "atmosphere" || creativeBrief.visual_form === "commercial-cg";
    const strictWhite = requiredSlot(index) && type.imageType === "clean-catalog-main";
    if (!preservePrompt && !strictWhite && !userRequestedWhite
      && [authoredPrompt, creativeBrief.scene, creativeBrief.effect_visual].some(hasWhiteStudioBackground)) {
      throw new Error("请按商品用途重做背景。更新 scene 和 prompt，使用一致的环境或承托材质，保留原有图型、功能和文案。");
    }
    const productOpening = index === 0 && ["hero", "atmosphere"].includes(type.role)
      && !requiredSlot(index) && !selectedRole && !preservePrompt;
    if (productOpening) creativeBrief.text_density = "none";
    const textFreeEvidence = index > 0 && usePlannedRenderBackground && !requiredSlot(index) && !selectedRole
      && creativeBrief.text_density === "none";
    const measurementTask = !fusionRender && ["size-capacity-fit", "spec-table"].includes(type.role);
    const hasOnImageCopy = !commercialCg && type.textPolicy !== "none" && creativeBrief.text_density !== "none";
    const informationPage = suiteContent?.information_slots.includes(index + 1)
      && carouselItems.filter((item) => item.marketingAssignment.suitePage === "information").length < suiteContent.max_information_pages
      && creativeBrief.visual_form === "information-layout" && hasOnImageCopy;
    const suitePage = preservePrompt ? savedItem?.marketingAssignment?.suitePage
      : index === 0 || !suiteContent || requiredSlot(index) || selectedRole ? undefined : informationPage ? "information" : "creative";
    const functionalRender = creativeBrief.visual_form === "functional-render"
      || type.role === "effect-comparison" && (!usePlannedRenderBackground || !creativeBrief.visual_form);
    if (!preservePrompt && !measurementTask && hasMarketingMeasurementOverlay(authoredPrompt)) {
      throw new Error("尺寸标线、测量标签和重量角标只用于尺寸或规格图；请保留本图原有用途并移除这些叠加标注，不要把场景或展示图改成尺寸图。");
    }
    if (!preservePrompt && isCreationUseSceneTask({ ...type, creative_brief: creativeBrief }) && !authoredPrompt.includes("SCENE DIRECTION:")) {
      authoredPrompt += "\nSCENE DIRECTION: Execute the specific setting, interaction, action and camera relationship described in this prompt; the setting and activity need not appear in the source images. References ground product identity, physical details and capabilities, not a whitelist of scenes. Preserve this shot's product placement and scale. Keep the interaction, human anatomy, support and use conditions physically plausible. Added props remain context, not included accessories or proof of compatibility; do not assume unverified protective or environmental capabilities. Do not copy the reference scene, pose or composition. Preserve this image's distinct planned use task while keeping product claims factual.";
    }
    if (!preservePrompt && strictWhite && (commercialCg || creativeBrief.visual_form === "functional-render")) throw new Error("严格白底商品图不能混入功能光效，请使用独立辅助图。");
    const itemFacts = factIds.map((id) => factMap.get(id));
    const preferInformationEvidence = usePlannedRenderBackground && suitePage === "information";
    const referenceSelection = preservePrompt ? savedItem?.referenceSelection : buildCreationVisualReferenceAssignment({
      item: type, facts: itemFacts, referenceCount, primaryIndex,
      referenceNeeds, referenceImages, referenceImageRoles: basePlan.referenceImageRoles, variantSubjects: basePlan.skuSubjects,
      includeAllReferences: fusionRender,
      preferProductEvidence: !requiredSlot(index) && !strictWhite && (suitePage === "creative" || preferInformationEvidence || type.role === "hero" || isCreationUseSceneTask({ ...type, creative_brief: creativeBrief })),
    });
    if (referenceSelection) refs = [...referenceSelection.referenceIndexes];
    if (!preservePrompt) {
      for (const match of authoredPrompt.matchAll(/(?:参考(?:图|图片)|\b(?:reference|ref)(?:\s+image)?)\s*#?\s*(\d+)/giu)) {
        if (!refs.includes(Number(match[1]))) throw new Error("提示词引用了未选择的视觉参考图，请调整本图需求或提示词后重新规划。");
      }
    }
    if (!preservePrompt && commercialCg && creativeBrief.text_density !== "none") throw new Error(`AI 第 ${index + 1} 条商业 CG 必须纯渲染，text_density 必须为 none，请移除画布文案。`);
    const effectPrompt = (commercialCg || functionalRender) && creativeBrief.effect_visual && !authoredPrompt.includes(creativeBrief.effect_visual) ? creativeBrief.effect_visual : "";
    const automaticFollowUp = Boolean(storyboardStart?.sourceIndex && index + 1 > storyboardStart.sourceIndex && !requiredSlot(index) && !selectedRole);
    const automaticOpening = storyboardStart?.sourceIndex === index + 1 && !requiredSlot(index) && !selectedRole;
    const explicitMeasurementLabels = automaticFollowUp || (automaticOpening && !hasAssignedCreationMeasurementCopy(authoredPrompt));
    const textBlockOnly = (automaticOpening || automaticFollowUp) && measurementTask && hasMixedCreationMeasurementLayout(authoredPrompt);
    const measurementPrompt = !measurementTask && !commercialCg && !strictWhite ? MARKETING_MEASUREMENT_BOUNDARY
      : !commercialCg && type.textPolicy !== "none" && creativeBrief.text_density !== "none"
        ? buildMarketingMeasurementInstruction(basePlan.dimensionUnitMode, itemFacts, basePlan.targetLanguage, explicitMeasurementLabels, textBlockOnly)
        : "";
    const capacityFacts = itemFacts.filter(({ kind }) => kind === "spec" || kind === "function");
    const hasCapacityCopy = hasOnImageCopy && hasAssignedCreationCapacityCopy(authoredPrompt, capacityFacts);
    const capacityCaptions = automaticCaptionedRender && hasCapacityCopy ? assignedCreationCapacityCaption(authoredPrompt, capacityFacts) : [];
    const capacityCopyCheck = capacityCaptions.length
      ? `CAPACITY COPY: In the assigned text area, print this complete capacity block once, including the qualifier at readable size: ${capacityCaptions.map((line) => JSON.stringify(line)).join(" then ")}. Check that the qualifier is visible before finishing.`
      : "";
    const measurementLayoutDirection = usePlannedRenderBackground && measurementTask && hasOnImageCopy && !explicitMeasurementLabels && !requiredSlot(index) && !selectedRole
      ? "MEASUREMENT LAYOUT: Use one measurement format and render each value once. When the shot places size text in a block, table or legend beside or below the samples, use that text as the sole measurement display. Leave out measurement lines, arrows and rulers even if the shot also mentions them. For a diagram that places the values directly at verified measurement endpoints, show only the assigned guides and their labels. Keep the assigned sample arrangement. Leave reference charts and duplicate values out of the frame."
      : "";
    const specificationLabelDirection = usePlannedRenderBackground && hasOnImageCopy
      && !hasCapacityCopy && itemFacts.some((fact) => fact.kind === "spec")
      ? "SPECIFICATION GRAPHICS: Render added specifications as flat on-image type, callouts or table cells. Follow the planned position. A physical label, part or accessory requires matching visual evidence."
      : "";
    const capacityLabelDirection = usePlannedRenderBackground && hasCapacityCopy
      ? "CAPACITY LABEL: Render the complete assigned capacity label once as flat typography on the planned background. Keep any assigned scope qualification on a separate readable line immediately below the value, in the same text block. Render the assigned text at a readable size. Keep the type clear of the product and free of tag edges, strings, shadows, icons and any physical prop."
        + (captionedRender ? " Preserve the other assigned captions and their planned hierarchy, including any assigned temperatures. Add no unassigned claims."
          : " Do not add generic headlines, benefit taglines, temperature badges or unassigned specifications.")
        + (automaticOpening && !captionedRender
          ? " If the composition is a wrist crop, cut through the product before the knuckles and keep the hand silhouette and all fingers outside the frame. Preserve only the parts and markings visible inside the crop." : "")
      : "";
    const visibleSurfaceDirection = usePlannedRenderBackground && !strictWhite
      ? "VISIBLE PRODUCT SURFACES: Each unit has one orientation per view. Back-mounted controls and back-only markings are hidden in a palm-only or front-only view, even if visible in the main reference. A camera below a palm or its contact edge cannot show the wrist-back controls or markings of that same hand. Show both opposing surfaces on separate units or in separate panels. Keep each visible marking, texture and local effect on its actual surface. Keep closure tracks and sliders on their source panel, seam and side in every state. For a side zipper, frame the side edge and keep the same track and slider on that edge as it opens or closes. Count worn or held units once. Use physically supported poses without adding loops, hangers, clips or attachments to the product."
      : "";
    const macroCropDirection = usePlannedRenderBackground && creativeBrief.visual_form === "macro-evidence"
      ? "MACRO CROP: Use the authored crop as the image boundary. Let the featured part fill the frame. Keep any parts outside this crop out of frame, even if visible in the product reference."
      : "";
    const stateReferences = referenceSelection?.needs.filter((need) => need.purpose === "state") || [];
    const excludeReferencePhone = stateReferences.length && !showsPhoneInAction(sourcePrompt)
      && [...factMap.values()].some((fact) => fact.kind === "usage" && showsPhoneInAction(fact.text)
        && stateReferences.some((need) => fact.referenceIndexes.includes(need.referenceIndex)));
    const frameDirection = usePlannedRenderBackground && !strictWhite && !requiredSlot(index) && !selectedRole
      ? "FRAME BOUNDARIES: Compose the authored shot at its stated camera angle, distance, product placement and scale. For a partial view, match the visible structure and markings within the crop. Show only the named region and let the product continue beyond the frame edge. If the action specifies a supporting surface or grip, show the point of contact. Make any assigned flex or bend visible at the relevant joints. Keep the planned pose, support and camera when a part or marking falls outside the crop or is occluded."
        + (stateReferences.length
          ? "\nSTATE REFERENCE: Transfer the assigned product state only. The authored shot defines the exact gesture, props, and number of visible hands and product units. Leave other reference props, actions and units outside the image."
            + (excludeReferencePhone ? " Leave the reference's phone and its touchscreen outside the frame. Use only the contact target described in the authored shot." : "")
          : "")
      : "";
    const functionalScene = automaticCaptionedRender
      ? [
          "FUNCTIONAL RENDER SET: Use one coherent, product-specific setting with credible physical support and natural contact shadows.",
          creativeBrief.scene ? `Planned setting: ${creativeBrief.scene}.` : "",
          creativeBrief.action ? `Planned subject action or state: ${creativeBrief.action}. Preserve it visibly in the main subject.` : "",
          "Use the planned environment to make the intended use, handling or preparation recognizable.",
          "Keep at least one relevant surface or environmental cue visible even in a close crop. Light the setting naturally so the product edges and functional effect remain clear. Leave clean space for the assigned type. Keep functional color on the assigned product area. Preserve an explicit user or platform background requirement.",
        ].filter(Boolean).join(" ")
      : "";
    const functionalContent = fusionRender
      ? "INFORMATION FUSION: Read every attached subject and information image. Use the primary subject for exact identity. Use the other sources to verify function, materials, operation and specification scope. Build one new integrated product scene with the core function visibly rendered. Reserve readable space for every exact quoted buyer caption. Render each caption once in its assigned group, including all units, qualifiers and named uses. A visual effect or physical display digit does not replace an assigned caption. Treat model notes and source text outside those quotations as nonprinting evidence. Keep reference layouts, duplicate products, unrelated props, entire source charts and unassigned copy out of the scene. Use size references to check product shape and proportions. Omit all newly added product dimensions, size names and codes, fit comparisons, measurement guides and sizing charts, even if mentioned elsewhere in this prompt. Preserve physical product markings and assigned functional values such as temperatures and capacity."
      : automaticCaptionedRender
        ? "FOCUSED FUNCTION: Build the shot around the one assigned capability. Make its action, structure or effect legible in the product itself. Place the title and concise supporting copy in a clear area of the composition."
        : "";
    const renderDirective = usePlannedRenderBackground
      ? CREATION_PLANNED_RENDER_DIRECTIVE
      : CREATION_CONTEXT_RENDER_DIRECTIVE;
    const focusedHeat = captionedRender && isCreationDorsalHeatingFact(factMap.get(creativeBrief.focus_fact_id));
    const heatSurfaceDirection = !strictWhite && (captionedRender || automaticOpening || automaticFollowUp)
      && itemFacts.some(isCreationDorsalHeatingFact)
      && (focusedHeat || [creativeBrief.effect_visual, sourcePrompt].some(hasCreationHeatSurfaceFill))
      ? "HEAT AREA DIAGRAM: Use the planned camera and crop to show the named back-facing fabric. Confine the warm color to a translucent surface fill with a clear edge on the visible, specified back-of-hand or finger fabric. Stop the fill at the edges of the actual fabric shown in the assigned identity or state reference. Match the original tip coverage in the reference. The fully covered source view keeps all original covered tips closed. Preserve visible stitching and fabric texture. Keep the cuff, palm, hardware and surrounding air in their original appearance under neutral light. Interpret any authored halo as this bounded overlay. In a single dorsal view, keep the opposite palm and its grip texture out of frame. The overlay describes the stated area and represents no measurement."
        + (captionedRender ? " Make the bounded warm fill clearly visible at thumbnail size. For a complete five-finger view, include the fabric on the thumb and the other four fingers. Use soft color transitions over the weave and omit drawn circuitry, flames and bare-skin coloring. For a reference-supported exposed state, keep every other tip fully covered. Keep any comparison unit in its natural material and lighting." : "")
        + (automaticCaptionedRender && creativeBrief.functional_role === "fusion" && focusedHeat
          ? " In the fusion view, keep the full heated glove and the natural comparison glove separately recognizable in the same image. On the heated glove, the fill runs continuously across the back and along the thumb, index, middle, ring, and little fingers through all five closed fabric tips. The fabric outline and cuff are the boundaries; keep the actual thumb as warm and unobstructed as the other four fingers."
            + (fusionScreenDemo === false ? " SCREEN USE IN COPY ONLY: show the natural glove in the planned comparison pose without a phone or a touchscreen gesture. Preserve the assigned caption about bare fingertip contact."
              : " If a screen interaction is assigned, show both exposed digits on the natural-color glove and a visible skin-to-screen contact point.")
          : "")
      : "";
    const artDirection = buildCreationMarketingArtDirection(creativeAgent, {
      ...type, strictWhite, productOpening, plannedOpening: storyboardStart?.sourceIndex === index + 1 && !requiredSlot(index) && !selectedRole,
      plannedTypography: captionedRender ? creativeBrief.typography : "",
      textPolicy: commercialCg || productOpening ? "none" : type.textPolicy, marketingAssignment: { creativeBrief },
    });
    const copyDirection = captionedRender && creativeBrief.typography
      ? `FRAME TYPOGRAPHY: ${creativeBrief.typography}. Render only the exact quoted on-image copy for this frame in ${basePlan.targetLanguage}, at the specified locations and hierarchy. Keep product marks and display digits on the actual product. Leave out all other wording, reference-ad copy, staging notes and specifications. Preserve readability and the authored product placement.${fusionRender ? " Leave any quoted size or fit copy for the separate sizing image." : ""}`
      : textFreeEvidence
      ? "Use the real product and the planned visible action or detail. Keep new words, specifications and labels off the canvas. Retain only markings and digits physically visible on the reference-supported product."
      : index > 0 && hasOnImageCopy && !capacityLabelDirection
      ? `Render the exact on-image headline in ${basePlan.targetLanguage} if the brief assigns one. If only a value or label is assigned, use that label alone. Keep assigned text legible on mobile and clear of the product and key action. Leave other canvas space free of text. Do not add generic headlines, benefit taglines, temperature badges or other specifications that this frame does not explicitly assign. Preserve markings and screen digits on the physical product as directed by the brief.` : "";
    const copyLayoutDirection = index > 0 && hasOnImageCopy && !measurementTask && !preservePrompt && !requiredSlot(index) && !selectedRole
      ? "MARKETING COPY LAYOUT: Give the assigned short headline clear visual priority. Keep the exact assigned copy and any necessary value, unit or qualifier. Compose the copy with the product and key action. Use contrast, scale, weight, alignment and breathing room. When there are several facts, place supporting phrases near the relevant visual evidence or set a key number in its own area with its qualifier. Keep every line readable at mobile display size. Replace any generic bullets, numbered list, dense single column of equal-weight text, specification table or repeated cards in the authored layout with this hierarchy. Honor expressly requested layouts and platform requirements."
      : "";
    const pageDirection = suitePage === "information" ? `Illustrate this buying question with the real product, a visible detail or an operation. Render only the assigned short factual caption in ${basePlan.targetLanguage}. Keep the product as the main subject at its planned position and scale.`
      : suitePage === "creative" ? "Compose this moment independently around the specific planned action or buyer benefit. Use the references for physical identity. Keep original ad layouts and source captions off the canvas." : "";
    const openingDirection = productOpening ? "OPENING IMAGE: Keep the full actual product visible in a simple setting with materials and lighting that suit the product and its intended use. Preserve an explicit user or platform background. Do not add text, badges or labels. Use the planned pose, angle and arrangement. Do not mirror or trace the source arrangement." : "";
    const finalPrompt = preservePrompt ? prompt : [prefix, functionalContent && !authoredPrompt.includes(functionalContent) ? functionalContent : "", captionedRender ? heatSurfaceDirection : "", frameDirection, macroCropDirection, capacityLabelDirection, measurementLayoutDirection, authoredPrompt, visibleSurfaceDirection && !authoredPrompt.includes(visibleSurfaceDirection) ? visibleSurfaceDirection : "", effectPrompt, artDirection, pageDirection && !authoredPrompt.includes(pageDirection) ? pageDirection : "", copyDirection && !authoredPrompt.includes(copyDirection) ? copyDirection : "", measurementPrompt && !authoredPrompt.includes(measurementPrompt) ? measurementPrompt : "", specificationLabelDirection, commercialCg && !authoredPrompt.includes(CREATION_COMMERCIAL_CG_DIRECTIVE) ? CREATION_COMMERCIAL_CG_DIRECTIVE : "", (commercialCg || functionalRender) && !authoredPrompt.includes(renderDirective) ? renderDirective : "", functionalScene && !authoredPrompt.includes(functionalScene) ? functionalScene : "", copyLayoutDirection && !authoredPrompt.includes(copyLayoutDirection) ? copyLayoutDirection : "", captionedRender ? "" : heatSurfaceDirection, strictWhite && !authoredPrompt.includes(CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE) ? CREATION_STRICT_WHITE_PRODUCT_DIRECTIVE : "", openingDirection && !authoredPrompt.includes(openingDirection) ? openingDirection : "", capacityCopyCheck].filter(Boolean).join("\n");
    const referenceSources = refs.map((refIndex) => ({ index: refIndex, note: facts.filter((fact) => (fusionRender || referenceSelection?.allReferences || factIds.includes(fact.id)) && fact.referenceIndexes.includes(refIndex)).map((fact) => fact.text).join("; ") }));
    const checkedFields = [
      ["prompt", finalPrompt],
      ["title", text(row.title)],
      ["marketing_goal", goal],
      ...Object.entries(creativeBrief).map(([key, value]) => [`creative_brief.${key}`, value]),
    ];
    for (const [field, value] of checkedFields) {
      const match = findRestrictedTerm(value, restrictedTerms);
      if (match) throw new Error(`AI 第 ${index + 1} 条 ${field} 命中受限词“${match.term}”。`);
    }
    const marketingAssignment = { goal, creativeBrief, authoredPrompt: sourcePrompt, sourceIndex: index + 1, ...(suitePage ? { suitePage } : {}), audienceIds: assignments.audience_ids, sellingPointIds: assignments.selling_point_ids, painPointIds: assignments.pain_point_ids, recommendationIds: assignments.recommendation_ids, factIds, referenceIndexes: [...refs] };
    return {
      ...type, ...(requiredSlot(index) ? { required: mandatory.required, constraints: structuredClone(mandatory.constraints), sourceIds: mandatory.sourceIds } : {}),
      textPolicy: preservePrompt ? basePlan.items.find((item) => item.itemId === id)?.textPolicy || type.textPolicy : commercialCg || productOpening || textFreeEvidence ? "none" : type.textPolicy,
      itemId: id, slotKey: id, slotIndex: carouselItems.length + 1, itemKind: "carousel", title: text(row.title), prompt: finalPrompt,
      promptContext: { version: 1 },
      imageTypeLabel: type.imageTypeLabel, ratio: defaults.ratio || basePlan.platformSetOverrides?.ratio || "1:1",
      resolutionTier: defaults.resolutionTier || "1K", targetLanguage: basePlan.targetLanguage,
      enabled: preservePrompt && savedItem?.evidenceRequirement?.code === "duplicate-task" ? false : true,
      ...(preservePrompt && savedItem?.evidenceRequirement?.code === "duplicate-task" ? { evidenceBlocked: true, evidenceRequirement: structuredClone(savedItem.evidenceRequirement) } : {}),
      ...(referenceSelection ? { referenceSelection: structuredClone(referenceSelection) } : {}),
      marketingAssignment, recommendationSource: "ai-marketing",
      contentAssignment: { taskKey: id, kind: "marketing", role: type.role, imageType: type.imageType, title: text(row.title), summary: goal, factIds, sellingPointIds: assignments.selling_point_ids, painPointIds: assignments.pain_point_ids, format: type.composition, referenceSources },
    };
  };
  const seenIndexes = new Set();
  rows.forEach((value, position) => {
    const row = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const sourceIndex = !allowPartial && sourceIndexes.length ? sourceIndexes[position] : position + 1;
    if (!Number.isInteger(sourceIndex) || sourceIndex < 1 || sourceIndex > Math.max(rows.length, constraintCount) || seenIndexes.has(sourceIndex) || (!allowPartial && sourceIndex > constraintCount)) throw new Error("冻结营销计划原始序号无效，请重新预览。");
    seenIndexes.add(sourceIndex);
    try {
      if (position >= count) throw new Error(`AI 第 ${sourceIndex} 条超出本次请求的 ${count} 条范围。`);
      const item = buildItem(row, sourceIndex - 1);
      validateItem?.(item);
      carouselItems.push(item);
      itemIds.add(item.itemId);
    } catch (error) {
      if (!allowPartial) throw error;
      if (requiredSlot(sourceIndex - 1) && sourceIndex <= constraintCount) throw new Error(`平台必需图第 ${sourceIndex} 条不可用：${error.message}`);
      if (lockedItems.some((item) => item.item_id === text(row.item_id || row.itemId))) throw new Error(`用户锁定的图片不可用：${error.message}`);
      removedItems.push({ sourceIndex, itemId: text(row.item_id || row.itemId), title: text(row.title) || `第 ${sourceIndex} 张`, reason: error.message });
    }
  });
  if (lockedItems.some((item) => !carouselItems.some((entry) => entry.itemId === item.item_id))) throw new Error("AI 遗漏了用户锁定的图片，请重新规划。");
  for (let index = 0; index < constraintCount; index += 1) {
    if (requiredSlot(index) && !carouselItems.some((item) => item.marketingAssignment.sourceIndex === index + 1)) throw new Error(`AI 遗漏了平台必需图第 ${index + 1} 条，请重新规划。`);
  }
  const validation = allowPartial ? { requestedCount: count, returnedCount: rows.length, acceptedCount: carouselItems.length, missingCount: Math.max(0, count - rows.length), removedItems } : basePlan.marketingPlan?.validation;
  if (!carouselItems.length && !allowEmpty) throw Object.assign(new Error(`AI 营销规划没有可用条目：${removedItems.map((item) => item.reason).join("；")}`), { marketingValidation: validation });
  const extraItems = basePlan.items.filter((item) => item.itemKind !== "carousel").map((item, index) => ({ ...item, slotIndex: carouselItems.length + index + 1 }));
  const items = [...carouselItems, ...extraItems];
  const counts = resolveCreationPlanCounts({ items });
  return {
    ...basePlan, promptPlanningMode: "ai-batch", ...counts,
    marketingPlan: { ...basePlan.marketingPlan, suiteStrategy, strategyIssue, validation, duplicateRisks: findCreationMarketingDuplicateRisks(carouselItems) },
    platformSetOverrides: { ...basePlan.platformSetOverrides, imageCount: counts.imageCount },
    selectedRoles: carouselItems.map((item) => item.role), slots: carouselItems,
    items,
    warnings: [...array(basePlan.warnings).filter((warning) => !/^suite-|^item-missing-evidence$|^image-count-extension-limited$|^creation-prompt-budget$/u.test(warning.code))],
  };
}

export function findCreationMarketingDuplicateRisks(items = []) {
  const normalize = (value) => text(value).toLowerCase().replace(/冬日|雪日|雪天|寒冬|winter|snowy/gu, "冬季").replace(/暖意|温暖|暖和|warmth|warm/gu, "保暖").replace(/展示|呈现|体现|突出|强调|show|display/gu, "").replace(/[\p{P}\p{Z}\d\s]/gu, "");
  const risks = [];
  for (let index = 0; index < items.length; index += 1) {
    const current = items[index];
    const brief = current.marketingAssignment?.creativeBrief || {};
    for (const previous of items.slice(0, index)) {
      const old = previous.marketingAssignment?.creativeBrief || {};
      const goalSame = normalize(current.marketingAssignment?.goal) === normalize(previous.marketingAssignment?.goal);
      const sameEvidence = brief.action && brief.evidence_focus && normalize(brief.action) === normalize(old.action) && normalize(brief.evidence_focus) === normalize(old.evidence_focus) && normalize(brief.purpose) === normalize(old.purpose);
      if (goalSame || sameEvidence) {
        risks.push({ itemId: current.itemId, sourceIndex: current.marketingAssignment.sourceIndex, similarItemId: previous.itemId, similarSourceIndex: previous.marketingAssignment.sourceIndex, reason: "购买问题或动作与证据表达相近；请核对是否仅更换背景、标语或配色。" });
        break;
      }
    }
  }
  return risks;
}
