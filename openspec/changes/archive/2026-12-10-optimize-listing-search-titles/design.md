## 已核对的现状

- `lib/creation-listing-agent.mjs` 的 `PLATFORM_V1_TITLE_VALUE_GUIDELINES` 要求在标题中表达卖点与痛点解决，并设置证据丰富时的 120 字符目标。`completeListingDraftTitles` 会给英文和中文标题追加其他字段的片段。
- `lib/creation-listing-content-gate.mjs` 的 `productNamePrefixCandidate` 将部分大写开头的商品词作为品牌候选。已有安全前缀集合缺少 `heated` 和 `rechargeable`。
- `lib/creation-listing-draft.mjs` 的 `CLAIM_RISK_RULES` 以英中为主，新增四种标题语言及德文存在覆盖缺口。
- 正常套图 Listing 生成入口使用 V1。公共标题字段包括 `title`、`deDisplay.title`、`zhDisplay.title` 和 `titleTranslations.es/fr/it/pl`。

## 标题组织

优先级依次为平台要求的顺序与数量、核心商品词、最有区分度的已证实属性，以及有直接依据的场景或变体信息。属性数量由商品资料和可用长度决定。模型应使用当地常见的品类表达，并合并同义或重复信息。推荐长度作为写作提示。完整、自然的短标题可直接输出。

删除本地为达到最小长度而从卖点、痛点、描述和关键词拼接标题的调用及其专用逻辑。事实清理后为空的标题，继续通过现有安全商品身份修复路径处理。平台长度约束继续由已解析的策略提供给生成提示，回归需检查受约束平台的生成契约。

手套示例可写为 `Heated Gloves with Flip-Back Fingertips and 3 Heat Settings`，使用前提是来源明确支持加热、可翻开指尖与三档设置。用户截图里的露指操作资料应对应翻开指尖结构。触屏面料措辞需要来源明确支持覆盖状态下的屏幕操作。资料同时支持两项功能时，模型可择要表达。

## 核心商品词与禁用词

在已有普通前缀集合中补充经复现的商品描述词，消除基于首字母大写的误删。显式品牌字段、身份声明和用户提供的 `forbiddenTerms` 继续进入现有禁用词提取链路。回归同时覆盖普通前缀保留与同词被明确禁用的情形。

## 多语言标题清理

复用当前公共内容清理和标题字段遍历入口。标题路径补充七语中有明确含义的促销、配送和主观排名短语，并补齐已配置认证、医疗、安全、保证、价格及其他风险规则的本地化常见形式。匹配采用词或完整短语边界，避免截断正常商品词、数量和重音字符。

促销、免费配送和主观排名作为本项目的标题写作限制执行。认证、医疗、兼容及性能措辞按现有规则的证据条件处理。普通属性如加热、充电和指尖开口按来源事实处理。公共清理链路将可用响应输出为 `completed`，标题清理通过同一次生成请求完成。

## 研究来源与证据范围

调研日期为 2026 年 12 月 10 日。三个 agent 分别核查 Temu/SHEIN、Amazon/Google，以及六语商品词。主线程复核了 Amazon、Google、Temu 美区和 SHEIN 官方资料，并查阅了项目已有 Etsy 平台的卖家指南。

| 来源 | 本次采用的结论 | 官方页面 |
| --- | --- | --- |
| Amazon 标题公告及指南 | 美国站普通非媒体商品自 2026 年 7 月 27 日执行 75 字符标题上限。重要商品信息靠前，主观宣传和促销受到限制。具体范围按公告及站点规则核对。 | `https://sellercentral.amazon.com/seller-forums/discussions/t/145b6d0f-999c-4555-896c-c694bda2e470`、`https://sellercentral.amazon.com/gp/help/external/YTR6SYGFA5E3EQC?mons_sel_locale=en_US` |
| Google Merchant Center | 标题为 1–150 字符，重要信息靠前，使用准确商品描述，标题应避开价格、配送及促销文案。主文档建议充分利用可用空间，超长排查文档提示前 70 字符的展示限制。 | `https://support.google.com/merchants/answer/6324415?hl=en`、`https://support.google.com/merchants/answer/14989281?hl=en` |
| Etsy 卖家指南 | 优先写出商品名称和关键客观属性，建议在能表达关键信息时少于 15 个词，并避免重复、主观描述、价格及配送文案。 | `https://www.etsy.com/seller-handbook/article/1399426136697` |
| Temu 美区和欧区 Partner Platform | 美区发品指南的 `goodsName` 上限为 500 字符，并推荐 `temu.local.goods.illegal.vocabulary.check`。欧区标题写法来自 agent 查阅的公开索引。各站点及接口的字段限制按实际发品接口复核。 | `https://partner-us.temu.com/documentation?menu_code=fb16b05f7a904765aac4af3a24b87d4a&sub_menu_code=cdd090e4d661421fbed46e97310c555a`、`https://partner-eu.temu.com/documentation?menu_code=85762c6ccc5a4dbc8c023ea5e10c6dc0&sub_menu_code=894d49588571477da64a04a5d81b53a7` |
| SHEIN 开放平台 | 发品字段规范提供 `language_title_max_length_list`，具体限制按店铺、类目和语言查询。 | `https://open.sheincorp.com/documents/apidoc/detail/3001349`、`https://open.sheincorp.com/documents/apidoc/detail/3000293-1000001` |
| Google 搜索指标说明 | Keyword Planner 的历史指标可支持指定地域和时间内的搜索量分析。Trends 使用 0–100 的相对兴趣指数。此次尚未取得实际关键词搜索量导出。 | `https://support.google.com/google-ads/answer/3022575?hl=en`、`https://support.google.com/trends/answer/4365533?hl=en` |

本次公开调研尚未获得 Temu、SHEIN 完整公开禁词清单。项目标题限制按具体表述和来源事实执行。候选词的搜索量等级待实际数据核验。

## 六语候选商品词

以下词型有品牌商品页或说明书用例支持，可作为模型选择品类表达的参考。

| 语言 | 商品词 | 品牌原始资料 |
| --- | --- | --- |
| EN | `heated gloves` | `https://www.gerbing.com/collections/battery-heated-gloves` |
| DE | `beheizbare Handschuhe` | `https://www.pearl-brands.com/Handschuhe-NC-8994-919.shtml` |
| ES | `guantes calefactables` | `https://www.therm-ic.com/es/products/guantes-de-montanismo-grip-ultra-heat` |
| FR | `gants chauffants` | `https://www.therm-ic.com/fr/collections/gants` |
| IT | `guanti riscaldati` | `https://shop.alpenheat.com/it/guanti-riscaldati/287-guanti-da-sci-riscaldati.html` |
| PL | `rękawice podgrzewane` | `https://alpenheat.com/instruction/AG1.pdf`，波兰语说明约第 74 页 |

Vallerret 官方摄影手套功能对照分别列出指尖开口和触屏兼容能力，可用于检查模型的功能表达依据。`https://photographygloves.com/en-us/pages/photography-glove-guide`

## 验证记录

- 改动前执行 `test/creation-listing-*.test.mjs`，291 项全部通过。
- 正常请求入口的模拟响应复现了 `Heated Gloves` 被输出为以 `Gloves` 开头并追加描述片段的标题。
- 现有清理函数对德文 `Die besten`、`kostenloser Versand` 和西法意波标题中的免费配送表述均有漏检。
- 实施后 Listing、平台生成、套图记录重读和 Temu 前端回归共 326 项通过。套图端到端套件重跑 12 项全部通过，其中 4 项覆盖 Listing 服务端。首次扩大回归时，一项图片修复请求计数断言失败，针对性重跑和整套端到端重跑均通过。
- 修改文件通过 Node 语法检查、UTF-8 检查和 Git 空白检查。浏览器公共模块副本与源文件逐字节一致。提案通过严格 OpenSpec 校验。
- 验证使用本地模拟上游。实际模型生成、运行服务上线和店铺发布校验未执行。
