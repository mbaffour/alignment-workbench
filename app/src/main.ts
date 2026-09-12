/**
 * Application entry point — the UI that drives the tested modules.
 *
 * Everything scientific lives in a tested module (coords, analysis, properties, engines,
 * structure); this file is orchestration and DOM only. If logic here starts getting
 * clever, it belongs in a module with tests instead.
 */

import { CoordMap, rectangularise } from "./coords/coordmap";
import {
  parseFasta, parseAnyChecked, toFasta, toClustal, toPhylipChecked, detectAlphabet, type Row,
} from "./io/fasta";
import { identityMatrix, meanIdentity, PID_DEFINITION } from "./analysis/identity";
import { computeConservation, informationContent, type ConservationResult } from "./analysis/conservation";
import {
  alignmentToSVG, svgToPngBlob, PROTEIN_SCHEMES, NUCLEOTIDE_SCHEMES, SCHEME_LABELS,
  diverging, viridis, type Track,
} from "./render/svg";
import { WASM_ENGINES, alignWithWasm, recommendAligner, inputStats, type WasmTool } from "./engines/wasm";
import { reattachAligned, degap } from "./engines/reattach";
import { alignWithBiomsa, biomsaProvenance, BIOMSA_LABEL, BIOMSA_CITATION } from "./engines/builtin";
import { EBI_TOOLS, runEbiAlignment, getContactEmail, setContactEmail, isValidEmail, type EbiTool } from "./engines/ebi";
import {
  PKA_SETS, PROPERTY_SCALES, residueCharge, netCharge, isoelectricPoint, gravy,
  windowedScale, gcContent, translate, GENETIC_CODES,
} from "./properties/scales";
import { StructurePanel, THREE_DMOL_CITATION } from "./structure/panel";
import { ESMFOLD_OPERATOR, type EsmFoldConsentRequest } from "./structure/fold";
import { EXAMPLES } from "./examples";

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmt = (v: number | null | undefined, d = 2) => (v == null || Number.isNaN(v) ? "–" : v.toFixed(d));

const S = {
  rows: [] as Row[],
  map: null as CoordMap | null,
  cons: null as ConservationResult | null,
  pim: null as number[][] | null,
  isProtein: true,
  ntType: "dna" as "dna" | "rna",
  aligned: false,
  /** Which engine produced the current alignment — stamped into every export header. */
  engineUsed: null as string | null,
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
  },
};

let panel: StructurePanel | null = null;
let structRowA = 0, structRowB = 1;
let lastFigure: { svg: string; width: number; height: number } | null = null;

const setStatus = (m: string, k: "" | "ok" | "err" = "") => { const e = $("#status"); e.textContent = m; e.className = k; };

/* ── analysis ─────────────────────────────────────────────────────────────── */
function recompute() {
  if (!S.rows.length) { S.map = null; S.cons = null; S.pim = null; return; }
  const rect = rectangularise(S.rows.map((r) => r.seq));
  S.rows.forEach((r, i) => (r.seq = rect[i]));
  S.map = new CoordMap(rect);
  S.cons = computeConservation(rect, { alphabetSize: S.isProtein ? 20 : 4 });
  S.pim = S.rows.length <= 400 ? identityMatrix(S.rows.map((r) => r.seq)) : null;
}

/** Consensus residue + fraction per column, derived from the shared composition matrix. */
function consensusRow(): { letters: string[]; fraction: Float32Array } {
  const comp = S.cons!.composition;
  const letters: string[] = [], fraction = new Float32Array(comp.length);
  comp.forEach((col, i) => {
    let best = "-", bestN = 0;
    for (const s in col.counts) if (col.counts[s] > bestN) { bestN = col.counts[s]; best = s; }
    fraction[i] = col.depth ? bestN / col.depth : 0;
    letters.push(col.depth === 0 ? "-" : fraction[i] >= 0.5 ? best : S.isProtein ? "x" : "n");
  });
  return { letters, fraction };
}

/**
 * Per-row property values projected onto COLUMNS.
 * Computed in ungapped space then mapped through the coordinate map, so a sliding
 * window is never diluted by gaps.
 */
function overlayValues(): { values: (Float64Array | null)[]; signed: boolean; min: number; max: number; label: string } | null {
  const id = S.view.overlay;
  if (id === "none" || !S.map) return null;
  const map = S.map, out: (Float64Array | null)[] = [];

  if (id === "charge") {
    const set = PKA_SETS[S.view.pkaSet];
    for (let r = 0; r < S.rows.length; r++) {
      const arr = new Float64Array(map.length).fill(NaN);
      for (let c = 0; c < map.length; c++) {
        const p = map.posAt(r, c);
        if (p >= 0) arr[c] = residueCharge(map.ungapped[r][p].toUpperCase(), S.view.pH, set);
      }
      out.push(arr);
    }
    return { values: out, signed: true, min: -1, max: 1, label: `Charge at pH ${S.view.pH} (${S.view.pkaSet} pKa)` };
  }

  if (id === "gc") {
    for (let r = 0; r < S.rows.length; r++) {
      const w = gcContent(map.ungapped[r], S.view.gcWindow);
      const arr = new Float64Array(map.length).fill(NaN);
      for (let c = 0; c < map.length; c++) { const p = map.posAt(r, c); if (p >= 0) arr[c] = w[p]; }
      out.push(arr);
    }
    return { values: out, signed: false, min: 0, max: 1, label: `GC content (${S.view.gcWindow} nt window)` };
  }

  const scale = PROPERTY_SCALES[id];
  if (!scale) return null;
  for (let r = 0; r < S.rows.length; r++) {
    const w = windowedScale(map.ungapped[r], scale.table, S.view.window);
    const arr = new Float64Array(map.length).fill(NaN);
    for (let c = 0; c < map.length; c++) { const p = map.posAt(r, c); if (p >= 0) arr[c] = w[p]; }
    out.push(arr);
  }
  return { values: out, signed: scale.signed, min: scale.min, max: scale.max,
           label: `${scale.label}${scale.defaultWindow > 1 ? ` (window ${S.view.window})` : ""}` };
}

function buildTracks(): Track[] {
  const t: Track[] = [];
  if (S.view.showConservation) t.push({ values: S.cons!.jsd, label: "conservation", height: 26 });
  if (S.view.showOccupancy) t.push({ values: S.cons!.occupancy, label: "occupancy", height: 22, color: "#8a94a0" });
  if (S.view.showLogo) {
    const maxBits = Math.log2(S.isProtein ? 20 : 4);
    const ic = new Float32Array(S.cons!.composition.length);
    S.cons!.composition.forEach((c, i) => (ic[i] = informationContent(c, S.isProtein ? 20 : 4) / maxBits));
    t.push({ values: ic, label: "information (bits)", height: 26 });
  }
  return t;
}

function figureOptions(theme: "light" | "dark") {
  const cons = consensusRow();
  return {
    isProtein: S.isProtein,
    scheme: S.view.scheme,
    conservation: S.cons!.jsd,
    consensus: cons.letters,
    consensusFraction: cons.fraction,
    overlay: overlayValues(),
    cellW: S.view.cellW,
    cellH: S.view.cellH,
    wrap: S.view.wrap,
    tracks: buildTracks(),
    showConsensus: S.view.showConsensus,
    caption: `${S.map!.rowCount} sequences × ${S.map!.length} columns · ${S.cons!.label}`,
    theme,
  };
}

function render() {
  if (!S.map || !S.cons) { $("#view").innerHTML = welcomeHtml(); return; }
  const dark = (document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
  const fig = alignmentToSVG(S.rows, figureOptions(dark ? "dark" : "light"));
  lastFigure = fig;
  $("#view").innerHTML = fig.svg;
  attachColumnClicks();
}

const welcomeHtml = () => `<div class="note" style="max-width:640px;line-height:1.6">
  <h2 style="font-size:15px;color:var(--fg);margin:0 0 6px">Align, analyse and compare sequences — in your browser.</h2>
  Paste sequences or press <b>Example</b>, then <b>Align</b>. Everything runs on this machine
  unless you deliberately choose a remote engine, so unpublished data stays with you.<br><br>
  Then: colour by <b>charge with a live pH slider</b> or any hydrophobicity scale, add conservation
  and logo tracks, fetch an <b>AlphaFold</b> model for any sequence, <b>superpose two structures</b>
  using the columns your alignment shares, and export a real vector figure.
</div>`;

/** Click a column in the figure → highlight that residue on the 3D models. */
function attachColumnClicks() {
  const svg = $("#view").querySelector("svg");
  if (!svg || !S.map) return;
  svg.addEventListener("click", (ev) => {
    if (!panel?.primary || !lastFigure || !S.map) return;
    const r = (svg as SVGSVGElement).getBoundingClientRect();
    const scale = lastFigure.width / r.width;
    const x = ((ev as MouseEvent).clientX - r.left) * scale;
    const labelW = Math.min(230, Math.max(76, Math.max(0, ...S.rows.map((s) => s.id.length)) * 7 + 12));
    const col = Math.floor((x - 10 - labelW) / S.view.cellW);
    if (col >= 0 && col < S.map.length) panel.highlight(col, S.cons!.jsd, S.map);
  });
}

/* ── engines ──────────────────────────────────────────────────────────────── */
type EngineId = "builtin" | `wasm:${WasmTool}` | `ebi:${EbiTool}`;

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
  else { pill.style.color = ""; updatePill(); }
  buildSidebar();
}
function updatePill() {
  const p = $("#pInfo");
  if (!S.rows.length) { p.textContent = "no data"; return; }
  p.textContent = `${S.isProtein ? "Protein" : S.ntType.toUpperCase()} · ${S.rows.length} seq` +
    (S.aligned ? ` · ${S.map?.length ?? 0} cols` : " · unaligned");
}

async function runAlignment() {
  if (S.rows.length < 2) return setStatus("Load at least two sequences first.", "err");
  const engine = $<HTMLSelectElement>("#engine").value as EngineId;
  const btn = $<HTMLButtonElement>("#bAlign");
  btn.disabled = true;
  const t0 = performance.now();
  try {
    // Degap ONCE, here, so every tier receives identical input (AW-12). Pressing Align a
    // second time, or aligning a file that is already an alignment, otherwise fed gap
    // characters to engines that variously strip them, score them or reject them.
    const input: Row[] = S.rows.map((r) => ({ ...r, seq: degap(r.seq) }));
    let aligned: string[];
    if (engine === "builtin") {
      setStatus(`Aligning in this tab with ${BIOMSA_LABEL}…`);
      aligned = await alignWithBiomsa(input.map((r) => r.seq), S.isProtein);
      if (aligned.length !== input.length)
        throw new Error(`${BIOMSA_LABEL} returned ${aligned.length} sequences for the ${input.length} that were sent.`);
    } else if (engine.startsWith("wasm:")) {
      const out = await alignWithWasm(engine.slice(5) as WasmTool, toFasta(input), { onProgress: setStatus });
      aligned = reattachAligned(input, parseFasta(out));
    } else {
      const email = getContactEmail();
      if (!isValidEmail(email)) { setStatus("EMBL-EBI needs a contact email — add one in the sidebar.", "err"); btn.disabled = false; return; }
      const res = await runEbiAlignment(engine.slice(4) as EbiTool, toFasta(input), {
        email, stype: S.isProtein ? "protein" : "dna",
        onProgress: (st, secs) => setStatus(`EMBL-EBI job ${st.toLowerCase()} — ${secs}s elapsed…`),
      });
      aligned = reattachAligned(input, parseFasta(res.alignment));
    }
    S.rows.forEach((r, i) => (r.seq = aligned[i]));
    S.engineUsed = engine === "builtin" ? BIOMSA_LABEL
      : engine.startsWith("wasm:") ? `${engine.slice(5)} (WebAssembly, in this browser)`
      : `${engine.slice(4)} at EMBL-EBI`;
    S.aligned = true;
    recompute();
    S.map!.validate();
    panel?.clear();
    refreshStructRows();
    buildSidebar(); render(); updatePill();
    setStatus(`Aligned ${S.rows.length} sequences → ${S.map!.length} columns in ${Math.round(performance.now() - t0)} ms.`, "ok");
  } catch (e) {
    setStatus((e as Error).message, "err");
  } finally { btn.disabled = false; }
}
/* ── sidebar ──────────────────────────────────────────────────────────────── */
function buildSidebar() {
  if (!S.rows.length) {
    $("#side").innerHTML = `<p class="note">No sequences yet.<br><br>Use <b>Load data…</b> to paste or open a
      FASTA file, drag a file onto the window, or press <b>Example</b>.</p>`;
    return;
  }
  const v = S.view;
  const schemes = S.isProtein ? PROTEIN_SCHEMES : NUCLEOTIDE_SCHEMES;
  const overlays: [string, string][] = S.isProtein
    ? [["none", "None — use colour scheme"], ["charge", "Charge (pH-dependent)"],
       ...Object.values(PROPERTY_SCALES).map((s) => [s.id, s.label] as [string, string])]
    : [["none", "None — use colour scheme"], ["gc", "GC content"]];

  const sel = (id: string, opts: [string, string][], cur: string) =>
    `<select id="${id}" style="width:100%">` +
    opts.map(([k, l]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(l)}</option>`).join("") + `</select>`;
  const chk = (id: string, label: string, on: boolean) =>
    `<label class="chk"><input type="checkbox" id="${id}"${on ? " checked" : ""}> ${label}</label>`;

  let h = "";

  if (!S.aligned) {
    const st = inputStats(S.rows.map((r) => r.seq), S.isProtein);
    const a = recommendAligner(st);
    h += `<details class="card" open><summary>Recommended engine</summary><div class="body">
      <div class="advice"><b>${esc(a.label)}</b><br>${esc(a.because)}</div></div></details>`;
  }

  if (S.map && S.cons) {
    const occ = Array.from(S.map.occupancy).reduce((s, x) => s + x, 0) / (S.map.length || 1);
    h += `<details class="card" open><summary>Alignment</summary><div class="body">
      <div class="stat"><span>Sequences</span><b>${S.map.rowCount}</b></div>
      <div class="stat"><span>Columns</span><b>${S.map.length}</b></div>
      <div class="stat"><span>Type</span><b>${S.isProtein ? "Protein" : S.ntType.toUpperCase()}</b></div>
      <div class="stat"><span>Mean pairwise identity</span><b>${S.pim ? fmt(meanIdentity(S.pim), 1) + "%" : "–"}</b></div>
      <div class="stat"><span>Engine</span><b>${esc(S.engineUsed ?? "—")}</b></div>
      <div class="stat"><span>Gap fraction</span><b>${fmt(100 * (1 - occ), 1)}%</b></div>
      <div class="stat"><span>Mean conservation</span><b>${fmt(mean(S.cons.jsd), 3)}</b></div>
      <p class="note" style="margin-top:7px">${esc(S.cons.label)}</p>
      <p class="note">${esc(PID_DEFINITION.charAt(0).toUpperCase() + PID_DEFINITION.slice(1))}.</p>
    </div></details>`;
  }

  h += `<details class="card" open><summary>Colour</summary><div class="body">
    <label>Residue colour scheme</label>
    ${sel("cScheme", schemes.map((s) => [s, SCHEME_LABELS[s]] as [string, string]), v.scheme)}
    <label>Property overlay</label>${sel("cOverlay", overlays, v.overlay)}
    ${v.overlay === "charge" ? `
      <label>pH = <b id="phv">${v.pH.toFixed(1)}</b></label>
      <input type="range" id="cPH" min="0" max="14" step="0.1" value="${v.pH}">
      <label>pKa set</label>${sel("cPka", Object.keys(PKA_SETS).map((k) => [k, k] as [string, string]), v.pkaSet)}
      <div class="grad" style="background:linear-gradient(90deg,${diverging(-1)},${diverging(0)},${diverging(1)})"></div>
      <div class="legend"><span>negative</span><span>0</span><span>positive</span></div>
      <p class="note">Henderson–Hasselbalch. At pH 7.4 Asp/Glu ≈ −1, Lys/Arg ≈ +1, His only ~11% protonated.</p>` : ``}
    ${PROPERTY_SCALES[v.overlay] ? `
      <label>Smoothing window = <b>${v.window}</b> residues</label>
      <input type="range" id="cWin" min="1" max="25" step="2" value="${v.window}">
      <div class="grad" style="background:linear-gradient(90deg,${PROPERTY_SCALES[v.overlay].signed ? `${diverging(-1)},${diverging(0)},${diverging(1)}` : `${viridis(0)},${viridis(0.5)},${viridis(1)}`})"></div>
      <div class="legend"><span>${PROPERTY_SCALES[v.overlay].min}</span><span>${PROPERTY_SCALES[v.overlay].max}${PROPERTY_SCALES[v.overlay].units ?? ""}</span></div>` : ``}
    ${v.overlay === "gc" ? `
      <label>GC window = <b>${v.gcWindow}</b> bases</label>
      <input type="range" id="cGc" min="5" max="101" step="2" value="${v.gcWindow}">` : ``}
  </div></details>`;

  h += `<details class="card" open><summary>Tracks &amp; layout</summary><div class="body">
    ${chk("tCons", "Consensus row", v.showConsensus)}
    ${chk("tBar", "Conservation", v.showConservation)}
    ${chk("tOcc", "Occupancy", v.showOccupancy)}
    ${chk("tLogo", "Information content", v.showLogo)}
    <label>Cell width ${v.cellW}px</label><input type="range" id="lW" min="4" max="30" value="${v.cellW}">
    <label>Row height ${v.cellH}px</label><input type="range" id="lH" min="6" max="34" value="${v.cellH}">
    <label class="chk"><input type="checkbox" id="lWrap"${v.wrap ? " checked" : ""}> Wrap at 80 columns</label>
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
      <input type="email" id="email" placeholder="you@institution.edu" style="width:100%" value="${esc(getContactEmail())}">
      <p class="note">EMBL-EBI's free service requires a contact address. It is stored only on this device
      and sent only to EBI with your job. It is not a login.</p></div></details>`;
  }

  $("#side").innerHTML = h;
  wireSidebar();
}
const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };

function wireSidebar() {
  const v = S.view;
  const on = (id: string, ev: string, fn: (e: Event) => void) => $(`#${id}`)?.addEventListener(ev, fn);
  const redraw = () => render();
  const rebuild = () => { buildSidebar(); render(); };

  on("cScheme", "change", (e) => { v.scheme = (e.target as HTMLSelectElement).value; redraw(); });
  on("cOverlay", "change", (e) => { v.overlay = (e.target as HTMLSelectElement).value; rebuild(); });
  on("cPH", "input", (e) => {
    v.pH = +(e.target as HTMLInputElement).value;
    $("#phv").textContent = v.pH.toFixed(1);
    redraw();          // live: the whole alignment recolours as the slider moves
  });
  on("cPka", "change", (e) => { v.pkaSet = (e.target as HTMLSelectElement).value; redraw(); });
  on("cWin", "input", (e) => { v.window = +(e.target as HTMLInputElement).value; rebuild(); });
  on("cGc", "input", (e) => { v.gcWindow = +(e.target as HTMLInputElement).value; rebuild(); });
  const t = (id: string, key: keyof typeof S.view) =>
    on(id, "change", (e) => { (S.view as any)[key] = (e.target as HTMLInputElement).checked; render(); });
  t("tCons", "showConsensus"); t("tBar", "showConservation"); t("tOcc", "showOccupancy"); t("tLogo", "showLogo");
  on("lW", "input", (e) => { v.cellW = +(e.target as HTMLInputElement).value; rebuild(); });
  on("lH", "input", (e) => { v.cellH = +(e.target as HTMLInputElement).value; rebuild(); });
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
/** Remembered for this tab only — never persisted, so a new session asks again. */
let esmfoldConsent: "ask" | "always" = "ask";

function askEsmFoldConsent(req: EsmFoldConsentRequest): Promise<boolean> {
  if (esmfoldConsent === "always") return Promise.resolve(true);
  $("#consentBody").innerHTML = `
    <p class="note">No precomputed AlphaFold model was found for this sequence, so folding it
    means <b>sending it to a third party</b>. Nothing has been sent yet.</p>
    <div class="stat"><span>What is sent</span><b>${req.residues} residues, ungapped</b></div>
    <div class="stat"><span>Where</span><b>${esc(req.endpoint)}</b></div>
    <div class="stat"><span>Operated by</span><b>${esc(req.operator)}</b></div>
    <p class="note">The sequence itself leaves this machine. If it is unpublished and you would
    rather it did not, cancel: everything else in this tool works offline.</p>`;
  ($("#consentRemember") as HTMLInputElement).checked = false;
  $("#mConsent").classList.add("on");
  return new Promise<boolean>((resolve) => {
    const done = (ok: boolean) => {
      if (ok && ($("#consentRemember") as HTMLInputElement).checked) esmfoldConsent = "always";
      $("#mConsent").classList.remove("on");
      $("#bConsentYes").onclick = null; $("#bConsentNo").onclick = null;
      resolve(ok);
    };
    $("#bConsentYes").onclick = () => done(true);
    $("#bConsentNo").onclick = () => done(false);
  });
}

/* ── about / cite (AW-19) ─────────────────────────────────────────────────── */
function showAbout() {
  const row = (what: string, detail: string) =>
    `<div class="stat"><span>${esc(what)}</span><b style="font-weight:500;text-align:right">${esc(detail)}</b></div>`;
  $("#aboutBody").innerHTML =
    `<p class="note">Everything this tool invokes, with the version it actually runs, so a
     Methods section can be written from it.</p>` +
    row("Tier 1 aligner", BIOMSA_CITATION) +
    row("Tier 2 aligners", "kalign 3.3.1 / MUSCLE 3.8.1551 via biowasm + Aioli, self-hosted WASM (GPL — invoked, not linked)") +
    row("Tier 3 aligners", "EMBL-EBI Job Dispatcher (Clustal Omega, MAFFT, T-Coffee) — only when you choose one") +
    row("Conservation", "Jensen-Shannon divergence, Capra & Singh (2007) Bioinformatics 23:1875-82, with Henikoff & Henikoff (1994) position-based weighting") +
    row("Superposition", "Kabsch/Horn quaternion fit; TM-score after Zhang & Skolnick (2004)") +
    row("3D viewer", THREE_DMOL_CITATION) +
    row("Structure data", "AlphaFold DB (Jumper et al. 2021; Varadi et al. 2024) and ESM Atlas / ESMFold (Lin et al. 2023) — both CC-BY-4.0, © Meta Platforms for ESM output") +
    row("Sequence data", "UniProt / UniParc (CC-BY-4.0) when you look up an accession") +
    `<p class="note" style="margin-top:8px">${esc(PID_DEFINITION.charAt(0).toUpperCase() + PID_DEFINITION.slice(1))}. ` +
    `This tool contains no machine-learning model and makes no model calls.</p>`;
  $("#mAbout").classList.add("on");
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

async function showStructure() {
  if (!S.map || !S.cons) return;
  const btn = $<HTMLButtonElement>("#sFold"); btn.disabled = true;
  const info = $("#sinfo");
  try {
    panel ??= new StructurePanel($("#sview"));
    panel.consent = askEsmFoldConsent;
    panel.colorMode = ($("#sColor") as HTMLSelectElement).value as any;
    const st = await panel.show(structRowA, S.rows[structRowA].id, S.map.ungapped[structRowA],
      S.cons.jsd, S.map, (m) => (info.innerHTML = `<div class="note">${esc(m)}</div>`));
    const afdb = st.source === "afdb";
    info.innerHTML =
      `<div class="pair"><b>${esc(S.rows[structRowA].id.slice(0, 44))}</b></div><div class="chips">` +
      `<span class="chip"><b>${esc(afdb ? st.meta.entryId ?? "AlphaFold" : "ESMFold v1")}</b><i>${afdb ? "AlphaFold DB · precomputed" : "predicted on demand"}</i></span>` +
      (afdb && st.meta.meanPlddt != null ? `<span class="chip ${st.meta.meanPlddt >= 70 ? "good" : "warn"}"><b>${fmt(st.meta.meanPlddt, 1)}</b><i>mean pLDDT</i></span>` : ``) +
      `<span class="chip"><b>${S.map.seqLen(structRowA)}</b><i>residues</i></span>` +
      (st.offset ? `<span class="chip"><b>+${st.offset}</b><i>numbering offset</i></span>` : ``) +
      `</div><div class="note">${afdb ? "Precomputed AlphaFold model." :
        "<b>Single-sequence prediction with no MSA</b> — less reliable than AlphaFold for families with few homologues."}
        Click a column in the alignment to highlight that residue.
        <span style="opacity:.75">Data ${afdb ? "AlphaFold DB" : "ESM Atlas"}, CC-BY-4.0.</span></div>`;
  } catch (e) { info.innerHTML = `<div class="note" style="color:var(--danger)">⚠ ${esc((e as Error).message)}</div>`; }
  finally { btn.disabled = false; }
}

async function compareStructures() {
  if (!S.map || !S.cons) return;
  const btn = $<HTMLButtonElement>("#sCompare"); btn.disabled = true;
  const info = $("#sinfo");
  try {
    panel ??= new StructurePanel($("#sview"));
    panel.consent = askEsmFoldConsent;
    panel.colorMode = ($("#sColor") as HTMLSelectElement).value as any;
    const r = await panel.compare(
      structRowA, S.rows[structRowA].id, S.map.ungapped[structRowA],
      structRowB, S.rows[structRowB].id, S.map.ungapped[structRowB],
      S.cons.jsd, S.map, (m) => (info.innerHTML = `<div class="note">${esc(m)}</div>`));
    const pid = S.pim ? fmt(S.pim[structRowA][structRowB], 1) + "%" : "–";
    info.innerHTML =
      `<div class="pair"><b>${esc(S.rows[r.rowA].id.slice(0, 30))}</b><span class="vs">vs</span><b>${esc(S.rows[r.rowB].id.slice(0, 30))}</b></div>` +
      `<div class="chips">` +
      `<span class="chip"><b>${fmt(r.rmsd, 2)} Å</b><i>RMSD</i></span>` +
      `<span class="chip ${r.tm >= 0.5 ? "good" : "warn"}"><b>${fmt(r.tm, 3)}</b><i>TM-score, normalised by ${esc(S.rows[r.rowA].id.slice(0, 18))} · ${esc(r.verdict)}</i></span>` +
      `<span class="chip"><b>${fmt(r.tmByB, 3)}</b><i>TM-score, normalised by ${esc(S.rows[r.rowB].id.slice(0, 18))}</i></span>` +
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
  } catch (e) { info.innerHTML = `<div class="note" style="color:var(--danger)">⚠ ${esc((e as Error).message)}</div>`; }
  finally { btn.disabled = false; }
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

/** Provenance every text export carries: what made this alignment, and with what. */
function exportHeader(): string {
  const engine = S.engineUsed ?? (S.aligned ? "loaded pre-aligned; not aligned by this tool" : "not aligned");
  return `# MSA Alignment Workbench — ${S.name}\n` +
    `# alignment engine: ${engine}\n` +
    (S.engineUsed === BIOMSA_LABEL ? `# ${biomsaProvenance(S.isProtein)}\n` : "") +
    `# ${PID_DEFINITION}\n`;
}

/** Figures always export on a light theme — a white background is what a paper wants. */
const exportFigure = () => alignmentToSVG(S.rows, figureOptions("light"));

async function doExport(kind: string) {
  if (!S.map || !S.cons) return setStatus("Align something first.", "err");
  try {
    if (kind === "svg") { const f = exportFigure(); download(`${S.name}.svg`, f.svg, "image/svg+xml;charset=utf-8");
      setStatus("Downloaded SVG — text stays editable in Illustrator / Inkscape.", "ok"); }
    else if (kind === "png") {
      const dpi = +($("#pngDpi") as HTMLSelectElement).value;
      setStatus("Rendering PNG…");
      const f = exportFigure();
      // Name and announce the resolution actually produced, not the one asked for (AW-18).
      const png = await svgToPngBlob(f.svg, f.width, f.height, dpi);
      download(`${S.name}_${png.dpi}dpi.png`, png.blob);
      setStatus(png.capped
        ? `Downloaded PNG at ${png.dpi} dpi — capped below the ${dpi} dpi you asked for to stay ` +
          `under the browser's maximum canvas dimension. Export SVG for full resolution.`
        : `Downloaded PNG at ${png.dpi} dpi.`, png.capped ? "err" : "ok");
    }
    else if (kind === "fasta") download(`${S.name}.fasta`, toFasta(S.rows));
    else if (kind === "clustal") download(`${S.name}.aln`, toClustal(S.rows, exportHeader()));
    else if (kind === "phylip") {
      const { text, collisions } = toPhylipChecked(S.rows);
      download(`${S.name}.phy`, text);
      if (collisions.length)
        return setStatus(`Downloaded — but Phylip's 10-character name limit made ` +
          `${collisions.map((g) => g.join(" / ")).join("; ")} indistinguishable.`, "err");
    }
    else if (kind === "csv") {
      const alpha = S.isProtein ? 20 : 4;
      let csv = exportHeader() + `# ${S.cons.label}\ncolumn,occupancy,entropy_bits,entropy_conservation,jsd,information_bits\n`;
      for (let c = 0; c < S.map.length; c++)
        csv += [c + 1, S.cons.occupancy[c].toFixed(4), S.cons.entropy[c].toFixed(4),
                S.cons.entropyConservation[c].toFixed(4), S.cons.jsd[c].toFixed(4),
                informationContent(S.cons.composition[c], alpha).toFixed(4)].join(",") + "\n";
      download(`${S.name}_columns.csv`, csv, "text/csv");
    }
    else if (kind === "pim") {
      if (!S.pim) return setStatus("Identity matrix not computed (over 400 sequences).", "err");
      let csv = exportHeader() + "sequence," + S.rows.map((r) => csvField(r.id)).join(",") + "\n";
      S.pim.forEach((row, i) => (csv += csvField(S.rows[i].id) + "," + row.map((x) => x.toFixed(2)).join(",") + "\n"));
      download(`${S.name}_identity.csv`, csv, "text/csv");
    }
    else if (kind === "proj") {
      download(`${S.name}.msaproj.json`, JSON.stringify({
        schemaVersion: 1, tool: "MSA Alignment Workbench", created: new Date().toISOString(),
        isProtein: S.isProtein, ntType: S.ntType, aligned: S.aligned, name: S.name,
        engine: S.engineUsed, pidDefinition: PID_DEFINITION, citations: [BIOMSA_CITATION],
        sequences: S.rows, view: S.view,
      }, null, 1), "application/json");
    }
    if (["fasta", "clustal", "phylip", "csv", "pim", "proj"].includes(kind)) setStatus("Downloaded.", "ok");
  } catch (e) { setStatus((e as Error).message, "err"); }
}

/* ── loading ──────────────────────────────────────────────────────────────── */
function load(text: string, name = "alignment") {
  const { rows, warnings } = parseAnyChecked(text);
  if (!rows.length) return setStatus("No sequences found in that input.", "err");
  S.rows = rows;
  S.engineUsed = null;
  S.name = name.replace(/\.[^.]+$/, "");
  const a = detectAlphabet(rows);
  S.isProtein = a.isProtein; S.ntType = a.ntType;
  S.view.scheme = a.isProtein ? "clustal" : "nucleotide";
  S.view.overlay = "none";
  const lens = new Set(rows.map((r) => r.seq.length));
  S.aligned = lens.size === 1;
  recompute();
  panel?.clear();
  refreshStructRows();
  const st = inputStats(rows.map((r) => r.seq), S.isProtein);
  const rec = recommendAligner(st);
  const map: Record<string, string> = { builtin: "builtin", kalign: "wasm:kalign", muscle: "wasm:muscle",
    "ebi-clustalo": "ebi:clustalo", "ebi-mafft": "ebi:mafft", "ebi-tcoffee": "ebi:tcoffee" };
  ($("#engine") as HTMLSelectElement).value = map[rec.engine] ?? "builtin";
  onEngineChange();
  buildSidebar(); render(); updatePill();
  const loaded = S.aligned
    ? `Loaded ${rows.length} sequences — already aligned (${S.map!.length} columns).`
    : `Loaded ${rows.length} sequences (mean length ${Math.round(st.meanLength)}) — press Align.`;
  // Silent data corruption is the thing this tool most needs not to do: say what was
  // dropped, duplicated or padded rather than quietly fixing it up (AW-14).
  setStatus(warnings.length ? `${loaded} ⚠ ${warnings.map((w) => w.message).join(" ")}` : loaded,
            warnings.length ? "err" : "ok");
}

/* ── wiring ───────────────────────────────────────────────────────────────── */
populateEngines();
buildSidebar();
render();

$("#bLoad").onclick = () => $("#mLoad").classList.add("on");
$("#bLoadCancel").onclick = () => $("#mLoad").classList.remove("on");
$("#bLoadGo").onclick = () => {
  const t = ($("#taSeq") as HTMLTextAreaElement).value.trim();
  if (t) { load(t, "pasted"); $("#mLoad").classList.remove("on"); }
  else setStatus("Paste some FASTA first.", "err");
};
$("#fSeq").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) { load(await f.text(), f.name); $("#mLoad").classList.remove("on"); }
  (e.target as HTMLInputElement).value = "";
};
$("#bExample").onclick = () => load(EXAMPLES[0].data, EXAMPLES[0].id);
$("#bAlign").onclick = runAlignment;
$("#bExport").onclick = () => { if (!S.map) return setStatus("Nothing to export yet.", "err"); $("#mExport").classList.add("on"); };
$("#bExportClose").onclick = () => $("#mExport").classList.remove("on");
$("#mExport").addEventListener("click", (e) => {
  const k = (e.target as HTMLElement).getAttribute("data-x");
  if (k) doExport(k);
});
$("#fProj").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    const p = JSON.parse(await f.text());
    if (!p.sequences) throw new Error("Not a project file.");
    S.rows = p.sequences; S.isProtein = p.isProtein ?? true; S.ntType = p.ntType ?? "dna";
    S.aligned = !!p.aligned; S.name = p.name ?? "project";
    Object.assign(S.view, p.view ?? {});
    recompute(); refreshStructRows(); buildSidebar(); render(); updatePill();
    $("#mExport").classList.remove("on");
    setStatus(`Project loaded (schema v${p.schemaVersion ?? 1}).`, "ok");
  } catch (err) { setStatus(`Could not load project: ${(err as Error).message}`, "err"); }
  (e.target as HTMLInputElement).value = "";
};
$("#bAbout").onclick = showAbout;
$("#bAboutClose").onclick = () => $("#mAbout").classList.remove("on");
$("#bTheme").onclick = () => {
  const cur = document.documentElement.dataset.theme;
  document.documentElement.dataset.theme =
    cur === "dark" ? "light" : cur === "light" ? "dark" : matchMedia("(prefers-color-scheme: dark)").matches ? "light" : "dark";
  render();
};
$("#bStruct").onclick = () => {
  if (!S.map) return setStatus("Load and align sequences first.", "err");
  if (!S.isProtein) return setStatus("3D structures apply to protein sequences, not nucleotides.", "err");
  $("#struct").classList.toggle("on");
};
$("#sClose").onclick = () => $("#struct").classList.remove("on");
$("#sBig").onclick = () => { $("#struct").classList.toggle("tall"); setTimeout(() => panel?.resize(), 60); };
$("#sRow").onchange = (e) => (structRowA = +(e.target as HTMLSelectElement).value);
$("#sRow2").onchange = (e) => (structRowB = +(e.target as HTMLSelectElement).value);
$("#sColor").onchange = (e) => {
  if (!panel || !S.map || !S.cons) return;
  panel.colorMode = (e.target as HTMLSelectElement).value as any;
  panel.paint(S.cons.jsd, S.map);
};
$("#sFold").onclick = showStructure;
$("#sCompare").onclick = compareStructures;

["dragover", "drop"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
document.addEventListener("drop", async (e) => {
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) load(await f.text(), f.name);
});

setStatus("Ready. Press Example to try it, or Load data… to paste your own.");
