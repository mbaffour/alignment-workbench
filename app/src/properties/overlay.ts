/**
 * Property overlays: per-row values projected onto alignment columns.
 *
 * Computed in ungapped space and mapped through the coordinate map, so a sliding window is
 * never diluted by gaps. The label carries every setting that changes the numbers.
 */
import type { CoordMap } from "../coords/coordmap";
import { PKA_SETS, PROPERTY_SCALES, gcContent, residueCharge, windowedScale } from "./scales";

export interface OverlaySettings {
  overlay: string;
  pH: number;
  pkaSet: string;
  window: number;
  gcWindow: number;
}

export interface Overlay {
  values: (Float64Array | null)[];
  signed: boolean;
  min: number;
  max: number;
  label: string;
  units?: string;
}

/** The smoothing window a scale starts with; the current one is kept for other overlays. */
export const defaultWindowFor = (overlay: string, current: number): number =>
  PROPERTY_SCALES[overlay]?.defaultWindow ?? current;

export function overlayFor(map: CoordMap, v: OverlaySettings): Overlay | null {
  /** NaN marks gaps and residues the property has no value for. */
  const project = (perResidue: (seq: string) => ArrayLike<number>) =>
    map.ungapped.map((seq, r) => {
      const vals = perResidue(seq);
      const arr = new Float64Array(map.length).fill(NaN);
      const cols = map.posToCol[r];
      for (let p = 0; p < cols.length; p++) arr[cols[p]] = vals[p];
      return arr;
    });

  if (v.overlay === "charge") {
    const set = PKA_SETS[v.pkaSet];
    const cache: Record<string, number> = {};
    const q = (r: string) => (cache[r] ??= residueCharge(r.toUpperCase(), v.pH, set));
    return {
      values: project((s) => Array.from(s, q)), signed: true, min: -1, max: 1,
      label: `Side-chain charge at pH ${v.pH.toFixed(1)}, ${v.pkaSet} pKa set`,
    };
  }
  if (v.overlay === "gc")
    return {
      values: project((s) => gcContent(s, v.gcWindow)), signed: false, min: 0, max: 1,
      label: `GC content, ${v.gcWindow} nt window`,
    };

  const scale = PROPERTY_SCALES[v.overlay];
  if (!scale) return null;
  return {
    values: project((s) => windowedScale(s, scale.table, v.window)),
    signed: scale.signed, min: scale.min, max: scale.max, units: scale.units,
    label: scale.label + (v.window > 1 ? `, mean over ${v.window} residues` : ""),
  };
}
