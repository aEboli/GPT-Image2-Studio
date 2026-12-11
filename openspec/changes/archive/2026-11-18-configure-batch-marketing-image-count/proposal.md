## Why

批量 AI 营销提示词目前沿用页面顶部的“套图数量”，用户在批量面板里只能设置方案数量和每个方案生成套数。用户需要在同一个批量入口中指定每套要规划多少张营销图片，并让这个数量同时约束 AI 任务条数、平台套图数量和预计入队图片数。

## What Changes

- 在“很多套 AI 提示词”配置中增加“每套图片数量”输入，默认沿用当前套图数量。
- 批量启动时冻结每套图片数量，并把它写入规划请求与平台套图覆盖参数。
- 规划提示明确每条 `items` 对应一张图片和一个图片类型，`task_count` 由批量设置的每套图片数量决定。
- 批量请求收到的有效营销图片数量少于目标时标记当前方案失败并阻止这份不完整方案入队。
- 预计营销图片数量、批量状态和队列任务继续按冻结的每套图片数量计算。
- 普通单套入口、历史冻结计划和已入队任务保持现有行为。

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- `creation-mode`：批量 AI 营销提示词的图片数量与图片类型规划。

## Impact

- `public/index.html`、`public/styles.css`、`public/app.js` 增加批量数量控件、估算和快照接线。
- `lib/creation-marketing-batch.mjs` 增加批量图片数量归一化与状态字段，并同步浏览器公共模块。
- `lib/creation-marketing-plan.mjs` 补充数量与逐图图型的规划契约。
- 批量 UI、请求快照、数量一致性和 OpenSpec 规范测试需要更新。
