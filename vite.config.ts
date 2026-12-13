import { cloudflare } from "@cloudflare/vite-plugin";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";

const require = createRequire(import.meta.url);

function pdfjsAssets(): Plugin {
  const root = dirname(require.resolve("pdfjs-dist/package.json"));
  const copy = () => {
    const dest = join(process.cwd(), "public/pdfjs");
    mkdirSync(dest, { recursive: true });
    for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
      const from = join(root, dir);
      if (existsSync(from)) cpSync(from, join(dest, dir), { recursive: true });
    }
    cpSync(join(root, "web/images"), join(dest, "images"), { recursive: true });
  };
  return {
    name: "pdfjs-assets",
    buildStart: copy,
    configureServer: copy,
  };
}

export default defineConfig({
  plugins: [
    pdfjsAssets(),
    cloudflare({
      viteEnvironment: { name: "worker" },
      // wrangler r2 object put --local と同じ .wrangler/state/v3 を使う。
      persistState: { path: ".wrangler/state" },
    }),
  ],
  environments: {
    worker: { build: { sourcemap: true } },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
