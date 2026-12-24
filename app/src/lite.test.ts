// @vitest-environment jsdom
/**
 * msa-lite.html beyond the smoke test: its parsers, numbers, structure mapping and legend
 * key, mostly by comparison with the full app's tested modules, since the two are meant to
 * agree wherever they do the same job.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { detectAlphabet, parseAnyChecked, toPhylip } from "./io/fasta";
import { PKA_SETS, PROPERTY_SCALES, isoelectricPoint, netCharge, windowedScale } from "./properties/scales";
import { consensusOf, compositionMatrix } from "./analysis/conservation";
import { setPngDpi } from "./render/svg";

let win: any;
let ev: (code: string) => any;
const $ = (s: string) => win.document.querySelector(s);
const status = () => $("#status").textContent;
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const load = (text: string): string => { win.__t = text; return ev('loadAny(__t,"t")'); };
const change = (s: string, value: string, type = "change") => { $(s).value = value; $(s).dispatchEvent(new win.Event(type)); };

beforeAll(async () => {
  const dom = new JSDOM(readFileSync(resolve(process.cwd(), "..", "msa-lite.html"), "utf8"),
    { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" });
  win = dom.window;
  ev = (code) => win.eval(code);
  await settle();
}, 30_000);
beforeEach(() => { win.fetch = vi.fn(async () => { throw new Error("no network in tests"); }); });

describe("reading files (ALI-R1-06, ALI-R1-19)", () => {
  const read = (text: string) => { win.__t = text; return ev("JSON.stringify(parseAny(__t).rows)"); };

  it("agrees with the full app on every format both read", () => {
    const rows = [{ id: "alpha", desc: "", seq: "MKTAYI-KQR" }, { id: "beta_2", desc: "", seq: "MKTAYIAKQR" }];
    for (const text of [
      ">n1 first\n1 MKTAYIAKQR 10\n11 MKTAYIAKQR 20\n>n2\nmktayi-kqr\n",
      "CLUSTAL W\n\na    MVLS\nb    MV-S\n     ** *\n\na    PADK\nb    PA-K\n",
      toPhylip(rows), "2 10\nalpha     MKTAY\nbeta_2    MKTAY\n\nI-KQR\nIAKQR\n", "MVLS\nMVLT\n",
    ]) expect(JSON.parse(read(text))).toEqual(parseAnyChecked(text).rows);
    expect(JSON.parse(read(">a\n1 MKTAYIAKQR 10"))[0].seq).toBe("MKTAYIAKQR");
  });

  it("refuses what it cannot read, by name, and leaves the data alone", () => {
    load(">a\nMK-A\n>b\nMKTA");
    for (const [text, name] of [["# STOCKHOLM 1.0\na MK", /Stockholm/], ["#NEXUS\nx", /NEXUS/],
      ["CLUSTAL\n\nx MKTA\nx MKTV\n", /two rows named "x"/], ["Dear all,\nhello there", /not recognised/], ['{"a":1}', /no sequences/]] as [string, RegExp][])
      expect(load(text)).toMatch(name);
    expect(ev("S.rows.length")).toBe(2);
  });

  it("treats Phylip files that add up two ways as the full app does (ALI-V1-01)", () => {
    const a = "MKTAYIAKQR".repeat(15), b = "GSHWLENDCV".repeat(15);
    const file = (L: number) => `2 ${L}\n` + [["Arabidopsi", a], ["Zeamaysxyz", b]].map(([id, s]) =>
      [id + s.slice(0, 50), s.slice(50, 110), s.slice(110, L)].filter(Boolean).join("\n")).join("\n") + "\n";
    load(">a\nMK-A\n>b\nMKTA");
    expect(load(file(110))).toMatch(/more than one way.*Nothing was loaded/);
    const wrap = (s: string, w: number) => s.match(new RegExp(`.{1,${w}}`, "g"))!.join("\n"); // cut unevenly (ALI-V2-01)
    expect(load(`2 230\n${wrap("Arabidopsi" + a + a.slice(0, 80), 40)}\n${wrap("Zeamaysxyz" + b + b.slice(0, 80), 60)}\n`)).toMatch(/more than one way/);
    expect(ev("S.rows.map(r=>r.id).join()")).toBe("a,b");
    expect(JSON.parse(read(file(150)))).toEqual([{ id: "Arabidopsi", desc: "", seq: a }, { id: "Zeamaysxyz", desc: "", seq: b }]);
    win.__t = file(150);
    expect(ev("parseAny(__t).warnings.join()")).toBe(parseAnyChecked(file(150)).warnings.map((w) => w.message).join());
  });

  it("tells protein from DNA as the full app does, short peptides included (ALI-V1-03)", () => {
    for (const [text, type] of [[">a\nARTKQTARKSTGG\n>b\nARTKQTARMSTGG", "protein"], [">a\nGACNNKNNKRYSWKMBDHVNNACGTTGCA", "dna"],
      [">a\n" + "ACGT".repeat(12) + "ACE", "dna"], [">a\n" + "ACGU".repeat(12) + "Ae", "protein"], [">a\nACGUACGU", "rna"]]) {
      load(text);
      expect(ev("S.alpha.type")).toBe(type);
      const app = detectAlphabet(parseAnyChecked(text).rows);
      expect(app.isProtein ? "protein" : app.ntType).toBe(type);
    }
  });

  it("scores a short peptide against twenty residues, not four bases (ALI-V1-03)", () => {
    load(">a\nARTKQTARKSTGG\n>b\nARTKQTARMSTGG"); // K and M once each: 1 bit of entropy, by hand
    expect(ev("S.ana.conservation[8]")).toBeCloseTo((Math.log2(20) - 1) / Math.log2(20), 6); // 0.769; as DNA it was 0.5
  });

  it("reads DNA with inosine (I) as protein: current rule, waiting on the owner (ALI-V3-01)", () => {
    load(">a\nATGGACCAYTGYACIGGAAA\n>b\nATGGACCAYTGYACIGGTAA");
    expect(ev("S.alpha.type")).toBe("protein");
    expect(ev("S.ana.symbols[17]")).toBe(":"); // the A/T column
    expect(ev("S.ana.conservation[17]")).toBeCloseTo((Math.log2(20) - 1) / Math.log2(20), 6); // 0.769
    change("#cType", "dna"); // the selector corrects it
    expect(ev("S.ana.symbols[17]")).toBe(" ");
    expect(ev("S.ana.conservation[17]")).toBeCloseTo(0.5, 6);
  });

  it("gives lowercase input the values of uppercase", () => {
    const charges = (seq: string) => { load(`>a\n${seq}\n>b\n${seq}`); change("#cOverlay", "charge"); return Array.from(ev("S.overlayVals[0]")); };
    const upper = charges("MKDEKRHL");
    expect(upper.filter((q) => q !== 0).length).toBe(6);
    expect(charges("mkdekrhl")).toEqual(upper);
    win.__s = "ATG" + "GCC".repeat(60) + "TAA";
    expect(ev("findORFs(__s.toLowerCase(),1,50)")).toEqual(ev("findORFs(__s,1,50)"));
    expect(ev("findORFs(__s,1,50).length")).toBeGreaterThan(0);
    expect(ev("gcWindow(__s.toLowerCase(),5)[50]")).toBe(ev("gcWindow(__s,5)[50]"));
  });
});

describe("numbers", () => {
  it("match the full app's pI, charge and smoothing (ALI-R1-08, ALI-R1-24)", () => {
    for (const seq of ["GAKDEHR", "SAKRHLD", "TKKCYEE", "MVHLTPEEKSAVTALWGKVNVDEVGGEALGR"])
      for (const set of Object.keys(PKA_SETS)) {
        win.__s = seq; win.__p = set;
        expect(ev("isoelectric(__s,__p)")).toBeCloseTo(isoelectricPoint(seq, PKA_SETS[set]), 9);
        expect(ev("netCharge(__s,7.4,__p)")).toBeCloseTo(netCharge(seq, 7.4, PKA_SETS[set]), 9);
      }
    for (const [id, scale] of Object.entries(PROPERTY_SCALES)) {
      load(">a\nMKTXAYIA\n>b\nMKTXAYIA");
      change("#cOverlay", id);
      expect(ev("S.view.win")).toBe(scale.defaultWindow);
      expect(Array.from(ev("S.overlayVals[0]"))).toEqual(Array.from(windowedScale("MKTXAYIA", scale.table, scale.defaultWindow)));
    }
  });

  it("agree on the consensus of gappy and tied columns (ALI-R1-23)", () => {
    const seqs = ["VMC-", "-MA-", "-MCK", "-KAK"];
    load(seqs.map((s, i) => `>s${i}\n${s}`).join("\n"));
    const c = consensusOf(compositionMatrix(seqs), true);
    expect(Array.from(ev("S.ana.consensus"))).toEqual(c.letters);
    expect(Array.from(ev("S.ana.consShare"))).toEqual(Array.from(c.support));
  });

  it("mark similarity only in columns without gaps, as Clustal does (ALI-V1-02)", async () => {
    // by hand: K all; S,T,A strong; C,S,A weak; W,G none; then K with a gap, and S,T with a gap
    load(">a\nKSCWKS\n>b\nKTSG-T\n>c\nKAAWK-");
    change("#cType", "protein"); // every letter here is also a nucleotide code
    expect(ev("S.ana.symbols")).toBe("*:.   ");
    expect($("#legendText").value).toMatch(/blank: neither, or a gap in the column/);
    expect(ev("toClustal(S.rows)").split("\n")[5]).toBe(" ".repeat(16) + "*:.   ");

    $("#bExample").click();
    $("#bAlign").click();
    await settle(200);
    expect(ev("S.rows.length")).toBe(5);
    const gapped = ev("[...S.ana.symbols].map((s,c)=>S.rows.some(r=>r.seq[c]==='-')?s:null).filter(s=>s!==null).join('')");
    expect(gapped).toBe(" ".repeat(17));
  });

  it("mark only identical columns in DNA and RNA, as Clustal does (ALI-V2-02)", () => {
    const symbols = () => ev("S.ana.symbols"), text = () => $("#legendText").value;
    // A and T share the amino-acid group STA, A and G the group SAG: neither means anything for bases.
    // Clustal 2.1 leaves such columns blank (Biopython's DNA example, opuntia.aln, columns 8 and 13).
    const dna = ">a\nATGCAGTTACGA\n>b\nTTGCGGTTACGA\n>c\nATGCAGTTACGA";
    load(dna);
    expect(ev("S.alpha.type")).toBe("dna");
    expect(symbols()).toBe(" *** *******");
    expect(ev("toClustal(S.rows)").split("\n")[5]).toBe(" ".repeat(16) + " *** *******");
    expect(text()).toMatch(/Symbols: \* the same base in every sequence; blank: any other column/);
    expect(text()).not.toMatch(/similar group/);
    expect($("#side").textContent).toMatch(/Conservation symbols \(\*\)/);
    // Corrected to protein, where the groups do apply, saved and reopened, and back.
    const saved = () => ev("(()=>{let t;const d=download;download=(n,x)=>{t=x};try{exportProject()}finally{download=d}return t})()");
    change("#cType", "protein");
    expect(symbols()).toBe(":***.*******");
    expect(text()).toMatch(/: a strongly similar group/);
    expect(load(saved())).toBe("");
    expect(symbols()).toBe(":***.*******");
    change("#cType", "dna");
    expect(load(saved())).toBe("");
    expect(symbols()).toBe(" *** *******");
    load(dna.replace(/T/g, "U"));
    expect(ev("S.alpha.type")).toBe("rna");
    expect(symbols()).toBe(" *** *******");
  });

  it("score columns in the aligner as the pair-by-pair definition does (ALI-R1-21)", () => {
    ev(`globalThis.__cmp=()=>{const pa=profileOf(["MK-W","MKAX","M--W"]),pb=profileOf(["MRA","LK-"]);
      const {table,mix,K}=columnScores(pa,pb,true);let worst=0;
      pa.cols.forEach((a,i)=>pb.cols.forEach((b,j)=>{let want=0;const na=a.n-a.gaps,nb=b.n-b.gaps;
        for(const x in a.counts)for(const y in b.counts)want+=a.counts[x]/na*b.counts[y]/nb*subScore(x,y,true);
        const got=mix[i].reduce((s,[k,f])=>s+f*table[j*K+k],0);worst=Math.max(worst,Math.abs(want-got));}));return worst}`);
    expect(ev("__cmp()")).toBeLessThan(1e-12);
  });
});

describe("unaligned rows (ALI-R1-12)", () => {
  it("keep their full length and get no column statistics until aligned", async () => {
    load(">a\nMKTA\n>b\nMKTAYIAKQRLLLL\n>c\nMKTAYIAKQRLL");
    expect(status()).toMatch(/not aligned/);
    expect(ev("S.map.len")).toBe(14);
    expect(ev("S.map.ungapped[1]")).toBe("MKTAYIAKQRLLLL");
    expect($("#msa").textContent).toMatch(/NOT ALIGNED/);
    expect($("#msa").textContent).not.toMatch(/consensus|conservation/);
    $("#mExport [data-x=csv]").click();
    expect($("#exportMsg").textContent).toMatch(/not aligned/);
    $("#bAlign").click();
    await settle(100);
    expect(status()).toMatch(/^Aligned 3/);
    expect($("#msa").textContent).toMatch(/consensus/);
  });

  it("say when alignment was only assumed, and record what made it (ALI-R1-14)", async () => {
    load(">a\nMKTA\n>b\nMKTV");
    expect(status()).toMatch(/no gaps: treated as already aligned/);
    expect(ev("csvHeader()")).toMatch(/engine: none; loaded with equal lengths/);
    load(">a\nMK-A\n>b\nMKTV");
    expect(ev("csvHeader()")).toMatch(/engine: loaded pre-aligned/);
    expect(ev("csvHeader()")).toMatch(/× occupancy/);
    $("#bAlign").click();
    await settle(100);
    expect(ev("csvHeader()")).toMatch(/engine: built-in progressive/);
    expect(ev("toClustal(S.rows)")).not.toMatch(/^#/m);
  });
});

describe("mapping a row onto a model (ALI-R1-05, ALI-R1-10)", () => {
  const CANONICAL = "MKTAYIAKQRQISFVK";
  const alphafold = async (url: string) => {
    if (url.includes("prediction")) return { ok: true, json: async () => [{ pdbUrl: "http://x/m.pdb", uniprotSequence: CANONICAL, entryId: "AF-T" }] };
    if (url.endsWith("m.pdb")) return { ok: true, text: async () => "MODEL" };
    throw new Error("unexpected " + url);
  };
  const fold = (seq: string) => ev(`foldSequence("sp|P12345|TEST","${seq}",()=>{})`);

  it("uses the offset of a fragment, and none for a construct the model does not contain", async () => {
    expect(ev(`modelOffset("${CANONICAL}","AYIAK")`)).toBe(3);
    expect(ev(`modelOffset("${CANONICAL}","GSHMTAYIAKQRQ")`)).toBeNull();
    win.fetch = vi.fn(alphafold);
    expect((await fold("AYIAK")).source).toBe("afdb");
  });

  it("does not take the canonical model for a tagged construct, and asks before sending it", async () => {
    win.fetch = vi.fn(alphafold);
    const p = fold("GSHMTAYIAKQRQ");
    p.catch(() => {});
    await settle();
    expect($("#mConsent").open).toBe(true);
    expect($("#consentBody").textContent).toMatch(/13 residues.*api\.esmatlas\.com/s);
    $("#bConsentNo").click();
    await expect(p).rejects.toThrow(/nothing was sent/);
    expect(win.fetch.mock.calls.some(([u]: [string]) => u.includes("esmatlas"))).toBe(false);
  });

  it("reads one chain and one alternate location", () => {
    const at = (alt: string, chain: string, x: string) => `ATOM      1  CA ${alt}ALA ${chain}   1    ${x.padStart(8)}   0.000   0.000`;
    win.__t = [at("A", "A", "1.000"), at("B", "A", "2.000"), at(" ", "B", "3.000")].join("\n");
    expect(Array.from(ev("caCoords(__t).get(1)"))).toEqual([1, 0, 0]);
  });

  it("discards a structure that arrives after new data", async () => {
    load(">sp|P12345|TEST\nMKTAYIAKQRQISFVK\n>b\nMKTAYIAKQRQISFVR");
    let answer!: () => void;
    ev("window.$3Dmol={createViewer:()=>({clear(){},addModel(){},setStyle(){},zoomTo(){},render(){}})}");
    win.fetch = vi.fn(async (u: string) => { if (u.includes("prediction")) await new Promise<void>((r) => (answer = r)); return alphafold(u); });
    $("#sFold").click();
    await settle();
    load(">phageX\nWWWWW\n>phageY\nWWWWC");
    answer();
    await settle();
    expect(ev("S.structure")).toBeNull();
    expect($("#sinfo").textContent).toMatch(/was discarded/);
  });
});

describe("legend key and figures (ALI-R1-07, ALI-R1-25)", () => {
  it("follows scheme, overlay and annotations, and is the same alone and on the figure", () => {
    load(">a\nMKDE-W\n>b\nMKDEAW");
    const text = () => $("#legendText").value;
    expect(text()).toMatch(/^Clustal residue colours \(fixed\): A, M, W \(light blue\); D, E \(magenta\); K \(red\)\./);
    change("#cScheme", "zappo");
    expect(text()).toMatch(/^Zappo: A, M \(pink\); D, E \(red\); K \(blue\); W \(orange\)\./);
    change("#cOverlay", "charge");
    ev("S.view.pH=11.5;computeOverlay();render()");
    expect(text()).toMatch(/^Side-chain charge at pH 11\.5, EMBOSS pKa set: −1 \(blue\) to 0 \(white\) to 1 \(red\)/);
    ev('addAnnotation(-1,0,1,"signal peptide","#e11d48");render()');
    expect(text()).toMatch(/Annotations: signal peptide \(crimson\)/);

    const key: string = ev("keySVG().svg").match(/<g class="legend-key".*<\/g>(?=<\/g><\/svg>)/s)![0];
    expect(ev("exportFigure().svg")).not.toContain("legend-key");
    $("#kFig").click();
    expect(ev("exportFigure().svg")).toContain(key);
  });

  it("gives no colours for unaligned sequences, which have none (ALI-V1-05)", () => {
    for (const scheme of ["conservation", "identity"]) {
      load(">a\nMKTAYIAKQR\n>b\nMKTAYL");
      expect(ev("S.aligned")).toBe(false);
      change("#cScheme", scheme);
      expect($("#legendText").value).toMatch(/^Residues not coloured: (no column has a conservation score|there is no consensus to compare them with)\.$/);
      expect(ev("exportFigure().svg")).not.toMatch(/rgb\(/);
      load(">a\nMKTAYIAKQR\n>b\nMKTAYLAKQR");
      change("#cScheme", scheme);
      expect($("#legendText").value).toMatch(/^Residues (coloured by column conservation|identical to the consensus)/);
      expect(ev("exportFigure().svg")).toMatch(/rgb\(/);
    }
  });

  it("exports on white, without the selection box, whatever the screen shows", () => {
    ev('document.documentElement.setAttribute("data-theme","dark");S.sel={row:-1,from:0,to:1};render()');
    expect($("#msa").innerHTML).toContain("#0f1319");
    expect($("#msa").innerHTML).toContain("stroke-dasharray");
    const { svg } = ev("exportFigure()");
    expect(svg).not.toMatch(/#0f1319|stroke-dasharray|rgba\(|var\(/);
    expect(new win.DOMParser().parseFromString(svg, "image/svg+xml").querySelector("parsererror")).toBeNull();
  });

  it("writes the same resolution chunk as the full app", () => {
    win.__b = new win.Uint8Array(40).fill(3);
    expect(Array.from(ev("setPngDpi(__b,300)"))).toEqual(Array.from(setPngDpi(new Uint8Array(40).fill(3), 300)));
  });
});

describe("controls", () => {
  it("keep a slider alive while it is dragged (ALI-R1-13)", async () => {
    load(">a\nMKL-E\n>b\nMKLIE");
    change("#cOverlay", "kd");
    for (const id of ["#cWin", "#lW", "#lH", "#cThresh"]) {
      const el = $(id);
      change(id, id === "#cThresh" ? "0.5" : "11", "input");
      await settle(30);
      expect($(id)).toBe(el);
    }
    expect(ev("S.view.win")).toBe(11);
    expect($("#winVal").textContent).toBe("11");
  });

  it("let the sequence type be corrected (ALI-R1-27)", () => {
    load(">a\nGAGAGS\n>b\nGAGAGA");
    expect($("#pAlpha").textContent).toMatch(/^DNA/);
    change("#cType", "protein");
    expect($("#pAlpha").textContent).toMatch(/^Protein/);
  });

  it("restore a project with its engine, and refuse a damaged one", async () => {
    load(">a\nMKA\n>b\nMKTA");
    $("#bAlign").click();
    await settle(100);
    let saved = "";
    ev("globalThis.__dl=download;download=(n,d)=>{globalThis.__saved=d}");
    ev("exportProject()");
    saved = ev("__saved");
    ev("download=__dl");
    load(">x\nMK-A\n>y\nMKTA");
    expect(load(saved)).toBe("");
    expect(ev("csvHeader()")).toMatch(/engine: built-in progressive/);
    expect(load('{"sequences":[{"id":1}]}')).toMatch(/sequence 1 is damaged/);
    expect(ev("S.rows.length")).toBe(2);
  });
});
