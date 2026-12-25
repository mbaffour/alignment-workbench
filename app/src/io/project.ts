/**
 * Reading a saved project (.msaproj.json).
 *
 * Everything is checked before any of it reaches the app, so a damaged or foreign file
 * leaves the data on screen alone. Files from msa-lite.html are accepted too; settings the
 * two do not share are left at their defaults.
 */
import type { Row } from "./fasta";
import { detectAlphabet } from "./fasta";

export interface Project<V> {
  rows: Row[];
  isProtein: boolean;
  ntType: "dna" | "rna";
  aligned: boolean;
  /** equal lengths with no gaps, taken as aligned without evidence */
  assumed: boolean;
  engine: string | null;
  /** the engine's parameters, as written into export headers */
  engineDetail: string | null;
  name: string;
  view: V;
}

/** Numeric view settings and the range their controls allow. */
const RANGES: Record<string, [number, number]> = {
  pH: [0, 14], window: [1, 25], gcWindow: [5, 101], cellW: [4, 30], cellH: [6, 34], wrap: [0, 1000], frame: [0, 2],
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const looksLikeProject = (text: string): boolean => /^\uFEFF?\s*\{/.test(text);

export function parseProject<V extends object>(
  text: string,
  defaults: V,
  allowed: Record<string, (isProtein: boolean) => readonly string[]> = {}
): Project<V> {
  let p: unknown;
  try { p = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new Error("the file is not complete JSON."); }
  if (!isObject(p) || !Array.isArray(p.sequences) || !p.sequences.length)
    throw new Error("it is not a project saved by this tool (it has no sequences).");
  if (typeof p.schemaVersion === "number" && p.schemaVersion > 1)
    throw new Error(`it was saved by a newer version of this tool (schema ${p.schemaVersion}).`);

  const rows = p.sequences.map((r: unknown, i): Row => {
    if (!isObject(r) || typeof r.id !== "string" || typeof r.seq !== "string" || !/^[A-Za-z.\-~* ]*$/.test(r.seq))
      throw new Error(`sequence ${i + 1} is damaged.`);
    return { id: r.id, desc: typeof r.desc === "string" ? r.desc : "", seq: r.seq };
  });

  const guess = detectAlphabet(rows);
  const alphabet = p.alphabet; // msa-lite's field
  const isProtein = typeof p.isProtein === "boolean" ? p.isProtein
    : typeof alphabet === "string" ? alphabet === "protein" : guess.isProtein;
  const nt = p.ntType ?? alphabet;
  const ntType = nt === "rna" || nt === "dna" ? nt : guess.ntType;

  const view = { ...defaults } as Record<string, unknown>;
  const saved = isObject(p.view) ? p.view : {};
  for (const k of Object.keys(view)) {
    const v = saved[k];
    if (typeof v !== typeof view[k]) continue;
    if (typeof v === "number" && !(Number.isFinite(v) && (!RANGES[k] || (v >= RANGES[k][0] && v <= RANGES[k][1])))) continue;
    if (allowed[k] && !allowed[k](isProtein).includes(v as string)) continue;
    view[k] = v;
  }

  const text1 = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim() : null);
  return {
    rows, isProtein, ntType, view: view as V,
    aligned: p.aligned === true && new Set(rows.map((r) => r.seq.length)).size === 1,
    assumed: p.alignmentAssumed === true,
    engine: text1(p.engine),
    engineDetail: text1(p.engineDetail),
    name: text1(p.name) ?? text1(p.sourceName) ?? "project",
  };
}
