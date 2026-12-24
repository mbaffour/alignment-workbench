/**
 * Client-side WASM aligners via biowasm + Aioli (SOUL.md §8, Tier 2).
 *
 * kalign 3.3.1 is the primary engine: smallest module, best speed-to-quality ratio, and
 * the only real MSA binary with proven in-browser use. MUSCLE 3.8.1551 is the heavier
 * alternative.
 *
 * Deliberately NOT offered locally:
 *   • MUSCLE 5 — memory-hungry enough to crash a tab in single-threaded WASM.
 *   • biowasm's MAFFT — ships only the core binaries (tbfast/dvtditr) with no
 *     orchestration wrapper, so reproducing `mafft --auto` by hand is a project in itself.
 *     MAFFT is offered through EMBL-EBI instead, where the real pipeline runs.
 *
 * Everything runs in a Web Worker with a virtual filesystem; sequence data never leaves
 * the browser. The tools are served from /vendor/biowasm/ when vendored (see
 * `npm run vendor:biowasm`), and downloaded from biowasm.com otherwise.
 */

export type WasmTool = "kalign" | "muscle";

export interface WasmEngineInfo {
  id: WasmTool;
  label: string;
  version: string;
  note: string;
  /** rough guidance before things get slow in single-threaded WASM */
  comfortableUpTo: string;
}

export const WASM_ENGINES: WasmEngineInfo[] = [
  {
    id: "kalign",
    label: "Kalign 3",
    version: "3.3.1",
    note: "Fast progressive aligner for protein, DNA and RNA. Runs entirely in your browser.",
    comfortableUpTo: "a few hundred gene-length sequences",
  },
  {
    id: "muscle",
    label: "MUSCLE 3",
    version: "3.8.1551",
    note: "Classic iterative refinement. Slower than Kalign but often a little more accurate.",
    comfortableUpTo: "~100 gene-length sequences",
  },
];

/**
 * Base URL for the self-hosted assets (see `npm run vendor:biowasm`); Aioli falls back
 * to its CDN when they are absent.
 *
 * Resolved lazily rather than at module load: the pure helpers below (recommendAligner,
 * inputStats) must stay importable from Node, tests and workers, where `document` does
 * not exist. Nothing at module scope may touch the DOM.
 */
function vendoredBase(): string {
  if (typeof document === "undefined") return "/vendor/biowasm/";
  return new URL("vendor/biowasm/", document.baseURI).href;
}

/** True when the vendored assets are present, so we can run offline. */
export async function hasVendoredAssets(): Promise<boolean> {
  if (typeof fetch === "undefined") return false;
  try {
    const res = await fetch(`${vendoredBase()}kalign/3.3.1/kalign.js`, { method: "HEAD" });
    // A single-page server (Vite's included) answers any missing path with its HTML page.
    return res.ok && !/text\/html/i.test(res.headers.get("content-type") ?? "");
  } catch {
    return false;
  }
}

export interface WasmAlignOptions {
  onProgress?: (message: string) => void;
  /** force the public CDN even when vendored assets exist (debugging) */
  forceCdn?: boolean;
}

/**
 * Align FASTA text with a WASM aligner. Returns aligned FASTA.
 *
 * The Aioli pattern is mount → exec → cat: we write the input into the worker's virtual
 * filesystem, run the tool's real command line, then read the output file back.
 */
export async function alignWithWasm(
  tool: WasmTool,
  fasta: string,
  opts: WasmAlignOptions = {}
): Promise<string> {
  const info = WASM_ENGINES.find((e) => e.id === tool)!;
  const { default: Aioli } = await import("@biowasm/aioli");

  const useVendored = !opts.forceCdn && (await hasVendoredAssets());
  opts.onProgress?.(
    `Loading ${info.label} (${useVendored ? "local copy" : "downloading the program from biowasm.com"})…`
  );

  // The constructor returns a promise. Without the await, `cli.mount` does not exist and
  // both engines failed on every run (ALI-R1-04). The worker itself is inside the npm
  // package, so only the tool's own files need a location.
  const cli = await new Aioli(
    [
      {
        tool: info.id,
        version: info.version,
        ...(useVendored ? { urlPrefix: `${vendoredBase()}${info.id}/${info.version}` } : {}),
      },
    ],
    { printInterleaved: false }
  );

  try {
    opts.onProgress?.(`Running ${info.label}…`);
    await cli.mount([{ name: "input.fa", data: fasta }]);

    const command =
      tool === "kalign"
        ? "kalign -i input.fa -o output.afa -f fasta"
        : "muscle -in input.fa -out output.afa";

    const { stdout, stderr } = await cli.exec(command);
    let out: string | false = await cli.cat("output.afa"); // false when the file was not written
    if (!out || !out.includes(">")) out = stdout; // some builds write to stdout instead
    if (!out.includes(">"))
      throw new Error(
        `${info.label} produced no alignment${stderr.trim() ? ` ("${stderr.trim().split("\n").pop()!.slice(0, 120)}")` : ""}. ` +
          `The input may be too large for single-threaded WebAssembly: try ${tool === "kalign" ? "MUSCLE" : "Kalign"} or the ` +
          `built-in aligner, or send the job to EMBL-EBI.`
      );
    opts.onProgress?.(`${info.label} finished.`);
    return out;
  } finally {
    // Each run starts its own worker, with the tool's memory; let it go.
    void cli.close();
  }
}

/**
 * A deterministic aligner recommendation from cheap input statistics (SOUL.md §8).
 * No model, no guessing — a rule table over facts, with the reasoning shown to the user
 * so they can disagree with it.
 */
export interface AlignerAdvice {
  engine: "builtin" | "kalign" | "muscle" | "ebi-clustalo" | "ebi-mafft" | "ebi-tcoffee";
  label: string;
  because: string;
}

export function recommendAligner(stats: {
  count: number;
  meanLength: number;
  lengthCV: number;
  isProtein: boolean;
  estimatedIdentity?: number;
}): AlignerAdvice {
  const { count, meanLength, lengthCV, estimatedIdentity = 0.4 } = stats;
  const cells = count * meanLength;

  if (count < 2) return { engine: "builtin", label: "Built-in", because: "Only one sequence — nothing to align." };

  if (count <= 30 && meanLength <= 1000)
    return {
      engine: "builtin",
      label: "Built-in progressive aligner",
      because: `${count} sequences of ~${Math.round(meanLength)} residues is small enough to align instantly in this tab, with no download.`,
    };

  if (cells <= 400_000)
    return {
      engine: "kalign",
      label: "Kalign 3 (in-browser WASM)",
      because: `${count} sequences is past the comfortable range for the built-in aligner, but Kalign handles it locally in a few seconds — your data still never leaves the browser.`,
    };

  if (estimatedIdentity < 0.25 && count <= 200)
    return {
      engine: "ebi-tcoffee",
      label: "T-Coffee (at EMBL-EBI)",
      because: `These sequences look highly divergent (~${Math.round(estimatedIdentity * 100)}% identity). T-Coffee's consistency scoring is worth the round trip here.`,
    };

  if (lengthCV > 0.4)
    return {
      engine: "ebi-mafft",
      label: "MAFFT (at EMBL-EBI)",
      because: `Sequence lengths vary a lot (CV ${lengthCV.toFixed(2)}), which progressive aligners handle poorly. MAFFT's full pipeline copes better, and only the real thing at EBI has it.`,
    };

  return {
    engine: "ebi-clustalo",
    label: "Clustal Omega (at EMBL-EBI)",
    because: `${count} sequences is too much for single-threaded WebAssembly. Clustal Omega scales to large families and runs on EBI's cluster.`,
  };
}

/** Cheap statistics for the recommender — one pass, no alignment required. */
export function inputStats(seqs: readonly string[], isProtein: boolean) {
  const lens = seqs.map((s) => s.replace(/[-.~\s]/g, "").length);
  const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
  const variance = lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length || 1);
  const cv = mean ? Math.sqrt(variance) / mean : 0;

  // k-mer overlap between the first pair as a rough identity proxy
  let estimatedIdentity = 0.4;
  if (seqs.length >= 2) {
    const k = isProtein ? 3 : 6;
    const setOf = (s: string) => {
      const t = s.replace(/[-.~\s]/g, "").toUpperCase();
      const set = new Set<string>();
      for (let i = 0; i + k <= t.length; i++) set.add(t.substr(i, k));
      return set;
    };
    const a = setOf(seqs[0]);
    const b = setOf(seqs[1]);
    let shared = 0;
    for (const x of a) if (b.has(x)) shared++;
    estimatedIdentity = a.size ? shared / Math.min(a.size, b.size) : 0.4;
  }

  return { count: seqs.length, meanLength: mean, lengthCV: cv, isProtein, estimatedIdentity };
}
