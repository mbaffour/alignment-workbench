/**
 * Vendor the biowasm assets into public/vendor/biowasm/ (SOUL.md §8, Tier 2).
 *
 * Why vendor at all: relying on biowasm.com means the app fetches multi-megabyte
 * WebAssembly from a third party at runtime, so it is neither offline-capable nor
 * self-contained, and a CDN outage takes the aligners down. Self-hosting fixes both.
 *
 * Run once after `npm install`:   npm run vendor:biowasm
 *
 * Note: biowasm ships NON-THREADED builds, because GitHub Pages cannot set the
 * COOP/COEP headers that SharedArrayBuffer requires. The aligners are therefore
 * single-threaded and slower than native — fine for tens to low hundreds of
 * gene-length sequences, and the reason large jobs are routed to EMBL-EBI instead.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "public", "vendor", "biowasm");
const CDN = "https://biowasm.com/cdn/v3";

// tool/version → the files each tool needs (Aioli and its worker are in the npm package). Keep these pinned; do not track "latest".
const ASSETS = [
  "kalign/3.3.1/kalign.js",
  "kalign/3.3.1/kalign.wasm",
  "muscle/3.8.1551/muscle.js",
  "muscle/3.8.1551/muscle.wasm",
];

async function grab(rel) {
  const url = `${CDN}/${rel}`;
  const dest = join(OUT, rel);
  if (existsSync(dest)) {
    console.log(`  skip   ${rel} (already vendored)`);
    return true;
  }
  process.stdout.write(`  fetch  ${rel} … `);
  try {
    const res = await fetch(url);
    const html = /text\/html/i.test(res.headers.get("content-type") ?? "");
    if (!res.ok || html) {
      console.log(`FAILED (HTTP ${res.status}${html ? ", a web page, not the file" : ""})`);
      return false;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, buf);
    console.log(`${(buf.length / 1024).toFixed(0)} KB`);
    return true;
  } catch (err) {
    console.log(`FAILED (${err.message})`);
    return false;
  }
}

console.log(`Vendoring biowasm assets into ${OUT}`);
let ok = 0;
for (const a of ASSETS) if (await grab(a)) ok++;

console.log(`\n${ok}/${ASSETS.length} assets available.`);
if (ok < ASSETS.length) {
  console.log(
    "\nSome assets could not be fetched (offline?). The app still runs: it falls back to\n" +
      "the public CDN, and the built-in pure-JS aligner always works with no assets at all."
  );
  // Fail, so a deploy says so. The workflow step is allowed to fail; the site then still works.
  process.exit(1);
}
console.log("Done. The WASM aligners now work offline.");
