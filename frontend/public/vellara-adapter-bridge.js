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
    // vellara-adapter-browser initializes the adapter before dispatching ready.
    // Do not initialize a second time when the bridge receives that event.
    return resolved;
  });
  function invoke(name, args) {
    return ready.then(function (mod) {
      var fn = name === "vp.load" ? mod.adapter.vpLoad :
        name === "properties.create" ? mod.adapter.createProperty :
        name === "kb.load" ? mod.adapter.kb && mod.adapter.kb.load :
        name === "kb.save" ? mod.adapter.kb && mod.adapter.kb.save :
        name === "kb.remove" ? mod.adapter.kb && mod.adapter.kb.remove :
        name === "kb.search" ? mod.adapter.kb && mod.adapter.kb.search :
        name === "kb.ask" ? mod.adapter.kb && mod.adapter.kb.ask :
        name === "assistant.answerOperational" ? mod.adapter.assistant && mod.adapter.assistant.answerOperational :
        name === "assistant.getBookingOptions" ? mod.adapter.assistant && mod.adapter.assistant.getBookingOptions :
        name === "assistant.recordTurn" ? mod.adapter.assistant && mod.adapter.assistant.recordTurn :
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
    properties: { create: function (input) { return invoke("properties.create", [input]); } },
    kb: {
      load: function () { return invoke("kb.load"); },
      save: function (input) { return invoke("kb.save", [input]); },
      remove: function (id) { return invoke("kb.remove", [id]); },
      search: function (query, options) { return invoke("kb.search", [query, options || {}]); },
      ask: function (query, options) { return invoke("kb.ask", [query, options || {}]); }
    },
    assistant: {
      answerOperational: function (query) { return invoke("assistant.answerOperational", [query]); },
      getBookingOptions: function (arrivalDate, departureDate, propertyId) { return invoke("assistant.getBookingOptions", [arrivalDate || "", departureDate || "", propertyId || ""]); },
      recordTurn: function (userMessage, assistantMessage, conversationId) {
        return invoke("assistant.recordTurn", [userMessage, assistantMessage, conversationId || null]);
      }
    }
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
    slot.prepend(note);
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