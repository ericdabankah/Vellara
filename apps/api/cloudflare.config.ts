import { bindings, defineConfig } from "cf/config";

import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "vellara-api",
    entrypoint,
    compatibilityDate: "2026-11-29",
    observability: {
      enabled: true,
    },
    env: {
      SUPABASE_URL: bindings.secret(),
      SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
      WEB_ORIGINS: bindings.secret(),
    },
  },
});
