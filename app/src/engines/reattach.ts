/**
 * Re-attaching an aligner's output to the rows it came from (AW-1).
 *
 * Every external engine — WASM kalign/MUSCLE, the EBI Job Dispatcher — hands back FASTA
 * that it is free to reorder and free to *rename*: identifiers get truncated to a length
 * cap, whitespace-split, or stripped of characters the tool dislikes. Matching output to
 * input by identifier alone is therefore unsafe, and matching positionally when the
 * identifier misses is worse than unsafe: it is silently wrong biology under the right
 * label, which nothing downstream can detect (a scrambled alignment is still rectangular
 * and still satisfies every coordinate-map invariant).
 *
 * So: match on identity where the identifier is unambiguous, then on the one thing an
 * aligner may never change — the ungapped residue content of the sequence — and if a row
 * still cannot be accounted for, fail loudly naming the rows involved. Never guess.
 */

export interface SeqRow {
  id: string;
  seq: string;
}

/** Strip every gap character and normalise case — what gets submitted to an engine. */
export const degap = (seq: string): string => seq.replace(/[-.~\s]/g, "").toUpperCase();

/**
 * The residue content an aligner may never change, used as the matching key. `*` is
 * tolerated on top of the gap characters because some tools drop a terminal stop symbol,
 * which is a formatting difference rather than a different sequence.
 */
const contentKey = (seq: string): string => seq.replace(/[-.~\s*]/g, "").toUpperCase();

const push = (m: Map<string, number[]>, k: string, v: number) => {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
};

const quote = (ids: string[], max = 6) =>
  ids.slice(0, max).map((s) => `"${s}"`).join(", ") + (ids.length > max ? `, …(${ids.length - max} more)` : "");

/**
 * Map an aligner's returned rows back onto the rows that were submitted, in submission
 * order. Throws rather than returning a plausible-looking wrong answer.
 *
 * @param sent the rows as submitted (gapped or not — only their residue content is used)
 * @param got  the rows the engine returned, parsed from its output
 * @returns    one aligned sequence per submitted row, in submission order
 */
export function reattachAligned(sent: SeqRow[], got: SeqRow[]): string[] {
  if (got.length !== sent.length)
    throw new Error(
      `The aligner returned ${got.length} sequence${got.length === 1 ? "" : "s"} for the ` +
        `${sent.length} that were sent. Refusing to guess which is which — nothing was changed.`
    );

  const out: (string | null)[] = new Array(sent.length).fill(null);
  const taken: boolean[] = new Array(got.length).fill(false);
  const altered: number[] = [];

  // ── pass 1: exact identifier, but only where it is unambiguous on BOTH sides.
  // A duplicated identifier carries no information about which row is which, so it is
  // deliberately left for the content pass rather than resolved arbitrarily here.
  const gotById = new Map<string, number[]>();
  got.forEach((g, i) => push(gotById, g.id, i));
  const sentIdCount = new Map<string, number>();
  for (const r of sent) sentIdCount.set(r.id, (sentIdCount.get(r.id) ?? 0) + 1);

  sent.forEach((r, i) => {
    const hits = gotById.get(r.id);
    if (hits && hits.length === 1 && sentIdCount.get(r.id) === 1) {
      out[i] = got[hits[0]].seq;
      taken[hits[0]] = true;
      // A unique id on both sides is a bijection, so the row is not in doubt — but if the
      // residues came back different, the engine did not align what we sent it.
      if (contentKey(got[hits[0]].seq) !== contentKey(r.seq)) altered.push(i);
    }
  });

  // ── pass 2: ungapped residue content. Covers renamed, truncated and duplicated ids.
  const gotByContent = new Map<string, number[]>();
  got.forEach((g, i) => {
    if (!taken[i]) push(gotByContent, contentKey(g.seq), i);
  });

  const unmatched: number[] = [];
  sent.forEach((r, i) => {
    if (out[i] !== null) return;
    const queue = gotByContent.get(contentKey(r.seq));
    const j = queue?.shift(); // FIFO keeps identical duplicates in submission order
    if (j === undefined) {
      unmatched.push(i);
      return;
    }
    out[i] = got[j].seq;
    taken[j] = true;
  });

  if (altered.length)
    throw new Error(
      `The aligner returned different residues than were sent for ` +
        `${quote(altered.map((i) => sent[i].id))}. An aligner may insert gaps, never change ` +
        `residues, so the output was discarded rather than trusted.`
    );

  if (unmatched.length) {
    const leftover = got.filter((_, i) => !taken[i]).map((g) => g.id);
    throw new Error(
      `The aligner's output could not be matched to ${unmatched.length} input ` +
        `sequence${unmatched.length === 1 ? "" : "s"}: ${quote(unmatched.map((i) => sent[i].id))}. ` +
        `Unclaimed returned sequence${leftover.length === 1 ? "" : "s"}: ${quote(leftover)}. ` +
        `Neither the identifiers nor the residue content line up, so the alignment was ` +
        `discarded rather than risk putting the wrong sequence under the wrong name.`
    );
  }

  return out as string[];
}
