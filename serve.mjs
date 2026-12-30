import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { createAPI } from "./server/api.mjs";
import { headers } from "./server/headers.mjs";

const types = {
  html: "text/html; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff2: "font/woff2",
  svg: "image/svg+xml",
  txt: "text/plain; charset=utf-8"
};

export function createHandler({ production = false, ...options } = {}) {
  const root = new URL(production ? "./dist/" : "./public/", import.meta.url);
  const api = createAPI(options);
  return async function handler(req, res) {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    const send = (status, data) => {
      res.writeHead(status);
      res.end(data);
    };
    try {
      const path = req.url.split("?")[0];
      if (path.startsWith("/proxy") || path.startsWith("/api/")) {
        const host = req.headers.host;
        if (!host || /[^a-z0-9.:[\]-]/i.test(host)) return send(400, "Invalid host");
        // TLS may terminate on a reverse proxy. Compare Origin to the actual
        // Host header, never a client-supplied forwarded host.
        const protocol =
          req.socket.encrypted || req.headers.origin?.startsWith("https://") ? "https" : "http";
        const request = new Request(`${protocol}://${host}${req.url}`, {
          headers: req.headers,
          method: req.method,
          body: ["GET", "HEAD"].includes(req.method) ? undefined : Readable.toWeb(req),
          duplex: "half"
        });
        const response = await api(request, req.socket.remoteAddress);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        return res.end(await response.text());
      }
      if (!["GET", "HEAD"].includes(req.method)) return send(405, "Method not allowed");
      const file = path === "/" ? "index.html" : path.slice(1);
      const match = /^(?:(?:lib|assets)\/)?[\w-]+\.(html|css|mjs|woff2|svg|txt)$/.exec(file);
      if (!match) return send(404, "Not found");
      const data = await readFile(new URL(file, root));
      res.setHeader("Content-Type", types[match[1]]);
      res.setHeader("Cache-Control", "no-cache");
      return send(200, data);
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (err.code === "ENOENT") return send(404, "Not found");
      return send(500, "Unable to process request");
    }
  };
}

export function createApp(options) {
  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, createHandler(options));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    process.loadEnvFile(new URL(".env", import.meta.url));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  const host = process.env.HOST || "127.0.0.1";
  const local = ["127.0.0.1", "::1"].includes(host);
  const production = process.argv.includes("--production");
  const port = Number(process.env.PORT || 8080);
  if (!local && process.env.UNOROUTER_API_KEY && !process.env.APP_ACCESS_TOKEN) {
    console.warn("Server key disabled on a shared interface. Set APP_ACCESS_TOKEN to enable it.");
  }
  const server = createApp({ local, production });
  server.listen(port, host, () => console.log(`Ask Your Notes running on ${host} port ${port}`));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
}
