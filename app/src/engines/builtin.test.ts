import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { alignWithBiomsa, biomsaProvenance, BIOMSA_VERSION, BIOMSA_DEFAULTS } from "./builtin";
import { EXAMPLE_GLOBINS } from "../examples";
import { parseFasta } from "../io/fasta";
import { identityMatrix } from "../analysis/identity";

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

describe("the bundled aligner is named and pinned (AW-5)", () => {
  it("declares the version that package.json actually installs", () => {
    expect(pkg.dependencies.biomsa.replace(/^[\^~]/, "")).toBe(BIOMSA_VERSION);
  });

  it("states its gap penalties in the provenance line, not just in the defaults", () => {
    expect(biomsaProvenance(true)).toContain("biomsa 0.3.3");
    expect(biomsaProvenance(true)).toContain("gapopen=-300");
    expect(biomsaProvenance(true)).toContain("gapextend=-11");
    expect(biomsaProvenance(false)).toContain("gapopen=-400");
    expect(biomsaProvenance(true)).toMatch(/github\.com\/ppillot\/biomsalign/);
  });

  it("uses the alphabet-appropriate penalties", () => {
    expect(BIOMSA_DEFAULTS.amino).not.toEqual(BIOMSA_DEFAULTS.nucleic);
  });
});

describe("known-answer alignment (AW-5/AW-17)", () => {
  /**
   * The optimal alignment of a sequence against itself-minus-a-contiguous-block is the
   * one that restores the deleted block as a single gap, under any affine gap cost where
   * opening costs more than extending. Hand-verifiable, and independent of the matrix.
   */
  it("restores a contiguous internal deletion as one gap", async () => {
    const full = "MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQ";
    const deleted = full.slice(0, 12) + full.slice(17); // drops SFVKS
    const [a, b] = await alignWithBiomsa([full, deleted], true);
    expect(a).toBe(full);
    expect(b).toBe("MKTAYIAKQRQI-----HFSRQLEERLGLIEVQ");
    expect(b.replace(/-/g, "")).toBe(deleted);
  });

  it("leaves identical sequences ungapped", async () => {
    const s = "MVLSPADKTNVKAAWGKVGAHAGEYGAEALERM";
    const out = await alignWithBiomsa([s, s, s], true);
    expect(out).toEqual([s, s, s]);
  });

  it("aligns a terminal extension flush rather than threading it through", async () => {
    const core = "MKTAYIAKQRQISFVKSHFSRQ";
    const extended = core + "WWWWWWWW";
    const [a, b] = await alignWithBiomsa([core, extended], true);
    expect(b).toBe(extended);
    expect(a).toBe(core + "--------");
  });

  it("aligns nucleotides with the nucleic penalties", async () => {
    const [a, b] = await alignWithBiomsa(["ACGTACGTACGTACGT", "ACGTACGTACGT"], false);
    expect(a.replace(/-/g, "")).toBe("ACGTACGTACGTACGT");
    expect(b.replace(/-/g, "")).toBe("ACGTACGTACGT");
    expect(a.length).toBe(b.length);
  });

  it("never changes a residue — only inserts gaps", async () => {
    const rows = parseFasta(EXAMPLE_GLOBINS);
    const out = await alignWithBiomsa(rows.map((r) => r.seq), true);
    out.forEach((s, i) => expect(s.replace(/-/g, "")).toBe(rows[i].seq));
  });
});

describe("globin fixture — which engine produced which number (AW-5)", () => {
  /**
   * The README's 88.0 % / 46.4 % / 27.7 % figures come from `msa-lite.html`'s own Gotoh
   * engine. `/app` aligns with biomsa, which agrees on the orthologue pair and differs on
   * the paralogue pairs. Both are pinned here so neither number can drift unnoticed, and
   * the README now says which engine produced which.
   */
  it("reproduces the identities /app actually reports on the bundled globin set", async () => {
    const rows = parseFasta(EXAMPLE_GLOBINS);
    const aligned = await alignWithBiomsa(rows.map((r) => r.seq), true);
    const pim = identityMatrix(aligned);
    const idx = (name: string) => rows.findIndex((r) => r.id.includes(name));

    expect(pim[idx("HBA_HUMAN")][idx("HBA_HORSE")]).toBeCloseTo(88.0, 1);
    expect(pim[idx("HBA_HUMAN")][idx("HBB_HUMAN")]).toBeCloseTo(43.6, 1);
    expect(pim[idx("HBA_HUMAN")][idx("MYG_HUMAN")]).toBeCloseTo(27.5, 1);
  });

  it("is deterministic across runs", async () => {
    const seqs = parseFasta(EXAMPLE_GLOBINS).map((r) => r.seq);
    const a = await alignWithBiomsa(seqs, true);
    const b = await alignWithBiomsa(seqs, true);
    expect(a).toEqual(b);
  });
});
