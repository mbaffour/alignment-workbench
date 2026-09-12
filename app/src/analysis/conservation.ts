/**
 * Conservation scoring (SOUL.md §9).
 *
 * Everything derives from ONE per-column composition matrix computed in a single
 * O(L·N) pass. Never walk the alignment again for a second metric.
 *
 * The flagship score is Jensen-Shannon divergence (Capra & Singh 2007) with
 * Henikoff & Henikoff position-based sequence weighting. The weighting is NOT optional:
 * without it a redundant alignment (say 40 near-identical orthologues and 2 outgroups)
 * reports almost everything as conserved, which is simply wrong.
 */

export const AA20 = "ACDEFGHIKLMNPQRSTVWY".split("");
export const isGapChar = (c: string) => c === "-" || c === "." || c === "~" || c === " ";

/**
 * BLOSUM62 background amino-acid frequencies — the `q` distribution for JSD.
 *
 * These are the exact values of `blosum_background_distr` in the reference implementation
 * that accompanies the paper this module cites:
 *
 *   Capra, J.A. & Singh, M. (2007) "Predicting functionally important residues from
 *   sequence conservation." Bioinformatics 23(15):1875-82 — `score_conservation.py`,
 *   in that script's `amino_acids` order ARNDCQEGHILKMFPSTWYV:
 *   [.078,.051,.041,.052,.024,.034,.059,.083,.025,.062,.092,.056,.024,.044,.043,
 *    .059,.055,.014,.034,.072]
 *
 * The 3-dp rounding leaves them summing to 1.002, so they are renormalised on load into
 * a true probability distribution; otherwise JSD never reaches exactly 0 for a column
 * that matches the background and every score carries a small constant bias. That
 * renormalisation is a 0.2 % adjustment and is the only difference from the published
 * table — a previous version of this file used a different set entirely (19 of 20
 * residues differed by more than 5e-4, several matching Robinson & Robinson's
 * frequencies instead), which shifted per-column scores by up to 0.022 on a [0,1] scale
 * under a header asserting a method it did not implement.
 */
export const BLOSUM62_BG_RAW: Record<string, number> = {
  A: 0.078, R: 0.051, N: 0.041, D: 0.052, C: 0.024, Q: 0.034, E: 0.059, G: 0.083,
  H: 0.025, I: 0.062, L: 0.092, K: 0.056, M: 0.024, F: 0.044, P: 0.043, S: 0.059,
  T: 0.055, W: 0.014, Y: 0.034, V: 0.072,
};
export const BLOSUM62_BG: Record<string, number> = (() => {
  const total = Object.values(BLOSUM62_BG_RAW).reduce((s, v) => s + v, 0);
  const out: Record<string, number> = {};
  for (const k in BLOSUM62_BG_RAW) out[k] = BLOSUM62_BG_RAW[k] / total;
  return out;
})();

export type GapPolicy = "ignore" | "symbol";

export interface ColumnComposition {
  /** residue → count */
  counts: Record<string, number>;
  /** residue → Henikoff-weighted count */
  weighted: Record<string, number>;
  gaps: number;
  /** non-gap rows */
  depth: number;
  /** depth / rowCount */
  occupancy: number;
}

export interface ConservationOptions {
  gapPolicy?: GapPolicy;
  /** multiply scores by occupancy so gappy columns cannot look conserved. Default true. */
  weightByOccupancy?: boolean;
  /** columns with occupancy below this are floored to 0. Capra & Singh use 0.3. */
  gapCutoff?: number;
  /** JSD mixing parameter. Capra & Singh use 0.5. */
  lambda?: number;
  /** window half-width for the JSD window term. Capra & Singh use 3. */
  window?: number;
  /** window blend weight. Capra & Singh use 0.5. */
  windowWeight?: number;
  /** apply Henikoff sequence weighting. Default true — turning this off is usually a mistake. */
  useHenikoff?: boolean;
  alphabetSize?: number;
}

/**
 * Henikoff & Henikoff (1994) position-based sequence weights.
 *
 * For each column with k distinct residues, a sequence showing residue r (seen n times)
 * contributes 1/(k·n). Summing over columns and normalising gives the sequence weight.
 * Redundant sequences share their contribution and are therefore down-weighted.
 */
export function henikoffWeights(rows: readonly string[]): Float64Array {
  const n = rows.length;
  const L = n ? rows[0].length : 0;
  const w = new Float64Array(n);
  if (!n || !L) return w;

  for (let c = 0; c < L; c++) {
    const counts: Record<string, number> = Object.create(null);
    for (let r = 0; r < n; r++) {
      const ch = rows[r][c]?.toUpperCase() ?? "-";
      if (isGapChar(ch)) continue;
      counts[ch] = (counts[ch] ?? 0) + 1;
    }
    const k = Object.keys(counts).length;
    if (k <= 1) continue; // an invariant column carries no discriminating information
    for (let r = 0; r < n; r++) {
      const ch = rows[r][c]?.toUpperCase() ?? "-";
      if (isGapChar(ch)) continue;
      w[r] += 1 / (k * counts[ch]);
    }
  }

  let total = 0;
  for (let i = 0; i < n; i++) total += w[i];
  if (total === 0) {
    // Fully invariant alignment: no column discriminates, so every sequence is equally
    // informative. Fall back to uniform weights on the SAME mean-1 convention as below.
    w.fill(1);
  } else {
    for (let i = 0; i < n; i++) w[i] = (w[i] / total) * n; // mean weight 1
  }
  return w;
}

/** One pass over the alignment. Every downstream metric reads this. */
export function compositionMatrix(rows: readonly string[], weights?: Float64Array): ColumnComposition[] {
  const n = rows.length;
  const L = n ? rows[0].length : 0;
  const w = weights ?? new Float64Array(n).fill(1);
  const out: ColumnComposition[] = new Array(L);

  for (let c = 0; c < L; c++) {
    const counts: Record<string, number> = Object.create(null);
    const weighted: Record<string, number> = Object.create(null);
    let gaps = 0;
    for (let r = 0; r < n; r++) {
      const ch = rows[r][c]?.toUpperCase() ?? "-";
      if (isGapChar(ch)) {
        gaps++;
        continue;
      }
      counts[ch] = (counts[ch] ?? 0) + 1;
      weighted[ch] = (weighted[ch] ?? 0) + w[r];
    }
    const depth = n - gaps;
    out[c] = { counts, weighted, gaps, depth, occupancy: n ? depth / n : 0 };
  }
  return out;
}

/** Shannon entropy in bits. H = −Σ pᵢ log₂ pᵢ */
export function shannonEntropy(col: ColumnComposition, policy: GapPolicy = "ignore", rowCount = 0): number {
  const total = policy === "symbol" ? rowCount : col.depth;
  if (total <= 0) return 0;
  let H = 0;
  for (const s in col.counts) {
    const p = col.counts[s] / total;
    if (p > 0) H -= p * Math.log2(p);
  }
  if (policy === "symbol" && col.gaps > 0) {
    const p = col.gaps / total;
    if (p > 0) H -= p * Math.log2(p);
  }
  return H;
}

/** Entropy-based conservation, normalised to [0,1]. */
export function entropyConservation(
  col: ColumnComposition,
  alphabetSize = 20,
  policy: GapPolicy = "ignore",
  rowCount = 0
): number {
  const maxBits = Math.log2(policy === "symbol" ? alphabetSize + 1 : alphabetSize);
  const H = shannonEntropy(col, policy, rowCount);
  return maxBits > 0 ? Math.max(0, Math.min(1, (maxBits - H) / maxBits)) : 0;
}

/**
 * Jensen-Shannon divergence of the column distribution from a background.
 *
 *   r  = λp + (1−λ)q
 *   JSD = λ·Σ pᵢ log₂(pᵢ/rᵢ) + (1−λ)·Σ qᵢ log₂(qᵢ/rᵢ)
 *
 * Bounded [0,1] with log base 2. Higher = more diverged from background = more informative.
 */
export function jensenShannon(
  col: ColumnComposition,
  background: Record<string, number> = BLOSUM62_BG,
  lambda = 0.5,
  useWeights = true
): number {
  const src = useWeights ? col.weighted : col.counts;
  let total = 0;
  for (const s in src) if (background[s] != null) total += src[s];
  if (total <= 0) return 0;

  let jsd = 0;
  for (const s of Object.keys(background)) {
    const p = (src[s] ?? 0) / total;
    const q = background[s];
    const r = lambda * p + (1 - lambda) * q;
    if (r <= 0) continue;
    if (p > 0) jsd += lambda * p * Math.log2(p / r);
    if (q > 0) jsd += (1 - lambda) * q * Math.log2(q / r);
  }
  return Math.max(0, Math.min(1, jsd));
}

export interface ConservationResult {
  jsd: Float32Array;
  entropy: Float32Array;
  entropyConservation: Float32Array;
  occupancy: Float32Array;
  weights: Float64Array;
  composition: ColumnComposition[];
  /** the exact semantics used, for the UI label and every export header */
  label: string;
}

/** The full conservation pass. This is what the app calls. */
export function computeConservation(
  rows: readonly string[],
  opts: ConservationOptions = {}
): ConservationResult {
  const {
    gapPolicy = "ignore",
    weightByOccupancy = true,
    gapCutoff = 0.3,
    lambda = 0.5,
    window = 3,
    windowWeight = 0.5,
    useHenikoff = true,
    alphabetSize = 20,
  } = opts;

  const n = rows.length;
  const L = n ? rows[0].length : 0;
  const weights = useHenikoff ? henikoffWeights(rows) : new Float64Array(n).fill(1);
  const composition = compositionMatrix(rows, weights);

  const raw = new Float32Array(L);
  const entropy = new Float32Array(L);
  const entCons = new Float32Array(L);
  const occupancy = new Float32Array(L);

  for (let c = 0; c < L; c++) {
    const col = composition[c];
    occupancy[c] = col.occupancy;
    entropy[c] = shannonEntropy(col, gapPolicy, n);
    entCons[c] = entropyConservation(col, alphabetSize, gapPolicy, n);
    raw[c] = jensenShannon(col, BLOSUM62_BG, lambda, useHenikoff);
  }

  // Window term: reward conserved local blocks. S'(i) = (1−b)·S(i) + b·mean(neighbours)
  const jsd = new Float32Array(L);
  for (let c = 0; c < L; c++) {
    let sum = 0,
      k = 0;
    for (let j = Math.max(0, c - window); j <= Math.min(L - 1, c + window); j++) {
      if (j === c) continue;
      sum += raw[j];
      k++;
    }
    const neighbourMean = k ? sum / k : raw[c];
    let s = (1 - windowWeight) * raw[c] + windowWeight * neighbourMean;
    if (weightByOccupancy) s *= occupancy[c];
    if (occupancy[c] < gapCutoff) s = 0;
    jsd[c] = s;
  }

  const label =
    `JSD (Capra & Singh 2007), λ=${lambda}, window=${window}, b=${windowWeight}` +
    `${useHenikoff ? ", Henikoff-weighted" : ", UNWEIGHTED"}` +
    `; gaps ${gapPolicy === "ignore" ? "ignored + renormalised" : "counted as a symbol"}` +
    `${weightByOccupancy ? " × occupancy" : ""}, cutoff ${gapCutoff}`;

  return { jsd, entropy, entropyConservation: entCons, occupancy, weights, composition, label };
}

/**
 * Sequence-logo information content, in bits, with the small-sample correction.
 *
 *   R = log₂(s) − (H + eₙ),   eₙ = (s−1) / (2·ln2·N)
 *
 * Omitting eₙ inflates information content for shallow alignments — a column of three
 * identical residues looks like maximal information when it is mostly sampling noise.
 */
export function informationContent(col: ColumnComposition, alphabetSize = 20): number {
  if (col.depth <= 0) return 0;
  let H = 0;
  for (const s in col.counts) {
    const p = col.counts[s] / col.depth;
    if (p > 0) H -= p * Math.log2(p);
  }
  const en = (alphabetSize - 1) / (2 * Math.LN2 * col.depth);
  return Math.max(0, Math.log2(alphabetSize) - (H + en));
}

/** Letter heights for a logo stack, smallest first (draw bottom-up). */
export function logoStack(col: ColumnComposition, alphabetSize = 20): { symbol: string; bits: number }[] {
  const R = informationContent(col, alphabetSize);
  const out: { symbol: string; bits: number }[] = [];
  for (const s in col.counts) out.push({ symbol: s, bits: (col.counts[s] / col.depth) * R });
  return out.sort((a, b) => a.bits - b.bits);
}
