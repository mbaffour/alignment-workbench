/**
 * Sequence IO — parsers and writers (extracted from main.ts, AW-17).
 *
 * These used to live in the entry point, which meant the FASTA parser, the Clustal
 * parser and all three writers had no tests at all. They are pure functions over
 * strings; they belong in a module, and now they have one.
 */

export interface Row {
  id: string;
  desc: string;
  seq: string;
}

/**
 * Characters allowed on a sequence line. Everything else is dropped (AW-14):
 * NCBI-style numbered/space-blocked FASTA otherwise contributes its digits as residues
 * and — worse — its spaces as gap columns, because " " is a gap character everywhere
 * else in this codebase.
 */
const SEQ_CHARS = /[^A-Za-z.\-~*]/g;

export interface ParseWarning {
  kind: "duplicate-id" | "stripped-characters" | "ragged";
  message: string;
}

export interface ParseResult {
  rows: Row[];
  warnings: ParseWarning[];
}

const cleanSeqLine = (line: string) => line.replace(SEQ_CHARS, "");

export function parseFasta(text: string): Row[] {
  return parseFastaChecked(text).rows;
}

export function parseFastaChecked(text: string): ParseResult {
  const out: Row[] = [];
  const warnings: ParseWarning[] = [];
  let cur: Row | null = null;
  let stripped = 0;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (line.startsWith(">")) {
      if (cur) out.push(cur);
      const h = line.slice(1).trim(), sp = h.search(/\s/);
      cur = { id: sp < 0 ? h : h.slice(0, sp), desc: sp < 0 ? "" : h.slice(sp + 1), seq: "" };
    } else if (cur) {
      const raw = line.trim();
      const kept = cleanSeqLine(raw);
      stripped += raw.length - kept.length;
      cur.seq += kept;
    }
  }
  if (cur) out.push(cur);
  const rows = out.filter((r) => r.seq.length);
  if (stripped)
    warnings.push({
      kind: "stripped-characters",
      message: `Ignored ${stripped} character${stripped === 1 ? "" : "s"} on sequence lines that are ` +
        `neither residues nor gaps (digits, spaces and punctuation from numbered or blocked FASTA).`,
    });
  return { rows, warnings: warnings.concat(duplicateIdWarnings(rows), raggedWarning(rows)) };
}

export function parseClustal(text: string): Row[] {
  const map = new Map<string, string>(), order: string[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n").slice(1)) {
    if (!line.trim() || /^[\s*:.]+$/.test(line)) continue;
    const m = line.match(/^(\S+)\s+([A-Za-z\-.*]+)\s*\d*\s*$/);
    if (!m) continue;
    if (!map.has(m[1])) { map.set(m[1], ""); order.push(m[1]); }
    map.set(m[1], map.get(m[1])! + m[2]);
  }
  return order.map((id) => ({ id, desc: "", seq: map.get(id)! }));
}

export function parseAny(text: string): Row[] {
  return parseAnyChecked(text).rows;
}

export function parseAnyChecked(text: string): ParseResult {
  const t = text.trim();
  if (!t) return { rows: [], warnings: [] };
  if (t[0] === ">") return parseFastaChecked(t);
  if (/^CLUSTAL|^MUSCLE|^MAFFT/i.test(t)) {
    const rows = parseClustal(t);
    return { rows, warnings: duplicateIdWarnings(rows).concat(raggedWarning(rows)) };
  }
  if (t.includes(">")) return parseFastaChecked(t.slice(t.indexOf(">")));
  const rows = t.split("\n").map((l) => cleanSeqLine(l.trim()))
    .filter((l) => l.length)
    .map((seq, i) => ({ id: `seq${i + 1}`, desc: "", seq }));
  return { rows, warnings: raggedWarning(rows) };
}

/**
 * Duplicate identifiers are not rejected — real FASTA files have them — but they are
 * reported, because they are the trigger for the class of bug in AW-1.
 */
function duplicateIdWarnings(rows: Row[]): ParseWarning[] {
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(r.id, (seen.get(r.id) ?? 0) + 1);
  const dups = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  if (!dups.length) return [];
  return [{
    kind: "duplicate-id",
    message: `Duplicate sequence identifier${dups.length === 1 ? "" : "s"}: ` +
      dups.slice(0, 5).map((d) => `"${d}"`).join(", ") +
      (dups.length > 5 ? `, …(${dups.length - 5} more)` : "") +
      ". Rows are tracked by position, not by name, so the alignment is safe — but exports " +
      "and any external tool you feed them to will not be able to tell these rows apart.",
  }];
}

/** Ragged input is padded by rectangularise(); say so rather than padding silently. */
function raggedWarning(rows: Row[]): ParseWarning[] {
  const lens = new Set(rows.map((r) => r.seq.length));
  if (rows.length < 2 || lens.size === 1) return [];
  const min = Math.min(...lens), max = Math.max(...lens);
  // Unaligned input is expected to be ragged; only warn when it looks like an alignment
  // that has lost rows — i.e. the lengths are close but not equal.
  if (min / max < 0.98) return [];
  return [{
    kind: "ragged",
    message: `This looks like an alignment, but the rows are not all the same length ` +
      `(${min}–${max} columns). Short rows were padded with gaps on the right.`,
  }];
}

export const wrapSeq = (s: string, w = 60) => s.match(new RegExp(`.{1,${w}}`, "g")) ?? [""];

export const toFasta = (rows: Row[]) =>
  rows.map((r) => `>${r.id}${r.desc ? " " + r.desc : ""}\n${wrapSeq(r.seq).join("\n")}`).join("\n") + "\n";

export function toClustal(rows: Row[], headerLines = ""): string {
  const w = 60, L = rows.length ? rows[0].seq.length : 0;
  const nw = Math.max(16, ...rows.map((r) => r.id.length + 2));
  let s = "CLUSTAL W (1.81) multiple sequence alignment — MSA Alignment Workbench\n\n";
  if (headerLines) s += headerLines.trimEnd() + "\n\n";
  for (let i = 0; i < L; i += w) {
    for (const r of rows) s += r.id.padEnd(nw) + r.seq.slice(i, i + w) + "\n";
    s += "\n";
  }
  return s;
}

/**
 * Phylip caps identifiers at 10 characters, which can collide. The format cannot carry
 * a longer name, so the collision is reported to the caller rather than hidden (AW-20).
 */
export function toPhylipChecked(rows: Row[]): { text: string; collisions: string[][] } {
  const L = rows.length ? rows[0].seq.length : 0;
  const short = rows.map((r) => r.id.slice(0, 10));
  const groups = new Map<string, string[]>();
  short.forEach((s, i) => {
    const g = groups.get(s);
    if (g) g.push(rows[i].id); else groups.set(s, [rows[i].id]);
  });
  const collisions = [...groups.values()].filter((g) => g.length > 1);
  const text = ` ${rows.length} ${L}\n` + rows.map((r, i) => short[i].padEnd(10) + r.seq).join("\n") + "\n";
  return { text, collisions };
}

export const toPhylip = (rows: Row[]) => toPhylipChecked(rows).text;

/**
 * IUPAC ambiguity codes are also amino-acid letters, so they are evidence for neither
 * alphabet: they are excluded from the denominator rather than counted against
 * nucleotide, which is what used to classify an ambiguity-rich DNA alignment as protein
 * (AW-23). Counting them *for* nucleotide would be worse — 14 of the 20 amino acids
 * share a letter with the IUPAC set.
 */
const IUPAC_AMBIGUOUS = "RYSWKMBDHV";

export function detectAlphabet(rows: Row[]): { isProtein: boolean; ntType: "dna" | "rna" } {
  let nt = 0, tot = 0, u = 0, t = 0;
  for (const r of rows) for (const c of r.seq.toUpperCase()) {
    if ("-.~ ".includes(c)) continue;
    if (IUPAC_AMBIGUOUS.includes(c)) continue;
    tot++;
    if ("ACGTUN".includes(c)) nt++;
    if (c === "U") u++; if (c === "T") t++;
  }
  if (tot === 0) return { isProtein: true, ntType: "dna" };
  if (nt / tot >= 0.85) return { isProtein: false, ntType: u > t ? "rna" : "dna" };
  return { isProtein: true, ntType: "dna" };
}
