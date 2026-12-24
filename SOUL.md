# SOUL.md — MSA Alignment Workbench

> **This document is the soul of the project: the single source of truth.**
> Every implementation decision, formula, constant, endpoint and gotcha lives here.
> Code that disagrees with this document is wrong — fix the code, or change this document
> deliberately and say why.

**Status:** specification v1 · **Scope:** protein + nucleotide · **Deployment:** static, no backend

---

## How to read this

| If you are… | Start at |
|---|---|
| Deciding whether to use the tool | §1 Vision, §4 Feature catalog |
| Implementing it | §6 Coordinate map (build this first), then §5 Architecture |
| Adding an analysis metric | §9 Algorithms |
| Adding a colour or property overlay | §10 Properties, §11 Colour & LUTs |
| Working on annotations | §10.7 Annotation system |
| Working on 3D structure | §14 Structure module |
| Wiring an external service | §15 Integration map |
| Planning work | §17 Roadmap & risks |

**Non-negotiables.** Three decisions are settled and everything else assumes them:
the **coordinate map is the spine** (§6); **one engine, two alphabet modes** (§7);
**client-side-first and static-hostable** (§5). Do not relitigate these.

---

## Table of contents

1. Vision & design thesis
2. Principles
3. Personas & core journeys
4. Feature catalog
5. Architecture & module map
6. The coordinate map (the spine)
7. Alphabet descriptor, mode switch & the codon bridge
8. Alignment engines
9. Analysis & metrics — algorithms
10. Physicochemical properties, overlays & annotation
11. Colour, colormaps & the LUT pipeline
12. Input, output & project format
13. Export & the figure studio
14. The structure module
15. External service integration map
16. Reserved extension point: AI assistance (not built)
17. Roadmap, risks, licensing & glossary

---

## 1. Vision & Design Thesis

**MSA Alignment Workbench** is a zero-install, browser-native multiple sequence alignment workbench: it aligns, curates, annotates, analyzes, **folds and superposes structures**, and exports journal-ready figures — for protein *and* nucleotide — as a static site with no backend.

**The promise, in one sentence:** *Paste your sequences and get a publication-quality, structure-aware alignment in under a minute — without installing anything, and without your unpublished data leaving your browser.*

**Who it is for.** Any scientist who has to look hard at an alignment: the bench biologist choosing mutagenesis targets, the structural biologist asking whether conserved columns cluster around a pocket, the microbial genomicist working with 16S or coding nucleotide alignments, and the educator who needs a tool that works on a locked-down laptop in a teaching lab. It is explicitly **not** a bioinformatics-programmer tool. There is no install step, no conda environment, no CLI, and no scripting requirement for anything in the table-stakes set.

**What we are competing with.** Jalview is the feature ceiling (color-scheme catalog, conservation/quality/consensus tracks, logos, linked trees/PCA, external structure coupling via Jmol/Chimera/PyMOL, EPS/SVG/PNG/HTML/BioJSON export). AlignmentViewer 2.0 sets the in-browser performance bar (~23,000 sequences via WebGL). CIAlign sets the bar for transparent cleaning with before/after images. Benchling and Wasabi set the bar for persistence, sharing and reproducible history. We match the Jalview feature floor, then win on three axes desktop tools structurally cannot: **zero install**, **native in-page 3D structure with live conservation painting and real superposition numbers**, and **a real vector figure pipeline**.

### 1.1 Ship artifacts

| Artifact | Build | What it is |
|---|---|---|
| `msa-lite.html` | none (single file, inlined) | Genuinely self-contained. Drop it on GitHub Pages or any static host. Alignment/figure/analysis/annotation core plus a **reduced, clearly-labeled view-only structure panel** (fetch/fold, column↔residue highlight, conservation painting). **No superposition.** |
| `/app` | Vite + TypeScript → static `dist/` | The fuller MVP: WASM aligners, EBI remote engines, the full Mol\* structure module (fold, overlay, RMSD/TM-score, correspondence track, deviation coloring), figure studio, vector PDF. Still 100% static, still no server. |

The split is forced by one hard fact: **Mol\*'s `superpose()` and `tmAlign()` are not re-exported from the CDN/UMD build**, so programmatic, MSA-driven superposition requires a bundler. Static *output* from a bundler is still static. We do **not** rebuild the structure math on 3Dmol.js, which has zero superposition capability.

### 1.2 The three locked architectural decisions

These are decided. Do not relitigate them; every later section assumes them.

**D1 — The per-row gapped↔ungapped coordinate map is the spine.**
Every property, feature, codon, ORF, charge value, GC window, restriction site, tooltip, variant, and structure residue is computed in **ungapped** sequence space and projected onto display columns through a per-row bidirectional `column ↔ ungapped position` map (typed arrays, incremental rebuild on edit). This is the single thing homegrown viewers most often get wrong — an off-by-one in the map silently corrupts every overlay simultaneously, and the bug presents as "the colors look slightly wrong," which nobody catches. **Build `coords/` first, unit-test it before any renderer exists, and never let any module index into a gapped string to derive biology.**

**D2 — One engine, two alphabet modes.**
Protein and nucleotide share the *same* model, coordinate map, renderer, analysis pipeline, and export path, parameterized by a swappable **alphabet descriptor** (`protein | dna | rna`) carrying the symbol set, IUPAC ambiguity expansion, gap characters, default color schemes, background frequencies, and gating flags for alphabet-specific features. **Never fork into two codebases and never branch on `isProtein` deep inside a module** — branch once, at descriptor construction. The codon bridge (coding nucleotide alignments rendered as their protein at codon level, with multiple-of-3 gap enforcement) falls out of the shared coordinate map plus two descriptors, essentially free.

**D3 — Client-side-first, static-hostable.**
The entire MVP is static HTML/JS/WASM on GitHub Pages with **zero backend**. Remote services (EMBL-EBI Job Dispatcher, UniProt, AlphaFold DB, ESM Atlas, RCSB/PDBe, InterPro) are called **directly from the browser** — all verified to return `Access-Control-Allow-Origin: *`. WASM aligners are **self-hosted** under `/app/vendor/biowasm/` so the tool works offline and does not depend on a third-party CDN. The only thing a proxy would ever front is the single `foldSequence()` seam (§14), and it is not built.

### 1.3 The demo that sells the tool

One loop. Everything else is scaffolding for it. It must work end-to-end on `examples/globins.fasta` in under 60 seconds from a cold page load.

1. **Load and align.** Paste globin sequences → alphabet auto-detects as protein → align with the instant in-browser engine → the alignment renders with ClustalX coloring and consensus/conservation tracks.
2. **Find the interesting column.** The conservation track spikes at the proximal histidine. Click the column. It highlights across every row; the column inspector shows the residue frequencies, entropy, and gap fraction.
3. **The residue lights up in 3D.** The structure panel already resolved the row to `AF-P69905-F1` (header accession sniff → else MD5 → UniParc → Swiss-Prot → AlphaFold DB v6), so the AlphaFold model is on screen, **painted by live conservation computed from the alignment the user is currently curating** — not from a server round trip, not from a frozen input. The clicked column's residue is highlighted in the model, sitting right where the heme binds. Provenance is printed in the panel: *"AlphaFold DB v6 (AF-P69905-F1), mean pLDDT 98.1."*
4. **Overlay a second structure.** Pick a second row. Its structure loads (AFDB hit, or ESMFold folds it in ~15–30 s with staged status text). Superposition is driven **by the shared MSA columns**, so the reported RMSD is computed over *exactly the columns the user is looking at* — a number no other MSA viewer reports. TM-score comes back alongside it, with interpretation (**> 0.5 = same fold, ~0.17 = random**), aligned length shown next to RMSD, and low-confidence residues (**pLDDT < 70**) excluded from the fit by default with the excluded count visible. Switch the coloring to **per-column CA deviation**: conservation says the sequences agree here; deviation says the backbones don't.
5. **Export a clean SVG.** One click produces a true vector SVG — text stays text, fonts and CSS inlined, colors and annotations and hidden regions applied — that opens in Illustrator or Inkscape and drops into a figure without a screenshot in sight.

If a change makes any step of that loop slower, less honest, or less obvious, it is the wrong change.

### 1.4 What we are deliberately not building (first pass)

No accounts, no cloud storage, no server-side compute of our own, and **no AI/LLM features** — §16 reserves a clean, documented extension point and nothing more. The tool stays deterministic, offline-capable, and dependency-light. Real-time collaboration, WebGL scale-out, ML trees, coevolution↔contact coupling, variant/VCF overlays, and structural MSA (FoldMason/Foldseek) are roadmap items in §17, not scope.

---

## 2. Principles

**1. Client-side first; the network is an enhancement, never a dependency.**
Parsing, alignment (Tier 1/2), the coordinate map, all analysis, all rendering, and all export run in the browser. Remote services add capability (EBI's Clustal Omega, AlphaFold models, ESMFold, UniProt features) but their absence degrades the tool gracefully instead of breaking it. Practical test: unplug the network after page load and every core workflow — align, curate, color, annotate, analyze, export — must still complete.

**2. Privacy by default; data leaves the browser only on an explicit, visible action.**
Unpublished sequences are the crown jewels of a lab. Nothing is uploaded implicitly — no telemetry, no autocomplete lookups, no background accession resolution. Any operation that transmits sequence (EBI job submission, ESMFold folding, UniParc checksum lookup) is a distinct user action with a one-line statement of *what* is being sent *where*. The EBI contact email is a **user-entered, locally-stored fair-use contact** — never hardcoded, never treated as a credential.

**3. The coordinate map is load-bearing — everything projects through it.**
No module may compute biology from a gapped string. Properties, features, codons, ORFs, tooltips, structure residues, and exported coordinates are all derived in ungapped space and projected. The map is built and unit-tested before the renderer exists, and every edit operation must maintain its invariants incrementally. When something looks subtly wrong across many overlays at once, suspect the map first.

**4. One engine, two alphabets — never two codebases.**
Alphabet differences live in a descriptor object, not in `if` statements scattered through the renderer and analysis. Adding a third alphabet mode (or a reduced alphabet) must be a data change, not a refactor. Corollary: a feature that only makes sense for one alphabet is *gated* by a descriptor flag, not implemented twice.

**5. Deterministic and inspectable — no hidden heuristics.**
Same input plus same parameters yields byte-identical output, every time. Every derived number has a formula in §9 or §10 that a user can find. Recommenders (e.g. the aligner advisor) are rule engines over stated statistics, and the rules are shown. Nothing is silently smoothed, imputed, clipped, or "auto-corrected." If a computation is approximate or sampled, it says so at the point of display.

**6. Label your semantics — a number without its definition is a liability.**
Percent identity has at least four defensible definitions and they disagree by tens of percent; entropy depends on the gap convention; charge depends on the pKa set and pH; conservation depends on sequence weighting. Therefore: every displayed metric carries its definition inline (e.g. *"PID: identities / aligned columns excluding positions gapped in either sequence"*, *"charge at pH 7.4, EMBOSS pKa set"*, *"JSD, Henikoff-weighted, gaps excluded"*), and every export carries the same labels in its header. Scientists will only trust numbers they can reproduce elsewhere; make reproducing them trivial.

**7. Non-destructive and reversible.**
Trimming, masking, hiding, cleaning, and reordering are **view/derivation layers over the original data**, never in-place destruction. Manual gap edits go through a command stack with full multi-step undo/redo. The original input is always recoverable, and cleaning operations emit a transparent before/after account of exactly which rows and columns were removed and why.

**8. Reuse commodity, build the differentiator.**
Buy (i.e. depend on) what is solved and permissively licensed: Mol\* for molecular graphics, LogoJS for logos, phylotree.js for trees, biomsa and biowasm/Aioli for alignment engines. Build by hand what no library does well: the coordinate map, the SVG-first renderer (no existing library does editing + custom color + true vector export), the analysis layer off one shared per-column composition matrix, and the structure↔column mapping. Every dependency must be MIT/BSD-compatible and must justify its bundle cost; Mol\* (~5 MB) is worth it and lives behind a dynamic import.

**9. Accessibility and non-programmer friendliness are features, not polish.**
Color-blind-safe palettes plus a live CVD simulator (~8% of male readers have a color vision deficiency, and journals increasingly require it), dark mode, keyboard navigation, ARIA labeling of the virtualized grid, real tooltips, curated example datasets that load in one click, and plain-language errors that say what happened and what to do. A staged status message ("Checking AlphaFold DB…" → "Folding with ESMFold (~15–30 s)…") beats a silent spinner every time; a 28-second silent spinner reads as a hang.

---

## 3. Personas & Core Journeys

### 3.1 Personas

| Persona | Who they are | What they need | What breaks them today |
|---|---|---|---|
| **P1 — Maya, bench biologist** (protein biochemist, no CLI) | Studies one enzyme family; runs mutagenesis and activity assays | Align ~10–40 homologs, see which positions are conserved, pick mutagenesis targets, put a clean figure in a paper | Desktop installs blocked by IT; screenshots of web viewers are unusable as figures; no idea which aligner to pick |
| **P2 — Tomas, structural biologist** | Solves/predicts structures; thinks in 3D | See conservation *on the model*; overlay a homolog; know where sequences agree but backbones don't | Sequence and structure live in different apps; ConSurf needs a server round trip and a frozen input alignment; getting an RMSD over *his* columns means writing PyMOL scripts |
| **P3 — Aisha, microbial genomicist / phylogeneticist** | Marker genes, 16S, operons, coding nucleotide alignments | Codon-aware view, translation, GC/GC-skew, ORFs, trimming, NJ tree, exports for RAxML/IQ-TREE | Nucleotide support in web viewers is an afterthought; frame breaks after manual editing go unnoticed |
| **P4 — Dr. Chen, educator** (+ 30 students on mixed hardware) | Teaches molecular evolution / protein structure | Something that works on any laptop with zero install, loads an example in one click, and is shareable as a link or a file | Course tools require installs and licenses; every semester a third of the class can't get set up |

### 3.2 Core journeys

**J1 — Paste to publication figure (P1, MVP).**
1. Open `msa-lite.html` (or `/app`); paste 24 unaligned protein sequences into the input box.
2. Alphabet auto-detects as **protein**; the header banner states the detection and offers an override.
3. The **aligner advisor** inspects count, length CV, and a k-mer identity estimate and recommends an engine with a one-line plain-language rationale; accept it.
4. Alignment runs in-browser (Tier 1). The SVG viewer renders with a ruler, minimap, consensus row, conservation histogram, and occupancy track.
5. Switch coloring to **conservation-thresholded ClustalX**; drag-select the two most conserved blocks and add user annotations labeled "P-loop" and "catalytic".
6. Open export: choose a column range, wrap width 60, font Arial 9 pt; export **editable SVG** and **600 dpi PNG**.
7. Save the project JSON locally. Nothing has left the browser.

**J2 — Conserved column → residue on the model (P1/P2, MVP; the headline loop).**
1. With the alignment loaded, the per-row gutter shows a structure affordance per sequence: an **AFDB badge**, a **Fold** button, or a greyed marker with a reason.
2. Click the AFDB badge on the reference row. Resolution runs header-accession sniff → MD5 → UniParc `checksum:` → Swiss-Prot accession → AlphaFold DB; the model loads with provenance and mean pLDDT printed in the panel.
3. Set structure coloring to **conservation**; the model repaints from the live per-column scores, and repaints again whenever the alignment is edited or the sequence subset changes.
4. Click a conserved alignment column → the mapped residue highlights in 3D and the camera focuses it. Click a residue in 3D → the alignment scrolls to and selects its column.
5. Hover any residue: the tooltip shows conservation score, column index, ungapped position, and pLDDT band.
6. If the row is a novel/designed sequence with no AFDB hit, press **Fold**: the ungapped row sequence (≤ **400 aa**; validated client-side) is folded by ESMFold with staged status; pLDDT is rescaled **×100** at load; the result is cached in IndexedDB by sequence hash and labeled *"ESMFold v1 (single-sequence, no MSA)"* — never presented as equivalent to AlphaFold.

**J3 — Overlay two structures and get a real number (P2, v1, `/app` only).**
1. Load structures for two rows (any mix of AFDB and ESMFold).
2. Select the column range of interest — say, the catalytic domain only.
3. Press **Superpose over selected columns**. CA atoms are collected from residues occupying shared columns, **in column order**, and fed to Mol\*'s `superpose()`; residues with pLDDT < 70 are excluded by default, with the excluded count shown and a visible toggle.
4. Read **RMSD over exactly those columns**, with aligned length beside it, and **TM-score** with its interpretation band (> 0.5 same fold, ~0.17 random).
5. Press **Structure-only alignment** (`tmAlign`) to get the independent, structure-derived correspondence; it renders as a track against the sequence alignment. **Where the two disagree is where the MSA is wrong** — jump to those columns and hand-curate.
6. Switch structure coloring to **per-column CA deviation** and see the regions where conserved sequence and divergent backbone coincide.
7. Export the alignment SVG with the correspondence track included; export the superposed coordinates as PDB.

**J4 — Coding nucleotide alignment, codon-aware (P3, MVP core / v1 tracks).**
1. Load `16S.fasta` or a CDS set; alphabet auto-detects as **DNA**.
2. Toggle **codon view**: the alignment renders as its protein at codon level, gap insertion is constrained to multiples of 3, and any frame break is flagged in the affected row's gutter.
3. Turn on the **GC content** (window 100 bp) and **GC-skew** tracks; turn on **codon-position coloring** for frame +1.
4. Run **ORF detection** across 6 frames with a minimum-length threshold; ORFs render as directional arrow features.
5. Hand-edit two ragged 5′ ends; undo one edit; the coordinate map, tracks, translation, and ORFs all update incrementally and stay consistent.
6. Trim ragged ends and low-occupancy columns with a **live, non-destructive preview**; accept, then read the before/after report of exactly what was removed.
7. Build an **NJ tree** from a labeled distance model, sort rows by tree order, and export Phylip + Newick for downstream ML inference.

**J5 — Curate, re-run, and document (P1/P3, v1).**
1. Align once with the in-browser engine; align the same input again via **EBI Clustal Omega** (contact email entered once and stored locally).
2. Open **aligner diff**: a column-level concordance strip shows where the two alignments agree, with shifted blocks highlighted.
3. Keep the better one; hand-curate three ambiguous loop regions with gap-drag editing; every step lands on the undo stack.
4. Open the **provenance manifest**: engine name and exact version, full parameter set, SHA-256 of the inputs, trimming steps, timestamps.
5. Generate a **Methods paragraph and figure caption** deterministically from that manifest, copy to clipboard.
6. Save the project JSON; a colleague opens it later and reproduces the exact view, colors, annotations, hidden regions, and metric definitions.

**J6 — Classroom in one link (P4, MVP).**
1. Students open a single URL — the hosted `/app`, or a `msa-lite.html` dropped on the department web server. No install, no account, works on Chromebooks.
2. One click loads the **globins** example (bundled FASTA plus a precomputed alignment, so it appears instantly with no compute).
3. Students drag the **pH slider** and watch Asp/Glu/His charge flip in the charge overlay — an intuition that normally takes a lecture.
4. They toggle the **CVD simulator** and discover their favorite color scheme is unreadable in deuteranopia, then switch to a CVD-safe palette.
5. They click a conserved column and see it light up on the AlphaFold model.
6. They export a PNG for their lab report and email the project JSON to the instructor, who opens the exact same view.

---

## 4. Feature Catalog

**Phase tags:** **MVP** = ships in the first pass. **v1** = next release. **v2** = roadmap (§17), documented not built.
**Artifact tags:** **L** = `msa-lite.html`. **A** = `/app` bundled site. **L+A** = both.

### 4.1 Table-stakes

Non-negotiable for credibility against Jalview / UGENE / Geneious / AlignmentViewer 2.0. **If any single row here is missing, the tool reads as a toy. Ship all of §4.1 before any differentiator that is not structurally required by the demo loop.**

#### 4.1.1 Input / IO

| # | Feature | Phase | Where | Notes |
|---|---|---|---|---|
| T1 | Multi-format import with auto-detection: FASTA/Pearson, aligned FASTA, Clustal (`.aln`) | MVP | L+A | Format friction is the #1 bounce reason |
| T2 | Extended formats: Stockholm/Pfam, PHYLIP (interleaved **and** sequential), NEXUS, MSF/GCG, PIR/NBRF, A2M/A3M, Selex | v1 | A | A2M/A3M case-and-dot semantics must be correct, not stripped |
| T3 | Alphabet auto-detect (DNA/RNA/protein) with a visible, user-overridable verdict | MVP | L+A | Never silently guess; always show the call |
| T4 | Load by paste, file open, drag-drop, remote URL | MVP | L+A | |
| T5 | Accession fetch: UniProt, NCBI E-utilities, Ensembl, RCSB/PDBe | v1 | A | Explicit user action (Principle 2) |
| T6 | Export alignment in many formats: FASTA, aligned FASTA, Clustal, Stockholm, PHYLIP, NEXUS, MSF, PIR + degapped variants | MVP (FASTA/Clustal) · v1 (rest) | L+A | |
| T7 | Versioned JSON project save/load with schema migrations | MVP | L+A | Captures sequences, alignment, annotations, colors, hidden regions, tracks, metric definitions |
| T8 | Separate export of consensus, features, annotations, and trees | v1 | A | |

#### 4.1.2 Alignment engines

| # | Feature | Phase | Where | Notes |
|---|---|---|---|---|
| T9 | Compute a **new** MSA from unaligned input (not just view one) | MVP | L+A | A tool that only views is a viewer, not a workbench |
| T10 | Accept pre-aligned input and skip alignment | MVP | L+A | |
| T11 | Multiple selectable engines with a visible engine/parameter record | MVP (T1 pure-JS) · v1 (T2 WASM, T3 EBI) | L: T1 · A: all | Tiers and exact call flows in §8 |
| T12 | Realign a selection / add sequences to an existing alignment | v1 | A | Splice back respecting surrounding columns |
| T13 | Reference/anchor sequence with dual numbering (alignment coords **and** reference-ungapped coords), insertions bracketed vs the anchor | MVP | L+A | Biologists reason in reference coordinates ("spike 614"); falls straight out of D1 |

#### 4.1.3 Viewer & editing

| # | Feature | Phase | Where | Notes |
|---|---|---|---|---|
| T14 | Virtualized SVG-first renderer — only visible cells drawn, never one DOM node per cell | MVP | L+A | Same representation serves hit-testing and vector export |
| T15 | Overview / minimap with draggable viewport rectangle | MVP | L+A | |
| T16 | Wrap/unwrap, zoom, font and column-width scaling, position ruler | MVP | L+A | Wrapped mode is essential for figures |
| T17 | Manual gap/residue block editing: insert/delete gaps, drag-slide blocks, explicit lockable "allow editing" mode, rectangularity enforced | MVP | L+A | The core daily curation task |
| T18 | Full multi-step undo/redo over edits, sorts, hides, and annotation changes | MVP | L+A | Editing without undo is unusable |
| T19 | Selection: columns, rows, rectangular blocks, named sequence groups | MVP | L+A | Selection is the substrate for coloring, hiding, subsetting, subfamily analysis, and superposition |
| T20 | Sort/reorder by name, length, group, tree order, %identity to a chosen reference; manual drag reorder | MVP (name/length/%ID) · v1 (tree order) | L+A | |
| T21 | Hide/reveal columns and sequences, with hidden state round-tripping through exports | v1 | A | Index-remapping layer between model and renderer |
| T22 | Find/search over names and residues: literal, regex, and IUPAC-expanded motifs, with jump-to-hit highlighting | MVP | L+A | |
| T23 | Translate / codon view / reverse-complement for nucleotides (NCBI genetic-code tables, all 6 frames) | MVP (translate + codon color) · v1 (full 6-frame/rev-comp) | L+A | Table-stakes **for nucleotide**; codon-preserving gap editing is multiples of 3 |

#### 4.1.4 Color & annotation

| # | Feature | Phase | Where | Notes |
|---|---|---|---|---|
| T24 | Standard color-scheme catalog: ClustalX, Zappo, Taylor, Hydrophobicity, Helix propensity, Strand propensity, Buried index, Nucleotide, Purine/Pyrimidine, RNA-helix, BLOSUM62, %identity | MVP (core 8) · v1 (full set) | L+A | Match Jalview's palette to remove adoption friction |
| T25 | Conservation/consensus-thresholded coloring ("color only above N% identity", ClustalX-style) | MVP | L+A | The most publication-useful mode |
| T26 | Consensus track with selectable rules (majority, threshold, IUPAC ambiguity for nt) plus per-column % | MVP | L+A | |
| T27 | Conservation and alignment-quality tracks as histograms | MVP | L+A | Formulas in §9; gap convention stated on the track |
| T28 | Occupancy / coverage / gap-fraction track | MVP | L+A | Exposes ragged ends and insertion columns at a glance |
| T29 | Column statistics inspector — residue frequencies, entropy, gap %, consensus residue | MVP | L+A | Hover and click-to-pin |
| T30 | Sequence feature rendering from GFF3/BED/UniProt: domains, active/binding sites, PTMs, signal/TM, disulfides, exons | v1 | A | 1-based-inclusive vs 0-based-half-open reconciliation is mandatory (§10) |
| T31 | User-created annotations: drag-select a region → label, color, category | MVP | L+A | |
| T32 | Custom annotation rows (numeric line/bar, symbol, text), importable and exportable | v1 | A | |
| T33 | Tooltip / hover residue inspector aggregating everything known at that position | MVP | L+A | The convergence point of every overlay |

#### 4.1.5 Analysis & metrics

| # | Feature | Phase | Where | Notes |
|---|---|---|---|---|
| T34 | Sequence-logo track: information content in bits, with the small-sample correction `e_n`, plus a probability-mode toggle | MVP | L+A | |
| T35 | Per-column Shannon entropy | MVP | L+A | Gap convention documented and displayed |
| T36 | Pairwise %identity / distance matrix with sortable table and heatmap, exportable | v1 | A | Worker-computed; **PID definition labeled on the panel and in the export header** |
| T37 | Distance trees: Neighbor-Joining and UPGMA → Newick | v1 | A | JC/Kimura corrections selectable and labeled |
| T38 | Alignment summary report: #sequences, length, %gaps, #conserved columns, mean pairwise identity, composition | MVP | L+A | Doubles as the Methods-paragraph seed |
| T39 | Nucleotide composition stats: GC%, GC-skew (windowed) | MVP (GC%) · v1 (skew) | L+A | |

#### 4.1.6 Export & figures

| # | Feature | Phase | Where | Notes |
|---|---|---|---|---|
| T40 | **Editable vector SVG export** — text stays text, CSS and fonts inlined, self-contained | MVP | L+A | The single most important export; opens clean in Illustrator/Inkscape |
| T41 | Hi-DPI PNG export (300/600 dpi presets) with colors, annotations, and hidden regions applied | MVP | L+A | Watch canvas taint and max-dimension limits (§13) |
| T42 | Vector PDF export | v1 | A | via SVG → svg2pdf/jsPDF |
| T43 | Figure customization before export: column range, sequence subset, fonts, point size, wrap width, copy-to-clipboard | MVP (basic) · v1 (full studio, D5 below) | L+A | Real figures show a region, not the whole alignment |

### 4.2 Differentiators

Ranked. **Tier S** items are strategic anchors — build them regardless of value/effort ratio, because they define the product. Tiers A–C are ordered by value ÷ effort, with reuse of the coordinate map and structure-mapping layers already folded into the effort estimate.

#### Tier S — strategic anchors

| # | Feature | Value / Effort | Phase | Where |
|---|---|---|---|---|
| **S1** | **Fold-on-demand + bidirectional column↔residue 3D linkage.** Per-row structure affordance; AFDB lookup (header sniff → MD5 → UniParc → Swiss-Prot → AlphaFold DB v6, no length cap) with ESMFold fallback (≤400 aa, CORS-simple POST, ×100 pLDDT rescale, retry-once-on-5xx, IndexedDB cache). Click a column → residue lights up; click a residue → column selects. | **Very high / High.** The killer loop no lightweight web viewer does well. The residue↔column map it forces is reused by S2, S3, D9, D10, and every v2 structural feature — which is why it is built first and robustly. | MVP | L (view-only, reduced) · A (full) |
| **S2** | **Live conservation-to-structure painting.** Per-column conservation recomputed as the user curates and painted onto the model instantly, with optional Henikoff weighting. | **High / Medium** (reuses S1's map). Genuinely novel versus a server-round-trip ConSurf on a frozen input alignment. | MVP | L+A |
| **S3** | **MSA-column-driven superposition.** RMSD computed over *exactly the selected columns* (CA Loci in column order), TM-score with interpretation bands, structure-derived correspondence track rendered against the sequence alignment, pLDDT<70 exclusion by default. | **Very high / Medium-High** (Mol\* provides the math; the matching is ours). Nobody else's MSA viewer reports an RMSD over the user's own columns, and *"where the structure correspondence disagrees with the sequence alignment"* is where the MSA is wrong. | v1 | **A only** |
| **S4** | **Publication figure studio.** Live SVG, journal presets (column widths, fonts, point sizes, 300–600 dpi), named figure regions exported as panels, draggable brackets/labels/arrows/SS cartoons, dark mode, SVG/PDF/PNG. | **Very high / High.** Getting a journal-compliant alignment figure out of current tools is genuinely painful; this converts trial users into citations. | v1 (MVP ships T40–T43 basics) | A |
| **S5** | **Per-column CA deviation coloring.** After superposition, paint the structures by backbone deviation per alignment column: *"the sequences agree here, but the backbones don't."* | **High / Low** — falls out of data S3 already computed. The payoff feature. | v1 | A |

#### Tier A — best value/effort, ship early

| # | Feature | Value / Effort | Phase | Where |
|---|---|---|---|---|
| **D1** | **Charge overlay with a live pH slider** (Henderson-Hasselbalch, selectable pKa sets) + per-sequence and per-column pI by bisection | High / Low-Medium. A direct user ask, immediately legible, and the best 10-second demo after the 3D loop. | MVP | L+A |
| **D2** | **CVD-safe palettes + live deuteranopia/protanopia/tritanopia simulator + dark mode** | Med-High / **Low**. Palettes are LUTs; simulation is a fixed 3×3 color transform. ~8% of male readers; journals increasingly require it. | MVP | L+A |
| **D3** | **Aligner recommender + parameter advisor.** Deterministic rule engine over sequence count, length CV, and a k-mer identity estimate; shows the rule that fired. | High / Low-Medium. Choosing the aligner is the #1 place non-experts go wrong. **Rules only — no LLM.** | MVP | L+A |
| **D4** | **Provenance manifest + one-click re-run.** Engine + exact version, full parameters, SHA-256 input hashes, trimming steps, timestamps. | High / Low-Medium. Requires a single choke-point through which every alignment job launches — design it in from the start, it cannot be retrofitted cheaply. | v1 | A |
| **D5** | **Deterministic Methods paragraph + figure-caption generator** templated from D4 | High / **Low**. Accurate because it is generated from recorded facts. No LLM in the loop (§16). | v1 | A |
| **D6** | **Hydrophobicity / volume / polarity / aromaticity / H-bond overlays** with selectable scales (Kyte-Doolittle w=9, Eisenberg, Hopp-Woods w=7) and hydrophobic moment | High / Low-Medium — same LUT + colormap pipeline as D1. | MVP (KD + volume) · v1 (rest) | L+A |
| **D7** | **Live, clickable logo / conservation / coverage / entropy minimap tracks**, incrementally recomputed in a Worker | High / Medium. Turns static summary tracks into a navigation instrument. | MVP (static) · v1 (clickable/incremental) | L+A |
| **D8** | **JSD conservation (Capra & Singh) with Henikoff sequence weighting** | High / Medium. Substantially better than raw entropy at finding functional sites; the score that paints S2. | v1 (MVP uses entropy) | A |
| **D9** | **AlphaFold pLDDT / PAE tracks + over-interpretation guardrails.** Flag columns where high conservation coincides with pLDDT < 50 or high PAE. | High (unique) / Medium. An opinionated trust feature no MSA tool has: it stops users reading a "conserved motif" out of a disordered region. | v1 | A |
| **D10** | **Nucleotide overlay suite:** purine/pyrimidine, strong/weak, GC and GC-skew windows, codon-position coloring, 6-frame translation, ORF track, IUPAC-aware restriction sites (both strands), CpG islands (≥200 bp, GC ≥ 50%, obs/exp ≥ 0.6) | High / Medium. Most web viewers treat nucleotides as an afterthought; D2 makes this cheap. | MVP (basic) · v1 (ORF/restriction/CpG) | L+A |
| **D11** | **Custom / annotation-driven color schemes** — user-defined LUTs and color-by-annotation-score or by group | Med-High / Medium. Power users encode domain knowledge fixed schemes cannot express. | v1 | A |
| **D12** | **Non-destructive cleaning/trimming engine with a transparent before/after report** (trimAl/Gblocks/CIAlign-style), live preview, exact list of removed rows/columns and why | High / Medium. Reviewers demand transparency; no good web tool exists for this. | v1 | A |

#### Tier B — strong, sequence after Tier A

| # | Feature | Value / Effort | Phase | Where |
|---|---|---|---|---|
| **D13** | **EBI Job Dispatcher remote engines** (Clustal Omega, MAFFT, T-Coffee, MUSCLE, Kalign) with submit→poll→retrieve and version capture into D4 | High / Medium. The only browser route to Clustal Omega, FAMSA-class and T-Coffee quality — none have a browser build. | v1 | A |
| **D14** | **Self-hosted WASM aligners** (kalign, MUSCLE3 via biowasm/Aioli) incl. subset/block realignment | High / High. Offline, privacy-preserving realignment of exactly the region the user cares about. Self-host the `.wasm` — never depend on a third-party CDN. | v1 | A |
| **D15** | **Feature-annotation fetch + feature-settings panel** (UniProt, EBI Proteins, InterPro, PDBe) with per-type visibility, ordering, recolor, score filters | High / Medium. Dense annotation is only useful when filterable; this is what separates a pro tool from a toy. | v1 | A |
| **D16** | **Interactive tree linked to rows** — reroot, collapse clades, clade→row highlight, tree-order sort, prune | High / High. The core evolutionary loop, largely missing from browser tools. | v1 (view + sort) · v2 (edit) | A |
| **D17** | **Secondary-structure & domain tracks** from the loaded structure or from UniProt/InterPro | High / Medium. Reuses S1's residue map; makes figures publishable. | v1 | A |
| **D18** | **Aligner diff / dual-alignment comparison** — column concordance strip, shifted-block overlay, agreement score | Med-High / Medium. Makes alignment uncertainty visible, which is normally invisible to users. | v1 | A |
| **D19** | **Branching command history** — fork the current state, try a different realignment, compare branches | Med / Medium. Pairs naturally with D18. | v2 | A |
| **D20** | **Structure-constrained scoring** — vendored, frozen `tmalign-wasm` used *only* for `-I` fixed-alignment mode: *"score my MSA structurally"* | Med-High (unique) / Medium. Neither Mol\* nor the RCSB API exposes this. Vendor and freeze — the upstream repo is gone. | v2 | A |
| **D21** | **RCSB Pairwise Alignment API** for `fatcat-flexible` (multi-domain conformational change) and `ce-cp` (circular permutation) | Med / Low-Medium. Only for the cases where a single rigid transform is genuinely the wrong model. | v2 | A |
| **D22** | **Embeddable widget / embedding API** (MIT web component, config via attributes or URL) | Med-High / Medium. Distribution flywheel — become the viewer other sites embed. | v2 | A |

#### Tier C — frontier bets (v2+, documented in §17, not built)

| # | Feature | Value / Effort | Phase |
|---|---|---|---|
| **D23** | WebGL scale-out for 10k–100k sequences (instanced glyph atlas, LOD); **SVG stays the export path** | High (moat) / High | v2 |
| **D24** | Coevolution ↔ 3D contact coupling (MI + APC vs Cβ–Cβ < 8 Å contacts) | High (niche) / High | v2 |
| **D25** | Variant / SNP overlay on aligned coordinates (user VCF, gnomAD, ClinVar) with genomic→protein mapping through gaps | High (cross-over) / High | v2 |
| **D26** | RNA secondary structure — Stockholm `SS_cons` import, arc/dot-bracket rendering, RNA-helix coloring | High for RNA / Medium-High | v2 |
| **D27** | PCA / dimensionality reduction of sequences to expose subfamilies and outliers | Med / Medium | v2 |
| **D28** | ML trees (FastTree/IQ-TREE class) via WASM or remote job | Med-High / High | v2 |
| **D29** | FoldMason N-way structural MSA + Foldseek search; **mini3di** 3Di track; structure-guided realignment | High / High. Shared academic queue → explicit user action, RATELIMIT/MAINTENANCE handling, or self-host. | v2 |
| **D30** | Real-time CRDT collaboration + comments pinned to columns (Yjs over edit ops, not the matrix) | High / High. Needs a relay server — violates D3 until it is an explicit opt-in tier. | v2 |
| **D31** | Plugin / scripting API sandboxed in Workers or iframes | Med / Medium-High | v2 |
| **D32** | **AI/LLM layer — DEFERRED.** Natural-language querying via a deterministic, inspectable selection DSL; retrieval-grounded region explanation. §16 specifies the extension point interface **only**; nothing AI ships, and the tool must remain fully functional and deterministic without it. | — | reserved |

---

## 5. Architecture & Module Map

### 5.1 The layering rule

The application is **six layers, strictly acyclic, imports point downward only**. A module may import from any layer below it and from siblings in the same layer *only where the import matrix in §5.4 says so*. There are no exceptions, no "temporary" upward imports, and no barrel file that re-exports across layers (a barrel is how a cycle sneaks in).

The load-bearing consequence: **`coords/` sits at L2 and imports nothing but `model/` and `util/`.** It cannot import `io`, `render`, `analysis`, `annotation`, or `structure`. If you ever feel the need to add such an import, the design is wrong — invert it and pass the value in.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ L6  app/        shell · panels · command bus · undo/redo · project I/O   │
│                 the ONLY layer allowed to mutate document state          │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │
   ┌────────────────────────────┼──────────────────────────────────────┐
┌──▼───────────┐   ┌────────────▼────────────┐   ┌────────────────────▼──┐
│ L5 figure/   │   │ L5 structure/           │   │ L5 export/            │
│ journal      │   │ foldSequence() seam ·   │   │ SVG serialize · PNG   │
│ presets ·    │   │ Mol* panel · residue↔   │   │ raster · vector PDF · │
│ subsetting · │   │ column · superpose ·    │   │ format writers        │
│ CVD sim      │   │ CustomElementProperty   │   │                       │
└──┬───────────┘   └────────────┬────────────┘   └───────────┬───────────┘
   └───────────────────┬────────┴────────────────────────────┘
                       │
┌──────────────────────▼───────────────────────────────────────────────────┐
│ L4  render/   SVG-first layered renderer: glyph layer · overlay layer ·   │
│               track layer · virtualization · hit-testing · minimap        │
│               READ-ONLY consumer. Emits intents, never mutations.         │
└──────────────────────┬───────────────────────────────────────────────────┘
                       │
  ┌──────────┬─────────┼──────────┬──────────────┬─────────────┐
┌─▼────────┐┌▼────────┐┌▼────────┐┌▼────────────┐┌▼───────────┐
│L3        ││L3       ││L3       ││L3           ││L3          │
│analysis/ ││properties││annotation││io/          ││engines/    │
│entropy · ││charge·pI ││typed     ││FASTA·A2M/A3M││biomsa(T1)  │
│JSD·SP·   ││KD/Eisen· ││features· ││Clustal·     ││Aioli WASM  │
│PID·NJ/   ││volume·   ││GFF3/BED· ││Phylip·Stock ││kalign,     │
│UPGMA·trim││GC/ORF/RE ││fetch·user││·NEXUS·MSF   ││MUSCLE3(T2) │
│          ││          ││authoring ││·accession   ││EBI REST(T3)│
└─────┬────┘└────┬─────┘└────┬─────┘└──────┬──────┘└─────┬──────┘
      └──────────┴───────┬───┴─────────────┴─────────────┘
                         │   every one of these projects through the spine
             ┌───────────▼─────────────────────────────────┐
             │ L2  coords/   ◄── THE SPINE                  │
             │ per-row Int32Array colToPos / posToCol       │
             │ per-column occupancy · composition · consensus│
             │ patch-based incremental edit                 │
             └───────────┬─────────────────────────────────┘
                         │
             ┌───────────▼─────────────────────────────────┐
             │ L1  model/   Row · Alignment · Project        │
             │ AlphabetDescriptor · encode/decode · IUPAC    │
             └───────────┬─────────────────────────────────┘
                         │
             ┌───────────▼─────────────────────────────────┐
             │ L0  util/   typed-array ops · binary search · │
             │ LUT/colormap · ids · assert · async scheduler │
             │ (zero domain knowledge, zero DOM)            │
             └─────────────────────────────────────────────┘

  Workers:  analysis.worker  ⟵ imports L0–L3 only, never L4+
            align.worker     ⟵ imports L0–L1 + engines/, never L4+
```

### 5.2 Module responsibilities

| Module | Owns (single source of truth for) | Must NOT own |
|---|---|---|
| `util/` | Binary search, `copyWithin`-based splice helpers, 256-entry RGBA LUT generation, colormap ramps, stable id minting, `assert`/`invariant`, cooperative-yield scheduler, MD5 (for the UniParc path). | Anything biological. Anything DOM. |
| `model/` | `Row {rowId, name, description, raw, codes}`, `AlignmentDoc`, `Project`, the **AlphabetDescriptor** (§7), char↔code tables, IUPAC expansion, ambiguity maps, versioning counters. | Parsing (that's `io`), colors (descriptor *declares* schemes; `render` resolves them). |
| `coords/` | `colToPos`/`posToCol` per row; per-column **occupancy**, **composition matrix**, **consensus**; all projection functions; all edit patches; invariant checking. | Entropy/JSD/weights (that's `analysis`), features (that's `annotation`), any rendering. |
| `io/` | Parsers + serializers for FASTA, aligned FASTA, A2M/A3M, Clustal, Phylip (interleaved + sequential), Stockholm, NEXUS, MSF/GCG, Selex. Format sniffing. Width normalization of ragged input. A2M case/dot semantics and the per-column `matchMask`. Accession fetch (UniProt `rest.uniprot.org/uniprotkb/{acc}.fasta`, NCBI E-utilities, Ensembl REST — all `Access-Control-Allow-Origin: *`). Versioned project JSON + migrations. | The coordinate map (it hands `coords` clean rectangular rows and nothing else). |
| `engines/` | Tier 1 `biomsa` (pure JS, MIT). Tier 2 Aioli/biowasm, **self-hosted** at `/app/vendor/biowasm/` (`kalign/3.3.1`, `muscle/3.8.1551`). Tier 3 EBI Job Dispatcher (submit→poll→result, backoff, ERROR/FAILURE). Deterministic aligner recommender. | Anything about how the result is displayed. Engines return plain aligned FASTA text; `io` parses it; `coords` maps it. |
| `analysis/` | Shannon entropy, Capra–Singh JSD with Henikoff weighting, sum-of-pairs via the O(L·400) composition form, %identity + JC/Kimura, NJ/UPGMA → Newick, gap/coverage, trimAl/Gblocks-style trimming scores, logo PPM + `e_n` correction. **Consumes** `coords`' composition matrix; derives its own weighted Float32 copy when weights are needed. | The unweighted composition matrix (borrowed from `coords`, never recomputed). |
| `properties/` | Per-symbol scale tables as `Float32Array` indexed by **code**, LUT pipeline, Henderson–Hasselbalch charge, pI bisection, hydrophobic moment, GC/GC-skew/CpG windows, genetic-code tables + translation, ORF scan, IUPAC-aware restriction matcher. All computed in **ungapped space**. | Projection onto columns — it returns ungapped-indexed arrays and lets callers project. |
| `annotation/` | Typed feature model in **ungapped row coordinates**, feature index (interval tree per row), category vocabulary + palette, GFF3 (1-based inclusive) / BED (0-based half-open) reconciliation, UniProt / EBI Proteins / InterPro / PDBe fetch, user-authored features, unmapped-feature report. | Drawing. It emits projected `ColSpan[]`; `render` draws them. |
| `render/` | The SVG DOM. Layer separation (glyph / overlay / track), viewport virtualization, wrap/zoom/ruler/minimap, hit-testing pixel→(row,col), drag preview, selection geometry, colour-scheme resolution, legends. | Document mutation. It dispatches `Intent` objects to `app/`. |
| `figure/` | Journal presets, column/row subsetting for export, font stack, wrap width, CVD simulation, the export-fidelity rules (inline CSS, embedded fonts, `<text>` stays text). | Serialization mechanics (that's `export/`). |
| `structure/` | The single swappable `foldSequence(seq)` seam, AFDB-v6 lookup + ESMFold POST with all five gotchas, IndexedDB cache keyed by sequence hash, residue↔column reconciliation, Mol* plugin lifecycle, `superpose()`/`tmAlign()` driven by MSA columns, the four `CustomElementProperty` colourings, provenance/attribution. | Sequence editing, alignment, or any write to `coords`. It is a pure consumer of columns. |

`export/` is a thin L5 sibling of `figure/` holding `XMLSerializer`→Blob, canvas rasterisation at `scale = targetDPI/96`, and `svg2pdf.js`+`jsPDF`. It exists separately so `msa-lite.html` can ship SVG+PNG without pulling the PDF dependency.

### 5.3 Dependency direction — the five hard rules

1. **`coords/` imports only `model/` and `util/`.** Enforced by an ESLint `no-restricted-imports` boundary rule and a CI graph check.
2. **`render/` is read-only.** It never writes to `AlignmentDoc`, `FeatureStore`, or any `coords` array. Its only output channel is `dispatch(intent)`.
3. **Only `app/commands/` constructs and applies `Patch` objects.** Everything else asks.
4. **Workers import L0–L3 only.** The build fails if the worker chunk references `document`, `window`, or any `render`/`figure`/`structure` symbol.
5. **No module reads a sequence character to decide behaviour.** Alphabet-dependent behaviour is gated on `descriptor.type` (§7.3) — never on `if (seq.includes('T'))` at a call site.

### 5.4 Import matrix

| ↓ may import → | util | model | coords | io | engines | analysis | properties | annotation | render | figure | structure | export |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **model** | ✔ | — | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| **coords** | ✔ | ✔ | — | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| **io** | ✔ | ✔ | ✘¹ | — | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| **engines** | ✔ | ✔ | ✘ | ✔² | — | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| **analysis** | ✔ | ✔ | ✔ | ✘ | ✘ | — | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| **properties** | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ | — | ✘ | ✘ | ✘ | ✘ | ✘ |
| **annotation** | ✔ | ✔ | ✔ | ✔³ | ✘ | ✘ | ✘ | — | ✘ | ✘ | ✘ | ✘ |
| **render** | ✔ | ✔ | ✔ | ✘ | ✘ | ✔ | ✔ | ✔ | — | ✘ | ✘ | ✘ |
| **figure / structure / export** | ✔ | ✔ | ✔ | ✔ | ✘ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| **app** | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

¹ `io` produces rows; it never asks for a map. It calls `normalizeWidth()` from `util/` to pad ragged input.
² Only the FASTA writer/reader, to marshal engine input/output.
³ Only the GFF3/BED parsers, which live in `io/formats/`.

### 5.5 State model

Three tiers with different lifecycles. Confusing them is the second-most common source of bugs after coordinate drift.

| Tier | Contents | Undoable | Serialized | Version counter |
|---|---|---|---|---|
| **Document** | `rows[]` (name, raw, codes), `alphabet`, row order, `FeatureStore` | yes | yes | `alnVersion` (cell content or width), `orderVersion` (row order/set), `annotVersion` |
| **View** | scroll, zoom, wrap width, active colour scheme, pH, visible tracks, **hidden columns**, figure preset | no (separate "restore view" action) | yes | `viewVersion` (advisory only) |
| **Ephemeral** | selection, hover, drag preview, in-flight fetches, worker promises, Mol* plugin instance | no | **never** | — |

Rules:

- **Every derived value is a memo keyed by the version counters it depends on**, e.g. `key = ${alnVersion}:${scheme}:${pH}`. A cache entry whose key no longer matches is **dropped, never patched**.
- `alnVersion` is a monotonically increasing integer. It never decreases, not even on undo — undo produces a *new* version.
- **Hidden columns are view state, not a document edit.** Trimming previews, "hide gappy columns", and column selection filters set `view.visibleColumns` (an `Int32Array` of column indices). They do not touch the coordinate map. Only an explicit, confirmed *Delete columns* becomes a `Patch`.
- Row reorder bumps `orderVersion` only. It performs **zero typed-array writes** (§6.4), so every column-keyed cache survives it.
- Undo/redo is a stack of `Patch` objects each carrying `apply()` and `invert()`. Consecutive gap-drag patches on the same row within **500 ms** coalesce into one undo entry.
- The coordinate map is **derived data and is never serialized**. Project JSON stores `raw` strings; the map is rebuilt on load. This keeps project files small, format-stable across map refactors, and immune to a corrupt cached index.

### 5.6 The Web Worker boundary

Two workers. Both are transports over pure functions — every function they run is also callable synchronously, so a worker-less environment degrades rather than breaks.

| Worker | Runs | Never runs |
|---|---|---|
| `analysis.worker` | pairwise identity matrix (O(N²L)), NJ/UPGMA, JSD + Henikoff weighting, sum-of-pairs, trimming scan, per-row pI bisection, ORF 6-frame scan, restriction search, GC/CpG windows | anything touching the DOM, `coords` mutation |
| `align.worker` | biomsa (T1); wraps Aioli, which spawns its own worker internally, so the app sees one interface (T2) | EBI REST (T3) — that is network I/O, `await fetch` on the main thread is correct and a worker adds nothing |

Protocol:

```ts
// main → worker
{ id: number, op: string, alnVersion: number, orderVersion: number, payload: … }
// worker → main
{ id: number, ok: boolean, alnVersion: number, result?: …, error?: {code, message} }
```

- **Every response echoes the version it was computed from. The main thread discards any result whose version ≠ current.** This one rule eliminates the whole class of stale-async bugs, and it is cheaper than cancellation.
- **Payload direction rule.** main→worker: send **copies** (no transfer list). Pack all rows into one contiguous `Uint8Array(N*L)` plus a row-offset table so the structured clone is a single allocation. worker→main: return typed arrays **with** a transfer list — the worker is finished with them.
- **Gotcha: never place a live coordinate-map `Int32Array` in a transfer list.** Transfer detaches the buffer on the sender; the main-thread map silently becomes zero-length and every projection returns garbage. If you must send a map, send `arr.slice()`.
- **Cancellation is cooperative**, not `terminate()`. Send `{op:'cancel', id}`; long loops check an atomic flag every **4096** iterations. Reserve `terminate()` for a wedged WASM engine, because respawning Aioli costs a multi-MB re-instantiation.
- **Threshold for going async:** dispatch to a worker when `N·L > 5·10⁶` cells or `N > 200` (the O(N²) metrics). Below that, run synchronously — the postMessage round trip costs more than the work.
- **During a drag-edit the workers are not touched at all.** The renderer draws a preview offset; one atomic patch is committed on mouseup, and only then does recomputation fire.

### 5.7 The single-file lite build is a subset of the same source

There is **one `src/` tree**. `msa-lite.html` is not a fork, not a copy, and not a stripped rewrite. It is a second Vite entry (`src/main.lite.ts`) with `vite-plugin-singlefile` inlining JS and CSS into one HTML document.

Mechanism:

- A build-time constant `__LITE__` is injected via Vite `define`. Exclusion is expressed as **static `if (!__LITE__) { … await import('…') }` guards**. After constant folding, Rollup removes the branch and the dynamic import with it, so Mol* (~5 MB) never enters the lite module graph. **Never gate a feature with a runtime config flag** — the code would still ship.
- Lite has **zero external assets**: system font stack only, inline `<symbol>` SVG icons, no WASM, no images. Anything requiring a fetch of a same-origin asset is out by construction.
- **CI enforces a byte budget: `msa-lite.html` ≤ 1.5 MB uncompressed and ≤ 400 KB gzipped.** Exceeding it fails the build.

| Module | `msa-lite.html` | `/app` (bundled) |
|---|---|---|
| `util`, `model`, `coords` | full | full |
| `io` | FASTA, aligned FASTA, Clustal, project JSON | + A2M/A3M, Phylip, Stockholm, NEXUS, MSF, Selex, accession fetch, GFF3/BED |
| `engines` | biomsa only (T1) | + Aioli/WASM (T2) + EBI REST (T3) + recommender |
| `analysis` | composition, occupancy, consensus, entropy, %identity | + JSD/Henikoff, sum-of-pairs, NJ/UPGMA + Newick, trimming, identity heatmap |
| `properties` | charge/pH slider, KD hydrophobicity, volume, purine/pyrimidine, strong/weak, GC window, codon colouring, translation | + Eisenberg/Hopp-Woods + moment, pI, Grantham, H-bond, 6-frame, ORF, restriction, CpG |
| `annotation` | user-authored features + tooltip inspector | + UniProt/InterPro/PDBe fetch, GFF3/BED I/O |
| `render` | full SVG renderer | full SVG renderer (identical source) |
| `figure`/`export` | SVG + hi-DPI PNG | + vector PDF, figure studio, CVD simulator |
| `structure` | **view-only panel**: AFDB/ESMFold fetch, column↔residue highlight, conservation painting. **No superposition** — Mol*'s `superpose()`/`tmAlign()` are unreachable from the CDN/UMD build. Panel carries a permanent link to the full app. | full module |
| Workers | feature-detected; falls back to the synchronous path | both workers |

Lite runs from any static http(s) host. It also opens from `file://`, but network features (accession fetch, AlphaFold DB, ESMFold) fail there because a `file://` page has an opaque origin and every CORS check rejects it — the UI must say so rather than showing a dead spinner.

The reserved AI extension point (§16) is an L6 concern: an interface definition in `app/`, with no implementation and no module below L6 aware of it.

---

## 6. The Coordinate Map (the spine)

Every property value, feature, codon, ORF, charge number, tooltip line, and structure residue is computed in **ungapped sequence space** and projected onto alignment columns through this module. It is the difference between a viewer that stays correct when a user drags a gap and one that silently misplaces an active site. **Build it first, test it first, and let nothing else be written until §6.8 passes.**

### 6.1 Data structure

Per row, exactly two typed arrays:

```ts
interface RowMap {
  readonly rowId: RowId;      // stable UID minted at load — NEVER the FASTA name, NEVER an index
  nCols: number;              // logical alignment width (identical for every row)
  nRes: number;               // ungapped residue count
  colToPos: Int32Array;       // capacity ≥ nCols; colToPos[c] = residue index, or -1 for gap
  posToCol: Int32Array;       // length exactly nRes; strictly increasing
}

interface AlignmentMap {
  alnVersion: number;
  nCols: number;
  nRows: number;
  rows: Map<RowId, RowMap>;
  order: RowId[];             // display/export order — reordering touches ONLY this
  K: number;                  // composition width = alphabet code count (protein 28, nucleotide 16)
  composition: Uint32Array;   // nCols * K, flat, index c*K + code; code 0 = gap
  occupancy: Float32Array;    // nCols; (nRows - gapCount) / nRows ∈ [0,1]
  consensusCodes: Uint8Array; // nCols
  consensusFreq: Float32Array;// nCols; winning fraction over non-gap symbols
  dirtyLo: number; dirtyHi: number;  // half-open aggregate-recompute interval
}
```

Worked example — row `A B C - - D E`:

| | c0 | c1 | c2 | c3 | c4 | c5 | c6 |
|---|---|---|---|---|---|---|---|
| symbol | A | B | C | – | – | D | E |
| `colToPos` | 0 | 1 | 2 | **-1** | **-1** | 3 | 4 |

`posToCol = [0, 1, 2, 5, 6]`, `nRes = 5`, `nCols = 7`.

Design decisions, all binding:

- **`Int32Array`, always.** Never `Int16Array`: an alignment can exceed 32,767 columns and the overflow is silent and catastrophic. Never `Uint32Array`: we need the `-1` sentinel.
- **`-1` is the single sentinel across the entire API** — "gap", "out of range", and "empty row" all yield `-1`. There is no `null`, no `undefined`, no `NaN` in a coordinate return.
- **Do not store "position of the previous residue" in gap cells.** That information is recovered in O(log nRes) by binary search on `posToCol` (§6.2) at zero memory cost, and storing it makes `colToPos` non-invertible.
- **`colToPos` is over-allocated** with slack so gap insertion is a `copyWithin` memmove instead of a reallocation. Growth policy: `capacity = max(ceil(nCols * 1.25), nCols + 64)` rounded up to a multiple of 8. The logical array is always `colToPos.subarray(0, nCols)`.
- **`composition` holds unweighted integer counts and nothing else.** Henikoff-weighted, background-mixed, or pseudocounted variants are `analysis/`'s business and are derived into a separate `Float32Array`. `coords` never knows what a sequence weight is.
- **The map is derived data. It is never serialized** into the project file or `postMessage`d as the authority. Rebuild from `row.raw` on load.

### 6.2 Memory and time characteristics

`colToPos` dominates: `4 · N · L · 1.25` bytes. `posToCol` is `4 · Σ nRes ≤ 4 · N · L`. `composition` is `4 · L · K` — independent of N and therefore negligible.

| N rows | L cols | `colToPos` | `posToCol` (≤) | `composition` | total (≤) |
|---|---|---|---|---|---|
| 50 | 500 | 125 KB | 100 KB | 56 KB | **0.28 MB** |
| 500 | 2,000 | 5.0 MB | 4.0 MB | 224 KB | **9.2 MB** |
| 1,000 | 2,000 | 10 MB | 8 MB | 224 KB | **18 MB** |
| 5,000 | 5,000 | 125 MB | 100 MB | 560 KB | **226 MB** |
| 20,000 | 10,000 | 1.0 GB | 800 MB | 1.1 MB | **exceeds budget** |

Budgets, enforced in code:

- **Hard ceiling: 256 MB for the map.** Warn the user at `N·L > 1·10⁷` cells; require an explicit confirm above `N·L > 5·10⁷`; refuse above `N·L > 1.5·10⁸`.
- Above that ceiling the documented escalation is a **rank/select representation**: a 1-bit-per-cell gap bitmap plus 64-bit superblock counters (≈ 1/32 the memory, O(1) rank), dropping `colToPos` entirely. Designed, **not built** in v1.
- Build: one linear pass per row. Budget **≤ 60 ms for 1,000 × 2,000**. Build off-thread when `N·L > 5·10⁶`.
- Point query: **O(1), zero allocation.** These are called millions of times per frame by the renderer — they must not allocate, must not construct objects, and must return primitives.
- Neighbour query: **O(log nRes)** — ≤ 22 comparisons for any sequence under 4 million residues.
- Edit: memmove-bound. Budget **≤ 2 ms for one gap insertion on 1,000 × 2,000**.

### 6.3 API surface

```ts
// ── construction ──────────────────────────────────────────────────────────
buildRowMap(codes: Uint8Array, gapCode?: 0): RowMap
buildAlignmentMap(rows: Row[], alphabet: AlphabetDescriptor): AlignmentMap
  // throws RaggedAlignmentError if rows differ in length — see §6.5(9)

// ── point queries — O(1), non-allocating, hot path ─────────────────────────
colToPos(m: AlignmentMap, r: RowId, col: number): number   // -1 = gap or out of range
posToCol(m: AlignmentMap, r: RowId, pos: number): number   // -1 = out of range
isGap(m, r, col): boolean
symbolAt(m, r, col): number                                 // code; 0 = gap

// ── neighbour queries — O(log nRes) ───────────────────────────────────────
posAtOrBefore(m, r, col): number    // -1 if nothing at or left of col
posAtOrAfter (m, r, col): number    // -1 if nothing at or right of col
nearestCol(m, r, pos): number       // clamps pos into [0, nRes)

// ── interval projection ───────────────────────────────────────────────────
type ColSpan = { lo: number; hi: number }         // inclusive, lo ≤ hi
projectPoint(m, r, pos): number                                   // -1 if unmappable
projectBridge(m, r, start: number, end: number): ColSpan | null   // ONE span, spans gaps
projectClip  (m, r, start: number, end: number): ColSpan[]        // maximal non-gap runs; [] if none
projectPair  (m, r, a: number, b: number): [number, number] | null // both or nothing
projectStranded(m, r, start, end, strand: '+'|'-', mode: 'bridge'|'clip')
  : { spans: ColSpan[]; direction: 'right'|'left' }

// ── inverse projection (columns → sequence) ───────────────────────────────
columnsToPositions(m, r, colLo, colHi): { start: number; end: number } | null
columnRangeIsEmpty(m, r, colLo, colHi): boolean

// ── per-column aggregates ─────────────────────────────────────────────────
occupancy(m, col): number                 // ∈ [0,1]
depth(m, col): number                     // non-gap row count
compositionOf(m, col): Uint32Array        // SUBARRAY VIEW, length K — do not retain, do not mutate
consensusAt(m, col): { code: number; freq: number; tie: boolean }
allGapColumns(m): Int32Array
recomputeAggregates(m): void              // recomputes only [dirtyLo, dirtyHi)

// ── mutation — the ONLY way the map changes ───────────────────────────────
insertGapColumns (m, col, count): Patch                  // all rows; width += count
insertGapsInRows (m, rowIds, col, count): Patch          // target rows shift right; others pad at right edge
deleteGapsInRows (m, rowIds, col, count): Patch          // inverse of the above; requires gaps present
removeColumns    (m, ranges: ColSpan[]): Patch           // may destroy residues — see §6.5(11)
reorderRows      (m, order: RowId[]): Patch              // zero typed-array writes
setRowSequence   (m, rowId, gappedCodes): Patch          // full row rebuild
applyPatch(m, p: Patch): void
invertPatch(p: Patch): Patch

interface Patch {
  kind: string;
  alnVersionBefore: number; alnVersionAfter: number;
  dirtyLo: number; dirtyHi: number;
  residuesRemoved?: Map<RowId, ColSpan[]>;                 // ungapped intervals deleted
  remapUngapped?: (rowId: RowId, oldPos: number) => number; // -1 = position no longer exists
}

// ── invariants (dev builds and the whole test suite) ──────────────────────
assertMapInvariants(m: AlignmentMap): void   // I1–I14, throws with the failing invariant id
```

**API contracts, binding:**

- No projection function ever throws in a production build. Out-of-range yields `-1` / `null` / `[]`.
- No projection function ever **clamps silently**. A feature whose end exceeds `nRes` is unmappable, not truncated.
- `compositionOf` returns a live `subarray` view for speed. Callers must not retain it across an edit and must not write to it. A `__DEV__` build returns a frozen copy to catch violations.

### 6.4 Build and incremental rebuild

**Build** (`buildRowMap`) is one forward pass: walk `codes`, write `colToPos[c] = (code === 0 ? -1 : p++)`, and when non-gap also write `posToCol[p-1] = c`. Size `posToCol` by a cheap pre-count or grow-and-trim. No recursion, no allocation inside the loop.

**Gap insert / delete.** These are the frequent, latency-critical edits. Keeping the rectangle intact is a design decision, not an accident:

> `insertGapsInRows(rowIds, c, g)` inserts `g` gaps at column `c` in the target rows **and appends `g` gaps at the right edge of every other row.** `deleteGapsInRows(rowIds, c, g)` removes `g` gap columns from the target rows **and appends `g` gaps at their right edge**, leaving the width unchanged. `insertGapColumns(c, g)` applies to all rows uniformly. This is the Jalview drag semantic and it preserves invariant I1 by construction.

Per-row cost of `insertGapsInRows`:

| Array | Operation | Cost |
|---|---|---|
| `posToCol` (target rows) | `p₀ = posAtOrAfter(r, c)`; add `+g` to entries `[p₀, nRes)` | binary search + one tight loop over the tail |
| `posToCol` (other rows) | **unchanged** — their residues did not move | O(1) |
| `colToPos` (target rows) | `copyWithin(c+g, c, nCols)`, then `fill(-1, c, c+g)` | one memmove |
| `colToPos` (other rows) | `fill(-1, nCols, nCols+g)` at the right edge | O(g) |

`copyWithin` compiles to a `memmove` running at GB/s. For 1,000 × 2,000, the worst case moves ≈ 5 MB — comfortably inside the 2 ms budget. Reallocation only happens when capacity is exhausted, at which point the 1.25× growth amortises it away.

**Column removal.** Two cases with radically different consequences:

- **All-gap columns removed** — no residue is lost, so every row's `nRes` and every ungapped coordinate is unchanged. Every annotation remains valid. This is the safe, one-click operation.
- **A residue-bearing column removed** — this is a **sequence edit disguised as an alignment edit**. Deleting residue `p` shifts every downstream residue index in that row by −1, invalidating every feature coordinate after it. Required behaviour: (a) require explicit confirmation naming the number of residues that will be destroyed; (b) the returned `Patch` **must** populate `residuesRemoved` and `remapUngapped`; (c) `app/` walks the `FeatureStore` through `remapUngapped` in the same commit — features shrink, and features that lose all their residues become `unmapped` (retained, flagged, listed) and are **never silently deleted**.

**Row reorder** mutates only `AlignmentMap.order`. It performs **zero typed-array writes** and does not bump `alnVersion` — only `orderVersion`. This is why nothing anywhere in the codebase may key a cache by row ordinal. Everything is keyed by `rowId`.

**Aggregate maintenance.** `composition`, `occupancy`, `consensusCodes` are recomputed lazily over `[dirtyLo, dirtyHi)` only. Every patch widens the interval:

| Patch | dirty range |
|---|---|
| `insertGapColumns(c, g)` | `[c, nCols+g)` |
| `insertGapsInRows(rowIds, c, g)` | `[c, nCols+g)` |
| `deleteGapsInRows(rowIds, c, g)` | `[c, nCols)` |
| `removeColumns(ranges)` | `[min(range.lo), nCols)` |
| `reorderRows` | **empty** — column aggregates are order-invariant |
| `setRowSequence` | `[0, nCols)` |

A full aggregate recompute on 1,000 × 2,000 is 2·10⁶ cell visits ≈ 3 ms. Recompute at **patch-commit time**, never during a drag.

**During a drag-edit, the coordinate map is not touched at all.** The renderer draws the residues at a pixel offset as a preview. On mouseup, one atomic patch commits. Live-updating the map on every `mousemove` is the single easiest way to make editing feel slow and to accumulate rounding drift.

### 6.5 Edge cases and required behaviour

| # | Edge case | Required behaviour |
|---|---|---|
| 1 | **Multi-character gaps** (`-`, `.`, `~`, and A2M's insert-`.`) | Every character in `descriptor.gapChars` maps to code `0` and is **indistinguishable** in the map. The original glyph is preserved verbatim in `row.raw`, and A2M match/insert case lives in an `io`-owned per-column `matchMask` bitset. The map is **never** the source of truth for which gap glyph to draw or export. `*` is not a gap (it is a stop/terminator code). Whitespace and digits inside sequence lines are stripped by `io` at parse time, never by `coords`. |
| 2 | **All-gap column** | Legal. `occupancy = 0`, `depth = 0`. `consensusAt` returns the **gap** code — never `X`/`N`. Entropy, JSD, and SP must return **`NaN`, not 0**, so an empty column is never reported as "perfectly conserved" (the classic bug). %identity denominators skip it. Neighbour queries still work. `allGapColumns()` feeds a one-click removal that is always safe (no residue loss). |
| 3 | **Feature interior spanning gaps** | Endpoints of a stored feature are always residues, so they can never *be* a gap; the interior can. Two modes: `bridge` (default for domains, TM, signal peptide, ORF arrows) → one span from `posToCol(start)` to `posToCol(end)`, drawn across the intervening gap columns. `clip` (default for secondary-structure ribbon, per-residue property strips, exon blocks) → the maximal contiguous non-gap runs, produced by walking `posToCol[start..end]` and breaking wherever `posToCol[p+1] !== posToCol[p] + 1`. The mode is a property of the **feature type**, declared once in the annotation vocabulary — never chosen ad hoc at the draw site. |
| 4 | **Feature endpoint outside the row's residue range** (external GFF/BED/UniProt coordinates computed against a different sequence) | `annotation/` must reconcile external → row-ungapped coordinates *before* calling `coords` (offset/subsequence match against the row). `coords` only ever sees row-ungapped coordinates. If reconciliation fails, the feature is marked `unmapped`, added to the import report, and **shown to the user**. Never silently dropped. Never clamped to `[0, nRes)`. |
| 5 | **Paired-partner features** (`DISULFID`, `CROSSLNK`) | Two independent point projections via `projectPair`. **If either partner is unmappable the whole bond is unmapped** — a one-ended arc is worse than no arc. Because `posToCol` is strictly increasing, within a row `a < b ⟹ col(a) < col(b)` always, so an arc never inverts and the two partners can never land in the same column. Arcs from *different* rows may cross; stack them by span width, widest at the bottom. |
| 6 | **Reverse-strand features** (nucleotide only) | **Project first, flip second.** Stored coordinates are always in the row's forward, as-stored orientation; `strand` is glyph metadata. `projectStranded(..., '-')` returns the *same* columns as `'+'` and only sets `direction: 'left'` for the arrowhead. **Never negate a coordinate; never reverse-complement the row to project.** If an imported file supplies coordinates already in reverse-complement space, `io` converts at import (`start' = L-1-end`, `end' = L-1-start`) and records `origStrandSpace` so export can invert it back. A "view reverse complement" toggle is a **render-layer** transform (`displayCol = nCols-1-col`) and must not rebuild the map. |
| 7 | **Out-of-range projection** | Return `-1` (points), `null` (bridge/pair), `[]` (clip). Never throw in production; never clamp. A `__DEV__`-only `assertInRange` throws loudly so bad callers surface in tests. |
| 8 | **Empty row** (zero residues: all-gap, or an empty record in the file) | `nRes = 0`, `posToCol` is a zero-length `Int32Array`. All `posToCol`/`posAtOrBefore`/`posAtOrAfter` return `-1`. The row is **kept** — `coords` never drops rows — and contributes gap counts to composition. `analysis` filters `nRes === 0` rows out of %identity and tree building (their distance is undefined) and reports how many it dropped. `io` must not silently discard a `>header` with no sequence. |
| 9 | **Ragged input** (rows of unequal length) | `buildAlignmentMap` **throws `RaggedAlignmentError`** naming the shortest and longest row. It is `io`'s job to call `normalizeWidth()` (right-pad with the descriptor's `gapDisplayChar`) and emit a warning first. The map never silently repairs its own input. |
| 10 | **Mixed case** (A2M/A3M match vs insert) | `coords` is case-insensitive: `a` and `A` are the same residue code. Case lives in `row.raw` and in `io`'s `matchMask`. |
| 11 | **Residue-bearing column removal** | See §6.4. Confirmation required; `residuesRemoved` + `remapUngapped` mandatory; features remapped in the same commit; total residue loss reported. |
| 12 | **Duplicate row names** | Everything is keyed by the internally minted `rowId`. Two rows named `sp|P69905` are two rows. Never key a map, cache, or feature by the display name. |
| 13 | **Non-alphabet characters** (`?`, `!`, digits that survived, `@`) | Map to `descriptor.unknownCode` (`X` = 24 protein, `N` = 15 nucleotide) and **occupy a position** — they are residues, not gaps. Report the distinct set once in the import report. |
| 14 | **Zero-column alignment** (`nCols = 0`, e.g. after removing everything) | Legal degenerate state. All arrays length 0. `occupancy` guards against division by zero. The renderer shows an empty-state, not a crash. |
| 15 | **T/U share code 4** (§7.1) | A mixed T/U alignment is unified in every count — correct, since they are the same base. But the display glyph comes from the descriptor, so **exports always write `row.raw`, never re-encode from codes**, or an RNA-mode DNA file would come back with every T rewritten to U. |

### 6.6 Invariants

Checked by `assertMapInvariants()` after **every** mutation in the test suite, and behind `__DEV__` in the app.

| Id | Invariant |
|---|---|
| **I1** | Rectangularity: every `RowMap.nCols === AlignmentMap.nCols`. |
| **I2** | `colToPos.length >= nCols` (capacity ≥ logical length); the logical view is `subarray(0, nCols)`. |
| **I3** | `posToCol.length === nRes` exactly. |
| **I4** | `posToCol` is **strictly increasing**: `posToCol[p] < posToCol[p+1]` for all `p`. |
| **I5** | `colToPos[c] ∈ {-1} ∪ [0, nRes)` for all `c < nCols`. |
| **I6** | Round-trip A: `∀ p ∈ [0, nRes): colToPos[posToCol[p]] === p`. |
| **I7** | Round-trip B: `∀ c < nCols with colToPos[c] !== -1: posToCol[colToPos[c]] === c`. |
| **I8** | Counting: `#{ c : colToPos[c] !== -1 } === nRes`. |
| **I9** | Order preservation: for `c1 < c2` both non-gap, `colToPos[c1] < colToPos[c2]`. |
| **I10** | Composition closure: `∀ c: Σ_{k=0}^{K-1} composition[c*K + k] === nRows`. |
| **I11** | `occupancy[c] === (nRows - composition[c*K + 0]) / nRows` and lies in `[0, 1]`. |
| **I12** | Residue conservation: a patch preserves every row's `nRes` unless it declares `residuesRemoved`. |
| **I13** | `alnVersion` strictly increases on every committed patch and never decreases (undo produces a new, higher version). |
| **I14** | `rows` is keyed by `rowId`; `order` is a permutation of `rows.keys()` with no duplicates and no missing ids. |

### 6.7 What this module deliberately does not do

It does not compute entropy, sequence weights, distances, or trees (`analysis/`). It does not know what a domain, a disulfide, or a PTM is (`annotation/`). It does not know what a colour is (`render/`). It does not parse or write a single byte of any file format (`io/`). If a proposed function needs any of that knowledge, it belongs in the caller.

### 6.8 Unit-test checklist — build and pass these before anything else

All tests call `assertMapInvariants()` after every mutation.

**Construction**
1. `build/empty-alignment` — zero rows → `nCols === 0`, `nRows === 0`, no throw, aggregates length 0.
2. `build/no-gaps` — `"ACDEF"` → `colToPos = [0,1,2,3,4]`, `posToCol = [0,1,2,3,4]`, `nRes === 5`.
3. `build/leading-trailing-gaps` — `"--AC--"` → `colToPos = [-1,-1,0,1,-1,-1]`, `posToCol = [2,3]`, `nRes === 2`.
4. `build/all-gap-row` — `"-----"` → `nRes === 0`, `posToCol.length === 0`, every `posToCol(p)` and `posAtOrBefore/After` returns `-1`.
5. `build/all-gap-column` — three rows sharing a gap at column 2 → `occupancy[2] === 0`, `depth(2) === 0`, `consensusAt(2).code === 0`, and `analysis.entropy(2)` is `NaN` (not 0).
6. `build/multi-char-gaps` — `"AC.-~D"` with `gapChars = "-.~"` produces a map byte-identical to `"AC---D"`, and `row.raw` is preserved verbatim.
7. `build/mixed-case` — `"acDEf"` maps identically to `"ACDEF"`; `io`'s `matchMask` records columns 0, 1, 4 as insert-case.
8. `build/ragged-input-rejected` — unequal row lengths throw `RaggedAlignmentError` whose message contains both the min and max width.
9. `build/nonalphabet-chars` — `"AC?9F"` → `?` and `9` become `unknownCode`, `nRes === 5`, both are reported in the import report, neither is a gap.

**Queries**
10. `query/roundtrip-identity` — property test, 500 random rows (`L ≤ 200`, gap probability 0.35): I6 and I7 hold for every row.
11. `query/monotonic` — I4 holds for every row of every fixture, asserted after every mutation in the whole suite.
12. `query/out-of-range` — `colToPos(r,-1)`, `colToPos(r,nCols)`, `posToCol(r,nRes)`, `posToCol(r,-1)` all return `-1` and none throws.
13. `query/neighbour-in-gap` — `"AB---CD"`: `posAtOrBefore(3) === 1`, `posAtOrAfter(3) === 2`, `posAtOrBefore(0) === 0`. On `"--AB"`: `posAtOrBefore(0) === -1`, `posAtOrAfter(0) === 0`.

**Projection**
14. `project/interval-bridge` — row `"A-B-C-D"` (`posToCol = [0,2,4,6]`), feature ungapped `[1,2]` → `projectBridge` returns the single span `{lo:2, hi:4}`.
15. `project/interval-clip` — same input → `projectClip` returns exactly `[{lo:2,hi:2},{lo:4,hi:4}]`.
16. `project/pair-disulfide` — bond `(0,3)` on `"A-B-C-D"` → `[0,6]`; after `insertGapsInRows([r],1,2)` → `[0,8]`; if partner `b` exceeds `nRes` → returns `null` and the bond is flagged `unmapped`, never half-drawn.
17. `project/reverse-strand` — feature `[1,2]` with `strand:'-'` projects to the **same columns** as `'+'`; only `direction` differs. Assert no coordinate was negated and the row was never reverse-complemented.
18. `project/external-out-of-range` — feature `end > nRes` → `null`, appears in the unmapped report, and assert the returned span is **not** clamped to `nRes-1`.
19. `project/inverse` — `columnsToPositions` on a column range that contains no residues for that row returns `null`, not `{start:0,end:0}`.

**Editing**
20. `edit/insert-gaps-single-row` — 3 × 6 alignment, insert 2 gaps at column 2 in row 0 → `nCols === 8`; row 0 shifted; rows 1–2 padded at the **right edge**; every row's `nRes` unchanged; I1–I14 hold.
21. `edit/delete-gaps-is-exact-inverse` — applying `invertPatch` of test 20 restores arrays that compare **byte-identical** to the pre-edit serialization.
22. `edit/insert-gap-column-all-rows` — new columns have `occupancy === 0`, `composition[newCol]` is all-gap, `consensusAt(newCol).code === 0`.
23. `edit/remove-all-gap-columns` — zero residues lost; every row's ungapped coordinates unchanged; every feature's projected spans identical before and after (compare serialized `ColSpan[]`).
24. `edit/remove-residue-bearing-column` — patch declares `residuesRemoved`; `remapUngapped` shifts downstream positions by −1; a feature spanning the removed residue shortens by one; a feature consisting solely of the removed residue becomes `unmapped` and is **retained**.
25. `edit/reorder-rows-is-free` — assert the `colToPos` and `posToCol` `ArrayBuffer` identities (`===`) are unchanged; `composition`, `occupancy`, `consensusCodes` byte-identical; `alnVersion` unchanged; `orderVersion` incremented by 1.
26. **`edit/incremental-equals-full`** — run a randomized 200-operation script (insert/delete gaps, insert/remove columns, reorder, set-row) against a live map; then rebuild a fresh map from the final `row.raw` strings and assert deep equality of every array and aggregate. **This is the single most important test in the suite; it is the one that catches drift.**

**Aggregates**
27. `agg/composition-sums-to-depth` — I10 for every column of every fixture.
28. `agg/occupancy-exact` — exact float comparison against a naive independent recomputation, including the all-gap and zero-column cases.
29. `agg/consensus-tie-break` — a column of 2 × A and 2 × C resolves deterministically to the **lowest alphabet code** and sets `tie: true`; identical input yields identical output across 100 runs and across insertion orders.
30. `agg/dirty-range-correctness` — after an edit at column `c`, spy on the recompute counter to confirm only `[dirtyLo, dirtyHi)` was visited, and assert the result equals a full recompute.

**Budgets**
31. `perf/build-budget` — 1,000 × 2,000 build completes in < 60 ms (median of 20 runs).
32. `perf/edit-budget` — 1,000 × 2,000, single gap insertion, < 2 ms (median of 100 runs).
33. `perf/point-query-nonallocating` — 10⁶ `colToPos` calls trigger zero GC-visible allocation (heap delta below noise floor).

---

## 7. Alphabet Descriptor, Mode Switch & the Codon Bridge

One engine. One renderer. One coordinate map. Protein and nucleotide differ by a **swappable descriptor object** and a handful of `type`-gated features. There is never a second code path for nucleotides, and there is never a `if (seq.includes('T'))` at a call site.

### 7.1 The descriptor schema

```ts
interface AlphabetDescriptor {
  id: 'protein' | 'dna' | 'rna';
  type: 'protein' | 'nucleotide';       // THE gating key — see §7.3

  // ── symbols & codes ────────────────────────────────────────────────────
  symbols: string;          // canonical order; code = index + 1. Code 0 is always gap.
  canonicalCount: number;   // 20 (protein) | 4 (nucleotide) — used for log2(s) ceilings
  K: number;                // symbols.length + 1 → composition-matrix width
  unknownSymbol: 'X' | 'N';
  unknownCode: number;      // 24 (protein) | 15 (nucleotide)
  codeOfChar: Uint8Array;   // 256 entries, built once at descriptor construction
  charOfCode: string;       // inverse; charOfCode[4] is 'T' for DNA, 'U' for RNA

  // ── gaps ───────────────────────────────────────────────────────────────
  gapChars: string;         // '-.~' (whitespace is stripped by io, never seen here)
  gapDisplayChar: '-';      // what normalizeWidth() and new columns emit

  // ── ambiguity ──────────────────────────────────────────────────────────
  ambiguityMap: Record<string, string>;   // 'R' -> 'AG'; 'B' -> 'DN'; 'X' -> all 20
  complement?: Record<string, string>;    // nucleotide only

  // ── presentation ───────────────────────────────────────────────────────
  colorSchemes: ColorScheme[];
  defaultScheme: string;

  // ── numeric property scales, indexed BY CODE ───────────────────────────
  propertyScales: Record<string, PropertyScale>;

  // ── consensus ──────────────────────────────────────────────────────────
  consensusRule: ConsensusRule;
}

interface PropertyScale {
  id: string; label: string; unit: string;
  domain: [number, number];
  zeroAnchored: boolean;               // true → diverging LUT; false → sequential LUT
  values: Float32Array;                // length K, indexed by CODE — NaN for gap/unknown
}

interface ColorScheme {
  id: string; label: string;
  kind: 'categorical' | 'scaleDriven' | 'contextual';
  // categorical:  lut: Uint8Array(K*4)
  // scaleDriven:  scaleId + a 256-entry RGBA ramp
  // contextual:   colorOf(code, col, map) — reads coords' composition matrix
}

type ConsensusRule =
  | { kind: 'plurality'; minFraction: number; setcase: number; unknown: 'X' }
  | { kind: 'iupac';     minFraction: number };
```

**Code tables (fixed, never renumber — the composition matrix layout depends on them):**

| Alphabet | Codes | K |
|---|---|---|
| **Protein** | `0`=gap; `1–20` = `A R N D C Q E G H I L K M F P S T W Y V`; `21`=B, `22`=Z, `23`=J, `24`=**X**, `25`=U (Sec), `26`=O (Pyl), `27`=`*` (stop) | **28** |
| **Nucleotide (DNA and RNA)** | `0`=gap; `1`=A, `2`=C, `3`=G, `4`=**T/U** (aliased); `5`=R, `6`=Y, `7`=S, `8`=W, `9`=K, `10`=M, `11`=B, `12`=D, `13`=H, `14`=V, `15`=**N** | **16** |

**T and U deliberately share code 4.** DNA and RNA are therefore *the same code space and the same scales*, differing only in `charOfCode[4]` and a few labels. Consequence to respect everywhere: **all exports write `row.raw`, never a re-encode from codes**, or opening a DNA file in RNA mode would rewrite every T to U on save. A T↔U conversion must be an explicit user action.

**Property lookups are `Float32Array` index reads by code** (`scale.values[code]`), never object-property access by character. This is what keeps a full-viewport property repaint under one frame.

**Defaults:**

- Protein `consensusRule`: `{ kind:'plurality', minFraction: 0.50, setcase: 0.85, unknown:'X' }` — the winning residue if its fraction of **non-gap** symbols ≥ 0.50, else `X`; uppercase if ≥ 0.85, lowercase otherwise (EMBOSS `cons` semantics). Default scheme `clustalx`.
- Nucleotide `consensusRule`: `{ kind:'iupac', minFraction: 0.25 }` — emit the IUPAC code covering every base whose non-gap frequency ≥ 0.25. Default scheme `nucleotide`.
- **Gap rule for both:** if `occupancy(col) < gapThreshold` (default **0.50**), the consensus is the gap character regardless of composition. This threshold is user-visible and stated in the UI, because EMBOSS and Jalview disagree and users cross-check.
- **Tie rule for both:** lowest code wins, deterministically, and `tie: true` is returned so the UI can mark it.

### 7.2 Auto-detection heuristic

`detectAlphabet(rows) → AlphabetDetection`. Exact and testable.

**Sampling.** Take up to the **first 20 rows**; from each take up to the **first 2,000 non-gap characters**. If the total sample is under **50 characters**, use every character of every row. Uppercase; discard `gapChars`, whitespace, digits, and `*`. Let `n` = characters counted.

**Rule 0 — no data.** If `n === 0` → `{ id:'protein', confidence:'none' }`.

**Rule A — the hard discriminator.** Of the 26 letters, exactly nine have **no meaning in the IUPAC nucleotide code**: `E F I L P Q Z J O`. (Every other protein letter — A C G T R Y S W K M B D H V N — is also a nucleotide code, which is precisely why naive "is it ACGT?" detection fails on degenerate primer alignments.)

```
f_proteinOnly = count(E,F,I,L,P,Q,Z,J,O) / n
if (f_proteinOnly >= 0.02)  →  PROTEIN, confidence 'high'
```

The 2% floor tolerates a stray masking or typo character in a genuine nucleotide file.

**Rule B — the composition test.**

```
f_nuc    = count(A,C,G,T,U,N) / n                       // strict core
f_nucExt = count(A,C,G,T,U,N,R,Y,S,W,K,M,B,D,H,V) / n   // incl. IUPAC degeneracy

if (f_nucExt >= 0.85)  →  NUCLEOTIDE
else                   →  PROTEIN
```

**Rule C — T vs U.**

```
f_U = count(U) / (count(U) + count(T))          // 0/0 → treat as DNA
if (count(T) + count(U) === 0)  →  DNA          // arbitrary but stated; e.g. an all-purine fixture
if (f_U >= 0.90)                →  RNA
if (f_U <= 0.10)                →  DNA
otherwise                       →  DNA, warning 'mixed-T-U'
```

A T/U mix in one alignment almost always means concatenated DNA and RNA records or a parse error — flag it, do not guess quietly.

**Rule D — confidence.** If Rule B chose PROTEIN with `0.70 ≤ f_nucExt < 0.85`, set `confidence:'low'` and show a persistent, dismissible banner: *"Detected protein (78% ACGT-compatible letters). Switch to nucleotide?"* A real protein alignment rich in Ala/Cys/Gly/Thr/Ser can reach 0.70; below 0.85 the call is genuinely uncertain and the user should be told.

**Output, surfaced verbatim in the UI so the tool can explain itself:**

```ts
interface AlphabetDetection {
  id: 'protein' | 'dna' | 'rna';
  confidence: 'high' | 'low' | 'none';
  n: number; distinctSymbols: number;
  fProteinOnly: number; fNuc: number; fNucExt: number; fU: number;
  warnings: ('mixed-T-U' | 'degenerate-heavy' | 'low-confidence' | 'empty')[];
}
```

**User override.** A single four-state control in the toolbar: **Auto · Protein · DNA · RNA**. Overriding calls `model.setAlphabet(id)`, which re-encodes `row.codes` from `row.raw`, rebuilds the coordinate map, invalidates every derived cache, and bumps `alnVersion`. It **never modifies `row.raw`**. The project file persists `{ alphabet: { id, source: 'auto' | 'user' } }`; on reload, `source:'user'` suppresses re-detection so the user's decision survives a round trip.

### 7.3 What is shared, what is gated

**Gating rule (binding):** gate on `descriptor.type` through one predicate — `isProtein(state)` / `isNucleotide(state)`. Never inspect sequence characters at a call site. A gated feature is **hidden**, not greyed-with-a-tooltip, except where a user would reasonably go looking for it (the structure panel and the codon controls), which show an explicit *"Protein only" / "Nucleotide only"* line.

| Concern | SHARED — one code path, parameterized by the descriptor | PROTEIN-ONLY (`type === 'protein'`) | NUCLEOTIDE-ONLY (`type === 'nucleotide'`) |
|---|---|---|---|
| **Core** | coordinate map, occupancy, composition, consensus (rule differs, code identical), gap/coverage tracks | — | — |
| **Conservation** | Shannon entropy, normalized by `log2(canonicalCount)` = **4.322** (protein) / **2.000** (nucleotide); logo information content with the `e_n = (s−1)/(2·ln2·N)` correction using `s = canonicalCount` | JSD vs BLOSUM62 background frequencies; sum-of-pairs over BLOSUM62/PAM250/Gonnet; ClustalX `*` `:` `.` strong/weak group symbols; property-entropy over reduced alphabets | JSD vs a uniform or user background; IUPAC degenerate consensus |
| **Distance / trees** | pairwise %identity (one stated denominator), NJ + UPGMA, Newick emission, identity heatmap | Poisson `d = −ln(1−p)`; Kimura protein `d = −ln(1 − p − 0.2p²)` (valid `p < 0.75`) | Jukes–Cantor `d = −(3/4)ln(1 − (4/3)p)`; Kimura 2-parameter (transition/transversion) |
| **Properties** | the LUT + colormap pipeline, `Float32Array` scale storage, windowing in ungapped space, per-column aggregation | charge via Henderson–Hasselbalch with a live pH slider and selectable pKa sets; per-sequence and per-column pI by bisection; Kyte–Doolittle / Eisenberg / Hopp–Woods + hydrophobic moment; Zamyatnin volume; Grantham polarity; aromaticity; H-bond donor/acceptor role | purine/pyrimidine; strong/weak (G·C = 3 H-bonds, A·T/U = 2); GC% and GC-skew windows; CpG islands (Gardiner-Garden & Frommer); codon position; translation; 6-frame; ORF; restriction sites; motif search |
| **Colour schemes** | `%identity`, `conservation`, any `scaleDriven` scheme | ClustalX, Zappo, Taylor, hydrophobicity, helix/strand propensity, buried index, BLOSUM62 | nucleotide (A/C/G/T·U), purine/pyrimidine, strong/weak, RNA helix, codon-position, codon→AA (borrows the protein schemes — see §7.4) |
| **Annotation** | typed feature model, user authoring, GFF3/BED I/O, tooltip inspector, unmapped report | UniProt / EBI Proteins / InterPro / PDBe fetch; disulfide + crosslink arcs; PTM lollipops; signal/transit/propeptide bars; TM topology; secondary-structure ribbon (DSSP 8→3 state) | strand-aware arrow glyphs; ORF arrows; restriction ticks; CpG/methylation tracks |
| **Engines** | all three tiers; each takes the type as a parameter (`kalign` auto-detects, `biomsa` auto-detects, EBI takes `stype=protein\|dna\|rna`) | — | — |
| **Structure** | — | **the entire structure module.** AFDB lookup, ESMFold (20 AA + B/J/X/Z only; **U and O are rejected**, 400 aa cap), Mol\*, superposition, all four colourings | none — the per-row fold affordance is hidden. A *translated* protein view produced by the codon bridge (§7.4) is a protein alignment and regains the full module. |
| **IO / render / figure / export** | everything: all formats, project JSON, the SVG renderer, virtualization, wrap/zoom/ruler/minimap, figure studio, SVG/PNG/PDF export, selection, undo/redo, search | — | reverse-complement **view** toggle (a render transform, not a map rebuild) |

### 7.4 The Codon Bridge

A coding nucleotide alignment rendered *as its protein*, at codon level. This falls out of the coordinate map plus two descriptors, and it is the clearest demonstration that the one-engine/two-alphabets decision was correct.

**Governing rule: the codon bridge is a projection, never a second document.** The nucleotide alignment is the only source of truth. All edits happen in nucleotide space. Toggling the protein view never converts, replaces, or writes back the data. Exporting from the protein view offers **"nucleotide (source)"** and **"translated protein (derived)"** as separate, explicitly labelled choices; it never silently exports the derived one.

#### Codon column definition

Codons are defined on **alignment columns**, not on per-row residue triples. Per-row triples would let different rows disagree about which columns a codon occupies, which makes the whole view unrenderable.

```
codonColumns(k) = [ c0 + 3k,  c0 + 3k + 1,  c0 + 3k + 2 ]
```

- `c0 ∈ {0,1,2}` is the **column frame offset**. Default 0. Settable by the user, or derived from an annotated CDS start on the reference row via `posToCol(ref, cdsStart) % 3`.
- The leading `c0` columns and the trailing `(nCols − c0) % 3` columns form a **partial-codon margin**: rendered hatched, excluded from translation, never counted in any statistic.
- The bridge builds a derived `AlignmentMap` over the **protein** descriptor with `nCols_prot = floor((nCols − c0) / 3)`, plus two cheap index functions for cross-view sync:

```ts
protColOfNtCol(ntCol): number        // -1 in the margin
ntColsOfProtCol(protCol): [number, number, number]
```

Because the derived object is a real `AlignmentMap`, **the entire protein feature set works on it for free**: conservation, JSD, logos, ClustalX colouring, hydrophobicity, charge with the pH slider, even folding a translated row through `foldSequence()`. The bridge itself is a few hundred lines.

#### Per-row, per-codon translation

Read the row's three symbols at `codonColumns(k)`:

| Case | Result |
|---|---|
| all three are gap | **codon deletion** → emit gap in the protein view. Correct and common. |
| all three are unambiguous bases | direct lookup in the selected NCBI `transl_table` (1 standard, 2 vertebrate mito, 4 mold/protozoan mito, 11 bacterial/plastid, …). |
| all three are bases, ≥ 1 degenerate | expand through `ambiguityMap` (≤ 4³ = 64 combinations, hard cap 64). If every expansion yields the same amino acid, emit it and mark `degenerateButDetermined`. Otherwise emit `X` and mark `ambiguous`. |
| exactly 1 or 2 are gaps | **frame break for that row at that codon** → emit `!` in the protein view, hatch the cell, and raise a `FrameBreak` event. |

Start codons (`ATG`, plus `GTG`/`TTG` where the selected table permits) are highlighted green. Stops `TAA`/`TAG`/`TGA` are highlighted red and, if not the final codon of that row, classified as **premature**.

#### Multiple-of-3 gap enforcement — two levels

**Level 1 — editing guard (enforced, prevents the problem).** While `codonMode === true`:

- `insertGapsInRows` and `deleteGapsInRows` **snap `count` to a multiple of 3** and **snap the column to a codon boundary** (`c ≡ c0 (mod 3)`).
- The renderer's drag handle snaps to codon boundaries; the drag preview shows the snapped position, so the user sees exactly what will commit.
- Consequence: **it is impossible to break frame by editing in codon mode.**
- An escape hatch exists — hold **Alt** while dragging — and it opens a confirm dialog naming the number of downstream codons that will shift.

**Level 2 — import diagnostic (reported, never auto-fixed).** On entering codon mode, scan every row for maximal gap runs. A run is a **frame-break event** if `runLength % 3 !== 0` **or** `runStartCol % 3 !== c0 % 3` (a correctly-sized gap that is out of phase is just as destructive as a wrong-sized one).

- Report the total count and per-row locations in a dismissible panel.
- **Never auto-repair.** A non-multiple-of-3 gap may be a genuine biological frameshift, and silently padding it would fabricate data.
- Offer two explicit remedies: **"pad this gap run to the next multiple of 3"** (per event, one click, a normal `insertGapsInRows` patch) and **"re-align as codons"** (translate → align the protein with the chosen engine → back-translate through the coordinate map), which is the correct fix for a nucleotide alignment that was produced by a nucleotide-blind aligner.

#### Frame-break warning stripes — render spec

- A dedicated **frame-integrity track**, one row high, immediately under the column ruler, painted per codon column:
  - **green** — every row is in frame at this codon;
  - **amber** — ≥ 1 row has a non-multiple-of-3 or out-of-phase gap run overlapping this codon;
  - **red** — ≥ 1 row has a **premature in-frame stop** here.
- In the grid, the offending row × codon cell carries a diagonal-hatch overlay (an SVG `<pattern>`, so it survives vector export intact) plus a marker chip on the row label.
- **The stripe extends from the break column to the end of that row's reading frame** at **40% opacity** — because everything downstream of a frameshift is shifted and therefore suspect, and showing only the break column understates the damage. 40% keeps the residue colours readable underneath.
- The stripe is a render-layer overlay driven by the `FrameBreak` list. It never writes to the coordinate map.

#### Synonymous / non-synonymous colouring vs a reference

Choose `referenceRowId` (default: the first row; the consensus pseudo-row is a legal choice). For codon column `k` and row `r`, with `Cref` and `Cr` the two codons:

| Condition | Class | Colour |
|---|---|---|
| `Cr === Cref` | **identical** | very light neutral grey |
| `Cr !== Cref` and `translate(Cr) === translate(Cref)` | **synonymous** | muted blue-grey |
| `translate(Cr) !== translate(Cref)`, neither is a stop | **non-synonymous** | orange→red, **graded by the Grantham distance** between the two amino acids (0–215) through a sequential LUT, so a conservative I→V reads pale and a radical G→W reads saturated |
| `translate(Cr) === '*'` and `translate(Cref) !== '*'` | **nonsense / premature stop** | high-contrast magenta + a stop glyph. **Always its own class** — never folded into non-synonymous |
| either codon contains a gap or an undetermined ambiguity | **undetermined** | hatched grey |

Per-row readout: counts of synonymous (S) and non-synonymous (N) differences versus the reference, plus the raw ratio.

> **Label it "S / N counts vs reference — not dN/dS."** A real dN/dS requires site counting (Nei–Gojobori or a codon-model likelihood) and must not be implied by a coloured grid. Proper dN/dS is a roadmap item, not a v1 feature. Presenting a raw N/S ratio as a selection statistic would be the one scientifically dishonest thing in this tool.

#### Cross-view behaviour

- Clicking a codon in the protein view selects its three nucleotide columns, and vice versa, through `protColOfNtCol` / `ntColsOfProtCol`.
- The pH slider, charge overlay, hydrophobicity, conservation, and logos all operate on the derived protein map with no special-casing.
- Undo/redo remains a single stack in nucleotide space; the protein view re-derives after each patch. There is exactly one document, one history, and one truth.

---

## 8. Alignment Engines

Alignment is a **service behind one interface**, never a UI concern. Every engine — pure JS, WASM, or remote — implements the same contract, and every job in the app goes through the single choke point `align()`. That choke point is what makes provenance (§12.4), the recommender (§8.4), cancellation, and the Methods generator (§13.7) possible at all.

```ts
// engines/types.ts — the ONLY contract. Adding an engine means implementing this, nothing else.
export interface AlignRequest {
  sequences: SeqRecord[];        // ungapped input records (id, description, seq)
  alphabet: AlphabetId;          // 'protein' | 'dna' | 'rna'  — from the alphabet descriptor (§7)
  params: Record<string, string|number|boolean>;
  signal?: AbortSignal;          // MUST be honoured: Worker.terminate() / fetch abort
  onProgress?: (p: {phase: string; pct?: number; message: string}) => void;
}
export interface AlignResult {
  aligned: SeqRecord[];          // same ids, same order as input, now gapped, all equal length
  engine: EngineId;              // 'biomsa' | 'kalign-wasm' | 'muscle3-wasm' | 'ebi:clustalo' | ...
  engineVersion: string;         // exact, e.g. '3.3.1' or 'clustalo-R20260723-...' tool version
  paramsUsed: Record<string, unknown>;
  wallMs: number;
  guideTreeNewick?: string;      // if the engine emits one
  warnings: string[];
}
export interface Engine {
  id: EngineId; tier: 1|2|3; requiresNetwork: boolean; alphabets: AlphabetId[];
  isAvailable(): Promise<boolean>;          // WASM assets present? network reachable? email set?
  align(req: AlignRequest): Promise<AlignResult>;
}
```

**Invariants every engine adapter must guarantee before returning.** Enforce these in a shared `validateAlignResult()` wrapper, not in each adapter:

1. `aligned.length === sequences.length`, and ids match **as a set** — never trust output order; reorder back to input order by id.
2. All output rows have identical length `L`.
3. For every row, `stripGaps(out.seq) === input.seq` **after case-normalisation**. Aligners upper-case, kalign may rewrite `U`→`T` for RNA, and some tools silently drop `*` or `.`. If this check fails, throw — a silently mutated sequence corrupts the coordinate map (§6) and every downstream projection.
4. No all-gap column in the output (some tools emit them after internal filtering); if found, record a warning and offer, never force, removal.
5. Non-standard characters (`X`, `B`, `Z`, `J`, `U`, `O`, IUPAC ambiguity codes) are preserved verbatim. **Do not sanitise input by default** — sanitise only on the specific engine that rejects the character, and say so in `warnings`.

Rebuild the coordinate map (§6) from the returned rows; never try to patch it incrementally from an alignment result.

---

### 8.1 Tier 1 — `biomsa` (pure JS, MIT, bundled)

**What it is.** `biomsa` (npm package name `biomsa`, source `ppillot/biomsalign`, v0.3.3, MIT) is a pure-JS/TS tree-guided progressive aligner: ClustalW/MUSCLE-style sequence weighting, Needleman–Wunsch dynamic programming, and minimizer/diagonal heuristics for long DNA. Handles protein and nucleotide. No WASM, no network, no build toolchain, no Worker requirement.

**This is the only engine that goes in `msa-lite.html`.** It is the reason the single-file build can actually align rather than merely display. Bundle it inline (ESM → rollup/esbuild → IIFE inside the `<script>` block).

```ts
import biomsa from 'biomsa';
const out = await biomsa.align(seqs.map(s => s.seq), {
  type: alphabet === 'protein' ? 'amino' : 'nucleic',
  gapopen: -11, gapextend: -1,      // protein defaults; see table below
  method: 'diag' | 'complete',      // 'diag' = heuristic, 'complete' = full NW
  debug: false
});
// returns string[] of gapped sequences, same order as input.
```

**When it is the default:** whenever the recommender lands in the "small, similar, short" cell (§8.4 rules R2/R6a) *and* in `msa-lite.html` unconditionally. It is instant, offline, private, and never leaves the tab.

**Hard limits — state these in the UI, don't discover them at runtime:**

| Limit | Value | Consequence |
|---|---|---|
| Diagonal-heuristic cutoff | **> 1600 residues** | Falls back to **full Needleman–Wunsch**: O(n·m) time *and* memory. Two 5 kb sequences ≈ 25 M DP cells per pair — seconds to tens of seconds, hundreds of MB. |
| Non-canonical residues | randomly encoded | `X`, `B`, `Z`, `U`, `O` get arbitrary substitution-matrix rows. Alignments containing many are unreliable — emit a warning when >2 % of residues are non-canonical. |
| Threading | single-threaded JS | Blocks the main thread. **Always run it inside `align.worker.ts`**, even in the lite build (an inline `Blob` worker), or the pH slider and renderer freeze mid-alignment. |
| Accuracy | below kalign/MUSCLE/MAFFT on hard cases | Never present biomsa output as equivalent to a real aligner in the Methods text. |

**Design budgets** (targets to measure in the acceptance suite, not published benchmarks): ≤ 50 protein sequences × ≤ 500 aa should complete in < 2 s. Above ~200 sequences or ~1600 residues, the recommender must move to Tier 2/3. Gate the button: if `N × Lmax² > 5e9`, show "This may take minutes — use kalign instead?" with the Tier-2 option pre-selected.

**Default parameters by alphabet:**

| Alphabet | Matrix | Gap open | Gap extend | Notes |
|---|---|---|---|---|
| protein | BLOSUM62 | −11 | −1 | Standard NCBI/BLAST-family defaults. |
| dna / rna | match +5 / mismatch −4 | −10 | −0.5 | Nucleotide gaps must be cheaper to extend; long indels are the norm. |
| coding nucleotide (codon view) | as dna, then **enforce multiple-of-3 gaps** post hoc | −13 | −0.5 | Frame-break warnings come from the codon bridge (§7), not the engine. |

---

### 8.2 Tier 2 — biowasm + Aioli (kalign primary, MUSCLE 3 alternate)

**What it is.** biowasm compiles real genomics C/C++ binaries to WebAssembly; **Aioli** (MIT, v3.2.3) is its loader — it runs those binaries in a Web Worker over an Emscripten virtual filesystem. You mount virtual files, run a shell-style command, and read the output file back. Both MIT.

**The exact call pattern. Do not deviate from this shape.**

```ts
import Aioli from '@biowasm/aioli';

const CLI = await new Aioli({
  tool: 'kalign', version: '3.3.1',
  urlPrefix: `${import.meta.env.BASE_URL}vendor/biowasm/kalign/3.3.1`,  // SELF-HOSTED — see below
});
await CLI.mount([{ name: 'in.fa', data: fastaString }]);
const stdout = await CLI.exec('kalign -i in.fa -o out.afa -f fasta');
const alignedFasta = await CLI.cat('out.afa');
```

Three calls: **`mount` → `exec` → `cat`**. `exec()` returns stdout (capture it — kalign writes its version banner there, and that string goes straight into `engineVersion`). `CLI.cat()` reads a file out of the virtual FS; `CLI.download()` returns a blob URL. Multiple tools in one instance: `new Aioli(['kalign/3.3.1','fasttree/2.1.11'])`.

**MUSCLE 3 alternate** — same three calls, different CLI syntax:

```ts
const CLI = await new Aioli({ tool: 'muscle', version: '3.8.1551', urlPrefix: '…/muscle/3.8.1551' });
await CLI.mount([{ name: 'in.fa', data: fastaString }]);
await CLI.exec('muscle -in in.fa -out out.afa');       // v3 syntax: -in/-out
const aligned = await CLI.cat('out.afa');
```

**Self-host the assets under `/app/vendor/biowasm/<tool>/<version>/`. Never ship the CDN URL in production.** Two reasons, both load-bearing:

1. **Offline + longevity.** `cdn.biowasm.com` is a free third-party CDN. Pointing at it means the app fetches multi-MB WASM at runtime, is not usable offline, and breaks entirely if the CDN moves or a version is pruned. Self-hosting makes the bundled site a genuinely self-contained static artifact — which is the whole premise of §1.
2. **Privacy.** A runtime fetch to a third party on every alignment is a request we did not need to make. Nothing about the user's data leaks, but the *fact of use* does.

Vendoring procedure: copy `<tool>.js`, `<tool>.wasm`, and any `.data`/`.worker.js` siblings from `https://cdn.biowasm.com/v3/<tool>/<version>/` into `/app/vendor/biowasm/<tool>/<version>/`, preserving filenames exactly (the `.js` glue resolves `.wasm` by relative name). Commit them; record the source URL and a SHA-256 of each file in `/app/vendor/biowasm/MANIFEST.json`. Configure Vite `assetsInclude`/`publicDir` so they are copied verbatim, **not** hashed or transformed. Verify `urlPrefix` against the installed `@biowasm/aioli@3.2.3` types at integration time; if the field name differs in the pinned version, the fallback is to serve the vendored files at the same relative path shape the CDN uses and override the loader's base URL.

**Single-threaded caveat — this is a hosting constraint, not a code smell.** biowasm ships **non-threaded** builds because threaded WASM needs `SharedArrayBuffer`, which needs cross-origin isolation, which needs the `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` response headers. **GitHub Pages cannot set response headers.** Therefore: no SAB, no threads, single-core throughput. Do not attempt a service-worker COOP/COEP shim — it breaks the "drop the file on a static host" promise and doesn't help because the vendored binaries aren't threaded anyway. Budget accordingly (§8.5) and always run Aioli inside a Worker with a visible cancel button wired to `AbortSignal` → `worker.terminate()`.

**Requirements:** must be served over `http(s)` with Web Workers available. **`file://` does not work** — a downloaded copy of the bundled site will fail here. `msa-lite.html` deliberately avoids Tier 2 for exactly this reason.

**Rejected, and why — do not revisit:**

| Not used | Reason |
|---|---|
| **MUSCLE 5.1.0** | Memory- and CPU-heavy; single-threaded WASM makes it slow, and it can exhaust the tab's heap and crash on inputs that v3 handles. v3.8.1551 is lighter and the safer browser default. Also a larger download. |
| **biowasm MAFFT 7.520** | biowasm ships only the core binaries **`tbfast`** and **`dvtditr`** — **not** the `mafft` orchestration wrapper. Reproducing MAFFT's staged pipeline (`--auto`, FFT-NS-i, L-INS-i) by hand is a research project, not an integration. If you want MAFFT quality, use Tier 3 (`mafft` on EBI), where the real wrapper runs. |
| **Clustal Omega / FAMSA / T-Coffee as WASM** | No maintained Emscripten build exists on npm or GitHub. Both use SIMD/threads that need adapting to a single-threaded target. Tier 3 is how we get Clustal Omega and T-Coffee. |
| **seq-align / SSW primitives** | Only relevant if we rolled our own progressive aligner. We don't — kalign already exists. |

---

### 8.3 Tier 3 — EMBL-EBI Job Dispatcher REST

**What it is.** EBI's public web-service framework runs the real, full aligners on EBI HPC and exposes them over one uniform async REST API. Five tool IDs, all confirmed live: **`clustalo`** (Clustal Omega), **`muscle`**, **`mafft`**, **`tcoffee`**, **`kalign`**. No API key. This is how the app offers Clustal Omega, MAFFT and T-Coffee at all, and how it handles inputs that a single WASM thread cannot.

**CORS status: verified open.** Live checks show `Access-Control-Allow-Origin: *` on **every** endpoint — `parameters`, `status`, `resulttypes`, `result`, including on 404 bodies — and on the `OPTIONS` preflight to `POST /run`, which also returns `Access-Control-Allow-Methods: POST, GET, DELETE, PUT` and `Access-Control-Allow-Headers: x-requested-with, origin, content-type, accept`. **A browser `fetch()` works directly. No proxy, no backend.**

**Base URL:** `https://www.ebi.ac.uk/Tools/services/rest/{toolId}`

**The complete flow:**

```ts
const BASE = 'https://www.ebi.ac.uk/Tools/services/rest';

// (1) SUBMIT ──────────────────────────────────────────────────────────────────
// Body MUST be application/x-www-form-urlencoded. Use URLSearchParams and let
// fetch set the Content-Type itself — this keeps the POST a CORS *simple request*
// so no preflight is needed even though preflight would succeed.
const body = new URLSearchParams({
  email:    userContactEmail,          // user-entered, stored locally. See below.
  stype:    'protein',                 // 'protein' | 'dna' | 'rna'  — from the alphabet descriptor
  sequence: toFasta(records),          // plain multi-FASTA text
  // + optional tool params, e.g. clustalo: outfmt, order, iterations
});
const res = await fetch(`${BASE}/${tool}/run`, { method: 'POST', body, signal });
if (!res.ok) throw new EbiError(await res.text(), res.status);
const jobId = (await res.text()).trim();   // plain text, e.g. 'clustalo-R20260723-134501-0912-8871234-p1m'

// (2) POLL ────────────────────────────────────────────────────────────────────
// Plain-text status. Poll at 2 s, back off ×1.5 to a 15 s ceiling. Hard timeout 15 min.
let status: string, delay = 2000, t0 = Date.now();
for (;;) {
  status = (await (await fetch(`${BASE}/${tool}/status/${jobId}`, { signal })).text()).trim();
  if (status === 'FINISHED') break;
  if (status === 'ERROR' || status === 'FAILURE' || status === 'NOT_FOUND')
    throw new EbiError(`Job ${jobId} ended: ${status}`, status);
  if (Date.now() - t0 > 15 * 60_000) throw new EbiError('Timed out after 15 min', 'TIMEOUT');
  onProgress({ phase: 'remote', message: `EBI ${tool}: ${status.toLowerCase()}…` });
  await sleep(delay); delay = Math.min(delay * 1.5, 15_000);
}

// (3) DISCOVER (optional; cache per tool — the list is stable) ─────────────────
const xml = await (await fetch(`${BASE}/${tool}/resulttypes/${jobId}`)).text();

// (4) RETRIEVE ────────────────────────────────────────────────────────────────
const alnFasta = await (await fetch(`${BASE}/${tool}/result/${jobId}/aln-fasta`)).text();
```

**Status values:** `RUNNING` · `QUEUED` · `FINISHED` · `ERROR` · `FAILURE` · `NOT_FOUND`. Treat `ERROR`, `FAILURE` and `NOT_FOUND` as terminal and surface the real string to the user — never a generic "something went wrong". `QUEUED` is normal and can persist for minutes; say so in the progress text.

**Result type ids** (fetch the exact list per job via `resulttypes`; these are the ones we consume):

| Result id | Content | Used for |
|---|---|---|
| `aln-fasta` | aligned FASTA | **Primary.** Parse into `AlignResult.aligned`. |
| `aln-clustal_num` | Clustal format with residue numbering | Offered as a direct download; also a fallback if `aln-fasta` is absent. |
| `pim` | percent identity matrix | Seeds the pairwise-identity heatmap without recomputing (§9). |
| `phylotree` | guide tree, Newick | Feeds the tree panel; store in `AlignResult.guideTreeNewick`. |
| `out` | tool stdout/log | Parse for the exact tool version → `engineVersion` → Methods text. **Always fetch this.** |
| `sequence` | input echo | Debug only. |

**Discovering parameters:** `GET {BASE}/{tool}/parameters` lists parameter names; `GET {BASE}/{tool}/parameterdetails/{param}` gives allowed values and defaults. Fetch these **once at build time**, snapshot them into `engines/ebi/params.<tool>.json`, and render the options UI from the snapshot — so the parameter form works offline and does not spend a user's fair-use budget on introspection. Re-snapshot on release.

**Fair use — encoded in the client, not left to the user:**

- **A valid email is mandatory** and travels in the request body.
- **Submit in batches of no more than 30 and wait for completion before submitting more.** The client enforces a global queue with **`maxConcurrent = 2`** and a minimum **1000 ms** spacing between submissions. Never fan out per-sequence jobs.
- Abusive load is throttled or blocked at the server. There is **no SLA**; handle maintenance windows as ordinary `ERROR`.
- **Results are purged after ~7 days.** Persist anything you need into the project file (§12.4) at retrieval time. Store `jobId` in provenance for citability, but never treat it as durable storage — a re-open after 7 days must show "result expired at EBI; re-run to regenerate", not a broken fetch.

**The email is a contact, not a credential.** It is user-entered in Settings, stored in `localStorage` under `msaw.ebi.contactEmail`, and shown in the submit dialog every time before the first submission of a session. It is **never hardcoded**, never bundled, never committed, and never treated as a secret — it is visible in the network tab by design, exactly as EBI intends. The UI copy must say so: *"EMBL-EBI requires a contact address for its fair-use policy. It is stored only in this browser and sent only to EBI."* If no email is set, Tier 3 is unavailable and the recommender must not select it.

**Privacy gate.** Tier 3 is the only tier that transmits sequence data. It must be behind an explicit, per-session, unmistakable confirmation — *"This will upload N sequences (X residues) to EMBL-EBI."* — with a persistent **"Keep all data local"** setting that disables Tier 3 entirely and makes the recommender skip it. This is the operational form of the privacy principle in §2.

**Single-provider risk.** The whole Tier-3 design rests on EBI keeping `ACAO: *`. It is wide open today. The mitigation is architectural and costs nothing now: all Tier-3 traffic goes through one `ebiFetch(path, init)` function. If CORS ever closes, a ~20-line Cloudflare Worker / Vercel edge function pass-through drops in behind that one function. **Do not build the proxy now** — build the seam.

---

### 8.4 Engine selection & the aligner recommender

Choosing the aligner is the single place non-experts go wrong. The recommender is a **deterministic rule engine over cheap input statistics**. It always produces an engine, a parameter set, and a plain-language rationale. It is not a black box, it is not AI, and its output is always overridable — the picked engine is shown as a normal selection the user can change, with the rationale as a tooltip.

#### 8.4.1 The input statistics

Computed in one pass over the ungapped input, all cheap enough to run synchronously on paste (< 50 ms for typical inputs; for `N > 500` sample as noted).

| Stat | Symbol | Definition |
|---|---|---|
| Sequence count | `N` | number of records |
| Max / mean length | `Lmax`, `Lmean` | over ungapped lengths |
| Total residues | `R` | `Σ Lᵢ` |
| Length coefficient of variation | `CV` | `sd(L) / mean(L)` — the fragment/domain-shuffling detector |
| Alphabet | `A` | from the alphabet descriptor (§7): `protein` \| `dna` \| `rna` |
| k-mer identity estimate | `idEst` | see below |
| Pre-aligned? | `preAligned` | all rows equal length **and** overall gap fraction ≥ 0.02 |
| Non-canonical fraction | `ncFrac` | fraction of residues outside the alphabet's core set |

**`idEst` — the k-mer containment estimator.** Deterministic, O(R) after sampling, no alignment required:

- k = **3** for protein, **6** for nucleotide.
- Sample up to **20** sequences at evenly spaced indices `round(i·(N−1)/19)` — deterministic, no RNG.
- For each sequence build the *set* of its k-mers `Kᵢ` (a `Set<string>`; for nucleotide, 2-bit-pack into a `Set<number>`).
- For each of the ≤ 190 pairs, **containment** `C(a,b) = |Kₐ ∩ K_b| / min(|Kₐ|, |K_b|)`.
- Convert containment to an approximate per-residue identity with the standard Mash-style relation:

  ```
  idEst_pair = C^(1/k)
  ```

- `idEst = median` over all sampled pairs. Clamp to [0, 1].

This is an *estimate*, deliberately biased slightly high on short sequences. It is used only to pick a bucket, never reported as a result — the real identity numbers come from §9.

#### 8.4.2 The rule table

Rules are evaluated **top to bottom; first match wins.** Every rule names a rationale string that is shown verbatim to the user.

| # | Condition | Recommend | Parameters | Rationale shown to user |
|---|---|---|---|---|
| **R0** | `preAligned` | **none** | — | "These sequences are already aligned (equal lengths, gaps present). Loading as-is. Use *Realign* to force a new alignment." |
| **R1** | `N < 2` | **none** | — | "Need at least two sequences to align." |
| **R2** | `A = protein` ∧ `N ≤ 50` ∧ `Lmax ≤ 1000` ∧ `CV ≤ 0.20` ∧ `idEst ≥ 0.40` | **T1 `biomsa`** | BLOSUM62, go −11, ge −1 | "Few, similar, similar-length proteins — the built-in aligner is instant, runs entirely in your browser, and is accurate in this regime." |
| **R3** | `A ∈ {dna,rna}` ∧ `N ≤ 50` ∧ `Lmax ≤ 1600` ∧ `CV ≤ 0.20` ∧ `idEst ≥ 0.70` | **T1 `biomsa`** | +5/−4, go −10, ge −0.5 | "Short, closely related nucleotide sequences — the built-in aligner handles this instantly and offline." |
| **R4** | `A = protein` ∧ `N ≤ 200` ∧ `Lmax ≤ 2000` ∧ `idEst ≥ 0.25` | **T2 `kalign/3.3.1`** | `-f fasta` | "A real progressive aligner (Kalign 3) runs in your browser via WebAssembly — better accuracy than the built-in engine, still fully local." |
| **R5** | `A ∈ {dna,rna}` ∧ `N ≤ 100` ∧ `Lmax ≤ 10000` ∧ `Lmax > 1600` | **T2 `kalign/3.3.1`** | `-f fasta` | "Above 1600 residues the built-in aligner falls back to full dynamic programming and becomes slow — Kalign (WebAssembly) is the right local choice." |
| **R6** | `idEst < 0.25` ∧ `N ≤ 50` ∧ `Lmax ≤ 1000` ∧ `A = protein` | **T3 `tcoffee`** | `stype=protein` | "Below ~25 % identity (the twilight zone) progressive aligners make errors that never get corrected. T-Coffee's consistency-based scoring is materially better here; it runs at EMBL-EBI." |
| **R7** | `idEst < 0.25` ∨ `CV > 0.30` | **T3 `clustalo`** | `outfmt=fa`, `iterations=1`, `order=input` | "Low identity and/or very uneven lengths — Clustal Omega's HMM profile alignment (run at EMBL-EBI) is much more robust than a browser-local progressive aligner." |
| **R8** | `N > 500` ∨ `R > 2_000_000` | **T3 `clustalo`** | `outfmt=fa`, `order=input` | "Too large for a single browser thread (WebAssembly here has no multithreading). Clustal Omega at EMBL-EBI scales to thousands of sequences." |
| **R9** | `200 < N ≤ 500` ∧ `A = protein` | **T3 `mafft`** | `stype=protein` | "A few hundred sequences — MAFFT at EMBL-EBI gives the best accuracy/speed trade-off at this size." |
| **R10** | `Lmax > 30_000` ∨ `R > 5_000_000` | **T3 `mafft`** + hard warning | `stype` per alphabet | "Very long sequences. This is genome-scale; expect long queue times, and consider extracting the region of interest first." |
| **R11** | fallback | **T2 `kalign/3.3.1`** | `-f fasta` | "Kalign is the safe general default." |

**Post-rule overrides — applied after a rule matches, in this order:**

| Override | Effect |
|---|---|
| `navigator.onLine === false` **or** Tier-3 unavailable (no email set) | Any T3 recommendation degrades to **T2 kalign**; if kalign assets are missing, to **T1 biomsa**. Banner: "Offline — using the local aligner. Quality may be lower for this input." |
| **"Keep all data local"** setting on | T3 removed from the candidate set entirely, silently — never offer it, never mention it in the rationale. |
| `msa-lite.html` build | T1 only. If a rule picks T2/T3, show the rationale plus "The full app can run Kalign/Clustal Omega for this input →" with a link. Never pretend the recommendation was T1. |
| `ncFrac > 0.02` ∧ engine = T1 | Escalate one tier. Rationale appends: "This input has many ambiguous residues, which the built-in aligner encodes arbitrarily." |
| `A ∈ {dna,rna}` ∧ codon mode on | Append a warning: "Codon view is on — gaps will be constrained to multiples of 3 after alignment; check the frame-break report." |
| `N × Lmax² > 5e9` ∧ engine = T1 | Escalate to T2 with "This would take minutes in the built-in aligner." |

The recommender returns `{engineId, params, rationale, alternatives: EngineId[]}`. **`alternatives` is always populated** and rendered as a one-click switcher — the user must never have to hunt for another engine.

#### 8.4.3 Engine comparison

| | **biomsa** (T1) | **kalign 3.3.1** (T2) | **MUSCLE 3.8.1551** (T2) | **EBI `clustalo`** (T3) | **EBI `mafft`** (T3) | **EBI `tcoffee`** (T3) | **EBI `muscle`/`kalign`** (T3) |
|---|---|---|---|---|---|---|---|
| Where it runs | this tab (JS) | this tab (WASM Worker) | this tab (WASM Worker) | EBI HPC | EBI HPC | EBI HPC | EBI HPC |
| Data leaves browser | **no** | **no** | **no** | **yes** | **yes** | **yes** | **yes** |
| Works offline | **yes** | **yes** (assets vendored) | **yes** (assets vendored) | no | no | no | no |
| In `msa-lite.html` | **yes** | no | no | no | no | no | no |
| Needs http(s) + Workers | no (Worker recommended) | **yes** | **yes** | yes | yes | yes | yes |
| Relative accuracy | fair; good ≥ 40 % id | good | good | **very good**, best at scale | **very good** | **best < 25 % id** | good |
| Practical ceiling (design budget) | ~50 seqs × ~1000 aa; hard wall at 1600 residues | ~200 seqs × ~2000 aa | ~100 seqs × ~1000 aa | thousands of seqs | hundreds–thousands | ~50 seqs, short | ~hundreds |
| Latency character | ms–seconds | seconds–tens of seconds | tens of seconds | queue + seconds–minutes | queue + seconds–minutes | queue + minutes | queue + seconds–minutes |
| Emits guide tree | no | no | no | **yes** (`phylotree`) | yes | yes | yes |
| Emits identity matrix | no | no | no | **yes** (`pim`) | — | — | — |
| Download cost | ~tens of KB, bundled | ~small WASM, vendored | larger WASM, vendored | 0 | 0 | 0 | 0 |
| Licence | **MIT** | **GPL-3.0** (loader MIT) | GPL-family (loader MIT) | n/a — server-side | n/a | n/a | n/a |

**Licensing.** `biomsa` and `biowasm`/`Aioli` are **MIT** — no obligations beyond notice. **kalign is GPL-3.0** and **MUSCLE is GPL-family**. GPL matters **only because we redistribute their compiled binaries** as vendored WASM in `/app/vendor/biowasm/`. Therefore: keep the vendored artifacts in their own directory with an unmodified upstream `COPYING`/licence file per tool, list them in `THIRD-PARTY.md` with upstream URL, version and SHA-256, and make the corresponding source available (link to the upstream release tag and the biowasm recipe). Do **not** statically link or inline GPL WASM into `msa-lite.html` — that file ships MIT-only code, which is another reason Tier 2 is bundled-site-only. Tools invoked over HTTP at EBI carry **no** distribution obligation whatsoever: we call them, we do not ship them.

---

---

## 9. Analysis & Metrics — Algorithms

Every metric in this section is hand-rolled plain JS/TS in `analysis/`, runs inside `workers/analysis.worker.ts`, and reads its alphabet-specific constants (symbol set, size `s`, gap chars, background `q`, substitution matrix, ambiguity expansions, reduced alphabets) **from the alphabet descriptor — never hardcoded per metric**. That is what makes protein and nucleotide one engine instead of two. Column indices are *gapped* alignment columns; anything that needs residue positions gets them from the coordinate map (§6), never by counting characters.

Zero external dependencies here. LogoJS and phylotree.js are *renderers* we feed; the math below is ours.

### 9.1 The shared per-column composition matrix (the performance contract)

**Build it once, in one O(L·N) pass, and derive everything else from it.** This is a hard contract, not an optimization note.

Before any analysis runs, each row is encoded once into a `Uint8Array` of symbol codes (`0…K-1`) at the current alignment version. All metrics operate on codes, never on strings — `String.charCodeAt` in an inner loop over 10⁷ cells is the single most common reason these tools feel slow.

```ts
// analysis/composition.ts
const GAP = K - 2, UNK = K - 1;          // K = alphabet.size + 2

interface CompositionMatrix {
  version: number;          // alignment version this was built from (cache key)
  L: number; N: number; K: number;
  raw:       Uint32Array;   // L*K  unweighted integer counts,  idx = c*K + k
  counts:    Float64Array;  // L*K  Henikoff-weighted counts (mass), same layout
  depth:     Uint32Array;   // L    unweighted non-gap count
  nonGapW:   Float64Array;  // L    weighted non-gap mass
  occupancy: Float64Array;  // L    nonGapW[c] / totalW   (= 1 - gapFraction)
  weights:   Float64Array;  // N    Henikoff weights, sum = 1
  nEff:      number;        // Kish effective depth = 1 / Σ w_k²
}
```

```
build:  zero L*K  ->  O(L*K)
        for r in 0..N-1: for c in 0..L-1: raw[c*K + code[r][c]]++          -> O(L*N)
        weighted pass folded into the same loop once weights are known
memory: L*K*4 + L*K*8 bytes.  L=5000, K=22 (protein): ~1.3 MB. Trivially cacheable.
```

**The rule:** no metric in §9.3–§9.14 may iterate the residue grid again. Exactly two documented exceptions exist:

| Exception | Why irreducible | Cost |
|---|---|---|
| Henikoff weighting (§9.4) | needs per-column distinct-count from pass 1 before accumulating per-sequence weights in pass 2 | 2 × O(L·N) |
| Pairwise identity / distance (§9.9) | genuinely pairwise; no column summary can recover it | O(N²·L) |

Everything else is **O(L·K)** (entropy, JSD, consensus, occupancy, logo, gap track, trimming) or **O(L·K²)** (sum-of-pairs, similarity threshold). If you catch yourself writing `for (const row of rows)` inside a per-column metric, you have broken the contract — rewrite it against `counts`.

**Ambiguity codes are resolved at encode time**, uniformly over their expansion set, so they contribute fractional mass rather than polluting a bin:

| Code | Resolved as | Note |
|---|---|---|
| `B` | D 0.5, N 0.5 | protein |
| `Z` | E 0.5, Q 0.5 | protein |
| `J` | I 0.5, L 0.5 | protein |
| `X` | → `UNK` bin | counted in depth, excluded from `p`; tracked so the UI can say "3 ambiguous" |
| `U`, `O` | scored as C, K respectively; **preserved as their own glyph for display** | never silently rewritten in the sequence model |
| nt IUPAC `R Y S W K M B D H V` | uniform over their base set | `N` → `UNK` |

`counts` is `Float64Array` precisely because of this fractional mass and because of weighting. `raw` stays integer so that "is this column 100% identical?" is an exact integer test — **never compare floats for conservation equality.**

### 9.2 Gap policy — pick a convention, then show it

Two conventions exist and they give different numbers for the same alignment. Both are implemented; one is active at a time.

| Convention | Definition | Alphabet size used | Default |
|---|---|---|---|
| **A — ignore + renormalize** | `p_i = counts[c][i] / nonGapW[c]` over residue symbols only | `s` (20 protein / 4 nt) | ✅ **default** |
| **B — gap as an extra symbol** | `p_i = counts[c][i] / totalW`, gap is symbol `s+1` | `s + 1` (21 / 5) | opt-in |

**Why gappy columns must be down-weighted under convention A.** Take a 100-sequence alignment. Column 412 has one Ala and 99 gaps. Under A, `p_A = 1.0`, so `H = 0` and normalized conservation = **1.00 — a perfect score from a single residue.** That column is noise, not signal. Therefore under convention A every conservation-family score is multiplied by weighted occupancy:

```
score_final(c) = score_raw(c) * occupancy(c)          occupancy(c) = nonGapW[c] / totalW
```

and columns above the hard gap cutoff (default `gapCutoff = 0.30` gap fraction) are marked **`notScored` (NaN)** — not zero. A NaN renders as a hatched/blank cell in the conservation track; a zero renders as "maximally variable", which is a lie. (Capra & Singh's reference script emits `-1000` for these; naive ports plot that literal value and destroy the y-axis. **Never emit a sentinel number into a score array.**)

Convention B needs no occupancy multiplier — the gap symbol already costs entropy — but it caps achievable conservation and makes protein `H_max = log2(21) = 4.3923` bits. Do not mix: a score computed under B must not be compared to one computed under A.

**The active convention MUST be surfaced in the UI** — a persistent chip on the conservation track reading e.g. `Gaps: ignored + renormalized · × occupancy · cutoff 0.30`, and the same string stamped into the summary report, the SVG figure caption slot, and every CSV/JSON export. Users cross-check against Jalview and EMBOSS; an unlabeled number is a support ticket.

### 9.3 Shannon entropy and entropy-based conservation

```
H(c) = - Σ_{i∈A} p_i · log2(p_i)                       [bits]   (0·log0 ≡ 0)

H_max        = log2(s)
  DNA/RNA    s = 4   -> 2.0000 bits
  protein    s = 20  -> 4.3219 bits
  +gap (B)   s = 5   -> 2.3219 bits  /  s = 21 -> 4.3923 bits

Conservation   C(c)      = log2(s) - H(c)              [bits, 0 … log2 s]
Normalized     Ĉ(c)      = 1 - H(c)/log2(s)            [0 … 1]  <- what the track renders
Relative ent.  D_KL(c)   = Σ p_i · log2(p_i / q_i)     [bits, ≥ 0] optional variant
```

**Laplace / Dirichlet pseudocounts for shallow alignments.** With N = 5 sequences, any column has at most 5 distinct letters out of 20 and entropy is systematically underestimated (i.e. conservation overestimated).

```
p_i = (n_i + α) / (N_res + α·s)
```

Default `α = 0` when `nEff ≥ 20`; **auto-enable `α = 1` (Laplace) when `nEff < 20`**, user-overridable to `α = 0.5` (Jeffreys) or a free value. When auto-enabled the UI must say so (`pseudocount α=1 (shallow alignment, N_eff=7.2)`), because it visibly lowers every score.

**Implementation.** For the unweighted case precompute `plogp[n] = -(n/N_res)·log2(n/N_res)` once per distinct `N_res` value and reduce entropy to K table lookups per column. This does not apply when weighting is on (mass is non-integer) — then use `Math.log2` directly and accept the ~3× cost.

Cost: **O(L·K)** after the composition matrix. Entropy over a 5000 × 2000 protein alignment is single-digit milliseconds.

Gotcha to state in the tooltip: entropy is blind to biochemistry. Ser→Thr and Ser→Trp cost identical entropy. That is why §9.5 and §9.6 exist and why JSD, not entropy, is the default track.

### 9.4 Henikoff & Henikoff position-based sequence weighting — non-negotiable

```
For column c:
    r_c            = number of DISTINCT residue types observed in c (gaps excluded)
    n_{c,a}        = count of residue a in column c

Contribution of sequence k at column c, where a = residue of k in c:
    w_{k,c} = 1 / ( r_c · n_{c,a} )          (0 if k has a gap at c)

Raw weight:        W_k = Σ_c w_{k,c}
Normalized:        w_k = W_k / Σ_j W_j       ->  Σ_k w_k = 1
Effective depth:   N_eff = 1 / Σ_k w_k²      (Kish)
```

**Why this is not optional.** Load 40 mammalian hemoglobins and 2 insect globins. Without weighting, the 40 near-identical mammals dominate every column and the alignment reports near-perfect conservation *everywhere the mammals agree* — which is everywhere. Conservation stops measuring evolutionary constraint and starts measuring **who submitted the most sequences to GenBank**. Weighting collapses the redundant clade toward the mass of one sequence. It is the difference between a real conservation score and a sampling artifact, and it is ~20 lines.

`N_eff` is the honest depth and is what feeds the small-sample corrections in §9.3 (pseudocount trigger) and §9.11 (logo `e_n`). Report both in the summary: *"62 sequences, N_eff = 8.4"* is one of the most informative single lines the tool produces.

Weighting is **on by default**, with a visible toggle. Toggling it invalidates every cached conservation metric (it is part of the cache key, §9.15). Cost: **2 × O(L·N)**, computed alongside the composition matrix.

### 9.5 Jensen–Shannon divergence (Capra & Singh 2007) — the flagship conservation score

This is the **default** conservation track. Capra & Singh, *Bioinformatics* 23(15):1875, benchmarked it as the best-performing single-column score for predicting functionally important residues.

```
Given column distribution p (Henikoff-weighted, gap convention §9.2)
and background distribution q, with mixing parameter λ = 0.5:

    r_i  = λ·p_i + (1-λ)·q_i

    JSD(p‖q) = λ · Σ_i p_i · log2(p_i / r_i)  +  (1-λ) · Σ_i q_i · log2(q_i / r_i)

    Bounded 0 … 1 in log base 2.  Higher = further from background = more informative.
    Terms with p_i = 0 or q_i = 0 contribute 0 (r_i > 0 whenever either is > 0).
```

**Background distribution `q` (protein)** — BLOSUM62 marginal frequencies, from the reference implementation:

| A | C | D | E | F | G | H | I | K | L |
|---|---|---|---|---|---|---|---|---|---|
| .078 | .024 | .052 | .059 | .044 | .083 | .025 | .062 | .056 | .092 |

| M | N | P | Q | R | S | T | V | W | Y |
|---|---|---|---|---|---|---|---|---|---|
| .024 | .041 | .043 | .034 | .051 | .059 | .055 | .072 | .014 | .034 |

These sum to **1.002 as published — renormalize to exactly 1.0 at load** or the divergence is subtly biased.

**Background for nucleotides:** uniform `0.25` for each of A, C, G, T, with U read as T. (Amended December 2026: this said "the alignment's own composition". An empirical background scores an invariant alignment of one base as 0, and makes the same column score differently in two alignments.) Every invariant column scores `0.5488`. Always name the active background in the UI (`background BLOSUM62` / `background 0.25 per base, U read as T`).

**Pipeline, in this exact order** (order matters and must be documented, because reimplementations are never bit-identical to the reference script):

```
1. raw JSD per column, from Henikoff-weighted p
2. gap handling:  if gapFraction(c) > 0.30  ->  score(c) = NaN  (notScored)
                  else                       ->  score(c) *= occupancy(c)
3. window smoothing, w = 3 (half-width), b = 0.5:

     S'(i) = (1-b)·S(i) + b · mean{ S(j) : |j-i| ≤ w, j ≠ i, S(j) not NaN }

   Neighbours outside the alignment or NaN are excluded from the mean, not treated as 0.
   If every neighbour is NaN, S'(i) = S(i).
```

The window term is what makes conserved *blocks* light up instead of isolated columns; it is the difference between a spiky, unreadable track and one a reviewer can interpret. `λ`, `w`, `b`, `gapCutoff`, and the background choice are all user-visible parameters with the defaults above, and all are part of the cache key.

Cost: **O(L·K)** after weighting. Fine in a worker for any alignment the browser can hold.

### 9.6 Sum-of-pairs with a substitution matrix — use the composition-vector form

SP credits conservative substitutions that entropy and JSD-over-letters miss.

**Naive form — documented here only so you recognize and reject it:**

```
SP_naive(c) = (2 / (N·(N-1))) · Σ_{i<j} S(x_i, x_j)          O(N²) PER COLUMN
                                                              -> O(L·N²) total
```

At N = 2000, L = 1000 that is 2×10⁹ matrix lookups. **Never ship it.**

**Mandated form.** Let `n_a` be the (possibly weighted) count of symbol `a` in column c, and `M = Σ_a n_a` the non-gap mass. Since `Σ_{i≠j} S(x_i,x_j) = Σ_a Σ_b n_a n_b S(a,b) − Σ_a n_a S(a,a)`:

```
SP(c) = [ Σ_a Σ_b n_a·n_b·S(a,b)  -  Σ_a n_a·S(a,a) ] / ( M·(M-1) )

                                          O(s²) = O(400) PER COLUMN
                                          -> O(L·400) total, INDEPENDENT OF N
```

Identical result, and at N = 2000 it is ~5000× fewer operations. For nucleotides s = 4 → 16 operations per column.

**Gap scoring is arbitrary and must be explicit.** Default: **exclude gap-containing pairs entirely** from numerator and from `M(M−1)`, and record the excluded pair fraction (it is exactly `1 − occupancy²`-ish and worth surfacing). Opt-in alternative: `S(gap, residue) = −4`, `S(gap, gap) = 0`, with the gap treated as symbol index `s`, extending the double loop to `(s+1)²`.

**Normalization to [0,1]** for the track:

```
SP_norm(c) = (SP(c) - S_min) / (S_max - S_min)
    BLOSUM62:  S_min = -4,  S_max = +11 (W:W)
    PAM250  :  S_min = -8,  S_max = +17 (W:W)
```

Optional self-score normalization `SP(c)/S(a*,a*)` (a* = modal residue) is available but is *not* the default — it makes Trp columns look worse than Leu columns for no biological reason.

Matrices ship as flat `Int8Array(K*K)` lookup tables indexed by the same codes as the composition matrix: BLOSUM62 (protein default), PAM250, Gonnet; for nucleotides an EDNAFULL-style match +5 / mismatch −4 (default) or a pure identity matrix. Matrix name is part of the cache key and appears in the UI.

### 9.7 Property / reduced-alphabet conservation and the ClustalX consensus symbols

Same entropy code (§9.3), different alphabet: map each residue code to a class id and run entropy over `s = k` classes. "This position is always hydrophobic" is a real biological statement that 20-letter entropy cannot express.

**Shipped reduced alphabets** (selectable; more can be added as data):

| Name | k | Groups |
|---|---|---|
| Dayhoff-6 | 6 | `AGPST` `C` `DENQ` `HKR` `ILMV` `FWY` |
| Murphy-10 | 10 | `LVIM` `C` `A` `G` `ST` `P` `FYW` `EDNQ` `KR` `H` |
| Charge-3 | 3 | `DE` (−) · `KRH` (+) · rest (0) |
| Hydropathy-2 | 2 | `AVILMFWCY` (hydrophobic) · rest |
| Purine/Pyrimidine | 2 | `AG` · `CTU` (nucleotide) |
| Strong/Weak | 2 | `GC` · `AT/U` (nucleotide) |

Offer several groupings rather than declaring one true partition — His, Gly and Pro sit on every boundary.

**Physicochemical property conservation (AMAS / Livingstone–Barton, as used by Jalview).** For each of ten overlapping property sets, a column scores 1 if *all* its non-gap residues are inside the set or *all* are outside it (i.e. the property is invariant across the column), else 0. The column score is the count of invariant properties, 0…10, normalized to [0,1] for the track.

| Property | Members |
|---|---|
| hydrophobic | A C F G H I K L M T V W Y |
| polar | C D E H K N Q R S T W Y |
| small | A C D G N P S T V |
| tiny | A G S |
| aliphatic | I L V |
| aromatic | F H W Y |
| charged | D E H K R |
| positive | H K R |
| negative | D E |
| proline | P |

Verify this table against Jalview's `ResidueProperties` at implementation time before claiming parity — membership of H, C and W differs between published renderings of the AMAS sets, and users *will* diff our track against Jalview's.

**ClustalX `*` `:` `.` consensus symbol row.** Hard-code these group lists; they are the canonical Clustal definitions and users read them as a contract.

```
'*'  all non-gap residues in the column are IDENTICAL
':'  not identical, but all residues fall within ONE strong group
'.'  not identical, no strong group, but all residues fall within ONE weak group
' '  none of the above (or the column fails the occupancy gate)
```

| Class | Groups |
|---|---|
| **Strong** (`:`) — Gonnet PAM250 score > 0.5 | `STA` `NEQK` `NHQK` `NDEQ` `QHRK` `MILV` `MILF` `HY` `FYW` |
| **Weak** (`.`) — score ≤ 0.5 | `CSA` `ATV` `SAG` `STNK` `STPA` `SGND` `SNDEQK` `NDEQHK` `NEQHRK` `FVLIM` `HFY` |

Rule: a column earns `:` if there exists **at least one** strong group containing every non-gap residue present. Any gap in the column ⇒ blank by Clustal convention; we keep that default and expose an `ignoreGaps` toggle. The symbol row is exported verbatim in Clustal `.aln` output and rendered as a figure track. For DNA and RNA only `*` is used (amended December 2026: the groups are of amino acids, and ClustalW 2.1 itself leaves an A/T or A/G column blank).

### 9.8 Consensus sequence

Per column, off `raw`/`counts` — never a second row scan. Two rule families, selected by the alphabet descriptor's `consensusRule`.

**Protein / general (majority + dual threshold):**

```
1. occupancy gate:  occupancy(c) < O_min (default 0.50)  ->  emit '-'
2. a* = argmax_a p_a   over non-gap symbols     (p from convention §9.2)
3. p_{a*} ≥ T_hi (default 0.60)   ->  emit UPPERCASE a*
   p_{a*} ≥ T_lo (default 0.30)   ->  emit lowercase a*      ("weak consensus")
   otherwise                      ->  emit 'X' (protein) / 'N' (nucleotide)
4. report percentConsensus(c) = 100 · p_{a*}  for the histogram / tooltip
```

**Nucleotide IUPAC degenerate mode:**

```
S = { base b : p_b ≥ d }          default d = 0.25
|S| = 0 -> 'N' ; |S| = 4 -> 'N' ; else emit the IUPAC code for S
```

| Set | Code | Set | Code | Set | Code |
|---|---|---|---|---|---|
| A G | `R` | C T | `Y` | G C | `S` |
| A T | `W` | G T | `K` | A C | `M` |
| C G T | `B` | A G T | `D` | A C T | `H` |
| A C G | `V` | any | `N` | — | — |

**Tie behaviour is a correctness requirement, not a detail.** When two symbols tie for the maximum, break the tie **by the alphabet descriptor's canonical symbol order** — deterministically, every time. Never by `Object.keys` / `Map` iteration order and never by first-seen order, or the consensus row changes when a user reorders rows and the exported figure stops being reproducible. Uppercase the winner only when it also passes `T_hi`, so "uppercase" always means the same thing.

**Gap-majority columns:** if gap mass exceeds every residue's mass, the occupancy gate at step 1 already emits `-`. Do not additionally emit a residue "because it won among residues" — that is how phantom consensus sequences get published.

Cost **O(L·K)**. The consensus row, the `%`-consensus histogram, the logo PPM, and the ClustalX symbol row are all produced in the same pass.

### 9.9 Percent identity and distance matrices

**PID has at least four incompatible denominators and every tool picks a different one.** We pick **one default**, compute the others on request, and **print the active definition next to every number we show.**

| id | Denominator | Notes |
|---|---|---|
| **`pid-ungapped-pairs`** ✅ default | columns where **both** rows have a residue | the "aligned pairs" definition; insensitive to ragged ends |
| `pid-shorter` | ungapped length of the **shorter** sequence | Clustal Omega's `--percent-id` flavour; inflates for fragments |
| `pid-columns` | total alignment columns `L` | punishes any gap; lowest numbers |
| `pid-mean-length` | mean of the two ungapped lengths | compromise; rarely matches anything else |

The heatmap header, the tree panel, the summary report, and every export carry the literal string, e.g. `PID = identities / columns ungapped in both (pid-ungapped-pairs)`. Without it, a user comparing our 78.3% to EMBOSS's 71.9% concludes the tool is broken.

**Edge case:** denominator = 0 (two rows with no overlapping ungapped column). PID is **undefined → NaN**, rendered in a distinct "no overlap" colour, and the corresponding distance is flagged saturated. Do not silently return 0% identity — 0% is a claim, NaN is the truth.

**Distance corrections.** `p = 1 − PID` (as a fraction).

```
p-distance (raw)         d = p                                     always defined
Jukes–Cantor (nt)        d = -(3/4)·ln(1 - (4/3)·p)                requires p < 0.75
Poisson (protein)        d = -ln(1 - p)                            requires p < 1
Kimura protein (ClustalW) d = -ln(1 - p - 0.2·p²)                  guard at p ≥ 0.75
```

**Kimura guard, precisely.** The expression `1 − p − 0.2p²` stays positive until `p ≈ 0.8541` (the positive root of `0.2p² + p − 1 = 0`), so a naive implementation happily returns numbers between 0.75 and 0.854 — but the correction's empirical calibration is **invalid at p ≥ 0.75**. Therefore: **guard at p = 0.75, not at the mathematical singularity.** Above it, mark the pair `saturated`, clamp `d` to a documented ceiling `d_max = 10.0` substitutions/site (the PAM-1000 ceiling of ClustalW's lookup table), and raise a badge on the matrix and on any tree built from it. A tree silently built from clamped distances is a wrong tree that looks fine.

Jukes–Cantor gets the identical treatment at `p ≥ 0.75` (log argument ≤ 0). K2P for nucleotides (needs per-pair transition/transversion counts accumulated in the same inner loop) is **deferred** — documented in the roadmap, not built.

**Complexity: O(N²·L)**, ~`N²L/2` byte comparisons over the code arrays. This is the metric that freezes UIs. It runs in the worker, streams progress, and is capped/subsampled per §9.15. Store as a packed lower-triangle `Float64Array` of length `N(N−1)/2`, not an `N×N` array of arrays.

### 9.10 Trees: neighbor-joining (canonical) and UPGMA (fast path)

**Port the ~100-line algorithm in-house.** Do **not** depend on the biosustain `neighbor-joining` npm package: last release 2016, Node-oriented, and **no LICENSE file in the repo** — an unresolved legal risk for a shipped static site. The algorithm is the asset; the package is not.

**Neighbor-joining (Saitou & Nei 1987).** Over `r` active nodes with distance matrix `d`:

```
Row sums:      R_i = Σ_{k active} d(i,k)

Q matrix:      Q(i,j) = (r - 2)·d(i,j) - R_i - R_j          for i < j

Join:          pick (i,j) minimizing Q; create internal node u

Branch lengths:
               d(i,u) = 0.5·d(i,j) + ( R_i - R_j ) / ( 2·(r - 2) )
               d(j,u) = d(i,j) - d(i,u)

Update:        d(u,k) = 0.5·( d(i,k) + d(j,k) - d(i,j) )    for every other active k

Deactivate i and j, activate u, r -= 1, repeat while r > 3
```

**Termination — resolve the final trio directly** into one internal node `v`, which yields the canonical unrooted trifurcating Newick:

```
d(a,v) = ( d(a,b) + d(a,c) - d(b,c) ) / 2
d(b,v) = ( d(a,b) + d(b,c) - d(a,c) ) / 2
d(c,v) = ( d(a,c) + d(b,c) - d(a,b) ) / 2
emit:  ( a:d(a,v), b:d(b,v), c:d(c,v) );
```

**Negative branch lengths are normal and must be handled, not ignored.** Use the Kuhner–Felsenstein transfer so total path length is preserved:

```
if d(i,u) < 0:  d(j,u) += d(i,u);  d(i,u) = 0
if d(j,u) < 0:  d(i,u) += d(j,u);  d(j,u) = 0
```

Then clamp any residual negative to 0 **for display only**, and count how many clamps occurred — a tree with many clamped branches is a warning sign about the distance model (usually saturation, §9.9) and the count belongs in the tree panel.

**Newick emission gotchas.** Sanitize taxon labels: replace or single-quote any of `( ) , : ; ' [ ] whitespace` (Newick quoting doubles internal `'`). Format branch lengths with `toFixed(6)` and **never** let scientific notation (`1e-7`) reach the string — several Newick parsers, including ones users will paste into, reject it. Emit unrooted/trifurcating as canonical; midpoint rooting is a **display-only** transform, never baked into the exported Newick without a label.

**Complexity: O(N³) time, O(N²) memory.** N = 500 → ~1.25×10⁸ ops, ~1 s in a worker; N = 2000 → ~8×10⁹ ops, unacceptable. Hence:

**UPGMA fast path** (also the progressive-alignment guide tree). Ultrametric, assumes a molecular clock, cheaper:

```
merge the closest pair (i,j); cluster sizes n_i, n_j
d(u,k) = ( n_i·d(i,k) + n_j·d(j,k) ) / ( n_i + n_j )      weighted average
height(u) = d(i,j) / 2
branch(child) = height(u) - height(child)                  clamp to ≥ 0
```

With a cached per-row minimum this is ~O(N² log N) in practice. UPGMA is the automatic choice above `N = 500` and must be **labeled in the UI as UPGMA, not NJ** — they are different trees.

Both are **distance-based guide/quick trees, not maximum-likelihood phylogenies**, and the panel says so permanently. Newick goes to phylotree.js for rendering; tip-order syncs back to alignment row order through the same model.

### 9.11 Sequence logos — information content

```
Information content of column c, in bits:

    R(c) = log2(s) - ( H(c) + e_n )

Small-sample correction:

    e_n = (s - 1) / ( 2 · ln2 · N )        N = N_eff when weighting is on (§9.4)

Letter height:   h_a = f_a · R(c)          f_a = p_a (frequency, gap-renormalized)
Clamp:           R(c) := max(0, min(R(c), log2 s))
Stacking:        sort ascending, tallest glyph on TOP (WebLogo convention)
```

**Omitting `e_n` inflates information content for shallow alignments, and the inflation is not small:**

| s | N | `e_n` (bits) | `log2 s` | inflation if omitted |
|---|---|---|---|---|
| 20 (protein) | 5 | **2.741** | 4.322 | **63%** of the full scale |
| 20 (protein) | 10 | **1.371** | 4.322 | 32% |
| 20 (protein) | 50 | 0.274 | 4.322 | 6% |
| 4 (DNA) | 10 | 0.216 | 2.000 | 11% |
| 4 (DNA) | 100 | 0.022 | 2.000 | 1% |

A 5-sequence protein logo without `e_n` shows towering "conserved" stacks that are pure sampling noise. Ship the correction; show `N_eff` next to the logo.

A **probability mode** toggle replaces `R(c)` with 1.0 so heights are plain frequencies (correct for shallow data, and honest about it). Label the y-axis `bits` or `probability` accordingly — the axis label is load-bearing.

We compute the PPM from the composition matrix and hand it to LogoJS (MIT, pin/vendor it — last release 2020, React-16-era peer deps; prefer the plain-JS bundle). If the dependency becomes a problem, an ~80-line SVG glyph stacker replaces it; the math above is the whole of the correctness.

### 9.12 Alignment trimming — trimAl-like and Gblocks-like

**Non-destructive, always.** Trimming produces a `keptMask: Uint8Array(L)` attached to the alignment view, never a mutated alignment. The renderer hatches/greys removed columns in place; export offers *trimmed* or *full + mask*; undo restores instantly. Preview recomputes off the cached composition matrix with a 120 ms debounce — no row rescan, so sliders feel live even at L = 20 000.

**These are re-implementations and will NOT reproduce trimAl/Gblocks bit-for-bit.** Label them `trimAl-like` and `Gblocks-like` in the UI and in exported method text. Do not bundle the GPL binaries.

**trimAl-like — gap threshold + similarity threshold:**

| Param | Meaning | Default |
|---|---|---|
| `gt` | keep column iff `occupancy(c) ≥ gt` | **0.80** |
| `st` | keep column iff `SP_norm(c) ≥ st` (§9.6 normalized sum-of-pairs; *our* similarity definition, stated in the UI) | **0.001** |
| `cons` | minimum % of original columns to retain; if the thresholds would drop below this, relax them by keeping the highest-scoring columns until `cons` is met | **60** |

**`gappyout` auto mode — deterministic knee detection.** Sort the gap fractions ascending, normalize both axes to [0,1], and take the point of maximum vertical distance to the chord (Kneedle); for a monotone increasing curve on a unit square the chord is the diagonal, so:

```
g_sorted[1..L] ascending
x_i = (i - 1) / (L - 1)
y_i = ( g_sorted[i] - g_min ) / ( g_max - g_min )     (if g_max == g_min: no cut, keep all)
i*  = argmax_i ( x_i - y_i )                          max distance below the diagonal
cutoff = g_sorted[i*]                                 keep columns with gapFraction ≤ cutoff
```

Five lines, fully deterministic, no random restarts. Gotcha: the knee is meaningless when the gap-fraction distribution is flat or bimodal-with-no-elbow — if `max(x_i − y_i) < 0.05`, refuse to auto-cut, say so, and fall back to the manual `gt` slider rather than making a confident wrong cut.

**Gblocks-like — block filter** (canonical parameter names and defaults):

| Param | Meaning | Default |
|---|---|---|
| `b1` | min # sequences for a **conserved** position | `floor(N/2) + 1` |
| `b2` | min # sequences for a **flank** position | `ceil(0.85·N)` |
| `b3` | max # contiguous **nonconserved** positions | **8** |
| `b4` | min length of a retained block | **10** |
| `b5` | allowed gap positions: `none` / `half` / `all` | **`half`** |

Algorithm: classify every column as nonconserved / conserved / highly-conserved from the modal-residue count against `b1`/`b2`; reject runs of nonconserved longer than `b3`; grow blocks outward from highly-conserved cores while flanks satisfy `b2`; drop blocks shorter than `b4`; apply the `b5` gap rule.

Cost: **O(L·K)** plus one `O(L log L)` sort for `gappyout`. Always show a before/after column count and the *fraction of conserved columns lost* — over-trimming silently destroys the signal the user came for.

### 9.13 Motif and conserved-block detection

**State this plainly in the UI and the docs: this is conserved-block detection, not statistical motif discovery.** We do not implement MEME, Gibbs sampling, or any generative motif model; we report no E-values, p-values, or "significance". A block is a run of columns that passed a threshold you chose. Reinventing MEME in a browser is a research project, not a feature.

**Threshold-and-merge:**

```
Inputs: conservation score array S (default: windowed JSD, §9.5), occupancy array

τ        score threshold          default = 0.70 (normalized) OR the 80th percentile of S
minLen   minimum block length     default = 4 columns
bridge   low-scoring columns tolerated inside a block   default = 1
minOcc   per-column occupancy floor                      default = 0.80

1. mark[c] = (S[c] ≥ τ) && (occupancy[c] ≥ minOcc) && !isNaN(S[c])
2. run-length encode mark; merge adjacent runs separated by ≤ bridge unmarked columns
3. discard merged runs shorter than minLen
4. emit each block as { startCol, endCol, meanScore, consensus, regex }
```

**PROSITE-style regex derivation from a block.** Per column inside the block, over weighted non-gap frequencies:

```
f_a ≥ 0.95 for a single residue        ->  literal          e.g.  G
set { a : f_a ≥ 0.10 }, size 2…4       ->  character class  e.g.  [ILV]
otherwise                              ->  wildcard         x
Collapse runs of k wildcards           ->  x(k)

Emitted:   [ILV]-x(2)-G-x-[DE]
```

The derived pattern is a *description of this alignment*, and the UI labels it as such — it is not a validated family signature.

**User regex / IUPAC scanning.** Three hard rules:

1. **Scan the UNGAPPED row sequence, then project hits back to columns through the coordinate map (§6).** Scanning the gapped row means a single inserted gap breaks every motif — this is the classic homegrown-viewer bug and the coordinate map exists precisely to prevent it.
2. **Expand IUPAC before compiling** for nucleotides: `R → [AG]`, `Y → [CTU]`, `N → [ACGTU]`, etc.; expand PROSITE syntax (`x`, `x(2,4)`, `[..]`, `{..}`, `-`) into JS regex.
3. **Treat user regex as untrusted input.** Compile inside `try/catch`, reject patterns longer than 512 chars or with more than 8 nested quantifiers, and run the scan under a time budget (default 250 ms per alignment) — catastrophic backtracking will otherwise hang the worker with no way out. Report "pattern too complex" rather than freezing.

Cost: O(total residues) per pattern, on ungapped sequence.

### 9.14 Summary report — exact fields

One panel, one JSON object, one CSV export. Every number carries its definition; the report is the artifact users paste into a methods section.

| Field | Definition / formula |
|---|---|
| `nSequences` | N |
| `alignmentLength` | L (columns) |
| `nEff` | Kish effective depth `1 / Σ w_k²` (§9.4) |
| `alphabet` | descriptor id + how it was determined (`auto-detected` / `user-set`) |
| `percentGaps` | `100 · (Σ_c gapCount(c)) / (N·L)` — overall gap fraction of the grid |
| `occupancyMean` / `occupancyMin` | mean and min of `occupancy[c]` |
| `ungappedColumns` | count of columns with `occupancy(c) == 1.0` |
| `conservedColumns` | columns with `occupancy(c) ≥ 0.80` **and** all non-gap residues identical (integer test on `raw`) |
| `stronglyConservedColumns` | columns with normalized JSD ≥ 0.80 (definition printed inline) |
| `meanPairwiseIdentity` | mean ± SD over all `N(N−1)/2` pairs, **with the PID definition string** |
| `minPairwiseIdentity` / `maxPairwiseIdentity` | plus the taxon pair achieving each |
| `saturatedPairs` | count of pairs with `p ≥ 0.75` (distance clamped, §9.9) |
| `composition` | full residue-frequency vector over the whole alignment, non-gap normalized (+ GC% for nucleotides) |
| `perSequence[]` | `{ id, ungappedLength, gapPercent, identityToConsensus, weight }` |
| `params` | gap convention, occupancy multiplier on/off, gapCutoff, weighting on/off, pseudocount α, JSD λ/w/b/background, substitution matrix, PID definition, trimming state |
| `provenance` | alignment engine + version (or "user-supplied, pre-aligned"), source files, `alignmentVersion`, ISO timestamp, tool version |

`params` and `provenance` are not optional garnish — they are what makes a reported number reproducible, and they are the reason a reviewer can trust the figure.

### 9.15 Performance contract

**Everything in this section runs in `workers/analysis.worker.ts`.** The main thread never computes a metric; it posts `{alignmentVersion, metric, params}` and receives typed arrays back as **transferables** (zero-copy). No metric may block the UI thread, including the "cheap" ones — cheap at L = 500 is not cheap at L = 50 000.

**Cache.** Keyed by a canonical string:

```
key = `${alignmentVersion}|${metricId}|${canonicalJSON(params)}`
```

`alignmentVersion` is a monotonically increasing integer bumped by **every** edit (gap insert/delete, row reorder, row hide, alphabet change). `canonicalJSON` sorts keys so `{λ:0.5,w:3}` and `{w:3,λ:0.5}` hit the same entry. `params` **must** include: gap convention, occupancy multiplier flag, `gapCutoff`, weighting on/off, pseudocount α, substitution matrix name, background id, PID definition, reduced-alphabet id. A cache that ignores the weighting flag will happily serve an unweighted JSD track labeled "Henikoff-weighted" — the worst class of bug this tool can have.

LRU eviction at 32 entries or ~64 MB of retained typed arrays, whichever comes first. The composition matrix itself is cached separately and keyed on `alignmentVersion` alone; it is rebuilt at most once per edit.

**Complexity and caps:**

| Metric | Complexity | Cap / behaviour |
|---|---|---|
| Composition matrix | O(L·N) | no cap; warn above 5×10⁷ cells |
| Entropy, conservation, consensus, ClustalX symbols, occupancy, logo PPM | O(L·K) | no cap |
| Henikoff weights | 2 × O(L·N) | no cap |
| JSD (+ window) | O(L·K) | no cap |
| Sum-of-pairs / similarity | O(L·K²) = O(400·L) | no cap |
| Property / reduced-alphabet | O(L·K) | no cap |
| Trimming (incl. `gappyout`) | O(L·K) + O(L log L) | no cap |
| Block detection + regex scan | O(L) / O(residues) | 250 ms regex budget |
| **Pairwise identity / distance** | **O(N²·L)** | full ≤ **N = 500**; chunked + progress + cancel for 500 < N ≤ 2000; **> 2000 requires explicit opt-in or deterministic subsampling to 500** |
| **Neighbor-joining** | **O(N³), O(N²) memory** | full ≤ **N = 500**; above → automatic **UPGMA** fast path (labeled as such) or subsample |
| UPGMA | ~O(N² log N) | ≤ N = 5000 |

**Progress and cancellation.** Any metric that can exceed ~200 ms posts a progress message at most every 50 ms and polls a cancellation flag between chunks. A user who changes the PID definition mid-computation must not wait for the old one to finish.

**Determinism is a hard requirement.** No `Math.random()` anywhere in `analysis/`. Subsampling uses a seeded PRNG (mulberry32) whose seed is derived from `alignmentVersion`, so the same alignment always yields the same subsample, the same tree, and the same exported figure. Subsampled results are labeled `subsampled 500 / 3412 sequences (seeded, reproducible)` on screen and in the report — a silently subsampled distance matrix is indistinguishable from a wrong one.

---

## 10. Physicochemical Properties & Overlays

Every overlay in this section is a **pure function from a symbol (or a window of symbols) to a number**, computed in **ungapped sequence space**, then projected onto alignment columns through the coordinate map (§6). No overlay may read the gapped string directly. This is not a style preference: a sliding window computed over gapped text silently dilutes its own signal, and a restriction site "found" across a gap does not exist in the real molecule.

All overlays share one pipeline and one contract:

```
symbol/window ──► Float32 value ──► Uint8 colour index ──► 256-entry RGBA LUT ──► pixel
   (this §)         (this §)            (§11)                    (§11)
```

**Universal rules for §10:**

1. Compute ungapped, project through the map. Never window over gaps.
2. Every scale ships `{ id, label, citation, domain:[min,max], orientation, units, table }`. The **active scale name and its parameters are always visible** — in the legend and in the tooltip. Two hydrophobicity scales disagree in sign; an unlabelled heatmap is scientifically meaningless.
3. Unknown symbols (`X`, `B`, `Z`, `J`, `*`) return `NaN`, not 0. `NaN` maps to LUT index 0 (transparent). Zero is a real value on signed scales and must never be faked.
4. Gaps are excluded from every aggregate. The gap convention for column aggregates (denominator = non-gap rows) is stated in the legend.
5. Anything O(L) or worse over the whole alignment (pI bisection, ORF scan, restriction search, GC/CpG windows) runs in the analysis Worker and is cached by `(alignmentVersion, scaleId, paramsHash)`.

---

### 10.1 Charge & pKa (protein)

#### Formulas

Each ionizable group carries a fractional charge given by Henderson–Hasselbalch:

```
ACIDIC group  (C-terminus, Asp D, Glu E, Cys C, Tyr Y):
    q = -1 / (1 + 10^(pKa - pH))

BASIC group   (N-terminus, His H, Lys K, Arg R):
    q = +1 / (1 + 10^(pH - pKa))

Net charge of a sequence:
    Z(pH) = Σ q_basic(pH) + Σ q_acidic(pH)     (termini included)
```

`Z(pH)` is **strictly monotonically decreasing** in pH. This property is load-bearing — it is what makes the pI bisection in §10.2 safe.

#### pKa tables (three selectable sets)

| Group | Type | **EMBOSS** (default) | **Bjellqvist / Expasy** | **Lehninger** |
|---|---|---|---|---|
| N-terminus | basic | **8.6** | 7.5 † | 8.6 ‡ |
| C-terminus | acidic | **3.6** | 3.55 † | 3.6 ‡ |
| D — Asp | acidic | **3.9** | 4.05 | 3.65 |
| E — Glu | acidic | **4.1** | 4.45 | 4.25 |
| H — His | basic | **6.5** | 5.98 | 6.0 |
| C — Cys | acidic | **8.5** | 9.0 | 8.3 |
| Y — Tyr | acidic | **10.1** | 10.0 | 10.07 |
| K — Lys | basic | **10.8** | 10.0 | 10.53 |
| R — Arg | basic | **12.5** | 12.0 | 12.48 |

† Bjellqvist's terminal values **depend on the terminal residue**. N-terminal: A 7.59, M 7.0, S 6.93, P 8.36, T 6.82, V 7.44, E 7.7, any other 7.5. C-terminal carboxyl: D 4.55, E 4.75, any other 3.55. This is the table in Biopython's `Bio.SeqUtils.IsoelectricPoint`, and pI must agree with it to 0.01 (above 4.05, where its search starts). (Amended December 2026: this said the EMBOSS termini should be used with the Bjellqvist side chains, and the code used 9.6, which put human myoglobin at 7.71 instead of 7.14.)

‡ Lehninger: we apply the EMBOSS terminal values. **Open, December 2026:** the code does not; it uses 9.69 and 2.34 for this set. Neither has been checked against the textbook.

All other residues (A F G I L M N P Q S T V W) have `q = 0` at every pH. Store the table as a 26-entry `Float32Array` indexed by `charCodeAt(0) - 65`, with `NaN` for non-residue codes.

#### Reference charges at pH 7.4 (EMBOSS set) — use these as unit-test fixtures

| Group | pKa | q(7.4) |
|---|---|---|
| N-terminus | 8.6 | **+0.9406** |
| R — Arg | 12.5 | +0.99999 |
| K — Lys | 10.8 | +0.9996 |
| H — His | 6.5 | **+0.1118** |
| Y — Tyr | 10.1 | −0.0020 |
| C — Cys | 8.5 | **−0.0736** |
| E — Glu | 4.1 | −0.9995 |
| D — Asp | 3.9 | −0.9997 |
| C-terminus | 3.6 | −0.9998 |

**Histidine is the whole point of the pH slider.** At pH 7.4 His is only ~11% protonated on the EMBOSS set (`1/(1+10^0.9) = 0.1118`), 3.7% on Bjellqvist (pKa 5.98), 3.8% on Lehninger (pKa 6.0). Rendering His as a saturated "positive" blue — as every fixed charge-class scheme does — is a lie by roughly a factor of nine. Cysteine is similarly scale-sensitive: −0.074 (EMBOSS 8.5), −0.112 (Lehninger 8.3), −0.025 (Bjellqvist 9.0). Show the number in the tooltip so the user sees which scale they are trusting.

#### Termini: apply only at true sequence ends

The N-terminal and C-terminal groups belong to **ungapped index 0 and L−1 of each row's own sequence**, never to "the first non-gap column" of some global window and never to a residue that merely happens to sit next to a gap. Leading/trailing gaps are alignment padding, not chemistry.

Each row carries a `fragment: boolean` flag (default `false`, settable per row and inferred from `>...` headers containing `fragment`/`partial`). When `fragment` is true, **both termini are suppressed** for that row and the row's pI is labelled "fragment — termini excluded". A 40-residue fragment of a 900-residue protein with two spurious termini has a pI error of a full unit.

#### UX: the live pH slider

- Range **0–14**, step **0.1**, default **7.4**. Snap detents at 4.0, 5.0, 6.0, 7.0, **7.4**, 8.0, 9.0. Numeric entry box alongside.
- Secondary control: pKa set selector (EMBOSS / Bjellqvist / Lehninger), persisted in the project file.
- **Recomputation cost on pH change is 26 floats, not N×L.** Charge is a pure function of residue symbol and pH, so a pH change rebuilds one 26-entry value table and one 26-entry symbol→LUT-index table. The per-cell colour index is derived from the residue code on the fly; there is no per-cell work at all. This is why the slider runs at 60 fps on a 5000 × 3000 alignment. Do not materialise an N×L Float32 array for charge — that is the naive implementation and it is 15 million pointless writes per slider tick.
- Column aggregate: **mean charge over non-gap residues** (default) or sum. Both are offered; the legend names which is active. Sum is meaningless across rows of differing occupancy — default to mean.

#### Two rendering modes

| Mode | What it shows | Colours | When to use |
|---|---|---|---|
| **Discrete charge class** | Formal charge at pH 7 | D,E red · K,R blue · H pale blue · all else neutral grey | Fast reading, publication figures, matches reader expectation |
| **Continuous signed heatmap** | The H-H fraction itself | Zero-anchored diverging RdBu over domain **[−1, +1]**, index 128 = exactly 0 | Scrubbing pH; watching His, Cys, Tyr and the termini titrate |

The continuous mode is the differentiator: drag the slider from pH 4 to pH 10 and the user watches Asp/Glu saturate, His fade out through pH 6–7, Cys and Tyr come in above 8. Discrete mode cannot show that and must never be the only mode.

**Validate against** EMBOSS `iep` and Expasy ProtParam with the matching pKa set selected. Agreement to ±0.05 pH units on the EMBOSS set is the acceptance bar.

---

### 10.2 Isoelectric point (pI)

**pI is the pH at which `Z(pH) = 0`.** Because `Z` is strictly decreasing, bisection is unconditionally stable. Use it. Do not use Newton–Raphson — the derivative is available but bisection cannot diverge and the cost is irrelevant.

```
function pI(groups):
    lo = 0.0; hi = 14.0
    if Z(lo) < 0: return { value: 0.0,  flag: 'below-range' }   // no basic groups at all
    if Z(hi) > 0: return { value: 14.0, flag: 'above-range' }   // no acidic groups at all
    while (hi - lo) > 1e-4:                                     // 18 iterations
        mid = (lo + hi) / 2
        if Z(mid) > 0: lo = mid else hi = mid
    return { value: round2((lo+hi)/2), flag: null }
```

- Tolerance **0.01 pH** requires `ceil(log2(14/0.01)) = 11` iterations. We run to `1e-4` (18 iterations) because it costs nothing and removes the last-digit wobble when reporting two decimals.
- **The bracket guards are not optional.** A fragment row with termini suppressed and only acidic side chains has `Z(pH) < 0` everywhere; naive bisection returns 0.0 silently. Return the flag and render the value greyed with a tooltip explaining why.

**Exact test vector (derive it, don't trust a table):** a sequence with no ionizable side chains — `AAAAA`, `GGGGG` — has its pI determined by the two termini alone, and by the symmetry of the H-H curves the answer is exactly the midpoint:

```
pI(no ionizable side chains, EMBOSS) = (pKa_Nterm + pKa_Cterm)/2 = (8.6 + 3.6)/2 = 6.10
```

Any implementation that does not return **6.10** for `AAAAA` has a sign error or a termini-handling bug. This is the first pI unit test.

#### Per-sequence and per-column

| Scope | Groups included | Where it renders |
|---|---|---|
| **Per sequence** | all side chains + both termini (unless `fragment`) | row label gutter and side panel, 2 decimals |
| **Per column** | side chains of non-gap residues only, **no termini** | track above/below the alignment, sequential colormap over the observed range |

A column is not a chain end, so **per-column pI excludes termini entirely** and the legend says so: `"column pI (side chains only, no termini)"`. Residues are weighted by count, or by Henikoff sequence weight when weighting is enabled in §9 — the choice is shown in the legend. All-gap and all-neutral columns emit `NaN`, not 7.0.

#### Titration sparkline

On hover over a row label, render a 120 × 32 px sparkline of `Z` sampled at **pH 0 to 14 in 0.25 steps (57 points)**, with a horizontal zero rule, the zero crossing marked, and the current slider pH marked as a vertical line. This is the cheapest possible way to make pI legible as a physical quantity rather than a number.

**Validate against** EMBOSS `iep` (EMBOSS set, ±0.05) and Biopython (Bjellqvist set, ±0.01).

Per-column pI for a large alignment goes to the Worker. Per-sequence pI is cheap enough to compute for every row on load.

---

### 10.3 Hydrophobicity

#### The three scales — full 20-value tables

| AA | **Kyte–Doolittle** (high = hydrophobic) | **Eisenberg** consensus (high = hydrophobic) | **Hopp–Woods** (high = **HYDROPHILIC**) |
|---|---:|---:|---:|
| A | 1.8 | 0.62 | −0.5 |
| C | 2.5 | 0.29 | −1.0 |
| D | −3.5 | −0.90 | 3.0 |
| E | −3.5 | −0.74 | 3.0 |
| F | 2.8 | 1.19 | −2.5 |
| G | −0.4 | 0.48 | 0.0 |
| H | −3.2 | −0.40 | −0.5 |
| I | **4.5** | **1.38** | −1.8 |
| K | −3.9 | −1.50 | **3.0** |
| L | 3.8 | 1.06 | −1.8 |
| M | 1.9 | 0.64 | −1.3 |
| N | −3.5 | −0.78 | 0.2 |
| P | −1.6 | 0.12 | 0.0 |
| Q | −3.5 | −0.85 | 0.2 |
| R | **−4.5** | **−2.53** | **3.0** |
| S | −0.8 | −0.18 | 0.3 |
| T | −0.7 | −0.05 | −0.4 |
| V | 4.2 | 1.08 | −1.5 |
| W | −0.9 | 0.81 | **−3.4** |
| Y | −1.3 | 0.26 | −2.3 |
| **range** | [−4.5, +4.5] | [−2.53, +1.38] | [−3.4, +3.0] |
| **max abs** | 4.5 | 2.53 | 3.4 |
| **orientation** | `hydrophobic-positive` | `hydrophobic-positive` | `hydrophilic-positive` |

Sources: Kyte & Doolittle 1982; Eisenberg 1984 (normalized consensus); Hopp & Woods 1981. Published numeric constants, free to use as data.

#### Two mandatory corrections before colouring

**1. Normalize by max-absolute-value, never min-max.**

```
v_norm = v / maxAbs(scale)          // KD: /4.5   Eisenberg: /2.53   Hopp-Woods: /3.4
```

This maps every scale to `[−1, +1]` **while preserving the position of zero**. Min–max normalization (`(v−min)/(max−min)`) shifts zero off centre — for Eisenberg it puts zero at 0.647 instead of 0.5 — which means the neutral colour of a zero-anchored diverging map lands on a hydrophobic value. That is the single most common way a property overlay silently lies. Never min-max a signed scale.

**2. Flip Hopp–Woods for display.**

Hopp–Woods is inverted relative to the other two: R/D/E/K sit at +3.0 (most hydrophilic), W at −3.4 (most hydrophobic). Store `orientation` in the scale descriptor and have the renderer multiply by −1 before LUT lookup, so that **across all three scales, positive/warm always means hydrophobic**. The legend then reads `Hopp–Woods (displayed sign-flipped; raw values shown in tooltip)`, and the tooltip shows the raw published number. Sharing a colormap between KD and raw Hopp–Woods without the flip inverts the biology.

#### Sliding windows

| Scale | Default window | Purpose |
|---|---|---|
| Kyte–Doolittle | **9** | General hydropathy profile |
| Kyte–Doolittle | **19** | Transmembrane-segment detection, with the **>1.6 rule** |
| Eisenberg | **11** | Hydrophobic-moment window (one α-helical turn × ~3) — a convention we choose, not a published constant; user-settable |
| Hopp–Woods | **7** | Antigenicity / exposed-loop prediction |

- Default smoothing is a **boxcar** (unweighted mean over the window). Offer a **triangular** (linear taper) alternative; name the active one in the legend.
- Windows are **centred and odd**. Positions with fewer than `floor(w/2)` neighbours on either side emit **`NaN`** and render as a break in the line. Do **not** taper the window at the edges to produce a value — several tools do this and it manufactures a fake hydrophobic N-terminus on every sequence.
- The window slides in **ungapped** space. Gaps are not zeros. The resulting per-position values are then projected onto columns; a residue that is column-adjacent to a residue 40 gaps away is still sequence-adjacent, and the window must reflect that.

**TM rule:** a run of positions whose 19-residue Kyte–Doolittle mean is **≥ 1.6** is emitted as a computed annotation of type `TRANSMEM_PRED`, category `predicted`, source `computed`. It renders in a distinct hatched style and is **never merged into or styled identically to** imported UniProt `TRANSMEM` features. Prediction and curation must be visually separable at a glance.

#### Eisenberg hydrophobic moment

```
muH = sqrt( (Σ_i H_i · sin(δ·i))²  +  (Σ_i H_i · cos(δ·i))² )

    δ = 100° per residue = 1.745329252 rad   (α-helix periodicity)
    i  = 0-based residue index within the window
    H_i = Eisenberg consensus value for residue i
```

Report the **per-residue mean moment** `⟨muH⟩ = muH / N` so windows of different length are comparable. Offer `δ = 180°` as an option for β-strand periodicity, labelled as such.

Do **not** hard-code amphipathicity classification thresholds. Instead ship the **Eisenberg hydrophobic-moment plot**: a small scatter of `⟨H⟩` (mean hydrophobicity, x) against `⟨muH⟩` (y), one point per window, with the current cursor window highlighted. Let the user read the structure of the data rather than accepting a threshold we invented.

---

### 10.4 Volume, polarity, aromaticity, H-bonding

Four orthogonal overlays sharing one control and one pipeline. Two are numeric (sequential colormap), two are categorical (fixed palette).

| AA | **Volume** (Å³, Zamyatnin 1972) | **Grantham polarity** (1974) | **Polarity class** | **Aromatic** | **H-bond role (side chain)** |
|---|---:|---:|---|---|---|
| G | **60.1** | 9.0 | nonpolar | — | none |
| A | 88.6 | 8.1 | nonpolar | — | none |
| S | 89.0 | 9.2 | polar-uncharged | — | both |
| C | 108.5 | 5.5 | polar-uncharged | — | both (weak) |
| D | 111.1 | **13.0** | acidic | — | acceptor |
| P | 112.7 | 8.0 | nonpolar | — | none |
| N | 114.1 | 11.6 | polar-uncharged | — | both |
| T | 116.1 | 8.6 | polar-uncharged | — | both |
| E | 138.4 | 12.3 | acidic | — | acceptor |
| V | 140.0 | 5.9 | nonpolar | — | none |
| Q | 143.8 | 10.5 | polar-uncharged | — | both |
| H | 153.2 | 10.4 | basic | (optional) | both |
| M | 162.9 | 5.7 | nonpolar | — | none |
| I | 166.7 | 5.2 | nonpolar | — | none |
| L | 166.7 | **4.9** | nonpolar | — | none |
| K | 168.6 | 11.3 | basic | — | donor |
| R | 173.4 | 10.5 | basic | — | donor |
| F | 189.9 | 5.2 | nonpolar | **aromatic** | none |
| Y | 193.6 | 6.2 | polar-uncharged | **aromatic** | both |
| W | **227.8** | 5.4 | nonpolar | **aromatic** | donor |

Sorted by volume so the size gradient is readable directly from the table. Domains: volume **[60.1, 227.8]** (span 167.7 Å³), Grantham polarity **[4.9, 13.0]**.

**Class sets, as shipped literals:**

```js
POLARITY = {
  nonpolar:        'AVLIMFWPG',
  polarUncharged:  'STCYNQ',
  acidic:          'DE',
  basic:           'KRH',
};
AROMATIC        = 'FYW';           // His imidazole includable via a toggle, default OFF
HBOND = {
  donorOnly:      'RKW',
  acceptorOnly:   'DE',
  both:           'STYHNQC',       // C is a weak donor/acceptor — flagged in the tooltip
  none:           'AVLIMFGP',
};
```

Colormaps: volume and Grantham polarity use **sequential Viridis**; polarity class, aromaticity and H-bond role use **fixed categorical palettes** (§11). The class overlays double as fast alternative colour schemes and are the same machinery as Zappo/Taylor.

#### Property change vs consensus / reference

The mode that earns this section its place. Pick a reference per column — either the **column consensus** (default) or a **designated reference row** — and colour each cell by how far its residue departs from it.

```
Δ_signed(i)     = P(residue_i) − P(reference_i)              → diverging, zero-anchored
Δ_magnitude(i)  = |P(residue_i) − P(reference_i)| / range(P) → sequential, [0,1]
```

Gaps and `NaN` residues render transparent. The reference itself renders at exactly zero (neutral).

**Radical-substitution flag.** A cell is flagged `radical` (drawn with a coloured outline plus a tooltip explanation) when **any** of the following holds versus the reference:

| Test | Threshold | Rationale |
|---|---|---|
| Volume change | `|ΔV| ≥ 60 Å³` | roughly the G↔F step; the classic "cavity or clash" substitution |
| Polarity-class jump | `nonpolar ↔ acidic` or `nonpolar ↔ basic` | burying a charge, or exposing an oil patch |
| Formal-charge sign flip | `sign(q₇) changes` | salt-bridge destruction |
| Aromatic ring lost or gained | membership in `FYW` changes | π-stacking, aromatic cages |
| H-bond role goes to/from `none` | role transition involving `none` | loss of a hydrogen-bonding partner |

**These five thresholds are ours, not published constants.** They are heuristics tuned to be useful, they are exposed in settings, and the UI says so. Do not present a `radical` flag as if it were a literature-derived call.

---

### 10.5 Nucleotide properties

#### Base classes

| Class | Members | Basis |
|---|---|---|
| **Purine** | A, G | two fused rings |
| **Pyrimidine** | C, T, U | one ring |
| **Strong (S)** | G, C | **3** hydrogen bonds in the Watson–Crick pair |
| **Weak (W)** | A, T, U | **2** hydrogen bonds |

Purine/pyrimidine colouring makes transitions vs transversions readable at a glance: a column where the base changes but the class does not is a transition. Strong/weak drives a duplex-stability heat overlay.

Detect `U` vs `T` on load to auto-label the alphabet RNA vs DNA; the alphabet descriptor (§7) owns this, the overlays only read it.

#### IUPAC ambiguity — full table

| Symbol | Expands to | Bitmask | Degeneracy | Complement | Meaning | GC weight |
|---|---|---:|---:|---|---|---:|
| A | A | 0001 = 1 | 1 | T | Adenine | 0 |
| C | C | 0010 = 2 | 1 | G | Cytosine | 1 |
| G | G | 0100 = 4 | 1 | C | Guanine | 1 |
| T / U | T/U | 1000 = 8 | 1 | A | Thymine / Uracil | 0 |
| **R** | A, G | 0101 = 5 | 2 | Y | pu**R**ine | 0.5 |
| **Y** | C, T/U | 1010 = 10 | 2 | R | p**Y**rimidine | 0.5 |
| **S** | G, C | 0110 = 6 | 2 | S | **S**trong (3 H-bonds) | 1.0 |
| **W** | A, T/U | 1001 = 9 | 2 | W | **W**eak (2 H-bonds) | 0.0 |
| **K** | G, T/U | 1100 = 12 | 2 | M | **K**eto | 0.5 |
| **M** | A, C | 0011 = 3 | 2 | K | a**M**ino | 0.5 |
| **B** | C, G, T/U | 1110 = 14 | 3 | V | not **A** | 0.667 |
| **D** | A, G, T/U | 1101 = 13 | 3 | H | not **C** | 0.333 |
| **H** | A, C, T/U | 1011 = 11 | 3 | D | not **G** | 0.333 |
| **V** | A, C, G | 0111 = 7 | 3 | B | not **T/U** | 0.667 |
| **N** | A, C, G, T/U | 1111 = 15 | 4 | N | a**N**y | 0.5 |
| `-` `.` | — | 0000 = 0 | 0 | `-` | gap | excluded |

**Ship the bitmask, not the sets.** Encode `A=1, C=2, G=4, T/U=8` and every ambiguity code as the OR of its members. Then:

```js
subsetOf(target, pattern)   =>  (target & ~pattern) === 0    // "definitely matches"
intersects(target, pattern) =>  (target &  pattern) !== 0    // "may match"
complement(mask)            =>  swap bit0<->bit3, bit1<->bit2
// check: R = 0b0101 -> swap -> 0b1010 = Y. Correct.
```

This is the entire IUPAC engine: two integer ops for matching, one bit permutation for reverse-complement. It powers restriction search (§10.6), motif search, consensus, and GC weighting. Do not write a 16×16 lookup table by hand.

**Rendering ambiguous glyphs:**

- At cell width **≥ 6 px**: draw `n` equal vertical **stripes**, one per member base, in the member base colours. Unambiguous and honest.
- Below 6 px: **blend** the member colours — averaging **in linear-light RGB, then re-encoding to sRGB**. Averaging sRGB values directly reads perceptibly too dark; this is a real and frequently-shipped bug.
- **`N` renders as neutral grey**, never as a four-way blend (which is mud and indistinguishable from a 50% GC blend).
- Tooltip always expands: `R = A or G (purine, 2-fold degenerate)`.

#### Charge: frame it correctly

**Do not ship a per-base charge track.** At physiological pH the bases are essentially neutral — their ring nitrogens have pKa values far from 7 (adenine N1 ≈ 3.5, cytosine N3 ≈ 4.2, guanine N7 ≈ 2.4 and N1 ≈ 9.2, thymine N3 ≈ 9.7). A per-base charge heatmap on DNA is chemistry theatre.

What actually carries charge is the **phosphodiester backbone: approximately −1 per phosphate at pH 7**. Surface it as a **constant backbone-negative track** — a flat bar spanning the sequence with the label `backbone ≈ −1 per phosphate` and the arithmetic stated:

```
linear oligo with 5'-OH : net ≈ −(n − 1)   (n−1 internal phosphodiester linkages)
linear oligo with 5'-P  : net ≈ −n
```

Optional protonation highlighting is available **only** when the pH control leaves the 4–9 window, uses the ring pKa values above, and is labelled `ring-N protonation, not a net-charge track`.

#### GC content and GC skew

```
GC%      = 100 × Σ gcWeight(base) / Σ definedBases      (per sliding window, gaps excluded)
GC skew  = (G − C) / (G + C)                            (per sliding window)
```

- Use the **GC weight** column of the IUPAC table: `S`=1.0, `W`=0.0, `R/Y/K/M/N`=0.5, `B/V`=0.667, `D/H`=0.333. Fractional counting is correct and cheap; rounding ambiguity codes to 0 or 1 biases degenerate consensus sequences.
- **Defaults:** GC% window **100 nt**, step **1**; auto-reduced to the nearest odd value ≤ `L/4` for short sequences. GC skew window **500 nt**, step **100**.
- **`G + C = 0` in a skew window emits `NaN`, never 0.** Zero means "perfectly balanced", which is a different claim from "no data". This is a silent-lie bug in several published scripts.
- **Cumulative GC skew** `CumSkew(k) = Σ_{i ≤ k} skew_i` is offered as an optional track. Under the usual convention (G-rich leading strand) the cumulative minimum marks the replication origin and the maximum marks the terminus. **The legend must name the convention** — the sign convention flips between papers.
- Also expose **AT/GC ratio** and a **per-column %GC across the alignment** (fraction of non-gap rows that are G, C or S at that column) — a family-level composition track.
- Colormaps: GC% → **sequential Viridis** over `[0,100]`. GC skew → **zero-anchored diverging RdBu** over `[−1, +1]`.

#### CpG islands (Gardiner-Garden & Frommer 1987)

A window is called a CpG island when **all three** hold:

| Criterion | Threshold |
|---|---|
| window length | **≥ 200 bp** |
| GC content | **≥ 50%** |
| observed/expected CpG | **≥ 0.6** |

```
obs/exp = (nCpG × windowLength) / (nC × nG)
```

Implementation notes, all of them mandatory:

- Default window **200 bp**, step **1**; merge adjacent passing windows into a single island feature before rendering.
- `nC × nG == 0` → obs/exp is **undefined**; the window **fails** the test. Do not divide by zero and do not substitute 0.
- **`nCpG` counts the dinucleotide C-followed-by-G on the same strand**, not a C·G base pair. This is the single most common CpG bug.
- Count in **ungapped** space. A `C-G` that only exists because a gap was inserted between them is not a CpG.
- All three parameters are exposed in the UI so a user can dial in a stricter preset; GGF is the shipped default and the legend names it.
- Islands render as bars; obs/exp renders as a line track alongside.

Per-base modification data (5mC / 5hmC / 6mA / 4mC, with CpG/CHG/CHH context tags) is an **imported value track** keyed to sequence coordinates and projected through the coordinate map — we do not predict methylation. Sequential colormap over `[0,1]` probability.

---

### 10.6 Reading frames, translation, ORFs, restriction sites

#### Six frames and the reverse-strand coordinate rule

Frames `+1, +2, +3` start at ungapped indices 0, 1, 2 of the forward sequence. Frames `−1, −2, −3` start at ungapped indices 0, 1, 2 of the **reverse complement**.

**The projection formula for anything found on the reverse strand:**

```
Given a hit at reverse-complement index j spanning m bases,
the forward ungapped start is:      start = L − j − m
                        end   = L − j − 1
```

Get this wrong by one and every ORF and every reverse-strand restriction site is off by its own length. Unit-test it with a 1-base feature at each end of a 10-base sequence.

#### Codon-position (wobble) colouring

For the active frame, colour each base by its position in the codon. Third positions carry most synonymous variation, so the wobble base must be visually distinct on sight:

| Codon position | Rendering |
|---|---|
| 1 | full-opacity hue |
| 2 | full-opacity hue |
| **3 (wobble)** | **55% opacity of the same hue**, or a distinct tint |

A codon-position ruler runs above the alignment showing `1 2 3 | 1 2 3 | …` for the active frame.

#### Translation and genetic codes

Ship at minimum NCBI `transl_table` **1, 2, 4, 11**, as complete **64-codon JSON maps per table**. Do **not** implement tables as runtime patches applied to table 1 — a one-codon patch bug is invisible and corrupts every downstream ORF.

| Table | Name | Deviations from the standard code | Start codons |
|---|---|---|---|
| **1** | Standard | — | ATG (CTG/TTG occasionally annotated) |
| **2** | Vertebrate mitochondrial | **AGA, AGG = STOP** (not Arg); **ATA = Met** (not Ile); **TGA = Trp** (not stop) | ATT, ATC, ATA, ATG, GTG |
| **4** | Mold/protozoan/coelenterate mito; Mycoplasma/Spiroplasma | **TGA = Trp** (not stop) | TTA, TTG, CTG, ATT, ATC, ATA, ATG, GTG |
| **11** | Bacterial, archaeal, plant plastid | none — same code as table 1 | TTG, CTG, ATT, ATC, ATA, ATG, GTG (expanded start set) |

Stops in the standard code: **TAA** (ochre), **TAG** (amber), **TGA** (opal) — name them in the tooltip.

**Translation rules:**

- **Ambiguous codons resolve when they can.** Expand the codon's IUPAC members; if every member translates to the same amino acid, emit that amino acid, otherwise emit `X`. Example: `CTN → L` (all four are Leu), `CAN → X`. Emitting `X` for `CTN` throws away real information; this falls straight out of the bitmask engine.
- A codon containing a gap emits `-` and is flagged.
- The translated residue is rendered as one letter centred under its **three** columns and inherits the active protein colour scheme (§11), so a coding nucleotide alignment can be read as its protein.

**Gap and frame handling (the codon bridge, §7):** gaps in multiples of 3 are codon indels and preserve frame. A gap run whose length is **not** a multiple of 3 shifts every downstream codon and is rendered with a **frame-break warning stripe** at the offending column plus a row-level badge. Never silently re-phase.

**Synonymous vs non-synonymous mode:** relative to a chosen reference row, a base change that leaves the encoded amino acid unchanged renders neutral; a change that alters it is flagged. This is a visual dN/dS and it is one of the highest-value nucleotide overlays we ship.

#### ORF detection

- Scan **all 6 frames** for `start … in-frame stop` runs using the start-codon set of the active genetic-code table.
- **Minimum length default: 100 codons (300 nt)**, excluding the stop. User-settable.
- **Policies** (a selector, not a hard-coded choice):

| Policy | Definition | Use |
|---|---|---|
| **ATG-to-stop** (default) | first start codon downstream of the previous stop, through the next in-frame stop | normal gene finding |
| **stop-to-stop** | full inter-stop interval regardless of starts | fragments, unknown 5' ends |
| **longest-per-stop** | only the 5'-most start upstream of each stop | deduplicated output |

- Alternative starts (`TTG`, `GTG`, `CTG`, `ATT`, …) default **ON** for tables 4 and 11, **OFF** for table 1.
- `allowPartial` toggle: an ORF running off the sequence end is emitted with `partial=5'` or `partial=3'`, preserved through GFF3 export.
- Report all frames **independently**; do not deduplicate across frames.
- Render as **directional arrow glyphs** in a track (arrowhead = strand), labelled with frame, length in codons, and predicted protein; clicking one loads it into the translation track. Arrows may visually span gaps — the underlying interval is ungapped.
- Runs in the Worker.

#### Restriction sites

Starter enzyme table. `cut₅` is the offset of the `^` from the 5' end of the top strand; for a palindromic site of length `n` the bottom-strand cut is at `n − cut₅` and `overhang = n − 2·cut₅`.

| Enzyme | Recognition | Length | cut₅ | Overhang | End type |
|---|---|---:|---:|---:|---|
| **EcoRI** | `G^AATTC` | 6 | 1 | +4 | 5' overhang `AATT` |
| **BamHI** | `G^GATCC` | 6 | 1 | +4 | 5' overhang `GATC` |
| **HindIII** | `A^AGCTT` | 6 | 1 | +4 | 5' overhang `AGCT` |
| **NotI** | `GC^GGCCGC` | 8 | 2 | +4 | 5' overhang `GGCC` |
| **EcoRV** | `GAT^ATC` | 6 | 3 | 0 | **blunt** |
| **PstI** | `CTGCA^G` | 6 | 5 | −4 | 3' overhang `TGCA` |
| **SmaI** | `CCC^GGG` | 6 | 3 | 0 | **blunt** |
| **XhoI** | `C^TCGAG` | 6 | 1 | +4 | 5' overhang `TCGA` |

**Palindrome gotcha — read this before writing the search loop.** All eight of these recognition sequences are their own reverse complement. A naive "search forward strand, then search reverse strand" implementation **double-reports every single hit**. The rule:

```
if (recognition === reverseComplement(recognition))  // palindromic
    search the forward strand ONLY, and report strand = 'both'
else
    search forward, then search the reverse complement, and report strand per hit
```

Precompute `isPalindromic` once per enzyme at table-load time.

**IUPAC-aware matching — two modes, and the default matters:**

| Mode | Predicate | Meaning | Default |
|---|---|---|---|
| **Strict** | `subsetOf(targetBase, enzymeBase)` for every position | "this enzyme definitely cuts here" | **ON** |
| **Permissive** | `intersects(targetBase, enzymeBase)` for every position | "this enzyme may cut here" | off |

Reporting an `N` in the target as a definite EcoRI site is wrong. Ship strict as the default and surface permissive hits in a separate, visually distinct **"possible"** class. Both directions of degeneracy must work: degenerate bases in the *enzyme* recognition sequence and degenerate bases in the *target*.

Search runs on the **ungapped** sequence, in the Worker; cut positions project onto columns through the coordinate map. A site that only appears because a gap was removed does not exist.

**Cloning summary view:** a per-enzyme × per-row matrix of cut counts with the standard queries — *does not cut* / *cuts once* / *cuts N times* — and the killer one: **"unique cutter across all alignment members"**, which is exactly what a user designing a diagnostic digest or a cloning strategy needs and which no MSA viewer offers.

Arbitrary user motif search reuses the identical engine, accepting a plain sequence, an IUPAC-degenerate pattern, or a regex/PROSITE-style pattern.

---

### 10.7 Annotation System

#### The typed feature model

One record type serves imported, fetched, computed and user-created features. There is no second model.

```ts
interface Feature {
  id:          string;                    // uuid, stable across save/load
  row:         string | null;             // sequence id; null = alignment-column-scoped
  type:        string;                    // UniProt FT key or SO term
  category:    string;                    // display grouping -> track assignment
  start:       number;                    // UNGAPPED, 0-based, INCLUSIVE
  end:         number;                    // UNGAPPED, 0-based, INCLUSIVE
  partner?:    number;                    // ungapped position of bond partner (DISULFID/CROSSLNK)
  strand?:     '+' | '-' | '.';
  phase?:      0 | 1 | 2;                 // GFF3 CDS phase
  color?:      string;                    // override; otherwise category colour
  source:      'uniprot'|'interpro'|'pdbe'|'gff3'|'bed'|'user'|'computed';
  description?: string;
  evidence?:   string;                    // ECO code where available
  score?:      number;                    // drives score-threshold filtering
  attributes?: Record<string,string>;     // lossless passthrough of unknown GFF3 attrs
}
```

**The canonical internal convention is `0-based, inclusive–inclusive, ungapped`.** Declare it once, here, and never deviate. Every importer converts *into* it; every exporter converts *out of* it. Features are stored in ungapped coordinates and projected to columns at render time, which is what makes them survive gap insertion, gap deletion and column removal without drifting.

Features are indexed for hit-testing with a per-row **interval array sorted by start** plus a binary search, rebuilt on feature-set change — not on scroll.

#### UniProt feature vocabulary and its glyph grammar

| UniProt FT key(s) | Semantics | Glyph | Placement |
|---|---|---|---|
| `DOMAIN` `REGION` `REPEAT` `MOTIF` `COILED` `ZN_FING` `DNA_BIND` `CA_BIND` `NP_BIND` | span | **filled rounded bar**; label inset when width ≥ 5 characters, else on hover | above; greedy lane packing for overlaps |
| `ACT_SITE` `BINDING` `METAL` `SITE` | point / very short | **pin** — vertical stem with a diamond head | above, own lane |
| `MOD_RES` `CARBOHYD` `LIPID` | post-translational modification | **lollipop** — stem with a filled circle; circle colour encodes modification class (phospho / acetyl / methyl / glycan / lipid) | above, own lane |
| `DISULFID` `CROSSLNK` | **paired bond** | **ARC** — quadratic Bézier between two columns, height ∝ span | above, dedicated arc lane |
| `SIGNAL` `TRANSIT` `PROPEP` | N-terminal processing | **hatched bar anchored to the N-terminus** | above, first lane |
| `TRANSMEM` `INTRAMEM` `TOPO_DOM` | membrane topology | **membrane band**: `TRANSMEM` solid block; `TOPO_DOM` shaded by in/out side | dedicated topology track |
| `HELIX` `STRAND` `TURN` | secondary structure | **ribbon**: helix = sine/cylinder, strand = arrow, coil = thin line | dedicated SS track |

**Arcs need two independent projections.** `DISULFID` and `CROSSLNK` are not spans — `start` and `partner` are two separate residue positions that must each be projected through the coordinate map on their own. Never interpolate between them. If either endpoint lands on a residue that has been hidden or falls in a hidden column range, **clip the endpoint to the nearest visible non-gap column and render the arc dashed**, with a tooltip note saying it is clipped. Silently dropping the arc loses a real chemical bond from the figure.

Sources: UniProt REST `https://rest.uniprot.org/uniprotkb/{acc}.json` (or `.gff`), EBI Proteins API `https://www.ebi.ac.uk/proteins/api/features/{acc}` (clean integer `begin`/`end` — prefer it), InterPro `https://www.ebi.ac.uk/interpro/api/entry/all/protein/uniprot/{acc}` for domain architecture, PDBe `https://www.ebi.ac.uk/pdbe/api/pdb/entry/secondary_structure/{id}` for DSSP-derived SS. All four send `Access-Control-Allow-Origin` and are callable client-side with no key. **UniProt data is CC-BY-4.0 — attribution is an obligation, rendered in the panel, not a footnote.** Details of the service tier live in §15.

#### DSSP 8-state → 3-state collapse

| DSSP code | Name | **Our 3-state** |
|---|---|---|
| `H` | α-helix | **H** |
| `G` | 3₁₀-helix | **H** |
| `I` | π-helix | **H** |
| `E` | extended strand (β-sheet) | **E** |
| `B` | isolated β-bridge | **E** |
| `T` | hydrogen-bonded turn | **C** |
| `S` | bend | **C** |
| ` ` / `-` / `C` | coil | **C** |

**Expose this mapping as a toggle.** A widely used alternative collapses `G` and `I` to `C` and `B` to `C`, producing visibly shorter helices and fewer strands. A user comparing our track against a figure in a paper will notice the difference and will assume we are wrong. Name the active mapping in the track legend.

DSSP output is indexed by **PDB residue numbering**, which is not the sequence index and not the column index. It must travel through the `column ↔ ungapped index ↔ model residue` chain built in §14. Author numbering vs `label_seq_id` vs 0-based column index is the classic three-way confusion; resolve it once, at structure-load time.

#### User-created annotations

Drag-select on the alignment surface opens a popover capturing **label**, **category** (from a managed vocabulary, each with a default colour), **description**, and an optional **colour override**. Three selection scopes:

| Scope | Selection | Stored as |
|---|---|---|
| **Residue range** | column span on **one** row | ungapped `start`/`end` on that row |
| **Column block** | column span across **all** rows | column indices + `alignmentVersion` hash |
| **Paired** | two clicked positions | `start` + `partner` on one row → arc |

Created features enter the same `Feature` model, render through the same tracks, appear in the same tooltips, and export through the same serializers.

**The honest edge case: column-scoped annotations cannot survive arbitrary editing.** A column-block annotation is defined in alignment space, and inserting or deleting columns invalidates it. When the alignment version changes, such features are **marked stale with a visible banner offering "re-anchor to nearest residues" or "delete"** — they are never silently deleted and never silently shifted. Per-row features, stored ungapped, are immune and need no such handling. This asymmetry is the reason ungapped storage is mandatory everywhere else.

**Category manager:** rename, recolour, reorder, show/hide, and delete-with-reassign. Categories drive track grouping, legend chips, and export colour. Category state persists into the JSON project and the localStorage autosave.

#### GFF3 vs BED — the off-by-one that must never happen

| Format | Base | End semantics | Import → internal | Export ← internal | Length |
|---|---|---|---|---|---|
| **GFF3** | **1-based** | **inclusive** | `start−1`, `end−1` | `start+1`, `end+1` | `end − start + 1` |
| **BED** | **0-based** | **half-open** (end exclusive) | `chromStart`, `chromEnd−1` | `start`, `end+1` | `chromEnd − chromStart` |
| UniProt JSON / GFF | 1-based | inclusive | `−1` | `+1` | inclusive |
| **Internal** | **0-based** | **inclusive** | — | — | `end − start + 1` |

**Worked example — a single-base feature at the 5th base of a sequence:**

```
GFF3      :  start=5   end=5        (length 1)
BED       :  chromStart=4  chromEnd=5   (length 1)
Internal  :  { start: 4, end: 4 }    (length 1)
```

**Mandatory unit test:** round-trip a 1-base feature GFF3 → internal → BED → internal → GFF3. If the BED writer emits `4  4`, the feature has zero length and the bug is live. This conversion is the classic source of silent annotation errors — every domain boundary off by one, every figure subtly wrong, and nothing crashes. Put the conversion in **one** adapter module that both parsers call; never inline `±1` at a call site.

Other format specifics that must be handled:

- **GFF3:** hierarchy via `Parent` (`gene > mRNA > exon/CDS`), `phase` on CDS, types ideally from the Sequence Ontology, `###` directive, URL-escaped attribute values. Unknown attributes pass through into `attributes` losslessly.
- **BED:** BED3–BED12; `itemRgb` maps to `color`; `blockCount`/`blockSizes`/`blockStarts` describe exon structure (block starts are **relative to `chromStart`** — a second off-by-one trap); strand in column 6.
- **JSON** is the lossless internal/interchange format and captures what GFF3 and BED cannot: category, paired-bond partners, per-row vs column scope, evidence codes, colour overrides.
- **On import**, match `seqid` to a row by exact id, then accession, then a prefix match; report unmatched and out-of-range features in a **validation summary** — never drop them silently.
- **On export**, offer a coordinate-system choice: **sequence (ungapped) coordinates** (default, correct for pipelines) or **alignment-column coordinates** (for figure work). The chosen system is written into the file header as a comment.

#### The tooltip / pinned inspector

Hover shows it; click pins it open for side-by-side comparison. Follow-cursor placement, keyboard-navigable, ARIA-labelled, debounced on `mousemove`. It is the single point where every overlay converges into one answer to "what is this position?"

| Section | **Protein** | **Nucleotide** |
|---|---|---|
| Identity | sequence name; ungapped position; column index; residue as 1-letter + 3-letter | sequence name; ungapped position; column index; base, **plus IUPAC expansion if ambiguous** |
| Properties | charge at the current pH (with pKa set named); KD / Eisenberg / Hopp–Woods values (raw, sign convention stated); volume Å³; Grantham polarity; polarity class; H-bond role; aromatic flag | purine/pyrimidine; strong/weak; GC-window value at this position |
| Coding | — | codon, codon position (1/2/3), translated amino acid for the active frame, genetic-code table id |
| Column stats | consensus residue; conservation/entropy or JSD; occupancy; column pI; column mean hydrophobicity | consensus base; conservation; occupancy; column %GC |
| Features | every overlapping feature: type, description, source, evidence code — including disulfide **partner position**, TM segment, secondary-structure state | every overlapping feature: ORF (frame, length), restriction site (enzyme, strand, cut coordinates), CpG island / methylation level, user annotation |
| Provenance | source database and fetch date for imported features | same |

Every numeric value in the tooltip names its scale and its parameters. A hydrophobicity number without "Kyte–Doolittle, window 9" attached is not a result.

#### The track model

Three placement classes:

| Placement | Contents |
|---|---|
| **Above** | column ruler, codon ruler, consensus, conservation/entropy, sequence logo, column property means, feature lanes, arcs, SS ribbon, membrane topology |
| **Below** | column pI, GC / GC-skew, occupancy/coverage, imported value tracks (methylation, variants) |
| **Inline** | per-cell property tinting, PTM lollipops drawn over cells, ORF and restriction flags, frame-break stripes |

Track types: `ruler`, `line`/`area`, `heatmap-strip`, `feature-lanes`, `arcs`, `logo`, `ss-ribbon`, `topology`.

**Track manager** handles add / remove / drag-reorder, height, collapse, per-track colormap and legend, per-track visibility, and filtering by feature type and score threshold. Dense annotation is only useful when it is filterable — this panel is what separates a workbench from a toy.

Horizontal scroll and zoom are **shared across the alignment and every track** from a single viewport state object; row labels and the column ruler stay pinned. Overlapping features within a lane group are packed with a greedy interval algorithm: sort by `start`, place each feature in the first lane whose last `end` is at least one column-gutter earlier.

---

## 11. Color, Colormaps & the LUT Pipeline

Colour is not decoration here; it is the primary readout channel. This section defines what we ship, how it is stored, and the rules that keep it from lying.

### 11.1 The residue colour-scheme catalog

Ship all of these. They are table stakes — users arrive with Jalview and Clustal muscle memory, and a missing scheme is adoption friction.

| Scheme | Alphabet | Kind | Encodes | Notes |
|---|---|---|---|---|
| **ClustalX** | protein | conditional categorical | residue group, gated by a per-column consensus condition | the default protein scheme; the one everyone recognises. **Not built:** both versions ship the ungated palette, labelled "Clustal residue colours (fixed)" |
| **Zappo** | protein | categorical | physicochemical class | 7 classes, high contrast |
| **Taylor** | protein | categorical | Taylor's amino-acid property wheel | 20 distinct hues; transcribe from source, do not hand-type |
| **Hydrophobicity** | protein | data-driven | Kyte–Doolittle (or the active scale, §10.3) | diverging, zero-anchored |
| **Helix propensity** | protein | data-driven | helix propensity table | magenta→white ramp (Jalview convention) |
| **Strand propensity** | protein | data-driven | strand propensity table | yellow→white ramp |
| **Buried index** | protein | data-driven | burial propensity table | blue→white ramp |
| **Nucleotide** | DNA/RNA | categorical | base identity | trace convention: A green, C blue, G black/orange, T/U red |
| **Purine / Pyrimidine** | DNA/RNA | categorical | ring class | two hues; makes transitions vs transversions readable |
| **BLOSUM62** | protein | data-driven, reference-relative | BLOSUM62 score of the residue vs the column consensus | positive score shaded, ≤ 0 left white |
| **% identity** | both | data-driven | fraction of the column matching consensus | monochrome ramp, bands at 40 / 60 / 80% |
| **Conservation-thresholded** | both | modifier | gates any categorical scheme by column conservation | see 11.2 |

Scheme descriptors live in `schemes/*.json`, never in code:

```jsonc
{ "id":"zappo", "label":"Zappo", "alphabet":"protein", "kind":"categorical",
  "groups": [ { "residues":"ILVAM", "color":"#FFAFAF", "label":"aliphatic/hydrophobic" }, … ],
  "cvdSafe": false, "citation": "…" }
```

**ClustalX hues** (Jalview-compatible), shipped as our approximation — transcribe exact values from the Clustal X documentation if byte-parity with Jalview is ever required:

| Group | Residues | Hex |
|---|---|---|
| hydrophobic | A I L M F W V (+C) | `#80A0F0` blue |
| positive | K R | `#F01505` red |
| negative | E D | `#C048C0` magenta |
| polar | N Q S T | `#15C015` green |
| cysteine | C | `#F08080` pink |
| glycine | G | `#F09048` orange |
| proline | P | `#C0C000` yellow |
| aromatic | H Y | `#15A4A4` cyan |

**Zappo classes:**

| Class | Residues | Hex |
|---|---|---|
| aliphatic / hydrophobic | I L V A M | `#FFAFAF` |
| aromatic | F W Y | `#FFC800` |
| positive | K R H | `#6464FF` |
| negative | D E | `#FF0000` |
| hydrophilic | S T N Q | `#00FF00` |
| conformationally special | P G | `#FF00FF` |
| cysteine | C | `#FFFF00` |

Taylor, helix/strand propensity and buried index are **data files**, not literals in source. Transcribe the 20 hues (Taylor) and the three numeric propensity tables from their published sources into `schemes/taylor.json` and `scales/{helix,strand,buried}.json`. Hand-typing 20 hex values into a switch statement is how palettes drift between the viewer and the exporter.

### 11.2 Conditional and reference-relative schemes

Two schemes are not pure lookups and need their own gate:

**Conservation-thresholded.** Any categorical scheme can be gated by a per-column conservation or identity value (computed in §9). Below the threshold the cell renders **unpainted** — background fill, black glyph. Slider 0–100%, default **0 (off)**; the "publication" preset in the figure studio sets it to **70**. This is the most publication-useful colouring we ship: it replaces a rainbow with a picture of what is actually conserved.

**BLOSUM62 and % identity** are reference-relative: each cell's value depends on the column consensus, so they consume the composition matrix from §9 rather than a residue table. Their colour index must be **recomputed on any alignment edit** — mark them `dependsOn: ['composition']` in the scheme descriptor so the cache invalidator knows.

### 11.3 The LUT architecture

Three arrays, one contract, and a hard rule that a colormap change is never a recompute.

```
1.  values      Float32Array(N*L)      per-cell scalar          (or omitted — see below)
2.  colorIndex  Uint8Array(N*L)        quantized bucket 0..255
3.  lut         Uint8ClampedArray(1024)  256 entries × RGBA
```

**Quantization.** For a signed, zero-anchored scale with symmetric domain `[−D, +D]`:

```
idx = clamp( round(v / D * 127) + 128, 1, 255 )     // idx 128 == exactly zero
```

For an unsigned sequential scale with domain `[lo, hi]`:

```
idx = clamp( round((v - lo) / (hi - lo) * 254) + 1, 1, 255 )
```

**Index 0 is permanently reserved as the gap / NoData sentinel and its LUT entry is always fully transparent.** `NaN` and gaps map to 0 and nothing else does. This single reservation removes every "is this white cell a zero or a gap?" ambiguity from the entire application.

**What each kind of change costs:**

| Change | Work |
|---|---|
| **Colormap swap** (Viridis → Cividis, RdBu → PuOr) | rewrite **1024 bytes**. Nothing else. |
| Domain clamp change | requantize `colorIndex` — one `Uint8` pass over N·L |
| Scale change (KD → Eisenberg) | recompute `values`, then requantize |
| **pH slider move** (charge overlay) | rebuild **one 26-entry symbol→index map**. Zero per-cell work — see below. |
| Alignment edit | rebuild coordinate map (§6), then requantize |

**The pure-symbol optimisation.** When a value is a pure function of the residue symbol — charge, every hydrophobicity scale unwindowed, volume, polarity, Grantham, purine/pyrimidine — **do not materialise the N×L Float32 array at all.** Keep a 26-entry `Float32Array` of values and a 26-entry `Uint8Array` of colour indices; the per-cell index is `symbolIndex[residueCode]`. A pH change touches 26 bytes instead of 15 million. This is exactly why the live pH slider in §10.1 is smooth on a 5000 × 3000 alignment, and it is the difference between a headline feature and a laggy toy. Only windowed values (hydrophobicity profiles, GC windows, moment) and reference-relative values (BLOSUM62, property-change, % identity) need real per-cell arrays.

**The SVG binding — the LUT as a stylesheet.** Because the renderer is SVG-first (a locked decision), the 256-entry LUT is emitted as **256 CSS rules in a single `<style>` block**, and each cell carries only `class="c137"`:

```svg
<style id="lut">.c0{fill:none}.c1{fill:#440154}.c2{fill:#450558} … .c255{fill:#fde725}</style>
```

A colormap swap **rewrites that one `<style>` element** — no DOM mutation of any cell, no reflow of the grid. This is the SVG analogue of a texture swap and it is the whole reason the LUT indirection exists in a vector renderer. It also collapses export size dramatically: a 50 × 3000 figure carries 256 rules instead of 150,000 inline `fill` attributes, and the exported SVG remains re-themeable in Illustrator by editing eight lines.

When the renderer escalates to canvas/WebGL for very large alignments, the **same `colorIndex` array becomes an 8-bit texture and the same LUT becomes a 256 × 1 palette texture**. One data layout, two backends, identical colours — which is what guarantees that what the user sees on screen is byte-identical to what they export.

**Cache key:** `(alignmentVersion, scaleId, paramsHash, domainClamp)`. Colormap identity is deliberately **not** in the key — swapping a colormap must not invalidate a cache entry.

### 11.4 Colormap selection rules

These are not preferences. Violating them produces figures that misstate the data.

| Data character | Family | Default | Domain rule |
|---|---|---|---|
| **Signed with a meaningful zero** — charge, hydrophobicity, GC skew, property change, CA deviation, BLOSUM log-odds | **Diverging, zero-anchored** | **RdBu**, reversed so warm = positive | **symmetric**: `±max(|min|,|max|)` or a user clamp; index 128 = exact zero |
| **Magnitude / unsigned** — GC%, volume, conservation, occupancy, information content, pLDDT, |Δproperty| | **Perceptually uniform sequential** | **Viridis** (default), **Cividis** (CVD-first alternative) | `[0, max]` or the scale's natural bounds |
| **Banded / thresholded** — pLDDT confidence, % identity | Discrete steps sampled from a sequential map | 4 bands | explicit breakpoints (pLDDT: >90 / 70–90 / 50–70 / <50) |
| **Cyclic** — codon position, frame, helical phase | Small fixed categorical | 3 colours | n/a |
| **Categorical classes** — residue identity, polarity class, purine/pyrimidine, H-bond role, feature category | **Fixed palette** | **Okabe–Ito** for ≤ 8 classes; scheme palettes for residue identity | n/a |

**Never:**

- **Never rainbow / jet** for continuous data. Its luminance is non-monotonic; it invents boundaries that are not in the data and disappears entirely in greyscale.
- **Never a sequential map for a signed quantity.** It hides the sign, which is the entire message of a charge or skew track.
- **Never anchor a diverging map anywhere but the meaningful zero.**
- **Never min–max normalize a signed scale.** It moves zero off the neutral colour. This is the #1 way property overlays lie, and it is why §10.3 mandates max-abs normalization.
- **Never let a gap and a zero share a colour.** Index 0 is transparent; that is what it is for.

**Okabe–Ito, the shipped CVD-safe categorical palette:**

| Name | Hex |
|---|---|
| black | `#000000` |
| orange | `#E69F00` |
| sky blue | `#56B4E9` |
| bluish green | `#009E73` |
| yellow | `#F0E442` |
| blue | `#0072B2` |
| vermillion | `#D55E00` |
| reddish purple | `#CC79A7` |

### 11.5 Colour-blind safety and the CVD simulator

Roughly 8% of male readers have a colour-vision deficiency, and journals increasingly require accessible figures. Treat this as a correctness requirement, not a nicety.

**Requirements:**

1. **Defaults are CVD-safe.** Viridis, Cividis, RdBu and Okabe–Ito all are. They are the defaults everywhere a default is chosen.
2. **The residue-identity schemes are not CVD-safe.** ClustalX, Taylor and Zappo use red/green pairs that collapse under deuteranopia and protanopia. Each carries `"cvdSafe": false` in its descriptor, the scheme picker shows a warning icon, and hovering it offers a safe alternative.
3. **Luminance separation.** Any two colours used for adjacent semantic classes must differ in **CIE L\* by ≥ 15**, so the scheme survives greyscale printing and photocopying. Validate this at build time over every shipped scheme and fail the build on violation.
4. **Glyph contrast is computed, not chosen.** Pick black or white letters per cell from the background's WCAG relative luminance `Y`:

   ```
   Y > 0.179  ->  black glyphs
   Y ≤ 0.179  ->  white glyphs
   ```

   `0.179` is the exact crossover where contrast against white equals contrast against black: `(Y+0.05)² = 0.0525`. Use it; do not eyeball a threshold. This one rule keeps letters legible across every colormap, including the dark end of Viridis.

**The simulator.** A toolbar toggle applies a fixed 3×3 colour transform over the whole rendered surface with four modes: **protanopia**, **deuteranopia**, **tritanopia**, **greyscale**. Implementation:

- In SVG, apply an `<feColorMatrix type="matrix">` filter to the root `<g>`, with `color-interpolation-filters="linearRGB"`. **The linear-RGB declaration is mandatory** — applying the matrix to gamma-encoded sRGB produces a visibly wrong simulation and will pass figures that actually fail.
- In the canvas/WebGL path, the same matrix is a fragment-shader post-process.
- Use the **Machado, Oliveira & Fielding (2009) severity-1.0 matrices**. **Transcribe them from the published table into `cvd.json`; do not retype them from memory into source.** They are the values everyone else uses, so a user cross-checking against another tool will get the same answer only if they are exact.
- The simulator is view-only: it never alters the LUT, never affects export, and shows a persistent "simulating deuteranopia" banner so nobody exports a figure believing that is the real colouring.

**Dark mode.** The chrome inverts; **the LUTs do not.** Data colours are theme-independent — a Viridis scale that changes with the page theme is no longer a scale. Dark mode changes the unpainted-cell background and lets the luminance rule in (4) flip the glyph colour automatically. Never invert a colormap for dark mode.

### 11.6 Legends

**An active overlay with no legend is a bug.** Enforce it: the renderer refuses to draw a track whose descriptor has no legend spec.

| Legend kind | Contents |
|---|---|
| **Continuous** | a 256-step gradient bar **built from the live LUT itself**, ticks at min / zero (if signed) / max, the scale name, units, and every active parameter — pH, pKa set, window size, smoothing kernel, genetic-code table |
| **Categorical** | swatch + label chips, one per class, in a stable order; classes absent from the current viewport are dimmed, not hidden |
| **Banded** | breakpoint values printed on the band boundaries |
| **Feature tracks** | category chips with counts, doubling as the show/hide control |

- **Build the gradient bar from the LUT array**, never from a separately-authored CSS gradient. Two sources of truth for the same colours will drift, and the drift will only be visible in the exported figure.
- Legends are **real SVG** — a `<g id="legend">` group in the document, positioned and included in export, not an HTML overlay that vanishes when the user saves the file. The figure studio (§13) treats each legend as a movable group.
- The legend text always names the scale and its parameters in full: `Hydrophobicity — Kyte–Doolittle, window 9, boxcar` or `Charge — Henderson–Hasselbalch, pH 7.40, EMBOSS pKa set`. Without those words the colours are not reproducible, and a figure whose colours are not reproducible is not a result.

---

## 12. Input, Output & Project Format

Every parser and serializer is **hand-rolled** and lives in `io/`. All of them read into and write from one in-memory model — `SeqRecord[]` plus a per-format `metadata` bag — so format is a boundary concern and nothing downstream knows which file the data came from. Total cost is a few hundred lines; the payoff is that A2M/A3M semantics, Phylip name handling and Stockholm `#=GC`/`#=GR` round-tripping are **correct**, which off-the-shelf parsers get wrong. Do **not** pull in `biojs-io-*` or the `msa` bundle: they are unmaintained (~2016–2018), FASTA/Clustal-only, and silently destroy A2M case semantics.

### 12.1 The format matrix

Support levels: **RW** = read + write, round-trips losslessly through the model · **RW\*** = read + write, some source-specific metadata is dropped on round-trip (documented per format) · **R** = read only · **—** = not supported.

| Format | Ext | Lite | App | Level | Detect on | Parsing notes / gotchas |
|---|---|---|---|---|---|---|
| FASTA (unaligned) | `.fa .fasta .fna .faa .fas` | ✔ | ✔ | **RW** | first non-blank char is `>` | Header = everything after `>`; id = first whitespace-delimited token, description = remainder. Strip `\r`. Accept `*` (stop) and `-`/`.` (already-gapped). Wrap output at 60 cols. |
| Aligned FASTA | `.afa .aln.fa .mfa` | ✔ | ✔ | **RW** | FASTA **and** all records equal length | Same parser; the *aligned* flag is derived, never from the extension. |
| **A2M** | `.a2m` | — | ✔ | **RW** | FASTA + mixed case + `.` present, or explicit user choice | **See §12.2 — do not use the generic FASTA path.** |
| **A3M** | `.a3m` | — | ✔ | **RW** | FASTA + rows of *unequal* length + lowercase present | **See §12.2.** Unequal row lengths are the signature, not an error. |
| Clustal / ClustalW | `.aln .clustal` | ✔ | ✔ | **RW** | first line starts `CLUSTAL` or `MUSCLE` | Blocks of `name  seq` separated by blank lines; a trailing conservation line of `*:. ` and spaces must be recognised and **not** parsed as a sequence. Optional trailing residue counts (`aln-clustal_num`) — strip a trailing integer. Names truncated to ~30 chars on write. |
| Phylip interleaved | `.phy .phylip` | — | ✔ | **RW\*** | first line = two integers | See §12.3. |
| Phylip sequential | `.phy .phylip` | — | ✔ | **RW\*** | first line = two integers + block heuristic | See §12.3. |
| Stockholm | `.sto .stk` | — | ✔ | **RW\*** | first line `# STOCKHOLM 1.0` | Terminator `//` is **required** on write. Preserve `#=GF` (file), `#=GS` (per-seq), `#=GC` (per-column), `#=GR` (per-residue) verbatim into `metadata.stockholm`. `#=GC SS_cons` / `#=GR PP` map to annotation tracks (§10). Sequences may be interleaved across blocks — accumulate by name. Both `-` and `.` are gaps; `.` marks insert columns exactly as in A2M. |
| NEXUS | `.nex .nexus` | — | ✔ | **RW\*** | first line `#NEXUS` (case-insensitive) | Read `BEGIN DATA;`/`BEGIN CHARACTERS;` only. Honour `FORMAT DATATYPE=`, `GAP=`, `MISSING=`, `MATCHCHAR=`, `INTERLEAVE`. `MATCHCHAR` (usually `.`) means "same as first sequence" — **expand it before storing**, or every downstream column count is wrong. Comments are `[ ... ]` and nest. `TREES` block → Newick into `metadata.nexus.trees`. Write only `DATA` + optional `TREES`; other blocks are preserved as opaque text and re-emitted. |
| MSF / GCG | `.msf` | — | ✔ | **RW\*** | contains `!!AA_MULTIPLE_ALIGNMENT` / `!!NA_MULTIPLE_ALIGNMENT`, or a `MSF:` header line ending `..` | Header block of `Name: X  Len: n  Check: n  Weight: n` lines, then `//`, then interleaved blocks. Gap char is `.` (sometimes `~` at termini) — normalise both to `-` in the model and record the original in metadata. **GCG checksum**, computed and written, and on read compared with a *warning only, never a rejection*: `check = (Σ_{i=1..n} (((i−1) mod 57) + 1) × ASCII(upper(seqᵢ))) mod 10000`. |
| Selex / Pfam-flat | `.selex .slx` | — | ✔ | **RW** | lines of `name<ws>seq`, no other format's signature | Simplest format: name, whitespace, aligned residues; blank-line-separated blocks accumulate by name. Both `-` and `.` are gaps; **`.` is not an insert marker here** — Selex has no case semantics. |
| PIR / NBRF | `.pir` | — | ✔ | R | `>P1;` style header | Read only; write FASTA instead. Terminating `*` is stripped. |
| GFF3 / BED (annotations) | `.gff3 .bed` | — | ✔ | **RW** | see §10 | Annotation payload, not sequence. Coordinate conventions in §10. |
| Newick (tree) | `.nwk .tree` | — | ✔ | **RW** | starts `(`, ends `;` | Tree payload. |
| Project JSON | `.msaproj.json` | ✔ | ✔ | **RW** | `schemaVersion` key | §12.4. |

**Format detection is content sniffing first, extension second, user override third.** Implement `sniffFormat(text): {format, confidence}` as an ordered chain of predicates matching the "Detect on" column, evaluated top-to-bottom in the table order above. Never dispatch on the extension alone — `.aln` is used for both Clustal and aligned FASTA in the wild. On ambiguity or `confidence < 1`, show a format picker pre-selected to the best guess. Strip a UTF-8 BOM and normalise `\r\n`/`\r` → `\n` **before** sniffing.

**Encoding and size.** Read with `File.text()` (UTF-8). If the result contains U+FFFD, re-read as `windows-1252` and warn — old `.msf`/`.nex` files from desktop tools are frequently Latin-1. For files > 50 MB, stream via `File.stream()` and parse incrementally; the FASTA and Clustal parsers must be written line-oriented so this is possible without a rewrite. Always reset `input.value = ''` after handling so re-selecting the same file fires `change`.

### 12.2 A2M / A3M — read this twice

**Generic FASTA parsers corrupt A2M and A3M.** They upper-case, or they treat `.` and `-` as the same character, or they reject A3M's unequal row lengths. Any of these silently destroys the match/insert structure that the file exists to encode. `io/a2m.ts` is a **separate parser**; the FASTA parser must never be reached for these formats.

**The semantics, exactly:**

| Character | Meaning | Consumes a match column? |
|---|---|---|
| **Uppercase letter** (`A`–`Z`) | residue in a **match** (consensus/model) column | **yes** |
| **Lowercase letter** (`a`–`z`) | residue in an **insert** column — inserted relative to the model | **no** |
| **`-`** (hyphen) | **deletion gap**: this sequence has no residue in this **match** column | **yes** |
| **`.`** (dot) | **insert gap**: padding so this row lines up with another row's insertion | **no** |

Derived rules, which the parser must enforce and the serializer must satisfy:

1. **Match-state count is invariant.** For every row, `count(uppercase) + count('-')` is identical. This is the *real* alignment length. Assert it on read; a mismatch is a corrupt file, not something to paper over.
2. **A2M is padded; A3M is not.** In **A2M**, insert columns are padded with `.` so every row has the same total character count. In **A3M**, that padding is **omitted** — rows have *different* total lengths, and lowercase runs simply sit between match states. **A3M rows of unequal length are correct.** Do not "fix" them.
3. **A3M → A2M is a pure function**: walk all rows in parallel over match states; at each inter-match gap, let `m` = the maximum lowercase run length across rows; pad every shorter row's run to `m` with `.`. **A2M → A3M** is the inverse: drop all `.`.
4. **Case is data.** Never `toUpperCase()` an A2M/A3M row. The model stores the original string plus a per-row `Uint8Array` of column states (`MATCH | INSERT`) so the renderer can grey-out or collapse insert columns and the coordinate map (§6) can project correctly.
5. **Gap-character identity is data.** `-` and `.` are *not* interchangeable. The model keeps them distinct for A2M/A3M/Stockholm-derived data; for every other format both are normalised to `-` and `metadata.originalGapChar` records what came in.
6. On import, offer **"View as match columns only"** (drop insert columns → a plain aligned FASTA of length = match count). This is a *view*, and it must be reversible: never overwrite the original rows.
7. On **export to any non-A2M format**, the insert columns must be resolved explicitly — either dropped (match-only) or converted to ordinary aligned columns via the A3M→A2M padding step. Prompt for which; never pick silently.
8. HHsuite-style A3M files carry a leading `#` command line before the first `>`. Preserve it in `metadata.a3m.header` and re-emit it.

### 12.3 Phylip — strict vs relaxed, interleaved vs sequential

Header line: optional leading whitespace, then two integers — `ntax` and `nchar` — e.g. `   4   120`. Both are authoritative and must be validated against what is parsed; a mismatch is an error the user sees, not a silent truncation.

**Strict vs relaxed names:**

| Variant | Name field | Detection |
|---|---|---|
| **Strict** (PHYLIP 3.x) | **exactly the first 10 characters** of the line, space-padded, and **may itself contain spaces**. Sequence data begins at column 11. | Default assumption when char 11 onward is residue-like for *every* first-block line **and** at least one name contains an internal space or is exactly 10 non-space chars. |
| **Relaxed** (RAxML/PhyML) | first whitespace-delimited token, any length; one or more spaces then the sequence. | When any name is longer than 10 chars, or every line has a clean whitespace split with a token ≤ 10 chars and no internal-space ambiguity. |

**Decide once, per file, before parsing any sequence data**, using the whole first block — not per line. Expose the decision in the import dialog with a preview of the parsed names so the user can flip it. Names are the join key for annotations and structures; getting them wrong is worse than failing to parse.

**Interleaved vs sequential detection:**

1. Parse the first block (the `ntax` lines after the header) under the chosen name convention. Let `w` = residues on the first data line.
2. If `w === nchar` → **sequential** is possible. If `w < nchar` → it is **interleaved** (or sequential with wrapping — see 4).
3. If there is a blank line followed by exactly `ntax` more lines **without** name fields, it is **interleaved**: subsequent blocks are continuations, in the same row order, with no names.
4. If subsequent lines continue *one* sequence until `nchar` residues are accumulated and only then start the next name, it is **sequential**.
5. Ambiguous 2-sequence files: prefer **interleaved** (the PHYLIP default) and warn.

Other rules: `.` may appear as a match-to-first-sequence character in some dialects — if `metadata.phylip.matchFirst` is detected, expand it. `?` is missing data, not a gap; preserve it. **On write, emit relaxed interleaved by default** (RAxML/IQ-TREE compatible, no name truncation), with a strict-10 option that truncates and **de-duplicates** names by appending `_1`, `_2`… and reports every rename. Round-trip losses to document: original name spacing, and any names > 10 chars in strict mode.

### 12.4 Accession fetch

All of these are read-only GETs to CORS-clean public endpoints, called **directly from the browser — no proxy**. Accession fetch is opt-in per action; nothing is fetched automatically on paste.

| Source | Endpoint | Returns | Limits & rules |
|---|---|---|---|
| **UniProt** | `https://rest.uniprot.org/uniprotkb/{acc}.fasta` (also `.json`, `.txt`, `.gff`) | FASTA / JSON | `Access-Control-Allow-Origin: *`, guaranteed (UniProt's own site is a browser SPA on this API). No key. Large searches paginate via the `Link` response header, which **is** readable cross-origin. Data is **CC-BY-4.0** — the attribution line ships in the UI. |
| **NCBI E-utilities** | `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=protein&id={acc}&rettype=fasta&retmode=text&tool=msa-alignment-workbench&email={contact}` | FASTA text | **Always send `tool=` and `email=`** — it is NCBI usage policy, and the same locally-stored contact address as EBI (§8.3). **Rate limit: 3 requests/second without a key** — enforce a 350 ms client-side spacing and never parallelise. **Never ship an `api_key`** in client JS: it raises the limit to 10 req/s but a public key gets abused and revoked. If a user needs the higher limit, that is a proxy, and a proxy is out of scope. |
| **Ensembl** | `https://rest.ensembl.org/sequence/id/{id}?content-type=text/x-fasta` | FASTA | `ACAO: *`, documented as the recommended browser access method. **You must set `content-type` (query param or `Accept` header) or you get JSON.** Rate limit ~15 req/s with `X-RateLimit-*` response headers — read them and back off; honour `Retry-After` on 429. Ensembl and Ensembl Genomes are **separate hosts**. |
| **EBI Dbfetch / Proteins API** | `https://www.ebi.ac.uk/proteins/api/proteins/{acc}` | JSON | CORS-enabled (drives EBI's own Nightingale components). Used mainly for features (§10), not raw sequence. |

**One live gotcha to code around: the NCBI CORS status is contested.** A live `curl` check during technical research showed `Access-Control-Allow-Origin: *` on E-utilities; a second research pass reported no CORS headers. **Do not assume.** Implement `fetchAccession()` so a CORS failure is indistinguishable from any other network failure at the call site: a rejected `fetch()` with a `TypeError` and no status is treated as *"NCBI could not be reached from the browser"*, and the UI offers the two real workarounds — paste the FASTA directly, or use the UniProt/Ensembl route. Never retry a CORS failure; it will never succeed. Cache successful lookups in `sessionStorage` keyed by `{source}:{acc}`.

**Accession sniffing** (used both here and by the structure fast path in §14): apply in order and stop at the first match.

| Pattern | Source |
|---|---|
| `^[OPQ][0-9][A-Z0-9]{3}[0-9]$` or `^[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2}$` | UniProtKB accession |
| `^(sp\|tr)\|([A-Z0-9]+)\|` in a FASTA header | UniProtKB (take group 2) |
| `^(NP_\|XP_\|YP_\|WP_\|NM_\|XM_\|NR_\|NC_\|NG_)\d+(\.\d+)?$` | NCBI RefSeq |
| `^[A-Z]{1,3}\d{5,8}(\.\d+)?$` | GenBank/EMBL/DDBJ |
| `^ENS[A-Z]*[TGP]\d{11}(\.\d+)?$` | Ensembl |
| `^[0-9][A-Za-z0-9]{3}(_[A-Za-z0-9]+)?$` | PDB entry (+ chain) |

Paste-a-list is a first-class input: a textarea of accessions, one per line, fetched **serially** with the per-source spacing above, with per-line success/failure reported in a table and partial results kept.

### 12.5 The project format

One file, one JSON document, self-contained and portable: `<name>.msaproj.json`. Everything needed to reconstruct the exact view — data, styling, annotations, tracks, tree, view state, provenance. `JSON.stringify` / `JSON.parse`, no dependencies. Optional gzip via `fflate` (MIT) for large alignments, written as `.msaproj.json.gz` and sniffed on read by the gzip magic bytes `1f 8b`.

**Rules:** sequences are stored as **strings, not typed arrays** (typed arrays, `Map` and `Set` do not survive `JSON.stringify` — every one of those must be reconstructed on load, never serialised raw). Everything binary — embedded fonts, structure coordinate files — is base64 in a `blobs` dictionary and referenced by key. Annotation coordinates are stored in **ungapped sequence space** and projected on load through the coordinate map (§6), so a project file survives being re-aligned.

```jsonc
{
  "schemaVersion": 1,                          // integer, monotonic. REQUIRED. First key.
  "kind": "msa-alignment-workbench-project",   // magic string; reject anything else
  "app":  { "name": "MSA Alignment Workbench", "version": "1.2.0", "build": "2026-07-23T10:11:12Z" },
  "meta": { "title": "Globin family", "created": "…", "modified": "…", "notes": "" },

  "alphabet": {
    "id": "protein",                           // 'protein' | 'dna' | 'rna'
    "autoDetected": true, "userOverride": false,
    "gapChars": ["-", "."], "caseSignificant": false   // true only for A2M/A3M-derived data
  },

  "sequences": [                               // UNGAPPED source records — the ground truth
    { "uid": "s0",                             // stable internal id; all refs below use uid
      "id": "HBA_HUMAN", "description": "Hemoglobin subunit alpha",
      "seq": "MVLSPADKTNVKAAW…",                // ungapped, original case preserved
      "source": { "type": "uniprot", "accession": "P69905", "fetchedAt": "…", "license": "CC-BY-4.0" },
      "sha256": "…" }                          // of the ungapped uppercase sequence; feeds provenance
  ],

  "alignment": {
    "length": 154,
    "rows": [ { "uid": "s0", "gapped": "MVLSPADKTNV--KAAW…" } ],   // aligned strings, row order = display order
    "columnStates": null,                      // null, or base64 Uint8Array (MATCH|INSERT) for A2M/A3M
    "hidden": { "columns": [[40,58]], "rows": ["s7"] },            // inclusive ranges
    "editHistory": []                          // optional compact op log for undo across sessions
  },

  "styling": {
    "colorScheme": "clustalx",                 // id from §11
    "colorSchemeParams": { "conservationThreshold": 0.6 },
    "propertyOverlay": { "id": "charge", "pH": 7.4, "pKaSet": "emboss", "colormap": "RdBu", "clamp": [-1, 1] },
    "groups": [ { "name": "alpha", "uids": ["s0","s1"], "color": "#3b7dd8", "scheme": "zappo" } ],
    "font": { "grid": "\"Roboto Mono\", \"DejaVu Sans Mono\", monospace", "sizePt": 7 },
    "cellSize": { "w": 10, "h": 14 }, "wrapWidth": 60, "showRuler": true, "darkMode": false,
    "cvdSimulation": "none"                    // 'none'|'protanopia'|'deuteranopia'|'tritanopia'
  },

  "annotations": [
    { "id": "a1", "category": "active-site", "label": "His F8", "color": "#d94f3d",
      "scope": "residue",                      // 'residue' | 'row-range' | 'column-range' | 'paired'
      "uid": "s0", "start": 87, "end": 87,     // UNGAPPED, 0-based, end-inclusive
      "partner": null,                         // {uid,pos} for disulfides/crosslinks
      "strand": null, "description": "", "evidence": "UniProt P69905 ft_binding",
      "source": "imported" }                   // 'imported' | 'user'
  ],
  "annotationCategories": [ { "id": "active-site", "label": "Active site", "color": "#d94f3d", "visible": true } ],

  "tracks": [                                  // computed or user-supplied numeric/graph rows
    { "id": "t1", "type": "numeric", "label": "ΔΔG (kcal/mol)", "space": "column",
      "values": [0.1, null, 2.4], "colormap": "viridis", "height": 40, "visible": true }
  ],

  "tree": { "newick": "((HBA_HUMAN:0.02,…);", "method": "nj", "distance": "kimura",
            "rooted": false, "source": "computed", "linkedOrdering": true },

  "view": { "scrollColumn": 0, "scrollRow": 0, "zoom": 1.0, "selection": { "columns": [[10,25]], "uids": ["s0"] },
            "activePanel": "structure", "figureRegions": [ { "name": "Panel A", "columns": [40,92] } ] },

  "structures": [                              // §14 — models are cached, not re-fetched
    { "uid": "s0", "source": "afdb", "id": "AF-P69905-F1", "version": "v6",
      "plddtScale": 100, "meanPlddt": 98.1, "license": "CC-BY-4.0",
      "blobKey": "struct_s0" }                 // → blobs['struct_s0'] = base64 PDB/mmCIF
  ],

  "provenance": {                              // §13.7 reads this to write the Methods text
    "steps": [
      { "op": "import", "at": "…", "format": "fasta", "filename": "globins.fasta",
        "nSequences": 12, "sha256": "…" },
      { "op": "align", "at": "…", "engine": "ebi:clustalo", "engineVersion": "clustalo 1.2.4",
        "params": { "stype": "protein", "outfmt": "fa", "iterations": 1 },
        "jobId": "clustalo-R20260723-134501-0912-8871234-p1m",
        "inputSha256": ["…"], "wallMs": 41230 },
      { "op": "trim", "at": "…", "method": "gap-threshold", "params": { "maxGapFraction": 0.5 },
        "columnsRemoved": 31 },
      { "op": "tree", "at": "…", "method": "nj", "distance": "kimura" }
    ]
  },

  "blobs": { "struct_s0": "data:chemical/x-pdb;base64,…" }
}
```

**Migration policy — non-negotiable:**

1. `schemaVersion` is an **integer** and the **first key** in the document, so a truncated or streamed file can still be identified.
2. **Bump on any breaking change**: a removed field, a renamed field, or a *changed meaning* of an existing field. **Do not bump for purely additive optional fields** — a v1 reader must tolerate unknown keys by ignoring them, and a v1 writer must not emit fields it cannot read back.
3. Migrations live in `io/project/migrations.ts` as an array of **pure functions** `(doc) => doc`, indexed by source version: `migrations[1]` takes v1 → v2. Loading runs them **in sequence** from `doc.schemaVersion` to `CURRENT`. Never write a migration that branches on `app.version` — only on `schemaVersion`.
4. Every migration must be **total**: given any valid document of version *n*, it produces a valid document of version *n+1*, filling new required fields with explicit defaults. Each ships with a fixture file in `io/project/__fixtures__/v<n>.msaproj.json` and a test asserting the migrated document validates and renders.
5. **A newer file in an older app is a hard stop.** If `doc.schemaVersion > CURRENT`, refuse to load and say: *"This project was saved by a newer version of MSA Alignment Workbench (format v{n}; this build reads up to v{CURRENT}). Open it at <URL> or export from the newer version as FASTA + GFF3."* Never partially load — a half-understood project silently loses the user's annotations.
6. **Validate before hydrating.** Check `kind`, `schemaVersion`, that every `alignment.rows[].uid` resolves in `sequences`, that all `alignment.rows[].gapped` have equal length, and that `stripGaps(gapped) === seq` per row. On failure, report the *specific* broken invariant and offer "import sequences only" as a salvage path.
7. Downgrade is **not** supported. The escape hatch is always: export FASTA + GFF3 + Newick + SVG.

---

## 13. Export & the Figure Studio

Export is not a feature bolted on at the end; it is the reason the renderer is SVG-first (§1). The screen representation and the export representation are **the same DOM**, so what the user sees is exactly what lands in the file. Everything here is client-side and dependency-light.

### 13.1 The export matrix

| Output | Format | Path | Lite | App | Primary use |
|---|---|---|---|---|---|
| **Editable vector figure** | `.svg` | `XMLSerializer` → `Blob` | ✔ | ✔ | **The flagship.** Illustrator / Inkscape / Affinity. |
| **Hi-DPI raster** | `.png` | SVG → `Image` → `<canvas>` at DPI scale | ✔ | ✔ | Slides, preprints, quick sharing. |
| **Vector PDF** | `.pdf` | `svg2pdf.js` + `jsPDF` | — | ✔ | Journal submission, multi-page wrapped figures. |
| **Alignment** | FASTA, aligned FASTA, Clustal, A2M/A3M, Phylip, Stockholm, NEXUS, MSF, Selex | §12 serializers | FASTA + Clustal | all | Downstream tools. |
| **Consensus / degapped** | FASTA | derived, then §12 | ✔ | ✔ | Primer design, BLAST. |
| **Annotations** | GFF3, BED, project JSON | §10 + §12 | JSON | all | Genome browsers, pipelines. |
| **Per-column metrics** | CSV, TSV | §13.6 | ✔ | ✔ | Stats, plotting, supplementary tables. |
| **Per-sequence metrics** | CSV, TSV | §13.6 | ✔ | ✔ | Supplementary tables. |
| **Identity / distance matrix** | CSV, TSV | §13.6 | — | ✔ | Supplementary tables. |
| **Tree** | Newick | §12 | — | ✔ | iTOL, FigTree. |
| **Structure** | PDB (`.pdb`), mmCIF (`.cif`) | §13.5 | ✔ (fetched model) | ✔ (+ superposed) | PyMOL, ChimeraX. |
| **Project** | `.msaproj.json` (+ `.gz`) | §12.5 | ✔ | ✔ | Save / resume / share. |
| **Methods & caption** | `.md`, `.txt`, clipboard | §13.7 | ✔ | ✔ | The paper. |

### 13.2 SVG — the fidelity rules

A serialized SVG that looks right in the browser and wrong in Illustrator is a bug, not a limitation. These seven rules are why it looks right in both. All of them are applied by one function, `serializeFigureSvg(svgEl, opts): string`, which operates on a **deep clone** — never mutate the live DOM.

1. **Inline every style.** CSS from an external or `<head>` stylesheet is *not* carried by `XMLSerializer`; the file opens unstyled. Two acceptable strategies, and you must pick per-attribute, not per-file:
   - **Preferred: a single injected `<style>` block.** Collect the app's figure CSS rules (a dedicated `figure.css` whose selectors only ever use classes we control) and inject the whole text as a `<style type="text/css">` child of `<svg>`, wrapped in `<![CDATA[ … ]]>`. Small files, and class names stay meaningful in Illustrator's layer list.
   - **Fallback for anything computed at runtime** (property-overlay fills, per-cell colours): write them as **presentation attributes** (`fill="#d94f3d"`, not `style="fill:…"`). Presentation attributes are what Illustrator and Inkscape map cleanly onto their own fill/stroke model; inline `style=""` survives but is more brittle across round-trips.
   - Do **not** blanket-apply `getComputedStyle()` to every node — it produces hundreds of irrelevant properties per element and inflates the file by an order of magnitude.
2. **Keep `<text>` as text. Never convert glyphs to paths.** This is the entire point: an editable figure means the reviewer's "change HBA_HUMAN to Hb α" is a text edit, not a redraw. There must be no "outline text" option, because offering it invites its use.
3. **Fonts: prefer a safe stack, offer embedding, and warn honestly.** `@font-face` with a base64 WOFF2 inside the SVG makes it render correctly **in browsers** — but **Illustrator and Inkscape do not honour data-URI `@font-face`**; they substitute a system font and the glyph grid shifts. Therefore:
   - The **default** figure fonts are stacks that exist on Windows, macOS and Linux: grid = `"Roboto Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace`; labels = `"Helvetica Neue", Helvetica, Arial, sans-serif`.
   - "Embed fonts" is an **off-by-default** toggle whose tooltip states plainly: *"Guarantees identical rendering in browsers. Illustrator and Inkscape will still substitute a local font."*
   - Record the exact `font-family` string in the export manifest and in the Methods stub.
4. **Position glyphs with a per-character `x` list, not letter-spacing.** SVG `<text>` accepts a space-separated list of `x` values, one per character. Emit **one `<text>` per row per wrap block**, with `xml:space="preserve"` and `x="12 22 32 42 …"`. This keeps each row a single editable string *and* pins every residue to its exact column centre, independent of the renderer's font metrics. Never rely on `letter-spacing` (rounds differently in every renderer) or `textLength` (distorts glyphs). Pair with `text-anchor="middle"` and `dominant-baseline="central"`, and also emit an explicit `dy` — `dominant-baseline` support in Illustrator is unreliable.
5. **Run-length-merge the cell backgrounds.** One `<rect>` per residue is the naive approach and produces 100 k+ nodes for a modest alignment. Merge horizontally adjacent cells with identical fill into a single `<rect>`, and omit any rect whose fill equals the row/figure background. Typical saving is 5–20×. **Hard cap the export at 200 000 elements**; above it, refuse and offer column cropping or the PNG path, with the actual node count shown.
6. **Inline every raster as a data URI.** Any `<image>` (logo glyph atlases, a PAE heatmap, a structure snapshot) must be converted to `data:image/png;base64,…` before serialization. An external `href` produces a broken image in every other application and taints the canvas in the PNG path (§13.3).
7. **Emit a well-formed standalone document.** On the cloned root, set `xmlns="http://www.w3.org/2000/svg"` and `xmlns:xlink="http://www.w3.org/1999/xlink"`, an explicit `viewBox`, and **explicit `width` and `height` in physical units** (`width="183mm"`), because percentage or unitless dimensions make Illustrator guess the artboard. Prepend `<?xml version="1.0" encoding="UTF-8" standalone="no"?>`. Serialize to a `Blob` of type `image/svg+xml;charset=utf-8`.

Also: strip interaction-only artifacts before serializing — hover highlights, focus rings, the virtualization spacer, `pointer-events`, `data-*` attributes, `<title>`/`<desc>` used for tooltips (keep a single top-level `<title>` and `<desc>` describing the figure), and any element with `class="no-export"`. Group output semantically — `<g id="glyphs">`, `<g id="overlays">`, `<g id="tracks">`, `<g id="annotations">`, `<g id="ruler">` — so Illustrator's layer panel is usable. **Because the renderer is virtualized, re-render the full requested range off-screen before cloning**; serializing the live scrolled DOM exports only what is on screen. This is the single most common way an SVG export silently comes out wrong.

### 13.3 PNG — DPI, fonts, tainting, and the size wall

```ts
async function exportPng(svgEl: SVGSVGElement, targetDpi = 300): Promise<Blob> {
  await document.fonts.ready;                          // (1) or text rasterizes in a fallback face
  const svgText = serializeFigureSvg(svgEl, { inlineImages: true });   // (2) same fidelity pipeline
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  const img = new Image();
  img.decoding = 'sync';
  await new Promise((ok, err) => { img.onload = ok; img.onerror = err; img.src = url; });

  const scale = targetDpi / 96;                        // (3) CSS px are 96/inch, by definition
  const canvas = document.createElement('canvas');
  canvas.width  = Math.round(cssWidth  * scale);
  canvas.height = Math.round(cssHeight * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = opts.background ?? '#ffffff';        // (4) PNG alpha ≠ white in Word/PowerPoint
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  return await new Promise(r => canvas.toBlob(b => r(b!), 'image/png'));
}
```

**`scale = targetDPI / 96`.** CSS defines 1 px = 1/96 inch, so:

| Target | Scale | Use |
|---|---|---|
| 96 dpi | 1.0 | screen |
| 150 dpi | 1.5625 | draft |
| **300 dpi** | **3.125** | **journal minimum for halftone/colour — the default** |
| 600 dpi | 6.25 | line art, small text |
| 1200 dpi | 12.5 | line art at journal maximum; almost always hits the size wall |

**`await document.fonts.ready` before drawing.** Without it, the SVG is rasterized while the webfont is still loading and every label falls back to a different face at different metrics. This is silent — the PNG simply looks wrong.

**Canvas tainting.** Any cross-origin resource referenced by the SVG — a font, an `<image>` href, an AlphaFold PAE PNG — taints the canvas, and `toBlob()` then throws `SecurityError`. The rule that prevents it is rule 6 of §13.2: **everything is inlined as a data URI before rasterization, always, with no opt-out on the PNG path.** Catch `SecurityError` explicitly and report *"An external image could not be embedded"* rather than a generic failure. Note also that `<foreignObject>` frequently fails to rasterize at all — **the renderer must never emit `foreignObject`**; all text is real SVG `<text>`.

**The size wall.** Browsers cap canvas dimensions and total area. Treat **16 384 px per side** and **268 435 456 px² (≈2²⁸) total area** as the portable ceiling; Safari (especially iOS) is lower. A 200-column × 40-row alignment at 10 px/cell is 2000 × 560 CSS px — at 600 dpi that is 12 500 × 3 500, fine; at 1200 dpi it is 25 000 px wide and **fails**. Handle it deterministically, in this order:

1. Compute `maxScale = min(16384/w, 16384/h, sqrt(2.68e8/(w*h)))`.
2. If `scale > maxScale`, offer **"Reduce to N dpi"** (the largest standard step that fits) as the default action.
3. If the user insists on the requested DPI, **tile**: render ⌈scale/maxScale⌉ tiles of ≤ 8192 px per side by re-serializing the SVG with a shifted `viewBox` per tile, and emit a ZIP of `figure_r{row}c{col}.png` plus a `manifest.json` giving each tile's pixel offset and physical size.
4. Always steer wrapped, tall figures to **vector PDF** instead — it has no raster size limit.

### 13.4 PDF — vector, via `svg2pdf.js` + `jsPDF`

```ts
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';                                   // augments jsPDF with .svg()
const doc = new jsPDF({ unit: 'mm', format: [widthMm, heightMm], orientation: 'landscape' });
await doc.svg(svgEl, { x: 0, y: 0, width: widthMm, height: heightMm });
doc.save('figure.pdf');
```

Both MIT (`svg2pdf.js` 2.7.x, `jsPDF` 3.x); `svg2pdf` 2.x works against upstream `jsPDF` with no fork. Text stays text — the PDF is editable and searchable.

**Fonts are the gotcha.** jsPDF ships only the 14 PDF core fonts (Helvetica, Times, Courier, Symbol, ZapfDingbats). **Any other family must be embedded** via `doc.addFileToVFS(name, base64Ttf)` + `doc.addFont(name, family, style)` **before** calling `doc.svg()`, or the text falls back to a core font with different metrics and every label shifts out of its column. Two supported modes, and the UI must make the choice explicit:

- **Core-font mode (default):** the figure is re-rendered with `Courier`/`Helvetica`, which are metric-guaranteed. Zero embedding, smallest file, always correct.
- **Embedded mode:** ship a base64 TTF of the chosen grid font in the bundle (lazily imported — a TTF is hundreds of KB) and register it. Required if the user selected a non-core family.

Other limits to state in the UI: filters, some gradients/patterns, and `foreignObject` are partially or not supported (we emit none of them); glyph-dense alignments produce large PDFs — the 200 000-element cap applies here too. Wrapped figures export as **multi-page** PDFs, one wrap block group per page, with a repeated ruler and row labels on each page.

`window.print()` with a print stylesheet is kept as a **zero-dependency fallback only** — it is vector, but page breaks, margins and scaling are the browser's decision, not ours. `jsPDF + html2canvas` **rasterizes** and is never used for figures.

### 13.5 Sequence, annotation, data and structure export

**Sequence formats** reuse the §12 serializers verbatim — there is no second code path. The export dialog exposes, in this order: format · which rows (all / visible / selected / current figure region) · which columns (all / visible / selected range) · gapped or degapped · line wrap width · name handling (full / truncate to *n* / sanitised for Phylip-strict, with a rename report). **Hidden rows and hidden columns are respected by default** and the dialog says so explicitly — silently exporting hidden data is the classic way a figure and its underlying file disagree.

**Annotations** export as GFF3 or BED with the coordinate reconciliation of §10 (GFF3 = 1-based inclusive; BED = 0-based half-open), and a mandatory choice of coordinate space: **sequence coordinates** (ungapped, per-record — the useful default) or **alignment-column coordinates** (with `seqid = alignment`). Features that cannot be mapped are listed, not dropped silently. Project JSON is the lossless option and the dialog says which fields GFF3/BED cannot carry (category colour, paired-bond partners, per-row vs column scope, evidence).

**Structures** export as the fetched model text, verbatim, with provenance prepended as `REMARK` lines (source, identifier, version, mean pLDDT, `plddtScale`, and the **CC-BY-4.0 attribution required by AlphaFold DB and ESM Atlas**). After a superposition (§14), also offer the **transformed** coordinates — apply the 4×4 matrix and write the moved model — plus the transform itself as a small JSON sidecar `{ rmsd, nAtoms, columns, matrix }`. Prefer mmCIF when the model came as mmCIF; only downgrade to PDB when a downstream tool needs it, and warn on entries too large for the legacy format.

### 13.6 Data export — CSV/TSV of per-column and per-sequence metrics

One writer, `toDelimited(rows, {sep})`, with RFC-4180 quoting (quote a field containing the separator, `"`, `\n`, or leading/trailing space; escape `"` as `""`), `\n` line endings, and a **UTF-8 BOM only when the user picks "for Excel"** (Excel misreads UTF-8 without it; everything else misreads it with it). Numbers are written with a fixed 6 significant digits; missing values are empty, never `NaN` or `null`.

**Per-column table** (`<name>_columns.csv`) — one row per alignment column:

`column` (1-based) · `refPosition` (ungapped position in the chosen reference row, or empty) · `consensus` · `consensusFraction` · `occupancy` · `gapFraction` · `entropyBits` · `jsd` · `sumOfPairs` · `percentIdentity` · `nDistinctResidues` · `mostFrequent` · `mostFrequentCount` · then one column per residue count (`n_A`, `n_C`, …) · then one column per active property overlay (`mean_charge_pH7.4`, `mean_kd`, …).

**Per-sequence table** (`<name>_sequences.csv`): `id` · `description` · `ungappedLength` · `alignedLength` · `gapCount` · `gapFraction` · `percentIdentityToReference` · `molecularWeight` · `pI` · `netCharge_pH<x>` · `gravy` · `source.accession`.

**Matrix export** (`<name>_pim.csv`): a square labelled matrix, the same numbers as the heatmap, with the identity definition written into the first cell (e.g. `# PID = identities / aligned columns excluding positions gapped in both`) — because "% identity" is ambiguous and an unlabelled matrix is uncitable.

Every data export begins with `#`-prefixed comment lines carrying the provenance one-liner (§13.7) and the app version. They are ignorable by every parser and they make an orphaned CSV self-describing.

### 13.7 The download primitive

```ts
export function download(data: BlobPart | BlobPart[], filename: string, mime: string) {
  const blob = data instanceof Blob ? data : new Blob(Array.isArray(data) ? data : [data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename, rel: 'noopener' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);   // revoke, but not before the download starts
}
```

Use `Blob`, never a giant `data:` URL — data URLs have length limits and blow the string heap on large exports. **Revoke the object URL**, but on a timer, not synchronously: revoking immediately after `click()` cancels the download in some Chromium versions. 60 s is safe. Some mobile and in-app browsers ignore `download` and navigate instead — feature-detect `'download' in a` and, when absent, open the blob in a new tab with an explanatory toast. No `FileSaver.js`: it solves browsers we no longer support.

**File System Access API — Chromium-only progressive enhancement, feature-detected, never assumed:**

```ts
if ('showSaveFilePicker' in window) {
  const handle = await window.showSaveFilePicker({
    suggestedName: 'project.msaproj.json',
    types: [{ description: 'MSA Workbench project', accept: { 'application/json': ['.msaproj.json'] } }],
  });
  const w = await handle.createWritable(); await w.write(blob); await w.close();
  projectFileHandle = handle;        // enables true Save (Ctrl+S) back to the same file
} else { download(blob, name, mime); }
```

Its real value is **Save vs Save As** on the project file — re-saving to the same handle instead of accumulating `project (3).json` in Downloads. Requires a secure context and a user gesture. Firefox and Safari fall back to the `download()` path, and the Save button must relabel itself accordingly rather than pretending.

### 13.8 Figure Studio

A dedicated mode, not a dialog. It renders the same SVG the main view renders, at figure geometry rather than viewport geometry, with a live preview at true physical size and a persistent "what will be exported" outline. Every control writes into `styling` + `view.figureRegions` in the project file (§12.5), so a figure is reproducible and shareable, not a one-off.

**Journal presets.** Presets set page width, max height, DPI floor, font family and point size. They are pure configuration — **never reproduce a journal's logo, template or branding.** Verify against the target journal's current author guide before submission; the preset is a starting point.

| Preset | Single col | 1.5 col | Double col | Max height | Min raster DPI | Line-art DPI | Font |
|---|---|---|---|---|---|---|---|
| Nature | 89 mm | 120 mm | 183 mm | 247 mm | 300 | 600–1200 | Helvetica/Arial, 5–7 pt |
| Science | 55 mm | 120 mm | 173 mm | 227 mm | 300 | 600 | Helvetica/Arial, ≥ 6 pt |
| Cell | 85 mm | 114 mm | 174 mm | 235 mm | 300 | 1000 | Arial, 6–8 pt |
| Elsevier (generic) | 90 mm | 140 mm | 190 mm | 240 mm | 300 | 1000 | Arial, 7–9 pt |
| PLOS | 83 mm | — | 173 mm | 233 mm | 300 | 600 | Arial/Times, 8–12 pt |
| Poster / slide | 254 mm (10 in) | — | 338 mm | 190 mm | 150 | 300 | any, ≥ 14 pt |
| Screen / web | 1200 px | — | 1600 px | — | 96 | 96 | any |

Selecting a preset **fixes the physical width** and then solves for the cell width: `cellW = (pageWidth − labelGutter − rulerGutter) / wrapWidth`. If the resulting glyph would fall below the preset's minimum point size, the studio refuses silently-bad output and offers the three real fixes: reduce the column range, increase wrap count (more rows of blocks), or switch to a block/no-letter rendering mode.

**Figure regions and cropping.** Named column windows (`view.figureRegions`) each export as a separate panel — `Panel A: 40–92`, `Panel B: 210–255` — either as separate files or composited into one SVG with panel labels and a configurable gutter. A region is a *view*, never a data edit: the underlying alignment is untouched, and the region boundaries are recorded in provenance so the caption can say which columns are shown.

**Subset and range selection.** Rows: all / visible / selected / by group / by clade (click a tree node) / top-*n* by identity to a reference. Columns: all / visible / selected range / current region / **non-gap-only** (occupancy ≥ threshold). Both feed the same `{rows, columns}` export spec that the sequence-format writers use (§13.5), so the figure and the exported alignment always agree.

**Wrap width, fonts, spacing.** Wrap width in columns (default 60, presets may override), inter-block gap, row label width and truncation, ruler interval (default every 10 columns, tick every 5), optional per-row start/end residue numbers in ungapped coordinates (from the coordinate map, §6), and the two font stacks of §13.2 with independent point sizes for grid, labels, ruler and annotations.

**Draggable annotations.** A layer of movable SVG groups above the grid: brackets, arrows, residue callout labels, secondary-structure cartoons, boxes, and free text. Each is anchored to an **alignment column (and optionally a row)**, not to a pixel — so changing wrap width, cropping, or switching presets moves the annotation with its residue instead of stranding it. Dragging adjusts an offset from the anchor; snapping to column centres and to row baselines is on by default with a modifier to override. They serialize into `annotations` with `scope: 'figure'` and export as ordinary `<g>` elements in `<g id="annotations">`, fully editable downstream.

**Colour-blind-safe palettes + the CVD simulator.** The palette rules themselves are §11; the studio's job is verification and enforcement. Ship the standard schemes (ClustalX, Zappo, Taylor, hydrophobicity, nucleotide, percent-identity, conservation) **plus** CVD-safe variants, and mark each scheme in the picker with a computed **safe / risky** badge based on the minimum perceptual distance between its colours under each simulation.

The simulator is a **fixed 3×3 linear transform applied in linear-light RGB**, run as a post-process. In the browser, implement it as an SVG `<filter>` with `<feColorMatrix type="matrix">` toggled on the figure root (it composes with the existing render, costs nothing, and can be captured or excluded at export). Do **not** bake it into exported files by default — simulation is a checking tool; exporting a simulated figure would be a mistake. Offer "export simulation" only as an explicitly-named side artifact (`figure_deuteranopia.png`).

Pipeline per pixel: sRGB → linearize → 3×3 matrix → clamp to [0,1] → re-encode.

```
linearize: c_lin = c ≤ 0.04045 ? c/12.92 : ((c + 0.055)/1.055)^2.4
encode:    c     = c_lin ≤ 0.0031308 ? 12.92·c_lin : 1.055·c_lin^(1/2.4) − 0.055
```

**Dichromat matrices (Viénot–Brettel–Mollon 1999 for protan/deutan, Brettel 1997 for tritan) — the shipped defaults, applied in linear RGB:**

| Type | Matrix (row-major) |
|---|---|
| **Protanopia** | `[ 0.170556, 0.829443, 0.000000 ; 0.170556, 0.829443, 0.000000 ; −0.004517, 0.004517, 1.000000 ]` |
| **Deuteranopia** | `[ 0.330660, 0.669340, 0.000000 ; 0.330660, 0.669340, 0.000000 ; −0.027855, 0.027855, 1.000000 ]` |
| **Tritanopia** | `[ 1.000000, 0.127399, −0.127399 ; 0.000000, 0.873909, 0.126091 ; 0.000000, 0.873909, 0.126091 ]` |

For a **severity slider** (anomalous trichromacy rather than full dichromacy), use the Machado–Oliveira–Fernandes 2009 family at severity 1.0 and interpolate toward the identity matrix for lower severities:

| Type (severity 1.0) | Matrix (row-major) |
|---|---|
| Protanomaly → protanopia | `[ 0.152286, 1.052583, −0.204868 ; 0.114503, 0.786281, 0.099216 ; −0.003882, −0.048116, 1.051998 ]` |
| Deuteranomaly → deuteranopia | `[ 0.367322, 0.860646, −0.227968 ; 0.280085, 0.672501, 0.047413 ; −0.011820, 0.042940, 0.968881 ]` |
| Tritanomaly → tritanopia | `[ 1.255528, −0.076749, −0.178779 ; −0.078411, 0.930809, 0.147602 ; 0.004733, 0.691367, 0.303900 ]` |

Beyond colour: the studio also offers **redundant encoding** — a pattern/hatch or a bold-vs-regular weight keyed to the same variable as the colour — because a figure that only survives with colour vision is a figure that fails in a photocopy. Prompt for it whenever a scheme is badged *risky*.

**Dark mode.** A full second theme for the studio, with the same LUTs remapped for a dark background (§11) and, crucially, an **export-background control that is independent of the UI theme**: working in dark mode must never produce a black-background figure by accident. Default export background is white; `transparent` is offered with a warning that PowerPoint and Word render PNG alpha as white anyway.

### 13.9 The Methods & caption generator

Deterministically templated from `provenance.steps` (§12.5). No AI, no network — the AI hook of §16 may later *polish phrasing*, but it must never be the source of a fact. Every number in the output traces to a recorded step; if a step was not recorded, the corresponding sentence is omitted rather than guessed, and a visible "(alignment engine not recorded)" placeholder is emitted so the gap is obvious in review rather than invisible.

**Methods template:**

> Sequences (n = `{sequences.length}`; `{sourceSummary}`) were aligned with **`{engineName}` `{engineVersion}`** `{paramsPhrase}`\
> `{trimPhrase}` `{treePhrase}`\
> The alignment was visualised and figures were produced with MSA Alignment Workbench `{app.version}` (`{repoUrl}`), coloured by `{colorSchemeLabel}``{overlayPhrase}`. `{structurePhrase}`\
> `{attributionPhrase}`

Rendered example:

> Sequences (n = 12; retrieved from UniProtKB) were aligned with **Clustal Omega 1.2.4** (EMBL-EBI Job Dispatcher; `stype=protein`, `iterations=1`). Columns with more than 50 % gaps were removed (31 of 185 columns). A neighbour-joining tree was built from Kimura-corrected distances. The alignment was visualised and figures were produced with MSA Alignment Workbench 1.2.0 (https://…), coloured by percent identity with a net-charge overlay at pH 7.4 (EMBOSS pKa set). Structures were retrieved from AlphaFold DB v6 (AF-P69905-F1, mean pLDDT 98.1) and superposed over the 96 alignment columns shown (Cα RMSD 1.24 Å; residues with pLDDT < 70 excluded). Protein sequence and structure data are used under CC-BY-4.0 (UniProt; AlphaFold DB).

**Caption template:**

> **Figure `{n}`.** Multiple sequence alignment of `{title}` (`{nRows}` sequences, columns `{colStart}–{colEnd}` of `{alignmentLength}`). Residues are coloured by `{colorSchemeLabel}`. `{trackPhrase}` `{annotationPhrase}` Alignment: `{engineName}` `{engineVersion}`.

Output as Markdown, plain text, or clipboard; the attribution sentence is **not optional** and cannot be removed from the generated text when CC-BY sources were used. A "Copy citations" button emits the corresponding references (the aligner's paper, Zhang & Skolnick 2005 for TM-score, the UniProt/AlphaFold/ESM Atlas citations) in BibTeX.

---

## 14. The Structure Module

3D structure is not a side panel bolted onto a viewer. It is the headline feature, and it is the reason a scientist opens this tool instead of Jalview. Two capabilities carry it: **fold-on-demand** (any row, any sequence, no account, no backend) and **MSA-driven superposition** (RMSD computed over exactly the columns the user is looking at). Everything in this section was live-verified on 2026-07-23; the numbers and endpoints below are measured, not documented-and-hoped.

The whole module lives behind a dynamic import. Mol\* is ~5 MB; users who only align sequences must never pay for it. `import('./structure/index')` fires on first interaction with a structure affordance, not at page load.

**Build target note.** Mol\*'s superposition math is unreachable from the CDN/UMD bundle (see §14.5). Therefore: the **bundled site at `/app` gets the full module**; **`msa-lite.html` gets a reduced, clearly-labelled view-only panel** (fetch/fold, column↔residue highlight, conservation painting) with a link to the full app. Do not attempt to reimplement superposition in the lite file, and never on 3Dmol.js.

### 14.1 `foldSequence()` — the one seam

Every structure enters the app through exactly one function. There is no second path, no direct `fetch` to a folding service anywhere else in the codebase.

```ts
async function foldSequence(seq: string, hint?: { accession?: string }): Promise<{
  pdbText:    string;
  source:     'afdb' | 'esmfold' | 'proxy';
  plddtScale: 1 | 100;          // divisor already applied? NO — this is the scale the B-factors ARE in
  provenance: {
    label: string;              // "AlphaFold DB v6 (AF-P69905-F1)" | "ESMFold v1 (single-sequence, no MSA)"
    accession?: string;         // P69905
    entryId?: string;           // AF-P69905-F1
    meanPlddt?: number;         // 0–100, always normalised before storing
    modelVersion?: string;      // "v6"
    license: 'CC-BY-4.0';
    fetchedAt: number;
  };
}>
```

Why this signature and not something richer:

- **`plddtScale` is not cosmetic — it is a correctness field.** AlphaFold DB writes mean pLDDT as `globalMetricValue` on 0–100 and per-residue pLDDT in the B-factor column on 0–100. ESMFold writes per-residue pLDDT in the B-factor column on **0–1** (measured across a real fold: min 0.450, max 0.970, mean 0.883). A single shared confidence-banding routine (`>90 / 70–90 / 50–70 / <50`) applied to both without rescaling paints every ESMFold model as "very low confidence". Tag the scale **at load time**, on the structure record, and normalise once at the boundary. Never carry an untagged B-factor array past this function.
- **`source` drives the provenance label**, which is a permanent UI element, not a toast (§14.7).
- **`'proxy'` is the insurance policy.** `api.esmatlas.com` is a legacy Meta endpoint. The ESM team migrated to Biohub (ESMFold2, May 2026, token-gated); there is no deprecation notice and it is fully live today, but it is effectively unowned. If it goes dark, one Cloudflare Worker / Vercel function fronting NVIDIA NIM (1,000 free credits on signup, 40 req/min) or Biohub drops in behind this exact signature and **nothing else in the app changes**. That is the entire proxy plan. Build the seam now; build the proxy never (see §15 for the three triggers).

The seam is also the upgrade path for the two things ESMFold v1 cannot do: novel sequences >400 aa, and complexes with ligands/DNA/RNA.

Order of attempts inside `foldSequence`: cache → Path A (AlphaFold DB) → Path B (ESMFold) → typed failure. Never fold a sequence that Path A can answer: Path A is instant, free, has no length cap, and is higher quality.

### 14.2 Path A — known protein (AlphaFold DB lookup)

**AlphaFold DB cannot fold anything.** It is a keyed lookup over ~214M precomputed AlphaFold2 models, currently model version **v6**, synced to UniProt release 2025_03. Submit a designed, mutated, or synthetic sequence and there is simply no record. Treat it as a cache of the known proteome, tried first.

The chain, in order:

**Step 0 — sniff the FASTA header (free, zero requests).** If the row header matches `sp|P69905|HBA_HUMAN` or `tr|A0A...|...`, you already have the accession. Regex: `/^(?:sp|tr)\|([A-NR-Z][0-9][A-Z0-9]{3}[0-9]|[OPQ][0-9][A-Z0-9]{3}[0-9])\|/`. Jump to step 4. **Caveat:** a header accession does not guarantee the row sequence equals the canonical sequence — it may be a fragment, an isoform, or trimmed. The numbering reconciliation in §14.4 is mandatory on this branch.

**Step 1 — MD5 the ungapped row sequence.** `SubtleCrypto has NO MD5.` Inline a ~2 KB MD5 implementation. **Do not hand-roll CRC64** — the naive `0x42F0E1EBA9EA3693` and reflected `0xAD93D23594C935A9` polynomials both mismatch UniParc's (the correct CRC64 for the HBA_HUMAN test sequence is `15E13666573BBBAE`; two independent hand-rolls produced neither). The UniParc `checksum` field accepts CRC64 **or** MD5 — confirmed from the live search-fields config (`checksum | Checksum (CRC64/MD5)`), so use MD5 and skip the CRC64 trap entirely.

**Step 2 — MD5 → UniParc ID.**
```
GET https://rest.uniprot.org/uniparc/search?query=checksum:{md5}&format=json&fields=upi
    → { "results": [ { "uniParcId": "UPI0000000239" } ] }
```
**An empty result is `{"results":[]}` at HTTP 200.** Branch on `results.length`, never on status code. This is the single most common way this step is written wrong.

**Step 3 — UniParc entry → Swiss-Prot accession.**
```
GET https://rest.uniprot.org/uniparc/{upi}?format=json
    → uniParcCrossReferences[]
```
Filter for `database === 'UniProtKB/Swiss-Prot' && active === true`, take `.id`. **Watch the payload size here** — the hemoglobin entry returned **1520 cross-references**. Request a narrow `fields=` set, paginate, and short-circuit on the first Swiss-Prot hit rather than materialising the whole array. If there is no active Swiss-Prot cross-reference, fall through to TrEMBL; if neither, fall through to Path B.

**Step 4 — accession → model.**
```
GET https://alphafold.ebi.ac.uk/api/prediction/{accession}
    → [ { pdbUrl, cifUrl, bcifUrl, paeDocUrl, plddtDocUrl, msaUrl,
          globalMetricValue, sequence, gene, organismScientificName,
          latestVersion, entryId } ]
```
**Read `pdbUrl` / `cifUrl` FROM THE JSON. Never string-build them.** The model version moved to v6; hardcoded `AF-{acc}-F1-model_v4.pdb` URLs now **404**. Reading the URL from the API is a one-line change that survives every future version bump.

`globalMetricValue` is **mean pLDDT on 0–100** (contrast ESMFold's 0–1). A typical AFDB PDB file is ~150 KB.

**Verified end-to-end reference case — use this as your integration test:**

| Step | Value |
|---|---|
| Sequence | HBA_HUMAN (human haemoglobin alpha, 142 aa) |
| MD5 | `6077c452d1dc6151040b2b179e2294c7` |
| UniParc | `UPI0000000239` |
| UniProtKB/Swiss-Prot | `P69905` |
| AFDB entry | `AF-P69905-F1` |
| `globalMetricValue` | `98.06` |

**Error behaviour (all verified, all CORS-readable):**

| Condition | HTTP | Body | Action |
|---|---|---|---|
| Absent but well-formed accession (`A0A0A0A0A0`) | 404 | `{}` | Fall through to Path B |
| Malformed identifier | 400 | `{"error":"Invalid identifier format. …"}` | Bug in your accession sniff — log it |
| No UniParc checksum match | 200 | `{"results":[]}` | Fall through to Path B |

Every hop returns `Access-Control-Allow-Origin: *`. UniProt REST has full, correct preflight support (`Allow-Methods` GET/PUT/POST/DELETE/PATCH/OPTIONS, `Max-Age 1728000`). AlphaFold's 404 and 400 bodies **also** carry ACAO, so the browser can read the error and branch cleanly instead of seeing an opaque network failure.

**Limits of Path A:** exact full-length match only. A single point mutation misses and must fall through. Only ~48% of residues across the whole DB are high-confidence — a hit is not a guarantee of a *good* model, which is why mean pLDDT goes in the provenance label.

### 14.3 Path B — novel sequence (ESMFold)

Meta's ESMFold v1 behind AWS API Gateway. Single-sequence (no MSA), returns full all-atom PDB text including sidechains. No account, no key, no rate-limit headers. It is the **only** hosted folder that folds arbitrary sequences, needs no key, **and** sends CORS headers — i.e. the only one a pure static site can call directly.

**The exact call. Write it exactly this shape:**

```js
// EXACTLY this. No headers object. Bare string body.
const res = await fetch('https://api.esmatlas.com/foldSequence/v1/pdb/', {
  method: 'POST',
  body: seq,                                   // raw one-letter sequence, NOT JSON
  signal: AbortSignal.timeout(120_000),
});
if (!res.ok) throw new FoldError(res.status);  // error bodies are NOT confirmed CORS-readable
const pdbText = await res.text();
```

Response on success: HTTP 200, `Content-Type: chemical/x-pdb`, `Content-Disposition: attachment; filename="result.pdb"`. Body contains only `HEADER` / `TITLE` / `REMARK` / `ATOM` records — **no `SEQRES`, no `HETATM`, no `CONECT`**. Any parser or downstream tool that requires `SEQRES` will need it synthesised.

#### The five gotchas — all measured, none optional

| # | Gotcha | Verified detail | Consequence if ignored | Required handling |
|---|---|---|---|---|
| 1 | **The `OPTIONS` preflight is BROKEN** | Returns HTTP 403 `MissingAuthenticationTokenException` with **no CORS headers** (verified on both `/pdb` and `/pdb/`). The POST itself returns `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: OPTIONS,POST`. | The moment you add `headers: {'Content-Type':'application/json'}` or *any* custom header, the browser preflights, gets the 403, and **blocks a call the server would have answered**. This is the #1 reason implementations "mysteriously" fail. | Keep it a **CORS simple request**: bare string body, **no `headers` object at all**. Let `fetch` default to `text/plain;charset=UTF-8`. Server-side the endpoint accepts `application/json` fine — the breakage is purely the browser preflight. Add a unit test asserting the request carries no custom headers. |
| 2 | **400 aa hard cap** | 401+ aa → HTTP 413, body `Sequence is longer than 400.` Verified at 700 aa; 398 and 400 aa both succeeded. | Opaque failure after a long wait. | Gate client-side **before** the request. Route over-length rows to Path A with an explicit message ("Too long to predict here; no precomputed model found"). Grey the Fold button in the gutter. |
| 3 | **pLDDT is in the B-factor column on a 0–1 scale** | Measured min 0.450, max 0.970, mean 0.883. AFDB is 0–100. | Every ESMFold model renders as "very low confidence" under the standard bands. | Multiply by 100 at parse time, then apply `>90 / 70–90 / 50–70 / <50`. Tag `plddtScale` on every loaded structure (§14.1). Normalise once, at the boundary. |
| 4 | **Cold-request reliability is imperfect** | 1 of 6 cold requests returned HTTP 504 after 29 s. | Random unexplained failures; users blame your tool. | **Retry once on 5xx** plus a **90–120 s client timeout**. Mandatory, not defensive. |
| 5 | **Restricted alphabet** | 20 standard AAs plus **B, J, X, Z** only. Anything else — digits, `*`, and notably **U (selenocysteine) and O (pyrrolysine)** — → HTTP 422 `Sequence is only allowed to have {...} tokens.` Empty body → HTTP 400 `Sequence is empty.` | Opaque 422 with no useful message surfaced. | Validate client-side against `/^[ACDEFGHIKLMNPQRSTVWYBJXZ]+$/` and name the offending character in the error. |

Error responses (413/422/400) were **not** confirmed to carry ACAO — treat any non-200 as opaque and surface your own message derived from the status code.

#### Latency — set expectations, never a silent spinner

| Sequence length | Cold fold |
|---|---|
| 50 aa | 1.6 s |
| 100 aa | 1.7 s |
| 300 aa | 13.6 s |
| 398 aa | 27.6 s |
| 400 aa | 16.0 s |
| identical repeat (server-cached) | 0.3–0.8 s |

A 28-second silent spinner reads as a hang. Show staged status text (§14.7) with the length-appropriate estimate.

#### Sustainability

`api.esmatlas.com` is a legacy, effectively unowned Meta endpoint; the ESM team and the Atlas migrated to Biohub (`biohub.ai/esm/protein/atlas`), which launched ESMFold2 in May 2026 behind an API token. There is no deprecation notice and it is fully live today. **Design the fallback, do not build it.** The `foldSequence()` signature is the fallback. Ruled out as direct browser targets, verified: NVIDIA NIM (401 + no ACAO, key-gated), Biohub/Forge (401 + no ACAO, Clerk-gated), AlphaFold Server/AF3 (no REST API exists at all — the widely-cited "AlphaFold Server API" is a JSON *upload format* for the web UI, login-gated and non-commercial), `api.colabfold.com` (returns MSAs, not coordinates; academic fair-use only), and in-browser WASM folding (**does not exist** — only ESM-2 *embedding* models are ONNX-exported; there is no ESMFold export anywhere on the HF Hub, and the claim that transformers.js folds proteins is a misreading of its docs).

### 14.4 Residue ↔ column mapping

This is where the bugs live, and it is more work than the superposition itself. Get it wrong and every downstream feature — highlighting, painting, superposition, deviation colouring — is silently wrong rather than visibly broken.

**Keep one canonical triple per structure-bearing row, built once at structure-load time:**

```
column index (0-based, display space)
  ↔ ungapped residue index (0-based, into the row's ungapped sequence)
  ↔ model residue (label_seq_id, 1-based, into the loaded model)
```

The first two edges come free from the coordinate-map spine (§6). The third edge is the one you must earn.

**The classic three-way confusion — name it in code, not in comments:**

| Space | Base | Meaning | Trap |
|---|---|---|---|
| **column index** | 0-based | position in the gapped alignment | changes on every edit |
| **`label_seq_id`** | 1-based | canonical mmCIF sequence numbering, gapless, always 1..L of the entity | what Mol\* selections use |
| **author numbering** (`auth_seq_id`) | arbitrary | depositor's numbering; may start at −5, skip, or repeat with insertion codes | what users read in papers; **never** use it as an array index |

Use `label_seq_id` internally, everywhere. Display author numbering only in tooltips, and label it as such.

**Per-source rules:**

- **ESMFold** — the model is numbered **1..L of exactly the sequence you submitted**, which is the ungapped row sequence. `label_seq_id = ungappedIndex + 1`. Trivially correct, zero offset, no reconciliation needed. This is the easy case and it is worth noting how easy it is, because it makes the AFDB case look deceptively similar.
- **AlphaFold DB** — the model is in **UniProt numbering of the FULL CANONICAL sequence**. If the MSA row is a fragment, an isoform, a mature chain with the signal peptide removed, or simply trimmed, the offset is **nonzero**. The MD5 path guarantees byte-identity so the offset is 0 — but the **header-accession path does not**. **ALWAYS read the `sequence` field from the AFDB API response and reconcile it against the row's ungapped sequence before trusting any numbering.** Reconciliation rules, in order: (1) exact match → offset 0; (2) row is a contiguous substring of canonical → offset = `indexOf`; (3) neither → run a local pairwise alignment (§9) between row and canonical, build an explicit index map, and **flag the row in the UI as "numbering reconciled by alignment"**. Never silently assume offset 0.
- **Multi-fragment entries** — proteins >2700 aa are split into fragments `F1`, `F2`, … Each fragment file covers a window of the canonical sequence with its own local numbering. Handle the fragment list from the API, map each fragment's window into canonical numbering, and either load the fragment covering the user's selection or load and stitch. Do not assume `F1` exists in isolation.
- **Experimental PDB chains (SIFTS)** — **explicitly OUT of MVP scope.** Mapping a deposited chain to UniProt numbering requires SIFTS or a per-chain alignment, plus handling of altlocs, microheterogeneity, and insertion codes. Mol\*'s `alignAndSuperposeWithSIFTSMapping` exists but covers only PDB entries with SIFTS, never predicted models. Document it as v2; do not half-build it.

**Invariant to assert in tests:** for every structure-bearing row, `columnOf(residueOf(column)) === column` for all non-gap columns, and `residueOf(column) === null` for all gap columns. Re-assert after every alignment edit.

### 14.5 Superposition & comparison

**Mol\* (MIT, `molstar@5.11.0`) is the viewer and the math.** State this plainly and hold the line:

- **3Dmol.js has ZERO superposition capability.** Verified by reading `GLModel.ts` / `GLViewer.ts`: there is no `align`, no `superpose`, no `rmsd`, no Kabsch/SVD, no TM-score, and no way to transform a model — `rotate()`/`translate()` move the *camera*, and `setCrystMatrix` is unit-cell metadata. Its per-residue colouring API is genuinely nicer than Mol\*'s, and that is a few hours of convenience weighed against owning all the alignment math yourself *and* still needing a second library. **Building the MVP on 3Dmol and migrating later is the single most likely way to waste a week.**
- **Mol\*'s `superpose()` and `tmAlign()` are NOT reachable from the CDN/UMD build.** The prebuilt `build/viewer/molstar.js` exposes only `molstar.Viewer` plus a curated `molstar.lib` namespace (`lib.structure`, `lib.math.LinearAlgebra` = Mat4/Mat3/Vec*/Quat only, `lib.plugin`, `lib.extensions`). The TM-align code *is* in the bundle (grep for `tmScoreA` — the Superposition UI panel uses it) but is not re-exported. **A `<script src="…jsdelivr…">` drop-in gets you the interactive Superposition panel only.** Programmatic, MSA-driven superposition requires `npm i molstar` + a bundler with deep ESM imports from `molstar/lib/…`. This is decided: `/app` uses Vite; `msa-lite.html` gets no superposition. Static *output* from a bundler is still static.

Native TypeScript TM-align landed in Mol\* v5.5.0 (2025-12-22). You get rendering, RMSD, **and** TM-score from one MIT dependency with zero network calls.

#### Mode (a) — MSA-column-driven superposition (the default, the differentiator)

```ts
import { superpose } from 'molstar/lib/mol-model/structure/structure/util/superposition';
const results = superpose([lociPivot, lociB, lociC]);  // → [{ bTransform: Mat4, rmsd: number }, ...]
```

`superpose()` pairs atoms **by ordinal position** — verified in `getPositionTable`, which walks `loci.elements` in order and truncates to `min(n)` across the inputs. Therefore:

> Build each `StructureElement.Loci` from **CA atoms at residues occupying shared MSA columns, in column order**. The result is an exact alignment-driven Kabsch fit and an **RMSD computed over exactly the columns the user is looking at.** No other MSA viewer reports that number.

The flip side is the trap: **if you do not pre-match residues, `superpose()` silently truncates to the shorter list and returns garbage** — a plausible-looking RMSD over an arbitrary residue correspondence. Always feed matched Loci. Assert equal lengths before calling.

Building CA Loci:
```ts
const caQuery = compile<StructureSelection>(MS.struct.generator.atomGroups({
  'chain-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), 'A']),
  'atom-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.label_atom_id(), 'CA']),
}));
const loci = StructureSelection.toLociWithCurrentUnits(caQuery(new QueryContext(structureData)));
```
Mol\* also ships `StructureSelectionQueries.trace` (CA/P only) and `.polymer`. Note that Loci indices are an ascending `OrderedSet`, so you can express any **co-linear** residue correspondence (exactly what an MSA is) but **not a permuted one** — circular permutations need TM-align or RCSB `ce-cp` (§14.8). Requires ≥ ~10 CA atoms to be meaningful.

#### Mode (b) — `tmAlign()` (the honest second opinion)

```ts
import { tmAlign } from 'molstar/lib/mol-model/structure/structure/util/tm-align';
const r = tmAlign(lociA, lociB);
// → { bTransform, tmScoreA, tmScoreB, rmsd, alignedLength, sequenceIdentity,
//     alignmentA: number[], alignmentB: number[] }
```

`alignmentA` / `alignmentB` are index arrays. **Render that structural correspondence as a track against the sequence alignment.** "Here is what the structures say the correspondence is" drawn directly under "here is what the sequences say" — and **where they disagree is where the MSA is wrong.** This is the most compelling thing in this entire space, it falls out of data you already have, and it costs almost nothing extra. Ship it in v1.

A coordinate-only entry point also exists — `TMAlign.compute({ a: Positions, b: Positions })` from `molstar/lib/mol-math/linear-algebra/3d/tm-align` — taking raw xyz arrays with no `Structure` object. Use it for headless scoring. `tmAlignMultiple(xs)` handles N-way. TM-align is an O(n²)-ish iterative DP: fine for single domains and chains, slow for very large complexes (v5.7.0 shipped performance improvements).

#### Interpretation guidance — put this in the UI, not just the docs

| Metric | Reading |
|---|---|
| **TM-score > 0.5** | same fold |
| **TM-score ≈ 0.17** | the expected value for two random unrelated structures |
| **TM-score 0.17–0.5** | ambiguous — do not claim homology |
| **RMSD** | only comparable between pairs of **similar size and similar coverage** |

**Always display aligned length next to RMSD.** A 1.2 Å RMSD over 40 residues and a 1.2 Å RMSD over 300 residues are not the same claim, and an RMSD shown alone invites the wrong one. `tmScoreA` and `tmScoreB` differ because TM-score is normalised by the length of one chain — show both, labelled by which structure normalises each.

#### Confidence trimming — default ON

**Default to EXCLUDING residues with pLDDT < 70 from the superposition atom set** (remember the ×100 rescale for ESMFold). Disordered tails are floppy, structurally meaningless, and will wreck an otherwise excellent RMSD. Make it a **visible toggle** with the **excluded residue count** shown next to it ("excluded 34 of 212 residues, pLDDT < 70"). Small feature, outsized effect on whether the numbers are trustworthy — and on whether a reviewer believes them.

#### Applying transforms — the stacking trap

```ts
plugin.state.data.build().to(structureRef)
  .insert(StateTransforms.Model.TransformStructureConformation,
    { transform: { name: 'matrix', params: { data: result.bTransform, transpose: false } } },
    { tags: 'SuperpositionTransform' });
await plugin.runTask(plugin.state.data.updateTree(b));
```

**On re-superposition, `UPDATE` the existing cell — never `.insert()` again.**

```ts
const cell = plugin.state.data.selectQ(q =>
  q.byRef(ref).subtree().withTransformer(StateTransforms.Model.TransformStructureConformation))[0];
// then .update(params) on that cell
```

If you re-insert, **transforms stack silently**: the second overlay applies transform B on top of transform A and the result is nonsense that still renders. There is no error. Copy the `transform()` helper from Mol\*'s own `mol-plugin-ui/structure/superposition.tsx` verbatim.

Mol\* `Mat4` is already column-major, so a column-major 4×4 from an external service (e.g. RCSB, §14.8) drops in with `Mat4.fromArray(Mat4(), arr, 0)` and `transpose: false`.

### 14.6 Colouring the structure

One mechanism, four modes. Use `CustomElementProperty.create<T>()` from `molstar/lib/mol-model-props/common/custom-element-property`.

```ts
const AlignmentColor = CustomElementProperty.create<number>({
  label: 'Alignment score',
  name: 'msa-alignment-score',
  getData(model) { /* → { value: Map<ElementIndex, number> } */ },
  coloring: { getColor(v) { return Color(/* … */); }, defaultColor: Color(0x777777) },
  getLabel(v) { return `conservation ${v.toFixed(2)}`; },   // free hover tooltips
  type: 'dynamic',
});
```

Register once at plugin init:
```ts
plugin.representation.structure.themes.colorThemeRegistry.add(AlignmentColor.colorThemeProvider!);
plugin.managers.lociLabels.addProvider(AlignmentColor.labelProvider!);
plugin.customModelProperties.register(AlignmentColor.propertyProvider, true);
```
Apply:
```ts
await plugin.managers.structure.component.updateRepresentationsTheme(
  structure.components, { color: AlignmentColor.propertyProvider.descriptor.name as any });
```

**The one gotcha that will cost you an afternoon: the Map key is `ElementIndex` — PER-ATOM, not per-residue.** Your scores are per-residue (they come from MSA columns). You must expand each per-residue value across that residue's atom range via `model.atomicHierarchy.residueAtomSegments`. A per-residue Map keyed by residue index will silently colour only a scattering of atoms.

Use `type: 'dynamic'` and **bump the property version** to force a recolour when the alignment changes. `getData` closes over your live JS state, so the alignment is the source of truth; the version bump is what tells Mol\* to re-read it. Cheap, but not free on huge structures — debounce it against the edit stream.

Canonical example to copy: Mol\*'s `src/examples/basic-wrapper/coloring.ts` (StripedResidues) plus `index.ts` lines 52–55 and 127.

**The four modes:**

| Mode | Source | Palette | Notes |
|---|---|---|---|
| **1. Conservation** | per-column JSD / entropy from §9 | continuous, sequential | `getLabel` gives free hover tooltips showing the score — cheap, high perceived polish |
| **2. Alignment-column identity** | column index → categorical colour | categorical | lets a user trace one specific column across every overlaid structure |
| **3. pLDDT** | B-factor column, ×100 if `plddtScale === 1` | the standard 4 bands (>90 / 70–90 / 50–70 / <50) | per-structure, not per-column; must match the colours used in the confidence-trim UI |
| **4. Per-column CA deviation after superposition** | ‖CA_i(A) − CA_i(B)‖ under the applied transform, per shared column | diverging or sequential heat | **the payoff mode** |

Mode 4 is why the module exists. Conservation says *"the sequences agree here."* Deviation says *"…but the backbones don't."* It falls out of data you already computed during superposition, and it is the thing that makes someone use this instead of a viewer.

A declarative alternative exists — MolViewSpec's `color_from_uri` / `color_from_source` nodes accept a `blob:` or `data:` URL annotation with `field_name` and a `palette`, and round-trip as a shareable snapshot. It covers modes 1–3 with less code. **Mode 4 wants the imperative path**, so build the imperative path and treat MVS as an export format.

### 14.7 UX, caching, provenance

**Per-row gutter affordance.** Three states, always visible, never hidden in a menu:

| State | Trigger | Affordance |
|---|---|---|
| **AFDB badge** | header accession or MD5 resolved to an AlphaFold entry | solid badge, click to load, tooltip shows accession + mean pLDDT |
| **"Fold" button** | no precomputed model, ≤400 aa, alphabet valid | button; click starts ESMFold |
| **Greyed marker** | >400 aa with no AFDB hit, or contains U/O | greyed, tooltip: "Too long to predict here; no precomputed model found" / "Contains U or O — not supported by ESMFold" |

**Fold the UNGAPPED row sequence, and say so in the UI.** Users will not intuit that gaps are stripped. One line of helper text next to the Fold button ("folds the ungapped sequence, 187 aa") removes an entire class of confused bug reports.

**Staged status text, never a silent spinner.** The stages *are* the user's mental model of the two-path architecture:

```
"Checking AlphaFold DB…"
  → "Not found — folding with ESMFold…"
  → "Folding (typically 15–30 s at this length)…"
  → "Retrying (server timeout)…"          [only on the 5xx retry]
```

**IndexedDB cache keyed by sequence hash** (reuse the MD5 you already computed; store `{pdbText, source, plddtScale, provenance, fetchedAt}`). Never refold within a session, and survive reloads. Structures are the most expensive thing the app fetches and the most reusable. Cache AFDB API responses too — they are small and the whole Path A chain is three round-trips.

**Permanent, honest provenance labelling in the panel** — not a toast, not a tooltip. A persistent line:

> `AlphaFold DB v6 (AF-P69905-F1), mean pLDDT 98.1`

versus

> `ESMFold v1 prediction (single-sequence, no MSA)`

This is a scientific-integrity requirement, not decoration. **ESMFold's single-sequence quality on orphan and shallow-MSA sequences is genuinely poor** and must not be presented as equivalent to an AlphaFold2 model built from a deep MSA. A structure panel that implies otherwise will mislead users, and the users it misleads most are exactly the non-experts this tool is for. Where mean pLDDT is available, show it; where per-residue pLDDT is available, offer mode 3 colouring one click away.

**Attribution is an obligation, not a footnote.** AlphaFold DB output and ESM Atlas output are both **CC-BY-4.0** (the ESM REMARK 1 block states CC-BY-4.0 for academic *and* commercial use; copyright Meta Platforms, Inc.). A small persistent credit line ships in the structure panel and is carried into any exported figure that contains a structure image. PDB experimental data is CC0 and needs no attribution, but citing it is good practice.

### 14.8 Deferred structure tiers

Documented so a future implementer does not re-derive them. **None of these ship in MVP or v1.**

**Tier D1 — RCSB Pairwise Structure Alignment API** (`alignment.rcsb.org`). Add when you need what Mol\* genuinely cannot do locally: **`fatcat-flexible`** (multi-domain proteins in different conformations) and **`ce-cp`** (circular permutations) — both cases where a single rigid transform is the wrong model and a naive RMSD actively misleads. Fully browser-callable, no key: `access-control-allow-origin: *` verified on the OPTIONS preflight, the GET, and a multipart POST. It **accepts locally-held PDB text as FormData `files` parts**, so ESMFold output with no public URL works fine (a `url` input must be reachable from RCSB's servers — `blob:` and localhost will not work).

Two undocumented traps: **the real paths are `/api/v1/structures/submit` and `/api/v1/structures/results`** (the prose docs say `/submit`, which 404s — the base path is discoverable at `GET /actuator/info`), and **you must send `Content-Type: application/json` even on the GET** or you get 415. Async: submit → plain-text UUID → poll; **the first poll 404s** ("No such UUID"); jobs completed in 1–3 s in testing. Results are ephemeral — fetch and cache. `method.name` enum: `tm-align | fatcat-rigid | fatcat-flexible | ce | ce-cp | smith-waterman-3d`. Set `options.return_sequence_data: true` and you get a `sequence_alignment` section with `regions`/`gaps` in 0-based column-index space — the superposition already projected onto alignment columns, ~40 lines to reconstruct gapped rows. Transformations are **column-major 4×4** (`j*4+i`), which drops straight into Mol\*'s `Mat4` with `transpose: false`. `structure_alignment` has one block for rigid methods and **N blocks for flexible/CP** — handle the multi-block case or flexible alignment is worse than useless. ≥10 CA per structure; pairwise with N>2 means everything aligned to `structures[0]`; RCSB's own UI caps it at 10. Real verified results: 4HHB chain A vs 1MBN chain A → TM-score 0.90, RMSD 1.58 Å, 141 pairs, seq-id 0.27.

**Tier D2 — `tmalign-wasm`, vendored and frozen, for ONE reason.** npm `tmalign-wasm@0.0.6`: 216 KB `.wasm` + 73 KB glue ≈ 290 KB, MIT (Milot Mirdita, Foldseek co-author), lazy-loadable behind a dynamic import, and it is what the official Foldseek web front end uses. **Its unique capability is the third argument**: it writes a FASTA to `/aln.fa` and invokes TMalign's **`-I` fixed-alignment mode** — TM-score and superposition computed under **your MSA's columns** rather than TM-align's own structural alignment. That is literally *"score my MSA structurally."* Neither Mol\*'s `tmAlign` nor the RCSB API exposes it. It also doubles as ground truth for validating Mol\*'s TypeScript port — worth doing once.

```js
import { tmalign, parse, parseMatrix } from 'tmalign-wasm';
const { output, matrix } = await tmalign(pdb1Text, pdb2Text, optionalFastaAlignment);
const r = parse(output);              // { tmScore, rmsd, cigar, qAln, tAln, … }
const { t, u } = parseMatrix(matrix); // t = translation Vec3, u = 3×3 rotation
```

**Vendor and freeze it — do not depend on the registry.** Last publish 2023-01-30, ~3 weekly downloads, and the GitHub repo currently 404s. Run it in a **Web Worker** (single-threaded, blocks the main thread). Needs bundler wasm-asset config, or call `createTmalign({locateFile: () => '<your wasm url>'})` yourself and skip the wrapper. Proteins only; output is regex-scraped from TMalign stdout (brittle in principle, moot in practice since it is frozen). CA-only models need `pulchra-wasm` (same author, MIT) to rebuild the backbone first.

**Tier D3 — FoldMason (N-way structural MSA) and Foldseek (structural homologue search).** Both on the same MMseqs2-App REST backend at `search.foldseek.com`, both `Access-Control-Allow-Origin: *`, one shared ticket/poll client.

- FoldMason: `POST /api/ticket/foldmason` (multipart, repeated `queries[]` + a matching count of `fileNames[]` — unequal counts → 400), poll `GET /api/ticket/{id}`, fetch `GET /api/result/foldmason/{id}` → `{ entries: [{name, aa}], scores: [per-column LDDT], statistics: {msaLDDT}, tree }`. The output **is** an MSA — AA rows, 3Di rows, a guide tree, **and a per-column LDDT track you can render as an annotation lane**.
- Foldseek: `POST /api/ticket` (`q` file, repeated `database[]` from `GET /api/databases`, `mode` ∈ `3diaa | 3di | tmalign | lolalign`, optional `;print3di` suffix). Hits carry `qAln`/`dbAln` **and target CA coordinates (`tCa`)**, so you can rebuild a mock PDB for a hit and superpose locally. `tmalign` mode is ~32× more expensive in job rank.

**The blocker is policy, not technology.** This is a free shared academic queue with per-IP rate limiting that returns explicit `RATELIMIT` and `MAINTENANCE` statuses. Pointing a public web app at it is the kind of thing that gets the endpoint closed for everyone. If you ship it: **explicit user-initiated action only** (never automatic), handle RATELIMIT/MAINTENANCE as first-class states, cache by content hash (the server already hashes jobs, so identical resubmits are free), cite van Kempen et al. and Gilchrist et al. in the UI — **or self-host** via MMseqs2-App `docker-compose`, which exposes the identical API on `localhost:8877` with your own CORS and limits. There is **no WASM build** of Foldseek or FoldMason (both repos checked), so this tier is inherently server-backed.

**Tier D4 — iterative structure-guided realignment of a selection.** Entirely local, ~150–250 lines, the STRUCTAL / TM-align inner loop:

1. Superpose using the current column correspondence (`MinimizeRmsd.compute` from `molstar/lib/mol-math/linear-algebra/3d/minimize-rmsd`, QCP, MIT).
2. Build the TM-score kernel over CA–CA distances under that transform:
   **S[i][j] = 1 / (1 + (d_ij / d₀)²)**,  with the standard normalisation **d₀ = 1.24·(L − 15)^(1/3) − 1.8** (L = length of the shorter chain; clamp d₀ ≥ 0.5).
3. Affine-gap Needleman–Wunsch over `S`. **The optimal path *is* the new column assignment.**
4. Iterate 3–5 times and **cap the iteration count** — it oscillates on domain-swapped and circularly-permuted pairs.
5. Splice the sub-alignment back into the parent MSA, shifting downstream columns.

The DP is the easy half. **The splice-back plus undo plus column-count invariants is the hard half**, which is why this comes *after* the edit model has solid undo, not before. Ship the trivial version first (one `tmalign-wasm` `-I` call) and only hand-roll the DP when you need true in-place selection realignment.

**Tier D5 — 3Di track via a mini3di port.** High differentiation for the cost. 3Di is Foldseek's 20-state structural alphabet; once you have a 3Di string per row, **your existing MSA engine aligns by structure** with a 3Di substitution matrix and nothing else changes. The entire trained model is a **1,032-byte** weight file feeding two ReLU dense layers and a 20-centroid nearest-centroid quantiser over a 10-dim geometric descriptor — ~250 lines of typed-array math, no WASM, no BLAS. Port from `github.com/althonos/mini3di`: `encoder.py` (virtual-centre construction from N/CA/C/CB with CB reconstruction when absent, nearest-partner selection, conformational descriptors) and `layers.py`. Constants: `DISTANCE_ALPHA_BETA 1.5336`, `distance_alpha_v 2.0`, `theta 270°`, `tau 0°`, alphabet `ACDEFGHIKLMNPQRSTVWYX`. Cross-check against mini3di's `tests/data` (1xso, 3bww, 8crb). **Licensing is clean**: mini3di is BSD-3-Clause and explicitly states the foldseek-derived portions were relicensed with the Foldseek authors' permission — no GPL contamination. **But `mat3di`, the substitution matrix itself, is GPL-3.0** — handle separately or refit your own. Cheap shortcut in the meantime: append `;print3di` to the Foldseek `mode` field and let the server compute it.

**Ruled out permanently — do not revisit without new evidence:**

| Option | Why it is dead |
|---|---|
| In-browser WASM/WebGPU folding | Does not exist. Only ESM-2 *embedding* models are ONNX-exported; no ESMFold export on the HF Hub. ESMFold v1 is ESM-2 3B + folding trunk ≈ 2.8 GB with O(L³) triangle-attention memory. |
| NVIDIA NIM / BioNeMo | Verified 401 with **no** `Access-Control-Allow-Origin`, **and** bearer-key gated. Needs a backend on two independent counts. |
| Biohub / Forge (ESMFold2) | Verified 401, no ACAO, Clerk-gated. Token-based — a static site would leak the key. |
| AlphaFold Server / AF3 | **No REST API exists.** The "AlphaFold Server API" is a JSON upload format for the web UI. Login-gated, non-commercial only. |
| T-Coffee Expresso / 3D-Coffee | Only at `tcoffee.crg.eu`, Play Framework 1.2.7, HTML-form controllers, **zero REST endpoints** in `conf/routes`, no CORS, documented 2025 reports of jobs never completing. |
| **EBI T-Coffee REST** | Looks like "Expresso via API" and is not. Live parameter enumeration returns exactly `sequence, stype, matrix, order, format` — **no `expresso`, `3dcoffee`, `template`, or `mode` parameter.** Plain T-Coffee MSA only. |
| PROMALS3D | **HTTP-only** (Apache 2.2 / PHP 5.6). An HTTPS page cannot fetch it at all — mixed content — independent of CORS. |
| DALI | HTTP-only, email-gated, has an explicit anti-bot checkbox, and posted notices about firewalling automated access in March 2026. |
| mTM-align | Sends `Access-Control-Allow-Origin: http://10.102.33.119` — a hardcoded internal LAN address. |
| US-align (hosted) | Cloudflare-fronted HTML form, no ACAO, no REST API. A DIY WASM build is 3–7 days and only justified for RNA/DNA or multimer alignment. |
| pdbe-molstar superposition | Fetches **precomputed** PDBe-KB matrices keyed by UniProt accession. Cannot touch predicted models; reports no RMSD or TM-score. |
| MAFFT-DASH | The one genuinely good option blocked *purely* by CORS (no ACAO; plain GET/POST NDJSON). Documented in §15 Tier B. |

---

## 15. External Service Integration Map

This is the answer to *"route our data through existing tools and get reports back."* Two tiers, and the boundary between them is exactly one thing: **does it send `Access-Control-Allow-Origin` and work without a key?**

**Tier A is everything we build.** Tier B is documented so nobody re-researches it, and so the day a proxy becomes justified the work is already scoped. **We do not build a proxy.**

Two standing rules:

1. **Conservation is computed IN-BROWSER, always. Never route to ConSurf.** ConSurf is web-submission-only, has no stable public REST API, and its jobs are long (it builds its own MSA). We already have the user's alignment and the composition matrix (§9); entropy, JSD/Capra-Singh with Henikoff weighting, and property-based conservation are tens of lines each and run in a Worker. Routing conservation externally would be slower, less private, and less reproducible than computing it. The same logic applies to tree statistics: parse Newick and compute locally.
2. **Nothing leaves the browser without an explicit user action.** Unpublished sequence data is the user's. Every Tier A call is triggered by a click on a specific row or region, never by page load, never speculatively, and never in bulk across an alignment without a confirmation that names how many requests will be sent.

### 15.1 Tier A — CLIENT-SIDE (verified CORS, no key, no backend)

All of these are called directly with `fetch()`. CORS confidence is high because in every case the provider's own browser SPA or 3D viewer calls the identical endpoint.

| Service | Report it yields | Endpoint | Terms / limits |
|---|---|---|---|
| **UniProt REST** | Curated per-residue feature table painted onto columns: `DOMAIN`, `ACT_SITE`, `BINDING`, `MOD_RES` (PTMs), `SIGNAL`/`TRANSIT`, `VARIANT`, `TRANSMEM`; plus cross-refs to PDB / AlphaFold / Pfam / GO. Also the UniParc checksum search that powers Path A (§14.2) and accession→FASTA fetch. | `GET https://rest.uniprot.org/uniprotkb/{acc}.json` (also `.fasta`, `.gff`, `.txt`); search with `?query=…&fields=ft_domain,ft_act_site,ft_binding,ft_mod_res,ft_signal,ft_variant&format=json`; `GET /uniparc/search?query=checksum:{md5}&format=json&fields=upi` | `ACAO: *` with full correct preflight (`Max-Age 1728000`). No key. Data **CC-BY-4.0 — attribution required.** Fair use. |
| **EBI Proteins API** | Typed positional features with clean integer `begin`/`end` (easier than parsing the flat file), plus variation pre-mapped from dbSNP/ClinVar/COSMIC onto UniProt residues, and proteomics PTMs. The best source for a variant/PTM overlay. | `GET https://www.ebi.ac.uk/proteins/api/features/{acc}`, `/variation/{acc}`, `/proteomics-ptm/{acc}`, `/coordinates/{acc}` | CORS enabled — drives EBI's own ProtVista/Nightingale components. No key. EMBL-EBI fair use. |
| **InterPro API** | Full domain architecture in one GET — aggregates Pfam, PROSITE, SMART, CATH-Gene3D, PANTHER, CDD, TIGRFAMs with residue start/end, plus GO terms and pathway links. Renders as a domain/family/site track aligned to columns with zero compute. **Replaces three separate integrations.** | `GET https://www.ebi.ac.uk/interpro/api/entry/all/protein/uniprot/{acc}` | CORS enabled — the InterPro site is a client-side React SPA on this API. No key. Cursor-paginated. Requires a UniProt accession first. |
| **AlphaFold DB** | Precomputed structure + mean pLDDT + per-residue pLDDT (B-factor column) + PAE. The entire Path A of §14.2. | `GET https://alphafold.ebi.ac.uk/api/prediction/{acc}`; files from the `pdbUrl`/`cifUrl`/`bcifUrl` **in the response** | `ACAO: *` on API **and** `/files/`, **including 404/400 error bodies** — so you can branch cleanly. Data **CC-BY-4.0 — attribution obligation, shown persistently (§14.7).** Model **v6**; `_v4` URLs 404. |
| **RCSB PDB Data + Search API** | Experimental structure metadata for rows that have a solved structure: resolution, method, ligands, organism, polymer entities, chains. Search API finds PDB IDs by sequence/attribute. Feeds a "solved structures for this row" report. | Data `GET https://data.rcsb.org/rest/v1/core/entry/{id}` (+ GraphQL at `https://data.rcsb.org/graphql` for batched pulls); Search `GET/POST https://search.rcsb.org/rcsbsearch/v2/query?json=…`; coordinates `https://files.rcsb.org/download/{ENTRY}.pdb`, `https://models.rcsb.org/{entry}.bcif` | CORS enabled (RCSB's own site and Mol\* use these). No key. PDB data is **CC0 / public domain.** Note: `files.rcsb.org` returns **403 on HEAD** — probe with GET or Range, not HEAD. |
| **PDBe REST** | SIFTS residue-level UniProt↔PDB mapping (the thing that makes structure-derived features projectable onto MSA numbering) and **DSSP-derived secondary structure without hosting DSSP** — the secondary-structure ribbon track for rows with a deposited structure. | `GET https://www.ebi.ac.uk/pdbe/api/pdb/entry/summary/{id}`, `/pdb/entry/secondary_structure/{id}`, `/mappings/{acc}`; coordinates `https://www.ebi.ac.uk/pdbe/entry-files/download/pdb{entry}.ent` | CORS enabled (PDBe web components call it). No key. EMBL-EBI fair use. |
| **Ensembl REST** | The nucleotide-side report: gene/transcript context, genomic↔cDNA coordinate mapping, cross-references, orthologs (to *build* an alignment), and VEP variant annotation across thousands of species. | `https://rest.ensembl.org` — `/sequence/id/{id}`, `/lookup/id/{id}`, `/xrefs/id/{id}`, `/overlap/region/{sp}/{region}`, `/homology/id/{id}`, `/vep/{species}/hgvs/{hgvs}` | `ACAO: *`. No key. **Rate limit 15 req/s (~55,000/hr)** with `X-RateLimit-*` headers — honour them and prefer the batch POST endpoints. Open data. |
| **QuickGO** | GO term definitions, annotations with evidence codes and qualifiers, term ancestry — the functional-annotation section of a report, and the input list for enrichment. | `https://www.ebi.ac.uk/QuickGO/services/ontology/go/terms/{ids}`, `/annotation/search?geneProductId=…` | CORS enabled (QuickGO's UI is client-side). OpenAPI documented. No key. EMBL-EBI fair use. |
| **EBI Job Dispatcher** | The remote alignment tier (§8): **Clustal Omega, MAFFT, T-Coffee, MUSCLE, Kalign** — the engines with no browser build. Also `simple_phylogeny` (NJ/UPGMA → Newick) and `iprscan5` (InterProScan for sequences with no accession). | `POST https://www.ebi.ac.uk/Tools/services/rest/{tool}/run` (form-encoded: `email`, `stype`, `sequence`, + tool params) → plain-text jobId; poll `GET /status/{jobId}`; fetch `GET /result/{jobId}/aln-fasta` | **`ACAO: *` verified on every endpoint including 404s and the POST preflight** (`Allow-Methods: POST, GET, DELETE, PUT`). No key. **Requires a real `email`** — a fair-use contact for abuse notices, **not a credential**. It is a **user-entered field stored locally**, never hardcoded. ≤30 concurrent jobs; **results purged after ~7 days** — fetch and persist. |
| **ESM Atlas (ESMFold)** | On-demand structure for novel/mutant/designed sequences. Path B of §14.3. | `POST https://api.esmatlas.com/foldSequence/v1/pdb/` | POST carries `ACAO: *`; **the OPTIONS preflight is broken (403, no CORS)** → must remain a simple request. 400 aa cap. Output **CC-BY-4.0 (academic and commercial)** per the REMARK 1 block — **attribution obligation.** Legacy unowned endpoint. |

**Implementation notes that apply across Tier A:**

- **Serialise and throttle.** These are courtesy services. Never fan out one request per row across a 500-row alignment; batch where an API supports it (Ensembl POST endpoints, RCSB GraphQL, InterPro pagination), otherwise queue with a concurrency cap of 2–4 and show progress.
- **Cache in IndexedDB** keyed by `(service, accession, endpoint)`. Feature annotations change on the order of months; a session should never re-fetch.
- **Feature-detect, don't assume.** CORS labels for non-EBI-SPA services are inferred from usage patterns. Do a one-time preflight/GET check per endpoint at integration time and record the result in the code as a comment with the date.
- **Never put sequence data in a URL query string** for anything the user has marked unpublished. Where an API only accepts GET, that is a reason to not call it, not a reason to relax the rule.

### 15.2 Tier B — NEEDS A PROXY (documented, NOT built)

Each of these is blocked by a missing `Access-Control-Allow-Origin`, a required secret, a long-running async job that needs server-side orchestration, or a rate limit too strict for per-user traffic.

| Service | Report it would yield | Endpoint | Why it needs a proxy |
|---|---|---|---|
| **NCBI E-utilities / EDirect** | Resolve arbitrary GenBank/RefSeq accessions, fetch FASTA/GenBank records, link to Gene/PubMed/dbSNP/ClinVar. | `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/` (esearch, efetch, esummary, elink, epost) | **No CORS headers at all.** Rate: 3 req/s unkeyed, 10 req/s with a free `api_key` — **and an api_key must never ship in public JS.** Usage policy discourages heavy unkeyed use. |
| **STRING** | Protein–protein interaction network figure + functional enrichment table for the proteins in the alignment. A strong visual for a report. | `https://string-db.org/api/{format}/{method}` — `network`, `enrichment`, `interaction_partners`, `get_string_ids` | CORS not documented or guaranteed. Guidelines require **≤1 request/sec** and a `caller_identity` param, and POST for many identifiers. Data CC-BY-4.0 (attribution). |
| **Reactome** | "Which pathways are enriched among these proteins" section plus linkable pathway diagrams. | ContentService `GET https://reactome.org/ContentService/…`; AnalysisService `POST https://reactome.org/AnalysisService/identifiers/` → token → results | Mostly CORS-OK (the Pathway Browser is client-side) but **verify per endpoint**; keep the two-step enrichment POST behind the proxy as the fallback. CC-BY-4.0. |
| **ELM (Eukaryotic Linear Motif)** | Short linear motifs / functional sites in disordered regions — complements InterPro's globular-domain view. | `http://elm.eu.org/instances.gff?…`; prediction `elm.eu.org/start_search/{seq}` | No CORS, **and prediction is rate-limited to roughly one request per few minutes per IP.** Requires a proxy with aggressive caching. Academic/non-commercial; attribution required. |
| **Rfam** | ncRNA family annotation on nucleotide alignments; family descriptions for the report. | Metadata `https://rfam.org/family/{acc}?content-type=application/json`; search (Infernal `cmscan`) `https://rfam.org/search/sequence` submit→poll | CORS on metadata not guaranteed; the `cmscan` search is an async job. |
| **PSIPRED** | Predicted secondary structure, disorder (DISOPRED) and domain boundaries **from sequence alone** — the secondary-structure track for rows with neither an experimental nor an AlphaFold structure. | `POST http://bioinf.cs.ucl.ac.uk/psipred/api/submission` + poll | CORS not documented; async job; HTTP endpoint. |
| **gnomAD / ClinVar (via NCBI)** | Population-frequency and clinical-significance variant tracks for clinically relevant genes. | NCBI Variation Services `https://api.ncbi.nlm.nih.gov/variation/v0/`; dbSNP/ClinVar via E-utilities | Inherits the NCBI CORS/key problem. **Prefer the Tier A routes instead**: Ensembl VEP + `/overlap` (client-side), or EBI Proteins API `/variation` which already serves dbSNP/ClinVar/COSMIC pre-mapped to UniProt residues. |
| **MAFFT-DASH** | The most interesting one blocked purely by CORS: a **lookup** (database latency, not a compute queue) of precomputed pairwise structural alignments for every PDB chain and domain — aligned sequences (`PRIMS1/2`), aligned DSSP (`SECOS1/2`), an equivalence string, RMSD, SEQID, NALIGN, and a `ROT` matrix for domain pairs. Searchable **by raw sequence**. Ideal for injecting structural anchors into a sequence MSA without running any structural aligner. | `https://sysimm.org/dash/REST1.0` — `/chains`, `/domains`, `/chain_search_sequence`, `/domain_alignments`, `/*_metadata`. NDJSON. | **No `Access-Control-Allow-Origin`.** Nothing else about it is browser-hostile — a ~30-line NDJSON proxy unlocks it entirely. Ceiling: **PDB-only coverage**, no predicted structures. `ROT` is always null for *chain* alignments — use domain alignments if you need the matrix. |

Also proxy-tier if ever wanted, and lower priority: NGPhylogeny.fr (Galaxy workflow orchestration, multi-stage), IQ-TREE/PhyML (no clean public REST — self-host the binary or bundle a WASM build for small inputs), MEME Suite (**no supported programmatic submission API and the maintainers explicitly discourage scripting the web server** — self-host, or reimplement FIMO-style PWM scanning client-side, which is the better answer), ScanProsite and SMART (both subsumed by the CORS-enabled InterPro API — do not integrate separately).

### 15.3 The three triggers that would ever justify building the proxy

Build the seams now. Build the proxy **only** if one of these actually happens:

1. **`api.esmatlas.com` goes dark**, or EBI changes its CORS policy. Mitigation is one Cloudflare Worker / Vercel function behind the existing `foldSequence()` signature (§14.1), holding an NVIDIA NIM key (1,000 free credits, 40 req/min) or a Biohub token. This is also the upgrade path to >400 aa novel sequences and ligand/DNA/RNA complexes.
2. **Real traffic to Foldseek / FoldMason.** Self-host MMseqs2-App via `docker-compose` — identical API on `localhost:8877`, your own CORS and your own limits. Pointing a public app at the shared academic queue is not acceptable at volume.
3. **MAFFT-DASH becomes worth it** — i.e. structural anchors from precomputed PDB alignments prove valuable enough to justify ~30 lines of NDJSON proxying plus hosting.

A fourth, softer trigger: if you decide the EBI contact email should not be visible in the user's network tab. That is a *preference*, not a requirement — the email is a fair-use contact for abuse notices, not a secret. The current design (user-entered, stored in `localStorage`, never hardcoded) is the correct answer for a no-backend tool.

---

## 16. Reserved Extension Point: AI Assistance (not built)

**Nothing in this section ships. No AI code, no model calls, no API keys, no dependency.** This section exists so that a future AI layer slots into a defined interface instead of being retrofitted into the core, and so that the guardrails are decided now — while it costs nothing — rather than under feature pressure later.

The tool is deterministic, offline-capable and dependency-light by design. That is a feature, not an absence. Any AI layer must preserve all three.

### 16.1 The four non-negotiable guardrails

1. **Retrieval-grounded, never generative-about-facts.** A model may phrase, summarise, or explain. It may never *produce* a number, a coordinate, a score, or an annotation. Every factual claim in any generated text must be traceable to something the app computed locally (§9) or fetched from a Tier A service (§15) — and the underlying evidence must be displayed alongside the prose with its source link.
2. **The model emits an inspectable query AST — never code, and nothing is ever `eval`'d.** The interface is function/tool-calling against a small, closed, typed selection DSL. The emitted AST is **shown to the user, is hand-editable, and executes deterministically** against the in-memory alignment matrix. This means the result is reproducible without the model, auditable by a reviewer, and safe by construction. If a request cannot be expressed in the DSL, the correct behaviour is to say so — never to fall back to generating code.
3. **Bring-your-own-key.** The user supplies their own provider key, stored in `localStorage`, used directly from the browser. We ship no key, proxy no calls, and pay for no tokens. If no key is present, every AI affordance is simply absent — not greyed, not upsold. This keeps the no-backend constraint intact and makes the cost model honest.
4. **Aggregate statistics only — raw unpublished sequences NEVER leave the browser.** The model receives a grounding payload of *derived* facts: column count, row count, alphabet, group tags, per-column conservation scores, gap fractions, consensus string, motif hits, and the names of available annotation tracks. It does not receive the alignment. A user may explicitly opt in to sending a specific named region for a specific question, with a dialog that states exactly what will be transmitted. The default is off, and the default is the promise the tool makes on its front page.

### 16.2 The interface

Two boundaries, mirroring §14.1's philosophy — one function each, and the rest of the app never knows an AI exists:

```ts
// Boundary 1 — natural language → typed, inspectable selection AST.
// Returns the AST; the caller executes it. Returns null if the request
// is not expressible in the DSL. NEVER returns code.
type SelectionAst = /* closed union: conservation threshold | group membership |
                       motif regex | gap fraction | column range | residue property |
                       and/or/not composition */;
async function nlToSelection(
  utterance: string,
  grounding: AlignmentGrounding,   // aggregate stats ONLY — see guardrail 4
): Promise<SelectionAst | null>;

// Boundary 2 — deterministic facts → polished prose.
// The facts object is authoritative; the model may only rephrase it.
async function narrate(
  facts: ProvenanceManifest | RegionFacts | ConservationSummary,
  kind: 'methods' | 'caption' | 'explain-region' | 'summary',
): Promise<string>;
```

`AlignmentGrounding` is a hard-coded, reviewed projection of app state. Adding a field to it is a deliberate privacy decision that requires updating the disclosure dialog — that friction is intentional.

### 16.3 Feature ideas parked behind this point

Recorded with their honest effort and their dependency on non-AI work that must exist first:

| Idea | What it does | Prerequisite (non-AI) |
|---|---|---|
| **NL selection queries** | *"columns fully conserved in mammals but variable in fish"*, *"positions with >2 cysteines"*, *"gap columns in the C-terminus"* → an AST that highlights the result. The category-defining UX for "any scientist". | **The selection DSL and its interpreter — which are worth building on their own merits**, with a typed query bar, no model involved. Build the DSL first; the model is a thin front end onto it. |
| **Methods & figure-caption generation** | From the provenance manifest (aligner + exact version, full parameter set, input SHA-256 hashes, trimming steps, tree method, timestamps) draft publication-ready Methods text and a caption. | **The provenance manifest**, which is a v1 item regardless. The deterministic template already produces 90% of the value; the model only polishes phrasing. |
| **Explain-this-region** | Select a block → local descriptors (hydrophobicity periodicity → possible TM helix, N-terminal signal-peptide pattern, charge/cysteine spacing) combined with overlapping InterPro/UniProt features → a grounded interpretation with evidence links. | The property engine (§10) and the annotation fetch (§15 Tier A). Both must be able to answer the question *without* the model first. |
| **Auto-summary of conserved regions** | Conserved blocks + motif hits + domain annotations → a narrated first-pass summary with explicit confidence caveats. | Conserved-block detection and motif scanning (§9). |
| **Aligner recommender rationale** | The recommender itself is a **deterministic rule engine** over cheap input statistics (sequence count, length CV, k-mer identity estimate, alphabet, indel structure). **That ships in v1 with no AI.** A model may only write the human-readable explanation of a decision the rules already made. | The rule engine — which is the actual feature. |

The pattern is consistent and it is the whole point: **every one of these is a deterministic feature with an optional prose layer on top.** Build the deterministic feature. If the prose layer never arrives, nothing is missing.

---

## 17. Roadmap, Risks, Licensing & Glossary

### 17.1 Roadmap

#### MVP — 100% static, no backend, no proxy

**`msa-lite.html` (single self-contained file, zero build):**

- [ ] Paste / file / drag-drop input; FASTA + Clustal parse; alphabet auto-detect (user-overridable)
- [ ] Coordinate-map core with unit tests **written first** (§6)
- [ ] **biomsa** alignment (pure JS, MIT, bundles inline) or accept pre-aligned input
- [ ] SVG-first renderer: wrap / zoom / ruler / minimap
- [ ] Colour schemes: ClustalX, Zappo, Taylor, hydrophobicity, nucleotide, purine/pyrimidine, %identity, conservation
- [ ] **Charge overlay with live pH slider** (Henderson–Hasselbalch) + hydrophobicity + volume
- [ ] Consensus track, entropy track, sequence logo (with the `e_n` correction)
- [ ] Nucleotide overlays: purine/pyrimidine, strong/weak, GC window, codon colouring, translation
- [ ] User annotations + hover/pinned tooltip inspector
- [ ] Export: **editable SVG**, hi-DPI PNG, FASTA/Clustal; JSON project save/load
- [ ] **Reduced view-only structure panel**, clearly labelled: AFDB/ESMFold fetch, column↔residue highlight, conservation painting. **No superposition**, with a link to the full app.

**Bundled site `/app` (Vite + TS) — MVP tier:**

- [ ] Mol\* structure panel behind a dynamic import (~5 MB; MSA-only users never pay)
- [ ] **Path A**: header sniff → MD5 → UniParc → Swiss-Prot → AlphaFold DB v6, URLs read from the API JSON (§14.2)
- [ ] **Path B**: ESMFold with **all five gotchas handled** — simple-request shape, 400 aa gate, alphabet validation, retry-once-on-5xx + 120 s timeout, ×100 pLDDT rescale (§14.3)
- [ ] pLDDT confidence colouring + conservation painting via `CustomElementProperty` (§14.6)
- [ ] Column↔residue linkage **with AFDB offset reconciliation** (§14.4)
- [ ] IndexedDB cache keyed by sequence hash; provenance + CC-BY attribution permanently visible (§14.7)
- [ ] WASM aligners (kalign, MUSCLE3 via self-hosted Aioli) + EBI remote (Clustal Omega, MAFFT, T-Coffee) + engine picker

#### v1 — still no backend. **This is the release where the tool becomes differentiated.**

- [ ] **Overlay 2+ structures** with MSA-column-driven `superpose()` → **RMSD over exactly the selected columns**
- [ ] `tmAlign()` → TM-score + **structure-correspondence track rendered against the sequence alignment**
- [ ] **Per-column CA-deviation colouring** on the overlaid set (mode 4 — the payoff)
- [ ] pLDDT < 70 exclusion toggle with excluded count, ON by default
- [ ] Per-structure identity colouring, show/hide per row
- [ ] JSD (Capra–Singh) **with Henikoff weighting**; pairwise-identity heatmap; NJ/UPGMA tree → Newick, rendered with phylotree.js
- [ ] More formats: Phylip (both), Stockholm, **A2M/A3M with correct case/dot semantics**, NEXUS, MSF, Selex
- [ ] Accession fetch (UniProt / Ensembl); GFF3/BED import-export with coordinate reconciliation
- [ ] Feature-annotation fetch: UniProt / EBI Proteins / InterPro / PDBe
- [ ] Nucleotide: 6-frame, ORF, restriction sites, GC-skew
- [ ] Figure studio: journal presets, column-range subsetting, fonts, CVD simulator; **vector PDF** via svg2pdf + jsPDF
- [ ] **Provenance manifest** (aligner + version + params + input SHA-256) with one-click re-run
- [ ] Deterministic **aligner recommender** (rule engine, no AI)
- [ ] Selection DSL + typed query bar (no AI)

#### v2 — optional dependencies, larger bets

- [ ] RCSB Pairwise Alignment API for `fatcat-flexible` and `ce-cp` (§14.8 D1)
- [ ] `tmalign-wasm` vendored + frozen, Worker, `-I` constrained mode: *"score my MSA structurally"* (D2)
- [ ] FoldMason N-way structural MSA + Foldseek homologue search — explicit user action only, or self-hosted (D3)
- [ ] Structure-guided realignment of a selection (D4) — **after** undo and column invariants are solid
- [ ] mini3di 3Di track + 3Di-aware alignment (D5)
- [ ] WebGL/canvas escalation for very large alignments (dual representation: WebGL for interaction, SVG for export)
- [ ] ML trees; coevolution ↔ 3D contact coupling; variant/VCF overlays
- [ ] SIFTS / experimental-PDB residue mapping
- [ ] CRDT real-time collaboration; embeddable widget
- [ ] The reserved AI layer (§16), if and only if the deterministic features underneath it exist first

### 17.2 Risks and mitigations

| Risk | Detail | Mitigation |
|---|---|---|
| **Single-threaded WASM performance** | GitHub Pages cannot set COOP/COEP headers, so **no `SharedArrayBuffer`, no threads**. All in-browser aligners run single-threaded, well below native throughput. Fine for tens-to-low-hundreds of gene-length sequences; **memory-bound and can crash a tab** on thousands of sequences or genome-length input. MUSCLE v5 and MAFFT are the heaviest. biomsa switches to full O(n·m) NW above **1600 residues**. | Default to **kalign** (small, fast, real MSA binary with proven in-browser demos). Offer MUSCLE3 as the heavier "higher quality" option. Escalate to the **EBI Job Dispatcher** for large jobs — that tier exists precisely for this. Estimate cost from input size **before** starting and warn with a concrete number. Run everything in a Worker. Cap/subsample N for the O(N²) distance matrix and O(N³) NJ. |
| **The editing + custom-colour + SVG-export custom build burden** | **No existing library does all three.** msa.js (archived 2022), react-msa-viewer (stale, last release 2021), Nightingale (maintained, MIT, but a viewer), AlignmentViewer 2.0 (beta, broken tests) — all are viewers with canvas/WebGL rendering and **PNG-only export**. JalviewJS is the only real editor and is a transpiled-Java GPLv3 app that is awkward to embed. So we are building a renderer. | Accept it — it is the deliberate architectural bet (SVG-first gives editing hit-testing *and* publication-quality vector export from **one** representation). De-risk by **reusing rather than reinventing**: take colour-scheme definitions from the msa.js / Nightingale ecosystem (BSL-1.0 / MIT) instead of retyping them. Keep the renderer layered (glyph · overlay · track) so a WebGL escalation is additive. Ship the small-alignment case perfectly before optimising the large one. |
| **Remote dependency: EBI** | The entire remote-aligner tier rests on EBI keeping `ACAO: *`. Wide open today, verified on every endpoint including the POST preflight. No SLA — maintenance windows and queue backpressure are normal. Results purged after ~7 days. | Polling with backoff; explicit `ERROR`/`FAILURE`/`NOT_FOUND` handling; low concurrency well under the 30-job limit; fetch and persist results client-side immediately. The 20-line Worker proxy is cheap insurance that can be added later **without touching the call flow**. |
| **Remote dependency: ESMFold** | `api.esmatlas.com` is a **legacy, effectively unowned Meta endpoint**; the team migrated to Biohub. ~1 in 6 cold requests 504. No deprecation notice, fully live today. | The `foldSequence()` seam (§14.1) — one function, three sources, one signature. Retry-once-on-5xx + 90–120 s timeout. Path A carries most traffic anyway, and Path A depends on EBI/UniProt, not Meta. |
| **Email exposure (EBI)** | The required `email` param is visible in client JS and in the user's network tab. | It is a **fair-use contact for abuse notices, not a credential** — say so in the UI. **User-entered, stored in `localStorage`, never hardcoded, never shared.** Anyone uncomfortable with it uses the local WASM engines instead. |
| **Correctness traps that erode scientist trust** | The failure mode is not a crash — it is a **plausible wrong number**, which is worse. Seven specific traps, all documented: (1) **A2M/A3M case-and-dot semantics** — uppercase = match, lowercase = insert, `-` = deletion gap, `.` = insert gap, A3M omits insert padding; generic FASTA parsers corrupt this silently. (2) **Gap policy in entropy/JSD** must be explicit (ignore + renormalise vs 21st symbol) and gappy columns down-weighted, or they look falsely conserved. (3) **JSD without Henikoff sequence weighting** makes redundant alignments look over-conserved. (4) **Percent identity has several incompatible denominators** (Clustal PID1–4). (5) **Kimura protein correction is invalid for p ≥ 0.75.** (6) **Sequence logos need the small-sample correction `e_n = (s−1)/(2·ln2·N)`** or information content is inflated for shallow alignments. (7) **ESMFold pLDDT is 0–1, AlphaFold is 0–100.** | Every one gets an explicit, named, unit-tested implementation and a **visible label in the UI stating the convention in force** ("PID: Clustal definition 1 — identities / aligned columns excluding gaps"). Cross-check against reference tools: charge/pI vs EMBOSS `iep` and Expasy ProtParam; translation vs a known ORF. Where a heuristic cannot reproduce the reference tool bit-for-bit (trimAl-like, Gblocks-like, motif blocks) **label it "-like"**, keep it non-destructive with a live preview, and never present it as the reference implementation. |
| **Dependency staleness** | LogoJS: MIT but last released 2020, React-16-era. `tmalign-wasm`: v0.0.6, last publish 2023-01-30, **GitHub repo currently 404s**. biomsa: ~26 stars, last release Jan 2024, less accurate than the C tools on hard alignments. The `biosustain/neighbor-joining` npm package: 2016, **no visible LICENSE file — a real legal risk.** BioJS `biojs-io-*` modules: largely unmaintained since 2016–2018. | **Vendor and freeze anything unmaintained** rather than depending on the registry (tmalign-wasm, LogoJS). **Port algorithms rather than take unlicensed packages** — neighbor-joining is ~100 lines; write it. Hand-roll the format parsers (§12) rather than inherit BioJS bit-rot. Self-host the biowasm `.wasm`/`.js` assets under `/app/vendor/biowasm/` instead of `cdn.biowasm.com` — that is also what makes the app genuinely offline-capable and version-pinned. Pin every version; no floating ranges. |
| **Canvas / SVG export fidelity** | The top failure modes are all silent: unembedded stylesheet CSS, unembedded fonts, and cross-origin `<image>` hrefs (which **taint the canvas so `toBlob()` throws**). Very large alignments exceed the browser max canvas dimension (~16k–32k px). `svg2pdf.js` needs non-core fonts **explicitly embedded into jsPDF** or text shifts or silently falls back to a core font. | **Inline all CSS and fonts into the SVG; embed all assets as data URIs; keep `<text>` as `<text>`** (never outline — Illustrator/Inkscape editability is the point). For PNG, tile or cap the DPI against the max-dimension limit and warn when capping. For PDF, embed fonts explicitly and visually diff the output once per release. Use `html-to-image` only for quick raster snapshots, **never** for an editable figure. |
| **Mol\* bundle size** | ~5 MB. An MSA-only user should never download it. | Dynamic import on first structure interaction. Deep `molstar/lib/…` imports for tree-shaking. Drop the mp4-export extension (~0.5 MB). Code-split the whole `structure/` module. |
| **Project schema drift** | Old project JSON files break when the app evolves. | Explicit `schemaVersion` field from day one, plus a migration chain. Optional pako gzip for large alignments. Test that v1 files still load at every release. |
| **Fair-use abuse of shared academic queues** | Pointing a public app at Foldseek/FoldMason/MEME/ELM can get an endpoint closed **for everyone**, not just us. | Tier B is documented and not built. If any of it ships: explicit user-initiated action only, RATELIMIT/MAINTENANCE handling as first-class UI states, content-hash caching, visible citations, or self-host. |

### 17.3 Licensing

**Our code: MIT.** The following classification is what keeps that clean.

| Component | Licence | Obligation / note |
|---|---|---|
| **biowasm + Aioli** (WASM loader) | MIT | Self-host the assets; no obligation beyond notice. |
| **biomsa** (`ppillot/biomsalign`) | MIT | Bundles inline into `msa-lite.html`. |
| **Mol\*** (`molstar@5.11.0`) | MIT | Every source file header confirms it. The TM-align port (Diego del Alamo) is MIT under the Mol\* umbrella. No attribution burden beyond MIT; cite Zhang & Skolnick for TM-score if publishing. |
| **phylotree.js** | MIT | Tree rendering. |
| **LogoJS** (`weng-lab/logojs-package`) | MIT | Prefer the plain-JS bundle to avoid React-16 peer-dep friction. Vendor it — last release 2020. |
| **phylocanvas.gl** | MIT | Only if very large trees are needed; provide an SVG fallback. |
| **svg2pdf.js, jsPDF, FileSaver.js, Canvg, PixiJS, ml-hclust** | MIT | Standard notice only. |
| **tmalign-wasm** | MIT (wrapper) | Underlying TMalign C++ carries a permissive ISC-style grant: **retain header notices, reference info and copyright in all copies**, and cite Zhang & Skolnick NAR 2005. |
| **mini3di** | BSD-3-Clause | The foldseek-derived portions were **relicensed with the permission of the Foldseek authors** — no GPL contamination for a JS port. **But `mat3di`, the substitution matrix, is GPL-3.0 — handle separately or refit.** |
| **msa.js / biojs-io-\*** (colour-scheme definitions, if reused) | Boost Software License 1.0 | Permissive; historically requested an attribution link — honour it. |
| **kalign 3.3.1** | **GPL-3.0** | **Fine**: shipped as a separate WASM binary loaded by the MIT Aioli loader, not linked into our source. Do not copy kalign source into our tree. |
| **MUSCLE** (v3 GPL-compatible, v5 GPLv3) | **GPL** | Same reasoning — separate binary. |
| **Clustal Omega (GPL-2.0), MAFFT (BSD-style), T-Coffee (GPL-3.0), FAMSA (GPL-3.0)** | mixed | **Called over HTTP via EBI Job Dispatcher — never linked.** No copyleft reach. |
| **Foldseek / FoldMason** | **GPL-3.0** | **Called over HTTP** (or self-hosted as separate binaries). No linking, no contamination. |
| **trimAl / Gblocks** | GPL | **Reimplement the documented heuristics; do not bundle the binaries.** Label our versions "-like". |
| **UniProt data** | **CC-BY-4.0** | **Attribution obligation** — persistent credit where UniProt-derived features are shown. |
| **AlphaFold DB** | **CC-BY-4.0** | **Attribution obligation** — persistent credit line in the structure panel (§14.7), carried into exported figures containing a structure. |
| **ESM Atlas / ESMFold output** | **CC-BY-4.0** (academic **and** commercial, per the REMARK 1 block) | **Attribution obligation** — same treatment. Copyright Meta Platforms, Inc.; subject to Meta Open Source Terms of Use. |
| **InterPro / Pfam, Reactome, STRING** | CC-BY-4.0 | Attribution where displayed. STRING additionally requires a `caller_identity` param. |
| **PDB (RCSB/PDBe) data** | **CC0 / public domain** | No obligation; cite as good practice. |
| **REBASE** (restriction enzyme patterns) | free for academic use — **verify commercial terms** | **Attribution required.** Bundle the patterns and cache; do not hot-link. |
| **NCBI resources** | US Government public domain | Standard usage guidelines; never ship an `api_key` in public JS. |
| **Ensembl** | Apache-2.0-style, largely unrestricted | Honour the 15 req/s limit. |
| **Pyodide / Biopython** (optional "exact reference" mode only) | MPL-2.0 / Biopython (BSD-style) | Opt-in only — multi-MB download with CSP and offline implications. |
| **DO NOT USE: `biosustain/neighbor-joining`** | **no visible LICENSE file** | Legal risk. Port the ~100-line algorithm instead, or use CDC's browser build. |
| **AlphaFold2 weights via third-party SaaS** | **CC-BY-NC-4.0** (non-commercial) | Relevant only if a proxy is ever built onto a vendor that wraps AF2 weights. AFDB *data* is CC-BY-4.0 and unaffected. |

### 17.4 Required citations

Ship these in an "About / Cite" panel, and emit them into generated Methods text:

- **TM-score / TM-align** — Zhang & Skolnick, *Nucleic Acids Res.* 33:2302–9 (2005). US-align: Zhang, Shine, Pyle & Zhang, *Nat. Methods* 19:1109–1115 (2022); Zhang, Freddolino & Zhang, *Nat. Protoc.* 21:517–541 (2026).
- **Mol\*** — Sehnal et al., *Nucleic Acids Res.* (2021).
- **RCSB Pairwise Structure Alignment** — Bittrich et al., *Bioinformatics* 40(6):btae370 (2024), plus the underlying method (FATCAT / CE / TM-align).
- **Foldseek** — van Kempen et al., *Nat. Biotechnol.* 42:243–246 (2024). **FoldMason** — Gilchrist, Mirdita & Steinegger, *Science*, doi:10.1126/science.ads6733 (2026).
- **AlphaFold** — Jumper et al. (2021) and Varadi et al. (AlphaFold DB). **ESMFold** — Lin et al., *Science* (2023).
- **JSD conservation** — Capra & Singh, *Bioinformatics* (2007). **Sequence weighting** — Henikoff & Henikoff (1994). **Sequence logos** — Schneider & Stephens (1990).
- **EMBL-EBI Job Dispatcher** — Madeira et al. (2024). **UniProt** — The UniProt Consortium (current release).
- Whichever aligner the user actually ran, **with its exact version**, pulled from the provenance manifest — not a hardcoded string.
- 3Dmol.js (Rego & Koes, *Bioinformatics* 2015) and NGL (Rose et al., *Bioinformatics* 2018) only if either is ever used.

### 17.5 Glossary

| Term | Definition |
|---|---|
| **A2M / A3M** | Aligned-FASTA dialects with case-and-dot semantics: **uppercase = match state, lowercase = insert state, `-` = deletion gap, `.` = insert gap**. A3M omits insert padding entirely. Generic FASTA parsers destroy this silently. |
| **AFDB** | AlphaFold Protein Structure Database (`alphafold.ebi.ac.uk`). A **lookup of precomputed models keyed by UniProt accession — not a folding service.** Currently model **v6**. |
| **Alphabet descriptor** | The swappable object that makes protein and nucleotide **one engine, two configurations**: symbol set, IUPAC ambiguity codes, gap characters, default colour schemes, default substitution matrix, property tables. |
| **`auth_seq_id` (author numbering)** | The depositor's residue numbering in a structure file. Arbitrary — may start negative, skip, or carry insertion codes. **Display-only; never an array index.** |
| **BinaryCIF (`.bcif`)** | Compact binary encoding of mmCIF. Mol\*-native, much smaller than PDB text. Preferred transport for large structures. |
| **CA Loci** | A `StructureElement.Loci` restricted to C-alpha atoms — the atom set fed to Mol\*'s `superpose()`/`tmAlign()`. Must be **pre-matched and in column order** (§14.5). |
| **Composition matrix** | The single per-column symbol-frequency matrix built in one pass, from which consensus, entropy, JSD, logo PPMs, gap/coverage and composition statistics are all derived (§9). |
| **Coordinate map** | The per-row **gapped↔ungapped** index mapping. The spine of the whole app (§6): every property, feature, codon, charge value, tooltip and structure link is computed in ungapped space and projected onto columns through it. |
| **CORS simple request** | A cross-origin request that skips the `OPTIONS` preflight — limited methods, and only `text/plain`, `multipart/form-data`, or `application/x-www-form-urlencoded` content types, with no custom headers. **Required shape for the ESMFold call** (§14.3). |
| **CVD** | Colour-vision deficiency. Palettes must be CVD-safe and the figure studio ships a live simulator. |
| **`ElementIndex`** | Mol\*'s **per-atom** index type. The key of a `CustomElementProperty` value Map — per-residue scores must be expanded across `residueAtomSegments` (§14.6). |
| **ESMFold** | Meta's single-sequence (no MSA) structure predictor. In this app: `api.esmatlas.com`, ≤400 aa, **pLDDT on a 0–1 scale**, five gotchas (§14.3). |
| **Foldseek / FoldMason** | Structural search / N-way structural MSA over the 3Di alphabet, GPL-3.0, reachable via `search.foldseek.com`. **Shared academic queue — deferred** (§14.8 D3). |
| **Henikoff weighting** | Position-based sequence weighting that down-weights redundant sequences. **Omitting it makes redundant alignments look over-conserved** — mandatory input to JSD. |
| **`label_seq_id`** | Canonical mmCIF residue numbering: 1-based, gapless, 1..L of the entity. **The numbering to use internally.** |
| **JSD (Jensen–Shannon divergence)** | The flagship conservation score (Capra & Singh 2007): divergence of a column's weighted distribution from a background distribution. Requires Henikoff weighting and an explicit gap policy. |
| **mini3di** | A tiny (1,032-byte weight file) reimplementation of the 3Di encoder — two ReLU dense layers plus a 20-centroid quantiser over a 10-dim geometric descriptor. BSD-3-Clause. |
| **MSA** | Multiple sequence alignment. |
| **PAE** | Predicted Aligned Error — AlphaFold's inter-residue confidence matrix. Distinct from pLDDT, and frequently over-interpreted. |
| **PID** | Percent identity. Has **several incompatible denominator definitions** (Clustal PID1–4); pick one, implement it, and **label it in the UI**. |
| **pLDDT** | Per-residue model confidence in the B-factor column. **AlphaFold: 0–100. ESMFold: 0–1.** Bands: >90 very high, 70–90 confident, 50–70 low, <50 very low. Residues <70 are excluded from superposition by default. |
| **Provenance manifest** | The machine-readable record of aligner + exact version + full parameters + input SHA-256 hashes + trimming steps + tree method + timestamps. Powers reproducibility, one-click re-run, and generated Methods text. |
| **RMSD** | Root-mean-square deviation of superposed atom positions, in Å. **Only comparable at similar size and coverage — always display aligned length beside it.** |
| **SIFTS** | EBI's residue-level mapping between PDB chains and UniProt sequences. **Out of MVP scope** (§14.4). |
| **`superpose()`** | Mol\*'s Kabsch/SVD superposition. **Pairs atoms by ordinal position** — feed it CA Loci built from shared MSA columns in column order and it yields RMSD over exactly those columns. Silently truncates and returns garbage if inputs are unmatched. |
| **3Di** | Foldseek's 20-state structural alphabet describing each residue's geometric relationship to its nearest 3D interaction partner. Turns structure comparison into ordinary sequence alignment with a 3Di substitution matrix. |
| **TM-score** | Length-normalised structural similarity, 0–1. **>0.5 = same fold; ~0.17 = random.** Asymmetric — `tmScoreA` and `tmScoreB` normalise by different chains; show both. |
| **`TransformStructureConformation`** | The Mol\* state transform that applies a 4×4 matrix to a structure. **On re-superposition, UPDATE the existing tagged cell — re-inserting stacks transforms silently.** |
| **UniParc / UPI** | UniProt's non-redundant sequence archive, searchable by MD5 or CRC64 checksum. The bridge from a pasted sequence to a UniProt accession (§14.2). |

---

## Document provenance

This specification was derived from three live-verified research passes (14 specialist agents)
covering: browser-feasible alignment engines and remote APIs; MSA viewer/editor libraries and
figure-export paths; conservation and phylogenetics algorithms; annotation and physicochemical
property systems; competitor feature audits; and protein structure prediction and superposition.
Endpoints, CORS behaviour, size limits and numeric scales recorded here were checked against the
live services at the time of writing. **Re-verify before relying on any third-party endpoint** —
§14.3 and §15 flag the ones known to be fragile.
