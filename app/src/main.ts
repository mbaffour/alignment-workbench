/**
 * Application entry point — the UI that drives the tested modules.
 *
 * Everything scientific lives in a tested module (coords, analysis, properties, engines,
 * structure); this file is orchestration and DOM only. If logic here starts getting
 * clever, it belongs in a module with tests instead.
 */

import { CoordMap, rectangularise } from "./coords/coordmap";
import {
  parseFasta, parseAny, parseAnyChecked, toFasta, toClustal, toPhylipChecked, detectAlphabet, repeatedIds, type Row,
} from "./io/fasta";
import { looksLikeProject, parseProject } from "./io/project";
import { identityMatrix, meanIdentity, PID_DEFINITION } from "./analysis/identity";
import {
  computeConservation, consensusOf, informationContent, meanScored,
  type Consensus, type ConservationResult,
} from "./analysis/conservation";
import {
  alignmentToSVG, columnAt, svgToPngBlob, PROTEIN_SCHEMES, NUCLEOTIDE_SCHEMES, SCHEME_LABELS,
  diverging, viridis, type SvgOptions, type SvgResult, type Track,
} from "./render/svg";
import { DEFER_ABOVE, drawRowsInView, endDeferredRows } from "./render/screen";
import { figureKey, keyToSVG, legendText } from "./render/key";
import { WASM_ENGINES, alignWithWasm, recommendAligner, inputStats, type WasmTool } from "./engines/wasm";
import { reattachAligned, degap } from "./engines/reattach";
import { alignWithBiomsa, biomsaProvenance, BIOMSA_LABEL, BIOMSA_CITATION } from "./engines/builtin";
import { EBI_TOOLS, runEbiAlignment, getContactEmail, setContactEmail, isValidEmail, type EbiTool } from "./engines/ebi";
import {
  PKA_SETS, PROPERTY_SCALES, netCharge, isoelectricPoint, gravy, translate, GENETIC_CODES,
} from "./properties/scales";
import { defaultWindowFor, overlayFor, type Overlay } from "./properties/overlay";
import { StructurePanel, THREE_DMOL_CITATION } from "./structure/panel";
import { ESMFOLD_OPERATOR, type EsmFoldConsentRequest } from "./structure/fold";
import { EXAMPLES } from "./examples";

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmt = (v: number | null | undefined, d = 2) => (v == null || Number.isNaN(v) ? "–" : v.toFixed(d));

const S = {
  /** the sequences as loaded or aligned; never padded */
  rows: [] as Row[],
  /** the same rows padded to one length, for drawing */
  shown: [] as Row[],
  map: null as CoordMap | null,
  /** column statistics: null until the rows are aligned, because the columns mean nothing before */
  cons: null as ConservationResult | null,
  consensus: null as Consensus | null,
  pim: null as number[][] | null,
  isProtein: true,
  ntType: "dna" as "dna" | "rna",
  aligned: false,
  /** aligned only by assumption: the rows came in with equal lengths and no gaps */
  assumed: false,
  /** Which engine produced the current alignment — stamped into every export header. */
  engineUsed: null as string | null,
  engineDetail: null as string | null,
  name: "alignment",
  view: {
    scheme: "clustal",
    overlay: "none",
    pH: 7.4,
    pkaSet: "EMBOSS",
    window: 9,
    gcWindow: 25,
    codeId: 1,
    frame: 0,
    cellW: 14,
    cellH: 16,
    wrap: 0,
    showConsensus: true,
    showConservation: true,
    showOccupancy: false,
    showLogo: false,
    showKey: false,
  },
};
const DEFAULT_VIEW = { ...S.view };

let panel: StructurePanel | null = null;
let structRowA = 0, structRowB = 1;
let lastFigure: SvgResult | null = null;

const setStatus = (m: string, k: "" | "ok" | "err" = "") => { const e = $("#status"); e.textContent = m; e.className = k; };
/** Warnings about the data stay until dismissed; the status line moves on. */
function setWarning(m: string) {
  $("#warn p").textContent = m;
  $("#warn").hidden = !m;
}

/* ── dialogs: native, so Escape closes them and focus stays inside ─────────── */
const openDialog = (id: string) => {
  const d = $<HTMLDialogElement>(id);
  if (d.open) return;
  if (d.showModal) d.showModal(); else d.setAttribute("open", "");
};
const closeDialog = (id: string) => {
  const d = $<HTMLDialogElement>(id);
  if (!d.open) return;
  if (d.close) d.close(); else { d.removeAttribute("open"); d.dispatchEvent(new Event("close")); }
};

/* ── analysis ─────────────────────────────────────────────────────────────── */
function recompute() {
  overlayCache = null;
  if (!S.rows.length) { S.map = null; S.cons = null; S.consensus = null; S.pim = null; S.shown = []; return; }
  const rect = rectangularise(S.rows.map((r) => r.seq));
  S.shown = S.rows.map((r, i) => ({ ...r, seq: rect[i] }));
  S.map = new CoordMap(rect);
  S.cons = S.aligned ? computeConservation(rect, { alphabetSize: S.isProtein ? 20 : 4 }) : null;
  S.consensus = S.cons ? consensusOf(S.cons.composition, S.isProtein) : null;
  S.pim = S.aligned && S.rows.length <= 400 ? identityMatrix(rect) : null;
}

/** Per-column conservation; NaN (drawn blank) where there is none. */
const conservationValues = () => S.cons?.jsd ?? new Float32Array(S.map?.length ?? 0).fill(NaN);

let overlayCache: { key: string; value: Overlay | null } | null = null;
function currentOverlay(): Overlay | null {
  const v = S.view;
  const key = [v.overlay, v.pH, v.pkaSet, v.window, v.gcWindow].join("|");
  if (overlayCache?.key !== key) overlayCache = { key, value: S.map ? overlayFor(S.map, v) : null };
  return overlayCache.value;
}

function buildTracks(): Track[] {
  const t: Track[] = [];
  if (!S.cons) return t;
  if (S.view.showConservation)
    t.push({ values: S.cons.jsd, label: "conservation", height: 26, note: `${S.cons.label}. Blank: not scored` });
  if (S.view.showOccupancy)
    t.push({ values: S.cons.occupancy, label: "occupancy", height: 22, color: "#8a94a0", range: ["0%", "100% of sequences"] });
  if (S.view.showLogo) {
    const symbols = S.isProtein ? 20 : 4, maxBits = Math.log2(symbols);
    const top = `${+maxBits.toFixed(2)} bits`;
    t.push({
      values: Float32Array.from(S.cons.scored, (c) => informationContent(c, symbols) / maxBits),
      label: `information (0–${top})`, height: 26, range: ["0", top],
      note: "Schneider & Stephens, with the small-sample correction",
    });
  }
  return t;
}

function figureOptions(theme: "light" | "dark"): SvgOptions {
  const size = `${S.map!.rowCount} sequences × ${S.map!.length} columns`;
  return {
    isProtein: S.isProtein,
    scheme: S.view.scheme,
    conservation: conservationValues(),
    consensus: S.consensus?.letters,
    consensusFraction: S.consensus?.fraction,
    consensusSupport: S.consensus?.support,
    overlay: currentOverlay(),
    cellW: S.view.cellW,
    cellH: S.view.cellH,
    wrap: S.view.wrap,
    tracks: buildTracks(),
    showConsensus: S.view.showConsensus && S.aligned,
    showKey: S.view.showKey,
    caption: [
      S.cons ? size : `${S.map!.rowCount} sequences, NOT ALIGNED: columns do not correspond`,
      currentOverlay()?.label,
      S.cons?.label,
    ].filter(Boolean).join(" · "),
    theme,
  };
}

const isDark = () =>
  (document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";

function render() {
  if (pendingRender) { cancelAnimationFrame(pendingRender); pendingRender = 0; }
  endDeferredRows();
  if (!S.map) { $("#view").innerHTML = welcomeHtml(); return; }
  const deferRows = S.map.rowCount * S.map.length > DEFER_ABOVE;
  const fig = alignmentToSVG(S.shown, { ...figureOptions(isDark() ? "dark" : "light"), deferRows });
  lastFigure = fig;
  $("#view").innerHTML = fig.svg.slice(fig.svg.indexOf("<svg"));
  if (deferRows) drawRowsInView($("#view"), fig.rows);
  attachColumnClicks();
  refreshLegendText();
}
/** For sliders: at most one redraw per frame, however fast the events come. */
let pendingRender = 0;
const scheduleRender = () => { pendingRender ||= requestAnimationFrame(() => { pendingRender = 0; render(); }); };

/** The key of the figure as it is exported (light theme), from the settings in force now. */
const currentKey = () => figureKey(S.shown, figureOptions("light"));
/** Follows the figure, but leaves the user's edits alone until the key itself changes. */
let generatedLegend = "";
function refreshLegendText(force = false) {
  const box = document.querySelector<HTMLTextAreaElement>("#legendText");
  if (!box) return;
  const text = legendText(currentKey());
  if (force || text !== generatedLegend) { box.value = text; generatedLegend = text; }
}

const welcomeHtml = () => `<div class="note" style="max-width:640px;line-height:1.6">
  <h2 style="font-size:15px;color:var(--fg);margin:0 0 6px">Align, analyse and compare sequences — in your browser.</h2>
  Paste sequences or press <b>Example</b>, then <b>Align</b>. Everything runs on this machine
  unless you choose a remote service and confirm it, so unpublished data stays with you.<br><br>
  Then: colour by <b>charge with a live pH slider</b> or any hydrophobicity scale, add conservation
  and information tracks, fetch an <b>AlphaFold</b> model for any sequence, <b>superpose two structures</b>
  using the columns your alignment shares, and export a real vector figure with its legend key.
</div>`;

/** Click a column in the figure → highlight that residue on the 3D models. */
function attachColumnClicks() {
  const svg = $("#view").querySelector("svg");
  if (!svg || !S.map) return;
  svg.addEventListener("click", (ev) => {
    if (!panel?.primary || !lastFigure || !S.map) return;
    const r = (svg as SVGSVGElement).getBoundingClientRect();
    const scale = lastFigure.width / r.width;
    const col = columnAt(lastFigure.layout, (ev.clientX - r.left) * scale, (ev.clientY - r.top) * scale);
    if (col >= 0) panel.highlight(col, conservationValues(), S.map);
  });
}

/* ── engines ──────────────────────────────────────────────────────────────── */
type EngineId = "builtin" | `wasm:${WasmTool}` | `ebi:${EbiTool}`;

/** The alignment in progress. Replaced data ends it: its result belongs to the old rows. */
let job: { abort: AbortController; remote: boolean; jobId: string } | null = null;
function endJob(): boolean {
  if (!job) return false;
  job.abort.abort();
  job = null;
  jobControls(false);
  return true;
}
function jobControls(running: boolean) {
  $<HTMLButtonElement>("#bAlign").disabled = running;
  $("#bCancel").hidden = !running;
}

function populateEngines() {
  const sel = $<HTMLSelectElement>("#engine");
  const o = (v: string, l: string) => `<option value="${v}">${l}</option>`;
  sel.innerHTML =
    o("builtin", `${BIOMSA_LABEL} — bundled, instant, offline`) +
    WASM_ENGINES.map((e) => o(`wasm:${e.id}`, `${e.label} — in-browser WebAssembly`)).join("") +
    EBI_TOOLS.map((t) => o(`ebi:${t.id}`, `${t.label} — runs at EMBL-EBI`)).join("");
  sel.onchange = onEngineChange;
}
function onEngineChange() {
  const remote = $<HTMLSelectElement>("#engine").value.startsWith("ebi:");
  const pill = $("#pInfo");
  if (remote) { pill.textContent = "sends data to EMBL-EBI"; pill.style.color = "var(--warn)"; }
  else updatePill();
  buildSidebar();
}
function updatePill() {
  const p = $("#pInfo");
  p.style.color = "";
  if (!S.rows.length) { p.textContent = "no data"; return; }
  p.textContent = `${S.isProtein ? "Protein" : S.ntType.toUpperCase()} · ${S.rows.length} seq` +
    (S.aligned ? ` · ${S.map?.length ?? 0} cols` : " · unaligned");
}

async function runAlignment() {
  if (job) return;
  if (S.rows.length < 2) return setStatus("Load at least two sequences first.", "err");
  const engine = $<HTMLSelectElement>("#engine").value as EngineId;
  const mine = (job = { abort: new AbortController(), remote: engine.startsWith("ebi:"), jobId: "" });
  const live = () => job === mine;
  const progress = (m: string) => { if (live()) setStatus(m); };
  jobControls(true);
  try {
    // Degap ONCE, here, so every tier receives identical input (AW-12). Pressing Align a
    // second time, or aligning a file that is already an alignment, otherwise fed gap
    // characters to engines that variously strip them, score them or reject them.
    const input: Row[] = S.rows.map((r) => ({ ...r, seq: degap(r.seq) }));
    const isProtein = S.isProtein;
    let aligned: string[], used: string, detail: string | null = null;
    let t0 = performance.now();
    if (engine === "builtin") {
      progress(`Aligning in this tab with ${BIOMSA_LABEL}…`);
      await new Promise((r) => setTimeout(r)); // let the message paint: the aligner holds the thread
      aligned = await alignWithBiomsa(input.map((r) => r.seq), isProtein);
      if (aligned.length !== input.length)
        throw new Error(`${BIOMSA_LABEL} returned ${aligned.length} sequences for the ${input.length} that were sent.`);
      used = BIOMSA_LABEL;
      detail = biomsaProvenance(isProtein);
    } else if (engine.startsWith("wasm:")) {
      const tool = engine.slice(5) as WasmTool;
      const out = await alignWithWasm(tool, toFasta(input), { onProgress: progress });
      aligned = reattachAligned(input, parseFasta(out));
      used = `${tool} ${WASM_ENGINES.find((e) => e.id === tool)!.version} (WebAssembly, in this browser)`;
    } else {
      const tool = engine.slice(4) as EbiTool;
      const email = getContactEmail();
      if (!isValidEmail(email)) throw new Error("EMBL-EBI needs a contact email. Add one in the sidebar.");
      const label = EBI_TOOLS.find((t) => t.id === tool)!.label;
      const ok = await askConsent({
        key: "ebi",
        intro: `${label} does not run in the browser, so aligning with it means <b>sending every sequence to EMBL-EBI</b>. Nothing has been sent yet.`,
        facts: [
          ["What is sent", `${input.length} sequences, ${input.reduce((n, r) => n + r.seq.length, 0).toLocaleString("en")} residues, with their names`],
          ["Where", "www.ebi.ac.uk"], ["Operated by", "EMBL-EBI (Job Dispatcher)"], ["Contact email sent", email],
        ],
      });
      if (!live()) return;
      if (!ok) { setStatus("Cancelled. Nothing was sent."); return; }
      t0 = performance.now();
      const res = await runEbiAlignment(tool, toFasta(input), {
        email, stype: isProtein ? "protein" : S.ntType, signal: mine.abort.signal,
        onProgress: (st, secs, id) => { mine.jobId = id; progress(`EMBL-EBI job ${id}: ${st.toLowerCase()}, ${secs} s elapsed…`); },
      });
      aligned = reattachAligned(input, parseAny(res.alignment));
      used = `${label} at EMBL-EBI (job ${res.jobId})`;
    }
    if (!live()) return; // the data was replaced or the job cancelled: this result is not for it
    if (new Set(aligned.map((s) => s.length)).size !== 1)
      throw new Error("The aligner returned rows of different lengths, so its result was discarded.");
    S.rows = S.rows.map((r, i) => ({ ...r, seq: aligned[i] }));
    S.engineUsed = used; S.engineDetail = detail;
    S.aligned = true; S.assumed = false;
    refreshAll();
    S.map!.validate();
    setWarning("");
    setStatus(`Aligned ${S.rows.length} sequences → ${S.map!.length} columns in ${Math.round(performance.now() - t0)} ms.`, "ok");
  } catch (e) {
    if (live()) setStatus((e as Error).message, "err");
  } finally {
    if (live()) { job = null; jobControls(false); }
  }
}

/** Everything that depends on the rows, after they or their type change. */
function refreshAll() {
  recompute();
  panel?.clear();
  refreshStructRows();
  buildSidebar(); render(); updatePill();
}
/* ── sidebar ──────────────────────────────────────────────────────────────── */
function buildSidebar() {
  const side = $("#side");
  // Rebuilding must not lose the user's place: focus, folded cards and scroll position.
  const focused = side.contains(document.activeElement) ? document.activeElement!.id : "";
  const folds = new Map([...side.querySelectorAll("details")].map((d) => [d.querySelector("summary")!.textContent, d.open]));
  const scroll = side.scrollTop;
  sidebarHtml();
  for (const d of side.querySelectorAll("details")) {
    const open = folds.get(d.querySelector("summary")!.textContent);
    if (open !== undefined) d.open = open;
  }
  side.scrollTop = scroll;
  if (focused) document.getElementById(focused)?.focus();
}
function sidebarHtml() {
  if (!S.rows.length) {
    $("#side").innerHTML = `<p class="note">No sequences yet.<br><br>Use <b>Load data…</b> to paste or open a
      sequence file, drag a file onto the window, or press <b>Example</b>.</p>`;
    return;
  }
  const v = S.view;
  const schemes = S.isProtein ? PROTEIN_SCHEMES : NUCLEOTIDE_SCHEMES;
  const overlays: [string, string][] = S.isProtein
    ? [["none", "None — use colour scheme"], ["charge", "Charge (pH-dependent)"],
       ...Object.values(PROPERTY_SCALES).map((s) => [s.id, s.label] as [string, string])]
    : [["none", "None — use colour scheme"], ["gc", "GC content"]];

  const sel = (id: string, opts: [string, string][], cur: string) =>
    `<select id="${id}" style="width:100%" aria-label="${esc(SELECT_NAMES[id] ?? id)}">` +
    opts.map(([k, l]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(l)}</option>`).join("") + `</select>`;
  const chk = (id: string, label: string, on: boolean) =>
    `<label class="chk"><input type="checkbox" id="${id}"${on ? " checked" : ""}> ${label}</label>`;

  let h = "";

  if (!S.aligned) {
    const st = inputStats(S.rows.map((r) => r.seq), S.isProtein);
    const a = recommendAligner(st);
    const remote = a.engine.startsWith("ebi-");
    h += `<details class="card" open><summary>Recommended engine</summary><div class="body">
      <div class="advice"><b>${esc(a.label)}</b><br>${esc(a.because)}</div>
      ${remote ? `<p class="note">It would send your sequences to EMBL-EBI, so it is not selected for you: choose it in the
        engine list if you want it. A local engine is selected instead, and may be slow or run out of memory at this size.</p>` : ""}
      </div></details>`;
  }

  const typeSelect = sel("cType", [["protein", "Protein"], ["dna", "DNA"], ["rna", "RNA"]], S.isProtein ? "protein" : S.ntType);
  if (S.map && S.cons) {
    const occ = Array.from(S.map.occupancy).reduce((s, x) => s + x, 0) / (S.map.length || 1);
    const cons = meanScored(S.cons.jsd);
    h += `<details class="card" open><summary>Alignment</summary><div class="body">
      <label>Sequence type</label>${typeSelect}
      <div class="stat"><span>Sequences</span><b>${S.map.rowCount}</b></div>
      <div class="stat"><span>Columns</span><b>${S.map.length}</b></div>
      <div class="stat"><span>Mean pairwise identity</span><b>${S.pim ? fmt(meanIdentity(S.pim), 1) + "%" : "–"}</b></div>
      <div class="stat"><span>Engine</span><b>${esc(S.engineUsed ?? (S.assumed ? "none (assumed aligned)" : "none (loaded aligned)"))}</b></div>
      <div class="stat"><span>Gap fraction</span><b>${fmt(100 * (1 - occ), 1)}%</b></div>
      <div class="stat"><span>Mean conservation</span><b>${fmt(cons.mean, 3)}</b></div>
      <p class="note" style="margin-top:7px">Conservation is averaged over ${cons.n} of ${S.map.length} columns; the rest are not scored.
        ${esc(S.cons.label)}</p>
      <p class="note">${esc(PID_DEFINITION.charAt(0).toUpperCase() + PID_DEFINITION.slice(1))}.</p>
    </div></details>`;
  } else if (S.map) {
    const lens = S.rows.map((r) => degap(r.seq).length);
    const lo = Math.min(...lens), hi = Math.max(...lens);
    h += `<details class="card" open><summary>Sequences</summary><div class="body">
      <label>Sequence type</label>${typeSelect}
      <div class="stat"><span>Sequences</span><b>${S.rows.length}</b></div>
      <div class="stat"><span>Length</span><b>${lo === hi ? lo : `${lo}–${hi}`}</b></div>
      <p class="note" style="margin-top:7px">Not aligned yet. Identity, conservation, consensus and superposition
        compare columns, so they appear once the sequences are aligned.</p>
    </div></details>`;
  }

  h += `<details class="card" open><summary>Colour</summary><div class="body">
    <label>Residue colour scheme</label>
    ${sel("cScheme", schemes.map((s) => [s, SCHEME_LABELS[s]] as [string, string]), v.scheme)}
    <label>Property overlay</label>${sel("cOverlay", overlays, v.overlay)}
    ${v.overlay === "charge" ? `
      <label>pH = <b id="phv">${v.pH.toFixed(1)}</b></label>
      <input type="range" aria-label="pH" id="cPH" min="0" max="14" step="0.1" value="${v.pH}">
      <label>pKa set</label>${sel("cPka", Object.keys(PKA_SETS).map((k) => [k, k] as [string, string]), v.pkaSet)}
      <div class="grad" style="background:linear-gradient(90deg,${diverging(-1)},${diverging(0)},${diverging(1)})"></div>
      <div class="legend"><span>negative</span><span>0</span><span>positive</span></div>
      <p class="note">Henderson–Hasselbalch. At pH 7.4 Asp/Glu ≈ −1, Lys/Arg ≈ +1, His only ~11% protonated.</p>` : ``}
    ${PROPERTY_SCALES[v.overlay] ? `
      <label>Smoothing window = <b id="winv">${v.window}</b> residues</label>
      <input type="range" aria-label="Smoothing window" id="cWin" min="1" max="25" step="2" value="${v.window}">
      <div class="grad" style="background:linear-gradient(90deg,${PROPERTY_SCALES[v.overlay].signed ? `${diverging(-1)},${diverging(0)},${diverging(1)}` : `${viridis(0)},${viridis(0.5)},${viridis(1)}`})"></div>
      <div class="legend"><span>${PROPERTY_SCALES[v.overlay].min}</span><span>${PROPERTY_SCALES[v.overlay].max}${PROPERTY_SCALES[v.overlay].units ?? ""}</span></div>` : ``}
    ${v.overlay === "gc" ? `
      <label>GC window = <b id="gcv">${v.gcWindow}</b> bases</label>
      <input type="range" aria-label="GC window" id="cGc" min="5" max="101" step="2" value="${v.gcWindow}">` : ``}
  </div></details>`;

  h += `<details class="card" open><summary>Tracks &amp; layout</summary><div class="body">
    ${chk("tCons", "Consensus row", v.showConsensus)}
    ${chk("tBar", "Conservation", v.showConservation)}
    ${chk("tOcc", "Occupancy", v.showOccupancy)}
    ${chk("tLogo", "Information content", v.showLogo)}
    <label>Cell width <b id="lWv">${v.cellW}</b> px</label><input type="range" aria-label="Cell width" id="lW" min="4" max="30" value="${v.cellW}">
    <label>Row height <b id="lHv">${v.cellH}</b> px</label><input type="range" aria-label="Row height" id="lH" min="6" max="34" value="${v.cellH}">
    <label class="chk"><input type="checkbox" id="lWrap"${v.wrap ? " checked" : ""}> Wrap at 80 columns</label>
  </div></details>`;

  h += `<details class="card" open><summary>Legend key</summary><div class="body">
    ${chk("kFig", "Place key on figure", v.showKey)}
    <label for="legendText">Legend text, to copy and edit</label>
    <textarea id="legendText" rows="5"></textarea>
    <p class="note">The key alone is in Export, as PNG and SVG.</p>
  </div></details>`;

  if (S.map) {
    h += S.isProtein
      ? `<details class="card"><summary>Protein tools</summary><div class="body">
           <button id="pProps" style="width:100%">Per-sequence properties</button><div id="pOut"></div></div></details>`
      : `<details class="card"><summary>Nucleotide tools</summary><div class="body">
           <label>Genetic code</label>${sel("nCode", Object.entries(GENETIC_CODES).map(([k, l]) => [k, l] as [string, string]), String(v.codeId))}
           <label>Reading frame</label>${sel("nFrame", [["0", "+1"], ["1", "+2"], ["2", "+3"]], String(v.frame))}
           <button id="nTranslate" style="width:100%;margin-top:8px">Translate first sequence</button>
           <div id="nOut"></div></div></details>`;
  }

  if ($<HTMLSelectElement>("#engine").value.startsWith("ebi:")) {
    h += `<details class="card" open><summary>EMBL-EBI contact email</summary><div class="body">
      <input type="email" id="email" aria-label="Contact email" placeholder="you@institution.edu" style="width:100%" value="${esc(getContactEmail())}">
      <p class="note">EMBL-EBI's free service requires a contact address. It is stored only on this device
      and sent only to EBI with your job. It is not a login.</p></div></details>`;
  }

  $("#side").innerHTML = h;
  wireSidebar();
  refreshLegendText(true);
}
const SELECT_NAMES: Record<string, string> = {
  cType: "Sequence type", cScheme: "Residue colour scheme", cOverlay: "Property overlay", cPka: "pKa set",
  nCode: "Genetic code", nFrame: "Reading frame",
};

/** Detection can be wrong for short or low-complexity sequences, so it can be overruled. */
function setSequenceType(type: string) {
  const ended = endJob();
  S.isProtein = type === "protein";
  S.ntType = type === "rna" ? "rna" : "dna";
  S.view.scheme = S.isProtein ? "clustal" : "nucleotide";
  S.view.overlay = "none";
  if (!S.isProtein) $("#struct").classList.remove("on");
  refreshAll();
  setStatus(`Sequence type set to ${S.isProtein ? "protein" : type.toUpperCase()}.` +
    (S.engineUsed ? " The alignment itself was made with the previous type: press Align to redo it." : "") +
    (ended ? " The alignment that was running was discarded." : ""), "ok");
}

function wireSidebar() {
  const v = S.view;
  const on = (id: string, ev: string, fn: (e: Event) => void) => $(`#${id}`)?.addEventListener(ev, fn);
  const redraw = () => render();
  const rebuild = () => { buildSidebar(); render(); };

  on("cScheme", "change", (e) => { v.scheme = (e.target as HTMLSelectElement).value; redraw(); });
  on("cType", "change", (e) => setSequenceType((e.target as HTMLSelectElement).value));
  on("cOverlay", "change", (e) => {
    v.overlay = (e.target as HTMLSelectElement).value;
    v.window = defaultWindowFor(v.overlay, v.window);
    rebuild();
  });
  // A slider must survive its own input event, or the drag ends after one step: update the
  // number beside it and redraw the figure, never the sidebar.
  const slider = (id: string, out: string, key: "pH" | "window" | "gcWindow" | "cellW" | "cellH", digits = 0) =>
    on(id, "input", (e) => {
      v[key] = +(e.target as HTMLInputElement).value;
      $(`#${out}`).textContent = v[key].toFixed(digits);
      scheduleRender();
    });
  slider("cPH", "phv", "pH", 1); slider("cWin", "winv", "window"); slider("cGc", "gcv", "gcWindow");
  slider("lW", "lWv", "cellW"); slider("lH", "lHv", "cellH");
  on("cPka", "change", (e) => { v.pkaSet = (e.target as HTMLSelectElement).value; redraw(); });
  const t = (id: string, key: keyof typeof S.view) =>
    on(id, "change", (e) => { (S.view as any)[key] = (e.target as HTMLInputElement).checked; render(); });
  t("tCons", "showConsensus"); t("tBar", "showConservation"); t("tOcc", "showOccupancy"); t("tLogo", "showLogo"); t("kFig", "showKey");
  on("lWrap", "change", (e) => { v.wrap = (e.target as HTMLInputElement).checked ? 80 : 0; render(); });
  on("nCode", "change", (e) => { v.codeId = +(e.target as HTMLSelectElement).value; });
  on("nFrame", "change", (e) => { v.frame = +(e.target as HTMLSelectElement).value; });
  on("email", "input", (e) => setContactEmail((e.target as HTMLInputElement).value));

  on("pProps", "click", () => {
    const set = PKA_SETS[v.pkaSet];
    const rows = S.rows.map((r, i) => {
      const bare = S.map!.ungapped[i];
      return `<tr><td>${esc(r.id.slice(0, 16))}</td><td>${bare.length}</td>
        <td>${fmt(netCharge(bare, v.pH, set), 2)}</td><td>${fmt(isoelectricPoint(bare, set), 2)}</td>
        <td>${fmt(gravy(bare), 2)}</td></tr>`;
    }).join("");
    $("#pOut").innerHTML = `<table class="dt"><tr><th>Sequence</th><th>Len</th><th>Charge</th><th>pI</th><th>GRAVY</th></tr>${rows}</table>
      <p class="note">Charge at pH ${v.pH}, ${v.pkaSet} pKa set. pI by bisection. GRAVY = mean Kyte–Doolittle.</p>`;
  });
  on("nTranslate", "click", () => {
    const aa = translate(S.map!.ungapped[0], v.frame, v.codeId);
    $("#nOut").innerHTML = `<p class="note" style="margin-top:8px"><b>Frame +${v.frame + 1}</b>,
      ${esc(GENETIC_CODES[v.codeId])}</p>
      <div style="font-family:var(--mono);font-size:11px;word-break:break-all;margin-top:4px">${esc(aa)}</div>`;
  });
}

/* ── sending data off this machine: ask first (AW-9) ──────────────────────── */
/** Services allowed for the rest of this tab's life; never persisted, and never shared between services. */
const allowedServices = new Set<string>();

function askConsent(req: { key: string; intro: string; facts: [string, string][] }): Promise<boolean> {
  if (allowedServices.has(req.key)) return Promise.resolve(true);
  $("#consentBody").innerHTML = `<p class="note">${req.intro}</p>` +
    req.facts.map(([k, v]) => `<div class="stat"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("") +
    `<p class="note">If this is unpublished and you would rather it did not leave this machine, cancel:
      everything else in this tool works offline.</p>`;
  const remember = $<HTMLInputElement>("#consentRemember");
  remember.checked = false;
  return new Promise<boolean>((resolve) => {
    let ok = false;
    // Escape and Cancel both arrive here as a close without a yes.
    $("#mConsent").addEventListener("close", () => {
      if (ok && remember.checked) allowedServices.add(req.key);
      resolve(ok);
    }, { once: true });
    $("#bConsentYes").onclick = () => { ok = true; closeDialog("#mConsent"); };
    $("#bConsentNo").onclick = () => closeDialog("#mConsent");
    openDialog("#mConsent");
  });
}

const askEsmFoldConsent = (req: EsmFoldConsentRequest) => askConsent({
  key: "esmfold",
  intro: `No precomputed AlphaFold model was found for this sequence, so folding it means <b>sending it to a third party</b>. Nothing has been sent yet.`,
  facts: [["What is sent", `${req.residues} residues, ungapped`], ["Where", req.endpoint], ["Operated by", req.operator]],
});

/* ── about / cite (AW-19) ─────────────────────────────────────────────────── */
function showAbout() {
  const row = (what: string, detail: string) =>
    `<div class="stat"><span>${esc(what)}</span><b style="font-weight:500;text-align:right">${esc(detail)}</b></div>`;
  $("#aboutBody").innerHTML =
    `<p class="note">Everything this tool invokes, with the version it actually runs, so a
     Methods section can be written from it.</p>` +
    row("Tier 1 aligner", BIOMSA_CITATION) +
    row("Tier 2 aligners", "kalign 3.3.1 / MUSCLE 3.8.1551 (GPL, invoked, not linked) via biowasm + Aioli 3.2.3. The program is downloaded from this site if it hosts a copy, otherwise from biowasm.com; your sequences stay here") +
    row("Tier 3 aligners", "EMBL-EBI Job Dispatcher (Clustal Omega, MAFFT, T-Coffee, MUSCLE, Kalign) — only when you choose one and confirm") +
    row("Conservation", "Jensen-Shannon divergence, Capra & Singh (2007) Bioinformatics 23:1875-82, with Henikoff & Henikoff (1994) position-based weighting") +
    row("Superposition", "Kabsch/Horn quaternion fit; TM-score after Zhang & Skolnick (2004)") +
    row("3D viewer", THREE_DMOL_CITATION) +
    row("Structure data", "AlphaFold DB (Jumper et al. 2021; Varadi et al. 2024) and ESM Atlas / ESMFold (Lin et al. 2023) — both CC-BY-4.0, © Meta Platforms for ESM output") +
    row("Sequence data", "UniProt / UniParc (CC-BY-4.0) when you look up an accession") +
    `<p class="note" style="margin-top:8px">${esc(PID_DEFINITION.charAt(0).toUpperCase() + PID_DEFINITION.slice(1))}. ` +
    `This tool contains no machine-learning model and makes no model calls.</p>`;
  openDialog("#mAbout");
}

/* ── structure panel ──────────────────────────────────────────────────────── */
function refreshStructRows() {
  const opts = S.rows.map((r, i) => `<option value="${i}">${esc(r.id.slice(0, 40))}</option>`).join("");
  $("#sRow").innerHTML = opts; $("#sRow2").innerHTML = opts;
  structRowA = 0; structRowB = Math.min(1, S.rows.length - 1);
  ($("#sRow") as HTMLSelectElement).value = "0";
  ($("#sRow2") as HTMLSelectElement).value = String(structRowB);
  $("#sinfo").innerHTML = STRUCT_HELP;
}
const STRUCT_HELP = `<div class="note">
  <b>Get a 3D structure for any protein in your alignment.</b> Known proteins load their
  <b>AlphaFold</b> model instantly from a checksum lookup that never sends the sequence itself.
  Anything else can be folded on demand with <b>ESMFold</b> (≤400 aa) — that one <b>does</b> send
  the sequence to ${ESMFOLD_OPERATOR}, and asks you first.
  Colour it by the conservation computed from <i>your</i> alignment, then pick a second sequence and
  press <b>Superpose</b> for an RMSD measured over the columns they share, plus a TM-score.
</div>`;

/** One structure request at a time: two would race for the same viewer. */
const structButtons = (busy: boolean) => {
  $<HTMLButtonElement>("#sFold").disabled = busy;
  $<HTMLButtonElement>("#sCompare").disabled = busy;
};
const structError = (e: unknown) =>
  ($("#sinfo").innerHTML = `<div class="note" style="color:var(--danger)">⚠ ${esc((e as Error).message)}</div>`);

async function showStructure() {
  if (!S.map) return;
  const info = $("#sinfo");
  // Taken now: the selection and the alignment can both change while the model loads.
  const row = structRowA, id = S.rows[row].id, residues = S.map.seqLen(row);
  structButtons(true);
  try {
    panel ??= new StructurePanel($("#sview"));
    panel.consent = askEsmFoldConsent;
    panel.colorMode = ($("#sColor") as HTMLSelectElement).value as any;
    const st = await panel.show(row, id, S.map.ungapped[row], conservationValues(), S.map, (m) => (info.innerHTML = `<div class="note">${esc(m)}</div>`));
    const afdb = st.source === "afdb";
    info.innerHTML =
      `<div class="pair"><b>${esc(id.slice(0, 44))}</b></div><div class="chips">` +
      `<span class="chip"><b>${esc(afdb ? st.meta.entryId ?? "AlphaFold" : "ESMFold v1")}</b><i>${afdb ? "AlphaFold DB · precomputed" : "predicted on demand"}</i></span>` +
      (afdb && st.meta.meanPlddt != null ? `<span class="chip ${st.meta.meanPlddt >= 70 ? "good" : "warn"}"><b>${fmt(st.meta.meanPlddt, 1)}</b><i>mean pLDDT</i></span>` : ``) +
      `<span class="chip"><b>${residues}</b><i>residues</i></span>` +
      (st.offset ? `<span class="chip"><b>+${st.offset}</b><i>numbering offset</i></span>` : ``) +
      `</div><div class="note">${afdb ? "Precomputed AlphaFold model." :
        "<b>Single-sequence prediction with no MSA</b> — less reliable than AlphaFold for families with few homologues."}
        Click a column in the alignment to highlight that residue.
        <span style="opacity:.75">Data ${afdb ? "AlphaFold DB" : "ESM Atlas"}, CC-BY-4.0.</span></div>`;
  } catch (e) { structError(e); }
  finally { structButtons(false); }
}

async function compareStructures() {
  if (!S.map) return;
  const info = $("#sinfo");
  if (!S.aligned)
    return void structError(new Error("Superposition pairs up residues by alignment column, so align the sequences first."));
  const rowA = structRowA, rowB = structRowB, idA = S.rows[rowA].id, idB = S.rows[rowB].id;
  const pid = S.pim ? fmt(S.pim[rowA][rowB], 1) + "%" : "–";
  structButtons(true);
  try {
    panel ??= new StructurePanel($("#sview"));
    panel.consent = askEsmFoldConsent;
    panel.colorMode = ($("#sColor") as HTMLSelectElement).value as any;
    const r = await panel.compare(
      rowA, idA, S.map.ungapped[rowA],
      rowB, idB, S.map.ungapped[rowB],
      conservationValues(), S.map, (m) => (info.innerHTML = `<div class="note">${esc(m)}</div>`));
    info.innerHTML =
      `<div class="pair"><b>${esc(idA.slice(0, 30))}</b><span class="vs">vs</span><b>${esc(idB.slice(0, 30))}</b></div>` +
      `<div class="chips">` +
      `<span class="chip"><b>${fmt(r.rmsd, 2)} Å</b><i>RMSD</i></span>` +
      `<span class="chip ${r.tm >= 0.5 ? "good" : "warn"}"><b>${fmt(r.tm, 3)}</b><i>TM-score, normalised by ${esc(idA.slice(0, 18))} · ${esc(r.verdict)}</i></span>` +
      `<span class="chip"><b>${fmt(r.tmByB, 3)}</b><i>TM-score, normalised by ${esc(idB.slice(0, 18))}</i></span>` +
      `<span class="chip"><b>${r.pairs}</b><i>Cα pairs matched</i></span>` +
      `<span class="chip"><b>${pid}</b><i>sequence identity</i></span>` +
      (r.excluded ? `<span class="chip"><b>${r.excluded}</b><i>excluded · pLDDT &lt; 70</i></span>` : ``) +
      `</div><div class="note">RMSD is measured over exactly the columns your alignment pairs up — not a
       best fit of the algorithm's choosing. TM-score &gt; 0.5 means the same fold; ~0.17 is what two random
       structures score. <b>This is not TM-align:</b> the superposition is the least-squares fit to your
       alignment's columns, not the fit that maximises TM-score over a structure-derived correspondence,
       so both numbers are lower bounds — and lower still for the residues excluded below pLDDT 70.
       TM-score is asymmetric, so both normalisations are shown.
       Colour by <b>backbone deviation</b> to see where they disagree.</div>`;
  } catch (e) { structError(e); }
  finally { structButtons(false); }
}

/* ── export ───────────────────────────────────────────────────────────────── */
function download(name: string, data: string | Blob, type = "text/plain;charset=utf-8") {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
/**
 * RFC-4180 quoting, plus a leading apostrophe on the four characters that make a
 * spreadsheet treat a sequence id as a formula (AW-20).
 */
function csvField(v: string): string {
  const s = /^[=+\-@]/.test(v) ? "'" + v : v;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Which program made this alignment, in words that stay true after a save and reload. */
const engineText = () => S.engineUsed ?? (!S.aligned ? "not aligned"
  : S.assumed ? "none; loaded with equal lengths and no gaps, taken as already aligned"
  : "loaded pre-aligned; not aligned by this tool");

/** Provenance every text export carries: what made this alignment, and with what. */
function exportHeader(): string {
  return `# MSA Alignment Workbench — ${S.name}\n` +
    `# alignment engine: ${engineText()}\n` +
    (S.engineDetail ? `# ${S.engineDetail}\n` : "") +
    `# ${PID_DEFINITION}\n`;
}

/** Figures always export on a light theme — a white background is what a paper wants. */
const exportFigure = () => alignmentToSVG(S.shown, figureOptions("light"));

async function exportPng(name: string, f: { svg: string; width: number; height: number }) {
  const dpi = +($("#pngDpi") as HTMLSelectElement).value;
  say("Rendering PNG…");
  // Name and announce the resolution actually produced, not the one asked for (AW-18).
  const png = await svgToPngBlob(f.svg, f.width, f.height, dpi);
  download(`${name}_${png.dpi}dpi.png`, png.blob);
  say(png.capped
    ? `Downloaded PNG at ${png.dpi} dpi — capped below the ${dpi} dpi you asked for to stay ` +
      `under the browser's maximum canvas dimension. Export SVG for full resolution.`
    : `Downloaded PNG at ${png.dpi} dpi.`, png.capped ? "err" : "ok");
}
/** In the dialog as well as the status line, which is behind it. */
const say = (m: string, k: "" | "ok" | "err" = "") => {
  setStatus(m, k);
  $("#exportMsg").textContent = m;
  $("#exportMsg").className = `note ${k}`;
};
/** These describe or depend on columns, so they are meaningless before aligning. */
const NEEDS_ALIGNMENT = new Set(["clustal", "phylip", "csv", "pim"]);

async function doExport(kind: string) {
  if (!S.map) return say("Load sequences first.", "err");
  if (NEEDS_ALIGNMENT.has(kind) && !S.cons)
    return say("These sequences are not aligned, so there are no columns to export. Press Align first.", "err");
  const cons = S.cons!; // present for every kind that uses it
  try {
    if (kind === "svg") { const f = exportFigure(); download(`${S.name}.svg`, f.svg, "image/svg+xml;charset=utf-8");
      say("Downloaded SVG — text stays editable in Illustrator / Inkscape.", "ok"); }
    else if (kind === "png") return await exportPng(S.name, exportFigure());
    else if (kind === "keysvg") download(`${S.name}_key.svg`, keyToSVG(currentKey()).svg, "image/svg+xml;charset=utf-8");
    else if (kind === "keypng") return await exportPng(`${S.name}_key`, keyToSVG(currentKey()));
    else if (kind === "fasta") download(`${S.name}.fasta`, toFasta(S.rows));
    else if (kind === "clustal") {
      download(`${S.name}.aln`, toClustal(S.rows, `alignment engine: ${engineText()}`));
      const twice = repeatedIds(S.rows);
      if (twice.length)
        return say(`Downloaded — but Clustal joins rows by name, and ${twice.slice(0, 5).join(", ")} ` +
          `${twice.length === 1 ? "is" : "are"} used more than once. Programs will not read those rows back correctly.`, "err");
    }
    else if (kind === "phylip") {
      const { text, collisions } = toPhylipChecked(S.rows);
      download(`${S.name}.phy`, text);
      if (collisions.length)
        return say(`Downloaded — but Phylip's 10-character name limit made ` +
          `${collisions.map((g) => g.join(" / ")).join("; ")} indistinguishable.`, "err");
    }
    else if (kind === "csv") {
      const alpha = S.isProtein ? 20 : 4;
      let csv = exportHeader() + `# jsd = ${cons.label}; empty where not scored\n# occupancy = share of sequences with a residue; entropy columns ignore gaps and are not multiplied by occupancy\ncolumn,occupancy,entropy_bits,entropy_conservation,jsd,information_bits\n`;
      for (let c = 0; c < S.map.length; c++)
        csv += [c + 1, cons.occupancy[c].toFixed(4), cons.entropy[c].toFixed(4),
                cons.entropyConservation[c].toFixed(4), Number.isNaN(cons.jsd[c]) ? "" : cons.jsd[c].toFixed(4),
                informationContent(cons.scored[c], alpha).toFixed(4)].join(",") + "\n";
      download(`${S.name}_columns.csv`, csv, "text/csv");
    }
    else if (kind === "pim") {
      if (!S.pim) return say("Identity matrix not computed (over 400 sequences).", "err");
      let csv = exportHeader() + "sequence," + S.rows.map((r) => csvField(r.id)).join(",") + "\n";
      S.pim.forEach((row, i) => (csv += csvField(S.rows[i].id) + "," + row.map((x) => x.toFixed(2)).join(",") + "\n"));
      download(`${S.name}_identity.csv`, csv, "text/csv");
    }
    else if (kind === "proj") {
      download(`${S.name}.msaproj.json`, JSON.stringify({
        schemaVersion: 1, tool: "MSA Alignment Workbench", created: new Date().toISOString(),
        isProtein: S.isProtein, ntType: S.ntType, aligned: S.aligned, alignmentAssumed: S.assumed, name: S.name,
        engine: S.engineUsed, engineDetail: S.engineDetail, pidDefinition: PID_DEFINITION, citations: [BIOMSA_CITATION],
        sequences: S.rows, view: S.view,
      }, null, 1), "application/json");
    }
    if (["keysvg", "fasta", "clustal", "phylip", "csv", "pim", "proj"].includes(kind)) say("Downloaded.", "ok");
  } catch (e) { say((e as Error).message, "err"); }
}

/* ── loading ──────────────────────────────────────────────────────────────── */
/** Shared by every way of replacing the data: nothing from the previous set may survive. */
function replaceData(next: { rows: Row[]; isProtein: boolean; ntType: "dna" | "rna"; aligned: boolean; assumed: boolean;
                             engine: string | null; engineDetail: string | null; name: string }): string {
  const ended = endJob();
  S.rows = next.rows; S.isProtein = next.isProtein; S.ntType = next.ntType;
  S.aligned = next.aligned; S.assumed = next.assumed;
  S.engineUsed = next.engine; S.engineDetail = next.engineDetail; S.name = next.name;
  if (!S.isProtein) $("#struct").classList.remove("on");
  // Only ever pre-select an engine that runs here. A remote one is recommended, not chosen.
  const rec = recommendAligner(inputStats(S.rows.map((r) => r.seq), S.isProtein)).engine;
  $<HTMLSelectElement>("#engine").value = rec === "builtin" ? "builtin" : rec === "muscle" ? "wasm:muscle" : "wasm:kalign";
  refreshAll();
  return ended ? " The alignment that was still running was for the previous sequences and was discarded." : "";
}

function load(text: string, name = "alignment") {
  const { rows, warnings } = parseAnyChecked(text);
  if (!rows.length) throw new Error("No sequences found in that input.");
  const type = detectAlphabet(rows);
  const equal = new Set(rows.map((r) => r.seq.length)).size === 1;
  const gapped = rows.some((r) => /[-.~]/.test(r.seq));
  S.view.scheme = type.isProtein ? "clustal" : "nucleotide";
  S.view.overlay = "none";
  const note = replaceData({
    rows, ...type, aligned: equal && rows.length > 1, assumed: equal && !gapped,
    engine: null, engineDetail: null, name: name.replace(/\.[^.]+$/, ""),
  });
  const what = `Loaded ${rows.length} ${type.isProtein ? "protein" : type.ntType.toUpperCase()} sequence${rows.length === 1 ? "" : "s"}`;
  setStatus((!S.aligned ? `${what}, not aligned${rows.length > 1 ? " — press Align" : ""}.`
    : S.assumed ? `${what} of equal length (${S.map!.length}) with no gaps: treated as already aligned. Press Align if they are not.`
    : `${what}, already aligned (${S.map!.length} columns).`) + note, "ok");
  // Silent data corruption is the thing this tool most needs not to do: say what was
  // dropped, duplicated or left out rather than quietly fixing it up (AW-14).
  setWarning(warnings.map((w) => w.message).join(" "));
}

function loadProject(text: string) {
  const p = parseProject(text, DEFAULT_VIEW, {
    scheme: (prot) => (prot ? PROTEIN_SCHEMES : NUCLEOTIDE_SCHEMES),
    overlay: (prot) => (prot ? ["none", "charge", ...Object.keys(PROPERTY_SCALES)] : ["none", "gc"]),
    pkaSet: () => Object.keys(PKA_SETS),
  });
  Object.assign(S.view, p.view);
  if (!GENETIC_CODES[S.view.codeId]) S.view.codeId = 1;
  if (!p.isProtein && S.view.scheme === DEFAULT_VIEW.scheme) S.view.scheme = "nucleotide";
  const note = replaceData(p);
  setWarning("");
  setStatus(`Project "${p.name}" loaded: ${p.rows.length} sequences${S.aligned ? `, ${S.map!.length} columns` : ", not aligned"}.${note}`, "ok");
}

/** Load whatever this is. Returns the reason if it could not be, having changed nothing. */
function loadText(text: string, name: string): string | null {
  try {
    if (looksLikeProject(text)) {
      try { loadProject(text); } catch (e) { throw new Error(`Could not load this as a project: ${(e as Error).message}`); }
    } else load(text, name);
    return null;
  } catch (e) {
    setStatus((e as Error).message, "err");
    return (e as Error).message;
  }
}

/* ── wiring ───────────────────────────────────────────────────────────────── */
populateEngines();
buildSidebar();
render();

const loadFromDialog = (text: string, name: string) => {
  const problem = loadText(text, name);
  $("#loadMsg").textContent = problem ?? "";
  if (!problem) closeDialog("#mLoad");
};
$("#bLoad").onclick = () => { $("#loadMsg").textContent = ""; openDialog("#mLoad"); };
$("#bLoadCancel").onclick = () => closeDialog("#mLoad");
$("#bLoadGo").onclick = () => {
  const t = ($("#taSeq") as HTMLTextAreaElement).value.trim();
  if (t) loadFromDialog(t, "pasted");
  else $("#loadMsg").textContent = "Paste some sequences first.";
};
$("#fSeq").onchange = async (e) => {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  if (f) loadFromDialog(await f.text(), f.name);
  input.value = "";
};
$("#bExample").onclick = () => loadText(EXAMPLES[0].data, EXAMPLES[0].id);
$("#bAlign").onclick = runAlignment;
$("#bCancel").onclick = () => {
  const was = job;
  if (endJob()) setStatus("Cancelled." + (was!.jobId
    ? ` Job ${was!.jobId} may still finish at EMBL-EBI; its result will not be used here.` : ""));
};
$("#bExport").onclick = () => {
  if (!S.map) return setStatus("Nothing to export yet.", "err");
  $("#exportMsg").textContent = "";
  openDialog("#mExport");
};
$("#bExportClose").onclick = () => closeDialog("#mExport");
$("#mExport").addEventListener("click", (e) => {
  const k = (e.target as HTMLElement).getAttribute("data-x");
  if (k) doExport(k);
});
$("#fProj").onchange = async (e) => {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  if (f) {
    const problem = loadText(await f.text(), f.name);
    if (problem) say(problem, "err"); else closeDialog("#mExport");
  }
  input.value = "";
};
$("#bWarnClose").onclick = () => setWarning("");
$("#bSide").onclick = () => {
  const open = document.body.classList.toggle("side-open");
  $("#bSide").setAttribute("aria-expanded", String(open));
};
$("#bAbout").onclick = showAbout;
$("#bAboutClose").onclick = () => closeDialog("#mAbout");
$("#bTheme").onclick = () => {
  const cur = document.documentElement.dataset.theme;
  document.documentElement.dataset.theme =
    cur === "dark" ? "light" : cur === "light" ? "dark" : matchMedia("(prefers-color-scheme: dark)").matches ? "light" : "dark";
  render();
};
$("#bStruct").onclick = () => {
  if (!S.map) return setStatus("Load sequences first.", "err");
  if (!S.isProtein) return setStatus("3D structures apply to protein sequences, not nucleotides.", "err");
  $("#struct").classList.toggle("on");
};
$("#sClose").onclick = () => $("#struct").classList.remove("on");
$("#sBig").onclick = () => { $("#struct").classList.toggle("tall"); setTimeout(() => panel?.resize(), 60); };
$("#sRow").onchange = (e) => (structRowA = +(e.target as HTMLSelectElement).value);
$("#sRow2").onchange = (e) => (structRowB = +(e.target as HTMLSelectElement).value);
$("#sColor").onchange = (e) => {
  if (!panel || !S.map) return;
  panel.colorMode = (e.target as HTMLSelectElement).value as any;
  panel.paint(conservationValues(), S.map);
};
$("#sFold").onclick = showStructure;
$("#sCompare").onclick = compareStructures;

["dragover", "drop"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
document.addEventListener("drop", async (e) => {
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) loadText(await f.text(), f.name);
});

setStatus("Ready. Press Example to try it, or Load data… to paste your own.");
