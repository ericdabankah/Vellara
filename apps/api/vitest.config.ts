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
          SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key-only-for-tests",
          PAYSTACK_SECRET_KEY: "sk_test_only_for_worker_tests",
          PAYSTACK_WEBHOOK_SECRET: "whsec_test_only_for_worker_tests",
          PAYSTACK_CALLBACK_URL: "https://vellara.test/payments/return",
          WEB_ORIGINS: "http://localhost:5173",
        },
      },
    }),
  ],
});
