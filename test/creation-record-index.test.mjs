import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { createCreationSetStore } from "../lib/creation-store.mjs";

const date = "2026-10-20";
const createdAt = `${date}T05:00:00.000Z`;
const query = { date, query: "存量搜索词", failure: "severe", timeZone: "Asia/Shanghai", offset: 0 };

async function waitForList(index, params) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await index.list(params);
    if (!result.building) return result;
    await delay(20);
  }
  throw new Error("Unable to build creation record index");
}

test("creation index covers every filtered page and tracks generation, repair, export and external deletion", async (t) => {
  const outputDir = await mkdtemp(join(tmpdir(), "creation-record-index-"));
  t.after(() => rm(outputDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }));
  const store = createCreationSetStore({ outputDir });
  await mkdir(store.manifestsDir, { recursive: true });
  const relativePath = "2026-10/10-20/2026-10-20-creation/test-assets/hero.png";
  const assetPath = join(outputDir, relativePath);
  const failedItems = Array.from({ length: 9 }, (_, i) => ({ itemId: `failed-${i}`, status: "failed" }));
  const historical = {
    productName: "旧记录",
    createdAt,
    updatedAt: createdAt,
    status: "partial_failed",
    listingDrafts: [{ five_bullets: ["存量搜索词"] }],
    items: [...failedItems, { itemId: "hero", role: "hero", status: "completed", relativePath }],
    effectivePlan: { planBody: "这是完整清单，摘要接口不返回" },
  };
  for (let i = 0; i < 63; i += 1) {
    const id = `set-${String(i).padStart(3, "0")}`;
    await writeFile(store.manifestPath(id), JSON.stringify({ ...historical, id }), "utf8");
  }
  await writeFile(store.manifestPath("different-day"), JSON.stringify({
    ...historical, id: "different-day", createdAt: "2026-10-20T17:00:00.000Z",
  }), "utf8");
  assert.equal((await store.recordIndex.list(query)).building, true);
  const first = await waitForList(store.recordIndex, query);
  assert.equal(first.total, 64);
  assert.equal(first.matched, 63);
  assert.equal(first.sets.length, 60);
  assert.equal(first.nextOffset, 60);
  assert.equal(first.sets[0].progress.failed, 10);
  assert.equal(first.sets[0].listingDrafts, undefined);
  assert.equal(first.sets[0].effectivePlan, undefined);
  const unchanged = await store.recordIndex.list({ ...query, version: first.version });
  assert.equal(unchanged.unchanged, true);
  assert.deepEqual(unchanged.sets, []);
  assert.equal(unchanged.matched, first.matched);
  const second = await store.recordIndex.list({ ...query, version: first.version, offset: first.nextOffset });
  assert.deepEqual(second.sets.map((set) => set.setId), ["set-060", "set-061", "set-062"]);
  const all = await store.recordIndex.targets(query);
  assert.equal(all.sets.length, 63);
  assert.equal(all.matchKey, first.matchKey);

  const missing = await store.readManifest("set-000");
  assert.equal(missing.items.find((item) => item.itemId === "hero").missingAsset, true);
  await mkdir(dirname(assetPath), { recursive: true });
  await writeFile(assetPath, "test asset");
  await store.saveManifest({ ...historical, setId: "set-000", status: "completed", items: Array.from({ length: 10 }, (_, index) => ({
    itemId: `repaired-${index}`, status: "completed", relativePath,
  })) });
  const repaired = await store.recordIndex.list({ ...query, failure: "all" });
  assert.equal(repaired.sets[0].progress.completed, 10);
  assert.equal((await store.recordIndex.targets(query)).sets.length, 62);
  await store.mergeTemuExcelExportState("set-000", {
    version: 1, mode: "strict", sourceUpdatedAt: createdAt, exportedAt: createdAt, rowCount: 1, issueCount: 0,
  });
  const [exported] = (await store.recordIndex.targets({}, { ids: ["set-000"] })).sets;
  assert.equal(exported.temuExcelExportState.mode, "strict");
  assert.equal((await store.readManifest("set-000")).items[0].status, "completed");

  await store.saveManifest({ setId: "new-set", productName: "新建记录", status: "generating" });
  assert.equal((await store.recordIndex.list({ ...query, query: "新建记录", date: "", failure: "all" })).matched, 1);
  await store.deleteManifests(["new-set"]);
  await rm(store.manifestPath("set-062"));
  assert.equal((await store.recordIndex.targets(query)).sets.length, 61);
  assert.deepEqual((await store.recordIndex.targets({}, { ids: ["set-062", "new-set"] })).sets, []);
});

test("partial and corrupted creation indexes rebuild from authoritative files", async (t) => {
  const outputDir = await mkdtemp(join(tmpdir(), "creation-record-index-recovery-"));
  t.after(() => rm(outputDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }));
  const initial = createCreationSetStore({ outputDir });
  await initial.saveManifest({ setId: "set-a", productName: "稳定记录 A", createdAt });
  await initial.saveManifest({ setId: "set-b", productName: "稳定记录 B", createdAt });
  assert.equal((await waitForList(initial.recordIndex, { offset: 0 })).total, 2);
  const indexDir = join(outputDir, "json", "creation-record-index-v1");
  const stablePath = join(indexDir, "set-a.json");
  const damagedPath = join(indexDir, "set-b.json");
  const stableBefore = await readFile(stablePath, "utf8");
  await writeFile(damagedPath, "{broken");
  const reopened = createCreationSetStore({ outputDir });
  assert.equal((await reopened.recordIndex.list({ offset: 0 })).building, true);
  assert.equal((await waitForList(reopened.recordIndex, { offset: 0 })).total, 2);
  assert.equal(await readFile(stablePath, "utf8"), stableBefore);
  assert.equal(JSON.parse(await readFile(damagedPath, "utf8")).row.productName, "稳定记录 B");
});
