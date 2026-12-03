import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: "./cloudflare.config.ts",
      remoteBindings: false,
      miniflare: {
        bindings: {
          SUPABASE_URL: "https://vellara-test.supabase.co",
          SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
          WEB_ORIGINS: "https://desk.example.test",
        },
      },
    }),
  ],
});
