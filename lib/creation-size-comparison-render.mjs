import { Resvg } from "@resvg/resvg-js";
import { readStudioRaster } from "./gallery-thumbnail.mjs";
import { toOutputFormatMimeType } from "./output-format-options.mjs";

function cellText(value, x, y, width, size, color, weight = 400, align = "middle") {
  const text = value.replace(/[\u0000-\u001f]/gu, " ").trim();
  const em = [...text].reduce((sum, char) => sum + (/[^\u0000-\u02ff]/u.test(char) ? 1 : /[MW@]/u.test(char) ? 0.96 : 0.63), 0);
  const fontSize = Math.min(size, width / Math.max(em, 1));
  const safe = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<text x="${x}" y="${y + fontSize * 0.35}" text-anchor="${align}" font-size="${fontSize}" font-weight="${weight}" fill="${color}">${safe}</text>`;
}

// 只压缩白色背景的上下留白，保留完整的商品轮廓。
function photoBounds({ data, width, height }) {
  const blank = y => {
    for (let offset = y * width * 4, end = offset + width * 4; offset < end; offset += 4) {
      if (data[offset + 3] > 0 && Math.min(data[offset], data[offset + 1], data[offset + 2]) < 250) return false;
    }
    return true;
  };
  let top = 0;
  let bottom = height;
  while (top < height && blank(top)) top++;
  if (top === height) return { top: 0, height };
  while (bottom > top && blank(bottom - 1)) bottom--;
  return { top, height: bottom - top };
}

export async function renderCreationSizeComparison(buffer, { title, headings, rows }, format) {
  if (!Array.isArray(headings) || headings.length < 2 || headings.length > 7
    || !Array.isArray(rows) || rows.length < 2 || rows.length > 60
    || rows.some(row => !Array.isArray(row) || row.length !== headings.length)
    || [title, ...headings, ...rows.flat()].some(value => typeof value !== "string" || !value.trim() || value.length > 256)) {
    throw new Error("尺寸对照表不完整，请重新规划这张图。");
  }
  const photo = await readStudioRaster(buffer);
  const { width, height } = photo.bitmap;
  const bounds = photoBounds(photo.bitmap);
  const margin = Math.min(width, height) * 0.046;
  const inner = width - 2 * margin;
  const unit = Math.min(inner / 1000, (height * 0.68 - margin) / (160 + rows.length * 105));
  const rowHeight = unit * 105;
  const headerHeight = unit * 68;
  const tableTop = height - margin - rows.length * rowHeight - headerHeight;
  const photoHeight = tableTop - 112 * unit - margin;
  const scale = Math.min(inner / width, photoHeight / bounds.height);
  const photoY = margin + (photoHeight - scale * bounds.height) / 2 - bounds.top * scale;
  const image = (await photo.getBuffer("image/png")).toString("base64");
  const ink = "#1E2B34";
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" font-family="Arial, Microsoft YaHei, Noto Sans CJK SC, sans-serif">`,
    `<rect width="100%" height="100%" fill="white"/>`,
    `<clipPath id="photo"><rect width="${width}" height="${photoHeight + margin}"/></clipPath>`,
    `<g clip-path="url(#photo)"><image x="${(width - width * scale) / 2}" y="${photoY}" width="${width * scale}" height="${height * scale}" xlink:href="data:image/png;base64,${image}"/></g>`,
    cellText(title, margin, tableTop - 51 * unit, inner, 47 * unit, ink, 700, "start"),
    `<rect x="${margin}" y="${tableTop}" width="${inner}" height="${headerHeight}" rx="${10 * unit}" fill="${ink}"/>`,
  ];
  const labelWidth = inner * (headings.length > 3 ? 0.28 : 0.38);
  const columnWidth = (inner - labelWidth) / (headings.length - 1);
  for (const [i, row] of [headings, ...rows].entries()) {
    const top = i ? tableTop + headerHeight + (i - 1) * rowHeight : tableTop;
    const mid = top + (i ? rowHeight : headerHeight) / 2;
    if (i) {
      if (i % 2 === 0) svg.push(`<rect x="${margin}" y="${top}" width="${inner}" height="${rowHeight}" fill="#F3F6F7"/>`);
      svg.push(`<path d="M${margin} ${top + rowHeight}h${inner}" stroke="#CDD7DA" stroke-width="${1.3 * unit}"/>`);
    }
    row.forEach((value, j) => {
      const x = j ? margin + labelWidth + (j - 0.5) * columnWidth : margin + 22 * unit;
      const space = (j ? columnWidth : labelWidth) - 36 * unit;
      const pair = i && j && value.match(/^(.+?)\s*\((.+)\)$/u);
      if (pair) {
        svg.push(cellText(pair[1], x, mid - 17 * unit, space, 34 * unit, ink, 700),
          cellText(pair[2], x, mid + 20 * unit, space, 26 * unit, "#465F6A"));
      } else {
        svg.push(cellText(value, x, mid, space, (i ? 32 : 28) * unit, i ? ink : "#FFFFFF", 700, j ? "middle" : "start"));
      }
    });
  }
  const png = Buffer.from(new Resvg(svg.join("") + "</svg>", { font: { loadSystemFonts: true } }).render().asPng());
  const mime = toOutputFormatMimeType(format);
  return mime === "image/png" ? png : (await readStudioRaster(png)).getBuffer(mime, { quality: 95 });
}
