# Changelog

All notable changes to alignment-workbench are documented here.

## [Unreleased] — 2026-09-12 (audit fixes, branch `claude/audit-2026-09`)

Fixes from an independent audit (`AUDIT-2026-09.md` has the full disposition table). `app/package.json`
stays at `0.1.0`; no version bump was made as part of this pass.

### Fixed

- **Correctness (P0).** `reorderLike()` could mis-assign an aligner's output to the wrong row when
  a FASTA id was renamed or duplicated by kalign/MUSCLE/EBI — a scrambled-but-rectangular alignment
  that nothing downstream could detect. Replaced with `reattachAligned()`, which matches on id, then
  on ungapped residue content, and throws naming the offending rows rather than guessing. (AW-1)
- **Published constants.** The JSD conservation background did not match the Capra & Singh table it
  was labelled and exported under (up to 0.022 error on a [0,1] scale); Zappo coloured histidine as
  acidic instead of basic; the nucleotide colour scheme had C and T transposed, with a unit test
  that had enshrined the swap. All three corrected against their cited sources, with non-tautological
  tests added. (AW-2, AW-3, AW-4)
- **Third-party aligner disclosure.** `/app`'s "built-in progressive aligner" is the third-party
  `biomsa` (biomsalign) package; it is now documented and cited in code, surfaced in the engine
  dropdown label and the new About/Cite panel, with its gap-penalty defaults pinned explicitly and
  covered by known-answer tests. (AW-5)
- **Structure mapping.** `modelOffset()` returned the same value (0) for both a perfect sequence
  match and a failed one, silently mis-mapping conservation colouring, the column↔residue highlight,
  CA-deviation colouring and RMSD pairs whenever a FASTA header's accession did not match the row's
  actual sequence (an engineered variant, a trimmed construct, a different isoform). It now returns
  `number | null` and refuses to map on failure, naming the row and accession involved. (AW-6)
- **Privacy.** `/app` fetched 3Dmol.js from a CDN, contradicting the README's privacy table. It is
  now a pinned (2.4.2) npm dependency, bundled in its own lazy chunk — the app works offline. (AW-7)
- **Dead code removed.** `structure/superpose.ts` (273 lines, never imported) and the `molstar`,
  `jspdf`, `svg2pdf.js` dependencies it pulled in (~100 MB installed by every `npm ci` for code that
  never reached the bundle) are deleted. (AW-8)
- **Consent before sending sequences to a third party.** Pressing Fold could fall through to POSTing
  a full sequence to Meta's ESMFold endpoint with no confirmation. A blocking dialog now names the
  endpoint, operator and residue count first. (AW-9)
- **PID denominator disclosure.** The percent-identity definition and the engine that produced an
  alignment are now written into every text export header and shown in `/app`'s sidebar, on both
  artefacts. (AW-10)
- **PDB parsing.** `caCoordinates` now reads one chain and skips non-blank/A altLocs instead of
  silently letting the last chain in a multi-chain PDB overwrite every earlier one; the duplicate
  `plddtByResidue` implementation was consolidated to one. (AW-11)
- **Engine input consistency.** Degapping now happens once, before any engine branch, so the WASM
  and EBI aligners receive the same ungapped input the built-in engine already got — previously,
  re-aligning an already-aligned file silently fed gap characters to engines that handle them
  inconsistently. (AW-12)
- **FASTA import hardening.** Sequence lines are now stripped of non-residue characters (an
  NCBI-style numbered/blocked FASTA no longer turns digits into residues and spaces into silent gap
  columns); duplicate ids are detected and reported; ragged alignment input is reported instead of
  silently right-padded. (AW-14)
- **TM-score honesty.** The structure panel's "TM-score" is now labelled as a lower bound computed
  over the alignment's own columns (not a TM-align-optimised search), and both asymmetric
  normalisations promised by the README are now computed and shown. (AW-15)
- **Test coverage.** Added known-answer alignment tests for the built-in aligner and the
  reattachment logic, extracted and tested the IO/PID/consensus code that had accumulated in
  `main.ts`, and added smoke-test coverage driving `msa-lite.html` through the README's own
  60-second demo (rectangularity, residue integrity, SVG text-not-path output, canonical BLOSUM62,
  the globin PID fixture). Test files: 7 → 13; tests: 140 → 238. (AW-17)
- **PNG export honesty.** `svgToPngBlob` now returns the effective DPI and whether resolution was
  capped at the browser's canvas limit, and the filename/status line use that effective value
  instead of the requested one. (AW-18)
- **About/Cite panel added**, listing every engine actually invoked with its version, the
  data-source licences, the PID definition, and stating plainly that no model is called anywhere.
  (AW-19)
- **Export sanitisation.** CSV writers now quote fields and defuse leading `=+-@` (formula-injection
  in Excel); `transformPdb` drops decimal places instead of overflowing the PDB format's fixed
  8-column coordinate field at `|v| >= 10000`; Phylip's 10-character id truncation now reports
  collisions instead of silently merging names. (AW-20)
- **Alphabet/accession detection.** IUPAC ambiguity codes no longer push a nucleotide alignment
  toward "protein" classification; the lite artefact's accession sniff now accepts the 10-character
  UniProt form that `/app` already handled. (AW-23, partial — see Known gaps)

### Known gaps (not addressed in this pass — see `AUDIT-2026-09.md`)

- **README.md was not updated by this branch at all.** It still: describes ~30 features present in
  neither artefact with no "planned" marker in the Features list itself (AW-13); cites the now-fully
  -deleted Mol\* module in "Papers to cite" and the Status table (leftover from AW-8's cleanup);
  carries a stray Windows path as its first line and self-contradicts on whether `msa-lite.html`
  supports superposition (AW-21); and still references a non-existent `examples/` directory (AW-24).
- Profile/profile scoring in `msa-lite.html` still ignores column occupancy — a 9/10-gap column
  scores as strongly as a full one (AW-16).
- No end-gap-free (semi-global) alignment mode; terminal gaps still carry a full affine penalty and
  the DP still ties toward an internal gap over a terminal one (AW-22).
- `engines/ebi.ts` and `structure/panel.ts` remain without a dedicated test file (AW-17, remaining
  part).
- k-mer size still disagrees between artefacts (lite `k=2` vs `/app` `k=3`); unknown residues still
  score a flat −1; pI still silently clamps to [0,14]; `reverseComplement` still maps gaps to `N`
  (AW-23, remaining parts).
