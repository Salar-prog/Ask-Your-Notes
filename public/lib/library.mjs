// Existing notes use the same array and key as the original single-page app.
export const NOTES_KEY = "notes-qa.notes.v1";
export const HISTORY_KEY = "notes-qa.history.v1";

const examples = [
  [
    "Q3 Business Review",
    "chart-no-axes-combined",
    "What was Acme’s Q3 revenue?",
    "Acme Corp reported $2.3B revenue in Q3 2025, up 18% year over year. Their CFO said the renewal pipeline is strong. We agreed to send the security questionnaire by Friday."
  ],
  [
    "Product Launch Plan",
    "rocket",
    "When is the product launch?",
    "The product launch is scheduled for October 15. Maya will prepare the announcement and coordinate with the press. The launch budget is $45,000."
  ],
  [
    "Customer Interviews",
    "audio-lines",
    "What did users say about onboarding?",
    "Sam: Users said the onboarding checklist was helpful, but connecting a calendar was confusing.\nKai: Most people preferred the compact dashboard.\nSam: We will test a simpler calendar setup next week.",
    "transcript"
  ],
  [
    "Design Sync",
    "pen-tool",
    "Who owns the design review?",
    "Jordan owns the design review on Thursday. We agreed to keep the lavender palette and increase the contrast on secondary text. Priya will share the updated mobile layouts."
  ],
  [
    "Team Offsite",
    "trees",
    "Where is the team offsite?",
    "The team offsite will be held in Portland in November. Alex is booking the venue. The itinerary includes a workshop, a hike and a team dinner."
  ]
];

export function starterNotes(now = Date.now()) {
  return examples.map(([title, icon, prompt, text, kind = "note"], i) => ({
    id: "example-" + i,
    title,
    icon,
    prompt,
    text,
    kind,
    example: true,
    createdAt: new Date(now - (i * 2 + 1) * 86400000).toISOString()
  }));
}

export function makeNote({ title = "", text, kind, original }) {
  const clean = text.trim();
  if (!clean) throw new Error("Write or paste some text first.");
  return {
    id: original?.id ?? crypto.randomUUID(),
    createdAt: original?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    kind,
    text: clean,
    title: title.trim() || clean.split("\n")[0].slice(0, 70)
  };
}

export function parseNotes(raw) {
  if (raw === null) return starterNotes();
  const notes = JSON.parse(raw);
  const ids = new Set();
  if (!Array.isArray(notes)) throw new Error("Invalid notes format");
  return notes.map((n) => {
    if (
      !n ||
      typeof n.text !== "string" ||
      typeof n.id !== "string" ||
      !n.id ||
      ids.has(n.id) ||
      !Number.isFinite(Date.parse(n.createdAt))
    )
      throw new Error("Invalid note");
    ids.add(n.id);
    return {
      ...n,
      kind: n.kind === "transcript" ? "transcript" : "note",
      title: typeof n.title === "string" && n.title.trim() ? n.title : n.text.split("\n")[0].slice(0, 70)
    };
  });
}

// Refuse to overwrite a newer snapshot from another tab. Never replace
// unreadable data with samples or claim a write succeeded after a quota error.
export function openLibrary(storage) {
  let raw = storage.getItem(NOTES_KEY);
  let notes = parseNotes(raw);
  function replace(next) {
    if (storage.getItem(NOTES_KEY) !== raw)
      throw new Error("Notes changed in another tab. Copy your edits and reload.");
    const nextRaw = JSON.stringify(next);
    storage.setItem(NOTES_KEY, nextRaw);
    raw = nextRaw;
    notes = next;
  }
  return {
    get notes() {
      return notes;
    },
    replace,
    save(note) {
      replace([note, ...notes.filter((n) => n.id !== note.id)]);
    },
    remove(id) {
      replace(notes.filter((n) => n.id !== id));
    },
    initialize() {
      if (raw === null) replace(notes);
    }
  };
}

// Backups are additive. Only import text fields, and never replace a local
// record by ID. Re-importing an unchanged backup should be a no-op.
export function importNotes(notes, raw) {
  const incoming = parseNotes(raw);
  const signature = (note) => JSON.stringify([note.kind, note.title, note.text]);
  const known = new Set(notes.map(signature));
  const added = [];
  for (const n of incoming) {
    if (known.has(signature(n))) continue;
    known.add(signature(n));
    if (!n.text.trim()) throw new Error("Empty note");
    added.push({
      id: crypto.randomUUID(),
      createdAt: new Date(n.createdAt).toISOString(),
      title: n.title.slice(0, 100),
      text: n.text,
      kind: n.kind
    });
  }
  return added;
}
