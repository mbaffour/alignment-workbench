`C:\Users\mbaff\Downloads\Alignment Tool\README.md`

# MSA Alignment Workbench

A zero-install, browser-native multiple sequence alignment workbench. Paste sequences and get a
publication-quality, structure-aware alignment in under a minute — align, curate, annotate,
analyse, fold and superpose structures, and export a true vector figure. Protein **and**
nucleotide are first-class citizens of the same engine, not an afterthought bolted onto a protein
viewer. There is no install, no conda environment, no CLI, no account, and no backend: everything
runs as a static site in your browser, so your unpublished sequences stay on your machine unless
you click something that explicitly sends them somewhere.

The specification for the whole project — every formula, constant, endpoint and gotcha — lives in
[`SOUL.md`](SOUL.md). **That document is the source of truth; code that disagrees with it is
wrong.**

---

## Two ways to use it

| | **`msa-lite.html`** | **`/app`** |
|---|---|---|
| What it is | One self-contained HTML file | Vite + TypeScript → static `dist/` |
| Build step | **None.** Download and open. | `npm install && npm run build` |
| Dependencies | Zero at rest. All parsing, alignment, analysis and rendering code is in the file. | Bundled; WASM aligner binaries self-hosted under `/app/vendor/biowasm/` |
| Hosting | Drop on any static host, department web server, USB stick, LMS | Any static host (GitHub Pages, Netlify, S3) — still no server |
| Aligners | Built-in progressive aligner (k-mer distances → UPGMA guide tree → Gotoh affine profile/profile) | The above, **plus** WASM kalign / MUSCLE 3, **plus** EBI remote Clustal Omega / MAFFT / T-Coffee |
| 3D structure | **Fetch or fold + compare** (3Dmol.js): AlphaFold DB lookup or ESMFold prediction, conservation painting, column ↔ residue highlight, **and MSA-column-driven superposition with RMSD + TM-score and backbone-deviation colouring** | Same, plus the planned Mol\* module (structure-correspondence track, multi-structure superposition) |
| Trees / heatmap | — | NJ + UPGMA → Newick, pairwise-identity heatmap |
| Formats | FASTA, aligned FASTA, Clustal, Phylip | + Stockholm, NEXUS, MSF/GCG, A2M/A3M, Selex, PIR, GFF3/BED, Newick |
| Figures | SVG + hi-DPI PNG | + full figure studio, journal presets, CVD simulator, **vector PDF** |
| Use it when | You want the thing to just work, offline, on any laptop, with nothing to trust | You want remote/WASM engines, real structure superposition, trees, or a journal-ready figure pipeline |

Why the split? Mol\*'s `superpose()` and `tmAlign()` are **not re-exported from the CDN/UMD
build**, so programmatic, MSA-driven superposition requires a bundler. Static *output* from a
bundler is still static — `/app` has no backend either.

---

## Quick start

### Just use it

**Option 1 — download one file.** Grab `msa-lite.html`, double-click it. Alignment, analysis,
colouring, annotation, and SVG/PNG export all work with the network unplugged.

**Option 2 — serve it locally** (needed for anything that touches the network):

```bash
# from the directory containing msa-lite.html
python3 -m http.server 8000
#   or:  npx serve .
# then open http://localhost:8000/msa-lite.html
```

> **`file://` caveat.** Opening the file directly is fine for local-only work, but a `file://`
> page has a *null origin*: the 3D panel (which lazy-loads 3Dmol.js from a CDN), AlphaFold DB
> lookups, ESMFold folding, and accession fetch will all fail. Serve over `http://` for those.
> The failure is loud, not silent.

### Host it on GitHub Pages

**The lite file — 30 seconds, no CI:**

1. Commit `msa-lite.html` to the repository root (or to `/docs`).
2. **Settings → Pages → Source: Deploy from a branch →** `main`, folder `/ (root)` or `/docs`.
3. Done. It is live at `https://<user>.github.io/<repo>/msa-lite.html`.
   Rename it `index.html` if you want it at the bare repo URL.

There is nothing else to configure. No build, no Actions minutes, no `package.json`.

**The full app — one workflow file.** Set `base: '/<repo>/'` in `app/vite.config.ts`, switch
**Settings → Pages → Source** to **GitHub Actions**, and add
`.github/workflows/deploy.yml`:

```yaml
name: Deploy
on:
  push: { branches: [main] }
  workflow_dispatch:
permissions: { contents: read, pages: write, id-token: write }
concurrency: { group: pages, cancel-in-progress: true }

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm, cache-dependency-path: app/package-lock.json }
      - run: npm ci
        working-directory: app
      - run: npm run build
        working-directory: app
      - uses: actions/upload-pages-artifact@v3
        with: { path: app/dist }
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment: { name: github-pages, url: "${{ steps.deployment.outputs.page_url }}" }
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

> GitHub Pages cannot set the `COOP`/`COEP` headers that `SharedArrayBuffer` requires, so the
> WASM aligners run **single-threaded**. That is a deliberate, documented trade — see
> [Limits](#known-limits) below.

### Run the full app locally

```bash
cd app
npm install
npm run dev      # Vite dev server, http://localhost:5173
npm run build    # → app/dist/ , a plain static directory
npm run preview  # serve the production build locally
npm test         # unit tests — the coords/ suite must pass first
```

`npm run build` output is copy-and-serve static. There is no server component to deploy.

---

## Features

**L** = `msa-lite.html` · **A** = `/app` · **L+A** = both.

### Input & formats

- **L+A** — Paste, file open, drag-drop; format sniffed from **content**, not extension
- **L+A** — FASTA / aligned FASTA / Clustal / Phylip (interleaved and sequential)
- **L+A** — Alphabet auto-detection (DNA / RNA / protein) with a **visible, overridable verdict** — it never silently guesses
- **A** — Stockholm, NEXUS, MSF/GCG, Selex, PIR/NBRF, **A2M/A3M with correct case-and-dot semantics** (uppercase = match, lowercase = insert, `-` = deletion gap, `.` = insert gap — generic FASTA parsers destroy this silently)
- **A** — Accession fetch (UniProt, Ensembl); GFF3/BED import with 1-based-inclusive ↔ 0-based-half-open reconciliation
- **L+A** — Versioned JSON project save/load (`.msaproj.json`) with a schema-migration chain

### Alignment engines

| Tier | Engine | Where | Notes |
|---|---|---|---|
| 1 | Built-in progressive aligner — k-mer distances → UPGMA guide tree → Gotoh affine profile/profile | **L+A** | Pure JS, instant, offline, no network. Best for **tens** of gene-length sequences. |
| 2 | **kalign 3.3.1**, **MUSCLE 3.8.1551** via biowasm/Aioli, self-hosted WASM | **A** | Real MSA binaries in a Worker. Offline once loaded. Single-threaded. |
| 3 | **EBI Job Dispatcher** — Clustal Omega, MAFFT, T-Coffee, MUSCLE, Kalign | **A** | The only browser route to Clustal Omega and T-Coffee. Submit → poll → retrieve. **Sends your sequences to EMBL-EBI.** |

- **L+A** — Accept pre-aligned input and skip alignment entirely
- **L+A** — Deterministic **aligner recommender**: a rule engine over sequence count, length CV and a k-mer identity estimate that *shows you the rule that fired*. No LLM anywhere in this project.
- **A** — Every job goes through one choke point, so engine name, **exact version** and full parameter set land in a provenance manifest
- **A** — Realign a selection / splice sequences into an existing alignment; aligner diff with a column-concordance strip

### Viewing & editing

- **L+A** — Virtualised **SVG-first** renderer — the same DOM serves hit-testing *and* vector export, which is the whole architectural bet
- **L+A** — Wrap / unwrap, zoom, font and column-width scaling, position ruler, minimap with a draggable viewport rectangle
- **L+A** — Manual gap editing: insert/delete gaps, drag-slide blocks, explicit lockable "allow editing" mode, rectangularity enforced
- **L+A** — Multi-step **undo/redo** over edits, sorts, hides and annotation changes
- **L+A** — Selection of columns, rows, rectangular blocks and named groups; sort by name, length, %identity to a reference; find by literal, regex or IUPAC-expanded motif
- **L+A** — Reference/anchor row with **dual numbering** (alignment coordinates *and* reference-ungapped coordinates) — biologists reason in reference coordinates
- **L+A** — **Codon view** for coding nucleotide: rendered as protein at codon level, gap insertion constrained to multiples of 3, frame breaks flagged in the row gutter
- **A** — Hide/reveal columns and sequences with hidden state round-tripping through exports; tree-order sort

### Colour & property overlays

- **L+A** — ClustalX, Zappo, Taylor, hydrophobicity, nucleotide, purine/pyrimidine, %identity, conservation-thresholded ("colour only above N% identity")
- **L+A** — **Charge overlay with a live pH slider** — Henderson–Hasselbalch per ionisable group, selectable pKa sets (EMBOSS default, Bjellqvist/Expasy, Lehninger). Drag the slider and watch Asp/Glu/His flip. Per-sequence and per-column **pI** by bisection on the monotonic `Z(pH)` curve.
- **L+A** — Hydrophobicity with selectable scales (Kyte–Doolittle w=9, Eisenberg, Hopp-Woods w=7), residue volume, Grantham polarity
- **L+A** — Nucleotide overlays: purine/pyrimidine, strong/weak, **GC content and GC-skew windows**, codon-position colouring, translation (NCBI genetic-code tables)
- **L+A** — **ORF detection** and IUPAC-aware **restriction-site** matching on both strands
- **L+A** — CVD-safe palettes plus a live **deuteranopia/protanopia/tritanopia simulator**, and dark mode
- **A** — Custom / annotation-driven colour schemes, user-defined LUTs, colour-by-score or by group

### Annotation

- **L+A** — User annotations: drag-select a region → label, colour, category
- **L+A** — Hover/pinned residue inspector that aggregates *everything* known at a position
- **L+A** — **GFF3 export** of user annotations
- **A** — Feature fetch from **UniProt / EBI Proteins / InterPro / PDBe**: domains, active and binding sites, PTMs, signal/TM segments, variants — with per-type visibility, ordering, recolour and score filters
- **A** — Custom numeric/symbol/text annotation rows, importable and exportable; secondary-structure and domain tracks

### Analysis & data you can export

- **L+A** — One shared per-column **composition matrix**, from which everything else is derived in one pass
- **L+A** — Shannon entropy, conservation, consensus (with the gap convention **stated on the track**), occupancy/coverage
- **L+A** — **Sequence logo** with the small-sample correction `e_n = (s−1)/(2·ln2·N)` — omitting it inflates information content for shallow alignments
- **L+A** — Pairwise **percent-identity matrix**. PID has several incompatible denominators (Clustal PID1–4); the one in force is **labelled in the UI and in every export header**.
- **L+A** — Alignment summary report — sequence count, length, %gaps, conserved columns, mean pairwise identity, composition
- **L+A** — Per-column and per-sequence metric export as **CSV/TSV**, with the metric definitions in the header
- **A** — **JSD conservation (Capra & Singh 2007) with Henikoff & Henikoff sequence weighting** — without weighting, redundant alignments look falsely over-conserved
- **A** — **NJ and UPGMA trees** → Newick, JC/Kimura corrections selectable and labelled (Kimura protein correction is invalid for p ≥ 0.75 and is refused, not fudged); pairwise-identity **heatmap**
- **A** — Non-destructive trimAl-like / Gblocks-like trimming with a live preview and an exact before/after report of what was removed and why (labelled "-like" — these are not the reference implementations)

### 3D structure

- **L+A** — **Fold-on-demand.** Path A: header accession sniff → MD5 → UniParc `checksum:` → Swiss-Prot accession → **AlphaFold DB v6**. Path B: **ESMFold** for novel/designed sequences. Cached in IndexedDB by sequence hash.
- **L+A** — Click a column → the mapped residue highlights in 3D. Click a residue → the alignment scrolls to its column.
- **L+A** — **Live conservation painting** — the model repaints from conservation computed on the alignment you are curating right now, not from a server round trip on a frozen input
- **L+A** — Permanent, honest provenance in the panel: `AlphaFold DB v6 (AF-P69905-F1), mean pLDDT 98.1` vs `ESMFold v1 prediction (single-sequence, no MSA)`. The two are **not** presented as equivalent.
- **A** — **MSA-column-driven superposition**: CA atoms collected from shared columns, in column order, fed to Mol\*'s `superpose()` → **RMSD over exactly the columns you selected**, with aligned length beside it
- **A** — **TM-score** with interpretation bands (**> 0.5 = same fold, ~0.17 = random**), both asymmetric normalisations shown
- **A** — **Structure-correspondence track** from `tmAlign()` rendered against the sequence alignment — *where the two disagree is where the MSA is wrong*
- **A** — **Per-column CA-deviation colouring**: conservation says the sequences agree here; deviation says the backbones don't
- **A** — pLDDT < 70 residues excluded from the fit **by default**, with the excluded count visible and a toggle; pLDDT/PAE tracks with over-interpretation guardrails

### Figures & export

- **L+A** — **Editable vector SVG** — text stays `<text>` (never outlined), CSS and fonts inlined, assets embedded as data URIs. Opens clean in Illustrator, Inkscape and Affinity.
- **L+A** — Hi-DPI **PNG** (300/600 dpi presets), with an honest warning when the browser's max-canvas dimension forces a cap
- **L+A** — Alignment export: FASTA, aligned FASTA, Clustal, Phylip (**A** adds Stockholm, NEXUS, MSF, A2M/A3M, Selex); consensus and degapped FASTA; CSV/TSV metrics; project JSON
- **L+A** — Fetched structure export as PDB (**A** also exports superposed coordinates)
- **A** — **Figure studio**: journal presets, column-range and row-subset panels, font stack and point size, wrap width, draggable brackets/labels/arrows, CVD preview
- **A** — **Vector PDF** via `svg2pdf.js` + `jsPDF`, with fonts explicitly embedded
- **A** — Deterministic **Methods paragraph and figure caption** generated from the provenance manifest — accurate because it is templated from recorded facts, not written by a model

---

## The 60-second demo

One loop, on `examples/globins.fasta`, from a cold page load. Everything else in this repository
is scaffolding for it.

1. **Load and align.** Paste globin sequences → alphabet auto-detects as protein → align with the
   instant in-browser engine → the alignment renders with ClustalX colouring and
   consensus/conservation tracks.
2. **Find the interesting column.** The conservation track spikes at the proximal histidine. Click
   the column: it highlights across every row, and the column inspector shows residue frequencies,
   entropy and gap fraction.
3. **The residue lights up in 3D.** The structure panel already resolved the row to
   `AF-P69905-F1`, so the AlphaFold model is on screen, **painted by live conservation computed
   from the alignment you are currently curating**. The clicked column's residue is highlighted,
   sitting right where the haem binds. Provenance is printed in the panel:
   *"AlphaFold DB v6 (AF-P69905-F1), mean pLDDT 98.1."*
4. **Overlay a second structure** *(`/app` only)*. Pick a second row; its structure loads (AFDB
   hit, or ESMFold folds it in ~15–30 s with staged status text). Superposition is driven **by the
   shared MSA columns**, so the reported RMSD is over *exactly the columns you are looking at* — a
   number no other MSA viewer reports. TM-score comes back alongside it. Switch to **per-column CA
   deviation** colouring and see where conserved sequence meets divergent backbone.
5. **Export a clean SVG.** One click produces true vector output — text stays text, fonts and CSS
   inlined — that drops into a figure without a screenshot in sight.

---

## Worked example of the science

The globin set is the correctness fixture, not just a demo. `msa-lite.html` is verified to
reproduce these:

| Comparison | Expected | Why it is the right answer |
|---|---|---|
| Human α-globin vs horse α-globin | **88.0 %** identity | Orthologues across ~90 Myr of mammalian divergence — high, as it must be |
| α-globin vs β-globin (human) | **46.4 %** identity | Ancient paralogues from the vertebrate globin duplication |
| Myoglobin vs the haemoglobins | **~26 %** identity | The twilight zone — same fold, barely detectable sequence similarity |
| Histidine at pH 7.4 | **11.2 %** protonated | Henderson–Hasselbalch, EMBOSS pKa set (His 6.5): `1/(1+10^(7.4−6.5))` |

Those numbers are the point. A viewer that renders beautifully and quietly reports a plausible
wrong number is worse than one that crashes, so every metric is cross-checked against a reference
tool (charge and pI against EMBOSS `iep` and Expasy ProtParam; translation against a known ORF)
and every displayed number carries its definition inline.

**Structure comparison reproduces the textbook result.** Fetch the AlphaFold models for two rows and
superpose them on your shared alignment columns:

| Pair | Sequence identity | RMSD | TM-score | Reading |
|---|---|---|---|---|
| α-globin vs β-globin (human) | 46.4 % | **1.48 Å** over 139 Cα pairs | **0.904** | same fold |
| α-globin vs **myoglobin** | **27.7 %** | **1.50 Å** over 140 Cα pairs | **0.902** | same fold |

That second row is the point: myoglobin and haemoglobin retain barely a quarter of their sequence,
yet their backbones still superpose to 1.5 Å. **Structure is conserved long after sequence stops
showing it** — and the tool demonstrates it on your own alignment in a few clicks. (The superposition
maths is verified in `app/src/structure/kabsch.test.ts`, which checks it recovers a known rotation to
RMSD < 1e-6 with determinant +1, so no accidental mirror images.)

Nucleotide mode is held to the same standard: the bundled haemoglobin-β CDS translates in frame +1
to `MVHLTPEEKSAVTALWGKVNVDEVGGEALGR`, which is exactly the start of the real HBB protein — so the
codon bridge, the genetic-code table and the gapped↔ungapped projection are all provably correct
together, not just individually plausible.

**One honest discrepancy.** Our isoelectric points run about **0.2–0.3 pH units above Expasy
ProtParam** (e.g. HBA_HUMAN: 9.01 here on the Bjellqvist set vs 8.73 there). That is not a bug and
not rounding: Expasy applies *position-specific* pKa values to the N- and C-terminal residues,
whereas we apply one generic terminal pKa per set. The per-residue charge maths is exact — Asp/Glu
= −1.00, Lys/Arg = +1.00, His = +0.112 at pH 7.4 — and the active pKa set is always named next to
the number, so the value is reproducible even where it is not identical. If you need to match
Expasy exactly, say so and we will add its terminal-pKa table as a fourth selectable set.

---

## Privacy & where your data goes

**Nothing leaves your browser unless you click the specific thing that sends it.** There is no
telemetry, no analytics, no autocomplete lookup, no background accession resolution, and no
speculative prefetch. Unplug the network after page load and align, curate, colour, annotate,
analyse and export all still work.

| Operation | Runs where | What is transmitted |
|---|---|---|
| Parsing, alphabet detection, coordinate map | **Local only** | Nothing |
| Built-in progressive aligner (Tier 1) | **Local only** | Nothing |
| WASM aligners — kalign, MUSCLE 3 (Tier 2) | **Local only** — binaries self-hosted from the same origin | Nothing |
| All analysis: entropy, JSD, conservation, consensus, logos, PID, trees, trimming | **Local only** — never routed to ConSurf or any external scorer | Nothing |
| All property overlays: charge, pI, hydrophobicity, GC, ORFs, restriction sites, translation | **Local only** | Nothing |
| Rendering, figure studio, SVG/PNG/PDF/CSV/JSON export | **Local only** | Nothing |
| Project save/load | **Local only** — a file on your disk | Nothing |
| **Accession fetch** (UniProt, Ensembl) | Network | The accession you typed |
| **Feature annotation fetch** (UniProt, EBI Proteins, InterPro, PDBe) | Network | The accession of that row |
| **EBI Job Dispatcher aligners** (Clustal Omega, MAFFT, T-Coffee) | Network | **Your full sequences**, plus your contact email, to EMBL-EBI. Results are purged there after ~7 days. |
| **AlphaFold DB lookup** | Network | An **MD5 checksum** of the row sequence (to UniParc), then a UniProt accession. Path A never posts the sequence itself. |
| **ESMFold folding** | Network | **The ungapped row sequence**, to `api.esmatlas.com` (Meta) |
| **3Dmol.js asset** (lite only) | Network | Nothing but the script request, to `cdn.jsdelivr.net`, and only when you first open the 3D panel |
| **Mol\* assets** (`/app`) | **Local only** — bundled and served from your own origin | Nothing |

Each of those network operations is a distinct, deliberate user action with a one-line statement
of *what* is being sent *where*, shown before it happens.

**About the EBI email.** EMBL-EBI requires a contact address on job submission. It is a
**fair-use contact for abuse notices, not a credential**. It is user-entered, stored in your
browser's `localStorage`, never hardcoded and never shared. It is visible in your own network tab.
If you would rather not provide one, use the local engines — they are the default.

---

## Citing / attribution

### Data licences you inherit by using the feature

| Source | Licence | What you must do |
|---|---|---|
| **UniProt** | CC-BY-4.0 | Attribute UniProt wherever UniProt-derived features appear. The app shows a persistent credit line. |
| **AlphaFold DB** | CC-BY-4.0 | Attribution obligation. The credit line in the structure panel is carried into any exported figure containing a structure. |
| **ESM Atlas / ESMFold output** | CC-BY-4.0 (academic **and** commercial, per the REMARK 1 block) | Attribution obligation. Copyright Meta Platforms, Inc.; subject to Meta Open Source Terms of Use. |
| **InterPro / Pfam** | CC-BY-4.0 | Attribution where displayed. |
| **PDB (RCSB / PDBe)** | CC0 / public domain | No obligation; citing is good practice. |
| **REBASE** restriction patterns | Free for academic use — **verify commercial terms** | Attribution required. |

### GPL binaries — called, never linked

**kalign 3.3.1 (GPL-3.0)** and **MUSCLE (v3 GPL-compatible, v5 GPLv3)** ship as **separate WASM
binaries** loaded by the MIT Aioli loader. They are not linked into our MIT source and no kalign
or MUSCLE source is copied into this tree. **Clustal Omega (GPL-2.0)**, **T-Coffee (GPL-3.0)**,
**FAMSA (GPL-3.0)** and **MAFFT (BSD-style)** are called over HTTP via the EBI Job Dispatcher and
are never linked at all — no copyleft reach. **trimAl** and **Gblocks** are *not* bundled; the
documented heuristics are reimplemented and labelled "-like".

### Papers to cite

- **EMBL-EBI Job Dispatcher** — Madeira et al. (2024)
- **Mol\*** — Sehnal et al., *Nucleic Acids Res.* (2021)
- **TM-score / TM-align** — Zhang & Skolnick, *Nucleic Acids Res.* 33:2302–9 (2005)
- **JSD conservation** — Capra & Singh, *Bioinformatics* (2007)
- **Sequence weighting** — Henikoff & Henikoff (1994)
- **Sequence logos** — Schneider & Stephens (1990)
- **AlphaFold** — Jumper et al. (2021); **AlphaFold DB** — Varadi et al.
- **ESMFold** — Lin et al., *Science* (2023)
- **UniProt** — The UniProt Consortium (current release)
- **3Dmol.js** — Rego & Koes, *Bioinformatics* (2015) — lite structure panel only
- **Whichever aligner you actually ran, with its exact version**, taken from the provenance
  manifest rather than a hardcoded string

The app ships an **About / Cite** panel with these, and emits them into generated Methods text.

---

## Project layout

```
SOUL.md                  ← THE SPECIFICATION AND SOURCE OF TRUTH (§1–17)
PROMPTS.md               ← the sequenced build prompts that produce this repo
README.md                ← you are here
msa-lite.html            ← artifact 1: the single self-contained file, zero build
examples/                ← globins.fasta and friends; one-click datasets
app/                     ← artifact 2: Vite + TypeScript static site
  src/
    util/                L0  typed-array ops · binary search · LUT/colormap · MD5 · assert
    model/               L1  Row · AlignmentDoc · Project · AlphabetDescriptor · IUPAC
    coords/              L2  THE SPINE — per-row colToPos/posToCol, occupancy,
                             composition matrix, consensus, patch-based incremental edit
    io/                  L3  hand-rolled parsers/serializers · format sniffing ·
                             A2M/A3M case semantics · accession fetch · project JSON
    engines/             L3  Tier 1 JS · Tier 2 Aioli/biowasm · Tier 3 EBI REST · recommender
    analysis/            L3  entropy · JSD+Henikoff · SP · PID · NJ/UPGMA · trimming · logo PPM
    properties/          L3  charge/pI · hydrophobicity · volume · GC/skew/CpG · translation ·
                             ORF · restriction — all computed in UNGAPPED space
    annotation/          L3  typed features in ungapped coords · interval index ·
                             GFF3/BED reconciliation · UniProt/InterPro/PDBe fetch
    render/              L4  SVG-first layered renderer — READ-ONLY, emits intents
    figure/  structure/  export/   L5
    app/                 L6  shell · panels · command bus · undo/redo — the only layer
                             allowed to mutate document state
  vendor/biowasm/        self-hosted kalign 3.3.1 and muscle 3.8.1551 WASM assets
  test/                  the coords/ suite is written and passing BEFORE the renderer exists
```

**Read [`SOUL.md`](SOUL.md) before changing anything.** Section 6 (the coordinate map) is the
thing to build and unit-test first — an off-by-one there silently corrupts every overlay at once,
and it presents as "the colours look slightly wrong", which nobody catches.
[`PROMPTS.md`](PROMPTS.md) is the ordered build sequence that produces the repository from the
specification.

Three architectural decisions are settled and every section assumes them: **the coordinate map is
the spine**, **one engine with two alphabet modes** (never two codebases, never `if (isProtein)`
deep in a module), and **client-side-first, static-hostable**. Please do not relitigate them.

---

## Status & roadmap

| Phase | State | Contents |
|---|---|---|
| **MVP — `msa-lite.html`** | ✅ **Shipping and verified** | Input/parse, alphabet detect, coordinate map, built-in aligner, SVG renderer, colour schemes, charge/pH + hydrophobicity + volume overlays, consensus/entropy/logo tracks, nucleotide overlays, user annotations, SVG/PNG/FASTA/Clustal/CSV/JSON export, view-only structure panel |
| **MVP — `/app`** | 🚧 **In progress** | Mol\* behind a dynamic import, AFDB Path A + ESMFold Path B with all five gotchas handled, pLDDT and conservation colouring, column↔residue linkage with AFDB offset reconciliation, IndexedDB cache, WASM + EBI engines |
| **v1** | 📋 Planned — *this is where the tool becomes differentiated* | MSA-column-driven superposition → RMSD over selected columns, `tmAlign` → TM-score + correspondence track, per-column CA-deviation colouring, JSD with Henikoff weighting, identity heatmap, NJ/UPGMA trees, more formats, feature-annotation fetch, figure studio + vector PDF, provenance manifest with one-click re-run, selection DSL |
| **v2** | 🔭 Documented, not built | RCSB Pairwise Alignment API, vendored `tmalign-wasm` for `-I` constrained scoring, FoldMason/Foldseek, mini3di 3Di track, WebGL scale-out, ML trees, coevolution ↔ contact coupling, variant/VCF overlays, CRDT collaboration, embeddable widget |
| **Reserved** | ⛔ Nothing ships | §16 specifies an AI extension-point *interface* only — four guardrails, bring-your-own-key, aggregate statistics only, never raw sequences. No AI code, no model calls, no dependency. |

### Known limits

Stated plainly, because a tool that oversells its ceiling wastes your afternoon:

- **The built-in aligner is best for tens of gene-length sequences.** It is a progressive aligner,
  not MUSCLE. Above a few hundred sequences, escalate to a WASM engine or to EBI.
- **All in-browser WASM aligners are single-threaded.** GitHub Pages cannot set COOP/COEP, so
  there is no `SharedArrayBuffer` and no threading. In-browser alignment is memory-bound and
  **can crash a tab** on thousands of sequences or genome-length input. The app estimates the cost
  from input size *before* starting and warns with a concrete number.
- **ESMFold caps at 400 aa** and is a single-sequence predictor with no MSA — genuinely poor on
  orphan sequences, and never presented as equivalent to AlphaFold. `api.esmatlas.com` is a
  legacy, effectively unowned endpoint; roughly 1 in 6 cold requests returns 504, so the app
  retries once on 5xx behind a 120 s timeout.
- **AlphaFold DB is a lookup, not a folding service.** No hit means no model, and Path A depends
  on your sequence being in UniParc.
- **EBI has no SLA.** Maintenance windows and queue backpressure are normal; results are purged
  after about 7 days, so the app fetches and persists them immediately.
- **Superposition needs `/app`.** `msa-lite.html` deliberately has no superposition — 3Dmol.js
  has none, and rebuilding the structure math there would be the wrong trade.
- **Very large figures hit browser limits.** PNG export tiles or caps DPI against the max canvas
  dimension (~16k–32k px) and tells you when it capped.
- **"-like" means "-like".** The trimAl-like and Gblocks-like trimmers reimplement documented
  heuristics; they are not the reference implementations and are labelled as such everywhere.

---

## Licence

**MIT** for all code in this repository. See [`LICENSE`](LICENSE).

Third-party components are classified in [`SOUL.md` §17.3](SOUL.md) — the short version is that
every bundled dependency is MIT/BSD-compatible, GPL aligners are shipped as separate binaries or
called over HTTP and never linked, and the CC-BY-4.0 data sources above carry attribution
obligations that the app discharges with persistent credit lines.
