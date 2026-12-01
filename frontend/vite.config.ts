import { defineConfig } from "vite";

export default defineConfig({
  server: { host: "0.0.0.0" },
  publicDir: "public",
  build: {
    rollupOptions: {
      input: {
        "desk-runtime": "src/desk-runtime.ts",
        "authenticator": "src/authenticator.ts",
        "auth-panel": "src/auth-panel.ts",
        "auth-test": "src/auth-test.ts"
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "assets/[name]-[hash].js"
      }
    }
  }
});
