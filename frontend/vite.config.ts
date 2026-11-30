import { defineConfig } from "vite";
export default defineConfig({
  server: { host: "0.0.0.0" },
  publicDir: "public",
  build: {
    rollupOptions: {
      input: "src/desk-runtime.ts",
      output: {
        entryFileNames: "desk-runtime.js",
        chunkFileNames: "assets/[name]-[hash].js"
      }
    }
  }
});
