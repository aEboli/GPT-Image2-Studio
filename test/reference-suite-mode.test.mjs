import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Jimp } from "jimp";
import { extractDimensions } from "../lib/reference-suite-render.mjs";
import { createReferenceSuiteStore } from "../lib/reference-suite-store.mjs";
import { readSubjectFacts, planReferencePage } from "../lib/reference-suite-planner.mjs";

test("入口、分组和四项参数", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /href="#creation"[^>]*>套图模式<\/a>\s*<a[^>]+href="#reference-suite"/);
  assert.match(html, /href="#reference-suite-record"/);
  const panel = html.split('data-view-panel="reference-suite"')[1].split("</section>")[0];
  assert.deepEqual([...panel.matchAll(/name="(\w+)"/g)].map(match => match[1]), ["designs", "subjects", "targetLanguage", "format", "ratio", "size", "facts"]);
  assert.match(panel, /<details class="rs-facts">/);
});

test("公英制换算和多轴尺寸保留来源", () => {
  assert.deepEqual(extractDimensions("长度 25.4 cm，宽 2 in，厚度未知").map(x => x.label), ["25.4 cm (10 in)", "5.08 cm (2 in)"]);
  assert.deepEqual(extractDimensions("商品 20 × 10 × 5 cm").map(x => x.label), ["20 × 10 × 5 cm (7.87 × 3.94 × 1.97 in)"]);
  assert.deepEqual(extractDimensions("型号 2026，长 10"), []);
});

test("并发回填保序，部分失败及快照可在新存储实例读取", async t => {
  const root = await mkdtemp(join(tmpdir(), "reference-suite-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createReferenceSuiteStore(root);
  const png = await new Jimp({ width: 8, height: 8, color: 0x112233ff }).getBuffer("image/png");
  const file = name => ({ filename: name, buffer: png, mimeType: "image/png" });
  await assert.rejects(store.create({ designs: [], subjects: [file("a.png")] }), /参考/);
  await assert.rejects(store.create({ designs: [file("a.png")], subjects: [] }), /主体/);
  const set = await store.create({ designs: [file("a.png"), file("b.png"), file("c.png")], subjects: [file("a.png")], facts: "长 25.4 cm", params: { format: "png" } });
  await Promise.all([store.finish(set.id, 2, { buffer: png }), store.finish(set.id, 1, { error: "第二页失败" }), store.finish(set.id, 0, { buffer: png })]);
  const [saved] = await createReferenceSuiteStore(root).list();
  assert.equal(saved.facts, "长 25.4 cm");
  assert.equal(saved.status, "partial_failed");
  assert.deepEqual(saved.items.map(x => x.status), ["completed", "failed", "completed"]);
  assert.deepEqual(saved.designs.map(x => x.name), ["a.png", "b.png", "c.png"]);
  assert.notEqual(saved.designs[0].url, saved.subjects[0].url);
  assert.deepEqual(await readFile(join(root, saved.items[2].imageUrl.slice(8))), png);
});

test("主体证据与参考版式分别分析，整页文案只使用已确认商品事实", async () => {
  const config = { baseUrl: "https://fixture.invalid/v1", apiKey: "fixture", responsesModel: "vision" };
  const subject = { mimeType: "image/png", base64: "c3ViamVjdA==" };
  const design = { mimeType: "image/png", base64: "ZGVzaWdu" };
  const box = { x: .1, y: .1, w: .4, h: .1 };
  const requests = [];
  const fetchImpl = async (_url, options) => {
    const parts = JSON.parse(options.body).input[0].content;
    requests.push(parts.filter(x => x.type === "input_image").map(x => x.image_url));
    const plan = requests.length === 1
      ? { copy: ["Blue bottle"], views: ["front"], photoDimensions: [] }
      : { productVisible: true, artDirection: "blue sky", adaptation: "Replace the bottle", subjectIndexes: [0],
        editRegions: [{ x: .1, y: .35, w: .4, h: .6 }], protectedRegions: [], blocks: [
          { ...box, sourceText: "20 inches", kind: "dimension", index: 0 },
          { ...box, y: 0.22, sourceText: "old brand", kind: "copy", index: 12 }] };
    return Response.json({ output_text: JSON.stringify(plan) });
  };
  const catalog = await readSubjectFacts({ config, facts: "长度 25.4 cm", subjects: [subject], language: "English", fetchImpl });
  const page = await planReferencePage({ config, design, catalog, subjectPreviews: [subject], fetchImpl });
  assert.deepEqual(requests, [[`data:image/png;base64,${subject.base64}`], [`data:image/png;base64,${design.base64}`, `data:image/png;base64,${subject.base64}`]]);
  assert.deepEqual(page.blocks.map(block => block.text), ["25.4 cm (10 in)"]);
});
