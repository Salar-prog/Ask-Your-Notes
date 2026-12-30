import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion, summarize, verdict } from "../public/lib/reader.mjs";
import { makeNote, openLibrary, NOTES_KEY, parseNotes } from "../public/lib/library.mjs";
import { loadSettings, saveSettings, endpoint, readerConfig } from "../public/lib/config.mjs";

function memory() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
test("existing notes migrate in place, intentional empty state stays empty, and invalid data is not replaced", () => {
  const storage = memory();
  const legacy = { id: "test", createdAt: "2025-04-03T00:00:00Z", text: "Legacy note", kind: "note" };
  storage.setItem(NOTES_KEY, JSON.stringify([legacy]));
  const library = openLibrary(storage);
  assert.equal(library.notes[0].title, legacy.text);
  library.save(makeNote({ text: "Second", kind: "transcript" }));
  assert.equal(openLibrary(storage).notes[1].text, legacy.text);
  library.replace([]);
  assert.deepEqual(openLibrary(storage).notes, []);
  storage.setItem(NOTES_KEY, "not valid JSON");
  assert.throws(() => openLibrary(storage));
  assert.equal(storage.getItem(NOTES_KEY), "not valid JSON");
  assert.throws(() => parseNotes(JSON.stringify([legacy, legacy])));
});
test("quota errors and stale tabs leave the last successful snapshot intact", () => {
  const storage = memory();
  const first = openLibrary(storage);
  first.initialize();
  const second = openLibrary(storage);
  first.replace([]);
  assert.throws(() => second.replace([]), /another tab/);
  storage.setItem = () => {
    throw new Error("storage full");
  };
  assert.throws(() => first.save(makeNote({ text: "example", kind: "note" })), /storage full/);
  assert.equal(first.notes.length, 0);
});
test("settings migrate without saving credentials and validate remote URLs", () => {
  const storage = memory();
  const key = "notes-qa.cfg.v1";
  storage.setItem(key, JSON.stringify({ key: "secret", baseUrl: "http://localhost:8080/proxy" }));
  const config = loadSettings(storage);
  assert.equal(config.baseUrl, "/proxy");
  assert.equal(config.live, false);
  assert.equal(config.key, "");
  assert.doesNotMatch(storage.getItem(key), /secret/);
  saveSettings(storage, { ...config, key: "secret", token: "secret" });
  assert.doesNotMatch(storage.getItem(key), /secret/);
  assert.equal(readerConfig(config, { key: true, requiresToken: true }), null);
  for (const url of [
    "http://provider.example",
    "https://user:password@provider.example",
    "https://provider.example/?key=value",
    "data:invalid"
  ]) {
    assert.throws(() => endpoint(url));
  }
});
test("the gate preserves amounts, sign, scale and dates from a single passage", () => {
  for (const answer of ["$2.3M", "$2.3", "£2.3B", "2.3%", "-18%", "March 2026", "$4,100"]) {
    assert.equal(verdict(answer, "$2.3B and 18% in March 2025. Q3 2026. $4,200.").blocked, true, answer);
  }
  assert.equal(verdict("$4200 on March 12, 2026", "12 March 2026 for $4,200").blocked, false);
});
const note = (text) => makeNote({ text, kind: "note" });
const config = { model: "example", key: "example-key", baseUrl: "/proxy" };
const reply = (content) => async () => Response.json({ choices: [{ message: { content } }] });
test("an unrelated note cannot validate an unsupported model figure", async () => {
  const notes = [note("Revenue was $2.3B."), note("Cash balance was $9.9B.")];
  const result = await answerQuestion(notes, "What was revenue?", config, {
    fetchImpl: reply("Revenue was $9.9B.")
  });
  assert.equal(result.replaced, true);
  assert.equal(result.evidence.length, 1);
  assert.match(result.text, /2\.3B/);
});
test("questions below the threshold stay local even if a model is available", async () => {
  let called = false;
  await answerQuestion([note("Acme makes tools.")], "What is Acme sales team growth?", config, {
    fetchImpl: () => {
      called = true;
    }
  });
  assert.equal(called, false);
});
test("summary only validates against the first 40 lines and flags truncation", async () => {
  const text = "Kim: Opening.\n".repeat(40) + "Unseen $300";
  const result = await summarize([makeNote({ text, kind: "transcript" })], "", config, {
    fetchImpl: reply("Budget $300 [41]")
  });
  assert.equal(result.truncated, true);
  assert.equal(result.replaced, true);
  assert.doesNotMatch(result.text, /300/);
});
