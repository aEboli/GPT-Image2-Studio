import assert from "node:assert/strict";
import test from "node:test";
import { Jimp } from "jimp";
import { addReferenceBlendMargins, applyReferenceEdits, buildReferenceEditPng, finalizeReferencePage, restoreReferenceSubjectPlacement } from "../lib/reference-suite-render.mjs";
import { readStudioRaster } from "../lib/gallery-thumbnail.mjs";

test("回填和羽化均不得改变编辑区外一像素", async () => {
  const design = await new Jimp({ width: 64, height: 64, color: 0x244e71ff }).getBuffer("image/png");
  const image = await new Jimp({ width: 64, height: 64, color: 0x2cad13ff }).getBuffer("image/png");
  const editRegions = [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }];
  const output = await applyReferenceEdits({ design, image, editRegions, width: 64, height: 64 });
  const page = await Jimp.read(output);
  assert.equal(page.getPixelColor(32, 32), 0x2cad13ff);
  page.scan((x, y) => {
    if (x < 16 || x >= 48 || y < 16 || y >= 48) assert.equal(page.getPixelColor(x, y), 0x244e71ff, `${x},${y}`);
  });
});

test("成品尺寸与格式一致时逐字节保存整页", async () => {
  for (const [format, mime] of [["png", "image/png"], ["jpg", "image/jpeg"]]) {
    const page = new Jimp({ width: 16, height: 16, color: 0x24384aff });
    const image = await page.getBuffer(mime);
    assert.strictEqual(await finalizeReferencePage({ image, width: 16, height: 16, format }), image);
  }
});

test("相连的编辑框只在整体边缘羽化，保护区仍沿用原稿", async () => {
  const canvas = color => new Jimp({ width: 256, height: 256, color }).getBuffer("image/png");
  const [design, image] = await Promise.all([canvas(0x244e71ff), canvas(0x2cad13ff)]);
  const editRegions = [{ x: .25, y: .25, w: .25, h: .5 }, { x: .5, y: .25, w: .25, h: .5 }];
  const protectedRegions = [{ x: .51, y: .48, w: .03, h: .05 }];
  const page = await Jimp.read(await applyReferenceEdits({ design, image, editRegions, protectedRegions, width: 256, height: 256 }));
  assert.equal(page.getPixelColor(127, 128), 0x2cad13ff);
  assert.equal(page.getPixelColor(128, 128), 0x2cad13ff);
  assert.equal(page.getPixelColor(134, 128), 0x244e71ff);
  assert.equal(page.getPixelColor(63, 128), 0x244e71ff);
});

test("融合余量在旧主体外，完整替换轮廓同时保留紧邻的遮挡物", async () => {
  const width = 256, height = 256;
  const background = 0xdde7ecff, oldSubject = 0x132536ff, newSubject = 0xb8a790ff, card = 0xffffffff;
  const original = new Jimp({ width, height, color: background });
  const candidate = original.clone();
  original.scan(64, 64, 128, 128, (x, y) => original.setPixelColor(oldSubject, x, y));
  candidate.scan(64, 64, 128, 128, (x, y) => candidate.setPixelColor(newSubject, x, y));
  original.scan(72, 152, 112, 32, (x, y) => original.setPixelColor(card, x, y));
  const subject = { x: .25, y: .25, w: .5, h: .5 - 5 / height };
  const frame = { x: 0, y: 0, w: 1, h: 1 };
  const page = await Jimp.read(await applyReferenceEdits({
    design: await original.getBuffer("image/png"), image: await candidate.getBuffer("image/png"), width, height,
    editRegions: addReferenceBlendMargins([subject], frame, width, height),
    protectedRegions: [{ x: 72 / width, y: 152 / height, w: 112 / width, h: 32 / height }],
  }));
  assert.equal(page.getPixelColor(64, 160), newSubject);
  assert.equal(page.getPixelColor(72, 160), card);
  assert.equal(page.getPixelColor(128, 191), newSubject);
  assert.equal(page.getPixelColor(60, 160), background);
});

test("矩形道具定位贴齐原图边缘，保留整块底板并替换外侧旧主体", async () => {
  const width = 256, height = 256;
  const background = 0xa0afb8ff, oldSubject = 0x152733ff, newSubject = 0xab9a86ff, card = 0xf1f3f0ff;
  const original = new Jimp({ width, height, color: background });
  const candidate = original.clone();
  original.scan(64, 48, 76, 150, (x, y) => original.setPixelColor(oldSubject, x, y));
  candidate.scan(64, 48, 76, 150, (x, y) => candidate.setPixelColor(newSubject, x, y));
  original.scan(82, 100, 106, 60, (x, y) => original.setPixelColor(card, x, y));
  const page = await Jimp.read(await applyReferenceEdits({
    design: await original.getBuffer("image/png"), image: await candidate.getBuffer("image/png"), width, height,
    editRegions: [{ x: 58 / width, y: 42 / height, w: 142 / width, h: 162 / height }],
    protectedRegions: [{ x: 80 / width, y: 103 / height, w: 104 / width, h: 59 / height, snapToEdges: true }],
  }));
  page.scan(82, 100, 106, 60, (x, y) => assert.equal(page.getPixelColor(x, y), card));
  assert.equal(page.getPixelColor(81, 120), newSubject);
  assert.equal(page.getPixelColor(120, 160), newSubject);
  const undercountedCard = await Jimp.read(await applyReferenceEdits({
    design: await original.getBuffer("image/png"), image: await candidate.getBuffer("image/png"), width, height,
    editRegions: [{ x: 58 / width, y: 42 / height, w: 142 / width, h: 162 / height }],
    protectedRegions: [{ x: 80 / width, y: 103 / height, w: 104 / width, h: 47 / height, snapToEdges: true }],
  }));
  undercountedCard.scan(82, 100, 106, 60, (x, y) => assert.equal(undercountedCard.getPixelColor(x, y), card));
  assert.equal(undercountedCard.getPixelColor(120, 160), newSubject);
});

test("保留特写分格的底部外框和标题下方留白", async () => {
  const width = 256, height = 256;
  const border = 0x15232cff, background = 0xe0e7eaff, heading = 0xf8f8f8ff;
  const oldSubject = 0x263441ff, newSubject = 0xb4a389ff;
  const design = new Jimp({ width, height, color: border });
  const fill = (image, x, y, w, h, color) => image.blit({
    src: new Jimp({ width: w, height: h, color }), x, y,
  });
  fill(design, 6, 6, 244, 244, background);
  fill(design, 6, 160, 244, 15, heading);
  fill(design, 108, 180, 40, 64, oldSubject);
  const image = design.clone();
  fill(image, 108, 175, 40, 69, newSubject);
  fill(image, 103, 250, 49, 6, background);
  const page = await Jimp.read(await applyReferenceEdits({
    design: await design.getBuffer("image/png"), image: await image.getBuffer("image/png"), width, height,
    editRegions: [{ x: 100 / width, y: 173 / height, w: 56 / width, h: 83 / height }],
    protectedRegions: [{ x: 6 / width, y: 161 / height, w: 244 / width, h: 14 / height, snapToEdges: true }],
  }));
  page.scan(0, 250, width, 6, (x, y) => assert.equal(page.getPixelColor(x, y), border));
  page.scan(6, 175, 244, 5, (x, y) => assert.equal(page.getPixelColor(x, y), background));
  assert.equal(page.getPixelColor(128, 180), newSubject);
  assert.equal(page.getPixelColor(128, 243), newSubject);
});

test("纯色底稿消除局部回填的底色差，保留轮廓和接触阴影", async () => {
  const width = 128, height = 128;
  const background = 0xd9e3e7ff, lighter = 0xe1eaefff;
  const oldSubject = 0x253445ff, newSubject = 0xb79b73ff, shadow = 0xa8b7bcff;
  const rect = (w, h, color) => new Jimp({ width: w, height: h, color });
  const design = rect(width, height, background);
  const image = rect(width, height, lighter);
  design.blit({ src: rect(38, 40, oldSubject), x: 45, y: 45 });
  image.blit({ src: rect(41, 42, newSubject), x: 45, y: 45 });
  image.blit({ src: rect(34, 4, shadow), x: 50, y: 87 });
  const page = await Jimp.read(await applyReferenceEdits({
    design: await design.getBuffer("image/png"), image: await image.getBuffer("image/png"), width, height,
    editRegions: [{ x: .25, y: .25, w: .5, h: .5 }],
  }));
  assert.equal(page.getPixelColor(38, 61), background);
  assert.equal(page.getPixelColor(88, 80), background);
  assert.equal(page.getPixelColor(84, 60), newSubject);
  assert.equal(page.getPixelColor(61, 89), shadow);
});

test("局部编辑蒙版沿原轮廓留出余量，锁定前景遮挡物和空白", async () => {
  const width = 160, height = 160;
  const design = new Jimp({ width, height, color: 0xdfe3e7ff });
  design.scan(85, 33, 22, 37, (x, y) => design.setPixelColor(0x334455ff, x, y));
  design.scan(65, 70, 22, 57, (x, y) => design.setPixelColor(0x334455ff, x, y));
  design.scan(61, 95, 62, 18, (x, y) => design.setPixelColor(0xecedeeff, x, y));
  const mask = await Jimp.read(await buildReferenceEditPng({
    design: await design.getBuffer("image/png"),
    editRegions: [{ x: .15, y: .15, w: .7, h: .7 }],
    protectedRegions: [{ x: 61 / width, y: 95 / height, w: 62 / width, h: 18 / height, snapToEdges: true }],
  }));
  assert.deepEqual([mask.width, mask.height], [width, height]);
  const alpha = (x, y) => mask.getPixelColor(x, y) & 255;
  assert.equal(alpha(90, 45), 0);
  assert.equal(alpha(84, 45), 0);
  assert.equal(alpha(70, 118), 0);
  assert.equal(alpha(70, 99), 255);
  assert.equal(alpha(37, 53), 255);
  assert.equal(alpha(0, 0), 255);
});

test("纯色场景用吻合的实拍恢复主体倾角与遮挡物两侧的露边", async () => {
  const side = 256;
  const background = 0xe1e7e8ff, border = 0xd1dce0ff, card = 0xf7f7f5ff, shadow = 0xc1cbd0ff;
  const oldSubject = 0x354050ff, newSubject = 0xbca386ff;
  const makePage = color => new Jimp({ width: side, height: side, color });
  const rectangle = (x, y, w, h) => ({ x: x / side, y: y / side, w: w / side, h: h / side });
  const fill = (page, x, y, w, h, color) => page.scan(x, y, w, h, (col, row) => page.setPixelColor(color, col, row));
  const part = (x, y) => (x >= -18 && x <= (y >= 25 ? 14 : 22) && y >= -75 && y <= 75) ||
    (x >= -32 && x < -18 && y >= -29 && y <= 14);
  const draw = (page, cx, cy, angle, color) => page.scan((x, y) => {
    const dx = x - cx, dy = y - cy;
    const sx = dx * Math.cos(angle) + dy * Math.sin(angle);
    const sy = dy * Math.cos(angle) - dx * Math.sin(angle);
    if (part(sx, sy)) page.setPixelColor(color, x, y);
  });
  const design = makePage(background), subject = makePage(0xffffffff), shifted = makePage(background);
  draw(subject, 128, 128, 0, newSubject);
  draw(design, 137, 136, Math.PI / 12, oldSubject);
  draw(shifted, 150, 126, 0, newSubject);
  fill(design, 0, 231, side, 25, border);
  fill(design, 121, 173, 90, 26, shadow);
  fill(design, 118, 169, 90, 26, card);
  const toPng = page => page.getBuffer("image/png");
  const options = {
    design: await toPng(design), image: await toPng(shifted), subject: await toPng(subject),
    editRegions: [rectangle(72, 42, 150, 204)], textRegions: [],
    protectedRegions: [{ ...rectangle(118, 169, 90, 26), snapToEdges: true }],
  };
  const restored = await restoreReferenceSubjectPlacement(options);
  assert.ok(restored);
  const page = await Jimp.read(restored);
  assert.equal(page.getPixelColor(112, 175), newSubject);
  assert.equal(page.getPixelColor(118, 204), newSubject);
  assert.equal(page.getPixelColor(116, 180), newSubject);
  assert.equal(page.getPixelColor(75, 180), background);
  page.scan(118, 169, 90, 26, (x, y) => assert.equal(page.getPixelColor(x, y), card));
  assert.equal(page.getPixelColor(209, 185), shadow);
  assert.equal(page.getPixelColor(150, 197), shadow);
  page.scan(0, 231, side, 25, (x, y) => assert.equal(page.getPixelColor(x, y), border));
  const largerCandidate = await toPng(shifted.clone().resize({ w: side * 2, h: side * 2 }));
  assert.deepEqual(await restoreReferenceSubjectPlacement({ ...options, image: largerCandidate }), restored);
  const otherAspect = await toPng(shifted.clone().resize({ w: side * 2, h: side }));
  assert.equal(await restoreReferenceSubjectPlacement({ ...options, image: otherAspect }), null);
  assert.equal(await restoreReferenceSubjectPlacement({ ...options, image: restored }), null);
  assert.equal(await restoreReferenceSubjectPlacement({
    ...options, textRegions: [rectangle(118, 169, 90, 26)],
  }), null);
  const unrelated = makePage(0xffffffff);
  fill(unrelated, 32, 100, 192, 50, newSubject);
  assert.equal(await restoreReferenceSubjectPlacement({ ...options, subject: await toPng(unrelated) }), null);
});

test("局部回填只替换指定区域，保留原稿的动作区域像素", async () => {
  const design = await new Jimp({ width: 32, height: 32, color: 0x244e71ff }).getBuffer("image/png");
  const image = await new Jimp({ width: 32, height: 32, color: 0x2cad13ff }).getBuffer("image/png");
  const editRegions = [{ x: 0.125, y: 0, w: 0.75, h: 0.25 }];
  const output = await applyReferenceEdits({ design, image, editRegions, width: 32, height: 32 });
  const page = await Jimp.read(output);
  assert.equal(page.getPixelColor(16, 4), 0x2cad13ff);
  assert.equal(page.getPixelColor(16, 16), 0x244e71ff);
  assert.equal(page.getPixelColor(16, 8), 0x244e71ff);
  assert.notEqual(page.getPixelColor(16, 7), 0x244e71ff);
  await assert.rejects(applyReferenceEdits({ design, image, editRegions, width: 32, height: 24 }), /无法对齐/);
  await assert.rejects(applyReferenceEdits({ design, image, editRegions: null, width: 32, height: 32 }), /无法定位/);
});

test("不同画幅的整页转换保留两端内容", async () => {
  const page = new Jimp({ width: 24, height: 12, color: 0x335555ff });
  page.setPixelColor(0xff0000ff, 0, 0);
  page.setPixelColor(0x0000ffff, 23, 11);
  const image = await page.getBuffer("image/png");
  const result = await Jimp.read(await finalizeReferencePage({ image, width: 24, height: 24, format: "png" }));
  assert.equal(result.getPixelColor(0, 6), 0xff0000ff);
  assert.equal(result.getPixelColor(23, 17), 0x0000ffff);
  assert.equal(result.getPixelColor(1, 1), 0xffffffff);
});

test("将上游 PNG 适配为指定尺寸的 WebP，并保留符合要求的 WebP 字节", async () => {
  const image = await new Jimp({ width: 24, height: 12, color: 0x335555ff }).getBuffer("image/png");
  const output = await finalizeReferencePage({ image, width: 30, height: 20, format: "webp" });
  const decoded = await readStudioRaster(output);
  assert.deepEqual([decoded.mime, decoded.width, decoded.height], ["image/webp", 30, 20]);
  assert.strictEqual(await finalizeReferencePage({ image: output, width: 30, height: 20, format: "webp" }), output);
});

test("上游没有返回可解码的图片，该页保存失败", async () => {
  await assert.rejects(finalizeReferencePage({ image: Buffer.from("bad image"), width: 16, height: 16, format: "png" }));
});
