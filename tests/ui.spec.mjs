import { expect, test } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => {
    throw err;
  });
  await page.goto("/");
  await expect(page.locator("#notes .note")).toHaveCount(5);
});
const byId = (page, id) => page.locator("#" + id);
const click = (page, id) => byId(page, id).click();
async function ask(page, q) {
  const input = page.getByRole("textbox", { name: "Question" });
  await input.fill(q);
  await input.press("Enter");
  await expect(byId(page, "ask")).toBeEnabled();
}
async function audit(page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
}
test("example questions have sources, accessible answers and history", async ({ page }) => {
  await audit(page);
  for (const [i, token] of ["$2.3B", "October 15", "onboarding checklist"].entries()) {
    await page.locator(".prompt").nth(i).click();
    await expect(byId(page, "answer")).toContainText(token);
    await expect(page.locator(".source").first()).toContainText(token);
    if (!i) await audit(page);
    await click(page, "reset");
  }
  await page.reload();
  await click(page, "history-tab");
  await expect(page.locator(".history-item")).toHaveCount(3);
  await page.locator(".history-item").last().click();
  await expect(byId(page, "answer")).toContainText("$2.3B");
  await click(page, "history-tab");
  await click(page, "clear-history");
  await click(page, "confirm");
  await expect(page.locator(".history-item")).toHaveCount(0);
});

test("create, scope, search, edit via source, and remove a note", async ({ page }) => {
  await click(page, "new-note");
  await audit(page);
  await byId(page, "note-title").fill("Sailing <club>");
  await byId(page, "note-input").fill("The sailing trip budget is $360.");
  await click(page, "save-note");
  await expect(byId(page, "scope-name")).toHaveText("Sailing <club>");
  await ask(page, "What is the sailing trip budget?");
  await expect(byId(page, "answer")).toContainText("$360");
  await page.locator(".source").click();
  await byId(page, "note-input").fill("The trip now costs $470.");
  await click(page, "save-note");
  await page.reload();
  await page.keyboard.press("Control+k");
  await expect(byId(page, "search")).toBeFocused();
  await byId(page, "search").fill("470");
  await expect(page.locator(".note")).toHaveCount(1);
  await page.locator(".note").click();
  await click(page, "delete-note");
  await click(page, "confirm");
  await expect(byId(page, "notes")).toContainText("No matching notes");
  await click(page, "history-tab");
  await expect(page.locator(".history-item")).toHaveCount(0);
});

test("real settings toggle uses server safely, falls back, and keeps keys ephemeral", async ({
  page
}) => {
  const payloads = [];
  await page.route("**/api/config", (route) => route.fulfill({ json: { key: true, model: "demo" } }));
  await page.route("**/proxy/chat/completions", (route) => {
    payloads.push(route.request());
    return route.fulfill({ json: { choices: [{ message: { content: "Acme reported $9.9B." } }] } });
  });
  await page.reload();
  await expect(byId(page, "reader")).toContainText("Server key");
  await click(page, "reader");
  await expect(byId(page, "key")).toBeHidden();
  await audit(page);
  await page.keyboard.press("Escape");
  await ask(page, "What did Acme report?");
  expect(payloads[0].headers().authorization).toBeUndefined();
  await expect(byId(page, "answer-warning")).toContainText("Unsupported figure");
  await expect(byId(page, "answer")).toContainText("$2.3B");
  await click(page, "settings-button");
  await byId(page, "mode").selectOption("client");
  await expect(byId(page, "key")).toBeVisible();
  await expect(byId(page, "server-option")).toBeEnabled();
  await byId(page, "key").fill("transient-credential");
  await click(page, "save-settings");
  await ask(page, "What did Acme report?");
  expect(payloads[1].headers().authorization).toBe("Bearer transient-credential");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("transient-credential");
  await page.reload();
  await expect(byId(page, "reader")).toContainText("Local reader");
});

test("empty library persists and a discarded draft is never stored", async ({ page }) => {
  await click(page, "settings-button");
  await click(page, "clear-notes");
  await click(page, "confirm");
  await page.reload();
  await expect(byId(page, "notes")).toContainText("No notes yet");
  await click(page, "new-note");
  await byId(page, "note-input").fill("private draft");
  await page.keyboard.press("Escape");
  await click(page, "confirm");
  await expect(byId(page, "editor")).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("private draft");
});
test("mobile sidebar, transcript citations and focused summary", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(byId(page, "sidebar")).toBeHidden();
  await click(page, "expand");
  await click(page, "add-transcript");
  await byId(page, "note-title").fill("Field notes");
  await byId(page, "note-input").fill("Kim: We meet at noon.\nLee: The map is ready.");
  await click(page, "summary-note");
  await expect(page.locator(".source")).toHaveCount(2);
  await expect(byId(page, "answer")).toContainText("Lee: The map is ready. [2]");
  await byId(page, "question").fill("map");
  await click(page, "summarize");
  await expect(page.locator(".source")).toHaveCount(1);
  await expect(page.locator(".source")).toContainText("[2] Lee");
  await click(page, "reset");
  for (const width of [320, 360, 390, 768, 841, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await byId(page, "scroll").evaluate((area) => area.scrollWidth <= area.clientWidth)).toBe(
      true
    );
    await expect(byId(page, "ask")).toBeInViewport();
  }
});

test("a local backup restores deleted notes and skips existing records", async ({ page }) => {
  await click(page, "reader");
  const download = page.waitForEvent("download");
  await click(page, "export");
  const path = await (await download).path();
  await click(page, "clear-notes");
  await click(page, "confirm");
  await click(page, "reader");
  await page.locator("#backup").setInputFiles(path);
  await expect(byId(page, "confirm-title")).toHaveText("Import 5 notes?");
  await click(page, "confirm");
  await expect(page.locator(".note")).toHaveCount(5);
  await click(page, "reader");
  await page.locator("#backup").setInputFiles(path);
  await expect(byId(page, "import-status")).toHaveText("No new notes to import.");
});
