# workbench-usability-foundation Specification

## Purpose
定义 GPT-Image2-Studio 工作台的基础可访问性与维护护栏，包括交互控件的隐藏语义、全局错误公告、浮层焦点管理和浏览器共享模块同步。
## Requirements
### Requirement: Hidden UI states preserve correct interactive semantics
The system SHALL NOT place focusable or operable controls inside a subtree marked `aria-hidden="true"`. When a visible control is unavailable, the system SHALL expose its unavailable state with the native `disabled` state and `aria-disabled` where applicable.

#### Scenario: A hidden utility region contains controls
- **WHEN** desktop utility actions or a custom Gallery scroll control are visually unavailable
- **THEN** no operable descendant is hidden from assistive technology by an `aria-hidden="true"` ancestor
- **AND** any rendered unavailable control is disabled and exposes its unavailable state semantically

### Requirement: Asynchronous errors are announced globally
The system SHALL expose the global error banner as an assertive alert while it contains an error message, and SHALL clear and hide the banner when the error is dismissed.

#### Scenario: An asynchronous operation fails
- **WHEN** the application reports an asynchronous error through the global error handler
- **THEN** the error banner is visible with `role="alert"` and `aria-live="assertive"`
- **AND** the banner contains the compact user-facing error message

#### Scenario: The global error is cleared
- **WHEN** the application clears the global error
- **THEN** the error banner contains no stale error message
- **AND** the banner is hidden from the visible interface

### Requirement: Floating workbench surfaces manage focus transitions

工作台 SHALL 在配置抽屉、图片转提示词、任务面板及 Lightbox 打开前记录触发入口，并使关闭控件获得初始焦点。打开的配置抽屉、图片转提示词及任务模态 SHALL 约束正向和反向 Tab 到最上层浮层。关闭后 SHALL 优先还原焦点至可见、可用的原触发入口，否则聚焦对应的可见菜单或全局入口，再回退至当前工作区标题或主区域。

#### Scenario: A user opens a floating workbench surface
- **WHEN** 用户从可聚焦入口打开配置抽屉、图片转提示词、任务面板或 Lightbox
- **THEN** 系统记录触发入口并把焦点移到当前浮层的关闭控件

#### Scenario: Cycle focus in the topmost surface
- **WHEN** 用户在图片转提示词、配置抽屉或任务面板的最后一个控件按 Tab，或在第一个控件按 Shift+Tab
- **THEN** 焦点在该浮层内循环
- **AND** 有嵌套模态时底层浮层与页面均不接收 Tab

#### Scenario: A user closes a floating workbench surface
- **WHEN** 用户关闭浮层，且原入口仍可见可用
- **THEN** 焦点返回原入口

#### Scenario: The original menu entry is no longer visible
- **WHEN** 用户从已自动收起的创作或配置菜单打开并关闭浮层
- **THEN** 焦点回到所属可见菜单或全局入口，其不可用时回到当前工作区标题或主区域

#### Scenario: Prompt Agent applies content to Studio
- **WHEN** 用户将图片转提示词的结果应用到提示词生图
- **THEN** 关闭分析浮层后直接聚焦提示词输入

### Requirement: Browser shared-module synchronization uses one tested target registry
The system SHALL expose one exported registry of browser-served shared-module synchronization targets, and the synchronization check SHALL validate every target in that registry.

#### Scenario: Public library synchronization is checked
- **WHEN** the public-library synchronization check runs
- **THEN** it checks every module declared in the exported synchronization target registry
- **AND** it reports drift when a declared browser copy does not match its source module

### Requirement: Displayed resolution is the produced image's own pixel size

界面上单值展示的「分辨率」SHALL 是成品图文件量出来的真实像素尺寸，而不是请求档位。
该规则 SHALL 覆盖主预览元信息、胶片条标题、瀑布画廊卡片、最近输出列表，以及各模式的元信息条。
请求档位与实际尺寸经常不同——请求 2048×2048 实际出 1254×1254 是常见情况，套图模式下档位还会被平台档案改写，
所以拿请求值当分辨率显示是错的。历史条目没有实测尺寸时 SHALL 退回请求值，SHALL NOT 显示空白。

参数复盘面板不受此约束：它 SHALL 继续同时列出「请求分辨率」与「实际生成分辨率」两项，因为那里的用途正是对照两者。

#### Scenario: Requested and produced sizes differ
- **WHEN** 一张图请求 2048×2048，落盘文件实测为 1254×1254
- **THEN** 主预览、胶片条、画廊卡片与最近输出都显示 1254×1254
- **AND** 参数复盘面板分别显示「请求分辨率：2048x2048」与「实际生成分辨率：1254x1254」

#### Scenario: A legacy entry was never measured
- **WHEN** 历史条目只有请求档位、没有实测尺寸
- **THEN** 显示该请求档位，不显示空白

### Requirement: Traditional interface palettes
The configuration drawer SHALL expose an allowlisted palette set, persist the selected palette locally, and apply it to the shared interface tokens without changing the existing dark/light theme contract. The set SHALL contain eight presets — 黑曜 (`obsidian`), 靛蓝 (`default`), and the six traditional-colour palettes — and the theme section SHALL show them in a four-column grid. 黑曜 SHALL be the default for a profile that has never chosen a palette; the existing `default` identifier SHALL continue to select 靛蓝 with the v0.2.6 dark-blue values. Existing palette identifiers SHALL remain stable. Each option SHALL contain only its palette swatch and concise visible name; Chinese visible names SHALL contain two characters. The theme section SHALL NOT expose custom-colour inputs or floral-accent controls, and legacy custom-colour or floral-accent local-storage values SHALL NOT affect the interface.

#### Scenario: Select and restore a palette
- **WHEN** a user selects a named palette and reloads the workbench
- **THEN** the same palette is applied before the first stylesheet paint and its radio control is marked selected.

#### Scenario: A profile has never chosen a palette
- **WHEN** local storage holds no palette value
- **THEN** the workbench applies 黑曜 before the first stylesheet paint
- **AND** 黑曜 keeps its page and panel surfaces below a mid-grey lightness so the interface reads as obsidian black rather than grey or white
- **AND** every foreground token keeps at least 4.5:1 against the surfaces it is painted on, control outlines (--border-strong) at least 3:1, container hairlines (--border) at least 1.25:1, and the accent fill at least 4.5:1 against its label

#### Scenario: Configuration sections keep their fields isolated
- **WHEN** the configuration drawer is opened
- **THEN** it exposes four mutually exclusive sections named `路由模式`, `直连模式`, `Gemini`, and `主题`
- **AND** selecting a route section shows only that section's connection fields and disables the other route fields
- **AND** selecting `主题` shows only the standalone palette and theme controls, with no route-specific connection fields visible

#### Scenario: Palette options stay compact inside the theme section
- **WHEN** the `主题` section is selected
- **THEN** the standalone palette card contains the palette controls in four columns per row
- **AND** every option contains a swatch and a two-character Chinese name without custom-colour or floral-accent controls

#### Scenario: A user has prior custom theme settings
- **WHEN** local storage contains values from the removed custom-colour or floral-accent features
- **THEN** the workbench applies only its selected preset and dark/light theme
- **AND** no custom colour or floral decoration is sent to the embedded Temu workbench

### Requirement: Prompt library remains scannable across device layouts

The template-library surface SHALL provide reachable category controls, view controls and apply actions on desktop, tablet and mobile layouts. Long names and prompts SHALL wrap within their parent cards, and the category/navigation regions SHALL remain scrollable without clipping the active control.

#### Scenario: User browses on a narrow viewport

- **WHEN** the template library is opened on a phone or narrow tablet
- **THEN** category controls can be reached by horizontal or vertical scrolling
- **AND** the result cards fit the viewport without horizontal page overflow
- **AND** the close, view and apply controls remain reachable with a coarse pointer

#### Scenario: User navigates the library with keyboard focus

- **WHEN** a library card or category control receives keyboard focus
- **THEN** the focused control has a visible focus treatment
- **AND** the same apply and preview actions are available without pointer hover

### Requirement: Parameter selectors use concise values

思考等级选择器 SHALL 只显示等级名称，不显示预计耗时。具体像素分辨率选择器 SHALL 只显示像素宽度与高度，不显示 `xK`、`720P` 或“最大”等档位标签。选择器 SHALL 保留现有 `value`、默认值和请求参数语义；模型协议路由的 provider scale 选项不受本要求影响。

#### Scenario: Reasoning selector has no time estimate

- **WHEN** 用户打开思考等级选择器
- **THEN** 选项显示 `Low`、`Medium`、`High`、`XHigh`
- **AND** 选项文本不包含预计耗时

#### Scenario: Concrete resolution selector has no tier prefix

- **WHEN** 用户打开具体像素分辨率选择器
- **THEN** `1024x1024` 选项显示为 `1024 x 1024`
- **AND** 最大像素值仍然可以选择，但其文本不显示“最大”
- **AND** 选择后提交的 `value` 仍为原有像素字符串

### Requirement: 图片裂变工作台停止提供
应用 MUST 移除图片裂变工作台的菜单、页面、懒加载注册、专属前端模块、样式及商品组图分析契约。当前功能文档 MUST 不再将其列为可用能力，其他创作与资产管理功能 SHALL 保持可用。

#### Scenario: 用户浏览创作菜单
- **WHEN** 用户打开创作菜单
- **THEN** 不显示图片裂变工作台入口，页面不包含该功能的控件

#### Scenario: 用户打开旧链接
- **WHEN** 用户访问 `#product-agent`
- **THEN** 应用使用现有未知视图规则显示提示词生图，且不会加载已移除的模块

#### Scenario: 维护分析模式与功能文档
- **WHEN** 维护者检查当前分析契约和功能说明
- **THEN** 不存在商品组图分析专属模式、提示词、Schema 或配置分支，当前功能列表不再列出该工作台
- **AND** 历史发布记录和用户生成资产仍保留

### Requirement: 增强模式默认提示词以保留创作意图为前提提升清晰观感

提示词生图工作台的增强模式 SHALL 提供可编辑的英文默认画质优化文本，包含一次 `8K ultra-HD look`，并描述清晰主体、准确对焦、自然边缘、符合原风格的细腻纹理、平滑渐变和清楚层次。该文本 SHALL 明确原始提示词与参考图要求优先，保留主体、身份、数量、构图、比例、文字、风格、色彩、光照和材质，并仅抑制非预期模糊、锯齿、色带、压缩伪影、过度锐化与重复细节。

默认文本 SHALL 保留有意的景深、散景、柔焦、颗粒、运动模糊、像素风和简约表现，不要求额外物体、额外细节或将画质词绘制为文字。8K SHALL 仅表示画质目标，输出尺寸 SHALL 遵循生成参数。默认文本 SHALL 在现有 500 字符输入上限内，页面初始内容与脚本默认常量 SHALL 保持一致。

#### Scenario: 开启增强模式提交提示词

- **WHEN** 用户开启增强模式并使用默认增强文本提交生成
- **THEN** 提交提示词包含完整原始提示词和默认画质优化文本
- **AND** 文本声明原始提示词与参考图要求优先，且不强制加入微距、写实摄影、颗粒或电影光照风格

#### Scenario: 原始创作要求包含有意模糊或简约风格

- **WHEN** 用户要求柔焦、散景、运动模糊、胶片颗粒、像素风或简约表现
- **THEN** 默认增强文本明确保留这些有意效果，不要求凭空增加细节

#### Scenario: 关闭增强模式或自定义增强文本

- **WHEN** 用户关闭增强模式或将增强文本清空
- **THEN** 沿用既有行为，仅提交原始提示词
- **WHEN** 用户编辑增强文本并开启增强模式
- **THEN** 沿用既有行为，附加用户当前编辑的内容

### Requirement: Configuration sections keep route and theme fields isolated

The configuration drawer SHALL expose four mutually exclusive sections named `路由模式`, `直连模式`, `Gemini`, and `主题`. The first three sections SHALL show only their matching connection fields. The `主题` section SHALL show the existing interface-palette card as a standalone region and SHALL hide and disable all route-specific connection fields. The existing palette identifiers and custom colour controls SHALL remain available.

#### Scenario: Theme section is selected

- **WHEN** the user selects the `主题` section
- **THEN** the palette card is visible as the only section-specific content
- **AND** route-specific connection fields are hidden and disabled

#### Scenario: Narrow theme section

- **WHEN** the `主题` section is narrower than the combined minimum width of the palette options
- **THEN** every palette option remains on one horizontal row
- **AND** the palette region can be scrolled horizontally without wrapping

### Requirement: Browser title identifies the current page

浏览器页签标题 SHALL 使用 IS - 当前页面名称的格式，页面名称 SHALL 复用当前界面语言下的导航名称。首次进入、页面切换和界面语言切换 SHALL 同步标题。初始静态标题和无法取得有效页面名称时的回退标题 SHALL 为 IS。

#### Scenario: Open or switch a page
- **WHEN** 用户直接打开套图模式，或从其他页面切换至套图模式
- **THEN** 浏览器标题显示 IS - 套图模式
- **AND** 其他页面使用各自的导航名称

#### Scenario: Change interface language
- **WHEN** 用户在套图记录页面切换界面语言为英文
- **THEN** 浏览器标题显示 IS - Suite Records

#### Scenario: No page label is available
- **WHEN** 初始页面尚未完成初始化，或当前页面没有有效导航名称
- **THEN** 浏览器标题显示 IS

### Requirement: Browser icons share the selected artwork

浏览器 ICO、PNG、触屏图标及网页清单图标 SHALL 使用同一张用户指定的图片。PNG SHALL 保留透明度并提供 1024x1024 尺寸，ICO SHALL 包含适用于浏览器页签的 16x16 和 32x32 尺寸。更换图片时，HTML 和网页清单中的图标引用 SHALL 更新缓存版本。

#### Scenario: Replace the browser icon
- **WHEN** 浏览器加载更新后的 HTML 或网页清单
- **THEN** 图标引用使用新的缓存版本
- **AND** 各图标入口返回由用户指定图片生成的静态资源

### Requirement: 主题区提供浮层背景不透明度滑块

系统 SHALL 在配置抽屉的主题区域提供「浮层背景不透明度」范围滑块与当前百分比，默认值为 90%，可选范围为 70%–98%，步长为 1%。拖动或键盘调整 SHALL 即时应用到 AI 营销规划和分析师分析浮层，并自动保存到本机。该设置 MUST NOT 改变其它弹窗、文字或按钮的不透明度，也 MUST NOT 触发 API 配置保存。

#### Scenario: 初次打开页面

- **WHEN** 本机没有保存过有效的浮层背景不透明度
- **THEN** 浮层背景默认以 90% 不透明度显示
- **AND** 主题区域滑块与百分比输出一致显示 90%

#### Scenario: 拖动或使用键盘调整背景

- **WHEN** 用户在主题区域将浮层背景不透明度调整到 70%–98% 内的值
- **THEN** 两个浮层的背景即时更新为该值
- **AND** 当前百分比输出同步更新且文字、按钮保持原有不透明度

#### Scenario: 刷新后恢复设置

- **WHEN** 用户调整过浮层背景不透明度后刷新页面
- **THEN** 系统在首屏主题应用阶段恢复已保存的值
- **AND** 主题滑块显示相同的值

#### Scenario: 存储值异常或本地存储受限

- **WHEN** 保存的值为空、无法转换为有限数字或读取本地存储失败
- **THEN** 系统回退到 90%
- **AND** 有限数字越界时钳制到 70%–98% 并取整
- **AND** 写入本地存储失败时当前页面仍可即时调整背景

### Requirement: 失败视图加载可恢复
懒加载视图 SHALL 复用进行中和成功的加载，失败时 SHALL 清除该次失败缓存，允许后续进入重新尝试。旧失败回调 MUST NOT 清除其他成功或更新的加载状态。

#### Scenario: 首次加载失败后恢复
- **WHEN** 第一次进入视图遇到临时下载或挂载错误，随后再次进入
- **THEN** 系统重新尝试加载并能在依赖恢复后正常挂载

#### Scenario: 同时打开同一视图
- **WHEN** 同一模块加载进行中再次被请求
- **THEN** 两次调用复用同一个加载操作，成功挂载仅执行一次

### Requirement: Prompt-to-image draft resumes locally

提示词生图 SHALL 在同源浏览器存储中独立保留原始提示词、用户编辑的增强文本与开关、待重新选择的参考图数量。系统 MUST NOT 将附件内容、路径、文件名、任务快照或凭据保存为草稿。恢复草稿 MUST NOT 发起生成。

#### Scenario: Resume the prompt draft after reopening
- **WHEN** 用户编辑提示词草稿，在切换模式后刷新或在同一个浏览器重新打开本站
- **THEN** 原始提示词与增强内容、开关在提示词生图内恢复
- **AND** 需重选的参考图以数量提示，并可使用原上传入口处理
- **AND** 已提交任务及风格迁移的输入保持各自数据来源

#### Scenario: Apply or clear prompt content
- **WHEN** 用户应用模板、应用图片转提示词结果或清空提示词
- **THEN** 下次刷新恢复最后应用的内容或已清空状态

#### Scenario: Browser draft storage is unavailable
- **WHEN** 本地存储损坏、被禁止或写入失败
- **THEN** 用户仍可编辑和手动提交生成
- **AND** 有尚未保存的内容时界面提示本次草稿未能保存

### Requirement: Global task entry navigates to current work

工作台 SHALL 从全局导航提供「任务」入口，汇总当前客户端会话的单图状态与普通套图队列。任务面板 SHALL 按状态来源展示排队、进行中、部分失败、失败或完成，活跃数量按任务或批次去重。跳转 SHALL 锁定原任务或批次 ID，不得自动提交生成。

#### Scenario: The same task is present both locally and remotely
- **WHEN** 本地生成任务收到相同 ID 的任务快照
- **THEN** 面板保留一行并显示该任务的已知状态

#### Scenario: Resume a running product suite from another view
- **WHEN** 用户切到资产页并从任务面板打开一个普通套图队列条目
- **THEN** 系统打开普通套图页面并选中该条目，或打开具有同一记录 ID 的记录
- **AND** 结果与失败状态保留在原有任务来源

#### Scenario: Task data is temporarily unavailable
- **WHEN** 刷新失败或来源暂时不可达
- **THEN** 保留已知任务和状态，同时说明未能刷新
- **AND** 不将未确认的任务标为完成或取消

#### Scenario: A task destination expires or disappears
- **WHEN** 用户尝试打开不存在或已清理的任务目标
- **THEN** 系统保留当前工作区，说明目标不可用并提供对应来源页入口

#### Scenario: The open task panel updates
- **WHEN** 打开的任务面板收到状态更新
- **THEN** 更新匹配的稳定 ID，保持正在操作的焦点和滚动位置
- **AND** 当前工作区不随状态更新自动切换
