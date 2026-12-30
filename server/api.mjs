// Shared by the Node server and the Netlify function. All request-specific
// data stays inside the handler. Only bounded, credential-scoped caches persist.
import { createHash, timingSafeEqual } from "node:crypto";

const MAX_REQUEST = 64 * 1024;
const MAX_RESPONSE = 256 * 1024;
const MAX_TOKENS = 400;
const DEFAULT_MODEL = "gpt-oss-120b:free";
const hash = (value) => createHash("sha256").update(value).digest();

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers }
  });
}
const error = (status, message, code, headers) => json({ error: { message, code } }, status, headers);
const rateError = (seconds, code) =>
  error(429, `Try again in ${seconds}s.`, code, { "Retry-After": String(seconds) });

async function readJSON(message, max) {
  if (Number(message.headers.get("content-length")) > max) throw new RangeError();
  const chunks = [];
  let length = 0;
  for await (const chunk of message.body) {
    length += chunk.length;
    if (length > max) throw new RangeError();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function store(map, key, value, limit) {
  if (map.size >= limit) map.delete(map.keys().next().value);
  map.set(key, value);
}

function normalize(body, pinnedModel) {
  const messages = body?.messages;
  const model = pinnedModel || body?.model;
  if (typeof model !== "string" || !model.trim() || model.length > 200) return null;
  if (!Array.isArray(messages) || !messages.length || messages.length > 10) return null;
  if (
    messages.some(
      (m) =>
        !["system", "user", "assistant"].includes(m?.role) ||
        typeof m.content !== "string" ||
        !m.content.trim()
    )
  )
    return null;
  return {
    model,
    messages: messages.map(({ role, content }) => ({ role, content })),
    temperature: Number.isFinite(body.temperature) ? Math.min(2, Math.max(0, body.temperature)) : 0.2,
    max_tokens: Number.isInteger(body.max_tokens)
      ? Math.min(MAX_TOKENS, Math.max(1, body.max_tokens))
      : 220
  };
}

export function createAPI({
  upstream = process.env.UNOROUTER_BASE_URL || process.env.UPSTREAM || "https://api.unorouter.com/v1",
  key = process.env.UNOROUTER_API_KEY || "",
  model = process.env.UNOROUTER_MODEL || DEFAULT_MODEL,
  accessToken = process.env.APP_ACCESS_TOKEN || "",
  // Only set by a server bound to the loopback interface.
  local = false,
  fetchImpl = fetch,
  requestsPerMinute = 30
} = {}) {
  const endpoint = new URL(upstream.replace(/\/+$/, "") + "/chat/completions");
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !(
      endpoint.protocol === "https:" ||
      (endpoint.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname))
    )
  ) {
    throw new Error("UNOROUTER_BASE_URL must be an HTTPS base URL or a local HTTP endpoint.");
  }
  const available = Boolean(key && (local || accessToken));
  const pinned = model || DEFAULT_MODEL;
  const cache = new Map();
  const cooldown = new Map();
  const limits = new Map();
  let pending = 0;

  async function handle(request, client = "shared") {
    const url = new URL(request.url);
    if (url.pathname === "/api/config" && request.method === "GET") {
      return json({ key: available, model: pinned, requiresToken: Boolean(available && accessToken) });
    }
    if (!["/proxy", "/proxy/chat/completions"].includes(url.pathname)) return error(404, "Not found");
    if (request.method !== "POST") return error(405, "POST required", undefined, { Allow: "POST" });
    const site = request.headers.get("sec-fetch-site");
    const origin = request.headers.get("origin");
    if ((site && site !== "same-origin") || (origin && origin !== url.origin))
      return error(403, "Cross-origin requests are disabled.");
    if (local && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      return error(403, "Invalid host.");
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return error(415, "JSON required.");
    }
    const now = Date.now();
    let bucket = limits.get(client);
    if (!bucket || bucket.reset <= now) {
      bucket = { count: 0, reset: now + 60_000 };
      store(limits, client, bucket, 2048);
    }
    if (++bucket.count > requestsPerMinute)
      return rateError(Math.ceil((bucket.reset - now) / 1000), "rate_limit");

    const ownKey = request.headers.get("authorization");
    if (ownKey !== null) {
      if (!/^Bearer [^\s]{1,1024}$/i.test(ownKey)) return error(401, "Invalid API key format.");
    } else if (
      !available ||
      (accessToken &&
        !timingSafeEqual(hash(accessToken), hash(request.headers.get("x-access-token") || "")))
    ) {
      return error(401, "Server access unavailable. Check the access token or use your own key.");
    }
    const auth = ownKey || "Bearer " + key;
    let body;
    try {
      body = normalize(await readJSON(request, MAX_REQUEST), ownKey ? null : pinned);
    } catch (err) {
      return err instanceof RangeError
        ? error(413, "Request exceeds 64 KiB.")
        : error(400, "Invalid JSON.");
    }
    if (!body) return error(400, "A model and text messages are required.");
    const scope = hash(JSON.stringify([auth, body.model])).toString("hex");
    const data = JSON.stringify(body);
    const cacheKey = hash(scope + data).toString("hex");
    const hit = cache.get(cacheKey);
    if (hit && hit.expiry > now) return json(hit.data, 200, { "X-Cache": "hit" });
    const until = cooldown.get(scope);
    if (until > now) return rateError(Math.ceil((until - now) / 1000), "local_cooldown");
    if (pending >= 8) return rateError(5, "busy");

    pending++;
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(25_000),
        headers: { "Content-Type": "application/json", Authorization: auth },
        body: data
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429) {
          const retry = Math.max(
            1,
            Math.min(3600, Math.ceil(Number(response.headers.get("retry-after")) || 60))
          );
          store(cooldown, scope, Date.now() + retry * 1000, 128);
          return rateError(retry, "upstream_cooldown");
        }
        // Providers can echo prompts and authorization data in errors.
        return error(
          response.status >= 400 ? response.status : 502,
          "Provider rejected the request. Check the model and API key."
        );
      }
      const payload = await readJSON(response, MAX_RESPONSE);
      const choice = payload?.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        return error(
          502,
          choice?.finish_reason === "length"
            ? "Empty response (finish_reason: length)."
            : "Empty provider response."
        );
      }
      if (key && content.includes(key)) return error(502, "Invalid provider response.");
      const result = { model: body.model, choices: [{ message: { role: "assistant", content } }] };
      store(cache, cacheKey, { data: result, expiry: Date.now() + 600_000 }, 20);
      return json(result);
    } catch (err) {
      return err.name === "TimeoutError"
        ? error(504, "Provider timed out.")
        : error(502, "Provider unavailable or returned invalid data.");
    } finally {
      pending--;
    }
  }
  return handle;
}
