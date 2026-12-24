import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alignmentResults, runEbiAlignment, type EbiTool } from "./ebi";
import { parseAny } from "../io/fasta";

/** The Job Dispatcher, as its documentation describes it. No request leaves the test. */
const FASTA = ">a\nMKTA\n>b\nMK-A\n";
const CLUSTAL = "CLUSTAL O(1.2.4) multiple sequence alignment\n\n\na      MKTA 4\nb      MK-A 3\n       ** *\n";
let posted: URLSearchParams;
let urls: string[];
function serve(o: { statuses?: (string | number)[]; types?: string[]; results?: Record<string, string>; run?: [number, string] }) {
  const statuses = [...(o.statuses ?? ["FINISHED"])];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    urls.push(url);
    if (url.endsWith("/run")) { posted = new URLSearchParams(init!.body as string); return new Response(o.run?.[1] ?? "job-1", { status: o.run?.[0] ?? 200 }); }
    if (url.includes("/status/")) {
      const s = statuses.length > 1 ? statuses.shift()! : statuses[0];
      if (s === 0) throw new TypeError("Failed to fetch");
      return typeof s === "number" ? new Response("", { status: s }) : new Response(s);
    }
    if (url.includes("/resulttypes/"))
      return new Response((o.types ?? ["out", "aln-fasta"]).map((t) => `<type><identifier>${t}</identifier></type>`).join(""));
    const type = url.split("/").pop()!;
    const body = (o.results ?? { "aln-fasta": FASTA })[type];
    return new Response(body ?? "", { status: body == null ? 404 : 200 });
  }));
}
const run = async (tool: EbiTool, o = {}) => {
  const p = runEbiAlignment(tool, ">a\nMKTA\n>b\nMKA\n", { email: "test@example.org", stype: "protein", ...o });
  p.catch(() => {});
  await vi.runAllTimersAsync();
  return p;
};
beforeEach(() => { vi.useFakeTimers(); urls = []; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("EMBL-EBI jobs (ALI-R1-11, mocked)", () => {
  it("ask each tool for FASTA with the parameter that tool has", async () => {
    const want: Record<EbiTool, [string, string]> = {
      clustalo: ["outfmt", "fa"], mafft: ["format", "fasta"], tcoffee: ["format", "fasta_aln"],
      muscle: ["format", "fasta"], kalign: ["format", "fasta"],
    };
    for (const [tool, [key, value]] of Object.entries(want)) {
      serve({});
      expect((await run(tool as EbiTool)).alignment).toBe(FASTA);
      expect(posted.get(key)).toBe(value);
    }
  });

  it("send only sequence types the tool accepts", async () => {
    const sent = async (tool: EbiTool) => { serve({}); await run(tool, { stype: "rna" }); return posted.get("stype"); };
    expect(await sent("clustalo")).toBe("rna");
    expect(await sent("mafft")).toBe("dna");
    expect(await sent("muscle")).toBeNull();
  });

  it("use whichever alignment the job produced, Clustal included", async () => {
    serve({ types: ["out", "sequence", "aln-clustal_num", "pim"], results: { "aln-clustal_num": CLUSTAL, out: "log" } });
    const { alignment } = await run("clustalo");
    expect(parseAny(alignment).map((r) => r.seq)).toEqual(["MKTA", "MK-A"]);
    expect(alignmentResults(["pim", "phylotree", "aln-clustalw", "aln-fasta"])).toEqual(["aln-fasta", "aln-clustalw"]);
  });

  it("survive failed status checks, and give up naming the job", async () => {
    serve({ statuses: [503, 0, "NOT_FOUND", "RUNNING", 502, "FINISHED"] });
    expect((await run("mafft")).jobId).toBe("job-1");
    serve({ statuses: [503] });
    await expect(run("mafft")).rejects.toThrow(/Lost contact with job job-1.*HTTP 503/);
  });

  it("pass on EBI's reason for refusing a job", async () => {
    serve({ run: [400, "<error><description>Invalid parameters: email</description></error>"] });
    await expect(run("mafft")).rejects.toThrow(/HTTP 400\): Invalid parameters: email/);
  });

  it("stop polling when cancelled", async () => {
    serve({ statuses: ["RUNNING"] });
    const abort = new AbortController();
    const seen: string[] = [];
    const p = runEbiAlignment("mafft", ">a\nM", {
      email: "test@example.org", signal: abort.signal, onProgress: (s, _t, id) => seen.push(`${id} ${s}`),
    });
    p.catch(() => {});
    await vi.advanceTimersByTimeAsync(5000);
    abort.abort();
    await expect(p).rejects.toThrow(/Aborted/);
    const n = urls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(urls.length).toBe(n);
    expect(seen).toContain("job-1 RUNNING");
  });
});
