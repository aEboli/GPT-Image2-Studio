import { Jimp } from "jimp";
import { readStudioRaster } from "./gallery-thumbnail.mjs";
import { toOutputFormatMimeType } from "./output-format-options.mjs";

const dimensionPattern = /(?<![\d./-])(\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?){0,2})\s*(millimeters?|centimeters?|inches|inch|feet|foot|mm|cm|in|ft|m)(?![a-z0-9²³])|(?<![\d./-])(\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?){0,2})\s*(毫米|厘米|公分|英寸|英尺|米|″|")/giu;

export function extractDimensions(text = "") {
  return Array.from(text.matchAll(dimensionPattern), match => {
    const values = (match[1] || match[3]).split(/\s*[x×*]\s*/i).map(Number);
    const unit = (match[2] || match[4]).toLowerCase();
    const cm = /^(mm|millimeter|毫米)/.test(unit) ? 0.1 : /^(ft|feet|foot|英尺)/.test(unit) ? 30.48
      : /^(in|英寸|″|")/.test(unit) ? 2.54 : /^(m|米)$/.test(unit) ? 100 : 1;
    const display = scale => values.map(value => Number((value * scale).toFixed(4))).join(" × ");
    const inches = values.map(value => {
      const converted = value * cm / 2.54;
      return converted > 0 && converted < 0.01 ? Number(converted.toPrecision(2)) : Number(converted.toFixed(2));
    }).join(" × ");
    return { source: match[0], offset: match.index, label: display(cm) + " cm (" + inches + " in)" };
  });
}

export function outputPixels(size, ratio) {
  if (/^\d+x\d+$/i.test(size)) return size.toLowerCase().split("x").map(Number);
  const edge = { "512": 512, "1K": 1024, "2K": 2048, "4K": 4096 }[size];
  const [w, h] = ratio.split(":").map(Number);
  if (!edge || !(w > 0 && h > 0)) throw new Error("无效的输出尺寸");
  return [w, h].map(side => Math.max(1, Math.round(edge * side / Math.max(w, h))));
}

export async function previewReferenceImage({ buffer }, edge = 512) {
  const photo = await readStudioRaster(buffer);
  if (Math.max(photo.width, photo.height) > edge) photo.scaleToFit({ w: edge, h: edge });
  const mimeType = "image/png";
  return { mimeType, base64: (await photo.getBuffer(mimeType)).toString("base64") };
}

export async function prepareReferenceCanvas({ design, width, height }) {
  const source = await readStudioRaster(design.buffer);
  const scale = Math.min(width / source.width, height / source.height);
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  const x = Math.floor((width - w) / 2);
  const y = Math.floor((height - h) / 2);
  const frame = { x: x / width, y: y / height, w: w / width, h: h / height };
  if (source.width === width && source.height === height && source.mime === "image/png") return { design, frame };
  if (source.width !== w || source.height !== h) source.resize({ w, h });
  const canvas = w === width && h === height ? source : new Jimp({ width, height, color: 0xffffffff });
  if (canvas !== source) {
    // Copy rows so transparent pixels in the reference are preserved as well.
    for (let row = 0; row < h; row++) {
      source.bitmap.data.copy(canvas.bitmap.data, ((y + row) * width + x) * 4, row * w * 4, (row + 1) * w * 4);
    }
  }
  const mimeType = "image/png";
  const buffer = await canvas.getBuffer(mimeType);
  return { design: { filename: "reference-canvas.png", mimeType, base64: buffer.toString("base64"), buffer }, frame };
}

export function mapReferenceRegion(region, frame) {
  const mapPoint = ({ x, y }) => ({ x: frame.x + x * frame.w, y: frame.y + y * frame.h });
  if (region.points) return { points: region.points.map(mapPoint) };
  return { ...region, ...mapPoint(region), w: region.w * frame.w, h: region.h * frame.h };
}

function referenceFeatherPixels(width, height) {
  return Math.min(32, Math.max(1, Math.round(Math.min(width, height) * 0.012)));
}

export function addReferenceBlendMargins(regions, frame, width, height) {
  const padding = referenceFeatherPixels(width, height) + Math.round(Math.min(width, height) * 0.02);
  const padX = padding / width, padY = padding / height;
  // Allow for approximate visual coordinates and place the blend beyond the old silhouette.
  return regions.map(region => {
    const x = Math.max(frame.x, region.x - padX);
    const y = Math.max(frame.y, region.y - padY);
    const right = Math.min(frame.x + frame.w, region.x + region.w + padX);
    const bottom = Math.min(frame.y + frame.h, region.y + region.h + padY);
    return { x, y, w: right - x, h: bottom - y };
  });
}

export function constrainReferenceRepairRegions(regions, corrections, frame) {
  return corrections.flatMap(correction => regions.flatMap(region => {
    // A repair can cover missed edges and contact shadows near an existing edit.
    const xPad = Math.min(frame.w * 0.08, Math.max(frame.w * 0.03, region.w * 0.25));
    const yPad = Math.min(frame.h * 0.08, Math.max(frame.h * 0.03, region.h * 0.25));
    const left = Math.max(frame.x, correction.x, region.x - xPad);
    const top = Math.max(frame.y, correction.y, region.y - yPad);
    const right = Math.min(frame.x + frame.w, correction.x + correction.w, region.x + region.w + xPad);
    const bottom = Math.min(frame.y + frame.h, correction.y + correction.h, region.y + region.h + yPad);
    if (right <= left || bottom <= top) return [];
    if (regions.some(original => original.x <= left && original.y <= top &&
      original.x + original.w >= right && original.y + original.h >= bottom)) return [];
    return [{ x: left, y: top, w: right - left, h: bottom - top }];
  }));
}

function pixelBounds(region, width, height) {
  return {
    left: Math.round(region.x * width), right: Math.round((region.x + region.w) * width),
    top: Math.round(region.y * height), bottom: Math.round((region.y + region.h) * height),
  };
}

function solidBandDepth(data, offset, length, pixelStride, lineStride, limit) {
  const color = data.readUInt32BE(offset);
  for (let depth = 0; depth <= limit; depth++) {
    const line = offset + depth * lineStride;
    for (let i = 0; i < length; i++) {
      if (data.readUInt32BE(line + i * pixelStride) !== color) return depth;
    }
  }
  return 0;
}

function insideReferenceFrame({ data, width }, bounds) {
  const { left, right, top, bottom } = bounds;
  const rowStride = width * 4;
  const first = (top * width + left) * 4;
  const lastRow = first + (bottom - top - 1) * rowStride;
  const lastColumn = (right - left - 1) * 4;
  const color = data.readUInt32BE(first);
  if ([first + lastColumn, lastRow, lastRow + lastColumn].some(offset => data.readUInt32BE(offset) !== color)) return bounds;

  // Preserve an uninterrupted solid frame even when the estimated subject box crosses it.
  const horizontal = right - left, vertical = bottom - top;
  const limit = Math.floor(Math.min(horizontal, vertical) * 0.04);
  const topInset = solidBandDepth(data, first, horizontal, 4, rowStride, limit);
  const bottomInset = solidBandDepth(data, lastRow, horizontal, 4, -rowStride, limit);
  const leftInset = solidBandDepth(data, first, vertical, rowStride, 4, limit);
  const rightInset = solidBandDepth(data, first + lastColumn, vertical, rowStride, -4, limit);
  if (!topInset || !bottomInset || !leftInset || !rightInset) return bounds;
  return { left: left + leftInset, right: right - rightInset, top: top + topInset, bottom: bottom - bottomInset };
}

function isStraightReferenceEdge({ data, width }, position, start, end, vertical) {
  const stride = vertical ? 4 : width * 4;
  const samples = 12;
  let lighter = 0, darker = 0;
  for (let i = 0; i < samples; i++) {
    const along = Math.floor(start + (end - start) * (0.15 + 0.7 * (i + 0.5) / samples));
    const offset = (vertical ? along * width + position : position * width + along) * 4;
    const change = (data[offset] - data[offset - stride])
      + (data[offset + 1] - data[offset + 1 - stride])
      + (data[offset + 2] - data[offset + 2 - stride]);
    if (change >= 30) lighter++;
    if (change <= -30) darker++;
  }
  return Math.max(lighter, darker) >= 10;
}

function findProtectedEdge(bitmap, edge, start, end, vertical, radius) {
  if (end - start < 12) return null;
  const limit = vertical ? bitmap.width : bitmap.height;
  for (let distance = 0; distance <= radius; distance++) {
    const before = edge - distance, after = edge + distance;
    if (before > 0 && before < limit && isStraightReferenceEdge(bitmap, before, start, end, vertical)) return before;
    if (distance && after > 0 && after < limit && isStraightReferenceEdge(bitmap, after, start, end, vertical)) return after;
  }
  return null;
}

function protectReferenceRegion(mask, region, { bitmap }) {
  const { data, width, height } = bitmap;
  if (!region.points) {
    const bounds = pixelBounds(region, width, height);
    let { left, right, top, bottom } = bounds;
    if (region.snapToEdges) {
      const radius = Math.round(Math.min(width, height) * 0.025);
      const leftEdge = findProtectedEdge(bitmap, left, top, bottom, true, radius);
      const rightEdge = findProtectedEdge(bitmap, right, top, bottom, true, radius);
      left = leftEdge ?? left;
      right = rightEdge ?? right;
      // Both side edges establish a rectangle whose full height may exceed the visual estimate.
      const verticalRadius = leftEdge !== null && rightEdge !== null
        ? Math.min(radius * 3, Math.round((bottom - top) * 0.35)) : radius;
      top = findProtectedEdge(bitmap, top, left, right, false, Math.max(radius, verticalRadius)) ?? top;
      bottom = findProtectedEdge(bitmap, bottom, left, right, false, Math.max(radius, verticalRadius)) ?? bottom;
      if (left >= right || top >= bottom) ({ left, right, top, bottom } = bounds);
      // Keep short, solid gaps next to wide title strips, which fix the spacing of adjacent crops.
      if (right - left >= width * 0.2 && right - left >= (bottom - top) * 3) {
        const limit = Math.floor(Math.min(width, height) * 0.035);
        if (top > 0) top -= solidBandDepth(data, ((top - 1) * width + left) * 4,
          right - left, 4, -width * 4, Math.min(limit, top - 1));
        if (bottom < height) bottom += solidBandDepth(data, (bottom * width + left) * 4,
          right - left, 4, width * 4, Math.min(limit, height - bottom - 1));
      }
    }
    for (let y = top; y < bottom; y++) mask.fill(0, y * width + left, y * width + right);
    return;
  }

  const points = region.points.map(({ x, y }) => ({ x: x * width, y: y * height }));
  const top = Math.ceil(Math.min(...points.map(point => point.y)) - 0.5);
  const bottom = Math.ceil(Math.max(...points.map(point => point.y)) - 0.5);
  for (let y = top; y < bottom; y++) {
    // Clear only the spans inside the visible outline, using each pixel's center.
    const row = y + 0.5;
    const crossings = [];
    for (const [index, from] of points.entries()) {
      const to = points[(index + 1) % points.length];
      if ((from.y > row) === (to.y > row)) continue;
      crossings.push(from.x + (row - from.y) * (to.x - from.x) / (to.y - from.y));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const left = Math.ceil(crossings[i] - 0.5);
      const right = Math.ceil(crossings[i + 1] - 0.5);
      mask.fill(0, y * width + left, y * width + right);
    }
  }
}

function featherReferenceMask(mask, { left, right, top, bottom }, width, radius) {
  // Measure from the edge of the combined region so adjacent boxes don't leave seams.
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const pixel = y * width + x;
      if (!mask[pixel]) continue;
      const above = y === top ? radius : mask[pixel - width] + 1;
      const previous = x === left ? radius : mask[pixel - 1] + 1;
      mask[pixel] = Math.min(mask[pixel], above, previous);
    }
  }
  for (let y = bottom - 1; y >= top; y--) {
    for (let x = right - 1; x >= left; x--) {
      const pixel = y * width + x;
      if (!mask[pixel]) continue;
      const below = y === bottom - 1 ? radius : mask[pixel + width] + 1;
      const next = x === right - 1 ? radius : mask[pixel + 1] + 1;
      mask[pixel] = Math.min(mask[pixel], below, next);
    }
  }
}

function readFlatReferenceColor({ data, width }, { left, right, top, bottom }) {
  const x = Math.floor((left + right - 1) / 2), y = Math.floor((top + bottom - 1) / 2);
  const samples = [
    [left, top], [x, top], [right - 1, top], [left, y], [right - 1, y],
    [left, bottom - 1], [x, bottom - 1], [right - 1, bottom - 1],
  ];
  const counts = new Map();
  for (const [column, row] of samples) {
    const color = data.readUInt32BE((row * width + column) * 4);
    const count = (counts.get(color) ?? 0) + 1;
    if ((color & 255) === 255 && count >= 6) return color;
    counts.set(color, count);
  }
  return null;
}

function isSmallBackgroundShift(before, candidate, offset) {
  return before[offset + 3] === candidate[offset + 3]
    && Math.abs(before[offset] - candidate[offset]) <= 12
    && Math.abs(before[offset + 1] - candidate[offset + 1]) <= 12
    && Math.abs(before[offset + 2] - candidate[offset + 2]) <= 12;
}

function paintSubjectGuide(mask, { data, width, height }, { left, right, top, bottom }, color, value) {
  const w = right - left, h = bottom - top;
  const radius = 2 + Math.round(Math.min(width, height) * 0.022);
  const distance = Buffer.alloc(w * h, radius);
  let subjectPixels = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data.readUInt32BE(((top + y) * width + left + x) * 4) === color) continue;
      distance[y * w + x] = 0;
      subjectPixels++;
    }
  }
  if (subjectPixels < w * h * 0.02 || subjectPixels > w * h * 0.85) return false;
  featherReferenceMask(distance, { left: 0, right: w, top: 0, bottom: h }, w, radius);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (distance[y * w + x] < radius) mask[(top + y) * width + left + x] = value;
    }
  }
  return true;
}

function buildReferenceMask(original, { editRegions, protectedRegions = [], textRegions = [],
  frame = { x: 0, y: 0, w: 1, h: 1 }, guide = false }) {
  const { width, height } = original;
  const mask = Buffer.alloc(width * height);
  const radius = 1 + referenceFeatherPixels(width, height);
  const content = pixelBounds(frame, width, height);
  const inside = insideReferenceFrame(original.bitmap, content);
  const backgrounds = new Set();
  for (const [index, region] of [...editRegions, ...textRegions].entries()) {
    const bounds = pixelBounds(region, width, height);
    const left = Math.max(bounds.left, inside.left), right = Math.min(bounds.right, inside.right);
    const top = Math.max(bounds.top, inside.top), bottom = Math.min(bounds.bottom, inside.bottom);
    if (left >= right || top >= bottom) continue;
    const clipped = { left, right, top, bottom };
    const color = index < editRegions.length ? readFlatReferenceColor(original.bitmap, clipped) : null;
    if (!textRegions.length && color !== null) backgrounds.add(color);
    if (guide && color !== null && paintSubjectGuide(mask, original.bitmap, clipped, color, radius)) continue;
    for (let y = top; y < bottom; y++) mask.fill(radius, y * width + left, y * width + right);
  }
  if (!guide) featherReferenceMask(mask, inside, width, radius);
  for (const region of protectedRegions) protectReferenceRegion(mask, region, original);
  return { mask, radius, content, backgrounds };
}

export async function buildReferenceEditPng({ design, ...layout }) {
  const original = await readStudioRaster(design);
  const { mask } = buildReferenceMask(original, { ...layout, guide: true });
  if (!mask.some(value => value)) return null;
  const image = new Jimp({ width: original.width, height: original.height });
  for (let pixel = 0; pixel < mask.length; pixel++) image.bitmap.data[pixel * 4 + 3] = mask[pixel] ? 0 : 255;
  return image.getBuffer("image/png");
}

function readSolidBacking({ data, width }, { left, top, right, bottom }) {
  const step = Math.max(1, Math.floor(Math.min(right - left, bottom - top) / 48));
  const colors = new Map();
  let samples = 0, best = 0, backing;
  for (let y = top; y < bottom; y += step) {
    for (let x = left; x < right; x += step) {
      const color = data.readUInt32BE((y * width + x) * 4);
      samples++;
      if ((color & 255) !== 255) continue;
      const count = (colors.get(color) || 0) + 1;
      colors.set(color, count);
      if (count > best) { best = count; backing = color; }
    }
  }
  return best >= samples * 0.35 && best > 0 ? [backing >>> 24, backing >>> 16 & 255, backing >>> 8 & 255] : null;
}

function backingContrast(data, offset, color) {
  return Math.max(Math.abs(data[offset] - color[0]), Math.abs(data[offset + 1] - color[1]), Math.abs(data[offset + 2] - color[2]));
}

function readPlacementMatte({ data, width, height }, { left, top, right, bottom }, backing, allowed) {
  const pixels = new Uint8Array(width * height);
  let total = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0, sumYY = 0;
  let minX = right, minY = bottom, maxX = left, maxY = top;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const pixel = y * width + x, offset = pixel * 4;
      if ((allowed && !allowed[pixel]) || data[offset + 3] < 240 || backingContrast(data, offset, backing) <= 42) continue;
      pixels[pixel] = 1;
      total++; sumX += x; sumY += y; sumXX += x * x; sumXY += x * y; sumYY += y * y;
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  if (total < 36 || maxX <= minX || maxY <= minY) return null;
  const meanX = sumX / total, meanY = sumY / total;
  const varianceX = sumXX / total - meanX ** 2, varianceY = sumYY / total - meanY ** 2;
  const angle = 0.5 * Math.atan2(-2 * (sumXY / total - meanX * meanY), varianceY - varianceX);
  return { pixels, width, height, minX, minY, maxX, maxY, middleX: (minX + maxX) / 2,
    middleY: (minY + maxY) / 2, spanY: maxY - minY, angle };
}

function makePlacementLookup({ middleX, middleY, width, height }, [centerX, centerY, scale, angle]) {
  const cosine = Math.cos(angle) / scale, sine = Math.sin(angle) / scale;
  return (x, y) => {
    const dx = x - centerX, dy = y - centerY;
    const sourceX = Math.round(middleX + dx * cosine + dy * sine);
    const sourceY = Math.round(middleY + dy * cosine - dx * sine);
    return sourceX >= 0 && sourceY >= 0 && sourceX < width && sourceY < height ? sourceY * width + sourceX : -1;
  };
}

function measurePlacementMatch(target, source, bounds, allowed, step, lookup) {
  let overlap = 0, union = 0;
  for (let y = bounds.top; y < bounds.bottom; y += step) {
    for (let x = bounds.left; x < bounds.right; x += step) {
      const pixel = y * target.width + x;
      if (!allowed[pixel]) continue;
      const original = target.pixels[pixel], replacement = source.pixels[lookup(x, y)] || 0;
      overlap += original & replacement;
      union += original | replacement;
    }
  }
  return union ? overlap / union : 0;
}

function fitSubjectPlacement(target, subject, bounds, allowed) {
  const scale = target.spanY / subject.spanY;
  let pose = [target.middleX, target.middleY, scale, target.angle - subject.angle];
  const translation = Math.max(1, target.spanY * 0.021);
  for (const [stride, fraction] of [[6, 1], [4, 0.5], [3, 0.18], [2, 0.06]]) {
    const step = Math.max(1, Math.round(stride * target.width / 1024));
    const offsets = [translation, translation, scale * 0.065, 0.1].map(value => value * fraction);
    const score = candidate => measurePlacementMatch(target, subject, bounds, allowed, step, makePlacementLookup(subject, candidate));
    let best = score(pose);
    for (let pass = 0; pass < 12; pass++) {
      const previous = best;
      for (const [axis, distance] of offsets.entries()) {
        for (const direction of [-1, 1]) {
          const candidate = pose.slice();
          candidate[axis] += direction * distance;
          const match = score(candidate);
          if (match > best) { best = match; pose = candidate; }
        }
      }
      if (best === previous) break;
    }
  }
  return makePlacementLookup(subject, pose);
}

function alignReferenceCandidate(image, width, height) {
  if (Math.abs(image.width * height / (image.height * width) - 1) > 0.005) return false;
  if (image.width !== width || image.height !== height) image.resize({ w: width, h: height });
  return true;
}

export async function restoreReferenceSubjectPlacement({ design, image, subject, editRegions, textRegions, protectedRegions, frame }) {
  if (!subject || textRegions.length || !protectedRegions.some(region => region.snapToEdges)) return null;
  const [original, generated, photo] = await Promise.all([design, image, subject].map(readStudioRaster));
  const { width, height } = original;
  if (!alignReferenceCandidate(generated, width, height)) return null;
  const boxes = editRegions.map(region => pixelBounds(region, width, height));
  const bounds = { left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)),
    right: Math.max(...boxes.map(box => box.right)), bottom: Math.max(...boxes.map(box => box.bottom)) };
  const sourceBounds = { left: 0, top: 0, right: photo.width, bottom: photo.height };
  const background = readSolidBacking(original.bitmap, bounds), photoBacking = readSolidBacking(photo.bitmap, sourceBounds);
  if (!background || !photoBacking) return null;
  const { mask } = buildReferenceMask(original, { editRegions, protectedRegions, frame });
  const target = readPlacementMatte(original.bitmap, bounds, background, mask);
  const source = readPlacementMatte(photo.bitmap, sourceBounds, photoBacking);
  if (!target || !source || source.minX === 0 || source.minY === 0 || source.maxX === photo.width - 1 || source.maxY === photo.height - 1) return null;
  const lookup = fitSubjectPlacement(target, source, bounds, mask);
  const step = Math.max(1, Math.round(width / 512));
  const match = measurePlacementMatch(target, source, bounds, mask, step, lookup);
  if (match < 0.95) return null;
  const current = readPlacementMatte(generated.bitmap, bounds, background, mask);
  const currentMatch = current ? measurePlacementMatch(target, current, bounds, mask, step, (x, y) => y * width + x) : 0;
  if (match - currentMatch < 0.025) return null;

  // The photo matches the original pose. Replace the subject behind the original foreground.
  const edited = original.clone();
  const before = original.bitmap.data, from = photo.bitmap.data, after = edited.bitmap.data;
  for (let y = bounds.top; y < bounds.bottom; y++) {
    for (let x = bounds.left; x < bounds.right; x++) {
      const pixel = y * width + x;
      if (!mask[pixel]) continue;
      const offset = pixel * 4, sample = lookup(x, y) * 4;
      const contrast = sample < 0 ? 0 : backingContrast(from, sample, photoBacking);
      const alpha = Math.max(0, Math.min(1, (contrast - 12) / 30)) * (sample < 0 ? 0 : from[sample + 3] / 255);
      if (!target.pixels[pixel] && (!alpha || backingContrast(before, offset, background) > 12)) continue;
      for (let channel = 0; channel < 3; channel++) {
        const value = alpha ? from[sample + channel] + (1 - alpha) * (background[channel] - photoBacking[channel]) : background[channel];
        after[offset + channel] = Math.round(Math.max(0, Math.min(255, value)));
      }
    }
  }
  return edited.getBuffer("image/png");
}

export async function applyReferenceEdits({ design, image, width, height, ...layout }) {
  if (!layout.editRegions?.length) throw new Error("无法定位可替换的主体区域");
  const [original, edited] = await Promise.all([readStudioRaster(design), readStudioRaster(image)]);
  if (original.width !== width || original.height !== height || !alignReferenceCandidate(edited, width, height)) {
    throw new Error("候选图画幅与参考底稿不一致，无法对齐");
  }
  const { mask, radius, content, backgrounds } = buildReferenceMask(original, layout);
  const canvas = original.clone();
  const before = original.bitmap.data, after = canvas.bitmap.data, candidate = edited.bitmap.data;
  let editable = 0, changed = false;
  for (let pixel = 0; pixel < mask.length; pixel++) {
    if (!mask[pixel]) continue;
    editable++;
    const opacity = mask[pixel] / radius;
    const offset = pixel * 4;
    if (backgrounds.size && backgrounds.has(before.readUInt32BE(offset)) && isSmallBackgroundShift(before, candidate, offset)) continue;
    for (let channel = offset; channel < offset + 4; channel++) {
      after[channel] = Math.round(before[channel] + (candidate[channel] - before[channel]) * opacity);
      if (before[channel] !== after[channel]) changed = true;
    }
  }
  if (!editable || editable === (content.right - content.left) * (content.bottom - content.top)) {
    throw new Error("无法将主体替换限制在局部范围内");
  }
  if (!changed) throw new Error("候选图未修改允许替换的区域");
  for (let pixel = 0; pixel < mask.length; pixel++) {
    if (!mask[pixel] && before.readUInt32BE(pixel * 4) !== after.readUInt32BE(pixel * 4)) {
      throw new Error("成品核对未通过：参考图保护区域发生变化");
    }
  }
  return canvas.getBuffer("image/png");
}

export async function finalizeReferencePage({ image, width, height, format }) {
  const page = await readStudioRaster(image);
  const mime = toOutputFormatMimeType(format);
  if (page.width === width && page.height === height && page.mime === mime) return image;
  if (page.width !== width || page.height !== height) {
    // Keep the entire layout, including captions at the edges, if the model returns another ratio.
    page.background = 0xffffffff;
    page.contain({ w: width, h: height });
  }
  return page.getBuffer(mime);
}
