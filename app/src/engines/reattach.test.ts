import { describe, it, expect } from "vitest";
import { reattachAligned, degap, type SeqRow } from "./reattach";

const rows = (...pairs: [string, string][]): SeqRow[] => pairs.map(([id, seq]) => ({ id, seq }));

describe("degap", () => {
  it("removes every gap character and normalises case", () => {
    expect(degap("mv-l.s~p a")).toBe("MVLSPA");
  });
});

describe("reattachAligned — identifier matching", () => {
  it("returns the aligned rows in submission order regardless of output order", () => {
    const sent = rows(["a", "MVLS"], ["b", "MVS"], ["c", "MLS"]);
    const got = rows(["c", "M-LS"], ["a", "MVLS"], ["b", "MV-S"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS", "MV-S", "M-LS"]);
  });
});

describe("reattachAligned — renamed identifiers (AW-1)", () => {
  it("matches on ungapped content when the engine rewrites the ids", () => {
    // kalign / MUSCLE 3 / the EBI dispatcher all truncate or rewrite identifiers.
    const sent = rows(["HBA_HUMAN alpha", "MVLSPADK"], ["HBB_HUMAN beta", "MVHLTPEE"]);
    const got = rows(["HBA_HUMA", "MVLSPADK"], ["HBB_HUMA", "MVHLTPEE"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLSPADK", "MVHLTPEE"]);
  });

  it("does NOT hand a matched row's sequence to an unmatched one", () => {
    // The old positional shift() fallback popped from the front of the returned list, so
    // row 1 received row 0's alignment as soon as row 0 matched by id.
    const sent = rows(["a", "MVLS"], ["renamed-away", "WWWW"]);
    const got = rows(["a", "MVLS"], ["totally-different-name", "WWWW"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS", "WWWW"]);
  });

  it("still resolves correctly when the engine both renames AND reorders", () => {
    const sent = rows(["one", "AAAC"], ["two", "AAAG"], ["three", "AAAT"]);
    const got = rows(["s3", "AAA-T"], ["s1", "AAAC-"], ["s2", "AAA-G"]);
    expect(reattachAligned(sent, got)).toEqual(["AAAC-", "AAA-G", "AAA-T"]);
  });

  it("tolerates a case change in the returned residues", () => {
    const sent = rows(["a", "mvls"], ["b", "mvs"]);
    const got = rows(["x", "MVLS"], ["y", "MV-S"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS", "MV-S"]);
  });
});

describe("reattachAligned — duplicated identifiers (AW-1)", () => {
  it("gives each duplicate its own alignment rather than the last one wins", () => {
    // new Map(got.map(...)) kept only the final entry, so every row sharing an id got
    // the same aligned sequence.
    const sent = rows(["dup", "MVLS"], ["dup", "MVS"], ["other", "MLS"]);
    const got = rows(["dup", "MVLS"], ["dup", "MV-S"], ["other", "M-LS"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS", "MV-S", "M-LS"]);
  });

  it("keeps duplicate rows with identical content in submission order", () => {
    const sent = rows(["dup", "MVLS"], ["dup", "MVLS"]);
    const got = rows(["dup", "MVLS"], ["dup", "MVLS"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS", "MVLS"]);
  });

  it("resolves duplicated ids by content even when the output is reordered", () => {
    const sent = rows(["dup", "MVLS"], ["dup", "WWWW"]);
    const got = rows(["dup", "WW-WW"], ["dup", "MVLS-"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS-", "WW-WW"]);
  });
});

describe("reattachAligned — failing loudly", () => {
  it("throws when the engine returns fewer sequences than were sent", () => {
    const sent = rows(["a", "MVLS"], ["b", "MVS"], ["c", "MLS"]);
    const got = rows(["a", "MVLS"], ["b", "MV-S"]);
    expect(() => reattachAligned(sent, got)).toThrow(/returned 2 sequences for the 3/);
  });

  it("throws when the engine returns more sequences than were sent", () => {
    const sent = rows(["a", "MVLS"]);
    const got = rows(["a", "MVLS"], ["ghost", "WWWW"]);
    expect(() => reattachAligned(sent, got)).toThrow(/returned 2 sequences for the 1/);
  });

  it("rejects output whose residues differ from what was sent, naming the row", () => {
    const sent = rows(["kept", "MVLS"], ["mangled", "WWWW"]);
    const got = rows(["kept", "MVLS"], ["mangled", "WWXW"]); // a residue was changed
    expect(() => reattachAligned(sent, got)).toThrow(/"mangled"/);
    expect(() => reattachAligned(sent, got)).toThrow(/different residues/);
  });

  it("names the offending rows when neither id nor content lines up", () => {
    const sent = rows(["kept", "MVLS"], ["gone-astray", "WWWW"]);
    const got = rows(["kept", "MVLS"], ["someone-else", "WWXW"]);
    expect(() => reattachAligned(sent, got)).toThrow(/"gone-astray"/);
    expect(() => reattachAligned(sent, got)).toThrow(/could not be matched/);
    expect(() => reattachAligned(sent, got)).toThrow(/"someone-else"/);
  });

  it("tolerates a dropped terminal stop symbol", () => {
    const sent = rows(["a", "MVLS*"], ["b", "MVS*"]);
    const got = rows(["a", "MVLS"], ["b", "MV-S"]);
    expect(reattachAligned(sent, got)).toEqual(["MVLS", "MV-S"]);
  });

  it("never silently returns an ungapped row for a sequence it could not place", () => {
    const sent = rows(["a", "MVLS"], ["b", "MVS"]);
    const got = rows(["a", "MVLS"], ["b", "TRUNCATED"]);
    expect(() => reattachAligned(sent, got)).toThrow();
  });
});
