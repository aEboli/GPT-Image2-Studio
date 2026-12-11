import assert from "node:assert/strict";
import test from "node:test";
import { mountView } from "../lib/views/reference-suite-view.mjs";

const generateView = "reference-suite";
const recordsView = "reference-suite-record";
const flush = () => new Promise(setImmediate);

class Element {
  children = [];
  dataset = {};
  style = {};
  classList = { toggle() {}, add() {}, remove() {} };
  value = "";
  label = "";
  get textContent() { return this.label + this.children.map(child => child.textContent).join(" "); }
  set textContent(value) { this.replaceChildren(); this.label = value; }
  append(...nodes) { for (const child of nodes) this.insertBefore(child, null); }
  prepend(child) { if (child !== this.children[0]) this.insertBefore(child, this.children[0]); }
  replaceChildren(...nodes) { for (const child of [...this.children]) child.remove(); this.label = ""; this.append(...nodes); }
  insertBefore(child, before) {
    child.remove();
    child.parent = this;
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter(child => child !== this);
    this.parent = null;
  }
  setAttribute() {}
  addEventListener() {}
  removeEventListener() {}
}

function mount(t, view, fetch) {
  const form = new Element(), results = new Element(), detail = new Element(), list = new Element();
  const controls = new Map();
  form.querySelector = selector => {
    if (!controls.has(selector)) controls.set(selector, new Element());
    return controls.get(selector);
  };
  form.querySelectorAll = () => [];
  form.elements = Object.fromEntries(["targetLanguage", "ratio", "size", "format", "facts"].map(key => [key, new Element()]));
  const elements = { referenceSuiteForm: form, referenceSuiteResults: results, referenceSuiteDetail: detail, referenceSuiteSets: list };
  const globals = { document: { createElement: () => new Element(), getElementById: id => elements[id] },
    Option: Element, sessionStorage: { getItem: () => "current" }, fetch };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key]; });
  }
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = { activeView: view };
  const opened = [];
  const controller = mountView({ view, state, renderSizeOptions() {}, getVisibleRatios: () => [{ value: "1:1" }], openLightbox: (...args) => opened.push(args) });
  t.after(() => controller.deactivate());
  async function tick() { t.mock.timers.tick(30000); await flush(); }
  return { controller, state, root: view === generateView ? results : detail, list, tick, opened };
}

function record(status = "generating", items = [{ status: "queued" }]) {
  return { id: "current", status, createdAt: "2026-11-20T00:00:00Z", params: { ratio: "1:1", format: "png", size: "1K", targetLanguage: "en" },
    designs: items.map(() => ({ url: "/design.png", name: "design" })), subjects: [{ url: "/subject.png", name: "subject" }], items };
}
const respond = (view, set) => Response.json(view === generateView ? { set } : { sets: [set] });

for (const view of [generateView, recordsView]) {
  test(view + " 一次 GET 失败后自动恢复，终态停止轮询", async t => {
    const calls = [];
    const h = mount(t, view, async (url, options) => {
      calls.push([url, options.method || "GET"]);
      if (calls.length === 1) return respond(view, record());
      if (calls.length === 2) return Response.json({ message: "暂时无法读取" }, { status: 503 });
      return respond(view, record("completed", [{ status: "completed", imageUrl: "/result.png" }]));
    });
    h.controller.activate();
    await flush();
    const snapshot = h.root.textContent;
    await h.tick();
    assert.equal(calls.length, 2);
    assert.ok(h.root.textContent.includes(snapshot));
    assert.match(h.root.textContent, /自动重试/);
    await h.tick();
    assert.equal(calls.length, 3);
    assert.match(h.root.textContent, /已完成/);
    assert.doesNotMatch(h.root.textContent, /暂时无法读取|重试/);
    await h.tick();
    assert.equal(calls.length, 3);
    assert.ok(calls.every(([, method]) => method === "GET"));
  });

  test(view + " 切走时停止刷新，返回时忽略前一次 GET 的迟到响应", async t => {
    let calls = 0, rejectOld;
    const h = mount(t, view, async () => {
      if (++calls === 1) return respond(view, record());
      if (calls === 2) return new Promise((_, reject) => { rejectOld = reject; });
      return respond(view, record("partial_failed", [{ status: "completed", imageUrl: "/result.png" }, { status: "failed", error: "第二页出错" }]));
    });
    h.controller.activate();
    await flush();
    h.state.activeView = "studio";
    await h.tick();
    assert.equal(calls, 1);
    h.state.activeView = view;
    h.controller.activate();
    h.state.activeView = "studio";
    h.state.activeView = view;
    h.controller.activate();
    await flush();
    rejectOld(new Error("过期的响应"));
    await flush();
    await h.tick();
    assert.equal(calls, 3);
    assert.equal(h.root.children[0].textContent, "部分失败 · 2 张 · 成功 1 · 失败 1");
    assert.match(h.root.textContent, /失败 · 第二页出错/);
    assert.doesNotMatch(h.root.textContent, /过期|重试/);
  });
}

test("记录明细区分共享分析、新队列、页内阶段和没有阶段数据的旧批次", async t => {
  let set = record("generating", [{ status: "queued" }, { status: "completed", imageUrl: "/result.png" }]);
  const h = mount(t, recordsView, () => respond(recordsView, set));
  await h.controller.activate();
  assert.equal(h.root.children[0].textContent, "生成中 · 2 张 · 成功 1 · 处理中（阶段未记录） 1");
  assert.doesNotMatch(h.root.textContent, /排队|正在分析|等待图像返回/);
  set = { ...record("generating", [{ status: "queued" }, { status: "queued" }]), phase: "analyzing_subjects" };
  await h.tick();
  assert.match(h.root.textContent, /正在分析主体（整批共用）/);
  assert.match(h.root.textContent, /正在分析主体/);
  set = { ...record("generating", ["queued", "planning", "waiting_turn", "awaiting_image", "finalizing", "completed", "failed"]
    .map(status => ({ status, imageUrl: status === "completed" ? "/result.png" : "" }))), phase: "processing_pages" };
  await h.tick();
  assert.equal(h.root.children[0].textContent, "生成中 · 7 张 · 成功 1 · 失败 1 · 等待 2 · 处理中 3");
  for (const label of ["排队中", "正在定位替换区域", "排队等待出图", "等待图像返回", "正在保存成品"]) {
    assert.ok(h.root.textContent.includes(label), label);
  }
  set = { ...record("generating", [{ status: "queued" }, { status: "compositing" }]), phase: "processing_pages" };
  await h.tick();
  assert.equal(h.root.children[0].textContent, "生成中 · 2 张 · 等待 1 · 处理中 1");
  assert.match(h.root.textContent, /正在合成/);
});

test("初次读取断网从同一批次恢复，已删除记录停止重试", async t => {
  const urls = [];
  const h = mount(t, generateView, async url => {
    urls.push(url);
    if (urls.length === 1) throw new TypeError("网络断开");
    if (urls.length === 2) return respond(generateView, { ...record(), phase: "queued" });
    return new Response("Not Found", { status: 404 });
  });
  h.controller.activate();
  await flush();
  assert.match(h.root.textContent, /网络断开.*自动重试/);
  await h.tick();
  assert.match(h.root.textContent, /排队中/);
  assert.doesNotMatch(h.root.textContent, /网络断开|重试/);
  await h.tick();
  await h.tick();
  assert.deepEqual(urls, Array(3).fill("/api/reference-suite/sets?id=current"));
  assert.match(h.root.textContent, /404/);
  assert.doesNotMatch(h.root.textContent, /重试/);
});

for (const status of [400, 401, 403, 404, 408, 422, 429, 500, 503]) {
  test("详情 GET " + status + " 按错误分类决定重试", async t => {
    let calls = 0;
    const h = mount(t, generateView, async () => {
      if (++calls === 1) return new Response("bad response", { status });
      return respond(generateView, record("completed", [{ status: "completed", imageUrl: "/result.png" }]));
    });
    h.controller.activate();
    await flush();
    const retry = [408, 429, 500, 503].includes(status);
    assert.equal(h.root.textContent.includes("自动重试"), retry);
    await h.tick();
    await h.tick();
    assert.equal(calls, retry ? 2 : 1);
  });
}

test("HTTP 200 返回无效 JSON 时报告响应格式错误并停止轮询", async t => {
  let calls = 0;
  const h = mount(t, generateView, async () => { calls++; return new Response("invalid"); });
  h.controller.activate();
  await flush();
  await h.tick();
  assert.equal(calls, 1);
  assert.match(h.root.textContent, /响应格式无效/);
  assert.doesNotMatch(h.root.textContent, /重试/);
});

test("只有一页时仅在页面显示具体阶段，多页同一分类只显示一次张数", async t => {
  let set = { ...record("generating", [{ status: "awaiting_image" }]), phase: "processing_pages" };
  const h = mount(t, generateView, () => respond(generateView, set));
  h.controller.activate();
  await flush();
  assert.equal(h.root.children[0].textContent, "1 张");
  assert.equal(h.root.textContent.split("等待图像返回").length, 2);
  set = { ...record("generating", [{ status: "queued" }, { status: "queued" }]), phase: "processing_pages" };
  await h.tick();
  assert.equal(h.root.children[0].textContent, "等待 2 张");
});

test("记录列表恢复后保留先前选中的批次", async t => {
  const first = { ...record(), facts: "甲批资料" }, second = { ...record(), id: "second", facts: "乙批资料" };
  let calls = 0;
  const h = mount(t, recordsView, async () => {
    if (++calls === 2) throw new TypeError("网络中断");
    return Response.json({ sets: calls === 1 ? [first, second] : [second, first] });
  });
  await h.controller.activate();
  const selected = h.list.children[1];
  selected.onclick();
  await h.tick();
  assert.match(h.root.textContent, /乙批资料/);
  await h.tick();
  assert.equal(h.list.children[0], selected);
  assert.match(h.root.textContent, /乙批资料/);
  assert.doesNotMatch(h.root.textContent, /甲批资料|重试/);
});

test("轮询保留成品和动画节点，新增结果通过同批次灯箱查看", async t => {
  const items = [{ status: "completed", imageUrl: "/page-1.png" }, { status: "planning" }, { status: "queued" }];
  let set = { ...record("generating", items), phase: "processing_pages" };
  const h = mount(t, generateView, () => respond(generateView, set));
  await h.controller.activate();
  const grid = h.root.children.at(-1);
  const image = grid.children[0].children[0].children[0];
  const loading = grid.children[1].children[0].children[0];
  assert.equal(loading.dataset.generationLoadingStage, "connecting");
  items[1] = { status: "awaiting_image" };
  items[2] = { status: "completed", imageUrl: "/page-3.png" };
  await h.tick();
  assert.equal(grid.children[0].children[0].children[0], image);
  assert.equal(grid.children[1].children[0].children[0], loading);
  assert.equal(loading.dataset.generationLoadingStage, "generating");
  image.onclick();
  assert.equal(h.opened[0][0].imageUrl, "/page-1.png");
  assert.deepEqual(h.opened[0][1].items.map(item => item.imageUrl), ["/page-1.png", "/page-3.png"]);
  set = { ...set, status: "partial_failed", items: [items[0], { status: "failed", error: "请求超时" }, items[2]] };
  await h.tick();
  assert.equal(loading.__generationLoadingNodes.active, false);
  assert.match(h.root.textContent, /成功 2 · 失败 1/);
});
