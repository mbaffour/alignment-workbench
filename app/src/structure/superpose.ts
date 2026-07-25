/**
 * MSA-column-driven superposition (SOUL.md §14.5).
 *
 * The differentiator. Mol*'s `superpose()` pairs atoms **by ordinal position** — it walks
 * each Loci's element list in order and truncates to the shorter one. That is usually a
 * footgun, but for an MSA tool it is exactly what we want: build each Loci from the CA
 * atoms occupying SHARED ALIGNMENT COLUMNS, in column order, and the resulting RMSD is
 * computed over precisely the columns the user is looking at.
 *
 * ⚠ If you do NOT pre-match the residues, superpose() silently truncates and returns a
 * meaningless number. Always feed matched Loci.
 *
 * `tmAlign()` gives the honest second opinion: a structure-derived correspondence that
 * ignores our alignment entirely. Rendering the two against each other is the most
 * informative view in the app — where they disagree is where the alignment is wrong.
 *
 * Mol* is loaded through a dynamic import so users who never open the structure panel
 * do not pay its ~5 MB.
 */

import type { CoordMap } from "../coords/coordmap";

export interface StructureRef {
  /** alignment row this structure belongs to */
  row: number;
  /** model residue numbering offset vs our ungapped index (see fold.modelOffset) */
  offset: number;
  /** Mol* structure reference (opaque here) */
  structure: any;
  plddtScale: 1 | 100;
  /** residue number → pLDDT (already rescaled to 0–100) */
  plddt?: Map<number, number>;
  label: string;
}

export interface SuperposeResult {
  rmsd: number;
  /** number of column-matched residue pairs actually used in the fit */
  pairsUsed: number;
  /** residues dropped because their confidence was below the cutoff */
  excludedLowConfidence: number;
  /** the columns the fit was computed over */
  columns: number[];
  transform: any;
  label: string;
}

export interface TmAlignResult {
  tmScoreA: number;
  tmScoreB: number;
  rmsd: number;
  alignedLength: number;
  sequenceIdentity: number;
  /** structure-derived correspondence, index arrays into each chain */
  alignmentA: number[];
  alignmentB: number[];
  interpretation: string;
}

export const DEFAULT_PLDDT_CUTOFF = 70;

/**
 * Columns where BOTH rows have a residue and both have a structure residue we can use.
 * Optionally drops residues whose model confidence is below `plddtCutoff` — disordered
 * tails are floppy and will wreck an otherwise good RMSD.
 */
export function sharedColumns(
  map: CoordMap,
  a: StructureRef,
  b: StructureRef,
  plddtCutoff: number | null = DEFAULT_PLDDT_CUTOFF
): { columns: number[]; resiA: number[]; resiB: number[]; excluded: number } {
  const columns: number[] = [];
  const resiA: number[] = [];
  const resiB: number[] = [];
  let excluded = 0;

  for (let c = 0; c < map.length; c++) {
    const pa = map.posAt(a.row, c);
    const pb = map.posAt(b.row, c);
    if (pa < 0 || pb < 0) continue; // gap in either row — not a shared column

    const ra = pa + 1 + a.offset; // model residue numbers are 1-based
    const rb = pb + 1 + b.offset;

    if (plddtCutoff != null) {
      const ca = a.plddt?.get(ra);
      const cb = b.plddt?.get(rb);
      if ((ca != null && ca < plddtCutoff) || (cb != null && cb < plddtCutoff)) {
        excluded++;
        continue;
      }
    }
    columns.push(c);
    resiA.push(ra);
    resiB.push(rb);
  }
  return { columns, resiA, resiB, excluded };
}

/** Human-readable reading of a TM-score. */
export function interpretTmScore(tm: number): string {
  if (tm >= 0.5) return `TM-score ${tm.toFixed(3)} — same fold (>0.5).`;
  if (tm >= 0.3) return `TM-score ${tm.toFixed(3)} — possible but unconvincing similarity.`;
  return `TM-score ${tm.toFixed(3)} — no more similar than a random pair (~0.17).`;
}

/**
 * Superpose `b` onto `a` using the shared MSA columns.
 * Returns an RMSD computed over exactly those columns.
 */
export async function superposeByColumns(
  map: CoordMap,
  a: StructureRef,
  b: StructureRef,
  plddtCutoff: number | null = DEFAULT_PLDDT_CUTOFF
): Promise<SuperposeResult> {
  const { superpose } = await import("molstar/lib/mol-model/structure/structure/util/superposition");
  const { StructureElement, StructureProperties } = await import("molstar/lib/mol-model/structure");

  const shared = sharedColumns(map, a, b, plddtCutoff);
  if (shared.columns.length < 3)
    throw new Error(
      `Only ${shared.columns.length} usable shared columns between these two rows — ` +
        `not enough to superpose. Try lowering the confidence cutoff or aligning the rows better.`
    );

  const lociA = await caLociForResidues(StructureElement, StructureProperties, a.structure, shared.resiA);
  const lociB = await caLociForResidues(StructureElement, StructureProperties, b.structure, shared.resiB);

  // superpose() pairs BY ORDINAL — both Loci are built in column order, so pair i in one
  // corresponds to pair i in the other by construction.
  const [result] = superpose([lociA, lociB]);

  return {
    rmsd: result.rmsd,
    pairsUsed: shared.columns.length,
    excludedLowConfidence: shared.excluded,
    columns: shared.columns,
    transform: result.bTransform,
    label:
      `RMSD ${result.rmsd.toFixed(2)} Å over ${shared.columns.length} column-matched Cα pairs` +
      (shared.excluded ? ` (${shared.excluded} excluded, pLDDT < ${plddtCutoff})` : ""),
  };
}

/**
 * Build a Loci of CA atoms for the given residue numbers, IN THE ORDER GIVEN.
 * Order is load-bearing: it is what makes the ordinal pairing correspond to columns.
 */
async function caLociForResidues(
  StructureElement: any,
  StructureProperties: any,
  structure: any,
  resi: number[]
): Promise<any> {
  const { OrderedSet } = await import("molstar/lib/mol-data/int");
  const wanted = new Map(resi.map((r, i) => [r, i]));
  const slots: any[] = new Array(resi.length);

  for (const unit of structure.units) {
    const { elements } = unit;
    const loc = StructureElement.Location.create(structure, unit, 0);
    for (let i = 0; i < elements.length; i++) {
      loc.element = elements[i];
      if (StructureProperties.atom.label_atom_id(loc) !== "CA") continue;
      const seqId = StructureProperties.residue.label_seq_id(loc);
      const slot = wanted.get(seqId);
      if (slot === undefined) continue;
      slots[slot] = { unit, element: elements[i] };
    }
  }

  const byUnit = new Map<any, number[]>();
  for (const s of slots) {
    if (!s) continue; // residue absent from the model
    if (!byUnit.has(s.unit)) byUnit.set(s.unit, []);
    byUnit.get(s.unit)!.push(s.element);
  }

  return StructureElement.Loci(
    structure,
    [...byUnit.entries()].map(([unit, els]) => ({
      unit,
      indices: OrderedSet.ofSortedArray(Int32Array.from(els).sort((x, y) => x - y)),
    }))
  );
}

/**
 * Structure-only alignment — the second opinion. Mol* ships a native TypeScript
 * TM-align (v5.5+), so this needs no service and no WASM.
 */
export async function tmAlignStructures(a: any, b: any): Promise<TmAlignResult> {
  const { tmAlign } = await import("molstar/lib/mol-model/structure/structure/util/tm-align");
  const r: any = tmAlign(a, b);
  return {
    tmScoreA: r.tmScoreA,
    tmScoreB: r.tmScoreB,
    rmsd: r.rmsd,
    alignedLength: r.alignedLength,
    sequenceIdentity: r.sequenceIdentity,
    alignmentA: Array.from(r.alignmentA ?? []),
    alignmentB: Array.from(r.alignmentB ?? []),
    interpretation: interpretTmScore(Math.max(r.tmScoreA, r.tmScoreB)),
  };
}

/**
 * Compare what the SEQUENCE alignment says to what the STRUCTURES say.
 * Returns, per shared column, whether the structural correspondence agrees.
 * This drives the "correspondence track" — the disagreements are the interesting part.
 */
export function correspondenceTrack(
  map: CoordMap,
  a: StructureRef,
  b: StructureRef,
  tm: TmAlignResult
): { column: number; agrees: boolean }[] {
  // structural partner of each residue index in chain A
  const partner = new Map<number, number>();
  for (let i = 0; i < tm.alignmentA.length; i++) {
    const ia = tm.alignmentA[i];
    const ib = tm.alignmentB[i];
    if (ia >= 0 && ib >= 0) partner.set(ia, ib);
  }

  const out: { column: number; agrees: boolean }[] = [];
  for (let c = 0; c < map.length; c++) {
    const pa = map.posAt(a.row, c);
    const pb = map.posAt(b.row, c);
    if (pa < 0 || pb < 0) continue;
    out.push({ column: c, agrees: partner.get(pa) === pb });
  }
  return out;
}

/**
 * Per-column Cα deviation after superposition — the payoff colouring mode.
 * Conservation says "the sequences agree here"; this says "but the backbones don't".
 */
export function columnDeviations(
  coordsA: Map<number, [number, number, number]>,
  coordsB: Map<number, [number, number, number]>,
  shared: { columns: number[]; resiA: number[]; resiB: number[] }
): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0; i < shared.columns.length; i++) {
    const pa = coordsA.get(shared.resiA[i]);
    const pb = coordsB.get(shared.resiB[i]);
    if (!pa || !pb) continue;
    const dx = pa[0] - pb[0],
      dy = pa[1] - pb[1],
      dz = pa[2] - pb[2];
    out.set(shared.columns[i], Math.sqrt(dx * dx + dy * dy + dz * dz));
  }
  return out;
}

/** Cα coordinates keyed by residue number, parsed from PDB text. */
export function caCoordinates(pdbText: string): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>();
  for (const line of pdbText.split("\n")) {
    if (!line.startsWith("ATOM")) continue;
    if (line.slice(12, 16).trim() !== "CA") continue;
    const resi = parseInt(line.slice(22, 26).trim(), 10);
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if (Number.isFinite(resi)) out.set(resi, [x, y, z]);
  }
  return out;
}
