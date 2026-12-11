import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Jimp, PNGColorType } from "jimp";

const localFetch = globalThis.fetch;
const fixtureBase = "http://reference-route.invalid/v1";
const subjectBox = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
const copyBox = { x: 0, y: 0, w: 0.5, h: 0.1 };
const images = [];
const modelPages = new Map();
const pagePlans = new Map();
const requests = [];
let candidateReviews = [];
let pageSize = [1024, 1024];
let root, studio, endpoint;

// Intercept upstream fetch before the Studio modules capture it. Only the client
// entering the isolated HTTP handler uses the original loopback transport.
async function upstream(url, init) {
  if (!String(url).startsWith(fixtureBase + "/")) throw new Error("测试拒绝访问其他上游");
  const path = String(url).slice(fixtureBase.length);
  const body = init.body instanceof FormData ? init.body : JSON.parse(init.body);
  requests.push({ path, body, clientRequestId: new Headers(init.headers).get("X-Client-Request-Id") });
  if (body instanceof FormData && body.get("model") === "single-image-only" &&
      body.getAll("image[]").length + body.getAll("image").length > 1) {
    return Response.json({ error: { message: "image file is required" } }, { status: 400 });
  }
  if (body.input && !body.tools || body.messages && body.stream) {
    const parts = (body.input || body.messages)[0].content;
    if (parts[0].text.includes("成品核对")) {
      return Response.json({ output_text: JSON.stringify({ aligned: true, issues: [], ...candidateReviews.shift() }) });
    }
    const imagePart = parts.find(p => p.type === "input_image" || p.type === "image_url");
    const pageInput = (imagePart.image_url.url || imagePart.image_url).split(",")[1];
    const layout = { productVisible: pageInput !== images[1], subjectIndexes: [1, 0],
      artDirection: "soft daylight", adaptation: "Match the subject to the original scene",
      editRegions: [subjectBox], protectedRegions: [],
      blocks: [{ ...copyBox, sourceText: "Original title", kind: "copy", index: 0, style: "bold white first line and green second line" }],
      ...pagePlans.get(pageInput) };
    const plan = [images[0], images[1]].includes(pageInput) ? layout : {
      copy: [{ text: "Titre", language: "fr", kind: "fact", evidence: "Titre" }],
      views: ["front", "side"], photoDimensions: [],
    };
    return Response.json({ output_text: JSON.stringify(plan) });
  }
  if (body.tools) {
    const payload = { type: "response.completed", response: { status: "completed", output: [{ type: "image_generation_call", result: images[4] }] } };
    return new Response("data: " + JSON.stringify(payload) + "\n\n", { headers: { "Content-Type": "text/event-stream" } });
  }
  if (body instanceof FormData) {
    const design = body.get("image[]") || body.get("image");
    const canvas = await Jimp.read(Buffer.from(await design.arrayBuffer()));
    const input = canvas.getPixelColor(0, 0) === 0x00cc00ff ? images[1] : images[0];
    const output = pageSize[0] === pageSize[1] ? modelPages.get(input) : await new Jimp({
      width: pageSize[0], height: pageSize[1], color: 0x406080ff,
    }).getBuffer("image/png");
    return Response.json({ data: [{ b64_json: output.toString("base64") }] });
  }
  return Response.json({ data: [{ b64_json: images[4] }] });
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "reference-suite-route-"));
  Object.assign(process.env, { VERCEL_REGION: "test", IMAGE_STUDIO_OUTPUT_DIR: root,
    IMAGE_STUDIO_LOCAL_DATA_DIR: root, IMAGE_STUDIO_MOCK_IMAGE_GENERATION: "0" });
  globalThis.fetch = upstream;
  const { default: handler } = await import("../server.mjs");
  studio = createServer(handler);
  await new Promise(resolve => studio.listen(0, "127.0.0.1", resolve));
  endpoint = "http://127.0.0.1:" + studio.address().port + "/api/reference-suite/";
  for (const color of [0xcc0000ff, 0x00cc00ff, 0x0000ccff, 0xcccc00ff, 0xffffffff, 0x343444ff, 0x454555ff, 0x565666ff, 0x676777ff]) {
    images.push((await new Jimp({ width: 4, height: 4, color }).getBuffer("image/png")).toString("base64"));
  }
  for (const [index, color] of [0x406080ff, 0xd0a080ff].entries()) {
    const page = new Jimp({ width: 1024, height: 1024, color });
    page.scan(0, 768, 1024, 256, (x, y) => page.setPixelColor(0x303030ff, x, y));
    // RGB 与默认 RGBA 编码解码为相同像素，可用哈希识别多余的重编码。
    modelPages.set(images[index], await page.getBuffer("image/png", { colorType: PNGColorType.COLOR }));
  }
});

after(async () => {
  globalThis.fetch = localFetch;
  if (studio) await new Promise(resolve => studio.close(resolve));
  if (root) await rm(root, { recursive: true, force: true });
});

function makeForm(extra = {}, designInputs = [images[0]], subjectInputs = images.slice(2, 4)) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ imageRoute: "b", targetLanguage: "fr", facts: "Titre",
    baseUrl: fixtureBase, apiKey: "fixture-key", responsesModel: "fixture-vision",
    directImageBaseUrl: fixtureBase, directImageApiKey: "fixture-image-key", directImageEndpointPath: "images/edits",
    directImageModel: "gpt-image-2.5-sunburst", directImageModelMappings: '[{"source":"gpt-image-2.5-sunburst","target":"mapped-image"}]',
    directTextBaseUrl: fixtureBase, directTextApiKey: "fixture-vision-key", directTextModel: "fixture-vision",
    generationStartDelayMs: "200", ...extra })) form.set(key, value);
  for (const [role, inputs] of [["designs", designInputs], ["subjects", subjectInputs]]) {
    for (const [i, data] of inputs.entries()) form.append(role, new Blob([Buffer.from(data, "base64")], { type: "image/png" }), role + i + ".png");
  }
  return form;
}

async function submit(form) {
  requests.length = 0;
  const response = await localFetch(endpoint + "generate", { method: "POST", body: form });
  return { status: response.status, ...await response.json() };
}

test("进度读取区分无效编号、记录不存在和可重试的清单错误", async () => {
  const id = "00112233-4455-4677-8899-aabbccddeeff";
  const folder = join(root, "json", "reference-suites", id);
  const get = key => localFetch(endpoint + "sets?id=" + key);
  assert.equal((await get("invalid")).status, 400);
  assert.equal((await get(id)).status, 404);
  await mkdir(folder, { recursive: true });
  try {
    await writeFile(join(folder, "record.json"), "{", "utf8");
    assert.equal((await get(id)).status, 503);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("默认保留原文，逐页发送完整主体素材并拒绝没有可替换主体的页面", async () => {
  const form = makeForm({}, images.slice(0, 2));
  form.delete("targetLanguage");
  const { status, set } = await submit(form);
  assert.equal(status, 200);
  assert.equal(set.params.targetLanguage, "original");
  assert.equal(set.status, "partial_failed");
  assert.deepEqual(set.items.map(item => item.status), ["completed", "failed"]);
  assert.match(set.items[1].error, /主体/);
  const [edit, extra] = requests.filter(({ body }) => body instanceof FormData);
  assert.equal(extra, undefined);
  const [, ...photos] = imageFiles(edit.body);
  assert.deepEqual(await Promise.all(photos.map(base64)), [images[3], images[2]]);
  const saved = await Jimp.read(await getSavedPage(set.items[0]));
  assert.equal(saved.getPixelColor(200, 50), 0xcc0000ff);
  assert.equal(saved.getPixelColor(512, 512), 0x406080ff);
});

test("参考图生图的分辨率优先于高级参数尺寸，并保存 WebP", async () => {
  const { status, set } = await submit(makeForm({ format: "webp", size: "1024x1024", imageOptions: '{"size":"2048x2048"}' }));
  assert.equal(status, 200);
  assert.equal(set.status, "completed");
  const edit = requests.find(request => request.body instanceof FormData);
  assert.equal(edit.body.get("size"), "1024x1024");
  assert.equal(edit.body.get("output_format"), "webp");
  assert.equal(set.params.size, "1024x1024");
  const response = await localFetch(new URL(set.items[0].imageUrl, endpoint));
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(8, 12).toString(), "WEBP");
});

test("通道可带齐所有主体图时不会因视角索引错误丢失素材", async () => {
  pagePlans.set(images[0], { subjectIndexes: [2, 3] });
  try {
    const { set } = await submit(makeForm());
    assert.equal(set.status, "completed", set.items[0].error);
    const edit = requests.find(({ body }) => body instanceof FormData);
    const photos = imageFiles(edit.body).slice(1);
    assert.deepEqual(await Promise.all(photos.map(base64)), images.slice(2, 4));
  } finally { pagePlans.delete(images[0]); }
});

async function getSavedPage(item) {
  assert.ok(item.imageUrl, item.error);
  return readFile(join(root, item.imageUrl.slice("/output/".length)));
}

const imageFiles = body => [...body.entries()].filter(([key]) => key === "image[]" || key === "image").map(([, file]) => file);
const base64 = async file => Buffer.from(await file.arrayBuffer()).toString("base64");
const textOf = body => body.input?.[0].content[0].text || "";
const visionImages = body => body.input[0].content.filter(part => part.type === "input_image").map(part => part.image_url.split(",")[1]);

test("直连为每张参考带齐主体图、按原顺序保存参数与参考原图", async () => {
  pagePlans.set(images[1], { productVisible: true, subjectIndexes: [0], adaptation: "Use the front view for this page" });
  try {
    const { status, set } = await submit(makeForm({}, images.slice(0, 2)));
    assert.equal(status, 200);
    assert.equal(set.status, "completed");
    const edits = requests.filter(r => r.body instanceof FormData);
    assert.equal(edits.length, 2);
    assert.equal(new Set(edits.map(edit => edit.clientRequestId)).size, 2);
    for (const [i, { path, body }] of edits.entries()) {
      assert.equal(path, "/images/edits");
      assert.equal(body.get("model"), "mapped-image");
      const [canvas, ...subjects] = imageFiles(body);
      const page = await Jimp.read(Buffer.from(await canvas.arrayBuffer()));
      assert.equal(page.getPixelColor(2, 2), i ? 0x00cc00ff : 0xcc0000ff);
      assert.deepEqual(await Promise.all(subjects.map(base64)), i ? [images[2], images[3]] : [images[3], images[2]]);
      assert.match(body.get("prompt"), new RegExp("Image 2: subject photo " + (i ? 0 : 1) + ", selected"));
      if (i) assert.match(body.get("prompt"), /Image 3: subject photo 1, supplemental evidence/);
      assert.match(body.get("prompt"), /French/);
      assert.match(body.get("prompt"), /soft daylight/);
      assert.match(body.get("prompt"), /Local edit bounds/);
      assert.match(body.get("prompt"), /\bTitre\b/);
      assert.equal(Buffer.from(await (await localFetch(new URL(set.designs[i].url, endpoint))).arrayBuffer()).toString("base64"), images[i]);
    }
    const refreshed = await (await localFetch(endpoint + "sets?id=" + set.id)).json();
    assert.deepEqual(refreshed.set.items.map(item => item.subjectIndex), [1, 0]);
    assert.deepEqual(refreshed.set.items.map(item => item.index), [0, 1]);
    assert.deepEqual(refreshed.set.params, { targetLanguage: "fr", format: "png", ratio: "1:1", size: set.params.size,
      imageRoute: "b", imageModel: "mapped-image" });
  } finally { pagePlans.delete(images[1]); }
});

for (const [format, side] of [["jpg", 1024], ["png", 1536]]) {
  test("核对无损回填后保存 " + side + "×" + side + " " + format, async () => {
    const { status, set } = await submit(makeForm({ format, size: side + "x" + side }));
    assert.equal(status, 200);
    assert.equal(set.status, "completed");
    const [page, candidate] = await Promise.all([
      Jimp.read(await getSavedPage(set.items[0])),
      Jimp.read(Buffer.from(visionImages(requests.find(({ body }) => textOf(body).includes("成品核对")).body)[1], "base64")),
    ]);
    assert.equal(page.mime, format === "jpg" ? "image/jpeg" : "image/png");
    assert.deepEqual([page.width, page.height], [side, side]);
    assert.equal(candidate.mime, "image/png");
    assert.equal(candidate.getPixelColor(16, candidate.height - 32), 0xcc0000ff);
    assert.equal(candidate.getPixelColor(Math.floor(candidate.width / 2), Math.floor(candidate.height / 2)), 0x406080ff);
    if (format === "jpg") {
      const pixel = page.getPixelColor(16, page.height - 32);
      assert.ok((pixel >>> 24) >= 200 && ((pixel >>> 16) & 255) < 4 && ((pixel >>> 8) & 255) < 4);
    } else assert.equal(page.getPixelColor(16, page.height - 32), 0xcc0000ff);
  });
}

test("网关拒绝两种多图字段后，结束该页且不发第三个单图请求", async () => {
  const { set } = await submit(makeForm({ directImageEndpointPath: "images/generations", directImageModel: "single-image-only" }));
  assert.equal(set.status, "failed");
  assert.match(set.items[0].error, /多张参考图/);
  assert.equal(set.items[0].imageUrl, undefined);
  const edits = requests.filter(r => r.body instanceof FormData);
  assert.deepEqual(edits.map(({ path, body }) => [path, body.getAll("image[]").length, body.getAll("image").length]), [
    ["/images/edits", 3, 0], ["/images/edits", 0, 3],
  ]);
  assert.match(edits[0].clientRequestId, /^[a-f\d-]{36}-1$/);
  assert.equal(edits[1].clientRequestId, edits[0].clientRequestId.replace(/-1$/, "-2"));
  assert.equal(requests.length, 4);
});

test("显式目标语言只加入原有文字槽，分格和前景保留底稿像素", async () => {
  const divider = { x: 0.49, y: 0.25, w: 0.02, h: 0.5 };
  pagePlans.set(images[0], { protectedRegions: [divider] });
  try {
    const { set } = await submit(makeForm());
    assert.equal(set.status, "completed");
    const edit = requests.find(({ body }) => body instanceof FormData);
    assert.match(edit.body.get("prompt"), /bold white first line and green second line/);
    const maskFile = edit.body.get("mask");
    assert.equal(maskFile.type, "image/png");
    const mask = await Jimp.read(Buffer.from(await maskFile.arrayBuffer()));
    const canvas = await Jimp.read(Buffer.from(await imageFiles(edit.body)[0].arrayBuffer()));
    assert.deepEqual([mask.width, mask.height], [canvas.width, canvas.height]);
    assert.equal(mask.getPixelColor(256, 48) & 255, 0);
    assert.equal(mask.getPixelColor(512, 486) & 255, 255);
    assert.equal(mask.getPixelColor(380, 486) & 255, 0);
    assert.equal(mask.getPixelColor(800, 48) & 255, 255);
    const reviewed = Buffer.from(visionImages(requests.find(({ body }) => textOf(body).includes("成品核对")).body)[1], "base64");
    const saved = await getSavedPage(set.items[0]);
    const page = await Jimp.read(saved);
    assert.equal(page.getPixelColor(256, 48), 0x406080ff);
    assert.equal(page.getPixelColor(512, 486), 0xcc0000ff);
    assert.equal(page.getPixelColor(380, 486), 0x406080ff);
    assert.equal(page.getPixelColor(800, 48), 0xcc0000ff);
    assert.deepEqual((await Jimp.read(reviewed)).bitmap.data, page.bitmap.data);
  } finally { pagePlans.delete(images[0]); }
});

test("竖向画幅为完整参考留边，并在适配后的坐标回填", async () => {
  pageSize = [1024, 1536];
  const prop = { points: [{ x: .42, y: .3 }, { x: .55, y: .4 }, { x: .42, y: .5 }, { x: .3, y: .4 }] };
  pagePlans.set(images[0], { protectedRegions: [prop] });
  try {
    const { set } = await submit(makeForm({ ratio: "2:3", size: "1024x1536" }));
    assert.equal(set.status, "completed", set.items[0].error);
    const [{ body }] = requests.filter(({ body }) => body instanceof FormData);
    const [original] = imageFiles(body);
    const page = await Jimp.read(await getSavedPage(set.items[0]));
    assert.deepEqual([page.width, page.height], pageSize);
    assert.equal(page.getPixelColor(4, 0), 0xffffffff);
    assert.equal(page.getPixelColor(800, 256), 0xcc0000ff);
    assert.equal(page.getPixelColor(1023, 1279), 0xcc0000ff);
    assert.equal(page.getPixelColor(1023, 1280), 0xffffffff);
    assert.equal(page.getPixelColor(512, 768), 0x406080ff);
    assert.equal(page.getPixelColor(500, 464), 0xcc0000ff);
    assert.equal(page.getPixelColor(440, 660), 0xcc0000ff); // 斜放道具的像素沿用底稿。
    assert.equal(page.getPixelColor(370, 605), 0x406080ff); // 道具外接矩形内的旧主体仍然替换。
    assert.equal((await Jimp.read(Buffer.from(await original.arrayBuffer()))).getPixelColor(512, 768), 0xcc0000ff);
  } finally { pageSize = [1024, 1024]; pagePlans.delete(images[0]); }
});

test("核对发现分格偏差时从同一底稿局部补画，仍不通过只记录本页失败", async () => {
  const issue = "Restore the visible cuff detail inside the lower-middle panel.";
  for (const repaired of [true, false]) {
    candidateReviews = [{ issues: [issue], recompose: true }, { issues: repaired ? [] : [issue] }];
    const { set } = await submit(makeForm());
    assert.equal(set.status, repaired ? "completed" : "failed");
    const edits = requests.filter(({ body }) => body instanceof FormData);
    assert.equal(edits.length, 2);
    assert.equal(new Set(edits.map(edit => edit.clientRequestId)).size, 2);
    const [first, second] = edits.map(({ body }) => body.get("prompt"));
    assert.match(first, /Local edit bounds/);
    assert.doesNotMatch(first, /Restore the visible cuff/);
    assert.match(second, /Local edit bounds/);
    assert.ok(second.includes(issue));
    assert.deepEqual(await Promise.all(imageFiles(edits[0].body).map(base64)), await Promise.all(imageFiles(edits[1].body).map(base64)));
    assert.equal(await base64(edits[0].body.get("mask")), await base64(edits[1].body.get("mask")));
    assert.deepEqual(await Promise.all(imageFiles(edits[1].body).slice(1).map(base64)), [images[3], images[2]]);
    const replies = requests.filter(({ body }) => textOf(body).includes("成品核对"));
    assert.equal(replies.length, 2);
    assert.equal(visionImages(replies[0].body).length, 5);
    if (repaired) assert.equal((await Jimp.read(await getSavedPage(set.items[0]))).getPixelColor(512, 800), 0xcc0000ff);
    else assert.match(set.items[0].error, /成品核对未通过/);
  }
});

test("成品核对返回无效结构时复查同一候选图，持续无效则单页失败", async () => {
  const malformed = { issues: [{ detail: "Missing visible cuff" }] };
  for (const recovered of [true, false]) {
    candidateReviews = [malformed, recovered ? {} : malformed];
    const { set } = await submit(makeForm());
    assert.equal(set.status, recovered ? "completed" : "failed");
    assert.equal(requests.filter(({ body }) => body instanceof FormData).length, 1);
    const reviews = requests.filter(({ body }) => textOf(body).includes("成品核对"));
    assert.equal(reviews.length, 2);
    assert.deepEqual(visionImages(reviews[1].body), visionImages(reviews[0].body));
    assert.match(textOf(reviews[1].body), /重新核对同一组图/);
    if (!recovered) assert.match(set.items[0].error, /未返回可读取的成品核对结果/);
  }
});

test("遗漏边缘可从同一候选补齐，远处背景和固定标识仍使用底稿", async () => {
  const issue = "Restore the old cuff remnant along the right edge.";
  const near = { x: .734375, y: .375, w: .0625, h: .25 };
  const far = { x: .90625, y: .375, w: .0625, h: .25 };
  const fixed = { x: .7578125, y: .46875, w: .015625, h: .0625 };
  pagePlans.set(images[0], { protectedRegions: [fixed] });
  candidateReviews = [{ issues: [issue], repairRegions: [near, far] }, { issues: [] }];
  try {
    const { set } = await submit(makeForm());
    assert.equal(set.status, "completed", set.items[0].error);
    const edits = requests.filter(({ body }) => body instanceof FormData);
    assert.equal(edits.length, 1);
    const reviews = requests.filter(({ body }) => textOf(body).includes("成品核对"));
    assert.equal(reviews.length, 2);
    assert.equal(visionImages(reviews[0].body)[2], visionImages(reviews[1].body)[2]);
    assert.ok(textOf(reviews[1].body).includes(JSON.stringify(near)));
    assert.ok(!textOf(reviews[1].body).includes(JSON.stringify(far)));
    const page = await Jimp.read(await getSavedPage(set.items[0]));
    assert.equal(page.getPixelColor(795, 440), 0x406080ff);
    assert.equal(page.getPixelColor(780, 512), 0xcc0000ff);
    assert.equal(page.getPixelColor(944, 512), 0xcc0000ff);
  } finally { pagePlans.delete(images[0]); candidateReviews = []; }
});

test("候选画幅或可见位置无法对齐时不保存整页", async () => {
  try {
    pageSize = [1024, 512];
    const wrongAspect = await submit(makeForm());
    assert.equal(wrongAspect.set.status, "failed");
    assert.match(wrongAspect.set.items[0].error, /画幅.*无法对齐/);
    assert.equal(wrongAspect.set.items[0].imageUrl, undefined);
    assert.equal(requests.filter(({ body }) => textOf(body).includes("成品核对")).length, 0);
    pageSize = [1024, 1024];
    const misaligned = { aligned: false, issues: ["Camera moved to the right."],
      repairRegions: [{ x: .1, y: .3, w: .3, h: .5 }] };
    for (const recovered of [true, false]) {
      candidateReviews = [misaligned, recovered ? {} : misaligned];
      const { set } = await submit(makeForm());
      const edits = requests.filter(({ body }) => body instanceof FormData);
      assert.equal(edits.length, 2);
      for (const field of ["image[]", "image"]) {
        const canvas = edits.map(({ body }) => body.getAll(field)[0]);
        if (canvas[0]) assert.deepEqual(await canvas[0].arrayBuffer(), await canvas[1].arrayBuffer());
      }
      assert.match(edits[1].body.get("prompt"), /Camera moved to the right/);
      assert.doesNotMatch(edits[1].body.get("prompt"), /"x":0\.1,"y":0\.3/);
      assert.equal(set.status, recovered ? "completed" : "failed");
      if (recovered) assert.ok(set.items[0].imageUrl);
      else {
        assert.match(set.items[0].error, /取景.*无法对齐/);
        assert.equal(set.items[0].imageUrl, undefined);
      }
    }
  } finally { pageSize = [1024, 1024]; candidateReviews = []; }
});

test("Grok 为底稿留一个位置，并按页发送分析选出的主体视角", async () => {
  const subjectInputs = [images[2], images[3], ...images.slice(5)];
  const route = { imageRoute: "d", grokBaseUrl: fixtureBase, grokApiKey: "fixture-key", grokImageModel: "grok-fixture" };
  pagePlans.set(images[0], { subjectIndexes: [4, 1, 3, 5] });
  pagePlans.set(images[1], { productVisible: true, subjectIndexes: [0, 1, 2, 3, 4] });
  try {
    const { set } = await submit(makeForm(route, images.slice(0, 2), subjectInputs));
    assert.equal(set.status, "partial_failed");
    assert.equal(set.items[0].status, "completed", set.items[0].error);
    assert.match(set.items[1].error, /上限.*主体视角/);
    const calls = requests.filter(({ body }) => body.images);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.images.slice(1).map(part => part.url.split(",")[1]), [4, 1, 3, 5].map(index => subjectInputs[index]));
    const planning = requests.find(({ body }) => textOf(body).includes("逐页定位主体替换"));
    assert.equal(visionImages(planning.body).length, 7);
    assert.match(textOf(planning.body), /最多可带 4 张主体照/);
  } finally { pagePlans.clear(); }
});

test("Responses、模型协议和 Grok 沿用工作室各自的带图请求", async () => {
  for (const [route, extra] of [
    ["a", { imageToolModel: "gpt-image-2" }],
    ["c", { protocolBaseUrl: fixtureBase, protocolApiKey: "fixture-key", protocolImageModel: "gemini-fixture-image" }],
    ["d", { grokBaseUrl: fixtureBase, grokApiKey: "fixture-key", grokImageModel: "grok-fixture" }],
  ]) {
    const { set } = await submit(makeForm({ ...extra, imageRoute: route }));
    assert.equal(set.status, "completed", route);
    assert.equal(requests.length, 4);
    const { path, body } = requests[2];
    assert.equal(set.params.imageRoute, route);
    assert.equal(set.params.imageModel, route === "a" ? body.tools[0].model : body.model);
    let data;
    if (route === "a") {
      assert.equal(path, "/responses");
      data = body.input[0].content.filter(p => p.type === "input_image").map(p => p.image_url.split(",")[1]);
    } else if (route === "c") {
      assert.equal(path, "/images/generations");
      data = body.contents[0].parts.filter(p => p.inline_data).map(p => p.inline_data.data);
    } else {
      assert.equal(path, "/images/edits");
      data = body.images.map(p => p.url.split(",")[1]);
    }
    assert.deepEqual(data.slice(1), [images[3], images[2]]);
    const canvas = await Jimp.read(Buffer.from(data[0], "base64"));
    assert.equal(canvas.getPixelColor(0, 0), 0xcc0000ff);
  }
});

test("Chat Completions 使用请求模型，Responses 交由上游选择工具模型时留空", async () => {
  const chat = await submit(makeForm({ imageRoute: "a", endpointPath: "chat/completions", responsesModel: "chat-image" }));
  assert.equal(chat.set.status, "completed");
  assert.equal(chat.set.params.imageModel, "chat-image");
  const { path, body } = requests[2];
  assert.equal(path, "/chat/completions");
  assert.equal(body.model, chat.set.params.imageModel);
  const imagesSent = body.messages[0].content.filter(p => p.type === "image_url");
  assert.deepEqual(imagesSent.slice(1).map(p => p.image_url.url.split(",")[1]), [images[3], images[2]]);
  assert.equal((await Jimp.read(Buffer.from(imagesSent[0].image_url.url.split(",")[1], "base64"))).getPixelColor(0, 0), 0xcc0000ff);
  const automatic = await submit(makeForm({ imageRoute: "a", includeImageToolModel: "false" }));
  assert.equal(automatic.set.status, "completed");
  assert.equal(automatic.set.params.imageModel, "");
  assert.equal(requests[2].body.tools[0].model, undefined);
});

test("提交前拒绝缺图、损坏图片、未知语言及不兼容配置，没有批次或上游调用", async () => {
  const recordRoot = join(root, "json", "reference-suites");
  const list = () => readdir(recordRoot).catch(e => { if (e.code === "ENOENT") return []; throw e; });
  const before = await list();
  for (const invalidate of [
    f => f.delete("designs"), f => f.delete("subjects"),
    f => f.set("subjects", new Blob(["damaged"], { type: "image/png" }), "broken.png"),
    f => f.append("designs", new Blob([]), "empty.png"),
    f => f.set("targetLanguage", "unknown-language"),
    f => f.set("imageOptions", '{"complexity":"high"}'),
    f => f.set("ratio", "bad-ratio"),
    f => { f.set("imageRoute", "c"); f.set("size", "3K"); },
    f => { f.set("imageRoute", "a"); f.set("endpointPath", "images/edits"); },
    f => f.set("directImageModel", fixtureBase),
    f => f.set("directImageModel", f.get("directImageApiKey")),
  ]) {
    const form = makeForm();
    invalidate(form);
    assert.equal((await submit(form)).status, 400);
    assert.equal(requests.length, 0);
  }
  assert.deepEqual(await list(), before);
});
