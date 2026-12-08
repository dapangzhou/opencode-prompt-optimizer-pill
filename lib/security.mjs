const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isAllowedOrigin(origin) {
  if (!origin || origin === "null") return true;
  if (
    origin.startsWith("file://") ||
    origin.startsWith("app://") ||
    origin.startsWith("oc://") ||
    origin.startsWith("oc-preview://")
  ) {
    return true;
  }
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return LOCAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function isClientAuthorized(headers, token = "") {
  if (!headers || headers["x-po-pill-client"] !== "1") return false;
  if (token && headers["x-po-pill-token"] !== token) return false;
  return true;
}
