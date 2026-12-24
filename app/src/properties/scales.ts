/**
 * Physicochemical property scales and engines (SOUL.md §10).
 *
 * Every value here is a published constant, and every function states its semantics —
 * a charge is meaningless without its pH and pKa set, so those travel with the number.
 *
 * All windowed calculations run over the UNGAPPED sequence and are projected back onto
 * columns by the caller through the coordinate map. Sliding a window across gapped
 * columns would average in residues that aren't there and flatten the very signal
 * you're looking for.
 */

/* ── amino-acid identity ──────────────────────────────────────────────────── */
export const AA_NAMES: Record<string, [string, string]> = {
  A: ["Ala", "Alanine"], R: ["Arg", "Arginine"], N: ["Asn", "Asparagine"], D: ["Asp", "Aspartate"],
  C: ["Cys", "Cysteine"], Q: ["Gln", "Glutamine"], E: ["Glu", "Glutamate"], G: ["Gly", "Glycine"],
  H: ["His", "Histidine"], I: ["Ile", "Isoleucine"], L: ["Leu", "Leucine"], K: ["Lys", "Lysine"],
  M: ["Met", "Methionine"], F: ["Phe", "Phenylalanine"], P: ["Pro", "Proline"], S: ["Ser", "Serine"],
  T: ["Thr", "Threonine"], W: ["Trp", "Tryptophan"], Y: ["Tyr", "Tyrosine"], V: ["Val", "Valine"],
};

/* ── charge: Henderson–Hasselbalch ────────────────────────────────────────── */
export interface PkaSet {
  nterm: number; cterm: number;
  /** N-terminal pKa by first residue, where the set defines one; `nterm` otherwise */
  ntermBy?: Record<string, number>;
  /** C-terminal carboxyl pKa by last residue, where the set defines one; `cterm` otherwise */
  ctermBy?: Record<string, number>;
  D: number; E: number; H: number; C: number; Y: number; K: number; R: number;
}
/**
 * Three published pKa sets. They disagree, which is exactly why the active one is named in the UI.
 *
 * Bjellqvist's terminal values depend on the terminal residue. The table is the one in
 * Biopython's Bio.SeqUtils.IsoelectricPoint (Bjellqvist et al. 1993, 1994), so pI and net
 * charge agree with Biopython.
 */
export const PKA_SETS: Record<string, PkaSet> = {
  EMBOSS:     { nterm: 8.6,  cterm: 3.6,  D: 3.9,  E: 4.1,  H: 6.5,  C: 8.5, Y: 10.1,  K: 10.8,  R: 12.5 },
  Bjellqvist: { nterm: 7.5,  cterm: 3.55, D: 4.05, E: 4.45, H: 5.98, C: 9.0, Y: 10.0,  K: 10.0,  R: 12.0,
                ntermBy: { A: 7.59, M: 7.0, S: 6.93, P: 8.36, T: 6.82, V: 7.44, E: 7.7 },
                ctermBy: { D: 4.55, E: 4.75 } },
  Lehninger:  { nterm: 9.69, cterm: 2.34, D: 3.65, E: 4.25, H: 6.0,  C: 8.3, Y: 10.07, K: 10.53, R: 12.48 },
};
const ACIDIC = new Set(["D", "E", "C", "Y"]); // plus the C-terminus
const BASIC = new Set(["H", "K", "R"]);       // plus the N-terminus

/** Fractional charge of one residue side chain at a given pH. Neutral residues give 0. */
export function residueCharge(residue: string, pH: number, set: PkaSet): number {
  const pKa = (set as unknown as Record<string, number>)[residue];
  if (pKa == null) return 0;
  if (ACIDIC.has(residue)) return -1 / (1 + Math.pow(10, pKa - pH));
  if (BASIC.has(residue)) return 1 / (1 + Math.pow(10, pH - pKa));
  return 0;
}

/**
 * Net charge of a whole sequence, including both termini.
 * Termini apply only at the true ends of the sequence — never at a gap, which is
 * missing data rather than a chain end.
 */
export function netCharge(seq: string, pH: number, set: PkaSet): number {
  const nterm = set.ntermBy?.[seq[0]?.toUpperCase()] ?? set.nterm;
  const cterm = set.ctermBy?.[seq[seq.length - 1]?.toUpperCase()] ?? set.cterm;
  let q = 1 / (1 + Math.pow(10, pH - nterm)) - 1 / (1 + Math.pow(10, cterm - pH));
  for (const ch of seq) q += residueCharge(ch.toUpperCase(), pH, set);
  return q;
}

/** Isoelectric point by bisection — net charge is monotonic in pH, so this is stable. */
export function isoelectricPoint(seq: string, set: PkaSet): number {
  let lo = 0, hi = 14;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (netCharge(seq, mid, set) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/* ── hydrophobicity and other numeric scales ──────────────────────────────── */
export const KYTE_DOOLITTLE: Record<string, number> = {
  I: 4.5, V: 4.2, L: 3.8, F: 2.8, C: 2.5, M: 1.9, A: 1.8, G: -0.4, T: -0.7, S: -0.8,
  W: -0.9, Y: -1.3, P: -1.6, H: -3.2, E: -3.5, Q: -3.5, D: -3.5, N: -3.5, K: -3.9, R: -4.5,
};
export const EISENBERG: Record<string, number> = {
  I: 1.38, F: 1.19, V: 1.08, L: 1.06, W: 0.81, M: 0.64, A: 0.62, G: 0.48, C: 0.29, Y: 0.26,
  P: 0.12, T: -0.05, S: -0.18, H: -0.40, E: -0.74, N: -0.78, Q: -0.85, D: -0.90, K: -1.50, R: -2.53,
};
/** Hopp–Woods measures HYDROPHILICITY, so its sign is inverted relative to the two above. */
export const HOPP_WOODS: Record<string, number> = {
  R: 3.0, D: 3.0, E: 3.0, K: 3.0, S: 0.3, N: 0.2, Q: 0.2, G: 0.0, P: 0.0, T: -0.4,
  H: -0.5, A: -0.5, C: -1.0, M: -1.3, V: -1.5, I: -1.8, L: -1.8, Y: -2.3, F: -2.5, W: -3.4,
};
/** Zamyatnin (1972) residue volumes, Å³. */
export const VOLUME: Record<string, number> = {
  G: 60.1, A: 88.6, S: 89.0, C: 108.5, D: 111.1, P: 112.7, N: 114.1, T: 116.1, E: 138.4, V: 140.0,
  Q: 143.8, H: 153.2, M: 162.9, I: 166.7, L: 166.7, K: 168.6, R: 173.4, F: 189.9, Y: 193.6, W: 227.8,
};
/** Grantham (1974) polarity. */
export const GRANTHAM_POLARITY: Record<string, number> = {
  D: 13.0, E: 12.3, N: 11.6, K: 11.3, Q: 10.5, R: 10.5, H: 10.4, S: 9.2, G: 9.0, T: 8.6,
  A: 8.1, P: 8.0, Y: 6.2, V: 5.9, M: 5.7, C: 5.5, W: 5.4, F: 5.2, I: 5.2, L: 4.9,
};

export const AROMATIC = new Set(["F", "Y", "W"]);
export const POLARITY_CLASS: Record<string, string> = {
  A: "nonpolar", V: "nonpolar", L: "nonpolar", I: "nonpolar", M: "nonpolar", F: "nonpolar",
  W: "nonpolar", P: "nonpolar", G: "nonpolar",
  S: "polar", T: "polar", C: "polar", Y: "polar", N: "polar", Q: "polar",
  D: "acidic", E: "acidic", K: "basic", R: "basic", H: "basic",
};
export const HBOND_ROLE: Record<string, string> = {
  R: "donor", K: "donor", W: "donor", D: "acceptor", E: "acceptor",
  S: "both", T: "both", Y: "both", H: "both", N: "both", Q: "both", C: "both (weak)",
};

export interface PropertyScale {
  id: string;
  label: string;
  table: Record<string, number>;
  min: number;
  max: number;
  /** signed scales get a zero-anchored diverging colormap; magnitudes get a sequential one */
  signed: boolean;
  /** sensible smoothing window, in residues */
  defaultWindow: number;
  units?: string;
}

export const PROPERTY_SCALES: Record<string, PropertyScale> = {
  kd: { id: "kd", label: "Hydrophobicity — Kyte–Doolittle", table: KYTE_DOOLITTLE, min: -4.5, max: 4.5, signed: true, defaultWindow: 9 },
  eisenberg: { id: "eisenberg", label: "Hydrophobicity — Eisenberg", table: EISENBERG, min: -2.53, max: 1.38, signed: true, defaultWindow: 9 },
  hopp: { id: "hopp", label: "Hydrophilicity — Hopp–Woods", table: HOPP_WOODS, min: -3.4, max: 3.0, signed: true, defaultWindow: 7 },
  volume: { id: "volume", label: "Residue volume", table: VOLUME, min: 60.1, max: 227.8, signed: false, defaultWindow: 1, units: "Å³" },
  polarity: { id: "polarity", label: "Grantham polarity", table: GRANTHAM_POLARITY, min: 4.9, max: 13.0, signed: false, defaultWindow: 1 },
};

/**
 * Sliding-window mean of a scale over an ungapped sequence.
 * Window is centred and clipped at the ends (no wrap-around, no zero padding —
 * padding would drag terminal values toward zero and invent a signal).
 */
export function windowedScale(seq: string, table: Record<string, number>, window: number): Float64Array {
  const n = seq.length;
  const out = new Float64Array(n);
  const half = Math.floor(Math.max(1, window) / 2);
  for (let i = 0; i < n; i++) {
    let sum = 0, k = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      const v = table[seq[j].toUpperCase()];
      if (v != null) { sum += v; k++; }
    }
    out[i] = k ? sum / k : NaN; // no residue with a value here: blank, not 0
  }
  return out;
}

/**
 * Eisenberg hydrophobic moment — how amphipathic a helix is.
 * μH = √((Σ Hᵢ·sin(δi))² + (Σ Hᵢ·cos(δi))²), with δ = 100° per residue for an α-helix.
 */
export function hydrophobicMoment(seq: string, table = EISENBERG, degreesPerResidue = 100): number {
  const d = (degreesPerResidue * Math.PI) / 180;
  let sin = 0, cos = 0, k = 0;
  for (let i = 0; i < seq.length; i++) {
    const h = table[seq[i].toUpperCase()];
    if (h == null) continue;
    sin += h * Math.sin(d * i);
    cos += h * Math.cos(d * i);
    k++;
  }
  return k ? Math.hypot(sin, cos) / k : 0;
}

/** GRAVY — mean Kyte–Doolittle hydropathy over a sequence. */
export function gravy(seq: string): number {
  let sum = 0, k = 0;
  for (const ch of seq) {
    const v = KYTE_DOOLITTLE[ch.toUpperCase()];
    if (v != null) { sum += v; k++; }
  }
  return k ? sum / k : 0;
}

/* ── nucleotide properties ────────────────────────────────────────────────── */
export const IUPAC_NT: Record<string, string> = {
  R: "AG", Y: "CT", S: "GC", W: "AT", K: "GT", M: "AC",
  B: "CGT", D: "AGT", H: "ACT", V: "ACG", N: "ACGT",
};
/** Fractional GC weight, so ambiguity codes contribute honestly rather than being dropped. */
export function gcWeight(base: string): number | null {
  const b = base.toUpperCase();
  if (b === "G" || b === "C" || b === "S") return 1;
  if (b === "A" || b === "T" || b === "U" || b === "W") return 0;
  if (b === "B" || b === "V") return 2 / 3;
  if (b === "D" || b === "H") return 1 / 3;
  if (b === "R" || b === "Y" || b === "K" || b === "M" || b === "N") return 0.5;
  return null; // not a nucleotide
}

/** GC fraction in a sliding window over ungapped bases. */
export function gcContent(seq: string, window: number): Float64Array {
  const n = seq.length;
  const out = new Float64Array(n);
  const half = Math.floor(Math.max(1, window) / 2);
  for (let i = 0; i < n; i++) {
    let gc = 0, k = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      const w = gcWeight(seq[j]);
      if (w != null) { gc += w; k++; }
    }
    out[i] = k ? gc / k : NaN;
  }
  return out;
}

/** NCBI genetic code tables (the four that cover most use). */
const CODONS = ("TTT TTC TTA TTG CTT CTC CTA CTG ATT ATC ATA ATG GTT GTC GTA GTG " +
  "TCT TCC TCA TCG CCT CCC CCA CCG ACT ACC ACA ACG GCT GCC GCA GCG " +
  "TAT TAC TAA TAG CAT CAC CAA CAG AAT AAC AAA AAG GAT GAC GAA GAG " +
  "TGT TGC TGA TGG CGT CGC CGA CGG AGT AGC AGA AGG GGT GGC GGA GGG").split(" ");
const CODE_STRINGS: Record<number, string> = {
  1: "FFLLLLLLIIIMVVVVSSSSPPPPTTTTAAAAYY**HHQQNNKKDDEECC*WRRRRSSRRGGGG",
  2: "FFLLLLLLIIMMVVVVSSSSPPPPTTTTAAAAYY**HHQQNNKKDDEECCWWRRRRSS**GGGG",
  4: "FFLLLLLLIIIMVVVVSSSSPPPPTTTTAAAAYY**HHQQNNKKDDEECCWWRRRRSSRRGGGG",
  11: "FFLLLLLLIIIMVVVVSSSSPPPPTTTTAAAAYY**HHQQNNKKDDEECC*WRRRRSSRRGGGG",
};
export const GENETIC_CODES: Record<number, string> = {
  1: "1 — Standard", 2: "2 — Vertebrate mitochondrial",
  4: "4 — Mold/protozoan mitochondrial", 11: "11 — Bacterial & plant plastid",
};
export function codonTable(id: number): Record<string, string> {
  const s = CODE_STRINGS[id] ?? CODE_STRINGS[1];
  const map: Record<string, string> = {};
  CODONS.forEach((c, i) => (map[c] = s[i]));
  return map;
}
/** Translate an ungapped nucleotide sequence in a reading frame. */
export function translate(seq: string, frame = 0, codeId = 1): string {
  const table = codonTable(codeId);
  const t = seq.toUpperCase().replace(/U/g, "T");
  const out: string[] = [];
  for (let i = frame; i + 3 <= t.length; i += 3) out.push(table[t.substr(i, 3)] ?? "X");
  return out.join("");
}
export function reverseComplement(seq: string): string {
  const m: Record<string, string> = {
    A: "T", T: "A", U: "A", G: "C", C: "G", N: "N", R: "Y", Y: "R",
    S: "S", W: "W", K: "M", M: "K", B: "V", V: "B", D: "H", H: "D",
  };
  return seq.toUpperCase().split("").reverse().map((c) => m[c] ?? "N").join("");
}
