import { describe, it, expect } from "vitest";
import { alignmentToSVG } from "./svg";

const ROWS = [
  { id: "seq1", seq: "MVLSPAD-KTN" },
  { id: "seq2", seq: "MVLSAAD-KTN" },
  { id: "seq3", seq: "MG-SDGEWQLV" },
];
const CONS = Float32Array.from([1, 1, 0.5, 0.9, 0.4, 0.7, 1, 0, 0.8, 0.9, 0.6]);

describe("alignmentToSVG", () => {
  it("produces a standalone, well-formed SVG", () => {
    const { svg, width, height } = alignmentToSVG(ROWS, {
      isProtein: true,
      colorMode: "scheme",
      conservation: CONS,
    });
    expect(svg.startsWith("<?xml")).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
  });

  it("emits literal colours, never CSS custom properties (so the file stands alone)", () => {
    const { svg } = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS });
    expect(svg).not.toContain("var(--");
    expect(svg).toMatch(/fill="#[0-9a-f]{6}"/i); // real hex colours present
  });

  it("keeps residues as editable <text>, not outlined paths", () => {
    const { svg } = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS });
    expect(svg).toContain("<text");
    expect(svg).not.toContain("<path"); // letters must not be converted to vector outlines
    // the actual residue letters appear in the markup
    expect(svg).toContain("MVLSPAD");
  });

  it("colours protein residues with the ClustalX scheme", () => {
    const { svg } = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS });
    expect(svg).toContain("#80a0f0"); // hydrophobic residues (M, V, L…) are blue in ClustalX
  });

  it("colours nucleotides with the nucleotide scheme", () => {
    const dna = [
      { id: "a", seq: "ACGT" },
      { id: "b", seq: "ACGT" },
    ];
    const { svg } = alignmentToSVG(dna, {
      isProtein: false,
      colorMode: "scheme",
      conservation: Float32Array.from([1, 1, 1, 1]),
    });
    expect(svg).toContain("#64f73f"); // A is green
    expect(svg).toContain("#3c88ee"); // C is blue
  });

  it("colours by conservation when asked, producing viridis rgb() fills", () => {
    const { svg } = alignmentToSVG(ROWS, { isProtein: true, colorMode: "conservation", conservation: CONS });
    expect(svg).toMatch(/fill="rgb\(\d+,\d+,\d+\)"/);
  });

  it("escapes XML-special characters in sequence ids", () => {
    const rows = [{ id: "a<b>&c", seq: "MVL" }];
    const { svg } = alignmentToSVG(rows, {
      isProtein: true,
      colorMode: "none",
      conservation: Float32Array.from([1, 1, 1]),
    });
    expect(svg).toContain("a&lt;b&gt;&amp;c");
    expect(svg).not.toContain("a<b>&c");
  });

  it("stamps the provenance caption into the figure", () => {
    const { svg } = alignmentToSVG(ROWS, {
      isProtein: true,
      colorMode: "scheme",
      conservation: CONS,
      caption: "3 sequences × 11 columns · JSD Henikoff-weighted",
    });
    expect(svg).toContain("JSD Henikoff-weighted");
  });

  it("grows taller and narrower when wrapping into blocks", () => {
    const flat = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS, wrap: 0 });
    const wrapped = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS, wrap: 4 });
    expect(wrapped.height).toBeGreaterThan(flat.height);
    expect(wrapped.width).toBeLessThan(flat.width);
  });

  it("does not pad width with empty columns when wrap exceeds the alignment length", () => {
    // 11 columns wrapped at 80 must be the same width as not wrapping at all
    const flat = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS, wrap: 0 });
    const overWrapped = alignmentToSVG(ROWS, { isProtein: true, colorMode: "scheme", conservation: CONS, wrap: 80 });
    expect(overWrapped.width).toBe(flat.width);
    expect(overWrapped.height).toBe(flat.height);
  });

  it("does not colour gap cells", () => {
    // a fully-gap column contributes no coloured rect for that column position
    const rows = [
      { id: "a", seq: "A-A" },
      { id: "b", seq: "A-A" },
    ];
    const { svg } = alignmentToSVG(rows, {
      isProtein: false,
      colorMode: "scheme",
      conservation: Float32Array.from([1, 0, 1]),
    });
    // exactly the A cells are green; the gap column has no residue fill rect of that colour
    const greens = (svg.match(/#64f73f/g) ?? []).length;
    expect(greens).toBe(4); // two rows × two A columns
  });
});
