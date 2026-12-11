import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeJsonFileAtomic } from "./atomic-json-file.mjs";
import {
  buildCreationRecordTimeFilterOptions,
  filterCreationRecordSetsByFailure,
  filterCreationRecordSetsByTime,
} from "./creation-record-filter.mjs";
import { getCreationListingSearchValues, normalizeCreationListingDraftForView } from "./creation-listing-view.mjs";
import { CREATION_RECORD_LIST_BATCH_SIZE } from "./creation-record-list-model.mjs";
import { runWithConcurrency } from "./limited-concurrency.mjs";

const INDEX_VERSION = 1;
const RESCAN_INTERVAL_MS = 15000;

function searchText(set) {
  const listings = set.listingDrafts.map(normalizeCreationListingDraftForView);
  return [
    set.productName, set.productDescription, set.platform, set.platformLabel,
    set.scenario, set.scenarioLabel, set.visualLanguage, set.visualLanguageLabel,
    set.industryTemplate, set.industryTemplateLabel, set.industryTemplatePath,
    set.targetLanguage, set.targetLanguageLabel, ...set.sellingPoints, ...set.referenceImageNames,
    ...getCreationListingSearchValues({ listingDrafts: listings }),
    ...set.items.flatMap((item) => [item.title, item.role, item.prompt, item.marketingCopy, item.filename, item.relativePath]),
  ].filter(Boolean).join(" ").toLowerCase();
}

function project(set, stamp) {
  const activeItems = set.items.filter((item) => !item.evidenceBlocked && item.status !== "skipped");
  const skuIds = new Set(set.items.filter((item) => item.role === "sku").map((item) => item.skuSubject?.id).filter(Boolean));
  return {
    stamp,
    sortName: set.productName,
    search: searchText(set),
    assets: activeItems.filter((item) => item.status === "completed" && item.relativePath).map((item) => item.relativePath),
    completed: activeItems.filter((item) => item.status === "completed").length,
    failed: activeItems.filter((item) => item.status === "failed").length,
    status: set.status,
    row: {
      setId: set.setId,
      productName: set.productName.slice(0, 300),
      createdAt: set.createdAt,
      updatedAt: set.updatedAt,
      targetLanguage: set.targetLanguage.slice(0, 60),
      targetLanguageLabel: set.targetLanguageLabel.slice(0, 100),
      platform: set.platform,
      platformLabel: set.platformLabel.slice(0, 120),
      hasListing: set.listingDrafts.length > 0,
      skuCount: skuIds.size || Math.max(1, set.listingDrafts.length),
      imageCount: set.items.filter((item) => item.relativePath || item.publicUrl || item.temuPublicUrl || item.imageUrl).length,
      temuExcelExportState: set.temuExcelExportState ? {
        mode: set.temuExcelExportState.mode,
        sourceUpdatedAt: set.temuExcelExportState.sourceUpdatedAt,
      } : null,
      progress: {
        total: set.items.length ? activeItems.length : set.imageCount,
        completed: 0,
        failed: 0,
      },
    },
  };
}

export function createCreationRecordIndex({ manifestsDir, compare, normalize, assetExists, withManifestTransaction }) {
  const indexDir = join(manifestsDir, "..", `creation-record-index-v${INDEX_VERSION}`);
  const markerPath = join(indexDir, "complete");
  const entries = new Map();
  let loaded = false;
  let ready = false;
  let progress = null;
  let lastCheck = 0;
  let checking = null;
  let checkFailed = false;
  let version = randomUUID();
  let ordered;
  let markerWrite = Promise.resolve();

  function changed() {
    ordered = null;
    version = randomUUID();
  }

  function writeMarker() {
    markerWrite = markerWrite.then(() => writeJsonFileAtomic(markerPath, { count: entries.size })).catch(() => {});
  }

  async function restore() {
    try {
      const [files, marker] = await Promise.all([
        readdir(indexDir, { withFileTypes: true }),
        readFile(markerPath, "utf8").then(JSON.parse).catch(() => null),
      ]);
      const names = files.filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => entry.name);
      await runWithConcurrency(names, 16, async (name) => {
        try {
          const entry = JSON.parse(await readFile(join(indexDir, name), "utf8"));
          if (typeof entry.stamp === "string" && typeof entry.search === "string" && typeof entry.sortName === "string"
            && Array.isArray(entry.assets) && entry.assets.every((asset) => typeof asset === "string")
            && typeof entry.row?.setId === "string" && typeof entry.row.createdAt === "string"
            && typeof entry.row.productName === "string" && typeof entry.row.revision === "string"
            && Number.isFinite(entry.row.progress?.total)
            && Number.isFinite(entry.completed) && Number.isFinite(entry.failed)) {
            entries.set(name, entry);
          }
        } catch {
          // Each valid entry can still be reused during the rebuild.
        }
      });
      ready = names.length === entries.size && marker?.count === entries.size;
    } catch {
      // Missing and unreadable indexes both fall back to inspecting the manifests.
    } finally {
      loaded = true;
    }
  }

  async function entryStamp(name) {
    try {
      const file = await stat(join(manifestsDir, name));
      return file.isFile() ? `${file.mtimeMs}:${file.ctimeMs}:${file.size}` : "";
    } catch (error) {
      if (error.code === "ENOENT") return "";
      throw error;
    }
  }

  async function remove(name) {
    if (!loaded) return;
    if (entries.delete(name)) {
      changed();
      if (ready) writeMarker();
    }
    await rm(join(indexDir, name), { force: true }).catch(() => {});
  }

  async function update(name, set) {
    if (!loaded) return;
    const stamp = await entryStamp(name);
    if (!stamp) return remove(name);
    await inspect(name, stamp, set);
  }

  async function inspect(name, stamp, set) {
    const previous = entries.get(name);
    let entry = previous;
    if (set || previous?.stamp !== stamp) {
      const manifest = set || JSON.parse((await readFile(join(manifestsDir, name), "utf8")).replace(/^\uFEFF/, ""));
      entry = project(normalize(manifest), stamp);
      if (!entry.row.setId) throw new Error("Missing creation set ID");
    }
    const files = await Promise.all(entry.assets.map(assetExists));
    const missing = files.filter((exists) => !exists).length;
    const completed = entry.completed - missing;
    const failed = entry.failed + missing;
    if (entry === previous && entry.row.progress.completed === completed && entry.row.progress.failed === failed) return;
    const status = missing && ["completed", "partial_failed", "failed"].includes(entry.status)
      ? completed > 0 ? "partial_failed" : "failed"
      : entry.status;
    const next = {
      ...entry,
      row: { ...entry.row, status, revision: randomUUID(), progress: { ...entry.row.progress, completed, failed } },
    };
    entries.set(name, next);
    changed();
    await writeJsonFileAtomic(join(indexDir, name), next).catch(() => {});
    if (!previous && ready) writeMarker();
  }

  function check({ force = false } = {}) {
    if (checking) return checking;
    if (!force && ready && Date.now() - lastCheck < (checkFailed ? 1000 : RESCAN_INTERVAL_MS)) return null;
    checking = (async () => {
      if (!loaded) await warm();
      const names = await readdir(manifestsDir, { withFileTypes: true }).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const filenames = names.filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => entry.name);
      const filenameSet = new Set(filenames);
      const toCheck = [...filenames, ...[...entries.keys()].filter((name) => !filenameSet.has(name))];
      progress = { processed: 0, total: toCheck.length };
      const errors = [];
      await runWithConcurrency(toCheck, 6, async (name) => {
        try {
          await withManifestTransaction(name, async () => {
            try {
              const stamp = await entryStamp(name);
              if (!stamp) return await remove(name);
              await inspect(name, stamp);
            } catch (error) {
              if (error.code !== "ENOENT") throw error;
              await remove(name);
            }
          });
        } catch (error) {
          errors.push(error);
        }
        progress.processed += 1;
      });
      if (errors.length) throw errors[0];
      if (!ready) {
        ready = true;
        writeMarker();
      }
      checkFailed = false;
    })().catch(() => {
      checkFailed = true;
    }).finally(() => {
      lastCheck = Date.now();
      checking = null;
      progress = null;
    });
    return checking;
  }

  function matching({ query, window, date, failure, timeZone }) {
    ordered ||= [...entries.values()].sort((left, right) => compare(
      { ...left.row, productName: left.sortName },
      { ...right.row, productName: right.sortName },
    ));
    const term = String(query || "").trim().toLowerCase();
    const keyword = (term ? ordered.filter((entry) => entry.search.includes(term)) : ordered).map((entry) => entry.row);
    const now = new Date();
    const filters = { window, date };
    const time = filterCreationRecordSetsByTime(keyword, filters, now, timeZone);
    const severe = filterCreationRecordSetsByFailure(time, "severe", (row) => row.progress);
    const sets = failure === "severe" ? severe : time;
    return {
      sets,
      matchKey: createHash("sha256").update(JSON.stringify(sets.map((row) => row.setId))).digest("hex").slice(0, 24),
      total: ordered.length,
      missingListings: ordered.reduce((count, entry) => count + Number(!entry.row.hasListing), 0),
      timeOptions: buildCreationRecordTimeFilterOptions(keyword, now, timeZone),
      severeCount: severe.length,
    };
  }

  async function list(query) {
    if (!ready && !checking && Date.now() - lastCheck < 1000 && checkFailed) return { error: true };
    check();
    if (!loaded) await warm();
    if (!ready) return { building: true, progress };
    const { sets, ...counts } = matching(query);
    const pageVersion = `${version}.${counts.matchKey}`;
    const offset = query.version === pageVersion ? (query.offset || 0) : 0;
    const unchanged = query.version === pageVersion && offset === 0;
    const end = offset + CREATION_RECORD_LIST_BATCH_SIZE;
    return {
      ...counts,
      sets: unchanged ? [] : sets.slice(offset, end),
      matched: sets.length,
      version: pageVersion,
      offset,
      nextOffset: end < sets.length ? end : null,
      checking: Boolean(checking),
      ...(unchanged ? { unchanged: true } : {}),
      ...(checkFailed ? { checkFailed: true } : {}),
    };
  }

  async function targets(query, { ids, missingListings = false } = {}) {
    await check({ force: true });
    if (!ready || checkFailed) return null;
    if (ids || missingListings) {
      const requested = ids ? new Set(ids) : null;
      const sets = [...entries.values()].map((entry) => entry.row)
        .filter((row) => requested ? requested.has(row.setId) : !row.hasListing)
        .sort(compare);
      return { sets };
    }
    const { sets, matchKey } = matching(query);
    return { sets, matchKey };
  }

  let restoreInProgress;
  function warm() {
    if (!loaded) restoreInProgress ||= restore();
    return restoreInProgress;
  }

  return { list, targets, update, remove, warm };
}
