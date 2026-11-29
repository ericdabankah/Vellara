import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          SUPABASE_URL: "https://test-project.supabase.co",
          SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
          WEB_ORIGINS: "http://localhost:5173",
        },
      },
    }),
  ],
});
