## ADDED Requirements

### Requirement: Empty dated Creation directories are removed after deletion
删除套图时，系统 SHALL 分别检查该套图的生成图片及 JSON 元数据所属的标准日期套图分组。系统 SHALL 移除已空的 `YYYY-MM-DD-creation` 分组，并 SHALL 保留仍有内容的分组、共享日期目录和月目录。清理分组时 MUST 使用非递归删除，并跳过通过符号链接或目录联接解析到另一位置的路径。

#### Scenario: Deleting the last Creation set in a date group
- **WHEN** 用户删除某个标准日期分组中的最后一套套图
- **THEN** 存储层移除已空的图片或 JSON 套图分组目录
- **AND** 保留日期目录和其他模式的文件

#### Scenario: A date group still contains files or is linked
- **WHEN** 套图分组仍有其他文件或目录，或该分组经链接指向另一位置
- **THEN** 存储层保留该分组和其内容
