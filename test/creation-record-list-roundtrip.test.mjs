import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

import { createCreationRecordBrowser } from "../lib/creation-record-browser.mjs";
import { createCreationRecordListRow } from "../lib/creation-record-list-view.mjs";
import {
  filterCreationRecordSetsByFailure,
  filterCreationRecordSetsByTime,
  normalizeCreationRecordFailureFilter,
  normalizeCreationRecordDateFilter,
  normalizeCreationRecordTimeFilter,
} from "../lib/creation-record-filter.mjs";

function toDatasetKey(value) {
  return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = String(tagName).toUpperCase();
    this.attributes = new Map();
    this.children = [];
    this.className = "";
    this.dataset = {};
    this.disabled = false;
    this.focused = false;
    this.hidden = false;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this._textContent = "";
    this.classList = {
      contains: (token) => this.className.split(/\s+/u).filter(Boolean).includes(token),
      toggle: (token, force) => {
        const tokens = new Set(this.className.split(/\s+/u).filter(Boolean));
        const enabled = force === undefined ? !tokens.has(token) : Boolean(force);
        if (enabled) tokens.add(token);
        else tokens.delete(token);
        this.className = [...tokens].join(" ");
        return enabled;
      },
    };
  }

  get textContent() {
    return [
      this._textContent,
      ...this.children.map((child) => typeof child === "string" ? child : child.textContent),
    ].join("");
  }

  set textContent(value) {
    this._textContent = String(value ?? "");
    this.children = [];
  }

  get firstElementChild() { return this.children[0]; }

  append(...children) {
    for (const child of children) this.insertBefore(child, null);
  }

  appendChild(child) {
    this.append(child);
    return child;
  }

  insertBefore(child, anchor) {
    child.remove?.();
    const index = anchor ? this.children.indexOf(anchor) : this.children.length;
    if (child instanceof FakeElement) child.parent = this;
    this.children.splice(index, 0, child);
  }

  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter((child) => child !== this);
      this.parent = null;
    }
  }

  removeAttribute(name) { this.attributes.delete(name); }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }

  replaceChildren(...children) {
    this._textContent = "";
    this.children = [...children];
  }

  setAttribute(name, value) {
    this.attributes.set(String(name), String(value));
  }

  getAttribute(name) {
    return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(String(name));
  }

  focus() {
    this.focused = true;
  }

  querySelectorAll(selector) {
    const matches = [];
    const dataMatch = /^\[data-([a-z0-9-]+)\]$/u.exec(selector);
    const roleMatch = /^\[role="([^"]+)"\]$/u.exec(selector);
    const visit = (node) => {
      if (!(node instanceof FakeElement)) return;
      if (dataMatch && node.dataset[toDatasetKey(dataMatch[1])] !== undefined) matches.push(node);
      else if (roleMatch && node.getAttribute("role") === roleMatch[1]) matches.push(node);
      else if (!dataMatch && !roleMatch && node.tagName.toLowerCase() === selector.toLowerCase()) matches.push(node);
      node.children.forEach(visit);
    };
    this.children.forEach(visit);
    return matches;
  }
}

function createFakeDocument() {
  return {
    createElement: (tagName) => new FakeElement(tagName),
  };
}

function getSourceSection(source, startMarker, endMarker) {
  const startIndex = source.indexOf(startMarker);
  assert.notEqual(startIndex, -1, `Missing source marker: ${startMarker}`);
  const endIndex = source.indexOf(endMarker, startIndex + startMarker.length);
  assert.notEqual(endIndex, -1, `Missing source marker: ${endMarker}`);
  return source.slice(startIndex, endIndex);
}

function createNavigationRuntime(appSource, state, refs, documentRef, referenceNow) {
  const feedback = [];

  const filter = (key) => {
    const params = Object.fromEntries(new URLSearchParams(key));
    const keyword = state.creation.sets.filter((set) => set.productName.toLowerCase().includes(params.query));
    return filterCreationRecordSetsByFailure(
      filterCreationRecordSetsByTime(keyword, params, referenceNow),
      params.failure,
      (set) => set.progress,
    );
  };
  const entries = new Map();
  const browser = {
    getList(key) {
      if (!entries.has(key)) {
        const matches = filter(key);
        const limit = state.creation.recordListState.visibleLimit;
        entries.set(key, { scrollTop: state.creation.recordListScrollTop, page: {
          sets: matches.slice(0, limit), matched: matches.length, version: "v1",
          nextOffset: matches.length > limit ? limit : null,
        } });
      }
      return entries.get(key);
    },
    getDetail: (id) => ({ set: state.creation.sets.find((set) => set.setId === id) }),
    targets: async (key) => ({ sets: filter(key), version: "v1" }),
  };
  state.activeView = "creation-record";
  const context = createContext({
    URLSearchParams,
    createCreationRecordListRow,
    creationRecordBrowser: browser,
    creationRecordCheckedRows: new Map(),
    creationRecordRowNodes: new Map(),
    creationRecordRenderedQuery: "",
    creationRecordSelectionVersion: null,
    creationRecordTargetRequest: false,
    document: documentRef,
    formatCreationPlatformLabel: (platform) => String(platform || "").toUpperCase(),
    formatTime: (value) => String(value || "").slice(0, 10),
    hasCreationRecordActiveFilters: () => true,
    normalizeCreationRecordDateFilter,
    normalizeCreationRecordFailureFilter,
    normalizeCreationRecordTimeFilter,
    refs,
    setCreationRecordFeedback: (...args) => feedback.push(args),
    state,
    workbenchTaskRecordRow: null,
  });
  const runtimeSource = [
    getSourceSection(appSource, "function getCreationRecordPage() {", "\nfunction hasCreationRecordActiveFilters"),
    getSourceSection(appSource, "function getCreationRecordSelectedRow() {", "\nasync function getCreationRecordDeleteTargetsForMode"),
    getSourceSection(appSource, "function getCreationRecordListFilterSignature() {", "\nfunction loadCreationRecordDetail"),
    getSourceSection(appSource, "function selectCreationRecord(setId) {", "\nasync function openCreationRecordFolder"),
  ].join("\n");

  runInContext(`${runtimeSource}
    let renderCount = 0;
    function loadCreationRecordDetail() {}
    function refreshCreationRecordSets() { renderCreationRecordView(); }
    function renderList() {
      renderCreationRecordSetList(creationRecordBrowser.getList(getCreationRecordListFilterSignature()), getCreationRecordSelectedRow());
    }
    function renderCreationRecordView() {
      renderCount += 1;
      renderList();
    }
    globalThis.creationRecordNavigation = {
      filterCreationRecordSets: () => getCreationRecordPage().sets,
      getCreationRecordListFilterSignature,
      getCreationRecordSelectedSet,
      getRenderCount: () => renderCount,
      renderCreationRecordSetList: renderList,
      selectCreationRecord,
      toggleCreationRecordSelectAll,
    };
  `, context);

  return { ...context.creationRecordNavigation, feedback };
}

function makeRecord(index, overrides = {}) {
  return {
    setId: `set-${String(index).padStart(3, "0")}`,
    productName: `Shoe record ${String(index).padStart(3, "0")}`,
    platform: "temu",
    createdAt: "2026-08-04T08:00:00.000Z",
    progress: { completed: 3, total: 3, failed: 0 },
    items: [],
    ...overrides,
  };
}

function getVisibleRecordButtons(list) {
  return list.querySelectorAll("[data-creation-record-set-id]");
}

test("ordinary creation records render as listitems with independent checkbox and detail button semantics", () => {
  const documentRef = createFakeDocument();
  const formattedTimestamps = [];
  const record = makeRecord(1, {
    productName: "普通商品记录",
    platform: "amazon",
    platformLabel: "Amazon US",
    createdAt: "2026-08-01T03:00:00.000Z",
    updatedAt: "2026-08-05T09:00:00.000Z",
  });
  const row = createCreationRecordListRow({
    set: record,
    selectedSetId: record.setId,
    checked: false,
    getProgressSummary: (set) => set.progress,
    getListingLabel: () => "Listing 1 条",
    formatPlatformLabel: () => "fallback platform",
    formatTime: (value) => {
      formattedTimestamps.push(value);
      return "2026-08-01";
    },
    documentRef,
  });

  assert.equal(row.tagName, "DIV");
  assert.equal(row.getAttribute("role"), "listitem");
  assert.equal(row.querySelectorAll('[role="option"]').length, 0);
  assert.equal(row.hasAttribute("aria-selected"), false);
  assert.equal(row.children.length, 2);

  const [selectLabel, detailButton] = row.children;
  assert.equal(selectLabel.tagName, "LABEL");
  assert.equal(detailButton.tagName, "BUTTON");
  assert.equal(selectLabel.children.length, 1);
  const [checkbox] = selectLabel.children;
  assert.equal(checkbox.tagName, "INPUT");
  assert.equal(checkbox.type, "checkbox");
  assert.equal(checkbox.checked, false);
  assert.equal(checkbox.dataset.creationRecordSelectSetId, record.setId);
  assert.match(checkbox.getAttribute("aria-label"), /普通商品记录/u);
  assert.equal(detailButton.type, "button");
  assert.equal(detailButton.dataset.creationRecordSetId, record.setId);
  assert.equal(detailButton.getAttribute("aria-current"), "true");
  assert.equal(detailButton.hasAttribute("aria-selected"), false);
  assert.equal(detailButton.hasAttribute("role"), false);
  assert.equal(detailButton.getAttribute("aria-label"), "查看 普通商品记录 的套图内容");
  assert.match(detailButton.textContent, /普通商品记录/u);
  assert.match(detailButton.textContent, /Amazon US/u);
  assert.match(detailButton.textContent, /3\/3/u);
  assert.match(detailButton.textContent, /2026-08-01/u);
  assert.match(detailButton.textContent, /已完成/u);
  assert.match(detailButton.textContent, /Listing 1 条/u);
  assert.match(detailButton.textContent, /未导出/u);
  assert.deepEqual(formattedTimestamps, [record.createdAt]);
});

test("今天的套图记录标题显示中文语言且不修改商品名", () => {
  const set = makeRecord(1, { productName: "电加热触屏手套", createdAt: "2026-11-17T04:00:00Z", targetLanguage: "de", targetLanguageLabel: "Deutsch" });
  const row = createCreationRecordListRow({ set, documentRef: createFakeDocument() });
  const button = row.children[1];
  assert.equal(button.children[0].children[0].textContent, "电加热触屏手套 · 德语");
  assert.equal(button.getAttribute("aria-label"), "查看 电加热触屏手套 · 德语 的套图内容");
  assert.equal(set.productName, "电加热触屏手套");
});

test("selecting a record preserves the visible list, filters, checks, loaded rows, and scroll", async () => {
  const appSource = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const documentRef = createFakeDocument();
  const matchingRecords = Array.from({ length: 130 }, (_, index) => makeRecord(index + 1));
  const excludedRecords = [
    makeRecord(201, { productName: "Hat record 201" }),
    makeRecord(202, { productName: "Hat record 202" }),
    makeRecord(203, { createdAt: "2026-07-20T08:00:00.000Z" }),
  ];
  const filterSignature = JSON.stringify(["shoe", "recent", "", "all"]);
  const loadedListState = { filterSignature, visibleLimit: 120 };
  const state = {
    assetLoadErrors: { creation: "" },
    assetLoading: { creation: false },
    creation: {
      recordCheckedSetIds: ["set-003", "set-125"],
      recordDateFilter: "",
      recordDeleteBusy: false,
      recordDetailExpanded: false,
      recordFailureFilter: "all",
      recordListScrollTop: 734,
      recordListState: loadedListState,
      recordQuery: " Shoe ",
      recordSetId: "set-001",
      recordTimeFilter: "recent",
      sets: [...matchingRecords, ...excludedRecords],
    },
  };
  const list = new FakeElement("div");
  list.setAttribute("role", "list");
  list.scrollTop = 734;
  const refs = {
    creationRecordArchiveDetail: null,
    creationRecordListSummary: new FakeElement("span"),
    creationRecordLoadMoreButton: new FakeElement("button"),
    creationRecordSetList: list,
  };
  const runtime = createNavigationRuntime(
    appSource,
    state,
    refs,
    documentRef,
    new Date("2026-08-05T12:00:00.000Z"),
  );

  runtime.renderCreationRecordSetList(runtime.filterCreationRecordSets());
  const initialButtons = getVisibleRecordButtons(list);
  const initialSnapshot = {
    checkedSetIds: [...state.creation.recordCheckedSetIds],
    dateFilter: state.creation.recordDateFilter,
    filterSignature: runtime.getCreationRecordListFilterSignature(),
    listState: { ...state.creation.recordListState },
    query: state.creation.recordQuery,
    scrollTop: list.scrollTop,
    stateScrollTop: state.creation.recordListScrollTop,
    summary: refs.creationRecordListSummary.textContent,
    timeFilter: state.creation.recordTimeFilter,
    visibleSetIds: initialButtons.map((button) => button.dataset.creationRecordSetId),
  };

  assert.equal(list.getAttribute("role"), "list");
  assert.equal(initialSnapshot.summary, "已显示 120 / 匹配 130");
  assert.equal(refs.creationRecordLoadMoreButton.hidden, false);
  assert.equal(refs.creationRecordLoadMoreButton.textContent, "加载更多（剩余 10）");
  assert.equal(initialSnapshot.visibleSetIds.length, 120);
  assert.deepEqual(initialSnapshot.visibleSetIds, matchingRecords.slice(0, 120).map((set) => set.setId));
  assert.deepEqual(initialSnapshot.listState, {
    filterSignature,
    visibleLimit: 120,
  });

  runtime.selectCreationRecord("set-085");
  assert.equal(state.creation.recordSetId, "set-085");
  assert.equal(runtime.getCreationRecordSelectedSet().setId, "set-085");

  const selectedButtons = getVisibleRecordButtons(list);
  const selectedSnapshot = {
    checkedSetIds: [...state.creation.recordCheckedSetIds],
    dateFilter: state.creation.recordDateFilter,
    filterSignature: runtime.getCreationRecordListFilterSignature(),
    listState: { ...state.creation.recordListState },
    query: state.creation.recordQuery,
    scrollTop: list.scrollTop,
    stateScrollTop: state.creation.recordListScrollTop,
    summary: refs.creationRecordListSummary.textContent,
    timeFilter: state.creation.recordTimeFilter,
    visibleSetIds: selectedButtons.map((button) => button.dataset.creationRecordSetId),
  };

  assert.equal(state.creation.recordDetailExpanded, false);
  assert.deepEqual(selectedSnapshot, initialSnapshot);
  assert.equal(selectedButtons[0], initialButtons[0]);
  assert.equal(refs.creationRecordLoadMoreButton.hidden, false);
  assert.equal(refs.creationRecordLoadMoreButton.textContent, "加载更多（剩余 10）");
  assert.equal(runtime.getRenderCount(), 1);
});

test("select-all toggles every filtered record across pagination and preserves hidden selections", async () => {
  const appSource = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const documentRef = createFakeDocument();
  const matchingRecords = Array.from({ length: 130 }, (_, index) => makeRecord(index + 1));
  const excludedRecord = makeRecord(201, { productName: "Hat record 201" });
  const filterSignature = JSON.stringify(["shoe", "all", "", "all"]);
  const state = {
    assetLoadErrors: { creation: "" },
    assetLoading: { creation: false },
    creation: {
      recordCheckedSetIds: [excludedRecord.setId],
      recordDateFilter: "",
      recordDeleteBusy: false,
      recordDetailExpanded: false,
      recordFailureFilter: "all",
      recordListScrollTop: 0,
      recordListState: { filterSignature, visibleLimit: 60 },
      recordQuery: "shoe",
      recordSetId: matchingRecords[0].setId,
      recordTimeFilter: "all",
      sets: [...matchingRecords, excludedRecord],
    },
  };
  const refs = {
    creationRecordListSummary: new FakeElement("span"),
    creationRecordLoadMoreButton: new FakeElement("button"),
    creationRecordSelectAllButton: new FakeElement("button"),
    creationRecordSetList: new FakeElement("div"),
  };
  const runtime = createNavigationRuntime(
    appSource,
    state,
    refs,
    documentRef,
    new Date("2026-08-05T12:00:00.000Z"),
  );

  runtime.renderCreationRecordSetList(runtime.filterCreationRecordSets());
  assert.equal(refs.creationRecordSelectAllButton.textContent, "全选");
  assert.equal(refs.creationRecordSelectAllButton.getAttribute("aria-pressed"), "false");
  await runtime.toggleCreationRecordSelectAll();
  assert.equal(state.creation.recordCheckedSetIds.length, 131);
  assert.equal(state.creation.recordCheckedSetIds.includes(excludedRecord.setId), true);
  assert.equal(state.creation.recordCheckedSetIds.includes(matchingRecords[129].setId), true);
  assert.equal(refs.creationRecordSelectAllButton.textContent, "取消全选");
  assert.equal(refs.creationRecordSelectAllButton.getAttribute("aria-pressed"), "true");

  await runtime.toggleCreationRecordSelectAll();
  assert.equal(state.creation.recordCheckedSetIds.length, 1);
  assert.equal(state.creation.recordCheckedSetIds[0], excludedRecord.setId);
  assert.equal(refs.creationRecordSelectAllButton.textContent, "全选");
  assert.equal(refs.creationRecordSelectAllButton.getAttribute("aria-pressed"), "false");
});

test("severe-failure filter combines with keyword and time for the complete record list", async () => {
  const appSource = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const documentRef = createFakeDocument();
  const severeMatch = makeRecord(301, {
    progress: { total: 20, completed: 4, failed: 16 },
  });
  const records = [
    severeMatch,
    makeRecord(302, {
      productName: "Hat record 302",
      progress: { total: 20, completed: 4, failed: 16 },
    }),
    makeRecord(303, {
      progress: { total: 20, completed: 18, failed: 2 },
    }),
    makeRecord(304, {
      createdAt: "2026-07-20T08:00:00.000Z",
      progress: { total: 20, completed: 4, failed: 16 },
    }),
  ];
  const filterSignature = JSON.stringify(["shoe", "recent", "", "severe"]);
  const state = {
    assetLoadErrors: { creation: "" },
    assetLoading: { creation: false },
    creation: {
      recordCheckedSetIds: [],
      recordDateFilter: "",
      recordDeleteBusy: false,
      recordDetailExpanded: false,
      recordFailureFilter: "severe",
      recordListScrollTop: 0,
      recordListState: { filterSignature, visibleLimit: 60 },
      recordQuery: "shoe",
      recordSetId: severeMatch.setId,
      recordTimeFilter: "recent",
      sets: records,
    },
  };
  const list = new FakeElement("div");
  list.setAttribute("role", "list");
  const refs = {
    creationRecordArchiveDetail: null,
    creationRecordListSummary: new FakeElement("span"),
    creationRecordLoadMoreButton: new FakeElement("button"),
    creationRecordSetList: list,
  };
  const runtime = createNavigationRuntime(
    appSource,
    state,
    refs,
    documentRef,
    new Date("2026-08-05T12:00:00.000Z"),
  );

  const filteredSets = runtime.filterCreationRecordSets();
  assert.deepEqual(filteredSets.map((set) => set.setId), [severeMatch.setId]);
  assert.match(runtime.getCreationRecordListFilterSignature(), /query=shoe&window=recent&date=&failure=severe/);
  runtime.renderCreationRecordSetList(filteredSets);
  assert.deepEqual(
    getVisibleRecordButtons(list).map((button) => button.dataset.creationRecordSetId),
    [severeMatch.setId],
  );
  assert.equal(refs.creationRecordListSummary.textContent, "已显示 1 / 匹配 1");
});

test("refresh coalesces requests and keeps successful pages through slow, failed, and out-of-order requests", async () => {
  const responses = [];
  const browser = createCreationRecordBrowser({
    fetchImpl: (path) => new Promise((resolve) => responses.push({ path, resolve })),
    normalizeDetail: (set) => set,
  });
  const send = (index, sets, version = "v1") => responses[index].resolve(Response.json({
    sets, offset: 0, nextOffset: null, matched: sets.length, version,
  }));
  const query = "query=shoe";
  const first = browser.refresh(query);
  assert.equal(browser.refresh(query), first);
  const row = makeRecord(1);
  send(0, [row]);
  await first;
  const previous = browser.getList(query).page.sets;

  const old = browser.refresh(query);
  const current = browser.refresh("query=hat");
  assert.equal(browser.getList(query).page.sets, previous);
  send(2, [makeRecord(2)], "v2");
  await current;
  responses[1].resolve(Response.json({ message: "refresh failed" }, { status: 503 }));
  await old;
  assert.equal(browser.getList(query).page.sets, previous);
  assert.equal(browser.getList(query).error, "refresh failed");
  assert.equal(browser.getList("query=hat").page.sets[0].setId, "set-002");

  const recovery = browser.refresh(query);
  assert.equal(new URLSearchParams(responses[3].path.split("?")[1]).get("version"), "v1");
  responses[3].resolve(Response.json({ sets: [], offset: 0, nextOffset: null, matched: 1, version: "v1", unchanged: true }));
  await recovery;
  assert.equal(browser.getList(query).error, "");
  assert.equal(browser.getList(query).page.sets, previous);

  const beforeDelete = browser.refresh(query);
  browser.remove(new Set([row.setId]));
  const afterDelete = browser.refresh(query);
  assert.notEqual(afterDelete, beforeDelete);
  send(4, [row]);
  await beforeDelete;
  assert.equal(browser.getList(query).page.sets.length, 0);
  assert.equal(browser.refresh(query), afterDelete);
  send(5, [], "v3");
  await afterDelete;
  assert.equal(browser.getList(query).page.version, "v3");
});

test("creation records show a select-all button beside the paginated list controls", async () => {
  const [app, html] = await Promise.all([
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  ]);

  assert.match(html, /id="creationRecordSelectAllButton"[^>]*>全选<\/button>/u);
  assert.match(app, /creationRecordSelectAllButton:\s*document\.querySelector\("#creationRecordSelectAllButton"\)/u);
  assert.match(app, /creationRecordSelectAllButton\?\.addEventListener\("click", toggleCreationRecordSelectAll\)/u);
});
