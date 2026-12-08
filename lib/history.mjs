export const MAX_HISTORY = 30;

const QUALITIES = new Set(["concise", "balanced", "detailed"]);

export function normalizeHistoryItem(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  if (typeof item.original !== "string" || typeof item.optimized !== "string") return null;
  if (!Number.isFinite(item.at)) return null;
  return {
    at: item.at,
    quality: QUALITIES.has(item.quality) ? item.quality : "balanced",
    extra: typeof item.extra === "string" ? item.extra : "",
    original: item.original,
    optimized: item.optimized,
    sessionID: typeof item.sessionID === "string" ? item.sessionID : "",
  };
}

export function mergeHistory(existing, incoming, limit = MAX_HISTORY) {
  const merged = new Map();
  const lists = [Array.isArray(incoming) ? incoming : [], Array.isArray(existing) ? existing : []];
  for (const list of lists) {
    for (const item of list) {
      const normalized = normalizeHistoryItem(item);
      if (normalized && !merged.has(normalized.at)) merged.set(normalized.at, normalized);
    }
  }
  return [...merged.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, Math.max(0, Number(limit) || 0));
}

export function deleteHistoryAt(list, at) {
  const entries = Array.isArray(list) ? list : [];
  if (!Number.isFinite(at)) return entries;
  return entries.filter((item) => !item || item.at !== at);
}
