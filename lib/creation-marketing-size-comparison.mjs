import { readCreationSizeMeasurements } from "./creation-planner.mjs";
import { CREATION_SKU_COLOR_NAME_OPTIONS } from "./creation-sku-colors.mjs";
import { hasMarketingMeasurementOverlay } from "./creation-marketing-plan.mjs";
import { CREATION_MARKETING_SUBJECT_BINDING, CREATION_SIZE_PHOTO_MARKER } from "./creation-generation-parameters.mjs";

const words = {
  en: ["Size guide", "Option", "Length", "Width", "Height", "Depth", "Diameter", "Standard", "Large", "One size", "Black", "Khaki"],
  "zh-CN": ["尺寸对照", "款式", "长度", "宽度", "高度", "厚度", "直径", "标准", "加大", "均码", "黑色", "卡其"],
  ja: ["サイズ一覧", "種類", "長さ", "幅", "高さ", "厚さ", "直径", "標準", "大きめ", "フリー", "ブラック", "カーキ"],
  ko: ["사이즈 안내", "옵션", "길이", "너비", "높이", "두께", "지름", "표준", "대형", "프리", "블랙", "카키"],
  fr: ["Guide des tailles", "Modèle", "Longueur", "Largeur", "Hauteur", "Épaisseur", "Diamètre", "Standard", "Grande taille", "Taille unique", "Noir", "Kaki"],
  de: ["Größenübersicht", "Variante", "Länge", "Breite", "Höhe", "Tiefe", "Durchmesser", "Standard", "Groß", "Einheitsgröße", "Schwarz", "Khaki"],
  es: ["Guía de tallas", "Modelo", "Largo", "Ancho", "Altura", "Grosor", "Diámetro", "Estándar", "Grande", "Talla única", "Negro", "Caqui"],
  it: ["Guida alle taglie", "Modello", "Lunghezza", "Larghezza", "Altezza", "Spessore", "Diametro", "Standard", "Grande", "Taglia unica", "Nero", "Cachi"],
  pt: ["Guia de tamanhos", "Modelo", "Comprimento", "Largura", "Altura", "Espessura", "Diâmetro", "Padrão", "Grande", "Único", "Preto", "Cáqui"],
  nl: ["Maattabel", "Model", "Lengte", "Breedte", "Hoogte", "Diepte", "Diameter", "Standaard", "Groot", "Eén maat", "Zwart", "Kaki"],
  pl: ["Tabela rozmiarów", "Wariant", "Długość", "Szerokość", "Wysokość", "Grubość", "Średnica", "Standard", "Duży", "Uniwersalny", "Czarny", "Khaki"],
  uk: ["Розміри", "Варіант", "Довжина", "Ширина", "Висота", "Товщина", "Діаметр", "Стандарт", "Великий", "Універсальний", "Чорний", "Хакі"],
  ru: ["Размеры", "Вариант", "Длина", "Ширина", "Высота", "Толщина", "Диаметр", "Стандарт", "Большой", "Единый", "Чёрный", "Хаки"],
};
const axes = ["length", "width", "height", "depth", "diameter", "sides"];
const sizes = { en: "Size", "zh-CN": "尺寸", ja: "サイズ", ko: "치수", fr: "Dimensions", de: "Maße", es: "Medidas", it: "Misure", pt: "Medidas", nl: "Maten", pl: "Wymiary", uk: "Розмір", ru: "Размер" };
const list = value => Array.isArray(value) ? value : [];
const unique = values => [...new Set(values)];
const physicalView = /掌心|手背|正面|背面|侧面|实拍|成对|平铺|平放|外观|视角|俯拍|拉链|缝线|按键|实物展示|front view|back view|side view|flat lay|photograph|pair of|product is pictured/iu;
const measurement = /\d+(?:[.,]\d+)?\s*(?:cm|mm|m|inches|inch|in|ft|厘米|毫米|米|英寸)(?![a-z])/iu;
const sameValue = (a, b) => a.baseValue === b.baseValue || Math.abs(a.baseValue - b.baseValue) < 0.001;

function groupName(group, lang, note) {
  const label = group.label || /(?:黑色|卡其色?|black|khaki)\s*(?:标准|加大|均码|standard|large|one size|universal size)?/iu.exec(note)?.[0] || "";
  const color = group.color || /黑色|卡其色?|black|khaki/iu.exec(label)?.[0] || "";
  const size = (!measurement.test(group.size) && group.size) || (!group.label && /universal size|one size|均码/iu.exec(note)?.[0]);
  const option = CREATION_SKU_COLOR_NAME_OPTIONS.find(entry => entry.tokens.includes(color.toLowerCase()) || entry.zh === color + "色");
  const localColor = option?.en === "black" ? lang[10] : option?.en === "khaki" ? lang[11]
    : option && option.zh.startsWith(color) && lang !== words["zh-CN"] ? option.en : color;
  const raw = group.variant || size || label;
  const aliases = option ? [...option.tokens, option.zh.replace(/色$/u, "")] : [color];
  const prefix = [...aliases, localColor].find(token => token && raw.toLowerCase().startsWith(token.toLowerCase())
    && (!/[a-z]$/iu.test(token) || !/^[a-z]/iu.test(raw.slice(token.length))));
  const variant = raw.slice(prefix?.length || 0).replace(/^[\s/–—-]+|[\s/]+$/gu, "") || size || "";
  const [base, ...details] = variant.split(/\s*\/\s*/u);
  const localSize = /^(?:均码|通用款|universal size|one size)$/iu.test(base)
    ? [lang[9], ...details.filter(value => !/^(?:标准|standard)$/iu.test(value))].join(" / ")
    : /^(?:标准|standard)(?:款|码| size)?$/iu.test(variant) ? lang[7]
      : /^(?:加大|large)(?:款|码| size)?$/iu.test(variant) ? lang[8] : variant;
  const name = unique([localColor, localSize].filter(Boolean)).join(" ");
  return name && name.length <= 64 && !measurement.test(name) && !/\.(?:png|jpe?g|webp)$/iu.test(name) ? name : "";
}

function measurements(lines, mode) {
  const values = new Map();
  for (const line of lines) {
    for (const fact of readCreationSizeMeasurements(line, mode)) {
      const previous = values.get(fact.normalizedLabel);
      if (previous && !sameValue(previous, fact)) return null;
      values.set(fact.normalizedLabel, fact);
    }
  }
  return values;
}

export function marketingSizeSourceCount(roles) {
  return list(roles).reduce((sum, entry) => sum + (entry.dimensionGroups?.filter(group =>
    [group.size, group.note, ...list(group.specs)].some(value => measurement.test(value))).length
    || Number(entry.role === "dimensions" && measurement.test(entry.note))), 0);
}

export function collectMarketingSizeGroups(plan, referenceCount = Infinity) {
  const groups = [];
  const lang = words[plan.targetLanguage] || words.en;
  const mode = plan.dimensionUnitMode || "both";
  const conflicts = list(plan.productInsights?.conflicts);
  const confirmed = list(plan.productInsights?.confirmedFacts);
  const specs = confirmed.filter(fact => fact.kind === "spec" && measurement.test(fact.text));
  const disputed = new Set();
  const roles = list(plan.referenceImageRoles).filter(entry => entry.index > 0 && entry.index <= referenceCount);
  for (const entry of roles) {
    const facts = specs.filter(fact => list(fact.referenceIndexes).includes(entry.index));
    if (entry.role !== "dimensions" && !entry.dimensionGroups?.length
      && !((facts.length || measurement.test(entry.note)) && /尺寸|measurements|dimensions/iu.test(entry.note))) continue;
    const source = entry.dimensionGroups?.length ? entry.dimensionGroups : [{}];
    for (const group of source) {
      if (/包装|外箱|配件|附件|package|accessor|carton/iu.test([group.label, group.note, group.variant].join(" "))) continue;
      const bindings = roles.filter(role => list(group.referenceIndexes).includes(role.index)
        || role.filename && list(group.filenames).includes(role.filename));
      if (list(group.referenceIndexes).length && !bindings.length) continue;
      const note = [entry.note, group.note].join(" ");
      const fallback = [group.size, group.note, source.length === 1 && entry.note].find(value => measurement.test(value));
      const lines = group.specs?.some(line => measurement.test(line)) ? group.specs
        : fallback ? [fallback] : source.length === 1 ? facts.map(fact => fact.text) : [];
      if (conflicts.some(issue => [entry, ...bindings].some(role => list(issue.referenceIndexes).includes(role.index))
        || facts.some(fact => list(issue.factIds).includes(fact.id))
        || list(issue.claims).some(claim => [note, ...lines].some(line => line.includes(claim))))) continue;
      const values = measurements(lines, mode);
      if (!values?.size) continue;
      const supporting = [];
      let conflict = false;
      for (const fact of facts) {
        const evidence = measurements([fact.text], mode);
        if (!evidence?.size) continue;
        const overlap = [...evidence.keys()].filter(axis => values.has(axis));
        if (!overlap.length) continue;
        if (overlap.every(axis => sameValue(values.get(axis), evidence.get(axis)))) supporting.push(fact.id);
        else if (source.length === 1 && fact.referenceIndexes.length === 1) conflict = true;
      }
      if (conflict) continue;
      const cells = Object.fromEntries(axes.filter(axis => values.has(axis)).map(axis => {
        const fact = values.get(axis);
        return [axis, fact.text.slice(fact.label.length).trim().replace(/(\d)(mm|cm|m|in|ft)\b/gu, "$1 $2")];
      }));
      if (!Object.keys(cells).length) continue;
      const name = groupName(group, lang, note);
      const label = name || lang[1] + " " + (groups.length + 1);
      const previous = groups.find(row => name ? row.label.toLowerCase() === name.toLowerCase()
        : row.label.startsWith(lang[1] + " ") && JSON.stringify(row.cells) === JSON.stringify(cells));
      const pictured = [...bindings, entry].find(role => {
        const description = role === entry ? note : role.note;
        return !/纯文字|仅文字|无实物|没有实物|无商品图|text.only|no (?:product|photo)/iu.test(description)
          && (physicalView.test(description) || role.role === "product" || role.role === "reference-product"
            || confirmed.some(fact => fact.kind === "appearance" && list(fact.referenceIndexes).includes(role.index)));
      });
      if (previous) {
        if (JSON.stringify(previous.cells) !== JSON.stringify(cells)) disputed.add(previous.label);
        else {
          previous.factIds = unique([...previous.factIds, ...supporting]);
          if (pictured && !previous.viewIndex) previous.viewIndex = pictured.index;
        }
        continue;
      }
      groups.push({ label, cells, referenceIndex: entry.index, factIds: supporting, viewIndex: pictured?.index || 0,
        ...(group.color ? { color: group.color } : {}) });
    }
  }
  return groups.filter(row => !disputed.has(row.label));
}

export function sizeShot(row) {
  const brief = row?.creative_brief || row?.creativeBrief;
  const copy = [...list(brief?.canvas_copy), ...list(brief?.panels).flatMap(panel => list(panel?.copy))];
  const directions = [row?.prompt, row?.image_prompt, brief?.scene, brief?.action, brief?.framing, brief?.layout,
    ...list(brief?.panels).map(panel => panel?.visual)].join("\n")
    .replace(/\d+(?:[–-]\d+)?\s*mm\s*(?=[，, ]*\s*(?:微距|近景|镜头|焦距|侧前|俯拍|macro|lens|close.up))/giu, "")
    .replace(/无(?:尺寸|测量)(?:标线|线|标注|箭头)/gu, "");
  return hasMarketingMeasurementOverlay(directions.replace(/重量|weight|\d+\s*(?:kg|g|oz|克)\b/giu, ""))
    || copy.some(entry => measurement.test(entry?.text))
    || ["variant-comparison", "spec-table"].includes(row?.image_type || row?.imageType)
      && measurement.test([directions, brief?.new_information, brief?.evidence_focus].join(" "));
}

export function buildSizeComparison(groups, language) {
  const lang = words[language] || words.en;
  const keys = axes.filter(axis => groups.some(group => group.cells[axis]));
  const headings = [lang[1], ...keys.map(key => key === "sides" ? sizes[language] || sizes.en : lang[axes.indexOf(key) + 2])];
  const rows = groups.map(group => [group.label, ...keys.map(key => group.cells[key] || "—")]);
  return { title: lang[0], headings, rows, sources: groups.map(group => group.referenceIndex), views: groups.map(group => group.viewIndex) };
}

export function sizeComparisonPrompt(table, references) {
  const shots = table.views.flatMap((index, row) => {
    const position = references.indexOf(index) + 1;
    if (!position) return [];
    const [name, ...dimensions] = table.rows[row];
    return ["Group " + (row + 1) + " from attachment " + position + " — " + name + ", " + dimensions.join(" × ")];
  });
  return [
    references.length ? CREATION_MARKETING_SUBJECT_BINDING : "",
    CREATION_SIZE_PHOTO_MARKER + " Pure white background. No added text or graphics. Preserve product markings.",
    shots.length ? "One sample per group, left to right, same view and baseline. Match color and piece count. Use " + table.headings.slice(1).join(" × ") + " for scale only."
      : "Show the primary product once.",
    ...shots,
  ].filter(Boolean).join("\n");
}
