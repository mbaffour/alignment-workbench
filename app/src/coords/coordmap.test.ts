import { describe, it, expect } from "vitest";
import {
  CoordMap,
  insertGaps,
  deleteGapColumns,
  removeAllGapColumns,
  rectangularise,
  isGap,
} from "./coordmap";

/*  A  C  -  D  E  -  -  F      row 0
    A  -  -  D  E  G  H  F      row 1
    -  -  -  -  -  -  -  -      row 2 (all gaps)
    col 0  1  2  3  4  5  6  7                                   */
const ROWS = ["AC-DE--F", "A--DEGHF", "--------"];

describe("CoordMap — construction and basic mapping", () => {
  const m = new CoordMap(ROWS);

  it("reports dimensions", () => {
    expect(m.rowCount).toBe(3);
    expect(m.length).toBe(8);
  });

  it("extracts ungapped sequences", () => {
    expect(m.ungapped).toEqual(["ACDEF", "ADEGHF", ""]);
  });

  it("maps columns to ungapped positions, with -1 at gaps", () => {
    expect(m.posAt(0, 0)).toBe(0); // A
    expect(m.posAt(0, 1)).toBe(1); // C
    expect(m.posAt(0, 2)).toBe(-1); // gap
    expect(m.posAt(0, 3)).toBe(2); // D
    expect(m.posAt(0, 7)).toBe(4); // F
  });

  it("maps ungapped positions back to columns", () => {
    expect(m.colAt(0, 0)).toBe(0);
    expect(m.colAt(0, 2)).toBe(3);
    expect(m.colAt(0, 4)).toBe(7);
    expect(m.colAt(1, 2)).toBe(4);
  });

  it("round-trips (invariant I3)", () => {
    for (let r = 0; r < m.rowCount; r++)
      for (let p = 0; p < m.seqLen(r); p++) expect(m.posAt(r, m.colAt(r, p))).toBe(p);
  });

  it("passes every invariant", () => {
    expect(() => m.validate()).not.toThrow();
  });

  it("returns -1 for out-of-range access rather than throwing", () => {
    expect(m.posAt(0, 999)).toBe(-1);
    expect(m.posAt(0, -1)).toBe(-1);
    expect(m.colAt(0, 999)).toBe(-1);
    expect(m.posAt(99, 0)).toBe(-1);
  });

  it("rejects ragged input", () => {
    expect(() => new CoordMap(["ABC", "AB"])).toThrow(/ragged/);
  });
});

describe("CoordMap — empty rows and all-gap columns", () => {
  const m = new CoordMap(ROWS);

  it("handles a row that is entirely gaps", () => {
    expect(m.seqLen(2)).toBe(0);
    expect(m.ungapped[2]).toBe("");
    expect(m.posAt(2, 0)).toBe(-1);
    expect(m.projectInterval(2, 0, 3)).toBeNull();
  });

  it("computes occupancy per column", () => {
    expect(m.occupancy[0]).toBeCloseTo(2 / 3); // A, A, gap
    expect(m.occupancy[2]).toBe(0); // all gaps
    expect(m.occupancy[7]).toBeCloseTo(2 / 3); // F, F, gap
  });

  it("identifies all-gap columns", () => {
    expect(m.isAllGapColumn(2)).toBe(true);
    expect(m.isAllGapColumn(0)).toBe(false);
  });
});

describe("CoordMap — feature projection", () => {
  const m = new CoordMap(ROWS);

  it("projects an ungapped interval onto columns", () => {
    // row 0 residues 0..2 (A,C,D) span columns 0..3 — bridging the gap at column 2
    expect(m.projectInterval(0, 0, 2)).toEqual({ from: 0, to: 3, clipped: false });
  });

  it("bridges intervening gaps", () => {
    // row 0 residues 2..4 (D,E,F) span columns 3..7, bridging gaps at 5 and 6
    const r = m.projectInterval(0, 2, 4)!;
    expect(r.from).toBe(3);
    expect(r.to).toBe(7);
  });

  it("clips an interval that runs past the end of the row", () => {
    const r = m.projectInterval(0, 3, 99)!;
    expect(r.to).toBe(7);
    expect(r.clipped).toBe(true);
  });

  it("returns null for an interval entirely outside the row", () => {
    expect(m.projectInterval(0, 50, 60)).toBeNull();
  });

  it("normalises a reversed interval", () => {
    expect(m.projectInterval(0, 4, 0)).toEqual(m.projectInterval(0, 0, 4));
  });

  it("projects paired features as two independent points", () => {
    // a disulfide between residues 1 and 4 of row 0 → columns 1 and 7
    expect(m.projectPair(0, 1, 4)).toEqual({ a: 1, b: 7 });
    expect(m.projectPair(0, 1, 99)).toBeNull();
  });

  it("projects reverse-strand intervals", () => {
    // row 1 has 6 residues; reverse positions 0..1 are forward positions 4..5
    const fwd = m.projectInterval(1, 4, 5)!;
    const rev = m.projectReverse(1, 0, 1)!;
    expect(rev).toEqual(fwd);
  });
});

describe("annotations survive gap edits — the reason the map exists", () => {
  it("keeps a feature pinned to the same residues after inserting gaps", () => {
    const before = new CoordMap(ROWS);
    // annotate residues 2..4 of row 0 (D, E, F)
    const residues = [2, 3, 4];
    const colsBefore = residues.map((p) => before.colAt(0, p));
    const lettersBefore = colsBefore.map((c) => ROWS[0][c]);
    expect(lettersBefore.join("")).toBe("DEF");

    const edited = insertGaps(ROWS, 1, 3);
    const after = new CoordMap(edited);
    const lettersAfter = residues.map((p) => edited[0][after.colAt(0, p)]);

    // columns moved, the residues did not
    expect(after.colAt(0, 2)).toBe(before.colAt(0, 2) + 3);
    expect(lettersAfter.join("")).toBe("DEF");
  });
});

describe("edit operations", () => {
  it("inserts gaps in all rows and stays rectangular", () => {
    const out = insertGaps(ROWS, 2, 2);
    expect(out.every((s) => s.length === 10)).toBe(true);
    expect(out[0]).toBe("AC---DE--F");
  });

  it("inserts gaps in selected rows and pads the rest", () => {
    const out = insertGaps(ROWS, 0, 2, [0]);
    const L = out[0].length;
    expect(out.every((s) => s.length === L)).toBe(true);
    expect(out[0].startsWith("--AC")).toBe(true);
  });

  it("deletes gap-only columns", () => {
    expect(deleteGapColumns(ROWS, 2, 1)[0]).toBe("ACDE--F");
  });

  it("refuses to delete a column holding a residue", () => {
    expect(() => deleteGapColumns(ROWS, 0, 1)).toThrow(/refusing to delete data/);
  });

  it("removes all-gap columns and reports the kept mask", () => {
    const { rows, kept } = removeAllGapColumns(ROWS);
    expect(kept).not.toContain(2); // column 2 is all gaps
    expect(rows[0].length).toBe(kept.length);
    expect(new CoordMap(rows).ungapped[0]).toBe("ACDEF"); // residues untouched
  });

  it("rectangularises ragged input", () => {
    const r = rectangularise(["ABC", "A", "AB"]);
    expect(r).toEqual(["ABC", "A--", "AB-"]);
    expect(() => new CoordMap(r).validate()).not.toThrow();
  });
});

describe("gap character handling", () => {
  it("treats -, ., ~ and space as gaps", () => {
    for (const c of ["-", ".", "~", " "]) expect(isGap(c)).toBe(true);
    expect(isGap("A")).toBe(false);
  });

  it("maps dot-gaps identically to dash-gaps (A2M/A3M inputs)", () => {
    const dash = new CoordMap(["AC-DE"]);
    const dot = new CoordMap(["AC.DE"]);
    expect(dot.ungapped[0]).toBe(dash.ungapped[0]);
    expect(Array.from(dot.colToPos[0])).toEqual(Array.from(dash.colToPos[0]));
  });
});
