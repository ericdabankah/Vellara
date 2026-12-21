import { defineConfig } from "vite";

export default defineConfig({
  server: { host: "0.0.0.0" },
  publicDir: "public",
  build: {
    rollupOptions: {
      input: {
        "desk-runtime": "src/desk-runtime.ts",
        "concierge-bridge": "src/concierge-bridge.ts",
        authenticator: "src/authenticator.ts",
        "auth-panel": "src/auth-panel.ts",
        "auth-test": "src/auth-test.ts",
        "stays-runtime": "src/stays-runtime.ts",
        "receipt-verify": "src/receipt-verify.ts",
        "vellara-adapter-entry": "src/vellara-adapter-entry.ts",
        "vellara-adapter-browser": "src/vellara-adapter-browser.ts",
      },
      output: {
        // Keep public entry exports stable: the classic desk bridge imports
        // the adapter by its documented names ("adapter", "initialize").
        minifyInternalExports: false,
        entryFileNames: "[name].js",
        chunkFileNames: "assets/[name]-[hash].js",
      },
    },
  },
});
