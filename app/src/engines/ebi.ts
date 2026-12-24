/**
 * EMBL-EBI Job Dispatcher client (SOUL.md §8, Tier 3).
 *
 * This is how we offer Clustal Omega, MAFFT and T-Coffee — none of which has a usable
 * browser build. Every endpoint returns `Access-Control-Allow-Origin: *` (verified,
 * including the POST preflight), so the browser calls it directly with no backend.
 *
 * Fair use, and we honour it:
 *   • a valid contact email is REQUIRED — it is a contact address, not a credential.
 *     We ask the user for theirs and keep it in localStorage. Nothing is hardcoded.
 *   • submit in batches well under 30 and wait for completion before submitting more,
 *     so this client serialises jobs through a queue.
 *   • results are purged after ~7 days; fetch and persist anything you need to keep.
 */

const BASE = "https://www.ebi.ac.uk/Tools/services/rest";

export type EbiTool = "clustalo" | "muscle" | "mafft" | "tcoffee" | "kalign";

export const EBI_TOOLS: { id: EbiTool; label: string; note: string }[] = [
  { id: "clustalo", label: "Clustal Omega", note: "Accurate, scales to large families. No browser build exists — runs at EBI." },
  { id: "mafft", label: "MAFFT", note: "Fast and accurate; the real pipeline, not just the core binaries." },
  { id: "tcoffee", label: "T-Coffee", note: "Consistency-based; strong on divergent sequences, slower." },
  { id: "muscle", label: "MUSCLE", note: "Also available locally as WASM; server version handles bigger inputs." },
  { id: "kalign", label: "Kalign", note: "Also available locally as WASM; server version handles bigger inputs." },
];

export type JobStatus = "QUEUED" | "RUNNING" | "FINISHED" | "ERROR" | "FAILURE" | "NOT_FOUND";

export interface EbiOptions {
  email: string;
  stype?: "protein" | "dna" | "rna";
  /** extra tool parameters, e.g. { outfmt: "fa", iterations: "1" } */
  params?: Record<string, string>;
  onProgress?: (status: JobStatus, seconds: number, jobId: string) => void;
  signal?: AbortSignal;
}

export class EbiError extends Error {
  constructor(message: string, readonly status?: JobStatus) {
    super(message);
    this.name = "EbiError";
  }
}

/**
 * What each tool has to be told to return FASTA, and which sequence types it accepts. From
 * EBI's own /parameterdetails (read 2026-12-24): only MAFFT defaults to FASTA, only Clustal
 * Omega and T-Coffee accept "rna", and MUSCLE has no sequence-type parameter.
 */
const TOOL_PARAMS: Record<EbiTool, { params: Record<string, string>; stypes: readonly string[] }> = {
  clustalo: { params: { outfmt: "fa" }, stypes: ["protein", "dna", "rna"] },
  mafft: { params: { format: "fasta" }, stypes: ["protein", "dna"] },
  tcoffee: { params: { format: "fasta_aln" }, stypes: ["protein", "dna", "rna"] },
  muscle: { params: { format: "fasta" }, stypes: [] },
  kalign: { params: { format: "fasta" }, stypes: ["protein", "dna"] },
};

const CONTACT_KEY = "msa-workbench.ebi-email";
export const getContactEmail = (): string => localStorage.getItem(CONTACT_KEY) ?? "";
export const setContactEmail = (v: string): void => localStorage.setItem(CONTACT_KEY, v.trim());
export const isValidEmail = (v: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());

/** Submit a job. Body must be form-urlencoded — that keeps it a CORS simple request. */
async function submit(tool: EbiTool, fasta: string, opts: EbiOptions): Promise<string> {
  if (!isValidEmail(opts.email))
    throw new EbiError(
      "EMBL-EBI requires a valid contact email for its free service. It is used only to " +
        "contact you about misuse, is never sent anywhere else, and is stored on this device."
    );

  const { params, stypes } = TOOL_PARAMS[tool];
  const want = opts.stype ?? "protein";
  const stype = stypes.includes(want) ? want : "dna"; // RNA where only "dna" is offered
  const body = new URLSearchParams({
    email: opts.email.trim(),
    ...(stypes.length ? { stype } : {}),
    sequence: fasta,
    ...params,
    ...(opts.params ?? {}),
  });

  const res = await fetch(`${BASE}/${tool}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: opts.signal,
  });
  const text = (await res.text().catch(() => "")).trim();
  if (!res.ok) {
    const why = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    throw new EbiError(`EMBL-EBI did not accept the job (HTTP ${res.status})${why ? `: ${why}` : ""}.`);
  }
  return text;
}

async function status(tool: EbiTool, jobId: string, signal?: AbortSignal): Promise<JobStatus> {
  const res = await fetch(`${BASE}/${tool}/status/${jobId}`, { signal });
  if (!res.ok) throw new EbiError(`HTTP ${res.status}`);
  return (await res.text()).trim() as JobStatus;
}

async function result(tool: EbiTool, jobId: string, type: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${BASE}/${tool}/result/${jobId}/${type}`, { signal });
  if (!res.ok) throw new EbiError(`Could not retrieve result "${type}" of job ${jobId} (HTTP ${res.status}).`);
  return res.text();
}

/** Result types a job produced (ids to pass to `result`). */
async function resultTypes(tool: EbiTool, jobId: string, signal?: AbortSignal): Promise<string[]> {
  const res = await fetch(`${BASE}/${tool}/resulttypes/${jobId}`, { signal });
  if (!res.ok) return [];
  const xml = await res.text();
  return [...xml.matchAll(/<identifier>([^<]+)<\/identifier>/g)].map((m) => m[1]);
}

/** Results that may hold the alignment, best first. */
export function alignmentResults(types: readonly string[]): string[] {
  const rank = (t: string) => (/fasta|^aln-fa$|^fa$/.test(t) ? 0 : /clustal|clw|clu/.test(t) ? 1 : /^aln/.test(t) ? 2 : t === "out" ? 3 : 9);
  const found = types.filter((t) => rank(t) < 9).sort((a, b) => rank(a) - rank(b));
  return found.length ? found : ["aln-fasta"];
}
const isAlignment = (text: string) => /^\s*(>|CLUSTAL|MUSCLE|MAFFT|KALIGN|T-COFFEE)/i.test(text);

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

/** Consecutive failed status checks to sit through before giving up on a job. */
const MAX_FAILED_POLLS = 5;

/**
 * Run an alignment at EBI: submit → poll → fetch. Polling backs off from 2 s to 10 s.
 * Returns the aligned text, FASTA or Clustal, for `parseAny`.
 */
export async function runEbiAlignment(
  tool: EbiTool,
  fasta: string,
  opts: EbiOptions
): Promise<{ alignment: string; jobId: string }> {
  const jobId = await submit(tool, fasta, opts);
  const started = Date.now();
  let delay = 2000, failed = 0;
  opts.onProgress?.("QUEUED", 0, jobId);

  for (;;) {
    await sleep(delay, opts.signal);
    delay = Math.min(delay * 1.3, 10_000);
    const elapsed = Math.round((Date.now() - started) / 1000);

    // One dropped request, or a job the queue has not registered yet, is not a lost job.
    let st: JobStatus, why = "";
    try {
      st = await status(tool, jobId, opts.signal);
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      st = "NOT_FOUND";
      why = ` (${(e as Error).message})`;
    }
    if (st === "NOT_FOUND") {
      if (++failed >= MAX_FAILED_POLLS)
        throw new EbiError(
          `Lost contact with job ${jobId} at EMBL-EBI after ${failed} attempts${why}. It may still finish there; ` +
            `results are kept for about 7 days.`, st);
      continue;
    }
    failed = 0;
    opts.onProgress?.(st, elapsed, jobId);

    if (st === "FINISHED") break;
    if (st === "ERROR" || st === "FAILURE")
      throw new EbiError(
        `Job ${jobId} failed at EMBL-EBI (${st}). Check that the sequences are valid ` +
          `${opts.stype ?? "protein"} and try a smaller set.`,
        st
      );
    if (elapsed > 900) throw new EbiError(`Timed out after 15 minutes waiting for job ${jobId} at EMBL-EBI.`);
  }

  const types = alignmentResults(await resultTypes(tool, jobId, opts.signal).catch(() => []));
  opts.signal?.throwIfAborted();
  for (const type of types) {
    const alignment = await result(tool, jobId, type, opts.signal);
    if (isAlignment(alignment)) return { alignment, jobId };
  }
  throw new EbiError(`Job ${jobId} finished at EMBL-EBI but returned no alignment this tool can read (${types.join(", ")}).`);
}
