## ADDED Requirements

### Requirement: 新 AI 营销套图围绕购买问题编排

新建或重新策划的 AI 营销轮播 SHALL 从已确认的商品资料、用户方向和允许自由策划的图位中选择主购买理由。每张自动图 SHALL 记录主要购买问题、新增可核对信息、相关事实及画面证据。自由首图 SHALL 优先呈现缩略图可辨的商品及适合首图的购买理由。辅助图 SHALL 按当前买家决策顺序和实际证据选择图型、动作、构图、背景及文字。有必要时 MAY 使用信息图、效果示意或真实状态对照。随机视觉人设、固定功能渲染分工及数量、融合图全附件、自动禁白底、信息页固定配额、对每张可配文图强制加字、强反差手法数量和商品专属创意脚本 MUST NOT 进入新草稿的共享分镜、初稿、局修、审核或最终提示词。平台、手选图型、锁定内容、已确认商品事实和适用的文字策略 SHALL 保持优先。

#### Scenario: 不同品类用画面回答不同购买问题

- **WHEN** 服饰及功能型商品各自有足够的参考与资料，用户分别请求新的六张营销轮播
- **THEN** 服饰 MAY 用完整上身、版型比例和结构细节回答穿着顾虑，功能型商品 MAY 用实物状态、局部操作、经证实的参数和适用条件回答使用问题
- **AND** 逐图最终提示词 SHALL 体现各图安排的真实商品状态和画面任务，每张只加入符合当前任务的已确认信息

#### Scenario: 依据和图位决定背景及文案

- **WHEN** 平台要求纯白无字首图，辅图包含实物操作和有出处的规格说明
- **THEN** 首图 SHALL 使用纯白且无新增文案，操作图 MAY 通过无字动作表达，规格图 SHALL 按允许的图型使用准确、可读的目标语言文案及其原单位和条件
- **AND** 自由图位 MAY 根据商品可读性选择白底、其他棚景或使用环境，生图提示词 SHALL 保留实物标记，需额外附件时 SHALL 指明必要的视面、状态、细节或款式

#### Scenario: 请求较多图片但只有少量可信资料

- **WHEN** 用户选择已有数量控件允许的张数，资料无法支撑足量的独立使用或功能任务
- **THEN** 系统 SHALL 优先用不同且有价值的可见外观、比例或细节补充
- **AND** 可用位置仍不足时 SHALL 保留用户选择，显示缺项原因及实际可生成数。批量按实际有效张数入队，MUST NOT 为凑数虚构功能或宣称

#### Scenario: 资料充足时输出二十张普通营销图

- **WHEN** 用户请求 20 张普通营销图且有足够资料支持不同画面任务
- **THEN** 系统 SHALL 规划 20 个独立轮播图位，每项最终生成一个图片文件，分格和三分图各计一个图位
- **AND** 全套 SHALL 优先交代商品身份及本套主张，按影响购买的程度分配操作、可见结构、规格、条件及下单信息，使用图位允许的无字、说明和对照等版式
- **AND** 当前计划中的每个自动图位 SHALL 记录买家新增能核对的信息。相同证据只改标题、裁切、背景或灯光 MUST NOT 充当有效新增任务

#### Scenario: 同商品短套图保留成交主张与必要信息

- **WHEN** 同一批资料用于请求 10 张或 15 张的普通营销套图
- **THEN** 系统 SHALL 按当次张数重排购买问题和证据，优先保留约束图位、主要成交证据及下单必需信息
- **AND** 兼容并能清楚阅读的内容 MAY 合并于一张图，剩余空间按信息价值选取其它已确认画面。实际输出张数与有效图位计数一致

### Requirement: AI 营销成图提供带字讲解与分格布局

每个轮播图位 SHALL 交付一张符合当前画幅的独立图片。自动计划 SHALL 明确布局、商品与重点的位置及画面状态或动作。有新增文案时，策划应给出文字区及精确目标语言文案。AI 初稿及重策在有足够的已确认资料和可配文图位时 SHOULD 把不同购买信息分配到多张带字辅图。长套图的成交主视觉、卖点、操作或规格按实际内容提供易读短文案。可纯靠画面说明的任务可保留无新增文字的画面。策划应使说明文字与证据对应，并保留参数原单位及适用条件。文案覆盖、原文、落点、事实对应及参数格式 MUST NOT 决定套图能否通过生成预检或触发自动局修。实物原印字继续按参考执行。已有平台、手选图型和锁定约束 SHALL 优先。

三分图 SHALL 作为兼容的说明或对照图型选择，以三个清楚可辨的证据讲解同一个购买主题。每格 SHALL 指定位置、相应证据、状态或动作、必要来源和允许的短标签。可将三个相关功能、三个步骤或三个真实可比状态排进同一张图。分格重复商品的款式和结构 SHALL 保持一致。三个可用证据或移动端空间不足时 SHALL 改用更少分格或其他有效版式。

#### Scenario: 同套配文使用统一的文字版式

- **WHEN** 同一套图的两个自动图位有新增文案，其中一个来自简化重策
- **THEN** 两个图位的最终提示词 SHALL 使用相同的字色、底色、边距、对齐方式和标题与辅文层级，为全局文案和分格标签保留独立空间
- **AND** 配文 SHALL 对应本图可见证据。已分配的原文优先于自动画面中冲突的禁字措辞，平台禁字和锁定图位继续优先。文案缺失或文案质量 MUST NOT 阻止生成或触发局修

#### Scenario: 六图套同时有无字商品图和带字三分图

- **WHEN** 六图套含清晰的首图并有允许说明的图位，且来源支持同一主题的三个独立证据
- **THEN** 计划 SHOULD 优先安排无新增文案的认款或场景图及带字说明图。适用的三分图按一个图位输出一个图片文件
- **AND** 最终提示词明确整体排版、分格读序、三格实际证据和每格文案。三分图在移动端正常浏览尺寸 SHALL 保持关键标签和证据可辨

#### Scenario: 带字讲解未安排或文案字段不全

- **WHEN** AI 初稿或简化重策没有带字讲解图，或允许配文的图位只返回了文案原文、漏填了部分文案信息
- **THEN** 其余有效的图位 SHALL 正常参与预览和生成，系统 SHALL 将有内容的文案传入生图提示词
- **AND** 可配文图位 SHALL 可使用画面指令内的文案。缺少独立文案字段 MUST NOT 导致自动追加禁字要求
- **AND** 未锁定的成交主视觉、卖点、操作、使用场景和规格等讲解图位缺少文案时，生图提示词 SHALL 引导模型按目标语言和分配证据补一条易读短文案，已有原文和明确的禁字要求优先

#### Scenario: 套图文案跟随当前目标语言

- **WHEN** 用户选择任一支持的套图目标语言
- **THEN** 初稿、局修和简化重策 SHALL 以该语言编写新增标题、说明、参数标签和分格文案
- **AND** 新编译的生图提示词 SHALL 使用同一条目标语言规则传递策划原文和缺文案时的补写要求，并保留商品和包装原有印字及参数单位

#### Scenario: 缺少第三种状态或图位不支持拼版

- **WHEN** 两格有真实状态证据且第三格缺资料，或者当前为禁止分格的图型
- **THEN** 系统 SHALL 按已确认的实际资料及图型规则安排双栏、单画面，或将分格安排在可用的兼容说明图位
- **AND** 不得编造第三态、附加文案或侵入锁定画面

#### Scenario: 实际成图文字与确认稿不一致

- **WHEN** 图像模型输出的规格单位、适用条件、目标语言或文字与证据的归属有误
- **THEN** 成图验收 SHALL 记录该图的具体错误并复查修正后的导出文件
- **AND** 提示词预检通过与成图验收通过 SHALL 分开记录

### Requirement: 批量 AI 营销方案按完整成交主张区分

每套 SHALL 独立服务商品页使用，记录同一级的成交主张、前段关键证据图位和可以共享的决策信息。系统 SHALL 核对同商品近期方案的成交主张、关键图实际指令所表现的证据及其给买家的新增信息。认款、尺寸、共通规格和平台要求 MAY 跨套共享。风格、布景、标题、顺序或同义动作的变化不足以构成独立成交主张。资料无法支撑更多主张时 SHALL 按既有流程给出同主张变体提示或缺项原因。

#### Scenario: 同款手套有两套同级成交主张

- **WHEN** 资料同时支持加热覆盖与温控，以及骑行佩戴与停车后翻指操作
- **THEN** 一套前段 SHALL 用热区和档位时长证据证明加热主张，另一套前段 SHALL 用握把与停车后操作证据证明使用主张，两套均可共享认款和选码
- **AND** 两套关键图互换后无法在前段成立原主张，可据此验收证据分工的差异

#### Scenario: 多套只改变同一组关键画面的外观

- **WHEN** 近期方案及新方案仍依靠同一组实际画面证明同一主张，只改标题、布景、人物、裁切或顺序
- **THEN** 系统 SHALL 在既有局修预算内优先查找另一项有据主张及相应画面，或为原主张提供确有新增信息的变体
- **AND** 仍为同主张的有效方案 SHALL 标明是变体，画面相近按既有质量提示处理

### Requirement: 新 AI 营销画面任务与有效提交绑定

系统 SHALL 为新契约保存整套购买理由和逐图购买问题、画面证据、事实引用、最终提示词及实际参考分配。在现有预览入口 SHALL 能核对逐图任务、提示词与参考图。策划图上声明时应对应原始事实及适用条件。实物状态与部件对应 SHALL 使用可见参考。计划预检 SHALL 校验实际画面结构、事实、附件、用户及平台约束，按现有规则处理无效图位和质量提醒。正常成功路径 SHALL 沿用整套规划请求，局修复用已确认分析和已通过图位。

新契约 SHALL 以 `marketingAssignment.contractVersion` 39 标记。自动图的 `creativeBrief` SHALL 保存 `buyer_question`、`layout`、`layout_kind`、`evidence_focus`、`new_information`、`panels` 与 `canvas_copy`。每格 SHALL 保存 `position`、`visual`、`fact_ids`、`reference_indexes` 和 `copy`。格内的 `panels[].copy` 与整张的 `canvas_copy` SHALL 使用相同的对象数组结构，每条包含原文 `text`、落点 `position` 和事实引用 `fact_ids`。分格索引 SHALL 使用稳定的原始上传编号，并引用本图实际发送的对应视觉附件。无分格或对应范围无新增文案时，相应数组 SHALL 为空。预览 SHALL 按保存顺序显示分格位置、画面证据、参考编号、文案原文与落点。只有整张及各格均无文案时 SHALL 标为无新增画布文案，并与旧计划未存字段区分。

每张新 AI 营销轮播图 SHALL 实际附加所选主体参考并把它放在请求附件的首位。其它图片 SHALL 按本图或分格需要提供不可替代的视面、操作状态、部件、款式或其它视觉证据。多款式图 SHALL 继续同时使用各需展示款式的准确来源。自动规划、局部修复、参考图标签和最终生图提示词 SHALL 以附件引用绑定主体，MUST NOT 新增用于重画主体的外观描述，包括对实际轮廓、配色、材质、结构和标识的重述。构图所需的视面、取景、件数、动作或状态，以及允许上画的准确商品事实和文案 SHALL 按各图任务保留。

#### Scenario: 引用规格资料和操作视面的功能图

- **WHEN** 本图需要展示主体图未覆盖的按键动作，且文案引用已确认的参数
- **THEN** 请求的第一张实际附件 SHALL 是所选主体图，并补入实际支持该部件、朝向与状态的必要原图，参数的原始来源仍可追溯
- **AND** 只用于文字的规格卡 SHALL 依照视觉必要性决定是否附加，规格宣称和有依据的效果示意 SHALL 表达其真实口径

#### Scenario: 新契约以视觉参考确定主体并预览多格成图

- **WHEN** 主体是原始上传图 2，三分图另需图 5 的部件、图 6 的操作状态，且画布包含整张标题和格内标签
- **THEN** 预览 SHALL 显示购买问题、版式、新增信息、分格画面、对应原始参考编号、格内标签以及整张文案原文和落点
- **AND** 请求 SHALL 先发送图 2，再发送必要的图 5 与图 6。自动提示词 SHALL 通过附件引用保持同一商品，并落实各格构图、动作与文案

#### Scenario: 已保存的旧融合功能图

- **WHEN** 历史冻结方案使用 `verify-creation-fusion-information` 对旧融合图约定的关键信息覆盖
- **THEN** 该验收规则 SHALL 仅用于按旧契约保存的融合项，并复用其保存的提示词与附件
- **AND** 第 39 版的新建和重新策划 SHALL 逐图分配必要事实与视觉附件，保留已确认数值、单位、条件和语种要求。旧融合图的集中展示与全量覆盖 SHALL 限于旧契约，MUST NOT 进入第 39 版新草稿、局修、审核或提交

#### Scenario: 复用已确认计划

- **WHEN** 提交已有有效预览，或对已入队或历史记录执行普通重试和补图
- **THEN** 系统 SHALL 继续按保存时的计划版本复用最终提示词与实际参考分配
- **AND** 新契约的逐图信息 SHALL 用于新草稿，MUST NOT 作为旧有效计划的必填项

## MODIFIED Requirements

#### Scenario: 简化重策保留动作和功能效果的实物证据

- **WHEN** 轮播经简化重策，且主体之外的附件有操作状态、不同视面或功能作用范围的证据
- **THEN** 计划 SHALL 在单幅画面中写出本图的独立视角与动作，画出有事实支持的可见效果，并把必要证据随主体一起传给生图模型
- **AND** 主体 SHALL 在第一附件且只绑定一次。自动画面指令使用逐图拍法、动作和效果字段，MUST NOT 重复注入分析所得的主体外观描述
- **AND** 只列档位、文字或实体控制件的图 SHOULD 归为规格或细节。区域示意 MUST NOT 表述为实测数据

### Requirement: 逐图参考依据最小必要视觉信息分配


新规划 SHALL 明确逐图需要的身份、细节、视角、状态或款式信息。每张新 AI 营销轮播的实际请求 SHALL 首先绑定所选主体图，再按画面及分格追加必要且主体图未覆盖的视觉证据，包含需要综合多项信息的图位。主体图已覆盖需求时 SHALL 停止追加。角色匹配、事实溯源、模型填入编号、文件大小或预算余量 MUST NOT 单独构成追加理由。完整来源 SHALL 保持可追溯，事实的数值、单位、条件、部件归属及款式绑定 SHALL 保持准确。已冻结计划和图型明确要求的附件继续按其有效契约处理。

#### Scenario: 简单白底存在多张说明卡

- **WHEN** 当前任务仅为商品展示，而主体图已足够清晰
- **THEN** 最终只附加所需的主体参考，已确认事实保留全部可信溯源
- **AND** 文件名、可用附件槽位和事实引用本身 MUST NOT 触发额外附件

#### Scenario: 单部件特写存在多张细节参考

- **WHEN** 当前特写需要核对主体未呈现的按钮结构，只有一张辅助图能提供对应部件证据
- **THEN** 最终附件 SHALL 包含主体和必要的部件细节图
- **AND** 主体已经覆盖该结构时 SHALL 使用主体参考

#### Scenario: 复杂任务需要多个不可替代来源

- **WHEN** 同一任务需要多个不同实物视面、状态、细节或款式作为画面依据
- **THEN** 系统 SHALL 保留每项必要视觉证据，实际附件遵守上传及请求字节预算
- **AND** 只要各项均提供必要视觉信息，可使用超过简单画面常见附件数量的来源

#### Scenario: 同一事实有多个替代来源

- **WHEN** 多张信息卡确认同一参数，或多个视觉附件能提供同一部件信息
- **THEN** 事实 SHALL 保留全部可信溯源，实际附件按视觉需求选择最少且充分的来源
- **AND** 数值、单位和条件用于文案时 SHALL 原样保持事实口径

#### Scenario: 文件名不足以判断重复

- **WHEN** 不同内容使用相同文件名，或同一内容改名重复上传
- **THEN** 系统 SHALL 按稳定原始身份区分不同内容，去重重复内容并保留唯一必要的视面、款式或状态证据

### Requirement: 套图按商品用途选择背景

新套图 SHALL 在图型允许范围内根据商品用途与画面任务选择背景。新 AI 营销轮播 MAY 在有利于识别、展示比例或观察细节时使用纯白背景。普通套图与独立 SKU 功能渲染 SHALL 按原规则使用与商品用途匹配的背景。平台硬约束、用户明确指定和已冻结的提示词继续优先。

#### Scenario: 自由 AI 首图采用白底展示商品

- **WHEN** 用户新建 AI 营销套图，白底有利于观察商品且图位允许
- **THEN** 可选用干净白底，系统 SHALL 核对首图的商品、画面任务与图型约束，无需基于白底触发局修

#### Scenario: 新建套图取消白底默认

- **WHEN** 用户新建普通套图且没有指定背景
- **THEN** 首图 SHALL 根据商品用途与图型要求选择背景。手选或自动功能渲染、商业 CG 和 SKU 功能渲染 SHALL 使用清晰、符合用途的背景
- **AND** 普通套图的自动图型推荐及最终提示词 SHALL 继续省去默认纯白推荐和回退，独立 SKU 功能渲染继续采用与商品用途匹配的背景

#### Scenario: 旧记录与平台约束兼容

- **WHEN** 用户复用旧冻结套图，或用户、平台对某图明确要求白底
- **THEN** 系统 SHALL 执行已冻结提示词或该图明确指定的背景

### Requirement: 可选 AI 整套营销提示词一次规划全部图片

套图 SHALL 提供默认开启且可记忆的“AI 整套营销提示词”开关。开启后 SHALL 由电商视觉营销专家在正常成功路径的一次规划请求中返回全部 N 条可直接用于生图的提示词，并提供每项的图片类型、营销目标、受众、卖点/痛点、营销建议和参考图分配。缺少有效分析时 SHALL 在同一次请求中按现有契约补齐商品分析与参考用途。系统 MUST NOT 为每张图单独发出一次提示词规划请求。

AI 模式普通营销轮播 SHALL 支持 1–20 张，并以独立 ID 标识同一图型下不同的营销任务，MUST NOT 被现有 18 个固定槽位裁剪。SKU 与独立源图重构 SHALL 保持现有单独计数和执行规则。开关关闭时 SHALL 使用原有本地规划，0 张普通轮播 MUST NOT 发起空的 AI 规划请求。

系统 SHALL 在图片生成前校验返回数量、ID、图型、非空提示词、策略与事实引用、参考图编号和商品主体绑定。已确认事实的完整原始来源 SHALL 保留为可追溯依据，但 SHALL NOT 因其被受众、卖点或建议引用就自动全部附加。系统 SHALL 按本图必要的身份、细节、视角、状态和款式信息规范化最终视觉附件，只补入遗漏的主体与不可替代的视觉来源，再执行字节预算校验。已核验文字参数 MAY 直接进入提示词，无需附加每张信息卡。单项参考图 SHALL 不设固定八张数量上限，但每张额外附件 SHALL 对未覆盖的必要视觉信息有明确贡献。用户手动锁定的主体优先；否则主体索引 SHALL 在分析请求前确定，分析响应 MUST NOT 通过重排或修改辅助图角色悄然更换全套主体。MUST NOT 猜测未知来源、静默丢弃无效编号，或在补齐后超过字节预算。真正缺少来源或无效的结果 MUST NOT 进入图片生成。

营销规划响应 SHALL 包含有事实依据的 `suite_strategy` 和非空的顶层 `items`；已有有效分析时只返回这两个字段。正常合格初稿仍为一次整套请求；初稿存在质量问题时 MAY 按有界审核修复循环对指定条目追加最多两轮局部修复。系统 MUST NOT 将截断的整套对象解析为其内部的任意 JSON 子对象。首次响应缺少整套条目时，系统 MAY 对全套做一次携带完整规划 schema 和所需条目数量的重试；若重试仍不完整，SHALL 显示明确错误，MUST NOT 把它报告为成功的零条计划或发出图片请求。

预览 SHALL 使用户能够核对逐图营销任务、最终提示词和参考分配。生成、队列、保存和补图 SHALL 使用同一份冻结的最终提示词与参考分配。第 39 版的最终提示词 SHALL 以附件引用而非外观重述表达主体身份与表面保真；同一有效计划提交生成时 MUST 保持提示词字节内容不变。尚未用于新套图的有效预览、同套普通重试和补图 MUST NOT 自动重新规划整套提示词；已有计划入队后再次创建新套图 SHALL 按本次商品、买家问题和证据规划独立提示词，第一次提交仍使用已确认的冻结内容；输入发生相关变化后 SHALL 使新草稿计划失效，并拒绝陈旧响应覆盖当前结果。

#### Scenario: AI 遗漏主体和事实来源编号

- **WHEN** 完整计划已引用有效事实，但遗漏主体或目标细节唯一可用的视觉来源
- **THEN** 系统补入对应可信原始上传编号
- **AND** 其他仅作文字事实溯源或重复证明的来源留在分析中，不自动变为附件
- **AND** 相同分配进入预览与请求；超过八张的必要来源仍按需求及字节预算处理，超预算时明确拒绝，不静默丢证据

#### Scenario: 辅助图分析响应尝试更换主主体

- **WHEN** 规划前图 1 已被选作主主体，模型响应将图 2 提为商品主体或重排参考图
- **THEN** 系统仍将图 1 用作本套图主体，且图 2 不会被提升为整体主主体

#### Scenario: 流式规划响应被截断

- **WHEN** 模型响应只包含一个完整的内部商品事实对象，而整套 JSON 在 `items` 返回前被截断
- **THEN** 系统不将内部对象识别成完整套图计划
- **AND** 系统最多重试一次完整整套规划，之后仍不完整则显示明确错误，且不发出生图请求

#### Scenario: 已预览提示词包含参考图保真约束

- **WHEN** 用户提交一份第 39 版的有效预览计划
- **THEN** 冻结和生成阶段复用相同提示词与附件，不另附主体外观描述或分析外观锁

#### Scenario: 一次规划 20 张营销图

- **WHEN** 用户开启开关并选择 20 张普通营销轮播，且当前资料足以支持计划
- **THEN** 正常路径的一次规划请求返回 20 个唯一且完整的条目
- **AND** 计划、预览和生图不将条目裁剪为 18，也不逐图重复请求提示词

#### Scenario: 分配落实到实际图片请求

- **WHEN** 某条提示词选择主主体图及一张功能说明图作为依据
- **THEN** 该项图片请求使用计划中相同的提示词、图型和已校验参考分配
- **AND** 不只在文案中提到这两张图却发送其他无关参考或错误编号

#### Scenario: 生成直接使用已预览计划

- **WHEN** 用户核对过有效的 AI 整套预览后开始生成
- **THEN** 系统直接使用相同的最终提示词与参考图分配
- **AND** 不再次调用模型生成另一套内容

#### Scenario: 规划条目不完整

- **WHEN** 用户选择 20 张，模型完整响应只返回 18 条，或部分普通条目返回空提示词、重复 ID 或不存在的参考图
- **THEN** 系统标明缺少数量或移除对应无效条目，重新计算实际可生成数量
- **AND** 剩余任务有效且未破坏整套硬约束时可以生成，不静默填入模板条目
- **AND** 响应截断、没有可用营销条目或破坏平台必需项／用户锁定项时阻止生成

#### Scenario: 用户补图

- **WHEN** 某个已保存的 AI 规划图片生成失败并执行补图
- **THEN** 补图继续采用原记录中的最终提示词和参考分配
- **AND** 不重新生成整套提示词，也不使用当前其他商品的分析

#### Scenario: 用户修改商品或规划条件

- **WHEN** 商品资料、参考图、分析、语言、张数、平台、视觉风格、图型约束或开关发生影响规划的变化
- **THEN** 新草稿旧计划失效，需要重新规划
- **AND** 旧异步响应不能覆盖当前草稿，已排队和历史记录保留各自冻结计划

#### Scenario: 用户锁定单图提示词

- **WHEN** 用户在规划前明确锁定某张图的提示词或图型
- **THEN** 整套规划保留该项约束，并为其余图片安排互补的营销任务
- **AND** 用户手动内容不会被新规划静默覆盖

完整返回数量偏差和普通条目错误 SHALL 按“AI 营销规划隔离不可用条目并同步有效数量”处理；这些错误本身 MUST NOT 使其它有效条目失效。上述完整解析、来源真实性、冻结一致性和整套硬约束要求 SHALL 继续有效。

### Requirement: 批量营销方案使用两个独立规划槽位

系统 SHALL 按方案序号领取批量营销任务，并同时执行最多两个方案。任一方案完成规划及自身副本入队后 SHALL 立即补充下一方案，而不等待另一活动方案。每个方案中的每套图 SHALL 使用独立规划请求、SSE 进度与冻结结果；每套 SHALL 具有独立队列快照与任务标识，不复用同方案上一套的提示词。并行结果 MUST NOT 通过共享预览草稿交接或互相覆盖。

#### Scenario: 较快方案先完成
- **WHEN** 五个方案每个需要生成两套，方案 1 尚未完成而方案 2 已完成
- **THEN** 方案 2 的两个副本按自身顺序加入现有套图队列，并启动方案 3
- **AND** 任意时刻同时执行的方案数不超过 2，全部完成后共计 10 个不同队列任务

#### Scenario: 乱序结果不串用
- **WHEN** 方案 2 的结果先于方案 1 返回
- **THEN** 每个任务的提示词、参考文件与营销进度均来自所属方案及批量启动快照
- **AND** 后续表单编辑不改变已开始批量操作的输入与图片质量设置

### Requirement: 套图按事实规划核心购买理由与可见功能

系统 SHALL 从已确认商品事实中规划本套购买理由、买家收益和主要证据。选择可见功能作为证明时，画面 SHALL 呈现有依据的操作、结果、实物关系或功能示意。已确认规格 MAY 按其口径显示为准确文案。功能名称、引用 ID 和装饰效果 MUST NOT 被视为已表现可见功能。已确认的共通功能 MAY 在相关图位说明，与该图任务无关时 MAY 由套内其他图位承接。

#### Scenario: 辅助卖点与商品主要功能不同

- **WHEN** 商品的资料同时有操作状态、标称参数和实际可见的结构
- **THEN** 逐图按购买问题分配功能与规格。功能证据 SHALL 绑定相关事实及画面位置，画布标称值保留单位和适用条件
- **AND** 可用一次真实操作说明功能。可以把相关功能集中解释，也可以分给不同图位，按证据和可读性决定

#### Scenario: 非加热类目与非功能商品

- **WHEN** 缺少可见功能依据或无法从资料确认具体作用区域
- **THEN** 系统 SHALL 选择有足够依据的外观、比例、操作或合规的标称说明，禁止虚构功能表现或把示意当成实测

#### Scenario: 加热手套的核心功能需要可见表现

- **WHEN** 本套用有来源的加热范围证明成交主张
- **THEN** 系统 SHALL 按已核实的实物区域呈现该功能证据，标称与实测按来源区分

### Requirement: 营销套图执行有上限的审核修复循环

系统 SHALL 在初稿逐图事实与引用校验后审核整套策略缺失或无效、本套所需的证据缺失、购买问题和证据重复及明显的版式同质化。存在可修复问题时 SHALL 最多进行两轮局部 AI 修复，每轮重新校验。合格项、用户锁定项、平台强制项和已确认分析 SHALL 保持不变。套内及跨套的高置信重复共用此预算。一般画面相似和版式集中 SHALL 记录提醒；其他普通质量建议在修复后仍未解决时 SHALL 保留为警告，MUST NOT 阻断通过逐图事实与来源校验的图片；合格初稿 SHALL 不增加修复请求。真实来源失效或最终计划无法满足平台必需项和用户锁定项时 SHALL 保留明确错误。

#### Scenario: AI 规划缺项时简化画面任务

- **WHEN** 初稿没有可用轮播图位，或第二轮局修仍有缺失图位
- **THEN** 系统 SHALL 在两轮局修预算内，请 AI 从可核对的商品资料重新编写缺失图位的单幅无新增文字画面，保留实际使用的主体附件。简化响应的逐图字段为目标 ID、事实 ID 和画面提示词
- **AND** 可选归因、未使用的附件编号及无效画布文案 SHALL 独立清理。局修中合格图位 SHALL 按请求 ID 或对应目标位置独立合并
- **AND** 批量 SHALL 按实际有效数量冻结、入队并使用 AI 生成的提示词

#### Scenario: AI 画面指令有效但展示字段不全

- **WHEN** 模型在可识别的字段中给出了可执行的画面指令，但省略了标题、购买目标、单幅简报或可识别图型
- **THEN** 系统 SHALL 保留模型写出的画面指令，补齐缺少的展示字段，并沿用该图位的明确图型要求或选择通用图型
- **AND** 图位 SHALL 继续通过事实、附件、锁定内容与平台约束核对。图位缺少实际画面指令时 MUST NOT 用标题或购买目标当作生图提示词

#### Scenario: 批量 AI 规划零条可用

- **WHEN** 已启用 AI 营销且请求生成轮播图，完整初稿与局修结束后没有可用 AI 轮播图位
- **THEN** 对应方案 SHALL 显示规划失败和缺项或校验原因
- **AND** 该方案 MUST NOT 改用平台提示词、入队或发出生图请求。同批其他方案 SHALL 独立处理

初稿中缺少购买理由、无效事实引用或功能证据不合格的整套策略 SHALL 进入该有界修复。只需修复策略时 SHALL 保留全部已通过图片及其提示词和参考分配，复用已确认分析，只返回修复后的策略与空 `items`。空 `items` MAY 用于触发简化重写；有明确的策略修复时也可返回空 `items`。策略修复、跨套重复修复与图片修复 SHALL 共用最多两轮预算；策略元数据仍无效时 SHALL 不采用该元数据，并显示具体建议，MUST NOT 因此阻断图片事实与来源均有效的任务。无依据的单张功能表现 SHALL 单独排除并同步实际数量、冻结、生成和补图；MUST NOT 将无效引用写入最终提示词或伪造缺失内容。用户锁定提示词 MUST NOT 被静默改写。

#### Scenario: 修复缺失的功能任务
- **WHEN** 初稿缺少本套成交主张所依赖的实际功能证据
- **THEN** 系统选择可调整位置进行局部修复并重新审核
- **AND** 其余合格提示词与参考图分配保持原样

#### Scenario: 修复耗尽或用户约束冲突
- **WHEN** 两轮后仍有关键问题，或图片需要修改但所有可用位置都被用户或平台锁定
- **THEN** 系统明确展示优化建议，保留可用图片继续生成
- **AND** 不无限重试、不静默替换锁定提示词，不把功能覆盖、相似疑点或版式建议当作整套失败条件；相似项记录原因并保留有效图位

#### Scenario: 已确认预览与历史补图
- **WHEN** 用户提交修复后的冻结预览或补齐历史计划
- **THEN** 生成与补图复用最终提示词、来源与审核元数据
- **AND** 不再次发起整套审核修复请求

#### Scenario: 策略事实 ID 错误但图片任务有效
- **WHEN** 初稿策略引用不存在的事实而图片任务均已通过校验
- **THEN** 系统只修复策略，向模型提供已确认事实和具体错误
- **AND** 修复成功后保留原图片的最终提示词、数量和参考分配

#### Scenario: 已通过的分镜仅需恢复主理由
- **WHEN** 图片已通过审核，唯一需要修复的套级问题是主理由偏离明确赋予的分镜
- **THEN** 系统 SHALL 直接恢复该分镜的购买理由和主要事实，保留与本套相符的证据与共用的下单信息
- **AND** 系统 SHALL 复核策略及既有图片，沿用剩余修复预算处理其它问题

#### Scenario: 全部图片受约束但策略缺少购买理由
- **WHEN** 策略缺少购买理由而合格图片被用户或平台锁定
- **THEN** 系统允许只修复策略，不因没有可改写图片而直接失败
- **AND** 不改写受约束图片

#### Scenario: 策略修复失败或返回了未请求图片
- **WHEN** 策略修复继续引用未知事实或试图返回已确认图片
- **THEN** 系统拒绝该次修复并在共享预算内重试
- **AND** 两轮后策略仍无效时不采用该元数据，显示具体建议，其余通过事实与来源校验的图片仍可生成

#### Scenario: 同时修复套级策略与图片
- **WHEN** 同轮返回的图片通过原有校验，套级策略仍存在上一轮同一错误
- **THEN** 系统 SHALL 保留合格图片和策略告警，剩余预算只修复仍有问题的内容

#### Scenario: 单张功能表现无依据
- **WHEN** 两轮后某张功能表现仍没有已确认功能依据，且该项不是平台必需项
- **THEN** 系统仅移出该项，列出原序号和具体原因，保留其余有效图片
- **AND** 实际张数、预览、冻结、生成重校验及补图采用相同的保留项

#### Scenario: 普通质量建议或局部优化服务不可用
- **WHEN** 图片事实和来源均有效，但缺少可见功能表达、任务相近、简报不完整或局部修复请求失败
- **THEN** 系统保留可用计划并在预览展示不影响生成的优化建议
- **AND** 用户可以直接生成，生成时复用该冻结计划而不再次触发整套审核

新规划中的高置信重复任务 SHALL 记录原因，事实和来源有效的图片 SHALL 保留可生成状态。历史冻结计划沿用原快照。

#### Scenario: 高置信重复在两轮后未解决

- **WHEN** 新计划发现同操作和近似取景的重复图，或局部修复后的有效图片仍相似
- **THEN** 保留原任务和原因，有效位置可生成与补图
- **AND** 其他合格项可生成，实际可生成和待调整数量与冻结状态一致
- **AND** 不无限修复，不覆盖锁定提示词

#### Scenario: 同一操作占据分镜后的多个图位

- **WHEN** 多个自动图用近似画面表达同一操作、状态和购买证据，后续图没有新增信息
- **THEN** 系统保留自由开场及最早的合格证据，将其后可编辑的高置信重复项加入现有局部修复，改用本套需要的其它有据动作、状态或空间关系
- **AND** 手选图型、用户锁定项和平台硬约束优先，事实有效但仍相似时保留图位和具体提醒

### Requirement: 营销对照图以可见差异表达反差

AI 营销的对照图 SHALL 用有据的可见差异呈现待比较的商品、条件或状态。系统 SHALL 在最终提示词明确各格可见内容，按当前购买任务选择能说明差异的版式、实物相对位置、动作和用光。用户要求强反差时，SHALL 在图型许可范围内增强可见差异，并保持商品身份、来源和性能口径。文字可标注证据或条件。

#### Scenario: 强反差方向落实到生图提示词

- **WHEN** 本图有资料可核对两种状态且图型允许对照
- **THEN** 计划 SHALL 写明每个状态对应的来源和可见变化，缩略图中能辨认主要区别，全文可核对条件

#### Scenario: 保留图型和证据边界

- **WHEN** 用户要强反差而当前图位是严格白底主图或单主体功能效果渲染
- **THEN** 当前图 SHALL 保持图型、平台与锁定约束，适用的分格另找兼容图位
- **AND** 增强表现 SHALL 遵守实际商品身份、用途和功能事实

### Requirement: 批量营销自主发散并审核关键画面

批量营销 SHALL 为各套独立策划完整购买主张与前段关键证据，并在既有审核预算内比较同一会话、同商品的近期可比套图。比较范围 SHALL 由各套用于证明主张的实际图片任务决定。共享的认款、选码、必要规格、平台必需和锁定内容 SHALL 保持。高置信重复 SHALL 用既有预算尝试修复，仍相似且事实与来源均有效的图片保留可生成状态并记录原因。

#### Scenario: 双槽位独立提交

- **WHEN** 两个规划槽位同时执行，某套先完成并通过所需校验
- **THEN** 合格套图 SHALL 直接入队，后完成的方案在审核时可使用近期已通过套图的短摘要
- **AND** 同一套重试和继续 SHALL 复用所属规划快照并避免与自身比较

#### Scenario: 套图共享必要的商品信息

- **WHEN** 两套共用选码和认款，但前段分别证明已确认的功能作用和实际使用体验
- **THEN** SHALL 依据各自的主张、关键图画面和可核对新增信息判断差异，保留共用图位

#### Scenario: 同一尺寸表的规格选项占用多个方案

- **WHEN** 两套都依赖同一组证据完成相同购买决策，例如只改写同一选码表、替换背景或重排同一组关键图
- **THEN** SHALL 尝试从现有证据规划新的成交主张及关键图，或将有效结果标为同主张变体
- **AND** 修复与入队 SHALL 沿用现有预算和按有效张数入队规则。画面相似提醒 SHALL 与实际缺项区分

#### Scenario: 实际画面相似且旧素材可能带入原场景

- **WHEN** 两套关键图复用同一动作与构图，且附件含旧营销画面
- **THEN** 系统 SHALL 在预算内尝试改用有独立证据的画面及必要实物参考，仍相似的有效项记录提醒

#### Scenario: 两套用近似部件微距回应同一购买问题

- **WHEN** 两套用近似局部画面证明同一个购买理由
- **THEN** 系统 SHALL 按实际关键证据判断重复，在预算内重写主张或提供有新增信息的同主张变体

#### Scenario: 两套购买问题不同但部件微距开场相似

- **WHEN** 不同套级主张的开场展示同一个局部
- **THEN** 系统 SHALL 按完整主张和其余关键证据核对，画面缺少区分证据时尝试局部改写

#### Scenario: 自动规格开场参与跨套比较

- **WHEN** 规格图被列为证明本套主张的关键图
- **THEN** 系统 SHALL 将它纳入关键图审核，共用下单资料按实际分工保留

#### Scenario: 同一档位选择采用不同图型

- **WHEN** 两套用不同图型证明同一组档位的同一选择
- **THEN** 系统 SHALL 按实际购买决定核对重复，保留原数值、条件和实物读数

#### Scenario: 同一操作附带外观或共通功能证据

- **WHEN** 两套都以相同操作证明同一主张，其中一套同时呈现共通商品信息
- **THEN** 系统 SHALL 以主张和关键动作证明判断差异，保留共通信息

#### Scenario: 成对商品重复核验每件的控制器

- **WHEN** 两套将同一实物的部件归属用作主要成交证据
- **THEN** 系统 SHALL 核对其是否仍为同一个购买问题，区分真实新增证据与构图变体

#### Scenario: 共通功能沿用同一主体摆法

- **WHEN** 共通功能图采用相同摆放和证据
- **THEN** 系统 SHALL 按该图是否承担主张证明以及其他关键图的证据判断重复

#### Scenario: 自由图文案混入题外档位

- **WHEN** 自动图出现与本图任务无关的新增档位标签
- **THEN** 系统 SHALL 在预算内修正文案，保留实际入镜的实体读数

### Requirement: 商品分析与营销策划共同创作分镜

当营销批次需要共享分析时，分析 SHALL 向规划提供已核验事实、来源和可供策划的购买问题及证据，不以固定商品脚本绑定开场、后续顺序或配额。每套策划 SHALL 在已有逐套请求中按本套主张、请求张数及约束安排关键证据与互补图位。用户锁定、手选图型、平台硬要求和所选主体 SHALL 优先。

#### Scenario: 多套并行接写不同画面

- **WHEN** 同一商品的多个套图需要相同的有效分析
- **THEN** 系统 SHALL 复用相同的已核验事实和稳定来源编号，每套独立规划购买问题、证据顺序和成图
- **AND** 正常合格初稿每套一次规划。缺少共享分镜或有效方向时，SHALL 使用可用事实完成策划

#### Scenario: 自由画面按实物朝向展示部件

- **WHEN** 构图遮住关键部件，或需要主体图未展示的状态
- **THEN** 策划 SHALL 调整视面、用独立分格或安排另一图位展示可见证据。确需辅助来源时 SHALL 指明与当前画面对应的附件及用途
- **AND** 实物开合、部件归属和可见读数按实际来源执行。主参考与必要证据共同进入实际请求，未入镜的实物细节由取景决定

#### Scenario: 自由信息图使用文字规格资料

- **WHEN** 关键图已证明本套主张，且仍有兼容自由位及会影响购买的已确认信息
- **THEN** 策划 SHALL 按图位选择必要的规格、尺寸、适用条件或到手内容，保留原值、单位、条件及来源，并检查实际新增内容
- **AND** 用户只提供文字规格时，SHALL 以允许的画布文字表达，不推断未证实的部件、测量端点、穿着适配或操作状态
- **AND** 单图可同时说明多项相关事实，整套按实际证据分配带字、无字和分格的图位

#### Scenario: 新批次同时确认多项功能

- **WHEN** 资料支持多项功能
- **THEN** 系统 SHALL 按套级主张与逐图购买问题分配有据功能及必要说明

#### Scenario: 主购买理由或标志画面偏离分镜

- **WHEN** 关键画面偏离已选成交主张且未提供有效证据
- **THEN** 系统 SHALL 在现有预算内调整相关关键图或采用能由实际画面证明的主张

#### Scenario: 后续自由图沿同一购买问题展开

- **WHEN** 主要购买问题尚需更多证据且有可编辑图位
- **THEN** 系统 SHALL 优先补足互补证据，并在其他兼容图位安排独立下单信息

#### Scenario: 规划渠道接收结构化请求但未强制响应格式

- **WHEN** 渠道未强制模型返回结构化响应
- **THEN** 系统 SHALL 按第 39 版契约核对返回的图位、分格、来源及文案，沿用既有修复预算

#### Scenario: 共享分析缺少可用的分镜

- **WHEN** 共享分析包含有效事实与来源但没有适用创意起点
- **THEN** 系统 SHALL 在现有逐套请求中根据该商品资料策划

#### Scenario: 已应用的分析或较大批次

- **WHEN** 多个方案可复用有效商品分析
- **THEN** 系统 SHALL 各套使用已校验事实独立规划自己的成交主张及证据

#### Scenario: 以实物操作展示功能

- **WHEN** 已核实的实物操作能清楚表现本图所需功能
- **THEN** 系统 SHALL 接受与该画面事实一致的操作作为可见证明

#### Scenario: 主作用与辅助功能共同出现在来源中

- **WHEN** 来源同时包含主要用途、辅助功能和事实参数
- **THEN** 系统 SHALL 按各图问题、证据及可读性分配信息，保留来源与实际口径

#### Scenario: 无字商品首图可以表达功能

- **WHEN** 无字首图能用有据状态呈现购买理由且图型允许
- **THEN** 系统 SHALL 保持认款清楚、遵守图型字规，并执行相应画面任务

#### Scenario: 二十张的图文分工与交付

- **WHEN** 用户选择 20 张且已有足够独立信息
- **THEN** 系统 SHALL 规划并交付 20 个图位，分格按一个文件交付

#### Scenario: 功能数量与图片张数不同

- **WHEN** 已确认的功能数量与可用图位不同
- **THEN** 系统 SHALL 按各图新增信息和画幅选择功能、外观、动作或其他任务

#### Scenario: 从零并行规划三套

- **WHEN** 三个方案使用同一批资料且没有已有有效分析
- **THEN** 系统 SHALL 共享可复用的分析结果，各套独立策划并按既有并发及入队规则执行

### Requirement: Creation Mode grounds product fidelity in the primary reference

Newly planned Creation Mode prompts outside contract 39 AI marketing carousel items SHALL express product appearance through one `PRODUCT FIDELITY` instruction grounded in the reference applicable to the image task. Ordinary single-product carousel items SHALL follow the selected primary product reference. Independent SKU items SHALL follow their own exact source references. Variant comparison and grouped size or specification items SHALL preserve each assigned variant from its matching source rather than copying the default product over all groups. The system MUST NOT request, normalize, inject, or display analysis-derived `APPEARANCE LOCK` text as an independent instruction. Legacy analysis payloads containing `appearance_locks` SHALL be accepted without allowing that field to affect new plans. Supporting references MAY contribute facts assigned to their roles, but MUST NOT replace the applicable product reference as the visual authority. Appearance facts assigned to ordinary detail tasks SHALL be scoped using the explicit primary-reference role, not analysis-derived appearance locks.

第 39 版新 AI 营销轮播 SHALL 通过所选的首位主体附件锁定商品身份与原表面内容。系统 SHALL 使用简洁的附件引用指令，MUST NOT 将分析、商品名、参考图备注或模型生成的外观描述追加为主体重绘说明。允许的画布文案、规格及需要的动作或部件证据按本图要求处理。

识别成功并应用当前参考图建议时，系统 SHALL 用有效的识别商品主体名称直接覆盖当前商品名称，包括手动名称和上一轮自动名称；直接名称缺失时 MAY 使用有效的 SKU 主体名称。类目标签、类目路径、文件名、“商品”等泛称及 F2J14 这类独立货号、型号或纯数字编码 SHALL NOT 单独用于自动填写。含有具体商品描述的名称 MAY 保留其型号信息。没有有效新名称时 SHALL 保留当前名称。修改参考图 SHALL 保留当前名称直到新的有效识别结果替换，旧自动名称 SHALL NOT 作为下一次识别的用户事实。修改商品名称或描述 SHALL 使规划草稿失效，但 SHALL NOT 单独取消当前参考图识别、剔除已应用的参考图分析或阻止当前文件批次的新识别结果覆盖名称。系统 SHALL 继续按当前输入校验用户来源事实；文件、平台或请求版本已变化的过期响应 SHALL NOT 修改名称或发布成功反馈。显式清空参考图仍 SHALL 沿用原有重置流程。

#### Scenario: Analysis returns an incorrect appearance lock

- **WHEN** a legacy or upstream analysis payload includes an `appearance_locks` entry that conflicts with the applicable product reference
- **THEN** normalization and newly planned prompts ignore that entry
- **AND** the generated prompt keeps fidelity grounded in the task's product reference using its applicable contract

#### Scenario: AI marketing planning uses primary-reference fidelity

- **WHEN** Creation Mode builds an AI marketing plan with a primary product reference
- **THEN** the planner context does not include an analysis-derived subject-lock contract and identifies the default fidelity contract as applying to ordinary single-product images
- **AND** each unlocked final item prompt binds identity by reference, without product appearance restatement or an analysis-derived `APPEARANCE LOCK`

#### Scenario: SKU and generation reference labels omit analysis locks

- **WHEN** a new SKU item or carousel item is planned from product analysis containing legacy appearance locks
- **THEN** its prompt context and generation reference labels contain no analysis-derived subject lock
- **AND** the SKU's own selected references and product-fidelity instruction remain in effect

#### Scenario: Evidence-chain preview omits the separate lock row

- **WHEN** the user opens an AI-planned item's evidence chain
- **THEN** the preview shows its task, facts, recommendations, and sources without a separate subject-lock value

#### Scenario: Primary-reference appearance facts remain scoped

- **WHEN** primary and supporting references contain different appearance facts
- **THEN** ordinary detail-task appearance facts are selected by the explicit primary-reference role index
- **AND** removing `appearance_locks` does not promote supporting-reference appearance facts to primary-reference facts

#### Scenario: Visually inferred product name remains a suggestion

- **WHEN** reference analysis offers only a category label as a name suggestion without a valid identified product or SKU subject name
- **THEN** applying reference roles and category recommendations leaves the product-name field unchanged
- **AND** the inferred category label remains available as a suggestion for the user to review

#### Scenario: 新识别直接覆盖已有名称

- **WHEN** 当前参考图识别返回有效名称，当前字段已有手动名称或上一轮自动名称
- **THEN** 成功应用识别结果直接覆盖名称，并显示已自动填写的成功反馈
- **AND** 识别期间修改名称或描述不会仅因此丢弃当前文件批次的识别结果

#### Scenario: 自动补全空商品名称

- **WHEN** 当前名称为空或只含空白，识别返回有效的商品主体名称或 SKU 主体名称
- **THEN** 名称输入框自动填入该名称，成功反馈显示已自动填写并提醒核对

#### Scenario: 缺少有效名称或识别已过期

- **WHEN** 识别只有类目、文件名或泛称，或者文件、平台或请求版本在异步识别期间发生变化
- **THEN** 无效名称不覆盖或清空已有名称，过期响应不修改名称或发布成功反馈

#### Scenario: 识别名称只有货号或型号

- **WHEN** 识别直接名称或 SKU 名称为 F2J14、SKU-001、纯数字或带货号／型号前缀的独立编码
- **THEN** 系统不把该编码自动填写为商品名称，也不提示该编码已自动填写
- **AND** 若其它 SKU 提供有效的商品描述名称，则使用该有效名称；仅有编码时字段保持原值
- **AND** 无有效识别名称时用户已有输入保持原文，带具体商品描述的有效新名称仍覆盖当前名称

#### Scenario: 修改参考图不清空商品名称

- **WHEN** 参考图变更使旧分析失效，但新的识别尚未成功
- **THEN** 商品名称保持现值，旧自动名称不作为新识别的用户事实
- **AND** 新的有效名称成功返回后覆盖现值；识别失败或没有有效名称时继续保留现值

#### Scenario: 编辑商品文字保留参考图分析

- **WHEN** 用户在同一参考图批次下修改商品名称或描述
- **THEN** 规划草稿失效，参考图分析仍保留并进入下次规划载荷
- **AND** 当前用户文字不再支持的用户来源事实仍被原有来源校验过滤

### Requirement: 套图以首个实际附件锁定主体身份

普通 Creation 轮播项与 SKU 项 SHALL 在参考图选择完成后，把该当前项选定的主体锚点置于实际附加到生成请求的第一张图片。该首个实际附件 SHALL 是当前项唯一的主体身份权威，而不是原始上传列表第一张图片的固定同义词。系统 SHALL 在参考图标签、规划提示词和共享运行时生成提示词中要求生成结果保持该锚点所示同一物理商品及变体的轮廓、比例、几何、配色、材质、Logo、标识、五金和可见结构；相机、场景、布局、灯光、背景以及已允许的主体外文案可以变化。

第 39 版新 AI 营销轮播 SHALL 使用所选主体实际首位附件认定身份。只用附件引用指代主体，不生成主体外观重述。各格可同时使用确有必要的局部、状态或独立款式证据。按款式分组时，每款的专属来源仅定义其对应分格。

每一张后续实际附件 SHALL 仅提供其被分配参考角色的事实或视觉证据，并 SHALL NOT 重定义、替换或切换首张主体锚点的商品、变体、外形、配色、Logo、五金或可见结构。辅助参考图与主体锚点冲突时，首张主体锚点 SHALL 优先。该主体身份锁 SHALL 与既有主体表面内容和原语言保护同时生效，且 SHALL 不把辅助图中的主体外来源卡片、角标、水印或促销文字提升为主体身份内容。

系统 SHALL 逐件约束画内对应商品在实际可见面上的零件、标记及其原有位置。直接生成的自动首图 SHALL 优先采用主参考图所支持的完整商品视角，以及该视角能清楚呈现的操作。若直接生成的场景图涉及主体图未覆盖的可见结构，系统 SHALL 根据该操作已绑定的外观事实选择必要局部来源。开合变化 SHALL 以实际附件中同款、同部位的可见依据为准，其余部件保持主体锚点所示状态。

首次生成、套图补图、重生成、修复和执行历史冻结提示词 SHALL 使用同一主体锚点与辅助图边界；第 39 版及其发布前已经冻结的有效 AI 营销计划 SHALL 按保存时的契约执行。其余普通历史提示词缺少身份锁时，运行时 SHALL 沿用适用的兼容补齐规则。该规则 SHALL NOT 要求或新增上游 `input_fidelity` 参数。

#### Scenario: 主体锚点先于辅助参考图附加

- **WHEN** 当前轮播项选择了一张商品主体图和一张材质图，且商品主体图在原始上传列表中不是第一张
- **THEN** 生成请求的第 1 张实际附件为选定商品主体图
- **AND** 该图的标签声明其为当前项唯一主体身份权威
- **AND** 后续材质图的标签只允许它贡献材质细节

#### Scenario: 辅助图与主体图存在冲突

- **WHEN** 当前项的包装、材质、场景或另一商品主体类辅助参考图与首张主体锚点在外形、配色、Logo、五金或可见结构上不一致
- **THEN** 生成提示词要求结果以首张主体锚点为准
- **AND** 辅助参考图只能贡献其分配角色的约束或事实，不能把生成主体切换为辅助图所示商品或变体

#### Scenario: 补图和历史冻结提示词保持主体锁

- **WHEN** 用户对一项普通轮播图或 SKU 图执行套图补图、重生成或历史记录修复
- **AND** 该项使用与首次生成相同的上传参考图、角色元数据和当前项定义
- **THEN** 请求使用相同的主体锚点、实际附件顺序和辅助图角色边界
- **AND** 历史 AI 营销项按保存时的契约读取，其余普通历史提示词沿用各自的身份锁兼容规则

#### Scenario: 一双商品的两个可见面各自保留原有部件

- **WHEN** 主体图展示一双带控制模块的商品且场景图中两件的安装面均入镜
- **THEN** 运行时按各自的参考实体保留两件的模块及标记
- **AND** 同款局部参考仅为其展示的活动部件提供状态依据

#### Scenario: 直接生成的首图与场景图分配部件证据

- **WHEN** 场景操作绑定了主体图未覆盖的外观事实，且另有对应局部图
- **THEN** 自动首图采用主参考所支持的完整商品构图和可见部件状态
- **AND** 承担该操作的场景图在预览时冻结主参考及必要的局部图

#### Scenario: 信息图重构继续使用唯一来源图

- **WHEN** 当前项为 `infographic-rebuild`
- **THEN** 系统继续只附加该项精确匹配的来源信息图并执行 canonical source-only 重构提示词
- **AND** 系统不会附加普通套图的主体身份锁、主体锚点标签或辅助参考图角色装饰

### Requirement: 批量配置展示三因子预计图片总数

系统 SHALL 用当前套图数量、方案数量和每方案生成套数的乘积展示预计营销图片总数，同时显示计算因子和方案数量 × 每方案生成套数得到的队列套数。修改任一数量 SHALL 立即更新预计值。预计值 SHALL 标明属于营销图片，SKU 图和信息图重构仍按现有独立任务规则追加，实际生成继续遵循冻结计划与校验结果。

#### Scenario: 二十张十个方案各两套

- **WHEN** 每套 20 张、10 个方案、每方案 2 套
- **THEN** 配置显示预计生成 400 张营销图片，计算因子为 20 × 10 × 2
- **AND** 配置显示预计加入 20 套队列任务

#### Scenario: 修改任一数量

- **WHEN** 用户在启动前修改三项中的任一项
- **THEN** 预计图片总数与队列套数按最新有效输入立即刷新
- **AND** 方案内各套保持独立策划，套图队列保持既有并发规则

### Requirement: 套图差异化覆盖实际提示词与镜头节奏

系统 SHALL 审核同套实际提示词中重复的商品状态、操作与信息。对近似画面 SHALL 依据本图新增的购买信息判断是否保留，适用时走既有局修及警告。构图、景别、光线和用色 SHALL 按逐图用途选择。用户选定图型、锁定提示词、平台硬要求和历史冻结计划 SHALL 保持有效。

#### Scenario: 场景分工不同但实际提示词只改修饰词

- **WHEN** 两张图用近似构图呈现同一实际证据，只修改修饰词或画布文案
- **THEN** 审核 SHALL 标记重复任务，可在既有预算内补充不同买家信息

#### Scenario: 场景各有用途但整套景别集中

- **WHEN** 多图使用相同用光、景别或同一操作的不同有据状态
- **THEN** SHALL 由各图实际呈现的状态和新增信息决定是否重复，镜头数量不作通过阈值

#### Scenario: 不同图型重复悬浮商品功能效果

- **WHEN** 不同图型用近似姿态及效果表现同一证据
- **THEN** 系统 SHALL 按实际画面与新增信息审核重复

#### Scenario: 通用风格不覆盖逐图镜头

- **WHEN** 图位已明确取景、构图和实物承托
- **THEN** 系统 SHALL 最终提示词执行该图设计并遵守平台与锁定内容

#### Scenario: 否定道具与保真描述不冒充操作

- **WHEN** 提示词包含主体保真或对道具的限制
- **THEN** 系统 SHALL 以画面实际呈现的操作及其证据判断任务

### Requirement: 近似画面备选不超过两张

系统 SHALL 在非 AI 营销套图的新规划和相应局部修复中，对近似静态商品姿态与尺寸规格版式遵守两张备选上限，不得随请求张数增加重复预算。同一商品姿态或近似尺寸版式 SHALL 按实际画面任务审核，MUST NOT 因更换图型名称、标题或同义文案认定为独立任务。场景图 SHALL 围绕产品真实用途分配不同生活任务，同一核心操作场景 MUST 只出现一次；换机位、景别、背景、人物、标题、卖点或操作组名称 MUST NOT 被视为新场景。不同实际操作 SHALL 可以共享商品事实、环境和摄影版式，不受静物的两张备选配额限制。第 39 版 AI 营销按各图实际证据和新增信息审核，不使用本条的两张备选阈值。高置信重复项 SHALL 附带本地提醒，用户可直接验收成图。系统 SHALL 优先保留用户锁定及平台必需项，不静默改写其提示词。

#### Scenario: 尺寸和规格图重复占用套图

- **WHEN** 非 AI 营销的四张任务分别叫尺寸对照、选码、尺寸规格和长宽标注，却展示相同商品关系和近似版式
- **THEN** 以两张为提醒阈值，标记其余近似版式，保留全部有效位置
- **AND** 相似本身不会占用修复请求或改变可生成数量

#### Scenario: 同义场景描述不能绕过去重

- **WHEN** 两项分别描述握电动车车把特写和握摩托车车把全景，或为相同操作自填不同操作组
- **THEN** 系统识别同一核心操作场景，标出重复项，原图位继续生成
- **AND** 修改标题、背景或镜头不能解除重复问题

#### Scenario: 共用事实但展示不同部件

- **WHEN** 多张微距图共用商品事实与景别，但分别展示掌心纹理、腕口接缝、指尖开口和按钮外形
- **THEN** 不只因事实、图型和景别相同将其标为高置信重复任务

#### Scenario: 同一操作组支持多种场景镜头

- **WHEN** 四张骑行场景共用握车把动作，分别采用俯拍近景、侧面全景、正面中景和过肩近景
- **THEN** 本地分配只使用一次握车把操作，AI 营销审核将其余没有新增信息的画面标为高置信重复
- **AND** 在规划指令中优先要求不同实际用途，相似仅记录提醒
- **AND** 发现相似的有效项继续生成，补图沿用冻结状态

#### Scenario: 不同生活任务可以共享商品事实和环境

- **WHEN** 适用的手套产品在公园分别用于骑行、牵绳遛狗、相机操作和整理露营装备
- **THEN** 不因共用外观或已确认功能事实、同一公园或相同景别而判重
- **AND** 合理的新场景保持一次规划，不添加额外模型审核请求

#### Scenario: 依据来源创作不同使用画面

- **WHEN** 新规划使用源图和已确认商品事实构想新的生活场景
- **THEN** 场景、环境、人物互动、动作、道具和镜头可按商品用途合理推演，不必已在源图或 usage_scenarios 中出现
- **AND** 已有场景候选仅作为灵感，不构成白名单；不要求每张场景新增商品事实
- **AND** 每项新生活任务直接服务产品用途，人体操作、握持佩戴、尺度、支撑承重、环境与使用条件符合现实
- **AND** 创意情境不写入 confirmed_facts，不转化为虚构功能、结构、参数、认证、包装内容或经过验证的兼容性声明
- **AND** 不把未经确认的防水、耐热、负重或安全防护能力作为场景成立的前提；合理用途不足时改用有依据的其他任务，不重复或离题凑数

#### Scenario: 历史冻结计划与新草稿

- **WHEN** 规划契约升级后继续使用历史产物或请求新规划
- **THEN** 新草稿使用对应版本的证据与现实性规则，历史冻结计划及锁定提示词保持原样
- **AND** 版本 10 及更早冻结计划继续沿用其原指纹契约提交生成，不触发重新规划

### Requirement: 场景唯一性同时覆盖两种营销生成路径

非 AI 营销套图 SHALL 保持同一核心操作场景只出现一次。第 39 版 AI 营销 SHALL 按真实用途和独立购买信息分配图位。同一操作可用不同的有据步骤、状态、接触点或关系呈现，重复展示的画面须按新增信息审核。AI 营销 SHALL 根据视觉形式和图型角色识别实际使用场景；场景摄影 MUST NOT 因 visual_form 标为 product-photograph 而绕过去重或缺失现实性提示词。同一识别 SHALL 用于重复任务审核与物理可行性检查；不同用途可以共用事实和构图。纯产品静物、微距、信息图、功能渲染及严格白底任务 SHALL 保留原有边界。新草稿 SHALL 更新契约，历史冻结提示词和用户锁定项 SHALL 保持原样。

#### Scenario: 非 AI 营销分配重复操作

- **WHEN** 关闭 AI 营销并提供同一操作的多个背景和镜头候选
- **THEN** 仅分配一次该操作，其他场景选择不同真实用途或保留明确缺口
- **AND** 预览、实际生图和补图使用同一已分配提示词

#### Scenario: AI 营销将场景标成产品摄影

- **WHEN** AI 营销为场景或真人演示图返回 product-photograph，描述已使用的同一核心操作
- **THEN** 与 use-scene 一样识别为重复，以提醒交付有效图位
- **AND** 有效场景摄影包含产品主体、物理可行互动及不虚构能力的场景约束

#### Scenario: 非 AI 营销没有参考分析

- **WHEN** 关闭 AI 营销，仅提供商品名称和描述，尚无商品洞察或参考分析
- **THEN** 实际场景提示词仍要求新增环境、道具及互动服务商品真实用途，符合物理条件和已确认能力
- **AND** 严格白底和平台硬约束保持优先，不改写用户锁定提示词

#### Scenario: 不同场景摄影共用事实和构图

- **WHEN** 多张场景摄影使用不同真实操作但共用商品事实、地点或构图
- **THEN** 按实际用途及新增信息判断相似性

#### Scenario: 冻结计划兼容

- **WHEN** 新版本提交此前版本的已确认计划
- **THEN** 使用原契约校验，不改写已确认提示词，也不额外重新规划

### Requirement: 商业 CG 采用无字且有依据的效果渲染

系统 SHALL 将新规划的 atmosphere / ownership-atmosphere 商业 CG 默认设为无新增画布文字的纯渲染，SHALL NOT 添加标题、卖点字、图标、参数卡、水印或标注，商品已有实物标记保持参考。该指定图型适用时，commercial-cg 的 text_density SHALL 为 none。第 39 版 AI 营销的自由图位 MAY 按版式和字规使用摄影、商业渲染或说明图，使用商业渲染手法本身不构成禁字图型。

普通规则规划沿用原有效果分配。第 39 版 AI 营销在本图任务需要表达功能时，SHALL 使用已确认功能事实和合适的可见证据。功能示意 SHALL 保持实物结构、表面与配色，SHALL NOT 虚构内部线路、具体作用区域、数值或实测结论。没有已确认功能时 SHALL 继续表现材质与体积，不因商品名称补造性能。

#### Scenario: 加热手套的无字暖感 CG

- **WHEN** 用户明确选择无字商业 CG，且本图分配已确认的加热效果
- **THEN** CG 的事实链包含加热依据，画面指令包含可见的立体暖感效果和禁止新增文字的约束
- **AND** 不是普通棚拍配卖点文字或仅更换暖色背景

#### Scenario: 外观商品不虚构功能

- **WHEN** 商品仅有外观事实或没有商品分析
- **THEN** CG 保持无字材质与体积表现，所有功能效果仅限已提供依据

#### Scenario: AI CG 的文案和功能依据校验

- **WHEN** AI 为明确无字的 commercial-cg 图型提交计划
- **THEN** 非 none 的文字密度被拒绝并提供可修复原因，有功能效果时检查已确认功能事实
- **AND** 原功能图继续独立存在，手动提示词、历史冻结内容和平台硬约束保持有效

### Requirement: 商业 CG 渲染替换冲动下单氛围图

系统 SHALL 在新规划中将原 atmosphere / ownership-atmosphere 图型显示为“商业 CG 渲染图”，保留既有角色、图型与槽位标识。该图 SHALL 以无新增文字的商业渲染呈现商品体积、真实材质区分、主光与轮廓光、接触阴影及空间反射；该图分配可见功能时 SHALL 通过有依据的空间或实物效果表达买家收益。系统 SHALL 沿用参考支持的商品结构、配色和视角，不以塑料质感或平面装饰光效代替渲染。该图 SHALL NOT 强制真人或生活操作场景，不消耗独立操作场景，不纳入真人角色配额。既有手动提示词、平台硬约束和历史冻结内容 SHALL 保持有效。

#### Scenario: 同时选择商业 CG 与功能图

- **WHEN** 用户选择 atmosphere 和 effect-comparison
- **THEN** 两个角色分别保留，前者用无字商业 CG 表达材质、体积与有依据的功能感受，后者解释有依据的功能作用
- **AND** 商业 CG 不因为缺少独立使用场景或不适合真人出镜而被跳过或替换

#### Scenario: AI 自主安排商业 CG

- **WHEN** AI 营销根据商品事实和整套任务策划图片
- **THEN** 系统允许自主选择对应图型，执行该图型字规及事实校验。自由图位亦可用商业渲染摄影表现已分配内容，文案由所用图型和任务决定
- **AND** 纯外观 CG 不需要功能事实，也不自动视为核心功能覆盖；其他图型的文案仍自主安排

新自动规划 SHALL 按商品用途选择商业棚景或真实环境，独立重构来源支持的姿态、相机、商品组合和留白；参考图提供身份或材质依据，不提供必须照抄的完整画布。系统 MUST NOT 将复用源图布局并叠热流、描边或滤镜作为目标。商品身份、表面部件归属、完整可售单位和有来源的状态 SHALL 保持不变，不得为变化虚构未知表面或内部。用户显式提示词、背景选择及平台硬约束继续优先，历史内容不自动重写。

#### Scenario: 平铺手套参考用于商业 CG

- **WHEN** 新规划用并排平铺的一对商品作为主体
- **THEN** 指令要求与商品用途匹配的背景和来源支持的独立组合、姿态或相机构图
- **AND** 分配的功能效果须有依据，不直接覆盖原参考画布
- **AND** 保留实际可售件数和部件归属

### Requirement: 功能渲染加强空间作用表现

系统 SHALL 保留 effect-comparison / comparison-proof 与“功能效果渲染图”，围绕一个完整商品呈现有依据的主要功能与买家收益。功能效果 SHALL 通过符合商品的流动、前后遮挡、纵深及合理局部光照表现空间关系，SHALL NOT 仅依靠平面箭头、装饰描边或暖色背景。系统 SHALL 保持参考支持的主体结构、材质、颜色、视角和可见数字，不补造内部元件、作用范围或参数。

明确选择功能效果图型时 SHALL 遵守其单主体构图和有据效果要求。第 39 版新 AI 营销的其它说明图 MAY 按逐图任务选择布局、背景及光照，也可分格展示有据功能。白底功能辅助图 MAY 有基于事实的概念效果，MUST NOT 被标为严格商品主图或已满足 Amazon 主图政策。

#### Scenario: 功能与材质任务独立

- **WHEN** 同套图包含商业 CG 与功能效果渲染
- **THEN** 功能图继续以有据的作用、流动或结果为主要证据，CG 图以无字商业视觉表达材质、体积与有依据的功能感受
- **AND** 两者不能只替换背景、标题或重复同一购买信息

#### Scenario: 功能效果图与严格商品图共存

- **WHEN** 同套图规划严格白底商品展示和采用对应商品背景的加热效果辅助图
- **THEN** 前者仅展示实际商品，无新增文案、概念热流和额外道具
- **AND** 后者用独立功能画面表达有据暖感，不复用商品图姿态只叠效果
- **AND** 不将带效果辅助图声明为平台合规主图

#### Scenario: 白底商品主图与分镜功能辅助图共存

- **WHEN** 套图分镜给自由编辑的功能辅助图指定了环境和用光
- **THEN** 辅助图的实际渲染提示词执行本图环境和用光，完整展示有依据的功能表现，不复用商品图姿态只叠效果
- **AND** 严格白底主图仅展示实际商品，无新增文案、概念热流和额外道具

### Requirement: 开放操作组与首图场景互斥

第 39 版新 AI 营销 SHALL 按实际操作、可见证据和买家新增信息核对使用图。同组操作 MAY 在不同图位展示各自有据且可辨的步骤、状态或商品关系。非 AI 套图首图 SHALL 继续只使用未被场景图占用的操作，没有剩余用途时使用商品主视觉。历史冻结计划与用户锁定提示词 SHALL 保持原有提交行为。

#### Scenario: 同一操作概览及分步可见证据

- **WHEN** 首图只简要呈现真实用法，而后续图提供此前看不到的接触点、步骤或实际状态
- **THEN** 新 AI 营销计划 SHALL 按各自新增信息判断，避免仅以同一个操作名称判重

#### Scenario: 普通首图与场景图共享候选

- **WHEN** 非 AI 套图已为场景图分配操作
- **THEN** 首图 SHALL 从剩余操作选用情境，无剩余操作时使用商品主视觉

#### Scenario: 历史冻结方案

- **WHEN** 提交旧有效冻结营销计划
- **THEN** SHALL 保持原指纹校验并复用原提示词和附件

#### Scenario: 内置识别之外的同义操作

- **WHEN** 两张图用不同措辞呈现相同操作和相同证据
- **THEN** 系统 SHALL 按画面新增信息标出重复，保留同组操作中有独立证据的新步骤

### Requirement: Suite item prompts stay short and positively phrased

For locally planned carousel and SKU items, Creation Mode SHALL compose each prompt as a concise sequence of positive rendering instructions. Each prompt SHALL state what the image must contain rather than listing prohibited outcomes, and SHALL NOT contain Do not, Avoid, Never, never, 不要, or other prohibition phrasing.

Necessary constraints SHALL be preserved as positive requirements. In particular, the prompt SHALL still express that existing product and packaging surface content stays as shown, that exact size and weight values appear only in the dimension and specification roles, that visible facts come only from supplied product input and reference evidence, and that included-item images show the unpacked inventory on an open surface.

Prompt composition SHALL NOT impose a character-length ceiling or truncate assembled sections to satisfy a total prompt length. Every role SHALL contribute one merged role directive instead of separate brief, shopper-question, buyer-decision, role-intent, role-focus, and rendering-constraint blocks.

Ordinary carousel item prompts SHALL be organized as separate lines for the task, the assigned references, product fidelity, canvas text, and style. The task line SHALL carry the role directive without a `Role job` label. Universal carousel prompts SHALL omit internal composition and scene-policy labels and buyer-goal labels; preserved legacy platform-native slots SHALL keep their saved composition and scene policy. Product identity and surface-content preservation SHALL be expressed once as a single `PRODUCT FIDELITY` instruction naming the primary product anchor when one exists, and runtime generation SHALL treat that instruction as satisfying both subject locks. Each assigned reference and its note SHALL appear once per prompt.

Contract 39 AI marketing carousel items SHALL use concise task, layout and reference directives. Identity SHALL be expressed by reference to the first attachment, preserving its surface content. The system MUST NOT require the local template's product name or appearance paragraph, and MUST NOT add an extra fidelity paragraph when submitting the valid frozen prompt.

#### Scenario: Planner builds a standard eight-image set

- **WHEN** the user plans an locally planned eight-image Creation set with product information, selling points, and dimension specifications
- **THEN** every planned carousel item prompt retains its complete assembled sections regardless of total character count
- **AND** no planned item prompt contains Do not, Avoid, Never, never, or 不要
- **AND** each planned item prompt still names its role job, the product, and the facts assigned to that role

#### Scenario: Planner keeps necessary constraints in positive form

- **WHEN** a locally planned set reserves exact dimension values for the size or specification role and supplies a physical product subject
- **THEN** the non-dimension item prompts state that size and weight values belong to the dimension and specification images
- **AND** the item prompts state that existing product and packaging surface text, artwork, and marks stay exactly as shown in their original language
- **AND** the item prompts state that visible facts come only from supplied product input and reference evidence

#### Scenario: Carousel prompt is organized without duplicate blocks

- **WHEN** the local planner builds a universal set with a primary product reference and an assigned package reference
- **THEN** each carousel prompt contains one `PRODUCT FIDELITY` instruction naming the primary reference and no separate subject content or identity lock
- **AND** it contains no `Role job`, `Buyer goal`, or `Composition:` label
- **AND** the package reference filename appears once in the item that carries it

#### Scenario: Runtime keeps the merged fidelity instruction

- **WHEN** Local generation executes a carousel item whose prompt contains `PRODUCT FIDELITY`
- **THEN** the runtime prompt adds no separate subject content or identity lock

#### Scenario: SKU prompt is compressed

- **WHEN** the plan appends SKU items for distinct sellable subjects
- **THEN** each SKU item prompt retains all assembled sections regardless of total character count
- **AND** it contains no prohibition phrasing
- **AND** it still requires the supplied SKU subject, its preserved shape, colors, markings, and identifiers, a new ecommerce background, the applicable subject count, and one shared series template

### Requirement: 套图提示词使用分层事实预算

新套图计划 SHALL 按图片任务向每张提示词提供主参考图保真约束、本图任务和已分配事实。每张图 SHALL 保留本图所需的保真约束、事实、数值条件、平台边界和用户手写提示词，MUST NOT 额外注入分析外观锁；不得因字符长度而拒绝或截断已通过来源校验的 AI 营销提示词。模板首图、普通图及 SKU SHALL 完整保留已选提示词段落，去除空段和重复段落；MUST NOT 使用整条提示词字符压缩目标省略段落或产生长度超标警告。其它整套分析 MUST NOT 因为已被识别就重复注入每张图或附图标签。第 39 版 AI 营销只通过首位主体附件引用表达主体保真，商品资料与参考备注按任务分配；保留已验证事实及允许的画布文案，不添加用来重画主体的外观文本。

#### Scenario: 长分析不淹没参考图保真约束

- **WHEN** 商品分析返回多个事实、场景、卖点和营销建议
- **THEN** 首图和普通图只携带与本图任务匹配的有限事实
- **AND** 普通模板和 SKU 提示词保留适用的 `PRODUCT FIDELITY`。第 39 版 AI 营销提示词引用实际首位主体附件，保留实物身份与表面内容
- **AND** 已选的保真约束、逐图事实、数值条件和辅助段落完整保留，仅合并重复段落

#### Scenario: 必需内容较长

- **WHEN** 保真约束或完整规格使 AI 营销提示词较长
- **THEN** 系统保留其完整内容，并继续执行来源、主体和图型校验
- **AND** 系统不得仅因字符长度拒绝该计划或截断未知语义

#### Scenario: 模板提示词超过旧字符目标

- **WHEN** 模板首图超过 1200 字符，或普通图及 SKU 超过 1000 字符
- **THEN** 系统保留已选的完整段落，包括购买理由和 SKU 系列一致性要求
- **AND** 新计划不产生 `creation-prompt-budget` 警告

#### Scenario: SKU外观不得串到另一款式

- **WHEN** 主主体是黑色手套，另一个有来源的SKU是红色手套
- **THEN** 每个SKU的保真约束只绑定自身参考图，不注入分析外观锁
- **AND** 红色SKU使用自身来源的外观说明，不复制黑色款的控制器或表面标识

#### Scenario: 已冻结记录保持兼容

- **WHEN** 新计划经过预览、冻结、保存和补图
- **THEN** 实际提示词和参考图保真约束保持一致
- **AND** 缺少新版本标记的旧冻结计划仍可读取，读取时不重写历史提示词

### Requirement: 套图生图提示词避免冗余上下文

普通 Creation 轮播图与 SKU 项的模型提示词 SHALL 使用简洁、可执行的控制文字。系统生成的角色、通用电商、类别、视觉风格和比例描述 SHALL 使用简洁英文或省略无动作含义的默认显示标签；Creation Mode 比例提示 SHALL 只说明所选比例值，不包含用途标签或冗长构图解释。用户提供的商品事实与参考图备注在来源记录 SHALL 保持原文。第 39 版 AI 营销 SHALL 仅向生图请求提供本图分配的事实、画布原文及必要证据，主体通过附件引用绑定，不将来源备注作为外观描摹。

规划提示词与运行时组装 SHALL 不重复表达商品身份锁、商品表面内容保护或新增画布文案语言边界。历史计划 SHALL 执行各自已生效的提交与运行时兼容规则。第 39 版 AI 营销及此前有效冻结的 AI 营销计划 SHALL 复用保存时的提示词和附件契约。参考图标签 SHALL 标识所附图片与角色，并保留分配给该角色的必要说明；主体身份说明 SHALL 不以多段近义文字重复出现，支撑参考图 SHALL 只贡献其分配角色的证据。

精简 SHALL 通过删除重复或仅复述界面设置的文字完成，不得设置提示词字符数上限，也不得按总长度截断提示词。精简 SHALL 保留商品事实、画面角色、保留的历史硬约束、参考图归属、主体身份与表面内容保护及目标语言边界。infographic-rebuild SHALL 继续使用其独立来源事实与翻译规则。

新增文案的目标语言规则 SHALL 只作用于新创作的画布文案。商品或包装本体上已有的图案、标记、表面文字和字符 SHALL 保持原样；角色、构图、场景和保留的历史约束 SHALL 不因措辞精简而改变其画面含义。

#### Scenario: 英语通用首图只传递比例值

- **WHEN** Creation Mode 以英语目标语言、1:1 比例和 1K 分辨率生成通用首图
- **THEN** 比例提示只包含 Aspect ratio: 1:1. 等简短比例值说明
- **AND** 提示词不包含比例用途、中文 UI 名称或重复的构图解释
- **AND** 规划和运行时不会重复添加主体身份、表面内容保护或目标语言边界

#### Scenario: 商品事实含有中文

- **WHEN** 用户输入的商品名称、描述、卖点或参考图备注包含中文
- **THEN** 系统在原始资料中保留用户提供的原文。画布文案使用该项选定语言；第 39 版 AI 营销只携带与本图有关的已确认内容
- **AND** 系统生成的角色、通用电商、类别、视觉风格和比例控制文字使用简洁英文或省略默认标签

#### Scenario: 商品主体约束只表达一次

- **WHEN** 生成普通轮播图或 SKU 项
- **THEN** 最终提示词清楚保留商品身份、商品表面内容和目标语言边界
- **AND** 规划提示词与运行时拼接不重复附加近义保护段落
- **AND** 每张参考图标签仍能确定该图的角色和必要来源证据，且不重复主提示词已有的主体身份规则
- **AND** 辅助参考图不能覆盖主体锚点身份

#### Scenario: 历史提示词补齐缺失约束

- **WHEN** 运行时执行沿用历史兼容规则且缺少主体内容或目标语言保护的普通模板或 SKU 提示词
- **THEN** 运行时仍补齐缺失的必要约束
- **AND** 已含相同语义的提示词不会再收到重复保护段落

#### Scenario: 信息图重构保持独立

- **WHEN** 生成 infographic-rebuild 项
- **THEN** 系统继续使用该模式的来源事实和翻译提示词
- **AND** 普通轮播图与 SKU 的提示词压缩规则不会移除其必要的来源保真或翻译约束

## REMOVED Requirements

### Requirement: 每套营销图独立随机视觉 Agent

**Reason**: 新套图以买家问题及实物证据分配构图和风格。

**Migration**: 新草稿使用独立的购买任务、逐图构图及冻结快照。历史保存的视觉人设元数据与提示词按保存版本读取。

### Requirement: AI 营销套图分配三张带字功能渲染

**Reason**: 功能图与配文应服务当前商品和购买问题。固定配额会占用外观、适配、尺寸或操作的信息位置。

**Migration**: 新草稿可按证据选择必要功能图、信息页及文案数量。已有冻结计划使用保存的功能分工、附件和画面文案。

### Requirement: 自由编排套图的购买理由与视觉开场可辨

**Reason**: 成交主张与关键画面的通用约束由“新 AI 营销套图围绕购买问题编排”和“批量 AI 营销方案按完整成交主张区分”承接。

**Migration**: 新草稿将逐图构图、背景、光线和实际证据写入提示词，首图配文按图位和证据决定。冻结计划沿用原有指令。
