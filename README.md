# MSA Alignment Workbench

A multiple sequence alignment workbench that runs in the browser. Paste protein, DNA or RNA
sequences; align them, colour and analyse the alignment, map it onto AlphaFold or ESMFold models,
superpose two models using the columns the alignment shares, and export a vector figure with its
legend key. There is no install, no account and no server: your sequences stay on your machine
unless you choose a remote service and confirm it.

The formulas, constants and design rules are specified in [`SOUL.md`](SOUL.md). That document also
describes features that have not been built; what exists is listed here, and what does not is under
[Planned](#planned).

---

## Two ways to use it

| | **`msa-lite.html`** | **`/app`** |
|---|---|---|
| What it is | One self-contained HTML file | Vite + TypeScript, built to a static `dist/` |
| Build step | None. Download and open. | `npm install && npm run build` |
| Aligners | Built-in progressive aligner | biomsa (bundled), Kalign 3 and MUSCLE 3 (WebAssembly), and EMBL-EBI's Clustal Omega, MAFFT, T-Coffee, MUSCLE and Kalign |
| Conservation | Shannon entropy × occupancy | Jensen–Shannon divergence (Capra & Singh 2007) with Henikoff weights |
| Only here | Annotations and GFF3, sequence logo, `*:.` symbols (`*` only for DNA and RNA), ORFs, restriction sites, translation row | The WebAssembly and remote aligners, the engine recommender, both TM-score normalisations |
| 3D viewer | 3Dmol.js, fetched from jsDelivr when you first request a structure | 3Dmol.js, bundled |

Both have the same colour schemes, property overlays, legend key, model lookup, superposition,
figure export and project files.

---

## Quick start

**One file.** Download `msa-lite.html` and open it. Loading, alignment, analysis, colouring,
annotation and figure export work with the network unplugged. The 3D panel needs the network, and
some lookups fail from a `file://` page, so for those serve the folder:

```bash
python3 -m http.server 8000      # then open http://localhost:8000/msa-lite.html
```

**The full app.**

```bash
cd app
npm install
npm run dev             # http://localhost:5173
npm run build           # app/dist/, a plain static directory
npm test
npm run vendor:biowasm  # optional: host the Kalign and MUSCLE programs yourself
```

**GitHub Pages.** `.github/workflows/pages.yml` tests, builds and publishes both on every push to
`main` (Settings → Pages → Source: GitHub Actions). The lite file alone needs no workflow: commit it
and point Pages at the branch.

---

## Features

**L** = `msa-lite.html`, **A** = `/app`, **L+A** = both.

### Input

- **L+A** — Paste, file, or drag and drop. The format is read from the content: FASTA, aligned FASTA,
  Clustal, Phylip (sequential or interleaved), one bare sequence per line, or a saved project.
- **L+A** — Stockholm, NEXUS, MSF, PIR, GenBank, FASTQ and unrecognised text are refused by name. They
  are never read as sequences.
- **L+A** — Protein, DNA or RNA is detected, shown, and can be corrected in the sidebar. Short
  peptides made of letters that are also base codes (`GAGAGS`) are the usual case that needs it.
- **L+A** — Repeated names, stripped characters and skipped lines are reported in a box that stays until
  dismissed.
- **L+A** — Sequences of equal length with no gaps are treated as already aligned, and the message says
  that this is an assumption. Sequences of different length get no identity, conservation, consensus or
  superposition until they are aligned.

### Alignment engines

| Tier | Engine | Where | Notes |
|---|---|---|---|
| 1 | Lite: its own progressive aligner (k-mer distances, UPGMA guide tree, affine profile/profile alignment) | **L** | Best for tens of gene-length sequences: 60 × 400 aa takes about half a second. |
| 1 | App: [`biomsa`](https://github.com/ppillot/biomsalign) 0.3.3 by P. Pillot (MIT) | **A** | Progressive, bundled, offline. |
| 2 | Kalign 3.3.1, MUSCLE 3.8.1551 as WebAssembly, through biowasm/Aioli | **A** | Run in a worker in your browser, single-threaded. The program is downloaded from the site if it hosts a copy, otherwise from biowasm.com. |
| 3 | EMBL-EBI Job Dispatcher: Clustal Omega, MAFFT, T-Coffee, MUSCLE, Kalign | **A** | **Sends your sequences to EMBL-EBI**, after a dialog that says so. Can be cancelled. |

- **A** — A recommender names an engine from the number and length of the sequences and says why. A
  remote engine may be recommended but is never selected for you.
- **A** — The three tiers receive the same ungapped input, and a result is accepted only if its residues
  match what was sent.
- **L+A** — If you load other sequences while an alignment or a structure is still being computed, the late
  result is discarded.

### Colour and overlays

- **L+A** — Clustal residue colours (fixed), Zappo, Taylor, nucleotide, purine/pyrimidine, identity to
  consensus, conservation. "Fixed" means one colour per residue: ClustalX itself colours a residue only
  where its column supports it, and that conditional rule is not implemented.
- **L** — Colour only the columns above a consensus threshold.
- **L+A** — Side-chain charge at any pH (Henderson–Hasselbalch; EMBOSS, Bjellqvist or Lehninger pKa values).
- **L+A** — Kyte–Doolittle and Eisenberg hydrophobicity (mean over 9 residues by default), Hopp–Woods
  hydrophilicity (7), residue volume and Grantham polarity (unsmoothed), GC content. Windows run over the
  ungapped sequence. Residues without a value (X) are left uncoloured.

### Analysis

- **L+A** — Consensus: the residue shared by at least half of those present, `x` or `n` otherwise, and `-` where
  fewer than half the sequences have a residue. The shading is the share of all sequences with that residue,
  so an insertion carried by one sequence is pale.
- **A** — Conservation as Jensen–Shannon divergence. The background is BLOSUM62 for protein and 0.25 per base for
  nucleotides. Columns with more than 30 % gaps are not scored: they are blank in the figure, empty in the
  CSV and left out of the mean.
- **L** — Conservation as (1 − entropy / maximum) × occupancy.
- **L+A** — Pairwise identity matrix, with its denominator stated wherever it appears; occupancy; information
  content with the small-sample correction (**L** draws it as a logo, **A** as a bar track).
- **L+A** — Per-sequence length, net charge, pI and GRAVY.
- **A** — Translation of the first sequence. **L** — a translation row, ORFs in six frames, restriction sites
  (14 enzymes).

### 3D structure

- **L+A** — The model for a row comes from AlphaFold DB (accession in the name, or an MD5 checksum looked up in
  UniParc), and otherwise from ESMFold (up to 400 aa), which asks before sending the sequence. If the
  AlphaFold entry does not contain the row's own sequence, as with a tagged construct or a variant, it is
  not used.
- **L+A** — Paint by conservation, pLDDT or backbone deviation. Click a column to highlight its residue, in wrapped
  figures too.
- **L+A** — Superpose two rows' models on the Cα atoms of the columns they share, without residues of pLDDT below 70,
  and read the RMSD, the number of pairs and the TM-score. This is not TM-align: the fit minimises RMSD over
  your alignment's columns, so the TM-score is a lower bound.

### Figures and export

- **L+A** — SVG with editable text, and PNG at 96, 300 or 600 dpi with the resolution recorded in the file. Always on
  a white background.
- **L+A** — **Legend key** for the figure as it stands: scheme, overlay with its pH, pKa set and window, consensus
  shading, tracks and (lite) annotations. Export it as SVG or PNG, place it on the figure with one switch, or
  copy the legend text and edit it.
- **L+A** — FASTA, Clustal, Phylip, per-column CSV, identity-matrix CSV, project JSON. The engine that made the
  alignment is written into the Clustal and CSV files and survives saving and reloading a project.
- **L** — Drag-select a region, name it, and export the regions as GFF3 in each sequence's own coordinates.

---

## Checking the numbers

`npm test` runs these on every push:

| Check | Value | Against |
|---|---|---|
| Human and horse α-globin, lite aligner | 88.0 % identity | known orthologue pair |
| Human α- and β-globin, lite aligner | 46.4 % identity | (biomsa in `/app` gives 43.6 % on the same data: the aligners differ) |
| Histidine at pH 7.4, EMBOSS set | +0.112 | `1/(1+10^(7.4−6.5))` |
| pI (above 4.05, where Biopython's search starts) and net charge, Bjellqvist set, 11 sequences | within 0.01 | Biopython 1.85, `Bio.SeqUtils.IsoelectricPoint` |
| JSD of invariant and two-residue protein columns | six decimals | the published formula and BLOSUM62 background |
| JSD of an invariant nucleotide column | 0.5488 for every base | worked by hand |
| Superposition | recovers a known rotation to below 1e-6 Å | constructed input |

With models fetched from AlphaFold DB when this table was written (not part of the tests, which use no network):

| Pair | Identity | RMSD | TM-score |
|---|---|---|---|
| α-globin and β-globin (human) | 46.4 % | 1.48 Å over 139 Cα pairs | 0.904 |
| α-globin and myoglobin (human) | 27.7 % | 1.50 Å over 140 Cα pairs | 0.902 |

pI depends on the pKa set, which is named beside every value. The Bjellqvist set uses the terminal values
that depend on the first and last residue, as Biopython and Expasy do. The Lehninger and EMBOSS sets use one
value for each terminus.

---

## Privacy

There is no telemetry and no background lookup. Everything not in this table runs in your browser and
transmits nothing.

| You do this | What leaves your machine | To |
|---|---|---|
| Align with an EMBL-EBI engine, and confirm the dialog | **All sequences**, their names and your contact email | `www.ebi.ac.uk` (kept about 7 days) |
| Fold with ESMFold, and confirm the dialog | **One sequence**, ungapped | `api.esmatlas.com` (Meta) |
| Get a structure or superpose | The accession in the sequence's name; without one, an MD5 checksum of the sequence | `rest.uniprot.org`, `alphafold.ebi.ac.uk` |
| Align with Kalign or MUSCLE in the browser (`/app`) | A request for the program, if the site has no copy. Your sequences are not sent. | `biowasm.com` |
| Open a structure in `msa-lite.html` | A request for the 3D viewer | `cdn.jsdelivr.net` |

"Don't ask again" in a dialog lasts until the page is closed and covers only that service. EMBL-EBI requires a
contact email; it is kept in this browser's local storage and sent only with your jobs.

---

## Known limits

- **Large alignments are slow to draw.** The whole figure is drawn, not only the visible part: 300 sequences ×
  900 columns takes one to two seconds on each change of colour. Reduce the cell width below 6 px to drop
  the letters.
- **The built-in aligners are progressive**, suited to tens of gene-length sequences. The lite one scores a mostly
  empty column as strongly as a full one and charges the full penalty for end gaps.
- **WebAssembly aligners are single-threaded** (GitHub Pages cannot set the headers threads need) and can run out
  of memory on thousands of sequences.
- **ESMFold** predicts from one sequence, up to 400 aa, and is less reliable than AlphaFold for proteins with few
  relatives.
- **EMBL-EBI** jobs queue, and results are deleted after about 7 days.

---

## Planned

Specified in `SOUL.md`, not built in either version:

- Undo and redo, gap editing, hiding and sorting rows, a minimap, motif search, codon view
- Drawing only the visible part of large alignments
- ClustalX's conditional colouring, BLOSUM62 colouring, a colour-vision simulator
- Neighbour-joining and UPGMA trees, Newick export, an identity heatmap, column trimming
- Stockholm, NEXUS, MSF, PIR, A2M/A3M, Selex and BED
- Annotation import from UniProt, InterPro and PDBe; fetching sequences by accession; a local cache of models
- PDF export, journal presets, generated Methods text
- A structure-derived correspondence track, and superposition of more than two models
- Occupancy-weighted profile scoring and free end gaps in the lite aligner

---

## Citing

The app's **About / Cite** panel lists what it runs, with versions. Cite the aligner you used, and:

- **Conservation (JSD)** — Capra & Singh, *Bioinformatics* 23:1875–82 (2007)
- **Sequence weighting** — Henikoff & Henikoff, *J. Mol. Biol.* 243:574–8 (1994)
- **Sequence logos** — Schneider & Stephens, *Nucleic Acids Res.* 18:6097–100 (1990)
- **TM-score** — Zhang & Skolnick, *Proteins* 57:702–10 (2004)
- **AlphaFold** — Jumper et al. (2021); **AlphaFold DB** — Varadi et al. (2024)
- **ESMFold** — Lin et al., *Science* (2023)
- **3Dmol.js** — Rego & Koes, *Bioinformatics* (2015)
- **EMBL-EBI Job Dispatcher** — Madeira et al. (2024)
- **UniProt** — The UniProt Consortium

UniProt, AlphaFold DB and ESM Atlas data are CC-BY-4.0: attribute them in anything you publish. Restriction sites
follow REBASE (free for academic use).

Kalign (GPL-3.0) and MUSCLE 3 are separate WebAssembly programs loaded at run time and are not linked into this
code. The EMBL-EBI tools are called over HTTP.

---

## Project layout

```
msa-lite.html      the single-file version
app/               the full version
  src/coords/      gapped ↔ ungapped coordinate map; everything projects through it
  src/io/          parsers, writers, project files
  src/engines/     biomsa, WebAssembly, EMBL-EBI, recommender, matching results to rows
  src/analysis/    conservation, consensus, identity
  src/properties/  charge, pI, scales, GC, translation, overlays
  src/render/      colours, figure, legend key
  src/structure/   model lookup, superposition, 3D panel
  src/main.ts      the page
SOUL.md            the specification, including parts not built
PROMPTS.md         the build prompts written from it
```

Read SOUL.md §6 before changing the coordinate map: an off-by-one there shifts every overlay at once.

## Licence

MIT, see [`LICENSE`](LICENSE).
