import { describe, it, expect, vi } from "vitest";
import { md5 } from "./md5";
import {
  sniffAccession,
  modelOffset,
  requireModelOffset,
  foldWithESMFold,
  ESMFOLD_OPERATOR,
  plddtBand,
  plddtByResidue,
  ESMFOLD_ALPHABET,
  ESMFOLD_MAX_AA,
} from "./fold";

/** UniProt P69905 — human haemoglobin subunit alpha (142 aa incl. initiator Met). */
const HBA_HUMAN =
  "MVLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHFDLSHGSAQVKGHGKKVADALTNAVAHVDDMPNAL" +
  "SALSDLHAHKLRVDPVNFKLLSHCLLVTLAAHLPAEFTPAVHASLDKFLASVSTVLTSKYR";

describe("md5", () => {
  it("matches the RFC 1321 test vectors", () => {
    expect(md5("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5("a")).toBe("0cc175b9c0f1b6a831c399e269772661");
    expect(md5("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5("message digest")).toBe("f96b697d7cb7938d525a2f31aaf161d0");
    expect(md5("abcdefghijklmnopqrstuvwxyz")).toBe("c3fcd3d76192e4007dfb496cca67e13b");
    expect(md5("12345678901234567890123456789012345678901234567890123456789012345678901234567890"))
      .toBe("57edf4a22be3c955ac49da2e2107b67a");
  });

  it("reproduces the UniParc checksum for HBA_HUMAN", () => {
    // Verified live: this md5 resolves to UPI0000000239 → P69905 → AF-P69905-F1
    expect(HBA_HUMAN.length).toBe(142);
    expect(md5(HBA_HUMAN)).toBe("6077c452d1dc6151040b2b179e2294c7");
  });

  it("is sensitive to a single point mutation (so mutants fall through to prediction)", () => {
    const mutant = HBA_HUMAN.slice(0, 10) + "G" + HBA_HUMAN.slice(11);
    expect(md5(mutant)).not.toBe(md5(HBA_HUMAN));
  });
});

describe("sniffAccession", () => {
  it("reads a UniProt accession from a piped FASTA header", () => {
    expect(sniffAccession("sp|P69905|HBA_HUMAN Hemoglobin subunit alpha")).toBe("P69905");
    expect(sniffAccession("tr|A0A0B4J2D5|A0A0B4J2D5_HUMAN")).toBe("A0A0B4J2D5");
  });

  it("recognises a bare accession", () => {
    expect(sniffAccession("P69905")).toBe("P69905");
    expect(sniffAccession("Q8N158 some description")).toBe("Q8N158");
  });

  it("returns null for an arbitrary label", () => {
    expect(sniffAccession("my_favourite_sequence")).toBeNull();
    expect(sniffAccession("seq1")).toBeNull();
  });
});

describe("modelOffset — AlphaFold numbering reconciliation", () => {
  it("is zero when the model matches our sequence exactly", () => {
    expect(modelOffset(HBA_HUMAN, HBA_HUMAN)).toBe(0);
    expect(modelOffset(undefined, HBA_HUMAN)).toBe(0);
  });

  it("finds the offset when our row is an internal fragment of the canonical sequence", () => {
    const fragment = HBA_HUMAN.slice(20, 80);
    expect(modelOffset(HBA_HUMAN, fragment)).toBe(20);
  });

  it("is zero when our row is a prefix of the canonical sequence", () => {
    expect(modelOffset(HBA_HUMAN, HBA_HUMAN.slice(0, 40))).toBe(0);
  });

  it("returns null rather than a plausible zero when the row is not in the model (AW-6)", () => {
    // Returning 0 here is indistinguishable from a perfect match, and every consumer
    // then computes resi = pos + 1 + offset against the wrong numbering.
    expect(modelOffset(HBA_HUMAN, "WWWWWWWWWW")).toBeNull();
    // A single engineered substitution is enough to miss — which is correct.
    const variant = "W" + HBA_HUMAN.slice(1);
    expect(modelOffset(HBA_HUMAN, variant)).toBeNull();
  });
});

describe("requireModelOffset — refusing to map a mismatched model (AW-6)", () => {
  const result = (canonicalSequence: string, accession = "P69905") =>
    ({ pdbText: "", source: "afdb", plddtScale: 100, provenance: "", meta: { accession, canonicalSequence } }) as any;

  it("returns the offset when the reconciliation succeeds", () => {
    expect(requireModelOffset(result(HBA_HUMAN), HBA_HUMAN.slice(20, 80), "row")).toBe(20);
  });

  it("throws an explanation naming the row and the accession when it fails", () => {
    expect(() => requireModelOffset(result(HBA_HUMAN), "WWWWWWWWWW", "sp|P69905|HBA_HUMAN"))
      .toThrow(/does not contain/);
    expect(() => requireModelOffset(result(HBA_HUMAN), "WWWWWWWWWW", "sp|P69905|HBA_HUMAN"))
      .toThrow(/P69905/);
  });

  it("allows an ESMFold result, which carries no canonical sequence", () => {
    expect(requireModelOffset({ meta: {} } as any, "WWWW", "row")).toBe(0);
  });
});

describe("pLDDT scale handling — the ESMFold 0–1 trap", () => {
  it("bands AlphaFold values (already 0–100) correctly", () => {
    expect(plddtBand(98.1, 100).label).toBe("very high");
    expect(plddtBand(80, 100).label).toBe("confident");
    expect(plddtBand(60, 100).label).toBe("low");
    expect(plddtBand(30, 100).label).toBe("very low");
  });

  it("rescales ESMFold values from 0–1 before banding", () => {
    // 0.883 is a real ESMFold mean; without the ×100 rescale it would read "very low"
    expect(plddtBand(0.883, 1).label).toBe("confident");
    expect(plddtBand(0.97, 1).label).toBe("very high");
    expect(plddtBand(0.45, 1).label).toBe("very low");
    expect(plddtBand(0.883, 1).value).toBeCloseTo(88.3);
  });
});

describe("plddtByResidue", () => {
  const pdb = [
    "ATOM      1  N   MET A   1      27.340  24.430   2.614  1.00  0.95           N",
    "ATOM      2  CA  MET A   1      26.266  25.413   2.842  1.00  0.95           C",
    "ATOM      3  C   MET A   1      26.913  26.639   3.531  1.00  0.95           C",
    "ATOM      4  CA  VAL A   2      26.335  27.770   3.258  1.00  0.62           C",
    "TER",
  ].join("\n");

  it("reads CA B-factors keyed by residue number", () => {
    const m = plddtByResidue(pdb, 1);
    expect(m.get(1)).toBeCloseTo(95);
    expect(m.get(2)).toBeCloseTo(62);
    expect(m.size).toBe(2); // only CA atoms
  });

  it("leaves AlphaFold-scale values untouched", () => {
    const afdb = "ATOM      2  CA  MET A   1      26.266  25.413   2.842  1.00 98.10           C";
    expect(plddtByResidue(afdb, 100).get(1)).toBeCloseTo(98.1);
  });
});

describe("ESMFold input guards", () => {
  it("accepts the 20 standard residues plus B, J, X, Z", () => {
    expect(ESMFOLD_ALPHABET.test("ACDEFGHIKLMNPQRSTVWY")).toBe(true);
    expect(ESMFOLD_ALPHABET.test("BJXZ")).toBe(true);
    expect(ESMFOLD_ALPHABET.test(HBA_HUMAN)).toBe(true);
  });

  it("rejects selenocysteine (U) and pyrrolysine (O), which the service 422s on", () => {
    expect(ESMFOLD_ALPHABET.test("ACDU")).toBe(false);
    expect(ESMFOLD_ALPHABET.test("ACDO")).toBe(false);
    expect(ESMFOLD_ALPHABET.test("ACD-")).toBe(false);
    expect(ESMFOLD_ALPHABET.test("ACD*")).toBe(false);
  });

  it("knows the hard length limit", () => {
    expect(ESMFOLD_MAX_AA).toBe(400);
    expect(HBA_HUMAN.length).toBeLessThan(ESMFOLD_MAX_AA); // globins fold fine
  });
});

describe("ESMFold consent gate (AW-9)", () => {
  const SEQ = "MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQ";

  it("does not fetch when consent is refused, and says nothing was sent", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(foldWithESMFold(SEQ, undefined, () => false))
      .rejects.toThrow(/nothing was sent/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("asks before sending, with the endpoint, operator and residue count", async () => {
    const seen: any[] = [];
    vi.stubGlobal("fetch", vi.fn());
    await expect(foldWithESMFold(SEQ, undefined, (r) => { seen.push(r); return false; })).rejects.toThrow();
    expect(seen).toHaveLength(1);
    expect(seen[0].residues).toBe(SEQ.length);
    expect(seen[0].operator).toBe(ESMFOLD_OPERATOR);
    expect(seen[0].endpoint).toMatch(/^https:\/\/api\.esmatlas\.com\//);
    vi.unstubAllGlobals();
  });

  it("proceeds to the request once consent is given", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "ATOM" });
    vi.stubGlobal("fetch", fetchSpy);
    const res = await foldWithESMFold(SEQ, undefined, () => true);
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(res.source).toBe("esmfold");
    expect(res.plddtScale).toBe(1);
    vi.unstubAllGlobals();
  });

  it("rejects an over-length sequence BEFORE asking, so nothing is offered that cannot be sent", async () => {
    const consent = vi.fn();
    await expect(foldWithESMFold("A".repeat(ESMFOLD_MAX_AA + 1), undefined, consent)).rejects.toThrow(/limit/);
    expect(consent).not.toHaveBeenCalled();
  });
});
