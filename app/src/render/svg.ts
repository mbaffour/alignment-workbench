/**
 * Standalone SVG alignment figure (SOUL.md §5, §11, §13).
 *
 * SVG-first: the screen and the download come from the same function, so they cannot drift
 * apart (a download is always drawn on the light theme). Colours are emitted as literals
 * (never CSS custom properties) so the file stands alone in Illustrator / Inkscape, and
 * residue letters stay as <text> so they remain editable.
 */
import {
  THEMES, consensusColor, identityColor, isGap, overlayColor, schemeColor, viridis,
} from "./colors";
import { escapeXml, figureKey, keyMarkup, wrapText } from "./key";

export { PROTEIN_SCHEMES, NUCLEOTIDE_SCHEMES, SCHEME_LABELS, viridis, diverging } from "./colors";

export interface Row { id: string; seq: string }

export interface Track {
  /** per-column values, already normalised to [0,1] for bar height; NaN draws nothing */
  values: Float32Array | Float64Array;
  label: string;
  height?: number;
  /** "viridis" ramps by value; a hex string draws flat bars */
  color?: string;
  /** what 0 and 1 stand for, e.g. ["0", "4.32 bits"]; shown in the key */
  range?: [string, string];
  /** a line for the key: how the track is defined */
  note?: string;
}

export interface SvgOptions {
  isProtein: boolean;
  /** residue colour scheme id, or "conservation"/"identity"/"none" */
  scheme?: string;
  conservation: Float32Array;
  /** per-column consensus residue + its fraction, for the consensus row and identity colouring */
  consensus?: string[];
  consensusFraction?: Float32Array;
  /** per-column share of ALL sequences with the consensus residue; shades the consensus row */
  consensusSupport?: Float32Array;
  /**
   * Per-row, per-COLUMN overlay values (already projected through the coordinate map;
   * null where the cell is a gap). When present these override the residue scheme.
   */
  overlay?: { values: (Float64Array | null)[]; signed: boolean; min: number; max: number; label: string; units?: string } | null;
  cellW?: number;
  cellH?: number;
  wrap?: number;
  tracks?: Track[];
  showConsensus?: boolean;
  caption?: string;
  /** draw the legend key under the alignment */
  showKey?: boolean;
  theme?: "light" | "dark";
  /**
   * Leave the sequence rows out of `svg` and return them as `rows`, to be drawn into the empty
   * `<g class="rows">` one at a time. For the screen only: a file must hold every row.
   */
  deferRows?: boolean;
}

/** The sequence rows of every block, in reading order. */
export interface DeferredRows {
  count: number;
  /** columns in a full row */
  columns: number;
  height: number;
  /** top of a row, in figure coordinates */
  y(index: number): number;
  draw(index: number): string;
}

/** Where the columns are: what a click on the figure has to be mapped back through. */
export interface FigureLayout {
  gridX: number;
  gridY: number;
  cellW: number;
  perBlock: number;
  blocks: number;
  blockH: number;
  blockGap: number;
  columns: number;
}

export interface SvgResult { svg: string; width: number; height: number; layout: FigureLayout; rows: DeferredRows }

/** The alignment column under a point in figure coordinates, or -1. Knows about wrapping. */
export function columnAt(l: FigureLayout, x: number, y: number): number {
  const block = Math.floor((y - l.gridY) / l.blockH);
  if (block < 0 || block >= l.blocks) return -1;
  if (y - l.gridY - block * l.blockH > l.blockH - l.blockGap) return -1; // between blocks
  const i = Math.floor((x - l.gridX) / l.cellW);
  if (i < 0 || i >= l.perBlock) return -1;
  const col = block * l.perBlock + i;
  return col < l.columns ? col : -1;
}

function cellColor(res: string, col: number, row: number, o: SvgOptions): string | null {
  if (isGap(res)) return null;

  // a property overlay takes precedence over the residue scheme
  if (o.overlay) {
    const v = o.overlay.values[row]?.[col];
    return v == null || Number.isNaN(v) ? null : overlayColor(v, o.overlay);
  }

  const scheme = o.scheme ?? (o.isProtein ? "clustal" : "nucleotide");
  if (scheme === "none") return null;
  if (scheme === "conservation") {
    const v = o.conservation[col];
    return v == null || Number.isNaN(v) ? null : viridis(v);
  }
  if (scheme === "identity") {
    const cons = o.consensus?.[col];
    if (!cons || res.toUpperCase() !== cons.toUpperCase()) return null;
    return identityColor(o.consensusFraction?.[col] ?? 1, THEMES[o.theme ?? "light"].bg);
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
  const { fg, muted, bg, line } = THEMES[opts.theme ?? "light"];

  const tracks = opts.tracks ?? [];
  const labelW = Math.min(230, Math.max(76, Math.max(0, ...rows.map((r) => r.id.length)) * 7 + 12,
    ...tracks.map((t) => t.label.length * 5.2 + 12)));
  const perBlock = opts.wrap && opts.wrap > 0 ? opts.wrap : L;
  const blocks = Math.max(1, Math.ceil(L / perBlock));
  const rulerH = 14;
  const consH = opts.showConsensus && opts.consensus ? ch : 0;
  const trackH = tracks.reduce((s, t) => s + (t.height ?? 26), 0);
  const blockGap = 16;
  const blockH = rulerH + n * ch + consH + trackH + blockGap;
  const key = opts.showKey ? keyMarkup(figureKey(rows, opts), opts.theme) : null;

  const gridX = pad + labelW;
  const columnsDrawn = Math.min(perBlock, L);
  const width = Math.max(gridX + columnsDrawn * cw + pad, key ? key.width + 2 * pad : 0);
  const caption = opts.caption ? wrapText(opts.caption, width - 2 * pad, 10) : [];
  const keyTop = pad + blocks * blockH;
  const captionTop = keyTop + (key ? key.height + 8 : 0);
  const height = captionTop + (caption.length ? caption.length * 13 + 7 : 0);
  const fontPx = Math.min(ch - 3, cw * 1.25);
  const drawLetters = cw >= 6 && ch >= 8;

  /** identity shading is mixed with the background, so on the dark theme it is dark too */
  const tinted = opts.scheme === "identity" && !opts.overlay;

  const letterXs = Array.from({ length: columnsDrawn }, (_, i) => (gridX + i * cw + cw / 2).toFixed(1));
  const fullXs = letterXs.join(" "), lastXs = letterXs.slice(0, L - (blocks - 1) * perBlock).join(" ");
  const xsOf = (b: number) => (b < blocks - 1 ? fullXs : lastXs);
  const rowY = (b: number, r: number) => pad + b * blockH + rulerH + r * ch;

  const drawRow = (b: number, r: number): string => {
    const c0 = b * perBlock, c1 = Math.min(L, c0 + perBlock), xs = xsOf(b), y = rowY(b, r);
    const out: string[] = [];
    out.push(
      `<text x="${(pad + labelW - 8).toFixed(1)}" y="${(y + ch * 0.74).toFixed(1)}" text-anchor="end" ` +
      `font-size="${Math.min(12, ch - 3)}" fill="${fg}" font-family="sans-serif">${escapeXml(rows[r].id.slice(0, 30))}</text>`
    );
    const seq = rows[r].seq;
    let runStart = -1;
    let runColor: string | null = null;
    let onColor = "", onBackground = ""; // the dark theme's letters, split by what is behind them
    for (let c = c0; c <= c1; c++) {
      const color = c < c1 ? cellColor(seq[c] ?? "-", c, r, opts) : null;
      if (opts.theme === "dark" && c < c1) {
        const letter = isGap(seq[c]) ? "-" : seq[c].toUpperCase();
        const pale = color !== null && !tinted;
        onColor += pale ? letter : " ";
        onBackground += pale ? " " : letter;
      }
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
      const letters = (s: string, fill: string) => out.push(
        `<text x="${xs}" y="${(y + ch * 0.74).toFixed(1)}" text-anchor="middle" font-size="${fontPx.toFixed(1)}" ` +
        `font-family="monospace" fill="${fill}" xml:space="preserve">${escapeXml(s)}</text>`
      );
      if (opts.theme === "dark") {
        // The cell colours are the same in both themes and mostly pale: light letters vanish on them.
        if (onColor.trim()) letters(onColor, THEMES.light.fg);
        if (onBackground.trim()) letters(onBackground, fg);
      } else letters(seq.slice(c0, c1).toUpperCase().replace(/[.~ ]/g, "-"), fg);
    }
    return out.join("");
  };

  const out: string[] = [];
  out.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${bg}"/>`);

  for (let b = 0; b < blocks; b++) {
    const c0 = b * perBlock;
    const c1 = Math.min(L, c0 + perBlock);
    const top = pad + b * blockH;
    const xs = xsOf(b);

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
    if (!opts.deferRows) for (let r = 0; r < n; r++) out.push(drawRow(b, r));

    let cy = rowTop + n * ch;

    // consensus row
    if (consH && opts.consensus) {
      out.push(`<text x="${(pad + labelW - 8).toFixed(1)}" y="${(cy + ch * 0.74).toFixed(1)}" text-anchor="end" font-size="10" fill="${muted}">consensus</text>`);
      const share = opts.consensusSupport ?? opts.consensusFraction;
      for (let c = c0, from = c0; c < c1; c++) {
        const fill = consensusColor(share?.[c] ?? 0, bg);
        if (c + 1 < c1 && consensusColor(share?.[c + 1] ?? 0, bg) === fill) continue; // extend the run
        out.push(`<rect x="${(gridX + (from - c0) * cw).toFixed(1)}" y="${cy.toFixed(1)}" width="${(c + 1 - from) * cw}" height="${ch}" fill="${fill}"/>`);
        from = c + 1;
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
        if (Number.isNaN(t.values[c])) continue; // not scored: blank, not a zero bar
        const v = Math.max(0, Math.min(1, t.values[c] ?? 0));
        const bh = Math.max(0.6, v * h);
        const fill = !t.color || t.color === "viridis" ? viridis(v) : t.color;
        out.push(`<rect x="${(gridX + (c - c0) * cw + 0.5).toFixed(1)}" y="${(cy + 2 + h - bh).toFixed(1)}" width="${Math.max(0.6, cw - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="${fill}"/>`);
      }
      cy += th;
    }
  }

  if (opts.deferRows) out.push(`<g class="rows"></g>`);
  if (key) out.push(`<g transform="translate(${pad},${keyTop})">${key.markup}</g>`);
  caption.forEach((l, i) =>
    out.push(`<text x="${pad}" y="${captionTop + 10 + i * 13}" font-size="10" fill="${muted}">${escapeXml(l)}</text>`));

  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" font-family="sans-serif" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/>${out.join("")}` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="${line}"/></svg>`;

  return {
    svg, width, height,
    layout: { gridX, gridY: pad, cellW: cw, perBlock, blocks, blockH, blockGap, columns: L },
    rows: {
      count: blocks * n, columns: perBlock, height: ch,
      y: (i) => rowY(Math.floor(i / n), i % n),
      draw: (i) => drawRow(Math.floor(i / n), i % n),
    },
  };
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/**
 * Record the resolution in a PNG. Canvas leaves the pHYs chunk out, so a "300 dpi" file
 * opened at the viewer's default density, about four times too large.
 */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const at = 8 + 25; // after the signature and IHDR, which is always first and 25 bytes long
  const chunk = new Uint8Array(21), view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1; // unit: metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, at));
  out.set(chunk, at);
  out.set(png.subarray(at), at + chunk.length);
  return out;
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
    const plain = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))), "image/png")
    );
    const effective = Math.round(scale * 96);
    const bytes = setPngDpi(new Uint8Array(await plain.arrayBuffer()), effective);
    return { blob: new Blob([bytes as BlobPart], { type: "image/png" }), dpi: effective, capped };
  } finally {
    URL.revokeObjectURL(url);
  }
}
