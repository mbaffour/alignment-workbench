import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { recommendAligner, inputStats, WASM_ENGINES, alignWithWasm, hasVendoredAssets } from "./wasm";

const aioli = vi.hoisted(() => ({ tools: [] as any[], commands: [] as string[], closed: 0, output: ">a\nMK-\n>b\nMKT\n" as string | false }));
// Like the real one: the constructor hands back a promise, and exec resolves with both streams.
vi.mock("@biowasm/aioli", () => ({
  default: class {
    constructor(tools: any[]) {
      aioli.tools = tools;
      return Promise.resolve({
        mount: async () => ["/shared/data/input.fa"],
        exec: async (c: string) => { aioli.commands.push(c); return { stdout: "", stderr: "log\nout of memory\n" }; },
        cat: async () => aioli.output,
        close: async () => { aioli.closed++; },
      }) as never;
    }
  },
}));

describe("running a WebAssembly aligner (ALI-R1-04)", () => {
  const answer = (type: string, ok = true) =>
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok, headers: new Headers({ "content-type": type }) })));
  beforeEach(() => { aioli.output = ">a\nMK-\n>b\nMKT\n"; aioli.commands = []; aioli.closed = 0; });
  afterEach(() => vi.unstubAllGlobals());

  it("waits for the client, runs the tool and closes the worker", async () => {
    answer("text/javascript");
    for (const tool of ["kalign", "muscle"] as const)
      expect(await alignWithWasm(tool, ">a\nMK\n>b\nMKT\n")).toBe(aioli.output);
    expect(aioli.commands).toEqual(["kalign -i input.fa -o output.afa -f fasta", "muscle -in input.fa -out output.afa"]);
    expect(aioli.closed).toBe(2);
    expect(aioli.tools[0].urlPrefix).toMatch(/vendor\/biowasm\/muscle\/3\.8\.1551$/);
  });

  it("does not take a web page for a hosted copy of the program", async () => {
    answer("text/html; charset=utf-8");
    expect(await hasVendoredAssets()).toBe(false);
    await alignWithWasm("kalign", ">a\nMK");
    expect(aioli.tools[0].urlPrefix).toBeUndefined();
    answer("application/javascript");
    expect(await hasVendoredAssets()).toBe(true);
    answer("application/javascript", false);
    expect(await hasVendoredAssets()).toBe(false);
  });

  it("reports the tool's own last words when it writes no alignment", async () => {
    answer("text/html");
    aioli.output = false;
    await expect(alignWithWasm("kalign", ">a\nMK")).rejects.toThrow(/Kalign 3 produced no alignment \("out of memory"\)/);
    expect(aioli.closed).toBe(1);
  });
});

/**
 * The recommender is a deterministic rule table over cheap statistics (SOUL.md §8).
 * It exists because choosing an aligner is the single place non-experts most often go
 * wrong, and it must always explain itself — an unexplained recommendation is worse
 * than none.
 */
describe("aligner recommender", () => {
  const base = { count: 10, meanLength: 300, lengthCV: 0.05, isProtein: true, estimatedIdentity: 0.5 };

  it("always explains itself", () => {
    for (const count of [1, 5, 50, 500, 5000]) {
      const advice = recommendAligner({ ...base, count });
      expect(advice.because.length).toBeGreaterThan(20);
      expect(advice.label.length).toBeGreaterThan(0);
    }
  });

  it("keeps a small job in the browser rather than sending it away", () => {
    const advice = recommendAligner({ ...base, count: 6, meanLength: 150 });
    expect(advice.engine).toBe("builtin");
    expect(advice.because).toMatch(/instantly|no download/i);
  });

  it("escalates to WASM when the built-in aligner would struggle", () => {
    const advice = recommendAligner({ ...base, count: 80, meanLength: 400 });
    expect(advice.engine).toBe("kalign");
    // privacy is the selling point of staying local — the reason must say so
    expect(advice.because).toMatch(/never leaves/i);
  });

  it("sends genuinely large jobs to EMBL-EBI", () => {
    const advice = recommendAligner({ ...base, count: 3000, meanLength: 500 });
    expect(advice.engine).toBe("ebi-clustalo");
    expect(advice.because).toMatch(/too much for single-threaded/i);
  });

  it("prefers T-Coffee for highly divergent sequences", () => {
    const advice = recommendAligner({
      ...base,
      count: 60,
      meanLength: 9000, // large enough to pass the cheap tiers
      estimatedIdentity: 0.15,
    });
    expect(advice.engine).toBe("ebi-tcoffee");
    expect(advice.because).toMatch(/divergent/i);
  });

  it("prefers MAFFT when sequence lengths vary wildly", () => {
    const advice = recommendAligner({
      ...base,
      count: 60,
      meanLength: 9000,
      lengthCV: 0.9,
      estimatedIdentity: 0.5,
    });
    expect(advice.engine).toBe("ebi-mafft");
    expect(advice.because).toMatch(/lengths vary/i);
  });

  it("handles the degenerate single-sequence case", () => {
    expect(recommendAligner({ ...base, count: 1 }).engine).toBe("builtin");
    expect(recommendAligner({ ...base, count: 1 }).because).toMatch(/nothing to align/i);
  });
});

describe("inputStats", () => {
  it("measures count, mean length and length variability on ungapped sequences", () => {
    const s = inputStats(["ACDEF", "ACDEF", "AC"], true);
    expect(s.count).toBe(3);
    expect(s.meanLength).toBeCloseTo(4);
    expect(s.lengthCV).toBeGreaterThan(0);
  });

  it("ignores gaps when measuring length", () => {
    const gapped = inputStats(["A-C-D-E-F", "ACDEF"], true);
    const plain = inputStats(["ACDEF", "ACDEF"], true);
    expect(gapped.meanLength).toBe(plain.meanLength);
    expect(gapped.lengthCV).toBeCloseTo(0);
  });

  it("estimates identity as ~1 for identical sequences and low for unrelated ones", () => {
    const same = inputStats(["ACDEFGHIKLMNPQRSTVWY", "ACDEFGHIKLMNPQRSTVWY"], true);
    expect(same.estimatedIdentity).toBeCloseTo(1, 1);

    const diff = inputStats(["AAAAAAAAAAAAAAAAAAAA", "WWWWWWWWWWWWWWWWWWWW"], true);
    expect(diff.estimatedIdentity).toBeLessThan(0.1);
  });

  it("does not divide by zero on empty input", () => {
    const s = inputStats([], true);
    expect(Number.isFinite(s.meanLength)).toBe(true);
    expect(Number.isFinite(s.lengthCV)).toBe(true);
  });
});

describe("WASM engine catalogue", () => {
  it("offers kalign and MUSCLE 3, both pinned to a specific version", () => {
    expect(WASM_ENGINES.map((e) => e.id).sort()).toEqual(["kalign", "muscle"]);
    for (const e of WASM_ENGINES) expect(e.version).toMatch(/^\d+\.\d+/);
  });

  it("does not offer MUSCLE 5 or biowasm MAFFT locally", () => {
    // MUSCLE 5 can exhaust tab memory single-threaded; biowasm's MAFFT ships only the
    // core binaries with no orchestration wrapper. Both are deliberately excluded.
    const versions = WASM_ENGINES.map((e) => `${e.id}/${e.version}`);
    expect(versions).not.toContain("muscle/5.1.0");
    expect(WASM_ENGINES.find((e) => e.id === ("mafft" as never))).toBeUndefined();
  });
});
