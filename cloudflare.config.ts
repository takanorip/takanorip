import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// Vite が読む設定。Wrangler CLI（seed / deploy / types）は wrangler.jsonc を読む。
// バケット名、互換性日付、runWorkerFirst は両方で揃える。
export default defineConfig({
  worker: {
    name: "takanorip-pdf-viewer",
    compatibilityDate: "2026-12-13",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    assets: {
      runWorkerFirst: ["/api/*", "/pdfs/*"],
    },
    env: {
      PDFS: bindings.r2({ name: "takanorip-pdfs" }),
    },
    observability: {
      enabled: true,
      logs: { enabled: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 0.1 },
    },
  },
});
