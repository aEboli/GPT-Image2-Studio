export function createCreationRecordBrowser({ fetchImpl, normalizeDetail }) {
  const lists = new Map();
  const details = new Map();
  const listLimit = 12;
  let listEpoch = 0;

  function getList(key) {
    const entry = lists.get(key) || { page: null, error: "", progress: null, scrollTop: 0 };
    lists.delete(key);
    lists.set(key, entry);
    while (lists.size > listLimit) lists.delete(lists.keys().next().value);
    return entry;
  }

  async function request(path, options) {
    const response = await fetchImpl(path, { cache: "no-store", ...options });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "无法读取套图记录。");
    return data;
  }

  function requestPage(key, page, { more = false } = {}) {
    const params = new URLSearchParams(key);
    if (page?.version) params.set("version", page.version);
    if (more && page?.nextOffset != null) params.set("offset", page.nextOffset);
    return request(`/api/creation/records?${params}`);
  }

  function refresh(key, { more = false } = {}) {
    const entry = getList(key);
    if (entry.pending) return entry.pending;
    if (more && entry.page?.nextOffset == null) return Promise.resolve(entry);
    const epoch = listEpoch;
    const previous = entry.page;
    entry.retry = false;
    entry.pending = (async () => {
      const next = await requestPage(key, previous, { more });
      if (listEpoch !== epoch) return;
      if (next.building) {
        entry.progress = next.progress || { processed: 0, total: 0 };
        return;
      }
      if (!Array.isArray(next.sets)) throw new Error("套图记录响应异常。");
      if (more && next.offset > 0 && next.version === previous.version) {
        next.sets = [...previous.sets, ...next.sets];
      } else if (previous && previous.version === next.version && previous.matched === next.matched
        && next.sets.every((row, index) => previous.sets[index]?.setId === row.setId)) {
        next.sets = previous.sets;
        next.nextOffset = previous.nextOffset;
      } else if (previous) {
        while (next.nextOffset != null && next.sets.length < previous.sets.length) {
          const page = await requestPage(key, next, { more: true });
          if (listEpoch !== epoch) return;
          if (page.building || page.offset !== next.nextOffset || page.version !== next.version) {
            entry.retry = true;
            return;
          }
          next.sets.push(...page.sets);
          next.nextOffset = page.nextOffset;
        }
      }
      entry.page = next;
      entry.progress = null;
    })().then(() => {
      if (listEpoch === epoch) entry.error = entry.page?.checkFailed ? "套图记录更新失败，可手动刷新。" : "";
    }).catch((error) => {
      if (listEpoch === epoch) entry.error = error.message || "读取套图记录失败，请刷新重试。";
    }).finally(() => {
      if (listEpoch === epoch) entry.pending = null;
    }).then(() => entry);
    return entry.pending;
  }

  function loadDetail(row, { force = false } = {}) {
    let entry = details.get(row.setId);
    if (!force && entry?.revision === row.revision) return entry;
    if (entry?.pending && entry.revision === row.revision) return entry;
    entry = { revision: row.revision, set: entry?.set || null, error: "" };
    details.delete(row.setId);
    details.set(row.setId, entry);
    while (details.size > listLimit) details.delete(details.keys().next().value);
    const id = new URLSearchParams({ id: row.setId });
    entry.pending = request(`/api/creation/records/detail?${id}`).then(({ set }) => {
      entry.set = normalizeDetail(set);
    }).catch((error) => {
      entry.error = error.message || "读取套图详情失败。";
    }).finally(() => {
      entry.pending = null;
    });
    return entry;
  }

  function remove(ids) {
    listEpoch += 1;
    for (const id of ids) details.delete(id);
    for (const entry of lists.values()) {
      entry.pending = null;
      if (!entry.page) continue;
      const sets = entry.page.sets.filter((row) => !ids.has(row.setId));
      entry.page = { ...entry.page, version: "", sets, matched: entry.page.matched - (entry.page.sets.length - sets.length) };
    }
  }

  function targets(key, options) {
    return request(`/api/creation/records/targets?${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options || {}),
    });
  }

  return { getList, refresh, loadDetail, getDetail: (id) => details.get(id), remove, targets };
}
