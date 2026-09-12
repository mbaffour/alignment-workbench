import { describe, it, expect } from "vitest";
import {
  superposePairs,
  pdbChains,
  applyTransform,
  tmScore,
  interpretTmScore,
  caCoordinates,
  transformPdb,
  type Vec3,
} from "./kabsch";

/** Rotate a point by yaw/pitch/roll, then translate — the ground truth to recover. */
function rotateZ(p: Vec3, a: number): Vec3 {
  return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), p[2]];
}
function rotateY(p: Vec3, a: number): Vec3 {
  return [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
}

/** A deterministic pseudo-protein backbone, so tests never depend on Math.random. */
function backbone(n: number): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i * 0.6;
    pts.push([2.3 * Math.cos(t), 2.3 * Math.sin(t), 1.5 * i * 0.34]); // rough α-helix
  }
  return pts;
}

describe("superposePairs — recovering a known transform", () => {
  it("recovers a pure rotation exactly (RMSD ≈ 0)", () => {
    const reference = backbone(30);
    const angle = 0.7;
    const mobile = reference.map((p) => rotateZ(p, angle));

    const s = superposePairs(mobile, reference);
    expect(s.rmsd).toBeLessThan(1e-6);
    expect(s.pairs).toBe(30);

    // every point lands on its partner
    for (let i = 0; i < reference.length; i++) {
      const t = applyTransform(mobile[i], s.rotation, s.translation);
      for (let k = 0; k < 3; k++) expect(t[k]).toBeCloseTo(reference[i][k], 6);
    }
  });

  it("recovers a rotation combined with a translation", () => {
    const reference = backbone(40);
    const shift: Vec3 = [12.5, -7.25, 3.75];
    const mobile = reference
      .map((p) => rotateY(rotateZ(p, 1.1), -0.45))
      .map((p) => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]] as Vec3);

    const s = superposePairs(mobile, reference);
    expect(s.rmsd).toBeLessThan(1e-6);
    for (let i = 0; i < reference.length; i++) {
      const t = applyTransform(mobile[i], s.rotation, s.translation);
      for (let k = 0; k < 3; k++) expect(t[k]).toBeCloseTo(reference[i][k], 6);
    }
  });

  it("produces a proper rotation — determinant +1, never a reflection", () => {
    const reference = backbone(25);
    const mobile = reference.map((p) => rotateY(p, 2.2));
    const R = superposePairs(mobile, reference).rotation;
    const det =
      R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) -
      R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) +
      R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
    expect(det).toBeCloseTo(1, 6); // −1 would mean it mirrored the structure

    // rotation is orthonormal: RᵀR = I
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const dot = R[0][i] * R[0][j] + R[1][i] * R[1][j] + R[2][i] * R[2][j];
        expect(dot).toBeCloseTo(i === j ? 1 : 0, 6);
      }
  });

  it("gives RMSD 0 for identical structures and is symmetric-ish", () => {
    const a = backbone(20);
    expect(superposePairs(a, a).rmsd).toBeLessThan(1e-9);
    const b = backbone(20).map((p) => rotateZ(p, 0.3));
    expect(superposePairs(a, b).rmsd).toBeCloseTo(superposePairs(b, a).rmsd, 6);
  });

  it("reports a real, non-zero RMSD when the structures genuinely differ", () => {
    const reference = backbone(30);
    const mobile = reference.map((p, i) => [p[0] + (i % 3) * 0.8, p[1], p[2]] as Vec3);
    const s = superposePairs(mobile, reference);
    expect(s.rmsd).toBeGreaterThan(0.1);
    expect(s.rmsd).toBeLessThan(5);
  });

  it("refuses fewer than three points rather than returning nonsense", () => {
    expect(() => superposePairs([[0, 0, 0]], [[1, 1, 1]])).toThrow(/at least 3/);
  });
});

describe("tmScore", () => {
  it("is 1.0 for a perfect match", () => {
    const a = backbone(100);
    expect(tmScore(a, a, 100)).toBeCloseTo(1, 6);
  });

  it("exceeds 0.5 for the same fold and collapses for unrelated structures", () => {
    const reference = backbone(100);
    // same fold, small perturbation
    const close = reference.map((p, i) => [p[0] + 0.35 * Math.sin(i), p[1], p[2]] as Vec3);
    expect(tmScore(close, reference, 100)).toBeGreaterThan(0.5);

    // wildly displaced — should look random
    const far = reference.map((p) => [p[0] + 40, p[1] + 40, p[2] + 40] as Vec3);
    expect(tmScore(far, reference, 100)).toBeLessThan(0.05);
  });

  it("normalises by target length, so partial coverage scores lower", () => {
    const reference = backbone(100);
    const half = reference.slice(0, 50);
    // only half the target is matched, so the score is roughly halved
    expect(tmScore(half, reference.slice(0, 50), 100)).toBeCloseTo(0.5, 1);
  });

  it("handles very short chains without dividing by a bad d0", () => {
    const a = backbone(8);
    const v = tmScore(a, a, 8);
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThan(0);
  });

  it("returns 0 for empty input rather than NaN", () => {
    expect(tmScore([], [], 100)).toBe(0);
    expect(tmScore(backbone(5), backbone(5), 0)).toBe(0);
  });

  it("labels the score in plain English", () => {
    expect(interpretTmScore(0.8)).toMatch(/same fold/);
    expect(interpretTmScore(0.4)).toMatch(/not conclusive/);
    expect(interpretTmScore(0.15)).toMatch(/random/);
  });
});

describe("PDB parsing and transforming", () => {
  const PDB = [
    "ATOM      1  N   MET A   1      27.340  24.430   2.614  1.00 98.10           N",
    "ATOM      2  CA  MET A   1      26.266  25.413   2.842  1.00 98.10           C",
    "ATOM      3  C   MET A   1      26.913  26.639   3.531  1.00 98.10           C",
    "ATOM      4  CA  VAL A   2      26.335  27.770   3.258  1.00 95.20           C",
    "TER",
  ].join("\n");

  it("reads only Cα atoms, keyed by residue number", () => {
    const ca = caCoordinates(PDB);
    expect(ca.size).toBe(2);
    expect(ca.get(1)![0]).toBeCloseTo(26.266, 3);
    expect(ca.get(2)![2]).toBeCloseTo(3.258, 3);
  });

  it("applies a transform to coordinates while preserving PDB column layout", () => {
    const identity = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const moved = transformPdb(PDB, identity, [10, 0, 0]);
    const ca = caCoordinates(moved);
    expect(ca.get(1)![0]).toBeCloseTo(36.266, 3);
    expect(ca.get(1)![1]).toBeCloseTo(25.413, 3); // untouched

    // the fixed-width record structure must survive, or downstream parsers break
    const line = moved.split("\n")[1];
    expect(line.slice(0, 30)).toBe(PDB.split("\n")[1].slice(0, 30));
    expect(line.slice(12, 16).trim()).toBe("CA");
    expect(line.slice(60, 66).trim()).toBe("98.10"); // B-factor (pLDDT) preserved
    expect(line.length).toBe(PDB.split("\n")[0].length);
  });

  it("leaves non-coordinate records alone", () => {
    const out = transformPdb("HEADER something\nTER\nEND", [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [5, 5, 5]);
    expect(out).toBe("HEADER something\nTER\nEND");
  });
});

describe("end-to-end: superpose a PDB onto a rotated copy of itself", () => {
  it("recovers the structure and reports RMSD ≈ 0 and TM-score ≈ 1", () => {
    const reference = backbone(60);
    const rotated = reference.map((p) => rotateY(rotateZ(p, 0.9), 1.4));

    const s = superposePairs(rotated, reference);
    const fitted = rotated.map((p) => applyTransform(p, s.rotation, s.translation));

    expect(s.rmsd).toBeLessThan(1e-6);
    expect(tmScore(fitted, reference, reference.length)).toBeCloseTo(1, 5);
  });
});

describe("caCoordinates — chains and altLocs (AW-11)", () => {
  const atom = (serial: number, chain: string, resi: number, x: number, altLoc = " ") =>
    "ATOM  " + String(serial).padStart(5) + "  CA " + altLoc + "ALA " + chain +
    String(resi).padStart(4) + "    " +
    x.toFixed(3).padStart(8) + (0).toFixed(3).padStart(8) + (0).toFixed(3).padStart(8) +
    "  1.00 90.00";

  it("reads only the first chain, so a later chain cannot overwrite it", () => {
    const pdb = [atom(1, "A", 1, 1), atom(2, "A", 2, 2), atom(3, "B", 1, 99), atom(4, "B", 2, 99)].join("\n");
    const ca = caCoordinates(pdb);
    expect(ca.size).toBe(2);
    expect(ca.get(1)![0]).toBe(1);
    expect(ca.get(2)![0]).toBe(2);
  });

  it("can be asked for a named chain instead", () => {
    const pdb = [atom(1, "A", 1, 1), atom(3, "B", 1, 99)].join("\n");
    expect(caCoordinates(pdb, "B").get(1)![0]).toBe(99);
  });

  it("keeps altLoc A and ignores the rest", () => {
    const pdb = [atom(1, "A", 1, 1, "A"), atom(2, "A", 1, 99, "B")].join("\n");
    expect(caCoordinates(pdb).get(1)![0]).toBe(1);
  });

  it("lists the chains present", () => {
    expect(pdbChains([atom(1, "A", 1, 1), atom(2, "B", 1, 2), atom(3, "A", 2, 3)].join("\n"))).toEqual(["A", "B"]);
  });
});

describe("transformPdb — fixed-width coordinate columns (AW-20)", () => {
  it("never overflows the 8-column coordinate field", () => {
    const line = "ATOM      1  CA  ALA A   1    9999.000   0.000   0.000  1.00 90.00";
    const out = transformPdb(line, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [50000, -123456, 0]).split("\n")[0];
    expect(out.slice(30, 38)).toHaveLength(8);
    expect(out.slice(38, 46)).toHaveLength(8);
    expect(out.slice(30, 38).trim()).not.toContain(" ");
    expect(out.slice(54)).toBe("  1.00 90.00");
  });
});
