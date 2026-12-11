import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { Jimp } from "jimp";
import { createReferenceSuiteStore } from "../lib/reference-suite-store.mjs";

let vision, generateReferenceSuite, png, edited;
const edge = 16;
before(async () => {
  png = await new Jimp({ width: edge, height: edge, color: 0x112233ff }).getBuffer("image/png");
  edited = await new Jimp({ width: edge, height: edge, color: 0x223344ff }).getBuffer("image/png");
  const original = globalThis.fetch;
  try {
    // 上游模块在导入时保存 fetch，整个测试只向下面的内存替身发请求。
    globalThis.fetch = (...args) => vision(...args);
    ({ generateReferenceSuite } = await import("../lib/reference-suite-workflow.mjs"));
  } finally { globalThis.fetch = original; }
});

async function fixture(t, count) {
  const root = await mkdtemp(join(tmpdir(), "reference-suite-progress-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createReferenceSuiteStore(root);
  const file = name => ({ filename: name + ".png", mimeType: "image/png", buffer: png, base64: png.toString("base64") });
  const designs = Array.from({ length: count }, (_, i) => file(String(i)));
  const subjects = [file("subject")];
  const set = await store.create({ designs, subjects, params: { targetLanguage: "en", ratio: "1:1", format: "png" } });
  return { store, set, designs, subjects, concurrency: 1, delay: 0, width: edge, height: edge,
    visionConfig: { baseUrl: "https://fixture.invalid/v1", responsesModel: "fixture" },
    gates: { acquireScope() {}, releaseScope() {}, async waitForTurn() { return true; } },
    async waitForSlot() {}, releaseSlot() {}, async generatePage() { return edited; } };
}

const subjectReply = { copy: [], views: ["front"] };
const region = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
const layoutReply = { productVisible: true, subjectIndexes: [0], blocks: [], artDirection: "daylight",
  adaptation: "Replace the product", editRegions: [region], protectedRegions: [] };
const reviewReply = { aligned: true, issues: [] };
const reply = value => Response.json({ output_text: JSON.stringify(value) });
const isReview = args => JSON.parse(args.body).input[0].content[0].text.startsWith("成品核对。");

test("无效批次 ID 与缺少合法批次返回不同的错误码", async t => {
  const { store } = await fixture(t, 1);
  await assert.rejects(store.read("not-a-uuid"), { code: "INVALID_REFERENCE_SUITE_ID" });
  await assert.rejects(store.read("00000000-0000-4000-8000-000000000000"), { code: "ENOENT" });
});

test("在实际等待边界读回共享分析、排队、定位、出图和成品保存阶段", async t => {
  const f = await fixture(t, 2);
  const read = () => f.store.read(f.set.id);
  const observed = [];
  async function observe(where) {
    const set = await read();
    observed.push([where, set.phase, ...set.items.map(item => item.status)]);
  }
  const pageInputs = [];
  let calls = 0;
  vision = async (_url, args) => {
    if (isReview(args)) {
      await observe("核对成品");
      return reply(reviewReply);
    }
    if (++calls === 1) { await observe("主体分析"); return reply(subjectReply); }
    await observe("页排版");
    return reply(layoutReply);
  };
  f.waitForSlot = () => observe("等并发位");
  f.gates.waitForTurn = async () => { await observe("等启动间隔"); return true; };
  f.generatePage = async (layout, { design, subjects }) => {
    pageInputs.push([layout.editRegions, design.filename, subjects[0].image.filename]);
    await observe("等图像");
    if (calls === 3) throw new Error("图片请求失败");
    return edited;
  };
  const finish = f.store.finish;
  f.store.finish = async (...args) => { await observe("写入结果"); return finish(...args); };
  await generateReferenceSuite(f);
  const paddedRegion = { x: 3 / edge, y: 3 / edge, w: 10 / edge, h: 10 / edge };
  assert.deepEqual(pageInputs, [
    [[paddedRegion], "0.png", "subject.png"],
    [[paddedRegion], "1.png", "subject.png"],
  ]);
  assert.deepEqual(observed, [
    ["主体分析", "analyzing_subjects", "queued", "queued"],
    ["等并发位", "processing_pages", "queued", "queued"],
    ["页排版", "processing_pages", "planning", "queued"],
    ["等启动间隔", "processing_pages", "waiting_turn", "queued"],
    ["等图像", "processing_pages", "awaiting_image", "queued"],
    ["核对成品", "processing_pages", "awaiting_image", "queued"],
    ["写入结果", "processing_pages", "finalizing", "queued"],
    ["等并发位", "processing_pages", "completed", "queued"],
    ["页排版", "processing_pages", "completed", "planning"],
    ["等启动间隔", "processing_pages", "completed", "waiting_turn"],
    ["等图像", "processing_pages", "completed", "awaiting_image"],
    ["写入结果", "processing_pages", "completed", "awaiting_image"],
  ]);
  const saved = await read();
  assert.equal(saved.status, "partial_failed");
  assert.deepEqual(saved.items.map(row => row.status), ["completed", "failed"]);
  assert.equal(saved.items[1].error, "图片请求失败");
});

function signal() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test("两页并发等待真实图像，后页先结束时保持顺序、并发上限和活动批次", async t => {
  const f = await fixture(t, 3);
  let analyses = 0, active = 0, peak = 0;
  vision = async (_url, args) => reply(isReview(args) ? reviewReply : ++analyses === 1 ? subjectReply : layoutReply);
  const entered = f.designs.map(signal), images = f.designs.map(signal);
  f.concurrency = 2;
  f.waitForSlot = async () => { peak = Math.max(peak, ++active); };
  f.releaseSlot = () => { active--; };
  f.generatePage = async (_, { design }) => {
    const index = f.designs.indexOf(design);
    entered[index].resolve();
    return images[index].promise;
  };
  const run = generateReferenceSuite(f);
  async function atImage(index) {
    await Promise.race([entered[index].promise, run.then(() => { throw new Error("未进入预期的出图阶段"); })]);
    return f.store.read(f.set.id);
  }
  try {
    await atImage(0);
    const first = await atImage(1);
    assert.deepEqual(first.items.map(item => item.status), ["awaiting_image", "awaiting_image", "queued"]);
    assert.ok(first.items.every(item => !item.imageUrl));
    images[1].resolve(edited);
    const next = await atImage(2);
    assert.deepEqual(next.items.map(item => item.status), ["awaiting_image", "completed", "awaiting_image"]);
    assert.equal(next.status, "generating");
    const late = await f.store.setPageStage(f.set.id, 1, "planning");
    assert.deepEqual(late.items, next.items);
    const duplicate = await f.store.finish(f.set.id, 1, { error: "迟到的失败" });
    assert.deepEqual(duplicate.items, next.items);
    images[2].resolve(edited);
  } finally {
    for (const image of images) image.resolve(edited);
    await run;
  }
  const final = await f.store.read(f.set.id);
  assert.equal(final.status, "completed");
  assert.deepEqual(final.items.map(item => item.status), ["completed", "completed", "completed"]);
  assert.equal(analyses, 4);
  assert.equal(peak, 2);
  assert.equal(active, 0);
});

test("共享分析失败一次结束整批，期间没有逐页阶段写入", async t => {
  const f = await fixture(t, 20);
  const phase = t.mock.method(f.store, "setPhase");
  const page = t.mock.method(f.store, "setPageStage");
  const finish = t.mock.method(f.store, "finish");
  const fail = t.mock.method(f.store, "failUnfinished");
  const slot = t.mock.method(f, "waitForSlot");
  const release = t.mock.method(f.gates, "releaseScope");
  vision = async () => reply({ invalid: true });
  await generateReferenceSuite(f);
  const [saved] = await f.store.list();
  assert.equal(saved.status, "failed");
  assert.equal(saved.phase, undefined);
  assert.ok(saved.items.every(item => item.status === "failed" && item.error.includes("主体分析")));
  assert.equal(phase.mock.callCount(), 1);
  assert.equal(fail.mock.callCount(), 1);
  assert.equal(page.mock.callCount() + finish.mock.callCount() + slot.mock.callCount(), 0);
  assert.equal(release.mock.callCount(), 1);
});

test("等待进度落盘时收到致命错误，后续页面不发出图请求", async t => {
  const f = await fixture(t, 4);
  f.concurrency = 2;
  let calls = 0;
  vision = async () => reply(++calls === 1 ? subjectReply : layoutReply);
  const secondReady = signal(), failed = signal(), sent = [];
  const write = f.store.setPageStage, finish = f.store.finish;
  f.store.setPageStage = async (id, index, stage) => {
    const saved = await write(id, index, stage);
    if (index === 1 && stage === "awaiting_image") {
      secondReady.resolve();
      await failed.promise;
    }
    return saved;
  };
  f.store.finish = async (id, index, result) => {
    const saved = await finish(id, index, result);
    if (index === 0) failed.resolve();
    return saved;
  };
  f.generatePage = async (_, { design }) => {
    sent.push(design.filename);
    await secondReady.promise;
    throw new Error("HTTP 401");
  };
  await generateReferenceSuite(f);
  const saved = await f.store.read(f.set.id);
  assert.equal(saved.status, "failed");
  assert.ok(saved.items.every(item => item.status === "failed" && item.error === "HTTP 401"));
  assert.deepEqual(sent, ["0.png"]);
});
