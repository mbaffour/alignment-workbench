/**
 * Standalone SVG alignment figure (SOUL.md §5, §11, §13).
 *
 * SVG-first: the same markup is both what the user sees and what they download, so the
 * exported figure can never drift from the on-screen view. Colours are emitted as
 * literals (never CSS custom properties) so the file stands alone in Illustrator /
 * Inkscape, and residue letters stay as <text> so they remain editable.
 */

const GAP = new Set(["-", ".", "~", " "]);
const isGap = (c: string) => GAP.has(c);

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
export const SCHEME_LABELS: Record<string, string> = {
  clustal: "ClustalX", zappo: "Zappo", taylor: "Taylor", nucleotide: "Nucleotide",
  purine: "Purine / pyrimidine", identity: "Identity to consensus", conservation: "Conservation", none: "None",
};

/* ── colormaps ────────────────────────────────────────────────────────────── */
const VIRIDIS: [number, number, number][] = [
  [68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142],
  [31, 158, 137], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37],
];
export function viridis(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (VIRIDIS.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = VIRIDIS[i], b = VIRIDIS[Math.min(i + 1, VIRIDIS.length - 1)];
  const c = (k: number) => Math.round(a[k] + (b[k] - a[k]) * f);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}
/** Zero-anchored diverging blue→white→red for signed scales (charge, hydropathy). */
export function diverging(t: number): string {
  const u = Math.max(-1, Math.min(1, t));
  const lerp = (a: number, b: number, k: number) => Math.round(a + (b - a) * k);
  if (u < 0) { const k = -u; return `rgb(${lerp(247, 33, k)},${lerp(247, 102, k)},${lerp(247, 172, k)})`; }
  return `rgb(${lerp(247, 178, u)},${lerp(247, 24, u)},${lerp(247, 43, u)})`;
}

export type ColorMode = "scheme" | "conservation" | "none";

export interface Row { id: string; seq: string }

export interface Track {
  /** per-column values, already normalised to [0,1] for bar height */
  values: Float32Array | Float64Array;
  label: string;
  height?: number;
  /** "viridis" ramps by value; a hex string draws flat bars */
  color?: string;
}

export interface SvgOptions {
  isProtein: boolean;
  /** residue colour scheme id, or "conservation"/"identity"/"none" */
  scheme?: string;
  conservation: Float32Array;
  /** per-column consensus residue + its fraction, for the consensus row and identity colouring */
  consensus?: string[];
  consensusFraction?: Float32Array;
  /**
   * Per-row, per-COLUMN overlay values (already projected through the coordinate map;
   * null where the cell is a gap). When present these override the residue scheme.
   */
  overlay?: { values: (Float64Array | null)[]; signed: boolean; min: number; max: number; label: string } | null;
  cellW?: number;
  cellH?: number;
  wrap?: number;
  tracks?: Track[];
  showConsensus?: boolean;
  caption?: string;
  theme?: "light" | "dark";
}

export interface SvgResult { svg: string; width: number; height: number }

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function schemeColor(res: string, isProtein: boolean, scheme: string): string | null {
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

function cellColor(res: string, col: number, row: number, o: SvgOptions): string | null {
  if (isGap(res)) return null;

  // a property overlay takes precedence over the residue scheme
  if (o.overlay) {
    const vals = o.overlay.values[row];
    if (!vals) return null;
    const v = vals[col];
    if (v == null || Number.isNaN(v)) return null;
    if (o.overlay.signed) {
      const m = Math.max(Math.abs(o.overlay.min), Math.abs(o.overlay.max)) || 1;
      return diverging(v / m);
    }
    const span = (o.overlay.max - o.overlay.min) || 1;
    return viridis((v - o.overlay.min) / span);
  }

  const scheme = o.scheme ?? (o.isProtein ? "clustal" : "nucleotide");
  if (scheme === "none") return null;
  if (scheme === "conservation") return viridis(o.conservation[col] ?? 0);
  if (scheme === "identity") {
    const cons = o.consensus?.[col];
    if (!cons || res.toUpperCase() !== cons.toUpperCase()) return null;
    const f = o.consensusFraction?.[col] ?? 1;
    return `rgba(37,99,235,${(0.18 + 0.62 * f).toFixed(3)})`;
  }
  return schemeColor(res, o.isProtein, scheme);
}

/** Render an alignment to a standalone SVG string, wrapped into blocks. */
export function alignmentToSVG(rows: readonly Row[], opts: SvgOptions): SvgResult {
  const cw = opts.cellW ?? 14;
  const ch = opts.cellH ?? 16;
  const pad = 10;
  const L = rows.length ? rows[0].seq.length : 0;
  const n = rows.length;
  const dark = opts.theme === "dark";
  const fg = dark ? "#e6ebf1" : "#14181d";
  const muted = dark ? "#9aa7b4" : "#5b6672";
  const bg = dark ? "#0f1319" : "#ffffff";
  const line = dark ? "#252c36" : "#dfe4ea";

  const tracks = opts.tracks ?? [];
  const labelW = Math.min(230, Math.max(76, Math.max(0, ...rows.map((r) => r.id.length)) * 7 + 12));
  const perBlock = opts.wrap && opts.wrap > 0 ? opts.wrap : L;
  const blocks = Math.max(1, Math.ceil(L / perBlock));
  const rulerH = 14;
  const consH = opts.showConsensus && opts.consensus ? ch : 0;
  const trackH = tracks.reduce((s, t) => s + (t.height ?? 26), 0);
  const blockGap = 16;
  const blockH = rulerH + n * ch + consH + trackH + blockGap;
  const captionH = opts.caption ? 20 : 0;

  const gridX = pad + labelW;
  const columnsDrawn = Math.min(perBlock, L);
  const width = gridX + columnsDrawn * cw + pad;
  const height = pad + blocks * blockH + captionH;
  const fontPx = Math.min(ch - 3, cw * 1.25);
  const drawLetters = cw >= 6 && ch >= 8;

  const out: string[] = [];
  out.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${bg}"/>`);

  for (let b = 0; b < blocks; b++) {
    const c0 = b * perBlock;
    const c1 = Math.min(L, c0 + perBlock);
    const k = c1 - c0;
    const top = pad + b * blockH;
    const xs = Array.from({ length: k }, (_, i) => (gridX + i * cw + cw / 2).toFixed(1)).join(" ");

    // ruler
    out.push(`<g font-size="9" fill="${muted}" font-family="monospace">`);
    const step = cw >= 12 ? 10 : cw >= 8 ? 20 : 50;
    for (let c = c0; c < c1; c++) {
      const num = c + 1;
      if (num % step === 0 || c === c0) {
        const x = gridX + (c - c0) * cw + cw / 2;
        out.push(`<text x="${x.toFixed(1)}" y="${(top + rulerH - 4).toFixed(1)}" text-anchor="middle">${num}</text>`);
      }
    }
    out.push(`</g>`);

    // sequence rows
    const rowTop = top + rulerH;
    for (let r = 0; r < n; r++) {
      const y = rowTop + r * ch;
      out.push(
        `<text x="${(pad + labelW - 8).toFixed(1)}" y="${(y + ch * 0.74).toFixed(1)}" text-anchor="end" ` +
        `font-size="${Math.min(12, ch - 3)}" fill="${fg}" font-family="sans-serif">${escapeXml(rows[r].id.slice(0, 30))}</text>`
      );
      const seq = rows[r].seq;
      let runStart = -1;
      let runColor: string | null = null;
      for (let c = c0; c <= c1; c++) {
        const color = c < c1 ? cellColor(seq[c] ?? "-", c, r, opts) : null;
        if (color !== runColor) {
          if (runColor !== null && runStart >= 0) {
            const x = gridX + (runStart - c0) * cw;
            const w = (c - runStart) * cw;
            out.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${ch}" fill="${runColor}"/>`);
          }
          runColor = color;
          runStart = c;
        }
      }
      if (drawLetters) {
        const sub = escapeXml(seq.slice(c0, c1).toUpperCase().replace(/[.~ ]/g, "-"));
        out.push(
          `<text x="${xs}" y="${(y + ch * 0.74).toFixed(1)}" text-anchor="middle" font-size="${fontPx.toFixed(1)}" ` +
          `font-family="monospace" fill="${fg}" xml:space="preserve">${sub}</text>`
        );
      }
    }

    let cy = rowTop + n * ch;

    // consensus row
    if (consH && opts.consensus) {
      out.push(`<text x="${(pad + labelW - 8).toFixed(1)}" y="${(cy + ch * 0.74).toFixed(1)}" text-anchor="end" font-size="10" fill="${muted}">consensus</text>`);
      for (let c = c0; c < c1; c++) {
        const f = opts.consensusFraction?.[c] ?? 0;
        out.push(`<rect x="${(gridX + (c - c0) * cw).toFixed(1)}" y="${cy.toFixed(1)}" width="${cw}" height="${ch}" fill="rgba(37,99,235,${(0.10 + 0.55 * f).toFixed(3)})"/>`);
      }
      if (drawLetters) {
        const sub = escapeXml(opts.consensus.slice(c0, c1).join(""));
        out.push(`<text x="${xs}" y="${(cy + ch * 0.74).toFixed(1)}" text-anchor="middle" font-size="${fontPx.toFixed(1)}" font-family="monospace" fill="${fg}" xml:space="preserve">${sub}</text>`);
      }
      cy += consH;
    }

    // stacked tracks
    for (const t of tracks) {
      const th = t.height ?? 26;
      out.push(`<text x="${(pad + labelW - 8).toFixed(1)}" y="${(cy + 12).toFixed(1)}" text-anchor="end" font-size="9" fill="${muted}">${escapeXml(t.label)}</text>`);
      const h = th - 8;
      for (let c = c0; c < c1; c++) {
        const v = Math.max(0, Math.min(1, t.values[c] ?? 0));
        const bh = Math.max(0.6, v * h);
        const fill = !t.color || t.color === "viridis" ? viridis(v) : t.color;
        out.push(`<rect x="${(gridX + (c - c0) * cw + 0.5).toFixed(1)}" y="${(cy + 2 + h - bh).toFixed(1)}" width="${Math.max(0.6, cw - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="${fill}"/>`);
      }
      cy += th;
    }
  }

  if (opts.caption) {
    out.push(`<text x="${pad}" y="${(height - 6).toFixed(1)}" font-size="10" fill="${muted}" font-family="sans-serif">${escapeXml(opts.caption)}</text>`);
  }

  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/>${out.join("")}` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="${line}"/></svg>`;

  return { svg, width, height };
}

export interface PngResult {
  blob: Blob;
  /** The DPI actually rendered — lower than requested when the canvas cap bites. */
  dpi: number;
  capped: boolean;
}

/** The effective scale for a requested DPI, after the browser's canvas-size cap. */
export function effectivePngScale(width: number, height: number, dpi: number): { scale: number; capped: boolean } {
  const want = dpi / 96;
  const MAX = 16000; // browsers cap canvas dimensions around 16k–32k px
  if (width * want <= MAX && height * want <= MAX) return { scale: want, capped: false };
  return { scale: Math.min(MAX / width, MAX / height), capped: true };
}

/**
 * Rasterise an SVG string to a PNG Blob at the requested DPI (SOUL.md §13).
 *
 * Returns the DPI it actually produced. The cap used to be applied silently while the
 * caller went on to name the file and the status line after the *requested* DPI, so a
 * user who asked for 600 dpi got a file called `..._600dpi.png` that was not (AW-18).
 */
export async function svgToPngBlob(svg: string, width: number, height: number, dpi = 300): Promise<PngResult> {
  const { scale, capped } = effectivePngScale(width, height, dpi);

  try { await document.fonts.ready; } catch { /* fonts API unavailable */ }

  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not rasterise the figure."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))), "image/png")
    );
    return { blob, dpi: Math.round(scale * 96), capped };
  } finally {
    URL.revokeObjectURL(url);
  }
}
