import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Vitest configuration.
 *
 * Adds the `@/*` path alias (mirroring `tsconfig.json` `paths`) so tests can import
 * application modules — e.g. route handlers under `app/api/` that import `@/lib/...` — the
 * same way Next resolves them. Without this, only relative imports resolve under Vitest.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(__dirname, "."),
    },
  },
});
