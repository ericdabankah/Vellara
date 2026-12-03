import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "vellara-api",
    entrypoint,
    compatibilityDate: "2026-11-29",
    observability: { enabled: true },
    env: {
      SUPABASE_URL: bindings.secret(),
      SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
      WEB_ORIGINS: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      RETELL_WEBHOOK_API_KEY: bindings.secret(),
      META_APP_SECRET: bindings.secret(),
      META_VERIFY_TOKEN: bindings.secret(),
    },
  },
});
