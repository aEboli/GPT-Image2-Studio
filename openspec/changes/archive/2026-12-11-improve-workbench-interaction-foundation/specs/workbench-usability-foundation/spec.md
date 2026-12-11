## MODIFIED Requirements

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

## ADDED Requirements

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
