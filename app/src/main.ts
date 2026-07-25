/**
 * Application entry point.
 *
 * Scope note: this build exists for what a single HTML file cannot do — real WASM
 * aligners, EMBL-EBI's server-side aligners, Henikoff-weighted JSD, and Mol*'s
 * superposition maths (unreachable from the CDN/UMD build). The full viewer, figure
 * studio and annotation UI are specified in SOUL.md and sequenced in PROMPTS.md;
 * msa-lite.html is the reference implementation to port from.
 */

import { CoordMap, rectangularise } from "./coords/coordmap";
import { computeConservation, informationContent } from "./analysis/conservation";
import { alignmentToSVG, svgToPngBlob, type ColorMode } from "./render/svg";
import { WASM_ENGINES, alignWithWasm, recommendAligner, inputStats, type WasmTool } from "./engines/wasm";
import {
  EBI_TOOLS,
  runEbiAlignment,
  getContactEmail,
  setContactEmail,
  isValidEmail,
  type EbiTool,
} from "./engines/ebi";
import { EXAMPLE_GLOBINS } from "./examples";

interface Row {
  id: string;
  desc: string;
  seq: string;
}

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

interface Figure {
  svg: string;
  width: number;
  height: number;
}
const state: {
  rows: Row[];
  map: CoordMap | null;
  isProtein: boolean;
  colorMode: ColorMode;
  wrap: boolean;
  figure: Figure | null;
} = {
  rows: [],
  map: null,
  isProtein: true,
  colorMode: "scheme",
  wrap: false,
  figure: null,
};

function setStatus(msg: string, kind: "" | "ok" | "err" = "") {
  const el = $("#status");
  el.textContent = msg;
  el.className = kind;
}

/* ── FASTA ────────────────────────────────────────────────────────────────── */
function parseFasta(text: string): Row[] {
  const out: Row[] = [];
  let cur: Row | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (line.startsWith(">")) {
      if (cur) out.push(cur);
      const h = line.slice(1).trim();
      const sp = h.search(/\s/);
      cur = { id: sp < 0 ? h : h.slice(0, sp), desc: sp < 0 ? "" : h.slice(sp + 1), seq: "" };
    } else if (cur) cur.seq += line.trim();
  }
  if (cur) out.push(cur);
  return out.filter((r) => r.seq.length > 0);
}
const toFasta = (rows: Row[]) =>
  rows.map((r) => `>${r.id}${r.desc ? " " + r.desc : ""}\n${(r.seq.match(/.{1,60}/g) ?? []).join("\n")}`).join("\n") + "\n";

function detectProtein(rows: Row[]): boolean {
  let nt = 0,
    tot = 0;
  for (const r of rows)
    for (const c of r.seq.toUpperCase()) {
      if ("-.~ ".includes(c)) continue;
      tot++;
      if ("ACGTUN".includes(c)) nt++;
    }
  return tot === 0 || nt / tot < 0.85;
}

/* ── engine catalogue ─────────────────────────────────────────────────────── */
type EngineId = "builtin" | `wasm:${WasmTool}` | `ebi:${EbiTool}`;

function populateEngines() {
  const sel = $<HTMLSelectElement>("#engine");
  const opt = (v: string, l: string) => `<option value="${v}">${l}</option>`;
  sel.innerHTML =
    opt("builtin", "Built-in progressive (instant, offline)") +
    WASM_ENGINES.map((e) => opt(`wasm:${e.id}`, `${e.label} — in-browser WASM`)).join("") +
    EBI_TOOLS.map((t) => opt(`ebi:${t.id}`, `${t.label} — at EMBL-EBI`)).join("");
  sel.addEventListener("change", onEngineChange);
  onEngineChange();
}
function onEngineChange() {
  const v = $<HTMLSelectElement>("#engine").value as EngineId;
  const needsEmail = v.startsWith("ebi:");
  $("#cEbi").hidden = !needsEmail;
  $("#mode").textContent = needsEmail
    ? "This engine sends your sequences to EMBL-EBI."
    : "Runs entirely in your browser — nothing is uploaded.";
}

/* ── the built-in aligner (shared logic with msa-lite.html) ───────────────── */
async function alignBuiltin(rows: Row[]): Promise<string[]> {
  const biomsa = (await import("biomsa")).default as any;
  const bare = rows.map((r) => r.seq.replace(/[-.~\s]/g, "").toUpperCase());
  return biomsa.align(bare, { type: state.isProtein ? "amino" : "nucleic" });
}

/* ── run ──────────────────────────────────────────────────────────────────── */
async function runAlignment() {
  if (state.rows.length < 2) {
    setStatus("Load at least two sequences first.", "err");
    return;
  }
  const engine = $<HTMLSelectElement>("#engine").value as EngineId;
  const btn = $<HTMLButtonElement>("#bAlign");
  btn.disabled = true;
  const t0 = performance.now();

  try {
    let aligned: string[];

    if (engine === "builtin") {
      setStatus("Aligning in this tab…");
      aligned = await alignBuiltin(state.rows);
    } else if (engine.startsWith("wasm:")) {
      const tool = engine.slice(5) as WasmTool;
      const out = await alignWithWasm(tool, toFasta(state.rows), { onProgress: (m) => setStatus(m) });
      aligned = reorderLike(parseFasta(out), state.rows);
    } else {
      const tool = engine.slice(4) as EbiTool;
      const email = $<HTMLInputElement>("#email").value.trim();
      if (!isValidEmail(email)) {
        setStatus("EMBL-EBI needs a valid contact email before it will accept a job.", "err");
        $("#email").focus();
        btn.disabled = false;
        return;
      }
      setContactEmail(email);
      const res = await runEbiAlignment(tool, toFasta(state.rows), {
        email,
        stype: state.isProtein ? "protein" : "dna",
        onProgress: (st, secs) => setStatus(`EMBL-EBI job ${st.toLowerCase()} — ${secs}s elapsed…`),
      });
      aligned = reorderLike(parseFasta(res.alignment), state.rows);
    }

    const rect = rectangularise(aligned);
    state.rows.forEach((r, i) => (r.seq = rect[i]));
    state.map = new CoordMap(rect);
    state.map.validate();

    renderAlignment();
    setStatus(
      `Aligned ${state.rows.length} sequences → ${state.map.length} columns in ` +
        `${Math.round(performance.now() - t0)} ms.`,
      "ok"
    );
  } catch (err) {
    setStatus((err as Error).message, "err");
  } finally {
    btn.disabled = false;
  }
}

/** Aligners may reorder output; restore the user's input order by id. */
function reorderLike(got: Row[], want: Row[]): string[] {
  const byId = new Map(got.map((r) => [r.id, r.seq]));
  return want.map((r) => byId.get(r.id) ?? got.shift()?.seq ?? r.seq);
}

/* ── render ───────────────────────────────────────────────────────────────── */
function currentConservation() {
  return computeConservation(
    state.rows.map((r) => r.seq),
    { alphabetSize: state.isProtein ? 20 : 4 }
  );
}

/** Build the colour figure. The rendered SVG IS the export — no separate render path. */
function renderAlignment() {
  const map = state.map!;
  const cons = currentConservation();

  const meanOcc = Array.from(map.occupancy).reduce((a, b) => a + b, 0) / (map.length || 1);
  $("#cStats").hidden = false;
  $("#stats").innerHTML =
    stat("Sequences", String(map.rowCount)) +
    stat("Columns", String(map.length)) +
    stat("Type", state.isProtein ? "Protein" : "Nucleotide") +
    stat("Mean occupancy", (meanOcc * 100).toFixed(1) + "%") +
    stat("Mean JSD conservation", mean(cons.jsd).toFixed(3)) +
    `<p class="note" style="margin-top:8px">${cons.label}</p>`;

  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const fig = alignmentToSVG(state.rows, {
    isProtein: state.isProtein,
    colorMode: state.colorMode,
    conservation: cons.jsd,
    wrap: state.wrap ? 80 : 0,
    showTrack: true,
    caption: `${map.rowCount} sequences × ${map.length} columns · ${cons.label}`,
    theme: dark ? "dark" : "light",
  });
  state.figure = fig;
  $("#view").innerHTML = fig.svg; // the on-screen figure and the download are one and the same
}

const stat = (k: string, v: string) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`;
const mean = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
};

/* ── loading ──────────────────────────────────────────────────────────────── */
function load(text: string) {
  const rows = parseFasta(text);
  if (!rows.length) {
    setStatus("No FASTA records found in that input.", "err");
    return;
  }
  state.rows = rows;
  state.isProtein = detectProtein(rows);
  state.map = null;

  const stats = inputStats(rows.map((r) => r.seq), state.isProtein);
  const advice = recommendAligner(stats);
  $("#cAdvice").hidden = false;
  $("#advice").innerHTML = `<div class="advice"><b>${advice.label}</b><br>${advice.because}</div>`;

  const map: Record<string, string> = {
    builtin: "builtin",
    kalign: "wasm:kalign",
    muscle: "wasm:muscle",
    "ebi-clustalo": "ebi:clustalo",
    "ebi-mafft": "ebi:mafft",
    "ebi-tcoffee": "ebi:tcoffee",
  };
  $<HTMLSelectElement>("#engine").value = map[advice.engine] ?? "builtin";
  onEngineChange();

  setStatus(
    `Loaded ${rows.length} ${state.isProtein ? "protein" : "nucleotide"} sequences ` +
      `(mean length ${Math.round(stats.meanLength)}).`,
    "ok"
  );
}

/* ── export ───────────────────────────────────────────────────────────────── */
function download(name: string, data: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Always export a light-theme figure — a white background is what a paper wants. */
function exportFigure(): Figure {
  const cons = currentConservation();
  return alignmentToSVG(state.rows, {
    isProtein: state.isProtein,
    colorMode: state.colorMode,
    conservation: cons.jsd,
    wrap: state.wrap ? 80 : 0,
    showTrack: true,
    caption: `${state.map!.rowCount} sequences × ${state.map!.length} columns · ${cons.label}`,
    theme: "light",
  });
}

function downloadSvg() {
  if (!state.map) return setStatus("Align something first.", "err");
  const fig = exportFigure();
  download("alignment.svg", fig.svg, "image/svg+xml;charset=utf-8");
  setStatus("Downloaded SVG — text stays editable in Illustrator / Inkscape.", "ok");
}

async function downloadPng() {
  if (!state.map) return setStatus("Align something first.", "err");
  const dpi = Number($<HTMLSelectElement>("#pngDpi").value);
  setStatus("Rendering PNG…");
  try {
    const fig = exportFigure();
    const blob = await svgToPngBlob(fig.svg, fig.width, fig.height, dpi);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `alignment_${dpi}dpi.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setStatus(`Downloaded PNG at ${dpi} dpi.`, "ok");
  } catch (err) {
    setStatus((err as Error).message, "err");
  }
}

function exportColumnCsv() {
  if (!state.map) return setStatus("Align something first.", "err");
  const cons = computeConservation(state.rows.map((r) => r.seq), {
    alphabetSize: state.isProtein ? 20 : 4,
  });
  let csv = `# ${cons.label}\ncolumn,occupancy,entropy_bits,entropy_conservation,jsd,information_content_bits\n`;
  for (let c = 0; c < state.map.length; c++)
    csv +=
      [
        c + 1,
        cons.occupancy[c].toFixed(4),
        cons.entropy[c].toFixed(4),
        cons.entropyConservation[c].toFixed(4),
        cons.jsd[c].toFixed(4),
        informationContent(cons.composition[c], state.isProtein ? 20 : 4).toFixed(4),
      ].join(",") + "\n";
  download("columns.csv", csv, "text/csv");
}

/* ── wiring ───────────────────────────────────────────────────────────────── */
populateEngines();
$("#email").addEventListener("input", (e) => setContactEmail((e.target as HTMLInputElement).value));
($("#email") as HTMLInputElement).value = getContactEmail();

$("#bExample").addEventListener("click", () => {
  $<HTMLTextAreaElement>("#seqs").value = EXAMPLE_GLOBINS;
  load(EXAMPLE_GLOBINS);
});
const loadPasted = () => {
  const text = $<HTMLTextAreaElement>("#seqs").value.trim();
  if (text) load(text);
  else setStatus("Paste some FASTA into the box first.", "err");
};
$("#bLoadPaste").addEventListener("click", loadPasted);
// also accept a paste that ends with the user tabbing out of the box
$("#seqs").addEventListener("change", loadPasted);
$("#file").addEventListener("change", async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) {
    $<HTMLTextAreaElement>("#seqs").value = "";
    load(await f.text());
  }
  (e.target as HTMLInputElement).value = ""; // let the same file be re-picked
});

// drag a FASTA file anywhere onto the window
["dragover", "drop"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
document.addEventListener("drop", async (e) => {
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) load(await f.text());
});

$("#colorMode").addEventListener("change", (e) => {
  state.colorMode = (e.target as HTMLSelectElement).value as ColorMode;
  if (state.map) renderAlignment();
});
$("#wrapChk").addEventListener("change", (e) => {
  state.wrap = (e.target as HTMLInputElement).checked;
  if (state.map) renderAlignment();
});

$("#bAlign").addEventListener("click", runAlignment);
$("#xPng").addEventListener("click", downloadPng);
$("#xSvg").addEventListener("click", downloadSvg);
$("#xFasta").addEventListener("click", () =>
  state.map ? download("alignment.fasta", toFasta(state.rows)) : setStatus("Align something first.", "err")
);
$("#xCsv").addEventListener("click", exportColumnCsv);

setStatus("Ready. Load the example to try the engines.");
