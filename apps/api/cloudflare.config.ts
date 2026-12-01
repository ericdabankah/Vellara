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
      PAYSTACK_SECRET_KEY: bindings.secret(),
      PAYSTACK_WEBHOOK_SECRET: bindings.secret(),
      PAYSTACK_CALLBACK_URL: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
    },
  },
});
