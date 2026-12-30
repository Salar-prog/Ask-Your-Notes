export const el = (id) => document.getElementById(id);
export function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}
export function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "./assets/icons.svg#" + name);
  svg.append(use);
  return svg;
}
export function displayMessage(id, text) {
  el(id).textContent = text;
  el(id).hidden = !text;
}
let timer;
export function notify(text) {
  clearTimeout(timer);
  displayMessage("toast", text);
  timer = setTimeout(() => displayMessage("toast", ""), 3000);
}
export function confirmAction(title, detail, label, onConfirm, destructive = true) {
  el("confirm-title").textContent = title;
  el("confirm-detail").textContent = detail;
  el("confirm").textContent = label;
  el("confirm").classList.toggle("destructive", destructive);
  el("confirm").onclick = () => {
    el("confirmation").close();
    onConfirm();
  };
  el("confirmation").showModal();
}

const colors = {
  "chart-no-axes-combined": "violet",
  rocket: "orange",
  "audio-lines": "blue",
  "pen-tool": "pink",
  trees: "green"
};
export function appearance(note) {
  const name =
    note.kind === "transcript"
      ? "audio-lines"
      : Object.hasOwn(colors, note.icon)
        ? note.icon
        : "file-text";
  return { name, color: colors[name] || "violet" };
}
function badge(note) {
  const { name, color } = appearance(note);
  const symbol = node("span", null, "note-icon " + color);
  symbol.append(icon(name));
  return symbol;
}

export function noteButton(note, active, open) {
  const button = node("button", null, active ? "note active" : "note");
  const body = node("span");
  const date = new Date(note.updatedAt || note.createdAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
  const subtitle = note.kind === "transcript" ? date + " · Transcript" : date;
  body.append(node("strong", note.title), node("small", subtitle));
  button.append(badge(note), body);
  button.title = note.title;
  button.onclick = () => open(note);
  return button;
}

export function promptButton(text, name, color, action) {
  const button = node("button", null, "prompt " + color);
  const row = node("span", null, "row");
  row.append(icon(name), icon("arrow-up-right"));
  button.append(row, node("span", text));
  button.onclick = action;
  return button;
}

// Keep only the passages actually used, never duplicate entire notebooks in history.
export function snapshot(result, question, scope) {
  const warnings = [];
  if (result.replaced)
    warnings.push(
      `Unsupported ${result.badDates.length ? "date" : "figure"} blocked. Showing the local result.`
    );
  if (result.weak) warnings.push("Names to check: " + result.unknownNames.join(", ") + ".");
  if (result.incomplete) warnings.push("The model only covered one side of this question.");
  if (result.uncited) warnings.push("The model gave no valid line citations.");
  if (result.truncated) warnings.push("Only the first 40 transcript lines were used.");
  if (result.error) warnings.push("Using the local reader. " + result.error);
  if (result.lookupFailed) warnings.push("No Wikipedia fact was available.");
  return {
    question,
    scope,
    time: new Date().toISOString(),
    text: result.text,
    summary: result.kind === "summary",
    transcriptIds: result.transcriptIds,
    source: result.source,
    read: result.notesRead,
    total: result.notesTotal,
    warnings: warnings.join(" "),
    live: result.live && { title: result.live.title, text: result.live.extract },
    sources: (result.cited || result.evidence || []).map((hit) => ({
      id: hit.note.id,
      excerpt: hit.n ? `[${hit.n}] ${hit.text}` : hit.sentence
    }))
  };
}

export function renderResult(entry, notes, open) {
  el("asked").textContent = entry.question;
  const via = entry.source === "local" ? "Local reader" : "AI reader";
  el("answer-meta").replaceChildren(
    icon("sparkles"),
    via + ` · Read ${entry.read} of ${entry.total} note${entry.total === 1 ? "" : "s"}`
  );
  el("answer").textContent = entry.text.replace(/^From your notes: /, "");
  displayMessage("answer-warning", entry.warnings);
  const evidence = el("evidence");
  evidence.replaceChildren();
  for (const item of entry.sources) {
    const note = notes.find((n) => n.id === item.id);
    if (!note) continue;
    const source = node("button", null, "source");
    const label = node("span");
    label.append(node("strong", note.title), node("small", item.excerpt));
    source.append(badge(note), label, icon("chevron-right"));
    source.onclick = () => open(note);
    evidence.append(source);
  }
  if (entry.live) {
    const source = node("div", null, "source");
    const label = node("span");
    label.append(node("strong", entry.live.title + " · Wikipedia"), node("small", entry.live.text));
    source.append(icon("globe"), label);
    evidence.append(source);
  }
  el("sources").hidden = !evidence.childElementCount;
}

export function initNavigation() {
  const compact = matchMedia("(max-width:840px)");
  function sidebar(show) {
    document.body.classList.toggle("collapsed", !show);
    el("backdrop").hidden = !show || !compact.matches;
    document.querySelector("main").inert = show && compact.matches;
    el("expand").setAttribute("aria-expanded", String(show));
  }
  const close = () => {
    sidebar(false);
    el("expand").focus();
  };
  sidebar(!compact.matches);
  compact.onchange = () => sidebar(!compact.matches);
  el("collapse").onclick = close;
  el("expand").onclick = () => {
    sidebar(true);
    el("collapse").focus();
  };
  el("backdrop").onclick = close;
  el("shortcut").textContent = navigator.platform.includes("Mac") ? "⌘ K" : "Ctrl K";
  document.addEventListener("keydown", (event) => {
    if (document.querySelector("dialog[open]")) return;
    if (event.key === "Escape" && !el("backdrop").hidden) close();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      sidebar(true);
      el("search").focus();
    }
  });
  return () => {
    if (compact.matches) sidebar(false);
  };
}
