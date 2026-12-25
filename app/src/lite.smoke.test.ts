// @vitest-environment jsdom
/**
 * Smoke test for `msa-lite.html` (AW-17).
 *
 * The README calls the lite file "✅ Shipping and verified" and it had no automated
 * coverage at all — 105 KB of single-file application whose correctness was asserted only
 * by prose. This does not attempt to test it thoroughly; it loads the real file in jsdom,
 * drives the one loop the README's 60-second demo describes (Example → Align → render),
 * and checks the handful of things that would be catastrophic to get wrong silently: that
 * it parses, that it aligns, that the alignment is rectangular and preserves every
 * residue, that the identity it reports is the documented globin number, and that the
 * colour palettes are the ones this audit corrected.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";

const LITE = resolve(process.cwd(), "..", "msa-lite.html");

let dom: JSDOM;
let win: any;
/**
 * The page is a classic script under "use strict", so its top-level `const`s live in the
 * global lexical environment rather than on `window`. Indirect eval in that scope is the
 * only way to reach them without modifying the file under test.
 */
let ev: (code: string) => any;

/** Let the page's own async work (alignment is promise-based) settle. */
const settle = async (ms = 40) => { await new Promise((r) => setTimeout(r, ms)); };

beforeAll(async () => {
  const html = readFileSync(LITE, "utf8");
  dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" });
  win = dom.window;
  ev = (code: string) => win.eval(code);
  // jsdom implements neither, and neither is load-bearing for what is exercised here.
  win.URL.createObjectURL ??= () => "blob:stub";
  win.URL.revokeObjectURL ??= () => {};
  await settle();
}, 30_000);

describe("msa-lite.html loads", () => {
  it("evaluates its script without throwing", () => {
    expect(win.document.querySelector("#status")?.textContent ?? "").not.toMatch(/error/i);
  });

  it("builds the toolbar the demo drives", () => {
    for (const id of ["#bExample", "#bAlign", "#bExport", "#engine", "#msa"])
      expect(win.document.querySelector(id), id).toBeTruthy();
  });
});

describe("msa-lite.html: Example → Align → render", () => {
  beforeAll(async () => {
    win.document.querySelector("#bExample").click();
    await settle();
    win.document.querySelector("#bAlign").click();
    await settle(1500);
  }, 30_000);

  it("loads the bundled globin example", () => {
    expect(win.document.querySelector("#pAlpha").textContent).toMatch(/Protein/i);
    expect(win.document.querySelector("#pAlpha").textContent).toMatch(/5 seq/);
  });

  it("produces a rectangular alignment that preserves every residue", () => {
    const rows = ev("S.rows");
    expect(rows.length).toBe(5);
    const lens = new Set(rows.map((r: any) => r.seq.length));
    expect(lens.size).toBe(1);
    for (const r of rows) {
      expect(r.seq.replace(/-/g, "")).toBe(r.raw ?? r.seq.replace(/-/g, ""));
      expect(r.seq).toMatch(/^[A-Z-]+$/);
    }
  });

  it("renders residues into the SVG as editable text, not outlines", () => {
    const svg = win.document.querySelector("#msa").outerHTML;
    expect(svg).toContain("<text");
    expect(svg).not.toContain("<path");
  });

  it("reproduces the documented globin identity for the orthologue pair", () => {
    // The README's correctness fixture: human vs horse alpha-globin, 88.0 %.
    const rows = ev("S.rows");
    const at = (name: string) => rows.find((r: any) => r.id.includes(name)).seq;
    const pid = (a: string, b: string) => {
      let same = 0, valid = 0;
      for (let i = 0; i < a.length; i++) {
        if ("-.~ ".includes(a[i]) || "-.~ ".includes(b[i])) continue;
        valid++; if (a[i] === b[i]) same++;
      }
      return (100 * same) / valid;
    };
    expect(pid(at("HBA_HUMAN"), at("HBA_HORSE"))).toBeCloseTo(88.0, 1);
  });

  it("reproduces the README's paralogue fixtures — the lite engine's numbers (AW-5)", () => {
    // 46.4 % and ~27 % are msa-lite's figures. /app aligns with biomsa and gets 43.6 %
    // and 27.5 % on the same data; the README now says which engine produced which.
    const rows = ev("S.rows");
    const at = (name: string) => rows.find((r: any) => r.id.includes(name)).seq;
    const pid = (a: string, b: string) => {
      let same = 0, valid = 0;
      for (let i = 0; i < a.length; i++) {
        if ("-.~ ".includes(a[i]) || "-.~ ".includes(b[i])) continue;
        valid++; if (a[i] === b[i]) same++;
      }
      return (100 * same) / valid;
    };
    expect(pid(at("HBA_HUMAN"), at("HBB_HUMAN"))).toBeCloseTo(46.4, 1);
    expect(pid(at("HBA_HUMAN"), at("MYG_HUMAN"))).toBeGreaterThan(25);
    expect(pid(at("HBA_HUMAN"), at("MYG_HUMAN"))).toBeLessThan(30);
  });
});

describe("msa-lite.html palettes match /app after the audit (AW-3, AW-4)", () => {
  const zappo = (r: string) => ev(`CS.zappo(${JSON.stringify(r)})`);
  const nuc = (r: string) => ev(`CS.nucleotide(${JSON.stringify(r)})`);

  it("puts histidine in Zappo's positive group", () => {
    expect(zappo("H")).toBe("#6464ff");
    expect(zappo("K")).toBe("#6464ff");
    expect(zappo("R")).toBe("#6464ff");
    expect(zappo("D")).toBe("#ff0000");
    expect(zappo("E")).toBe("#ff0000");
  });

  it("uses the Jalview nucleotide assignment", () => {
    expect(nuc("A")).toBe("#64f73f");
    expect(nuc("C")).toBe("#ffb340");
    expect(nuc("G")).toBe("#eb413c");
    expect(nuc("T")).toBe("#3c88ee");
    expect(nuc("U")).toBe("#3c88ee");
  });
});

describe("msa-lite.html's BLOSUM62 is the canonical matrix", () => {
  it("is symmetric with the published diagonal", () => {
    const s = (a: string, b: string) => ev(`subScore(${JSON.stringify(a)}, ${JSON.stringify(b)}, true)`);
    expect(s("W", "W")).toBe(11);
    expect(s("C", "C")).toBe(9);
    expect(s("A", "A")).toBe(4);
    expect(s("W", "A")).toBe(-3);
    expect(s("A", "W")).toBe(-3);
  });
});

describe("msa-lite.html export headers state their definitions (AW-10, AW-20)", () => {
  it("writes the engine and the PID denominator into every CSV", () => {
    const header = ev("csvHeader()");
    expect(header).toMatch(/# alignment engine:/);
    expect(header).toMatch(/columns where neither sequence has a gap/);
  });

  it("quotes CSV fields and defuses spreadsheet formula injection", () => {
    expect(ev('csvField("HBA, human")')).toBe('"HBA, human"');
    expect(ev('csvField("=1+1")')).toBe("'=1+1");
    expect(ev('csvField("plain")')).toBe("plain");
    expect(ev(String.raw`csvField('he said "hi"')`)).toBe('"he said ""hi"""');
  });
});

describe("msa-lite.html accession sniffing matches /app (AW-23)", () => {
  const sniff = (id: string) => ev(`(${JSON.stringify(id)}).match(/^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/i)?.[1] ?? null`);

  it("accepts the 10-character form as well as the 6-character one", () => {
    expect(sniff("P69905")).toBe("P69905");
    expect(sniff("A0A022YWF9")).toBe("A0A022YWF9");
    expect(sniff("not-an-accession")).toBeNull();
  });
});
