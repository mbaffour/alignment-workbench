import { describe, expect, it } from "vitest";
import { looksLikeProject, parseProject } from "./project";

const defaults = { scheme: "clustal", pH: 7.4, wrap: 0, showKey: false };
const allowed = { scheme: (p: boolean) => (p ? ["clustal", "zappo"] : ["nucleotide"]) };
const seqs = [{ id: "a", desc: "", seq: "MK-A" }, { id: "b", desc: "", seq: "MKTA" }];
const read = (o: object) => parseProject(JSON.stringify({ schemaVersion: 1, sequences: seqs, aligned: true, ...o }), defaults, allowed);

describe("parseProject (ALI-R1-06, ALI-R1-14)", () => {
  it("restores the engine and settings", () => {
    const p = read({ engine: "biomsa 0.3.3", engineDetail: "gapopen=-300", name: "x", isProtein: true, view: { scheme: "zappo", pH: 4, showKey: true } });
    expect(p).toMatchObject({ engine: "biomsa 0.3.3", engineDetail: "gapopen=-300", aligned: true, view: { scheme: "zappo", pH: 4, wrap: 0, showKey: true } });
  });

  it("ignores settings it cannot use, keeping the defaults", () => {
    expect(read({ view: { scheme: "evil", pH: 99, wrap: true, extra: 1 } }).view).toEqual(defaults);
    expect(read({ view: { pH: "7" } }).view.pH).toBe(7.4);
  });

  it("keeps an engine name on one header line", () => {
    expect(read({ engine: "x\n1,2,3" }).engine).toBe("x 1,2,3");
  });

  it("reads msa-lite projects, alphabet included", () => {
    expect(read({ alphabet: "rna", sourceName: "s", sequences: [{ id: "a", seq: "ACGU" }, { id: "b", seq: "ACGA" }] }))
      .toMatchObject({ isProtein: false, ntType: "rna", name: "s" });
  });

  it("does not believe an alignment whose rows differ in length", () => {
    expect(read({ sequences: [{ id: "a", seq: "MK" }, { id: "b", seq: "MKT" }] }).aligned).toBe(false);
  });

  it("refuses anything else, saying why", () => {
    expect(() => parseProject("{", defaults)).toThrow(/not complete JSON/);
    expect(() => parseProject('{"a":1}', defaults)).toThrow(/no sequences/);
    expect(() => read({ schemaVersion: 2 })).toThrow(/newer version/);
    expect(() => read({ sequences: [{ id: "a", seq: "<b>" }] })).toThrow(/sequence 1 is damaged/);
    expect(looksLikeProject("  {")).toBe(true);
    expect(looksLikeProject(">a {")).toBe(false);
  });
});
