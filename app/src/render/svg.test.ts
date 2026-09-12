import { describe, it, expect } from "vitest";
import { alignmentToSVG, effectivePngScale } from "./svg";

const ROWS = [
  { id: "seq1", seq: "MVLSPAD-KTN" },
  { id: "seq2", seq: "MVLSAAD-KTN" },
  { id: "seq3", seq: "MG-SDGEWQLV" },
];
const CONS = Float32Array.from([1, 1, 0.5, 0.9, 0.4, 0.7, 1, 0, 0.8, 0.9, 0.6]);
const base = { isProtein: true, scheme: "clustal", conservation: CONS };

describe("alignmentToSVG", () => {
  it("produces a standalone, well-formed SVG", () => {
    const { svg, width, height } = alignmentToSVG(ROWS, base);
    expect(svg.startsWith("<?xml")).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
  });

  it("emits literal colours, never CSS custom properties (so the file stands alone)", () => {
    const { svg } = alignmentToSVG(ROWS, base);
    expect(svg).not.toContain("var(--");
    expect(svg).toMatch(/fill="#[0-9a-f]{6}"/i);
  });

  it("keeps residues as editable <text>, not outlined paths", () => {
    const { svg } = alignmentToSVG(ROWS, base);
    expect(svg).toContain("<text");
    expect(svg).not.toContain("<path"); // letters must never be converted to vector outlines
    expect(svg).toContain("MVLSPAD");
  });

  it("colours protein residues with the ClustalX scheme", () => {
    const { svg } = alignmentToSVG(ROWS, base);
    expect(svg).toContain("#80a0f0"); // hydrophobic residues are blue in ClustalX
  });

  it("colours nucleotides with the Jalview nucleotide scheme (AW-4)", () => {
    // Verified against jalview.org/help/html/colourSchemes/nucleotide.html. C and T were
    // transposed here, and the previous version of this test asserted the transposition.
    const each = (seq: string) => alignmentToSVG([{ id: "a", seq }, { id: "b", seq }], {
      isProtein: false, scheme: "nucleotide", conservation: Float32Array.from([1, 1, 1, 1]),
    }).svg;
    expect(each("AAAA")).toContain("#64f73f"); // A green
    expect(each("CCCC")).toContain("#ffb340"); // C orange
    expect(each("GGGG")).toContain("#eb413c"); // G red
    expect(each("TTTT")).toContain("#3c88ee"); // T blue
    expect(each("UUUU")).toContain("#3c88ee"); // U blue, as T
    expect(each("CCCC")).not.toContain("#3c88ee");
    expect(each("TTTT")).not.toContain("#ffb340");
  });

  it("supports the Zappo and Taylor schemes", () => {
    expect(alignmentToSVG(ROWS, { ...base, scheme: "zappo" }).svg).toContain("#ffafaf");
    expect(alignmentToSVG(ROWS, { ...base, scheme: "taylor" }).svg).toContain("#ccff00");
  });

  it("puts histidine in Zappo's positive group, with K and R (AW-3)", () => {
    const zappo = (seq: string) =>
      alignmentToSVG([{ id: "a", seq }], { ...base, scheme: "zappo",
        conservation: Float32Array.from(new Array(seq.length).fill(1)) }).svg;
    expect(zappo("HHH")).toContain("#6464ff"); // positive: blue, as K and R
    expect(zappo("KKK")).toContain("#6464ff");
    expect(zappo("RRR")).toContain("#6464ff");
    expect(zappo("HHH")).not.toContain("#ff0000"); // not the D/E negative red
    expect(zappo("DDD")).toContain("#ff0000");
    expect(zappo("EEE")).toContain("#ff0000");
  });

  it("colours by conservation when asked, producing viridis rgb() fills", () => {
    const { svg } = alignmentToSVG(ROWS, { ...base, scheme: "conservation" });
    expect(svg).toMatch(/fill="rgb\(\d+,\d+,\d+\)"/);
  });

  it("escapes XML-special characters in sequence ids", () => {
    const rows = [{ id: "a<b>&c", seq: "MVL" }];
    const { svg } = alignmentToSVG(rows, {
      isProtein: true, scheme: "none", conservation: Float32Array.from([1, 1, 1]),
    });
    expect(svg).toContain("a&lt;b&gt;&amp;c");
    expect(svg).not.toContain("a<b>&c");
  });

  it("stamps the provenance caption into the figure", () => {
    const { svg } = alignmentToSVG(ROWS, { ...base, caption: "JSD Henikoff-weighted" });
    expect(svg).toContain("JSD Henikoff-weighted");
  });

  it("grows taller and narrower when wrapping into blocks", () => {
    const flat = alignmentToSVG(ROWS, { ...base, wrap: 0 });
    const wrapped = alignmentToSVG(ROWS, { ...base, wrap: 4 });
    expect(wrapped.height).toBeGreaterThan(flat.height);
    expect(wrapped.width).toBeLessThan(flat.width);
  });

  it("does not pad width with empty columns when wrap exceeds the alignment length", () => {
    const flat = alignmentToSVG(ROWS, { ...base, wrap: 0 });
    const over = alignmentToSVG(ROWS, { ...base, wrap: 80 });
    expect(over.width).toBe(flat.width);
    expect(over.height).toBe(flat.height);
  });

  it("does not colour gap cells", () => {
    const rows = [{ id: "a", seq: "A-A" }, { id: "b", seq: "A-A" }];
    const { svg } = alignmentToSVG(rows, {
      isProtein: false, scheme: "nucleotide", conservation: Float32Array.from([1, 0, 1]),
    });
    const greens = (svg.match(/#64f73f/g) ?? []).length;
    expect(greens).toBe(4); // two rows x two A columns; the gap column contributes none
  });
});

describe("property overlays", () => {
  const overlayFor = (values: (Float64Array | null)[], signed: boolean, min: number, max: number) => ({
    values, signed, min, max, label: "test",
  });

  it("overrides the residue scheme when an overlay is present", () => {
    // a signed overlay at full negative should paint the diverging blue end, not ClustalX
    const values = ROWS.map(() => Float64Array.from(Array(11).fill(-1)));
    const { svg } = alignmentToSVG(ROWS, { ...base, overlay: overlayFor(values, true, -1, 1) });
    expect(svg).toContain("rgb(33,102,172)"); // diverging(-1)
    expect(svg).not.toContain("#80a0f0");     // ClustalX suppressed
  });

  it("paints zero as white on a signed scale, so sign is unmistakable", () => {
    const values = ROWS.map(() => new Float64Array(11)); // all zeros
    const { svg } = alignmentToSVG(ROWS, { ...base, overlay: overlayFor(values, true, -1, 1) });
    expect(svg).toContain("rgb(247,247,247)");
  });

  it("uses a sequential ramp for unsigned magnitude scales", () => {
    const values = ROWS.map(() => Float64Array.from(Array(11).fill(1)));
    const { svg } = alignmentToSVG(ROWS, { ...base, overlay: overlayFor(values, false, 0, 1) });
    expect(svg).toContain("rgb(253,231,37)"); // viridis(1)
  });

  it("leaves gap cells uncoloured even under an overlay", () => {
    const rows = [{ id: "a", seq: "A-A" }];
    const values = [Float64Array.from([1, 1, 1])];
    const { svg } = alignmentToSVG(rows, {
      isProtein: true, scheme: "none", conservation: Float32Array.from([1, 1, 1]),
      overlay: overlayFor(values, false, 0, 1),
    });
    // two coloured residue rects, not three
    expect((svg.match(/rgb\(253,231,37\)/g) ?? []).length).toBe(2);
  });

  it("skips NaN values rather than painting them as zero", () => {
    const values = [Float64Array.from([NaN, NaN, NaN])];
    const { svg } = alignmentToSVG([{ id: "a", seq: "AAA" }], {
      isProtein: true, scheme: "none", conservation: Float32Array.from([1, 1, 1]),
      overlay: overlayFor(values, true, -1, 1),
    });
    expect(svg).not.toContain("rgb(247,247,247)");
  });
});

describe("tracks and consensus", () => {
  it("renders a track with its label and bars", () => {
    const { svg } = alignmentToSVG(ROWS, {
      ...base,
      tracks: [{ values: CONS, label: "conservation" }],
    });
    expect(svg).toContain("conservation");
    expect(svg).toMatch(/fill="rgb\(\d+,\d+,\d+\)"/);
  });

  it("adds height for each track", () => {
    const none = alignmentToSVG(ROWS, base).height;
    const one = alignmentToSVG(ROWS, { ...base, tracks: [{ values: CONS, label: "a" }] }).height;
    const two = alignmentToSVG(ROWS, {
      ...base, tracks: [{ values: CONS, label: "a" }, { values: CONS, label: "b" }],
    }).height;
    expect(one).toBeGreaterThan(none);
    expect(two).toBeGreaterThan(one);
  });

  it("draws a consensus row when asked", () => {
    const { svg } = alignmentToSVG(ROWS, {
      ...base,
      showConsensus: true,
      consensus: "MVLSPAD-KTN".split(""),
      consensusFraction: Float32Array.from(Array(11).fill(1)),
    });
    expect(svg).toContain("consensus");
  });
});

describe("PNG resolution cap is reported, not hidden (AW-18)", () => {
  it("returns the requested scale when it fits inside the canvas limit", () => {
    expect(effectivePngScale(1000, 800, 600)).toEqual({ scale: 6.25, capped: false });
  });

  it("caps and says so when the canvas would exceed the browser limit", () => {
    const r = effectivePngScale(4000, 1000, 600);
    expect(r.capped).toBe(true);
    expect(r.scale).toBeCloseTo(4, 6); // 16000 / 4000
    expect(Math.round(r.scale * 96)).toBe(384); // the dpi the file must be named after
  });

  it("caps on whichever dimension binds first", () => {
    expect(effectivePngScale(1000, 8000, 600).scale).toBeCloseTo(2, 6);
  });
});
