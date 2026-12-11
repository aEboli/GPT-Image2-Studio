const DAY_IN_MS = 24 * 60 * 60 * 1000;
const LOCAL_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const TIME_FILTER_LABELS = {
  all: "全部",
  today: "今天",
  recent: "近 7 天",
  older: "更早",
};
const TIME_FILTER_VALUES = new Set(Object.keys(TIME_FILTER_LABELS));
const FAILURE_FILTER_LABELS = {
  all: "全部",
  severe: "严重失败",
};
const FAILURE_FILTER_VALUES = new Set(Object.keys(FAILURE_FILTER_LABELS));

function startOfLocalDay(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toLocalDateKey(value) {
  const day = startOfLocalDay(value);
  if (!day) return "";
  return [
    String(day.getFullYear()).padStart(4, "0"),
    String(day.getMonth() + 1).padStart(2, "0"),
    String(day.getDate()).padStart(2, "0"),
  ].join("-");
}

function getLocalDayDifference(value, referenceNow) {
  const day = startOfLocalDay(value);
  const referenceDay = startOfLocalDay(referenceNow);
  if (!day || !referenceDay) return Number.POSITIVE_INFINITY;
  return Math.round((referenceDay.getTime() - day.getTime()) / DAY_IN_MS);
}

function matchesCreationRecordTime(set, { window, date }, referenceNow, formatDate) {
  if (date) return formatDate(set?.createdAt) === date;
  if (window === "all") return true;

  const dayDifference = formatDate === toLocalDateKey
    ? getLocalDayDifference(set?.createdAt, referenceNow)
    : (Date.parse(formatDate(referenceNow)) - Date.parse(formatDate(set?.createdAt))) / DAY_IN_MS;
  if (!Number.isFinite(dayDifference) || dayDifference < 0) return false;
  if (window === "today") return dayDifference === 0;
  if (window === "recent") return dayDifference < 7;
  if (window === "older") return dayDifference >= 7;
  return true;
}

export function normalizeCreationRecordTimeFilter(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return TIME_FILTER_VALUES.has(normalized) ? normalized : "all";
}

export function normalizeCreationRecordDateFilter(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const candidate = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return "";
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function hasActiveCreationRecordTimeFilter(filters = {}) {
  return Boolean(
    normalizeCreationRecordDateFilter(filters.date) ||
      normalizeCreationRecordTimeFilter(filters.window) !== "all",
  );
}

export function filterCreationRecordSetsByTime(sets, filters = {}, referenceNow = new Date(), timeZone) {
  const date = normalizeCreationRecordDateFilter(filters.date);
  const window = date ? "all" : normalizeCreationRecordTimeFilter(filters.window);
  let formatDate = toLocalDateKey;
  if (timeZone && timeZone !== LOCAL_TIME_ZONE && (date || window !== "all")) {
    try {
      const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
      formatDate = (value) => {
        const timestamp = new Date(value);
        return Number.isFinite(timestamp.getTime()) ? formatter.format(timestamp) : "";
      };
    } catch {
      // Invalid client zones use the server's local calendar.
    }
  }
  return (Array.isArray(sets) ? sets : []).filter((set) =>
    matchesCreationRecordTime(set, { window, date }, referenceNow, formatDate),
  );
}

export function normalizeCreationRecordFailureFilter(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return FAILURE_FILTER_VALUES.has(normalized) ? normalized : "all";
}

export function hasActiveCreationRecordFailureFilter(value) {
  return normalizeCreationRecordFailureFilter(value) !== "all";
}

export function filterCreationRecordSetsByFailure(sets, filter = "all", getProgressSummary) {
  const records = Array.isArray(sets) ? sets : [];
  if (normalizeCreationRecordFailureFilter(filter) === "all") {
    return records.filter(() => true);
  }
  if (typeof getProgressSummary !== "function") return [];

  return records.filter((set) => {
    const progress = getProgressSummary(set) || {};
    const total = Number(progress.total);
    const completed = Number(progress.completed);
    const failed = Number(progress.failed);
    return Number.isFinite(total)
      && Number.isFinite(completed)
      && Number.isFinite(failed)
      && total >= 10
      && failed > 0
      && completed < 10
      && completed + failed >= total;
  });
}

export function formatCreationRecordFailureFilterLabel(value) {
  const filter = normalizeCreationRecordFailureFilter(value);
  return filter === "all" ? "" : FAILURE_FILTER_LABELS[filter];
}

export function buildCreationRecordTimeFilterOptions(sets, referenceNow = new Date(), timeZone) {
  const records = Array.isArray(sets) ? sets : [];
  return Object.entries(TIME_FILTER_LABELS).map(([value, label]) => ({
    value,
    label,
    count: filterCreationRecordSetsByTime(records, { window: value }, referenceNow, timeZone).length,
  }));
}

export function formatCreationRecordTimeFilterLabel(filters = {}) {
  const date = normalizeCreationRecordDateFilter(filters.date);
  if (date) return `日期 ${date}`;
  const window = normalizeCreationRecordTimeFilter(filters.window);
  return window === "all" ? "" : TIME_FILTER_LABELS[window];
}
