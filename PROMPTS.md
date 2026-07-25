# PROMPTS.md — Build Sequence

> The specification is [`SOUL.md`](SOUL.md). **This file is the order you build it in.**

## How to use this file

Each prompt below is **self-contained**: paste its **Task** block into a coding agent (or work it
yourself) and it should be actionable without reading the others. Work in order — later prompts
assume earlier ones landed.

Every prompt carries:

| Field | Meaning |
|---|---|
| **Goal** | One line: what exists when this is done. |
| **Implements** | The `SOUL.md` sections this realises. Read them first. |
| **Context** | What already exists that this builds on. |
| **Task** | The prompt text itself. This is what you paste. |
| **Acceptance criteria** | The definition of done. Not suggestions. |
| **Watch out for** | The specific traps `SOUL.md` records for this step. |

**Two things already exist and you should exploit both.**

1. **`msa-lite.html` is a complete, working reference implementation** in dependency-free vanilla
   JS: parsers, the coordinate map, a progressive aligner (k-mer distances → UPGMA guide tree →
   Gotoh affine profile alignment), the analysis metrics, the property engines, an SVG renderer
   with tracks and logos, annotations, and SVG/PNG/FASTA/Clustal/CSV/JSON export. It is verified
   against the globin fixture. **Port from it rather than inventing.**
2. **Parts of `app/` are already built and tested** (75 passing tests). Prompts that touch these
   say so and are about *extending* them, not recreating them:

| Module | State |
|---|---|
| `src/coords/coordmap.ts` | Coordinate map + edit ops. 27 tests. |
| `src/analysis/conservation.ts` | Henikoff weights, composition matrix, entropy, JSD, logo IC. 19 tests. |
| `src/engines/wasm.ts` | Aioli WASM loader, aligner recommender, input stats. 13 tests. |
| `src/engines/ebi.ts` | EBI Job Dispatcher submit → poll → result. |
| `src/structure/fold.ts`, `md5.ts` | The `foldSequence()` seam, both paths. 16 tests. |
| `src/structure/superpose.ts` | Column-driven superposition, TM-align, deviation. |
| Build | Vite + TS + vitest, Pages workflow, biowasm vendoring script. All green. |

**A standing rule, learned the hard way:** no module may touch the DOM at module scope.
`engines/wasm.ts` originally evaluated `document.baseURI` at import time, which made its pure
helpers unimportable from Node and broke the test suite. Resolve browser globals lazily, inside
the function that needs them.

---

## Phase 0 — Foundations

### P0.1 — Verify and complete the build toolchain

**Goal** A reproducible static build that deploys to GitHub Pages with no server.

**Implements** SOUL.md §5 (architecture), §17 (release).

**Context** `app/package.json`, `vite.config.ts`, `tsconfig.json`, `index.html` all exist and build
cleanly. This prompt closes the gaps rather than starting over.

**Task**

> Audit the existing Vite + TypeScript setup in `app/` and complete it. Confirm `base: "./"` is set
> so the built site works from a GitHub Pages **project subpath** (`user.github.io/repo/`) as well
> as a domain root — an absolute base silently 404s every asset on Pages and is the single most
> common deploy failure. Confirm `manualChunks` keeps `molstar`, `jspdf`/`svg2pdf`, `@biowasm` and
> `biomsa` in separate chunks so a user who never opens the structure panel never downloads Mol\*
> (~5 MB); verify by building and checking the initial payload stays well under 100 kB.
>
> Confirm `tsconfig.json` runs `strict`, `noUnusedLocals`, `noUnusedParameters`,
> `noImplicitReturns` and `isolatedModules`. Add `npm run typecheck` as an alias for
> `tsc --noEmit` and wire it ahead of `build`.
>
> Add ambient declarations for dependencies that ship no types (`@biowasm/aioli`, `biomsa`) in
> `src/types/vendor.d.ts` — narrow hand-written interfaces covering only what we call, not a full
> port. Never reach for `any` at a call site to paper over a missing type.

**Acceptance criteria**
- [ ] `npm run build` succeeds from a clean `node_modules`.
- [ ] `npx tsc --noEmit` is silent.
- [ ] The built `index.html` references only relative asset paths.
- [ ] Mol\* appears in its own chunk and is absent from the entry chunk.

**Watch out for** An absolute Vite `base` breaks project-subpath hosting. Bundling Mol\* eagerly
turns a 20 kB app into a 5 MB one for every user.

---

### P0.2 — Test harness and testing conventions

**Goal** `npm test` runs fast, deterministic unit tests with no browser required.

**Implements** SOUL.md §6 (the map must be tested first), §9 (metric correctness).

**Context** vitest is installed and 75 tests pass across four files.

**Task**

> Standardise the testing conventions and document them in `app/README-testing.md`.
>
> Tests are **plain Node** — no jsdom, no browser. That is a deliberate constraint: it forces the
> pure logic (coordinate map, metrics, parsers, recommender) to stay free of DOM coupling, and it
> keeps the suite under two seconds so it can run on every save.
>
> Every numeric metric must be tested against a **known-answer fixture**, not merely against
> itself. Established fixtures already in the suite: RFC 1321 vectors for MD5; the UniParc MD5
> `6077c452d1dc6151040b2b179e2294c7` for human α-globin; entropy of 0 / 1 / 2 / log₂20 bits for
> the degenerate columns; and the globin identity matrix (human vs horse α-globin 88.0 %, α vs β
> 46.4 %, myoglobin vs haemoglobins ~26 %). Add the globin fixture as a shared
> `src/testing/fixtures.ts` so new metrics can be checked against real biology instead of
> hand-waved expectations.
>
> When a test and the code disagree, **work out which is wrong before changing either**. Two real
> bugs were found this way: BLOSUM62 background frequencies sum to 0.985 rather than 1 (biasing
> every JSD score by a constant), and the Henikoff fallback for a fully invariant alignment used a
> sum-to-1 convention where the rest of the function uses mean-1.

**Acceptance criteria**
- [ ] `npm test` passes with no browser environment and completes in under 5 s.
- [ ] `src/testing/fixtures.ts` exports the globin set and its expected identity matrix.
- [ ] No test imports a module that touches `document` or `window` at module scope.

**Watch out for** Tests that assert an implementation's current output rather than a known answer
lock in bugs instead of catching them.

---

### P0.3 — Deployment and offline assets

**Goal** A push to `main` publishes both artifacts; the WASM aligners work offline.

**Implements** SOUL.md §8 (Tier 2 self-hosting), §17.

**Context** `.github/workflows/pages.yml` and `app/scripts/fetch-biowasm.mjs` exist.

**Task**

> Complete the deploy pipeline. The published site must serve **three** things from one origin:
> the bundled app at `/`, the single file at `/msa-lite.html`, and the specification at `/SOUL.md`
> so the deployed site documents itself.
>
> The workflow runs typecheck and tests **before** building; a red test must not deploy. The
> `vendor:biowasm` step is `continue-on-error: true` on purpose — vendoring is an optimisation, and
> the app degrades correctly without it (Aioli falls back to its CDN, and the built-in JavaScript
> aligner needs no assets at all). Never let an asset-fetch hiccup block a release.
>
> Self-hosting matters because `cdn.biowasm.com` is a third party in the runtime path: relying on
> it means the app is neither offline-capable nor self-contained, and a CDN outage takes the
> aligners down. Pin exact tool versions in the fetch script — never track `latest`, or a silent
> upstream change alters alignment output with no version bump on our side.

**Acceptance criteria**
- [ ] A push to `main` publishes and the three URLs above all resolve.
- [ ] Failing tests block the deploy.
- [ ] With `public/vendor/biowasm/` populated, alignment works with the network disabled after first load.
- [ ] Deleting `public/vendor/` degrades to the CDN without an error dialog.

**Watch out for** GitHub Pages cannot set COOP/COEP headers, so `SharedArrayBuffer` is unavailable
and every WASM build must be the non-threaded one.

---

## Phase 1 — The spine

### P1.1 — Extend the coordinate map with patch-based edits and undo/redo

**Goal** Alignment edits are reversible, incremental, and never corrupt annotations.

**Implements** SOUL.md §6.

**Context** `src/coords/coordmap.ts` exists with `posAt`/`colAt`/`projectInterval`/`projectPair`/
`projectReverse`/`validate` and the edit helpers `insertGaps`, `deleteGapColumns`,
`removeAllGapColumns`, `rectangularise`. 27 tests pass, including one proving a feature stays
pinned to its residues across a gap insertion.

**Task**

> Add an edit layer on top of the existing map. Model every mutation as a **patch** —
> `{ kind: 'insertGaps' | 'deleteGaps' | 'reorderRows' | 'setResidue', ... }` — applied through a
> single `applyPatch(doc, patch)` choke point that returns a new document plus an inverse patch.
> A command stack of inverse patches gives multi-step undo/redo for free, and having exactly one
> mutation path means the map can never drift out of sync with the rows.
>
> Make map rebuilds **incremental**: an edit confined to columns `[a,b]` must not recompute
> `colToPos` for the whole alignment. Splice locally and shift the tail. Keep the O(L) full rebuild
> as a correctness oracle used by tests, and assert after every incremental edit in development
> that the incremental result equals the full rebuild.
>
> Enforce the invariants on every patch: all rows keep an identical column count, `posToCol` stays
> strictly increasing, and the round trip `posAt(row, colAt(row, p)) === p` holds. `validate()`
> already checks these — call it in development builds after each edit and throw with the row and
> position named.

**Acceptance criteria**
- [ ] Every mutation returns an inverse patch; applying it restores the exact prior document.
- [ ] A 500-step random edit fuzz test ends with `validate()` clean and undo-to-empty reproducing the original byte-for-byte.
- [ ] Incremental rebuild matches full rebuild on every fuzz step.
- [ ] Annotations stored in ungapped coordinates still point at the same residues after 100 random gap edits.

**Watch out for** Editing a gapped string directly anywhere outside `applyPatch`. Deleting a column
that holds a residue — `deleteGapColumns` already refuses; keep that refusal.

---

### P1.2 — Sequence document model and the alphabet descriptor

**Goal** One document type; protein and nucleotide differ by a swappable descriptor, not a fork.

**Implements** SOUL.md §7.

**Context** `msa-lite.html` has a working `detectAlphabet`/`makeAlphabet` pair to port.

**Task**

> Build `src/model/` with the document (`{ rows, alphabet, annotations, provenance }`) and the
> **alphabet descriptor**: `{ type, symbols, gapChars, ambiguityMap, colorSchemes, defaultScheme,
> propertyScales, consensusRule, maxBits }`.
>
> Auto-detect on import: count non-gap characters; if ≥ **85 %** are in `ACGTUN` it is nucleotide,
> and `U > T` makes it RNA rather than DNA; otherwise protein. Always let the user override, and
> show what was detected — a protein sequence rich in Ala/Cys/Gly/Thr can trip the threshold, and
> silently treating it as DNA would be baffling.
>
> **Branch on the alphabet exactly once**, at descriptor construction. Downstream modules read
> `alphabet.symbols`, `alphabet.maxBits` and the lookup tables; they must not contain
> `if (isProtein)`. This is what makes nucleotide support real rather than bolted on, and it is why
> the codon bridge later comes almost free.

**Acceptance criteria**
- [ ] Globin FASTA detects as protein; an HBB CDS detects as DNA; a U-containing transcript detects as RNA.
- [ ] A `grep` for `isProtein` outside `model/` returns only descriptor construction.
- [ ] Overriding the detected type re-derives schemes and scales without reloading.

**Watch out for** Hard-coding 20 as the alphabet size in a metric; read it from the descriptor or
every nucleotide entropy and logo is wrong.

---

### P1.3 — IO parsers and serializers

**Goal** Read and write the formats scientists actually have, losslessly.

**Implements** SOUL.md §12.

**Context** `msa-lite.html` implements FASTA, Clustal and Phylip parsing plus FASTA/Clustal/Phylip
writing. `app/src/main.ts` has a minimal FASTA parser to replace.

**Task**

> Build `src/io/` with `parse(text, hint?)` and `write(doc, format)` around the single in-memory
> model. Support FASTA, aligned FASTA, **A2M/A3M**, Clustal, Phylip (interleaved *and* sequential),
> Stockholm, NEXUS, MSF/GCG and Selex. Auto-detect format by sniffing content, not by file
> extension.
>
> **A2M/A3M is the one that will bite you.** The case and dot conventions carry meaning: uppercase
> = match state, lowercase = insert state, `-` = deletion gap, `.` = insert gap; A3M omits the
> insert padding entirely. A generic FASTA parser reads these as ordinary aligned FASTA and
> **silently destroys the match/insert distinction** — the alignment still renders, it is just
> wrong. Model match/insert state explicitly and round-trip it.
>
> Phylip needs strict-10-character names distinguished from relaxed whitespace-delimited ones, and
> interleaved-versus-sequential detected from the block structure. Stockholm carries `#=GC`/`#=GR`
> annotation lines that must survive a round trip into our annotation model.
>
> Add accession fetch: UniProt (`rest.uniprot.org/uniprotkb/{acc}.fasta`), NCBI E-utilities
> (`efetch` with `tool=` and `email=`) and Ensembl REST — all CORS-clean, all called directly.
> Rate-limit NCBI to 3 requests/second. **Never ship an NCBI `api_key` in client JavaScript**; if
> the higher limit is ever needed it goes behind a proxy, not into the bundle.

**Acceptance criteria**
- [ ] Every supported format round-trips: `parse(write(doc, f))` equals `doc` for all `f`.
- [ ] An A2M fixture with mixed case and both gap characters preserves match/insert state through a round trip.
- [ ] Interleaved and sequential Phylip of the same alignment parse identically.
- [ ] Stockholm `#=GC` lines survive as annotations.
- [ ] Fetching `P69905` returns the 142 aa α-globin sequence.

**Watch out for** Treating `.` and `-` as interchangeable. Detecting format from the extension.
An `api_key` in client code.

---

## Phase 2 — Viewer and figures

### P2.1 — The SVG-first virtualized renderer

**Goal** An alignment view that is simultaneously the editing surface and the exported figure.

**Implements** SOUL.md §5, §13.

**Context** `msa-lite.html` has a complete working SVG renderer with wrap, ruler, tracks, logos and
run-merged rects. Port and extend it.

**Task**

> Build `src/render/` as an **SVG-first** layered renderer: a glyph layer, a property-overlay
> layer, and a track layer. SVG rather than canvas is the load-bearing decision — one
> representation gives both per-residue hit-testing for editing *and* publication-quality vector
> export, and no existing library offers both.
>
> Port the techniques that already work in `msa-lite.html`: **run-merge** adjacent same-colour
> cells in a row into a single `<rect>` (a 5 × 155 alignment drops from 775 rects to ~250), and
> draw each row-block's letters as **one `<text>` element with a per-glyph `x` list**, which places
> every character exactly in its cell with one DOM node per row instead of one per residue.
>
> Add viewport virtualization for large alignments: render only visible blocks, and below ~7 px
> cell width drop letters and render blocks only. Above ~400 000 visible cells, switch to block
> mode automatically and say so in the status bar rather than freezing.
>
> Hit-test from **geometry**, not DOM lookup: given a client point, invert the layout maths to get
> `{row, col}`. It is O(1), works in block mode where there are no glyph nodes, and does not care
> how the cell was drawn.

**Acceptance criteria**
- [ ] A 200 × 2 000 alignment scrolls smoothly and stays under 25 000 DOM nodes.
- [ ] Letters align exactly with their background cells at every zoom level.
- [ ] Hit-testing returns the correct `{row, col}` in both glyph and block modes.
- [ ] The rendered SVG is the same DOM that gets exported — no separate export renderer.

**Watch out for** A canvas or WebGL fast path that cannot serialize to SVG forces a second
rendering path for export and the two will drift.

---

### P2.2 — Colour schemes and the LUT pipeline

**Goal** Colour changes are instant and never require recomputing the underlying values.

**Implements** SOUL.md §11.

**Task**

> Ship the standard catalogue so users recognise it: ClustalX, Zappo, Taylor, hydrophobicity,
> helix and strand propensity, buried index, nucleotide, purine/pyrimidine, BLOSUM62, % identity,
> and conservation-thresholded colouring. Matching Jalview's palette removes adoption friction —
> people compare screenshots.
>
> Separate **values** from **colours**. Compute per-residue values once into a `Float32Array`,
> quantise to a `Uint8Array` of indices, and map through a **256-entry RGBA lookup table**.
> Swapping colormap or clamp then costs a LUT swap, not a recompute, which is what makes dragging
> the pH slider feel instant.
>
> Choose colormap families by data type and enforce it: **zero-anchored diverging** (RdBu) for
> signed scales (charge, hydrophobicity, GC skew) so neutral reads as white and sign is
> unmistakable; **perceptually uniform sequential** (Viridis/Cividis) for magnitudes (GC %, volume,
> conservation); fixed categorical palettes for classes. A rainbow colormap on a signed scale
> invents structure that is not in the data.
>
> Every palette must be colour-blind safe, and ship a **CVD simulator** — a 3×3 matrix applied as a
> post-process — so users can check a figure before submitting it. Render a legend with real units
> for every active overlay; an unlabelled colour bar is decoration, not data.

**Acceptance criteria**
- [ ] Changing colormap re-renders without recomputing values (assert the value array is untouched).
- [ ] Signed scales render exactly white at zero.
- [ ] The CVD simulator has deuteranopia, protanopia and tritanopia modes.
- [ ] Every overlay renders a legend with units.

**Watch out for** Baking colour into the value pass — you will recompute the whole alignment on
every slider tick.

---

### P2.3 — Physicochemical property overlays

**Goal** Charge, hydrophobicity and the rest, computed correctly and labelled honestly.

**Implements** SOUL.md §10.1–§10.5.

**Context** `msa-lite.html` implements charge with a live pH slider, pI by bisection, all three
hydrophobicity scales, volume and polarity — verified: His is 11.2 % protonated at pH 7.4.

**Task**

> Build `src/properties/`. Charge comes from Henderson–Hasselbalch: acidic groups
> `−1/(1+10^(pKa−pH))`, basic groups `+1/(1+10^(pH−pKa))`, with three selectable pKa sets (EMBOSS,
> Bjellqvist, Lehninger). Drive it from a **live pH slider** — watching Asp/Glu/His shift as pH
> crosses their pKa is the single most illuminating interaction in the tool.
>
> Compute pI by **bisection** over pH 0–14; net charge is monotonic in pH so bisection is stable in
> ~40 iterations. Apply terminal charges **only at true sequence ends**, never at gap-flanked
> positions — a gap is missing data, not a terminus.
>
> Ship Kyte–Doolittle, Eisenberg and Hopp–Woods with sliding windows (KD 9, or 19 with the >1.6
> rule for transmembrane detection; Hopp–Woods 7), plus the Eisenberg hydrophobic moment
> `μH = √((Σ Hᵢ sin(δi))² + (Σ Hᵢ cos(δi))²)` with `δ = 100°` per residue. Add volume (Zamyatnin),
> Grantham polarity, aromaticity and H-bond role.
>
> **Every window runs over the UNGAPPED sequence and is projected back through the coordinate
> map.** Sliding a window across gapped columns averages in absent residues and flattens exactly
> the signal you are looking for. Scales differ in sign and range (KD −4.5…+4.5, Eisenberg
> −2.53…+1.38, Hopp–Woods inverted), so normalise before colouring and **always name the active
> scale on screen**.

**Acceptance criteria**
- [ ] At pH 7.4 (EMBOSS): Asp/Glu = −1.00, Lys/Arg = +1.00, His = +0.112, Cys = −0.074.
- [ ] pI for a known protein matches EMBOSS `iep` within 0.05 on the same pKa set.
- [ ] A window spanning a 20-gap region gives the same value as on the degapped sequence.
- [ ] The active scale and pKa set are visible whenever the overlay is on.

**Watch out for** Windowing in gapped space. Terminal charges applied at gaps. Comparing two scales
without normalising. Our pI runs 0.2–0.3 above Expasy because Expasy uses position-specific
terminal pKa — document it rather than fudging constants to match.

---

### P2.4 — The annotation system

**Goal** Users can mark up an alignment, import real feature data, and export both.

**Implements** SOUL.md §10.7.

**Context** `msa-lite.html` has drag-select authoring and GFF3 export with correct ungapped
coordinate conversion.

**Task**

> Model every feature as `{ type, start, end, partner?, category, color, source, description,
> evidence }` in **ungapped sequence coordinates**, projected to columns through the map. That is
> what keeps a catalytic-site marker on the catalytic site after someone inserts a gap upstream.
>
> Implement the UniProt glyph grammar: DOMAIN/REGION/REPEAT as filled bars; ACT_SITE/BINDING/METAL/
> SITE as pins; MOD_RES/CARBOHYD/LIPID as lollipops; **DISULFID/CROSSLNK as arcs**, which need two
> independent point projections rather than a range (`projectPair` already does this);
> SIGNAL/TRANSIT as N-terminal bars; TRANSMEM with in/out topology shading; HELIX/STRAND/TURN as a
> secondary-structure ribbon, collapsing DSSP's 8 states to 3 for display.
>
> Add drag-select authoring with a label/category/colour popover, category management, and per-
> category show/hide. Support import and export of **GFF3 (1-based, inclusive)** and
> **BED (0-based, half-open)**. Convert in exactly one place and unit-test the boundary: this
> off-by-one is the classic silent corruption, and it produces annotations that look plausible and
> sit one residue off.
>
> Fetch real features from UniProt, the EBI Proteins API and InterPro — all CORS-clean — and map
> them onto rows by accession.

**Acceptance criteria**
- [ ] A feature at ungapped 30–45 exports as GFF3 `30 45` and as BED `29 45`.
- [ ] Round-tripping through GFF3 and BED both return the original residue span.
- [ ] Annotations survive 100 random gap edits still pointing at the same residues.
- [ ] A disulfide renders as an arc between two columns and both endpoints track edits independently.

**Watch out for** Storing annotations in column coordinates. Converting GFF3↔BED anywhere other
than the single adapter.

---

### P2.5 — Tooltip inspector

**Goal** One place that answers "what is this position?".

**Implements** SOUL.md §10.7.

**Task**

> Build the hover (and click-to-pin) inspector. It is where every overlay converges, so it must
> aggregate rather than duplicate.
>
> **Protein:** sequence name, ungapped position and length, residue as one- and three-letter plus
> full name, charge at the current pH, all active hydrophobicity values, volume, polarity class,
> aromaticity, H-bond role, then column statistics (consensus and its fraction, conservation,
> entropy, occupancy, information content, top composition), then any overlapping features with
> their source and evidence.
>
> **Nucleotide:** base with IUPAC expansion if ambiguous, position, purine/pyrimidine,
> strong/weak pairing, the codon and codon position and translated residue for the active frame,
> the GC-window value, and overlapping ORF/restriction/CpG/user features.
>
> Follow the cursor, keep it inside the viewport, debounce on `mousemove`, and make it
> keyboard-reachable and ARIA-labelled. Pinning keeps it open for side-by-side comparison.

**Acceptance criteria**
- [ ] Hovering a gap says "gap" and still shows column statistics.
- [ ] Every number carries a unit or a definition.
- [ ] The panel is reachable and readable by keyboard alone.

**Watch out for** Recomputing metrics per hover — read from the cached column arrays.

---

### P2.6 — Export and the figure studio

**Goal** A figure that drops into a manuscript without a screenshot.

**Implements** SOUL.md §13.

**Context** `msa-lite.html` exports vector SVG with CSS variables resolved and text preserved,
plus high-DPI PNG.

**Task**

> **Vector SVG is the primary path.** Serialize the live SVG with `XMLSerializer` into a Blob, and
> get the four fidelity rules right or the file is useless elsewhere: **resolve every CSS custom
> property** to a literal colour (the stylesheet does not travel with the file, so `var(--fg)`
> renders as nothing in Illustrator); embed or reference fonts; **keep `<text>` as text** — never
> outline it, because editable labels are most of why a scientist wants SVG; and inline any raster
> as a data URI so nothing 404s.
>
> **PNG** rasterizes the same SVG through a canvas at `scale = targetDPI / 96` (300 dpi ≈ 3.125×).
> `await document.fonts.ready` before drawing or glyphs fall back. Guard the browser's ~16 000–
> 32 000 px maximum canvas dimension by capping the scale and **telling the user** you did, rather
> than silently emitting a blank image. Cross-origin assets taint the canvas and make `toBlob`
> throw — inline them.
>
> **PDF** via `svg2pdf.js` + `jsPDF`, with non-core fonts explicitly embedded or text shifts.
>
> Then the figure studio: column-range and sequence-subset selection, wrap width, fonts, journal
> presets, draggable annotation labels, and a caption stub generated from recorded provenance
> (engine, version, parameters, metric semantics) so the methods sentence matches what actually ran.

**Acceptance criteria**
- [ ] Exported SVG contains no `var(--` and opens correctly in Inkscape with text selectable.
- [ ] 300 dpi PNG of a 155-column alignment is pixel-sharp; an oversized request caps and warns.
- [ ] PDF text is selectable and correctly positioned.
- [ ] The caption stub names the engine, its version, and the conservation metric's full semantics.

**Watch out for** Unresolved CSS variables (the most common broken-SVG cause). Outlining text.
Silent canvas-limit truncation.

---

## Phase 3 — Engines

### P3.1 — The built-in progressive aligner

**Goal** An instant, offline alignment that needs no download.

**Implements** SOUL.md §8 Tier 1.

**Context** `msa-lite.html` contains a complete working implementation to port.

**Task**

> Port the built-in aligner into `src/engines/builtin.ts` (and a Web Worker): k-mer distances →
> UPGMA guide tree → **Gotoh affine profile/profile alignment** with three matrices (M, X, Y),
> `Float32Array` scores and `Uint8Array` tracebacks, BLOSUM62 for protein and match/mismatch for
> nucleotide.
>
> Keep the `MAX_DP_CELLS` guard (~30 M cells). Beyond it, refuse with a message naming the actual
> dimensions and pointing at the WASM and EBI tiers — a browser tab that dies mid-alignment teaches
> the user nothing.
>
> This tier's job is to be **instantly available and always correct**, not to win accuracy
> benchmarks. It is the reason the tool works offline, in a locked-down teaching lab, and with no
> CDN.

**Acceptance criteria**
- [ ] The globin set aligns in under 250 ms and reproduces the verified identity matrix.
- [ ] Oversized input fails with a dimensioned, actionable message rather than a crash.
- [ ] Runs in a worker; the UI stays responsive.

**Watch out for** Naive O(N²)-per-column profile scoring. Losing input row order — restore it after
the tree walk.

---

### P3.2 — Complete the WASM tier

**Goal** Real kalign and MUSCLE in the browser, offline, with data never leaving the machine.

**Implements** SOUL.md §8 Tier 2.

**Context** `src/engines/wasm.ts` exists with the Aioli loader, `hasVendoredAssets`,
`recommendAligner` and `inputStats` (13 tests).

**Task**

> Finish the WASM tier. The Aioli pattern is **mount → exec → cat**: write the FASTA into the
> worker's virtual filesystem, run the tool's real command line, read the output file back.
> Prefer vendored assets under `public/vendor/biowasm/` and fall back to the CDN.
>
> Add progress reporting and cancellation, and surface the honest constraint: these builds are
> **single-threaded**, because GitHub Pages cannot set the COOP/COEP headers `SharedArrayBuffer`
> requires. They are comfortable to a few hundred gene-length sequences and slow beyond that.
>
> Keep MUSCLE 5 and biowasm's MAFFT **out** of this tier, and say why in a comment so nobody
> re-adds them: MUSCLE 5 is memory-hungry enough to kill a tab under single-threaded WASM, and
> biowasm's MAFFT ships only the core binaries (`tbfast`, `dvtditr`) with no orchestration wrapper,
> so reproducing `mafft --auto` by hand is its own project. MAFFT is offered through EBI, where the
> real pipeline runs.

**Acceptance criteria**
- [ ] kalign and MUSCLE 3 both align the globin set to a sane alignment.
- [ ] With assets vendored, alignment works offline after first load.
- [ ] Cancellation terminates the worker and leaves the UI usable.
- [ ] A comment records why MUSCLE 5 and biowasm MAFFT are excluded.

**Watch out for** GPL obligations if you redistribute kalign/MUSCLE binaries. Tracking `latest`
instead of pinned versions.

---

### P3.3 — Complete the EBI tier

**Goal** Clustal Omega, MAFFT and T-Coffee — none of which has a browser build — with no backend.

**Implements** SOUL.md §8 Tier 3, §15.

**Context** `src/engines/ebi.ts` implements submit → poll → result with backoff and localStorage
email handling.

**Task**

> Finish the EBI client. Submit is `POST {base}/{tool}/run` with a **form-urlencoded** body
> (`email`, `stype`, `sequence`), which returns a plain-text job id; poll `status/{jobId}` with
> backoff until `FINISHED`; fetch `result/{jobId}/aln-fasta`, and opportunistically `pim` and
> `phylotree` when `resulttypes` lists them. Every endpoint returns `Access-Control-Allow-Origin: *`
> — verified, including the preflight — so this needs no proxy.
>
> Honour fair use as a matter of course: serialise jobs, keep concurrency far below the 30-job
> batch limit, and handle `ERROR`, `FAILURE` and `NOT_FOUND` with distinct, actionable messages.
> Results are purged after about seven days; persist anything the user needs to keep.
>
> The contact email is **required by EBI and is not a credential**. Ask for it, store it in
> `localStorage`, explain in the UI that it goes only to EBI and only with the job, and **never
> hardcode one** — shipping a shared address in the bundle makes every user's traffic look like
> ours and gets it blocked for everybody.
>
> Show a real progress state (queued vs running, elapsed time) and allow cancellation. A minutes-
> long silent spinner reads as a hang.

**Acceptance criteria**
- [ ] Clustal Omega, MAFFT, T-Coffee, MUSCLE and Kalign all round-trip a small job.
- [ ] An invalid email is rejected before submission with an explanation.
- [ ] `ERROR`/`FAILURE`/timeout each produce a distinct actionable message.
- [ ] No email address appears anywhere in the built bundle.

**Watch out for** Firing parallel jobs. Treating the email as a secret — or as optional.

---

### P3.4 — Engine picker and the recommender

**Goal** A non-expert picks the right aligner without knowing the literature.

**Implements** SOUL.md §8.

**Context** `recommendAligner` and `inputStats` exist and are tested.

**Task**

> Surface the recommender in the UI. It is a **deterministic rule table** over cheap statistics
> (count, mean length, length CV, estimated identity, alphabet) — no model, no guessing — and it
> must **always show its reasoning** next to the recommendation. An unexplained recommendation is
> worse than none, because the user cannot tell when to override it.
>
> The picker must state, for every engine, whether it runs locally or uploads. Label the EBI
> options explicitly as sending sequences to EMBL-EBI. Unpublished data is exactly the case where
> a scientist needs to know before clicking, not after.
>
> Let the user override freely, and remember the override for the session.

**Acceptance criteria**
- [ ] Loading data shows a recommendation with a plain-English reason.
- [ ] Local versus remote is unambiguous before running.
- [ ] Overriding works and persists for the session.

**Watch out for** Auto-running a remote job because the recommender suggested it. Recommending
without the reason.

---

## Phase 4 — Analysis

### P4.1 — Move analysis into a Web Worker with caching

**Goal** The UI never freezes, and nothing is computed twice.

**Implements** SOUL.md §9.

**Context** `src/analysis/conservation.ts` is complete and tested but runs on the main thread.

**Task**

> Move analysis into a worker behind a promise API. Compute the **per-column composition matrix
> exactly once** per alignment version and derive every metric from it — consensus, entropy, JSD,
> occupancy, logo heights, composition. Walking the alignment again per metric is the difference
> between instant and sluggish on a large family.
>
> Cache results keyed by `(alignmentVersion, metric, params)` and invalidate on edit. Enforce the
> documented caps: the pairwise identity matrix is O(N²·L) and neighbour-joining is O(N³), so above
> roughly 1 000 sequences either subsample with a visible notice or refuse with a reason. Silent
> truncation reads as "we covered everything" when we did not.

**Acceptance criteria**
- [ ] Aligning 500 sequences never blocks the UI thread for more than 50 ms.
- [ ] The composition matrix is computed once per version (assert with a spy).
- [ ] Exceeding a cap produces a visible, explained notice.

**Watch out for** Structured-cloning large typed arrays repeatedly; transfer buffers instead.

---

### P4.2 — Identity and distance matrices

**Goal** Numbers users can reproduce in another tool.

**Implements** SOUL.md §9.

**Task**

> Compute the all-versus-all identity matrix and its distance transforms. Percent identity has at
> least four defensible denominators and they disagree by tens of percent, so **pick one, state it
> inline wherever the number appears, and put it in every export header**. Ours: identities divided
> by columns where neither sequence has a gap.
>
> Offer p-distance, **Jukes–Cantor** `d = −(3/4)·ln(1 − (4/3)p)` for nucleotide, and **Kimura** for
> protein `d = −ln(1 − p − 0.2p²)`, which is **invalid for p ≥ 0.75** — guard it and fall back to a
> lookup table rather than emitting `NaN` or a silently wrong branch length.
>
> Render a sortable heatmap that can reorder alignment rows, and export as CSV with the definition
> in the header comment.

**Acceptance criteria**
- [ ] Globin identities reproduce: human/horse α 88.0 %, α/β 46.4 %, myoglobin ~26 %.
- [ ] The PID definition appears in the UI and in the CSV header.
- [ ] Kimura at p ≥ 0.75 is guarded, not `NaN`.

**Watch out for** Changing the PID denominator later without changing every label.

---

### P4.3 — Trees

**Goal** A guide tree and a quick phylogeny, honestly labelled as distance-based.

**Implements** SOUL.md §9.

**Task**

> Implement **neighbour-joining** in-house (~100 lines): `Q(i,j) = (r−2)d(i,j) − Σd(i,k) − Σd(j,k)`,
> join the minimum, compute branch lengths, update, repeat to three nodes. Clamp negative branch
> lengths to zero for display and emit **Newick**. Add UPGMA as a fast path.
>
> **Do not add the `biosustain/neighbor-joining` npm package** — it is unmaintained since 2016 and
> has no LICENSE file, which is a genuine legal risk. The algorithm is the asset; own it.
>
> Render with phylotree.js and link tip selection to alignment rows, including sort-by-tree-order.
> Label the result a **distance-based guide tree, not a maximum-likelihood phylogeny** — users will
> otherwise put it in a paper as one.

**Acceptance criteria**
- [ ] The globin tree groups the two α-globins and the two β-globins, with myoglobin outside.
- [ ] Newick round-trips through an external parser.
- [ ] Clicking a clade selects those rows.
- [ ] The UI states the method and that it is not ML.

**Watch out for** O(N³) on large inputs. Negative branch lengths reaching the renderer.

---

### P4.4 — Logos and summary tracks

**Goal** The tracks that make conservation legible at a glance.

**Implements** SOUL.md §9, §11.

**Context** `informationContent` and `logoStack` exist with the small-sample correction.

**Task**

> Render the sequence-logo track from `logoStack`, stacking letters bottom-up with height
> proportional to `frequency × informationContent`, coloured by the active scheme, with a bits
> axis. Keep the **`eₙ = (s−1)/(2·ln2·N)` small-sample correction** — without it a column of three
> identical residues reports maximum information when it is mostly sampling noise.
>
> Add conservation, occupancy and consensus tracks sharing the alignment's horizontal scale and
> scroll. Make them **clickable navigation**: clicking a conservation peak scrolls there.
>
> Every track states its metric semantics — the conservation track carries the full JSD label
> (λ, window, weighting, gap policy, cutoff), because that string is what makes the number
> reproducible.

**Acceptance criteria**
- [ ] Logo letters sum to the column information content.
- [ ] A shallow column shows visibly less information than a deep one with the same composition.
- [ ] Tracks stay aligned with columns at every zoom and wrap width.
- [ ] The conservation semantics string is visible.

**Watch out for** Dropping `eₙ`. One SVG node per column on a long alignment.

---

### P4.5 — Trimming and the summary report

**Goal** Defensible cleaning that is always reversible.

**Implements** SOUL.md §9.

**Task**

> Implement **trimAl-like** column filtering: a gap threshold, a similarity threshold, and a
> `gappyout` automatic mode that finds the knee in the sorted gap-score distribution. Add a
> **Gblocks-like** block filter with the documented five parameters.
>
> Label both **"-like"**. A reimplementation will not reproduce trimAl or Gblocks bit-for-bit, and
> claiming otherwise invites someone to publish a comparison they think is apples to apples. Keep
> trimming **non-destructive**: it produces a kept-column mask over the original data with a live
> preview and one-click revert, never an in-place deletion.
>
> Emit a summary report — sequence count, length, gap fraction, conserved columns, mean pairwise
> identity, composition — that doubles as the seed for a methods paragraph, and a CIAlign-style
> before/after account of exactly which columns were removed and why.

**Acceptance criteria**
- [ ] Trimming is a mask; the original alignment is always recoverable.
- [ ] Live preview shows kept and removed columns before applying.
- [ ] Both filters are labelled "-like" in the UI.
- [ ] The report lists removed columns with the reason.

**Watch out for** Destructive trimming. Over-trimming that removes real signal — always preview.

---

### P4.6 — Nucleotide tools: codon view, translation, ORFs, restriction sites, GC/CpG

**Goal** Coding nucleotide alignments become first-class — read as protein, curated in frame, and
mined for the standard nucleotide reports — all through the shared coordinate map.

**Implements** SOUL.md §7.4 (the codon bridge), §10.5 (nucleotide properties), §10.6 (frames,
translation, ORFs, restriction).

**Context** `msa-lite.html` already implements translation (verified: the bundled HBB CDS
translates in frame +1 to `MVHLTPEEKSAVTALWGKVNVDEVGGEALGR`, exactly the real protein), ORF
finding, restriction search and GC windows in vanilla JS — port and harden them. The alphabet
descriptor (§7) and the coordinate map (§6) are the substrate.

**Task**

> Add a codon-aware mode for nucleotide alignments. A coding alignment is rendered **as its
> protein** at codon level by choosing a start column `c0` (the frame offset) and grouping columns
> in threes from `c0
> `. The leading `c0` columns and the trailing `(nCols − c0) % 3` columns form a **partial-codon margin**: hatched, excluded from translation, never counted in any statistic. Build a derived `AlignmentMap` over the **protein** descriptor with `nCols_prot = floor((nCols − c0)/3)`, plus `protColOfNtCol(ntCol)` (−1 in the margin) and `ntColsOfProtCol(protCol)`. Because the derived object is a real `AlignmentMap`, the entire protein feature set — conservation, JSD, logos, ClustalX colouring, hydrophobicity, charge with the pH slider, even folding a translated row — works on it **for free**.
> >
> Per-row, per-codon translation follows the §7.4 four-case table exactly: all three gaps → **codon deletion, emit gap**; all three unambiguous → direct lookup; degenerate → expand through `ambiguityMap` (hard cap 64 combinations), emit the amino acid if every expansion agrees (`degenerateButDetermined`) else `X` (`ambiguous`); **exactly 1 or 2 gaps → frame break for that row, emit `!`, hatch the cell, raise a `FrameBreak` event.** Highlight start codons green and stops red, classifying a non-final stop as **premature**.
> >
> **Multiple-of-3 gap enforcement, two levels.** Level 1 (editing guard): while `codonMode === true`, `insertGapsInRows`/`deleteGapsInRows` **snap `count` to a multiple of 3 and snap the column to a codon boundary** (`c ≡ c0 mod 3`); the drag handle snaps and the preview shows the snapped position; **it is impossible to break frame by editing in codon mode**; Alt-drag is the escape hatch and opens a confirm dialog naming the downstream codons that will shift. Level 2 (import diagnostic): on entering codon mode, scan every row for maximal gap runs and flag a run as a frame-break event if `runLength % 3 !== 0` **or** `runStartCol % 3 !== c0 % 3` (an out-of-phase but correctly-sized gap is just as destructive). **Never auto-repair** — a non-multiple-of-3 gap may be a genuine biological frameshift and padding it would fabricate data. Offer exactly two explicit remedies: "pad this gap run to the next multiple of 3" (a normal `insertGapsInRows` patch) and "re-align as codons".
> >
> Implement the **frame-integrity track** one row high under the column ruler: green (all rows in frame at this codon), amber (≥1 row has a non-multiple-of-3 or out-of-phase run overlapping), red (≥1 premature in-frame stop). In the grid, the offending row × codon cell gets a diagonal-hatch **SVG `<pattern>`** (so it survives vector export) plus a row-label chip. **The stripe extends from the break column to the end of that row's reading frame at 40% opacity** — everything downstream of a frameshift is shifted and therefore suspect. It is a render-layer overlay driven by the `FrameBreak` list and never writes to the map.
> >
> Implement synonymous/non-synonymous colouring vs a reference row per the §7.4 table, with **nonsense/premature stop always its own class** (high-contrast magenta + stop glyph, never folded into non-synonymous) and non-synonymous graded by **Grantham distance (0–215)** through a sequential LUT. Per-row readout: S and N counts plus the raw ratio, **labelled "S / N counts vs reference — not dN/dS"**. Presenting a raw N/S ratio as a selection statistic would be the one scientifically dishonest thing in this tool.
> >
> Ship NCBI `transl_table` **1, 2, 4, 11 as complete 64-codon JSON maps per table**. **Do not implement tables as runtime patches applied to table 1** — a one-codon patch bug is invisible and corrupts every downstream ORF. Record table 2's `AGA/AGG = STOP`, `ATA = Met`, `TGA = Trp`; table 4's `TGA = Trp`; table 11's expanded start set. Name `TAA` ochre / `TAG` amber / `TGA` opal in the tooltip. **Ambiguous codons resolve when they can** (`CTN → L`, `CAN → X`), straight out of the bitmask engine.
> >
> Implement 6-frame scanning with **the reverse-strand projection formula**: for a hit at reverse-complement index `j` spanning `m` bases, `start = L − j − m`, `end = L − j − 1`. **Unit-test it with a 1-base feature at each end of a 10-base sequence** — get it wrong by one and every ORF and every reverse-strand restriction site is off by its own length.
> >
> ORFs: minimum **100 codons (300 nt)** default, three selectable policies (`ATG-to-stop` default, `stop-to-stop`, `longest-per-stop`), alternative starts ON for tables 4/11 and OFF for table 1, `allowPartial` emitting `partial=5'`/`partial=3'` preserved through GFF3 export, **all frames reported independently with no cross-frame dedup**, rendered as directional arrow glyphs. Runs in the worker.
> >
> Restriction sites: ship the eight-enzyme starter table with `cut₅`. **Precompute `isPalindromic` once at table-load time; for a palindromic site search the forward strand ONLY and report `strand: 'both'`** — all eight starter enzymes are their own reverse complement, and a naive forward-then-reverse search **double-reports every single hit**. Two matching modes via the bitmask engine: **strict `subsetOf` (default, "definitely cuts")** and permissive `intersects` surfaced as a visually distinct "possible" class. Degeneracy must work in **both** directions (in the enzyme and in the target). Search the **ungapped** sequence in the worker and project cut positions through the map. Ship the **cloning summary**: per-enzyme × per-row cut counts with *does not cut* / *cuts once* / *cuts N times*, and the killer query **"unique cutter across all alignment members"**.
> >
> GC and CpG per §10.5: `GC% = 100 × Σ gcWeight(base) / Σ definedBases` using the fractional GC-weight column (`S`=1.0, `W`=0.0, `R/Y/K/M/N`=0.5, `B/V`=0.667, `D/H`=0.333); GC window **100 nt step 1**, skew window **500 nt step 100**; **`G + C = 0` in a skew window emits `NaN`, never 0**; cumulative skew offered with the **convention named in the legend**; GC% → sequential Viridis over `[0,100]`, skew → zero-anchored diverging RdBu over `[−1,+1]`. CpG islands (Gardiner-Garden & Frommer): window ≥ **200 bp**, GC ≥ **50%**, `obs/exp = (nCpG × windowLength)/(nC × nG) ≥ 0.6`, all three required; `nC × nG == 0` → **the window fails**, no division by zero and no substituted 0; **`nCpG` counts C-followed-by-G on the same strand, not a C·G base pair** (the single most common CpG bug); counted in **ungapped** space; adjacent passing windows merged into one island feature.
> >
> **Do not ship a per-base charge track** — at physiological pH the bases are essentially neutral and a per-base charge heatmap on DNA is chemistry theatre. Surface instead a constant **backbone-negative track** labelled `backbone ≈ −1 per phosphate` with the arithmetic stated.

**Acceptance criteria**
- [ ] `protColOfNtCol(ntColsOfProtCol(k)[0]) === k` for every non-margin codon, and margin columns return −1.
- [ ] Toggling codon view performs **zero writes** to the nucleotide document (spy on `applyPatch`).
- [ ] In codon mode, dragging a 2-gap insert commits a 3-gap insert snapped to a codon boundary; a fuzz test of 200 random drags produces **zero** new frame breaks.
- [ ] A gap run of length 3 starting out of phase is reported as a frame-break event.
- [ ] The frame-break stripe extends to the end of that row's reading frame at 40% opacity and uses an SVG `<pattern>` that survives SVG export.
- [ ] All four genetic-code tables are complete 64-entry maps; a test asserts table 2 has `AGA → *`, `ATA → M`, `TGA → W`, and that no table is derived from another at runtime.
- [ ] `CTN → L`, `CAN → X`, `NNN → X`, gap-containing codon → `-` and flagged.
- [ ] Reverse-strand projection: a 1-base hit at each end of a 10-base sequence maps to forward indices 9 and 0 respectively.
- [ ] EcoRI on a sequence with one site reports **exactly one** hit with `strand: 'both'`.
- [ ] Strict mode does **not** report an `N`-containing window as an EcoRI site; permissive mode reports it in the "possible" class.
- [ ] A skew window with `G + C = 0` returns `NaN`; a CpG window with `nC × nG = 0` **fails** the test rather than dividing.
- [ ] ORF minimum length, policy and alternative-start defaults match the §10.6 table per genetic code.
- [ ] The S/N readout is labelled "not dN/dS" everywhere it appears.

**Watch out for**
- Per-row codon triples would let different rows disagree about which columns a codon occupies, making the view unrenderable — codons are defined on **columns** (§7.4).
- A restriction site or CpG that only exists because a gap was inserted or removed does not exist in the real molecule (§10.5, §10.6).
- Showing only the break column understates frameshift damage; everything downstream is shifted and suspect (§7.4).

---


## Phase 5 — Structure

### P5.1 — `foldSequence()`: the one seam, AFDB Path A, ESMFold Path B, IndexedDB cache

**Goal** — Every structure in the app enters through exactly one function, with both paths, all five ESMFold gotchas, normalised pLDDT, caching and permanent provenance.

**Implements** — §14.1 (the seam), §14.2 (Path A), §14.3 (Path B + the five gotchas), §14.7 (caching, staged status, provenance, attribution), §15.1 (AlphaFold DB and ESM Atlas rows), §15.3 (the proxy we never build).

**Context** — `util/md5.ts` exists. `msa-lite.html` already implements this chain in vanilla JS and is a working reference for the request shapes.

**Files**
- `src/structure/foldSequence.ts`, `afdb.ts`, `esmfold.ts`, `cache.ts`, `provenance.ts`, `errors.ts`
- `test/structure/afdb.test.ts`, `esmfold.test.ts`, `cache.test.ts`

**Task**

> Implement `foldSequence(seq, hint?)` with **exactly** the §14.1 signature. **There is no second path and no direct `fetch` to a folding service anywhere else in the codebase.** Order of attempts: cache → Path A → Path B → typed failure. **Never fold a sequence Path A can answer** — Path A is instant, free, has no length cap and is higher quality.
>
> `plddtScale: 1 | 100` is **a correctness field, not cosmetic.** AFDB writes per-residue pLDDT on 0–100; ESMFold writes it on **0–1** (measured min 0.450, max 0.970, mean 0.883). Tag the scale at load time on the structure record and **normalise once, at this boundary**. Never carry an untagged B-factor array past this function.
>
> **Path A, in order:**
> - **Step 0 — sniff the header (free, zero requests).** Regex `/^(?:sp|tr)\|([A-NR-Z][0-9][A-Z0-9]{3}[0-9]|[OPQ][0-9][A-Z0-9]{3}[0-9])\|/` → jump to step 4. **Caveat: a header accession does not guarantee the row equals the canonical sequence** — it may be a fragment, isoform or trimmed, so the §14.4 reconciliation is mandatory on this branch.
> - **Step 1 — MD5 the ungapped row sequence.** `SubtleCrypto has no MD5`; use `util/md5.ts`. **Do not hand-roll CRC64** — both the naive `0x42F0E1EBA9EA3693` and reflected `0xAD93D23594C935A9` polynomials mismatch UniParc's, and the UniParc `checksum` field accepts MD5, so the trap is avoidable entirely.
> - **Step 2** — `GET https://rest.uniprot.org/uniparc/search?query=checksum:{md5}&format=json&fields=upi`. **An empty result is `{"results":[]}` at HTTP 200. Branch on `results.length`, never on status code** — this is the single most common way this step is written wrong.
> - **Step 3** — `GET https://rest.uniprot.org/uniparc/{upi}?format=json`, filter `uniParcCrossReferences` for `database === 'UniProtKB/Swiss-Prot' && active === true`. **Watch the payload size** — the haemoglobin entry returns **1520 cross-references**; request a narrow `fields=` set, paginate, and short-circuit on the first Swiss-Prot hit rather than materialising the array. Fall through to TrEMBL, then to Path B.
> - **Step 4** — `GET https://alphafold.ebi.ac.uk/api/prediction/{accession}`. **Read `pdbUrl`/`cifUrl` FROM THE JSON. Never string-build them** — the model version moved to v6 and hardcoded `AF-{acc}-F1-model_v4.pdb` URLs now **404**. `globalMetricValue` is mean pLDDT on **0–100**.
>
> Wire the **verified end-to-end reference case as an integration test**: HBA_HUMAN (142 aa) → MD5 `6077c452d1dc6151040b2b179e2294c7` → UniParc `UPI0000000239` → Swiss-Prot `P69905` → `AF-P69905-F1` → `globalMetricValue 98.06`.
>
> Handle the three verified error cases: absent-but-well-formed accession → 404 `{}` → fall through to Path B; malformed identifier → 400 with an `error` body → **that is a bug in your accession sniff, log it**; no checksum match → 200 `{"results":[]}` → Path B. Every hop returns `ACAO: *`, including AlphaFold's 404/400 bodies, so branch on the parsed body cleanly.
>
> **Path B — write the call EXACTLY this shape:**
> ```js
> const res = await fetch('https://api.esmatlas.com/foldSequence/v1/pdb/', {
>   method: 'POST', body: seq, signal: AbortSignal.timeout(120_000),
> });
> ```
> **No `headers` object. Bare string body.** Gotcha 1: the `OPTIONS` preflight is **broken** (403 `MissingAuthenticationTokenException` with no CORS headers, verified on both `/pdb` and `/pdb/`), so the moment you add any custom header the browser preflights, gets the 403, and **blocks a call the server would have answered.** This is the #1 reason implementations "mysteriously" fail. Add a unit test asserting the request carries no custom headers.
>
> The other four gotchas, all mandatory: **(2)** 400 aa hard cap — gate **client-side before the request** (401+ → HTTP 413 `Sequence is longer than 400.`), route over-length rows to Path A with an explicit message and grey the Fold button; **(3)** ×100 pLDDT rescale at parse time, then the standard bands; **(4)** **retry once on 5xx** plus a 90–120 s timeout (1 of 6 cold requests returned 504 after 29 s) — mandatory, not defensive; **(5)** validate client-side against `/^[ACDEFGHIKLMNPQRSTVWYBJXZ]+$/` and **name the offending character** — **U (selenocysteine) and O (pyrrolysine) are rejected** by the endpoint (422), as are digits and `*`. Treat any non-200 as opaque (413/422/400 were **not** confirmed to carry ACAO) and surface your own message derived from the status.
>
> Note that the ESMFold body contains only `HEADER`/`TITLE`/`REMARK`/`ATOM` — **no `SEQRES`, no `HETATM`, no `CONECT`** — so anything downstream requiring `SEQRES` must synthesise it.
>
> Implement the **IndexedDB cache keyed by sequence hash** (reuse the MD5 already computed), storing `{pdbText, source, plddtScale, provenance, fetchedAt}`. Never refold within a session; survive reloads. Cache AFDB API responses too — Path A is three round trips and they are small.
>
> Implement **staged status text, never a silent spinner**: `"Checking AlphaFold DB…"` → `"Not found — folding with ESMFold…"` → `"Folding (typically 15–30 s at this length)…"` → `"Retrying (server timeout)…"` (only on the 5xx retry). Use the §14.3 latency table for length-appropriate estimates (300 aa ≈ 13.6 s; 398 aa ≈ 27.6 s). A 28-second silent spinner reads as a hang.
>
> Implement **permanent, honest provenance labelling** — a persistent panel line, not a toast: `AlphaFold DB v6 (AF-P69905-F1), mean pLDDT 98.1` versus `ESMFold v1 prediction (single-sequence, no MSA)`. This is a scientific-integrity requirement: **ESMFold's single-sequence quality on orphan and shallow-MSA sequences is genuinely poor** and must never be presented as equivalent to an AlphaFold2 model built from a deep MSA. Ship the CC-BY-4.0 attribution for both AlphaFold DB and ESM Atlas as a persistent credit line.
>
> **Build the seam; build the proxy never.** `source: 'proxy'` exists in the type so that if `api.esmatlas.com` goes dark, one edge function drops in behind this exact signature and **nothing else in the app changes** (§15.3 trigger 1).

**Acceptance criteria**
- [ ] The HBA_HUMAN chain resolves end-to-end to `AF-P69905-F1` with `globalMetricValue 98.06` (network-gated integration test).
- [ ] A test asserts the ESMFold `fetch` init object has **no `headers` property** and a string body.
- [ ] A 401-aa sequence is rejected **client-side** with a specific message and no network request is made.
- [ ] A sequence containing `U` is rejected client-side naming the character `U` and the reason.
- [ ] An ESMFold response is stored with `plddtScale: 1` and its B-factors are ×100 before any banding; an AFDB response is stored with `plddtScale: 100` and is not rescaled.
- [ ] A mocked 504 triggers exactly one retry, then succeeds; a second 504 fails with a typed error.
- [ ] `{"results":[]}` at HTTP 200 falls through to Path B (asserted on the parsed body, not the status).
- [ ] A second `foldSequence` call for the same sequence issues **zero** network requests (IndexedDB hit).
- [ ] Grep proves `api.esmatlas.com` and `alphafold.ebi.ac.uk` appear only inside `src/structure/`.
- [ ] The provenance line and the CC-BY credit are persistent DOM elements, not toasts.

**Watch out for**
- Path A is a **keyed lookup over precomputed models, not a folding service** — a single point mutation misses and must fall through (§14.2).
- Only ~48% of residues across AFDB are high-confidence; a hit is not a guarantee of a *good* model, which is why mean pLDDT goes in the label (§14.2).
- Fold the **ungapped** row sequence and say so in the UI ("folds the ungapped sequence, 187 aa") — users will not intuit that gaps are stripped (§14.7).

---

### P5.2 — Mol\* panel lifecycle, residue↔column mapping and AFDB offset reconciliation

**Goal** — Mol\* behind a dynamic import, the canonical column ↔ ungapped ↔ `label_seq_id` triple, and reconciliation that never assumes offset 0.

**Implements** — §14.4 in full, §14.5 (why Mol\*, why not 3Dmol), §14.7 (gutter affordances), §17.2 (bundle-size mitigation).

**Context** — P5.1 delivers `pdbText` + `plddtScale` + provenance. `coords/` gives the first two edges of the triple for free.

**Files**
- `src/structure/plugin.ts`, `residueMap.ts`, `reconcile.ts`, `panel.ts`, `index.ts`
- `src/render/gutter/structureAffordance.ts`
- `test/structure/residueMap.test.ts`, `reconcile.test.ts`

**Task**

> Load Mol\* (`molstar@5.11.0`, MIT) **behind a dynamic import that fires on first interaction with a structure affordance, not at page load** — it is ~5 MB and MSA-only users must never pay for it. Use deep `molstar/lib/…` imports for tree-shaking and drop the mp4-export extension.
>
> Hold the line on the two decided facts: **3Dmol.js has zero superposition capability** (verified in `GLModel.ts`/`GLViewer.ts` — no `align`, no `superpose`, no `rmsd`, no Kabsch/SVD, no TM-score, and `rotate()`/`translate()` move the *camera*), and **Mol\*'s `superpose()`/`tmAlign()` are not reachable from the CDN/UMD build** (the prebuilt viewer exposes only `molstar.Viewer` plus a curated `molstar.lib`; the TM-align code is in the bundle but not re-exported). Building the MVP on 3Dmol and migrating later is **the single most likely way to waste a week.**
>
> Build **one canonical triple per structure-bearing row, once at structure-load time**:
> ```
> column index (0-based) ↔ ungapped residue index (0-based) ↔ model residue (label_seq_id, 1-based)
> ```
> **Name the three spaces in code, not in comments.** Use **`label_seq_id` internally, everywhere** (1-based, gapless, 1..L of the entity — what Mol\* selections use). Display **author numbering** (`auth_seq_id`) only in tooltips and label it as such: it is arbitrary, may start negative, skip, or repeat with insertion codes, and is **never an array index**.
>
> Per-source rules:
> - **ESMFold** — the model is numbered 1..L of exactly the sequence submitted, which is the ungapped row. `label_seq_id = ungappedIndex + 1`. Zero offset, no reconciliation. Note in code how easy this case is, because it makes the AFDB case look deceptively similar.
> - **AlphaFold DB** — the model is in **UniProt numbering of the FULL CANONICAL sequence**. If the row is a fragment, isoform, mature chain or trimmed, the offset is **nonzero**. The MD5 path guarantees byte-identity so offset 0; **the header-accession path does not.** **ALWAYS read the `sequence` field from the AFDB API response and reconcile it against the row's ungapped sequence before trusting any numbering.** Reconciliation in order: (1) exact match → offset 0; (2) row is a contiguous substring of canonical → offset = `indexOf`; (3) neither → run a local pairwise alignment, build an explicit index map, and **flag the row in the UI as "numbering reconciled by alignment"**. **Never silently assume offset 0.**
> - **Multi-fragment entries** — proteins > 2700 aa split into `F1`, `F2`, …, each with its own local numbering over a window of the canonical sequence. Handle the fragment list from the API and map each window into canonical numbering; **do not assume `F1` exists in isolation**.
> - **Experimental PDB chains (SIFTS)** — **explicitly out of MVP scope.** Document as v2; do not half-build it.
>
> Implement the per-row gutter affordance with the three §14.7 states: **AFDB badge** (header accession or MD5 resolved; tooltip shows accession + mean pLDDT), **Fold button** (no precomputed model, ≤ 400 aa, alphabet valid), **greyed marker** (> 400 aa with no AFDB hit, or contains U/O) with the exact tooltip reasons. Always visible, never hidden in a menu. The structure module is **protein-only** (§7.3): for a nucleotide alignment the affordance is hidden, and a *translated* protein view produced by the codon bridge is a protein alignment that regains the full module.
>
> Wire the bidirectional linkage: click an alignment column → the mapped residue highlights in 3D and the camera focuses it; click a residue in 3D → the alignment scrolls to and selects its column. Hover shows conservation score, column index, ungapped position and pLDDT band.

**Acceptance criteria**
- [ ] A page load with no structure interaction downloads **zero** Mol\* bytes (assert via the network panel or a bundle-graph test).
- [ ] **Invariant test:** for every structure-bearing row, `columnOf(residueOf(column)) === column` for all non-gap columns and `residueOf(column) === null` for all gap columns — **re-asserted after every alignment edit**.
- [ ] An ESMFold-backed row maps `label_seq_id = ungappedIndex + 1` exactly.
- [ ] An AFDB row whose sequence is a 100-residue internal fragment of the canonical sequence reconciles to the correct nonzero offset and residue highlighting lands on the correct residue.
- [ ] A row that matches neither exactly nor as a substring triggers the pairwise-alignment path and shows the **"numbering reconciled by alignment"** flag.
- [ ] A test asserts `auth_seq_id` is never used as an array index (grep + a runtime guard in dev builds).
- [ ] Clicking column *c* highlights the correct residue; clicking that residue selects column *c* (round-trip UI test).
- [ ] The gutter shows the correct one of the three states for: a UniProt-headed row, a 200-aa novel row, a 900-aa novel row, and a row containing `U`.
- [ ] The structure affordance is absent entirely for a nucleotide alignment and present on its codon-bridge protein view.

**Watch out for**
- **This is where the bugs live, and it is more work than the superposition itself.** Get it wrong and highlighting, painting, superposition and deviation colouring are all silently wrong rather than visibly broken (§14.4).
- Author numbering vs `label_seq_id` vs 0-based column index is the classic three-way confusion — **resolve it once, at structure-load time** (§10.7, §14.4).
- The MD5 path is byte-identical; the header-sniff path is not. The convenience of step 0 is exactly what makes the reconciliation mandatory (§14.2 step 0 caveat).

---

### P5.3 — Structure colouring via `CustomElementProperty`, pLDDT bands and the panel UX

**Goal** — Live conservation painting on the model, plus column-identity and pLDDT modes, with the per-atom expansion done correctly.

**Implements** — §14.6 (modes 1–3 and the mechanism), §14.7 (UX, caching, provenance), §4.2 S2/D9.

**Context** — P5.2 gives the residue map and the plugin; P4.2 gives live per-column JSD.

**Files**
- `src/structure/coloring/property.ts`, `conservation.ts`, `columnIdentity.ts`, `plddt.ts`, `bands.ts`
- `src/structure/coloring/index.ts`
- `test/structure/coloring/*.test.ts`

**Task**

> Implement all colourings through **one mechanism**: `CustomElementProperty.create<T>()` from `molstar/lib/mol-model-props/common/custom-element-property`, with `getData(model)` returning `{ value: Map<ElementIndex, number> }`, a `coloring.getColor`, a `getLabel` (free hover tooltips), and `type: 'dynamic'`. Register once at plugin init via `colorThemeRegistry.add`, `lociLabels.addProvider` and `customModelProperties.register`; apply via `plugin.managers.structure.component.updateRepresentationsTheme`.
>
> **The one gotcha that will cost you an afternoon: the Map key is `ElementIndex` — PER-ATOM, not per-residue.** Your scores are per-residue because they come from MSA columns. **Expand each per-residue value across that residue's atom range via `model.atomicHierarchy.residueAtomSegments`.** A per-residue Map keyed by residue index silently colours only a scattering of atoms. Write this expansion as one shared helper used by every mode, and unit-test it against a model whose residues have differing atom counts.
>
> Use `type: 'dynamic'` and **bump the property version to force a recolour when the alignment changes**. `getData` closes over live JS state, so the alignment is the source of truth and the version bump is what tells Mol\* to re-read it. It is cheap but not free on huge structures — **debounce it against the edit stream.**
>
> Implement three of the four modes now (mode 4 lands in P5.4):
> 1. **Conservation** — per-column JSD/entropy from §9, continuous sequential palette, `getLabel` returning `conservation 0.87` for free hover tooltips. **Repaint from the live per-column scores whenever the alignment is edited or the sequence subset changes** — this is the S2 differentiator versus a server round-trip on a frozen input alignment.
> 2. **Alignment-column identity** — column index → categorical colour, so a user can trace one specific column across every overlaid structure.
> 3. **pLDDT** — the B-factor column, **×100 if `plddtScale === 1`**, with the standard four bands `>90 / 70–90 / 50–70 / <50`. **These band colours must match the colours used in the confidence-trim UI in P5.4** — ship them from one `bands.ts`.
>
> Copy the canonical example: Mol\*'s `src/examples/basic-wrapper/coloring.ts` (StripedResidues) plus `index.ts` lines 52–55 and 127.
>
> Add the **D9 over-interpretation guardrail**: flag columns where high conservation coincides with **pLDDT < 50**, so users cannot read a "conserved motif" out of a disordered region. Surface it as a track badge and a tooltip note, not a silent recolour.
>
> Treat MolViewSpec's `color_from_uri`/`color_from_source` as an **export format**, not the implementation path — it covers modes 1–3 with less code but mode 4 wants the imperative path, so build the imperative path.

**Acceptance criteria**
- [ ] A per-residue score map expands to **every atom** of each residue; a test on a model with residues of 4, 8 and 14 atoms asserts the `ElementIndex` count equals the total atom count, not the residue count.
- [ ] Editing the alignment repaints the model within one debounce interval, with the property version bumped (assert the version incremented).
- [ ] Conservation colouring on the globin fixture visibly highlights the proximal histidine region.
- [ ] pLDDT mode on an ESMFold model (`plddtScale: 1`) produces the same band distribution as the same B-factors ×100 fed as an AFDB model — proving the rescale (this is the §17.2 trap 7 regression test).
- [ ] The band colours in the structure legend are byte-identical to those in the confidence-trim UI (same source module).
- [ ] `getLabel` produces a hover tooltip containing the score, the column index and the ungapped position.
- [ ] A column with JSD ≥ 0.80 and pLDDT < 50 raises the over-interpretation flag.

**Watch out for**
- A single shared confidence-banding routine applied to AFDB and ESMFold **without rescaling paints every ESMFold model as "very low confidence"** (§14.1, §14.3 gotcha 3).
- Recolouring on every keystroke of an edit will stall on large structures — debounce against the edit stream, not against the frame loop (§14.6).

---

### P5.4 — MSA-column-driven superposition, `tmAlign()`, the correspondence track and CA-deviation colouring

**Goal** — RMSD over exactly the columns the user is looking at, TM-score with interpretation, the structure-derived correspondence track, mode-4 deviation colouring, and superposed-structure export.

**Implements** — §14.5 in full, §14.6 mode 4, §13.5 (structure export), §4.2 S3/S5, §1.3 step 4.

**Context** — P5.2's residue map and P5.3's colouring mechanism. `/app` only — `msa-lite.html` gets no superposition, by construction.

**Files**
- `src/structure/superpose/loci.ts`, `superpose.ts`, `tmAlign.ts`, `transform.ts`, `deviation.ts`, `confidenceTrim.ts`
- `src/render/tracks/correspondence.ts`
- `src/export/structure.ts`
- `test/structure/superpose/*.test.ts`

**Task**

> Implement mode (a), **MSA-column-driven superposition — the default and the differentiator**:
> ```ts
> import { superpose } from 'molstar/lib/mol-model/structure/structure/util/superposition';
> const results = superpose([lociPivot, lociB, lociC]);  // → [{ bTransform: Mat4, rmsd: number }, …]
> ```
> **`superpose()` pairs atoms by ordinal position** — verified in `getPositionTable`, which walks `loci.elements` in order and truncates to `min(n)` across inputs. Therefore **build each `StructureElement.Loci` from CA atoms at residues occupying shared MSA columns, in column order.** The result is an exact alignment-driven Kabsch fit and **an RMSD computed over exactly the columns the user is looking at — a number no other MSA viewer reports.**
>
> **The flip side is the trap: if you do not pre-match residues, `superpose()` silently truncates to the shorter list and returns garbage** — a plausible-looking RMSD over an arbitrary residue correspondence. **Always feed matched Loci and assert equal lengths before calling.** Build CA Loci with the §14.5 `compile(MS.struct.generator.atomGroups(...))` pattern selecting `label_atom_id === 'CA'` on the chosen chain, or `StructureSelectionQueries.trace`. Loci indices are an ascending `OrderedSet`, so any **co-linear** correspondence (exactly what an MSA is) is expressible but a **permuted one is not** — circular permutations need TM-align or the deferred RCSB `ce-cp` route. Require ≥ ~10 CA atoms for the result to be meaningful.
>
> Implement **confidence trimming, default ON**: exclude residues with **pLDDT < 70** from the superposition atom set (remembering the ×100 rescale for ESMFold). Make it a **visible toggle with the excluded residue count shown** — *"excluded 34 of 212 residues, pLDDT < 70"*. Small feature, outsized effect on whether the numbers are trustworthy and on whether a reviewer believes them.
>
> Implement mode (b), **`tmAlign()` — the honest second opinion**:
> ```ts
> import { tmAlign } from 'molstar/lib/mol-model/structure/structure/util/tm-align';
> const r = tmAlign(lociA, lociB);
> // { bTransform, tmScoreA, tmScoreB, rmsd, alignedLength, sequenceIdentity, alignmentA, alignmentB }
> ```
> **Render `alignmentA`/`alignmentB` as a structure-correspondence track against the sequence alignment.** "Here is what the structures say the correspondence is" drawn directly under "here is what the sequences say" — and **where they disagree is where the MSA is wrong.** Make those disagreement regions clickable so the user jumps straight to them and hand-curates. This is the most compelling thing in this space, it falls out of data you already have, and it ships in v1.
>
> Put the **interpretation guidance in the UI, not just the docs**: TM-score **> 0.5 = same fold**; **≈ 0.17 = the expected value for two random unrelated structures**; 0.17–0.5 = ambiguous, do not claim homology; RMSD is only comparable between pairs of similar size and coverage. **Always display aligned length next to RMSD** — 1.2 Å over 40 residues and 1.2 Å over 300 residues are not the same claim. Show **both `tmScoreA` and `tmScoreB`, each labelled by which structure normalises it.**
>
> Implement transform application and **the stacking trap**: insert `StateTransforms.Model.TransformStructureConformation` with `{ transform: { name: 'matrix', params: { data: bTransform, transpose: false } } }` tagged `'SuperpositionTransform'`. **On re-superposition, UPDATE the existing tagged cell — never `.insert()` again.** Select it with `plugin.state.data.selectQ(q => q.byRef(ref).subtree().withTransformer(StateTransforms.Model.TransformStructureConformation))[0]` and `.update(params)`. **If you re-insert, transforms stack silently** — the second overlay applies B on top of A and the result is nonsense that still renders, with no error. Copy Mol\*'s own `transform()` helper from `mol-plugin-ui/structure/superposition.tsx` verbatim. Mol\* `Mat4` is already column-major, so an external column-major 4×4 drops in with `Mat4.fromArray(Mat4(), arr, 0)` and `transpose: false`.
>
> Implement **mode 4 — per-column CA deviation colouring, the payoff**: `‖CA_i(A) − CA_i(B)‖` under the applied transform, per shared column, through the same `CustomElementProperty` mechanism and the same per-atom expansion. Diverging or sequential heat. **Conservation says the sequences agree here; deviation says the backbones don't.** Mode 4 is why the module exists.
>
> Implement structure export per §13.5: the fetched model text **verbatim** with provenance prepended as `REMARK` lines (source, identifier, version, mean pLDDT, `plddtScale`, and the **CC-BY-4.0 attribution required by AlphaFold DB and ESM Atlas**); after a superposition also offer the **transformed** coordinates (apply the 4×4 and write the moved model) plus the transform as a JSON sidecar `{ rmsd, nAtoms, columns, matrix }`. Prefer mmCIF when the model came as mmCIF.

**Acceptance criteria**
- [ ] `superpose()` is never called without an equal-length assertion on the input Loci (assert in code and test the assertion fires on mismatched input).
- [ ] Superposing two globin structures over a 96-column selection reports an RMSD, an aligned length, and the **column range** used, all three on screen together.
- [ ] Changing the selected column range changes the reported RMSD (proving the columns actually drive the fit).
- [ ] The pLDDT < 70 toggle is ON by default and the excluded count is displayed; toggling it changes the RMSD and the count.
- [ ] Re-superposing three times produces the **same** final transform as superposing once (proves the UPDATE path, not stacking) — assert the tagged cell count stays at 1.
- [ ] `tmAlign` returns both `tmScoreA` and `tmScoreB`, each rendered with its normalising chain named, and the interpretation band is shown.
- [ ] The correspondence track renders `alignmentA`/`alignmentB` against the sequence alignment, and disagreement regions are clickable and jump the viewport.
- [ ] Mode 4 colours both structures by per-column CA deviation and expands per-residue values across all atoms.
- [ ] Exported superposed PDB contains the `REMARK` provenance block including the CC-BY-4.0 attribution, and the JSON sidecar contains `rmsd`, `nAtoms`, `columns` and a column-major `matrix`.
- [ ] The lite build contains no reference to `superpose` or `tmAlign` (assert by grepping `dist-lite/msa-lite.html`).

**Watch out for**
- Unmatched Loci produce a plausible-looking RMSD over an arbitrary correspondence, with **no error** (§14.5). This is the failure mode that erodes trust fastest.
- Re-inserting the transform stacks silently and still renders (§14.5, §17.5 glossary).
- An RMSD shown without aligned length invites the wrong claim (§14.5).

---

## Phase 6 — Polish & release

### P6.1 — The project format, save/load and migrations

**Goal** — One portable `.msaproj.json` that reconstructs the exact view, with a total, tested migration chain and hard-stop version handling.

**Implements** — §12.5 in full, §5.5 (the map is never serialized), §13.7 (Save vs Save As).

**Context** — Everything the schema references now exists.

**Files**
- `src/io/project/schema.ts`, `write.ts`, `read.ts`, `validate.ts`, `migrations.ts`
- `src/io/project/__fixtures__/v1.msaproj.json`
- `test/io/project/*.test.ts`

**Task**

> Implement the §12.5 document verbatim: `schemaVersion` (integer, **first key**), `kind` magic string, `app`, `meta`, `alphabet`, `sequences` (**ungapped source records — the ground truth**, with per-record `sha256`), `alignment` (gapped rows in display order, `columnStates`, `hidden`, `editHistory`), `styling`, `annotations`, `annotationCategories`, `tracks`, `tree`, `view`, `structures`, `provenance`, `blobs`.
>
> **Rules:** sequences are stored as **strings, not typed arrays** — typed arrays, `Map` and `Set` do not survive `JSON.stringify` and must all be reconstructed on load. Everything binary (fonts, structure files) is base64 in `blobs` and referenced by key. **Annotation coordinates are stored in ungapped sequence space** and projected on load, so a project file survives being re-aligned. **The coordinate map is derived data and is never serialized** — rebuild it from `row.raw` on load, which keeps files small, format-stable across map refactors, and immune to a corrupt cached index. Optional gzip via `fflate` written as `.msaproj.json.gz` and sniffed on read by the magic bytes `1f 8b`.
>
> Implement the migration policy exactly: bump on any **breaking** change (removed field, renamed field, changed meaning) and **not** for purely additive optional fields — a reader must tolerate unknown keys by ignoring them, and a writer must not emit fields it cannot read back. Migrations are an array of **pure functions `(doc) => doc` indexed by source version** (`migrations[1]` takes v1 → v2), run **in sequence** from `doc.schemaVersion` to `CURRENT`. **Never branch a migration on `app.version` — only on `schemaVersion`.** Every migration must be **total**, filling new required fields with explicit defaults, and ships with a fixture in `__fixtures__/v<n>.msaproj.json` plus a test asserting the migrated document validates and renders.
>
> **A newer file in an older app is a hard stop.** If `doc.schemaVersion > CURRENT`, refuse to load with the §12.5 message naming both versions and offering the export escape hatch. **Never partially load** — a half-understood project silently loses the user's annotations.
>
> **Validate before hydrating**: check `kind`, `schemaVersion`, that every `alignment.rows[].uid` resolves in `sequences`, that all `gapped` strings are equal length, and that `stripGaps(gapped) === seq` per row. On failure, report the **specific** broken invariant and offer "import sequences only" as a salvage path. Downgrade is not supported; the escape hatch is always FASTA + GFF3 + Newick + SVG.

**Acceptance criteria**
- [ ] Save → reload reproduces the exact view: colours, overlay and pH, annotations and categories, hidden columns and rows, tracks, tree, figure regions, structures, provenance.
- [ ] A saved project contains no typed array, `Map` or `Set` artifacts, and no serialized coordinate map.
- [ ] `schemaVersion` is the first key of the emitted JSON (assert on the raw string).
- [ ] A file with `schemaVersion: CURRENT + 1` is refused with the exact §12.5 message and nothing is loaded.
- [ ] A file whose `stripGaps(gapped) !== seq` for one row reports that specific row and offers "import sequences only".
- [ ] The `v1` fixture loads, migrates and renders in a test that will keep running at every future release.
- [ ] A `.msaproj.json.gz` is detected by magic bytes, not by extension.
- [ ] Ctrl+S re-saves to the same handle on Chromium and falls back to `download()` elsewhere, with the button relabelled accordingly.

**Watch out for**
- Adding an optional field and bumping the version breaks every reader unnecessarily; removing one without bumping breaks them silently. Follow rule 2 precisely (§12.5).
- Column-scoped annotations carry an `alignmentVersion` hash — on load with a different version they must surface as stale, not silently re-anchored (§10.7).

---

### P6.2 — Examples, accessibility and keyboard navigation

**Goal** — One-click curated examples, an ARIA-labelled virtualized grid, full keyboard operation, and plain-language errors.

**Implements** — §2 principle 9, §3.2 J6 (classroom in one link), §4.1 T33, §11.5 (CVD as a correctness requirement), §14.7 (staged status).

**Context** — All panels exist.

**Files**
- `src/app/examples/index.ts`, `examples/globins.precomputed.json`
- `src/app/a11y/grid.ts`, `keymap.ts`, `announcer.ts`
- `src/app/errors/messages.ts`
- `test/app/a11y/*.test.ts`

**Task**

> Ship the curated examples as **one-click loads**, with the globins example bundling **a precomputed alignment so it appears instantly with no compute** (§3.2 J6). Each example carries a one-line description, its source accessions and its licence.
>
> Make the virtualized grid accessible: an ARIA grid role structure that reflects the *logical* alignment rather than the rendered window, `aria-rowcount`/`aria-colcount` set to the true dimensions, per-cell labels of the form *"row HBA_HUMAN, column 87, residue H, ungapped position 58"*, and a live-region announcer for selection and edit results. Debounce announcements so scrolling does not flood a screen reader.
>
> Implement full keyboard navigation: arrow keys move the cursor cell; `Home`/`End`/`PageUp`/`PageDown` move by row/screen; `Shift+arrows` extend a selection; `Ctrl/Cmd+Z`/`Shift+Ctrl/Cmd+Z` undo/redo; `Ctrl/Cmd+F` find; `Space` toggles a column selection; `Enter` opens the annotation popover on a selection; `Esc` cancels a drag or closes a popover. Publish the keymap in a discoverable help dialog.
>
> Ensure the CVD toggle, the pH slider, the colour-scheme picker and the track manager are all keyboard-operable and labelled, and that focus is visible and never trapped. Verify the P2.3 glyph-contrast rule holds under dark mode for every shipped scheme.
>
> Write `errors/messages.ts` as the single place plain-language errors live: **what happened and what to do**. Cover at minimum: ragged input padded, unknown characters found, format ambiguous, `file://` blocks network features (a `file://` page has an opaque origin and every CORS check rejects it — **say so rather than showing a dead spinner**), Tier 2 requires http(s) + Workers, no EBI email set, EBI `ERROR`/`FAILURE` with the literal server string, ESMFold length/alphabet rejections naming the offending character, AFDB miss, canvas taint on export, and the PNG size wall.
>
> Every long operation uses **staged status text, never a silent spinner** — the stages are the user's mental model of what the tool is doing.

**Acceptance criteria**
- [ ] Loading the globins example renders a complete alignment with tracks in under 2 s from a cold page load, running **zero** alignment compute.
- [ ] `aria-rowcount`/`aria-colcount` report the true N and L on a virtualized 500 × 2000 alignment, not the window size.
- [ ] Every interactive control is reachable and operable by keyboard alone; a test walks the tab order and asserts no trap.
- [ ] Screen-reader announcements for cell focus include row name, column, residue and ungapped position.
- [ ] Opening the built site from `file://` shows the specific network-features-unavailable message.
- [ ] An axe-core audit on the main view reports zero serious or critical violations.
- [ ] Every error surfaced in the app comes from `errors/messages.ts` (grep proves no inline user-facing error strings).
- [ ] Dark mode + every shipped scheme passes the glyph-contrast rule (automated over all schemes).

**Watch out for**
- A 28-second silent spinner reads as a hang; a staged status message beats it every time (§2 principle 9, §14.3).
- ARIA on a virtualized grid must describe the logical alignment, or a screen reader reports a 40-row alignment that actually has 500 rows.

---

### P6.3 — Performance and virtualization hardening

**Goal** — The §6.2, §9.15 and §13 budgets met and enforced, with the documented escalation paths in place and honestly labelled.

**Implements** — §6.2 (map budgets and ceilings), §9.15 (complexity caps), §5.6 (worker thresholds), §17.2 (single-threaded WASM risk).

**Context** — Everything is built; this prompt makes it hold up.

**Files**
- `src/app/limits.ts`
- `src/render/virtualization.ts` (tuning)
- `test/perf/*.bench.ts`
- `docs/PERFORMANCE.md`

**Task**

> Implement the **memory ceilings of §6.2 in code**: warn the user at `N·L > 1×10⁷` cells, require an explicit confirm above `5×10⁷`, and **refuse above `1.5×10⁸`** with the reason and the suggested remedies (subset rows, crop columns, use the remote tier). Hard ceiling for the map is **256 MB**. Document the rank/select escalation (1-bit gap bitmap + 64-bit superblock counters, ≈1/32 the memory, O(1) rank, dropping `colToPos`) as **designed, not built in v1**.
>
> Implement the **worker dispatch threshold of §5.6**: go async when `N·L > 5×10⁶` cells or `N > 200`; below that run synchronously, because the postMessage round trip costs more than the work. **During a drag-edit the workers are not touched at all.**
>
> Enforce the §9.15 caps: pairwise identity full ≤ N = 500, chunked with progress and cancel for 500 < N ≤ 2000, **> 2000 requires explicit opt-in or deterministic seeded subsampling to 500**; NJ full ≤ N = 500, above → automatic **UPGMA labelled as such** or subsample; UPGMA ≤ N = 5000. **Subsampled results are labelled `subsampled 500 / 3412 sequences (seeded, reproducible)` on screen and in the report** — a silently subsampled distance matrix is indistinguishable from a wrong one.
>
> Build the ungapped input-size estimator into the align button so the cost is stated **before** starting, with a concrete number, per §17.2.
>
> Write `test/perf/*.bench.ts` covering: coordinate-map build and edit (§6.2), full aggregate recompute (~3 ms at 1000 × 2000), composition matrix build, JSD over 5000 × 2000, a full-viewport property repaint under one frame, a pH slider tick at 5000 × 3000, and SVG export node counts. Record results in `docs/PERFORMANCE.md` with the machine and date, and re-run per release.
>
> Tune virtualization: render only visible cells plus a small overscan; recycle DOM nodes rather than recreating them; keep hit-testing arithmetic O(1); ensure a colormap swap remains a single `<style>` rewrite at every scale.

**Acceptance criteria**
- [ ] A 20,000 × 10,000 input is **refused** with the ceiling message and the remedies, not attempted.
- [ ] A 3,000 × 3,000 input warns, then loads after an explicit confirm.
- [ ] A 40 × 300 alignment computes its metrics **synchronously** (assert no postMessage); a 500 × 2,000 alignment dispatches to the worker.
- [ ] N = 3,000 identity matrix requires opt-in; choosing subsample produces an identical result across runs and is labelled with the seeded-subsample string on screen **and** in the report.
- [ ] N = 800 tree building automatically uses UPGMA and says UPGMA.
- [ ] pH slider at 5,000 × 3,000 sustains 60 fps (measured, recorded in `docs/PERFORMANCE.md`).
- [ ] All §6.2 budget tests still pass after every optimisation.
- [ ] `docs/PERFORMANCE.md` records the machine, the date and every measured number.

**Watch out for**
- Cheap at L = 500 is not cheap at L = 50,000 — no metric, however trivial, runs on the main thread (§9.15).
- Subsampling without a visible label is the failure mode; the seeded PRNG is what makes the label true (§9.15).

---

### P6.4 — The `msa-lite.html` single-file build

**Goal** — Rebuild `msa-lite.html` from the shared `src/` tree as a genuine subset, within budget, matching the existing verified numbers.

**Implements** — §5.7 (the lite build), §1.1 (ship artifacts), §14.5/§17.3 (why lite gets no superposition and no GPL WASM).

**Context** — The hand-written `msa-lite.html` at the repo root is the behavioural reference and the numeric oracle. This prompt replaces it with a built artifact.

**Files**
- `src/main.lite.ts` (fill out), `src/app/lite/shell.ts`
- `vite.config.lite.ts`
- `test/lite/parity.test.ts`
- `msa-lite.html` (the built output, committed for direct download)

**Task**

> Build `msa-lite.html` as **a second Vite entry over the same `src/` tree** — not a fork, not a copy, not a stripped rewrite. Express every exclusion as a static `if (!__LITE__) { … await import('…') }` guard so Rollup removes the branch **and the dynamic import with it**.
>
> Ship exactly the §5.7 subset: `util`/`model`/`coords` full; `io` limited to FASTA, aligned FASTA, Clustal and project JSON; `engines` limited to biomsa (T1); `analysis` limited to composition, occupancy, consensus, entropy and %identity; `properties` limited to charge with the pH slider, KD hydrophobicity, volume, purine/pyrimidine, strong/weak, GC window, codon colouring and translation; `annotation` limited to user-authored features plus the tooltip inspector; `render` **identical source, full renderer**; `figure`/`export` limited to SVG + hi-DPI PNG; `structure` limited to the **view-only panel** (AFDB/ESMFold fetch, column↔residue highlight, conservation painting) with **no superposition** and a **permanent link to the full app**; workers feature-detected with a synchronous fallback.
>
> **Zero external assets**: system font stack only, inline `<symbol>` SVG icons, no WASM, no images. Anything requiring a fetch of a same-origin asset is out by construction. **Never link GPL WASM into this file** — it ships MIT-only code, which is a second reason Tier 2 is bundled-site-only.
>
> Lite must run from any static http(s) host and must also **open from `file://`**, where network features fail because a `file://` page has an opaque origin — **the UI says so rather than showing a dead spinner.**
>
> Write `test/lite/parity.test.ts` asserting the built lite artifact reproduces the verified oracle numbers: globins human vs horse α **88.0%**, α vs β **46.4%**, myoglobin vs haemoglobin **~26%**, His **11.2%** protonated at pH 7.4, `pI('AAAAA') = 6.10`. **If the new build disagrees with the old hand-written file, find out which is wrong before shipping.**
>
> Commit the built `msa-lite.html` at the repo root so it remains directly downloadable, and add a build step that regenerates it.

**Acceptance criteria**
- [ ] `dist-lite/msa-lite.html` is a single file with **zero** external references and is ≤ **1.5 MB uncompressed / 400 KB gzipped** (CI-enforced).
- [ ] Grepping the built file finds no `molstar`, no `superpose`, no `tmAlign`, no `vendor/biowasm`, no `svg2pdf`, no `jspdf`, no `phylotree`.
- [ ] The parity test reproduces all five oracle numbers to their stated precision.
- [ ] The lite structure panel is present, is **labelled view-only**, and carries a visible link to the full app.
- [ ] Opening the file from `file://` loads and aligns successfully, and network features show the opaque-origin explanation.
- [ ] Aligning inside lite runs biomsa in a Blob worker; the pH slider stays responsive during an alignment.
- [ ] The committed root `msa-lite.html` is byte-identical to the build output.

**Watch out for**
- A runtime feature flag would leave Mol\* in the module graph; only static `__LITE__` folding removes it (§5.7).
- The lite structure panel must never imply superposition is merely disabled — it is unreachable from the CDN/UMD build by construction (§1.1, §14.5).

---

### P6.5 — Docs, citations and the release checklist

**Goal** — A user-facing README, an About/Cite panel, per-metric documentation of active conventions, and a repeatable release checklist.

**Implements** — §17.3 (licensing), §17.4 (required citations), §2 principle 6 (label your semantics), §13.9 (Methods generator), §12.5 (migration testing at every release).

**Context** — Everything ships.

**Files**
- `README.md`, `docs/USER-GUIDE.md`, `docs/METHODS-AND-CONVENTIONS.md`, `docs/RELEASE-CHECKLIST.md`
- `src/app/panels/about.ts`, `src/app/citations.ts`
- `CHANGELOG.md`

**Task**

> Write `docs/METHODS-AND-CONVENTIONS.md` as the single page a reviewer is pointed at: for every metric the tool displays, state the formula, the active convention, the parameters and their defaults, and the reference implementation it was cross-checked against — PID definitions and the default; the gap convention and the occupancy multiplier and cutoff; Henikoff weighting and `N_eff`; JSD λ/w/b/background; SP matrix and gap policy; entropy normalisation constants (4.3219 / 2.0000 / 4.3923); logo `e_n`; distance corrections and the `p ≥ 0.75` saturation clamp; NJ vs UPGMA labelling; trimming labelled "-like"; block detection explicitly not statistical motif discovery; charge/pI pKa sets and the Bjellqvist-termini caveat; hydrophobicity max-abs normalisation and the Hopp–Woods display flip; GFF3/BED coordinate conventions; ESMFold vs AlphaFold pLDDT scales; RMSD requiring aligned length; TM-score bands.
>
> Build the **About / Cite panel** shipping the §17.4 citation list (Zhang & Skolnick 2005 for TM-score; Sehnal et al. for Mol\*; Jumper et al. and Varadi et al. for AlphaFold; Lin et al. for ESMFold; Capra & Singh 2007 for JSD; Henikoff & Henikoff 1994 for weighting; Schneider & Stephens 1990 for logos; Madeira et al. 2024 for the EBI Job Dispatcher; the current UniProt release) **plus whichever aligner the user actually ran, with its exact version pulled from the provenance manifest — not a hardcoded string.** Include the CC-BY-4.0 attribution obligations for UniProt, AlphaFold DB, ESM Atlas and InterPro, and the REBASE attribution for the restriction patterns. Add "Copy citations" emitting BibTeX.
>
> Write `README.md` for users first (what it is, the 60-second demo loop, the two artifacts and how they differ, privacy posture, what leaves the browser and when) and contributors second (the six-layer rule, the coordinate-map-first rule, how to run tests, how to vendor biowasm assets, the lite byte budget).
>
> Write `docs/RELEASE-CHECKLIST.md` covering, at minimum: all tests green including the §6.8 suite; the lite parity oracle numbers verified; the lite byte budget under limit with headroom recorded; `verify-vendor` passing; **v1 project fixtures still load** (§17.2 schema-drift mitigation); an SVG export opened and edited in Inkscape and in Illustrator; a PDF export visually diffed against the SVG; a 600 dpi PNG produced and checked for taint; the AFDB reference case re-verified live; the ESMFold endpoint re-verified live (**re-verify before relying on any third-party endpoint** — §14.3 and §15 flag the fragile ones); the EBI parameter snapshots re-taken; `THIRD-PARTY.md` and licence files current; `docs/PERFORMANCE.md` re-measured; `CHANGELOG.md` updated.

**Acceptance criteria**
- [ ] `docs/METHODS-AND-CONVENTIONS.md` documents every metric the UI can display, and a test enumerates the UI's metric ids and fails if any is undocumented.
- [ ] The About panel renders the full §17.4 citation list plus the actual engine and version from provenance.
- [ ] "Copy citations" produces valid BibTeX that parses.
- [ ] Every CC-BY-4.0 attribution obligation named in §17.3 appears in the UI where the corresponding data is shown.
- [ ] `README.md` states plainly what leaves the browser, when, and how to turn it off.
- [ ] `docs/RELEASE-CHECKLIST.md` exists and has been executed once end-to-end, with the results recorded.
- [ ] `CHANGELOG.md` exists with a v1.0.0 entry.

**Watch out for**
- Never reproduce a journal's logo, template or branding in the figure presets (§13.8).
- A hardcoded aligner citation goes stale the moment the user picks a different engine — pull it from provenance (§17.4).

---

## Dependency graph

```
P0.1 ──► P0.2 ──► P0.3
  │                 │
  └────────► P1.1 ──┴──► P1.2 ──► P1.3 ──► P1.4  ◄── HARD GATE
                                              │
                      ┌───────────────────────┴───────────────────────┐
                      │                                               │
                    P1.5 (io)                                       P2.1 (app shell)
                      │                                               │
                      └───────────────► P2.2 (render) ◄───────────────┘
                                          │
              ┌────────────┬──────────────┼──────────────┬─────────────┐
            P2.3         P2.4           P2.5           P2.6            │
          (colour)     (tracks)      (properties)   (annotation)       │
              └────────────┴──────────────┴──────────────┴─────────────┤
                                                                       │
                                                    P2.7 (export) ─► P2.8 (figure studio)
                                                                       │
   P3.1 (engine contract + T1)                                         │
     ├──► P3.2 (WASM T2)                                               │
     ├──► P3.3 (EBI T3)                                                │
     └──► P3.4 (recommender + provenance) ◄─────────────────────────────┘
                     │
   P4.1 (worker + composition + weights) ◄── needs P1.3, P1.4
     ├──► P4.2 (JSD, SP, consensus)
     ├──► P4.3 (identity, distances, trees)   ◄── P4.2 for SP-based trimming later
     ├──► P4.4 (logos, trimming, blocks, summary)  ◄── needs P4.2
     └──► P4.5 (nucleotide toolchain)         ◄── needs P1.3 (codon bridge), P1.2 (IUPAC)

   P5.1 (foldSequence) ──► P5.2 (Mol* + residue map) ──► P5.3 (colouring) ──► P5.4 (superposition)
                                    ▲                          ▲                    ▲
                                    │                          │                    │
                             needs P1.3 (map)            needs P4.2 (JSD)     needs P5.3 + P4.2

   P6.1 (project format) ◄── needs P2.3, P2.6, P4.3, P5.1 (everything the schema references)
   P6.2 (examples + a11y) ◄── needs P2.2, P2.8
   P6.3 (performance)     ◄── needs P4.1, P4.3, P2.2
   P6.4 (lite build)      ◄── needs P2.7, P5.1, P3.1, P0.3
   P6.5 (docs + release)  ◄── needs everything
```

**Hard gates — do not pass these:**

| Gate | Rule |
|---|---|
| **P1.4** | No renderer, no analysis, no engine adapter is written until all 33 §6.8 tests pass, including `edit/incremental-equals-full`. This is D1 from §1.2. |
| **P0.3** | The layering checks must be live before Phase 2, or the import matrix rots in week one. |
| **P4.1** | No §9 metric may be written before the composition matrix exists, or the O(L·N)-once contract is broken and cannot be recovered cheaply. |
| **P5.2** | No superposition, no painting, no highlighting before the residue↔column invariant test passes. Every structure feature is silently wrong without it. |
| **P3.1** | No engine adapter is reachable except through `align()`. Provenance, the recommender and the Methods generator cannot be retrofitted around a bypass. |

**Safe parallelisation.** After P1.4: P1.5 (io) and P2.1 (app shell) are independent. After P2.2: P2.3/P2.4/P2.5/P2.6 are independent of each other. Phase 3 and Phase 4 are independent of each other and can run in parallel by two people. P5.1 depends only on `util/md5` and can start as early as P1.1 finishes, though it cannot be *wired in* before P5.2.

---

## Definition of done for v1

**The spine and the contracts**
- [ ] All 33 §6.8 coordinate-map tests pass, including the randomized 200-operation drift test on 10 seeds.
- [ ] `check-layers` and `dependency-cruiser` pass; `coords/` imports only `util/` and `model/`; workers reference no DOM or L4+ symbol.
- [ ] Every engine goes through `align()`; every structure goes through `foldSequence()`; every EBI call goes through `ebiFetch()`; every GFF3/BED offset goes through one coordinate adapter.
- [ ] No `Math.random()` anywhere under `src/`.

**The demo loop (§1.3) end-to-end on `examples/globins.fasta` in under 60 s from a cold page load**
- [ ] Paste → protein auto-detected with the verdict shown → recommender fires R2 → biomsa aligns in-browser → ClustalX colouring with consensus and conservation tracks render.
- [ ] The conservation track spikes at the proximal histidine; clicking the column highlights it across every row and the inspector shows frequencies, entropy and gap fraction.
- [ ] The structure panel resolves the reference row to `AF-P69905-F1` and paints it with **live** conservation from the alignment being curated; provenance reads `AlphaFold DB v6 (AF-P69905-F1), mean pLDDT 98.1`.
- [ ] A second row loads (AFDB or ESMFold with staged status), superposes over the selected columns, and reports **RMSD with aligned length** and **TM-score with its interpretation band**, with pLDDT < 70 excluded by default and the excluded count shown.
- [ ] Per-column CA-deviation colouring works.
- [ ] One click produces a true vector SVG that opens editable in Illustrator and Inkscape.

**Numerical correctness (the trust bar)**
- [ ] Globin PIDs: 88.0 / 46.4 / ~26%, each displayed with its denominator definition.
- [ ] His 11.2% protonated at pH 7.4 on the EMBOSS set; `pI('AAAAA') = 6.10`.
- [ ] pI over the globin set agrees with EMBOSS `iep` to ±0.05.
- [ ] The AFDB reference chain reproduces MD5 → `UPI0000000239` → `P69905` → `AF-P69905-F1` → 98.06.
- [ ] Every one of the seven §17.2 correctness traps has a named, unit-tested implementation **and a visible label in the UI stating the convention in force**.

**Feature completeness for v1**
- [ ] Every §4.1 table-stakes row at its MVP/v1 phase tag is present.
- [ ] Tier S differentiators S1–S5 all ship (S3/S5 in `/app` only).
- [ ] All three engine tiers work, with the recommender, the engine picker and the provenance manifest.
- [ ] JSD with Henikoff weighting is the default conservation track; identity heatmap, NJ/UPGMA → Newick with phylotree.js, trimming, and the summary report all ship.
- [ ] Formats: FASTA, aligned FASTA, A2M/A3M, Clustal, Phylip (both), Stockholm, NEXUS, MSF, Selex, PIR (read), GFF3/BED, Newick, project JSON.
- [ ] Nucleotide: codon bridge with frame-break reporting, 6-frame, ORFs, restriction sites, GC/GC-skew, CpG.
- [ ] Figure studio with journal presets, regions, draggable anchored annotations, CVD simulator and vector PDF.
- [ ] Deterministic Methods paragraph and figure caption generated from provenance, with the non-removable attribution sentence.

**Shipping**
- [ ] `msa-lite.html` builds from the shared tree, passes the parity oracle, and is within the 1.5 MB / 400 KB budget.
- [ ] `/app` deploys to GitHub Pages and works offline after first load for every local workflow (align, curate, colour, annotate, analyse, export).
- [ ] Unplugging the network after page load leaves every core workflow completable.
- [ ] `THIRD-PARTY.md`, per-tool `COPYING` files, the About/Cite panel and every CC-BY attribution are present and correct.
- [ ] `docs/METHODS-AND-CONVENTIONS.md`, `docs/PERFORMANCE.md` and `docs/RELEASE-CHECKLIST.md` are current, and the checklist has been executed once end-to-end.
- [ ] axe-core reports zero serious/critical violations; the app is fully keyboard-operable.
- [ ] No accounts, no telemetry, no backend, no AI. §16 remains an interface definition with no implementation.
