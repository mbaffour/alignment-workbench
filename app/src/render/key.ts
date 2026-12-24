/**
 * The legend key: what every colour in an alignment figure means.
 *
 * `figureKey` reads the same options the figure is drawn from and resolves colours through
 * the same functions, so the key follows the scheme, overlay, pH, window and tracks without
 * a second table to keep in step. `keyMarkup` draws it; the standalone file and the key
 * placed on the figure are that same markup, so they cannot differ.
 */
import {
  SCHEME_LABELS, THEMES, colorName, consensusColor, identityColor, isGap, overlayColor, schemeColor, viridis,
} from "./colors";
import type { Row, SvgOptions } from "./svg";

export type KeyEntry =
  | { kind: "swatch"; color: string; label: string }
  | { kind: "gradient"; stops: string[]; ticks: { at: number; label: string }[] };
export interface KeySection { title: string; entries: KeyEntry[]; note?: string }

export const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** Approximate width of sans-serif text; deliberately generous, since fonts differ by machine. */
export const textWidth = (s: string, px: number) => s.length * px * 0.58;
export function wrapText(text: string, maxWidth: number, px: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? line + " " + word : word;
    if (line && textWidth(next, px) > maxWidth) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

const num = (v: number) => String(+v.toFixed(2)).replace("-", "\u2212");
const STEPS = 24;
function gradient(min: number, max: number, color: (v: number) => string, ticks: { v: number; label: string }[]): KeyEntry {
  return {
    kind: "gradient",
    stops: Array.from({ length: STEPS }, (_, i) => color(min + ((max - min) * i) / (STEPS - 1))),
    ticks: ticks.map((t) => ({ at: (t.v - min) / (max - min || 1), label: t.label })),
  };
}
const unit = (color: (v: number) => string, lo = "0", hi = "1") =>
  gradient(0, 1, color, [{ v: 0, label: lo }, { v: 1, label: hi }]);

/** What each colour in this figure means. Lists only residues that are in the alignment. */
export function figureKey(rows: readonly Row[], o: SvgOptions): KeySection[] {
  const out: KeySection[] = [];
  const bg = THEMES[o.theme ?? "light"].bg;
  const scheme = o.scheme ?? (o.isProtein ? "clustal" : "nucleotide");

  const present = new Set<string>();
  for (const r of rows) for (const c of r.seq) if (!isGap(c)) present.add(c.toUpperCase());

  if (o.overlay) {
    const ov = o.overlay;
    const ticks = [{ v: ov.min, label: num(ov.min) }, { v: ov.max, label: num(ov.max) }];
    if (ov.signed && ov.min < 0 && ov.max > 0) ticks.splice(1, 0, { v: 0, label: "0" });
    const blank = new Set<string>();
    rows.forEach((r, i) => {
      for (let c = 0; c < r.seq.length; c++)
        if (!isGap(r.seq[c]) && Number.isNaN(ov.values[i]?.[c] ?? NaN)) blank.add(r.seq[c].toUpperCase());
    });
    out.push({
      title: ov.label + (ov.units ? `, ${ov.units}` : ""),
      entries: [gradient(ov.min, ov.max, (v) => overlayColor(v, ov), ticks)],
      note: blank.size ? `Not coloured, no value: ${[...blank].sort().join(", ")}` : undefined,
    });
  } else if (scheme === "conservation" && !o.conservation.some((v) => !Number.isNaN(v))) {
    out.push({ title: "Residues not coloured: no column has a conservation score", entries: [] });
  } else if (scheme === "identity" && !o.consensus) {
    out.push({ title: "Residues not coloured: there is no consensus to compare them with", entries: [] });
  } else if (scheme === "conservation") {
    out.push({
      title: "Residues coloured by column conservation", entries: [unit(viridis)],
      note: "Not coloured: columns without a conservation score",
    });
  } else if (scheme === "identity") {
    out.push({
      title: "Residues identical to the consensus, by share of residues that agree",
      entries: [gradient(0.5, 1, (v) => identityColor(v, bg), [{ v: 0.5, label: "50%" }, { v: 1, label: "100%" }])],
      note: "Not coloured: residues that differ from the consensus",
    });
  } else if (scheme !== "none") {
    const byColor = new Map<string, string[]>(), none: string[] = [];
    for (const r of [...present].sort()) {
      const c = schemeColor(r, o.isProtein, scheme);
      if (!c) none.push(r);
      else byColor.set(c, [...(byColor.get(c) ?? []), r]);
    }
    out.push({
      title: SCHEME_LABELS[scheme] ?? scheme,
      entries: [...byColor].map(([color, rs]) => ({ kind: "swatch" as const, color, label: rs.join(", ") })),
      note: none.length ? `Not coloured: ${none.join(", ")}` : undefined,
    });
  }

  if (o.showConsensus && o.consensus) {
    out.push({
      title: "Consensus row: share of all sequences with the consensus residue",
      entries: [unit((v) => consensusColor(v, bg), "0%", "100%")],
      note: `Letter shown where at least half the residues agree (otherwise ${o.isProtein ? "x" : "n"}); ` +
        `- where fewer than half the sequences have a residue`,
    });
  }
  for (const t of o.tracks ?? []) {
    out.push({
      title: `Track: ${t.label}`,
      entries: [!t.color || t.color === "viridis"
        ? unit(viridis, ...(t.range ?? ["0", "1"]))
        : { kind: "swatch", color: t.color, label: `bar height ${(t.range ?? ["0", "1"]).join(" to ")}` }],
      note: t.note,
    });
  }
  return out;
}

export const KEY_WIDTH = 380;
const PX = 10, LINE = 13;

/** Draw the key at 0,0. Used unchanged for the standalone file and on the figure. */
export function keyMarkup(key: readonly KeySection[], theme: "light" | "dark" = "light"): { markup: string; width: number; height: number } {
  const { fg, muted, line } = THEMES[theme];
  const out: string[] = [];
  let y = 0;
  const text = (s: string, x: number, at: number, fill: string, extra = "") =>
    out.push(`<text x="${x.toFixed(1)}" y="${at.toFixed(1)}" font-size="${PX}" fill="${fill}"${extra}>${escapeXml(s)}</text>`);

  for (const s of key) {
    for (const l of wrapText(s.title, KEY_WIDTH, PX)) { y += LINE; text(l, 0, y - 3, fg, ` font-weight="bold"`); }
    let x = 0;
    y += 3;
    for (const e of s.entries) {
      if (e.kind === "gradient") {
        const w = 200 / e.stops.length;
        e.stops.forEach((c, i) =>
          out.push(`<rect x="${(i * w).toFixed(2)}" y="${y}" width="${(w + (i < e.stops.length - 1 ? 0.3 : 0)).toFixed(2)}" height="10" fill="${c}"/>`));
        out.push(`<rect x="0" y="${y}" width="200" height="10" fill="none" stroke="${line}"/>`);
        y += 10 + LINE;
        for (const t of e.ticks)
          text(t.label, t.at * 200, y - 3, muted, ` text-anchor="${t.at <= 0 ? "start" : t.at >= 1 ? "end" : "middle"}"`);
      } else {
        const w = 17 + textWidth(e.label, PX) + 12;
        if (x && x + w > KEY_WIDTH) { x = 0; y += 16; }
        out.push(`<rect x="${x.toFixed(1)}" y="${y}" width="12" height="12" fill="${e.color}" stroke="${line}"/>`);
        text(e.label, x + 17, y + 10, fg);
        x += w;
      }
    }
    if (x) y += 16;
    if (s.note) for (const l of wrapText(s.note, KEY_WIDTH, PX)) { y += LINE; text(l, 0, y - 3, muted); }
    y += 6;
  }
  return { markup: `<g class="legend-key" font-family="sans-serif">${out.join("")}</g>`, width: KEY_WIDTH, height: Math.ceil(y) };
}

/** The key as a file of its own. */
export function keyToSVG(key: readonly KeySection[], theme: "light" | "dark" = "light"): { svg: string; width: number; height: number } {
  const k = keyMarkup(key, theme), pad = 10;
  const width = k.width + 2 * pad, height = k.height + 2 * pad;
  return {
    width, height,
    svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
      `viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${THEMES[theme].bg}"/>` +
      `<g transform="translate(${pad},${pad})">${k.markup}</g></svg>`,
  };
}

/** The same key as a sentence, to paste into a figure legend and edit. */
export function legendText(key: readonly KeySection[]): string {
  return key.map((s) => {
    const names = s.entries.map((e) => (e.kind === "swatch" ? colorName(e.color) : ""));
    const body = s.entries.map((e, i) => {
      if (e.kind === "swatch") {
        const shared = names.filter((n) => n === names[i]).length > 1;
        return `${e.label} (${names[i]}${shared ? ` ${e.color}` : ""})`;
      }
      const at = (t: { at: number }) => colorName(e.stops[Math.round(t.at * (e.stops.length - 1))]);
      return e.ticks.map((t) => `${t.label} (${at(t)})`).join(" to ");
    });
    return `${s.title}${body.length ? ": " + body.join("; ") : ""}.${s.note ? ` ${s.note}.` : ""}`;
  }).join(" ");
}
