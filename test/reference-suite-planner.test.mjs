import test from "node:test";
import assert from "node:assert/strict";
import { readSubjectFacts, planReferencePage } from "../lib/reference-suite-planner.mjs";

const config = { baseUrl: "https://fixture.invalid/v1", apiKey: "fixture", responsesModel: "vision" };
const subject = { mimeType: "image/png", base64: "c3ViamVjdA==" };
const design = { mimeType: "image/png", base64: "ZGVzaWdu" };
const read = (fetchImpl, options = {}) => readSubjectFacts({ config, facts: "", subjects: [subject], language: "German", fetchImpl, ...options });
const plan = (fetchImpl, catalog, options = {}) => planReferencePage({ config, design, catalog, subjectPreviews: [subject], fetchImpl, ...options });
const modelFacts = (copy, extra = {}) => ({ copy, views: ["front"], photoDimensions: [], ...extra });
const userFact = (text, evidence, language = "de") => ({ text, language, kind: "fact", evidence });
const feature = (text, evidence, kind = "feature") => ({ text, evidence, kind, photoIndex: 0, language: "de" });
const box = { x: .05, y: .03, w: .9, h: .08 };
const product = { x: .08, y: .48, w: .57, h: .5 };
const block = (kind, index, y = .03) => ({ ...box, y, kind, index, sourceText: "Original headline" });
const layout = (blocks, extra = {}) => ({ artDirection: "Frame the subject low in the snow, with an open upper left.",
  adaptation: "Replace the subject inside its original footprint", productVisible: true, subjectIndexes: [0],
  editRegions: [product], protectedRegions: [], blocks, ...extra });

function mockVision(...answers) {
  const prompts = [];
  const fetchImpl = async (_url, init) => {
    const parts = JSON.parse(init.body).input[0].content;
    prompts.push(parts[0].text);
    assert.ok(answers.length, "出现了额外的视觉请求");
    return Response.json({ output_text: JSON.stringify(answers.shift()) });
  };
  return { fetchImpl, prompts };
}

test("缺失或无效语言在上游请求前报错；旧逐页调用可继承共享资料的语言", async () => {
  const { fetchImpl, prompts } = mockVision(modelFacts([]), layout([]));
  for (const language of [undefined, null, "", "undefined", "unknown", {}]) {
    await assert.rejects(read(fetchImpl, { language }), /目标语言/);
    await assert.rejects(plan(fetchImpl, { copy: [], dimensions: [] }, { language }), /目标语言/);
  }
  assert.equal(prompts.length, 0);
  const catalog = await read(fetchImpl, { language: "德语" });
  await assert.rejects(plan(fetchImpl, catalog, { language: "English" }), /目标语言/);
  await plan(fetchImpl, catalog);
  assert.equal(prompts.length, 2);
  assert.ok(prompts.every(prompt => prompt.includes("German")));
});

// 根据空补充资料的德语批次第 1、2 页可见文字重建旧格式回包。
const historicalCopy = ["黑色电加热手套", "左右手背各配有一个数字显示控制模块", "控制模块带圆形按钮",
  "腕口带拉链", "手背印有HOT字样", "显示屏显示55", "一双"];

test("德语历史样例整批只纠正一次，保留实物特征，排除原字、读数和观察笔记", async () => {
  const oldAnswer = modelFacts(historicalCopy);
  const corrected = modelFacts([
    feature("Schwarze Handschuhe", "黑色手套一双", "name"),
    feature("Reißverschluss am Bund", "腕口可见拉链"),
    feature("Mit Reißverschluss", "腕口可见拉链"),
    feature("Aufdruck HOT", "手背字样 HOT"),
    feature("Anzeige 55", "屏幕显示 55"),
    feature("Vorderansicht", "正面视角", "view"),
    feature("Premiumqualität", "照片中可见织物"),
    feature("Wasserdicht", "外层为黑色织物"),
    feature("Heated gloves", "黑色手套", "name"),
    { ...feature("Griffschlaufe", "腕部的环"), photoIndex: 9 },
  ], { surfaceText: ["HOT", "55"] });
  const { fetchImpl, prompts } = mockVision(oldAnswer, corrected, layout([block("copy", 1)]));
  const catalog = await read(fetchImpl);
  assert.deepEqual(catalog.copy, ["Schwarze Handschuhe", "Reißverschluss am Bund"]);
  const page = await plan(fetchImpl, catalog, { language: "German" });
  assert.deepEqual(page.blocks.map(item => item.text), ["Reißverschluss am Bund"]);
  assert.equal(prompts.length, 3);
  assert.ok(prompts.every(prompt => prompt.includes("German")));
  assert.doesNotMatch(prompts[2], /黑色电加热手套|手背印有HOT字样/);
});

test("持续返回中文时仍可规划无文案页，不补营销标签", async () => {
  const answer = modelFacts(historicalCopy);
  const { fetchImpl, prompts } = mockVision(answer, answer, layout([block("copy", 0)]));
  const catalog = await read(fetchImpl);
  assert.deepEqual(catalog.copy, []);
  assert.deepEqual((await plan(fetchImpl, catalog)).blocks, []);
  assert.equal(prompts.length, 3);
});

test("译文核对原文证据与参数，重复、错语、错单位和未经证实的宣称不入库", async () => {
  const facts = "电池容量 3000 mAh；腕口带拉链。";
  const { fetchImpl } = mockVision(modelFacts([
    userFact("Akkukapazität 3000 mAh", "电池容量 3000 mAh"),
    userFact("Akkukapazität 3000 W", "电池容量 3000 mAh"),
    userFact("Akkukapazität 6000 mAh", "电池容量 3000 mAh"),
    userFact("Wasserdicht", "防水"),
    userFact("Bestseller", "腕口带拉链"),
    userFact("拉链 am Bund", "腕口带拉链"),
    userFact("Zip closure", "腕口带拉链", "en"),
    userFact("Reißverschluss am Bund", "腕口带拉链"),
    userFact("REISSVERSCHLUSS AM BUND!", "腕口带拉链"),
    "Bestseller",
  ]));
  const catalog = await read(fetchImpl, { facts });
  assert.deepEqual(catalog.copy, ["Akkukapazität 3000 mAh", "Reißverschluss am Bund"]);
});

test("逐页按目标语言核对旧索引，接受匹配目标文字系统的合法名称", async () => {
  for (const [language, valid, foreign] of [
    ["German", "Schwarze Handschuhe", "Heated gloves"], ["法语", "Gants noirs", "黑色手套"],
    ["English", "Black gloves", "Schwarze Handschuhe"], ["Spanish", "Guantes negros", "黑色手套"],
    ["简体中文", "黑色手套", "Black gloves"], ["Japanese", "黒い手袋", "검은 장갑"],
    ["Korean", "검은 장갑", "黑色手套"],
    ["Italian", "Bottiglia blu", "Blue bottle"], ["Portuguese", "Fecho lateral", "Schwarze Tasche"],
    ["Dutch", "Blauwe fles", "Bouteille avec bouchon"], ["Polish", "Czarna torba", "The black bag"],
    ["Ukrainian", "Сині рукавички", "Blue gloves"], ["Russian", "Синие перчатки", "蓝色手套"],
  ]) {
    const { fetchImpl } = mockVision(layout([block("copy", 0), block("copy", 1, .15)]));
    const page = await plan(fetchImpl, { copy: [foreign, valid], dimensions: [], views: [] }, { language });
    assert.deepEqual(page.blocks.map(item => item.text), [valid], language);
  }
});

test("原物印字不能在纠正回包中重新入库；观察实拍所得的独立结构仍可用", async () => {
  const { fetchImpl } = mockVision(modelFacts(historicalCopy, { surfaceText: ["HOT"] }), modelFacts([
    feature("HOT", "织物表面有三个大写字母", "name"),
    feature("Reißverschluss", "照片中可见腕部拉链"),
  ]));
  assert.deepEqual((await read(fetchImpl)).copy, ["Reißverschluss"]);
});

test("德语小数长度保留值和原始定位；旧标签不得夹带文字或改写来源数值", async () => {
  const facts = "Länge 25,4 cm";
  const { fetchImpl } = mockVision(modelFacts([]), layout([block("dimension", 0), block("dimension", 1, .15), block("dimension", 2, .28)]));
  const catalog = await read(fetchImpl, { facts });
  assert.deepEqual(catalog.dimensions.map(d => [d.source, d.offset, d.label]), [["25,4 cm", 6, "25.4 cm (10 in)"]]);
  catalog.dimensions.push({ label: "3000 mAh 超长续航" }, { source: "2 in", label: "30 cm (11.81 in)" });
  assert.deepEqual((await plan(fetchImpl, catalog)).blocks.map(b => b.text), ["25.4 cm (10 in)"]);
});

test("照片尺寸须来自对应实拍图的外部尺寸标注，已修正的同轴尺寸优先", async () => {
  const dimension = (name, value, extra = {}) => ({ name, value, evidence: name + " " + value, placement: "annotation", photoIndex: 0, ...extra });
  const { fetchImpl } = mockVision(modelFacts([], { photoDimensions: [
    dimension("Length", "30 cm"), dimension("Width", "2 in"), dimension("Depth", "20 cm", { photoIndex: 2 }),
    dimension("Depth", "55 cm", { placement: "surface" }), dimension("Depth", "10 cm", { evidence: "屏幕显示 55" }),
    dimension("Height", "2 cm", { evidence: "Height 12 cm" }),
    { name: "Height", value: "4 cm" },
  ] }));
  const catalog = await read(fetchImpl, { facts: "长度 25.4 cm" });
  assert.deepEqual(catalog.dimensions.map(item => item.label), ["25.4 cm (10 in)", "5.08 cm (2 in)"]);
});

test("保留原文模式保护叠在主体上的字区，有选择时在原位使用译文", async () => {
  const catalog = { copy: ["Handschuhe", "Handschuhe!", "Reißverschluss"], dimensions: [], views: ["front"] };
  const backdrop = "Narrow charcoal column on the left, pale snow field on the right.";
  const caption = { ...block("copy", 2, .55), x: .07, w: .2 };
  const backing = { x: .37, y: .55, w: .22, h: .09, snapToEdges: true };
  const { fetchImpl } = mockVision(
    layout([caption], { protectedRegions: [backing] }),
    layout([caption], { artDirection: backdrop }),
  );
  const kept = await plan(fetchImpl, catalog, { language: "original" });
  const translated = await plan(fetchImpl, catalog, { language: "de" });
  assert.deepEqual(kept.blocks, []);
  assert.deepEqual(kept.protectedRegions, [backing, { x: .07, y: .55, w: .2, h: .08 }]);
  assert.equal(translated.artDirection, backdrop);
  assert.equal(translated.blocks[0].text, "Reißverschluss");
  assert.equal(translated.blocks[0].y, .55);
});

test("同一副手套的骑行页、腕口特写和品名页各用本页主题选择文案", async () => {
  const name = "A pair of five finger gloves";
  const { fetchImpl } = mockVision(modelFacts([
    { ...feature(name, "两只五指手套", "name"), language: "en" },
    { ...feature("Zip cuffs", "腕口有拉链"), language: "en" },
    userFact("Waterproof", "防水", "en"),
  ]));
  const catalog = await read(fetchImpl, { language: "English" });
  assert.deepEqual(catalog.copy, [name, "Zip cuffs"]);
  const riding = "Over the rider's shoulder, show both gloved hands gripping the bars. Crop the wrists at the lower edge and keep the snowy trail above.";
  const cuff = "Shoot the worn cuff from above as the other hand pulls its zip. Keep the detail on the right and the short headline at upper left.";
  const cover = "Show the pair from above, centered below the product name.";
  const nameAsFiller = { ...block("copy", 0), role: "title" };
  const title = { ...block("copy", 1, .20), role: "title", bold: true, text: "Waterproof" };
  const nameTitle = { ...block("copy", 0), role: "productName" };
  const scenes = [
    layout([nameAsFiller, { ...block("copy", 5, .12), text: "Waterproof" }], { artDirection: riding }),
    layout([nameAsFiller, title], { artDirection: cuff }),
    layout([nameTitle, { ...nameTitle, y: .20 }], { artDirection: cover }),
  ];
  const pages = await Promise.all(scenes.map(scene => plan(mockVision(scene).fetchImpl, catalog)));
  assert.deepEqual(pages.map(page => page.artDirection), [riding, cuff, cover]);
  assert.deepEqual(pages.map(page => page.blocks.map(b => b.text)), [[], ["Zip cuffs"], [name]]);
  assert.equal(pages[1].blocks[0].bold, true);
});

test("无补充资料的原图保留可见动作标题，过滤参考图独有的参数和主张", async () => {
  const caption = (text, y, extra = {}) => ({
    ...box, y, kind: "scene", role: "title", language: "es", text, sourceText: "Existing caption", ...extra,
  });
  const blocks = [
    caption("AGARRE EN PISTA", .03),
    caption("Hasta 6 horas", .14),
    caption("100 % impermeable", .25),
    caption("Heated gloves", .36),
    caption("Capacidad superior", .47, { role: "productName" }),
  ];
  const { fetchImpl, prompts } = mockVision(
    layout(blocks),
    layout([]),
  );
  const catalog = { copy: [], dimensions: [], views: [], language: "Spanish" };
  const page = await plan(fetchImpl, catalog);
  assert.deepEqual(page.blocks.map(item => item.text), ["AGARRE EN PISTA"]);
  assert.equal(page.protectedRegions.length, 4);
  assert.deepEqual((await plan(fetchImpl, catalog)).blocks, []);
  assert.match(prompts[0], /原有文字槽/);
});

test("逐页分析返回残缺结构时重试一次并要求主体坐标", async () => {
  const artDirection = "Keep the upper title band, phone and gloved hands in their original positions.";
  const { fetchImpl, prompts } = mockVision(
    { artDirection, subjectIndexes: [0] },
    layout([], { artDirection }),
  );
  const page = await plan(fetchImpl, { copy: [], dimensions: [], views: [], language: "es" });
  assert.deepEqual(page.editRegions, [product]);
  assert.deepEqual(page.subjectIndexes, [0]);
  assert.deepEqual(page.blocks, []);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /重新分析.*完整/);
});

test("未找到主体、缺少视角和无法圈定局部范围均返回原因", async () => {
  const catalog = { copy: [], dimensions: [], views: [], language: "en" };
  const noBounds = layout([], { editRegions: [] });
  const noView = layout([], { subjectIndexes: [7] });
  const { fetchImpl } = mockVision(layout([], { productVisible: false }), noView, noView, noView, noBounds, noBounds);
  await assert.rejects(plan(fetchImpl, catalog), /未找到可替换的主体/);
  assert.deepEqual((await plan(fetchImpl, catalog)).editRegions, [product]);
  await assert.rejects(plan(fetchImpl, catalog, { subjectPreviews: [subject, subject], maxSubjectImages: 1 }), /缺少可用的主体视角/);
  await assert.rejects(plan(fetchImpl, catalog), /无法可靠定位/);
});

test("局部计划带可行性说明时按编辑范围判断，缺少范围先重新定位", async () => {
  const catalog = { copy: [], dimensions: [], views: ["back"], language: "original" };
  const reason = "替换可限制在手套轮廓及接触阴影内";
  const unworkable = layout([], { editRegions: [], reason: "看不到主体的必要侧面" });
  const { fetchImpl, prompts } = mockVision(
    layout([], { editRegions: [], reason }), layout([], { reason }), unworkable, unworkable,
  );
  assert.deepEqual((await plan(fetchImpl, catalog)).editRegions, [product]);
  await assert.rejects(plan(fetchImpl, catalog), /看不到主体的必要侧面/);
  assert.equal(prompts.length, 4);
  assert.match(prompts[1], /重新分析/);
});

test("分析服务报 HTTP 错误时保留原因，不发出格式纠正请求", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return Response.json({}, { status: 403 });
  };
  await assert.rejects(plan(fetchImpl, { copy: [], dimensions: [], views: [], language: "es" }), /HTTP 403/);
  assert.equal(calls, 1);
});

test("逐页计划描述原场景锚点和局部替换，缺少定位时报错", async () => {
  const catalog = { copy: [], dimensions: [], views: ["front"], language: "English" };
  const action = "Low side view of the rider gripping the brake with the supplied gloves.";
  const malformed = layout([], { artDirection: "", adaptation: "" });
  const { fetchImpl, prompts } = mockVision(layout([], { artDirection: action }), malformed, malformed);
  const modern = await plan(fetchImpl, catalog);
  assert.equal(modern.artDirection, action);
  assert.match(modern.adaptation, /original footprint/);
  await assert.rejects(plan(fetchImpl, catalog), /缺少主体位置/);
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /artDirection/);
  for (const term of ["穿戴", "动作", "镜头", "分格线", "道具"]) assert.ok(prompts[0].includes(term), term);
});

test("旧字符串资料的数量式品名不填动作页，已核实的成对部件仍可作标题", async () => {
  const name = "A pair of five finger gloves";
  const straps = "A pair of wrist straps";
  const { fetchImpl } = mockVision(modelFacts([name, userFact(straps, "附带一对腕带", "en")]));
  const catalog = await read(fetchImpl, { language: "English", facts: name + "。附带一对腕带。" });
  const blocks = [block("copy", 0), { ...block("copy", 1, .2), role: "title" }];
  const scene = layout(blocks);
  assert.deepEqual((await plan(mockVision(scene).fetchImpl, catalog)).blocks.map(b => b.text), [straps]);
  const oldCatalog = { language: "English", copy: [name], dimensions: [], views: ["front"] };
  assert.deepEqual((await plan(mockVision(scene).fetchImpl, oldCatalog)).blocks, []);
  const cover = layout([{ ...block("copy", 0), role: "productName" }]);
  assert.deepEqual((await plan(mockVision(cover).fetchImpl, oldCatalog)).blocks.map(b => b.text), [name]);
});
