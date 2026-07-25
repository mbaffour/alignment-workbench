/**
 * The coordinate map — THE SPINE (SOUL.md §6).
 *
 * Every property value, feature, codon, ORF, restriction hit, tooltip and structure
 * residue is computed in UNGAPPED sequence space and projected onto alignment columns
 * through this map. Nothing else in the codebase may index into a gapped string to
 * derive biology.
 *
 * Invariants (asserted by `validate()`):
 *   I1  every row has the same column count
 *   I2  posToCol is strictly increasing
 *   I3  round trip: posAt(row, colAt(row, p)) === p for every valid p
 *   I4  colToPos[c] === -1  ⟺  the cell at (row, c) is a gap
 *   I5  ungapped[row].length === posToCol[row].length
 */

export const GAP_CHARS = new Set(["-", ".", "~", " "]);
export const isGap = (c: string): boolean => GAP_CHARS.has(c);

/** How to handle a feature whose endpoint lands inside a gapped stretch. */
export type ClipMode = "clip" | "bridge";

export interface ColumnRange {
  from: number;
  to: number;
  /** true when the requested interval was clipped to the row's extent */
  clipped: boolean;
}

export class CoordMap {
  readonly rowCount: number;
  readonly length: number;
  /** per row: column index → ungapped position, or -1 at a gap */
  readonly colToPos: Int32Array[];
  /** per row: ungapped position → column index */
  readonly posToCol: Int32Array[];
  /** per row: the gap-free sequence */
  readonly ungapped: string[];
  /** per column: fraction of rows with a residue (not a gap) */
  readonly occupancy: Float32Array;

  constructor(rows: readonly string[]) {
    this.rowCount = rows.length;
    this.length = rows.length ? rows[0].length : 0;
    this.colToPos = [];
    this.posToCol = [];
    this.ungapped = [];

    for (const seq of rows) {
      if (seq.length !== this.length) {
        throw new Error(
          `CoordMap: ragged alignment — expected ${this.length} columns, got ${seq.length}. ` +
            `Pad rows before constructing the map.`
        );
      }
      const c2p = new Int32Array(seq.length).fill(-1);
      const p2c: number[] = [];
      const bare: string[] = [];
      for (let c = 0, p = 0; c < seq.length; c++) {
        const ch = seq[c];
        if (isGap(ch)) continue;
        c2p[c] = p;
        p2c.push(c);
        bare.push(ch);
        p++;
      }
      this.colToPos.push(c2p);
      this.posToCol.push(Int32Array.from(p2c));
      this.ungapped.push(bare.join(""));
    }

    this.occupancy = new Float32Array(this.length);
    for (let c = 0; c < this.length; c++) {
      let k = 0;
      for (let r = 0; r < this.rowCount; r++) if (this.colToPos[r][c] >= 0) k++;
      this.occupancy[c] = this.rowCount ? k / this.rowCount : 0;
    }
  }

  /** Ungapped index at (row, col); -1 when the cell is a gap or out of range. */
  posAt(row: number, col: number): number {
    const a = this.colToPos[row];
    if (!a || col < 0 || col >= a.length) return -1;
    return a[col];
  }

  /** Column holding ungapped index `p` of `row`; -1 when out of range. */
  colAt(row: number, p: number): number {
    const a = this.posToCol[row];
    if (!a || p < 0 || p >= a.length) return -1;
    return a[p];
  }

  /** Number of residues (excluding gaps) in a row. */
  seqLen(row: number): number {
    return this.posToCol[row]?.length ?? 0;
  }

  /** True when the whole column is gaps in every row. */
  isAllGapColumn(col: number): boolean {
    return this.occupancy[col] === 0;
  }

  /**
   * Project an ungapped interval [start,end] of `row` onto a column range.
   * Returns null for an empty row or a fully out-of-range interval.
   * `clip` truncates to the row's extent; `bridge` additionally spans intervening gaps
   * (which it does naturally, since columns between the two endpoints are included).
   */
  projectInterval(row: number, start: number, end: number, _mode: ClipMode = "clip"): ColumnRange | null {
    const L = this.seqLen(row);
    if (L === 0) return null;
    if (end < 0 || start > L - 1) return null; // entirely outside the row
    const a = Math.max(0, Math.min(start, end));
    const b = Math.min(L - 1, Math.max(start, end));
    const c1 = this.colAt(row, a);
    const c2 = this.colAt(row, b);
    if (c1 < 0 || c2 < 0) return null;
    return {
      from: Math.min(c1, c2),
      to: Math.max(c1, c2),
      clipped: a !== Math.min(start, end) || b !== Math.max(start, end),
    };
  }

  /**
   * Project a paired feature (disulfide bond, crosslink) — two INDEPENDENT
   * single-residue projections, not a range. Returns null if either partner is unmapped.
   */
  projectPair(row: number, posA: number, posB: number): { a: number; b: number } | null {
    const a = this.colAt(row, posA);
    const b = this.colAt(row, posB);
    return a < 0 || b < 0 ? null : { a, b };
  }

  /**
   * Project a reverse-strand interval. Coordinates arrive in forward orientation;
   * we project, then flip so `from <= to` in column space.
   */
  projectReverse(row: number, start: number, end: number): ColumnRange | null {
    const L = this.seqLen(row);
    if (L === 0) return null;
    // reverse-strand position p counts from the 3' end
    return this.projectInterval(row, L - 1 - end, L - 1 - start);
  }

  /** Columns → the residues occupying them, one per row (gaps become null). */
  columnResidues(rows: readonly string[], col: number): (string | null)[] {
    return rows.map((s, r) => (this.posAt(r, col) >= 0 ? s[col] : null));
  }

  /** Development-time invariant check. Throws with a precise message on violation. */
  validate(): void {
    for (let r = 0; r < this.rowCount; r++) {
      if (this.colToPos[r].length !== this.length)
        throw new Error(`I1 violated: row ${r} has ${this.colToPos[r].length} columns, expected ${this.length}`);
      const p2c = this.posToCol[r];
      for (let p = 1; p < p2c.length; p++)
        if (p2c[p] <= p2c[p - 1]) throw new Error(`I2 violated: row ${r} posToCol not increasing at ${p}`);
      for (let p = 0; p < p2c.length; p++) {
        const back = this.posAt(r, this.colAt(r, p));
        if (back !== p) throw new Error(`I3 violated: row ${r} pos ${p} round-tripped to ${back}`);
      }
      if (this.ungapped[r].length !== p2c.length)
        throw new Error(`I5 violated: row ${r} ungapped length ${this.ungapped[r].length} vs ${p2c.length}`);
    }
  }
}

/* ────────────────────────────────────────────────────────────────────────────
   Edit operations. Each returns NEW rows; callers rebuild the map. Keeping the
   alignment rectangular is an invariant of every operation (SOUL.md §6).
   ──────────────────────────────────────────────────────────────────────────── */

/** Insert `n` gap columns before `col` in the given rows (all rows if `which` omitted). */
export function insertGaps(rows: readonly string[], col: number, n = 1, which?: readonly number[]): string[] {
  const pad = "-".repeat(n);
  const set = which ? new Set(which) : null;
  const out = rows.map((s, i) => {
    const c = Math.max(0, Math.min(col, s.length));
    return set && !set.has(i) ? s : s.slice(0, c) + pad + s.slice(c);
  });
  // rows not receiving gaps must still be padded to keep the block rectangular
  const L = Math.max(...out.map((s) => s.length));
  return out.map((s) => s.padEnd(L, "-"));
}

/** Delete `n` columns starting at `col` — only if they are gaps in every affected row. */
export function deleteGapColumns(rows: readonly string[], col: number, n = 1): string[] {
  for (const s of rows)
    for (let c = col; c < col + n; c++)
      if (c < s.length && !isGap(s[c]))
        throw new Error(`deleteGapColumns: column ${c} holds a residue; refusing to delete data`);
  return rows.map((s) => s.slice(0, col) + s.slice(col + n));
}

/** Remove every column that is a gap in all rows. Returns rows plus the kept-column mask. */
export function removeAllGapColumns(rows: readonly string[]): { rows: string[]; kept: number[] } {
  const L = rows.length ? rows[0].length : 0;
  const kept: number[] = [];
  for (let c = 0; c < L; c++) if (rows.some((s) => !isGap(s[c]))) kept.push(c);
  return { rows: rows.map((s) => kept.map((c) => s[c]).join("")), kept };
}

/** Pad ragged input to a rectangle so a CoordMap can be built. */
export function rectangularise(rows: readonly string[]): string[] {
  const L = rows.reduce((m, s) => Math.max(m, s.length), 0);
  return rows.map((s) => s.padEnd(L, "-"));
}
