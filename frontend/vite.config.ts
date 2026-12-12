import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import postcss from "postcss";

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

      // Mount the actual Concierge Console markup inside the supplied production
      // shell. Only the hero and live dashboard cards are transplanted: the legacy
      // page's own header, rail and floating dock are deliberately excluded.
      const legacyStyle = html.match(/<style>([\s\S]*?)<\/style>/);
      const railStart = html.indexOf('<aside class="rail"');
      const railEnd = railStart >= 0 ? html.indexOf("</aside>", railStart) + "</aside>".length : -1;
      const heroStart = html.indexOf('<section class="hero" id="hero"');
      const mainEnd = heroStart >= 0 ? html.indexOf("</main>", heroStart) : -1;
      if (!legacyStyle || railStart < 0 || railEnd < "</aside>".length || heroStart < 0 || mainEnd < 0) {
        throw new Error("The live Concierge Console fragment could not be extracted safely.");
      }
      const consoleCss = postcss.parse(legacyStyle[1]);
      consoleCss.walkRules((rule) => {
        let parent = rule.parent;
        while (parent) {
          if (parent.type === "atrule" && /keyframes/i.test(parent.name)) return;
          parent = parent.parent;
        }
        rule.selectors = rule.selectors.map((selector) => {
          const value = selector.trim();
          if (value.startsWith(":root")) return value.replace(/^:root/, "#owner-desk");
          if (/^(html|body)(?=$|[\s.:#\\[])/.test(value)) return value.replace(/^(html|body)\\b/, "#owner-desk");
          return "#owner-desk " + value;
        });
      });
      const consoleScopedCss = consoleCss.toString() + `
#owner-desk{display:block;width:100%;min-height:0;box-sizing:border-box;overflow:visible}
#owner-desk .app{display:block!important;grid-template-columns:minmax(0,1fr)!important;min-height:0!important;width:100%!important}
#owner-desk .rail{display:none!important}
#owner-desk main{display:block!important;grid-column:1!important;grid-row:1!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important}
#owner-desk .hero,#owner-desk .grid{max-width:none!important}
#owner-desk .hero{margin-top:0}
`;
      const animationMarker = "const $=i=>document.getElementById(i);";
      const animationMarkerIndex = output.indexOf(animationMarker);
      const animationScriptStart = animationMarkerIndex >= 0 ? output.lastIndexOf("<script>", animationMarkerIndex) : -1;
      const animationScriptEnd = animationMarkerIndex >= 0 ? output.indexOf("</script>", animationMarkerIndex) : -1;
      if (animationScriptStart < 0 || animationScriptEnd < 0) {
        throw new Error("The live Console visual animation layer could not be extracted safely.");
      }
      const animationCode = output.slice(animationMarkerIndex, animationScriptEnd);
      const animationTag = `<script>(function(){${animationCode}})();</script>`;

      const railMarkup = html.slice(railStart, railEnd);
      const consoleMarkup = html.slice(heroStart, mainEnd);
      const fragment = `<div id="owner-desk" class="vellara-console-fragment" data-vellara-console-fragment data-live="off"><div class="app">${railMarkup}<main id="command-main">${consoleMarkup}</main></div></div>`;

      const productionTarget = resolve(process.cwd(), "dist", "desk-production.html");
      let productionHtml = await readFile(productionTarget, "utf8");

      // The supplied production shell still contains its original prototype
      // page router and demo renderers. They own a second VP instance and
      // toggle body.sub, which hides #pg-console (the actual live desk).
      // Keep only the shell's layout-mode controller and theme controller.
      const legacyPrototypeScript = (body: string) =>
        body.includes("===== DATA: replace with API responses.") ||
        body.includes("===== DEMO STORE: mirrors the blueprint tables.") ||
        body.includes("document.body.classList.toggle('sub'") ||
        body.includes("const R=document.getElementById('apdlg')") ||
        body.includes("DEMO: saved in this page only.") ||
        body.includes("const bar=document.getElementById('pk-bar')");
      productionHtml = productionHtml.replace(/<script>([\s\S]*?)<\/script>/g, (tag, body: string) =>
        legacyPrototypeScript(body) || body.includes("classList.toggle('sub'") || body.includes("function go(k)") ? "" : tag
      );
      // A stale prototype page-mode class hides the live Console and its hero/cards.
      // The production shell has one live Console surface, so force it visible at boot.
      productionHtml = productionHtml
        .replace(/body\.sub\s+#pg-console\s*\{[^}]*\}/g, "#pg-console{display:block!important}")
        .replace(/body\.sub\s+\.hero\s*,\s*body\.sub\s+\.grid\s*\{[^}]*\}/g, "");
      const bootVisibilityScript = '<script>document.body.classList.remove("sub");document.addEventListener("DOMContentLoaded",function(){var slot=document.getElementById("pg-console");if(slot)slot.style.display="block";});</script>';
      if (!productionHtml.includes('document.body.classList.remove("sub")')) {
        const bodyOpen = productionHtml.indexOf(">", productionHtml.indexOf("<body"));
        if (bodyOpen < 0) throw new Error("Could not locate the production desk body opening tag.");
        productionHtml = productionHtml.slice(0, bodyOpen + 1) + bootVisibilityScript + productionHtml.slice(bodyOpen + 1);
      }
      // The new live owner-pages renderer creates and owns its own #vp-root.
      // Remove the prototype's hidden duplicate page containers altogether.
      productionHtml = productionHtml
        .replace(/<section id="pg-dk"[\s\S]*?<\/section>/, "")
        .replace(/<section id="pg-vp"[\s\S]*?<\/section>/, "");
      const slot = /<section id="pg-console">[\s\S]*?<\/section>/;
      if (!slot.test(productionHtml)) throw new Error("The production desk Console slot could not be found.");
      productionHtml = productionHtml.replace(slot, `<section id="pg-console">${fragment}</section>`);
      if (!productionHtml.includes('id="vellara-console-styles"')) {
        productionHtml = productionHtml.replace("</head>", `<style id="vellara-console-styles">${consoleScopedCss}</style></head>`);
      }
      const bridgeTag = '<script src="/vellara-adapter-bridge.js"></script>';
      const adapterTag = '<script type="module" src="/vellara-adapter-browser.js"></script>';
      const conciergeTag = '<script type="module" src="/concierge-bridge.js"></script>';
      const firstScript = productionHtml.indexOf("<script");
      if (firstScript < 0) throw new Error("The production desk has no script insertion point.");
      if (!productionHtml.includes(bridgeTag)) productionHtml = productionHtml.slice(0, firstScript) + bridgeTag + productionHtml.slice(firstScript);
      if (!productionHtml.includes(adapterTag)) {
        const bridgeEnd = productionHtml.indexOf(bridgeTag) + bridgeTag.length;
        productionHtml = productionHtml.slice(0, bridgeEnd) + adapterTag + productionHtml.slice(bridgeEnd);
      }
      if (!productionHtml.includes(conciergeTag)) {
        if (!productionHtml.includes("</body>")) throw new Error("Could not locate the production desk body for Console runtime injection.");
        productionHtml = productionHtml.replace("</body>", animationTag + conciergeTag + "</body>");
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
