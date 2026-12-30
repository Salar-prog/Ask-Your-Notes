// Vendored subsets keep `node serve.mjs` fully usable without npm or a CDN.
// Run after changing the icon list or upgrading font/icon dependencies.
import { copyFile, readFile, writeFile } from "node:fs/promises";
const icons = `plus search panel-left panel-left-close settings circle-help message-circle history
chevron-down check arrow-up arrow-up-right file-text audio-lines layers globe lock-keyhole
chart-no-axes-combined rocket pen-tool trees x arrow-down-wide-narrow arrow-up-narrow-wide
arrow-down-a-z trash-2 pencil-line calendar-days copy sparkles book-open text-quote
circle-alert rotate-ccw chevron-right menu download upload shield-check corner-down-left
notebook-text message-square-text list-checks loader-circle clock-3 square-pen
cloud-off ellipsis arrow-left refresh-cw external-link`.split(/\s+/);
const symbols = [];
for (const name of icons) {
  const svg = await readFile(`node_modules/lucide-static/icons/${name}.svg`, "utf8");
  const content = svg.match(/<svg[^>]+>([\s\S]+)<\/svg>/)[1].trim();
  symbols.push(`<symbol id="${name}" viewBox="0 0 24 24">${content}</symbol>`);
}
await writeFile(
  "public/assets/icons.svg",
  `<svg xmlns="http://www.w3.org/2000/svg"><!-- Lucide. See lucide.txt -->\n${symbols.join("\n")}\n</svg>\n`
);
for (const [name, variant] of [
  ["inter", "normal"],
  ["newsreader", "normal"],
  ["newsreader", "italic"]
]) {
  const root = `node_modules/@fontsource-variable/${name}`;
  await copyFile(
    `${root}/files/${name}-latin-wght-${variant}.woff2`,
    `public/assets/${name}-${variant}.woff2`
  );
  const license = await readFile(`${root}/LICENSE`, "utf8");
  await writeFile(`public/assets/${name}.txt`, license.replace(/[ \t]+$/gm, ""));
}
await copyFile("node_modules/lucide-static/LICENSE", "public/assets/lucide.txt");
