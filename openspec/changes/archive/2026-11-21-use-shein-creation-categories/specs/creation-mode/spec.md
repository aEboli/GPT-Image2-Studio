## MODIFIED Requirements

### Requirement: Creation Mode generates configurable ecommerce sets

The system SHALL generate one set for one product with quick presets of 4, 6, 8, 10, 12, 14, or 16 ecommerce marketing roles and SHALL allow the user to customize which of the 16 image roles are generated for the current set: hero, benefit, scene, multi-angle, atmosphere, product detail, brand story, size/capacity/fit, effect comparison, specification table, craft process, accessory/gift, series showcase, ingredient/material, after-sales, and usage suggestion. The system SHALL keep those role IDs stable while presenting conversion-oriented Chinese role labels: 首图成交主视觉, 目标人群共鸣图, 适用多场景图, 多角度产品展示图, 商业 CG 渲染图, 产品细节特写图, 品牌质感/礼品价值图, 尺寸容量适配图, 功能效果渲染图, 参数规格图, 品质工艺证明图, 到手清单/配件图, 多款式/SKU选择图, 材质成分解析图, 痛点图, and 卖点图. 系统 SHALL 使用用户指定的《SHEIN欧区商品类目_授权店铺_2026-11-19.xlsx》完整替换新套图的类目目录，保留 7,227 个节点的类目 ID、中文名称及父子关系。系统 SHALL 将 6,314 个末级类目作为可选模板，选择值继续使用 `category:` 前缀及源表类目 ID。未选择有效模板时 SHALL 使用通用电商。 The system SHALL support a set-level visual-language selector that defaults to `classic-commercial` and keeps the generated set visually consistent across lighting, tone, material treatment, realism level, and brand atmosphere. When the user uses a preset without custom role changes and no non-general industry template is selected, the first four roles SHALL remain 首图成交主视觉, 目标人群共鸣图, 适用多场景图, and 多角度产品展示图. Newly planned SKU items SHALL use one complete subject per distinct sellable SKU; only historical frozen plans may preserve a previously recorded combination count.

#### Scenario: User starts a conversion-oriented creation set

- **WHEN** the user submits product information and a target language in Creation Mode
- **THEN** the first planned item remains `hero` / 首图成交主视觉 and the second remains `benefit` / 目标人群共鸣图
- **AND** the hero prompt requests the reliable non-dimension product identity, description, selling-point, material, usage, scene, package, and trust facts that fit its bounded information hierarchy
- **AND** newly authored hero canvas copy uses the selected target language while physical product and packaging text remains unchanged
- **AND** the hero prompt emphasizes one memorable source-grounded buying reason with one dominant product and a task-appropriate composition, without mandatory circular scene frames or feature strips

#### Scenario: User selects the target-shopper resonance role

- **WHEN** a preset or custom subset contains `benefit`
- **THEN** the role is shown as 目标人群共鸣图 and its prompt depicts one recognizable target shopper, one concrete decision moment or pain context, and one emotionally credible reason to choose the product
- **AND** the prompt keeps that resonance framing as the single job of the role, with explicit selling-point stacks reserved for 卖点图

#### Scenario: User views a historical universal set with the former second selling-point label

- **WHEN** a saved historical item uses the stable second-slot identity `universal:benefit-proof` or another compatible second-slot `benefit` identity
- **THEN** the card and exported prompt heading are displayed as 目标人群共鸣图
- **AND** the later `universal:selling-point-stack` item remains displayed as 卖点图
- **AND** the stored manifest title, prompt, filename, and stable item ID are not rewritten

#### Scenario: User generates a commercial CG product image

- **WHEN** the planned set includes `atmosphere` / 商业 CG 渲染图
- **THEN** the prompt renders the reference-supported complete product with sculptural volume, actual material response, shaped key and rim lighting, contact shadows and coherent spatial reflections
- **AND** it preserves the role and image-type IDs without requiring a real person, a use action, a fixed slogan or an independent use scene
- **AND** the separate `effect-comparison` / 功能效果渲染图 keeps explaining a supported function and buyer benefit

#### Scenario: Preserved blocking policy is stricter than conversion guidance

- **WHEN** a current or preserved legacy slot has a blocking no-text, white-background, transparent, or no-collage constraint
- **THEN** the blocking constraint remains authoritative
- **AND** hero all-fact copy, circular scene frames, and scene stitching are omitted wherever they conflict with that policy

#### Scenario: User starts a creation set

- **WHEN** the user submits product information and a target language in Creation Mode
- **THEN** the system creates the selected number of planned image items
- **AND** the first four items use hero, benefit, scene, and multi-angle roles
- **AND** generation requests use only the references relevant to the current image role instead of attaching the full uploaded reference set to every image

#### Scenario: User selects eight images

- **WHEN** the user starts a Creation Mode set with 8 selected
- **THEN** the planned set includes atmosphere, product-detail, brand-story, and size/capacity/fit roles after the first four ecommerce roles

#### Scenario: User selects twelve images

- **WHEN** the user starts a Creation Mode set with 12 selected
- **THEN** the planned set includes effect comparison, specification table, craft process, and accessory/gift roles after the first eight ecommerce roles

#### Scenario: User adds SKU images from distinct product references

- **WHEN** Creation reference analysis identifies distinct sellable product subjects from uploaded white-background product images
- **THEN** the planned set appends one SKU image item for each distinct sellable product subject after the selected carousel roles
- **AND** SKU image items do not count against the selected 4, 6, 8, 10, 12, 14, or 16 carousel image count
- **AND** accessory-only, package-only, material-only, and scene references do not create standalone SKU image items
- **AND** each SKU prompt changes the background while preserving the subject shape, colors, markings, identifiers, and existing product logos
- **AND** if the user uploaded a Logo reference, each SKU prompt also applies that supplied logo while existing product identifiers stay visible

#### Scenario: New plans use one complete subject per SKU

- **WHEN** the user previews or generates a new Creation Mode set with distinct sellable SKU subjects
- **THEN** the UI does not expose a SKU combination-count control
- **AND** every appended SKU image prompt uses one complete instance of its matched SKU subject
- **AND** the plan and generation request do not accept a user-entered count for duplicating that subject

#### Scenario: User sets a same-SKU combination pack count

- **WHEN** a saved Creation Mode set created before this control was removed contains a frozen SKU combination count greater than one and the user repairs it
- **THEN** the repair keeps the saved count and frozen prompt semantics
- **AND** opening or repairing the record does not rewrite its manifest to one
- **AND** new Creation Mode plans do not expose or submit a user-entered combination count

#### Scenario: User customizes selected image roles

- **WHEN** the user selects a custom subset of Creation Mode image roles before generation
- **THEN** the generation request includes the selected role list
- **AND** the planned set image count equals the number of selected roles
- **AND** the planned items use the selected roles instead of only slicing the first preset roles

#### Scenario: User previews and edits the planned set before generation

- **WHEN** the user requests a Creation Mode plan preview before starting image generation
- **THEN** the system returns the same planned ecommerce image items without requiring API credentials
- **AND** the user can adjust one planned item prompt before generation
- **AND** the generation request uses that adjusted prompt only for the matching planned item

#### Scenario: User chooses a set visual language

- **WHEN** the user selects a visual language before previewing or generating a Creation Mode set
- **THEN** the plan-preview and generation requests include the selected `visualLanguage`
- **AND** every planned item prompt includes the same shared visual-language guidance
- **AND** individual item roles may still vary camera angle, framing, scene density, props, and information layout while keeping that visual language
- **AND** the generated set manifest stores both `visualLanguage` and `visualLanguageLabel`
- **AND** missing or unknown visual-language values fall back to `classic-commercial`
- **AND** the upload-image logo branch does not display or submit the visual-language selector

#### Scenario: Planner makes templated roles buyer-decision oriented

- **WHEN** the planned set includes roles such as benefit, multi-angle, atmosphere, brand story, effect comparison, craft process, accessory/gift, series showcase, ingredient/material, after-sales, or usage suggestion
- **THEN** each corresponding prompt answers a concrete shopper question before purchase, with after-sales framed as 痛点图 answering “这个产品具体帮我解决什么问题？” and usage suggestion framed as 卖点图 answering “我买它能获得哪些更明确的好处？”
- **AND** hard information roles such as size/capacity/fit and specification table remain governed by factual dimension or parameter requirements instead of emotional lifestyle conversion copy

#### Scenario: Planner gives every carousel role a shopper question

- **WHEN** the system builds a Creation Mode plan
- **THEN** every ecommerce carousel role prompt states the one pre-purchase question it answers, such as what the product is, why it matters, where it is used, whether details are trustworthy, what arrives in the box, which SKU to choose, what real usage pain is solved, or which concrete buyer benefits are gained
- **AND** the prompt still limits visible certifications, warranties, brand logos, parameters, effects, materials, and SKU options to supplied evidence

#### Scenario: Planner avoids rigid templates in promotional roles

- **WHEN** the planned set includes the scene, atmosphere, or effect comparison role
- **THEN** scene prompts treat the role as an `适用多场景图` that shows 2-4 believable usage scenarios with advertising campaign energy and layered depth
- **AND** effect comparison prompts treat the role as a `功能效果渲染图` that may use premium 3D/CGI or cinematic product visualization to show a supplied function, mechanism, effect path, or outcome in one unified product-led composition
- **AND** those prompts still limit visible technical structures, parameters, certifications, performance numbers, and effects to supplied facts

#### Scenario: User changes marketing scenario

- **WHEN** the user selects a Creation Mode marketing scenario such as livestream, marketplace search, gift guide, or brand story
- **THEN** the role picker updates to the scenario's recommended image-role combination
- **AND** the quick image count reflects the recommended role count when that count is supported
- **AND** the user can still manually add or remove image roles before generation

#### Scenario: User chooses a category industry template progressively

- **WHEN** 用户打开套图模式的行业模板控件
- **THEN** 浮层从一级类目开始，选择分组后按父类目 ID 展示其子节点
- **AND** 同一个父节点下的同名分组显示各自的类目 ID，并进入各自的子目录
- **WHEN** 用户选择二级、三级或四级的末级类目
- **THEN** 系统按该末级类目更新角色推荐，并在规划和生成参数中提交 `category:<ID>`
- **AND** 计划保留 SHEIN 类目中文名和完整路径，并应用对应的视觉指导

#### Scenario: User searches third-level or fourth-level category templates

- **WHEN** 用户按类目名称、完整路径或末级类目 ID 搜索
- **THEN** 搜索结果显示匹配的末级类目和完整路径，纯数字 ID 只匹配对应的末级类目
- **AND** 缺失于该表的旧类目编码无法选中

#### Scenario: Smart reference analysis selects a category template

- **WHEN** 当前参考图识别得到足以确定具体 SHEIN 末级类目的名称或上下文
- **THEN** 系统应用该末级类目并更新角色推荐，识别反馈展示完整类目路径

#### Scenario: 用户打开含旧类目的历史套图

- **WHEN** 用户查看之前已冻结、包含已撤下类目的套图
- **THEN** 历史套图保留当时保存的类目及提示词
- **WHEN** 用户以已撤下的类目重新规划
- **THEN** 系统按通用电商规划，用户仍可从 SHEIN 目录选择新的类目

#### Scenario: Product information is missing

- **WHEN** the user submits Creation Mode without product information
- **THEN** the system rejects the request with a visible validation message and does not start image generation

### Requirement: 摩托车骑行护目镜使用真实四级类目

Creation Mode SHALL 对新套图使用 SHEIN 类目 `15181`（汽车用品 > 摩托车及装备配件 > 摩托车防护配件 > 摩托车护目镜）。

#### Scenario: 用户搜索并选择骑行护目镜
- **WHEN** 用户按 `15181`、摩托车护目镜或完整类目路径搜索
- **THEN** 系统返回摩托车护目镜类目，规划使用该 ID 和完整路径

#### Scenario: 明确的摩托骑行风镜自动命中
- **WHEN** 识别文本同时包含摩托车或机车语境以及护目镜或风镜商品词
- **THEN** 系统自动匹配 `15181`

#### Scenario: 宽泛护目镜文本保持未匹配
- **WHEN** 识别文本只包含护目镜或风镜的宽泛称谓
- **THEN** 系统保留人工选择并且不自动选中摩托车护目镜

#### Scenario: 修正已有错误回退记录
- **WHEN** 用户查看已完成类目修正的历史摩托车护目镜套图
- **THEN** 历史套图显示当时已保存的类目、路径和冻结提示词

### Requirement: Product-name category matching requires reliable category semantics
Automatic SHEIN leaf category matching from a product name SHALL use exact category identity, explicit aliases, or existing scored context that reliably identifies the category path. A unique but broad leaf-name suffix alone SHALL NOT select or write a category.

#### Scenario: Unrelated products share a broad leaf suffix
- **WHEN** a product name is `钢琴支架`, `硬盘支架`, `相机支架`, or `投影仪支架` without mobile-accessory context
- **THEN** the system does not assign a SHEIN phone mount category
- **AND** automatic selection falls back without overwriting a manual category

### Requirement: Creation prompts are free of internal planning labels and translated to the target language

Creation item prompts SHALL NOT contain internal planning metadata labels, including `Category template:`, `Ecommerce category path:`, a `Product category:` line naming a category code, `Scenario:` labels, and `Role focus:` or `Role category focus:` labels. Selected category and scenario values SHALL remain available in the plan parameters. For a leaf category template, each role SHALL contribute only its most specific category guidance once.

The dimension and size-capacity image SHALL render only the listed specification values as canvas labels; other wording printed on the reference images SHALL stay off that canvas.

When a Creation set is submitted for generation and an item's target language is not Chinese, the system SHALL translate the Chinese segments of that item's prompt into the target language with the configured text model in one request per language before generation. Infographic rebuild items and Chinese-target items SHALL keep their prompts unchanged. When no text model is configured or translation fails, generation SHALL continue with the original prompts and the client SHALL show a translation warning.

#### Scenario: Category template metadata stays out of prompts

- **WHEN** the user plans a set with a leaf category template
- **THEN** no item prompt contains the category template name label, the category path label, the category code, or a role category focus label
- **AND** each role prompt still contains that role's category-specific visual guidance

#### Scenario: Scenario labels stay out of prompts

- **WHEN** the user plans a set for any marketing scenario
- **THEN** no item prompt contains a `Scenario:` label

#### Scenario: English set translates Chinese prompt segments at generation

- **WHEN** the user submits an English-target set whose prompts contain Chinese product name, description, selling points, or reference notes
- **THEN** the server sends one translation request to the configured text model
- **AND** generation uses prompts with those segments replaced by English translations

#### Scenario: Translation is unavailable

- **WHEN** the user submits an English-target set with Chinese prompt segments and no text model is configured or the translation request fails
- **THEN** generation continues with the original prompts
- **AND** the client shows a prompt translation warning
