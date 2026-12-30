import { probeServer, readerConfig, endpoint, saveSettings, loadSettings } from "./config.mjs";
import { el, node, displayMessage, notify } from "./ui.mjs";

export function initSettings({ storage, closeSidebar, diagnostics }) {
  let prefs = loadSettings(storage);
  let server = null;
  const current = () => readerConfig(prefs, server);
  function status() {
    const config = current();
    el("reader-name").textContent = config
      ? config.serverSide
        ? "Server key"
        : "My API key"
      : "Local reader";
    el("privacy").textContent = config
      ? "Selected text is sent to your model provider"
      : prefs.live
        ? "Wikipedia receives the detected topic"
        : "Your notes are stored in this browser";
    el("live-enabled").checked = prefs.live;
  }
  const ready = probeServer().then((info) => {
    server = info;
    status();
    el("server-option").disabled = !server;
  });
  el("server-option").disabled = true;
  status();
  el("live-enabled").onchange = () => {
    prefs.live = el("live-enabled").checked;
    status();
    try {
      saveSettings(storage, prefs);
    } catch {
      notify("This preference is temporary. Browser storage is full.");
    }
  };
  function modeChanged() {
    const mode = el("mode").value;
    const client = mode === "client";
    const unlock = mode === "server" && server?.requiresToken;
    el("client-fields").hidden = !client;
    el("token-field").hidden = !unlock;
    el("token").required = !!unlock;
    for (const id of ["base", "key", "model"]) el(id).required = client;
    el("mode-help").textContent = {
      local: "Matches words in your question with saved passages. No API key needed.",
      server:
        `Selected passages and your question go to the server model (${server?.model}). ` +
        (unlock ? "Enter your access token for this session." : "The server holds the API key."),
      client:
        "Use /proxy for UnoRouter, or a trusted OpenAI-compatible base URL. Your question, selected passages and API key go to that endpoint. The key is forgotten on reload."
    }[mode];
    displayMessage("settings-error", "");
  }
  function open() {
    closeSidebar();
    displayMessage("import-status", "");
    el("mode").value = current() ? (current().serverSide ? "server" : "client") : "local";
    el("base").value = prefs.baseUrl;
    el("model").value = prefs.model;
    el("key").value = prefs.key;
    el("token").value = prefs.token;
    modeChanged();
    const data = {
      "Server key": server ? "Available" : "Unavailable",
      Reader: el("reader-name").textContent,
      Model: current()?.model || "None",
      Wikipedia: prefs.live ? "On" : "Off",
      ...diagnostics()
    };
    el("diagnostics").replaceChildren(
      ...Object.entries(data).flatMap(([k, v]) => [node("dt", k), node("dd", v)])
    );
    el("settings").showModal();
  }
  el("settings-button").onclick = open;
  el("reader").onclick = open;
  el("mode").onchange = modeChanged;
  el("base").oninput = () => {
    el("key").value = "";
  };
  el("settings").addEventListener("close", () => {
    el("token").value = el("key").value = "";
  });
  el("settings-form").onsubmit = (event) => {
    event.preventDefault();
    const mode = el("mode").value;
    const next = { ...prefs, mode, key: "", token: "" };
    try {
      if (mode === "client") {
        next.baseUrl = endpoint(el("base").value.trim());
        next.model = el("model").value.trim();
        next.key = el("key").value.trim();
        if (!next.model || !next.key) throw new Error("Enter a model and a valid API key.");
      }
      if (mode === "server") {
        next.token = el("token").value.trim();
        if (server?.requiresToken && !next.token) throw new Error("Enter the server access token.");
      }
      saveSettings(storage, next);
      prefs = next;
      status();
      el("settings").close();
      notify("Settings saved");
    } catch (err) {
      displayMessage("settings-error", err.message);
    }
  };
  return { current, ready };
}
