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
  kind: "duplicate-id" | "stripped-characters" | "ragged" | "skipped-lines" | "phylip-dot" | "phylip-layout";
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

const SEQ_TOKEN = /^[A-Za-z.\-~*]+$/;
const lines = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");

export function parseClustal(text: string): Row[] {
  return parseClustalChecked(text).rows;
}

/**
 * Clustal rows are joined across blocks by name, so a name that occurs twice in one block
 * leaves no way to tell the rows apart. That used to weld them into one double-length row.
 */
export function parseClustalChecked(text: string): ParseResult {
  const map = new Map<string, string>(), order: string[] = [];
  let block = new Set<string>(), skipped = 0;
  for (const line of lines(text).slice(1)) {
    if (!line.trim() || /^[\s*:.]+$/.test(line)) { block = new Set(); continue; }
    if (line.startsWith("#")) continue; // provenance lines this app wrote before 0.2.0
    const m = line.match(/^(\S+)\s+([A-Za-z\-.~*]+)\s*\d*\s*$/);
    if (!m) { skipped++; continue; }
    if (block.has(m[1]))
      throw new Error(
        `This Clustal file has two rows named "${m[1]}" in the same block, so their pieces cannot be ` +
          `told apart. Rename one of them, or load the alignment as FASTA.`
      );
    block.add(m[1]);
    if (!map.has(m[1])) { map.set(m[1], ""); order.push(m[1]); }
    map.set(m[1], map.get(m[1])! + m[2]);
  }
  const rows = order.map((id) => ({ id, desc: "", seq: map.get(id)! }));
  const warnings: ParseWarning[] = skipped
    ? [{ kind: "skipped-lines", message: `${skipped} line${skipped === 1 ? " was" : "s were"} not in Clustal format and ${skipped === 1 ? "was" : "were"} left out.` }]
    : [];
  return { rows, warnings: warnings.concat(raggedWarning(rows)) };
}

/**
 * Phylip, sequential or interleaved, with strict (first 10 characters) or relaxed
 * (up to the first space) names. The header gives the number of rows and columns, so a
 * reading is accepted only if every row comes out at exactly that length.
 *
 * That is not always enough. When names fill all ten columns with letters, a sequential
 * file can add up as an interleaved one and the reverse, with names read as residues. If
 * two readings fit and differ, the one the file is laid out for is used, with a warning;
 * if the layout fits both, the file is refused (ALI-V1-01).
 */
export function parsePhylip(text: string): ParseResult {
  const all = lines(text);
  const [n, L] = all[0].trim().split(/\s+/).map(Number);
  const body: string[] = [], blankBefore: number[] = [];
  let blank = false;
  for (const l of all.slice(1)) {
    if (!l.trim()) { blank = true; continue; }
    if (blank && body.length) blankBefore.push(body.length);
    body.push(l);
    blank = false;
  }
  const indented = body.map((l) => /^\s/.test(l));
  const strip = (s: string) => s.replace(/\s/g, "");
  const strict = (l: string): [string, string] => [l.slice(0, 10).trim(), strip(l.slice(10))];
  const relaxed = (l: string): [string, string] => {
    const m = l.trim().match(/^(\S+)\s*(.*)$/)!;
    return [m[1], strip(m[2])];
  };

  // Each layout says which body lines make up each row, the name line first.
  const sequential = (split: typeof strict): number[][] => {
    const rows: number[][] = [];
    for (let i = 0; i < body.length; ) {
      const row = [i];
      let have = split(body[i++])[1].length;
      while (have < L && i < body.length) { have += strip(body[i]).length; row.push(i++); }
      rows.push(row);
    }
    return rows;
  };
  const interleaved = (): number[][] =>
    body.length % n ? [] : Array.from({ length: n }, (_, r) =>
      Array.from({ length: body.length / n }, (_, block) => block * n + r));

  const fits = new Map<string, { rows: Row[]; layout: string; tidy: boolean; even: boolean }>();
  for (const layout of ["interleaved", "sequential"])
    for (const split of [strict, relaxed]) {
      const rowLines = !(n > 0) || n > body.length ? [] : layout === "interleaved" ? interleaved() : sequential(split);
      if (rowLines.length !== n) continue;
      const pieces = rowLines.map(([first, ...rest]) => [split(body[first])[1], ...rest.map((i) => strip(body[i]))]);
      const rows = rowLines.map(([first], r) => ({ id: split(body[first])[0], desc: "", seq: pieces[r].join("") }));
      if (rows.some((r) => !r.id || r.seq.length !== L || !SEQ_TOKEN.test(r.seq))) continue;
      const nameLines = new Set(rowLines.map((r) => r[0]));
      const widths = pieces.map((p) => p.map((x) => x.length).join());
      const tidy =
        widths.every((w) => w === widths[0]) && // every row is cut at the same columns
        blankBefore.every((i) => (layout === "interleaved" ? i % n === 0 : nameLines.has(i))) &&
        (!indented.includes(true) || indented.every((x, i) => x !== nameLines.has(i))); // only continuations are indented
      // Within a row, every line after the first is as long as the next, except a shorter last one,
      // and the first, which shares its line with the name, is no longer (ALI-V2-01).
      const even = pieces.every((p) => p.length < 3 ||
        p.every((x, i) => (i === 0 || i === p.length - 1 ? x.length <= p[1].length : x.length === p[1].length)));
      const same = JSON.stringify(rows), seen = fits.get(same);
      fits.set(same, { rows, layout, tidy: tidy || !!seen?.tidy, even: even || !!seen?.even });
    }

  const readings = [...fits.values()];
  if (!readings.length)
    throw new Error(
      `This looks like a Phylip file for ${n} sequences of ${L} columns, but its rows do not add up to that. Nothing was loaded.`
    );
  const clear = readings.length > 1 ? readings.filter((r) => r.tidy) : readings;
  if (clear.length !== 1 || (readings.length > 1 && !clear[0].even))
    throw new Error(
      `This Phylip file can be read in more than one way (sequential or interleaved), giving different sequences, because ` +
        `its names cannot be told from residues. Nothing was loaded. Save it as FASTA, or put each sequence on one line.`
    );
  const { rows, layout } = clear[0];
  const warnings = duplicateIdWarnings(rows);
  if (readings.length > 1)
    warnings.push({
      kind: "phylip-layout",
      message: `This Phylip file adds up both as sequential and as interleaved. Its line breaks are those of ${layout === "sequential" ? "a sequential" : "an interleaved"} ` +
        `file, so it was read that way: check the names and the first residues.`,
    });
  if (rows.slice(1).some((r) => r.seq.includes(".")))
    warnings.push({ kind: "phylip-dot", message: 'This Phylip file contains ".", read here as a gap. Some programs use it for "same as the first sequence".' });
  return { rows, warnings };
}

export function parseAny(text: string): Row[] {
  return parseAnyChecked(text).rows;
}

const READS = "This tool reads FASTA, aligned FASTA, Clustal and Phylip.";
/** Formats recognised only so they can be refused by name, not read as sequences. */
const NOT_READ: [RegExp, string][] = [
  [/^\{|^\[/, "a JSON file, but not a project saved by this tool"],
  [/^#\s*STOCKHOLM/i, "Stockholm"],
  [/^#NEXUS/i, "NEXUS"],
  [/^LOCUS\s/, "GenBank"],
  [/^ID\s{3}/, "EMBL or UniProt flat file"],
  [/^(!!\w+|PileUp)/, "GCG/MSF"],
  [/^[^>\n][^\n]*\bMSF:\s*\d+/m, "GCG/MSF"],
  [/^>(P1|F1|DL|DC|RL|RC|N1|N3|XX);/, "PIR/NBRF"],
  [/^@\S.*\n[A-Za-z.]+\s*\n\+/, "FASTQ"],
  [/^</, "XML or HTML"],
  [/^(ATOM|HEADER|HETATM|data_)/, "a structure file"],
];

/** Read sequences from text. Throws, naming the format, rather than guess at one it cannot read. */
export function parseAnyChecked(text: string): ParseResult {
  const t = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!t) return { rows: [], warnings: [] };
  for (const [re, name] of NOT_READ)
    if (re.test(t)) throw new Error(`This looks like ${name}, which cannot be loaded here. ${READS}`);
  if (t[0] === ">") return parseFastaChecked(t);
  if (/^(CLUSTAL|MUSCLE|MAFFT|KALIGN|T-COFFEE|PROBCONS)\b/i.test(t)) return parseClustalChecked(t);
  if (/^\d+\s+\d+\s*$/.test(t.split("\n", 1)[0])) return parsePhylip(t);
  const header = t.search(/^>/m);
  if (header > 0) {
    const res = parseFastaChecked(t.slice(header));
    res.warnings.unshift({ kind: "skipped-lines", message: `Text before the first ">" was left out.` });
    return res;
  }
  // Bare sequences, one per line: only when every line is a single run of residue letters.
  const bare = t.split("\n").map((l) => l.trim()).filter(Boolean);
  const odd = bare.find((l) => !SEQ_TOKEN.test(l));
  if (odd !== undefined)
    throw new Error(`The format was not recognised (at "${odd.slice(0, 40)}${odd.length > 40 ? "…" : ""}"). ${READS} Nothing was loaded.`);
  const rows = bare.map((seq, i) => ({ id: `seq${i + 1}`, desc: "", seq }));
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

/** An alignment with rows of nearly equal length has probably lost something. */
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
      `(${min}–${max} columns), so they are treated as unaligned. Press Align, or correct the file.`,
  }];
}

export const wrapSeq = (s: string, w = 60) => s.match(new RegExp(`.{1,${w}}`, "g")) ?? [""];

export const toFasta = (rows: Row[]) =>
  rows.map((r) => `>${r.id}${r.desc ? " " + r.desc : ""}\n${wrapSeq(r.seq).join("\n")}`).join("\n") + "\n";

/**
 * `provenance` goes on the first line. Clustal has no comments: "#" lines under the header
 * made Biopython reject the file.
 */
export function toClustal(rows: Row[], provenance = ""): string {
  const w = 60, L = rows.length ? rows[0].seq.length : 0;
  const nw = Math.max(16, ...rows.map((r) => r.id.length + 2));
  let s = "CLUSTAL W (1.81) multiple sequence alignment, written by MSA Alignment Workbench" +
    (provenance ? `; ${provenance.replace(/\s+/g, " ").trim()}` : "") + "\n\n";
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
 *
 * Nine letters mean nothing in the nucleotide code, so 2 % of them settles it first
 * (SOUL.md §7.2, rule A). Without that rule a short peptide such as ARTKQTARKSTGG counted
 * as DNA (ALI-V1-03). A peptide with none of the nine still can.
 */
const IUPAC_AMBIGUOUS = "RYSWKMBDHV";
const PROTEIN_ONLY = "EFILPQZJO";

export function detectAlphabet(rows: Row[]): { isProtein: boolean; ntType: "dna" | "rna" } {
  let nt = 0, tot = 0, u = 0, t = 0, letters = 0, proteinOnly = 0;
  for (const r of rows) for (const c of r.seq.toUpperCase()) {
    if ("-.~ ".includes(c)) continue;
    letters++;
    if (PROTEIN_ONLY.includes(c)) proteinOnly++;
    if (IUPAC_AMBIGUOUS.includes(c)) continue;
    tot++;
    if ("ACGTUN".includes(c)) nt++;
    if (c === "U") u++; if (c === "T") t++;
  }
  if (tot === 0 || proteinOnly / letters >= 0.02) return { isProtein: true, ntType: "dna" };
  if (nt / tot >= 0.85) return { isProtein: false, ntType: u > t ? "rna" : "dna" };
  return { isProtein: true, ntType: "dna" };
}

/** Names that occur more than once: formats that join rows by name cannot carry them. */
export const repeatedIds = (rows: Row[]): string[] =>
  [...new Set(rows.map((r) => r.id).filter((id, i, all) => all.indexOf(id) !== i))];
