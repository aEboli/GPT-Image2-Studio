import test from "node:test";
import assert from "node:assert/strict";
import { buildCreationPlan, buildCreationSubmittedPlan, formatCreationDimensionSpecsForMode } from "../lib/creation-planner.mjs";
import { applyCreationMarketingCarousel, buildCreationMarketingCarouselContext } from "../lib/creation-marketing-carousel.mjs";
import { requestCreationMarketingCarouselPlan } from "../lib/creation-marketing-agent.mjs";
import { buildCreationGenerationReferenceImageLabels, buildCreationItemReferenceImages } from "../lib/creation-reference-labels.mjs";
import { buildCreationItemGenerationPrompt, getCreationSizeComparison } from "../lib/creation-generation-parameters.mjs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createCreationSetStore } from "../lib/creation-store.mjs";
import { renderCreationSizeComparison } from "../lib/creation-size-comparison-render.mjs";
import { readStudioRaster } from "../lib/gallery-thumbnail.mjs";
import { Resvg } from "@resvg/resvg-js";
import { applyCreationRepairOverrides } from "../lib/creation-repair.mjs";
import { auditCreationMarketingCarousel } from "../lib/creation-marketing-carousel-review.mjs";

const groups = [
  ["黑色", "标准", ["长22 cm / 8.66 in", "宽11 cm / 4.33 in"]],
  ["黑色", "加大", ["长24 cm（9.45 in）", "宽12 cm（4.72 in）"]],
  ["卡其", "Universal Size / 标准", ["长20cm / 7.9in", "宽10cm / 3.9in"]],
];
const references = ["usage", "pair", "standard", "large", "khaki"].map((name, index) => ({
  filename: name + ".png", referenceIndex: index + 1, buffer: Buffer.from(name), mimeType: "image/png",
}));
function fixture() {
  const roles = [{ index: 1, role: "usage" }, { index: 2, role: "product", note: "黑色成对手套" }];
  const confirmedFacts = [{ id: "pair", kind: "appearance", text: "黑色成对手套", referenceIndexes: [2] }];
  for (const [i, [color, variant, specs]] of groups.entries()) {
    const index = i + 3;
    const label = color + variant;
    const note = label + "款成对展示掌心与手背视角，尺寸标注：" + specs.join("，");
    roles.push({ index, role: "dimensions", note, dimensionGroups: [{ label, color, variant, specs, referenceIndexes: [index] }] });
    confirmedFacts.push({ id: "size-" + i, kind: "spec", text: note, referenceIndexes: [index] });
  }
  const input = { imageCount: 6, targetLanguage: "en", productName: "手套", analysisValidated: true,
    referenceImageRoles: roles, skuGenerationEnabled: false, infographicRebuildEnabled: false, productInsights: { confirmedFacts } };
  const items = ["target-shopper-resonance", "clean-catalog-main", "dimension-fit", "detail-macro", "variant-comparison", "in-box"]
    .map((image_type, index) => ({ item_id: "i" + index, image_type, prompt: ["戴着骑行", "完整主体纯白背景", "两组尺寸线", "腕部近摄", "正俯视整对手套", "成对平放"][index],
      fact_ids: index === 2 ? ["size-0", "size-1"] : index === 4 ? [] : ["pair"], reference_needs: [],
      creative_brief: { layout: "单幅", canvas_copy: [], panels: [] } }));
  items[2].creative_brief.canvas_copy = [{ text: "Standard 22 cm", fact_ids: ["size-0"] }, { text: "Large 27 cm", fact_ids: ["size-1"] }];
  Object.assign(items[4].creative_brief, { new_information: "Khaki length 20 cm, width 10 cm", framing: "长度与宽度标线按参考图端点", layout: "尺寸线贴身，右侧垂直排文字" });
  return { input, items };
}
function apply({ input, items }, extra = {}, images = references) {
  const base = buildCreationPlan(input);
  const context = { ...buildCreationMarketingCarouselContext(input, base, images), ...extra };
  return applyCreationMarketingCarousel(base, { items }, { context, referenceImages: images, fillMissing: true });
}
test("vertical and horizontal arrows keep the three original metric and imperial pairs", () => {
  const options = fixture();
  const notes = ["纵向双向箭头标注22 cm / 8.66 in，横向双向箭头标注11 cm / 4.33 in",
    "纵向双向箭头标注24 cm (9.45 in)，横向双向箭头标注12 cm (4.72 in)", "左侧纵向20cm / 7.9in，顶部横向10cm / 3.9in"];
  for (const [i, note] of notes.entries()) {
    const role = options.input.referenceImageRoles[i + 2];
    role.note = "实物手背，" + note;
    role.dimensionGroups[0].specs = [];
    options.input.productInsights.confirmedFacts[i + 1].text = note.replaceAll("双向箭头标注", "");
  }
  assert.deepEqual(buildCreationPlan(options.input).dimensionSpecGroups[2].lines, ["Length 20 cm (7.9 in)", "Width 10 cm (3.9 in)"]);
  const table = getCreationSizeComparison(apply(options).slots[2]);
  assert.deepEqual(table?.sources, [3, 4, 5]);
  assert.deepEqual(table.rows.map(row => row.slice(1)), [
    ["22 cm (8.66 in)", "11 cm (4.33 in)"], ["24 cm (9.45 in)", "12 cm (4.72 in)"], ["20 cm (7.9 in)", "10 cm (3.9 in)"],
  ]);
  options.input.referenceImageRoles[2].note += "，横向标注17 cm";
  assert.deepEqual(getCreationSizeComparison(apply(options).slots[2]).sources, [4, 5]);
});

test("paired imperial values in full-width parentheses do not create another axis", () => {
  assert.equal(formatCreationDimensionSpecsForMode("宽12 cm（4.72 in）", "both", "en"), "宽12 cm (4.72 in)");
  assert.deepEqual(buildCreationPlan(fixture().input).dimensionSpecGroups[1].lines, ["Length 24 cm (9.45 in)", "Width 12 cm (4.72 in)"]);
});
test("one comparison contains all three actual sources even with an unbound variant and missing copy", () => {
  const plan = apply(fixture());
  assert.equal(plan.imageCount, 6);
  const selected = plan.slots.filter(item => item.marketingAssignment.sizeComparison);
  assert.equal(selected.length, 1);
  const [item] = selected;
  assert.equal(item.slotIndex, 3);
  assert.deepEqual(item.marketingAssignment.factIds, ["size-0", "size-1", "size-2"]);
  const attached = buildCreationItemReferenceImages(item, references.toReversed(), plan.referenceImageRoles);
  assert.deepEqual(attached.map(image => image.referenceIndex), [2, 3, 4, 5]);
  const labels = buildCreationGenerationReferenceImageLabels(attached, plan.referenceImageRoles, item);
  assert.match(labels[3], /group 3/i);
  for (const value of ["Black", "Standard", "Large", "Khaki", "22 cm (8.66 in)", "11 cm (4.33 in)", "24 cm (9.45 in)", "12 cm (4.72 in)", "20 cm (7.9 in)", "10 cm (3.9 in)"]) {
    assert.ok(item.prompt.includes(value), value);
  }
  assert.doesNotMatch(item.prompt, /27 cm|11\.99|Render the assigned wording/);
  const prompt = buildCreationItemGenerationPrompt(item.prompt, { targetLanguage: "en" }, item);
  assert.match(prompt, /no added text/i);
  assert.doesNotMatch(plan.slots[4].prompt, /尺寸线|标线|20 cm|27 cm/);
  assert.equal(plan.slots[4].itemId, "i4");
  assert.deepEqual(buildCreationSubmittedPlan({ effectivePlan: plan }).items[2].marketingAssignment.sizeComparison, item.marketingAssignment.sizeComparison);
});
test("mixed analysis names and English names produce the same concise size comparison", () => {
  for (const variants of [["黑色标准款", "黑色加大款", "卡其通用款/For women"], ["Black Standard", "Black Large", "Khaki One size / For women"]]) {
    const options = fixture();
    for (const [i, variant] of variants.entries()) {
      Object.assign(options.input.referenceImageRoles[i + 2].dimensionGroups[0], {
        variant, color: ["black", "black", "khaki"][i], size: ["标准", "加大", "Universal Size / For women"][i],
      });
    }
    const item = apply(options).slots[2];
    assert.deepEqual(getCreationSizeComparison(item).rows.map(row => row[0]), ["Black Standard", "Black Large", "Khaki One size / For women"]);
    assert.doesNotMatch(item.prompt, /[一-龥]|The application adds|Never print|Options without/);
    assert.match(item.prompt, /Group 3 from attachment 4.*Khaki One size .*For women.*20 cm/);
  }
});

test("size comparisons keep distinct model names and localized labels from analysis", () => {
  const options = fixture();
  options.input.targetLanguage = "fr";
  for (const [i, variant] of ["Noir Alpine", "Noir Summit", "Kaki Femme"].entries()) {
    Object.assign(options.input.referenceImageRoles[i + 2].dimensionGroups[0], {
      variant, color: i < 2 ? "noir" : "kaki", size: "M",
    });
  }
  assert.deepEqual(getCreationSizeComparison(apply(options).slots[2]).rows.map(row => row[0]), ["Noir Alpine", "Noir Summit", "Kaki Femme"]);
});

test("a separate size field distinguishes variants when analysis repeats only the color", () => {
  const options = fixture();
  for (const [i, size] of ["S", "M", "L"].entries()) {
    Object.assign(options.input.referenceImageRoles[i + 2].dimensionGroups[0], { color: "Red", variant: "红色", size });
  }
  const table = getCreationSizeComparison(apply(options).slots[2]);
  assert.deepEqual(table.rows.map(row => row[0]), ["Red S", "Red M", "Red L"]);
});

test("omitted size shots are reserved after the two openings and respect individual unit modes", () => {
  for (const mode of ["metric", "imperial"]) {
    const options = fixture();
    options.input.dimensionUnitMode = mode;
    options.items = options.items.slice(0, 2);
    const plan = apply(options);
    assert.deepEqual(plan.slots.slice(0, 2).map(item => item.imageType), ["target-shopper-resonance", "clean-catalog-main"]);
    const size = plan.slots.find(item => item.marketingAssignment.sizeComparison);
    assert.ok(size);
    assert.equal(size.slotIndex, 3);
    assert.match(size.prompt, mode === "metric" ? /24 cm/ : /9\.45 in/);
    assert.doesNotMatch(size.prompt, mode === "metric" ? /\d in\b/ : /\d cm\b/);
    options.items = [];
    assert.ok(getCreationSizeComparison(apply(options).slots[2]));
  }
});
test("unbound shots enter the existing targeted repair without displacing other items", async () => {
  const { input, items } = fixture();
  items[3].fact_ids = ["not-in-analysis"];
  const calls = [];
  const suite_strategy = { core_buying_reason: "核对实物", primary_fact_ids: ["pair"], key_image_ids: ["i0"], proposal_kind: "distinct" };
  const plan = await requestCreationMarketingCarouselPlan({
    input, referenceImages: references,
    config: { baseUrl: "https://example.test/v1", endpointPath: "/responses", responsesModel: "test", apiKey: "test" },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      const context = JSON.parse(body.input.flatMap(x => x.content).find(x => x.text?.startsWith('{"planning_contract_version"')).text);
      calls.push(context);
      const edits = context.repair_request?.targets.map(row => ({ ...items[row.source_index - 1], item_id: row.item_id, fact_ids: ["pair"] }));
      return Response.json({ output_text: JSON.stringify({ suite_strategy, items: edits || items }) });
    },
  });
  assert.ok(calls[0].dimension_groups?.length === 3);
  assert.ok(calls.slice(1).some(call => call.repair_request.targets.some(row => row.item_id === "i3")));
  assert.ok(calls.length <= 3);
  assert.deepEqual(plan.slots[3].marketingAssignment.factIds, ["pair"]);
  assert.equal(plan.imageCount, 6);
  assert.equal(plan.slots.filter(item => item.marketingAssignment.sizeComparison).length, 1);
});

const photo = Buffer.from(new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="560" height="640"><rect width="560" height="640" fill="white"/><circle cx="280" cy="305" r="125" fill="teal"/></svg>').render().asPng());

test("comparison output keeps canvas and encoding, skips manual and older items", async () => {
  const item = apply(fixture()).slots[2];
  const table = getCreationSizeComparison(item);
  assert.ok(table);
  assert.equal(getCreationSizeComparison({ ...item, prompt: "拍摄一个细节", contentAssignment: { kind: "manual" } }), null);
  assert.equal(getCreationSizeComparison({ ...item, prompt: "补拍单个款式" }), null);
  assert.equal(getCreationSizeComparison({ ...item, textPolicy: "none" }), null);
  assert.equal(getCreationSizeComparison({ ...item, marketingAssignment: {} }), null);
  assert.equal(getCreationSizeComparison(applyCreationRepairOverrides(item, { promptOverride: item.prompt + " 手工改图" })), null);
  assert.doesNotMatch(buildCreationItemGenerationPrompt(item.prompt, { targetLanguage: "en" }, item), /CANVAS LANGUAGE/);
  for (const [format, mime] of [["png", "image/png"], ["jpg", "image/jpeg"], ["webp", "image/webp"]]) {
    const result = await renderCreationSizeComparison(photo, table, format);
    const rendered = await readStudioRaster(result);
    assert.equal(rendered.mime, mime);
    assert.deepEqual([rendered.width, rendered.height], [560, 640]);
    const pixel = (x, y) => rendered.bitmap.data[(y * rendered.width + x) * 4];
    assert.ok(pixel(280, 190) < 80 && pixel(180, 430) < 80 && pixel(10, 605) > 220);
    const changed = await renderCreationSizeComparison(photo, { ...table, title: "A & B <XS>" }, format);
    assert.ok(!result.equals(changed));
  }
  await assert.rejects(renderCreationSizeComparison(photo, { ...table, rows: [["missing"], []] }, "png"), /对照表/);
});

test("frozen generation and repair stream and save the same complete table", { timeout: 90000 }, async t => {
  const { input, items } = fixture();
  const images = references.map((image, i) => ({ ...image, buffer: Buffer.concat([photo, Buffer.from([i])]) }));
  const expectedRefs = [2, 3, 4, 5];
  const suite_strategy = { core_buying_reason: "核对实物", primary_fact_ids: ["pair"], key_image_ids: ["i0"], proposal_kind: "distinct" };
  const generated = [];
  const upstream = createServer(async (request, response) => {
    if (request.method !== "POST") return response.writeHead(200).end();
    const parts = [];
    for await (const part of request) parts.push(part);
    const body = JSON.parse(Buffer.concat(parts));
    if (!body.tools?.some(tool => tool.type === "image_generation")) {
      const context = JSON.parse(body.input.flatMap(x => x.content).find(x => x.text?.startsWith('{"planning_contract_version"')).text);
      const edits = context.repair_request?.targets.map(row => ({ ...items[row.source_index - 1], item_id: row.item_id }));
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(JSON.stringify({ output_text: JSON.stringify({ suite_strategy, items: edits || items }) }));
    }
    const content = body.input.flatMap(entry => entry.content);
    if (content.some(part => part.text?.includes("SIZE COMPARISON PHOTO."))) {
      generated.push(content.filter(part => part.type === "input_image").map(part => part.image_url));
    }
    const output = [{ type: "image_generation_call", result: photo.toString("base64") }];
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`);
  });
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => { upstream.closeAllConnections(); upstream.close(resolve); }));
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const folder = await mkdtemp(join(tmpdir(), "creation-size-table-"));
  const outputDir = join(folder, "out");
  const child = spawn(process.execPath, ["server.mjs"], { windowsHide: true, cwd: join(import.meta.dirname, ".."),
    env: { ...process.env, PORT: String(port), IMAGE_STUDIO_OUTPUT_DIR: outputDir, IMAGE_STUDIO_LOCAL_DATA_DIR: join(folder, "data") },
    stdio: "ignore" });
  t.after(async () => {
    if (child.exitCode === null) { const stopped = once(child, "exit"); child.kill(); await stopped; }
    await rm(folder, { recursive: true, force: true });
  });
  const origin = "http://127.0.0.1:" + port;
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    try { if ((await fetch(origin + "/api/creation/sets")).ok) break; } catch {}
    await delay(50);
  }
  const post = (route, overrides = {}) => {
    const data = new FormData();
    const fields = { ...input, aiMarketingEnabled: true, baseUrl: "http://127.0.0.1:" + upstream.address().port + "/v1",
      endpointPath: "/responses", imageRoute: "a", apiKey: "test", responsesModel: "test-vision", format: "png",
      selectedRoles: [], generationStartDelayMs: 200, generationConcurrency: 6, clientSessionId: "comparison-test", ...overrides };
    for (const [key, value] of Object.entries(fields)) data.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    for (const image of images) data.append("referenceImages", new File([image.buffer], image.filename, { type: image.mimeType }));
    return fetch(origin + "/api/creation/" + route, { method: "POST", body: data });
  };
  const preview = await post("plan");
  const { plan, error } = await preview.json();
  assert.equal(preview.status, 200, String(error));
  assert.equal(plan.marketingPlan.version, 61);
  const charts = plan.items.filter(item => getCreationSizeComparison(item));
  assert.equal(charts.length, 1);
  const [chart] = charts;
  assert.deepEqual(chart.referenceSelection.referenceIndexes, expectedRefs);
  const expected = await renderCreationSizeComparison(photo, getCreationSizeComparison(chart), "png");
  const store = createCreationSetStore({ outputDir, publicBasePath: "/output" });
  let setId;
  for (const route of ["generate", "repair"]) {
    const response = await post(route, setId ? { setId, itemId: chart.itemId } : { effectivePlan: plan });
    const stream = await response.text();
    assert.ok(!/event: (?:error|item_failed)/u.test(stream), stream.slice(-1300));
    const events = stream.split(/\r?\n\r?\n/u).filter(block => block.startsWith("event: ")).map(block => {
      const [name, data] = block.split(/\r?\n/u);
      return { type: name.slice(7), ...JSON.parse(data.slice(6)) };
    });
    const finals = events.filter(event => event.itemId === chart.itemId && event.type === "item_final_image");
    assert.equal(finals.length, 1);
    const chunks = events.filter(event => event.itemId === chart.itemId && event.type === "item_final_image_chunk");
    assert.ok(Buffer.from(chunks.map(part => part.chunk).join(""), "base64").equals(expected), route + " preview");
    setId = finals[0].setId;
    const manifest = await store.readManifest(setId);
    const saved = manifest.items.find(item => item.itemId === chart.itemId);
    assert.equal(saved.status, "completed");
    assert.ok((await readFile(join(outputDir, saved.relativePath))).equals(expected), route + " file");
    assert.ok(generated.at(-1).every((url, i) => url.endsWith(images[expectedRefs[i] - 1].buffer.toString("base64"))));
    assert.equal(generated.at(-1).length, expectedRefs.length);
  }
  assert.equal(generated.length, 2);
});

test("an unverified or conflicting group cannot leak numbers through another slot", () => {
  const options = fixture();
  options.input.productInsights.conflicts = [{ text: "尺寸有冲突", referenceIndexes: [5], factIds: ["size-2"] }];
  const plan = apply(options);
  assert.deepEqual(getCreationSizeComparison(plan.slots[2]).sources, [3, 4]);
  options.input.productInsights.conflicts.push({ text: "另一款也有冲突", referenceIndexes: [4], factIds: ["size-1"] });
  const unresolved = apply(options);
  assert.equal(unresolved.slots.length, 6);
  assert.ok(unresolved.slots.every(item => !getCreationSizeComparison(item)));
  assert.notEqual(unresolved.slots[2].imageType, "detail-macro");
  assert.doesNotMatch(unresolved.slots.map(item => item.prompt).join(" "), /27 cm|长度与宽度标线|两组尺寸线/);
});

test("text-only charts and repeated sizes stay out of the physical variant attachments", () => {
  const options = fixture();
  const roles = options.input.referenceImageRoles;
  roles[2].note = "纯文字规格表，无实物展示";
  roles[2].dimensionGroups.push(structuredClone(roles[2].dimensionGroups[0]));
  const chart = apply(options).slots[2];
  assert.deepEqual(chart.referenceSelection.referenceIndexes, [2, 4, 5]);
  assert.deepEqual(getCreationSizeComparison(chart).sources, [3, 4, 5]);
  assert.doesNotMatch(chart.prompt, /Group 1 |Black Standard/);
  assert.match(chart.prompt, /Group 2 from attachment 2.*Black Large/);
  const limited = apply(fixture(), {}, references.map(image => ({ ...image, size: 2 * 1024 * 1024 }))).slots[2];
  assert.deepEqual(limited.referenceSelection.referenceIndexes, [2, 3, 5]);
  assert.equal(getCreationSizeComparison(limited).rows.length, 3);
  assert.doesNotMatch(limited.prompt, /Group 2 |Black Large/);
  for (const role of roles.slice(2)) role.note = "纯文字规格表，无实物展示";
  const noViews = apply(options).slots[2];
  assert.equal(getCreationSizeComparison(noViews).rows.length, 3);
  assert.match(noViews.prompt, /primary product once/);
  assert.doesNotMatch(noViews.prompt, /Group 1 |Black|Khaki|cm/);
});

test("no-text and locked slots remain protected and selected scenes retain their purpose", () => {
  const options = fixture();
  const free = apply(options, { carousel_text_policy: "none" });
  assert.ok(free.slots.every(item => !getCreationSizeComparison(item) && item.textPolicy === "none"));
  assert.doesNotMatch(free.slots.map(item => item.prompt).join(" "), /27 cm|长度与宽度标线|两组尺寸线/);
  const locked = { source_index: 3, item_id: "i2", image_type: "dimension-fit", prompt: options.items[2].prompt };
  const plan = apply(options, { locked_items: [locked], selected_types: [null, null, null, null, "scene-application"] });
  assert.equal(plan.slots[2].prompt, locked.prompt);
  assert.equal(plan.slots[4].imageType, "scene-application");
  assert.doesNotMatch(plan.slots[4].prompt, /单幅实物特写|尺寸线/);
  assert.equal(plan.slots.filter(getCreationSizeComparison).length, 1);
  options.items[3].prompt = "在相机前 30 cm 拍摄，腕部近摄，保持原有比例";
  assert.match(apply(options).slots[3].prompt, /腕部近摄/);
});

test("notes and grouped sizes can provide evidence without flattened facts", () => {
  const options = fixture();
  options.input.productInsights.confirmedFacts = options.input.productInsights.confirmedFacts.slice(0, 1);
  const roles = options.input.referenceImageRoles;
  roles[2].dimensionGroups = [];
  roles[2].note = "黑色标准款成对展示，长22 cm，宽11 cm";
  roles[3].dimensionGroups[0].specs = [];
  roles[3].dimensionGroups[0].size = "24 × 12 cm（长×宽）";
  roles[4].dimensionGroups[0].specs = ["20×10 cm"];
  const plan = apply(options);
  const chart = plan.slots[2];
  assert.ok(!auditCreationMarketingCarousel(plan).issues.some(issue => issue.itemId === chart.itemId && issue.code === "carousel-invalid-facts"));
  assert.deepEqual(getCreationSizeComparison(chart).sources, [3, 4, 5]);
  assert.deepEqual(getCreationSizeComparison(chart).rows.map(row => row[0]), ["Black Standard", "Black Large", "Khaki One size"]);
  assert.match(chart.prompt, /24 cm.*12 cm/);
  assert.match(chart.prompt, /20.*×.*10 cm/);
  assert.doesNotMatch(chart.prompt, /27 cm/);
});

test("one chart can reference separate photos and keeps the measurement source for each row", () => {
  const options = fixture();
  const roles = options.input.referenceImageRoles;
  roles[2].dimensionGroups[0].referenceIndexes = [2];
  roles[2].note = "仅文字表格";
  roles[4].dimensionGroups = [];
  roles[4].note = "卡其均码主体正面，20cm/7.9in（长），10cm/3.9in（宽）";
  const item = apply(options).slots[2];
  const table = getCreationSizeComparison(item);
  assert.deepEqual(table.sources, [3, 4, 5]);
  assert.deepEqual(table.views, [2, 4, 5]);
  assert.deepEqual(item.referenceSelection.referenceIndexes, [2, 4, 5]);
  assert.deepEqual(table.rows[2], ["Khaki One size", "20 cm (7.9 in)", "10 cm (3.9 in)"]);
});

test("bad paired values, packages and invalid source indexes never add a variant", () => {
  for (const change of [
    { specs: ["长度 20 cm（12 in）"] }, { label: "配件尺寸" }, { referenceIndexes: [88] },
  ]) {
    const options = fixture();
    Object.assign(options.input.referenceImageRoles[4].dimensionGroups[0], change);
    const table = getCreationSizeComparison(apply(options).slots[2]);
    assert.deepEqual(table.sources, [3, 4]);
  }
});

test("fresh analysis fills size evidence under a manually selected dimensions role", async () => {
  const { input, items } = fixture();
  const reference_roles = input.referenceImageRoles;
  const product_insights = input.productInsights;
  let instruction;
  const result = await requestCreationMarketingCarouselPlan({
    input: { ...input, analysisValidated: false, productInsights: {},
      referenceImageRoles: reference_roles.map(({ index, role }) => ({ index, role, roleManuallyEdited: true })) },
    referenceImages: references.map(image => ({ ...image, base64: photo.toString("base64") })),
    config: { baseUrl: "https://example.test/v1", endpointPath: "/responses", responsesModel: "test", apiKey: "test" },
    fetchImpl: async (_url, init) => {
      instruction ??= JSON.parse(init.body).input[0].content[0].text;
      return Response.json({ output_text: JSON.stringify({ reference_roles, product_insights, items }) });
    },
  });
  assert.match(instruction, /variant, color and size names in the target language or English/);
  const table = getCreationSizeComparison(result.slots[2]);
  assert.deepEqual(table.views, [3, 4, 5]);
  assert.deepEqual(table.rows[2], ["Khaki One size", "20 cm (7.9 in)", "10 cm (3.9 in)"]);
});

test("a lens focal length does not turn an independent variant view into a measurement task", () => {
  const options = fixture();
  options.items[4].creative_brief = { action: "同角度观察各款手背", framing: "50 mm 微距近景", layout: "单幅，无尺寸标线" };
  const plan = apply(options);
  assert.equal(plan.slots[4].imageType, "variant-comparison");
  assert.match(plan.slots[4].prompt, /50 mm 微距近景/);
});

test("three uploaded size photos alone preserve the first subject and all three options", () => {
  const options = fixture();
  options.input.referenceImageRoles = options.input.referenceImageRoles.slice(2).map((entry, i) => ({
    ...entry, index: i + 1, dimensionGroups: [{ ...entry.dimensionGroups[0], referenceIndexes: [i + 1] }],
  }));
  options.input.productInsights.confirmedFacts = options.input.productInsights.confirmedFacts.slice(1)
    .map((fact, i) => ({ ...fact, referenceIndexes: [i + 1] }));
  const photos = references.slice(2).map((image, i) => ({ ...image, referenceIndex: i + 1 }));
  const plan = apply(options, {}, photos);
  const [item] = plan.slots.filter(getCreationSizeComparison);
  assert.deepEqual(item.referenceSelection.referenceIndexes, [1, 2, 3]);
  assert.deepEqual(getCreationSizeComparison(item).sources, [1, 2, 3]);
  assert.match(item.prompt, /Group 1 from attachment 1.*Black Standard/);
  assert.match(item.prompt, /Group 3 from attachment 3.*Khaki One size/);
});
