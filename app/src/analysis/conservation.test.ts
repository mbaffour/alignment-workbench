import { describe, it, expect } from "vitest";
import {
  henikoffWeights,
  compositionMatrix,
  shannonEntropy,
  entropyConservation,
  jensenShannon,
  computeConservation,
  informationContent,
  logoStack,
  BLOSUM62_BG,
  consensusOf,
  meanScored,
} from "./conservation";

describe("Shannon entropy", () => {
  it("is 0 for a fully conserved column", () => {
    const [col] = compositionMatrix(["A", "A", "A", "A"]);
    expect(shannonEntropy(col)).toBe(0);
    expect(entropyConservation(col, 20)).toBe(1);
  });

  it("is 1 bit for an even two-way split", () => {
    const [col] = compositionMatrix(["A", "A", "C", "C"]);
    expect(shannonEntropy(col)).toBeCloseTo(1);
  });

  it("is 2 bits for an even four-way split (max for DNA)", () => {
    const [col] = compositionMatrix(["A", "C", "G", "T"]);
    expect(shannonEntropy(col)).toBeCloseTo(2);
    expect(entropyConservation(col, 4)).toBeCloseTo(0);
  });

  it("reaches log2(20) for 20 distinct residues (max for protein)", () => {
    const rows = "ACDEFGHIKLMNPQRSTVWY".split("");
    const [col] = compositionMatrix(rows);
    expect(shannonEntropy(col)).toBeCloseTo(Math.log2(20));
  });

  it("respects the gap policy", () => {
    const rows = ["A", "A", "-", "-"];
    const [col] = compositionMatrix(rows);
    expect(shannonEntropy(col, "ignore")).toBe(0); // gaps ignored → pure column
    expect(shannonEntropy(col, "symbol", 4)).toBeCloseTo(1); // gap as a symbol → 50/50
  });
});

describe("Henikoff & Henikoff sequence weighting", () => {
  it("down-weights redundant sequences relative to an outlier", () => {
    // five near-identical sequences plus one genuine outgroup
    const rows = [
      "AAAAAAAAAA",
      "AAAAAAAAAA",
      "AAAAAAAAAA",
      "AAAAAAAAAA",
      "AAAAAAAAAA",
      "CCCCCCCCCC",
    ];
    const w = henikoffWeights(rows);
    // the outgroup must carry more weight than any one of the redundant five
    expect(w[5]).toBeGreaterThan(w[0]);
    // and the redundant block should be weighted equally among itself
    for (let i = 1; i < 5; i++) expect(w[i]).toBeCloseTo(w[0], 10);
  });

  it("normalises to a mean weight of 1", () => {
    const rows = ["ACDE", "ACDE", "WWWW", "KKKK"];
    const w = henikoffWeights(rows);
    const mean = Array.from(w).reduce((s, x) => s + x, 0) / w.length;
    expect(mean).toBeCloseTo(1);
  });

  it("falls back to uniform weights on a fully invariant alignment", () => {
    const w = henikoffWeights(["AAA", "AAA", "AAA"]);
    expect(Array.from(w)).toEqual([1, 1, 1]);
  });
});

describe("weighting changes the answer — the reason it is non-negotiable", () => {
  // 9 identical sequences with K, and one with E. Unweighted this looks strongly
  // conserved; weighted, the lone divergent sequence pulls it down materially.
  const rows = [...Array(9).fill("K"), "E"];

  it("reports lower conservation once redundancy is discounted", () => {
    const weighted = computeConservation(rows, { useHenikoff: true, window: 0, weightByOccupancy: false });
    const naive = computeConservation(rows, { useHenikoff: false, window: 0, weightByOccupancy: false });
    expect(weighted.jsd[0]).toBeLessThan(naive.jsd[0]);
  });

  it("records the exact semantics in its label", () => {
    const r = computeConservation(rows);
    expect(r.label).toMatch(/Henikoff-weighted/);
    expect(r.label).toMatch(/gaps ignored \+ renormalised/);
    const off = computeConservation(rows, { useHenikoff: false });
    expect(off.label).toMatch(/UNWEIGHTED/);
  });
});

describe("Jensen-Shannon divergence", () => {
  /**
   * The background is the one from Capra & Singh's own score_conservation.py. Asserting
   * the values it produces, rather than feeding the table in as both p and q (which
   * passes for any table whatsoever, and did), is what would have caught AW-2: these
   * numbers were computed from the published table by an independent implementation of
   *   JSD = λ·Σ pᵢlog₂(pᵢ/rᵢ) + (1−λ)·Σ qᵢlog₂(qᵢ/rᵢ),  r = λp + (1−λ)q.
   */
  it("uses the published Capra & Singh BLOSUM62 background", () => {
    const published: Record<string, number> = {
      A: 0.078, R: 0.051, N: 0.041, D: 0.052, C: 0.024, Q: 0.034, E: 0.059, G: 0.083,
      H: 0.025, I: 0.062, L: 0.092, K: 0.056, M: 0.024, F: 0.044, P: 0.043, S: 0.059,
      T: 0.055, W: 0.014, Y: 0.034, V: 0.072,
    };
    const total = Object.values(published).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1.002, 6); // 3-dp rounding, not a different table
    expect(Object.keys(BLOSUM62_BG).sort()).toEqual(Object.keys(published).sort());
    for (const aa of Object.keys(published))
      expect(BLOSUM62_BG[aa]).toBeCloseTo(published[aa] / total, 9);
  });

  it("returns the known value for a pure column", () => {
    const known: Record<string, number> = {
      G: 0.789001, W: 0.946808, L: 0.772658, P: 0.870922, C: 0.918041,
    };
    for (const [aa, expected] of Object.entries(known)) {
      const [col] = compositionMatrix([aa, aa, aa, aa]);
      expect(jensenShannon(col, BLOSUM62_BG, 0.5, false)).toBeCloseTo(expected, 6);
    }
  });

  it("returns the known value for a two-residue column", () => {
    const [col] = compositionMatrix(["A", "W"]);
    expect(jensenShannon(col, BLOSUM62_BG, 0.5, false)).toBeCloseTo(0.788973, 6);
  });

  it("is 0 when the column matches the background exactly", () => {
    const counts = { counts: { ...BLOSUM62_BG }, weighted: { ...BLOSUM62_BG }, gaps: 0, depth: 1, occupancy: 1 };
    expect(jensenShannon(counts as any, BLOSUM62_BG, 0.5, false)).toBeCloseTo(0, 6);
  });

  it("is high for a column dominated by a rare residue", () => {
    const [rare] = compositionMatrix(["W", "W", "W", "W"]); // W background 0.014
    const [common] = compositionMatrix(["L", "L", "L", "L"]); // L background 0.092
    const jRare = jensenShannon(rare, BLOSUM62_BG, 0.5, false);
    const jCommon = jensenShannon(common, BLOSUM62_BG, 0.5, false);
    expect(jRare).toBeGreaterThan(jCommon);
    expect(jRare).toBeLessThanOrEqual(1);
  });

  it("stays within [0,1]", () => {
    for (const rows of [["A"], ["A", "C"], ["W", "W", "C"], ["G", "G", "G", "G"]]) {
      const [col] = compositionMatrix(rows);
      const j = jensenShannon(col);
      expect(j).toBeGreaterThanOrEqual(0);
      expect(j).toBeLessThanOrEqual(1);
    }
  });
});

describe("occupancy weighting and gap cutoff", () => {
  it("does not score a column that is mostly gaps, and never reports it as zero", () => {
    // 1 residue out of 10 rows → 90% gaps, above the 30% cutoff
    const rows = ["W", ...Array(9).fill("-")];
    const r = computeConservation(rows, { gapCutoff: 0.3 });
    expect(r.occupancy[0]).toBeCloseTo(0.1);
    expect(r.jsd[0]).toBeNaN();
  });

  it("keeps a well-occupied conserved column", () => {
    const rows = [...Array(9).fill("W"), "-"];
    const r = computeConservation(rows, { gapCutoff: 0.3, window: 0 });
    expect(r.occupancy[0]).toBeCloseTo(0.9);
    expect(r.jsd[0]).toBeGreaterThan(0);
  });
});

describe("information content and the small-sample correction", () => {
  it("applies e_n so a shallow column is not reported as maximal", () => {
    const [shallow] = compositionMatrix(["A", "A", "A"]); // depth 3
    const [deep] = compositionMatrix(Array(500).fill("A")); // depth 500
    const icShallow = informationContent(shallow, 20);
    const icDeep = informationContent(deep, 20);
    expect(icShallow).toBeLessThan(icDeep);
    // deep column approaches the theoretical maximum
    expect(icDeep).toBeCloseTo(Math.log2(20), 1);
    // e_n for N=3, s=20 is (19)/(2*ln2*3) ≈ 4.57 bits → fully clamped to 0
    expect(icShallow).toBe(0);
  });

  it("never returns a negative value", () => {
    const [col] = compositionMatrix(["A", "C"]);
    expect(informationContent(col, 20)).toBeGreaterThanOrEqual(0);
  });

  it("builds a logo stack ordered smallest-first, summing to the column IC", () => {
    const [col] = compositionMatrix(Array(100).fill("A").concat(Array(100).fill("C")));
    const stack = logoStack(col, 20);
    expect(stack.length).toBe(2);
    for (let i = 1; i < stack.length; i++) expect(stack[i].bits).toBeGreaterThanOrEqual(stack[i - 1].bits);
    const total = stack.reduce((s, x) => s + x.bits, 0);
    expect(total).toBeCloseTo(informationContent(col, 20), 6);
  });
});

describe("composition matrix", () => {
  it("counts residues and gaps per column", () => {
    const comp = compositionMatrix(["AC-", "A-G", "ACG"]);
    expect(comp[0].counts).toEqual({ A: 3 });
    expect(comp[0].gaps).toBe(0);
    expect(comp[1].counts).toEqual({ C: 2 });
    expect(comp[1].gaps).toBe(1);
    expect(comp[2].counts).toEqual({ G: 2 });
    expect(comp[2].depth).toBe(2);
    expect(comp[2].occupancy).toBeCloseTo(2 / 3);
  });
});

describe("nucleotide conservation (ALI-R1-01)", () => {
  // 0.5·log2(1/0.625) + 0.5·(0.25·log2(0.25/0.625) + 0.75·log2(0.25/0.125))
  const INVARIANT = 0.5 * Math.log2(1 / 0.625) + 0.5 * (0.25 * Math.log2(0.25 / 0.625) + 0.75);

  it("scores an invariant column the same whichever base it is", () => {
    expect(INVARIANT).toBeCloseTo(0.5488, 4);
    for (const b of "ACGTU") {
      const r = computeConservation(Array(3).fill(b.repeat(20)), { alphabetSize: 4 });
      for (const v of r.jsd) expect(v).toBeCloseTo(INVARIANT, 6);
    }
  });

  it("gives an alignment and its U-for-T copy identical scores", () => {
    const dna = ["ACGTTGCATT", "ACGATGCTTT", "TCGTTGC-TA"];
    const rna = dna.map((s) => s.replace(/T/g, "U"));
    const a = computeConservation(dna, { alphabetSize: 4 }), b = computeConservation(rna, { alphabetSize: 4 });
    expect(Array.from(b.jsd)).toEqual(Array.from(a.jsd));
    expect(b.composition[3].counts).toEqual({ U: 2, A: 1 }); // display keeps the U
  });

  it("names the background it used", () => {
    expect(computeConservation(["ACGT", "ACGT"], { alphabetSize: 4 }).label).toMatch(/background 0\.25 per base/);
    expect(computeConservation(["MKTA", "MKTA"]).label).toMatch(/background BLOSUM62/);
  });

  it("leaves a gap-free protein alignment exactly where it was", () => {
    // Snapshot of 0.1.0's output, taken before the pipeline was reordered.
    const was = [0.841434, 0.795696, 0.777103, 0.788826, 0.821657, 0.742815, 0.742533, 0.81621,
      0.777539, 0.815992, 0.823207, 0.753147, 0.808532, 0.802196, 0.744567, 0.773849];
    const r = computeConservation(["MKTAYIAKQRQISFVK", "MKTAYLAKQRQLSFVR", "MRTAYIAKERQISWVK", "MKSAYIGKQRHISFIK"]);
    r.jsd.forEach((v, i) => expect(v).toBeCloseTo(was[i], 5));
  });
});

describe("gaps follow SOUL.md §9.5 (ALI-R1-09)", () => {
  const W = 0.946808, C = 0.918041; // pure-column scores, published background (see above)

  it("applies occupancy before the window, and leaves unscored neighbours out of it", () => {
    // columns: no gaps, 1 gap in 4, 2 gaps in 4. Fully invariant, so the weights are all 1.
    const r = computeConservation(["WWW", "WWW", "WW-", "W--"]);
    const expected = 0.5 * W + 0.5 * (0.75 * W);
    expect(r.jsd[0]).toBeCloseTo(expected, 5);
    expect(r.jsd[1]).toBeCloseTo(expected, 5);
    expect(r.jsd[2]).toBeNaN();
  });

  it("weights the occupancy", () => {
    // Henikoff weights from column 1: A A A 1/6 each, C 1/2. Column 2 keeps half the weight
    // though it keeps three rows of four.
    const r = computeConservation(["AC", "AC", "AC", "C-"], { window: 0 });
    expect(r.jsd[1]).toBeCloseTo(0.5 * C, 5);
  });

  it("scores exactly 30% gaps and not more", () => {
    const col = (gaps: number) => computeConservation([...Array(10 - gaps).fill("W"), ...Array(gaps).fill("-")]).jsd[0];
    expect(col(3)).toBeCloseTo(0.7 * W, 5);
    expect(col(4)).toBeNaN();
    expect(col(5)).toBeNaN();
  });

  it("averages only the scored columns", () => {
    expect(meanScored([0.5, NaN, 0.7])).toEqual({ mean: 0.6, n: 2 });
    expect(meanScored([NaN]).mean).toBeNaN();
  });
});

describe("consensus (ALI-R1-23)", () => {
  it("shows a gap where most sequences have one, and shades by share of all sequences", () => {
    const c = consensusOf(compositionMatrix(["VM", "-M", "-M", "-K"]), true);
    expect(c.letters).toEqual(["-", "M"]);
    expect(c.support[0]).toBeCloseTo(0.25);
    expect(c.support[1]).toBeCloseTo(0.75);
  });

  it("does not depend on row order when two residues tie", () => {
    expect(consensusOf(compositionMatrix(["C", "A"]), true).letters).toEqual(["A"]);
    expect(consensusOf(compositionMatrix(["A", "C"]), true).letters).toEqual(["A"]);
  });
});
