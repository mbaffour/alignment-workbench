import { describe, expect, it } from "vitest";
import { alignmentToSVG, columnAt, setPngDpi, type SvgOptions } from "./svg";
import { figureKey, keyMarkup, keyToSVG, legendText, wrapText } from "./key";
import { colorName, viridis } from "./colors";
import { overlayFor } from "../properties/overlay";
import { CoordMap } from "../coords/coordmap";

const ROWS = [{ id: "s1", seq: "MKDEHX-W" }, { id: "s2", seq: "MKDEHXAW" }];
const jsd = Float32Array.from([0.9, 0.8, NaN, 0.5, 0.4, 0.3, 0.2, 0.1]);
const base: SvgOptions = { isProtein: true, scheme: "clustal", conservation: jsd };
const fills = (svg: string) => new Set([...svg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]));

describe("legend key (ALI-R1-07)", () => {
  it("lists exactly the residues in the alignment, in the colours the figure paints", () => {
    for (const scheme of ["clustal", "zappo", "taylor"]) {
      const key = figureKey(ROWS, { ...base, scheme });
      const listed = key[0].entries.flatMap((e) => (e.kind === "swatch" ? e.label.split(", ") : [])).sort();
      expect(listed).toEqual(["A", "D", "E", "H", "K", "M", "W"]);
      expect(key[0].note).toBe("Not coloured: X");
      const drawn = fills(alignmentToSVG(ROWS, { ...base, scheme }).svg);
      for (const e of key[0].entries) if (e.kind === "swatch") expect(drawn.has(e.color)).toBe(true);
    }
  });

  it("follows the overlay, its settings and its range", () => {
    const map = new CoordMap(ROWS.map((r) => r.seq));
    const v = { overlay: "charge", pH: 11.5, pkaSet: "EMBOSS", window: 9, gcWindow: 25 };
    const at = (o: object) => figureKey(ROWS, { ...base, overlay: overlayFor(map, { ...v, ...o }) })[0];
    expect(at({}).title).toBe("Side-chain charge at pH 11.5, EMBOSS pKa set");
    expect(at({ pH: 4, pkaSet: "Lehninger" }).title).toBe("Side-chain charge at pH 4.0, Lehninger pKa set");
    expect(at({ overlay: "kd" }).title).toMatch(/Kyte–Doolittle, mean over 9 residues/);
    const vol = at({ overlay: "volume", window: 1 });
    expect(vol.title).toBe("Residue volume, Å³");
    expect(vol.note).toBe("Not coloured, no value: X");
    expect(vol.entries[0].kind === "gradient" && vol.entries[0].ticks.map((t) => t.label)).toEqual(["60.1", "227.8"]);
  });

  it("covers the consensus row and every track, and only those shown", () => {
    const o: SvgOptions = {
      ...base, showConsensus: true, consensus: "MKDEHXAW".split(""),
      tracks: [{ values: jsd, label: "conservation" }, { values: jsd, label: "occupancy", color: "#8a94a0" }],
    };
    expect(figureKey(ROWS, o).map((s) => s.title.split(":")[0])).toEqual(
      ["Clustal residue colours (fixed)", "Consensus row", "Track", "Track"]);
    expect(figureKey(ROWS, base)).toHaveLength(1);
  });

  it("gives no colours when the figure has none to explain (ALI-V1-05)", () => {
    const blank = { ...base, conservation: new Float32Array(8).fill(NaN) }; // as for unaligned sequences
    for (const scheme of ["conservation", "identity"]) {
      const o = { ...blank, scheme }, paper = fills(alignmentToSVG([{ id: "", seq: "--" }], { ...o, scheme: "none" }).svg);
      expect([...fills(alignmentToSVG(ROWS, o).svg)].filter((c) => !paper.has(c))).toEqual([]); // no cell is painted
      expect(figureKey(ROWS, o)[0].entries).toEqual([]);
      expect(legendText(figureKey(ROWS, o))).toMatch(/^Residues not coloured: (no column has a conservation score|there is no consensus to compare them with)\.$/);
    }
    // One scored column is enough for the gradient.
    expect(figureKey(ROWS, { ...base, scheme: "conservation" })[0].entries).toHaveLength(1);
    expect(figureKey(ROWS, { ...base, scheme: "identity", consensus: "MKDEHXAW".split("") })[0].entries).toHaveLength(1);
  });

  it("is the same drawing alone and on the figure, and moves no column", () => {
    const { markup } = keyMarkup(figureKey(ROWS, base));
    const plain = alignmentToSVG(ROWS, base), keyed = alignmentToSVG(ROWS, { ...base, showKey: true, caption: "c" });
    expect(keyToSVG(figureKey(ROWS, base)).svg).toContain(markup);
    expect(keyed.svg).toContain(markup);
    expect(plain.svg).not.toContain("legend-key");
    expect(keyed.layout).toEqual(plain.layout);
    expect(keyed.height).toBeGreaterThan(plain.height);
  });

  it("writes the key as a sentence", () => {
    expect(legendText(figureKey(ROWS, { ...base, scheme: "zappo" }))).toBe(
      "Zappo: A, M (pink); D, E (red); H, K (blue); W (orange). Not coloured: X.");
  });

  it("names colours a reader would recognise", () => {
    const named: [string, string][] = [["#ff0000", "red"], ["#00ff00", "green"], ["#0000ff", "blue"], ["#ffff00", "yellow"],
      ["#ffffff", "white"], ["#000000", "black"], ["#8a94a0", "grey"], ["rgb(247,247,247)", "white"], ["#ffafaf", "pink"]];
    for (const [hex, name] of named) expect(colorName(hex)).toBe(name);
  });
});

describe("clicks map to the right column when the figure is wrapped (ALI-R1-03)", () => {
  const rows = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, seq: "M".repeat(163) }));
  const o: SvgOptions = { isProtein: true, conservation: new Float32Array(163), wrap: 80, showKey: true };

  it("inverts the drawn position of every column", () => {
    const { layout: l } = alignmentToSVG(rows, o);
    expect(l.blocks).toBe(3);
    for (let c = 0; c < 163; c++) {
      const x = l.gridX + ((c % 80) + 0.5) * l.cellW, y = l.gridY + Math.floor(c / 80) * l.blockH + 25;
      expect(columnAt(l, x, y)).toBe(c);
    }
  });

  it("agrees with the ruler numbers in the figure", () => {
    const { svg, layout } = alignmentToSVG(rows, o);
    const m = svg.match(/<text x="([\d.]+)" y="([\d.]+)" text-anchor="middle">100<\/text>/)!;
    expect(columnAt(layout, +m[1], +m[2] + 20)).toBe(99);
  });

  it("returns -1 off the grid: names, short last block, between blocks, below", () => {
    const { layout: l } = alignmentToSVG(rows, o);
    expect(columnAt(l, 5, l.gridY + 25)).toBe(-1);
    expect(columnAt(l, l.gridX + 10 * l.cellW, l.gridY + 2 * l.blockH + 25)).toBe(-1);
    expect(columnAt(l, l.gridX + 5, l.gridY + l.blockH - 2)).toBe(-1);
    expect(columnAt(l, l.gridX + 5, l.gridY + 3 * l.blockH + 5)).toBe(-1);
  });
});

describe("figure details (ALI-R1-09, ALI-R1-25)", () => {
  it("draws nothing for an unscored column, neither a zero bar nor a colour", () => {
    const bars = (values: Float32Array) =>
      (alignmentToSVG(ROWS, { ...base, scheme: "none", tracks: [{ values, label: "t" }] }).svg.match(/<rect/g) ?? []).length;
    expect(bars(new Float32Array(8)) - bars(jsd)).toBe(1);
    const one = alignmentToSVG([{ id: "a", seq: "M" }], { ...base, scheme: "conservation", conservation: Float32Array.from([NaN]) });
    expect(one.svg).not.toContain(viridis(0));
  });

  it("uses only colours SVG 1.1 has", () => {
    const o = { ...base, showConsensus: true, consensus: "MKDEHXAW".split(""), consensusFraction: new Float32Array(8).fill(1) };
    for (const theme of ["light", "dark"] as const)
      expect(alignmentToSVG(ROWS, { ...o, scheme: "identity", theme, showKey: true }).svg).not.toContain("rgba(");
  });

  it("puts dark letters on coloured cells in the dark theme, and changes nothing in the light one", () => {
    const { svg } = alignmentToSVG([{ id: "a", seq: "MKX-" }], { ...base, theme: "dark" });
    expect(svg).toMatch(/fill="#14181d" xml:space="preserve">MK {2}<\/text>/);
    expect(svg).toMatch(/fill="#e6ebf1" xml:space="preserve"> {2}X-<\/text>/);
    expect(alignmentToSVG([{ id: "a", seq: "MKX-" }], base).svg).toContain(">MKX-</text>");
  });

  it("wraps a caption that is wider than the figure", () => {
    const caption = "a long statement of method ".repeat(12).trim();
    const { svg, width } = alignmentToSVG(ROWS, { ...base, caption });
    const drawn = wrapText(caption, width - 20, 10);
    expect(drawn.length).toBeGreaterThan(3);
    for (const l of drawn) expect(svg).toContain(`>${l}</text>`);
  });

  it("records the resolution in the PNG", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...Array(17).fill(1), 9, 9]);
    const out = setPngDpi(png, 300), v = new DataView(out.buffer);
    expect(out.length).toBe(png.length + 21);
    expect(String.fromCharCode(...out.slice(37, 41))).toBe("pHYs");
    expect(v.getUint32(41)).toBe(11811); // 300 / 0.0254
    expect(out[49]).toBe(1);
    expect(v.getUint32(50)).toBe(0x78a53f76); // CRC-32 of that chunk, from Python's zlib
    expect(Array.from(out.slice(-2))).toEqual([9, 9]);
  });
});
