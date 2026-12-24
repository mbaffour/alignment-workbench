import { describe, it, expect } from "vitest";
import {
  PKA_SETS, residueCharge, netCharge, isoelectricPoint,
  KYTE_DOOLITTLE, EISENBERG, HOPP_WOODS, VOLUME, GRANTHAM_POLARITY,
  windowedScale, hydrophobicMoment, gravy,
  gcWeight, gcContent, translate, reverseComplement, codonTable, PROPERTY_SCALES,
} from "./scales";

const HBA_HUMAN =
  "MVLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHFDLSHGSAQVKGHGKKVADALTNAVAHVDDMPNAL" +
  "SALSDLHAHKLRVDPVNFKLLSHCLLVTLAAHLPAEFTPAVHASLDKFLASVSTVLTSKYR";

describe("charge — Henderson–Hasselbalch", () => {
  const emboss = PKA_SETS.EMBOSS;

  it("gives the textbook charges at physiological pH", () => {
    expect(residueCharge("D", 7.4, emboss)).toBeCloseTo(-1.0, 2);
    expect(residueCharge("E", 7.4, emboss)).toBeCloseTo(-1.0, 2);
    expect(residueCharge("K", 7.4, emboss)).toBeCloseTo(1.0, 2);
    expect(residueCharge("R", 7.4, emboss)).toBeCloseTo(1.0, 2);
  });

  it("shows histidine only ~11% protonated at pH 7.4 — the classic buffering detail", () => {
    expect(residueCharge("H", 7.4, emboss)).toBeCloseTo(0.112, 3);
  });

  it("gives neutral residues exactly zero", () => {
    for (const r of ["A", "G", "L", "V", "F", "W", "S", "T", "N", "Q", "P", "M", "I"])
      expect(residueCharge(r, 7.4, emboss)).toBe(0);
  });

  it("is exactly half-charged at the pKa itself", () => {
    expect(residueCharge("H", emboss.H, emboss)).toBeCloseTo(0.5, 6);
    expect(residueCharge("D", emboss.D, emboss)).toBeCloseTo(-0.5, 6);
  });

  it("flips a residue's charge as pH crosses its pKa", () => {
    expect(residueCharge("H", 3, emboss)).toBeGreaterThan(0.99); // protonated
    expect(residueCharge("H", 11, emboss)).toBeLessThan(0.01);   // deprotonated
    expect(residueCharge("D", 1, emboss)).toBeGreaterThan(-0.01); // neutral acid
    expect(residueCharge("D", 11, emboss)).toBeLessThan(-0.99);   // fully ionised
  });

  it("net charge decreases monotonically as pH rises", () => {
    let prev = Infinity;
    for (let pH = 0; pH <= 14; pH += 0.5) {
      const q = netCharge(HBA_HUMAN, pH, emboss);
      expect(q).toBeLessThan(prev);
      prev = q;
    }
  });
});

describe("isoelectric point", () => {
  it("puts α-globin in the basic range, as its Lys/Arg content implies", () => {
    const pI = isoelectricPoint(HBA_HUMAN, PKA_SETS.EMBOSS);
    expect(pI).toBeGreaterThan(8);
    expect(pI).toBeLessThan(10);
  });

  it("returns the pH at which net charge is zero, by construction", () => {
    for (const setName of Object.keys(PKA_SETS)) {
      const set = PKA_SETS[setName];
      const pI = isoelectricPoint(HBA_HUMAN, set);
      expect(Math.abs(netCharge(HBA_HUMAN, pI, set))).toBeLessThan(0.01);
    }
  });

  it("differs between pKa sets — which is why the active set is always named", () => {
    const a = isoelectricPoint(HBA_HUMAN, PKA_SETS.EMBOSS);
    const b = isoelectricPoint(HBA_HUMAN, PKA_SETS.Bjellqvist);
    expect(a).not.toBeCloseTo(b, 3);
  });

  it("is strongly acidic for a poly-glutamate and basic for a poly-lysine", () => {
    expect(isoelectricPoint("EEEEEEEEEE", PKA_SETS.EMBOSS)).toBeLessThan(4.5);
    expect(isoelectricPoint("KKKKKKKKKK", PKA_SETS.EMBOSS)).toBeGreaterThan(10);
  });
});

describe("hydrophobicity scales", () => {
  it("covers all 20 residues in every numeric scale", () => {
    const aa = "ACDEFGHIKLMNPQRSTVWY".split("");
    for (const table of [KYTE_DOOLITTLE, EISENBERG, HOPP_WOODS, VOLUME, GRANTHAM_POLARITY])
      for (const r of aa) expect(table[r]).toBeDefined();
  });

  it("ranks Ile most hydrophobic and Arg least on Kyte–Doolittle", () => {
    const sorted = Object.entries(KYTE_DOOLITTLE).sort((a, b) => b[1] - a[1]);
    expect(sorted[0][0]).toBe("I");
    expect(sorted[sorted.length - 1][0]).toBe("R");
  });

  it("has Hopp–Woods running opposite to Kyte–Doolittle (it measures hydrophilicity)", () => {
    // Arg: most hydrophilic on Hopp-Woods, least hydrophobic on KD
    expect(HOPP_WOODS.R).toBeGreaterThan(HOPP_WOODS.I);
    expect(KYTE_DOOLITTLE.R).toBeLessThan(KYTE_DOOLITTLE.I);
  });

  it("orders residue volumes Gly < Ala < ... < Trp", () => {
    expect(VOLUME.G).toBeLessThan(VOLUME.A);
    expect(VOLUME.A).toBeLessThan(VOLUME.L);
    expect(VOLUME.W).toBe(Math.max(...Object.values(VOLUME)));
  });

  it("computes GRAVY as the mean hydropathy", () => {
    expect(gravy("IIII")).toBeCloseTo(4.5, 6);
    expect(gravy("RRRR")).toBeCloseTo(-4.5, 6);
    expect(gravy(HBA_HUMAN)).toBeGreaterThan(-1);
    expect(gravy(HBA_HUMAN)).toBeLessThan(1); // globins are soluble, not membrane proteins
  });
});

describe("windowed smoothing", () => {
  it("returns the raw values with a window of 1", () => {
    const w = windowedScale("IVL", KYTE_DOOLITTLE, 1);
    expect(w[0]).toBeCloseTo(4.5); expect(w[1]).toBeCloseTo(4.2); expect(w[2]).toBeCloseTo(3.8);
  });

  it("averages over the window and clips at the ends without zero-padding", () => {
    const w = windowedScale("IVL", KYTE_DOOLITTLE, 3);
    expect(w[0]).toBeCloseTo((4.5 + 4.2) / 2, 6);        // only 2 residues available
    expect(w[1]).toBeCloseTo((4.5 + 4.2 + 3.8) / 3, 6);
    // zero-padding would have dragged the ends toward 0 — assert it did not
    expect(w[0]).toBeGreaterThan(3);
  });

  it("flags a hydrophobic stretch above the transmembrane threshold", () => {
    const tm = "IIIIILLLLLVVVVVFFFFF";
    const w = windowedScale(tm, KYTE_DOOLITTLE, 9);
    expect(Math.max(...Array.from(w))).toBeGreaterThan(1.6); // KD > 1.6 suggests a TM span
  });

  it("ignores unknown characters rather than treating them as zero", () => {
    expect(windowedScale("IXI", KYTE_DOOLITTLE, 3)[1]).toBeCloseTo(4.5, 6);
  });
});

describe("hydrophobic moment", () => {
  it("is high for an idealised amphipathic helix and low for a uniform one", () => {
    // alternating polar/apolar on the ~3.6-residue helical period
    const amphipathic = "LKKLLKKLLKKLLKKL";
    const uniform = "LLLLLLLLLLLLLLLL";
    expect(hydrophobicMoment(amphipathic)).toBeGreaterThan(hydrophobicMoment(uniform));
  });

  it("is ~0 for a perfectly uniform sequence", () => {
    expect(hydrophobicMoment("AAAAAAAAAAAA")).toBeLessThan(0.2);
  });
});

describe("nucleotide properties", () => {
  it("weights GC bases and ambiguity codes fractionally", () => {
    expect(gcWeight("G")).toBe(1); expect(gcWeight("C")).toBe(1);
    expect(gcWeight("A")).toBe(0); expect(gcWeight("T")).toBe(0);
    expect(gcWeight("S")).toBe(1); expect(gcWeight("W")).toBe(0);
    expect(gcWeight("N")).toBe(0.5);
    expect(gcWeight("B")).toBeCloseTo(2 / 3, 6);
    expect(gcWeight("Z")).toBeNull();
  });

  it("computes GC content correctly", () => {
    expect(gcContent("GCGC", 4)[0]).toBeCloseTo(1, 6);
    expect(gcContent("ATAT", 4)[0]).toBeCloseTo(0, 6);
    // the window is CENTRED and clipped, so index 0 of "GCAT" (window 4, half 2) sees
    // only "GCA" → 2/3. The midpoint sees the whole string and gives 0.5.
    expect(gcContent("GCAT", 4)[0]).toBeCloseTo(2 / 3, 6);
    expect(gcContent("GCAT", 9)[1]).toBeCloseTo(0.5, 6);
  });

  it("translates the haemoglobin-β CDS to the real protein", () => {
    // the definitive cross-check: codon table + frame + translation must all be right together
    const cds = "ATGGTGCATCTGACTCCTGAGGAGAAGTCTGCCGTTACTGCCCTGTGGGGCAAGGTGAACGTGGATGAAGTTGGTGGTGAGGCCCTGGGCAGG";
    expect(translate(cds, 0, 1)).toBe("MVHLTPEEKSAVTALWGKVNVDEVGGEALGR");
  });

  it("honours alternative genetic codes", () => {
    // in the vertebrate mitochondrial code TGA is Trp, not a stop
    expect(translate("TGA", 0, 1)).toBe("*");
    expect(translate("TGA", 0, 2)).toBe("W");
    expect(codonTable(2)["AGA"]).toBe("*"); // and AGA becomes a stop
    expect(codonTable(1)["AGA"]).toBe("R");
  });

  it("shifts the reading frame correctly", () => {
    expect(translate("GGATGAAA", 1, 1)).toBe("GTK".slice(0, 0) + translate("GATGAAA".slice(0, 6), 0, 1));
    expect(translate("ATGAAA", 0, 1)).toBe("MK");
    expect(translate("ATGAAA", 1, 1)).toBe("*"); // TGA
  });

  it("reverse-complements including ambiguity codes", () => {
    expect(reverseComplement("ATGC")).toBe("GCAT");
    expect(reverseComplement("AAGCTT")).toBe("AAGCTT"); // HindIII site is palindromic
    expect(reverseComplement("RYN")).toBe("NRY");
  });
});

describe("scale registry", () => {
  it("declares signedness so the colour pipeline picks the right colormap", () => {
    expect(PROPERTY_SCALES.kd.signed).toBe(true);       // diverging, anchored at 0
    expect(PROPERTY_SCALES.volume.signed).toBe(false);  // sequential
  });

  it("gives every scale a sane min/max matching its table", () => {
    for (const s of Object.values(PROPERTY_SCALES)) {
      const vals = Object.values(s.table);
      expect(s.min).toBeCloseTo(Math.min(...vals), 2);
      expect(s.max).toBeCloseTo(Math.max(...vals), 2);
    }
  });
});

describe("Bjellqvist set against Biopython (ALI-R1-08)", () => {
  // Bio.SeqUtils.IsoelectricPoint, Biopython 1.85: pi() and charge_at_pH(7.4). Between them the
  // sequences start with every residue that has its own N-terminal value, start with some that
  // do not, and end in D, E and neither.
  const HBB = "MVHLTPEEKSAVTALWGKVNVDEVGGEALGRLLVVYPWTQRFFESFGDLSTPDAVMGNPKVKAHGKKVLGAFSDGLAHLDN" +
    "LKGTFATLSELHCDKLHVDPENFRLLGNVLVCVLAHHFGKEFTPPVQAAYQKVVAGVANALAHKYH";
  const MYG = "MGLSDGEWQLVLNVWGKVEADIPGHGQEVLIRLFKGHPETLEKFDKFKHLKSEDEMKASEDLKKHGATVLTALGGILKKKG" +
    "HHEAEIKPLAQSHATKHKIPVKYLEFISECIIQVLQSKHPGDFGADAQGAMNKALELFRKDMASNYKELGFQG";
  const ref: [string, number, number][] = [
    [HBA_HUMAN, 8.7169, 1.5996], [HBB, 6.7445, -1.4575], [MYG, 7.1369, -0.4459],
    ["GAKDEHR", 6.752, -0.4069], ["SAKRHLD", 8.4882, 0.289], ["TKKCYEE", 5.9512, -0.8193],
    ["WHKRAG", 11.0008, 1.5915], ["INGAR", 9.75, 0.5574], ["EAAKLVF", 6.1007, -0.3351], ["AKLVFM", 8.7951, 0.6053],
    ["VAKDEHKG", 6.7216, -0.4437],
  ];
  it("gives the same pI and net charge", () => {
    for (const [seq, pI, q] of ref) {
      expect(Math.abs(isoelectricPoint(seq, PKA_SETS.Bjellqvist) - pI)).toBeLessThan(0.01);
      expect(netCharge(seq, 7.4, PKA_SETS.Bjellqvist)).toBeCloseTo(q, 3);
    }
    // Biopython's pI search does not go below 4.05, so only the charge can be compared here.
    expect(netCharge("PEPTIDE", 7.4, PKA_SETS.Bjellqvist)).toBeCloseTo(-3.0939, 3);
  });
  it("leaves the default set alone", () => {
    expect(PKA_SETS.EMBOSS.ntermBy).toBeUndefined();
    expect(isoelectricPoint("AAAAA", PKA_SETS.EMBOSS)).toBeCloseTo(6.1, 3);
  });
});

describe("residues without a value (ALI-R1-24)", () => {
  it("are NaN, not 0, when nothing in the window has one", () => {
    expect(windowedScale("X", VOLUME, 1)[0]).toBeNaN();
    expect(windowedScale("XXXG", VOLUME, 3)[0]).toBeNaN();
    expect(windowedScale("XXXG", VOLUME, 3)[2]).toBeCloseTo(60.1);
    expect(gcContent("--", 5)[0]).toBeNaN();
  });
});
