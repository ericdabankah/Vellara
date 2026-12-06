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
      const prototypeStart = html.indexOf("const $=i=>document.getElementById(i)");
      const scriptStart = prototypeStart >= 0 ? html.lastIndexOf("<script>", prototypeStart) : -1;
      const animationStart = html.indexOf("/* orb */", scriptStart);
      const scriptEnd = html.indexOf("</script>", animationStart);
      if (scriptStart < 0 || animationStart < 0 || scriptEnd < 0) {
        throw new Error("The Concierge prototype script could not be safely separated from its visual animation layer.");
      }

      // Strip the prototype simulator, fake names, sample metrics and mock calls from the shipped page.
      // Retain the original orb/starfield artwork, date label and theme setup.
      const animationLayer = html.slice(animationStart, scriptEnd);
      const productionScript = `<script>
const $=i=>document.getElementById(i);
let S="idle";
const heroState=$("hero");
if(heroState)new MutationObserver(()=>{
  const state=heroState.dataset.callState||"idle";
  S=state==="live"?"ai":state==="transferred"?"human":state==="failed"?"missed":state==="completed"?"ended":state;
}).observe(heroState,{attributes:true,attributeFilter:["data-call-state"]});
const date=$("date");
if(date)date.textContent=new Date().toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"}).toUpperCase();
${animationLayer}
</script>`;
      let output = html.slice(0, scriptStart) + productionScript + html.slice(scriptEnd + "</script>".length);
      // Neutralize the static prototype values in the initial HTML too, so there is no demo-data flash before hydration.
      output = output.replace("Sample Stays Accra", "Your workspace");
      output = output.replace('<div class="v serif">82%</div>', '<div class="v serif">—</div>');
      output = output.replace("<b>41/50</b>", "<b>—</b>");
      output = output.replace("<b>GHS 920</b>", "<b>—</b>");
      output = output.replace('<div><b>4</b><small>Arrivals</small></div>', '<div><b>0</b><small>Arrivals</small></div>');
      const arrivalsStart = output.indexOf('<div class="arr">');
      const arrivalsEnd = output.indexOf("</div></div></div>", arrivalsStart);
      if (arrivalsStart < 0 || arrivalsEnd < 0) throw new Error("The sample arrivals block could not be safely cleared.");
      output = output.slice(0, arrivalsStart) + '<div class="arr" id="arrivals"></div></div></div>' + output.slice(arrivalsEnd + "</div></div></div>".length);
      const runtimeTag = '<script type="module" src="/concierge-bridge.js"></script>';
      if (!output.includes(runtimeTag)) {
        if (!output.includes("</body>")) throw new Error("Could not locate the Concierge document body for runtime injection.");
        output = output.replace("</body>", runtimeTag + "</body>");
      }
      await writeFile(target, output, "utf8");

      // The supplied production desk remains byte-for-byte intact in public/.
      // Inject its classic bridge before its inline scripts so VellaraAdapter exists
      // before the desk captures the adapter reference.
      const productionTarget = resolve(process.cwd(), "dist", "desk-production.html");
      let productionHtml = await readFile(productionTarget, "utf8");
      const bridgeTag = '<script src="/vellara-adapter-bridge.js"></script>';
      const adapterTag = '<script type="module" src="/vellara-adapter-browser.js"></script>';
      const firstScript = productionHtml.indexOf("<script");
      if (firstScript < 0) throw new Error("The production desk has no script insertion point.");
      if (!productionHtml.includes(bridgeTag)) productionHtml = productionHtml.slice(0, firstScript) + bridgeTag + productionHtml.slice(firstScript);
      if (!productionHtml.includes(adapterTag)) {
        const bridgeEnd = productionHtml.indexOf(bridgeTag) + bridgeTag.length;
        productionHtml = productionHtml.slice(0, bridgeEnd) + adapterTag + productionHtml.slice(bridgeEnd);
      }
      await writeFile(productionTarget, productionHtml, "utf8");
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
