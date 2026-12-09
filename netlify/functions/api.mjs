// Netlify Function: runs the same handler as serve.mjs for /api/config and /proxy.
// serve.mjs is written for Node's (req, res); Netlify gives a Web Request and
// wants a Web Response, so this file translates between the two.
import { Readable } from "node:stream";
import { createHandler } from "../../serve.mjs";

// Built once per warm instance, so the cache and cooldown live as long as it does.
const handler = createHandler();

export default async (request) => {
  const url = new URL(request.url);
  const body = ["GET", "HEAD"].includes(request.method)
    ? Buffer.alloc(0)
    : Buffer.from(await request.arrayBuffer());

  const req = Object.assign(Readable.from(body.length ? [body] : []), {
    method: request.method,
    url: url.pathname + url.search,
    headers: Object.fromEntries(request.headers),
  });

  return new Promise((resolve, reject) => {
    const res = {
      writeHead(status, headers = {}) {
        this.status = status;
        this.headers = headers;
      },
      end(payload = "") {
        resolve(new Response(this.status === 204 ? null : payload, {
          status: this.status,
          headers: this.headers,
        }));
      },
    };
    handler(req, res).catch(reject);
  });
};

export const config = {
  path: ["/api/config", "/proxy", "/proxy/*"],
};
