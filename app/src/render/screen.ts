/**
 * Putting a large figure on screen without drawing all of it at once (ALI-R1-22).
 *
 * The browser's own text layout is most of the cost of a redraw, so the rows in view are drawn
 * first, rows scrolled to are drawn as they appear, and the rest follow while nothing else is
 * happening. Every row comes from the function an export uses, so this only decides when a row
 * is drawn, not how; within a few seconds the page holds the whole figure.
 */
import type { DeferredRows } from "./svg";

/** Residues above which rows are deferred; smaller figures are drawn at once. */
export const DEFER_ABOVE = 20_000;
const MARGIN = 120; // figure units drawn above and below what is visible
const IDLE_MS = 250, STEP_MS = 30, STEP_RESIDUES = 8000;

let stop = () => {};
/** Forget the figure on screen; call before replacing it. */
export const endDeferredRows = () => stop();

export function drawRowsInView(view: HTMLElement, rows: DeferredRows): void {
  stop();
  const svg = view.querySelector("svg")!, holder = svg.querySelector(".rows")!;
  const waiting = new Set(Array.from({ length: rows.count }, (_, i) => i));
  let timer: ReturnType<typeof setTimeout>;

  // Rows go into the page in reading order, whatever order they are drawn in: text copied from
  // the figure follows the page (ALI-V2-03). `runs` has the first element of each run of rows
  // drawn together, by the index of its first row; no row still to be drawn lies inside a run.
  const runs = new Map<number, Element>();
  const drawRun = (run: number[]) => {
    const later = [...runs.keys()].filter((i) => i > run[0]);
    const next = later.length ? runs.get(Math.min(...later))! : null;
    const before = next ? next.previousElementSibling : holder.lastElementChild;
    const markup = run.map(rows.draw).join("");
    if (next) next.insertAdjacentHTML("beforebegin", markup);
    else holder.insertAdjacentHTML("beforeend", markup);
    runs.set(run[0], before ? before.nextElementSibling! : holder.firstElementChild!);
  };
  /** `which` is in ascending order, as `waiting` is. */
  const draw = (which: number[]) => {
    if (!which.length) return;
    for (const i of which) waiting.delete(i);
    for (let from = 0, k = 1; k <= which.length; k++)
      if (which[k] !== which[k - 1] + 1) { drawRun(which.slice(from, k)); from = k; }
    if (!waiting.size) stop();
  };
  const inView = () => {
    const f = svg.getBoundingClientRect(), v = view.getBoundingClientRect();
    const top = Math.max(v.top, 0) - f.top - MARGIN; // on a phone the page scrolls, not the view
    const bottom = Math.min(v.bottom, innerHeight) - f.top + MARGIN;
    draw([...waiting].filter((i) => rows.y(i) < bottom && rows.y(i) + rows.height > top));
  };
  const rest = () => {
    draw([...waiting].slice(0, Math.ceil(STEP_RESIDUES / rows.columns)));
    if (waiting.size) timer = setTimeout(rest, STEP_MS);
  };
  const all = () => draw([...waiting]);

  const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(inView);
  stop = () => {
    clearTimeout(timer);
    resized?.disconnect();
    document.removeEventListener("scroll", inView, true);
    window.removeEventListener("resize", inView);
    window.removeEventListener("beforeprint", all);
    stop = () => {};
  };
  document.addEventListener("scroll", inView, { capture: true, passive: true });
  window.addEventListener("resize", inView);
  window.addEventListener("beforeprint", all);
  timer = setTimeout(rest, IDLE_MS);
  inView();
  if (waiting.size) resized?.observe(view);
}
