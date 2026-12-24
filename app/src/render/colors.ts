/**
 * Every colour a figure can contain, in one place.
 *
 * The figure and its legend key both resolve colours through the functions here, so a key
 * cannot describe a colour the figure does not use.
 */

const GAP = new Set(["-", ".", "~", " "]);
export const isGap = (c: string) => GAP.has(c);

/* ── residue colour schemes (SOUL.md §11) ─────────────────────────────────── */
const CLUSTAL: Record<string, string> = {
  A: "#80a0f0", I: "#80a0f0", L: "#80a0f0", M: "#80a0f0", F: "#80a0f0", W: "#80a0f0", V: "#80a0f0",
  C: "#f08080", K: "#f01505", R: "#f01505", D: "#c048c0", E: "#c048c0",
  N: "#15c015", Q: "#15c015", S: "#15c015", T: "#15c015",
  G: "#f09048", P: "#c0c000", H: "#15a4a4", Y: "#15a4a4",
};
/**
 * Zappo. The positive group is K, R **and H** (blue); the negative group is D and E
 * (red). His used to be given the negative colour here and in msa-lite.html (AW-3),
 * which shipped into exported figures.
 */
const ZAPPO: Record<string, string> = {
  A: "#ffafaf", I: "#ffafaf", L: "#ffafaf", M: "#ffafaf", V: "#ffafaf",
  F: "#ffc800", W: "#ffc800", Y: "#ffc800", H: "#6464ff", K: "#6464ff", R: "#6464ff",
  D: "#ff0000", E: "#ff0000", S: "#00ff00", T: "#00ff00", N: "#00ff00", Q: "#00ff00",
  G: "#ff00ff", P: "#ff00ff", C: "#ffff00",
};
const TAYLOR: Record<string, string> = {
  A: "#ccff00", V: "#99ff00", L: "#33ff00", I: "#66ff00", P: "#ffcc00", F: "#00ff66",
  M: "#00ff00", W: "#00ccff", G: "#ff9900", S: "#ff3300", T: "#ff6600", C: "#ffff00",
  Y: "#00ffcc", N: "#cc00ff", Q: "#ff00cc", D: "#ff0000", E: "#ff0066", K: "#6600ff",
  R: "#0000ff", H: "#0066ff",
};
/**
 * Jalview's nucleotide palette, verified against jalview.org/help/html/colourSchemes/
 * nucleotide.html: A #64F73F, C #FFB340, G #EB413C, T/U #3C88EE. C and T used to be
 * transposed (AW-4), so a DNA figure from this tool read C and T backwards against every
 * other viewer.
 */
const NUC: Record<string, string> = { A: "#64f73f", C: "#ffb340", G: "#eb413c", T: "#3c88ee", U: "#3c88ee" };
const PURINE = (r: string) => ("AG".includes(r) ? "#ff83fa" : "CTU".includes(r) ? "#40e0d0" : null);

export const PROTEIN_SCHEMES = ["clustal", "zappo", "taylor", "identity", "conservation", "none"] as const;
export const NUCLEOTIDE_SCHEMES = ["nucleotide", "purine", "identity", "conservation", "none"] as const;
/**
 * "clustal" paints each residue one fixed colour. ClustalX itself colours a residue only
 * where the composition of its column supports it, so the scheme is not called ClustalX.
 */
export const SCHEME_LABELS: Record<string, string> = {
  clustal: "Clustal residue colours (fixed)", zappo: "Zappo", taylor: "Taylor", nucleotide: "Nucleotide",
  purine: "Purine / pyrimidine", identity: "Identity to consensus", conservation: "Conservation", none: "None",
};

/* ── colormaps ────────────────────────────────────────────────────────────── */
/** Neutral grey for "no value", so a missing score is never read as a low one. */
export const NO_VALUE = "#cccccc";

const VIRIDIS: [number, number, number][] = [
  [68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142],
  [31, 158, 137], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37],
];
export function viridis(t: number): string {
  if (Number.isNaN(t)) return NO_VALUE;
  const x = Math.max(0, Math.min(1, t)) * (VIRIDIS.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = VIRIDIS[i], b = VIRIDIS[Math.min(i + 1, VIRIDIS.length - 1)];
  const c = (k: number) => Math.round(a[k] + (b[k] - a[k]) * f);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}
/** Zero-anchored diverging blue→white→red for signed scales (charge, hydropathy). */
export function diverging(t: number): string {
  if (Number.isNaN(t)) return NO_VALUE;
  const u = Math.max(-1, Math.min(1, t));
  const lerp = (a: number, b: number, k: number) => Math.round(a + (b - a) * k);
  if (u < 0) { const k = -u; return `rgb(${lerp(247, 33, k)},${lerp(247, 102, k)},${lerp(247, 172, k)})`; }
  return `rgb(${lerp(247, 178, u)},${lerp(247, 24, u)},${lerp(247, 43, u)})`;
}

export interface OverlayScale {
  signed: boolean;
  min: number;
  max: number;
}
/** Colour of one overlay value: diverging about zero for signed scales, viridis otherwise. */
export function overlayColor(v: number, o: OverlayScale): string {
  if (o.signed) return diverging(v / (Math.max(Math.abs(o.min), Math.abs(o.max)) || 1));
  return viridis((v - o.min) / (o.max - o.min || 1));
}

export interface Theme { fg: string; muted: string; bg: string; line: string }
export const THEMES: Record<"light" | "dark", Theme> = {
  light: { fg: "#14181d", muted: "#5b6672", bg: "#ffffff", line: "#dfe4ea" },
  dark: { fg: "#e6ebf1", muted: "#9aa7b4", bg: "#0f1319", line: "#252c36" },
};

/** The accent blue at an opacity, flattened onto the background: rgba() is not SVG 1.1. */
function tint(alpha: number, bg: string): string {
  const under = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  const c = [37, 99, 235].map((v, i) => Math.round(under[i] + (v - under[i]) * alpha));
  return `rgb(${c.join(",")})`;
}
/** Residue matching the consensus, by the fraction of residues that agree. */
export const identityColor = (fraction: number, bg = "#ffffff") => tint(0.18 + 0.62 * fraction, bg);
/** Consensus row cell, by the share of all sequences carrying the consensus residue. */
export const consensusColor = (support: number, bg = "#ffffff") => tint(0.1 + 0.55 * support, bg);

export function schemeColor(res: string, isProtein: boolean, scheme: string): string | null {
  const R = res.toUpperCase();
  switch (scheme) {
    case "clustal": return CLUSTAL[R] ?? null;
    case "zappo": return ZAPPO[R] ?? null;
    case "taylor": return TAYLOR[R] ?? null;
    case "nucleotide": return NUC[R] ?? null;
    case "purine": return PURINE(R);
    default: return (isProtein ? CLUSTAL : NUC)[R] ?? null;
  }
}

/** A colour in words, for a figure legend. */
export function colorName(color: string): string {
  const m = color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  const [r, g, b] = m
    ? m.slice(1).map((h) => parseInt(h, 16) / 255)
    : (color.match(/\d+/g) ?? ["0", "0", "0"]).slice(0, 3).map((n) => +n / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (d < (l > 0.85 ? 0.04 : 0.1)) return l > 0.93 ? "white" : l > 0.7 ? "light grey" : l > 0.3 ? "grey" : "black";
  const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  const names: [number, string][] = [
    [12, "red"], [50, "orange"], [68, "yellow"], [90, "yellow-green"], [155, "green"], [185, "turquoise"],
    [205, "sky blue"], [255, "blue"], [290, "purple"], [330, "magenta"], [350, "crimson"], [361, "red"],
  ];
  const name = names.find(([to]) => h < to)![1];
  if (name === "red" && l > 0.65) return "pink";
  return l > 0.72 ? `light ${name}` : l < 0.28 ? `dark ${name}` : name;
}
