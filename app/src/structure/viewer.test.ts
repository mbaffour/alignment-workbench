// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// jsdom's import.meta.url is an http: URL, so resolve against the vitest root instead.
const repoFile = (p: string) => resolve(process.cwd(), p);
const pkg = JSON.parse(readFileSync(repoFile("package.json"), "utf8"));
const panelSource = readFileSync(repoFile("src/structure/panel.ts"), "utf8");

/**
 * AW-7. The panel used to inject a <script> pointing at cdn.jsdelivr.net while the
 * README's privacy table claimed /app's 3D assets were "Local only — bundled and served
 * from your own origin". These tests hold the code to the promise.
 */
describe("the 3D viewer is bundled, not fetched from a CDN (AW-7)", () => {
  it("declares 3dmol as a dependency", () => {
    expect(pkg.dependencies["3dmol"]).toBeTruthy();
  });

  it("contains no CDN URL anywhere in the structure panel", () => {
    expect(panelSource).not.toMatch(/cdn\.jsdelivr\.net|unpkg\.com|cdnjs\./);
    expect(panelSource).not.toMatch(/document\.createElement\(["']script["']\)/);
  });

  it("loads from the bundle and exposes the API the panel uses", async () => {
    // 3Dmol builds its surface worker from a blob at load time; jsdom has no
    // createObjectURL, so stub just that. Everything else runs for real.
    (window.URL as any).createObjectURL ??= () => "blob:stub";
    const mod: any = await import("3dmol/build/3Dmol-min.js");
    const lib = mod?.default ?? mod;
    expect(typeof lib.createViewer).toBe("function");
    expect(typeof lib.GLViewer).toBe("function");
  });
});
