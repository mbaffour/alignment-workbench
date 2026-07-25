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

/* ClustalX residue colouring (protein). */
const CLUSTAL: Record<string, string> = {
  A: "#80a0f0", I: "#80a0f0", L: "#80a0f0", M: "#80a0f0", F: "#80a0f0", W: "#80a0f0", V: "#80a0f0",
  C: "#f08080", K: "#f01505", R: "#f01505", D: "#c048c0", E: "#c048c0",
  N: "#15c015", Q: "#15c015", S: "#15c015", T: "#15c015",
  G: "#f09048", P: "#c0c000", H: "#15a4a4", Y: "#15a4a4",
};
/* Standard nucleotide colouring. */
const NUC: Record<string, string> = { A: "#64f73f", C: "#3c88ee", G: "#eb413c", T: "#ffb340", U: "#ffb340" };

/* Viridis stops for the conservation gradient (magnitude scale → sequential). */
const VIRIDIS: [number, number, number][] = [
  [68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142],
  [31, 158, 137], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37],
];
function viridis(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (VIRIDIS.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = VIRIDIS[i], b = VIRIDIS[Math.min(i + 1, VIRIDIS.length - 1)];
  const c = (k: number) => Math.round(a[k] + (b[k] - a[k]) * f);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}

export type ColorMode = "scheme" | "conservation" | "none";

export interface Row {
  id: string;
  seq: string;
}

export interface SvgOptions {
  isProtein: boolean;
  colorMode: ColorMode;
  /** per-column conservation in [0,1], required for colorMode "conservation" and the track */
  conservation: Float32Array;
  cellW?: number;
  cellH?: number;
  /** wrap to this many columns per block; 0 = no wrap */
  wrap?: number;
  showTrack?: boolean;
  /** a one-line provenance/caption stamped under the figure */
  caption?: string;
  /** light background for a portable figure; dark is for on-screen only */
  theme?: "light" | "dark";
}

export interface SvgResult {
  svg: string;
  width: number;
  height: number;
}

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function residueColor(res: string, col: number, opts: SvgOptions): string | null {
  const R = res.toUpperCase();
  if (isGap(R)) return null;
  if (opts.colorMode === "none") return null;
  if (opts.colorMode === "conservation") return viridis(opts.conservation[col] ?? 0);
  return (opts.isProtein ? CLUSTAL : NUC)[R] ?? null;
}

/**
 * Render an alignment to a standalone SVG string, wrapped in blocks.
 * Letters are one <text> per row-block with an exact per-glyph x list.
 */
export function alignmentToSVG(rows: readonly Row[], opts: SvgOptions): SvgResult {
  const cw = opts.cellW ?? 14;
  const ch = opts.cellH ?? 16;
  const pad = 10;
  const L = rows.length ? rows[0].seq.length : 0;
  const n = rows.length;
  const fg = opts.theme === "dark" ? "#e6ebf1" : "#14181d";
  const muted = opts.theme === "dark" ? "#9aa7b4" : "#5b6672";
  const bg = opts.theme === "dark" ? "#0f1319" : "#ffffff";
  const line = opts.theme === "dark" ? "#252c36" : "#dfe4ea";

  const labelW = Math.min(230, Math.max(70, Math.max(0, ...rows.map((r) => r.id.length)) * 7 + 12));
  const perBlock = opts.wrap && opts.wrap > 0 ? opts.wrap : L;
  const blocks = Math.max(1, Math.ceil(L / perBlock));
  const rulerH = 14;
  const trackH = opts.showTrack ? 26 : 0;
  const blockGap = 16;
  const blockH = rulerH + n * ch + trackH + blockGap;
  const captionH = opts.caption ? 20 : 0;

  const gridX = pad + labelW;
  // width follows the widest block actually drawn, never the nominal wrap width — otherwise a
  // 35-column alignment wrapped at 80 would carry 45 empty columns of whitespace.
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

    // ruler ticks every 10 columns
    out.push(`<g font-size="9" fill="${muted}" font-family="monospace">`);
    for (let c = c0; c < c1; c++) {
      const num = c + 1;
      if (num % 10 === 0 || c === c0) {
        const x = gridX + (c - c0) * cw + cw / 2;
        out.push(`<text x="${x.toFixed(1)}" y="${(top + rulerH - 4).toFixed(1)}" text-anchor="middle">${num}</text>`);
      }
    }
    out.push(`</g>`);

    const rowTop = top + rulerH;
    for (let r = 0; r < n; r++) {
      const y = rowTop + r * ch;
      out.push(
        `<text x="${(pad + labelW - 8).toFixed(1)}" y="${(y + ch * 0.74).toFixed(1)}" text-anchor="end" font-size="${Math.min(12, ch - 3)}" fill="${fg}" font-family="sans-serif">${escapeXml(rows[r].id.slice(0, 30))}</text>`
      );
      // run-merge same-colour background cells
      const seq = rows[r].seq;
      let runStart = -1;
      let runColor: string | null = null;
      for (let c = c0; c <= c1; c++) {
        const color = c < c1 ? residueColor(seq[c] ?? "-", c, opts) : null;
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
          `<text x="${xs}" y="${(y + ch * 0.74).toFixed(1)}" text-anchor="middle" font-size="${fontPx.toFixed(1)}" font-family="monospace" fill="${fg}" xml:space="preserve">${sub}</text>`
        );
      }
    }

    if (opts.showTrack) {
      const cy = rowTop + n * ch;
      out.push(`<text x="${(pad + labelW - 8).toFixed(1)}" y="${(cy + 12).toFixed(1)}" text-anchor="end" font-size="9" fill="${muted}">conservation</text>`);
      const h = trackH - 8;
      for (let c = c0; c < c1; c++) {
        const t = opts.conservation[c] ?? 0;
        const bh = Math.max(0.6, t * h);
        out.push(
          `<rect x="${(gridX + (c - c0) * cw + 0.5).toFixed(1)}" y="${(cy + 2 + h - bh).toFixed(1)}" width="${(cw - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="${viridis(t)}"/>`
        );
      }
    }
  }

  if (opts.caption) {
    out.push(
      `<text x="${pad}" y="${(height - 6).toFixed(1)}" font-size="10" fill="${muted}" font-family="sans-serif">${escapeXml(opts.caption)}</text>`
    );
  }

  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/>${out.join("")}` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="${line}"/></svg>`;

  return { svg, width, height };
}

/** Rasterise an SVG string to a PNG Blob at the requested DPI (SOUL.md §13). */
export async function svgToPngBlob(svg: string, width: number, height: number, dpi = 300): Promise<Blob> {
  let scale = dpi / 96;
  const MAX = 16000; // browsers cap canvas dimensions around 16k–32k px
  if (width * scale > MAX || height * scale > MAX) scale = Math.min(MAX / width, MAX / height);

  try {
    await document.fonts.ready;
  } catch {
    /* fonts API unavailable — proceed */
  }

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
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))), "image/png")
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
