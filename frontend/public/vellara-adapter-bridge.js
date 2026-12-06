(function () {
  "use strict";
  var modulePromise = new Promise(function (resolve, reject) {
    window.addEventListener("vellara:adapter-ready", function (event) {
      if (event.detail && event.detail.adapter) resolve(event.detail);
      else reject(new Error("The VELLARA adapter initialized without an adapter instance."));
    }, { once: true });
    window.addEventListener("vellara:adapter-error", function (event) {
      reject(event.detail instanceof Error ? event.detail : new Error("The VELLARA adapter could not initialize."));
    }, { once: true });
  });
  var ready = modulePromise.then(function (mod) {
    // Vite normally exposes named exports. Also accept a default-wrapped
    // namespace so a bundler/hosting format change cannot silently break the desk.
    var resolved = mod && mod.adapter ? mod :
      (mod && mod.default && mod.default.adapter ? mod.default : null);
    if (!resolved) {
      var exportsFound = mod ? Object.keys(mod).join(", ") : "no module namespace";
      throw new Error("The VELLARA adapter module loaded, but its adapter export is missing. Exports found: " + exportsFound);
    }
    // Each adapter operation enforces authenticated workspace access and RLS.
    if (typeof resolved.initialize === "function") {
      return Promise.resolve(resolved.initialize()).then(function () { return resolved; });
    }
    return resolved;
  });
  function invoke(name, args) {
    return ready.then(function (mod) {
      var fn = name === "vp.load" ? mod.adapter.vpLoad :
        name === "properties.create" ? mod.adapter.createProperty :
        mod.adapter[name];
      if (typeof fn !== "function") return { ok: false, why: "Not connected yet." };
      return fn.apply(mod.adapter, args || []);
    }).catch(function (error) {
      return { ok: false, why: error && error.message ? error.message : "The VELLARA service is unavailable." };
    });
  }

  var api = {
    org: { name: "Vellara" },
    load: function () { return invoke("load"); },
    walkin: function (input) { return invoke("walkin", [input]); },
    issuePass: function (id) { return invoke("issuePass", [id]); },
    finalize: function (id, key, returned, checked) { return invoke("finalize", [id, key, returned, checked]); },
    vp: { load: function () { return invoke("vp.load"); } },
    properties: { create: function (input) { return invoke("properties.create", [input]); } }
  };
  window.VellaraAdapter = api;
  window.__vellaraAdapterReady = ready;

  function showHostError(error) {
    if (window.VPData) {
      Object.assign(window.VPData, {
        kpi: { calls: [], guests: [], bookings: [] },
        calls: [], guests: [], rooms: [], attn: [], props: [], cfg: [],
        settings: { greeting: "", language_code: "en", timezone: "Africa/Accra" }
      });
    }
    var slot = document.getElementById("pg-console");
    if (!slot) return;
    var note = document.createElement("div");
    note.className = "vd vd-bn";
    note.setAttribute("role", "alert");
    note.textContent = error && error.message ? error.message : "The live Console could not be connected.";
    slot.replaceChildren(note);
  }

  function mountLiveConsole() {
    var slot = document.getElementById("pg-console");
    if (!slot) return;
    var frame = document.createElement("iframe");
    frame.title = "VELLARA live hero stage and Console";
    frame.loading = "eager";
    frame.src = "/desk.html?embed=console";
    frame.style.cssText = "display:block;width:100%;height:920px;border:0;background:transparent;overflow:hidden";
    frame.setAttribute("scrolling", "no");
    slot.replaceChildren(frame);

    frame.addEventListener("load", function () {
      var doc;
      try { doc = frame.contentDocument; } catch (_) { return; }
      if (!doc) return;
      var installed = false;
      var resize = function () {
        try {
          var height = Math.max(560, Math.min(1800, Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight)));
          frame.style.height = height + "px";
        } catch (_) {}
      };
      var install = function () {
        if (installed) return true;
        var app = doc.querySelector(".app");
        var hero = doc.querySelector("#hero");
        var grid = doc.querySelector(".grid");
        var main = doc.querySelector("main");
        if (!app || !hero || !grid || !main) return false;
        installed = true;
        var style = doc.createElement("style");
        style.textContent = [
          "html,body{min-height:0!important;margin:0!important;overflow-x:hidden!important}",
          ".app{display:grid!important;grid-template-columns:minmax(0,1fr)!important;min-height:0!important}",
          ".rail,.top,#tabs,.vellara-workspace,#vp-root{display:none!important}",
          "main{grid-column:1!important;grid-row:1!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important}",
          ".hero,.kpis,.grid,.vellara-ops-overview{max-width:none!important}",
          ".vellara-workspace[hidden],.hero[hidden],.grid[hidden]{display:none!important}",
          "body{overflow-y:hidden!important}"
        ].join("");
        doc.head.appendChild(style);
        var command = doc.querySelector('#tabs [data-desk-tab="command"]');
        if (command) command.click();
        resize();
        if (doc.defaultView && doc.defaultView.ResizeObserver) {
          var observer = new doc.defaultView.ResizeObserver(resize);
          observer.observe(doc.body);
        }
        if (doc.defaultView) doc.defaultView.addEventListener("resize", resize);
        return true;
      };
      if (!install() && doc.documentElement && doc.defaultView && doc.defaultView.MutationObserver) {
        var observer = new doc.defaultView.MutationObserver(function () {
          if (install()) observer.disconnect();
        });
        observer.observe(doc.documentElement, { childList: true, subtree: true });
      }
      window.setTimeout(resize, 500);
      window.setTimeout(resize, 1400);
    });
  }

  function neutralizeBlueTokens() {
    var style = document.createElement("style");
    style.textContent = [
      ":root,:root[data-theme=dark]{--hice:176,126,36!important;--sapl:var(--gold)!important;--sapt:var(--gold)!important;--sapg:176,126,36!important;}",
      ":root[data-theme=light]{--hice:176,126,36!important;--sapl:var(--gold)!important;--sapt:var(--gold)!important;--sapg:176,126,36!important;}"
    ].join("");
    document.head.appendChild(style);
  }
  neutralizeBlueTokens();

  window.addEventListener("load", function () {
    // The embedded Console document must never mount another copy of itself.
    // This guard prevents recursive desk-shell embedding when Pages resolves
    // /desk.html to the production shell through a fallback route.
    var isConsoleEmbed = new URLSearchParams(window.location.search).get("embed") === "console";
    if (!isConsoleEmbed) mountLiveConsole();
    ready.then(function (mod) {
      api.org.name = mod.adapter.org.name;
      var org = document.getElementById("org");
      if (org) org.textContent = api.org.name;
      var publish = async function (input) {
        var result = await invoke("properties.create", [input]);
        if (!result || !result.ok) {
          var status = document.getElementById("st");
          if (status) status.textContent = result && result.why ? result.why : "Property could not be saved.";
        }
        return result;
      };
      if (window.APanel) window.APanel.onPublish = publish;
      window.__vellaraSaveOwnerSettings = async function () {
        throw new Error("Not connected yet. Receptionist settings are read-only until an approved server-side save operation is available.");
      };
      return api.vp.load().then(function (data) {
        api.org.name = mod.adapter.org.name || api.org.name;
        var hydratedOrg = document.getElementById("org");
        if (hydratedOrg) hydratedOrg.textContent = api.org.name;
        if (!window.VPData) return;
        if (!data || !data.ok) {
          Object.assign(window.VPData, {
            kpi: { calls: [], guests: [], bookings: [] },
            calls: [], guests: [], rooms: [], attn: [], props: [], cfg: [],
            settings: { greeting: "", language_code: "en", timezone: "Africa/Accra" }
          });
          var host = document.getElementById("vp-root");
          if (host) {
            var note = document.createElement("div");
            note.className = "vd-bn";
            note.textContent = data && data.why ? data.why : "Calls and property data are not connected yet.";
            host.prepend(note);
          }
          return;
        }
        Object.assign(window.VPData, data);
        var current = (window.location.hash || "").slice(1);
        if (["calls", "properties", "settings"].includes(current) && window.VP) window.VP.go(current);
      });
    }).catch(showHostError);
  });
})();