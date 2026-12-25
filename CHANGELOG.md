# Changelog

All notable changes to alignment-workbench are documented here.

## [0.2.2] — 2026-12-24 (improvement loop, round 3, branch `claude/loop-2026-12`)

### Numbers change

- Numbers change: **`* : .` conservation symbols on DNA and RNA, `msa-lite.html`** (screen, figure and `.aln` export).
  Only `*`, the same base in every sequence, is used now. `:` and `.` stand for groups of amino acids, and were given to
  bases that share a letter with one. Example: `ATGCAGTTACGA`, `TTGCGGTTACGA`, `ATGCAGTTACGA` had `:***.*******`, which called A
  and T "strongly similar"; it is now ` *** *******`. Clustal 2.1's own output for DNA does the same (Biopython's example
  file `opuntia.aln`, whose first block, with an A/T and an A/G column, is now reproduced). The legend key and the
  README follow. Sequences read as protein are unchanged; a short peptide taken for DNA (next item) gets only `*` until its type is
  corrected. (ALI-V2-02)
- Numbers change: **short peptides taken for DNA, both versions.** E, F, I, L, P, Q, Z, J and O mean nothing in the
  nucleotide code, so 2 % of them now settles the type as protein, as SOUL.md §7.2 (rule A) says. Example: histone H3
  residues 1 to 13, `ARTKQTARKSTGG` beside `ARTKQTARMSTGG`, was DNA and is protein; in `msa-lite.html` the conservation of
  the K/M column goes from 0.5 to 0.769. `msa-lite.html` had read these as protein until 0.2.0. A peptide with none of those nine letters
  can still be taken for DNA: of random single peptides, 1.3 % at 10 residues (2.0 % in 0.2.1) and 0.03 % at 20 (0.23 %).
  The status line names the type, and the selector corrects it. (ALI-V1-03)
- Numbers change: **DNA and RNA with inosine (I) are read as protein, both versions.** This is a cost of the rule
  above: I is also how inosine is written in primers and tRNA, and one I among 50 letters or fewer is enough. 0.2.1 read
  such files as DNA or RNA. Example: `ATGGACCAYTGYACIGGAAA` beside `ATGGACCAYTGYACIGGTAA`. In `/app`, JSD in the A/T
  column (18) goes from 0.430 to 0.753 and in the invariant G before it from 0.525 to 0.798, and the letters get
  amino-acid colours. In `msa-lite.html`, conservation in the A/T column goes from 0.5 to 0.769, and it keeps the `:`
  that other DNA columns like it lose above (ALI-V2-02). The status line names the type: choose DNA or RNA in the
  selector to correct it. Whether to keep the rule is waiting on the owner. (ALI-V3-01)

### Fixed

- Text copied from a large alignment in `/app` could have its rows out of order if the figure was scrolled before it was fully drawn,
  since 0.2.1. Rows now go into the page in reading order. (ALI-V2-03)
- A Phylip file that adds up both ways is now also refused when, in the reading its layout points to, a sequence cut
  into three or more lines has lines of differing length after the first (a shorter last one aside), or a first line
  longer than the second. One in 600 000 random files, with each record wrapped at its own width, had been read as wrong sequences, with a warning. The cost:
  101 of those files, interleaved and cut at random places, were read correctly with a warning and are now refused. Evenly
  wrapped files are unaffected. (ALI-V2-01)
  Not every uneven file is caught: a first line may be shorter than the second by any amount, so a sequential file of
  4 sequences and 70 columns, its records wrapped at 20, 40, 40 and 20, is still read as interleaved, giving wrong names and
  sequences, with a warning (ALI-V3-02, open).
- For sequences that are not aligned, the legend key no longer gives a colour range for the conservation and identity
  schemes, which colour nothing there; it says the residues are not coloured. Both versions. (ALI-V1-05)

## [0.2.1] — 2026-12-24 (improvement loop, round 2, branch `claude/loop-2026-12`)

### Numbers change

- Numbers change: **`* : .` conservation symbols, `msa-lite.html`** (screen, figure and `.aln` export). A column with a
  gap is now blank, as in Clustal and SOUL.md §9.7; the gaps used to be ignored, so a column with K in one sequence and
  gaps in four was marked `:`, "strongly similar". Example, the built-in five globins (155 columns): 11 of the 17
  gapped columns had a symbol, among them 150 to 155, and none has now; `:` goes from 36 to 29 columns and `.` from 25 to
  21. `*` (25 columns) and columns without gaps are unchanged. The legend key says what a blank means. (ALI-V1-02)

### Fixed

- **Phylip files could load as wrong sequences without a warning, both versions.** When names fill all ten columns with
  letters ("Arabidopsi"), a sequential file can also add up as an interleaved one, with names read as residues, and the
  reverse. Both readings are now worked out. If they differ, the file is read the way its line breaks, indentation and
  blank lines show, with a warning; if those fit both, it is refused and nothing is loaded. That includes a few interleaved files with ten-letter names that 0.2.0
  read correctly: about 1 in 1 400 of the random files tested. (ALI-V1-01)

### Changed

- Large alignments (over 20 000 cells) in `/app` redraw about 2.5 to 6 times faster than in 0.2.0: rows in view are drawn first, rows
  scrolled to as they appear, and the rest within a few seconds. Exports always hold every row and are byte-identical
  to before. (ALI-R1-22)

## [0.2.0] — 2026-12-24 (improvement loop, branch `claude/loop-2026-12`)

`LOOP-2026-12.md` lists every finding with its status, timings, and what could not be verified.

### Numbers change

- Numbers change: **DNA and RNA conservation (JSD), `/app`.** Bases were scored against the amino-acid
  background, so equally invariant columns differed by base and U scored 0. The background is now 0.25 per
  base with U read as T. Example, an invariant column: A 0.798, C 0.918, G 0.789, T 0.844, U 0.000 are all
  0.5488 now. (ALI-R1-01)
- Numbers change: **protein conservation (JSD) in columns with gaps and their neighbours, `/app`.** The gap rules
  now follow SOUL.md §9.5: columns with more than 30 % gaps are not scored (the code dropped only those above
  70 %, and reported them as 0), occupancy is Henikoff-weighted, and it is applied before the window. Unscored
  columns are blank in the figure, empty in the CSV and left out of the mean. Example, the seven globins:
  146 of 163 columns scored, mean 0.637 (was 0.579 over all 163), mean change 0.009 per scored column, largest
  0.094 (column 21, 0.481 to 0.575). Alignments without gaps are unchanged. (ALI-R1-09)
- Numbers change: **pI and net charge with the Bjellqvist pKa set, both versions.** The N-terminal pKa was 9.6; it
  is 7.5, with the published values that depend on the first and last residue. Results now match Biopython to
  0.01 (for pI above 4.05, where its search starts). Example: human myoglobin pI 7.71 to 7.14, α-globin 9.01 to 8.72. The default set (EMBOSS) and Lehninger
  are unchanged. (ALI-R1-08)
- Numbers change: **overlay smoothing defaults, both versions.** Each scale starts at its own window: Hopp–Woods 7,
  volume and polarity 1 (all started at 9). Residues without a value are blank instead of 0: a lone X had a
  volume of 0 Å³. (ALI-R1-24)
- Numbers change: **consensus row, both versions.** A column where fewer than half the sequences have a residue shows
  `-`, as SOUL.md §9.8 requires, and ties go to the lowest letter whatever the row order. Example: the insertion
  found in one of seven globins no longer appears as consensus. The shading is now the share of all
  sequences. (ALI-R1-23)
- Numbers change: **`msa-lite.html` on lowercase, numbered, tagged or uneven input.** Lowercase residues had zero
  charge, 0 % GC and no ORFs; digits and spaces in numbered FASTA became residues and gaps; rows longer than the
  first were cut to its length. A row that is not part of the AlphaFold model's sequence was mapped with offset 0:
  residue 5 of a tagged construct was painted on model residue 5 instead of 3. Such a model is now refused.
  IUPAC-rich DNA is no longer taken for protein, but some short peptides were taken for DNA (mostly corrected in 0.2.2). (ALI-R1-05, 12, 19)
- Numbers change: **identity, conservation and consensus are not reported for unaligned sequences, both versions.**
  The globins showed 17.9 % mean identity before Align and 35.3 % after; now nothing is shown before. (ALI-R1-12)

### Added

- **Legend key for every figure, in both versions**: standalone SVG and PNG, one switch to place it on the figure, and a
  legend text to copy. It is read from the figure's own settings and colours. (ALI-R1-07)
- Phylip reading, sequential and interleaved. (ALI-R1-06)
- A Protein / DNA / RNA selector. (ALI-R1-27)
- A Cancel button for alignments, and the EMBL-EBI job id in the status line and in exports. (ALI-R1-11)

### Fixed

- Loading new data while an alignment or a structure was being computed put the old residues, or the old model, under
  the new names. Late results are discarded, with a message. (ALI-R1-02)
- Clicking a column in a wrapped figure highlighted a residue 80 columns too early for each line. (ALI-R1-03)
- Kalign and MUSCLE in the browser failed every time. The script that hosts copies of them fetched from an address
  that no longer exists, and now fails visibly. (ALI-R1-04)
- Stockholm, NEXUS, project files and other text were read as sequences, names included. They are refused by name, or,
  for projects, opened as projects from any loading route. A Clustal file with a repeated name is refused
  instead of joined into one row. (ALI-R1-06)
- Large sets no longer pre-select EMBL-EBI, and nothing goes to EMBL-EBI or ESMFold, from either version, before
  a dialog is confirmed. Escape means no. (ALI-R1-10)
- EMBL-EBI jobs ask for FASTA with each tool's own parameter, read Clustal if that is what comes back, and survive up
  to four failed status checks in a row. Tested against a simulated service only. (ALI-R1-11)
- Sliders work when dragged. (ALI-R1-13)
- A reloaded project keeps the engine that made it, and `msa-lite.html` records the engine instead of always naming its
  own. (ALI-R1-14)
- Import warnings are shown in full, and stay until dismissed. (ALI-R1-15)
- At phone width the page scrolls, settings fold away and the 3D panel is a sheet that can be closed. (ALI-R1-16)
- The Clustal export opens in Biopython: provenance is on the header line. (ALI-R1-20)
- PNG files record their resolution; captions wrap; overlay settings are stated in the caption; `msa-lite.html`
  exports on white without the selection box; no `rgba()` colours. (ALI-R1-25)
- Dialogs close with Escape and keep the focus. (ALI-R1-26)
- On the dark theme, letters on coloured cells were light on pale and could not be read; they are dark.

### Changed

- "ClustalX" is now called "Clustal residue colours (fixed)": ClustalX colours by column composition, which neither
  version does. (ALI-R1-18)
- The `msa-lite.html` aligner is about seven to ten times faster with identical output. (ALI-R1-21)
- Slider drags redraw at most once per frame, and the identity matrix is five times faster. (ALI-R1-22)
- README rewritten to describe what exists; everything unbuilt is in one Planned list. (ALI-R1-17)

## [0.1.0] — 2026-09-12 (audit fixes, branch `claude/audit-2026-09`)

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
