import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withFileTransaction, writeJsonFileAtomic } from "./atomic-json-file.mjs";

const types = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const pageStages = ["queued", "planning", "waiting_turn", "awaiting_image", "finalizing"];
const isTerminal = item => item.status === "completed" || item.status === "failed";

function settleIfFinished(record) {
  if (!record.items.every(isTerminal)) return;
  const done = record.items.filter(item => item.status === "completed").length;
  record.status = done === record.items.length ? "completed" : done ? "partial_failed" : "failed";
  delete record.phase;
}

export function createReferenceSuiteStore(outputDir) {
  const parent = join(outputDir, "json", "reference-suites");
  function manifest(id) {
    if (!idPattern.test(id)) throw Object.assign(new Error("无效的批次编号"), { code: "INVALID_REFERENCE_SUITE_ID" });
    return join(parent, id, "record.json");
  }
  const url = (id, file) => "/output/json/reference-suites/" + id + "/" + file;
  const read = async id => JSON.parse(await readFile(manifest(id), "utf8"));
  async function create({ designs, subjects, facts = "", params }) {
    if (!designs?.length || designs.length > 20) throw new Error("请上传 1 至 20 张套图参考图");
    if (!subjects?.length || subjects.length > 6) throw new Error("请上传 1 至 6 张主体图片");
    const id = randomUUID(), directory = join(parent, id);
    await mkdir(directory, { recursive: true });
    async function saveGroup(files, role) {
      const entries = [];
      for (const [index, file] of files.entries()) {
        const ext = types[file.mimeType];
        if (!ext || !file.buffer?.length) throw new Error("请使用 PNG、JPG 或 WebP 图片");
        const filename = role + "-" + (index + 1) + "." + ext;
        await writeFile(join(directory, filename), file.buffer);
        entries.push({ name: file.filename, url: url(id, filename) });
      }
      return entries;
    }
    try {
      const record = { id, mode: "reference-suite", createdAt: new Date().toISOString(), status: "generating", phase: "queued", facts, params,
        designs: await saveGroup(designs, "design"), subjects: await saveGroup(subjects, "subject"),
        items: designs.map((_, index) => ({ index, status: "queued" })) };
      await writeJsonFileAtomic(manifest(id), record);
      return record;
    } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
  }
  function update(id, mutate) {
    return withFileTransaction(manifest(id), async () => {
      const record = await read(id);
      if (record.status === "generating" && (await mutate(record)) !== false) {
        await writeJsonFileAtomic(manifest(id), record);
      }
      return record;
    });
  }
  function setPhase(id, phase) {
    return update(id, record => {
      if (record.phase === phase) return false;
      record.phase = phase;
    });
  }
  function setPageStage(id, index, stage) {
    return update(id, record => {
      const item = record.items[index];
      if (isTerminal(item) || pageStages.indexOf(stage) <= pageStages.indexOf(item.status)) return false;
      item.status = stage;
    });
  }
  function finish(id, index, { buffer, error, subjectIndex }) {
    return update(id, async record => {
      const item = record.items[index];
      if (isTerminal(item)) return false;
      if (buffer) {
        const filename = "page-" + (index + 1) + "." + record.params.format;
        await writeFile(join(parent, id, filename), buffer);
        Object.assign(item, { status: "completed", imageUrl: url(id, filename), subjectIndex });
      } else Object.assign(item, { status: "failed", error: error || "生成失败" });
      settleIfFinished(record);
    });
  }
  function failUnfinished(id, error) {
    return update(id, record => {
      for (const item of record.items) {
        if (!isTerminal(item)) Object.assign(item, { status: "failed", error: error || "生成失败" });
      }
      settleIfFinished(record);
    });
  }
  async function list() {
    const dirs = await readdir(parent, { withFileTypes: true }).catch(error => { if (error.code === "ENOENT") return []; throw error; });
    const sets = await Promise.all(dirs.filter(d => d.isDirectory() && idPattern.test(d.name)).map(d => read(d.name).catch(error => { if (error.code === "ENOENT") return null; throw error; })));
    return sets.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return { create, read, setPhase, setPageStage, finish, failUnfinished, list };
}
