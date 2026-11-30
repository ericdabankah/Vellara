import { defineConfig } from "vite";
export default defineConfig({
  server: { host: "0.0.0.0" },
  build: {
    rollupOptions: {
      input: { index: "index.html", "desk-runtime": "src/desk-runtime.ts" },
      output: {
        entryFileNames: (chunk) => chunk.name === "desk-runtime" ? "desk-runtime.js" : "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js"
      }
    }
  }
});
