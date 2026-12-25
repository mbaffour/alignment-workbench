// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StructurePanel, SupersededError } from "./panel";
import { CoordMap } from "../coords/coordmap";

const viewer = vi.hoisted(() => ({ models: [] as string[], clear() { this.models = []; }, addModel(t: string) { this.models.push(t); },
  setStyle() {}, zoomTo() {}, render() {}, resize() {} }));
vi.mock("3dmol/build/3Dmol-min.js", () => ({ default: { createViewer: () => viewer } }));

const map = new CoordMap(["MKTAYIAKQR", "MKTAYIAKQR"]);
const cons = new Float32Array(10).fill(NaN); // an unscored alignment must still paint
let reply: (() => void)[];
beforeEach(() => {
  reply = [];
  viewer.models = [];
  // Every request waits until the test lets it go. No AlphaFold entry exists, so ESMFold is asked.
  vi.stubGlobal("fetch", vi.fn((url: string) => new Promise((res) => reply.push(() => res(
    url.includes("esmatlas") ? new Response("ATOM      1  CA  MET A   1       0.000   0.000   0.000  1.00  0.90           C") : new Response("{}", { status: 404 })
  )))));
});
afterEach(() => vi.unstubAllGlobals());
const release = async () => { while (reply.length) { reply.shift()!(); await new Promise((r) => setTimeout(r)); } };

describe("a structure that arrives after its alignment is gone (ALI-R1-02)", () => {
  it("is discarded, not drawn under the new data", async () => {
    const p = new StructurePanel(document.createElement("div"));
    p.consent = () => true;
    let outcome: unknown;
    const done = p.show(0, "old", "MKTAYIAKQR", cons, map).catch((e) => (outcome = e));
    await vi.waitFor(() => expect(reply.length).toBeGreaterThan(0));
    p.clear();
    await release();
    await done;
    expect(outcome).toBeInstanceOf(SupersededError);
    expect(p.primary).toBeNull();
    expect(viewer.models).toEqual([]);
  });

  it("never goes on to ask for, or send, the old sequence", async () => {
    const p = new StructurePanel(document.createElement("div"));
    const consent = vi.fn(() => true);
    p.consent = consent;
    const done = p.show(0, "old", "MKTAYIAKQR", cons, map).catch(() => {});
    await vi.waitFor(() => expect(reply.length).toBeGreaterThan(0));
    p.clear();
    await release();
    await done;
    expect(consent).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes("esmatlas"))).toBe(false);
  });

  it("draws normally when nothing changed", async () => {
    const p = new StructurePanel(document.createElement("div"));
    p.consent = () => true;
    const done = p.show(1, "old", "MKTAYIAKQR", cons, map);
    await vi.waitFor(() => expect(reply.length).toBeGreaterThan(0));
    await release();
    expect((await done).row).toBe(1);
    expect(viewer.models).toHaveLength(1);
  });
});
