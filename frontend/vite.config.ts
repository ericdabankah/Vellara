import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

function injectConciergeRuntime(): Plugin {
  return {
    name: "vellara-concierge-runtime-injection",
    apply: "build",
    async closeBundle() {
      const target = resolve(process.cwd(), "dist", "desk.html");
      const html = await readFile(target, "utf8");
      const legacyTicker = "setInterval(()=>{$('tn').textContent=S==='idle'?'':fmt(secs());if(S==='connecting')paint();renderLines()},500);";
      if (!html.includes(legacyTicker)) {
        throw new Error("The expected Concierge demo ticker was not found. Refusing to ship prototype call rows over live data.");
      }
      let output = html.replace(legacyTicker, "/* Live Supabase runtime owns call and record updates. */");
      const runtimeTag = '<script type="module" src="/concierge-bridge.js"></script>';
      if (!output.includes(runtimeTag)) {
        if (!output.includes("</body>")) throw new Error("Could not locate the Concierge document body for runtime injection.");
        output = output.replace("</body>", runtimeTag + "</body>");
      }
      await writeFile(target, output, "utf8");
    },
  };
}

export default defineConfig({
  server: { host: "0.0.0.0" },
  publicDir: "public",
  plugins: [injectConciergeRuntime()],
  build: {
    rollupOptions: {
      input: {
        "desk-runtime": "src/desk-runtime.ts",
        "concierge-bridge": "src/concierge-bridge.ts",
        authenticator: "src/authenticator.ts",
        "auth-panel": "src/auth-panel.ts",
        "auth-test": "src/auth-test.ts",
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "assets/[name]-[hash].js",
      },
    },
  },
});
