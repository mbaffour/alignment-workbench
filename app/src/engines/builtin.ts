/**
 * Tier 1, the "instant, offline" engine (AW-5).
 *
 * This is **not** a hand-rolled aligner. It is `biomsa` (biomsalign) by Paul Pillot — a
 * progressive aligner in the ClustalW/MUSCLE lineage (k-mer distances → guide tree →
 * profile/profile alignment), MIT-licensed, bundled into this app and run entirely in
 * this tab. Calling it "our built-in aligner" without saying so would be a citation
 * failure, so the name and version are carried in the UI, in every export header and in
 * the README.
 *
 *   Pillot, P. biomsalign — Multiple Sequence Alignment for the Browser.
 *   https://github.com/ppillot/biomsalign  (MIT)
 *
 * Gap penalties are pinned here rather than left to the package's internal defaults, so
 * that an upstream change to those defaults cannot silently change published alignments.
 * The values below are biomsa 0.3.3's own documented defaults, written out explicitly:
 * the scoring matrices are integer-scaled ×100, which is why the numbers look large.
 * `gapextend` is halved and negated internally (`-11` → a matrix offset of 22), so these
 * are biomsa's units, not BLOSUM units — do not compare them with an EMBOSS -gapopen.
 */

/** Version of the bundled aligner, kept in sync with package.json by the test suite. */
export const BIOMSA_VERSION = "0.3.3";
export const BIOMSA_LABEL = `biomsa ${BIOMSA_VERSION} (progressive)`;
export const BIOMSA_CITATION =
  `biomsa ${BIOMSA_VERSION} (biomsalign, P. Pillot, MIT) — https://github.com/ppillot/biomsalign`;

export interface GapPenalties {
  /** Gap opening penalty, in biomsa's internal ×100 units (negative). */
  gapopen: number;
  /** Gap extension penalty, in biomsa's internal units (negative). */
  gapextend: number;
}

/** biomsa 0.3.3's documented defaults, per alphabet, pinned explicitly. */
export const BIOMSA_DEFAULTS: { amino: GapPenalties; nucleic: GapPenalties } = {
  amino: { gapopen: -300, gapextend: -11 },
  nucleic: { gapopen: -400, gapextend: -60 },
};

/**
 * Align ungapped sequences with the bundled progressive aligner.
 * Input must already be degapped and uppercased — this function does not clean it, so
 * that the caller degaps exactly once for every engine (AW-12).
 */
export async function alignWithBiomsa(
  seqs: string[],
  isProtein: boolean,
  penalties?: Partial<GapPenalties>
): Promise<string[]> {
  const biomsa = (await import("biomsa")).default;
  const type = isProtein ? "amino" : "nucleic";
  const gaps = { ...BIOMSA_DEFAULTS[type], ...penalties };
  return biomsa.align(seqs, { type, gapopen: gaps.gapopen, gapextend: gaps.gapextend });
}

/** One line naming the engine and its exact parameters, for export headers. */
export function biomsaProvenance(isProtein: boolean, penalties?: Partial<GapPenalties>): string {
  const gaps = { ...BIOMSA_DEFAULTS[isProtein ? "amino" : "nucleic"], ...penalties };
  return `${BIOMSA_CITATION}; gapopen=${gaps.gapopen}, gapextend=${gaps.gapextend}, type=${isProtein ? "amino" : "nucleic"}`;
}
