import { describe, it, expect } from "vitest";
import {
  parseFasta, parseFastaChecked, parseClustal, parseAny, parseAnyChecked,
  toFasta, toClustal, toPhylip, toPhylipChecked, repeatedIds, detectAlphabet, wrapSeq, type Row,
} from "./fasta";
import { computeConservation } from "../analysis/conservation";

const R = (id: string, seq: string, desc = ""): Row => ({ id, desc, seq });

describe("parseFasta", () => {
  it("splits the header on the first whitespace", () => {
    const [r] = parseFasta(">sp|P69905|HBA_HUMAN Hemoglobin subunit alpha\nMVLS\n");
    expect(r.id).toBe("sp|P69905|HBA_HUMAN");
    expect(r.desc).toBe("Hemoglobin subunit alpha");
    expect(r.seq).toBe("MVLS");
  });

  it("joins wrapped sequence lines and tolerates CRLF", () => {
    expect(parseFasta(">a\r\nMVL\r\nSPA\r\n")[0].seq).toBe("MVLSPA");
  });

  it("drops records with no residues", () => {
    expect(parseFasta(">empty\n>a\nMVLS\n")).toHaveLength(1);
  });

  it("keeps gap characters so pre-aligned input round-trips", () => {
    expect(parseFasta(">a\nMV-L.S~P\n")[0].seq).toBe("MV-L.S~P");
  });
});

describe("parseFasta — NCBI-style numbered and blocked input (AW-14)", () => {
  it("strips digits and spaces instead of turning them into residues and gaps", () => {
    const { rows, warnings } = parseFastaChecked(">a\n   1 MVLSPADKTN VKAAWGKVGA\n  21 HAGEYGAEAL\n");
    expect(rows[0].seq).toBe("MVLSPADKTNVKAAWGKVGAHAGEYGAEAL");
    expect(warnings.some((w) => w.kind === "stripped-characters")).toBe(true);
  });

  it("says nothing when there was nothing to strip", () => {
    expect(parseFastaChecked(">a\nMVLS\n").warnings).toHaveLength(0);
  });
});

describe("duplicate identifiers are reported, not hidden (AW-14)", () => {
  it("warns and names the duplicate", () => {
    const { rows, warnings } = parseFastaChecked(">dup\nMVLS\n>dup\nMVLT\n");
    expect(rows).toHaveLength(2);
    const w = warnings.find((x) => x.kind === "duplicate-id");
    expect(w?.message).toContain('"dup"');
  });

  it("keeps both rows rather than collapsing them", () => {
    const rows = parseFasta(">dup\nMVLS\n>dup\nMVLT\n");
    expect(rows.map((r) => r.seq)).toEqual(["MVLS", "MVLT"]);
  });
});

describe("ragged alignment input (AW-14)", () => {
  it("warns when rows that look aligned are not the same length", () => {
    const { warnings } = parseFastaChecked(">a\n" + "A".repeat(100) + "\n>b\n" + "A".repeat(99) + "\n");
    expect(warnings.some((w) => w.kind === "ragged")).toBe(true);
  });

  it("does not warn about ordinary unaligned input of differing lengths", () => {
    const { warnings } = parseFastaChecked(">a\nMVLSPADKTN\n>b\nMV\n");
    expect(warnings.some((w) => w.kind === "ragged")).toBe(false);
  });
});

describe("parseClustal", () => {
  it("reassembles interleaved blocks in first-seen order", () => {
    const txt = [
      "CLUSTAL W (1.81) multiple sequence alignment", "",
      "a    MVLS", "b    MV-S", "     ** *", "",
      "a    PADK", "b    PA-K", "     ** *", "",
    ].join("\n");
    expect(parseClustal(txt)).toEqual([R("a", "MVLSPADK"), R("b", "MV-SPA-K")]);
  });
});

describe("parseAny", () => {
  it("sniffs FASTA from content", () => {
    expect(parseAny(">a\nMVLS\n")[0].id).toBe("a");
  });
  it("sniffs Clustal from its banner", () => {
    expect(parseAny("CLUSTAL W\n\na    MVLS\n")[0].seq).toBe("MVLS");
  });
  it("treats bare lines as one sequence each", () => {
    expect(parseAny("MVLS\nMVLT\n").map((r) => r.id)).toEqual(["seq1", "seq2"]);
  });
  it("returns nothing for empty input", () => {
    expect(parseAnyChecked("   ").rows).toHaveLength(0);
  });
});

describe("writers", () => {
  const rows = [R("a", "MVLSPADK", "alpha"), R("b", "MV-SPA-K")];

  it("round-trips through FASTA", () => {
    expect(parseFasta(toFasta(rows))).toEqual(rows);
  });

  it("wraps long sequences at 60 columns", () => {
    expect(wrapSeq("A".repeat(130))).toEqual(["A".repeat(60), "A".repeat(60), "A".repeat(10)]);
  });

  it("writes a Clustal file that parses back to the same alignment", () => {
    expect(parseClustal(toClustal(rows))).toEqual(rows.map((r) => R(r.id, r.seq)));
  });

  it("carries provenance on the Clustal header line, never as # lines (ALI-R1-20)", () => {
    const text = toClustal(rows, "alignment engine: something");
    expect(text.split("\n")[0]).toMatch(/^CLUSTAL W \(1\.81\).*alignment engine: something$/);
    expect(text).not.toMatch(/^#/m);
    expect(parseClustal(text).map((r) => r.seq)).toEqual(rows.map((r) => r.seq));
  });

  it("reports Phylip 10-character identifier collisions (AW-20)", () => {
    const long = [R("HBA_HUMAN_variant_1", "MVLS"), R("HBA_HUMAN_variant_2", "MVLT")];
    const { text, collisions } = toPhylipChecked(long);
    expect(text).toContain(" 2 4");
    expect(collisions).toEqual([["HBA_HUMAN_variant_1", "HBA_HUMAN_variant_2"]]);
  });

  it("reports no collision when the truncated names stay distinct", () => {
    expect(toPhylipChecked([R("alpha", "MVLS"), R("beta", "MVLT")]).collisions).toHaveLength(0);
  });
});

describe("detectAlphabet", () => {
  it("calls plain DNA DNA", () => {
    expect(detectAlphabet([R("a", "ACGTACGTACGT")])).toEqual({ isProtein: false, ntType: "dna" });
  });
  it("calls U-bearing sequence RNA", () => {
    expect(detectAlphabet([R("a", "ACGUACGUACGU")]).ntType).toBe("rna");
  });
  it("calls a globin protein", () => {
    expect(detectAlphabet([R("a", "MVLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHF")]).isProtein).toBe(true);
  });
  it("still calls IUPAC-ambiguity-rich DNA DNA (AW-23)", () => {
    // R/Y/S/W/K/M are also amino-acid letters, so they must not push this to protein.
    expect(detectAlphabet([R("a", "ACGTRYSWKMACGTRYSWKMACGTNNNN")]).isProtein).toBe(false);
  });
  it("does not mistake a protein for DNA because of shared letters", () => {
    expect(detectAlphabet([R("a", "MEEPQSDPSVEPPLSQETFSDLWKLLPENNVLSPLPSQAMDDLMLSPDDIEQWFTEDPGP")]).isProtein).toBe(true);
  });
  it("reads a short peptide as protein by the letters no nucleotide code uses (ALI-V1-03)", () => {
    // Histone H3 1-13 and its K10M variant. One Q in 13 letters; everything else is also an IUPAC code.
    expect(detectAlphabet([R("a", "ARTKQTARKSTGG"), R("b", "ARTKQTARMSTGG")]).isProtein).toBe(true);
    for (const c of "EFILPQZJO") expect(detectAlphabet([R("a", "ACGT".repeat(12) + "A" + c)]).isProtein).toBe(true); // 1 in 50 = 2 %
    expect(detectAlphabet([R("a", "ACGT".repeat(12) + "ACE")]).isProtein).toBe(false); // 1 in 51: a stray character
    expect(detectAlphabet([R("a", "GACNNKNNKRYSWKMBDHVNNACGTTGCA")]).isProtein).toBe(false); // a degenerate primer
  });
  it("reads DNA or RNA with inosine (I) as protein: current rule, waiting on the owner (ALI-V3-01)", () => {
    // Pins SOUL.md §7.2 rule A as it stands. One I in 50 letters or fewer is enough.
    const seqs = ["ATGGACCAYTGYACIGGAAA", "ATGGACCAYTGYACIGGTAA"];
    const rows = seqs.map((s, i) => R(`s${i}`, s));
    expect(detectAlphabet(rows).isProtein).toBe(true);
    expect(detectAlphabet(rows.map((r) => R(r.id, r.seq.replace("I", "N")))).isProtein).toBe(false);
    expect(detectAlphabet(rows.map((r) => R(r.id, r.seq.replace("I", "N").replace(/T/g, "U"))))).toEqual({ isProtein: false, ntType: "rna" });
    expect(detectAlphabet(rows.map((r) => R(r.id, r.seq.replace(/T/g, "U")))).isProtein).toBe(true);
    // JSD of the invariant G (column 17) and the A/T column (18), as the app scores each type.
    const asRead = computeConservation(seqs, { alphabetSize: 20 }).jsd;
    const asDna = computeConservation(seqs, { alphabetSize: 4 }).jsd; // after choosing DNA in the selector
    expect(asRead[16]).toBeCloseTo(0.7978, 4);
    expect(asRead[17]).toBeCloseTo(0.7535, 4);
    expect(asDna[16]).toBeCloseTo(0.525, 4);
    expect(asDna[17]).toBeCloseTo(0.43, 4);
  });
  it("defaults to protein for empty input", () => {
    expect(detectAlphabet([])).toEqual({ isProtein: true, ntType: "dna" });
  });
});

describe("Phylip (ALI-R1-06)", () => {
  const want = [R("alpha", "MKTAYI-KQR"), R("beta_2", "MKTAYIAKQR")];

  it("reads back this app's own export", () => {
    expect(parseAny(toPhylip(want))).toEqual(want);
    const long = [R("ABCDEFGHIJKL", "MKTA"), R("b", "MK-A")]; // name fills all ten columns
    expect(parseAny(toPhylip(long))).toEqual([R("ABCDEFGHIJ", "MKTA"), R("b", "MK-A")]);
  });

  it("reads interleaved, wrapped sequential and relaxed-name files", () => {
    expect(parseAny("2 10\nalpha     MKTAY\nbeta_2    MKTAY\n\n          I-KQR\n          IAKQR\n")).toEqual(want);
    expect(parseAny("2 10\nalpha     MKTAY\nI-KQR\nbeta_2    MKTAY\nIAK\nQR\n")).toEqual(want);
    expect(parseAny("2 10\nalpha MKTAYI-KQR\nbeta_2 MKTAY IAKQR\n")).toEqual(want);
    expect(parseAny("2 4\na_name_longer_than_ten MKTA\nb MKTV\n")[0]).toEqual(R("a_name_longer_than_ten", "MKTA"));
  });

  it("refuses a file whose rows do not match its header", () => {
    expect(() => parseAny("2 10\nalpha     MKTAYI-KQR\nbeta      MKTAY\n")).toThrow(/Phylip.*do not add up/);
    expect(() => parseAny("3 10\nalpha     MKTAYI-KQR\nbeta      MKTAYIAKQR\n")).toThrow(/Phylip/);
  });
});

describe("Phylip files that add up as both sequential and interleaved (ALI-V1-01)", () => {
  const AA = "ACDEFGHIKLMNPQRSTVWY";
  let seed = 5;
  const random = (n: number) => Array.from({ length: n }, () => AA[Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * 20)]).join("");
  const cut = (id: string, seq: string) => {
    const out = [id.padEnd(10) + seq.slice(0, 50)];
    for (let k = 50; k < seq.length; k += 60) out.push(seq.slice(k, k + 60));
    return out;
  };
  const write = (rows: Row[], layout: "sequential" | "interleaved", between = "") => {
    const parts = rows.map((r) => cut(r.id, r.seq));
    const groups = layout === "sequential" ? parts : parts[0].map((_, k) => parts.map((p) => p[k]));
    return `${rows.length} ${rows[0].seq.length}\n` + groups.map((g) => g.join("\n")).join("\n" + between) + "\n";
  };
  const make = (n: number, L: number, name: (i: number) => string) => Array.from({ length: n }, (_, i) => R(name(i), random(L)));
  const full = (i: number) => "ABCDEFGHI" + "JKLMNO"[i];

  it("refuses the file when nothing tells the two apart", () => {
    const rows = [R("Arabidopsi", random(110)), R("Zeamaysxyz", random(110))];
    for (const layout of ["sequential", "interleaved"] as const)
      expect(() => parseAny(write(rows, layout))).toThrow(/more than one way.*Nothing was loaded/);
  });

  it("uses the layout when only one reading fits it, and says so", () => {
    const three = make(3, 110, full); // 3 rows of 2 lines: a blank line falls between blocks or between records
    for (const layout of ["sequential", "interleaved"] as const) {
      const r = parseAnyChecked(write(three, layout, "\n"));
      expect(r.rows).toEqual(three);
    }
    // Lines of 60, 60 and 40: both readings add up, but only the right one cuts both rows alike.
    const two = make(2, 150, full), r = parseAnyChecked(write(two, "sequential"));
    expect(r.rows).toEqual(two);
    expect(r.warnings.map((w) => w.kind)).toEqual(["phylip-layout"]);
    const pair = make(2, 110, full), indented = write(pair, "interleaved").split("\n").map((l, i) => (i > 2 && l ? "           " + l : l)).join("\n");
    expect(parseAny(indented)).toEqual(pair);
  });

  it("refuses a file whose only fitting layout has uneven lines (ALI-V2-01)", () => {
    // Two sequential records, one cut at 40 and one at 60: read as interleaved, both rows get lines of 30, 40, 40, 60, 60.
    const [a, b] = make(2, 230, full);
    const wrap = (r: Row, w: number) => (r.id + r.seq).match(new RegExp(`.{1,${w}}`, "g"))!.join("\n");
    expect(() => parseAny(`2 230\n${wrap(a, 40)}\n${wrap(b, 60)}\n`)).toThrow(/more than one way.*Nothing was loaded/);
  });

  it("never returns wrong rows, and reads every file with shorter names", () => {
    for (const layout of ["sequential", "interleaved"] as const)
      for (const n of [2, 3, 4, 6])
        for (let L = 60; L <= 400; L += 1) {
          const short = make(n, L, (i) => "sp" + "abcdef"[i]);
          if (JSON.stringify(parseAny(write(short, layout))) !== JSON.stringify(short)) throw new Error(`short ${layout} ${n} x ${L}`);
          const long = make(n, L, full);
          let got: Row[] | null = null;
          try { got = parseAny(write(long, layout)); } catch (e) { expect((e as Error).message).toMatch(/more than one way/); }
          if (got && JSON.stringify(got) !== JSON.stringify(long)) throw new Error(`wrong rows: ${layout} ${n} x ${L}`);
        }
  });
});

describe("formats that cannot be read are refused by name (ALI-R1-06)", () => {
  const cases: [string, string][] = [
    ["# STOCKHOLM 1.0\nseqA  MKTAYI-KQR\n//", "Stockholm"],
    ["#NEXUS\nbegin data;\nmatrix\ns1 ACGT\n;end;", "NEXUS"],
    ["LOCUS       AB000001  10 bp\nORIGIN", "GenBank"],
    ["PileUp\n\n   MSF:   10  Type: P", "MSF"],
    [">P1;CRAB_ANAPL\nALPHA CRYSTALLIN\nMDIT*", "PIR"],
    ['{"tool":"something else"}', "JSON"],
    ["@read1\nACGT\n+\nIIII", "FASTQ"],
  ];
  for (const [text, name] of cases)
    it(name, () => expect(() => parseAny(text)).toThrow(new RegExp(name)));

  it("refuses text that is not a list of sequences", () => {
    expect(() => parseAny("Dear all, please find attached\nthe sequences")).toThrow(/not recognised/);
  });

  it("finds FASTA after leading text, and says so", () => {
    const r = parseAnyChecked("my notes > here\n>a\nMKTA\n");
    expect(r.rows).toEqual([R("a", "MKTA")]);
    expect(r.warnings[0].kind).toBe("skipped-lines");
  });
});

describe("Clustal files with a repeated name (ALI-R1-06)", () => {
  it("are refused, not welded into one double-length row", () => {
    const rows = [R("x", "MKTA"), R("x", "MKTV")];
    expect(repeatedIds(rows)).toEqual(["x"]);
    expect(() => parseClustal(toClustal(rows))).toThrow(/two rows named "x"/);
  });

  it("still opens Clustal files written before 0.2.0, with their # lines", () => {
    const old = "CLUSTAL W (1.81) multiple sequence alignment — MSA Alignment Workbench\n\n# engine: x\n# header\n\na    MVLS\nb    MV-S\n";
    expect(parseAny(old)).toEqual([R("a", "MVLS"), R("b", "MV-S")]);
  });
});
