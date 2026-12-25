// @vitest-environment jsdom
/** Large figures are drawn row by row on screen; what ends up there, and every export, is the whole figure. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawRowsInView, endDeferredRows } from "./screen";
import { alignmentToSVG, type SvgOptions } from "./svg";

const AA = "ACDEFGHIKLMNPQRSTVWY";
const rows = Array.from({ length: 200 }, (_, r) => ({
  id: `s${r}`, seq: Array.from({ length: 30 }, (_, c) => ((r + c) % 11 ? AA[(r * 7 + c * 3) % 20] : "-")).join(""),
}));
const options: SvgOptions = { isProtein: true, conservation: new Float32Array(30).fill(0.5), wrap: 20 };

/** A view 400 px high whose content has been scrolled by `scrolled`. */
function mount(o: SvgOptions = options) {
  document.body.innerHTML = `<div id="view"></div>`;
  const view = document.querySelector<HTMLElement>("#view")!, fig = alignmentToSVG(rows, { ...o, deferRows: true });
  const place = { scrolled: 0 };
  view.innerHTML = fig.svg.slice(fig.svg.indexOf("<svg"));
  view.getBoundingClientRect = () => ({ top: 0, bottom: 400 }) as DOMRect;
  view.querySelector("svg")!.getBoundingClientRect = () => ({ top: -place.scrolled }) as DOMRect;
  drawRowsInView(view, fig.rows);
  const names = () => [...view.querySelectorAll(".rows > text[text-anchor=end]")].map((t) => t.textContent!);
  return { view, place, names };
}
const elements = (root: ParentNode) => [...root.querySelectorAll("rect,text")].map((e) => e.outerHTML).sort();

afterEach(() => { endDeferredRows(); vi.useRealTimers(); });

describe("large figures on screen (ALI-R1-22)", () => {
  it("draw the rows in view first, others when scrolled to, and the rest when idle", () => {
    vi.useFakeTimers();
    const { view, place, names } = mount();
    expect(names()).toContain("s0");
    expect(names().length).toBeLessThan(40);
    place.scrolled = 2000;
    view.dispatchEvent(new Event("scroll"));
    expect(names()).toContain("s125");
    expect(names()).not.toContain("s199");
    vi.runAllTimers();
    expect(names()).toHaveLength(400); // 200 rows in each of two blocks
    const whole = document.createElement("div");
    whole.innerHTML = alignmentToSVG(rows, options).svg;
    expect(elements(view)).toEqual(elements(whole));
  });

  it("keep the rows in reading order in the page, so that copied text is in order (ALI-V2-03)", () => {
    vi.useFakeTimers();
    const { view, place, names } = mount();
    for (const at of [2400, 1100, 2600, 1300]) {
      place.scrolled = at;
      view.dispatchEvent(new Event("scroll"));
    }
    const numbers = () => names().map((n) => +n.slice(1));
    expect(numbers().length).toBeLessThan(200); // all in the first block, with rows still missing between them
    expect(numbers()).toEqual([...numbers()].sort((a, b) => a - b));
    vi.runAllTimers();
    const whole = document.createElement("div");
    whole.innerHTML = alignmentToSVG(rows, options).svg;
    const inOrder = (root: ParentNode) => [...root.querySelectorAll("text[text-anchor=end]")].map((t) => t.textContent);
    expect(inOrder(view)).toEqual(inOrder(whole));
  });

  it("stop when the figure is replaced", () => {
    vi.useFakeTimers();
    const { names } = mount();
    const drawn = names().length;
    endDeferredRows();
    vi.runAllTimers();
    document.dispatchEvent(new Event("scroll"));
    expect(names()).toHaveLength(drawn);
  });

  it("are complete before printing", () => {
    const { names } = mount();
    window.dispatchEvent(new Event("beforeprint"));
    expect(names()).toHaveLength(400);
  });
});
