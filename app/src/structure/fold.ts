/**
 * foldSequence() — THE ONE SEAM (SOUL.md §14.1).
 *
 * Two paths, tried in order, both callable directly from the browser (verified CORS):
 *   Path A  known protein  → header accession sniff, else MD5 → UniParc → UniProt → AlphaFold DB
 *   Path B  novel protein  → ESMFold prediction
 *
 * This module is deliberately the ONLY place that talks to a folding service. If
 * api.esmatlas.com is ever retired, one implementation swaps in behind this signature
 * (an edge function fronting a keyed provider) and nothing else in the app changes.
 * That is the entire proxy insurance policy — build the seam, not the proxy.
 */

import { md5 } from "./md5";

export type FoldSource = "afdb" | "esmfold" | "proxy" | "cache";

export interface FoldResult {
  /** PDB-format coordinates */
  pdbText: string;
  source: FoldSource;
  /**
   * Scale of the pLDDT value in the B-factor column.
   * AlphaFold DB writes 0–100. **ESMFold writes 0–1** — multiply by 100 before applying
   * the >90 / 70–90 / 50–70 / <50 confidence bands, or everything renders "very low".
   */
  plddtScale: 1 | 100;
  /** Human-readable provenance, shown permanently in the panel (attribution is an obligation). */
  provenance: string;
  meta: {
    accession?: string;
    entryId?: string;
    meanPlddt?: number;
    /** full canonical sequence the model is numbered against (AFDB only) */
    canonicalSequence?: string;
  };
}

export type ProgressFn = (message: string) => void;

/**
 * Asked before any sequence leaves this machine (AW-9).
 *
 * Path A sends only an MD5 checksum, which the README describes accurately. Path B POSTs
 * the **full ungapped sequence** to a third party, and used to do so with no confirmation
 * beyond a static blurb in the panel — while the README promised "a one-line statement of
 * what is being sent where, shown before it happens". Returning false cancels; nothing
 * is sent.
 */
export type ConsentFn = (request: EsmFoldConsentRequest) => boolean | Promise<boolean>;

export interface EsmFoldConsentRequest {
  endpoint: string;
  operator: string;
  residues: number;
}

export const ESMFOLD_OPERATOR = "Meta AI (ESM Atlas)";

/* ── ESMFold service limits, all measured against the live endpoint ───────── */
export const ESMFOLD_MAX_AA = 400;
/** The 20 standard amino acids plus B, J, X, Z. U (selenocysteine) and O are rejected (HTTP 422). */
export const ESMFOLD_ALPHABET = /^[ACDEFGHIKLMNPQRSTVWYBJXZ]+$/;
const ESMFOLD_URL = "https://api.esmatlas.com/foldSequence/v1/pdb/";
const ESMFOLD_TIMEOUT_MS = 120_000;

const UNIPROT_ACCESSION =
  /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/;

/** Pull a UniProt accession out of a FASTA header, e.g. `sp|P69905|HBA_HUMAN`. */
export function sniffAccession(header: string): string | null {
  const piped = header.match(/\b(?:sp|tr)\|([A-Z0-9]{6,10})\|/i);
  if (piped) return piped[1].toUpperCase();
  const bare = header.trim().split(/[\s|]/)[0];
  return UNIPROT_ACCESSION.test(bare.toUpperCase()) ? bare.toUpperCase() : null;
}

/**
 * Resolve a raw sequence to a UniProt accession via its MD5 checksum.
 * Exact full-length match only — a single point mutation misses, which is correct:
 * a mutant should be folded, not silently shown as the wild type.
 */
export async function accessionFromSequence(seq: string, progress?: ProgressFn): Promise<string | null> {
  const hash = md5(seq.toUpperCase());
  progress?.("Checking whether this is a known protein…");

  const search = await fetch(
    `https://rest.uniprot.org/uniparc/search?query=checksum:${hash}&format=json&fields=upi`
  );
  if (!search.ok) return null;
  const found = await search.json();
  // An empty result is HTTP 200 with {"results":[]} — branch on array length, not status.
  if (!Array.isArray(found?.results) || found.results.length === 0) return null;

  const upi: string = found.results[0].uniParcId;
  const entry = await fetch(`https://rest.uniprot.org/uniparc/${upi}?format=json`);
  if (!entry.ok) return null;
  const data = await entry.json();

  const active = (data.uniParcCrossReferences ?? []).filter((x: any) => x.active);
  const best =
    active.find((x: any) => x.database === "UniProtKB/Swiss-Prot") ??
    active.find((x: any) => /UniProtKB/.test(x.database));
  if (!best) return null;

  progress?.(`Matched ${upi} → ${best.id}`);
  return best.id as string;
}

/** Fetch a precomputed AlphaFold model. Returns null when the DB has no entry. */
export async function fetchAlphaFold(accession: string, progress?: ProgressFn): Promise<FoldResult | null> {
  progress?.(`Looking up AlphaFold DB for ${accession}…`);
  const res = await fetch(`https://alphafold.ebi.ac.uk/api/prediction/${accession}`);
  if (!res.ok) return null; // 404 carries CORS headers, so this is a clean branch
  const entries = await res.json();
  if (!Array.isArray(entries) || entries.length === 0) return null;

  const e = entries[0];
  // Read the file URL FROM THE API. AlphaFold DB is on model v6; hand-built `_v4` URLs 404.
  const coords = await fetch(e.pdbUrl);
  if (!coords.ok) return null;

  return {
    pdbText: await coords.text(),
    source: "afdb",
    plddtScale: 100,
    provenance:
      `AlphaFold DB — ${e.entryId ?? "AF-" + accession}` +
      (e.globalMetricValue != null ? `, mean pLDDT ${e.globalMetricValue.toFixed(1)}` : "") +
      " (CC-BY-4.0)",
    meta: {
      accession,
      entryId: e.entryId,
      meanPlddt: e.globalMetricValue,
      canonicalSequence: e.uniprotSequence ?? e.sequence ?? "",
    },
  };
}

/**
 * Fold an arbitrary sequence with ESMFold.
 *
 * ⚠ The OPTIONS preflight on this endpoint returns HTTP 403 with NO CORS headers.
 * The request must therefore stay a CORS **simple request**: a bare string body and
 * NO headers object. Adding `Content-Type: application/json` — or any custom header —
 * triggers a preflight and the browser blocks a call the server would have answered.
 * This is the single most common reason integrations "mysteriously" fail.
 */
export async function foldWithESMFold(
  seq: string,
  progress?: ProgressFn,
  consent?: ConsentFn
): Promise<FoldResult> {
  const clean = seq.toUpperCase();

  if (clean.length === 0) throw new Error("Sequence is empty.");
  if (clean.length > ESMFOLD_MAX_AA)
    throw new Error(
      `This sequence is ${clean.length} aa. ESMFold's limit is ${ESMFOLD_MAX_AA} aa, and no ` +
        `precomputed model was found. Try a domain, or a sequence present in UniProt.`
    );
  if (!ESMFOLD_ALPHABET.test(clean))
    throw new Error(
      "ESMFold accepts only the 20 standard amino acids plus B, J, X and Z. " +
        "This sequence contains other characters (U and O are rejected)."
    );

  // Ask BEFORE the fetch, not in the status line written immediately above it.
  if (consent) {
    const ok = await consent({ endpoint: ESMFOLD_URL, operator: ESMFOLD_OPERATOR, residues: clean.length });
    if (!ok) throw new Error("Cancelled — nothing was sent. No precomputed model was available for this sequence.");
  }

  const estimate = clean.length < 150 ? "a few seconds" : "roughly 15–30 seconds";
  progress?.(`No precomputed model. Folding ${clean.length} aa with ESMFold — ${estimate}…`);

  const send = () =>
    fetch(ESMFOLD_URL, {
      method: "POST",
      body: clean, // bare string, no headers — keeps it a CORS simple request
      signal: AbortSignal.timeout(ESMFOLD_TIMEOUT_MS),
    });

  let res = await send();
  if (res.status >= 500) {
    progress?.("The folding service hiccuped — retrying once…");
    res = await send();
  }
  if (!res.ok) {
    if (res.status === 413) throw new Error(`Sequence too long for ESMFold (limit ${ESMFOLD_MAX_AA} aa).`);
    if (res.status === 422) throw new Error("ESMFold rejected a character in this sequence.");
    throw new Error(`ESMFold returned HTTP ${res.status}.`);
  }

  progress?.("Prediction complete.");
  return {
    pdbText: await res.text(),
    source: "esmfold",
    plddtScale: 1, // ⚠ 0–1, unlike AlphaFold DB
    provenance:
      "ESMFold v1 prediction — single-sequence, no MSA. Confidence is genuinely lower than " +
      "AlphaFold for shallow families; treat with care. (ESM Atlas, CC-BY-4.0)",
    meta: {},
  };
}

/**
 * The public entry point. Tries the precomputed path, then predicts.
 * `header` is the FASTA header/id; `seq` must be the UNGAPPED row sequence.
 */
export async function foldSequence(
  header: string,
  seq: string,
  progress?: ProgressFn,
  consent?: ConsentFn
): Promise<FoldResult> {
  const clean = seq.replace(/[-.~\s]/g, "").toUpperCase();

  // ── Path A: precomputed AlphaFold model
  try {
    // An accession sniffed out of a FASTA header is a *claim*, not a fact: a row headed
    // sp|P69905|HBA_HUMAN may carry an engineered variant, a trimmed construct or a
    // different isoform, and fetching the wild-type model for it silently corrupts every
    // overlay (AW-6). The MD5 path is exact by construction; the header path is checked
    // against the row's own residues here, before the model is ever trusted.
    const sniffed = sniffAccession(header);
    const accession = sniffed ?? (await accessionFromSequence(clean, progress));
    if (accession) {
      const hit = await fetchAlphaFold(accession, progress);
      if (hit && modelOffset(hit.meta.canonicalSequence, clean) === null) {
        progress?.(
          `The AlphaFold model for ${accession} does not contain this row's sequence — ` +
            `the header's accession does not match the residues. Predicting instead…`
        );
      } else if (hit) {
        return hit;
      } else {
        progress?.(`AlphaFold DB has no model for ${accession}.`);
      }
    }
  } catch (err) {
    // A lookup failure must never block prediction — degrade to Path B.
    progress?.(`Lookup unavailable (${(err as Error).message}); predicting instead…`);
  }

  // ── Path B: predict it
  return foldWithESMFold(clean, progress, consent);
}

/**
 * Offset between model residue numbering and our ungapped row index.
 *
 * ESMFold models are numbered 1..L of exactly the sequence submitted → offset 0.
 * AlphaFold models are numbered in UniProt numbering of the FULL CANONICAL sequence,
 * so a fragment, isoform or trimmed row has a non-zero offset.
 *
 * Returns **null** when our row is not a substring of the canonical sequence — i.e. the
 * reconciliation failed and there is no honest offset to report (AW-6). It used to
 * return 0 in that case, the same value a perfect match returns, so every consumer's
 * `resi = pos + 1 + offset` and inverse `colAt(row, resi - 1 - offset)` silently
 * produced a wrong column↔residue correspondence: conservation painting, the column
 * highlight, the CA-deviation colouring and the RMSD pairs all quietly off at once.
 * As this repository's own README puts it, that "presents as 'the colours look slightly
 * wrong', which nobody catches".
 */
export function modelOffset(canonical: string | undefined, ours: string): number | null {
  if (!canonical || canonical === ours) return 0;
  const i = canonical.indexOf(ours);
  return i >= 0 ? i : null;
}

/**
 * modelOffset, with the failure turned into an error the UI can show.
 * Callers that have a structure in hand and need to map it to a row use this.
 */
export function requireModelOffset(res: FoldResult, ours: string, rowLabel: string): number {
  const off = modelOffset(res.meta.canonicalSequence, ours);
  if (off !== null) return off;
  return failMismatch(rowLabel, res.meta.accession);
}

function failMismatch(rowLabel: string, accession?: string): never {
  throw new Error(
    `The model fetched for "${rowLabel}"${accession ? ` (${accession})` : ""} does not contain ` +
      `this row's sequence, so its residue numbering cannot be reconciled with the alignment. ` +
      `This usually means the accession in the FASTA header belongs to a different isoform, a ` +
      `construct or a variant. Remove the accession from the header to fold this sequence ` +
      `directly instead.`
  );
}

/** Confidence band for a pLDDT value, rescaling ESMFold's 0–1 to 0–100 first. */
export function plddtBand(raw: number, scale: 1 | 100): { value: number; label: string; color: string } {
  const v = scale === 1 ? raw * 100 : raw;
  if (v > 90) return { value: v, label: "very high", color: "#0053d6" };
  if (v > 70) return { value: v, label: "confident", color: "#65cbf3" };
  if (v > 50) return { value: v, label: "low", color: "#ffdb13" };
  return { value: v, label: "very low", color: "#ff7d45" };
}

/** Per-residue pLDDT read from the B-factor column of a PDB file (CA atoms). */
export function plddtByResidue(pdbText: string, scale: 1 | 100): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of pdbText.split("\n")) {
    if (!line.startsWith("ATOM")) continue;
    if (line.slice(12, 16).trim() !== "CA") continue;
    const resi = parseInt(line.slice(22, 26).trim(), 10);
    const b = parseFloat(line.slice(60, 66).trim());
    if (Number.isFinite(resi) && Number.isFinite(b)) out.set(resi, scale === 1 ? b * 100 : b);
  }
  return out;
}
