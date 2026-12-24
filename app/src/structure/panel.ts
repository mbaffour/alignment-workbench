/**
 * 3D structure panel (SOUL.md §14).
 *
 * Wires together the pieces that already exist and are tested:
 *   fold.ts    — AlphaFold DB lookup, else ESMFold prediction
 *   kabsch.ts  — superposition, TM-score, PDB coordinate transforms
 *   coordmap   — turns shared alignment columns into matched residue pairs
 *
 * The viewer itself is 3Dmol.js (Rego & Koes 2015), **bundled from npm** and lazy-loaded
 * as its own chunk only when the user opens the panel, so nobody pays for it otherwise
 * and no third-party CDN is contacted (AW-7). It used to be fetched from jsDelivr while
 * the README's privacy table promised local-only assets; a privacy table is the one
 * document that has to be exactly true, so the code moved to match it rather than the
 * other way round.
 *
 * Mol* is the richer engine but its superposition API is bundler-only and heavyweight;
 * since we own the superposition maths in kabsch.ts (and test it against known
 * rotations), 3Dmol is the lighter, proven choice for display.
 */

import type { CoordMap } from "../coords/coordmap";
import { foldSequence, plddtByResidue, requireModelOffset, type ConsentFn, type FoldResult } from "./fold";
import {
  superposePairs, applyTransform, tmScoreBothWays, interpretTmScore,
  caCoordinates, transformPdb, type Vec3,
} from "./kabsch";
import { viridis, diverging } from "../render/colors";

/** Residues below this model confidence are left out of the fit — disordered tails are floppy. */
export const PLDDT_CUTOFF = 70;

export interface LoadedStructure extends FoldResult {
  row: number;
  /** model residue numbering minus our ungapped index */
  offset: number;
}

export interface ComparisonResult {
  rmsd: number;
  /**
   * TM-score normalised by the reference chain's length. A lower bound on TM-align's
   * number, not TM-align itself: the superposition is a least-squares fit to the columns
   * the *alignment* pairs up, not the fit that maximises TM-score (AW-15).
   */
  tm: number;
  /** The other asymmetric normalisation, by the comparison chain's length. */
  tmByB: number;
  pairs: number;
  excluded: number;
  /** column → Cα deviation in Å after superposition */
  deviation: Map<number, number>;
  maxDeviation: number;
  rowA: number;
  rowB: number;
  verdict: string;
}

export type StructureColorMode = "conservation" | "plddt" | "deviation" | "plain";

let viewerLib: any = null;

/**
 * Load the bundled viewer. The dynamic import is what keeps it out of the initial
 * payload; it resolves from this origin, so it works offline and behind a firewall.
 */
async function load3Dmol(): Promise<any> {
  if (viewerLib) return viewerLib;
  const mod: any = await import("3dmol/build/3Dmol-min.js");
  const lib = mod?.default ?? mod ?? (globalThis as any).$3Dmol;
  if (!lib?.createViewer) throw new Error("The bundled 3D viewer failed to initialise.");
  return (viewerLib = lib);
}

/** Credit line for the viewer, shown in the About panel and any structure export. */
export const THREE_DMOL_CITATION =
  "3Dmol.js 2.4.2 (N. Rego & D. Koes, Bioinformatics 2015) — bundled, BSD-3-Clause";

/**
 * A structure arrived after the alignment it was asked for had been replaced. Thrown
 * instead of showing it: the panel would label the old sequence's model with a new name.
 */
export class SupersededError extends Error {
  constructor() {
    super("The alignment changed while the structure was loading, so that structure was discarded. Ask for it again.");
    this.name = "SupersededError";
  }
}

/**
 * The panel owns the viewer, the loaded structures and the comparison result.
 * It deliberately keeps no reference to the app's UI — callers pass in what it needs
 * and read state back, so this module stays testable and replaceable.
 */
export class StructurePanel {
  private viewer: any = null;
  primary: LoadedStructure | null = null;
  secondary: LoadedStructure | null = null;
  comparison: ComparisonResult | null = null;
  colorMode: StructureColorMode = "conservation";
  /** Asked before any sequence is POSTed to ESMFold (AW-9). */
  consent: ConsentFn | undefined;

  /** Counts requests and clears; a request that is no longer the latest must not draw. */
  private epoch = 0;

  constructor(private container: HTMLElement) {}

  /** Start a request. The returned check throws once something newer has replaced it. */
  private begin(): () => void {
    const mine = ++this.epoch;
    return () => { if (mine !== this.epoch) throw new SupersededError(); };
  }

  /** Fetch or predict a structure for one alignment row and display it alone. */
  async show(
    row: number,
    id: string,
    ungappedSeq: string,
    conservation: Float32Array,
    map: CoordMap,
    onProgress?: (m: string) => void
  ): Promise<LoadedStructure> {
    const check = this.begin();
    const $3Dmol = await load3Dmol();
    check();
    const res = await foldSequence(id, ungappedSeq, (m) => { check(); onProgress?.(m); }, this.askWhileCurrent(check));
    check();
    const st: LoadedStructure = {
      ...res,
      row,
      offset: requireModelOffset(res, ungappedSeq, id),
    };
    this.primary = st;
    this.secondary = null;
    this.comparison = null;

    if (!this.viewer) this.viewer = $3Dmol.createViewer(this.container, { backgroundColor: "white" });
    this.viewer.clear();
    this.viewer.addModel(st.pdbText, "pdb");
    this.paint(conservation, map);
    this.viewer.zoomTo();
    this.viewer.render();
    return st;
  }

  /** Never let a request that has been replaced go on to send a sequence. */
  private askWhileCurrent(check: () => void): ConsentFn | undefined {
    const ask = this.consent;
    if (!ask) return undefined;
    return async (req) => {
      check();
      const ok = await ask(req);
      check();
      return ok;
    };
  }

  /**
   * Superpose a second structure onto the first USING SHARED ALIGNMENT COLUMNS.
   *
   * This is what makes the number meaningful inside an MSA tool: the residue pairs come
   * from columns the user's own alignment pairs up, so the RMSD answers "how well do
   * these agree over this alignment?" — not "what is the best fit an algorithm can find?"
   */
  async compare(
    rowA: number, idA: string, seqA: string,
    rowB: number, idB: string, seqB: string,
    conservation: Float32Array,
    map: CoordMap,
    onProgress?: (m: string) => void
  ): Promise<ComparisonResult> {
    if (rowA === rowB) throw new Error("Pick two different sequences to compare.");
    const check = this.begin();
    const consent = this.askWhileCurrent(check);
    const progress = (m: string) => { check(); onProgress?.(m); };
    const $3Dmol = await load3Dmol();
    check();

    let ref = this.primary;
    if (!ref || ref.row !== rowA) {
      const r = await foldSequence(idA, seqA, (m) => progress(`Reference: ${m}`), consent);
      check();
      ref = { ...r, row: rowA, offset: requireModelOffset(r, seqA, idA) };
    }
    const r2 = await foldSequence(idB, seqB, (m) => progress(`Comparison: ${m}`), consent);
    check();
    const mob: LoadedStructure = { ...r2, row: rowB, offset: requireModelOffset(r2, seqB, idB) };

    onProgress?.("Superposing on shared alignment columns…");
    const caA = caCoordinates(ref.pdbText);
    const caB = caCoordinates(mob.pdbText);
    const plA = plddtByResidue(ref.pdbText, ref.plddtScale);
    const plB = plddtByResidue(mob.pdbText, mob.plddtScale);

    const cols: number[] = [];
    const ptsA: Vec3[] = [];
    const ptsB: Vec3[] = [];
    let excluded = 0;

    for (let c = 0; c < map.length; c++) {
      const pa = map.posAt(rowA, c);
      const pb = map.posAt(rowB, c);
      if (pa < 0 || pb < 0) continue;                     // not a shared column
      const ra = pa + 1 + ref.offset;
      const rb = pb + 1 + mob.offset;
      const A = caA.get(ra), B = caB.get(rb);
      if (!A || !B) continue;                             // residue absent from a model
      const qa = plA.get(ra), qb = plB.get(rb);
      if ((qa != null && qa < PLDDT_CUTOFF) || (qb != null && qb < PLDDT_CUTOFF)) { excluded++; continue; }
      cols.push(c); ptsA.push(A); ptsB.push(B);
    }
    if (cols.length < 3)
      throw new Error(`Only ${cols.length} usable shared columns between these sequences — not enough to superpose.`);

    const sup = superposePairs(ptsB, ptsA);
    const fitted = ptsB.map((p) => applyTransform(p, sup.rotation, sup.translation));
    const tms = tmScoreBothWays(fitted, ptsA, map.seqLen(rowA), map.seqLen(rowB));

    const deviation = new Map<number, number>();
    let maxDeviation = 0;
    for (let i = 0; i < cols.length; i++) {
      const d = Math.hypot(fitted[i][0] - ptsA[i][0], fitted[i][1] - ptsA[i][1], fitted[i][2] - ptsA[i][2]);
      deviation.set(cols[i], d);
      if (d > maxDeviation) maxDeviation = d;
    }

    mob.pdbText = transformPdb(mob.pdbText, sup.rotation, sup.translation);
    this.primary = ref;
    this.secondary = mob;
    this.comparison = {
      rmsd: sup.rmsd, tm: tms.byA, tmByB: tms.byB, pairs: sup.pairs, excluded,
      deviation, maxDeviation: maxDeviation || 1, rowA, rowB,
      verdict: interpretTmScore(tms.byA),
    };

    if (!this.viewer) this.viewer = $3Dmol.createViewer(this.container, { backgroundColor: "white" });
    this.viewer.clear();
    this.viewer.addModel(ref.pdbText, "pdb");
    this.viewer.addModel(mob.pdbText, "pdb");
    this.paint(conservation, map);
    this.viewer.zoomTo();
    this.viewer.render();
    return this.comparison;
  }

  /** Re-colour every loaded model under the current mode. */
  paint(conservation: Float32Array, map: CoordMap): void {
    if (!this.viewer || !this.primary) return;
    const loaded = [this.primary, this.secondary].filter(Boolean) as LoadedStructure[];
    loaded.forEach((st, i) => {
      this.viewer.setStyle({ model: i }, { cartoon: { colorfunc: this.colorFn(st, conservation, map, i) } });
    });
    this.viewer.render();
  }

  private colorFn(st: LoadedStructure, conservation: Float32Array, map: CoordMap, index: number) {
    const mode = this.colorMode;
    const scale = st.plddtScale;
    if (mode === "plddt")
      return (atom: any) => {
        const v = (atom.b ?? 0) * (scale === 1 ? 100 : 1); // ESMFold writes pLDDT on 0–1
        return v > 90 ? "#0053d6" : v > 70 ? "#65cbf3" : v > 50 ? "#ffdb13" : "#ff7d45";
      };
    if (mode === "conservation")
      return (atom: any) => {
        const c = map.colAt(st.row, atom.resi - 1 - st.offset);
        return c < 0 ? "#cccccc" : viridis(conservation[c] ?? 0);
      };
    if (mode === "deviation" && this.comparison) {
      const { deviation, maxDeviation } = this.comparison;
      return (atom: any) => {
        const c = map.colAt(st.row, atom.resi - 1 - st.offset);
        const d = deviation.get(c);
        return d == null ? "#9aa0a6" : diverging(Math.min(1, d / maxDeviation));
      };
    }
    return () => (index === 0 ? "#7aa2f7" : "#f0a868");
  }

  /** Click a column → highlight that residue on every model that contains it. */
  highlight(col: number, conservation: Float32Array, map: CoordMap): void {
    if (!this.viewer || !this.primary) return;
    this.paint(conservation, map);
    const loaded = [this.primary, this.secondary].filter(Boolean) as LoadedStructure[];
    loaded.forEach((st, i) => {
      const p = map.posAt(st.row, col);
      if (p < 0) return;
      const resi = p + 1 + st.offset;
      this.viewer.setStyle({ model: i, resi }, { cartoon: { color: "#e11d48" }, stick: { color: "#e11d48", radius: 0.25 } });
    });
    this.viewer.render();
  }

  resize(): void {
    if (!this.viewer) return;
    this.viewer.resize();
    this.viewer.render();
  }

  clear(): void {
    this.epoch++; // anything still loading belongs to the previous alignment
    this.primary = null;
    this.secondary = null;
    this.comparison = null;
    if (this.viewer) { this.viewer.clear(); this.viewer.render(); }
  }
}
