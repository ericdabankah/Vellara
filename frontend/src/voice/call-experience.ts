type CallRow = {
  id?: string;
  guest_name?: string | null;
  caller_e164?: string | null;
  called_e164?: string | null;
  direction?: string | null;
  status?: string | null;
  started_at?: string | null;
  answered_at?: string | null;
  ended_at?: string | null;
  duration_seconds?: number | null;
  summary?: string | null;
  outcome?: string | null;
};

type CallExperience = {
  render(activeCalls: CallRow[], latestCalls: CallRow[]): void;
};

const formatElapsed = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  return String(Math.floor(safe / 60)) + ":" + String(safe % 60).padStart(2, "0");
};

const elapsedSince = (value?: string | null) => {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.max(0, (Date.now() - parsed) / 1000) : 0;
};

const callerInitials = (name?: string | null) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "VC";
  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
};


/** Use the approved desk's native orb, headline and buttons; no replacement overlay. */
function mountNativeCallExperience(hero: HTMLElement, openCallRecord: (callId: string) => void): CallExperience {
  const get = (id: string) => hero.querySelector<HTMLElement>("#" + id);
  const set = (id: string, value: string) => { const el = get(id); if (el) el.textContent = value; };
  let active: CallRow | null = null;
  let terminal: CallRow | null = null;
  let terminalUntil = 0;
  const terminalStatuses = ["completed", "transferred", "missed", "failed"];
  const labels: Record<string, string> = { queued: "Connecting", ringing: "Ringing", in_progress: "Live call", transferred: "Transferred", completed: "Ended", missed: "Missed", failed: "Failed" };
  const states: Record<string, string> = { queued: "connecting", ringing: "incoming", in_progress: "live", transferred: "transferred", completed: "ended", missed: "missed", failed: "failed" };
  const visualStates: Record<string, string> = { connecting: "connecting", incoming: "incoming", live: "guest", transferred: "human", ended: "ended", missed: "missed", failed: "missed" };
  const button = (label: string, cls: string, onClick?: () => void) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = label;
    if (onClick) b.addEventListener("click", onClick);
    else { b.disabled = true; b.title = "Unavailable until the voice provider is connected."; }
    return b;
  };
  const timer = (call: CallRow) => {
    const status = String(call.status || "");
    if (terminalStatuses.includes(status)) {
      const duration = call.duration_seconds ?? (call.ended_at && call.started_at ? (Date.parse(call.ended_at) - Date.parse(call.started_at)) / 1000 : null);
      return duration != null && Number.isFinite(duration) ? formatElapsed(duration) : "—";
    }
    return call.started_at && Number.isFinite(Date.parse(call.started_at)) ? formatElapsed(elapsedSince(call.started_at)) : "—";
  };
  const idle = () => {
    hero.dataset.s = "idle"; hero.dataset.callState = "idle"; document.body.dataset.live = "off";
    set("chip", "Idle"); set("h1", "No active calls"); set("h2", ""); set("mt", ""); set("chips", "");
    set("tn", ""); set("tl", ""); get("ac")?.replaceChildren();
  };
  const paint = (call: CallRow) => {
    const status = String(call.status || "");
    const state = states[status] || "idle";
    hero.dataset.callState = state; hero.dataset.s = visualStates[state] || "idle";
    document.body.dataset.live = terminalStatuses.includes(status) ? "off" : "on";
    set("chip", labels[status] || "Call update");
    set("h1", call.guest_name || (call.direction === "outbound" ? "Outgoing call" : "Unknown caller"));
    set("h2", call.caller_e164 || call.called_e164 || "");
    set("mt", terminalStatuses.includes(status) ? (call.summary || call.outcome || "") : "");
    set("chips", ""); set("tn", timer(call)); set("tl", labels[status] || "Duration");
    const ac = get("ac");
    if (!ac) return;
    ac.replaceChildren();
    if (status === "ringing" && call.direction !== "outbound") ac.append(button("Answer call", "b p"), button("Decline", "b d"));
    else if (status === "ringing" || status === "queued") ac.append(button("Cancel", "b d"));
    else if (status === "in_progress") ac.append(button("Hold", "b"), button("Take over", "b w"), button("End call", "b d"));
    else if (call.id) ac.append(button("View call record", "b w", () => openCallRecord(call.id!)));
  };
  const render = (activeCalls: CallRow[], latestCalls: CallRow[]) => {
    const next = [...activeCalls].sort((a, b) => Date.parse(b.started_at || "") - Date.parse(a.started_at || ""))[0] || null;
    if (next) { active = next; terminal = null; terminalUntil = 0; paint(next); return; }
    if (active?.id) {
      const ended = latestCalls.find(row => row.id === active?.id && terminalStatuses.includes(String(row.status || "")));
      terminal = ended || null; terminalUntil = terminal ? Date.now() + 7000 : 0;
    }
    active = null;
    if (!latestCalls.length) { terminal = null; terminalUntil = 0; }
    if (terminal && Date.now() < terminalUntil) paint(terminal); else { terminal = null; idle(); }
  };
  window.setInterval(() => {
    if (active) set("tn", timer(active));
    else if (terminal && Date.now() >= terminalUntil) { terminal = null; idle(); }
  }, 1000);
  idle();
  return { render };
}

export function mountCallExperience(
  hero: HTMLElement,
  summary: HTMLElement,
  openCallRecord: (callId: string) => void
): CallExperience {
  if (hero.closest("[data-concierge-native]") && hero.querySelector("#orb")) return mountNativeCallExperience(hero, openCallRecord);
  const style = document.createElement("style");
  style.textContent = `
    .vellara-call-stage{position:absolute;inset:68px 0 0;z-index:3;display:flex;align-items:center;padding:10px 48px 24px;color:#F4F1EA;opacity:0;visibility:hidden;pointer-events:none;transform:translateY(10px);transition:opacity .35s ease,transform .45s ease,visibility .35s}
    .vellara-call-stage.is-visible{opacity:1;visibility:visible;pointer-events:auto;transform:translateY(0)}
    .vellara-call-stage-inner{width:100%;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(210px,.75fr);align-items:center;gap:28px;position:relative;z-index:2}
    .vellara-call-stage-main{display:flex;align-items:center;gap:22px;min-width:0}
    .vellara-call-avatar{width:74px;height:74px;flex:0 0 74px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 30%,rgba(47,107,85,.95),#0F2B23 72%);border:1px solid rgba(224,169,59,.58);box-shadow:0 0 0 7px rgba(224,169,59,.07),0 10px 28px rgba(0,0,0,.2);font:600 24px Fraunces,serif;color:#F4F1EA;position:relative}
    .vellara-call-avatar:before,.vellara-call-avatar:after{content:"";position:absolute;inset:-9px;border:1px solid rgba(224,169,59,.34);border-radius:50%;animation:vellara-call-pulse 2.8s ease-out infinite}
    .vellara-call-avatar:after{animation-delay:1.4s}
    .vellara-call-stage[data-state="live"] .vellara-call-avatar:before,.vellara-call-stage[data-state="live"] .vellara-call-avatar:after{border-color:rgba(244,241,234,.25);animation-duration:3.5s}
    .vellara-call-stage[data-state="missed"] .vellara-call-avatar:before,.vellara-call-stage[data-state="failed"] .vellara-call-avatar:before,.vellara-call-stage[data-state="ended"] .vellara-call-avatar:before,.vellara-call-stage[data-state="transferred"] .vellara-call-avatar:before{animation:none}
    @keyframes vellara-call-pulse{0%{transform:scale(.88);opacity:.7}100%{transform:scale(1.32);opacity:0}}
    .vellara-call-stage-copy{min-width:0}
    .vellara-call-stage-chip{display:inline-flex;align-items:center;gap:8px;height:25px;padding:0 10px;border-radius:999px;background:rgba(244,241,234,.09);border:1px solid rgba(244,241,234,.15);font:700 10px Inter,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#F4F1EA}
    .vellara-call-stage-dot{width:7px;height:7px;border-radius:50%;background:#E0A93B;box-shadow:0 0 0 4px rgba(224,169,59,.12)}
    .vellara-call-stage[data-state="live"] .vellara-call-stage-dot{background:#76B69A;box-shadow:0 0 0 4px rgba(118,182,154,.12)}
    .vellara-call-stage[data-state="missed"] .vellara-call-stage-dot,.vellara-call-stage[data-state="failed"] .vellara-call-stage-dot{background:#D66C61;box-shadow:none}
    .vellara-call-stage-name{font:500 clamp(25px,2.5vw,36px)/1.12 Fraunces,serif;letter-spacing:-.025em;color:#F4F1EA;margin-top:10px;overflow-wrap:anywhere}
    .vellara-call-stage-detail{font:400 12px/1.55 Inter,sans-serif;color:rgba(244,241,234,.72);margin-top:6px;overflow-wrap:anywhere}
    .vellara-call-stage-number{color:#E0A93B;font-weight:600}
    .vellara-call-stage-side{display:flex;align-items:center;justify-content:flex-end;gap:20px;min-width:0}
    .vellara-call-stage-time{text-align:right;min-width:76px}
    .vellara-call-stage-timer{font:500 40px/1 Fraunces,serif;letter-spacing:-.04em;color:#F4F1EA;font-variant-numeric:tabular-nums}
    .vellara-call-stage-time-label{font:600 9px Inter,sans-serif;letter-spacing:.09em;text-transform:uppercase;color:rgba(244,241,234,.62);margin-top:7px}
    .vellara-call-stage-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;max-width:330px}
    .vellara-call-stage-actions button{height:42px;padding:0 14px;border-radius:9px;border:1px solid rgba(244,241,234,.22);background:rgba(244,241,234,.07);color:#F4F1EA;font:650 11px Inter,sans-serif;white-space:nowrap}
    .vellara-call-stage-actions button:disabled{opacity:.52;cursor:not-allowed}
    .vellara-call-stage-actions button.vellara-call-primary{background:#E0A93B;border-color:#E0A93B;color:#0F2B23}
    .vellara-call-stage-actions button.vellara-call-open{background:#1F5C4A;border-color:#1F5C4A;color:#fff;cursor:pointer}
    .vellara-call-stage-actions button.vellara-call-open:hover{background:#174A3C}
    .vellara-call-stage-note{position:absolute;right:48px;bottom:17px;z-index:3;color:rgba(244,241,234,.52);font:400 9px/1.4 Inter,sans-serif;text-align:right}
    .vellara-call-stage-wave{position:absolute;left:0;right:0;bottom:0;height:76px;display:flex;align-items:flex-end;justify-content:center;gap:5px;overflow:hidden;opacity:.36;pointer-events:none;mask-image:linear-gradient(90deg,transparent,#000 10%,#000 90%,transparent)}
    .vellara-call-stage-wave span{width:3px;flex:0 0 3px;border-radius:4px 4px 0 0;height:var(--h);background:linear-gradient(180deg,#E0A93B,#2F6B55);transform-origin:bottom;animation:vellara-call-wave 1s ease-in-out infinite alternate}
    .vellara-call-stage-wave span:nth-child(3n){animation-delay:-.35s}.vellara-call-stage-wave span:nth-child(4n){animation-delay:-.62s}.vellara-call-stage-wave span:nth-child(5n){animation-delay:-.18s}
    @keyframes vellara-call-wave{from{transform:scaleY(.28);opacity:.5}to{transform:scaleY(1);opacity:1}}
    .hero[data-call-state="incoming"]{background:radial-gradient(ellipse at 72% 18%,rgba(224,169,59,.2),transparent 38%),linear-gradient(115deg,#142E25,#12352A 58%,#0F2B23)!important}
    .hero[data-call-state="connecting"]{background:radial-gradient(ellipse at 72% 18%,rgba(244,241,234,.13),transparent 38%),linear-gradient(115deg,#102C24,#12352A 58%,#0F2B23)!important}
    .hero[data-call-state="live"]{background:radial-gradient(ellipse at 72% 18%,rgba(47,107,85,.2),transparent 38%),linear-gradient(115deg,#0F3026,#12352A 58%,#0F2B23)!important}
    .hero[data-call-state="hold"]{background:linear-gradient(115deg,#10251F,#173A2F 58%,#10251F)!important}
    .hero[data-call-state="ended"],.hero[data-call-state="missed"],.hero[data-call-state="failed"],.hero[data-call-state="transferred"]{background:linear-gradient(115deg,#10251F,#12352A 58%,#0F2B23)!important}
    .hero[data-call-state]:not([data-call-state="idle"])>svg,.hero[data-call-state]:not([data-call-state="idle"])>canvas{opacity:.2;transition:opacity .4s}
    .hero[data-call-state]:not([data-call-state="idle"])>div:nth-child(3){opacity:0;visibility:hidden;pointer-events:none}
    @media(max-width:1000px){.vellara-call-stage{padding-left:32px;padding-right:32px}.vellara-call-stage-inner{grid-template-columns:1fr;gap:12px}.vellara-call-stage-side{justify-content:space-between}.vellara-call-stage-actions{max-width:none}.vellara-call-stage-note{right:32px}}
    @media(max-width:760px){.vellara-call-stage{inset:62px 0 0;padding:8px 20px 20px;align-items:flex-start}.vellara-call-stage-inner{gap:10px}.vellara-call-stage-main{gap:14px;align-items:flex-start}.vellara-call-avatar{width:58px;height:58px;flex-basis:58px;font-size:20px}.vellara-call-stage-name{font-size:25px}.vellara-call-stage-side{align-items:flex-start;gap:12px}.vellara-call-stage-timer{font-size:32px}.vellara-call-stage-actions{justify-content:flex-start;gap:6px}.vellara-call-stage-actions button{height:38px;padding:0 10px;font-size:10px}.vellara-call-stage-note{left:20px;right:20px;bottom:5px;text-align:left;font-size:8px}.vellara-call-stage-wave{height:45px;opacity:.2}}
    @media(max-width:480px){.vellara-call-stage{inset:58px 0 0;padding:8px 16px 20px}.vellara-call-stage-main{gap:12px}.vellara-call-avatar{width:52px;height:52px}.vellara-call-stage-name{font-size:22px}.vellara-call-stage-side{flex-wrap:wrap}.vellara-call-stage-time{text-align:left}.vellara-call-stage-actions{flex:1 1 100%}.vellara-call-stage-actions button{flex:1 1 auto}}
    @media(prefers-reduced-motion:reduce){.vellara-call-stage,.vellara-call-avatar:before,.vellara-call-avatar:after,.vellara-call-stage-wave span{transition:none!important;animation:none!important}}
  `;
  document.head.append(style);
  hero.classList.add("hero");

  const stage = document.createElement("section");
  stage.className = "vellara-call-stage";
  stage.setAttribute("aria-live", "polite");
  stage.setAttribute("aria-label", "Live call experience");
  stage.innerHTML = `
    <div class="vellara-call-stage-inner">
      <div class="vellara-call-stage-main">
        <div class="vellara-call-avatar" data-call-avatar>VC</div>
        <div class="vellara-call-stage-copy">
          <div class="vellara-call-stage-chip"><span class="vellara-call-stage-dot"></span><span data-call-chip>Incoming call</span></div>
          <div class="vellara-call-stage-name" data-call-name>Incoming caller</div>
          <div class="vellara-call-stage-detail" data-call-detail>Call details will appear here.</div>
        </div>
      </div>
      <div class="vellara-call-stage-side">
        <div class="vellara-call-stage-time"><div class="vellara-call-stage-timer" data-call-timer>0:00</div><div class="vellara-call-stage-time-label" data-call-time-label>Ringing</div></div>
        <div class="vellara-call-stage-actions" data-call-actions></div>
      </div>
    </div>
    <div class="vellara-call-stage-wave" aria-hidden="true"></div>
    <div class="vellara-call-stage-note" data-call-note></div>
  `;
  hero.append(stage);

  const avatar = stage.querySelector("[data-call-avatar]") as HTMLElement;
  const chip = stage.querySelector("[data-call-chip]") as HTMLElement;
  const name = stage.querySelector("[data-call-name]") as HTMLElement;
  const detail = stage.querySelector("[data-call-detail]") as HTMLElement;
  const timer = stage.querySelector("[data-call-timer]") as HTMLElement;
  const timeLabel = stage.querySelector("[data-call-time-label]") as HTMLElement;
  const actions = stage.querySelector("[data-call-actions]") as HTMLElement;
  const note = stage.querySelector("[data-call-note]") as HTMLElement;
  const wave = stage.querySelector(".vellara-call-stage-wave") as HTMLElement;
  const heights = [12,22,34,18,42,27,48,24,37,16,44,29,20,40,25,48,17,33,22,13,38,26,46,19,31,14,41,24,35,18,45,28,16,39,22,48,26,34,14,42,21,31,17,46,24,37,12,29,20,43,26,16,38,22,47,18,34,14,41,25,36,19,45,27,15,39,21,32,13,44,24,35,17,48,26,37,14,42,22,30];
  heights.forEach((height) => {
    const bar = document.createElement("span");
    bar.style.setProperty("--h", height + "px");
    wave.append(bar);
  });

  let previousActiveId = "";
  let previousActiveCall: CallRow | null = null;
  let terminalCall: CallRow | null = null;
  let terminalUntil = 0;

  const button = (label: string, enabled: boolean, primary = false, action?: () => void) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    if (primary) element.classList.add("vellara-call-primary");
    if (enabled && action) {
      element.classList.add("vellara-call-open");
      element.addEventListener("click", action);
    } else {
      element.disabled = true;
      element.title = "Call control is unavailable until the voice provider control endpoint is connected.";
    }
    return element;
  };

  const paint = (call: CallRow, state: string) => {
    const guest = call.guest_name || (call.direction === "outbound" ? "Outgoing call" : "Unknown caller");
    const status = String(call.status || "");
    const labels: Record<string, string> = {
      ringing: call.direction === "outbound" ? "Calling guest" : "Incoming call",
      queued: "Connecting",
      in_progress: "Live call",
      transferred: "Human takeover",
      completed: "Call ended",
      missed: "Missed call",
      failed: "Call failed"
    };
    const descriptions: Record<string, string> = {
      ringing: call.direction === "outbound" ? "The desk is placing an outbound call" : "is calling the desk",
      queued: "is being connected to the receptionist",
      in_progress: "The call is connected and in progress",
      transferred: "The call was transferred for human handling",
      completed: call.summary || call.outcome || "The call has ended and its record is saved",
      missed: "Nobody answered. Review the call record for follow-up",
      failed: call.outcome || "The call did not connect. Review the call record for follow-up"
    };
    const stateLabel = labels[status] || "Call update";
    stage.dataset.state = state;
    hero.dataset.callState = state;
    stage.classList.add("is-visible");
    summary.style.visibility = "hidden";
    summary.style.opacity = "0";
    avatar.textContent = callerInitials(call.guest_name);
    chip.textContent = stateLabel;
    name.textContent = guest;
    detail.replaceChildren();
    const lead = document.createTextNode(descriptions[status] || "Call status updated");
    detail.append(lead);
    if (call.caller_e164) {
      detail.append(document.createTextNode(" · "));
      const phone = document.createElement("span");
      phone.className = "vellara-call-stage-number";
      phone.textContent = call.caller_e164;
      detail.append(phone);
    }
    if (call.called_e164) {
      detail.append(document.createTextNode(" · Line " + call.called_e164));
    }
    const elapsed = status === "completed" || status === "missed" || status === "failed" || status === "transferred"
      ? Number(call.duration_seconds ?? (call.ended_at && call.started_at ? (Date.parse(call.ended_at) - Date.parse(call.started_at)) / 1000 : elapsedSince(call.started_at)))
      : elapsedSince(call.started_at);
    timer.textContent = formatElapsed(elapsed);
    timeLabel.textContent = status === "ringing" ? (call.direction === "outbound" ? "Dialling" : "Ringing") : status === "queued" ? "Connecting" : status === "in_progress" ? "On call" : "Duration";
    actions.replaceChildren();
    if (status === "ringing" && call.direction === "outbound") {
      actions.append(button("Cancel call", false));
    } else if (status === "ringing") {
      actions.append(button("Answer call", false, true), button("Decline", false));
    } else if (status === "queued") {
      actions.append(button("Cancel", false));
    } else if (status === "in_progress") {
      actions.append(button("Hold", false), button("Take over", false), button("End call", false));
    } else {
      const callId = call.id;
      actions.append(button("View call record", Boolean(callId), false, callId ? () => openCallRecord(callId) : undefined));
    }
    note.textContent = status === "ringing" || status === "queued" || status === "in_progress"
      ? "Call controls will activate when the voice provider control endpoint is connected."
      : "Live call state and outcome shown from the workspace call record.";
  };

  const idle = () => {
    stage.classList.remove("is-visible");
    stage.dataset.state = "idle";
    delete hero.dataset.callState;
    summary.style.visibility = "";
    summary.style.opacity = "";
  };

  const render = (activeCalls: CallRow[], latestCalls: CallRow[]) => {
    const active = [...activeCalls].sort((a, b) => Date.parse(b.started_at || "") - Date.parse(a.started_at || ""))[0] || null;
    if (active) {
      previousActiveId = active.id || "";
      previousActiveCall = active;
      terminalCall = null;
      terminalUntil = 0;
      const status = String(active.status || "");
      const state = status === "ringing" ? (active.direction === "outbound" ? "connecting" : "incoming") : status === "queued" ? "connecting" : "live";
      paint(active, state);
      return;
    }

    if (previousActiveId) {
      const ended = latestCalls.find((call) => call.id === previousActiveId);
      if (ended && ["completed", "missed", "failed", "transferred"].includes(String(ended.status || ""))) {
        terminalCall = ended;
        terminalUntil = Date.now() + 7000;
      } else if (previousActiveCall) {
        terminalCall = null;
      }
      previousActiveId = "";
      previousActiveCall = null;
    }

    if (terminalCall && Date.now() < terminalUntil) {
      const status = String(terminalCall.status || "");
      const state = status === "transferred" ? "transferred" : status === "missed" ? "missed" : status === "failed" ? "failed" : "ended";
      paint(terminalCall, state);
    } else {
      terminalCall = null;
      idle();
    }
  };

  window.setInterval(() => {
    const state = stage.dataset.state;
    if (!state || state === "idle" || !stage.classList.contains("is-visible")) return;
    if (["ended","missed","failed","transferred"].includes(state) && terminalUntil > 0 && Date.now() >= terminalUntil) {
      terminalCall = null;
      idle();
      return;
    }
    const currentTime = timer.textContent || "";
    const [minutes, seconds] = currentTime.split(":").map(Number);
    if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return;
    const status = stage.dataset.state;
    if (status === "ended" || status === "missed" || status === "failed" || status === "transferred") return;
    timer.textContent = formatElapsed(minutes * 60 + seconds + 1);
  }, 1000);

  idle();

  return { render };
}
