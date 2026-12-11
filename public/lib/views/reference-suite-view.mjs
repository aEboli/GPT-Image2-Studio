import { REFERENCE_ANALYSIS_LANGUAGE_OPTIONS, REFERENCE_SUITE_ORIGINAL_LANGUAGE } from "../reference-analysis-language.mjs?v=20261126-subject-replacement";
import { buildCreationReferenceLightboxItem } from "../creation-reference-lightbox.mjs";
import { createGenerationLoadingShell, stopGenerationLoadingShell, updateGenerationLoadingShell } from "../generation-loading.mjs";
import { setImageRevealSource } from "../image-reveal.mjs";
import { getOutputFormatOptions } from "../output-format-options.mjs";

const api = "/api/reference-suite/";
const statuses = { generating: "生成中", queued: "等待生成", completed: "已完成", partial_failed: "部分失败", failed: "失败" };
const stages = {
  queued: { label: "排队中", group: "waiting" },
  analyzing_subjects: { label: "正在分析主体", group: "active", animation: "connecting" },
  waiting_subjects: { label: "正在分析主体", group: "waiting" },
  planning: { label: "正在定位替换区域", group: "active", animation: "connecting" },
  waiting_turn: { label: "排队等待出图", group: "waiting" },
  awaiting_image: { label: "等待图像返回", group: "active", animation: "generating" },
  finalizing: { label: "正在保存成品", group: "active", animation: "saving" },
  compositing: { label: "正在合成", group: "active", animation: "saving" },
  completed: { label: "已完成", group: "completed" },
  failed: { label: "失败", group: "failed" },
  missing: { label: "成品缺失", group: "failed" },
  unknown: { label: "仍在处理", group: "unknown" },
};
const routeNames = { a: "路由模式", b: "直连模式", c: "Gemini", d: "Grok" };
const currentKey = "reference-suite-current";
function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
async function request(path, options) {
  const response = await fetch(api + path, { cache: "no-store", ...options });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw Object.assign(new Error(payload?.message || "请求失败（HTTP " + response.status + "）"), { status: response.status });
  }
  return response.json().catch(error => {
    if (error instanceof SyntaxError) throw Object.assign(new Error("服务器响应格式无效"), { status: response.status });
    throw error;
  });
}
function createPoller({ active, path, root, interval, render }) {
  let timer, requestController;
  const notice = node("p", "", "rs-feedback");
  notice.setAttribute("role", "status");
  function stop() {
    clearTimeout(timer);
    requestController?.abort();
    requestController = null;
  }
  async function poll(initial) {
    stop();
    if (!active()) return;
    const controller = requestController = new AbortController();
    let data;
    try { data = initial || await request(path(), { signal: controller.signal }); }
    catch (error) {
      if (controller.signal.aborted || !active()) return;
      const retry = error.status === undefined || error.status === 408 || error.status === 429 ||
        (error.status >= 500 && error.status < 600);
      notice.textContent = error.message + (retry ? "，将自动重试" : "");
      root.prepend(notice);
      if (retry) timer = setTimeout(poll, interval);
      return;
    }
    if (controller.signal.aborted || !active()) return;
    notice.remove();
    if (render(data)) timer = setTimeout(poll, interval);
  }
  return { poll, stop };
}
function button(title, className, onClick, label = title) {
  const action = node("button", title, className);
  action.type = "button";
  action.setAttribute("aria-label", label);
  action.onclick = onClick;
  return action;
}
function previewButton(url, name, className, onClick) {
  const control = button("", className, onClick, name);
  const img = node("img");
  setImageRevealSource(img, url, { alt: "", decoding: "async", loading: "lazy" });
  control.append(img);
  return control;
}
function openSource(openLightbox, sources, index) {
  const items = sources.map(({ name, url }, i) => buildCreationReferenceLightboxItem({ id: i + 1, filename: name, previewUrl: url }));
  openLightbox(items[index], { items });
}
function pageStage(set, item) {
  if (item.imageUrl) return stages.completed;
  if (item.status === "completed") return stages.missing;
  if (item.status === "queued" && set.status === "generating") {
    if (set.phase === "analyzing_subjects") return set.items.length === 1 ? stages.analyzing_subjects : stages.waiting_subjects;
    if (!set.phase) return stages.unknown;
  }
  return stages[item.status] || stages.unknown;
}
function batchLabel(set) {
  return set.phase === "analyzing_subjects" && set.status === "generating" ? "正在分析主体（整批共用）" : statuses[set.status];
}
function progressSummary(set, pages) {
  const total = pages.length + " 张";
  if (pages.length === 1) return set.items[0].imageUrl ? "已完成 · " + total : total;
  if (set.phase === "analyzing_subjects" || set.status === "completed" || set.status === "failed") {
    return batchLabel(set) + " · " + total;
  }
  const labels = { completed: "成功", failed: "失败", waiting: "等待", active: "处理中", unknown: "处理中（阶段未记录）" };
  const counts = { completed: 0, failed: 0, waiting: 0, active: 0, unknown: 0 };
  for (const { group } of pages) counts[group]++;
  const groups = Object.entries(counts).filter(([, count]) => count > 0)
    .map(([group, count]) => labels[group] + " " + count);
  if (groups.length === 1) return groups[0] + " 张";
  return [batchLabel(set), total, ...groups].join(" · ");
}
function createResultView(root, openLightbox, details = false) {
  const summary = node("p", "", "rs-summary");
  summary.setAttribute("role", "status");
  const grid = node("div", "", "creation-result-grid");
  let set, cards = [];

  function openResult(index) {
    const items = set.items.flatMap(({ imageUrl }, i) => imageUrl ? [{
      id: `reference-suite:${set.id}:${i}`, filename: imageUrl.split("/").pop(), imageUrl,
      createdAt: set.createdAt, ...set.params, ratioLabel: set.params.ratio, isCreationRecordItem: true,
    }] : []);
    openLightbox(items.find(item => item.id === `reference-suite:${set.id}:${index}`), { items });
  }

  function stop() {
    for (const card of cards) stopGenerationLoadingShell(card.loading);
  }

  function mountBatch() {
    root.replaceChildren(summary);
    const { imageRoute, imageModel, targetLanguage, format, ratio, size } = set.params;
    if (imageRoute) root.append(node("p", [routeNames[imageRoute] || imageRoute, imageModel].filter(Boolean).join(" · "), "rs-meta"));
    if (details) {
      const language = targetLanguage === REFERENCE_SUITE_ORIGINAL_LANGUAGE.value ? REFERENCE_SUITE_ORIGINAL_LANGUAGE
        : REFERENCE_ANALYSIS_LANGUAGE_OPTIONS.find(o => o.value === targetLanguage);
      root.append(node("p", [language?.label || targetLanguage, format.toUpperCase(), ratio, size].join(" · "), "rs-meta"));
      if (set.facts) root.append(node("p", set.facts, "rs-saved-facts"));
      const subjects = node("div", "", "rs-sources");
      subjects.append(node("span", "主体原图"));
      set.subjects.forEach((subject, i) => subjects.append(previewButton(subject.url, subject.name, "rs-source-button", () => openSource(openLightbox, set.subjects, i))));
      root.append(subjects);
    }
    grid.replaceChildren();
    cards = set.items.map((_, index) => {
      const tile = node("figure", "", "creation-card");
      const media = node("div", "", "creation-card-media rs-stage");
      media.style.aspectRatio = ratio.replace(":", " / ");
      const caption = node("figcaption");
      const title = `第 ${index + 1} 张`;
      caption.append(node("span", title), button("参考原图", "rs-reference-button", () => openSource(openLightbox, set.designs, index), `${title}参考原图`));
      tile.append(media, caption);
      grid.append(tile);
      return { media, title };
    });
    root.append(grid);
  }

  return {
    stop,
    clear(message) { stop(); cards = []; set = null; root.replaceChildren(node("p", message, "asset-empty-state")); },
    render(next) {
      const changedBatch = next.id !== set?.id || next.items.length !== cards.length;
      if (changedBatch) stop();
      set = next;
      if (changedBatch) mountBatch();
      const pages = set.items.map(item => pageStage(set, item));
      const text = progressSummary(set, pages);
      if (summary.textContent !== text) summary.textContent = text;
      set.items.forEach(({ imageUrl, error }, index) => {
        const { label, group, animation } = pages[index];
        const card = cards[index];
        const { media, title } = card;
        const busy = set.status === "generating" && ["active", "waiting", "unknown"].includes(group);
        const version = JSON.stringify([label, group, busy, imageUrl, error]);
        if (version === card.version && (!busy || card.loading?.active)) return;
        card.version = version;
        media.dataset.stage = group;
        media.setAttribute("aria-busy", String(busy));
        media.classList.toggle("is-loading", busy);
        if (busy) {
          const options = { label, key: `reference-suite:${set.id}:${index}`, stage: animation || "queued", mode: animation ? "generating" : "waiting" };
          if (card.loading) updateGenerationLoadingShell(card.loading, options);
          else {
            card.loading = createGenerationLoadingShell(document, options);
            card.loading.shell.setAttribute("aria-live", "off");
            media.replaceChildren(card.loading.shell);
          }
          return;
        }
        stopGenerationLoadingShell(card.loading);
        card.loading = null;
        media.replaceChildren(imageUrl
          ? previewButton(imageUrl, `查看${title}成品`, "creation-result-preview-media rs-result-button", () => openResult(index))
          : node("span", error ? `${label} · ${error}` : label, "rs-stage-message"));
      });
    },
  };
}

function mountRecords(state, openLightbox) {
  const list = document.getElementById("referenceSuiteSets");
  const detail = document.getElementById("referenceSuiteDetail");
  const result = createResultView(detail, openLightbox, true);
  const buttons = new Map();
  let selectedId, records = new Map();
  function select(set) {
    selectedId = set.id;
    result.render(set);
    for (const [id, { control }] of buttons) {
      const active = id === selectedId;
      control.classList.toggle("active", active);
      control.setAttribute("aria-pressed", String(active));
    }
  }
  const poller = createPoller({
    active: () => state.activeView === "reference-suite-record", path: () => "sets", root: detail, interval: 2500,
    render({ sets }) {
      records = new Map(sets.map(set => [set.id, set]));
      for (const [id, { control }] of buttons) {
        if (records.has(id)) continue;
        control.remove();
        buttons.delete(id);
      }
      if (!sets.length) {
        result.clear("暂无参考图生图记录");
        return false;
      }
      sets.forEach((set, index) => {
        if (!buttons.has(set.id)) {
          const control = button("", "creation-record", () => select(records.get(set.id)), set.subjects[0].name);
          const meta = node("small");
          control.append(node("strong", set.subjects[0].name), meta);
          buttons.set(set.id, { control, meta });
        }
        const { control, meta } = buttons.get(set.id);
        const text = `${new Date(set.createdAt).toLocaleString()} · ${set.items.length} 张 · ${batchLabel(set)}`;
        if (meta.textContent !== text) meta.textContent = text;
        if (list.children[index] !== control) list.insertBefore(control, list.children[index] || null);
      });
      select(records.get(selectedId) || sets[0]);
      return sets.some(set => set.status === "generating");
    },
  });
  return { activate: poller.poll, deactivate() { poller.stop(); result.stop(); } };
}
export function mountView({ view, state, renderSizeOptions, getVisibleRatios, appendCurrentConfigToFormData, openLightbox }) {
  if (view === "reference-suite-record") return mountRecords(state, openLightbox);
  const form = document.getElementById("referenceSuiteForm");
  const fields = form.elements, submit = form.querySelector('[type="submit"]');
  const feedback = form.querySelector(".rs-feedback");
  const submitHint = form.querySelector(".rs-submit-hint");
  const results = document.getElementById("referenceSuiteResults");
  const result = createResultView(results, openLightbox);
  const groups = { designs: [], subjects: [] };
  const clearGroups = [];
  let pending = false, currentId = "";
  try { currentId = sessionStorage.getItem(currentKey) || ""; } catch {}
  fields.targetLanguage.replaceChildren(...[REFERENCE_SUITE_ORIGINAL_LANGUAGE, ...REFERENCE_ANALYSIS_LANGUAGE_OPTIONS].map(op => new Option(op.label, op.value)));
  fields.targetLanguage.value = REFERENCE_SUITE_ORIGINAL_LANGUAGE.value;
  fields.format.replaceChildren(...getOutputFormatOptions().map(op => new Option(op.label, op.value)));
  fields.format.value = "png";
  function refreshOptions() {
    const value = fields.ratio.value || "1:1";
    const options = getVisibleRatios();
    fields.ratio.replaceChildren(...options.map(op => new Option(op.value, op.value)));
    fields.ratio.value = options.some(op => op.value === value) ? value : options[0]?.value || "";
    renderSizeOptions(fields.size, fields.ratio);
  }
  function ready() {
    const count = groups.designs.length;
    const missing = !count && !groups.subjects.length ? "请添加参考图和主体图片"
      : !count ? "请添加参考图" : !groups.subjects.length ? "请添加主体图片" : !fields.size.value ? "请选择分辨率" : "";
    submit.disabled = pending || Boolean(missing);
    submit.textContent = pending ? "正在提交…" : count ? `生成 ${count} 张` : "开始生成";
    submitHint.textContent = missing;
  }
  for (const zone of form.querySelectorAll("[data-upload]")) {
    const role = zone.dataset.upload, files = groups[role], input = fields[role];
    const limit = role === "designs" ? 20 : 6;
    const list = zone.querySelector(".rs-files");
    const picker = list.querySelector(".rs-picker");
    const clear = zone.querySelector("[data-clear-group]");
    function redraw() {
      for (const card of list.querySelectorAll(".reference-card")) card.remove();
      picker.hidden = files.length >= limit;
      clear.disabled = files.length === 0;
      zone.querySelector("small").textContent = files.length + " / " + limit;
      files.forEach((entry, i) => {
        const li = node("li", "", "reference-card");
        const preview = previewButton(entry.url, entry.file.name, "reference-preview-button", () => {
          openSource(openLightbox, files.map(({ file, url }) => ({ name: file.name, url })), i);
        });
        li.append(preview);
        const remove = node("button", "×", "reference-remove");
        remove.type = "button";
        remove.setAttribute("aria-label", "移除 " + entry.file.name);
        remove.onclick = () => { URL.revokeObjectURL(entry.url); files.splice(i, 1); redraw(); };
        li.append(node("small", String(i + 1)), remove);
        list.insertBefore(li, picker);
      });
      ready();
    }
    function add(incoming) {
      const valid = Array.from(incoming).filter(file => ["image/png", "image/jpeg", "image/webp"].includes(file.type));
      const accepted = valid.slice(0, limit - files.length);
      feedback.textContent = accepted.length < valid.length ? "本组最多 " + limit + " 张" : valid.length < incoming.length ? "支持 JPG、PNG 和 WebP 图片" : "";
      files.push(...accepted.map(file => ({ file, url: URL.createObjectURL(file) })));
      redraw();
    }
    input.onchange = () => { add(input.files); input.value = ""; };
    function clearGroup() {
      for (const entry of files) URL.revokeObjectURL(entry.url);
      files.length = 0;
      feedback.textContent = "";
      redraw();
    }
    clear.onclick = clearGroup;
    clearGroups.push(clearGroup);
    zone.ondragover = event => { event.preventDefault(); list.classList.add("dragover"); };
    zone.ondragleave = event => { if (!zone.contains(event.relatedTarget)) list.classList.remove("dragover"); };
    zone.ondrop = event => {
      event.preventDefault();
      list.classList.remove("dragover");
      add(event.dataTransfer.files);
    };
  }
  const clearFacts = form.querySelector("[data-clear-facts]");
  fields.facts.oninput = () => { clearFacts.disabled = !fields.facts.value; };
  function resetFacts() {
    fields.facts.value = "";
    clearFacts.disabled = true;
  }
  function resetParams() {
    fields.targetLanguage.value = REFERENCE_SUITE_ORIGINAL_LANGUAGE.value;
    fields.format.value = "png";
    fields.ratio.value = "1:1";
    fields.size.selectedIndex = -1;
    refreshOptions();
    ready();
  }
  clearFacts.onclick = resetFacts;
  form.querySelector("[data-reset-params]").onclick = resetParams;
  form.querySelector("[data-clear-all]").onclick = () => {
    for (const clearGroup of clearGroups) clearGroup();
    resetFacts();
    resetParams();
  };
  fields.ratio.onchange = () => { renderSizeOptions(fields.size, fields.ratio); ready(); };
  fields.size.onchange = ready;
  const poller = createPoller({
    active: () => currentId && state.activeView === view, path: () => "sets?id=" + encodeURIComponent(currentId), root: results, interval: 2000,
    render({ set }) {
      if (set.id !== currentId) return false;
      result.render(set);
      return set.status === "generating";
    },
  });
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    pending = true; ready();
    feedback.textContent = "";
    try {
      const data = new FormData();
      for (const [role, entries] of Object.entries(groups)) for (const entry of entries) data.append(role, entry.file);
      for (const key of ["facts", "targetLanguage", "format", "ratio", "size"]) data.set(key, fields[key].value);
      appendCurrentConfigToFormData(data);
      const { set } = await request("generate", { method: "POST", body: data, headers: { "x-client-session-id": state.clientSessionId } });
      currentId = set.id;
      try { sessionStorage.setItem(currentKey, currentId); } catch {}
      feedback.textContent = "";
      await poller.poll({ set });
    } catch (error) { feedback.textContent = error.message; }
    finally { pending = false; ready(); }
  };
  return {
    activate() { refreshOptions(); ready(); return poller.poll(); },
    deactivate() { poller.stop(); result.stop(); },
    refreshOptions() { refreshOptions(); ready(); },
  };
}
