/**
 * Pairwise percent identity (extracted from main.ts, AW-10 / AW-17).
 *
 * PID has several incompatible denominators (Clustal PID1–4) and the numbers move
 * several points between them — on the bundled globin set, α vs β globin is 46.4 % over
 * both-residue columns, 45.8 % over the shorter sequence and 38.9 % over all alignment
 * columns. Reporting a bare number is therefore meaningless, so the definition in force
 * is exported alongside the function and written into every export header and the UI.
 */

const GAPS = "-.~ ";
const isGap = (c: string) => GAPS.includes(c);

/** The denominator in force. Stated in the sidebar and in every export header. */
export const PID_DEFINITION =
  "percent identity = identical residues / columns where neither sequence has a gap " +
  "(gap-vs-residue and gap-vs-gap columns excluded)";

/** Percent identity of two aligned strings under PID_DEFINITION. */
export function pairIdentity(a: string, b: string): number {
  const L = Math.min(a.length, b.length);
  let same = 0, valid = 0;
  for (let c = 0; c < L; c++) {
    const x = a[c], y = b[c];
    if (isGap(x) || isGap(y)) continue;
    valid++;
    if (x.toUpperCase() === y.toUpperCase()) same++;
  }
  return valid ? (100 * same) / valid : 0;
}

/** Symmetric matrix of pairwise identities, 100 on the diagonal. */
export function identityMatrix(seqs: string[]): number[][] {
  const n = seqs.length;
  const M = Array.from({ length: n }, () => new Array(n).fill(100));
  // Same arithmetic as pairIdentity on character codes (0 = gap): this is the slowest step
  // of loading a large alignment, and strings made it several times slower still.
  const coded = seqs.map((s) => Uint16Array.from(s.toUpperCase(), (c) => (isGap(c) ? 0 : c.charCodeAt(0))));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = coded[i], b = coded[j], L = Math.min(a.length, b.length);
      let same = 0, valid = 0;
      for (let c = 0; c < L; c++) {
        if (a[c] === 0 || b[c] === 0) continue;
        valid++;
        if (a[c] === b[c]) same++;
      }
      M[i][j] = M[j][i] = valid ? (100 * same) / valid : 0;
    }
  return M;
}

/** Mean of the off-diagonal entries. 100 for a single sequence. */
export function meanIdentity(M: number[][]): number {
  const n = M.length;
  if (n < 2) return 100;
  let s = 0, k = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { s += M[i][j]; k++; }
  return s / k;
}
