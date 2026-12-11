## MODIFIED Requirements

### Requirement: Creation record deletion is confirmed and path-safe
系统 SHALL 在删除套图记录前显示应用内确认对话框，并提交非空、去重的套图 ID 列表。套图删除 MUST NOT 仅因目标套数超过 500 或其他固定套数阈值而拒绝请求。接口 SHALL 按请求体字节数限制输入。每个递归删除的路径 MUST 是配置输出目录内的非根子路径。删除已不存在的记录 SHALL 保持幂等，并且 MUST NOT 与浏览器中已知的套图生成或规划操作并发执行。

#### Scenario: User cancels deletion
- **WHEN** 用户取消、关闭或按 Escape 退出删除确认对话框
- **THEN** 浏览器不发送删除请求
- **AND** 记录、生成文件、元数据、勾选和筛选保持不变

#### Scenario: Requested ID does not exactly match its manifest
- **WHEN** 请求中的套图 ID 经文件名清理后指向的清单保存了不同的套图 ID
- **THEN** 存储层不删除该清单或它引用的目录
- **AND** 将请求中的套图 ID 报告为未找到

#### Scenario: Manifest contains an unsafe output directory
- **WHEN** 清单的 `relativeDir` 为空、指向根目录、使用绝对路径、包含路径穿越或以其他方式超出输出目录
- **THEN** 存储层不递归删除该目录
- **AND** 其他输出目录不受影响

#### Scenario: Creation work is active
- **WHEN** 浏览器正在执行套图规划、生成或另一项记录删除
- **THEN** 所有套图记录删除操作均禁用
- **AND** 浏览器不发起并发删除请求

#### Scenario: Selected or filtered deletion exceeds 500 sets
- **WHEN** 用户确认删除 978 套已勾选或匹配显式筛选条件的记录
- **THEN** 浏览器在一次请求中提交全部目标的去重 ID
- **AND** 接口返回全部目标的删除结果，并保留不在目标内的记录及其文件
