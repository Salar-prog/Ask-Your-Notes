const CFG_KEY = "notes-qa.cfg.v1";
const MODE_KEY = "notes-qa.mode.v1";
const LIVE_KEY = "notes-qa.live.v1";
const defaults = { baseUrl: "/proxy", model: "gpt-oss-120b:free" };

export function endpoint(value) {
  if (!value || value === "/proxy") return "/proxy";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter an HTTPS base URL or /proxy.");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  ) {
    throw new Error("Use HTTPS or a local proxy, without credentials, query or fragment.");
  }
  return url.href.replace(/\/+$/, "");
}

export function loadSettings(storage) {
  let saved;
  try {
    saved = JSON.parse(storage.getItem(CFG_KEY));
  } catch {
    saved = null;
  }
  let baseUrl = defaults.baseUrl;
  if (typeof saved?.baseUrl === "string" && saved.baseUrl !== "http://localhost:8080/proxy") {
    try {
      baseUrl = endpoint(saved.baseUrl);
    } catch {
      /* Discard invalid legacy URLs. */
    }
  }
  const model = (typeof saved?.model === "string" && saved.model) || defaults.model;
  // Remove the legacy persistent key without automatically sending it anywhere.
  if (saved?.key) storage.setItem(CFG_KEY, JSON.stringify({ baseUrl, model }));
  return {
    baseUrl,
    model,
    key: "",
    token: "",
    live: storage.getItem(LIVE_KEY) === "1",
    mode: storage.getItem(MODE_KEY) || "auto"
  };
}

export function saveSettings(storage, { mode, model, baseUrl, live }) {
  storage.setItem(CFG_KEY, JSON.stringify({ baseUrl, model }));
  storage.setItem(MODE_KEY, mode);
  storage.setItem(LIVE_KEY, live ? "1" : "0");
}

export async function probeServer(fetchImpl = fetch) {
  try {
    const res = await fetchImpl("/api/config", { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const info = await res.json();
    return info?.key ? info : null;
  } catch {
    return null;
  }
}

export function readerConfig(settings, server) {
  if (
    server &&
    ["auto", "server"].includes(settings.mode) &&
    (!server.requiresToken || settings.token)
  ) {
    return {
      baseUrl: "/proxy",
      model: server.model || defaults.model,
      serverSide: true,
      key: "",
      token: settings.token
    };
  }
  return settings.mode === "client" && settings.key
    ? { baseUrl: settings.baseUrl, model: settings.model, key: settings.key }
    : null;
}
