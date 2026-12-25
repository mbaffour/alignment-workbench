/**
 * Structural superposition and similarity scoring (SOUL.md §14.5).
 *
 * Self-contained maths so structure comparison works anywhere — including the
 * single-file build, which cannot reach Mol*'s superposition (that lives behind a
 * bundler). No dependencies.
 *
 * The superposition is driven by MATCHED PAIRS. For an MSA tool the pairs come from
 * shared alignment columns, which is what makes the reported RMSD meaningful: it is
 * computed over exactly the columns the user is looking at, not over whatever the
 * algorithm decided to align.
 *
 * Rotation uses Horn's (1987) unit-quaternion method rather than an SVD: the optimal
 * rotation is the eigenvector of a symmetric 4×4 matrix with the largest eigenvalue,
 * which a short Jacobi sweep solves robustly without a linear-algebra dependency.
 */

export type Vec3 = [number, number, number];

export interface Superposition {
  /** 3×3 rotation, row-major */
  rotation: number[][];
  /** translation applied AFTER rotation */
  translation: Vec3;
  /** root-mean-square deviation over the matched pairs, in Ångström */
  rmsd: number;
  /** number of matched pairs used */
  pairs: number;
}

const centroid = (pts: readonly Vec3[]): Vec3 => {
  const c: Vec3 = [0, 0, 0];
  for (const p of pts) {
    c[0] += p[0];
    c[1] += p[1];
    c[2] += p[2];
  }
  const n = pts.length || 1;
  return [c[0] / n, c[1] / n, c[2] / n];
};

/**
 * Jacobi eigenvalue iteration for a real symmetric matrix.
 * Returns eigenvalues and eigenvectors (as columns of `vectors`).
 */
function jacobiEigen(input: number[][], sweeps = 64): { values: number[]; vectors: number[][] } {
  const n = input.length;
  const a = input.map((r) => r.slice());
  const v: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );

  for (let sweep = 0; sweep < sweeps; sweep++) {
    // largest off-diagonal magnitude
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < 1e-20) break;

    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-18) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: v };
}

/**
 * Optimal rigid superposition of `mobile` onto `reference` (matched pairwise, same order).
 * Returns the transform that should be applied to `mobile`.
 */
export function superposePairs(mobile: readonly Vec3[], reference: readonly Vec3[]): Superposition {
  const n = Math.min(mobile.length, reference.length);
  if (n < 3) throw new Error(`Need at least 3 matched points to superpose; got ${n}.`);

  const cm = centroid(mobile.slice(0, n));
  const cr = centroid(reference.slice(0, n));

  // correlation matrix S = Σ (mobile-centred) ⊗ (reference-centred)
  let Sxx = 0, Sxy = 0, Sxz = 0, Syx = 0, Syy = 0, Syz = 0, Szx = 0, Szy = 0, Szz = 0;
  for (let i = 0; i < n; i++) {
    const px = mobile[i][0] - cm[0], py = mobile[i][1] - cm[1], pz = mobile[i][2] - cm[2];
    const qx = reference[i][0] - cr[0], qy = reference[i][1] - cr[1], qz = reference[i][2] - cr[2];
    Sxx += px * qx; Sxy += px * qy; Sxz += px * qz;
    Syx += py * qx; Syy += py * qy; Syz += py * qz;
    Szx += pz * qx; Szy += pz * qy; Szz += pz * qz;
  }

  // Horn's symmetric 4×4 key matrix; its top eigenvector is the optimal rotation quaternion
  const N = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];

  const { values, vectors } = jacobiEigen(N);
  let best = 0;
  for (let i = 1; i < 4; i++) if (values[i] > values[best]) best = i;
  let w = vectors[0][best], x = vectors[1][best], y = vectors[2][best], z = vectors[3][best];
  const norm = Math.hypot(w, x, y, z) || 1;
  w /= norm; x /= norm; y /= norm; z /= norm;

  const rotation = [
    [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  ];

  // translation so that rotated mobile centroid lands on the reference centroid
  const rc: Vec3 = [
    rotation[0][0] * cm[0] + rotation[0][1] * cm[1] + rotation[0][2] * cm[2],
    rotation[1][0] * cm[0] + rotation[1][1] * cm[1] + rotation[1][2] * cm[2],
    rotation[2][0] * cm[0] + rotation[2][1] * cm[1] + rotation[2][2] * cm[2],
  ];
  const translation: Vec3 = [cr[0] - rc[0], cr[1] - rc[1], cr[2] - rc[2]];

  let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = applyTransform(mobile[i], rotation, translation);
    sum += (t[0] - reference[i][0]) ** 2 + (t[1] - reference[i][1]) ** 2 + (t[2] - reference[i][2]) ** 2;
  }

  return { rotation, translation, rmsd: Math.sqrt(sum / n), pairs: n };
}

export function applyTransform(p: Vec3, rotation: number[][], translation: Vec3): Vec3 {
  return [
    rotation[0][0] * p[0] + rotation[0][1] * p[1] + rotation[0][2] * p[2] + translation[0],
    rotation[1][0] * p[0] + rotation[1][1] * p[1] + rotation[1][2] * p[2] + translation[1],
    rotation[2][0] * p[0] + rotation[2][1] * p[1] + rotation[2][2] * p[2] + translation[2],
  ];
}

/**
 * TM-score (Zhang & Skolnick 2004) over already-superposed matched pairs.
 *
 *   TM = (1/L_target) · Σ 1 / (1 + (dᵢ/d₀)²)
 *   d₀ = 1.24·(L_target − 15)^(1/3) − 1.8      (L_target > 15, else 0.5)
 *
 * Length-normalised, so unlike RMSD it is comparable between different-sized pairs.
 * Interpretation: **> 0.5 means the same fold; ~0.17 is what two random structures score.**
 * `targetLength` should be the full length of the reference chain, not the matched subset.
 *
 * ⚠ This is a TM-**score**, not TM-align (AW-15). TM-align searches for the superposition
 * that maximises this quantity over a structure-derived correspondence; what this function
 * is given is a least-squares fit to a *sequence*-derived subset of pairs. That makes the
 * result a **lower bound** on the TM-align score, depressed further by any residues the
 * caller filtered out. Say so wherever the number is displayed.
 */
export function tmScore(
  mobileSuperposed: readonly Vec3[],
  reference: readonly Vec3[],
  targetLength: number
): number {
  const n = Math.min(mobileSuperposed.length, reference.length);
  if (n === 0 || targetLength <= 0) return 0;
  const d0 = targetLength > 15 ? 1.24 * Math.cbrt(targetLength - 15) - 1.8 : 0.5;
  const d0Safe = Math.max(d0, 0.5);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(
      mobileSuperposed[i][0] - reference[i][0],
      mobileSuperposed[i][1] - reference[i][1],
      mobileSuperposed[i][2] - reference[i][2]
    );
    sum += 1 / (1 + (d / d0Safe) ** 2);
  }
  return sum / targetLength;
}

/**
 * Both asymmetric normalisations. TM-score is not symmetric — normalising by the shorter
 * chain always scores higher — so reporting one number without saying which chain it was
 * normalised against is ambiguous.
 */
export function tmScoreBothWays(
  mobileSuperposed: readonly Vec3[],
  reference: readonly Vec3[],
  lengthA: number,
  lengthB: number
): { byA: number; byB: number } {
  return {
    byA: tmScore(mobileSuperposed, reference, lengthA),
    byB: tmScore(mobileSuperposed, reference, lengthB),
  };
}

/** Plain-English reading of a TM-score, so the number is never shown bare. */
export function interpretTmScore(tm: number): string {
  if (tm >= 0.5) return "same fold (> 0.5)";
  if (tm >= 0.3) return "possible similarity, not conclusive";
  return "no more similar than random (~0.17)";
}

/**
 * Cα coordinates keyed by residue number, parsed from PDB text.
 *
 * Only the FIRST chain encountered is read, and only the blank or "A" altLoc (AW-11).
 * Keying on residue number alone meant that in a multi-chain file the last chain
 * silently overwrote every earlier one and altLoc B overwrote altLoc A. AlphaFold and
 * ESMFold both return single-chain models with a blank altLoc, so the shipped paths were
 * safe — but this is the function a fetched RCSB structure would break first, and
 * "silently returns someone else's chain" is not an acceptable way to break.
 *
 * @param chain read this chain instead of the first one found.
 */
export function caCoordinates(pdbText: string, chain?: string): Map<number, Vec3> {
  const out = new Map<number, Vec3>();
  let want = chain;
  for (const line of pdbText.split("\n")) {
    if (!line.startsWith("ATOM")) continue;
    if (line.slice(12, 16).trim() !== "CA") continue;
    const altLoc = line.charAt(16);
    if (altLoc !== " " && altLoc !== "" && altLoc.toUpperCase() !== "A") continue;
    const ch = line.charAt(21);
    if (want === undefined) want = ch;
    if (ch !== want) continue;
    const resi = parseInt(line.slice(22, 26).trim(), 10);
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if (Number.isFinite(resi) && Number.isFinite(x) && !out.has(resi)) out.set(resi, [x, y, z]);
  }
  return out;
}

/** The chain identifiers present in a PDB file, in the order they first appear. */
export function pdbChains(pdbText: string): string[] {
  const seen: string[] = [];
  for (const line of pdbText.split("\n")) {
    if (!line.startsWith("ATOM")) continue;
    const ch = line.charAt(21);
    if (!seen.includes(ch)) seen.push(ch);
  }
  return seen;
}

/** Rewrite every ATOM/HETATM coordinate in a PDB file through a transform. */
export function transformPdb(pdbText: string, rotation: number[][], translation: Vec3): string {
  return pdbText
    .split("\n")
    .map((line) => {
      if (!line.startsWith("ATOM") && !line.startsWith("HETATM")) return line;
      const x = parseFloat(line.slice(30, 38));
      const y = parseFloat(line.slice(38, 46));
      const z = parseFloat(line.slice(46, 54));
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return line;
      const t = applyTransform([x, y, z], rotation, translation);
      // PDB gives each coordinate exactly 8 columns. |v| >= 10000 does not fit at 3 dp,
      // so drop decimals rather than overflow into the neighbouring field (AW-20).
      const f = (v: number) => {
        for (let dp = 3; dp >= 0; dp--) {
          const s = v.toFixed(dp);
          if (s.length <= 8) return s.padStart(8);
        }
        return v.toPrecision(7).slice(0, 8).padStart(8);
      };
      return line.slice(0, 30) + f(t[0]) + f(t[1]) + f(t[2]) + line.slice(54);
    })
    .join("\n");
}
