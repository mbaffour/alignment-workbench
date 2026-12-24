import { describe, it, expect } from "vitest";
import { pairIdentity, identityMatrix, meanIdentity, PID_DEFINITION } from "./identity";

describe("pairIdentity — the denominator in force (AW-10)", () => {
  it("counts only columns where neither sequence has a gap", () => {
    //  A C - D       4 columns, 3 with residues in both, 2 of those identical
    //  A C E E
    expect(pairIdentity("AC-D", "ACEE")).toBeCloseTo((2 / 3) * 100, 6);
  });

  it("excludes gap-vs-gap columns from the denominator too", () => {
    expect(pairIdentity("A--C", "A--C")).toBe(100);
  });

  it("is case-insensitive", () => {
    expect(pairIdentity("acde", "ACDE")).toBe(100);
  });

  it("treats every gap character alike", () => {
    expect(pairIdentity("A-C.D~E F", "AXCXDXEXF")).toBe(100);
  });

  it("returns 0 rather than NaN when the rows never overlap", () => {
    expect(pairIdentity("AC--", "--AC")).toBe(0);
  });

  it("differs from the all-columns denominator, which is why it is stated", () => {
    const a = "AC--D", b = "ACEED";
    const allColumns = 100 * 3 / 5;
    expect(pairIdentity(a, b)).toBeCloseTo(100, 6);
    expect(pairIdentity(a, b)).not.toBeCloseTo(allColumns, 1);
  });

  it("publishes its definition as text for export headers and the UI", () => {
    expect(PID_DEFINITION).toContain("columns where neither sequence has a gap");
  });
});

describe("identityMatrix", () => {
  it("is symmetric with 100 on the diagonal", () => {
    const M = identityMatrix(["ACDE", "ACDF", "AWWW"]);
    for (let i = 0; i < 3; i++) {
      expect(M[i][i]).toBe(100);
      for (let j = 0; j < 3; j++) expect(M[i][j]).toBeCloseTo(M[j][i], 10);
    }
    expect(M[0][1]).toBeCloseTo(75, 6);
  });
});

describe("meanIdentity", () => {
  it("averages the off-diagonal entries only", () => {
    expect(meanIdentity([[100, 50, 20], [50, 100, 80], [20, 80, 100]])).toBeCloseTo(50, 6);
  });
  it("is 100 for a single sequence", () => {
    expect(meanIdentity([[100]])).toBe(100);
  });
});

it("the matrix is exactly pairIdentity for every pair, gaps, case and ragged ends included", () => {
  let x = 7;
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const seqs = Array.from({ length: 12 }, (_, i) =>
    Array.from({ length: 60 - (i % 3) }, () => "ACDEacde-.~"[Math.floor(rnd() * 11)]).join(""));
  const M = identityMatrix(seqs);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++)
    if (i !== j) expect(M[i][j]).toBe(pairIdentity(seqs[i], seqs[j]));
});
