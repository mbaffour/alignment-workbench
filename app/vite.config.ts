import { defineConfig } from "vite";

export default defineConfig({
  // Relative base so the built site works from a GitHub Pages project subpath
  // (https://user.github.io/repo/) as well as from a domain root.
  base: "./",
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: true,
    chunkSizeWarningLimit: 6000, // 3Dmol.js is large by design; it is lazy-loaded
    rollupOptions: {
      output: {
        // Keep the heavy optional dependencies out of the initial payload. Users who
        // never open the structure panel must not download the 3D viewer.
        manualChunks(id: string): string | undefined {
          if (id.includes("node_modules/3dmol")) return "3dmol";
          if (id.includes("node_modules/@biowasm")) return "biowasm";
          if (id.includes("node_modules/biomsa")) return "biomsa";
          return undefined;
        },
      },
    },
  },
  worker: { format: "es" },
  server: { port: 5173, open: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
} as any);
