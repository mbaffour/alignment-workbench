// @vitest-environment jsdom
/**
 * The app itself, driven through its page: the state rules that no single module owns.
 * Engines and the network are stubbed; everything else is the real thing.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const engine = vi.hoisted(() => ({ align: vi.fn() }));
vi.mock("./engines/builtin", async (orig) => ({ ...(await orig<object>()), alignWithBiomsa: engine.align }));

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const status = () => $("#status").textContent!;
const settle = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const saved: { name: string; blob: Blob }[] = [];
const click = (s: string) => $(s).click();
const set = (s: string, value: string, event = "change") => {
  $<HTMLInputElement>(s).value = value;
  $(s).dispatchEvent(new Event(event));
};
function paste(text: string) {
  click("#bLoad");
  $<HTMLTextAreaElement>("#taSeq").value = text;
  click("#bLoadGo");
}
async function exported(kind: string): Promise<string> {
  saved.length = 0;
  click("#bExport");
  click(`[data-x=${kind}]`);
  await settle();
  click("#bExportClose");
  return saved.length ? await new Promise<string>((res) => {
    const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsText(saved[0].blob);
  }) : "";
}
const OLD = ">a\nMKTAYIAKQR\n>b\nMKTYIAKQR\n>c\nMKTAYIKQR";
const OLD_ALIGNED = ["MKTAYIAKQR", "MKT-YIAKQR", "MKTAYI-KQR"];
const NEW = ">phageX\nWWWWWCCCCC\n>phageY\nWWWWCCCCC\n>phageZ\nWWWWWCCCC";

beforeAll(async () => {
  const html = readFileSync("index.html", "utf8");
  document.body.innerHTML = html.slice(html.indexOf("<body>") + 6, html.indexOf("<script"));
  window.matchMedia = (() => ({ matches: false })) as never;
  URL.createObjectURL = (b) => { saved.push({ name: "", blob: b as Blob }); return "blob:x"; };
  URL.revokeObjectURL = () => {};
  HTMLAnchorElement.prototype.click = () => {};
  await import("./main");
});
beforeEach(() => {
  engine.align.mockReset().mockResolvedValue(OLD_ALIGNED);
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("no network in tests"))));
});

describe("loading new data while a job runs (ALI-R1-02)", () => {
  it("discards the late alignment instead of putting old residues under new names", async () => {
    let finish!: (rows: string[]) => void;
    engine.align.mockReturnValue(new Promise((r) => (finish = r)));
    paste(OLD);
    click("#bAlign");
    await settle();
    expect($("#bCancel").hidden).toBe(false);
    paste(NEW);
    expect(status()).toMatch(/was discarded/);
    finish(OLD_ALIGNED);
    await settle();
    expect(status()).not.toMatch(/^Aligned/);
    expect(await exported("fasta")).toBe(">phageX\nWWWWWCCCCC\n>phageY\nWWWWCCCCC\n>phageZ\nWWWWWCCCC\n");
    expect($<HTMLButtonElement>("#bAlign").disabled).toBe(false);
  });

  it("lets a job be cancelled", async () => {
    engine.align.mockReturnValue(new Promise(() => {}));
    paste(OLD);
    click("#bAlign");
    await settle();
    click("#bCancel");
    expect(status()).toMatch(/^Cancelled/);
    expect($("#bCancel").hidden).toBe(true);
  });
});

describe("unaligned sequences are not analysed as if aligned (ALI-R1-12)", () => {
  it("hides column statistics and refuses column exports until Align", async () => {
    paste(OLD);
    expect(status()).toMatch(/not aligned/);
    expect($("#side").textContent).not.toMatch(/Mean pairwise identity\s*\d/);
    expect($("#view").textContent).toMatch(/NOT ALIGNED/);
    expect($("#view").textContent).not.toMatch(/consensus/);
    for (const kind of ["csv", "pim", "clustal", "phylip"]) expect(await exported(kind)).toBe("");
    expect(status()).toMatch(/not aligned/);
    click("#sCompare");
    expect($("#sinfo").textContent).toMatch(/align the sequences first/);

    click("#bAlign");
    await settle();
    expect($("#side").textContent).toMatch(/Mean pairwise identity\s*\d/);
    expect(await exported("csv")).toMatch(/^1,1\.0000/m);
  });

  it("says so when alignment is only assumed", async () => {
    paste(">wt\nATGGCTAAA\n>mut\nATGCTAAAA");
    expect(status()).toMatch(/no gaps: treated as already aligned/);
    expect(await exported("csv")).toMatch(/engine: none; loaded with equal lengths and no gaps/);
    paste(">wt\nATGGCT-AA\n>mut\nATGCTAAAA");
    expect(status()).toMatch(/already aligned \(9 columns\)/);
  });
});

describe("remote engines (ALI-R1-10)", () => {
  // 500 sequences of about 850; one letter and narrow cells, so that jsdom has little to draw
  const big = Array.from({ length: 500 }, (_, i) => `>s${i}\n${"L".repeat(850 + (i % 7))}`).join("\n");

  it("are recommended but never selected for the user", () => {
    paste(OLD);
    set("#lW", "4", "input");
    paste(big);
    expect($<HTMLSelectElement>("#engine").value).toBe("wasm:kalign");
    expect($("#side").textContent).toMatch(/would send your sequences to EMBL-EBI/);
    set("#lW", "14", "input");
  }, 30_000);

  it("send nothing until the dialog is confirmed, and nothing when it is dismissed", async () => {
    localStorage.setItem("msa-workbench.ebi-email", "test@example.org");
    paste(OLD);
    set("#engine", "ebi:clustalo");
    click("#bAlign");
    await settle();
    expect($<HTMLDialogElement>("#mConsent").open).toBe(true);
    expect($("#consentBody").textContent).toMatch(/3 sequences, 28 residues.*www\.ebi\.ac\.uk.*test@example\.org/s);
    expect(fetch).not.toHaveBeenCalled();
    // Escape closes a native dialog without either button
    $("#mConsent").removeAttribute("open");
    $("#mConsent").dispatchEvent(new Event("close"));
    await settle();
    expect(status()).toMatch(/Nothing was sent/);
    expect(fetch).not.toHaveBeenCalled();

    click("#bAlign");
    await settle();
    click("#bConsentYes");
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("sliders survive their own events (ALI-R1-13)", () => {
  it("keeps the element, and redraws", async () => {
    paste(">a\nMKTA-IAKQR\n>b\nMKTAYIAKQR");
    set("#cOverlay", "kd");
    for (const [id, value] of [["#cWin", "15"], ["#lW", "20"], ["#lH", "20"]]) {
      const el = $(id), before = $("#view").innerHTML;
      set(id, value, "input");
      expect(el.isConnected).toBe(true);
      expect($(id)).toBe(el);
      await settle(30);
      expect($("#view").innerHTML).not.toBe(before);
    }
    expect($("#winv").textContent).toBe("15");
  });

  it("starts each scale at its own window (ALI-R1-24)", () => {
    set("#cOverlay", "hopp");
    expect($("#winv").textContent).toBe("7");
    set("#cOverlay", "volume");
    expect($("#winv").textContent).toBe("1");
  });
});

describe("projects (ALI-R1-14, ALI-R1-06)", () => {
  it("keep their engine through a save and reload, and load from the paste box", async () => {
    paste(OLD);
    click("#bAlign");
    await settle();
    const file = await exported("proj");
    paste(">x\nMKTA-\n>y\nMKTAY");
    expect(await exported("csv")).toMatch(/engine: loaded pre-aligned/);
    paste(file);
    expect(status()).toMatch(/^Project "pasted" loaded: 3 sequences, 10 columns/);
    const csv = await exported("csv");
    expect(csv).toMatch(/engine: biomsa 0\.3\.3/);
    expect(csv).toMatch(/gapopen=-300/);
  });

  it("leave the data alone when the file is damaged", async () => {
    paste(">x\nMKTA-\n>y\nMKTAY");
    const before = $("#view").innerHTML;
    paste('{"tool":"MSA Alignment Workbench","sequences":[{"id":"a"}]}');
    expect($("#loadMsg").textContent).toMatch(/sequence 1 is damaged/);
    expect($<HTMLDialogElement>("#mLoad").open).toBe(true);
    click("#bLoadCancel");
    expect($("#view").innerHTML).toBe(before);
  });
});

describe("messages, sequence type and legend", () => {
  it("shows import warnings in full in their own box (ALI-R1-15)", () => {
    paste(">a\nMKTAY1AKQR 10\n>a\nMKTAYIAKQR\n>b\nMKTAYIAKQ");
    expect($("#warn").hidden).toBe(false);
    expect($("#warn").textContent).toMatch(/Ignored 4 characters.*Duplicate sequence identifier: "a"/);
    click("#bWarnClose");
    expect($("#warn").hidden).toBe(true);
    expect($("#status").getAttribute("aria-live")).toBe("polite");
  });

  it("lets the detected type be corrected (ALI-R1-27)", () => {
    paste(">a\nGAGAGS\n>b\nGAGAGA");
    expect($("#pInfo").textContent).toMatch(/^DNA/);
    set("#cType", "protein");
    expect($("#pInfo").textContent).toMatch(/^Protein/);
    expect($("#side").textContent).toMatch(/background BLOSUM62/);
  });

  it("offers a legend text, a key file and a key on the figure that follow the settings (ALI-R1-07)", async () => {
    paste(">a\nMKDE-W\n>b\nMKDEAW");
    const text = () => $<HTMLTextAreaElement>("#legendText").value;
    expect(text()).toMatch(/Clustal residue colours \(fixed\).*D, E \(magenta\)/);
    set("#cScheme", "zappo");
    expect(text()).toMatch(/^Zappo:/);
    set("#cOverlay", "charge");
    set("#cPH", "11.5", "input");
    await settle(30);
    expect(text()).toMatch(/charge at pH 11\.5, EMBOSS pKa set/);
    const key = await exported("keysvg");
    expect(key).toMatch(/charge at pH 11\.5/);
    expect(await exported("svg")).not.toContain("legend-key");
    $("#kFig").click();
    const inner = key.match(/<g class="legend-key".*<\/g>(?=<\/g><\/svg>)/s)![0];
    expect(await exported("svg")).toContain(inner);
  });
});

describe("phone layout (ALI-R1-16)", () => {
  // jsdom does no layout, so this only guards the rules; the result was checked in Chromium.
  for (const file of ["index.html", "../msa-lite.html"])
    it(`${file}: the page scrolls, and the 3D panel is a sheet with its own scroll`, () => {
      const css = readFileSync(file, "utf8").match(/@media \(max-width:640px\)\{[\s\S]*?\n\}/)![0];
      expect(css).toMatch(/body\{overflow:auto\}/);
      expect(css).toMatch(/#struct\.on\{position:fixed;[^}]*max-height:78vh;overflow:auto/);
      expect(css).toMatch(/#side\{display:none/);
      expect(css).toMatch(/body\.side-open #side\{display:block\}/);
    });
});

describe("a large alignment (ALI-R1-22)", () => {
  it("is exported whole, at once, while the screen is still being drawn", async () => {
    const seq = "MKTAYIAKQR".repeat(21);
    paste(Array.from({ length: 101 }, (_, i) => `>row${i}\n${seq}`).join("\n"));
    const names = (root: ParentNode) => [...root.querySelectorAll("text[text-anchor=end]")].filter((t) => /^row/.test(t.textContent!)).length;
    expect(names($("#view"))).toBeLessThan(101);
    const file = new DOMParser().parseFromString(await exported("svg"), "image/svg+xml");
    expect(names(file)).toBe(101);
  });
});
