import { test } from "node:test";
import assert from "node:assert/strict";
import { createAPI } from "../server/api.mjs";
import { createApp } from "../serve.mjs";
import netlify from "../netlify/functions/api.mjs";

const endpoint = "https://notes.example/proxy/chat/completions";
const payload = { model: "client", messages: [{ role: "user", content: "example" }] };
function request(body = payload, headers = {}) {
  return new Request(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}
const complete = (text = "answer") => Response.json({ choices: [{ message: { content: text } }] });
const options = {
  key: "test-key-12345",
  model: "pinned",
  accessToken: "",
  upstream: "https://provider.example/v1"
};

test("shared hosts require an explicit token before making server-funded requests", async () => {
  let requests = 0;
  const fetchImpl = async (url, init) => {
    requests++;
    assert.equal(String(url), "https://provider.example/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer test-key-12345");
    assert.equal(init.headers["X-Access-Token"], undefined);
    const body = JSON.parse(init.body);
    assert.equal(body.model, "pinned");
    assert.equal(body.tools, undefined);
    assert.equal(body.n, undefined);
    assert.deepEqual(body.messages, payload.messages);
    return complete();
  };
  const config = new Request("https://notes.example/api/config");
  const disabled = createAPI({ ...options, fetchImpl });
  assert.equal((await (await disabled(config)).json()).key, false);
  assert.equal((await disabled(request())).status, 401);
  const handle = createAPI({ ...options, fetchImpl, accessToken: "private-token" });
  assert.deepEqual(await (await handle(config)).json(), {
    key: true,
    requiresToken: true,
    model: "pinned"
  });
  for (const token of ["", "invalid"]) {
    assert.equal((await handle(request(payload, { "X-Access-Token": token }))).status, 401);
  }
  const res = await handle(
    request({ ...payload, n: 50, tools: [] }, { "X-Access-Token": "private-token" })
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(requests, 1);
});

test("cache and cooldown are scoped to credentials and request options", async () => {
  let requests = 0;
  const api = createAPI({
    ...options,
    local: false,
    fetchImpl: async (_url, init) => {
      requests++;
      return init.headers.Authorization === "Bearer busy"
        ? new Response("", { status: 429, headers: { "Retry-After": "8" } })
        : complete();
    }
  });
  const make = (key, options = {}) =>
    api(request({ ...payload, ...options }, { authorization: "Bearer " + key }));
  assert.equal((await make("one")).status, 200);
  assert.equal((await make("one")).headers.get("x-cache"), "hit");
  assert.equal((await make("two")).headers.get("x-cache"), null);
  assert.equal((await make("two", { temperature: 1 })).headers.get("x-cache"), null);
  assert.equal((await make("busy")).headers.get("retry-after"), "8");
  assert.equal((await make("busy")).status, 429);
  assert.equal((await make("three")).status, 200);
  assert.equal(requests, 5);
});

test("API validates origins, media types, sizes, credentials, message shape and rate limits", async () => {
  const api = createAPI({ ...options, local: false, requestsPerMinute: 4, fetchImpl: () => complete() });
  const auth = { authorization: "Bearer client-key" };
  assert.equal(
    (await api(request(payload, { ...auth, origin: "https://unrelated.example" }))).status,
    403
  );
  assert.equal((await api(request(payload, { ...auth, "Content-Type": "text/plain" }))).status, 415);
  assert.equal((await api(request(payload, { authorization: "Basic INVALID" }))).status, 401);
  assert.equal((await api(request("invalid", auth))).status, 400);
  assert.equal((await api(request("x".repeat(65537), auth))).status, 413);
  assert.equal((await api(request({ ...payload, messages: [null] }, auth))).status, 400);
  assert.equal((await api(request(payload, auth))).status, 429);
  assert.equal((await api(request(payload, auth), "other")).status, 200);
  assert.throws(() => createAPI({ upstream: "http://provider.example" }), /HTTPS/);
});

test("provider errors, invalid bodies and oversized responses cannot leak raw data", async () => {
  for (const response of [
    new Response("test-key-12345", { status: 403 }),
    complete("test-key-12345"),
    complete("x".repeat(262145)),
    new Response("invalid json"),
    Response.json({ choices: [] })
  ]) {
    const api = createAPI({ ...options, fetchImpl: () => response });
    const res = await api(request(payload, { authorization: "Bearer client" }));
    assert.ok(!res.ok);
    assert.doesNotMatch(await res.text(), /test-key-12345/);
  }
});

test("static assets have security headers and private paths stay private", async (t) => {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  for (const path of [
    "/.env",
    "/.git/config",
    "/package.json",
    "/serve.mjs",
    "/verify.mjs",
    "/%",
    "/server/api.mjs",
    "/netlify/functions/api.mjs"
  ]) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  const res = await fetch(base);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-security-policy"), /object-src 'none'/);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.match(await res.text(), /Ask Your Notes/);
});

test("Netlify forwards the same Web Request to the guarded API", async () => {
  const res = await netlify(request(payload, { origin: "https://unrelated.example" }), {
    ip: "127.0.0.1"
  });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("cache-control"), "no-store");
});
