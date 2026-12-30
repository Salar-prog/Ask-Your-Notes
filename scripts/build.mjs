import { build } from "esbuild";
import { mkdir, cp, writeFile } from "node:fs/promises";
import { headers } from "../server/headers.mjs";

await mkdir("dist", { recursive: true });
await Promise.all([
  cp("public/index.html", "dist/index.html"),
  cp("public/assets", "dist/assets", { recursive: true }),
  writeFile(
    "dist/_headers",
    "/*\n" +
      Object.entries(headers)
        .map(([name, value]) => "  " + name + ": " + value)
        .join("\n") +
      "\n"
  ),
  build({
    entryPoints: ["public/app.mjs", "public/style.css"],
    outdir: "dist",
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
    external: ["./assets/*"],
    outExtension: { ".js": ".mjs" },
    logLevel: "info"
  })
]);
