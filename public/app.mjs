import { answerQuestion, summarize } from "./lib/reader.mjs";
import { openLibrary, makeNote, importNotes, NOTES_KEY, HISTORY_KEY } from "./lib/library.mjs";
import { initSettings } from "./lib/settings.mjs";
import {
  el,
  node,
  icon,
  appearance,
  displayMessage,
  notify,
  confirmAction,
  noteButton,
  promptButton,
  initNavigation,
  snapshot,
  renderResult
} from "./lib/ui.mjs";

for (const placeholder of document.querySelectorAll("[data-icon]")) {
  const svg = icon(placeholder.dataset.icon);
  if (placeholder.id) svg.id = placeholder.id;
  placeholder.replaceWith(svg);
}
const closeSidebar = initNavigation();
const question = el("question");
const scope = el("scope");
let storage, library;
try {
  storage = window.localStorage;
  library = openLibrary(storage);
  library.initialize();
} catch {
  displayMessage(
    "storage-error",
    "Browser storage is unavailable or unreadable. Changes are temporary. Existing data has been left untouched."
  );
  const data = new Map([[NOTES_KEY, "[]"]]);
  storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  library = openLibrary(storage);
}
function loadHistory() {
  try {
    const records = JSON.parse(storage.getItem(HISTORY_KEY) || "[]");
    return records.filter(
      (r) =>
        typeof r?.question === "string" &&
        typeof r.text === "string" &&
        (!r.transcriptIds || Array.isArray(r.transcriptIds)) &&
        Array.isArray(r.sources) &&
        r.sources.every((s) => typeof s?.id === "string")
    );
  } catch {
    return [];
  }
}
let records = loadHistory();
let current = null;
let editing = null;
let generation = 0;
const settings = initSettings({
  storage,
  closeSidebar,
  diagnostics: () => ({
    Notes: String(library.notes.length),
    "Last answer": records[0]?.source || "None"
  })
});

function persistHistory(next) {
  records = next;
  try {
    storage.setItem(HISTORY_KEY, JSON.stringify(records));
  } catch {
    notify("Could not save history. Check your browser storage.");
  }
}
function renderHistory() {
  const list = el("history-list");
  list.replaceChildren();
  el("clear-history").hidden = !records.length;
  if (!records.length)
    list.append(node("p", "Questions you ask and transcript summaries will appear here.", "empty"));
  for (const entry of records) {
    const button = node("button", null, "history-item");
    const label = node("span");
    label.append(node("strong", entry.question), node("small", new Date(entry.time).toLocaleString()));
    button.append(icon(entry.summary ? "audio-lines" : "message-circle"), label, icon("chevron-right"));
    button.onclick = () => showAnswer(entry);
    list.append(button);
  }
}
function showPage(history = false) {
  closeSidebar();
  el("history").hidden = !history;
  el("workspace").hidden = history;
  el(history ? "ask-tab" : "history-tab").removeAttribute("aria-current");
  el(history ? "history-tab" : "ask-tab").setAttribute("aria-current", "page");
  if (history) renderHistory();
  el("scroll").scrollTop = 0;
}
function renderNotes() {
  const query = el("search").value.trim().toLowerCase();
  const list = library.notes.filter((n) => (n.title + " " + n.text).toLowerCase().includes(query));
  const order = el("sort").value;
  const date = (n) => Date.parse(n.updatedAt || n.createdAt);
  list.sort((a, b) =>
    order === "title"
      ? a.title.localeCompare(b.title)
      : order === "recent"
        ? date(b) - date(a)
        : date(a) - date(b)
  );
  el("count").textContent = list.length;
  el("notes").replaceChildren(...list.map((n) => noteButton(n, n.id === scope.value, openEditor)));
  if (!list.length)
    el("notes").append(
      node("p", query ? "No matching notes." : "No notes yet. Create a note to get started.", "empty")
    );
}
function selected() {
  return library.notes.filter(
    (n) =>
      !scope.value || (scope.value === "transcripts" ? n.kind === "transcript" : scope.value === n.id)
  );
}
function updateScope(value) {
  scope.value = value;
  if (scope.selectedIndex < 0) scope.selectedIndex = 0;
  el("scope-name").textContent = scope.selectedOptions[0].text;
  const notes = selected();
  el("summarize").hidden = !scope.value || !notes.some((n) => n.kind === "transcript");
  const suggestions = el("suggestions");
  suggestions.replaceChildren();
  const examples = notes.filter((n) => n.example && typeof n.prompt === "string").slice(0, 3);
  for (const n of examples) {
    const { name, color } = appearance(n);
    suggestions.append(promptButton(n.prompt, name, color, () => run(n.prompt)));
  }
  if (!examples.length && !scope.value) {
    suggestions.append(
      promptButton("Create a new note", "square-pen", "violet", () => openEditor()),
      promptButton("Add a transcript", "audio-lines", "blue", () => openEditor(null, "transcript")),
      promptButton("How to ask questions", "circle-help", "orange", () => el("help").showModal())
    );
  }
  renderNotes();
}
function refresh() {
  const previous = scope.value;
  scope.replaceChildren(new Option("All notes", ""));
  if (library.notes.some((n) => n.kind === "transcript"))
    scope.add(new Option("All transcripts", "transcripts"));
  for (const n of library.notes) scope.add(new Option(n.title, n.id));
  updateScope(previous);
  el("remove-samples").hidden = !library.notes.some((n) => n.example);
  el("clear-notes").disabled = !library.notes.length && !records.length;
  el("export").disabled = !library.notes.length;
  renderHistory();
}
el("search").oninput = renderNotes;
el("sort").onchange = () => {
  const symbol = icon(
    { recent: "arrow-down-wide-narrow", oldest: "arrow-up-narrow-wide", title: "arrow-down-a-z" }[
      el("sort").value
    ]
  );
  symbol.id = "sort-icon";
  el("sort-icon").replaceWith(symbol);
  renderNotes();
};
scope.onchange = () => updateScope(scope.value);
el("history-tab").onclick = () => showPage(true);
el("ask-tab").onclick = () => showPage();
el("help-button").onclick = () => el("help").showModal();
el("clear-history").onclick = () =>
  confirmAction(
    "Clear history?",
    "This removes all previous questions and answers from this browser.",
    "Clear history",
    () => {
      persistHistory([]);
      reset();
      showPage(true);
    }
  );

function busy(active) {
  el("ask").disabled = el("summarize").disabled = active;
  el("composer").setAttribute("aria-busy", String(active));
  el("ask").replaceChildren(icon(active ? "loader-circle" : "arrow-up"));
}
function reset() {
  generation++;
  busy(false);
  current = null;
  el("result").hidden = true;
  el("intro").hidden = el("suggestions").hidden = false;
  question.value = "";
  question.placeholder = "Ask a question about your notes…";
  updateScope("");
  showPage();
}
function showAnswer(entry) {
  generation++;
  busy(false);
  current = entry;
  updateScope(entry.scope);
  showPage();
  el("intro").hidden = el("suggestions").hidden = true;
  el("result").hidden = false;
  renderResult(entry, library.notes, openEditor);
  el("copy").hidden = false;
  question.placeholder = "Ask another question…";
  el("asked").focus({ preventScroll: true });
}
async function run(text, summary = false) {
  if (el("ask").disabled) return;
  const q = text.trim();
  if (!q && !summary) {
    question.focus();
    notify("Type a question first.");
    return;
  }
  if (!library.notes.length && !el("live-enabled").checked) {
    openEditor();
    return;
  }
  const sources = selected();
  const filter = scope.value;
  const title = summary ? (q ? "Summary · " + q : "Transcript summary") : q;
  const request = ++generation;
  const live = el("live-enabled").checked;
  showPage();
  busy(true);
  question.value = "";
  el("intro").hidden = el("suggestions").hidden = el("sources").hidden = el("copy").hidden = true;
  el("result").hidden = false;
  el("asked").textContent = title;
  el("answer-meta").textContent = "";
  displayMessage("answer-warning", "");
  el("answer").textContent = summary ? "Summarizing transcript…" : "Reading your notes…";
  try {
    await settings.ready;
    if (request !== generation) return;
    const config = settings.current();
    const result = summary
      ? await summarize(sources, q, config)
      : await answerQuestion(sources, q, config, { live });
    if (request !== generation) return;
    const entry = snapshot(result, title, filter);
    persistHistory([entry, ...records].slice(0, 40));
    showAnswer(entry);
  } catch {
    if (request !== generation) return;
    busy(false);
    el("answer").textContent = "Could not read the selected notes. Try again.";
    question.value = q;
  }
}
el("home").onclick = el("reset").onclick = reset;
el("composer").onsubmit = (event) => {
  event.preventDefault();
  run(question.value);
};
question.onkeydown = (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    el("composer").requestSubmit();
  }
};
el("summarize").onclick = () => run(question.value, true);
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("answer").textContent);
    notify("Answer copied");
  } catch {
    notify("Clipboard unavailable. Select the answer to copy it.");
  }
};

function editorState() {
  const transcript = el("kind-transcript").checked;
  const kind = transcript ? "transcript" : "note";
  el("body-label").textContent = transcript ? "Transcript · one speaker per line" : "Note";
  el("note-input").placeholder = transcript
    ? "Sam: We launch on Friday.\nJo: I’ll prepare the announcement."
    : "Write or paste your notes…";
  el("editor-title").textContent = (editing ? "Edit " : transcript ? "Add " : "New ") + kind;
  el("save-note").textContent = "Save " + kind;
  el("delete-note").hidden = el("ask-note").hidden = !editing;
  el("ask-note").textContent = transcript ? "Ask transcript" : "Ask this note";
  el("summary-note").hidden = !transcript;
}
function openEditor(note = null, kind = "note") {
  closeSidebar();
  editing = note;
  el("note-title").value = note?.title || "";
  el("note-input").value = note?.text || "";
  el("example-hint").hidden = !note?.example;
  el((note?.kind || kind) === "transcript" ? "kind-transcript" : "kind-note").checked = true;
  displayMessage("editor-error", "");
  editorState();
  el("editor").showModal();
  if (!note) el("note-title").focus();
}
function changed() {
  return (
    el("note-title").value !== (editing?.title || "") ||
    el("note-input").value !== (editing?.text || "") ||
    (editing && el("kind-transcript").checked !== (editing.kind === "transcript"))
  );
}
function cancelEditor() {
  if (!changed()) {
    el("editor").close();
    return;
  }
  confirmAction("Discard changes?", "Your unsaved edits will be lost.", "Discard", () =>
    el("editor").close()
  );
}
function invalidate(ids) {
  const affected = (entry) =>
    ids.has(entry.scope) ||
    entry.sources.some((s) => ids.has(s.id)) ||
    entry.transcriptIds?.some((id) => ids.has(id));
  persistHistory(records.filter((entry) => !affected(entry)));
  if (el("ask").disabled || (current && affected(current))) reset();
}
function save(action) {
  let note = editing;
  try {
    if (!editing || changed()) {
      note = makeNote({
        original: editing,
        title: el("note-title").value,
        text: el("note-input").value,
        kind: el("kind-transcript").checked ? "transcript" : "note"
      });
      library.save(note);
      if (editing) invalidate(new Set([editing.id]));
    }
    el("search").value = "";
    el("editor").close();
    refresh();
    if (action === "ask" || action === "summary") {
      reset();
      updateScope(note.id);
      if (action === "summary") run("", true);
      else question.focus();
    } else {
      if (!editing) {
        reset();
        updateScope(note.id);
      }
      notify(note.kind === "transcript" ? "Transcript saved" : "Note saved");
    }
  } catch (err) {
    displayMessage(
      "editor-error",
      err.name === "QuotaExceededError"
        ? "Storage is full. Copy your changes before closing."
        : err.message
    );
  }
}
el("new-note").onclick = () => openEditor();
el("add-transcript").onclick = () => openEditor(null, "transcript");
el("kind-note").onchange = el("kind-transcript").onchange = editorState;
el("note-form").onsubmit = (event) => {
  event.preventDefault();
  save();
};
el("ask-note").onclick = () => save("ask");
el("summary-note").onclick = () => save("summary");
el("editor").oncancel = (event) => {
  event.preventDefault();
  cancelEditor();
};
for (const button of document.querySelectorAll(".close")) {
  const dialog = button.closest("dialog");
  button.onclick = dialog === el("editor") ? cancelEditor : () => dialog.close();
}

function remove(action) {
  const one = action === "one";
  const all = action === "all";
  const title = one
    ? "Delete this note?"
    : all
      ? "Delete all notes and history?"
      : "Remove sample notes?";
  const dialog = one ? "editor" : "settings";
  confirmAction(
    title,
    "This also removes related answers and transcript summaries. This cannot be undone.",
    one || all ? "Delete" : "Remove",
    () => {
      try {
        const ids = new Set(
          library.notes.filter((n) => (one ? n.id === editing.id : all || n.example)).map((n) => n.id)
        );
        library.replace(library.notes.filter((n) => !ids.has(n.id)));
        if (all) persistHistory([]);
        else invalidate(ids);
        el(dialog).close();
        reset();
        refresh();
        notify(all ? "Browser notes and history deleted" : one ? "Note deleted" : "Samples removed");
      } catch (err) {
        displayMessage(dialog + "-error", err.message);
      }
    }
  );
}
el("clear-notes").onclick = () => remove("all");
el("remove-samples").onclick = () => remove("samples");
el("delete-note").onclick = () => remove("one");
el("import").onclick = () => el("backup").click();
el("backup").onchange = async () => {
  const [file] = el("backup").files;
  if (!file) return;
  el("backup").value = "";
  if (file.size > 8 * 1024 * 1024) return displayMessage("import-status", "This file exceeds 8 MiB.");
  let added;
  try {
    added = importNotes(library.notes, await file.text());
  } catch {
    return displayMessage("import-status", "Choose a valid Ask Your Notes JSON backup.");
  }
  if (!added.length) return displayMessage("import-status", "No new notes to import.");
  const count = added.length === 1 ? "1 note" : added.length + " notes";
  confirmAction(
    "Import " + count + "?",
    "Existing notes will be kept. Duplicate content will be skipped.",
    "Import",
    () => {
      try {
        library.replace([...added, ...library.notes]);
        el("settings").close();
        el("search").value = "";
        reset();
        refresh();
        notify("Imported " + count);
      } catch (err) {
        displayMessage("import-status", err.message);
      }
    },
    false
  );
};
el("export").onclick = () => {
  const file = new Blob([JSON.stringify(library.notes, null, 2)], { type: "application/json" });
  const link = node("a");
  link.href = URL.createObjectURL(file);
  link.download = "ask-your-notes.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
window.addEventListener("storage", (event) => {
  if (event.key === NOTES_KEY || !event.key) {
    if (el("editor").open || question.value) {
      displayMessage(
        "storage-error",
        "Notes changed in another tab. Copy any draft and reload before saving."
      );
    } else location.reload();
  } else if (event.key === HISTORY_KEY) {
    records = loadHistory();
    renderHistory();
  }
});
refresh();
