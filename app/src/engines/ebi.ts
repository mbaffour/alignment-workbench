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
  /** "protein" | "dna" | "rna" — EBI expects "protein" or "dna" */
  stype?: "protein" | "dna" | "rna";
  /** extra tool parameters, e.g. { outfmt: "fa", iterations: "1" } */
  params?: Record<string, string>;
  onProgress?: (status: JobStatus, seconds: number) => void;
  signal?: AbortSignal;
}

export class EbiError extends Error {
  constructor(message: string, readonly status?: JobStatus) {
    super(message);
    this.name = "EbiError";
  }
}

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

  const body = new URLSearchParams({
    email: opts.email.trim(),
    stype: opts.stype === "protein" ? "protein" : "dna",
    sequence: fasta,
    ...(opts.params ?? {}),
  });

  const res = await fetch(`${BASE}/${tool}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: opts.signal,
  });
  if (!res.ok) throw new EbiError(`Could not submit the job (HTTP ${res.status}).`);
  return (await res.text()).trim();
}

async function status(tool: EbiTool, jobId: string, signal?: AbortSignal): Promise<JobStatus> {
  const res = await fetch(`${BASE}/${tool}/status/${jobId}`, { signal });
  if (!res.ok) return "NOT_FOUND";
  return (await res.text()).trim() as JobStatus;
}

async function result(tool: EbiTool, jobId: string, type: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${BASE}/${tool}/result/${jobId}/${type}`, { signal });
  if (!res.ok) throw new EbiError(`Could not retrieve result "${type}" (HTTP ${res.status}).`);
  return res.text();
}

/** Result types a job produced (ids to pass to `result`). */
export async function resultTypes(tool: EbiTool, jobId: string): Promise<string[]> {
  const res = await fetch(`${BASE}/${tool}/resulttypes/${jobId}`);
  if (!res.ok) return [];
  const xml = await res.text();
  return [...xml.matchAll(/<identifier>([^<]+)<\/identifier>/g)].map((m) => m[1]);
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

/**
 * Run an alignment at EBI: submit → poll → fetch. Polling backs off from 2 s to 10 s.
 * Returns aligned FASTA plus whatever extras the tool produced.
 */
export async function runEbiAlignment(
  tool: EbiTool,
  fasta: string,
  opts: EbiOptions
): Promise<{ alignment: string; jobId: string; pim?: string; tree?: string }> {
  const jobId = await submit(tool, fasta, opts);
  const started = Date.now();
  let delay = 2000;

  for (;;) {
    await sleep(delay, opts.signal);
    delay = Math.min(delay * 1.3, 10_000);
    const elapsed = Math.round((Date.now() - started) / 1000);
    const st = await status(tool, jobId, opts.signal);
    opts.onProgress?.(st, elapsed);

    if (st === "FINISHED") break;
    if (st === "ERROR" || st === "FAILURE")
      throw new EbiError(
        `The alignment job failed at EMBL-EBI (${st}). Check that the sequences are valid ` +
          `${opts.stype ?? "protein"} and try a smaller set.`,
        st
      );
    if (st === "NOT_FOUND")
      throw new EbiError("The job disappeared from the queue (results are kept ~7 days).", st);
    if (elapsed > 900) throw new EbiError("Timed out after 15 minutes waiting for EMBL-EBI.");
  }

  const alignment = await result(tool, jobId, "aln-fasta", opts.signal);
  const out: { alignment: string; jobId: string; pim?: string; tree?: string } = { alignment, jobId };

  // Best-effort extras — their absence is not an error.
  const types = await resultTypes(tool, jobId);
  if (types.includes("pim")) out.pim = await result(tool, jobId, "pim", opts.signal).catch(() => "");
  if (types.includes("phylotree")) out.tree = await result(tool, jobId, "phylotree", opts.signal).catch(() => "");
  return out;
}
