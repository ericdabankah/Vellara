import { supabase } from "./lib/supabase";
import { updateVellaraDesk } from "./desk-data-bridge";
import { mountDeskPropertyDialog } from "./desk-property-dialog";
import { mountCallExperience } from "./voice/call-experience";
import { mountOwnerVoiceAssistant } from "./voice/owner-assistant";
import { getBusinessTemplate } from "./business-template-registry";

type Row = Record<string, any>;
const db: any = supabase;
const root = document.querySelector("#owner-desk") as HTMLElement | null;

if (!root) {
  console.error("VELLARA desk data connection is unavailable.");
} else {
  mountDeskPropertyDialog();
  const hero = root.querySelector("#hero") as HTMLElement;
  const summary = hero.querySelector(".hr") as HTMLElement;
  const main = root.querySelector("#command-main") as HTMLElement;
  const stats = root.querySelector(".kpis") as HTMLElement;
  const needsColumn = document.createElement("div");
  const liveColumn = document.createElement("div");
  const needsHeading = document.createElement("div");
  const liveHeading = document.createElement("div");
  let activeOrgId = "";
  let activeTab = "command";
  let allCallRows: Row[] = [];
  let selectedCallId = "";
  let allGuestRows: Row[] = [];
  let guestReservationRows: Row[] = [];
  let selectedGuestId = "";
  let selectedSmsConversationId = "";
  let smsSendInProgress = false;
  let allReservationRows: Row[] = [];
  let allRoomRows: Row[] = [];
  let allPropertyRows: Row[] = [];
  let allPropertyMedia: Row[] = [];
  let propertyMediaAvailable = false;
  let propertyLoadError = false;
  let activeReceptionist: Row | null = null;
  let selectedReservationId = "";
  let bookingDetailOpen = false;
  let bookingModalOverlay: HTMLDivElement | null = null;
  let bookingPreviousOverflow = "";
  let bookingScrollLocked = false;
  let selectedRoomId = "";
  const isNativeConcierge = root.hasAttribute("data-concierge-native");
  const callExperience = mountCallExperience(hero, summary, (callId) => {
    selectedCallId = callId;
    (window as any).VP?.selectCall?.(callId);
    setActiveTab("calls");
  });
  mountOwnerVoiceAssistant(hero, summary);
  const ownerVoicePanel = hero.querySelector<HTMLElement>(".vellara-owner-voice");
  if (isNativeConcierge && ownerVoicePanel) ownerVoicePanel.hidden = true;

  const setMetric = (index: number, value: string, label: string) => {
    const item = stats.children[index] as HTMLElement | undefined;
    if (!item) return;
    const number = item.querySelector(".v") as HTMLElement | null;
    const caption = item.querySelector(".l") as HTMLElement | null;
    if (number) number.textContent = value;
    if (caption) caption.textContent = label;
    item.querySelector(".dl")?.remove();
  };

  const motionStyles = document.createElement("style");
  motionStyles.textContent = `
    .vellara-delivery-rail-button { position:relative; cursor:pointer; }
    .vellara-delivery-rail-button:focus-visible { outline:2px solid #E0A93B; outline-offset:4px; }
    .vellara-command-nav > button { position:relative; border-radius:9px; padding-left:10px !important; padding-right:10px !important; cursor:pointer; transform:translateY(0); transition:color 180ms ease, background-color 180ms ease, transform 180ms cubic-bezier(.2,.75,.25,1), box-shadow 180ms ease, border-color 180ms ease; }
    .vellara-command-nav > button:hover { color:#F0B43D !important; background:rgba(224,169,59,.12); transform:translateY(-3px); box-shadow:0 8px 18px rgba(0,0,0,.12); border-bottom-color:#E0A93B !important; }
    .vellara-command-nav > button:active { transform:translateY(-1px) scale(.985); }
    .vellara-command-nav > button:focus-visible { outline:2px solid #E0A93B; outline-offset:4px; }
    #owner-desk .rail button[data-v-tooltip] { position:relative; overflow:visible; }
    #owner-desk .rail button[data-v-tooltip]::after { content:attr(data-v-tooltip); position:absolute; left:calc(100% + 12px); top:50%; transform:translate(4px,-50%); opacity:0; visibility:hidden; pointer-events:none; white-space:nowrap; z-index:10000; padding:8px 11px; border:1px solid rgba(214,176,106,.28); border-radius:9px; background:#171812; color:#F3EEE3; font:600 12px/1.2 Inter,Arial,sans-serif; box-shadow:0 10px 24px rgba(0,0,0,.28); transition:opacity 70ms ease,transform 90ms ease,visibility 70ms ease; }
    #owner-desk .rail button[data-v-tooltip]:hover::after,#owner-desk .rail button[data-v-tooltip]:focus-visible::after { opacity:1;visibility:visible;transform:translate(0,-50%); }
    #owner-desk .hero[hidden], #owner-desk .vellara-workspace[hidden] { display:none !important; }
    .concierge-bars { height:190px; display:flex; align-items:flex-end; gap:10px; padding:12px 8px 0; }
    .concierge-bar-wrap { height:100%; flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:8px; }
    .concierge-bar { display:block; width:min(22px,70%); min-height:3px; border-radius:8px 8px 3px 3px; background:linear-gradient(180deg,var(--ch),var(--cl)); box-shadow:0 0 18px var(--glow); transition:height .35s ease; }
    .concierge-bar-wrap small { color:var(--mut); font-size:9px; white-space:nowrap; }
    .vellara-room-allocation { margin:0 !important; padding:20px !important; border:1px solid #E0A93B !important; border-radius:16px !important; background:#fff !important; box-shadow:0 5px 16px rgba(35,48,37,.045) !important; display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:12px; min-height:116px; height:116px; box-sizing:border-box; overflow:hidden; }
    .vellara-room-allocation[hidden] { display:none !important; }
    .vellara-room-legend[hidden] { display:none !important; }
    .vellara-ops-overview[hidden] { display:none !important; }
    .vellara-room-allocation-meta { width:44%; display:flex; flex-direction:column; align-items:flex-start; gap:3px; min-width:0; }
    .vellara-room-allocation-meta > div:first-child { font-size:10px !important; letter-spacing:.8px; font-weight:700; }
    .vellara-room-allocation-meta > div:nth-child(2) { font-size:16px !important; line-height:1.3; font-weight:650; }
    .vellara-room-allocation-meta > div:nth-child(3) { text-align:left; font-size:12px !important; }
    .vellara-room-allocation-map { display:flex; flex-wrap:wrap; align-items:center; gap:5px; min-width:0; max-height:34px; overflow:hidden; }
    .vellara-room-tile { width:25px; height:25px; padding:0; border:1px solid rgba(36,59,43,.08); border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:9px; line-height:1; font-weight:750; box-sizing:border-box; }
    .vellara-room-tile.available { background:#E9E5DA; color:#55584F; }
    .vellara-room-tile.booked { background:#E2B34D; color:#30230B; }
    .vellara-room-tile.allocating { background:#1F5C4A; color:#fff; border-color:#1F5C4A; box-shadow:0 0 0 3px rgba(31,92,74,.14),0 5px 12px rgba(31,92,74,.2); }
    .vellara-room-legend { display:flex; align-items:center; justify-content:flex-start; gap:7px; flex-wrap:wrap; color:#68736B; font-size:9px; line-height:1.2; padding-top:4px; }
    .vellara-room-legend span { display:inline-flex !important; flex:0 0 auto; align-items:center; gap:5px; white-space:nowrap; }
    .vellara-room-legend i { width:8px; height:8px; border-radius:3px; display:inline-block; }
    .vellara-ops-overview { margin:0 48px 28px; display:block; width:auto; }
    .vellara-ops-strip { width:100%; min-height:158px; background:#FFFEFB; border:1px solid #E0A93B; border-radius:18px; box-shadow:0 5px 16px rgba(35,48,37,.045); padding:22px 18px; box-sizing:border-box; transition:transform 220ms cubic-bezier(.2,.75,.25,1),background-color 220ms ease,box-shadow 220ms ease,border-color 220ms ease; }
    .vellara-ops-strip:hover { background:#FFFFFF; border-color:#1F5C4A; transform:translateY(-3px); box-shadow:0 12px 26px rgba(31,92,74,.13); }
    .vellara-ops-strip > div { transition:background-color 220ms ease; }
    .vellara-ops-strip > div:hover { background:rgba(31,92,74,.045); border-radius:12px; }
    .vellara-ops-strip > div { min-width:0; }
    .vellara-ops-title { font-family:inherit; font-size:10px; line-height:1.25; letter-spacing:.8px; font-weight:700; color:#8A5A00; text-transform:uppercase; margin:0 0 10px; }
    .vellara-ops-arrival-grid { display:flex; flex-wrap:wrap; gap:8px; align-items:flex-start; }
    .vellara-ops-arrival { min-width:0; border:1px solid #E7D5AD; border-radius:13px; padding:13px; background:#FFFEFB; }
    .vellara-ops-gauge { width:42px; height:42px; flex:0 0 42px; border-radius:50%; display:grid; place-items:center; background:conic-gradient(#D7A33D var(--occupancy),#EEE9DE 0); position:relative; }
    .vellara-ops-gauge:before { content:""; position:absolute; inset:5px; border-radius:50%; background:#fff; }
    .vellara-ops-gauge strong { position:relative; z-index:1; font:500 15px Fraunces,serif; color:#17382D; }
    @media (max-width:1100px) { .vellara-ops-strip { grid-template-columns:repeat(2,minmax(0,1fr)); row-gap:18px; } .vellara-ops-strip > div:nth-child(3) { border-left:0 !important; } }
    @media (max-width:760px) { .vellara-room-allocation { padding:16px !important; } .vellara-room-map-wrap { display:flex !important; width:100%; flex-direction:column; align-items:flex-start; justify-content:flex-start !important; gap:9px !important; } .vellara-room-legend { white-space:normal; } .vellara-ops-overview { margin:0 16px 20px; } .vellara-ops-strip { grid-template-columns:1fr 1fr; padding:16px 12px; gap:14px 0; } .vellara-ops-strip > div { padding:4px 12px !important; } .vellara-ops-strip > div:nth-child(3) { border-left:0 !important; } .vellara-ops-arrival-grid { display:flex; flex-wrap:wrap; } }
    .vellara-desk-card { transition: transform 220ms cubic-bezier(.2,.75,.25,1), box-shadow 220ms ease, border-color 220ms ease; will-change: transform; }
    .vellara-desk-card:hover { transform: translateY(-3px); box-shadow: 0 12px 28px rgba(20,45,35,.09); border-color: #D69B2D !important; }
    .vellara-card-link { cursor:pointer; }
    .vellara-card-link:focus-visible { outline:3px solid rgba(224,169,59,.58); outline-offset:4px; }
    .vellara-ops-strip [role="button"] { cursor:pointer; border-radius:10px; transition:background-color 180ms ease,transform 180ms ease; }
    .vellara-ops-strip [role="button"]:hover { background:rgba(31,92,74,.07); transform:translateY(-2px); }
    .vellara-ops-strip [role="button"]:focus-visible { outline:2px solid #D69B2D; outline-offset:3px; }
    .vellara-desk-action { display:inline-flex !important; align-items:center !important; justify-content:center !important; height:44px !important; min-height:44px !important; max-height:44px !important; width:172px !important; min-width:172px !important; max-width:172px !important; flex:0 0 44px !important; box-sizing:border-box !important; padding:0 16px !important; line-height:1 !important; transition: transform 180ms ease, background-color 180ms ease, box-shadow 180ms ease, border-color 180ms ease; background:#1F5C4A !important; background-color:#1F5C4A !important; border:1px solid #1F5C4A !important; color:#fff !important; opacity:1 !important; filter:none !important; border-radius:12px !important; font-size:13px !important; font-weight:650 !important; letter-spacing:.1px; box-shadow:0 2px 5px rgba(25,45,33,.12); cursor:pointer !important; }
    .vellara-desk-action:hover:not(:disabled) { background:#174A3C !important; background-color:#174A3C !important; border-color:#174A3C !important; transform:translateY(-2px); box-shadow:0 7px 16px rgba(25,45,33,.2); }
    .vellara-desk-action:active:not(:disabled) { transform:translateY(0) scale(.985); box-shadow:0 2px 5px rgba(25,45,33,.16); }
    .vellara-desk-action:focus-visible { outline:3px solid rgba(224,169,59,.55); outline-offset:3px; }
    .vellara-desk-action.secondary { background:#fff !important; background-color:#fff !important; border:1px solid #B9B2A0 !important; color:#14201C !important; box-shadow:none !important; }
    .vellara-desk-action.secondary:hover:not(:disabled) { background:#F7F5F0 !important; background-color:#F7F5F0 !important; border-color:#A69F8E !important; color:#14201C !important; }
    .vellara-desk-action:disabled { opacity:1 !important; cursor:not-allowed !important; box-shadow:none; }
    .vellara-desk-wave span { display:block; flex:0 0 4px; animation:vellara-signal 1.05s ease-in-out infinite alternate; transform-origin:center; }
    .vellara-desk-wave span:nth-child(3n) { animation-delay:-.35s; }
    .vellara-desk-wave span:nth-child(3n + 1) { animation-delay:-.7s; }
    @keyframes vellara-signal { from { transform:scaleY(.48); opacity:.68; } to { transform:scaleY(1); opacity:1; } }
    @media (prefers-reduced-motion: reduce) {
      .vellara-desk-card,.vellara-desk-action,.vellara-desk-wave span { transition:none !important; animation:none !important; }
      .vellara-desk-card:hover,.vellara-desk-action:hover:not(:disabled) { transform:none !important; }
    }
    @media (max-width: 760px) {
      .vellara-desk-action { width:100% !important; min-width:0 !important; max-width:100% !important; flex:0 0 44px !important; }
    }
  `;
  motionStyles.textContent += "\n    .vellara-knowledge-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}.vellara-knowledge-panel,.vellara-knowledge-test{background:#FFFEFB;border:1px solid #E5DFD2;border-radius:16px;padding:18px;min-width:0}.vellara-knowledge-panel-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:14px;border-bottom:1px solid #EEE9DF;margin-bottom:16px}.vellara-knowledge-panel-head strong{font:600 19px Fraunces,serif;color:#17382D}.vellara-knowledge-panel-head span{font-size:10px;color:#8A5A00}.vellara-knowledge-form{display:grid;gap:12px}.vellara-knowledge-label{display:grid;gap:6px;color:#6F674F;font-size:10px;font-weight:750;letter-spacing:.7px;text-transform:uppercase}.vellara-knowledge-textarea{width:100%;min-height:150px;resize:vertical;border:1px solid #DCD6C9;border-radius:10px;background:#FFFEFB;color:#243B2B;padding:12px;font:500 12px/1.6 Inter,sans-serif}.vellara-knowledge-textarea:focus{outline:none;border-color:#1F5C4A;box-shadow:0 0 0 3px rgba(31,92,74,.1)}.vellara-knowledge-note{font-size:11px;line-height:1.5;color:#766A50;background:#FBF7ED;border-left:3px solid #D9A43B;padding:10px 12px}.vellara-knowledge-status{font-size:11px;color:#1F5C4A;min-height:16px}.vellara-knowledge-actions,.vellara-knowledge-entry-actions{display:flex;gap:8px;flex-wrap:wrap}.vellara-knowledge-list{display:grid;gap:10px;max-height:680px;overflow:auto;overscroll-behavior:contain}.vellara-knowledge-entry{border:1px solid #EEE9DF;border-radius:12px;padding:13px}.vellara-knowledge-entry-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.vellara-knowledge-category{display:inline-flex;border-radius:999px;background:#E8F1EB;color:#1F5C4A;padding:4px 8px;font-size:9px;font-weight:750;text-transform:capitalize}.vellara-knowledge-scope{font-size:10px;color:#817966}.vellara-knowledge-entry>strong{display:block;color:#17382D;font-size:13px;margin-top:9px}.vellara-knowledge-entry>p,.vellara-knowledge-match p{color:#59645B;font-size:11px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;margin:7px 0 10px}.vellara-knowledge-action{border:1px solid #DCD6C9;border-radius:8px;background:#fff;color:#1F5C4A;padding:7px 10px;font-size:10px;font-weight:700}.vellara-knowledge-action.danger{color:#925A37}.vellara-knowledge-empty{padding:30px 14px;text-align:center;color:#7B786F;font-size:12px;line-height:1.6}.vellara-knowledge-test{margin-top:16px}.vellara-knowledge-test-form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px}.vellara-knowledge-test-result{margin-top:14px;color:#68736B;font-size:12px;line-height:1.6}.vellara-knowledge-test-result>strong{display:block;color:#17382D;margin-bottom:8px}.vellara-knowledge-match{border-top:1px solid #EEE9DF;padding:10px 0}.vellara-knowledge-match b{display:block;color:#17382D;margin-top:5px}.vellara-knowledge-match p{margin-bottom:0}@media(max-width:900px){.vellara-knowledge-grid{grid-template-columns:1fr}}@media(max-width:600px){.vellara-knowledge-test-form{grid-template-columns:1fr}.vellara-knowledge-panel,.vellara-knowledge-test{padding:14px}.vellara-knowledge-panel-head{align-items:flex-start}}\n";
  motionStyles.textContent += "\n    .vellara-workspace { margin:0 48px 40px; color:#14201C; }\n    .vellara-workspace-head { display:flex; align-items:flex-end; justify-content:space-between; gap:18px; margin-bottom:22px; }\n    .vellara-workspace-kicker { color:#8A5A00; font-size:10px; font-weight:750; letter-spacing:1.2px; text-transform:uppercase; margin-bottom:7px; }\n    .vellara-workspace-title { font:600 32px/1.12 Fraunces,serif; color:#17382D; }\n    .vellara-workspace-subtitle { color:#68736B; font-size:13px; margin-top:7px; }\n    .vellara-workspace-tools { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }\n    .vellara-workspace-input,.vellara-workspace-select { height:42px; border:1px solid #DCD6C9; border-radius:10px; background:#FFFEFB; color:#243B2B; padding:0 12px; font:500 12px Inter,sans-serif; outline:none; }\n    .vellara-workspace-input { width:260px; }\n    .vellara-workspace-input:focus,.vellara-workspace-select:focus { border-color:#1F5C4A; box-shadow:0 0 0 3px rgba(31,92,74,.1); }\n    .vellara-call-metrics { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; margin-bottom:18px; }\n    .vellara-call-metric { background:#FFFEFB; border:1px solid #E5DFD2; border-radius:14px; padding:16px 18px; min-width:0; }\n    .vellara-call-metric-label { font-size:10px; font-weight:750; letter-spacing:.85px; color:#8A5A00; text-transform:uppercase; }\n    .vellara-call-metric-value { font:500 30px/1 Fraunces,serif; color:#17382D; margin-top:10px; }\n    .vellara-call-metric-note { font-size:11px; color:#68736B; margin-top:6px; }\n    .vellara-call-layout { display:grid; grid-template-columns:minmax(0,1.7fr) minmax(280px,.85fr); gap:16px; align-items:start; }\n    .vellara-call-list-panel,.vellara-call-detail { background:#FFFEFB; border:1px solid #E5DFD2; border-radius:16px; overflow:hidden; min-width:0; }\n    .vellara-panel-heading { padding:17px 18px; display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #EEE9DF; }\n    .vellara-panel-heading strong { font:600 19px Fraunces,serif; color:#17382D; }\n    .vellara-panel-heading span { font-size:11px; color:#68736B; }\n    .vellara-call-table-wrap { overflow-x:auto; }\n    .vellara-call-table { width:100%; border-collapse:collapse; text-align:left; }\n    .vellara-call-table th { padding:12px 14px; font-size:9px; letter-spacing:.8px; text-transform:uppercase; color:#8A5A00; background:#F8F5EE; font-weight:750; white-space:nowrap; }\n    .vellara-call-table td { padding:14px; border-top:1px solid #F0ECE4; font-size:12px; color:#4F5B53; vertical-align:middle; }\n    .vellara-call-table tbody tr { cursor:pointer; transition:background .16s ease; }\n    .vellara-call-table tbody tr:hover { background:#F5F7F2; }\n    .vellara-call-table tbody tr.is-selected { background:#EEF4EF; box-shadow:inset 3px 0 #1F5C4A; }\n    .vellara-call-primary { display:block; color:#17382D; font-weight:650; font-size:12px; }\n    .vellara-call-secondary { display:block; color:#81877F; font-size:10px; margin-top:4px; }\n    .vellara-call-status { display:inline-flex; border-radius:999px; padding:5px 8px; background:#E8F1EB; color:#1F5C4A; font-size:10px; font-weight:700; text-transform:capitalize; white-space:nowrap; }\n    .vellara-call-status.is-alert { background:#FBEEDC; color:#94610B; }\n    .vellara-call-status.is-muted { background:#EFEEE9; color:#68736B; }\n    .vellara-call-row-action { border:0; background:transparent; color:#1F5C4A; font:650 11px Inter,sans-serif; cursor:pointer; white-space:nowrap; }\n    .vellara-call-empty { padding:46px 24px; text-align:center; }\n    .vellara-call-empty-mark { width:42px; height:42px; border-radius:13px; background:#F2EFE6; color:#8A5A00; display:grid; place-items:center; margin:0 auto 12px; font-size:19px; }\n    .vellara-call-empty strong { display:block; color:#17382D; font:600 18px Fraunces,serif; }\n    .vellara-call-empty p { max-width:360px; margin:7px auto 0; color:#68736B; font-size:12px; line-height:1.6; }\n    .vellara-call-detail-body { padding:18px; }\n    .vellara-call-detail-name { font:600 22px/1.2 Fraunces,serif; color:#17382D; overflow-wrap:anywhere; }\n    .vellara-call-detail-sub { color:#68736B; font-size:11px; margin-top:5px; overflow-wrap:anywhere; }\n    .vellara-call-detail-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:20px 0; }\n    .vellara-call-detail-field { border-top:1px solid #EEE9DF; padding-top:10px; min-width:0; }\n    .vellara-call-detail-field label { display:block; color:#8A5A00; font-size:9px; font-weight:750; letter-spacing:.7px; text-transform:uppercase; margin-bottom:5px; }\n    .vellara-call-detail-field span { display:block; color:#263D32; font-size:12px; line-height:1.4; overflow-wrap:anywhere; text-transform:capitalize; }\n    .vellara-call-summary { margin-top:15px; padding:14px; background:#F6F4EE; border-radius:11px; }\n    .vellara-call-summary label { display:block; color:#8A5A00; font-size:9px; font-weight:750; letter-spacing:.8px; text-transform:uppercase; margin-bottom:7px; }\n    .vellara-call-summary p { color:#4F5B53; font-size:12px; line-height:1.65; white-space:pre-wrap; overflow-wrap:anywhere; }\n    .vellara-call-detail-note { margin-top:14px; padding:12px; border-left:3px solid #D9A43B; background:#FBF7ED; color:#75684F; font-size:11px; line-height:1.55; }\n    @media(max-width:1000px) { .vellara-call-layout { grid-template-columns:1fr; } .vellara-call-detail { order:-1; } }\n    @media(max-width:760px) { .vellara-workspace { margin:0 16px 28px; } .vellara-workspace-head { display:block; } .vellara-workspace-tools { margin-top:16px; } .vellara-workspace-input { width:100%; flex:1 1 100%; } .vellara-call-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } .vellara-call-metric { padding:13px; } .vellara-call-metric-value { font-size:25px; } .vellara-call-detail { order:0; } }\n";

  motionStyles.textContent += `
    #owner-desk {
      --vellara-forest:#17382D;
      --vellara-green:#1F5C4A;
      --vellara-gold:#B99A62;
      --vellara-gold-deep:#8A5A00;
      --vellara-ivory:#F4F1E9;
      --vellara-surface:#FFFEFB;
      --vellara-line:#E5DFD2;
      --vellara-muted:#5F6C64;
      --vellara-shadow:0 8px 24px rgba(23,56,45,.055);
    }
    .vellara-workspace {
      width:auto;
      max-width:1600px;
      margin:0 auto 44px;
      padding:0 clamp(20px,3.2vw,52px);
      color:#14201C;
      box-sizing:border-box;
    }
    .vellara-workspace-head { align-items:flex-end; gap:24px; margin-bottom:24px; }
    .vellara-workspace-kicker { color:var(--vellara-gold-deep); letter-spacing:1.35px; margin-bottom:8px; }
    .vellara-workspace-title { color:var(--vellara-forest); letter-spacing:-.45px; }
    .vellara-workspace-subtitle { color:var(--vellara-muted); line-height:1.6; max-width:66ch; }
    .vellara-workspace-tools { gap:8px; }
    .vellara-workspace-input,.vellara-workspace-select {
      border-color:#D8D1C3;
      border-radius:11px;
      background:var(--vellara-surface);
      color:#263D32;
      min-height:44px;
      transition:border-color .18s ease,box-shadow .18s ease,background-color .18s ease;
    }
    .vellara-workspace-input::placeholder { color:#7B847D; opacity:1; }
    .vellara-workspace-input:focus,.vellara-workspace-select:focus {
      border-color:var(--vellara-green);
      box-shadow:0 0 0 3px rgba(31,92,74,.12);
      outline:none;
    }
    .vellara-call-metrics { gap:14px; margin-bottom:20px; }
    .vellara-call-metric {
      position:relative;
      padding:17px 19px 16px;
      border:1px solid var(--vellara-line);
      border-radius:15px;
      background:var(--vellara-surface);
      box-shadow:0 2px 8px rgba(23,56,45,.025);
      transition:border-color .18s ease,box-shadow .18s ease,background-color .18s ease;
    }
    .vellara-call-metric:before {
      content:"";
      position:absolute;
      left:18px;right:18px;top:0;
      height:2px;
      border-radius:0 0 2px 2px;
      background:linear-gradient(90deg,rgba(185,154,98,.85),rgba(185,154,98,.08));
    }
    .vellara-call-metric-label { color:#80602A; letter-spacing:.9px; line-height:1.4; }
    .vellara-call-metric-value { color:var(--vellara-forest); font-variant-numeric:tabular-nums; margin-top:9px; }
    .vellara-call-metric-note { color:var(--vellara-muted); line-height:1.5; }
    .vellara-call-layout {
      grid-template-columns:minmax(0,1.55fr) minmax(300px,.9fr);
      gap:16px;
      align-items:stretch;
    }
    .vellara-call-list-panel,.vellara-call-detail,.vellara-data-panel,
    .vellara-guest-list,.vellara-guest-detail {
      border-color:var(--vellara-line);
      border-radius:16px;
      background:var(--vellara-surface);
      box-shadow:0 2px 9px rgba(23,56,45,.025);
    }
    .vellara-panel-heading {
      min-height:60px;
      padding:16px 19px;
      background:linear-gradient(180deg,#FFFEFB,#FCFAF5);
      border-bottom-color:#ECE6DA;
      gap:12px;
    }
    .vellara-panel-heading strong { color:var(--vellara-forest); letter-spacing:-.15px; }
    .vellara-panel-heading span { color:var(--vellara-muted); }
    .vellara-call-table th { color:#80602A; background:#F7F4ED; }
    .vellara-call-table td { color:#536057; }
    .vellara-call-table tbody tr:focus-visible,
    .vellara-guest-item:focus-visible,
    .vellara-property-card:focus-visible,
    .vellara-call-row-action:focus-visible {
      outline:2px solid var(--vellara-green);
      outline-offset:-2px;
    }
    .vellara-call-primary { color:var(--vellara-forest); }
    .vellara-call-secondary { color:#68766D; }
    .vellara-call-status { letter-spacing:.1px; }
    .vellara-call-empty { padding:44px 24px; }
    .vellara-call-empty-mark { background:#F1EEE5; color:#89621F; }
    .vellara-call-empty p { color:var(--vellara-muted); line-height:1.7; }
    .vellara-call-detail { min-height:210px; }
    .vellara-call-detail-body { min-height:145px; }
    .vellara-call-detail-sub { color:var(--vellara-muted); line-height:1.6; }
    .vellara-guest-metrics,.vellara-data-layout,.vellara-guest-layout { gap:16px; }
    .vellara-guest-metrics { border-color:var(--vellara-gold); box-shadow:0 2px 9px rgba(23,56,45,.035); }
    .vellara-guest-metric-label { color:#53675B; }
    .vellara-guest-metric-note { color:var(--vellara-muted); }
    .vellara-property-card { border-color:#E5DFD2; border-radius:13px; background:#FFFEFB; }
    .vellara-property-card:hover { border-color:var(--vellara-gold); box-shadow:0 7px 18px rgba(23,56,45,.07); }
    .vellara-data-table th { color:#80602A; background:#F7F4ED; }
    .vellara-data-detail-title,.vellara-guest-name { color:var(--vellara-forest); }
    .vellara-data-detail-meta,.vellara-guest-contact { color:var(--vellara-muted); line-height:1.65; }
    @media(max-width:1000px) {
      .vellara-workspace { padding:0 24px; }
      .vellara-call-layout { grid-template-columns:minmax(0,1fr); }
    }
    @media(max-width:760px) {
      .vellara-workspace { margin-bottom:30px; padding:0 16px; }
      .vellara-workspace-head { margin-bottom:18px; }
      .vellara-workspace-title { font-size:28px; }
      .vellara-call-metrics { gap:10px; }
      .vellara-call-metric { padding:14px; }
      .vellara-call-metric:before { left:14px;right:14px; }
      .vellara-call-layout,.vellara-data-layout,.vellara-guest-layout { gap:12px; }
      .vellara-panel-heading { padding:14px 15px; }
      .vellara-call-detail { min-height:0; }
    }
    @media(prefers-reduced-motion:reduce) {
      .vellara-workspace *, .vellara-workspace *:before, .vellara-workspace *:after {
        scroll-behavior:auto !important;
        transition-duration:.01ms !important;
        animation-duration:.01ms !important;
        animation-iteration-count:1 !important;
      }
    }
  `;

  motionStyles.textContent += `
    /* VELLARA Pro Max pass 2: deliberate, visible hierarchy */
    .vellara-workspace {
      max-width:1720px !important;
      margin:0 auto 48px !important;
      padding:0 clamp(22px,3.15vw,54px) !important;
    }
    .vellara-workspace-head {
      align-items:flex-end !important;
      padding:0 0 22px !important;
      margin:0 0 24px !important;
      border-bottom:1px solid #DED7C9 !important;
      position:relative;
    }
    .vellara-workspace-head:after {
      content:"";
      position:absolute;
      bottom:-1px;
      left:0;
      width:72px;
      height:2px;
      background:#B99A62;
    }
    .vellara-workspace-kicker {
      display:inline-flex;
      align-items:center;
      padding:6px 9px;
      border:1px solid rgba(185,154,98,.42);
      border-radius:5px;
      background:#F5F0E5;
      color:#805A1D !important;
      font-size:9px !important;
      letter-spacing:1.45px !important;
      margin-bottom:11px !important;
    }
    .vellara-workspace-title {
      font-size:36px !important;
      line-height:1.08 !important;
      letter-spacing:-.8px !important;
    }
    .vellara-workspace-subtitle {
      margin-top:10px !important;
      font-size:13px !important;
      line-height:1.65 !important;
      max-width:62ch !important;
    }
    .vellara-workspace-tools { gap:9px !important; }
    .vellara-workspace-input,.vellara-workspace-select {
      min-height:46px !important;
      border-radius:8px !important;
      border-color:#D8D0C0 !important;
      box-shadow:0 1px 2px rgba(23,56,45,.025);
    }
    .vellara-workspace-input { width:290px !important; }
    .vellara-call-metrics {
      gap:13px !important;
      margin-bottom:22px !important;
    }
    .vellara-call-metric {
      min-height:126px;
      padding:18px 18px 16px 21px !important;
      border:1px solid #E1D9CB !important;
      border-left:3px solid #1F5C4A !important;
      border-radius:11px !important;
      background:linear-gradient(145deg,#FFFEFB 0%,#FBF9F3 100%) !important;
      box-shadow:0 3px 10px rgba(23,56,45,.045) !important;
      display:flex;
      flex-direction:column;
      justify-content:center;
      position:relative;
      overflow:hidden;
    }
    .vellara-call-metric:before {
      content:"";
      position:absolute;
      top:0;
      left:21px;
      width:38px;
      height:2px;
      background:#B99A62;
      opacity:.95;
    }
    .vellara-call-metric-label {
      font-size:9px !important;
      letter-spacing:1.05px !important;
      color:#80602A !important;
    }
    .vellara-call-metric-value {
      font-size:34px !important;
      line-height:1 !important;
      margin-top:12px !important;
      color:#17382D !important;
    }
    .vellara-call-metric-note {
      margin-top:7px !important;
      font-size:11px !important;
      color:#657168 !important;
    }
    .vellara-call-layout {
      grid-template-columns:minmax(0,1.48fr) minmax(330px,.92fr) !important;
      gap:18px !important;
      align-items:stretch !important;
    }
    .vellara-call-list-panel,.vellara-call-detail {
      border:1px solid #DED7C9 !important;
      border-radius:12px !important;
      box-shadow:0 4px 15px rgba(23,56,45,.045) !important;
      background:#FFFEFB !important;
    }
    .vellara-panel-heading {
      min-height:62px !important;
      padding:17px 20px !important;
      background:#F5F3EC !important;
      border-bottom:1px solid #DCCBAA !important;
    }
    .vellara-panel-heading strong {
      font-size:19px !important;
      letter-spacing:-.25px !important;
      color:#17382D !important;
    }
    .vellara-panel-heading span {
      font-size:10px !important;
      color:#68766D !important;
    }
    .vellara-call-empty {
      min-height:228px;
      display:flex;
      flex-direction:column;
      align-items:center;
      justify-content:center;
      padding:34px 24px !important;
      background:radial-gradient(ellipse at 50% 45%,rgba(239,237,226,.52),transparent 58%);
    }
    .vellara-call-empty-mark {
      width:46px !important;
      height:46px !important;
      border:1px solid rgba(185,154,98,.38);
      border-radius:13px !important;
      background:#F2EEE4 !important;
      color:#8A6426 !important;
      margin-bottom:14px !important;
    }
    .vellara-call-empty strong { font-size:19px !important; }
    .vellara-call-empty p { max-width:390px !important; font-size:12px !important; }
    .vellara-call-detail { min-height:100% !important; }
    .vellara-call-detail-body {
      min-height:210px;
      padding:22px !important;
      background:linear-gradient(180deg,#FFFEFB 0%,#FCFAF5 100%);
    }
    .vellara-call-table th {
      padding:13px 15px !important;
      background:#F4F1E9 !important;
      border-bottom:1px solid #E6DECF;
    }
    .vellara-call-table td { padding:15px !important; }
    .vellara-call-table tbody tr:hover { background:#F2F5F0 !important; }
    @media(max-width:1050px) {
      .vellara-call-layout { grid-template-columns:minmax(0,1fr) !important; }
      .vellara-call-detail { min-height:210px !important; }
    }
    @media(max-width:760px) {
      .vellara-workspace { padding:0 16px !important; margin-bottom:30px !important; }
      .vellara-workspace-head { padding-bottom:17px !important; }
      .vellara-workspace-title { font-size:29px !important; }
      .vellara-workspace-tools { width:100%; }
      .vellara-workspace-input { width:100% !important; }
      .vellara-call-metrics { grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:9px !important; }
      .vellara-call-metric { min-height:112px; padding:15px 12px 13px 15px !important; }
      .vellara-call-metric-value { font-size:29px !important; }
      .vellara-call-layout { gap:13px !important; }
      .vellara-panel-heading { padding:14px 15px !important; }
    }
  `;
  motionStyles.textContent += `
    .vellara-room-gallery { margin-top:18px; padding-top:17px; border-top:1px solid #EEE9DF; }
    .vellara-room-gallery-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; }
    .vellara-room-gallery-head strong { color:#17382D; font:600 17px Fraunces,serif; }
    .vellara-room-gallery-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
    .vellara-room-gallery-item { position:relative; aspect-ratio:1.15; overflow:hidden; border-radius:10px; background:#F2EFE8; border:1px solid #E5DFD2; }
    .vellara-room-gallery-item img { width:100%; height:100%; object-fit:cover; display:block; }
    .vellara-room-gallery-cover { position:absolute; left:6px; bottom:6px; border-radius:5px; padding:4px 6px; background:rgba(23,56,45,.88); color:#fff; font:700 8px Inter,sans-serif; letter-spacing:.4px; text-transform:uppercase; }
    .vellara-room-gallery-empty { padding:15px; border:1px dashed #D8D1C3; border-radius:11px; color:#68736B; font-size:11px; line-height:1.6; background:#FAF8F3; }
    .vellara-photo-form-overlay { position:fixed; inset:0; z-index:10020; display:grid; place-items:center; padding:20px; background:rgba(15,28,22,.55); backdrop-filter:blur(5px); }
    .vellara-photo-form-dialog { width:min(720px,100%); max-height:min(88vh,850px); overflow:auto; border:1px solid #B99A62; border-radius:18px; background:#FFFEFB; box-shadow:0 24px 70px rgba(10,25,17,.28); }
    .vellara-photo-form-head { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; padding:23px 25px 18px; border-bottom:1px solid #EEE9DF; }
    .vellara-photo-form-title { margin:0; color:#17382D; font:600 25px/1.15 Fraunces,serif; }
    .vellara-photo-form-intro { margin:7px 0 0; color:#68736B; font:12px/1.6 Inter,sans-serif; }
    .vellara-photo-form-close { width:34px; height:34px; flex:0 0 34px; border:1px solid #E5DFD2; border-radius:50%; background:#fff; color:#405247; font-size:20px; cursor:pointer; }
    .vellara-photo-form-body { padding:20px 25px 24px; }
    .vellara-photo-drop { display:block; padding:24px 18px; border:1px dashed #B99A62; border-radius:13px; text-align:center; background:#FAF8F2; cursor:pointer; }
    .vellara-photo-drop strong { display:block; color:#17382D; font:600 15px Fraunces,serif; }
    .vellara-photo-drop span { display:block; margin-top:6px; color:#68736B; font:11px/1.5 Inter,sans-serif; }
    .vellara-photo-drop input { display:block; width:100%; margin-top:13px; color:#526158; font:11px Inter,sans-serif; }
    .vellara-photo-preview-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; margin-top:15px; }
    .vellara-photo-preview { position:relative; min-width:0; border:1px solid #E5DFD2; border-radius:11px; overflow:hidden; background:#F5F2EB; }
    .vellara-photo-preview img { display:block; width:100%; aspect-ratio:1.25; object-fit:cover; }
    .vellara-photo-preview-meta { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 8px; color:#526158; font:10px Inter,sans-serif; }
    .vellara-photo-preview-meta button { border:0; background:transparent; color:#8B4B38; font:650 10px Inter,sans-serif; cursor:pointer; }
    .vellara-photo-form-message { min-height:18px; margin-top:12px; color:#8B4B38; font:11px/1.5 Inter,sans-serif; }
    .vellara-photo-form-actions { display:flex; justify-content:flex-end; gap:9px; margin-top:14px; }
    .vellara-photo-form-cancel { min-height:42px; padding:0 17px; border:1px solid #D8D1C3; border-radius:10px; background:#fff; color:#405247; font:600 12px Inter,sans-serif; cursor:pointer; }
    @media(max-width:600px) { .vellara-photo-form-overlay { padding:10px; } .vellara-photo-form-head,.vellara-photo-form-body { padding-left:17px; padding-right:17px; } .vellara-photo-preview-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } .vellara-room-gallery-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media(prefers-reduced-motion:reduce) { .vellara-photo-form-overlay { backdrop-filter:none; } }
  `;
  motionStyles.textContent += `
    /* VELLARA desk performance pass: avoid promoting every card to its own GPU layer. */
    #owner-desk { scroll-behavior:smooth; scroll-padding-top:20px; }
    #owner-desk { overscroll-behavior-y:contain; }
    .vellara-workspace,.vp { scroll-margin-top:18px; }
    .vellara-desk-card {
      will-change:auto !important;
      backface-visibility:visible !important;
      transform:none !important;
      transition:border-color 150ms ease,box-shadow 150ms ease,background-color 150ms ease !important;
    }
    @media(hover:hover) and (pointer:fine) {
      .vellara-desk-card:hover { transform:none !important; box-shadow:0 8px 20px rgba(20,45,35,.07) !important; }
    }
    .vellara-data-table-wrap,.vellara-guest-list-body,.vellara-property-list-body {
      overscroll-behavior:contain;
      -webkit-overflow-scrolling:touch;
      scrollbar-gutter:stable;
    }
    @media(prefers-reduced-motion:reduce) {
      #owner-desk { scroll-behavior:auto !important; }
      .vellara-desk-card { transition:none !important; }
    }
  `;
  motionStyles.textContent += `
    /* Shared interaction polish across every Owner Desk workspace. */
    #owner-desk .card,
    #owner-desk .vellara-desk-card,
    #owner-desk .vellara-delivery-metric,
    #owner-desk .vellara-delivery-list,
    #owner-desk .vellara-delivery-detail,
    #owner-desk .vellara-workspace-card,
    #owner-desk .vellara-ops-strip > div,
    #owner-desk .vellara-property-card,
    #owner-desk .vellara-booking-card,
    #owner-desk .vellara-guest-card {
      transform:translateY(0);
      transition:transform 220ms cubic-bezier(.2,.75,.25,1),box-shadow 220ms ease,border-color 220ms ease,background-color 220ms ease;
      will-change:transform;
    }
    #owner-desk .card:hover,
    #owner-desk .vellara-desk-card:hover,
    #owner-desk .vellara-delivery-metric:hover,
    #owner-desk .vellara-delivery-list:hover,
    #owner-desk .vellara-delivery-detail:hover,
    #owner-desk .vellara-workspace-card:hover,
    #owner-desk .vellara-ops-strip > div:hover,
    #owner-desk .vellara-property-card:hover,
    #owner-desk .vellara-booking-card:hover,
    #owner-desk .vellara-guest-card:hover {
      transform:translateY(-3px);
      border-color:color-mix(in srgb,var(--gold) 48%,var(--line));
      box-shadow:0 14px 30px rgba(0,0,0,.13),0 0 0 1px color-mix(in srgb,var(--gold) 10%,transparent);
    }
    #owner-desk .vellara-delivery-item{transition:background .2s ease,box-shadow .2s ease,transform .2s ease}
    #owner-desk .vellara-delivery-item:hover{transform:translateX(3px)}
    #owner-desk .vellara-delivery-metric small,
    #owner-desk .vellara-delivery-metric span{color:var(--mut)}
    #owner-desk .vellara-delivery-metric strong{color:var(--tx)}
    #owner-desk .vellara-workspace-kicker{color:var(--gold)}
    #owner-desk button:not(:disabled){transition:transform 180ms ease,box-shadow 180ms ease,background-color 180ms ease,border-color 180ms ease}
    #owner-desk button:not(:disabled):active{transform:translateY(0) scale(.985)}
    @media(prefers-reduced-motion:reduce){
      #owner-desk .card,#owner-desk .vellara-desk-card,#owner-desk .vellara-delivery-metric,
      #owner-desk .vellara-delivery-list,#owner-desk .vellara-delivery-detail,
      #owner-desk .vellara-workspace-card,#owner-desk .vellara-ops-strip > div,
      #owner-desk .vellara-property-card,#owner-desk .vellara-booking-card,#owner-desk .vellara-guest-card,
      #owner-desk .vellara-delivery-item{transition:none!important;transform:none!important}
    }
  `;
  motionStyles.textContent += `
    /* Scroll performance: keep the main document on native wheel scrolling. */
    html, #owner-desk {
      scroll-behavior:auto !important;
      overscroll-behavior-y:auto !important;
    }
    /* The fixed SVG turbulence layer forces expensive full-viewport compositing. */
    body::before { display:none !important; }
    /* Cards already have opaque gradient surfaces; blurring everything underneath is wasteful. */
    #owner-desk .card,
    #owner-desk .vellara-desk-card,
    #owner-desk .vellara-delivery-metric,
    #owner-desk .vellara-delivery-list,
    #owner-desk .vellara-delivery-detail,
    #owner-desk .vellara-workspace-card,
    #owner-desk .vellara-ops-strip > div,
    #owner-desk .vellara-property-card,
    #owner-desk .vellara-booking-card,
    #owner-desk .vellara-guest-card {
      -webkit-backdrop-filter:none !important;
      backdrop-filter:none !important;
      will-change:auto !important;
      transition:transform 160ms ease,border-color 160ms ease,box-shadow 160ms ease,background-color 160ms ease !important;
    }
    /* Promote only the item currently under the pointer, never every card at once. */
    #owner-desk .card:hover,
    #owner-desk .vellara-desk-card:hover,
    #owner-desk .vellara-delivery-metric:hover,
    #owner-desk .vellara-delivery-list:hover,
    #owner-desk .vellara-delivery-detail:hover,
    #owner-desk .vellara-workspace-card:hover,
    #owner-desk .vellara-ops-strip > div:hover,
    #owner-desk .vellara-property-card:hover,
    #owner-desk .vellara-booking-card:hover,
    #owner-desk .vellara-guest-card:hover {
      transform:translateY(-2px);
    }
    @media(prefers-reduced-motion:reduce) {
      #owner-desk .card,
      #owner-desk .vellara-desk-card,
      #owner-desk .vellara-delivery-metric,
      #owner-desk .vellara-delivery-list,
      #owner-desk .vellara-delivery-detail,
      #owner-desk .vellara-workspace-card,
      #owner-desk .vellara-ops-strip > div,
      #owner-desk .vellara-property-card,
      #owner-desk .vellara-booking-card,
      #owner-desk .vellara-guest-card { transition:none !important; transform:none !important; }
    }
  `;
  motionStyles.textContent += `
    /* During active scrolling, suspend decorative motion and shadows to protect frame time. */
    body.vellara-is-scrolling #owner-desk .card,
    body.vellara-is-scrolling #owner-desk .vellara-desk-card,
    body.vellara-is-scrolling #owner-desk .vellara-delivery-metric,
    body.vellara-is-scrolling #owner-desk .vellara-delivery-list,
    body.vellara-is-scrolling #owner-desk .vellara-delivery-detail,
    body.vellara-is-scrolling #owner-desk .vellara-workspace-card,
    body.vellara-is-scrolling #owner-desk .vellara-ops-strip > div,
    body.vellara-is-scrolling #owner-desk .vellara-property-card,
    body.vellara-is-scrolling #owner-desk .vellara-booking-card,
    body.vellara-is-scrolling #owner-desk .vellara-guest-card {
      transition:none !important;
      transform:none !important;
      box-shadow:none !important;
      filter:none !important;
    }
    @media(hover:hover) and (pointer:fine) {
      #owner-desk .vellara-data-table-wrap,
      #owner-desk .vellara-guest-list-body,
      #owner-desk .vellara-property-list-body {
        overscroll-behavior:auto !important;
      }
    }
  `;
  if (!isNativeConcierge) document.head.append(motionStyles);
  else {
    // Preserve the supplied desk card/navigation appearance. Retain styles used by unrelated operational panels.
    const nativeMotion = motionStyles.textContent.split("/* Shared interaction polish")[0];
    motionStyles.textContent = nativeMotion;
    document.head.append(motionStyles);
  }
  if (!document.documentElement.dataset.vellaraScrollPerf) {
    document.documentElement.dataset.vellaraScrollPerf = "1";
    let scrollEndTimer: number | undefined;
    let scrollFrame = 0;
    const markDeskScrolling = () => {
      if (!scrollFrame) {
        scrollFrame = window.requestAnimationFrame(() => {
          scrollFrame = 0;
          document.body.classList.add("vellara-is-scrolling");
        });
      }
      window.clearTimeout(scrollEndTimer);
      scrollEndTimer = window.setTimeout(() => {
        document.body.classList.remove("vellara-is-scrolling");
      }, 130);
    };
    window.addEventListener("scroll", markDeskScrolling, { capture: true, passive: true });
    window.addEventListener("wheel", markDeskScrolling, { passive: true });
    window.addEventListener("touchmove", markDeskScrolling, { passive: true });
  }

  const workspaceSwitchStyles = document.createElement("style");
  workspaceSwitchStyles.textContent = `
    .vellara-workspace-switcher{position:relative;display:inline-flex;align-items:center;flex:0 0 auto;margin:0}
    .vellara-workspace-trigger{width:38px;height:38px;display:grid;place-items:center;padding:0;border:1px solid #D9CFBA;border-radius:50%;background:#FFFCF5;color:#17382D;cursor:pointer;box-shadow:0 1px 3px rgba(30,40,30,.04);transition:background .16s ease,border-color .16s ease,transform .16s ease}
    .vellara-workspace-trigger:hover,.vellara-workspace-trigger[aria-expanded="true"]{background:#F2EBDD;border-color:#B99A62;transform:translateY(-1px)}
    .vellara-workspace-trigger svg{width:17px;height:17px;display:block}
    .vellara-workspace-menu{position:absolute;top:calc(100% + 9px);right:0;z-index:12000;width:min(290px,calc(100vw - 32px));max-height:min(360px,calc(100dvh - 112px));overflow-y:auto;overscroll-behavior:contain;padding:8px;border:1px solid #D9CFBA;border-radius:13px;background:#FFFEFB;box-shadow:0 16px 42px rgba(25,35,27,.18);display:grid;gap:4px}
    .vellara-workspace-menu[hidden]{display:none}
    .vellara-workspace-menu-label{padding:7px 9px 5px;color:#8A7651;font:750 9px Inter,sans-serif;letter-spacing:.9px;text-transform:uppercase}
    .vellara-workspace-option,.vellara-workspace-create{width:100%;min-height:39px;display:flex;align-items:center;gap:9px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:#34483C;text-align:left;font:600 11px Inter,sans-serif;cursor:pointer}
    .vellara-workspace-option:hover,.vellara-workspace-create:hover{background:#F4F1E8}
    .vellara-workspace-option[aria-current="true"]{background:#EAF0E9;color:#1F5C4A}
    .vellara-workspace-option .workspace-check{margin-left:auto;color:#1F5C4A;font-size:13px}
    .vellara-workspace-option small{display:block;margin-top:3px;color:#8A8C80;font:500 9px Inter,sans-serif;text-transform:capitalize}
    .vellara-workspace-menu-divider{height:1px;margin:4px 2px;background:#EEE8DC}
    .vellara-workspace-create{color:#1F5C4A;font-weight:750}
    .vellara-workspace-overlay{position:fixed;inset:0;z-index:11000;display:grid;place-items:center;padding:18px;background:rgba(12,25,19,.58);backdrop-filter:blur(5px)}
    .vellara-workspace-dialog{width:min(480px,100%);padding:24px;border:1px solid #B99A62;border-radius:16px;background:#FFFEFB;color:#17382D;box-shadow:0 24px 70px rgba(0,0,0,.25)}
    .vellara-workspace-dialog h2{margin:0;font:600 25px/1.15 Fraunces,Georgia,serif}
    .vellara-workspace-dialog p{margin:8px 0 18px;color:#68736B;font:12px/1.6 Inter,sans-serif}
    .vellara-workspace-dialog label{display:grid;gap:6px;margin:12px 0;color:#53675B;font:750 10px Inter,sans-serif;letter-spacing:.5px;text-transform:uppercase}
    .vellara-workspace-dialog input,.vellara-workspace-dialog select{width:100%;height:44px;padding:0 12px;border:1px solid #D8D1C3;border-radius:9px;background:#fff;color:#243B2B;font:500 13px Inter,sans-serif;text-transform:none;letter-spacing:0}
    .vellara-workspace-dialog .actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}
    .vellara-workspace-dialog .actions button{height:42px;padding:0 15px;border:1px solid #D8D1C3;border-radius:9px;background:#fff;color:#53675B;font:700 11px Inter,sans-serif;cursor:pointer}
    .vellara-workspace-dialog .actions button.primary{border-color:#B99A62;background:#17382D;color:#fff}
    .vellara-workspace-dialog .message{min-height:16px;margin-top:10px;color:#9A4B35;font:11px/1.5 Inter,sans-serif}
    @media(max-width:650px){.vellara-workspace-menu{right:0;max-width:calc(100vw - 24px)}}
  `;
  document.head.append(workspaceSwitchStyles);
  const guestStyles = document.createElement("style");
  guestStyles.textContent = `.vellara-guest-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:#FFFEFB;border:1px solid #B99A62;border-radius:14px;overflow:hidden;margin:0 0 18px;box-shadow:0 2px 8px rgba(45,55,42,.035)}.vellara-guest-metric{min-width:0;padding:16px 20px;position:relative}.vellara-guest-metric+.vellara-guest-metric:before{content:"";position:absolute;left:0;top:18%;height:64%;width:1px;background:#7B9A83}.vellara-guest-metric-label{font-size:10px;font-weight:750;letter-spacing:.35px;color:#53675B}.vellara-guest-metric-value{font:600 27px/1.2 Fraunces,serif;color:#1F5C4A;margin:5px 0 3px}.vellara-guest-metric-note{font-size:10px;color:#81877F;line-height:1.4}@media(max-width:760px){.vellara-guest-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.vellara-guest-metric:nth-child(3):before{display:none}.vellara-guest-metric:nth-child(n+3){border-top:1px solid #E5DFD2}.vellara-guest-metric{padding:13px 14px}}.vellara-guest-layout{display:grid;grid-template-columns:minmax(280px,.9fr) minmax(0,1.5fr);gap:16px;align-items:start}.vellara-guest-list,.vellara-guest-detail{background:#FFFEFB;border:1px solid #E5DFD2;border-radius:16px;overflow:hidden;min-width:0}.vellara-guest-list-body{max-height:620px;overflow:auto}.vellara-guest-item{width:100%;border:0;border-bottom:1px solid #F0ECE4;background:transparent;padding:14px 16px;display:flex;align-items:center;gap:12px;text-align:left;cursor:pointer}.vellara-guest-item:hover{background:#F7F6F0}.vellara-guest-item.is-selected{background:#EEF4EF;box-shadow:inset 3px 0 #1F5C4A}.vellara-guest-avatar{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;flex:0 0 38px;background:#E9EEE8;color:#1F5C4A;font:600 14px Fraunces,serif}.vellara-guest-item-copy{min-width:0;flex:1}.vellara-guest-item-name{display:block;color:#17382D;font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vellara-guest-item-meta{display:block;color:#81877F;font-size:10px;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vellara-guest-source{color:#8A5A00;font-size:9px;font-weight:750;text-transform:uppercase;white-space:nowrap}.vellara-guest-profile{padding:20px;border-bottom:1px solid #EEE9DF}.vellara-guest-name{font:600 25px/1.15 Fraunces,serif;color:#17382D;overflow-wrap:anywhere}.vellara-guest-contact{color:#68736B;font-size:11px;line-height:1.8;margin-top:8px;white-space:pre-line}.vellara-guest-section{padding:17px 20px;border-bottom:1px solid #EEE9DF}.vellara-guest-section-title{color:#8A5A00;font-size:9px;font-weight:800;letter-spacing:.9px;text-transform:uppercase;margin-bottom:12px}.vellara-guest-row{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid #F0ECE4;font-size:11px;color:#4F5B53}.vellara-guest-row strong{display:block;color:#17382D;font-size:11px;margin-bottom:4px}.vellara-guest-empty{padding:38px 20px;text-align:center;color:#68736B;font-size:12px;line-height:1.6}@media(max-width:900px){.vellara-guest-layout{grid-template-columns:1fr}.vellara-guest-list-body{max-height:340px}}`;
  document.head.append(guestStyles);
  const bookingPropertyStyles = document.createElement("style");
  bookingPropertyStyles.textContent = `
    .vellara-add-room-button{width:auto !important;min-width:132px !important;max-width:none !important;flex:0 0 auto !important;padding:0 15px !important}.vellara-room-form-overlay{position:fixed;inset:0;z-index:10050;display:grid;place-items:center;padding:20px;background:rgba(13,30,23,.52);backdrop-filter:blur(5px)}
    .vellara-room-form-dialog{width:min(620px,100%);max-height:min(88vh,820px);overflow:auto;background:#FFFEFB;border:1px solid #B99A62;border-radius:18px;box-shadow:0 24px 70px rgba(12,29,22,.28);padding:24px}
    .vellara-room-form-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding-bottom:18px;border-bottom:1px solid #E9E2D5}
    .vellara-room-form-title{font:600 25px/1.15 Fraunces,serif;color:#17382D}
    .vellara-room-form-close{width:34px;height:34px;border:1px solid #E5DFD2;border-radius:50%;background:#F7F4ED;color:#53675B;font-size:22px;cursor:pointer}
    .vellara-room-form{display:grid;grid-template-columns:1fr 1fr;gap:13px;padding-top:18px}
    .vellara-room-form-field{display:flex;flex-direction:column;gap:6px;min-width:0;color:#53675B;font:700 10px Inter,sans-serif;letter-spacing:.45px;text-transform:uppercase}
    .vellara-room-form-field input,.vellara-room-form-field select,.vellara-room-form-field textarea{width:100%;min-height:42px;padding:10px 12px;border:1px solid #DCD6C9;border-radius:10px;background:#fff;color:#243B2B;font:500 12px Inter,sans-serif;letter-spacing:0;text-transform:none;outline:none}
    .vellara-room-form-field input:focus,.vellara-room-form-field select:focus,.vellara-room-form-field textarea:focus{border-color:#1F5C4A;box-shadow:0 0 0 3px rgba(31,92,74,.1)}
    .vellara-room-form-notes,.vellara-room-form-message,.vellara-room-form-actions{grid-column:1/-1}
    .vellara-room-form-message{min-height:16px;color:#A13D31;font:500 11px Inter,sans-serif}
    .vellara-room-form-actions{display:flex;justify-content:flex-end;gap:9px;padding-top:5px}
    .vellara-room-form-cancel{height:44px;padding:0 17px;border:1px solid #D8D1C3;border-radius:10px;background:#fff;color:#53675B;font:650 12px Inter,sans-serif;cursor:pointer}
    @media(max-width:560px){.vellara-room-form-dialog{padding:18px}.vellara-room-form{grid-template-columns:1fr}.vellara-room-form-notes,.vellara-room-form-message,.vellara-room-form-actions{grid-column:1}}
    .vellara-data-layout{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(280px,.85fr);gap:16px;align-items:start}
    .vellara-data-panel{background:#FFFEFB;border:1px solid #E5DFD2;border-radius:16px;overflow:hidden;min-width:0}
    .vellara-data-table-wrap{overflow:auto}
    .vellara-data-table{width:100%;border-collapse:collapse;text-align:left}
    .vellara-data-table th{padding:12px 14px;font-size:9px;letter-spacing:.8px;text-transform:uppercase;color:#8A5A00;background:#F8F5EE;font-weight:750;white-space:nowrap}
    .vellara-data-table td{padding:13px 14px;border-top:1px solid #F0ECE4;font-size:11px;color:#4F5B53;vertical-align:middle}
    .vellara-data-table tbody tr{cursor:pointer}
    .vellara-data-table tbody tr:hover{background:#F5F7F2}
    .vellara-data-table tbody tr.is-selected{background:#EEF4EF;box-shadow:inset 3px 0 #1F5C4A}
    .vellara-property-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    .vellara-property-card{border:1px solid #E5DFD2;border-radius:14px;background:#FFFEFB;padding:16px;min-width:0;text-align:left;cursor:pointer}
    .vellara-property-card.is-selected{border-color:#1F5C4A;background:#F2F6F1;box-shadow:inset 0 0 0 1px #1F5C4A}
    .vellara-property-card strong{display:block;color:#17382D;font:600 17px Fraunces,serif;margin:8px 0 4px;overflow-wrap:anywhere}
    .vellara-property-card span{display:block;color:#68736B;font-size:10px;line-height:1.5}
    .vellara-data-detail{padding:18px}
    .vellara-data-detail-title{font:600 22px/1.2 Fraunces,serif;color:#17382D;overflow-wrap:anywhere}
    .vellara-data-detail-meta{color:#68736B;font-size:11px;line-height:1.7;margin-top:6px;overflow-wrap:anywhere}
    .vellara-data-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0}
    .vellara-data-field{border-top:1px solid #EEE9DF;padding-top:10px;min-width:0}
    .vellara-data-field label{display:block;color:#8A5A00;font-size:9px;font-weight:750;letter-spacing:.7px;text-transform:uppercase;margin-bottom:5px}
    .vellara-data-field span{display:block;color:#263D32;font-size:11px;line-height:1.45;overflow-wrap:anywhere}
    .vellara-data-empty{padding:42px 22px;text-align:center;color:#68736B;font-size:12px;line-height:1.65}
    .vellara-data-empty strong{display:block;color:#17382D;font:600 18px Fraunces,serif;margin-bottom:6px}
    @media(max-width:1000px){.vellara-data-layout{grid-template-columns:1fr}.vellara-property-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:760px){.vellara-data-fields{grid-template-columns:1fr 1fr}.vellara-property-grid{grid-template-columns:1fr 1fr}}
    /* Add Property: theme-aware VELLARA desk surface. */
    .vellara-property-form-dialog{width:min(700px,100%);max-height:min(88vh,860px);padding:30px;background:var(--bg);color:var(--tx);border:1px solid var(--gold);border-radius:20px;box-shadow:var(--sh);color-scheme:light}
    html[data-theme="dark"] .vellara-property-form-dialog{color-scheme:dark}
    .vellara-property-form-dialog .vellara-room-form-head{border-color:var(--line);padding-bottom:20px}
    .vellara-property-form-dialog .vellara-room-form-title{color:var(--tx);font:600 29px/1.12 Fraunces,Georgia,serif;letter-spacing:-.02em;margin:7px 0 9px}
    .vellara-property-form-dialog .vellara-room-form-intro{max-width:540px;color:var(--mut);font:500 13px/1.65 Manrope,system-ui,sans-serif;margin:0}
    .vellara-property-form-dialog .vellara-room-form-close{width:38px;height:38px;border:1px solid var(--line);border-radius:12px;background:var(--s1);color:var(--mut);font-size:22px;transition:background .18s,border-color .18s,color .18s,transform .18s}
    .vellara-property-form-dialog .vellara-room-form-close:hover{background:var(--glow);border-color:var(--gold);color:var(--tx);transform:rotate(90deg)}
    .vellara-property-form{gap:16px;padding-top:22px}
    .vellara-property-form .vellara-room-form-field{gap:8px;color:var(--mut);font:750 10px/1.4 Manrope,system-ui,sans-serif;letter-spacing:.09em}
    .vellara-property-form .vellara-room-form-field input,.vellara-property-form .vellara-room-form-field select,.vellara-property-form .vellara-room-form-field textarea{min-height:48px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--s1);color:var(--tx);font:500 13px/1.4 Manrope,system-ui,sans-serif;box-shadow:inset 0 1px 2px rgba(0,0,0,.025);transition:border-color .18s,box-shadow .18s,background .18s}
    .vellara-property-form .vellara-room-form-field input::placeholder,.vellara-property-form .vellara-room-form-field textarea::placeholder{color:var(--mut);opacity:.72}
    .vellara-property-form .vellara-room-form-field input:focus,.vellara-property-form .vellara-room-form-field textarea:focus{border-color:var(--gold);outline:0;box-shadow:0 0 0 3px var(--glow)}
    .vellara-property-form .vellara-room-form-required{color:var(--gold);font-weight:800}
    .vellara-property-form .vellara-room-form-notes textarea{min-height:104px;resize:vertical}
    .vellara-property-form .vellara-room-form-message{min-height:18px;color:var(--gold);font:600 12px/1.5 Manrope,system-ui,sans-serif}
    .vellara-property-form .vellara-room-form-actions{align-items:center;border-top:1px solid var(--line);padding-top:18px;margin-top:2px}
    .vellara-property-form .vellara-room-form-cancel{height:46px;padding:0 20px;border:1px solid var(--line);border-radius:12px;background:var(--s1);color:var(--tx);font:700 12px Manrope,system-ui,sans-serif;transition:border-color .18s,background .18s}
    .vellara-property-form .vellara-room-form-cancel:hover{border-color:var(--gold);background:var(--glow)}
    .vellara-property-form-dialog .vellara-desk-action,.vellara-property-form .vellara-desk-action{min-height:46px;padding:0 22px;border:1px solid var(--gold);border-radius:12px;background:var(--gold);color:var(--bg);font:750 12px Manrope,system-ui,sans-serif;box-shadow:0 8px 20px var(--glow);transition:transform .18s,filter .18s,box-shadow .18s}
    .vellara-property-form .vellara-desk-action:hover{filter:brightness(1.06);transform:translateY(-1px);box-shadow:0 12px 24px var(--glow)}
    .vellara-property-form .vellara-desk-action:disabled{opacity:.62;cursor:wait;transform:none}
    @media(max-width:560px){.vellara-property-form-dialog{padding:20px 18px;border-radius:18px}.vellara-property-form{grid-template-columns:1fr}.vellara-property-form .vellara-room-form-notes,.vellara-property-form .vellara-room-form-message,.vellara-property-form .vellara-room-form-actions{grid-column:1}.vellara-property-form .vellara-room-form-actions{flex-direction:column-reverse;align-items:stretch}.vellara-property-form .vellara-room-form-actions button{width:100%}}
  `;
  document.head.append(bookingPropertyStyles);



  const proMaxWorkspaceStyles = document.createElement("style");
  proMaxWorkspaceStyles.textContent = `
    /* VELLARA Pro Max: Guest Inbox, Bookings and Properties */
    .vellara-guest-metrics {
      min-height:112px !important;
      border:1px solid #B99A62 !important;
      border-radius:12px !important;
      background:linear-gradient(110deg,#FFFEFB 0%,#FAF8F1 100%) !important;
      box-shadow:0 4px 14px rgba(23,56,45,.045) !important;
    }
    .vellara-guest-metric { padding:19px 22px !important; }
    .vellara-guest-metric+.vellara-guest-metric:before {
      top:20% !important;
      height:60% !important;
      width:2px !important;
      background:#7B9A83 !important;
      opacity:.8;
    }
    .vellara-guest-metric-label {
      color:#53675B !important;
      font-size:9px !important;
      letter-spacing:.8px !important;
      text-transform:uppercase;
    }
    .vellara-guest-metric-value {
      color:#1F5C4A !important;
      font-size:29px !important;
      line-height:1.05 !important;
      margin:8px 0 5px !important;
      font-variant-numeric:tabular-nums;
    }
    .vellara-guest-metric-note { color:#778078 !important; font-size:10px !important; }
    .vellara-guest-layout { grid-template-columns:minmax(285px,.82fr) minmax(0,1.48fr) !important; gap:17px !important; }
    .vellara-guest-list,.vellara-guest-detail,.vellara-data-panel {
      border:1px solid #E1D9CB !important;
      border-radius:12px !important;
      box-shadow:0 4px 14px rgba(23,56,45,.04) !important;
      background:#FFFEFB !important;
    }
    .vellara-guest-list-body { max-height:650px !important; }
    .vellara-guest-item {
      min-height:68px;
      padding:13px 16px !important;
      border-bottom:1px solid #EEE9DF !important;
      transition:background .16s ease,box-shadow .16s ease;
    }
    .vellara-guest-item:hover { background:#F4F5EF !important; }
    .vellara-guest-item.is-selected {
      background:#EDF3ED !important;
      box-shadow:inset 3px 0 #1F5C4A !important;
    }
    .vellara-guest-avatar {
      width:40px !important;height:40px !important;flex-basis:40px !important;
      border:1px solid #D7E1D6;
      background:#EAF0E9 !important;
    }
    .vellara-guest-item-name { font-size:12px !important; color:#17382D !important; }
    .vellara-guest-item-meta { font-size:10px !important; color:#758078 !important; }
    .vellara-guest-source {
      padding:4px 7px;
      border-radius:4px;
      background:#F4EFE3;
      color:#805A1D !important;
      font-size:8px !important;
      letter-spacing:.5px;
    }
    .vellara-guest-profile {
      padding:24px !important;
      background:linear-gradient(110deg,#FFFEFB,#F9F7F0);
      border-bottom:1px solid #E8E0D2 !important;
    }
    .vellara-guest-name { font-size:27px !important; letter-spacing:-.45px; }
    .vellara-guest-section { padding:19px 22px !important; border-bottom:1px solid #EEE9DF !important; }
    .vellara-guest-section-title,.vellara-data-field label {
      color:#80602A !important;
      font-size:9px !important;
      letter-spacing:1px !important;
    }
    .vellara-guest-row { padding:12px 0 !important; font-size:11px !important; }
    .vellara-guest-row strong { color:#17382D !important; font-size:12px !important; }
    .vellara-data-layout { grid-template-columns:minmax(0,1.62fr) minmax(300px,.86fr) !important; gap:17px !important; }
    .vellara-data-table-wrap { border-radius:0 0 12px 12px; }
    .vellara-data-table th {
      padding:14px 15px !important;
      background:#F3F1E9 !important;
      color:#80602A !important;
      font-size:9px !important;
      letter-spacing:.85px !important;
      border-bottom:1px solid #E4D9C4;
    }
    .vellara-data-table td { padding:15px !important; font-size:11px !important; }
    .vellara-data-table tbody tr { transition:background .15s ease; }
    .vellara-data-table tbody tr:hover { background:#F4F5EF !important; }
    .vellara-data-table tbody tr.is-selected {
      background:#EDF3ED !important;
      box-shadow:inset 3px 0 #1F5C4A !important;
    }
    .vellara-data-detail { padding:22px !important; }
    .vellara-data-detail-title { font-size:25px !important; letter-spacing:-.35px; }
    .vellara-data-detail-meta { color:#68766D !important; line-height:1.75 !important; }
    .vellara-data-fields { gap:14px 16px !important; margin:22px 0 !important; }
    .vellara-data-field { padding-top:12px !important; border-top:1px solid #E9E3D8 !important; }
    .vellara-data-field span { color:#263D32 !important; font-size:12px !important; }
    .vellara-property-grid { grid-template-columns:repeat(3,minmax(0,1fr)) !important; gap:13px !important; padding:18px !important; }
    .vellara-property-card {
      min-height:112px;
      padding:17px !important;
      border:1px solid #E3DCCF !important;
      border-radius:11px !important;
      background:linear-gradient(145deg,#FFFEFB,#FAF8F2) !important;
      box-shadow:0 2px 7px rgba(23,56,45,.025);
      transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease,background .16s ease;
    }
    .vellara-property-card:hover {
      transform:translateY(-2px);
      border-color:#B99A62 !important;
      box-shadow:0 7px 16px rgba(23,56,45,.07) !important;
    }
    .vellara-property-card.is-selected {
      border-color:#1F5C4A !important;
      background:#EDF3ED !important;
      box-shadow:inset 0 0 0 1px #1F5C4A !important;
    }
    .vellara-property-card strong { font-size:18px !important; margin:10px 0 5px !important; }
    .vellara-property-card span { color:#68766D !important; font-size:10px !important; }
    .vellara-data-empty,.vellara-guest-empty {
      padding:48px 24px !important;
      background:radial-gradient(ellipse at 50% 45%,rgba(239,237,226,.5),transparent 62%);
    }
    .vellara-data-empty strong { color:#17382D !important; font-size:20px !important; }
    @media(max-width:1000px) {
      .vellara-data-layout { grid-template-columns:minmax(0,1fr) !important; }
      .vellara-property-grid { grid-template-columns:repeat(2,minmax(0,1fr)) !important; }
    }
    @media(max-width:900px) {
      .vellara-guest-layout { grid-template-columns:minmax(0,1fr) !important; }
      .vellara-guest-list-body { max-height:360px !important; }
    }
    @media(max-width:760px) {
      .vellara-guest-metrics { min-height:0 !important; }
      .vellara-guest-metric { padding:14px !important; }
      .vellara-guest-metric-value { font-size:25px !important; }
      .vellara-guest-profile { padding:19px !important; }
      .vellara-guest-section { padding:16px !important; }
      .vellara-property-grid { grid-template-columns:repeat(2,minmax(0,1fr)) !important; padding:12px !important; gap:9px !important; }
      .vellara-property-card { min-height:104px; padding:13px !important; }
      .vellara-data-detail { padding:17px !important; }
      .vellara-data-fields { grid-template-columns:1fr 1fr !important; }
    }
    @media(prefers-reduced-motion:reduce) {
      .vellara-guest-item,.vellara-property-card,.vellara-data-table tbody tr { transition:none !important; }
      .vellara-property-card:hover { transform:none !important; }
    }
  `;
  document.head.append(proMaxWorkspaceStyles);

  const roomFormProMaxStyles = document.createElement("style");
  roomFormProMaxStyles.textContent = `
    /* Pro Max refinement: consistent, calm, high-clarity room-entry form */
    .vellara-room-form-overlay {
      padding:24px;
      background:rgba(14,31,24,.56);
      backdrop-filter:blur(7px);
    }
    .vellara-room-form-dialog {
      width:min(660px,100%);
      max-height:min(88dvh,780px);
      padding:28px;
      border:1px solid rgba(185,154,98,.9);
      border-radius:20px;
      background:linear-gradient(180deg,#FFFEFB 0%,#FBFAF6 100%);
      box-shadow:0 28px 80px rgba(12,29,22,.3),0 4px 16px rgba(12,29,22,.08);
      animation:vellara-room-dialog-in 190ms cubic-bezier(.2,.75,.25,1) both;
    }
    @keyframes vellara-room-dialog-in {
      from { opacity:0; transform:translateY(8px) scale(.985); }
      to { opacity:1; transform:translateY(0) scale(1); }
    }
    .vellara-room-form-head {
      align-items:flex-start;
      padding-bottom:20px;
      border-bottom:1px solid #EAE4D9;
    }
    .vellara-room-form-head .vellara-workspace-kicker {
      margin-bottom:7px;
      font-size:9px;
      letter-spacing:1.25px;
    }
    .vellara-room-form-title {
      font-size:27px;
      line-height:1.12;
      letter-spacing:-.45px;
    }
    .vellara-room-form-intro {
      max-width:470px;
      margin:8px 0 0;
      color:#68766D;
      font:400 12px/1.6 Inter,sans-serif;
    }
    .vellara-room-form-close {
      flex:0 0 38px;
      width:38px;
      height:38px;
      border-color:#E4DED2;
      background:#F7F5EF;
      transition:background .16s ease,border-color .16s ease,transform .16s ease;
    }
    .vellara-room-form-close:hover {
      background:#EFECE3;
      border-color:#B99A62;
      transform:rotate(4deg);
    }
    .vellara-room-form {
      grid-template-columns:repeat(2,minmax(0,1fr));
      gap:17px 16px;
      padding-top:22px;
    }
    .vellara-room-form-field {
      gap:7px;
      color:#45584D;
      font:650 10px/1.35 Inter,sans-serif;
      letter-spacing:.35px;
      text-transform:none;
    }
    .vellara-room-form-field > span:first-child {
      display:block;
      min-height:14px;
      color:#46594E;
      font-size:10px;
      font-weight:700;
      letter-spacing:.25px;
    }
    .vellara-room-form-required { color:#A66B19; font-weight:800; }
    .vellara-room-form-field input,
    .vellara-room-form-field select,
    .vellara-room-form-field textarea {
      box-sizing:border-box;
      width:100%;
      min-width:0;
      min-height:46px;
      padding:11px 13px;
      border:1px solid #D8D2C6;
      border-radius:10px;
      background:#FFF;
      color:#203B30;
      font:500 13px/1.4 Inter,sans-serif;
      box-shadow:inset 0 1px 2px rgba(23,56,45,.025);
      transition:border-color .16s ease,box-shadow .16s ease,background .16s ease;
    }
    .vellara-room-form-field input::placeholder,
    .vellara-room-form-field textarea::placeholder { color:#929990; opacity:1; }
    .vellara-room-form-field input:hover,
    .vellara-room-form-field select:hover,
    .vellara-room-form-field textarea:hover { border-color:#B9B6A9; }
    .vellara-room-form-field input:focus,
    .vellara-room-form-field select:focus,
    .vellara-room-form-field textarea:focus {
      border-color:#1F5C4A;
      background:#FFFFFF;
      box-shadow:0 0 0 3px rgba(31,92,74,.12);
      outline:none;
    }
    .vellara-room-form-field textarea {
      min-height:88px;
      resize:vertical;
      line-height:1.55;
    }
    .vellara-room-form-hint {
      margin-top:-2px;
      color:#7A847C;
      font:400 10px/1.45 Inter,sans-serif;
      letter-spacing:0;
    }
    .vellara-room-form-notes,
    .vellara-room-form-message,
    .vellara-room-form-actions { grid-column:1/-1; }
    .vellara-room-form-message {
      min-height:16px;
      margin-top:-3px;
      color:#A13D31;
      font:500 11px/1.5 Inter,sans-serif;
    }
    .vellara-room-form-actions {
      display:flex;
      justify-content:flex-end;
      align-items:center;
      gap:10px;
      padding-top:15px;
      border-top:1px solid #EAE4D9;
    }
    .vellara-room-form-cancel {
      min-width:104px;
      height:44px;
      border-radius:10px;
      border-color:#D8D1C3;
      background:#FFFEFB;
      color:#53675B;
      font:650 12px Inter,sans-serif;
      transition:background .16s ease,border-color .16s ease;
    }
    .vellara-room-form-cancel:hover { background:#F4F1E9; border-color:#B9B2A0; }
    .vellara-room-form-actions .vellara-desk-action {
      width:150px !important;
      min-width:150px !important;
      max-width:150px !important;
      flex:0 0 44px !important;
    }
    .vellara-room-form-close:focus-visible,
    .vellara-room-form-cancel:focus-visible,
    .vellara-room-form-actions .vellara-desk-action:focus-visible {
      outline:3px solid rgba(185,154,98,.55);
      outline-offset:3px;
    }
    @media(max-width:600px) {
      .vellara-room-form-overlay { padding:12px; align-items:center; }
      .vellara-room-form-dialog { padding:20px 17px; border-radius:16px; max-height:92dvh; }
      .vellara-room-form-title { font-size:24px; }
      .vellara-room-form { grid-template-columns:minmax(0,1fr); gap:14px; }
      .vellara-room-form-notes,
      .vellara-room-form-message,
      .vellara-room-form-actions { grid-column:1; }
      .vellara-room-form-actions { flex-direction:column-reverse; align-items:stretch; }
      .vellara-room-form-actions .vellara-desk-action,
      .vellara-room-form-cancel { width:100% !important; min-width:0 !important; max-width:none !important; }
    }
    @media(prefers-reduced-motion:reduce) {
      .vellara-room-form-dialog { animation:none; }
      .vellara-room-form-close,.vellara-room-form-cancel { transition:none; }
    }
  `;
  
document.head.append(roomFormProMaxStyles);

/* Final Add Property theme pass: intentionally last so legacy form styles cannot override it. */
const propertyFormThemeStyles=document.createElement("style");
propertyFormThemeStyles.textContent=`
  .vellara-property-form-overlay{padding:20px;background:rgba(7,9,10,.62);backdrop-filter:blur(9px)}
  .vellara-property-form-dialog{width:min(720px,100%);max-height:min(84dvh,720px);overflow-y:auto;overscroll-behavior:contain;padding:26px 30px 24px;border:1px solid var(--line);border-radius:20px;background:var(--bg);color:var(--tx);box-shadow:var(--sh);scrollbar-width:thin;scrollbar-color:var(--gold) transparent}
  .vellara-property-form-dialog::-webkit-scrollbar{width:7px}
  .vellara-property-form-dialog::-webkit-scrollbar-track{background:transparent}
  .vellara-property-form-dialog::-webkit-scrollbar-thumb{background:var(--line);border:2px solid var(--bg);border-radius:20px}
  .vellara-property-form-dialog .vellara-room-form-head{border-color:var(--line);padding-bottom:17px}
  .vellara-property-form-dialog .vellara-workspace-kicker{color:var(--gold)!important}
  .vellara-property-form-dialog .vellara-room-form-title{margin:5px 0 8px;color:var(--tx)!important;font-family:"Instrument Serif",Georgia,serif;font-size:32px;line-height:1.08;letter-spacing:-.45px}
  .vellara-property-form-dialog .vellara-room-form-intro{max-width:540px;color:var(--mut)!important;font:500 12px/1.65 Manrope,system-ui,sans-serif}
  .vellara-property-form-dialog .vellara-room-form-close{border:1px solid var(--line);background:var(--s1);color:var(--mut)}
  .vellara-property-form-dialog .vellara-room-form-close:hover{border-color:var(--gold);background:var(--glow);color:var(--tx)}
  .vellara-property-form{padding-top:17px;gap:14px 16px}
  .vellara-property-form .vellara-room-form-field,.vellara-property-form .vellara-room-form-field>span:first-child{color:var(--tx)!important}
  .vellara-property-form .vellara-room-form-field{font:650 11px/1.4 Manrope,system-ui,sans-serif;letter-spacing:.01em}
  .vellara-property-form .vellara-room-form-field input,.vellara-property-form .vellara-room-form-field select,.vellara-property-form .vellara-room-form-field textarea{min-height:46px;padding:11px 13px;border:1px solid var(--line);border-radius:11px;background:var(--s1);color:var(--tx);font:500 13px/1.45 Manrope,system-ui,sans-serif;box-shadow:none}
  .vellara-property-form .vellara-room-form-field input::placeholder,.vellara-property-form .vellara-room-form-field textarea::placeholder{color:var(--mut);opacity:.82}
  .vellara-property-form .vellara-room-form-field input:hover,.vellara-property-form .vellara-room-form-field select:hover,.vellara-property-form .vellara-room-form-field textarea:hover{border-color:var(--gold)}
  .vellara-property-form .vellara-room-form-field input:focus,.vellara-property-form .vellara-room-form-field select:focus,.vellara-property-form .vellara-room-form-field textarea:focus{border-color:var(--gold);background:var(--s1);color:var(--tx);box-shadow:0 0 0 3px var(--glow);outline:none}
  .vellara-property-form .vellara-room-form-notes textarea{min-height:82px;resize:vertical}
  .vellara-property-form .vellara-room-form-required{color:var(--gold)!important}
  .vellara-property-form .vellara-room-form-message{color:var(--gold)!important}
  .vellara-property-form .vellara-room-form-actions{padding-top:15px;border-color:var(--line)}
  .vellara-property-form .vellara-room-form-cancel{min-width:104px;height:44px;padding:0 18px;border:1px solid var(--line);border-radius:11px;background:transparent;color:var(--tx)!important;font:700 12px Manrope,system-ui,sans-serif}
  .vellara-property-form .vellara-room-form-cancel:hover{border-color:var(--gold);background:var(--glow);color:var(--tx)!important}
  .vellara-property-form-dialog .vellara-desk-action,.vellara-property-form .vellara-desk-action,.vellara-property-form .vellara-room-form-actions .vellara-desk-action{width:auto!important;min-width:154px!important;max-width:none!important;min-height:46px!important;height:46px!important;flex:0 0 auto!important;padding:0 22px!important;border:1px solid var(--gold)!important;border-radius:11px!important;background:var(--gold)!important;color:#17140D!important;font:800 12px Manrope,system-ui,sans-serif!important;box-shadow:0 8px 20px var(--glow)!important}
  .vellara-property-form .vellara-desk-action:hover{filter:brightness(1.05);transform:translateY(-1px)}
  .vellara-property-form .vellara-desk-action:disabled{opacity:.62;cursor:wait}
  @media(max-width:600px){.vellara-property-form-dialog{max-height:90dvh;padding:20px 17px}.vellara-property-form-dialog .vellara-room-form-title{font-size:27px}.vellara-property-form{grid-template-columns:1fr;gap:13px}.vellara-property-form .vellara-room-form-notes,.vellara-property-form .vellara-room-form-message,.vellara-property-form .vellara-room-form-actions{grid-column:1}.vellara-property-form .vellara-room-form-actions{flex-direction:column-reverse;align-items:stretch}.vellara-property-form .vellara-room-form-actions button{width:100%!important;max-width:none!important}}
  @media(prefers-reduced-motion:reduce){.vellara-property-form-dialog,.vellara-property-form-dialog *{transition:none!important;animation:none!important}}
`;
document.head.append(propertyFormThemeStyles);


  const vellaraMotionSystemStyles = document.createElement("style");
  vellaraMotionSystemStyles.textContent = `
    /* One motion language across the VELLARA owner desk */
    #owner-desk {
      --vellara-motion-fast: 150ms;
      --vellara-motion-standard: 190ms;
      --vellara-motion-ease: cubic-bezier(.2,.75,.25,1);
      --vellara-shadow-rest: 0 2px 8px rgba(23,56,45,.035);
      --vellara-shadow-hover: 0 9px 22px rgba(23,56,45,.085);
    }
    .vellara-command-nav > * {
      transition: color var(--vellara-motion-standard) var(--vellara-motion-ease),
        background-color var(--vellara-motion-standard) var(--vellara-motion-ease),
        transform var(--vellara-motion-fast) var(--vellara-motion-ease),
        box-shadow var(--vellara-motion-standard) var(--vellara-motion-ease),
        border-color var(--vellara-motion-standard) var(--vellara-motion-ease);
    }
    .vellara-desk-card,
    .vellara-call-metric,
    .vellara-call-list-panel,
    .vellara-call-detail,
    .vellara-data-panel,
    .vellara-guest-list,
    .vellara-guest-detail,
    .vellara-guest-metric,
    .vellara-property-card {
      transition: transform var(--vellara-motion-standard) var(--vellara-motion-ease),
        box-shadow var(--vellara-motion-standard) var(--vellara-motion-ease),
        border-color var(--vellara-motion-standard) var(--vellara-motion-ease),
        background-color var(--vellara-motion-standard) ease;
    }
    @media (hover:hover) and (pointer:fine) {
      .vellara-command-nav > *:hover { transform:translateY(-2px); }
      .vellara-desk-card:hover,
      .vellara-call-metric:hover,
      .vellara-call-list-panel:hover,
      .vellara-call-detail:hover,
      .vellara-data-panel:hover,
      .vellara-guest-list:hover,
      .vellara-guest-detail:hover,
      .vellara-guest-metric:hover {
        transform:translateY(-2px);
        box-shadow:var(--vellara-shadow-hover);
        border-color:var(--vellara-gold) !important;
      }
      .vellara-property-card:hover {
        transform:translateY(-2px);
        box-shadow:var(--vellara-shadow-hover);
        border-color:var(--vellara-green) !important;
      }
      .vellara-guest-item:hover { background:#F4F7F2; }
      .vellara-call-table tbody tr:hover,
      .vellara-data-table tbody tr:hover { background:#F4F7F2; }
    }
    .vellara-desk-card:active,
    .vellara-property-card:active,
    .vellara-guest-item:active,
    .vellara-call-row-action:active,
    .vellara-desk-action:active:not(:disabled) {
      transform:scale(.99);
      transition-duration:var(--vellara-motion-fast);
    }
    .vellara-command-nav > *:focus-visible,
    .vellara-desk-card:focus-visible,
    .vellara-property-card:focus-visible,
    .vellara-guest-item:focus-visible,
    .vellara-call-table tbody tr:focus-visible,
    .vellara-data-table tbody tr:focus-visible,
    .vellara-desk-action:focus-visible {
      outline:2px solid var(--vellara-green);
      outline-offset:3px;
    }
    .vellara-call-table tbody tr,
    .vellara-data-table tbody tr {
      transition:background-color var(--vellara-motion-fast) ease;
    }
    /* Command Center: same premium design language, with restrained tactile feedback. */
    .vellara-desk-hero {
      isolation:isolate;
      border-color:rgba(185,154,98,.42);
    }
    .vellara-desk-summary {
      position:relative;
    }
    .vellara-desk-stats {
      gap:12px !important;
    }
    /* Keep the three hero KPIs directly on the forest stage. No white tile or filter panel over them. */
    .vellara-desk-stats {
      background:transparent !important;
      border:0 !important;
      box-shadow:none !important;
      backdrop-filter:none !important;
      -webkit-backdrop-filter:none !important;
    }
    .vellara-desk-stat {
      position:relative;
      min-width:0;
      border:0 !important;
      border-radius:0 !important;
      background:transparent !important;
      box-shadow:none !important;
      backdrop-filter:none !important;
      -webkit-backdrop-filter:none !important;
      transition:color var(--vellara-motion-standard) ease;
    }
    .vellara-desk-stat:before { display:none !important; }
    .vellara-desk-main {
      align-items:flex-start;
      gap:22px;
    }
    .vellara-desk-column {
      min-width:0;
    }
    .vellara-desk-column-heading {
      color:var(--vellara-forest);
      letter-spacing:.2px;
    }
    .vellara-room-allocation,
    .vellara-ops-strip {
      border-color:rgba(185,154,98,.72) !important;
    }
    .vellara-room-allocation,
    .vellara-ops-strip,
    .vellara-desk-card {
      backface-visibility:hidden;
      transform:translateZ(0);
    }
    @media (hover:hover) and (pointer:fine) {
      .vellara-desk-stat:hover { transform:none; box-shadow:none; background:transparent; }
      .vellara-desk-card:hover {
        transform:translateY(-3px);
        box-shadow:var(--vellara-shadow-hover);
        border-color:var(--vellara-gold) !important;
      }
      .vellara-command-nav > *:hover {
        background:rgba(185,154,98,.13);
        color:#F0D79F !important;
      }
    }
    .vellara-desk-stat:focus-visible {
      outline:2px solid var(--vellara-green);
      outline-offset:3px;
    }
    @media(max-width:760px) {
      .vellara-desk-main { gap:16px; }
      .vellara-desk-stats { gap:8px !important; }
    }
    @media (prefers-reduced-motion:reduce) {
      .vellara-desk-stat {
        transition:none !important;
      }
      .vellara-desk-stat:hover { transform:none !important; }
    }
    @media (prefers-reduced-motion:reduce) {
      .vellara-command-nav > *,
      .vellara-desk-card,
      .vellara-call-metric,
      .vellara-call-list-panel,
      .vellara-call-detail,
      .vellara-data-panel,
      .vellara-guest-list,
      .vellara-guest-detail,
      .vellara-guest-metric,
      .vellara-property-card,
      .vellara-guest-item,
      .vellara-call-table tbody tr,
      .vellara-data-table tbody tr,
      .vellara-desk-action {
        transition:none !important;
        animation:none !important;
      }
      .vellara-command-nav > *:hover,
      .vellara-desk-card:hover,
      .vellara-call-metric:hover,
      .vellara-call-list-panel:hover,
      .vellara-call-detail:hover,
      .vellara-data-panel:hover,
      .vellara-guest-list:hover,
      .vellara-guest-detail:hover,
      .vellara-guest-metric:hover,
      .vellara-property-card:hover,
      .vellara-desk-card:active,
      .vellara-property-card:active,
      .vellara-guest-item:active,
      .vellara-call-row-action:active,
      .vellara-desk-action:active:not(:disabled) {
        transform:none !important;
      }
    }
  `;
  document.head.append(vellaraMotionSystemStyles);

  const nativeWorkspaceStyles = document.createElement("style");
  nativeWorkspaceStyles.textContent = `
    .vellara-native-workspace{display:grid;gap:18px;color:var(--tx);margin:0 0 36px}
    .vellara-native-workspace-head{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;padding:4px 0 18px;border-bottom:1px solid var(--line)}
    .vellara-native-workspace-kicker{font:700 10px Inter,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--gold);margin-bottom:9px}
    .vellara-native-workspace-title{font:500 clamp(28px,3vw,38px)/1.1 Fraunces,serif;letter-spacing:-.03em;color:var(--tx);margin:0}
    .vellara-native-workspace-copy{font:400 13px/1.65 Inter,sans-serif;color:var(--mut);margin:8px 0 0;max-width:65ch}
    .vellara-native-workspace-panel{border:1px solid var(--line);border-radius:16px;background:var(--s0);padding:22px;display:flex;align-items:flex-start;gap:16px}
    .vellara-native-workspace-panel strong{display:block;font:600 14px Inter,sans-serif;color:var(--tx);margin-bottom:6px}
    .vellara-native-workspace-panel p{font:400 12px/1.65 Inter,sans-serif;color:var(--mut);margin:0}
    .vellara-native-workspace-count{font:500 32px/1 Fraunces,serif;color:var(--gold);min-width:54px}
    .vellara-native-workspace-actions{display:flex;gap:9px;flex-wrap:wrap}
    .vellara-settings-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .vellara-settings-item{display:flex;align-items:flex-start;gap:13px;padding:18px;border:1px solid var(--line);border-radius:14px;background:var(--s0)}
    .vellara-settings-item-icon{width:34px;height:34px;flex:0 0 34px;border-radius:10px;display:grid;place-items:center;background:var(--s1);color:var(--gold);font-size:15px}
    .vellara-settings-item strong{display:block;color:var(--tx);font:600 12px Inter,sans-serif;margin:1px 0 6px}
    .vellara-settings-item span{display:block;color:var(--mut);font:400 11px/1.55 Inter,sans-serif}
    .vellara-settings-item em{display:inline-block;margin-top:9px;color:var(--gold);font:700 9px Inter,sans-serif;letter-spacing:.08em;text-transform:uppercase;font-style:normal}
    @media(max-width:760px){.vellara-native-workspace-head{align-items:flex-start;flex-direction:column}.vellara-settings-grid{grid-template-columns:1fr}.vellara-native-workspace-panel{padding:17px}}
  `;
  document.head.append(nativeWorkspaceStyles);




  // Stable hooks let the Pro Max design system cover the command center as well as every workspace.
  if (!isNativeConcierge) {
    hero.classList.add("vellara-desk-hero");
    summary.classList.add("vellara-desk-summary");
    stats.classList.add("vellara-desk-stats");
    main.classList.add("vellara-desk-main");
  }
  needsColumn.classList.add("vellara-desk-column", "vellara-desk-needs");
  liveColumn.classList.add("vellara-desk-column", "vellara-desk-live");
  needsHeading.classList.add("vellara-desk-column-heading");
  liveHeading.classList.add("vellara-desk-column-heading");
  if (!isNativeConcierge) Array.from(stats.children).forEach((item) => item.classList.add("vellara-desk-stat"));

  const commandNav = root.querySelector("#tabs") as HTMLElement | null;
  // Delivery review belongs in the always-visible primary rail, not the secondary command tabs.
  const primaryRail = document.querySelector<HTMLElement>(".rail");
  if (!isNativeConcierge && primaryRail && !primaryRail.querySelector('[data-vellara-delivery-rail="true"]')) {
    const railButton = document.createElement("button");
    railButton.type = "button";
    railButton.dataset.vellaraDeliveryRail = "true";
    railButton.className = "vellara-delivery-rail-button";
    railButton.setAttribute("aria-label", "Delivery review");
    railButton.dataset.vTooltip = "Delivery review";
    railButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5 16 5v4.2c0 4-2.6 6.6-6 8.3-3.4-1.7-6-4.3-6-8.3V5l6-2.5Z"/><path d="m7.2 9.8 1.8 1.8 3.8-4"/></svg>';
    railButton.addEventListener("click", () => window.dispatchEvent(new CustomEvent("vellara:desk-navigate", { detail: { tab: "delivery" } })));
    const settingsButton = primaryRail.querySelector<HTMLElement>('button[aria-label="Settings"], button[title="Settings"], button.set');
    if (settingsButton) primaryRail.insertBefore(railButton, settingsButton);
    else primaryRail.append(railButton);
  }
  if (commandNav) {
    if (!isNativeConcierge) commandNav.classList.add("vellara-command-nav");
    // Front Desk is one destination. Check-in, Check-out and Receipts live inside it.
    Array.from(commandNav.querySelectorAll<HTMLElement>("[data-desk-tab]")).forEach((tab) => {
      if (["checkin", "check-in", "checkout", "check-out", "receipts"].includes(String(tab.dataset.deskTab || "").toLowerCase())) tab.remove();
      tab.style.transition = "color 180ms ease, background-color 180ms ease, transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease";
    });
    let frontDeskButton = commandNav.querySelector<HTMLButtonElement>('[data-desk-tab="frontdesk"]');
    if (!frontDeskButton) {
      frontDeskButton = document.createElement("button");
      frontDeskButton.type = "button";
      frontDeskButton.dataset.deskTab = "frontdesk";
      frontDeskButton.innerHTML = "<svg width=\"20\" height=\"20\" viewBox=\"0 0 20 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 5.5h14v11H3z\"/><path d=\"M6 3v5m8-5v5M6.5 12l2.2 2.2 4.8-4.8\"/></svg>";
      frontDeskButton.setAttribute("aria-label", "Front Desk");
      frontDeskButton.dataset.vTooltip = "Front Desk";
      frontDeskButton.removeAttribute("title");
      const reference = commandNav.querySelector<HTMLElement>('[data-desk-tab="bookings"]');
      if (reference?.nextSibling) commandNav.insertBefore(frontDeskButton, reference.nextSibling);
      else commandNav.append(frontDeskButton);
    }
    if (!isNativeConcierge) {
    let whatsappButton = commandNav.querySelector<HTMLButtonElement>('[data-desk-tab="whatsapp"]');
    if (!whatsappButton) {
      whatsappButton = document.createElement("button");
      whatsappButton.type = "button";
      whatsappButton.dataset.deskTab = "whatsapp";
      whatsappButton.innerHTML = "<svg width=\"20\" height=\"20\" viewBox=\"0 0 20 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 16.8l1.1-3.2A7 7 0 1 1 7 16.4L3 16.8Z\"/><path d=\"M7.1 7.2c.3-.6.6-.6.9-.6h.4c.2 0 .3.1.4.4l.6 1.4c.1.2 0 .4-.1.6l-.5.6c-.1.1-.2.3 0 .5.4.7 1 1.2 1.7 1.6.2.1.4.1.5-.1l.6-.7c.2-.2.4-.2.6-.1l1.3.6c.2.1.3.2.3.4 0 .3-.2.9-.6 1.2-.4.4-1 .5-1.5.4-1-.2-2.2-.8-3.3-1.8-1-.9-1.7-2-1.9-2.9-.2-.5-.1-1.1.2-1.5Z\"/></svg>";
      whatsappButton.setAttribute("aria-label", "WhatsApp");
      whatsappButton.dataset.vTooltip = "WhatsApp";
      const reference = commandNav.querySelector<HTMLElement>('[data-desk-tab="frontdesk"]') ||
        commandNav.querySelector<HTMLElement>('[data-desk-tab="bookings"]');
      if (reference?.nextSibling) commandNav.insertBefore(whatsappButton, reference.nextSibling);
      else commandNav.append(whatsappButton);
    }
    let smsButton = commandNav.querySelector<HTMLButtonElement>('[data-desk-tab="sms"]');
    if (!smsButton) {
      smsButton = document.createElement("button");
      smsButton.type = "button";
      smsButton.dataset.deskTab = "sms";
      smsButton.innerHTML = "<svg width=\"20\" height=\"20\" viewBox=\"0 0 20 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 4.5h14v10H8l-4 2v-12Z\"/><path d=\"M6 8h8M6 11h5\"/></svg>";
      smsButton.setAttribute("aria-label", "SMS");
      smsButton.dataset.vTooltip = "SMS";
      const reference = commandNav.querySelector<HTMLElement>('[data-desk-tab="whatsapp"]');
      if (reference?.nextSibling) commandNav.insertBefore(smsButton, reference.nextSibling);
      else commandNav.append(smsButton);
    }
    let deliveryButton = commandNav.querySelector<HTMLButtonElement>('[data-desk-tab="delivery"]');
    if (!deliveryButton) {
      deliveryButton = document.createElement("button");
      deliveryButton.type = "button";
      deliveryButton.dataset.deskTab = "delivery";
      deliveryButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5 16 5v4.2c0 4-2.6 6.6-6 8.3-3.4-1.7-6-4.3-6-8.3V5l6-2.5Z"/><path d="m7.2 9.8 1.8 1.8 3.8-4"/></svg>';
      deliveryButton.setAttribute("aria-label", "Delivery review");
      deliveryButton.dataset.vTooltip = "Delivery review";
      if (smsButton.nextSibling) commandNav.insertBefore(deliveryButton, smsButton.nextSibling);
      else commandNav.append(deliveryButton);
    }
    }
  }

  primaryRail?.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
    const label = (button.dataset.vTooltip || button.title || button.getAttribute("aria-label") || button.textContent || "").trim().replace(/\s+/g, " ");
    if (label) {
      button.dataset.vTooltip = label;
      if (!button.getAttribute("aria-label")) button.setAttribute("aria-label", label);
    }
    button.removeAttribute("title");
  });

  const staffBar = document.querySelector<HTMLElement>(".tr");
  if (staffBar && !staffBar.querySelector("[data-vellara-staff-profile]")) {
    const profileStyles = document.createElement("style");
    profileStyles.textContent = `
      .vellara-account-wrap{position:relative;display:inline-flex;align-items:center}
      .vellara-account-trigger{display:inline-flex;align-items:center;gap:9px;min-height:40px;max-width:230px;padding:5px 12px 5px 6px;border:1px solid rgba(214,176,106,.28);border-radius:999px;background:rgba(255,255,255,.12);color:var(--tx);cursor:pointer;transition:background .18s ease,border-color .18s ease,transform .18s ease}
      .vellara-account-trigger:hover,.vellara-account-trigger[aria-expanded=true]{background:var(--glow);border-color:rgba(168,129,47,.48);transform:translateY(-1px)}
      .vellara-account-avatar{width:29px;height:29px;display:grid;place-items:center;border-radius:50%;background:linear-gradient(145deg,#F0D9A4,#A8761F);color:#17130A;font-size:11px;font-weight:800;overflow:hidden;flex:none}
      .vellara-account-name{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;font-weight:700}
      .vellara-account-chevron{width:13px;height:13px;opacity:.65;flex:none}
      .vellara-account-menu{position:absolute;right:0;top:calc(100% + 10px);z-index:10020;width:min(260px,calc(100vw - 32px));padding:9px;border:1px solid var(--line);border-radius:18px;background:var(--s1);backdrop-filter:blur(24px);box-shadow:0 22px 55px -22px rgba(0,0,0,.38)}
      .vellara-account-menu[hidden]{display:none!important}
      .vellara-account-meta{padding:9px 10px 12px;border-bottom:1px solid var(--line);margin-bottom:7px;min-width:0}
      .vellara-account-meta strong{display:block;font-size:12px;color:var(--tx);overflow-wrap:anywhere}
      .vellara-account-meta small{display:block;margin-top:4px;color:var(--mut);font-size:11px;overflow-wrap:anywhere}
      .vellara-account-logout{display:flex;align-items:center;gap:10px;width:100%;min-height:40px;padding:0 11px;border:0;border-radius:11px;background:transparent;color:var(--tx);font:600 12px/1.2 Manrope,system-ui,sans-serif;text-align:left;cursor:pointer}
      .vellara-account-logout:hover{background:rgba(168,74,54,.09);color:#A84434}
      .vellara-account-logout:disabled{opacity:.55;cursor:wait}
      .vellara-account-logout svg{width:16px;height:16px;flex:none}
      @media(max-width:600px){.vellara-account-name{max-width:95px}.vellara-account-trigger{gap:6px;padding-right:8px}}
    `;
    document.head.append(profileStyles);

    const profile = document.createElement("div");
    profile.dataset.vellaraStaffProfile = "true";
    profile.className = "vellara-account-wrap";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "vellara-account-trigger";
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", "Open account menu");
    const avatar = document.createElement("span");
    avatar.className = "vellara-account-avatar";
    avatar.textContent = "•";
    const label = document.createElement("span");
    label.className = "vellara-account-name";
    label.textContent = "Staff";
    const chevron = document.createElement("span");
    chevron.className = "vellara-account-chevron";
    chevron.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>';
    trigger.append(avatar,label,chevron);

    const menu = document.createElement("div");
    menu.className = "vellara-account-menu";
    menu.setAttribute("role","menu");
    menu.hidden = true;
    const accountMeta = document.createElement("div");
    accountMeta.className = "vellara-account-meta";
    const accountName = document.createElement("strong");
    accountName.textContent = "Signed in";
    const accountEmail = document.createElement("small");
    accountMeta.append(accountName,accountEmail);
    const logout = document.createElement("button");
    logout.type = "button";
    logout.className = "vellara-account-logout";
    logout.setAttribute("role","menuitem");
    logout.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H4.5A1.5 1.5 0 0 0 3 4.5v11A1.5 1.5 0 0 0 4.5 17H8"/><path d="m12 6 4 4-4 4M7 10h9"/></svg><span>Log out</span>';
    menu.append(accountMeta,logout);
    profile.append(trigger,menu);
    staffBar.append(profile);

    const closeMenu = () => { menu.hidden = true; trigger.setAttribute("aria-expanded","false"); };
    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      menu.hidden = !menu.hidden;
      trigger.setAttribute("aria-expanded",String(!menu.hidden));
    });
    menu.addEventListener("click", event => event.stopPropagation());
    document.addEventListener("click", closeMenu);
    document.addEventListener("keydown", event => { if ((event as KeyboardEvent).key === "Escape") { closeMenu(); trigger.focus(); } });
    logout.addEventListener("click", async () => {
      if (!db || logout.disabled) return;
      logout.disabled = true;
      logout.querySelector("span")!.textContent = "Signing out…";
      try {
        const { error } = await db.auth.signOut();
        if (error) throw error;
      } catch (error) {
        logout.disabled = false;
        logout.querySelector("span")!.textContent = "Log out";
        showConnectionError(error);
      }
    });

    void supabase?.auth.getUser().then(({data}) => {
      const user = data.user;
      if (!user) { label.textContent = "Sign in"; accountName.textContent = "No active session"; avatar.textContent = "•"; return; }
      const metadata = user.user_metadata || {};
      const displayName = String(metadata.full_name || metadata.name || metadata.business_name || user.email?.split("@")[0] || "Staff");
      label.textContent = displayName;
      accountName.textContent = displayName;
      accountEmail.textContent = String(user.email || "");
      avatar.textContent = displayName.trim().split(/\s+/).slice(0,2).map((part:string)=>part[0]||"").join("").toUpperCase();
      const photo = String(metadata.avatar_url || metadata.picture || "");
      if (photo.startsWith("https://")) { const image=document.createElement("img");image.src=photo;image.alt="";image.referrerPolicy="no-referrer";image.style.cssText="width:100%;height:100%;object-fit:cover";avatar.replaceChildren(image); }
      trigger.setAttribute("aria-label","Account menu for "+displayName);
      if (isNativeConcierge) {
        const actions = [["WhatsApp","whatsapp"],["SMS","sms"],["Delivery review","delivery"],["Voice assistant","voice"]];
        actions.forEach(([name, destination]) => {
          const action = document.createElement("button"); action.type = "button"; action.className = "vellara-account-logout"; action.setAttribute("role", "menuitem"); action.textContent = name;
          action.addEventListener("click", () => { closeMenu(); if (!activeOrgId) return; if (destination === "voice") { window.dispatchEvent(new CustomEvent("vellara:desk-navigate", {detail:{tab:"command"}})); if (ownerVoicePanel) ownerVoicePanel.hidden = false; } else window.dispatchEvent(new CustomEvent("vellara:desk-navigate", {detail:{tab:destination}})); });
          menu.insertBefore(action, logout);
        });
      }
    }).catch(()=>{label.textContent="Staff";});
  }

  const el = (tag: string, text?: string, css = "") => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (css) {
      // Workspace components pass VELLARA class names here; legacy desk components pass inline CSS.
      const classNames = css.trim();
      if (/^vellara-[\w-]+(?:\s+vellara-[\w-]+)*$/.test(classNames)) node.className = classNames;
      else node.style.cssText = css;
    }
    return node;
  };

  const roomAllocationPanel = el("section", undefined, "");
  roomAllocationPanel.className = "vellara-room-allocation vellara-ops-card vellara-desk-card";
  roomAllocationPanel.hidden = false;
  const roomAllocationMeta = el("div", undefined, "vellara-room-allocation-meta");
  const roomAllocationMap = el("div", undefined, "vellara-room-allocation-map");
  const roomAllocationLegend = el("div", undefined, "vellara-room-legend");
  const legendItem = (color: string, label: string) => { const item = el("span"); const swatch = el("i", undefined, `background:${color}`); item.append(swatch, document.createTextNode(label)); return item; };
  roomAllocationLegend.append(legendItem("#E9E5DA", "Available"), legendItem("#D9A43B", "Booked"), legendItem("#243B2B", "Allocating"));
  const roomAllocationMapWrap = el("div", undefined, "display:flex;flex-direction:column;align-items:flex-end;justify-content:center;gap:5px;flex:1;min-width:0");
  roomAllocationMapWrap.className = "vellara-room-map-wrap";
  roomAllocationMapWrap.append(roomAllocationMap, roomAllocationLegend);
  roomAllocationPanel.append(roomAllocationMeta, roomAllocationMapWrap);


  const renderRoomAllocation = (rooms: Row[], reservations: Row[], events: Row[]) => {
    const allocationEvents = events
      .filter((event) => /^room_allocation_(started|room_selected|completed|cancelled)$/i.test(String(event.event_type || "")))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const latestEvent = allocationEvents[0];
    const isActive = Boolean(latestEvent && /^(room_allocation_started|room_allocation_room_selected)$/i.test(String(latestEvent.event_type || "")));
    const allocationId = latestEvent?.metadata?.allocation_id;
    const relatedEvents = latestEvent && allocationId
      ? allocationEvents.filter((event) => event.metadata?.allocation_id === allocationId)
      : latestEvent ? [latestEvent] : [];
    const latestStart = [...relatedEvents].reverse().find((event) => /^room_allocation_started$/i.test(String(event.event_type || ""))) || (isActive ? latestEvent : null);
    roomAllocationPanel.hidden = false;
    const selectedEvent = relatedEvents.find((event) => /^room_allocation_room_selected$/i.test(String(event.event_type || "")));
    const selectedRoomId = selectedEvent?.metadata?.room_id || latestStart?.metadata?.room_id || null;
    const reservationId = latestStart?.metadata?.reservation_id || null;
    const reservation = reservations.find((item) => item.id === reservationId);
    roomAllocationMeta.replaceChildren(
      el("div", isActive ? "ROOM ALLOCATION · LIVE" : "ROOM ALLOCATION", "font-size:9px;font-weight:800;letter-spacing:.8px;color:#8A5A00"),
      el("div", isActive ? (reservation?.confirmation_code || "Assigning a room") : "Waiting for an assignment", "font-size:13px;font-weight:700;color:#14201C;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"),
      el("div", !activeOrgId ? "Connect workspace to load room inventory" : isActive ? `${rooms.length} rooms · live assignment` : `${rooms.length} rooms in inventory`, "font-size:10px;color:#68736B;margin-top:2px")
    );
    roomAllocationMap.replaceChildren();
    const bookedStatuses = new Set(["confirmed", "booked", "checked_in", "occupied", "in_house"]);
    const targetStart = reservation?.arrival_date ? new Date(reservation.arrival_date + "T00:00:00") : new Date();
    const targetEnd = reservation?.departure_date ? new Date(reservation.departure_date + "T00:00:00") : new Date(targetStart.getTime() + 86400000);
    const sortedRooms = [...rooms].sort((a, b) => String(a.room_number || "").localeCompare(String(b.room_number || ""), undefined, { numeric: true, sensitivity: "base" }));
    sortedRooms.forEach((room) => {
      const hasConflictingBooking = reservations.some((item) => {
        if (item.room_id !== room.id || item.id === reservationId || !bookedStatuses.has(String(item.status || "").toLowerCase())) return false;
        const bookingStart = item.arrival_date ? new Date(item.arrival_date + "T00:00:00") : null;
        const bookingEnd = item.departure_date ? new Date(item.departure_date + "T00:00:00") : null;
        if (!bookingStart || !bookingEnd) return true;
        return bookingStart < targetEnd && bookingEnd > targetStart;
      });
      const roomUnavailable = /^(booked|occupied|maintenance|out_of_service|out of service)$/i.test(String(room.status || ""));
      const isAllocating = room.id === selectedRoomId;
      const status = isAllocating ? "allocating" : (hasConflictingBooking || roomUnavailable) ? "booked" : "available";
      const roomLabel = String(room.room_number || "Room").slice(0,5);
      const tile = el("div", roomLabel, "");
      tile.className = `vellara-room-tile ${status}`;
      tile.setAttribute("role", "img");
      tile.setAttribute("aria-label", `Room ${roomLabel}: ${status === "allocating" ? "currently being allocated" : status === "booked" ? "booked or unavailable for these dates" : "available for these dates"}`);
      tile.title = `${roomLabel} · ${status === "allocating" ? "Currently allocating" : status === "booked" ? "Booked / unavailable for requested dates" : "Available for requested dates"}`;
      roomAllocationMap.append(tile);
    });
    if (!rooms.length) {
      roomAllocationMap.append(el("span", activeOrgId ? "No rooms have been added to this property yet." : "Connect workspace to load room inventory.", "font-size:12px;color:#68736B;line-height:1.5"));
    }
    roomAllocationLegend.hidden = false;
  };

  const operationalOverview = el("section");
  operationalOverview.className = "vellara-ops-overview";
  operationalOverview.hidden = true;
  operationalOverview.append(roomAllocationPanel);
  if (isNativeConcierge) main.append(operationalOverview);
  else main.parentElement!.insertBefore(operationalOverview, main);

  const renderOperationalOverview = (rooms: Row[], reservations: Row[], recentCalls: Row[]) => {
    operationalOverview.hidden = false;
    const now=new Date();
    const dateKey=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
    const occupied=new Set<string>();
    reservations.forEach((r)=>{const status=String(r.status||"").toLowerCase();if(r.room_id&&["confirmed","booked","checked_in","occupied","in_house"].includes(status)&&r.arrival_date&&r.departure_date&&r.arrival_date<=dateKey&&r.departure_date>dateKey)occupied.add(r.room_id);});
    rooms.forEach((r)=>{if(String(r.status||"").toLowerCase()==="occupied")occupied.add(r.id);});
    const total=rooms.length,occupiedCount=occupied.size;
    const unavailable=rooms.filter((r)=>["maintenance","out_of_service"].includes(String(r.status||"").toLowerCase())).length;
    const available=Math.max(0,total-occupiedCount-unavailable);
    const arrivals=reservations.filter((r)=>r.arrival_date===dateKey&&!["canceled","no_show"].includes(String(r.status||"").toLowerCase()));
    const call=recentCalls[0];
    const section=(heading:string,value:string,detail:string)=>{
      const cell=el("div",undefined,"min-width:0;flex:1;padding:4px 24px;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box");
      cell.append(el("div",heading,"font-size:10px;font-weight:700;letter-spacing:1.1px;color:#8A5A00;text-transform:uppercase;white-space:nowrap"),el("div",value,"font:500 29px Fraunces,serif;line-height:1.1;color:#17382D;margin-top:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"),el("div",detail,"font-size:12px;line-height:1.45;color:#68736B;margin-top:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"));
      return cell;
    };
    const panel=el("div",undefined,"display:grid;grid-template-columns:repeat(4,minmax(0,1fr));align-items:stretch;min-height:158px");
    panel.className="vellara-ops-strip vellara-desk-card";
    const occupancyCell=section("TONIGHT OCCUPANCY",total?occupiedCount+" / "+total:"—",total?available+" available · "+unavailable+" unavailable":"Add room inventory to track occupancy");
    const roomCell=section("ROOM ALLOCATION", "Waiting", activeOrgId?total+" rooms in inventory":"Workspace not connected");
    if(call){/* recent call is rendered in its own segment below */}
    const arrivalsCell=section("ARRIVALS TODAY",String(arrivals.length),arrivals.length?arrivals.slice(0,2).map((r)=>r.confirmation_code||"Guest arrival").join(" · "):"No arrivals scheduled today");
    const recentCell=section("RECENT CALL RECORD",call?(call.guest_name||call.caller_e164||"Guest call"):"—",call?formatDate(call.started_at)+" · "+String(call.status||"completed").replaceAll("_"," "):"No completed calls recorded yet");
    const roomStatus=roomAllocationMeta.children[1]?.textContent||"Waiting for an assignment";
    const roomDetail=roomAllocationMeta.children[2]?.textContent||(activeOrgId?total+" rooms in inventory":"Workspace not connected");
    roomCell.replaceChildren(el("div","ROOM ALLOCATION","font-size:10px;font-weight:700;letter-spacing:1.1px;color:#E8C77D;text-transform:uppercase;white-space:nowrap"),el("div",roomStatus,"font:500 24px Fraunces,serif;line-height:1.1;color:#FFFFFF;margin-top:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"),el("div",roomDetail,"font-size:12px;line-height:1.45;color:rgba(255,255,255,.78);margin-top:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"));
    if(call)recentCell.append(el("div",call.summary||call.outcome||"Call record saved","font-size:11px;color:#8A6A2B;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"));
    const cells=[occupancyCell,roomCell,arrivalsCell,recentCell];
    cells.forEach((cell,index)=>{if(index>0){cell.style.borderLeft="2px solid #1F5C4A";}panel.append(cell);});
    operationalOverview.replaceChildren(panel);
    [occupancyCell,roomCell,arrivalsCell,recentCell].forEach((cell,index)=>makeNavigable(cell,["Open property inventory","Open room allocation details","Open today's arrivals","Open the latest call record"][index],()=>{if(index<2)setActiveTab("properties");else if(index===2)setActiveTab("bookings");else{if(call)selectedCallId=call.id;setActiveTab("calls");}}));
  };
  void renderRoomAllocation;
  void renderOperationalOverview;

  const makeNavigable = (node: HTMLElement, label: string, activate: () => void) => {
    node.classList.add("vellara-card-link"); node.tabIndex=0; node.setAttribute("role","button"); node.setAttribute("aria-label",label);
    node.addEventListener("click",event=>{const target=event.target;if(target instanceof Element&&target.closest("button,a,input,select,textarea"))return;activate();});
    node.addEventListener("keydown",event=>{const key=event as KeyboardEvent;if(key.target!==node||(key.key!=="Enter"&&key.key!==" "))return;key.preventDefault();activate();});
  };

  const cardShell = (height: number) =>
    (() => { const card = el("div", undefined, `background:#fff;border:1px solid #E0A93B;border-radius:16px;box-sizing:border-box;padding:20px;height:${height}px;min-width:0;overflow:hidden`); card.classList.add("vellara-desk-card"); return card; })();

  const pill = (text: string, tone: "gold" | "red" | "green" = "gold") => {
    const styles = {
      gold: "color:#8A5A00;background:#FBEFD5",
      red: "color:#B42318;background:#FCE4E2",
      green: "color:#17634F;background:#E1F1EA"
    };
    return el("span", text, `display:inline-flex;align-items:center;border-radius:999px;padding:4px 9px;font-size:11px;font-weight:600;white-space:nowrap;${styles[tone]}`);
  };

  const actionButton = (text: string, disabled = true, variant: "primary" | "secondary" = "primary") => {
    const button = el("button", text, `height:44px;width:172px;min-width:172px;flex:none;box-sizing:border-box;border-radius:12px;padding:0 16px;border:1px solid #1F5C4A;background:#1F5C4A;color:#fff;font-size:13px;font-weight:650;cursor:not-allowed;opacity:1`) as HTMLButtonElement;
    button.classList.add("vellara-desk-action");
    if (variant === "secondary") button.classList.add("secondary");
    button.disabled = disabled;
    button.title = disabled ? "This action will be enabled when the workflow is connected." : "";
    return button;
  };

  const stepper = (activeStage: number) => {
    const labels = ["Request", "Availability", "Payment", "Verified", "Confirmed"];
    const wrap = el("div", undefined, "display:flex;align-items:flex-start;justify-content:space-between;gap:4px;margin-top:13px;max-width:100%");
    labels.forEach((label, index) => {
      const item = el("div", undefined, "position:relative;flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:5px");
      const circle = el("span", index < activeStage ? "✓" : index === activeStage ? "•" : "•",
        `width:29px;height:29px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid ${index < activeStage ? "#243B2B" : index === activeStage ? "#A66B00" : "#A3A39B"};background:${index < activeStage ? "#243B2B" : "#fff"};color:${index < activeStage ? "#fff" : index === activeStage ? "#A66B00" : "#9A9A91"};font-size:15px;font-weight:700;z-index:1`);
      const caption = el("span", label, "font-size:11px;color:#14201C;text-align:center;white-space:nowrap");
      item.append(circle, caption);
      if (index < labels.length - 1) {
        const line = el("span", undefined, `position:absolute;top:13px;left:calc(50% + 15px);width:calc(100% - 26px);height:2px;background:${index < activeStage ? "#243B2B" : "#D8D4CA"}`);
        item.append(line);
      }
      wrap.append(item);
    });
    return wrap;
  };

  const reservationCard = (reservation?: Row) => {
    const card = cardShell(196);
    const layout = el("div", undefined, "height:100%;display:flex;align-items:center;gap:24px;min-width:0");
    const content = el("div", undefined, "flex:1;min-width:0");
    const eyebrow = el("div", undefined, "display:flex;align-items:center;gap:8px;flex-wrap:wrap");
    eyebrow.append(el("span", "RESERVATION REQUEST", "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00"));
    eyebrow.append(pill(reservation ? String(reservation.status || "Pending").replaceAll("_", " ") : "Waiting"));
    const title = reservation
      ? (reservation.confirmation_code || "New reservation request")
      : "No pending reservation requests";
    const detail = reservation
      ? (reservation.arrival_date ? "Arrival " + formatDate(reservation.arrival_date) : "Received " + formatDate(reservation.created_at))
      : "No new requests.";
    content.append(
      eyebrow,
      el("div", title, "font-size:18px;font-weight:650;color:#14201C;margin-top:6px;overflow-wrap:anywhere"),
      el("div", detail, "font-size:13px;color:#5E675F;margin-top:3px;line-height:1.4"),
      stepper(reservation ? 1 : 0)
    );
    const actions = el("div", undefined, "width:172px;flex:0 0 172px;display:flex;flex-direction:column;gap:8px");
    const open=actionButton("Open booking",!reservation);
    if(reservation)open.addEventListener("click",()=>{selectedReservationId=reservation.id;setActiveTab("bookings");});
    actions.append(open);layout.append(content,actions);card.append(layout);
    if(reservation)makeNavigable(card,"Open reservation "+String(reservation.confirmation_code||""),()=>{selectedReservationId=reservation.id;setActiveTab("bookings");});
    return card;
  };

  const needsHumanCard = (event?: Row) => {
    const card = cardShell(116);
    const layout = el("div", undefined, "height:100%;display:flex;align-items:center;gap:24px");
    const content = el("div", undefined, "flex:1;min-width:0");
    content.append(
      el("div", "NEEDS A HUMAN", "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00"),
      el("div", event?.summary || "No handoffs", "font-size:17px;font-weight:650;color:#14201C;margin-top:6px;overflow-wrap:anywhere"),
      ...(event ? [el("div", formatDate(event.created_at), "font-size:12px;color:#68736B;margin-top:3px")] : [])
    );
    const destination=event?.entity_type==="reservation"?"bookings":event?.entity_type==="guest"?"inbox":"calls";
    const review=actionButton(event?"Review "+(destination==="calls"?"calls":destination==="inbox"?"guest":"booking"):"Review calls",!event);
    const openRelated=()=>{if(!event)return;if(destination==="calls")selectedCallId=String(event.entity_id||"");if(destination==="inbox")selectedGuestId=String(event.entity_id||"");if(destination==="bookings")selectedReservationId=String(event.entity_id||"");setActiveTab(destination);};
    if(event)review.addEventListener("click",openRelated);
    layout.append(content,review);card.append(layout);
    if(event)makeNavigable(card,"Review handoff in "+destination,openRelated);
    return card;
  };

  const paymentCard = (payments: Row[] = [], available = false) => {
    const card = cardShell(116);
    const pending = payments.filter(row => ["pending", "processing", "initiated", "awaiting_payment"].includes(String(row.status || "").toLowerCase()));
    const failed = payments.filter(row => ["failed", "cancelled", "canceled", "reversed"].includes(String(row.status || "").toLowerCase()));
    const needsReview = pending.length + failed.length;
    const layout = el("div", undefined, "height:100%;display:flex;align-items:center;gap:24px");
    const content = el("div", undefined, "flex:1;min-width:0");
    const top = el("div", undefined, "display:flex;align-items:center;gap:8px;flex-wrap:wrap");
    top.append(el("span", "PAYMENT CHECK", "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00"),
      pill(!available ? "Status unavailable" : failed.length ? "Failed payment" : pending.length ? "Pending" : "Clear", !available || failed.length ? "red" : pending.length ? "gold" : "green"));
    const title = !available ? "Payment status unavailable"
      : failed.length ? failed.length + " payment(s) need review"
      : pending.length ? pending.length + " payment(s) awaiting confirmation"
      : "No payment checks pending";
    content.append(top, el("div", title, "font-size:17px;font-weight:650;color:#14201C;margin-top:6px"));
    const action = actionButton(available && needsReview ? "Review bookings" : "No action required", !available || !needsReview);
    if (available && needsReview) action.addEventListener("click", () => setActiveTab("bookings"));
    layout.append(content, action);
    card.append(layout);
    return card;
  };

  const waveform = () => {
    const wrap = el("div", undefined, "height:18px;display:flex;align-items:center;gap:3px;margin:10px 0 8px");
    wrap.classList.add("vellara-desk-wave");
    const heights = [5,8,11,7,14,9,16,8,12,6,14,10,7,13,9,15,6,11,8,5];
    heights.forEach((height) => wrap.append(el("span", undefined, `width:4px;height:${height}px;border-radius:3px;background:#243B2B`)));
    return wrap;
  };

  const lineCard = (index: number, number?: Row, call?: Row, channels: Row[] = []) => {
    const card = cardShell(176);
    const top = el("div", undefined, "display:flex;align-items:flex-start;justify-content:space-between;gap:12px");
    const heading = el("div", undefined, "min-width:0");
    const title = index === 0 ? "Line 1 · Reservations" : "Line 2 · Viewings";
    heading.append(el("div", title, "font-size:15px;font-weight:650;color:#14201C"));
    const status = el("div", undefined, "display:flex;align-items:center;gap:6px;margin-top:3px;font-size:12px;color:#68736B");
    status.append(el("span", undefined, `width:9px;height:9px;border-radius:50%;background:${call ? "#B43A32" : "#9A9A91"}`));
    status.append(document.createTextNode(call ? "Live call · " + formatDate(call.started_at) : number ? String(number.status || "Configured").replaceAll("_", " ") : "Not configured"));
    heading.append(status);
    const viewCalls=actionButton("View calls",false);viewCalls.addEventListener("click",()=>{if(call)selectedCallId=call.id;setActiveTab("calls");});top.append(heading,viewCalls);
    const detailTitle = call ? (call.summary || "Live guest conversation") : number ? (number.label || number.phone_e164 || "Phone line ready") : "No phone line configured";
    const detail = call ? (call.guest_name || call.caller_e164 || "Guest on the line") : number ? (channels.length ? channels.map((x) => x.channel + " · " + x.status).join(" / ") : "No channel connected.") : "Not configured";
    card.append(top, waveform(), el("div", detailTitle, "font-size:14px;font-weight:650;color:#14201C"), el("div", detail, "font-size:13px;color:#68736B;margin-top:3px;line-height:1.35"));
    makeNavigable(card,"Open AI call records for "+title,()=>{if(call)selectedCallId=call.id;setActiveTab("calls");});
    return card;
  };

  const backgroundCard = (events: Row[]) => {
    const card = cardShell(112);
    const header = el("div", undefined, "display:flex;align-items:center;justify-content:space-between;gap:12px");
    header.append(el("div", "Background work", "font-size:15px;font-weight:650;color:#14201C"));
    header.append(el("div", events.length ? `${events.length} recent events` : "No active tasks", "font-size:12px;color:#68736B"));
    const bar = el("div", undefined, "display:flex;gap:5px;margin:12px 0 9px");
    for (let i = 0; i < 10; i++) bar.append(el("span", undefined, `height:11px;flex:1;border-radius:3px;background:${i < Math.min(events.length, 10) ? "#243B2B" : "#E3DED2"}`));
    const summary = events.length
      ? events.slice(0, 3).map((event) => event.summary || String(event.event_type || "").replaceAll("_", " ")).join(" · ")
      : "No recent activity.";
    card.append(header, bar, el("div", summary, "font-size:13px;color:#68736B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"));
    const latest=events[0];
    if(latest){const destination=latest.entity_type==="reservation"?"bookings":latest.entity_type==="guest"?"inbox":latest.entity_type==="call"?"calls":"";if(destination)makeNavigable(card,"Open related "+destination+" record",()=>{if(destination==="bookings")selectedReservationId=String(latest.entity_id||"");if(destination==="inbox")selectedGuestId=String(latest.entity_id||"");if(destination==="calls")selectedCallId=String(latest.entity_id||"");setActiveTab(destination);});}
    return card;
  };

  const formatDate = (value: string | null | undefined) => {
    if (!value) return "Time not recorded";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Time not recorded";
    return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date);
  };

  const mount = (needs: HTMLElement[], live: HTMLElement[]) => {
    needsColumn.replaceChildren(needsHeading, ...needs);
    liveColumn.replaceChildren(liveHeading, ...live);
  };

  const showNoSession = () => {
    activeOrgId = "";
    // Never bounce between the desk and sign-in page. A missing session on
    // the desk is shown as a blocking message with an explicit sign-in link.
    if (isNativeConcierge) {
      callExperience.render([], []);
      updateVellaraDesk({ kpis: {}, occupancy: {}, volume: [], live: [], need: [], records: [], arrivals: [], store: {}, data: { workspaceReady: false, workspaceId: "", paymentStatusAvailable: false, payments: [], roomRows: [], calls: [], guests: [], rooms: [], reservations: [], attn: [], props: [], settings: {}, kpi: { calls: [["Calls today","—","",[]],["Answered by AI","—","",[]],["Avg pickup","—","",[]],["Missed","—","",[]]], guests: [["Guests","—","",[]],["VIP","—","",[]],["Return rate","—","",[]],["Guest spend","—","",[]]], bookings: [["Revenue this week","—","",[]],["Occupancy","—","",[]],["Booked by AI","—","",[]],["Awaiting payment","—","",[]]] } } });
    } else renderConciergeDashboard([], [], [], [], [], []);
    if (!isNativeConcierge) {
      setMetric(0, "—", "live calls");
      setMetric(1, "—", "bookings");
      setMetric(2, "—", "guest profiles");
      setMetric(3, "—", "properties");
    }
    mount([], []);
    let notice = root!.querySelector<HTMLElement>(".vellara-runtime-error");
    if (!notice) {
      notice = document.createElement("section");
      notice.className = "vellara-runtime-error";
      notice.setAttribute("role", "alert");
      hero.parentElement?.insertBefore(notice, hero);
    }
    notice.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = "Sign in required";
    const message = document.createElement("span");
    message.textContent = "Your VELLARA session is not available on this page. ";
    const link = document.createElement("a");
    link.href = "/";
    link.textContent = "Return to secure sign in";
    link.style.cssText = "color:#1F5C4A;font-weight:700;text-decoration:underline;margin-left:4px";
    notice.append(heading, message, link);
    document.documentElement.classList.remove("vellara-auth-pending");
  };

  const showConnectionError = (error: unknown) => {
    console.error("VELLARA workspace data connection failed:", error);
    activeOrgId = "";
    if (isNativeConcierge) {
      callExperience.render([], []);
      updateVellaraDesk({ kpis: {}, occupancy: {}, volume: [], live: [], need: [], records: [], arrivals: [], store: {}, data: { workspaceReady: false, workspaceId: "", paymentStatusAvailable: false, payments: [], roomRows: [], calls: [], guests: [], rooms: [], reservations: [], attn: [], props: [], settings: {}, kpi: { calls: [["Calls today","—","",[]],["Answered by AI","—","",[]],["Avg pickup","—","",[]],["Missed","—","",[]]], guests: [["Guests","—","",[]],["VIP","—","",[]],["Return rate","—","",[]],["Guest spend","—","",[]]], bookings: [["Revenue this week","—","",[]],["Occupancy","—","",[]],["Booked by AI","—","",[]],["Awaiting payment","—","",[]]] } } });
    } else renderConciergeDashboard([], [], [], [], [], []);
    if (!isNativeConcierge) {
      setMetric(0, "—", "live calls");
      setMetric(1, "—", "bookings");
      setMetric(2, "—", "guest profiles");
      setMetric(3, "—", "properties");
    }
    mount([], []);
    let notice = root!.querySelector<HTMLElement>(".vellara-runtime-error");
    if (!notice) {
      notice = document.createElement("section");
      notice.className = "vellara-runtime-error";
      notice.setAttribute("role", "alert");
      hero.parentElement?.insertBefore(notice, hero);
    }
    const pagesApi=(window as any).VP;if(pagesApi){["calls","guests","bookings","properties","settings"].forEach(key=>pagesApi.setState(key,"error","Workspace data could not be loaded. Refresh the desk or sign in again."));}
    const detail = error instanceof Error ? error.message : "Unknown database connection error.";
    notice.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = "Your workspace data could not be loaded";
    const message = document.createElement("span");
    message.textContent = "The desk has stopped showing prototype records. Refresh the page or return to sign in. Connection detail: " + detail;
    notice.append(heading, message);
    document.documentElement.classList.remove("vellara-auth-pending");
  };

  async function loadWorkspace(user: Row) {
    const membership = await db.from("organization_memberships")
      .select("organization_id,role,status")
      .eq("user_id", user.id)
      .eq("status", "active");
    if (membership.error) throw membership.error;
    const orgIds = (membership.data || []).map((item: Row) => item.organization_id);
    if (!orgIds.length) {
      throw new Error("You are signed in, but this account has no active VELLARA workspace membership. The sign-in page remains available. Check that your account is linked to an active organization.");
    }

    const organizations = await db.from("organizations")
      .select("id,name,status")
      .in("id", orgIds)
      .eq("status", "active");
    if (organizations.error) throw organizations.error;
    const activeOrganizations = organizations.data || [];
    if (!activeOrganizations.length) {
      throw new Error("Your account has workspace membership, but none of its organizations is active. Activate the organization or contact VELLARA support.");
    }
    const profilesResult = await db.from("business_profiles")
      .select("organization_id,display_name,business_type")
      .in("organization_id", orgIds);
    if (profilesResult.error) throw profilesResult.error;
    const profileByOrganization = new Map((profilesResult.data || []).map((profile: Row) => [profile.organization_id, profile]));
    const workspaceOptions = activeOrganizations.map((item: Row) => {
      const profile: any = profileByOrganization.get(item.id);
      const membershipRow = (membership.data || []).find((entry: Row) => entry.organization_id === item.id);
      return {
        id: item.id,
        name: String(profile?.display_name || item.name || "Workspace"),
        businessType: String(profile?.business_type || "other"),
        role: String(membershipRow?.role || "member")
      };
    });
    // Prefer a previously selected workspace only when this signed-in user
    // is an active member. Otherwise open the Phase Zero Aurelia tenant for
    // the primary test account, or the sole workspace for an independent
    // account. Never force an account into a tenant it does not belong to.
    const savedWorkspaceId = window.localStorage.getItem("vellara.activeWorkspaceId") || "";
    const aureliaWorkspaceId = "32c43bc7-7fa2-4715-9072-ae93976cadcc";
    const selectedWorkspace = workspaceOptions.find((item: Row) => item.id === savedWorkspaceId)
      || workspaceOptions.find((item: Row) => item.id === aureliaWorkspaceId)
      || (workspaceOptions.length === 1 ? workspaceOptions[0] : null);
    if (!selectedWorkspace) {
      throw new Error("Your account has access to multiple workspaces. Select the workspace you want to open, then refresh the desk.");
    }
    const organization = activeOrganizations.find((item: Row) => item.id === selectedWorkspace.id);
    if (!organization) {
      throw new Error("The selected workspace is not active. Choose another active workspace or contact VELLARA support.");
    }
    window.localStorage.setItem("vellara.activeWorkspaceId", organization.id);
    const businessProfile: any = profileByOrganization.get(organization.id);
    if (!businessProfile) throw new Error("The selected workspace has no business profile. Contact VELLARA support.");
    // Workspace switching is intentionally hidden while VELLARA's Hospitality Desk is the sole test environment.
    document.querySelectorAll(".vellara-workspace-switcher").forEach((node) => node.remove());
    activeOrgId = organization.id;
    (window as any).__vellaraWorkspaceName = String(businessProfile.display_name || organization.name || "Your workspace").trim();
    (window as any).__vellaraBusinessType = String(businessProfile.business_type || "other");
    window.localStorage.setItem("vellara.activeWorkspaceId", organization.id);
    if ((window as any).__vellaraBusinessType !== "hotel") {
      renderTemplatePreparation((window as any).__vellaraBusinessType);
      return;
    }
    // Restore the hospitality shell only when the selected workspace is a hotel.
    document.documentElement.classList.remove("vellara-template-workspace");
    root!.querySelectorAll<HTMLButtonElement>("#tabs button[data-desk-tab]").forEach((button: HTMLButtonElement) => {
      button.disabled = false;
      button.removeAttribute("aria-disabled");
      button.removeAttribute("title");
    });
    main.hidden = false;
    main.style.removeProperty("display");
    tabWorkspace.hidden = true;
    await refreshDesk();
  }


  const tabWorkspace = el("section");
  tabWorkspace.className = "vellara-workspace";
  tabWorkspace.hidden = true;
  if (isNativeConcierge) {
    tabWorkspace.style.gridColumn = "2";
    tabWorkspace.style.gridRow = "1";
    tabWorkspace.style.minWidth = "0";
  }
  main.after(tabWorkspace);
  // Reuse the exact page shell supplied by the approved Desk HTML.
  const ownerPagesRoot = (document.getElementById("pg-vp") as HTMLElement | null) || document.createElement("section");
  if (!ownerPagesRoot.id) ownerPagesRoot.id = "pg-vp";
  const ownerPagesMountRoot = (ownerPagesRoot.querySelector("#vp-root") as HTMLElement | null) || document.createElement("div");
  const deskPageSection = document.getElementById("pg-dk");
  const deskPageMount = document.getElementById("dk-v");
  if (!ownerPagesMountRoot.id) ownerPagesMountRoot.id = "vp-root";
  ownerPagesMountRoot.classList.add("vp");
  if (!ownerPagesMountRoot.parentElement) ownerPagesRoot.append(ownerPagesMountRoot);
  const knowledgeRoot = ownerPagesRoot.querySelector("#pk-ai") as HTMLElement | null;
  const portfolioBar = ownerPagesRoot.querySelector("#pk-bar") as HTMLElement | null;
  const portfolioTabs = ownerPagesRoot.querySelector("#pk-t") as HTMLElement | null;
  ownerPagesRoot.hidden = true;
  ownerPagesMountRoot.hidden = false;
  if (knowledgeRoot) knowledgeRoot.hidden = true;
  if (isNativeConcierge) {
    if (!ownerPagesRoot.isConnected) {
      const consoleGrid = main.querySelector<HTMLElement>(".grid");
      if (consoleGrid) consoleGrid.after(ownerPagesRoot);
      else main.append(ownerPagesRoot);
    }

    // Mount the live page renderer inside the original Portfolio container.
    const pagesApi = (window as any).VP;
    if (pagesApi && typeof pagesApi.mount === "function") {
      if (!ownerPagesMountRoot.querySelector(".vp-pg")) pagesApi.mount(ownerPagesMountRoot);
    } else {
      console.error("VELLARA owner pages renderer is unavailable; workspace pages cannot be mounted.");
    }

    portfolioTabs?.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-p]");
      if (!button) return;
      window.dispatchEvent(new CustomEvent("vellara:desk-navigate", {
        detail: { tab: button.dataset.p === "ai" ? "knowledge" : "properties" }
      }));
    });

    ownerPagesRoot.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest("button");
      if (!button) return;
      if (button.matches("[data-export-calls]")) return;
      if (button.textContent?.trim() === "Export") {
        const quote = (value: unknown) => '"' + String(value ?? "").replaceAll('"','""') + '"';
        const rows = [["Caller","Phone","Direction","Status","Started at","Duration seconds","Summary","Outcome"], ...allCallRows.map(row=>[row.guest_name,row.caller_e164,row.direction,row.status,row.started_at,row.duration_seconds,row.summary,row.outcome])];
        const csv = rows.map(row=>row.map(quote).join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
        const link = document.createElement("a");link.href=url;link.download="vellara-call-records.csv";link.click();URL.revokeObjectURL(url);
      }
    });
    document.addEventListener("click", (event) => {
      const button=(event.target as HTMLElement).closest("button");
      if(!button||button.closest("#vp-root"))return;
      if(button.id!=="qw"&&!/^\\+?\\s*walk-in booking$/i.test((button.textContent||"").trim()))return;
      event.preventDefault();
      event.stopPropagation();
      const pagesApi=(window as any).VP;
      if(typeof pagesApi?.openWalkinBooking==="function")pagesApi.openWalkinBooking();
    });
  }

  function renderTemplatePreparation(businessType: string) {
    const template = getBusinessTemplate(businessType);
    const workspaceName = String((window as any).__vellaraWorkspaceName || "Your business");
    const styleId = "vellara-template-preparation-style";
    document.documentElement.classList.add("vellara-template-workspace");
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = `
        /* A non-hospitality workspace must never inherit the hotel navigation shell. */
        html.vellara-template-workspace .rail,
        html.vellara-template-workspace #tabs,
        html.vellara-template-workspace .top #qw,
        html.vellara-template-workspace .top #rs { display:none !important; }
        html.vellara-template-workspace .top .tr { gap:10px; }
        .vellara-template-preparation{max-width:980px;margin:clamp(28px,7vh,76px) auto;padding:clamp(22px,5vw,48px);border:1px solid #D8C59B;border-radius:22px;background:#FFFEFB;box-shadow:0 18px 50px rgba(27,48,36,.08);color:#17382D}
        .vellara-template-preparation .kicker{font:750 10px/1.3 Inter,sans-serif;letter-spacing:1.4px;text-transform:uppercase;color:#936719}
        .vellara-template-preparation h1{font:600 clamp(28px,4vw,42px)/1.1 Fraunces,Georgia,serif;margin:14px 0 12px}
        .vellara-template-preparation p{max-width:680px;color:#68736B;font:400 14px/1.75 Inter,sans-serif}
        .vellara-template-preparation .state{display:inline-flex;margin-top:18px;padding:8px 12px;border:1px solid #E4D5B6;border-radius:999px;background:#F7F2E8;color:#795719;font:700 11px/1 Inter,sans-serif}
      `;
      document.head.append(style);
    }
    const panel = document.createElement("section");
    panel.className = "vellara-template-preparation";
    panel.setAttribute("aria-live", "polite");
    const kicker = document.createElement("div");
    kicker.className = "kicker";
    kicker.textContent = "VELLARA BUSINESS WORKSPACE";
    const heading = document.createElement("h1");
    heading.textContent = workspaceName;
    const detail = document.createElement("p");
    detail.textContent = template
      ? "Your " + template.label + " workspace has been created. VELLARA is preparing the dedicated " + template.shortLabel.toLowerCase() + " desk and its business workflows. Your business identity and workspace data are kept separate from other businesses."
      : "Your business workspace has been created. Its dedicated desk and workflows are being prepared.";
    const note = document.createElement("p");
    note.textContent = template?.launchState === "foundation"
      ? "The foundation for this business category is in place, but its operational desk is not yet released. We will not show hotel-specific tools or sample records in this workspace."
      : "This business category is registered, but its operational desk is not yet released. We will not show another industry's tools or sample records in this workspace.";
    const state = document.createElement("span");
    state.className = "state";
    state.textContent = template?.launchState === "foundation" ? "WORKSPACE FOUNDATION" : "DESK PREPARATION";
    panel.append(kicker, heading, detail, note, state);
    tabWorkspace.replaceChildren(panel);
    tabWorkspace.hidden = false;
    main.hidden = true;
    main.style.setProperty("display", "none", "important");
    ownerPagesRoot.hidden = true;
    root!.querySelectorAll<HTMLButtonElement>("#tabs button[data-desk-tab]").forEach((button: HTMLButtonElement) => {
      button.disabled = true;
      button.setAttribute("aria-disabled", "true");
      button.title = "This business desk is not released yet";
    });
    document.documentElement.classList.remove("vellara-auth-pending");
  }

  const renderCallWorkspace = (rows: Row[]) => {
    const statuses = (row: Row) => String(row.status || "unknown").toLowerCase().replaceAll("_", " ");
    const completed = rows.filter((r) => ["completed", "answered"].includes(String(r.status || "").toLowerCase())).length;
    const missed = rows.filter((r) => ["missed", "no_answer", "failed"].includes(String(r.status || "").toLowerCase())).length;
    const escalated = rows.filter((r) => ["transferred", "escalated", "human_required"].includes(String(r.status || "").toLowerCase()) || /transfer|escalat|human/i.test(String(r.outcome || ""))).length;
    const selected = rows.find((r) => r.id === selectedCallId) || rows[0] || null;
    if (selected && !selectedCallId) selectedCallId = selected.id;

    const header = el("div", undefined, "vellara-workspace-head");
    const titleBlock = el("div");
    titleBlock.append(el("div", "RECEPTIONIST OPERATIONS", "vellara-workspace-kicker"), el("h1", "AI Calls & Records", "vellara-workspace-title"), el("p", "Review calls handled by your AI receptionist and inspect the records saved to this workspace.", "vellara-workspace-subtitle"));
    const tools = el("div", undefined, "vellara-workspace-tools");
    const search = el("input") as HTMLInputElement;
    search.className = "vellara-workspace-input";
    search.placeholder = "Search guest, phone or call outcome";
    search.value = (tabWorkspace.querySelector("[data-call-search]") as HTMLInputElement | null)?.value || "";
    search.setAttribute("data-call-search", "true");
    const filter = el("select") as HTMLSelectElement;
    filter.className = "vellara-workspace-select";
    filter.setAttribute("data-call-filter", "true");
    filter.setAttribute("aria-label", "Filter call records");
    const oldFilter = (tabWorkspace.querySelector("[data-call-filter]") as HTMLSelectElement | null)?.value || "all";
    [["all","All calls"],["completed","Completed"],["missed","Missed / failed"],["transferred","Transferred"],["live","Live calls"]].forEach(([value,label]) => {
      const option = el("option", label) as HTMLOptionElement;
      option.value = value;
      filter.append(option);
    });
    filter.value = oldFilter;
    tools.append(search, filter);
    header.append(titleBlock, tools);

    const metricWrap = el("div", undefined, "vellara-call-metrics");
    const metric = (label:string,value:number,note:string) => {
      const box = el("div",undefined,"vellara-call-metric");
      box.append(el("div",label,"vellara-call-metric-label"),el("div",String(value),"vellara-call-metric-value"),el("div",note,"vellara-call-metric-note"));
      return box;
    };
    metricWrap.append(metric("Total records",rows.length,"Saved call records"),metric("Completed",completed,"Calls marked completed"),metric("Missed / failed",missed,"Calls needing a follow-up"),metric("Transferred / escalated",escalated,"Calls handed beyond the AI"));
    const layout = el("div",undefined,"vellara-call-layout");
    const listPanel = el("section",undefined,"vellara-call-list-panel");
    const listHeading = el("div",undefined,"vellara-panel-heading");
    listHeading.append(el("strong","Call history"),el("span",rows.length+" records loaded · latest first"));
    const tableWrap = el("div",undefined,"vellara-call-table-wrap");
    const table = el("table",undefined,"vellara-call-table");
    const thead = el("thead");
    const headerRow = el("tr");
    ["Caller","Date & time","Direction","Outcome",""].forEach((label)=>headerRow.append(el("th",label)));
    thead.append(headerRow);
    const tbody = el("tbody");
    const query = search.value.trim().toLowerCase();
    const filterValue = filter.value;
    const filtered = rows.filter((row) => {
      const searchable = [row.guest_name,row.caller_e164,row.summary,row.outcome,row.status,row.direction].join(" ").toLowerCase();
      if (query && !searchable.includes(query)) return false;
      const status = String(row.status || "").toLowerCase();
      if (filterValue === "completed" && !["completed","answered"].includes(status)) return false;
      if (filterValue === "missed" && !["missed","no_answer","failed"].includes(status)) return false;
      if (filterValue === "transferred" && !["transferred","escalated","human_required"].includes(status) && !/transfer|escalat|human/i.test(String(row.outcome || ""))) return false;
      if (filterValue === "live" && !["ringing","in_progress"].includes(status)) return false;
      return true;
    });
    filtered.forEach((row) => {
      const tr = el("tr");
      if (row.id === (selected?.id || "")) tr.classList.add("is-selected");
      const caller = el("td");
      caller.append(el("span",row.guest_name || "Unknown caller","vellara-call-primary"),el("span",row.caller_e164 || "Number not recorded","vellara-call-secondary"));
      const date = el("td",formatDate(row.started_at));
      const direction = el("td",String(row.direction || "unknown").replaceAll("_"," "));
      const statusCell = el("td");
      const status = statuses(row);
      const tone = /missed|failed|no answer|transfer|escalat/i.test(status) ? "is-alert" : /unknown/i.test(status) ? "is-muted" : "";
      statusCell.append(el("span",status,"vellara-call-status "+tone));
      const actionCell = el("td");
      actionCell.append(el("button","View","vellara-call-row-action"));
      tr.append(caller,date,direction,statusCell,actionCell);
      tr.addEventListener("click",()=>{selectedCallId=row.id;renderCallWorkspace(allCallRows);});
      tbody.append(tr);
    });
    table.append(thead,tbody);
    tableWrap.append(table);
    if (!filtered.length) {
      const empty = el("div",undefined,"vellara-call-empty");
      empty.append(el("div","⌕","vellara-call-empty-mark"),el("strong",rows.length ? "No matching call records" : "No call records yet"),el("p",rows.length ? "Try another search term or change the outcome filter." : "When the AI receptionist handles or receives a call, its saved record will appear here. No sample records are being shown."));
      tableWrap.replaceChildren(empty);
    }
    listPanel.append(listHeading,tableWrap);

    const detailPanel = el("aside",undefined,"vellara-call-detail");
    const detailHead = el("div",undefined,"vellara-panel-heading");
    detailHead.append(el("strong","Call details"),el("span",selected ? "Selected record" : "No selection"));
    detailPanel.append(detailHead);
    const detailBody = el("div",undefined,"vellara-call-detail-body");
    if (selected) {
      const callerName = selected.guest_name || "Unknown caller";
      detailBody.append(el("div",callerName,"vellara-call-detail-name"),el("div",selected.caller_e164 || "Caller number not recorded","vellara-call-detail-sub"),pill(statuses(selected),/missed|failed|transfer|escalat/i.test(statuses(selected))?"gold":"green"));
      const fields = el("div",undefined,"vellara-call-detail-grid");
      const addField=(label:string,value:string)=>{const item=el("div",undefined,"vellara-call-detail-field");item.append(el("label",label),el("span",value));fields.append(item);};
      addField("Date & time",formatDate(selected.started_at));
      addField("Direction",String(selected.direction || "Not recorded").replaceAll("_"," "));
      addField("Call outcome",String(selected.outcome || selected.status || "Not recorded").replaceAll("_"," "));
      addField("Record ID",String(selected.id || "Not recorded"));
      detailBody.append(fields);
      const summary = el("div",undefined,"vellara-call-summary");
      summary.append(el("label","AI call summary"),el("p",selected.summary || "No call summary was saved for this record."));
      detailBody.append(summary);
      detailBody.append(el("div","This view shows fields currently available in the call records. Transcript, recording playback and duration are not displayed until those fields and assets are connected to the workspace.","vellara-call-detail-note"));
    } else {
      detailBody.append(el("div","Select a call record to inspect its details.","vellara-call-detail-sub"));
    }
    detailPanel.append(detailBody);
    layout.append(listPanel,detailPanel);
    tabWorkspace.replaceChildren(header,metricWrap,layout);
    const searchInput = tabWorkspace.querySelector("[data-call-search]") as HTMLInputElement | null;
    const statusSelect = tabWorkspace.querySelector("[data-call-filter]") as HTMLSelectElement | null;
    if (searchInput) searchInput.addEventListener("input",()=>{
      const cursor = searchInput.selectionStart;
      selectedCallId=selected?.id||"";
      renderCallWorkspace(allCallRows);
      const nextSearch = tabWorkspace.querySelector("[data-call-search]") as HTMLInputElement | null;
      if (nextSearch) { nextSearch.focus(); if (cursor !== null) nextSearch.setSelectionRange(cursor,cursor); }
    });
    if (statusSelect) statusSelect.addEventListener("change",()=>renderCallWorkspace(allCallRows));
  };

  const renderGuestWorkspace = () => {
    const header=el("div",undefined,"vellara-workspace-head"),title=el("div"),tools=el("div",undefined,"vellara-workspace-tools");
    title.append(el("div","GUEST RELATIONSHIPS","vellara-workspace-kicker"),el("h1","Guest Inbox","vellara-workspace-title"),el("p","Review guest profiles, reservation history and receptionist interactions.","vellara-workspace-subtitle"));
    const search=el("input") as HTMLInputElement;search.className="vellara-workspace-input";search.placeholder="Search guest, phone or email";search.value=(tabWorkspace.querySelector("[data-guest-search]") as HTMLInputElement|null)?.value||"";search.setAttribute("data-guest-search","1");
    const filter=el("select") as HTMLSelectElement;filter.className="vellara-workspace-select";filter.setAttribute("data-guest-filter","1");filter.setAttribute("aria-label","Filter guest source");
    const oldFilter=(tabWorkspace.querySelector("[data-guest-filter]") as HTMLSelectElement|null)?.value||"all";
    [["all","All sources"],["whatsapp","WhatsApp"],["voice","Voice"],["owner_desk","Owner desk"],["import","Imported"],["other","Other"]].forEach(([v,l])=>{const o=el("option",l) as HTMLOptionElement;o.value=v;filter.append(o);});filter.value=oldFilter;tools.append(search,filter);header.append(title,tools);
    const metrics=el("div",undefined,"vellara-guest-metrics");
    [["Guest profiles",allGuestRows.length,"Saved guest contacts"],["WhatsApp",allGuestRows.filter(g=>g.source==="whatsapp").length,"WhatsApp-sourced profiles"],["Voice",allGuestRows.filter(g=>g.source==="voice").length,"Voice-sourced profiles"],["With reservations",new Set(guestReservationRows.map(r=>r.guest_id).filter(Boolean)).size,"Linked guest stays"]].forEach(([a,b,d])=>{const m=el("div",undefined,"vellara-guest-metric");m.append(el("div",String(a),"vellara-guest-metric-label"),el("div",String(b),"vellara-guest-metric-value"),el("div",String(d),"vellara-guest-metric-note"));metrics.append(m);});
    const layout=el("div",undefined,"vellara-guest-layout"),list=el("section",undefined,"vellara-guest-list"),listHead=el("div",undefined,"vellara-panel-heading");listHead.append(el("strong","Guests"),el("span",allGuestRows.length+" profiles"));
    const listBody=el("div",undefined,"vellara-guest-list-body"),q=search.value.trim().toLowerCase(),src=filter.value;
    const filtered=allGuestRows.filter(g=>[g.full_name,g.phone_e164,g.email,g.notes,g.source,(g.tags||[]).join(" ")].join(" ").toLowerCase().includes(q)&&(src==="all"||g.source===src)).sort((a,b)=>new Date(b.last_seen_at||b.updated_at||b.created_at).getTime()-new Date(a.last_seen_at||a.updated_at||a.created_at).getTime());
    const selected=filtered.find(g=>g.id===selectedGuestId)||filtered[0]||null;if(selected&&!selectedGuestId)selectedGuestId=selected.id;
    filtered.forEach(g=>{const item=el("button",undefined,"vellara-guest-item"+(g.id===selected?.id?" is-selected":"")) as HTMLButtonElement;item.type="button";const initials=String(g.full_name||"G").trim().split(/\s+/).slice(0,2).map((x:string)=>x[0]||"").join("").toUpperCase();const avatar=el("span",initials,"vellara-guest-avatar"),copy=el("span",undefined,"vellara-guest-item-copy");copy.append(el("span",g.full_name||"Unnamed guest","vellara-guest-item-name"),el("span",[g.guest_code,g.phone_e164||g.email||"No contact details saved"].filter(Boolean).join(" · "),"vellara-guest-item-meta"));item.append(avatar,copy,el("span",String(g.source||"other").replaceAll("_"," "),"vellara-guest-source"));item.addEventListener("click",()=>{selectedGuestId=g.id;renderGuestWorkspace();});listBody.append(item);});
    if(!filtered.length){const e=el("div",undefined,"vellara-guest-empty");e.textContent=allGuestRows.length?"No guests match this search or filter.":"No guest profiles have been saved yet. Guest records will appear here when the receptionist captures a guest or an owner adds one.";listBody.append(e);}list.append(listHead,listBody);
    const detail=el("section",undefined,"vellara-guest-detail"),dh=el("div",undefined,"vellara-panel-heading");dh.append(el("strong","Guest profile"),el("span",selected?"Guest record":"No selection"));detail.append(dh);
    if(selected){
      const profile=el("div",undefined,"vellara-guest-profile");profile.append(el("div",selected.full_name||"Unnamed guest","vellara-guest-name"),el("div",[(selected.guest_code||"Guest ID pending"),(selected.phone_e164||"Phone not recorded"),selected.email].filter(Boolean).join(" · "),"vellara-guest-contact"));detail.append(profile);
      const stays=guestReservationRows.filter(r=>r.guest_id===selected.id).sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime()),staySec=el("div",undefined,"vellara-guest-section");staySec.append(el("div","BOOKINGS & STAYS","vellara-guest-section-title"));
      if(stays.length)stays.slice(0,8).forEach(r=>{const row=el("div",undefined,"vellara-guest-row"),left=el("div");left.append(el("strong",r.confirmation_code||"Reservation"),el("span",String(r.arrival_date||"Arrival not set")+" · "+String(r.departure_date||"Departure not set")));row.append(left,pill(String(r.status||"unknown").replaceAll("_"," "),"gold"));makeNavigable(row,"Open reservation "+String(r.confirmation_code||""),()=>{selectedReservationId=r.id;setActiveTab("bookings");});staySec.append(row);});else staySec.append(el("div","No reservations linked to this guest yet.","vellara-guest-empty"));detail.append(staySec);
      const calls=allCallRows.filter(r=>selected.phone_e164&&r.caller_e164===selected.phone_e164).sort((a,b)=>new Date(b.started_at).getTime()-new Date(a.started_at).getTime()),callSec=el("div",undefined,"vellara-guest-section");callSec.append(el("div","CALL HISTORY","vellara-guest-section-title"));
      if(calls.length)calls.slice(0,5).forEach(r=>{const row=el("div",undefined,"vellara-guest-row"),left=el("div");left.append(el("strong",String(r.direction||"Call").replaceAll("_"," ")+" · "+String(r.status||"unknown").replaceAll("_"," ")),el("span",formatDate(r.started_at)));row.append(left,el("span",r.outcome||"No outcome saved"));makeNavigable(row,"Open call record",()=>{selectedCallId=r.id;setActiveTab("calls");});callSec.append(row);});else callSec.append(el("div","No calls matched to this guest's phone number.","vellara-guest-empty"));detail.append(callSec);
      const notes=el("div",undefined,"vellara-guest-section");notes.append(el("div","GUEST NOTES","vellara-guest-section-title"),el("div",selected.notes||"No notes saved for this guest.","vellara-guest-contact"));detail.append(notes);
      detail.append(el("div","This workspace currently combines saved guest profiles, linked reservations and calls matched by phone number. WhatsApp conversations and reply actions are not available yet because the database has no conversations or messages table.","vellara-call-detail-note"));
    }else detail.append(el("div",allGuestRows.length?"Choose a guest to see their profile and history.":"Guest profile details will appear here when records are available.","vellara-guest-empty"));
    layout.append(list,detail);tabWorkspace.replaceChildren(header,metrics,layout);
    const si=tabWorkspace.querySelector("[data-guest-search]") as HTMLInputElement|null,fi=tabWorkspace.querySelector("[data-guest-filter]") as HTMLSelectElement|null;
    if(si)si.addEventListener("input",()=>{const pos=si.selectionStart;renderGuestWorkspace();const next=tabWorkspace.querySelector("[data-guest-search]") as HTMLInputElement|null;if(next){next.focus();if(pos!==null)next.setSelectionRange(pos,pos);}});
    if(fi)fi.addEventListener("change",()=>renderGuestWorkspace());
  };


  const ensureGuestPassQr = async () => {
    if ((window as any).qrcode) return true;
    await new Promise<void>((resolve) => {
      const script = document.createElement("script");
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => resolve();
      document.head.append(script);
    });
    return Boolean((window as any).qrcode);
  };

  const openGuestPass = async (reservation: Row) => {
    const isReissue = String(reservation.status || "").toLowerCase() === "checked_in";
    const message = isReissue
      ? "This will invalidate the guest's previous QR and spoken code and issue replacements. Continue?"
      : "This will mark the guest as checked in, open their folio and issue a new guest pass. Continue?";
    if (!window.confirm(message)) return;

    const result = await db.functions.invoke("issue-guest-pass", { body: { reservation_id: reservation.id } });
    if (result.error) {
      const functionError: any = result.error;
      let detail = functionError.message || "The guest pass could not be issued.";
      try {
        const body = await functionError.context?.json?.();
        if (body?.error) detail = body.error;
      } catch { /* keep the safe fallback */ }
      window.alert(detail);
      return;
    }
    const pass = result.data?.pass;
    if (!pass?.token || !pass?.manual_code) {
      window.alert("The check-in service returned an incomplete guest pass. Do not mark this guest as checked in again; refresh and review the reservation.");
      return;
    }

    const overlay = el("div", undefined, "position:fixed;inset:0;z-index:10000;background:rgba(5,10,8,.72);backdrop-filter:blur(12px);display:grid;place-items:center;padding:20px");
    overlay.setAttribute("role", "presentation");
    const dialog = el("section", undefined, "width:min(100%,520px);max-height:min(90vh,760px);overflow:auto;background:#F7F2E7;color:#18251E;border:1px solid #C8A45F;border-radius:22px;padding:26px;box-shadow:0 24px 80px rgba(0,0,0,.35)");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "vellara-pass-title");
    const header = el("div", undefined, "display:flex;align-items:flex-start;justify-content:space-between;gap:16px");
    const title = el("div");
    title.append(el("div", "GUEST ARRIVAL · SECURE PASS", "font-size:10px;letter-spacing:1.6px;font-weight:800;color:#8A5A00"), el("h2", "Guest pass issued", "font:400 30px Georgia,serif;margin:7px 0;color:#18251E"));
    (title.querySelector("h2") as HTMLElement).id = "vellara-pass-title";
    title.append(el("p", String(reservation.confirmation_code || "Reservation") + " · " + String(reservation.guest_name || "Guest"), "font-size:12px;color:#657168"));
    const close = el("button", "×", "width:38px;height:38px;border:1px solid #D9CFBC;border-radius:50%;background:transparent;color:#18251E;font-size:23px;cursor:pointer") as HTMLButtonElement;
    close.type = "button"; close.setAttribute("aria-label", "Close guest pass");
    header.append(title, close);
    const qrStage = el("div", "Preparing secure QR pass…", "min-height:190px;margin:20px auto 14px;width:190px;border:1px solid #D9CFBC;border-radius:16px;background:#fff;display:grid;place-items:center;padding:12px;font-size:11px;color:#657168;text-align:center");
    const qrReady = await ensureGuestPassQr();
    if (qrReady) {
      try {
        const qr = (window as any).qrcode(0, "M");
        qr.addData(String(pass.token)); qr.make();
        qrStage.innerHTML = qr.createSvgTag(5, 0);
        const svg = qrStage.querySelector("svg");
        if (svg) { svg.style.width = "100%"; svg.style.height = "auto"; svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Guest QR pass"); }
      } catch { qrStage.textContent = "QR could not be generated. Use the spoken code below."; }
    } else qrStage.textContent = "QR service unavailable. Use the spoken code below.";
    const codeCard = el("div", undefined, "border:1px solid #D9CFBC;border-radius:16px;padding:16px;background:#EFE8D8;display:grid;gap:8px");
    codeCard.append(el("div", "SPOKEN FALLBACK CODE", "font-size:10px;letter-spacing:1.3px;font-weight:800;color:#8A5A00"));
    const code = el("div", String(pass.manual_code), "font:700 22px/1.3 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:1px;color:#18251E;overflow-wrap:anywhere");
    codeCard.append(code);
    const copy = el("button", "Copy spoken code", "min-height:42px;border:1px solid #1F5C4A;border-radius:10px;background:#1F5C4A;color:#fff;font-weight:700;cursor:pointer") as HTMLButtonElement;
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(String(pass.manual_code)); copy.textContent = "Copied"; }
      catch { copy.textContent = "Copy unavailable"; }
    });
    codeCard.append(copy);
    const expiry = el("p", "Expires " + new Date(pass.expires_at).toLocaleString(), "font-size:11px;color:#657168;margin-top:12px");
    const warning = el("p", "Give the guest either the QR pass or spoken code. At checkout, match the guest's name to their ID. Closing this window discards the only copy; if the pass is lost, issue a replacement.", "font-size:12px;line-height:1.6;color:#4D5B52;margin-top:12px");
    const done = el("button", "Close pass", "width:100%;min-height:46px;margin-top:16px;border:0;border-radius:12px;background:linear-gradient(180deg,#E9D6A8,#C8A45F);color:#201707;font-weight:800;cursor:pointer") as HTMLButtonElement;
    done.type = "button";
    dialog.append(header, qrStage, codeCard, expiry, warning, done);
    overlay.append(dialog); document.body.append(overlay);
    const dismiss = () => overlay.remove();
    close.addEventListener("click", dismiss); done.addEventListener("click", dismiss);
    overlay.addEventListener("click", event => { if (event.target === overlay) dismiss(); });
    dialog.addEventListener("keydown", event => { if ((event as KeyboardEvent).key === "Escape") dismiss(); });
    close.focus();
    await refreshDesk();
    if (activeTab === "bookings") renderBookingsWorkspace();
  };

  const closeBookingModal = () => { bookingDetailOpen=false; if(bookingModalOverlay){bookingModalOverlay.remove();bookingModalOverlay=null;} document.documentElement.style.overflow=bookingPreviousOverflow; bookingPreviousOverflow=""; bookingScrollLocked=false; };

  const renderBookingsWorkspace = () => {
    const header=el("div",undefined,"vellara-workspace-head"),title=el("div"),tools=el("div",undefined,"vellara-workspace-tools");
    title.append(el("div","RESERVATION MANAGEMENT","vellara-workspace-kicker"),el("h1","Bookings","vellara-workspace-title"),el("p","Track reservation requests, confirmed stays, guest details and room assignments.","vellara-workspace-subtitle"));
    const search=el("input") as HTMLInputElement;search.className="vellara-workspace-input";search.placeholder="Search guest, confirmation or room";search.value=(tabWorkspace.querySelector("[data-booking-search]") as HTMLInputElement|null)?.value||"";search.setAttribute("data-booking-search","1");
    const filter=el("select") as HTMLSelectElement;filter.className="vellara-workspace-select";filter.setAttribute("data-booking-filter","1");filter.setAttribute("aria-label","Filter booking status");
    const oldFilter=(tabWorkspace.querySelector("[data-booking-filter]") as HTMLSelectElement|null)?.value||"all";
    [["all","All bookings"],["inquiry","Inquiry"],["pending","Pending"],["confirmed","Confirmed"],["checked_in","Checked in"],["checked_out","Checked out"],["canceled","Canceled"],["no_show","No-show"]].forEach(([v,l])=>{const o=el("option",l) as HTMLOptionElement;o.value=v;filter.append(o);});filter.value=oldFilter;tools.append(search,filter);header.append(title,tools);
    const rows=allReservationRows;
    const roomById=new Map(allRoomRows.map(r=>[r.id,r]));
    const guestById=new Map(allGuestRows.map(g=>[g.id,g]));
    const q=search.value.trim().toLowerCase(),statusFilter=filter.value;
    const filtered=rows.filter(r=>{const g=guestById.get(r.guest_id),room=roomById.get(r.room_id);const hay=[g?.full_name,g?.phone_e164,r.confirmation_code,r.source,r.status,room?.room_number,room?.room_type].join(" ").toLowerCase();return (!q||hay.includes(q))&&(statusFilter==="all"||String(r.status||"").toLowerCase()===statusFilter);});
    const selected=filtered.find(r=>r.id===selectedReservationId)||null;
    const dayMs=86400000;
    const dateOnly=(value:string)=>/^\\d{4}-\\d{2}-\\d{2}$/.test(value)?new Date(value+"T12:00:00"):null;
    const weekControl=tabWorkspace.querySelector("[data-booking-week]") as HTMLElement|null;
    const weekValue=weekControl?.getAttribute("data-week-start")||tabWorkspace.getAttribute("data-booking-week-start")||"";
    const today=new Date();today.setHours(12,0,0,0);
    const monday=weekValue?dateOnly(weekValue)||new Date(today):new Date(today);
    if(!weekValue)monday.setDate(monday.getDate()-((monday.getDay()+6)%7));
    const weekStartKey=monday.getFullYear()+"-"+String(monday.getMonth()+1).padStart(2,"0")+"-"+String(monday.getDate()).padStart(2,"0");
    const calendar=el("section",undefined,"vellara-booking-calendar");
    calendar.style.cssText="background:rgba(20,26,21,.72);border:1px solid rgba(185,154,98,.32);border-radius:18px;padding:16px;min-width:0;";
    const calendarHead=el("div",undefined,"vellara-booking-calendar-head");
    calendarHead.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;";
    const weekTitle=el("strong",monday.toLocaleDateString("en-GH",{day:"numeric",month:"long"})+" · Week view");
    const nav=el("div",undefined,"vellara-booking-calendar-nav");nav.style.cssText="display:flex;gap:8px;";
    const moveWeek=(delta:number)=>{const next=new Date(monday);next.setDate(next.getDate()+delta*7);const key=next.getFullYear()+"-"+String(next.getMonth()+1).padStart(2,"0")+"-"+String(next.getDate()).padStart(2,"0");calendar.setAttribute("data-next-week",key);};
    const previous=el("button","‹") as HTMLButtonElement;previous.type="button";previous.setAttribute("aria-label","Previous week");
    const next=el("button","›") as HTMLButtonElement;next.type="button";next.setAttribute("aria-label","Next week");
    [previous,next].forEach(button=>button.style.cssText="width:36px;height:36px;border:1px solid rgba(185,154,98,.4);border-radius:10px;background:#202820;color:#F4EBDD;font-size:22px;cursor:pointer;");
    previous.addEventListener("click",()=>{moveWeek(-1);const key=calendar.getAttribute("data-next-week")!;tabWorkspace.setAttribute("data-booking-week-start",key);renderBookingsWorkspace();});
    next.addEventListener("click",()=>{moveWeek(1);const key=calendar.getAttribute("data-next-week")!;tabWorkspace.setAttribute("data-booking-week-start",key);renderBookingsWorkspace();});
    nav.append(previous,next);calendarHead.append(weekTitle,nav);
    const grid=el("div",undefined,"vellara-booking-week-grid");
    grid.style.cssText="display:grid;grid-template-columns:repeat(7,minmax(150px,1fr));gap:9px;overflow-x:auto;padding-bottom:6px;";
    const dayKeys:string[]=[];
    for(let index=0;index<7;index++){
      const date=new Date(monday.getTime()+index*dayMs),key=date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");dayKeys.push(key);
      const column=el("section",undefined,"vellara-booking-day");column.style.cssText="min-height:210px;min-width:0;padding:10px;border:1px solid rgba(185,154,98,.2);border-radius:13px;background:rgba(255,255,255,.025);";
      const label=el("div",undefined,"vellara-booking-day-label");label.style.cssText="font-size:12px;font-weight:750;letter-spacing:.3px;color:#E8C77D;padding-bottom:10px;border-bottom:1px solid rgba(185,154,98,.2);margin-bottom:9px;";
      label.textContent=date.toLocaleDateString("en-GH",{weekday:"long",day:"numeric"});
      const dayRows=filtered.filter(row=>String(row.arrival_date||"")===key).sort((a,b)=>String(a.created_at||"").localeCompare(String(b.created_at||"")));
      column.append(label);
      if(!dayRows.length){const empty=el("div","No reservations","vellara-booking-day-empty");empty.style.cssText="font-size:11px;color:rgba(240,236,225,.38);padding:12px 2px;";column.append(empty);}
      dayRows.forEach(row=>{
        const guest=guestById.get(row.guest_id),status=String(row.status||"unknown").toLowerCase();
        const card=el("button",undefined,"vellara-booking-event") as HTMLButtonElement;card.type="button";
        card.style.cssText="display:flex;flex-direction:column;align-items:flex-start;gap:6px;width:100%;margin:0 0 8px;padding:10px;border:1px solid rgba(185,154,98,.34);border-left:3px solid "+(status==="pending"||status==="inquiry"?"#D9A441":status==="canceled"||status==="no_show"?"#A86B63":"#43866D")+";border-radius:10px;background:#202820;color:#F4F0E7;text-align:left;cursor:pointer;";
        const ref=el("strong",String(row.confirmation_code||"Reservation"));ref.style.cssText="font-size:11px;line-height:1.3;overflow-wrap:anywhere;";
        const guestName=el("span",String(guest?.full_name||"Guest details unavailable"));guestName.style.cssText="font-size:12px;font-weight:650;";
        const meta=el("span",String(row.source||"Reservation").replaceAll("_"," ")+" · "+status.replaceAll("_"," "));meta.style.cssText="font-size:10px;color:#DCCDAA;";
        const time=el("span",row.created_at?"Booked "+new Date(row.created_at).toLocaleString("en-GH",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"}):"Booking time not recorded");time.style.cssText="font-size:10px;color:rgba(240,236,225,.62);";
        card.append(ref,guestName,meta,time);
        card.addEventListener("click",()=>{selectedReservationId=String(row.id);bookingDetailOpen=true;renderBookingsWorkspace();});
        column.append(card);
      });
      grid.append(column);
    }
    calendarHead.setAttribute("data-week-start",weekStartKey);
    calendar.append(calendarHead,grid);
    const noDate=filtered.filter(row=>!dateOnly(String(row.arrival_date||"")));
    if(noDate.length){const unscheduled=el("div",undefined,"vellara-booking-unscheduled");unscheduled.style.cssText="margin-top:12px;padding:12px;border:1px dashed rgba(185,154,98,.35);border-radius:12px;";unscheduled.append(el("strong","Needs dates · "+noDate.length,"vellara-workspace-kicker"));noDate.forEach(row=>{const btn=el("button",String(row.confirmation_code||"Reservation")+" · "+String(row.status||"").replaceAll("_"," " )) as HTMLButtonElement;btn.type="button";btn.style.cssText="margin:8px 8px 0 0;padding:8px 10px;border-radius:9px;border:1px solid rgba(185,154,98,.35);background:#202820;color:#F4F0E7;cursor:pointer;";btn.addEventListener("click",()=>{selectedReservationId=String(row.id);bookingDetailOpen=true;renderBookingsWorkspace();});unscheduled.append(btn);});calendar.append(unscheduled);}
    const emptyCalendar=filtered.length===0; if(emptyCalendar)calendar.append(el("div",rows.length?"No bookings match these filters.":"No reservations have been recorded yet.","vellara-data-empty"));
    const storedWeek=tabWorkspace.getAttribute("data-booking-week-start");if(storedWeek&&storedWeek!==weekStartKey){calendar.setAttribute("data-week-start",storedWeek);}
    const detail=el("aside",undefined,"vellara-data-panel"),dh=el("div",undefined,"vellara-panel-heading");dh.append(el("strong","Booking details"),el("span",selected?"Selected reservation":"No selection"));detail.append(dh);
    const body=el("div",undefined,"vellara-data-detail");
    if(selected){const g=guestById.get(selected.guest_id),room=roomById.get(selected.room_id);body.append(el("div",g?.full_name||"Guest details unavailable","vellara-data-detail-title"),el("div",selected.confirmation_code||"No confirmation reference","vellara-data-detail-meta"),pill(String(selected.status||"unknown").replaceAll("_"," "),"green"));
      if (["confirmed", "checked_in"].includes(String(selected.status || "").toLowerCase())) {
        const passReady = Boolean(selected.room_id && selected.guest_id);
        const passAction = actionButton(String(selected.status).toLowerCase() === "checked_in" ? "Reissue guest pass" : "Check in & issue pass", !passReady, "primary");
        passAction.style.width = "100%"; passAction.style.minWidth = "0"; passAction.style.marginTop = "14px";
        passAction.title = passReady ? "Check the reservation in and issue its secure guest pass." : "Assign a guest and room before check-in.";
        passAction.addEventListener("click", () => { passAction.disabled = true; passAction.textContent = "Issuing pass…"; void openGuestPass({ ...selected, guest_name: g?.full_name || "Guest" }).finally(() => { if (passAction.isConnected) { passAction.disabled = false; passAction.textContent = String(selected.status).toLowerCase() === "checked_in" ? "Reissue guest pass" : "Check in & issue pass"; } }); });
        body.append(passAction);
      }const fields=el("div",undefined,"vellara-data-fields");const field=(a:string,b:string)=>{const x=el("div",undefined,"vellara-data-field");x.append(el("label",a),el("span",b));fields.append(x);};
      const dateValue=(value:unknown)=>String(value||"");
      const dateUtc=(value:unknown)=>{const raw=dateValue(value);if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(raw))return null;const parts=raw.split("-").map(Number);return Date.UTC(parts[0],parts[1]-1,parts[2]);};
      const arrivalDate=dateValue(selected.arrival_date),departureDate=dateValue(selected.departure_date),arrivalUtc=dateUtc(arrivalDate),departureUtc=dateUtc(departureDate);
      const nights=arrivalUtc!==null&&departureUtc!==null?Math.max(0,Math.round((departureUtc-arrivalUtc)/86400000)):null;
      field("Check-in",arrivalDate||"Not set");field("Check-out",departureDate||"Not set");field("Length of stay",nights===null?"Not available":nights+" night"+(nights===1?"":"s"));field("Adults",String(selected.adults??"Not recorded"));field("Children",String(selected.children??"Not recorded"));field("Room",room?String(room.room_number)+" · "+String(room.room_type||""):"Not assigned");field("Booking source",String(selected.source||"Not recorded"));field("Booking reference",String(selected.confirmation_code||"Not recorded"));field("Booked on",formatDate(selected.created_at));body.append(fields);
      const guestNote=el("div","Guest contact: "+String(g?.phone_e164||"Not recorded")+(g?.email?" · "+g.email:""),"vellara-call-detail-note");body.append(guestNote);
      const finance=el("section",undefined,"vellara-reservation-financials");finance.style.cssText="margin-top:16px;padding:16px;border:1px solid rgba(185,154,98,.32);border-radius:14px;background:rgba(185,154,98,.07);";
      const financeTitle=el("div","PAYMENT & BALANCE","vellara-workspace-kicker");financeTitle.style.marginBottom="12px";
      const financeGrid=el("div",undefined,"vellara-data-fields");financeGrid.style.marginTop="0";
      const financeField=(label:string,value:string)=>{const item=el("div",undefined,"vellara-data-field");item.append(el("label",label),el("span",value));financeGrid.append(item);};
      finance.append(financeTitle,financeGrid);
      const paymentRows=el("div",undefined,"vellara-reservation-payment-rows");paymentRows.style.cssText="display:grid;gap:8px;margin-top:12px;";
      paymentRows.append(el("div","Loading payment records…","vellara-call-detail-note"));finance.append(paymentRows);body.append(finance);
      void (async()=>{
        try{
          const {data:folios,error:folioError}=await db.from("folios").select("id,status,currency").eq("stay_id",selected.id);
          if(folioError)throw folioError;
          const folioIds=(folios||[]).map((item:any)=>String(item.id));
          let payments:any[]=[];
          if(folioIds.length){const {data,error}=await db.from("payments").select("id,method,amount,status,provider,provider_ref,created_at").in("folio_id",folioIds).order("created_at",{ascending:true});if(error)throw error;payments=data||[];}
          if(!finance.isConnected||selectedReservationId!==String(selected.id))return;
          const currency=String((folios||[]).find((item:any)=>item.currency)?.currency||selected.currency||"GHS").trim();
          const total=selected.total_amount_minor==null?null:Number(selected.total_amount_minor)/100;
          const paid=payments.filter((item:any)=>String(item.status||"").toLowerCase()==="paid").reduce((sum:number,item:any)=>sum+Number(item.amount||0),0);
          const pending=payments.filter((item:any)=>["pending","processing","initiated"].includes(String(item.status||"").toLowerCase()));
          const failed=payments.filter((item:any)=>["failed","abandoned","cancelled","canceled"].includes(String(item.status||"").toLowerCase()));
          const money=(value:number|null)=>value===null?"Not available":currency+" "+value.toFixed(2);
          financeGrid.replaceChildren();
          financeField("Total booking amount",money(total));
          financeField("Amount paid",money(paid));
          financeField("Outstanding balance",money(total===null?null:Math.max(0,total-paid)));
          const methodLabel=(item:any)=>{const raw=String(item.provider||item.method||"").toLowerCase();return raw==="cash"||raw==="desk"?"Cash":raw==="momo"||raw==="paystack"?"Mobile Money":raw==="pay_later"?"Pay later":String(item.method||item.provider||"Not recorded").replaceAll("_"," ");};
          paymentRows.replaceChildren();
          if(!payments.length){paymentRows.append(el("div","No payment transaction has been recorded yet.","vellara-call-detail-note"));}
          payments.forEach((item:any)=>{
            const row=el("div",undefined,"vellara-data-field");row.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;";
            const copy=el("div");copy.append(el("label",methodLabel(item)+" · "+String(item.status||"unknown").replaceAll("_"," ")),el("span",money(Number(item.amount||0))));
            row.append(copy);
            if(item.provider_ref){const ref=el("span","Ref: "+String(item.provider_ref),"vellara-call-detail-note");ref.style.overflowWrap="anywhere";row.append(ref);}
            paymentRows.append(row);
          });
          if(pending.length)paymentRows.append(el("div",pending.length+" payment attempt"+(pending.length===1?"":"s")+" still pending. Booking confirmation depends on verified settlement.","vellara-call-detail-note"));
          if(failed.length)paymentRows.append(el("div",failed.length+" payment attempt"+(failed.length===1?"":"s")+" failed or abandoned. These are not counted as paid.","vellara-call-detail-note"));
        }catch(error){
          if(!finance.isConnected||selectedReservationId!==String(selected.id))return;
          paymentRows.replaceChildren(el("div","Payment details could not be loaded. Refresh the desk and try again.","vellara-call-detail-note"));
        }
      })();
      const statusNow=String(selected.status||"").toLowerCase();
      const actionWrap=el("div",undefined,"vellara-booking-actions");
      actionWrap.style.cssText="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;padding-top:14px;border-top:1px solid #E8E1D5";
      const runLifecycle=async(action:string,args:Record<string,unknown>={})=>{
        const {data,error}=await db.rpc("manage_reservation_lifecycle",{p_action:action,p_reservation_id:selected.id,...args});
        if(error)throw error;
        await refreshDesk();
        if(activeTab==="bookings")renderBookingsWorkspace();
        return data;
      };
      if(statusNow==="pending"){
        const approve=actionButton("Approve booking",false,"primary");approve.style.minWidth="0";approve.style.flex="1 1 132px";
        approve.addEventListener("click",async()=>{if(!window.confirm("Approve this reservation and open its guest folio?"))return;approve.disabled=true;try{await runLifecycle("approve");}catch(error){window.alert(error instanceof Error?error.message:"The reservation could not be approved.");}finally{if(approve.isConnected)approve.disabled=false;}});
        actionWrap.append(approve);
        const reject=actionButton("Reject request",false,"secondary");reject.style.minWidth="0";reject.style.flex="1 1 132px";
        reject.addEventListener("click",async()=>{const reason=window.prompt("Reason for rejecting this request:");if(reason===null)return;if(reason.trim().length<3){window.alert("Please enter a reason of at least 3 characters.");return;}reject.disabled=true;try{await runLifecycle("reject",{p_reason:reason});}catch(error){window.alert(error instanceof Error?error.message:"The request could not be rejected.");}finally{if(reject.isConnected)reject.disabled=false;}});
        actionWrap.append(reject);
      }
      if(statusNow==="pending"||statusNow==="confirmed"){
        const roomSelect=el("select") as HTMLSelectElement;roomSelect.className="vellara-workspace-select";roomSelect.style.cssText="flex:1 1 100%;min-width:0";
        const roomPlaceholder=el("option","Assign or change room") as HTMLOptionElement;roomPlaceholder.value="";roomSelect.append(roomPlaceholder);
        allRoomRows.filter(item=>item.property_id===selected.property_id&&String(item.status||"").toLowerCase()==="available").forEach(item=>{const option=el("option",String(item.room_number)+" · "+String(item.room_type||"Room")) as HTMLOptionElement;option.value=String(item.id);roomSelect.append(option);});
        actionWrap.append(roomSelect);
        const assign=actionButton("Save room assignment",false,"secondary");assign.style.minWidth="0";assign.style.flex="1 1 100%";
        assign.addEventListener("click",async()=>{if(!roomSelect.value){window.alert("Choose an available room first.");return;}if(!window.confirm("Assign the selected room? Availability will be checked again before saving."))return;assign.disabled=true;try{await runLifecycle("assign_room",{p_room_id:roomSelect.value});}catch(error){window.alert(error instanceof Error?error.message:"The room could not be assigned.");}finally{if(assign.isConnected)assign.disabled=false;}});
        actionWrap.append(assign);
        const modify=actionButton("Edit stay details",false,"secondary");modify.style.minWidth="0";modify.style.flex="1 1 132px";
        modify.addEventListener("click",async()=>{
          const arrival=window.prompt("Check-in date (YYYY-MM-DD):",String(selected.arrival_date||""));if(arrival===null)return;
          const departure=window.prompt("Check-out date (YYYY-MM-DD):",String(selected.departure_date||""));if(departure===null)return;
          const adults=window.prompt("Number of adults:",String(selected.adults??1));if(adults===null)return;
          const children=window.prompt("Number of children:",String(selected.children??0));if(children===null)return;
          const a=Number(adults),ch=Number(children);
          if(!/^\d{4}-\d{2}-\d{2}$/.test(arrival)||!/^\d{4}-\d{2}-\d{2}$/.test(departure)||!Number.isInteger(a)||!Number.isInteger(ch)){window.alert("Enter valid dates and whole-number guest counts.");return;}
          modify.disabled=true;try{await runLifecycle("modify",{p_arrival_date:arrival,p_departure_date:departure,p_adults:a,p_children:ch});}catch(error){window.alert(error instanceof Error?error.message:"The stay details could not be changed.");}finally{if(modify.isConnected)modify.disabled=false;}
        });
        actionWrap.append(modify);
        const cancel=actionButton("Cancel reservation",false,"secondary");cancel.style.minWidth="0";cancel.style.flex="1 1 132px";
        cancel.addEventListener("click",async()=>{const reason=window.prompt("Reason for cancellation:");if(reason===null)return;if(reason.trim().length<3){window.alert("Please enter a reason of at least 3 characters.");return;}if(!window.confirm("Cancel this reservation? This does not automatically refund any payment."))return;cancel.disabled=true;try{await runLifecycle("cancel",{p_reason:reason});}catch(error){window.alert(error instanceof Error?error.message:"The reservation could not be canceled.");}finally{if(cancel.isConnected)cancel.disabled=false;}});
        actionWrap.append(cancel);
      }
      if(statusNow==="confirmed"&&String(selected.arrival_date||"")<new Date().toISOString().slice(0,10)){
        const noShow=actionButton("Mark no-show",false,"secondary");noShow.style.minWidth="0";noShow.style.flex="1 1 132px";
        noShow.addEventListener("click",async()=>{if(!window.confirm("Mark this reservation as a no-show?"))return;noShow.disabled=true;try{await runLifecycle("no_show");}catch(error){window.alert(error instanceof Error?error.message:"The reservation could not be marked no-show.");}finally{if(noShow.isConnected)noShow.disabled=false;}});
        actionWrap.append(noShow);
      }
      body.append(actionWrap);if(g){const guestLink=actionButton("Open guest profile",false,"secondary");guestLink.style.marginTop="10px";guestLink.addEventListener("click",()=>{closeBookingModal();selectedGuestId=g.id;setActiveTab("inbox");});body.append(guestLink);}if(room){const roomLink=actionButton("View assigned room",false,"secondary");roomLink.style.marginTop="10px";roomLink.addEventListener("click",()=>{closeBookingModal();selectedRoomId=room.id;setActiveTab("properties");});body.append(roomLink);}const request=el("div",selected.special_requests||"No special requests were recorded.","vellara-call-summary");request.prepend(el("label","Special requests"));body.append(request);}else body.append(el("div",undefined,"vellara-data-empty").appendChild(el("span","Select a reservation card on its arrival date to inspect its details.")));
    detail.append(body);
    tabWorkspace.replaceChildren(header,calendar);
    if (bookingModalOverlay) { bookingModalOverlay.remove(); bookingModalOverlay = null; }
    if (bookingDetailOpen && selected) {
      const overlay = el("div", undefined, "vellara-booking-modal-overlay") as HTMLDivElement;
      overlay.style.cssText = "position:fixed;inset:0;z-index:12000;display:flex;align-items:center;justify-content:center;padding:clamp(12px,3vw,32px);background:rgba(8,12,10,.72);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);";
      overlay.setAttribute("role","presentation");
      const dialog = el("section", undefined, "vellara-booking-modal") as HTMLElement;
      dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");dialog.setAttribute("aria-label","Reservation details");
      dialog.style.cssText = "position:relative;width:min(760px,100%);max-height:min(88vh,900px);overflow:auto;overscroll-behavior:contain;border:1px solid rgba(185,154,98,.72);border-radius:20px;background:linear-gradient(180deg,#171A16 0%,#10130F 100%);box-shadow:0 28px 90px rgba(0,0,0,.58);color:#F4F0E7;";
      const modalHead = el("div",undefined,"vellara-booking-modal-head");
      modalHead.style.cssText = "position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 20px;border-bottom:1px solid rgba(185,154,98,.24);background:rgba(23,26,22,.96);backdrop-filter:blur(12px);";
      const modalTitle = el("div","RESERVATION DETAILS","vellara-workspace-kicker");
      const close = el("button","×") as HTMLButtonElement;close.type="button";close.setAttribute("aria-label","Close reservation details");
      close.style.cssText="width:38px;height:38px;flex:none;border:1px solid rgba(185,154,98,.48);border-radius:50%;background:#20251F;color:#F3EBDD;font-size:24px;line-height:1;cursor:pointer;";
      modalHead.append(modalTitle,close);
      detail.style.cssText = "margin:0;border:0;border-radius:0;background:transparent;box-shadow:none;";
      const detailHead = detail.querySelector(".vellara-panel-heading") as HTMLElement|null;
      if(detailHead) detailHead.style.display="none";
      const detailBody = detail.querySelector(".vellara-data-detail") as HTMLElement|null;
      if(detailBody) detailBody.style.cssText="padding:20px;max-height:none;overflow:visible;";
      dialog.append(modalHead,detail);overlay.append(dialog);document.body.append(overlay);
      bookingModalOverlay=overlay;
      if(!bookingScrollLocked){bookingPreviousOverflow=document.documentElement.style.overflow;bookingScrollLocked=true;}
      document.documentElement.style.overflow="hidden";
      const closeBookingModal=()=>{bookingDetailOpen=false;overlay.remove();if(bookingModalOverlay===overlay)bookingModalOverlay=null;document.documentElement.style.overflow=bookingPreviousOverflow;bookingPreviousOverflow="";bookingScrollLocked=false;};
      close.addEventListener("click",closeBookingModal);
      overlay.addEventListener("click",event=>{if(event.target===overlay)closeBookingModal();});
      dialog.addEventListener("keydown",event=>{if((event as KeyboardEvent).key==="Escape"){event.preventDefault();closeBookingModal();}});
      close.focus();
    }
    const si=tabWorkspace.querySelector("[data-booking-search]") as HTMLInputElement|null,fi=tabWorkspace.querySelector("[data-booking-filter]") as HTMLSelectElement|null;
    if(si)si.addEventListener("input",()=>{const pos=si.selectionStart;renderBookingsWorkspace();const next=tabWorkspace.querySelector("[data-booking-search]") as HTMLInputElement|null;if(next){next.focus();if(pos!==null)next.setSelectionRange(pos,pos);}});
    if(fi)fi.addEventListener("change",()=>renderBookingsWorkspace());
  };

const openRoomForm = (preferredPropertyId?:string) => {
    const overlay=el("div",undefined,"vellara-room-form-overlay");
    overlay.setAttribute("role","presentation");
    const dialog=el("section",undefined,"vellara-room-form-dialog");
    dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");dialog.setAttribute("aria-labelledby","vellara-room-form-title");
    const top=el("div",undefined,"vellara-room-form-head");
    const heading=el("div");heading.append(el("div","PROPERTY SETUP · STEP 3 OF 3","vellara-workspace-kicker"));const formTitle=el("h2","Rooms & capacity","vellara-room-form-title");formTitle.id="vellara-room-form-title";heading.append(formTitle,el("p","Add each room or unit with its guest capacity and nightly rate. Total property capacity is calculated from the saved rooms. Fields marked * are required.","vellara-room-form-intro"));
    const close=el("button","×") as HTMLButtonElement;close.type="button";close.className="vellara-room-form-close";close.setAttribute("aria-label","Close form");
    const form=el("form",undefined,"vellara-room-form");
    const field=(label:string,name:string,type="text",placeholder="",required=false)=>{
      const wrap=el("label",undefined,"vellara-room-form-field");const labelNode=el("span",label);if(required){const mark=el("span"," *","vellara-room-form-required");mark.setAttribute("aria-hidden","true");labelNode.append(mark);}wrap.append(labelNode);
      const input=el("input") as HTMLInputElement;input.name=name;input.type=type;input.placeholder=placeholder;input.required=required;
      if(type==="number"){input.min="0";input.step="1";}
      wrap.append(input);return {wrap,input};
    };
    if(!allPropertyRows.length){
      window.alert("Create an active property before adding rooms or units.");
      return;
    }
    const propertyWrap=el("label",undefined,"vellara-room-form-field");
    propertyWrap.append(el("span","Property *"));
    const propertySelect=el("select") as HTMLSelectElement;
    propertySelect.name="property_id";propertySelect.required=true;
    allPropertyRows.filter(property=>property.vertical==="hospitality").forEach(property=>{
      const option=el("option",String(property.name||"Property")) as HTMLOptionElement;
      option.value=property.id;propertySelect.append(option);
    });
    if(preferredPropertyId&&allPropertyRows.some(property=>property.id===preferredPropertyId))propertySelect.value=preferredPropertyId;
    propertyWrap.append(propertySelect);
    const number=field("Room / unit number","room_number","text","e.g. 101",true);
    const kind=field("Room / unit type","room_type","text","e.g. Deluxe suite",true);
    const floor=field("Floor / location","floor_label","text","e.g. First floor");
    const capacity=field("Guest capacity","capacity","number","2",true);capacity.input.value="2";capacity.input.min="1";capacity.input.max="30";
    const rate=field("Nightly rate (GHS)","nightly_rate","number","e.g. 450.00");rate.input.min="0";rate.input.step="0.01";const rateHint=el("small","Optional. Leave blank if pricing is managed elsewhere.","vellara-room-form-hint");rate.wrap.append(rateHint);
    const statusWrap=el("label",undefined,"vellara-room-form-field");statusWrap.append(el("span","Availability status"));
    const status=el("select") as HTMLSelectElement;status.name="status";[["available","Available"],["occupied","Occupied"],["maintenance","Maintenance"],["out_of_service","Out of service"]].forEach(([v,l])=>{const o=el("option",l) as HTMLOptionElement;o.value=v;status.append(o);});statusWrap.append(status);
    const notes=el("label",undefined,"vellara-room-form-field vellara-room-form-notes");notes.append(el("span","Notes"));const note=el("textarea") as HTMLTextAreaElement;note.name="notes";note.rows=3;note.placeholder="Optional details about this room or unit";notes.append(note);
    const message=el("div",undefined,"vellara-room-form-message");message.setAttribute("role","status");
    const actions=el("div",undefined,"vellara-room-form-actions");const cancel=el("button","Cancel") as HTMLButtonElement;cancel.type="button";cancel.className="vellara-room-form-cancel";
    const save=el("button","Save room") as HTMLButtonElement;save.type="submit";save.className="vellara-desk-action";actions.append(cancel,save);
    form.append(propertyWrap,number.wrap,kind.wrap,floor.wrap,capacity.wrap,rate.wrap,statusWrap,notes,message,actions);
    top.append(heading,close);dialog.append(top,form);overlay.append(dialog);document.body.append(overlay);
    const opener=document.activeElement as HTMLElement|null;const dismiss=()=>{overlay.remove();if(opener?.isConnected)opener.focus();};close.addEventListener("click",dismiss);cancel.addEventListener("click",dismiss);
    overlay.addEventListener("click",(event)=>{if(event.target===overlay)dismiss();});
    dialog.addEventListener("keydown",(event)=>{const keyEvent=event as KeyboardEvent;if(keyEvent.key==="Escape"){keyEvent.preventDefault();dismiss();return;}if(keyEvent.key!=="Tab")return;const focusable=Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])'));if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(keyEvent.shiftKey&&document.activeElement===first){keyEvent.preventDefault();last.focus();}else if(!keyEvent.shiftKey&&document.activeElement===last){keyEvent.preventDefault();first.focus();}});
    form.addEventListener("submit",async(event)=>{
      event.preventDefault();if(!activeOrgId){message.textContent="Your business workspace is not connected. Please sign in again.";return;}
      const roomNumber=number.input.value.trim(),roomType=kind.input.value.trim(),capacityValue=Number(capacity.input.value);
      if(!roomNumber||!roomType||!Number.isInteger(capacityValue)||capacityValue<1||capacityValue>30){message.textContent="Enter a room number, type and a capacity between 1 and 30.";return;}
      const rateValue=rate.input.value.trim();
      const propertyId=propertySelect.value;
      if(!allPropertyRows.some(property=>property.id===propertyId)){message.textContent="Choose an active property before saving this room.";return;}
      if(rateValue!==""&&(!Number.isFinite(Number(rateValue))||Number(rateValue)<0)){message.textContent="Enter a valid nightly rate.";return;}
      save.disabled=true;save.textContent="Saving…";message.textContent="";
      const {data:existingTypes,error:typeReadError}=await db.from("room_types").select("id,name").eq("organization_id",activeOrgId).eq("property_id",propertyId);
      if(typeReadError){message.textContent=typeReadError.message||"Room types could not be loaded.";save.disabled=false;save.textContent="Save room";return;}
      let roomTypeRow=(existingTypes||[]).find((item:Row)=>String(item.name||"").trim().toLowerCase()===roomType.toLowerCase());
      if(!roomTypeRow){
        const {data:newType,error:newTypeError}=await db.from("room_types").insert({organization_id:activeOrgId,property_id:propertyId,name:roomType,default_capacity:capacityValue,default_nightly_rate_minor:rateValue===""?null:Math.round(Number(rateValue)*100)}).select("id,name").single();
        if(newTypeError){
          const {data:retryTypes}=await db.from("room_types").select("id,name").eq("organization_id",activeOrgId).eq("property_id",propertyId);
          roomTypeRow=(retryTypes||[]).find((item:Row)=>String(item.name||"").trim().toLowerCase()===roomType.toLowerCase());
          if(!roomTypeRow){message.textContent=newTypeError.message||"The room type could not be created.";save.disabled=false;save.textContent="Save room";return;}
        }else roomTypeRow=newType;
      }
      const payload:Row={organization_id:activeOrgId,property_id:propertyId,room_type_id:roomTypeRow.id,room_number:roomNumber,room_type:roomType,floor_label:floor.input.value.trim()||null,capacity:capacityValue,status:status.value,currency:"GHS",nightly_rate_minor:rateValue===""?null:Math.round(Number(rateValue)*100),notes:note.value.trim()};
      const {data,error}=await db.from("rooms").insert(payload).select("id").single();
      if(error){message.textContent=error.message||"The room could not be saved. Check the property and room type, then try again.";save.disabled=false;save.textContent="Save room";return;}
      if(data?.id)selectedRoomId=data.id;
      await refreshDesk();if(activeTab==="properties")renderPropertiesWorkspace();dismiss();
    });
    number.input.focus();
  };

  const openPropertyMediaUploader = (property: Row, room?: Row) => {
    if (!propertyMediaAvailable || !property?.id || (room && room.property_id !== property.id)) {
      window.alert("Property photo storage is not ready for this workspace. The property-media database migration must be reviewed and applied before uploads can be enabled.");
      return;
    }
    const overlay=el("div",undefined,"vellara-photo-form-overlay");
    const dialog=el("section",undefined,"vellara-photo-form-dialog");
    dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");dialog.setAttribute("aria-labelledby","vellara-photo-form-title");
    const head=el("div",undefined,"vellara-photo-form-head"),headCopy=el("div");
    headCopy.append(el("div","PROPERTY PHOTOGRAPHY","vellara-workspace-kicker"));
    const heading=el("h2",room?"Add room photos":"Property photographs · Step 2 of 3","vellara-photo-form-title");heading.id="vellara-photo-form-title";
    headCopy.append(heading,el("p",room?"Step 2 of 3 · Upload clear photos of the room, bathroom, view or facilities. The receptionist will only use confirmed listing details, not guesses from images.":"Step 2 of 3 · Upload the exterior, reception, facilities and shared spaces. Images provide visual context only; prices, capacity and availability must remain owner-confirmed.","vellara-photo-form-intro"));
    const close=el("button","×") as HTMLButtonElement;close.type="button";close.className="vellara-photo-form-close";close.setAttribute("aria-label","Close photo uploader");
    head.append(headCopy,close);
    const body=el("div",undefined,"vellara-photo-form-body");
    const drop=el("label",undefined,"vellara-photo-drop");
    drop.append(el("strong",room?"Choose room photos":"Choose property photos"),el("span","JPG, PNG, WebP or AVIF · Up to 10 photos · 20 MB maximum per image"));
    const picker=el("input") as HTMLInputElement;picker.type="file";picker.accept="image/jpeg,image/png,image/webp,image/avif";picker.multiple=true;drop.append(picker);
    const previews=el("div",undefined,"vellara-photo-preview-grid");
    const message=el("div",undefined,"vellara-photo-form-message");message.setAttribute("role","status");message.setAttribute("aria-live","polite");
    const actions=el("div",undefined,"vellara-photo-form-actions");
    const cancel=el("button","Cancel") as HTMLButtonElement;cancel.type="button";cancel.className="vellara-photo-form-cancel";
    const next=el("button",property.vertical==="real_estate"?"Finish property setup":"Continue to rooms & capacity") as HTMLButtonElement;next.type="button";next.className="vellara-room-form-cancel";
    next.addEventListener("click",()=>{dismiss();if(property.vertical!=="real_estate")openRoomForm(property.id);else window.alert("Property photos are saved. Real-estate unit setup is not part of this hospitality room workflow yet.");});
    const save=el("button","Upload photos") as HTMLButtonElement;save.type="button";save.className="vellara-desk-action";save.disabled=true;
    actions.append(cancel,next,save);body.append(drop,previews,message,actions);dialog.append(head,body);overlay.append(dialog);document.body.append(overlay);
    const opener=document.activeElement as HTMLElement|null;
    let chosen:File[]=[];
    const revokePreviews=()=>Array.from(previews.querySelectorAll("img")).forEach(img=>{if(img.dataset.previewUrl)URL.revokeObjectURL(img.dataset.previewUrl);});
    const dismiss=()=>{revokePreviews();overlay.remove();if(opener?.isConnected)opener.focus();};
    const renderPreviews=()=>{
      revokePreviews();previews.replaceChildren();
      chosen.forEach((file,index)=>{
        const card=el("div",undefined,"vellara-photo-preview");
        const img=el("img") as HTMLImageElement;const url=URL.createObjectURL(file);img.src=url;img.dataset.previewUrl=url;img.alt=file.name;
        const meta=el("div",undefined,"vellara-photo-preview-meta");const size=(file.size/1024/1024).toFixed(1)+" MB";
        meta.append(el("span",size));
        const remove=el("button","Remove") as HTMLButtonElement;remove.type="button";remove.addEventListener("click",()=>{chosen.splice(index,1);renderPreviews();});
        meta.append(remove);card.append(img,meta);previews.append(card);
      });
      save.disabled=chosen.length===0;
    };
    picker.addEventListener("change",()=>{
      const incoming=Array.from(picker.files||[]);
      if(incoming.length>10){message.textContent="Choose no more than 10 photos at a time.";picker.value="";return;}
      const allowed=["image/jpeg","image/png","image/webp","image/avif"];
      const invalid=incoming.find(file=>!allowed.includes(file.type)||file.size<1||file.size>20*1024*1024);
      if(invalid){message.textContent="One or more files are unsupported or larger than 20 MB. Use JPG, PNG, WebP or AVIF.";picker.value="";return;}
      chosen=incoming;message.textContent="";renderPreviews();
    });
    const focusables=()=>Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)'));
    const keyHandler=(event:Event)=>{const keyEvent=event as KeyboardEvent;if(keyEvent.key==="Escape"){keyEvent.preventDefault();dismiss();}else if(keyEvent.key==="Tab"){const items=focusables();if(!items.length)return;const first=items[0],last=items[items.length-1];if(keyEvent.shiftKey&&document.activeElement===first){keyEvent.preventDefault();last.focus();}else if(!keyEvent.shiftKey&&document.activeElement===last){keyEvent.preventDefault();first.focus();}}};
    dialog.addEventListener("keydown",keyHandler);
    close.addEventListener("click",dismiss);cancel.addEventListener("click",dismiss);
    overlay.addEventListener("click",event=>{if(event.target===overlay)dismiss();});
    save.addEventListener("click",async()=>{
      if(!chosen.length)return;
      const {data:userData,error:userError}=await db.auth.getUser();
      if(userError||!userData?.user?.id){message.textContent="Your sign-in session could not be verified. Sign in again and retry.";return;}
      save.disabled=true;picker.disabled=true;cancel.disabled=true;close.disabled=true;save.textContent="Uploading…";
      const prior=allPropertyMedia.filter(item=>item.property_id===property.id&&(room?item.room_id===room.id:item.room_id==null&&item.real_estate_unit_id==null)).length;
      let uploaded=0,allSaved=true;
      for(let index=0;index<chosen.length;index++){
        const file=chosen[index];
        const ext=({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/avif":"avif"} as Record<string,string>)[file.type];
        const mediaId=crypto.randomUUID();
        const storagePath=activeOrgId+"/"+property.id+"/"+mediaId+"."+ext;
        const {error:storageError}=await db.storage.from("property-assets").upload(storagePath,file,{contentType:file.type,cacheControl:"3600",upsert:false});
        if(storageError){message.textContent="Uploaded "+uploaded+" of "+chosen.length+" photos. "+storageError.message+" Select the remaining photos again to retry.";break;}
        const mediaPayload:Row={id:mediaId,organization_id:activeOrgId,property_id:property.id,room_id:room?.id??null,real_estate_unit_id:null,bucket_id:"property-assets",storage_path:storagePath,mime_type:file.type,file_size_bytes:file.size,alt_text:room?String(room.room_type||"Room")+" · "+String(room.room_number||"") : String(property.name||"Property")+" · Property photo",display_order:prior+uploaded,is_cover:prior===0&&uploaded===0,uploaded_by:userData.user.id};
        const {data:mediaRow,error:mediaError}=await db.from("property_media").insert(mediaPayload).select("id,organization_id,property_id,room_id,storage_path,mime_type,file_size_bytes,alt_text,display_order,is_cover,created_at").single();
        if(mediaError){
          const {data:cleanupData,error:cleanupError}=await db.functions.invoke("cleanup-orphan-property-upload",{
            body:{organizationId:activeOrgId,propertyId:property.id,storagePath}
          });
          allSaved=false;
          if(cleanupError||!cleanupData?.ok){
            const cleanupMessage=cleanupData?.error||cleanupError?.message||"The secure cleanup service is not available yet.";
            message.textContent="The image reached private storage, but its listing record could not be saved. The secure cleanup service could not remove the temporary file ("+cleanupMessage+"). The photo remains selected so you can retry after support resolves the upload.";
          }else{
            message.textContent="The image record could not be saved, so its temporary storage file was safely removed. You can retry this photo. "+mediaError.message;
          }
          break;
        }
        allPropertyMedia.push(mediaRow);uploaded++;
      }
      if(allSaved&&uploaded===chosen.length){
        await refreshDesk();renderPropertiesWorkspace();
        next.className="vellara-desk-action";
        cancel.textContent="Close";
        save.hidden=true;picker.disabled=true;
        message.textContent="Photos saved successfully. Next, add room types and guest capacity.";
        return;
      }else{
        chosen=chosen.slice(uploaded);picker.disabled=false;cancel.disabled=false;close.disabled=false;save.disabled=chosen.length===0;save.textContent="Retry remaining photos";renderPreviews();
      }
    });
    picker.focus();
  };


  const openAddPropertyPanel = async () => {
    if (!activeOrgId) return;
    const response = await fetch("/add-property.html", {credentials:"same-origin"});
    if (!response.ok) { window.alert("The Add Property panel could not be loaded."); return; }
    const parsed = new DOMParser().parseFromString(await response.text(),"text/html");
    const sourcePanel = parsed.querySelector(".ap");
    const sourceStyle = parsed.querySelector("style");
    if (!sourcePanel || !sourceStyle) { window.alert("The Add Property panel source is incomplete."); return; }
    const css = sourceStyle.textContent || "";
    const marker = "/* ===== PANEL CSS ===== */";
    const panelCss = css.slice(css.indexOf(marker)+marker.length);
    const style = document.createElement("style");
    style.textContent = ".vellara-add-property-overlay{position:fixed;inset:0;z-index:10050;display:grid;place-items:center;padding:24px;background:rgba(0,0,0,.68);backdrop-filter:blur(12px)}"+
      ".vellara-add-property-overlay .ap{width:min(1080px,calc(100vw - 64px));max-width:1080px;height:min(940px,calc(100dvh - 32px));max-height:calc(100dvh - 32px);min-height:0;margin:0;grid-template-columns:minmax(0,1.35fr) minmax(300px,1fr);grid-template-rows:minmax(0,1fr);overflow:hidden;background:var(--bg);color:var(--tx);border-color:var(--line)}"+
      ".vellara-add-property-overlay .ap-l,.vellara-add-property-overlay .ap-r{min-width:0;min-height:0;height:100%;max-height:100%;overflow-y:auto;overscroll-behavior:contain}"+
      ".vellara-add-property-overlay .ap-ft{position:sticky;bottom:0;z-index:2}"+
      ".vellara-add-property-overlay .ap-x{color:var(--tx)}"+
      ".vellara-add-property-overlay .ap input,.vellara-add-property-overlay .ap textarea,.vellara-add-property-overlay .ap select{color:var(--tx)}"+
      ".vellara-add-property-overlay .ap select option{background:#111411;color:#F1ECE0}"+
      ".vellara-add-property-overlay .ap .ap-custom-row{display:flex;gap:8px;margin-top:10px;align-items:center}"+
      ".vellara-add-property-overlay .ap .ap-custom-row input{flex:1;min-width:0}"+
      ".vellara-add-property-overlay .ap .ap-custom-row .btn{min-height:42px;white-space:nowrap}"+
      ".vellara-add-property-overlay .ap{--apt:176,126,36}"+
      "@media(max-width:860px){.vellara-add-property-overlay{padding:0;place-items:stretch}.vellara-add-property-overlay .ap{width:100vw;max-width:none;max-height:100dvh;height:100dvh;min-height:100dvh;border-radius:0;grid-template-columns:1fr}.vellara-add-property-overlay .ap-l{max-height:100dvh;padding:24px 22px 0}.vellara-add-property-overlay .ap-r{display:none}.vellara-add-property-overlay .ap-ft{margin:0 -22px;padding:14px 22px}}"+
      "@media(max-width:520px){.vellara-add-property-overlay .ap-g{grid-template-columns:1fr}.vellara-add-property-overlay .ap-g .w{grid-column:1}.vellara-add-property-overlay .ap-hd h1{font-size:28px}}"+panelCss;
    document.head.append(style);
    const overlay=document.createElement("div");overlay.className="vellara-add-property-overlay";
    const panel=sourcePanel.cloneNode(true) as HTMLElement;
    panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","aph");
    overlay.append(panel);document.body.append(overlay);
    const get=(id:string)=>panel.querySelector("#"+id) as HTMLElement;
    const inp=(id:string)=>panel.querySelector("#"+id) as HTMLInputElement;
    const state:Row={name:"",type:"Room",loc:"",desc:"",cap:2,beds:1,baths:1,size:"",price:"",am:[],avail:true,imgs:[]};
    const propertyTypes=["Room","Studio","Suite","Apartment","Villa"];
    const amenityOptions=["Wi-Fi","Air conditioning","Pool","Parking","Kitchen","Breakfast","Airport pickup","Generator","Security","Laundry"];
    const addOption=(list:string[],raw:string)=>{const value=raw.trim().replace(/\s+/g," ");if(!value)return "empty";if(list.some(x=>x.toLocaleLowerCase()===value.toLocaleLowerCase()))return "duplicate";list.push(value);return "added";};
    let closed=false;
    const close=()=>{if(closed)return;closed=true;state.imgs.forEach((x:Row)=>URL.revokeObjectURL(x.url));overlay.remove();style.remove();document.removeEventListener("keydown",keyHandler);};
    const keyHandler=(e:KeyboardEvent)=>{if(e.key==="Escape")close();};
    const status=get("st"),preview=get("cd"),thumbs=get("th2");
    const escape=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));
    const render=()=>{
      const first=state.imgs[0];
      preview.innerHTML='<div class="ap-cv" style="'+(first?'background-image:url(\''+first.url+'\')':'background-image:linear-gradient(135deg,#3A2E1B,#B8872F)')+'">'+(first?'':'<i>'+escape((state.name||"P")[0])+'</i>')+'<span>'+escape(state.type)+'</span></div>'+
        '<div class="ap-cb"><h4 class="serif">'+(escape(state.name)||'Property name')+'</h4><small>'+(escape(state.loc)||'Area, Accra')+'</small><div class="ap-sp"><span>'+state.cap+' guests</span><span>'+state.beds+' beds</span><span>'+state.baths+' baths</span>'+(state.size?'<span>'+escape(state.size)+' m²</span>':'')+'</div><div class="ap-pr"><span><b>'+(state.price?'GHS '+Number(state.price).toLocaleString("en-US"):'GHS 0')+'</b> <small>a night</small></span>'+(state.avail?'':'<span class="ap-na">Booked out</span>')+'</div>'+(state.am.length?'<div class="ap-tags">'+state.am.slice(0,5).map((a:string)=>'<span>'+escape(a)+'</span>').join("")+'</div>':'')+'</div>';
      const typeSelect=get("ty") as HTMLSelectElement;
      typeSelect.innerHTML=propertyTypes.map(t=>'<option value="'+escape(t)+'">'+escape(t)+'</option>').join("");
      typeSelect.value=state.type;
      const amenityBox=get("am");
      amenityBox.innerHTML=amenityOptions.map(a=>'<button type="button" data-a="'+escape(a)+'" aria-pressed="'+String(state.am.includes(a))+'" class="'+(state.am.includes(a)?"a":"")+'">'+escape(a)+'</button>').join("");
      panel.querySelectorAll(".ap-st").forEach((w:any)=>w.children[1].textContent=String(state[w.dataset.k]));
      thumbs.innerHTML=state.imgs.map((x:Row,i:number)=>'<div style="background-image:url(\''+x.url+'\')">'+(i?'':'<em>Cover</em>')+'<button type="button" data-remove-photo="'+i+'">×</button></div>').join("");
    };
    [["nm","name"],["lc","loc"],["sz","size"],["pr","price"]].forEach(([id,key])=>inp(id).addEventListener("input",e=>{state[key]=(e.target as HTMLInputElement).value;inp(id).classList.remove("bad");const err=panel.querySelector("#e-"+id);if(err)err.textContent="";render();}));
    (get("ds") as HTMLTextAreaElement).addEventListener("input",e=>{state.desc=(e.target as HTMLTextAreaElement).value;});
    get("ty").addEventListener("change",e=>{state.type=(e.target as HTMLSelectElement).value;render();});
    get("addTy").addEventListener("click",()=>{const field=inp("newTy"),result=addOption(propertyTypes,field.value);if(result==="added"){state.type=propertyTypes[propertyTypes.length-1];field.value="";field.setCustomValidity("");render();}else{field.setCustomValidity(result==="duplicate"?"That property type already exists.":"Enter a property type first.");field.reportValidity();field.focus();}});
    inp("newTy").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();(get("addTy") as HTMLButtonElement).click();}});
    get("am").addEventListener("click",e=>{const b=(e.target as HTMLElement).closest("button") as HTMLElement|null;const a=b?.dataset.a;if(a){state.am=state.am.includes(a)?state.am.filter((x:string)=>x!==a):[...state.am,a];render();}});
    get("addAm").addEventListener("click",()=>{const field=inp("newAm"),result=addOption(amenityOptions,field.value);if(result==="added"){const value=amenityOptions[amenityOptions.length-1];state.am=[...state.am,value];field.value="";field.setCustomValidity("");render();}else{field.setCustomValidity(result==="duplicate"?"That amenity already exists.":"Enter an amenity first.");field.reportValidity();field.focus();}});
    inp("newAm").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();(get("addAm") as HTMLButtonElement).click();}});
    panel.querySelectorAll(".ap-st").forEach((w:any)=>w.addEventListener("click",(e:Event)=>{const b=(e.target as HTMLElement).closest("button");if(!b)return;const k=w.dataset.k;state[k]=Math.max(k==="cap"?1:0,Math.min(30,state[k]+(b===w.children[0]?-1:1)));render();}));
    get("av").addEventListener("click",()=>{state.avail=!state.avail;get("av").classList.toggle("on",state.avail);get("av").setAttribute("aria-pressed",String(state.avail));render();});
    const picker=inp("fi"),drop=get("dz");
    const addFiles=(files:FileList|File[])=>Array.from(files).filter(f=>f.type.startsWith("image/")).slice(0,10-state.imgs.length).forEach(file=>state.imgs.push({file,url:URL.createObjectURL(file)}));
    drop.addEventListener("click",()=>picker.click());drop.addEventListener("keydown",e=>{if(["Enter"," "].includes((e as KeyboardEvent).key)){e.preventDefault();picker.click();}});
    picker.addEventListener("change",()=>{if(picker.files)addFiles(picker.files);picker.value="";render();});
    drop.addEventListener("dragover",e=>{e.preventDefault();drop.classList.add("o");});drop.addEventListener("dragleave",()=>drop.classList.remove("o"));
    drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("o");const files=(e as DragEvent).dataTransfer?.files;if(files)addFiles(files);render();});
    thumbs.addEventListener("click",e=>{const b=(e.target as HTMLElement).closest("[data-remove-photo]") as HTMLElement|null;if(!b)return;const i=Number(b.dataset.removePhoto);URL.revokeObjectURL(state.imgs[i].url);state.imgs.splice(i,1);render();});
    const save=async(isPublish:boolean)=>{
      if(isPublish){let valid=true;if(!state.name.trim()){inp("nm").classList.add("bad");get("e-nm").textContent="Give the property a name.";valid=false;}if(!(Number(state.price)>0)){inp("pr").classList.add("bad");get("e-pr").textContent="Add a price per night.";valid=false;}if(!valid)return;}
      const buttons=[get("pb"),get("dr"),get("cn"),panel.querySelector(".ap-x") as HTMLElement];buttons.forEach((b:any)=>b.disabled=true);status.textContent="Saving property…";
      try{
        const {data:userData,error:userError}=await db.auth.getUser();if(userError||!userData?.user)throw new Error("Your session has expired. Sign in again.");
        const {data:profile,error:profileError}=await db.from("business_profiles").select("business_type").eq("organization_id",activeOrgId).maybeSingle();if(profileError)throw profileError;
        const vertical=profile?.business_type==="real_estate"?"real_estate":"hospitality";
        const propertyType=vertical==="real_estate"?(state.type==="Villa"?"villa":"apartment"):"hotel";
        const slugBase=state.name.trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,90)||"property";
        const {data:created,error:createError}=await db.rpc("create_property",{p_organization_id:activeOrgId,p_vertical:vertical,p_name:state.name.trim()||"Untitled property",p_slug:slugBase+"-"+crypto.randomUUID().slice(0,8),p_description:state.desc.trim(),p_city:state.loc.trim()||null,p_region:null,p_timezone_override:null,p_currency_override:"GHS",p_property_type:propertyType});if(createError)throw createError;
        const property=Array.isArray(created)?created[0]:created;if(!property?.id)throw new Error("The property record ID was not returned.");
        const {error:updateError}=await db.from("properties").update({listing_type:state.type,nightly_price_minor:Math.round(Number(state.price||0)*100),guest_capacity:state.cap,bedrooms:state.beds,bathrooms:state.baths,size_sqm:state.size?Number(state.size):null,amenities:state.am,is_available:state.avail,status:isPublish?"active":"inactive"}).eq("id",property.id).eq("organization_id",activeOrgId);if(updateError)throw updateError;
        for(let i=0;i<state.imgs.length;i++){const file=state.imgs[i].file as File;if(!["image/jpeg","image/png","image/webp","image/avif"].includes(file.type)||file.size>20*1024*1024)throw new Error("Use JPG, PNG, WebP or AVIF images up to 20 MB each.");const path=activeOrgId+"/"+property.id+"/"+crypto.randomUUID()+"-"+file.name.replace(/[^a-zA-Z0-9._-]/g,"_");const {error:uploadError}=await db.storage.from("property-assets").upload(path,file,{upsert:false,contentType:file.type});if(uploadError)throw uploadError;const {error:mediaError}=await db.from("property_media").insert({organization_id:activeOrgId,property_id:property.id,room_id:null,real_estate_unit_id:null,bucket_id:"property-assets",storage_path:path,mime_type:file.type,file_size_bytes:file.size,alt_text:state.name.trim()+" · Property photo",display_order:i,is_cover:i===0,uploaded_by:userData.user.id});if(mediaError)throw mediaError;}
        status.textContent=isPublish?"Property published successfully.":"Draft saved successfully.";await refreshDesk();renderPropertiesWorkspace();close();
      }catch(error:any){console.error("VELLARA property save failed",error);status.textContent=error?.message||"The property could not be saved.";buttons.forEach((b:any)=>b.disabled=false);}
    };
    get("pb").addEventListener("click",()=>void save(true));get("dr").addEventListener("click",()=>void save(false));
    get("cn").addEventListener("click",close);panel.querySelector(".ap-x")?.addEventListener("click",close);
    overlay.addEventListener("click",e=>{if(e.target===overlay)close();});document.addEventListener("keydown",keyHandler);
    render();inp("nm").focus();
  };

  const renderPropertiesWorkspace = () => {
    const header=el("div",undefined,"vellara-workspace-head"),title=el("div"),tools=el("div",undefined,"vellara-workspace-tools");
    title.append(el("div","ROOM & INVENTORY MANAGEMENT","vellara-workspace-kicker"),el("h1","Properties","vellara-workspace-title"),el("p","Review the rooms currently registered for this business and their availability status.","vellara-workspace-subtitle"));
    const search=el("input") as HTMLInputElement;search.className="vellara-workspace-input";search.placeholder="Search room number or room type";search.value=(tabWorkspace.querySelector("[data-property-search]") as HTMLInputElement|null)?.value||"";search.setAttribute("data-property-search","1");
    const filter=el("select") as HTMLSelectElement;filter.className="vellara-workspace-select";filter.setAttribute("data-property-filter","1");filter.setAttribute("aria-label","Filter room status");
    const oldFilter=(tabWorkspace.querySelector("[data-property-filter]") as HTMLSelectElement|null)?.value||"all";
    [["all","All rooms"],["available","Available"],["occupied","Occupied"],["maintenance","Maintenance"],["out_of_service","Out of service"]].forEach(([v,l])=>{const o=el("option",l) as HTMLOptionElement;o.value=v;filter.append(o);});filter.value=oldFilter;
    const addProperty=el("button","+ Add property") as HTMLButtonElement;
    addProperty.type="button";addProperty.className="vellara-desk-action vellara-add-room-button";
    addProperty.setAttribute("aria-label","Create a property");
    addProperty.disabled=!activeOrgId;
    addProperty.title=addProperty.disabled?"Sign in to your workspace to create a property.":"Create a property record";
    addProperty.addEventListener("click",()=>{void openAddPropertyPanel();});
    const addRoom=el("button","+ Add room") as HTMLButtonElement;
    addRoom.type="button";addRoom.className="vellara-desk-action vellara-add-room-button";
    addRoom.setAttribute("aria-label","Add room to property inventory");
    addRoom.disabled=!allPropertyRows.some(property=>property.vertical==="hospitality");
    addRoom.title=addRoom.disabled?"Create a hospitality property before adding rooms.":"Add a room to an active hospitality property";
    addRoom.addEventListener("click",()=>openRoomForm());
    const miniSite=el("button","View mini website") as HTMLButtonElement;miniSite.type="button";miniSite.className="vellara-desk-action secondary";miniSite.disabled=!activeOrgId;miniSite.title=miniSite.disabled?"Your workspace is still loading.":"Open the public property website";miniSite.addEventListener("click",()=>{if(activeOrgId)window.open("/stays.html?workspace="+encodeURIComponent(activeOrgId),"_blank","noopener");});tools.append(search,filter,miniSite,addProperty,addRoom);header.append(title,tools);
    const rooms=allRoomRows;
    const priorPropertyChoice=(tabWorkspace.querySelector("[data-property-photo-target]") as HTMLSelectElement|null)?.value||"";
    const selectedProperty=allPropertyRows.find(property=>property.id===priorPropertyChoice)||allPropertyRows[0]||null;
    const propertyLinks=el("section",undefined,"vellara-data-panel");
    const propertyLinksHead=el("div",undefined,"vellara-panel-heading");
    propertyLinksHead.append(el("strong","Property mini websites"),el("span",allPropertyRows.length+" properties"));
    propertyLinks.append(propertyLinksHead);
    const propertyLinksGrid=el("div",undefined,"vellara-property-grid");
    propertyLinksGrid.style.padding="14px 16px";
    allPropertyRows.forEach(property=>{
      const tile=el("div",undefined,"vellara-property-card");
      const copy=el("div",undefined,"vellara-property-card-copy");
      copy.append(el("strong",String(property.name||"Property")),el("span",String(property.city||property.address_line_1||"Location not set")+" · "+String(property.property_type||"Property").replaceAll("_"," ")));
      const openListing=el("button","Open mini website") as HTMLButtonElement;
      openListing.type="button";openListing.className="vellara-desk-action secondary";
      openListing.style.width="auto";openListing.style.minWidth="148px";openListing.style.maxWidth="none";openListing.style.flex="0 0 auto";
      openListing.addEventListener("click",()=>{
        const url="/stays.html?workspace="+encodeURIComponent(activeOrgId)+"&property="+encodeURIComponent(property.id);
        window.open(url,"_blank","noopener");
      });
      tile.append(copy,openListing);propertyLinksGrid.append(tile);
    });
    if(!allPropertyRows.length){
      const empty=el("div",undefined,"vellara-data-empty");
      empty.append(el("strong","No property websites yet"),el("span","Create a property to generate its individual mini-website link."));
      propertyLinksGrid.append(empty);
    }
    propertyLinks.append(propertyLinksGrid);
    const propertyRooms=selectedProperty?rooms.filter(r=>r.property_id===selectedProperty.id):rooms;
    const totalCapacity=propertyRooms.reduce((sum,r)=>sum+Math.max(0,Number(r.capacity)||0),0),available=propertyRooms.filter(r=>r.status==="available").length,occupied=propertyRooms.filter(r=>r.status==="occupied").length;
    const propertyGallery=el("section",undefined,"vellara-data-panel");
    const propertyGalleryHead=el("div",undefined,"vellara-panel-heading");
    propertyGalleryHead.append(el("strong",selectedProperty?String(selectedProperty.name||"Property")+" · "+String(selectedProperty.property_type||"Property").replaceAll("_"," "):"Property photos"));
    const propertyGalleryTools=el("div",undefined,"vellara-workspace-tools");
    let propertyPicker:HTMLSelectElement|null=null;
    if(allPropertyRows.length>1){propertyPicker=el("select") as HTMLSelectElement;propertyPicker.className="vellara-workspace-select";propertyPicker.setAttribute("data-property-photo-target","1");allPropertyRows.forEach(property=>{const option=el("option",String(property.name||"Property")) as HTMLOptionElement;option.value=property.id;propertyPicker!.append(option);});propertyPicker.value=selectedProperty?.id||"";propertyGalleryTools.append(propertyPicker);}
    const addPropertyPhotos=el("button",selectedProperty&&allPropertyMedia.some(item=>item.property_id===selectedProperty.id&&item.room_id==null&&item.real_estate_unit_id==null)?"+ Add photos":"Add property photos") as HTMLButtonElement;
    addPropertyPhotos.type="button";addPropertyPhotos.className="vellara-desk-action";addPropertyPhotos.style.width="auto";addPropertyPhotos.style.minWidth="142px";addPropertyPhotos.style.height="36px";addPropertyPhotos.style.minHeight="36px";addPropertyPhotos.style.fontSize="11px";addPropertyPhotos.disabled=!propertyMediaAvailable||!selectedProperty;addPropertyPhotos.title=addPropertyPhotos.disabled?"Property media storage is not available for this workspace yet.":"Upload exterior, lobby and facility photos";
    if(selectedProperty)addPropertyPhotos.addEventListener("click",()=>openPropertyMediaUploader(selectedProperty));
    const viewListing=el("button","View property listing") as HTMLButtonElement;viewListing.type="button";viewListing.className="vellara-desk-action secondary";viewListing.style.width="auto";viewListing.style.minWidth="142px";viewListing.style.height="36px";viewListing.style.minHeight="36px";viewListing.style.fontSize="11px";viewListing.disabled=!activeOrgId||!selectedProperty;viewListing.title=viewListing.disabled?"Create a property and connect your workspace first.":"Open this exact property on the public mini website";if(selectedProperty)viewListing.addEventListener("click",()=>{const url="/stays.html?workspace="+encodeURIComponent(activeOrgId)+"&property="+encodeURIComponent(selectedProperty.id);window.open(url,"_blank","noopener");});propertyGalleryTools.append(viewListing,addPropertyPhotos);propertyGalleryHead.append(propertyGalleryTools);propertyGallery.append(propertyGalleryHead);
    const propertyPhotos=selectedProperty?allPropertyMedia.filter(item=>item.property_id===selectedProperty.id&&item.room_id==null&&item.real_estate_unit_id==null).sort((a,b)=>Number(a.display_order||0)-Number(b.display_order||0)):[];
    if(propertyPhotos.length){const propertyGrid=el("div",undefined,"vellara-room-gallery-grid");propertyGrid.style.padding="0 16px 16px";propertyPhotos.forEach(item=>{const tile=el("div",undefined,"vellara-room-gallery-item");const img=el("img") as HTMLImageElement;img.alt=item.alt_text||"Property photo";img.loading="lazy";tile.append(img);if(item.is_cover)tile.append(el("span","Cover","vellara-room-gallery-cover"));propertyGrid.append(tile);void db.storage.from("property-assets").createSignedUrl(item.storage_path,3600).then((result:Row)=>{if(result.data?.signedUrl&&img.isConnected)img.src=result.data.signedUrl;}).catch(()=>{});});propertyGallery.append(propertyGrid);}else{const empty=el("div",undefined,"vellara-room-gallery-empty");empty.style.margin="0 16px 16px";empty.textContent=selectedProperty?"No property photos have been added yet. Add exterior, reception and facility images.":"No active property is available for photo uploads.";propertyGallery.append(empty);}
    
    const metrics=el("div",undefined,"vellara-call-metrics");
    [["Registered rooms",propertyRooms.length,"Rooms in selected property"],["Guest capacity",totalCapacity,"Total guests across saved rooms"],["Available",available,"Marked available"],["Occupied",occupied,"Marked occupied"]].forEach(([a,b,d])=>{const m=el("div",undefined,"vellara-call-metric");m.append(el("div",String(a),"vellara-call-metric-label"),el("div",String(b),"vellara-call-metric-value"),el("div",String(d),"vellara-call-metric-note"));metrics.append(m);});
    const panel=el("section",undefined,"vellara-data-panel"),panelHead=el("div",undefined,"vellara-panel-heading");panelHead.append(el("strong","Room inventory"),el("span",rooms.length+" rooms"));panel.append(panelHead);
    const grid=el("div",undefined,"vellara-property-grid");grid.style.padding="16px";const q=search.value.trim().toLowerCase(),status=filter.value;
    const filtered=rooms.filter(r=>[r.room_number,r.room_type,r.floor_label,r.status].join(" ").toLowerCase().includes(q)&&(status==="all"||r.status===status)).sort((a,b)=>String(a.room_number||"").localeCompare(String(b.room_number||""),undefined,{numeric:true}));
    const selected=filtered.find(r=>r.id===selectedRoomId)||filtered[0]||null;if(selected&&!selectedRoomId)selectedRoomId=selected.id;
    filtered.forEach(r=>{const card=el("button",undefined,"vellara-property-card"+(r.id===selected?.id?" is-selected":"")) as HTMLButtonElement;card.type="button";card.append(el("span",String(r.status||"status not set").replaceAll("_"," ").toUpperCase(),"vellara-call-status"),el("strong","Room "+String(r.room_number||"Unnumbered")),el("span",String(r.room_type||"Room type not set")+" · "+String(r.floor_label||"Floor not set")),el("span","Capacity: "+String(r.capacity??"Not set")));card.addEventListener("click",()=>{selectedRoomId=r.id;renderPropertiesWorkspace();});grid.append(card);});
    if(!filtered.length){const empty=el("div",undefined,"vellara-data-empty");empty.style.gridColumn="1/-1";empty.append(el("strong",rooms.length?"No matching rooms":allPropertyRows.length?"No rooms registered yet":"Create your first property"),el("span",rooms.length?"Try a different search or status filter.":allPropertyRows.length?"Add rooms to this property to begin tracking capacity and availability.":"Create a property first. Once it is saved, you can add property photographs and register its rooms."));grid.append(empty);}panel.append(grid);
    const detail=el("aside",undefined,"vellara-data-panel"),dh=el("div",undefined,"vellara-panel-heading");dh.append(el("strong","Room details"),el("span",selected?"Selected room":"No selection"));detail.append(dh);
    const body=el("div",undefined,"vellara-data-detail");if(selected){body.append(el("div","Room "+String(selected.room_number||"Unnumbered"),"vellara-data-detail-title"),el("div",String(selected.room_type||"Room type not set")+" · "+String(selected.floor_label||"Floor not set"),"vellara-data-detail-meta"),pill(String(selected.status||"unknown").replaceAll("_"," "),"green"));const fields=el("div",undefined,"vellara-data-fields");const field=(a:string,b:string)=>{const x=el("div",undefined,"vellara-data-field");x.append(el("label",a),el("span",b));fields.append(x);};field("Capacity",String(selected.capacity??"Not set"));field("Nightly rate",selected.nightly_rate_minor==null?"Not set":String(selected.currency||"")+" "+(Number(selected.nightly_rate_minor)/100).toFixed(2));field("Room number",String(selected.room_number||"Not set"));field("Floor",String(selected.floor_label||"Not set"));field("Created",formatDate(selected.created_at));field("Updated",formatDate(selected.updated_at));body.append(fields);body.append(el("div",selected.notes||"No room notes recorded.","vellara-call-detail-note"));const gallery=el("section",undefined,"vellara-room-gallery"),galleryHead=el("div",undefined,"vellara-room-gallery-head");const roomPhotos=allPropertyMedia.filter(item=>item.room_id===selected.id).sort((a,b)=>Number(a.display_order||0)-Number(b.display_order||0));galleryHead.append(el("strong","Room photos"));const addPhotos=el("button",roomPhotos.length?"+ Add photos":"Add photos") as HTMLButtonElement;addPhotos.type="button";addPhotos.className="vellara-desk-action";addPhotos.style.width="auto";addPhotos.style.minWidth="112px";addPhotos.style.maxWidth="none";addPhotos.style.height="36px";addPhotos.style.minHeight="36px";addPhotos.style.maxHeight="36px";addPhotos.style.flex="0 0 auto";addPhotos.style.fontSize="11px";addPhotos.disabled=!propertyMediaAvailable||!selected.property_id;addPhotos.title=addPhotos.disabled?"Property media storage is not available for this workspace yet.":"Upload photos for this room";const selectedPropertyForRoom=allPropertyRows.find(property=>property.id===selected.property_id);if(selectedPropertyForRoom)addPhotos.addEventListener("click",()=>openPropertyMediaUploader(selectedPropertyForRoom,selected));galleryHead.append(addPhotos);gallery.append(galleryHead);if(roomPhotos.length){const galleryGrid=el("div",undefined,"vellara-room-gallery-grid");roomPhotos.forEach(item=>{const tile=el("div",undefined,"vellara-room-gallery-item");const img=el("img") as HTMLImageElement;img.alt=item.alt_text||"Room photo";img.loading="lazy";tile.append(img);if(item.is_cover)tile.append(el("span","Cover","vellara-room-gallery-cover"));galleryGrid.append(tile);void db.storage.from("property-assets").createSignedUrl(item.storage_path,3600).then((result:Row)=>{if(result.data?.signedUrl&&img.isConnected)img.src=result.data.signedUrl;}).catch(()=>{});});gallery.append(galleryGrid);}else{gallery.append(el("div",undefined,"vellara-room-gallery-empty",));const empty=gallery.lastElementChild as HTMLElement;empty.textContent=propertyMediaAvailable?"No room photos have been added yet. Add a few clear images so the listing has a visual reference.":"Photo uploads will appear here when the property-media storage migration is enabled."; }body.append(gallery);}else{const empty=el("div",undefined,"vellara-data-empty");empty.append(el("strong","No room selected"),el("span","Select a room to inspect its inventory details."));body.append(empty);}detail.append(body);
    const layout=el("div",undefined,"vellara-data-layout");layout.append(panel,detail);tabWorkspace.replaceChildren(header,propertyLinks,propertyGallery,metrics,layout);
    const propertyPhotoTarget=tabWorkspace.querySelector("[data-property-photo-target]") as HTMLSelectElement|null;if(propertyPhotoTarget)propertyPhotoTarget.addEventListener("change",()=>renderPropertiesWorkspace());
    const si=tabWorkspace.querySelector("[data-property-search]") as HTMLInputElement|null,fi=tabWorkspace.querySelector("[data-property-filter]") as HTMLSelectElement|null;
    if(si)si.addEventListener("input",()=>{const pos=si.selectionStart;renderPropertiesWorkspace();const next=tabWorkspace.querySelector("[data-property-search]") as HTMLInputElement|null;if(next){next.focus();if(pos!==null)next.setSelectionRange(pos,pos);}});
    if(fi)fi.addEventListener("change",()=>renderPropertiesWorkspace());
  };

  const renderKnowledgeWorkspace = async (target: HTMLElement = tabWorkspace) => {
    const header=el("div",undefined,"vellara-workspace-head"),heading=el("div"),tools=el("div",undefined,"vellara-workspace-tools");
    heading.append(el("div","AI RECEPTIONIST · BUSINESS KNOWLEDGE","vellara-workspace-kicker"),el("h1","Knowledge base","vellara-workspace-title"),el("p","Give the receptionist verified details about your business. Only saved, active entries are eligible for retrieval.","vellara-workspace-subtitle"));
    const reload=el("button","Refresh","vellara-desk-action secondary") as HTMLButtonElement;reload.type="button";tools.append(reload);header.append(heading,tools);
    const grid=el("div",undefined,"vellara-knowledge-grid");
    const editor=el("section",undefined,"vellara-knowledge-panel"),listPanel=el("section",undefined,"vellara-knowledge-panel");
    const panelHead=el("div",undefined,"vellara-knowledge-panel-head");panelHead.append(el("strong","Add business knowledge"),el("span","Workspace-scoped"));
    const form=el("form",undefined,"vellara-knowledge-form") as HTMLFormElement;
    const titleLabel=el("label","Title","vellara-knowledge-label"),title=el("input") as HTMLInputElement;title.className="vellara-workspace-input";title.style.width="100%";title.required=true;title.maxLength=160;title.placeholder="e.g. Check-in and opening hours";titleLabel.append(title);
    const categoryLabel=el("label","Category","vellara-knowledge-label"),category=el("select") as HTMLSelectElement;category.className="vellara-workspace-select";category.style.width="100%";
    [["business_profile","Business profile"],["services_products","Services and products"],["pricing","Pricing"],["policies","Policies"],["hours","Opening hours"],["faq","Frequently asked questions"],["location","Location"],["other","Other"]].forEach(([value,label])=>{const option=el("option",label) as HTMLOptionElement;option.value=value;category.append(option);});categoryLabel.append(category);
    const propertyLabel=el("label","Applies to","vellara-knowledge-label"),property=el("select") as HTMLSelectElement;property.className="vellara-workspace-select";property.style.width="100%";const general=el("option","Entire business") as HTMLOptionElement;general.value="";property.append(general);
    allPropertyRows.forEach((row:Row)=>{const option=el("option",String(row.name||"Property")) as HTMLOptionElement;option.value=String(row.id);property.append(option);});propertyLabel.append(property);
    const bodyLabel=el("label","Verified details","vellara-knowledge-label"),body=el("textarea") as HTMLTextAreaElement;body.className="vellara-knowledge-textarea";body.required=true;body.maxLength=20000;body.rows=7;body.placeholder="Write the exact facts the receptionist is allowed to share. Include confirmed prices, rules, timings and exceptions.";bodyLabel.append(body);
    const note=el("div","Do not add guesses or temporary details. Keep prices, availability and policies accurate.","vellara-knowledge-note");
    const status=el("div","","vellara-knowledge-status");status.setAttribute("role","status");
    const actions=el("div",undefined,"vellara-knowledge-actions"),save=el("button","Save knowledge","vellara-desk-action") as HTMLButtonElement,clear=el("button","Clear","vellara-desk-action secondary") as HTMLButtonElement;save.type="submit";clear.type="button";actions.append(save,clear);
    form.append(titleLabel,categoryLabel,propertyLabel,bodyLabel,note,status,actions);editor.append(panelHead,form);
    const listHead=el("div",undefined,"vellara-knowledge-panel-head");listHead.append(el("strong","Saved knowledge"),el("span","Active entries"));
    const list=el("div",undefined,"vellara-knowledge-list");listPanel.append(listHead,list);
    const testPanel=el("section",undefined,"vellara-knowledge-test"),testHead=el("div",undefined,"vellara-knowledge-panel-head");testHead.append(el("strong","Test AI receptionist"),el("span","Groq · verified knowledge"));
    const testForm=el("form",undefined,"vellara-knowledge-test-form") as HTMLFormElement,q=el("input") as HTMLInputElement;q.className="vellara-workspace-input";q.style.width="100%";q.placeholder="Ask a business question, e.g. What time do you close?";q.minLength=2;q.maxLength=500;q.required=true;
    const testButton=el("button","Generate AI answer","vellara-desk-action") as HTMLButtonElement;testButton.type="submit";const testResult=el("div","Ask a business question to see how the Groq-powered receptionist answers using saved, verified facts.","vellara-knowledge-test-result");testResult.setAttribute("aria-live","polite");testForm.append(q,testButton);testPanel.append(testHead,testForm,testResult);
    grid.append(editor,listPanel);target.replaceChildren(header,grid,testPanel);
    let api=(window as any).VellaraAdapter;
    try { if(!api?.kb) { await (window as any).__vellaraAdapterReady; api=(window as any).VellaraAdapter; } } catch {}
    if(!api?.kb){status.textContent="The live knowledge service is not connected. Refresh the desk and try again.";save.disabled=true;return;}
    const reset=()=>{form.reset();delete form.dataset.editId;save.textContent="Save knowledge";};
    const load=async()=>{reload.disabled=true;list.replaceChildren(el("div","Loading saved knowledge…","vellara-knowledge-empty"));const result=await api.kb.load();reload.disabled=false;if(!result?.ok){list.replaceChildren(el("div",result?.why||"Knowledge could not be loaded.","vellara-knowledge-empty"));return;}const entries:Row[]=Array.isArray(result.entries)?result.entries:[];list.replaceChildren();if(!entries.length){list.append(el("div","No business knowledge has been added yet. Add your first verified fact using the form.","vellara-knowledge-empty"));return;}
      entries.forEach((entry:Row)=>{const card=el("article",undefined,"vellara-knowledge-entry"),meta=el("div",undefined,"vellara-knowledge-entry-meta"),label=String(entry.category||"other").replaceAll("_"," "),scope=entry.property_id?(allPropertyRows.find((p:Row)=>p.id===entry.property_id)?.name||"Property-specific"):"Entire business";meta.append(el("span",label,"vellara-knowledge-category"),el("span",scope,"vellara-knowledge-scope"));const h=el("strong",String(entry.title||""));const p=el("p",String(entry.body||""));const row=el("div",undefined,"vellara-knowledge-entry-actions"),edit=el("button","Edit","vellara-knowledge-action") as HTMLButtonElement,archive=el("button","Archive","vellara-knowledge-action danger") as HTMLButtonElement;edit.type=archive.type="button";edit.addEventListener("click",()=>{title.value=String(entry.title||"");category.value=String(entry.category||"other");property.value=String(entry.property_id||"");body.value=String(entry.body||"");form.dataset.editId=String(entry.id);save.textContent="Update knowledge";title.focus();});archive.addEventListener("click",async()=>{if(!confirm("Archive this knowledge entry? The receptionist will no longer retrieve it."))return;archive.disabled=true;const result=await api.kb.remove(String(entry.id));if(!result?.ok){status.textContent=result?.why||"Could not archive this entry.";archive.disabled=false;return;}status.textContent="Knowledge entry archived.";await load();});row.append(edit,archive);card.append(meta,h,p,row);list.append(card);});
    };
    reload.addEventListener("click",()=>void load());clear.addEventListener("click",()=>{reset();status.textContent="";});
    form.addEventListener("submit",async(event)=>{event.preventDefault();save.disabled=true;status.textContent="Saving…";const payload={id:form.dataset.editId||undefined,title:title.value,category:category.value,property_id:property.value||null,body:body.value,source_type:"manual"};const result=await api.kb.save(payload);save.disabled=false;if(!result?.ok){status.textContent=result?.why||"Knowledge could not be saved.";return;}status.textContent="Knowledge saved. It is now available to the retrieval service.";reset();await load();});
    testForm.addEventListener("submit",async(event)=>{event.preventDefault();testButton.disabled=true;testResult.textContent="The AI receptionist is checking verified business knowledge…";const result=await api.kb.ask(q.value,{property_id:property.value||null});testButton.disabled=false;testResult.replaceChildren();if(!result?.ok){testResult.textContent=result?.why||"The AI receptionist could not answer.";return;}const answer=el("p",String(result.answer||"No answer was returned."),"vellara-knowledge-answer");answer.style.whiteSpace="pre-wrap";testResult.append(el("strong",result.needs_human?"Human follow-up recommended":"AI receptionist response"),answer);if(result.matched_count){testResult.append(el("div",String(result.matched_count)+" verified knowledge entries used","vellara-knowledge-note"));(result.sources||[]).forEach((source:Row)=>{testResult.append(el("div",String(source.title||"Verified business fact"),"vellara-knowledge-category"));});}else{testResult.append(el("p","No matching verified facts were found. The receptionist correctly avoided guessing.","vellara-knowledge-note"));}if(result.model)testResult.append(el("small","Model: "+result.model,"vellara-knowledge-note"));});
    await load();
  };

  const renderWhatsAppWorkspace = async () => {
    tabWorkspace.replaceChildren();
    const header = el("div", undefined, "vellara-workspace-head");
    const heading = el("div");
    heading.append(
      el("div", "CHANNEL CONNECTIONS · CUSTOMER MESSAGING", "vellara-workspace-kicker"),
      el("h1", "WhatsApp Cloud API", "vellara-workspace-title"),
      el("p", "Connect this business's own WhatsApp Business number. Credentials are encrypted before they are stored and are never shared with another workspace.", "vellara-workspace-subtitle"),
    );
    header.append(heading);
    const layout = el("div", undefined, "vellara-settings-grid");
    layout.className = "vellara-whatsapp-layout";
    layout.style.cssText = "display:grid;grid-template-columns:minmax(0,1.2fr) minmax(280px,.8fr);gap:16px;align-items:start";
    const formPanel = el("section", undefined, "vellara-knowledge-panel");
    formPanel.style.cssText = "padding:22px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    const formTitle = el("h2", "Connect a WhatsApp Business number", "vellara-workspace-title");
    formTitle.style.fontSize = "21px";
    const intro = el("p", "Use a Meta access token with permission to manage this WhatsApp Business Account and subscribe the VELLARA app to its webhooks.", "vellara-workspace-subtitle");
    const form = el("form") as HTMLFormElement;
    form.style.cssText = "display:grid;gap:13px;margin-top:18px";
    const field = (labelText: string, name: string, type = "text", placeholder = "") => {
      const wrap = el("label");
      wrap.style.cssText = "display:grid;gap:6px;color:var(--mut);font-size:11px;font-weight:700;letter-spacing:.04em";
      const label = el("span", labelText);
      const input = el("input") as HTMLInputElement;
      input.name = name; input.type = type; input.placeholder = placeholder;
      input.autocomplete = type === "password" ? "new-password" : "off";
      input.required = true;
      input.style.cssText = "width:100%;min-height:43px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--s1);color:var(--tx);font:500 13px Manrope, sans-serif";
      wrap.append(label,input);
      return {wrap,input};
    };
    const selectField = (labelText: string, name: string) => {
      const wrap = el("label");
      wrap.style.cssText = "display:grid;gap:6px;color:var(--mut);font-size:11px;font-weight:700;letter-spacing:.04em";
      const select = el("select") as HTMLSelectElement;
      select.name = name; select.required = true;
      select.style.cssText = "width:100%;min-height:43px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--s1);color:var(--tx);font:500 13px Manrope, sans-serif";
      wrap.append(el("span",labelText),select);
      return {wrap,select};
    };
    const phoneField = selectField("VERIFIED VELLARA BUSINESS NUMBER","phone_number_id");
    const receptionistField = selectField("RECEPTIONIST","receptionist_instance_id");
    const phoneIdField = field("META PHONE NUMBER ID","provider_phone_number_ref","text","e.g. 123456789012345");
    const wabaField = field("WHATSAPP BUSINESS ACCOUNT ID","provider_business_account_ref","text","e.g. 123456789012345");
    const tokenField = field("META ACCESS TOKEN","access_token","password","Paste the business's Meta access token");
    const feedback = el("div");
    feedback.setAttribute("role","status");
    feedback.setAttribute("aria-live","polite");
    feedback.style.cssText = "min-height:20px;color:var(--gold);font-size:12px;line-height:1.5";
    const submit = el("button","Verify and connect WhatsApp","vellara-desk-action") as HTMLButtonElement;
    submit.type = "submit";
    submit.style.cssText = "min-height:44px;padding:0 17px;border:1px solid var(--gold);border-radius:10px;background:linear-gradient(135deg,#315C48,#244737);color:#fff;font-weight:750";
    form.append(phoneField.wrap,receptionistField.wrap,phoneIdField.wrap,wabaField.wrap,tokenField.wrap,feedback,submit);
    formPanel.append(formTitle,intro,form);
    const infoPanel = el("section", undefined, "vellara-knowledge-panel");
    infoPanel.style.cssText = "padding:22px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    infoPanel.append(el("h2","Before you connect","vellara-workspace-title"));
    const notes = [
      "The VELLARA business number must already be active and verified in this workspace.",
      "The Meta phone number ID must belong to the WhatsApp Business Account ID you provide.",
      "Use a token with the required WhatsApp Business Management and messaging permissions.",
      "The Meta app webhook callback must be configured separately and subscribed to the messages field.",
      "Never share the access token in chat or save it in browser storage. It is sent once over HTTPS and encrypted server-side.",
    ];
    const list = el("ul");
    list.style.cssText = "padding-left:18px;margin:14px 0 0;display:grid;gap:12px;color:var(--mut);font-size:12px;line-height:1.65";
    notes.forEach(note=>list.append(el("li",note)));
    infoPanel.append(list);
    layout.append(formPanel,infoPanel);
    const statusPanel = el("section");
    statusPanel.style.cssText = "margin-top:16px;padding:20px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    statusPanel.append(el("h2","Connected messaging channels","vellara-workspace-title"));
    const statusList = el("div");
    statusList.style.cssText = "display:grid;gap:9px;margin-top:12px";
    statusPanel.append(statusList);
    tabWorkspace.append(header,layout,statusPanel);

    try {
      if (!activeOrgId) throw new Error("Select a business workspace before connecting WhatsApp.");
      const [numbers, receptionists, channels] = await Promise.all([
        db.from("organization_phone_numbers").select("id,phone_e164,label,status,verification_status").eq("organization_id",activeOrgId).eq("status","active").eq("verification_status","verified").order("created_at",{ascending:true}),
        db.from("receptionist_instances").select("id,display_name,status").eq("organization_id",activeOrgId).eq("status","active").order("created_at",{ascending:true}),
        db.from("phone_number_channels").select("phone_number_id,channel,status,connected_at").eq("organization_id",activeOrgId).eq("channel","whatsapp"),
      ]);
      if (numbers.error) throw numbers.error;
      if (receptionists.error) throw receptionists.error;
      if (channels.error) throw channels.error;
      const numberRows:Row[] = numbers.data || [];
      const receptionistRows:Row[] = receptionists.data || [];
      const channelRows:Row[] = channels.data || [];
      const addOption = (select:HTMLSelectElement,value:string,label:string) => {const option=el("option",label) as HTMLOptionElement;option.value=value;select.append(option);};
      addOption(phoneField.select,"","Choose a verified business number");
      numberRows.forEach(row=>addOption(phoneField.select,String(row.id),String(row.label||row.phone_e164)));
      addOption(receptionistField.select,"","Choose a receptionist");
      receptionistRows.forEach(row=>addOption(receptionistField.select,String(row.id),String(row.display_name||"VELLARA receptionist")));
      if (!numberRows.length) {
        phoneField.select.disabled=true;
        feedback.textContent="No active, verified VELLARA business number is available. Verify a number in the desk before connecting Meta.";
      }
      if (!receptionistRows.length) {
        receptionistField.select.disabled=true;
        feedback.textContent="No active receptionist is configured for this workspace yet.";
      }
      const connectedRows = channelRows.filter(row=>row.status==="active");
      if (!connectedRows.length) statusList.append(el("p","No WhatsApp channel is connected to this workspace yet.","vellara-workspace-subtitle"));
      connectedRows.forEach(row=>{
        const number=numberRows.find(item=>item.id===row.phone_number_id);
        const card=el("div");
        card.style.cssText="display:flex;justify-content:space-between;gap:12px;align-items:center;padding:13px;border:1px solid var(--line);border-radius:11px;background:var(--s1)";
        const detail=el("div");detail.append(el("strong",String(number?.phone_e164||"Business number"),"vellara-data-detail-title"),el("p","WhatsApp Cloud API · Connected","vellara-data-detail-meta"));
        const state=el("span","Active");state.style.cssText="font-size:11px;font-weight:750;color:#2F8A62";
        card.append(detail,state);statusList.append(card);
      });
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : "Workspace channel details could not be loaded.";
      statusList.append(el("p","Channel status is temporarily unavailable.","vellara-workspace-subtitle"));
    }

    form.addEventListener("submit",async event=>{
      event.preventDefault();
      feedback.textContent="";
      if (!activeOrgId) {feedback.textContent="Select a business workspace first.";return;}
      const token=tokenField.input.value.trim();
      if (!token) {feedback.textContent="Enter the Meta access token.";return;}
      submit.disabled=true;submit.textContent="Verifying with Meta…";
      try {
        if (!db?.functions?.invoke) throw new Error("The secure connection service is unavailable.");
        const {data,error}=await db.functions.invoke("engine-whatsapp-connect",{
          body:{
            organization_id:activeOrgId,
            phone_number_id:phoneField.select.value,
            receptionist_instance_id:receptionistField.select.value,
            provider_phone_number_ref:phoneIdField.input.value.trim(),
            provider_business_account_ref:wabaField.input.value.trim(),
            access_token:token,
          },
        });
        tokenField.input.value="";
        if (error) throw error;
        if (!data?.connected) throw new Error(data?.error||"WhatsApp could not be connected.");
        feedback.textContent="WhatsApp connected successfully for "+String(data.phone_number||"this business")+".";
        submit.textContent="Connected";
        await renderWhatsAppWorkspace();
      } catch(error) {
        feedback.textContent=error instanceof Error?error.message:"WhatsApp connection failed. Check the Meta details and try again.";
        submit.disabled=false;submit.textContent="Verify and connect WhatsApp";
      }
    });
  };

  const renderSmsConversationWorkspace = async () => {
    const panel = el("section", undefined, "vellara-sms-inbox-panel");
    panel.style.cssText = "margin-top:18px;padding:20px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    const panelHead = el("div", undefined, "vellara-panel-heading");
    const headCopy = el("div");
    headCopy.append(el("strong", "SMS conversations"), el("span", "Guest messages and delivery receipts"));
    const refresh = el("button", "Refresh", "vellara-desk-action secondary") as HTMLButtonElement;
    refresh.type = "button";
    refresh.style.cssText = "width:auto;min-width:86px;max-width:none;height:36px;min-height:36px;max-height:36px;flex:0 0 auto";
    panelHead.append(headCopy, refresh);
    const layout = el("div", undefined, "vellara-sms-conversation-layout");
    layout.style.cssText = "display:grid;grid-template-columns:minmax(240px,.78fr) minmax(0,1.5fr);gap:14px;margin-top:14px;align-items:stretch";
    const listPanel = el("div");
    listPanel.style.cssText = "border:1px solid var(--line);border-radius:12px;overflow:hidden;min-width:0";
    const listHead = el("div", "INBOX", "vellara-workspace-kicker");
    listHead.style.cssText = "padding:13px 14px;margin:0;background:var(--s1)";
    const list = el("div");
    list.style.cssText = "display:grid;max-height:560px;overflow:auto;overscroll-behavior:contain";
    listPanel.append(listHead, list);
    const thread = el("section");
    thread.style.cssText = "border:1px solid var(--line);border-radius:12px;min-width:0;min-height:260px;overflow:hidden";
    layout.append(listPanel, thread);
    panel.append(panelHead, layout);
    const oldPanel = tabWorkspace.querySelector(".vellara-sms-inbox-panel");
    if (oldPanel) oldPanel.replaceWith(panel); else tabWorkspace.append(panel);

    const load = async () => {
      refresh.disabled = true;
      list.replaceChildren(el("div", "Loading SMS conversations…", "vellara-knowledge-empty"));
      thread.replaceChildren(el("div", "Loading conversation…", "vellara-knowledge-empty"));
      try {
        if (!activeOrgId) throw new Error("Select a business workspace to view SMS conversations.");
        const result = await db.from("receptionist_conversations")
          .select("id,guest_id,channel,actor_type,status,provider_thread_ref,title,last_message_at,created_at,updated_at")
          .eq("organization_id", activeOrgId).eq("channel", "sms")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false }).limit(100);
        if (result.error) throw result.error;
        const rows: Row[] = result.data || [];
        list.replaceChildren();
        if (!rows.length) {
          list.append(el("div", "No SMS conversations yet. Verified inbound SMS messages will appear here when the Twilio route receives them.", "vellara-knowledge-empty"));
          thread.replaceChildren(el("div", "No SMS thread selected.", "vellara-knowledge-empty"));
          selectedSmsConversationId = "";
          return;
        }
        const selected = rows.find(row => row.id === selectedSmsConversationId) || rows[0];
        selectedSmsConversationId = String(selected.id);
        rows.forEach(row => {
          const guest = allGuestRows.find(item => item.id === row.guest_id);
          const item = el("button", undefined, "vellara-sms-conversation-item") as HTMLButtonElement;
          item.type = "button";
          item.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 10px;text-align:left;padding:13px 14px;border:0;border-bottom:1px solid var(--line);background:" + (row.id === selected.id ? "var(--s1)" : "transparent") + ";color:var(--tx);cursor:pointer;width:100%";
          const name = String(guest?.full_name || row.title || row.provider_thread_ref || "SMS guest");
          const preview = String(row.provider_thread_ref || guest?.phone_e164 || "SMS conversation");
          const state = String(row.status || "open").replaceAll("_", " ");
          const date = row.last_message_at || row.updated_at || row.created_at;
          const primary = el("strong", name);
          primary.style.cssText = "font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
          const stateNode = el("span", state);
          stateNode.style.cssText = "font-size:10px;color:var(--gold);text-transform:capitalize;white-space:nowrap";
          const secondary = el("span", preview);
          secondary.style.cssText = "font-size:10px;color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
          const timestamp = el("span", date ? formatDate(date) : "No messages");
          timestamp.style.cssText = "font-size:9px;color:var(--mut);white-space:nowrap";
          item.append(primary, stateNode, secondary, timestamp);
          item.addEventListener("click", () => { selectedSmsConversationId = String(row.id); void load(); });
          list.append(item);
        });

        const guest = allGuestRows.find(item => item.id === selected.guest_id);
        const messagesResult = await db.from("receptionist_conversation_messages")
          .select("id,conversation_id,role,content,delivery_status,provider_message_id,created_at,metadata")
          .eq("organization_id", activeOrgId).eq("conversation_id", selected.id)
          .order("created_at", { ascending: true }).limit(200);
        if (messagesResult.error) throw messagesResult.error;
        const messages: Row[] = messagesResult.data || [];
        const threadHead = el("div");
        threadHead.style.cssText = "padding:15px 16px;border-bottom:1px solid var(--line);background:var(--s1)";
        const guestTitle = el("strong", String(guest?.full_name || selected.title || "SMS guest"));
        guestTitle.style.cssText = "display:block;font-size:14px;color:var(--tx)";
        const guestMeta = el("span", [guest?.phone_e164 || selected.provider_thread_ref || "Phone unavailable", "SMS", String(selected.status || "open").replaceAll("_", " ")].join(" · "));
        guestMeta.style.cssText = "display:block;font-size:10px;color:var(--mut);margin-top:5px;text-transform:capitalize";
        threadHead.append(guestTitle, guestMeta);
        const transcript = el("div");
        transcript.style.cssText = "display:grid;gap:10px;padding:16px;max-height:480px;overflow:auto;background:var(--s0)";
        if (!messages.length) transcript.append(el("div", "No messages have been saved for this conversation.", "vellara-knowledge-empty"));
        messages.forEach(message => {
          const metadata = (message.metadata || {}) as Row;
          const isOwnerReply = metadata.sender_type === "owner";
          const isAssistant = message.role === "assistant";
          const isOutgoing = isAssistant || isOwnerReply;
          const bubble = el("article");
          bubble.style.cssText = "justify-self:" + (isOutgoing ? "end" : "start") + ";max-width:min(88%,560px);padding:11px 13px;border:1px solid var(--line);border-radius:13px;background:" + (isOutgoing ? "var(--s1)" : "transparent") + ";white-space:pre-wrap;overflow-wrap:anywhere";
          const role = el("div", isOwnerReply ? "BUSINESS TEAM" : isAssistant ? "VELLARA RECEPTIONIST" : "GUEST");
          role.style.cssText = "font-size:9px;font-weight:800;letter-spacing:.08em;color:var(--gold);margin-bottom:6px";
          const body = el("div", String(message.content || ""));
          body.style.cssText = "font-size:12px;line-height:1.65;color:var(--tx)";
          const footer = el("div");
          footer.style.cssText = "display:flex;justify-content:flex-end;gap:8px;align-items:center;margin-top:8px;font-size:9px;color:var(--mut)";
          const status = String(message.delivery_status || (isOutgoing ? "queued" : "received")).toLowerCase();
          const statusLabel: Record<string,string> = {
            stored: "Received", queued: "Queued", sent: "Sent · provider accepted",
            delivered: "Delivered · provider confirmed", failed: "Failed", unknown: "Delivery unknown"
          };
          footer.append(el("span", message.created_at ? formatDate(message.created_at) : ""), el("span", statusLabel[status] || status.replaceAll("_"," ")));
          bubble.append(role, body, footer);
          transcript.append(bubble);
        });

        if (["open","escalated"].includes(String(selected.status))) {
          const composer = el("form", undefined, "vellara-sms-reply-composer");
          composer.style.cssText = "display:grid;gap:10px;padding:14px 16px;border-top:1px solid var(--line);background:var(--s1)";
          const composeLabel = el("label", "REPLY TO GUEST");
          composeLabel.style.cssText = "font-size:9px;font-weight:800;letter-spacing:.1em;color:var(--mut)";
          const messageInput = document.createElement("textarea");
          messageInput.rows = 3;
          messageInput.maxLength = 1600;
          messageInput.placeholder = "Write a short SMS reply…";
          messageInput.required = true;
          messageInput.style.cssText = "width:100%;min-height:76px;resize:vertical;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--s0);color:var(--tx);font:inherit;font-size:12px;line-height:1.55;outline:none";
          let clientMessageId = crypto.randomUUID();
          const composerFoot = el("div");
          composerFoot.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap";
          const feedback = el("span", "Replies are sent through the connected SMS provider.");
          feedback.style.cssText = "font-size:10px;color:var(--mut);min-width:0";
          const send = el("button", "Send SMS", "vellara-desk-action primary") as HTMLButtonElement;
          send.type = "submit";
          send.style.cssText = "width:auto;min-width:110px;max-width:none;height:38px;min-height:38px;max-height:38px;flex:0 0 auto";
          composerFoot.append(feedback, send);
          composer.append(composeLabel, messageInput, composerFoot);
          composer.addEventListener("submit", async event => {
            event.preventDefault();
            const text = messageInput.value.trim();
            if (!text || smsSendInProgress) return;
            smsSendInProgress = true;
            send.disabled = true;
            send.textContent = "Queueing…";
            feedback.textContent = "Securing and queueing your reply…";
            try {
              if (!db?.functions?.invoke) throw new Error("The secure SMS send service is unavailable.");
              const { data, error } = await db.functions.invoke("engine-sms-owner-send", {
                body: {
                  organization_id: activeOrgId,
                  conversation_id: selected.id,
                  message_text: text,
                  client_message_id: clientMessageId
                }
              });
              if (error) {
                const functionError: any = error;
                let detail = functionError.message || "The SMS could not be queued.";
                try {
                  const body = await functionError.context?.json?.();
                  if (body?.error) detail = body.error;
                } catch { /* keep safe fallback */ }
                throw new Error(detail);
              }
              if (!data?.queued) throw new Error(data?.error || "The SMS was not queued.");
              messageInput.value = "";
              clientMessageId = crypto.randomUUID();
              feedback.textContent = "Reply queued. Delivery status will update when the provider responds.";
              await load();
            } catch (error) {
              feedback.textContent = error instanceof Error ? error.message : "The SMS could not be queued. Retry when ready.";
              send.disabled = false;
              send.textContent = "Retry SMS";
            } finally {
              smsSendInProgress = false;
              if (send.isConnected) {
                send.disabled = false;
                send.textContent = "Send SMS";
              }
            }
          });
          thread.replaceChildren(threadHead, transcript, composer);
        } else {
          const closedNotice = el("div", "This conversation is closed. Reopen it through your conversation workflow before replying.", "vellara-knowledge-empty");
          closedNotice.style.cssText = "padding:14px 16px;border-top:1px solid var(--line)";
          thread.replaceChildren(threadHead, transcript, closedNotice);
        }
        if (messages.length) transcript.scrollTop = transcript.scrollHeight;
      } catch (error) {
        const message = error instanceof Error ? error.message : "SMS conversations could not be loaded.";
        list.replaceChildren(el("div", message, "vellara-knowledge-empty"));
        thread.replaceChildren(el("div", "The conversation thread is unavailable until workspace access is restored.", "vellara-knowledge-empty"));
      } finally {
        refresh.disabled = false;
      }
    };
    refresh.addEventListener("click", () => void load());
    await load();
  };

  const renderSmsWorkspace = async () => {
    tabWorkspace.replaceChildren();
    const header = el("div", undefined, "vellara-workspace-head");
    const heading = el("div");
    heading.append(
      el("div", "CHANNEL CONNECTIONS · CUSTOMER MESSAGING", "vellara-workspace-kicker"),
      el("h1", "SMS providers", "vellara-workspace-title"),
      el("p", "Connect a provider, review guest SMS conversations and track message delivery. VELLARA uses one shared messaging interface, so providers can change without rewriting the receptionist engine.", "vellara-workspace-subtitle"),
    );
    header.append(heading);

    const layout = el("div", undefined, "vellara-sms-layout");
    layout.style.cssText = "display:grid;grid-template-columns:minmax(0,1.2fr) minmax(280px,.8fr);gap:16px;align-items:start";
    const formPanel = el("section", undefined, "vellara-knowledge-panel");
    formPanel.style.cssText = "padding:22px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    const formTitle = el("h2", "Connect an SMS provider", "vellara-workspace-title");
    formTitle.style.fontSize = "21px";
    const intro = el("p", "Choose a provider supported by VELLARA. Credentials are sent once over HTTPS and encrypted before storage.", "vellara-workspace-subtitle");
    const form = el("form") as HTMLFormElement;
    form.style.cssText = "display:grid;gap:13px;margin-top:18px";

    const field = (labelText: string, name: string, type = "text", placeholder = "") => {
      const wrap = el("label");
      wrap.style.cssText = "display:grid;gap:6px;color:var(--mut);font-size:11px;font-weight:700;letter-spacing:.04em";
      const input = el("input") as HTMLInputElement;
      input.name = name; input.type = type; input.placeholder = placeholder;
      input.autocomplete = type === "password" ? "new-password" : "off";
      input.required = true;
      input.style.cssText = "width:100%;min-height:43px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--s1);color:var(--tx);font:500 13px Manrope,sans-serif";
      wrap.append(el("span", labelText), input);
      return { wrap, input };
    };
    const selectField = (labelText: string, name: string) => {
      const wrap = el("label");
      wrap.style.cssText = "display:grid;gap:6px;color:var(--mut);font-size:11px;font-weight:700;letter-spacing:.04em";
      const select = el("select") as HTMLSelectElement;
      select.name = name; select.required = true;
      select.style.cssText = "width:100%;min-height:43px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--s1);color:var(--tx);font:500 13px Manrope,sans-serif";
      wrap.append(el("span", labelText), select);
      return { wrap, select };
    };

    const phoneField = selectField("VERIFIED VELLARA BUSINESS NUMBER", "phone_number_id");
    const receptionistField = selectField("RECEPTIONIST", "receptionist_instance_id");
    const providerField = selectField("SMS PROVIDER", "provider_code");
    const senderField = field("APPROVED SENDER ID / NUMBER", "sender_id", "text", "Your approved provider sender ID");
    const mnotifyKeyField = field("MNOTIFY API KEY", "api_key", "password", "MNotify API key");
    const twilioSidField = field("TWILIO ACCOUNT SID", "account_sid", "text", "Twilio Account SID");
    const twilioTokenField = field("TWILIO AUTH TOKEN", "auth_token", "password", "Twilio Auth Token");
    const providerCredentialFields = el("div");
    providerCredentialFields.style.cssText = "display:grid;gap:12px";
    const feedback = el("div");
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");
    feedback.style.cssText = "min-height:20px;color:var(--gold);font-size:12px;line-height:1.5";
    const submit = el("button", "Securely connect SMS", "vellara-desk-action") as HTMLButtonElement;
    submit.type = "submit";
    submit.style.cssText = "min-height:44px;padding:0 17px;border:1px solid var(--gold);border-radius:10px;background:linear-gradient(135deg,#315C48,#244737);color:#fff;font-weight:750";
    form.append(phoneField.wrap, receptionistField.wrap, providerField.wrap, senderField.wrap, providerCredentialFields, feedback, submit);
    formPanel.append(formTitle, intro, form);

    const infoPanel = el("section", undefined, "vellara-knowledge-panel");
    infoPanel.style.cssText = "padding:22px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    infoPanel.append(el("h2", "Provider notes", "vellara-workspace-title"));
    const notes = el("ul");
    notes.style.cssText = "padding-left:18px;margin:14px 0 0;display:grid;gap:12px;color:var(--mut);font-size:12px;line-height:1.65";
    [
      "MNotify quick SMS is configured for Ghana destinations and requires an approved sender ID of no more than 11 characters.",
      "Twilio requires an Account SID, Auth Token and a sender number or sender ID enabled for your account and destination.",
      "You must use an active, verified VELLARA business number and an active receptionist.",
      "Provider credentials are encrypted server-side. They are not saved in browser storage and will not be shown again.",
      "Twilio supports inbound SMS and signed delivery callbacks. MNotify supports outbound SMS and delivery-report reconciliation; inbound MNotify is not enabled until its webhook contract is confirmed.",
    ].forEach(note => notes.append(el("li", note)));
    infoPanel.append(notes);
    layout.append(formPanel, infoPanel);

    const statusPanel = el("section");
    statusPanel.style.cssText = "margin-top:16px;padding:20px;border:1px solid var(--line);border-radius:16px;background:var(--s0)";
    statusPanel.append(el("h2", "Connected SMS providers", "vellara-workspace-title"));
    const statusList = el("div");
    statusList.style.cssText = "display:grid;gap:9px;margin-top:12px";
    statusPanel.append(statusList);
    tabWorkspace.append(header, layout, statusPanel);
    await renderSmsConversationWorkspace();

    const renderCredentialFields = () => {
      providerCredentialFields.replaceChildren();
      if (providerField.select.value === "mnotify") {
        providerCredentialFields.append(mnotifyKeyField.wrap);
      } else if (providerField.select.value === "twilio") {
        providerCredentialFields.append(twilioSidField.wrap, twilioTokenField.wrap);
      }
    };
    providerField.select.addEventListener("change", renderCredentialFields);

    try {
      if (!activeOrgId) throw new Error("Select a business workspace before connecting SMS.");
      const [numbers, receptionists, channels] = await Promise.all([
        db.from("organization_phone_numbers").select("id,phone_e164,label,status,verification_status").eq("organization_id", activeOrgId).eq("status", "active").eq("verification_status", "verified").order("created_at", { ascending: true }),
        db.from("receptionist_instances").select("id,display_name,status").eq("organization_id", activeOrgId).eq("status", "active").order("created_at", { ascending: true }),
        db.from("phone_number_channels").select("phone_number_id,channel,status,connected_at,provider_code").eq("organization_id", activeOrgId).eq("channel", "sms"),
      ]);
      if (numbers.error) throw numbers.error;
      if (receptionists.error) throw receptionists.error;
      if (channels.error) throw channels.error;
      const numberRows: Row[] = numbers.data || [];
      const receptionistRows: Row[] = receptionists.data || [];
      const channelRows: Row[] = channels.data || [];
      const addOption = (select: HTMLSelectElement, value: string, label: string) => {
        const option = el("option", label) as HTMLOptionElement;
        option.value = value; select.append(option);
      };
      addOption(phoneField.select, "", "Choose a verified business number");
      numberRows.forEach(row => addOption(phoneField.select, String(row.id), String(row.label || row.phone_e164)));
      addOption(receptionistField.select, "", "Choose a receptionist");
      receptionistRows.forEach(row => addOption(receptionistField.select, String(row.id), String(row.display_name || "VELLARA receptionist")));
      addOption(providerField.select, "", "Choose an SMS provider");
      addOption(providerField.select, "mnotify", "MNotify · Ghana");
      addOption(providerField.select, "twilio", "Twilio · International");
      if (!numberRows.length) {
        phoneField.select.disabled = true;
        feedback.textContent = "No active, verified VELLARA business number is available. Verify a number in the desk first.";
      }
      if (!receptionistRows.length) {
        receptionistField.select.disabled = true;
        feedback.textContent = "No active receptionist is configured for this workspace yet.";
      }
      renderCredentialFields();
      const activeRows = channelRows.filter(row => row.status === "active");
      if (!activeRows.length) statusList.append(el("p", "No SMS provider is connected to this workspace yet.", "vellara-workspace-subtitle"));
      activeRows.forEach(row => {
        const number = numberRows.find(item => item.id === row.phone_number_id);
        const card = el("div");
        card.style.cssText = "display:flex;justify-content:space-between;gap:12px;align-items:center;padding:13px;border:1px solid var(--line);border-radius:11px;background:var(--s1)";
        const provider = String(row.provider_code || "SMS provider").toUpperCase();
        const detail = el("div");
        detail.append(el("strong", String(number?.phone_e164 || "Business number"), "vellara-data-detail-title"), el("p", provider + " · Connected", "vellara-data-detail-meta"));
        const state = el("span", "Active");
        state.style.cssText = "font-size:11px;font-weight:750;color:#2F8A62";
        card.append(detail, state); statusList.append(card);
      });
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : "Workspace SMS details could not be loaded.";
      statusList.append(el("p", "Provider status is temporarily unavailable.", "vellara-workspace-subtitle"));
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      feedback.textContent = "";
      if (!activeOrgId) { feedback.textContent = "Select a business workspace first."; return; }
      const providerCode = providerField.select.value;
      const credentials = providerCode === "mnotify"
        ? { api_key: mnotifyKeyField.input.value.trim() }
        : providerCode === "twilio"
          ? { account_sid: twilioSidField.input.value.trim(), auth_token: twilioTokenField.input.value.trim() }
          : null;
      if (!credentials) { feedback.textContent = "Choose a supported SMS provider."; return; }
      if (!senderField.input.value.trim()) { feedback.textContent = "Enter the approved sender ID or number."; return; }
      submit.disabled = true;
      submit.textContent = "Encrypting and connecting…";
      try {
        if (!db?.functions?.invoke) throw new Error("The secure SMS connection service is unavailable.");
        const { data, error } = await db.functions.invoke("engine-sms-connect", {
          body: {
            organization_id: activeOrgId,
            phone_number_id: phoneField.select.value,
            receptionist_instance_id: receptionistField.select.value,
            provider_code: providerCode,
            sender_id: senderField.input.value.trim(),
            credentials,
          },
        });
        mnotifyKeyField.input.value = "";
        twilioSidField.input.value = "";
        twilioTokenField.input.value = "";
        if (error) throw error;
        if (!data?.connected) throw new Error(data?.error || "SMS provider could not be connected.");
        feedback.textContent = providerCode.toUpperCase() + " connected successfully for " + String(data.phone_number || "this business") + ".";
        submit.textContent = "Connected";
        await renderSmsWorkspace();
      } catch (error) {
        mnotifyKeyField.input.value = "";
        twilioSidField.input.value = "";
        twilioTokenField.input.value = "";
        feedback.textContent = error instanceof Error ? error.message : "SMS connection failed. Check the provider details and try again.";
        submit.disabled = false;
        submit.textContent = "Securely connect SMS";
      }
    });
  };

  if (!document.getElementById("vellara-whatsapp-workspace-style")) {
    const style = document.createElement("style");
    style.id = "vellara-whatsapp-workspace-style";
    style.textContent = `
      @media(max-width:760px){.vellara-whatsapp-layout{grid-template-columns:minmax(0,1fr)!important}.vellara-whatsapp-layout>section{min-width:0}}
      .vellara-whatsapp-layout input:focus-visible,.vellara-whatsapp-layout select:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
      .vellara-whatsapp-layout button:disabled{opacity:.55;cursor:not-allowed}
      @media(max-width:760px){.vellara-sms-layout{grid-template-columns:minmax(0,1fr)!important}.vellara-sms-layout>section{min-width:0}}
      @media(max-width:760px){.vellara-sms-conversation-layout{grid-template-columns:minmax(0,1fr)!important}.vellara-sms-conversation-layout>section{min-height:240px}}
      .vellara-sms-layout input:focus-visible,.vellara-sms-layout select:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
      .vellara-sms-layout button:disabled{opacity:.55;cursor:not-allowed}
    `;
    document.head.append(style);
  }


  const renderDeliveryReviewWorkspace = async () => {
    const styleId = "vellara-delivery-review-style";
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = `
        .vellara-delivery-review{display:grid;gap:18px;max-width:1380px;margin:0 auto}
        .vellara-delivery-review .vellara-workspace-head{align-items:flex-end;margin-bottom:0}
        .vellara-delivery-review .vellara-workspace-title{font-size:clamp(32px,3.4vw,42px);letter-spacing:-.025em}
        .vellara-delivery-toolbar{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
        .vellara-delivery-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
        .vellara-delivery-metric{position:relative;min-width:0;padding:17px 19px;border:1px solid var(--line);border-radius:18px;background:linear-gradient(180deg,var(--s1),var(--s0));box-shadow:var(--sh);overflow:hidden}
        .vellara-delivery-metric:before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:3px;border-radius:0 4px 4px 0;background:var(--g2)}
        .vellara-delivery-metric small{display:block;color:var(--mut);font-size:10px;font-weight:750;letter-spacing:.13em;text-transform:uppercase}
        .vellara-delivery-metric strong{display:block;margin-top:6px;font:400 34px/1.05 var(--serif,Georgia,serif);color:var(--tx)}
        .vellara-delivery-metric span{display:block;margin-top:4px;color:var(--mut);font-size:11px}
        .vellara-delivery-safety{display:flex;align-items:flex-start;gap:10px;padding:11px 14px;border:1px solid rgba(185,139,58,.3);border-radius:13px;background:rgba(185,139,58,.075);color:var(--mut);font-size:11.5px;line-height:1.55}
        .vellara-delivery-safety svg{width:16px;height:16px;flex:none;margin-top:1px;color:var(--gold)}
        .vellara-delivery-tabs{display:inline-flex;align-items:center;gap:4px;padding:4px;border:1px solid var(--line);border-radius:999px;background:var(--s0)}
        .vellara-delivery-tabs button{min-height:34px;padding:0 15px;border:0;border-radius:999px;background:transparent;color:var(--mut);font:650 11px/1.2 Manrope,system-ui,sans-serif;cursor:pointer;transition:background .18s,color .18s,box-shadow .18s}
        .vellara-delivery-tabs button:hover{color:var(--tx);background:var(--glow)}
        .vellara-delivery-tabs button[aria-pressed=true]{background:linear-gradient(135deg,var(--gg1),var(--gg2));color:#17140D;border:1px solid color-mix(in srgb,var(--gold) 72%,transparent);box-shadow:0 5px 14px rgba(0,0,0,.16),0 0 0 2px color-mix(in srgb,var(--gold) 18%,transparent);font-weight:800}
        .vellara-delivery-review .vellara-workspace-title{color:var(--tx)!important}
        .vellara-delivery-review .vellara-workspace-subtitle{color:var(--mut)!important}
        .vellara-delivery-tabs button{color:var(--tx);opacity:.82}
        .vellara-delivery-tabs button:hover{opacity:1;transform:translateY(-1px)}
        .vellara-delivery-tabs button:focus-visible{outline:2px solid var(--gold);outline-offset:3px}
        :root[data-theme="light"] .vellara-delivery-tabs{background:rgba(255,253,247,.9);border-color:rgba(96,66,16,.22)}
        :root[data-theme="dark"] .vellara-delivery-tabs{background:rgba(255,255,255,.045);border-color:rgba(240,217,164,.2)}
        :root[data-theme="light"] .vellara-delivery-tabs button[aria-pressed=true]{color:#17140D}
        :root[data-theme="dark"] .vellara-delivery-tabs button[aria-pressed=true]{color:#17140D}
        .vellara-delivery-review-grid{display:grid;grid-template-columns:minmax(290px,.92fr) minmax(0,1.35fr);gap:16px;align-items:start}
        .vellara-delivery-list,.vellara-delivery-detail{min-width:0;border:1px solid var(--line);border-radius:20px;background:linear-gradient(180deg,var(--s1),var(--s0));box-shadow:var(--sh);overflow:hidden}
        .vellara-delivery-list-head,.vellara-delivery-detail-head{min-height:58px;padding:15px 19px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:12px}
        .vellara-delivery-list-head strong,.vellara-delivery-detail-head strong{font-size:12px;font-weight:750;letter-spacing:.02em}
        .vellara-delivery-item{display:grid;width:100%;text-align:left;gap:7px;padding:16px 18px;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--tx);cursor:pointer;transition:background .18s ease,box-shadow .18s ease}
        .vellara-delivery-item:last-child{border-bottom:0}
        .vellara-delivery-item:hover,.vellara-delivery-item.is-active{background:var(--glow)}
        .vellara-delivery-item.is-active{box-shadow:inset 3px 0 var(--g2)}
        .vellara-delivery-item strong{font-size:12px;font-weight:700;overflow-wrap:anywhere}
        .vellara-delivery-item small{font-size:10.5px;color:var(--mut)}
        .vellara-delivery-pill{display:inline-flex;align-items:center;width:max-content;border:1px solid var(--line);border-radius:99px;padding:4px 9px;font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--gold);background:var(--glow)}
        .vellara-delivery-form{padding:18px;display:grid;gap:12px}
        .vellara-delivery-form label{display:grid;gap:6px;font-size:10px;font-weight:750;letter-spacing:.09em;text-transform:uppercase;color:var(--mut)}
        .vellara-delivery-form input,.vellara-delivery-form select,.vellara-delivery-form textarea{width:100%;border:1px solid var(--line);border-radius:12px;padding:11px 13px;background:var(--s1);color:var(--tx);font:inherit;font-size:12px;min-width:0}
        .vellara-delivery-form textarea{min-height:92px;resize:vertical}
        .vellara-delivery-warning{padding:11px 13px;border:1px solid rgba(185,139,58,.28);border-radius:12px;background:rgba(185,139,58,.07);font-size:11px;color:var(--mut);line-height:1.55}
        .vellara-delivery-empty{padding:34px 22px;color:var(--mut);font-size:12px;line-height:1.65;text-align:center}
        .vellara-delivery-empty strong{display:block;margin-bottom:5px;color:var(--tx);font-size:13px}
        .vellara-delivery-preview{margin:16px 18px 0;padding:15px;border-radius:13px;background:var(--s1);border:1px solid var(--line);font-size:12px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
        .vellara-delivery-detail .vellara-delivery-form{padding-top:14px}
        @media(max-width:850px){.vellara-delivery-review-grid{grid-template-columns:1fr}}
        @media(max-width:680px){.vellara-delivery-metrics{grid-template-columns:1fr}.vellara-delivery-toolbar{align-items:flex-start}.vellara-delivery-tabs{max-width:100%;overflow:auto}.vellara-delivery-tabs button{padding:0 12px}.vellara-delivery-review .vellara-workspace-head{align-items:flex-start;flex-direction:column}}
      `;
      document.head.append(style);
    }

    const reviewRoot = el("div", undefined, "vellara-delivery-review");
    const header = el("div", undefined, "vellara-workspace-head");
    const title = el("div");
    title.append(
      el("div", "OPERATIONS CONTROL", "vellara-workspace-kicker"),
      el("h1", "Delivery review", "vellara-workspace-title"),
      el("p", "Review uncertain message outcomes before taking action.", "vellara-workspace-subtitle"),
    );
    const refresh = el("button", "Refresh queue", "vellara-desk-action secondary") as HTMLButtonElement;
    refresh.type = "button";
    header.append(title, refresh);

    const metrics = el("div", undefined, "vellara-delivery-metrics");
    const metric = (label: string, value: string, note: string) => {
      const card = el("div", undefined, "vellara-delivery-metric");
      card.append(el("small", label), el("strong", value), el("span", note));
      return card;
    };
    metrics.append(
      metric("Open reviews", "0", "Items needing a decision"),
      metric("SMS outcomes", "0", "Uncertain provider responses"),
      metric("WhatsApp outcomes", "0", "Replies with unknown status"),
    );

    const toolbar = el("div", undefined, "vellara-delivery-toolbar");
    const tabs = el("div", undefined, "vellara-delivery-tabs");
    tabs.setAttribute("role","group");
    tabs.setAttribute("aria-label","Filter delivery queue");
    const filterOptions = [["all","All"],["sms","SMS"],["whatsapp","WhatsApp"]];
    let activeFilter = "all";
    const filterButtons = new Map<string,HTMLButtonElement>();
    filterOptions.forEach(([value,label]) => {
      const button = el("button",label) as HTMLButtonElement;
      button.type = "button";
      button.setAttribute("aria-pressed",String(value===activeFilter));
      button.addEventListener("click",() => {
        activeFilter = value;
        filterButtons.forEach((candidate,key)=>candidate.setAttribute("aria-pressed",String(key===activeFilter)));
        const matching = visibleItems();
        if (!matching.some(item=>item.target_id===selectedId)) selectedId = String(matching[0]?.target_id || "");
        renderList();
        const selected = matching.find(item=>item.target_id===selectedId);
        if (selected) renderDetail(selected);
      });
      filterButtons.set(value,button);
      tabs.append(button);
    });
    const safety = el("div",undefined,"vellara-delivery-safety");
    safety.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5 17 15H3L10 2.5Z"/><path d="M10 7v3.5m0 2.2v.1"/></svg><span>Before authorizing a retry, confirm the provider did not accept the original send. This prevents duplicate messages.</span>';
    toolbar.append(tabs,safety);

    const layout = el("div", undefined, "vellara-delivery-review-grid");
    const listPanel = el("section", undefined, "vellara-delivery-list");
    const listHead = el("div", undefined, "vellara-delivery-list-head");
    const listTitle = el("strong","Needs review");
    const listCount = el("span","Loading…","vellara-delivery-pill");
    listHead.append(listTitle,listCount);
    const list = el("div");
    listPanel.append(listHead,list);
    const detail = el("section", undefined, "vellara-delivery-detail");
    detail.append(el("div", "Select a delivery to inspect its provider outcome and review history.", "vellara-delivery-empty"));
    layout.append(listPanel,detail);
    reviewRoot.append(header,metrics,toolbar,layout);
    tabWorkspace.replaceChildren(reviewRoot);

    let items: Row[] = [];
    let selectedId = "";
    let loading = false;

    const visibleItems = () => items.filter(item => activeFilter === "all" || String(item.channel || "").toLowerCase() === activeFilter);
    const renderMetrics = () => {
      const smsCount = items.filter(item=>String(item.channel||"").toLowerCase()==="sms").length;
      const whatsappCount = items.filter(item=>String(item.channel||"").toLowerCase()==="whatsapp").length;
      const values = [String(items.length),String(smsCount),String(whatsappCount)];
      Array.from(metrics.children).forEach((node,index)=>{const number=node.querySelector("strong");if(number)number.textContent=values[index];});
    };

    const renderList = () => {
      const filtered = visibleItems();
      list.replaceChildren();
      listCount.textContent = String(filtered.length) + " open";
      if (!filtered.length) {
        const empty = el("div",undefined,"vellara-delivery-empty");
        const heading = el("strong",activeFilter==="all"?"Queue is clear":activeFilter==="sms"?"No SMS reviews":"No WhatsApp reviews");
        const message = activeFilter==="all"
          ? "No ambiguous deliveries are waiting for manual resolution."
          : "There are no open " + activeFilter.toUpperCase() + " delivery outcomes.";
        empty.append(heading,document.createTextNode(message));
        list.append(empty);
        detail.replaceChildren(el("div",undefined,"vellara-delivery-empty"));
        const detailEmpty = detail.firstElementChild!;
        detailEmpty.append(el("strong","Nothing needs your attention"),document.createTextNode("When a provider outcome is uncertain, the delivery will appear here for a safe review."));
        return;
      }
      filtered.forEach(item => {
        const button = el("button",undefined,"vellara-delivery-item") as HTMLButtonElement;
        button.type = "button";
        if (item.target_id === selectedId) button.classList.add("is-active");
        button.append(
          el("span",String(item.channel||"message").toUpperCase(),"vellara-delivery-pill"),
          el("strong",String(item.guest_name||"Guest")+" · "+String(item.recipient||"Recipient unavailable")),
          el("small",formatDate(item.created_at)+" · "+String(item.provider_code||"provider")),
        );
        button.addEventListener("click",()=>{
          selectedId=String(item.target_id);
          renderList();
          renderDetail(item);
        });
        list.append(button);
      });
    };

    const renderDetail = (item: Row) => {
      detail.replaceChildren();
      const detailHead = el("div",undefined,"vellara-delivery-detail-head");
      const copy = el("div");
      copy.append(el("strong",String(item.channel||"Message").toUpperCase()+" delivery"),el("div",String(item.guest_name||"Guest")+" · "+String(item.recipient||"Recipient unavailable"),"vellara-workspace-subtitle"));
      detailHead.append(copy,el("span","UNKNOWN","vellara-delivery-pill"));
      const preview = el("div",String(item.message_preview||"Message content unavailable."),"vellara-delivery-preview");
      const form = el("form",undefined,"vellara-delivery-form");
      const actionLabel = el("label","Resolution action");
      const action = el("select") as HTMLSelectElement;
      action.innerHTML = item.provider_message_id
        ? '<option value="provider_reference_recovered">Confirm existing provider reference</option>'
        : '<option value="retry_authorized">Authorize one retry</option><option value="provider_reference_recovered">Record recovered provider reference</option>';
      actionLabel.append(action);
      const referenceLabel = el("label","Provider message reference");
      const reference = el("input") as HTMLInputElement;
      reference.type="text";reference.maxLength=255;reference.placeholder="Paste the real provider message/campaign ID";
      referenceLabel.append(reference);
      const reasonLabel = el("label","Review reason");
      const reason = el("textarea") as HTMLTextAreaElement;
      reason.required=true;reason.minLength=8;reason.maxLength=1000;
      reason.placeholder="Record what you checked in the provider account and why this action is safe.";
      reasonLabel.append(reason);
      const guidance = el("div","For a retry, first verify in the provider dashboard that the original request was not accepted. For reference recovery, use the exact provider ID from the provider record. This action is recorded against your signed-in account.","vellara-delivery-warning");
      const submit = el("button","Save reviewed decision","vellara-desk-action primary") as HTMLButtonElement;
      submit.type="submit";
      const sync = () => {
        const needsReference=action.value==="provider_reference_recovered";
        referenceLabel.hidden=!needsReference;
        reference.required=needsReference;
        reference.value=needsReference?String(item.provider_message_id||""):"";
      };
      action.addEventListener("change",sync);sync();
      form.append(actionLabel,referenceLabel,reasonLabel,guidance,submit);
      form.addEventListener("submit",async event=>{
        event.preventDefault();
        const selectedAction=action.value,reviewReason=reason.value.trim(),providerId=reference.value.trim();
        if(reviewReason.length<8){reason.focus();return;}
        if(selectedAction==="provider_reference_recovered"&&!providerId){reference.focus();return;}
        const confirmation=selectedAction==="retry_authorized"
          ?"Have you checked the provider account and confirmed the original send was NOT accepted? Authorizing this may send the message once."
          :"Have you verified this exact provider reference belongs to the original message? This will mark the send accepted without resending.";
        if(!window.confirm(confirmation))return;
        submit.disabled=true;submit.textContent="Saving decision…";
        try{
          const result=await db.functions.invoke("engine-delivery-recovery",{body:{
            channel:item.channel,target_id:item.target_id,action:selectedAction,reason:reviewReason,
            ...(selectedAction==="provider_reference_recovered"?{provider_message_id:providerId}:{})
          }});
          if(result.error||!result.data?.resolved)throw new Error(result.data?.error||result.error?.message||"The recovery decision could not be saved.");
          detail.replaceChildren(el("div",selectedAction==="retry_authorized"
            ?"Retry authorization saved. The durable worker will process the existing message intent. No second assistant reply was created."
            :"Provider reference recorded. The original send is marked accepted and will not be resent.","vellara-delivery-empty"));
          await load();
        }catch(error){
          window.alert(error instanceof Error?error.message:"Delivery recovery failed.");
          submit.disabled=false;submit.textContent="Save reviewed decision";
        }
      });
      detail.append(detailHead,el("div","MESSAGE","vellara-workspace-kicker"),preview,form);
    };

    const load = async () => {
      if(loading)return;
      loading=true;refresh.disabled=true;refresh.textContent="Refreshing…";
      list.replaceChildren(el("div","Loading review queue…","vellara-delivery-empty"));
      try{
        if(!activeOrgId)throw new Error("Select a business workspace first.");
        const result=await db.functions.invoke("engine-delivery-recovery-queue",{body:{organization_id:activeOrgId}});
        if(result.error||!Array.isArray(result.data?.items))throw new Error(result.data?.error||result.error?.message||"The delivery review queue could not be loaded.");
        items=result.data.items as Row[];
        renderMetrics();
        if(!visibleItems().some(item=>item.target_id===selectedId))selectedId=String(visibleItems()[0]?.target_id||"");
        renderList();
        const selected=visibleItems().find(item=>item.target_id===selectedId);
        if(selected)renderDetail(selected);
      }catch(error){
        list.replaceChildren(el("div",error instanceof Error?error.message:"Delivery review is unavailable.","vellara-delivery-empty"));
        listCount.textContent="Unavailable";
        detail.replaceChildren(el("div","Check your workspace access and confirm the delivery recovery functions have been deployed.","vellara-delivery-empty"));
      }finally{
        loading=false;refresh.disabled=false;refresh.textContent="Refresh queue";
      }
    };
    refresh.addEventListener("click",()=>void load());
    await load();
  };

  const setActiveTab = (tab: string) => {
    activeTab = tab;
    const isCommand = tab === "command";
    operationalOverview.hidden = true;
    if (isNativeConcierge) {
      const consoleHero = main.querySelector("#hero") as HTMLElement | null;
      const consoleGrid = main.querySelector(".grid") as HTMLElement | null;
      if (consoleHero) consoleHero.hidden = !isCommand;
      if (consoleGrid) consoleGrid.hidden = !isCommand;
      main.style.display = "block";
      const route = tab === "command" ? "console" : tab === "inbox" ? "guests" : tab;
      if ((location.hash || "").slice(1).split("/")[0] !== route) {
        try { history.replaceState(null, "", "#" + route); } catch {}
      }
      const isKnowledge = tab === "knowledge";
      const isWhatsApp = tab === "whatsapp";
      const isSms = tab === "sms";
      const isDelivery = tab === "delivery";
      const isDeskPage = ["inbox", "bookings", "frontdesk"].includes(tab) && !!deskPageSection && !!deskPageMount;
      if (deskPageSection) deskPageSection.hidden = !isDeskPage;
      if (isDeskPage && deskPageMount && ownerPagesMountRoot.parentElement !== deskPageMount) deskPageMount.append(ownerPagesMountRoot);
      else if (!isDeskPage && !ownerPagesRoot.contains(ownerPagesMountRoot)) {
        if (knowledgeRoot) knowledgeRoot.before(ownerPagesMountRoot); else ownerPagesRoot.append(ownerPagesMountRoot);
      }
      ownerPagesRoot.hidden = isCommand || isWhatsApp || isSms || isDelivery || isDeskPage;
      ownerPagesMountRoot.hidden = isKnowledge;
      if (knowledgeRoot) knowledgeRoot.hidden = !isKnowledge;
      if (portfolioBar) portfolioBar.hidden = !(tab === "properties" || isKnowledge);
      if (portfolioTabs) {
        portfolioTabs.querySelectorAll<HTMLButtonElement>("[data-p]").forEach((button) => {
          button.classList.toggle("a", button.dataset.p === (isKnowledge ? "ai" : "pf"));
        });
      }
      tabWorkspace.hidden = !(isWhatsApp || isSms || isDelivery);
      if (isKnowledge) void renderKnowledgeWorkspace(knowledgeRoot || tabWorkspace);
      else if (isWhatsApp) void renderWhatsAppWorkspace();
      else if (isSms) void renderSmsWorkspace();
      else if (isDelivery) void renderDeliveryReviewWorkspace();
      else if (!isCommand) {
        const pagesApi = (window as any).VP;
        const page = tab === "inbox" ? "guests" : tab;
        if (pagesApi) pagesApi.go(page);
      }
    } else {
      main.style.display = isCommand ? "grid" : "none";
      tabWorkspace.hidden = isCommand;
      if (tab === "knowledge") void renderKnowledgeWorkspace();
      if (tab === "calls") renderCallWorkspace(allCallRows);
      if (tab === "inbox") renderGuestWorkspace();
      if (tab === "bookings") renderBookingsWorkspace();
      if (tab === "properties") renderPropertiesWorkspace();
      if (tab === "whatsapp") void renderWhatsAppWorkspace();
      if (tab === "sms") void renderSmsWorkspace();
      if (tab === "delivery") void renderDeliveryReviewWorkspace();
    }
    if (commandNav) Array.from(commandNav.querySelectorAll("[data-desk-tab]")).forEach((node)=>{
      const item=node as HTMLElement;
      const active = item.dataset.deskTab === tab || (isNativeConcierge && item.dataset.deskTab === "calls" && ["whatsapp", "sms", "delivery"].includes(tab)) || (isNativeConcierge && item.dataset.deskTab === "properties" && tab === "knowledge");
      item.classList.toggle("on", active);
      if (active) item.setAttribute("aria-current","page"); else item.removeAttribute("aria-current");
    });
  };

  window.addEventListener("vellara:desk-navigate", (event: Event) => {
    const tab = (event as CustomEvent<{ tab?: string }>).detail?.tab;
    if (["command", "calls", "inbox", "bookings", "properties", "knowledge", "whatsapp", "sms", "delivery"].includes(String(tab))) setActiveTab(String(tab));
  });

  Array.from(stats.children).forEach((node,index)=>{const item=node as HTMLElement;const targets=["calls","bookings","inbox","properties"];if(index<4)makeNavigable(item,"Open "+["AI call records","bookings","guest inbox","properties"][index],()=>setActiveTab(targets[index]));});
  makeNavigable(roomAllocationPanel,"Open property inventory and room allocation",()=>setActiveTab("properties"));

  // Enhance only the legacy Console navigation inside its fragment. The production shell owns its visible rail and its title attributes.
  const sidebar = commandNav;
  if (sidebar) {
    sidebar.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      const label = button.getAttribute("aria-label") || button.getAttribute("title") || button.dataset.vTooltip || "";
      if (label && !isNativeConcierge) { button.dataset.vTooltip = label; button.removeAttribute("title"); }
    });
  }

  if (commandNav) {
    Array.from(commandNav.querySelectorAll("[data-desk-tab]")).forEach((node)=>{
      const item=node as HTMLElement;
      const activate = () => setActiveTab(item.dataset.deskTab || "command");
      node.addEventListener("click",activate);
      node.addEventListener("keydown",(event)=>{const key=event as KeyboardEvent;if(key.key==="Enter"||key.key===" "){key.preventDefault();activate();}});
    });
    const dropdown=root.querySelector("#ddm");
    dropdown?.querySelectorAll("[role=option]").forEach((option,index)=>option.addEventListener("click",()=>{
      if(index<5){const target=["command","calls","inbox","bookings","properties"][index];setActiveTab(target);}
      const menu=root.querySelector("#ddm") as HTMLElement|null;const trigger=root.querySelector("#ddb") as HTMLElement|null;if(menu)menu.hidden=true;if(trigger)trigger.setAttribute("aria-expanded","false");
    }));
    root.querySelector("#ddb")?.addEventListener("click",()=>{const menu=root.querySelector("#ddm") as HTMLElement|null;const trigger=root.querySelector("#ddb") as HTMLElement|null;if(menu){menu.hidden=!menu.hidden;trigger?.setAttribute("aria-expanded",String(!menu.hidden));}});
  }

  const syncHashRoute = () => {
    const key = (window.location.hash || "").slice(1).split("/")[0];
    const routes: Record<string, string> = { calls: "calls", guests: "inbox", inbox: "inbox", bookings: "bookings", properties: "properties", whatsapp: "whatsapp", sms: "sms", settings: "settings", delivery: "delivery", frontdesk: "frontdesk", checkin: "checkin", checkout: "checkout", receipts: "receipts" };
    const target = routes[key];
    if (target) setActiveTab(target);
  };
  window.addEventListener("hashchange", syncHashRoute);
  syncHashRoute();

  const safeText = (tag: string, value: unknown, className = "") => { const node = document.createElement(tag); node.textContent = String(value ?? ""); if (className) node.className = className; return node; };
  const initials = (value: string) => value.trim().split(/\\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()||"").join("") || "VC";
  const emptyRow = (message: string, detail: string) => { const row = safeText("div","", "row"); const copy = safeText("div","", "t"); copy.append(safeText("b",message),safeText("small",detail)); row.append(copy); return row; };
  const renderConciergeDashboard = (activeCalls: Row[], pendingReservations: Row[], recent: Row[], attentionEvents: Row[], rooms: Row[], reservations: Row[], todayCalls: Row[] = []) => {
    const lines = root!.querySelector("#lines") as HTMLElement;
    const needs = root!.querySelector("#need") as HTMLElement;
    const records = root!.querySelector("#recs") as HTMLElement;
    const arrivals = root!.querySelector("#arrivals") as HTMLElement;
    const lineCount=root!.querySelector("#ln");if(lineCount)lineCount.textContent=activeCalls.length+" active";
    const heroChip=root!.querySelector("#chip");if(heroChip)heroChip.textContent=activeCalls.length?"LIVE CALL":"DESK READY";
    const heroTitle=root!.querySelector("#h1");if(heroTitle)heroTitle.textContent=activeCalls.length?"Reception is handling":"Your desk is ready";
    const heroSubtitle=root!.querySelector("#h2");if(heroSubtitle)heroSubtitle.textContent=activeCalls.length?"a guest call":"for your guests";
    const heroCaption=root!.querySelector("#mt");if(heroCaption)heroCaption.textContent=activeCalls.length?"Live call activity is being read from your workspace.":"Live activity will appear here when your first call is recorded.";
    const heroTimer=root!.querySelector("#tn");if(heroTimer)heroTimer.textContent="";
    const heroTimerLabel=root!.querySelector("#tl");if(heroTimerLabel)heroTimerLabel.textContent=activeCalls.length?activeCalls.length+" call(s) in progress":"No calls in progress";
    const needCount=root!.querySelector("#nn");if(needCount)needCount.textContent=(pendingReservations.length+attentionEvents.length)+" open";
    const liveHero=root!.querySelector("#liveN");if(liveHero)liveHero.textContent=String(activeCalls.length);
    const needHero=root!.querySelector("#needN");if(needHero)needHero.textContent=String(pendingReservations.length+attentionEvents.length);
    if (lines) {
      lines.replaceChildren();
      if (!activeCalls.length) lines.append(emptyRow("No active calls","Live call records will appear here"));
      activeCalls.slice(0,3).forEach(call=>{ const row=safeText("div","","row"); const avatar=safeText("div",initials(String(call.guest_name||call.caller_e164||"Guest")),"av"); const copy=safeText("div","","t"); const title=safeText("b",call.guest_name||call.caller_e164||"Unknown caller"); const detail=safeText("small",String(call.status||"").replaceAll("_"," ")+" · "+formatDate(call.started_at)); copy.append(title,detail); const state=safeText("span",String(call.status||"Live").replaceAll("_"," "),"tag"); row.append(avatar,copy,state); makeNavigable(row,"Open call record",()=>{selectedCallId=String(call.id||"");setActiveTab("calls");}); lines.append(row); });
    }
    if (needs) {
      needs.replaceChildren();
      const items=[...pendingReservations.map(item=>({kind:"Reservation request",title:item.confirmation_code||"Pending reservation",detail:formatDate(item.arrival_date)+" · "+String(item.status||"pending"),id:item.id,tab:"bookings"})),...attentionEvents.slice(0,3).map(item=>({kind:"Needs attention",title:item.summary||item.event_type||"Review required",detail:formatDate(item.created_at),id:item.entity_id,tab:item.entity_type==="guest"?"inbox":item.entity_type==="call"?"calls":"bookings"}))].slice(0,5);
      if(!items.length) needs.append(emptyRow("Nothing needs your attention","New requests and escalations will appear here"));
      items.forEach(item=>{const row=safeText("div","","row");const copy=safeText("div","","t");copy.append(safeText("b",item.title),safeText("small",item.kind+" · "+item.detail));row.append(copy,safeText("span",item.kind,"tag"));makeNavigable(row,"Open "+item.kind,()=>{if(item.tab==="bookings")selectedReservationId=String(item.id||"");if(item.tab==="inbox")selectedGuestId=String(item.id||"");if(item.tab==="calls")selectedCallId=String(item.id||"");setActiveTab(item.tab);});needs.append(row);});
    }
    if (records) {
      records.replaceChildren();
      if(!recent.length) records.append(emptyRow("No call records yet","Completed and missed calls will appear here"));
      recent.slice(0,4).forEach(call=>{const row=safeText("div","","row");const copy=safeText("div","","t");copy.append(safeText("b",call.guest_name||call.caller_e164||"Unknown caller"),safeText("small",formatDate(call.started_at)+" · "+String(call.summary||call.outcome||call.status||"Call record")));row.append(safeText("div",initials(String(call.guest_name||"Guest")),"av q"),copy,safeText("span",String(call.status||"recorded").replaceAll("_"," "),"tag"));makeNavigable(row,"Open call record",()=>{selectedCallId=String(call.id||"");setActiveTab("calls");});records.append(row);});
    }
    if (arrivals) {
      arrivals.replaceChildren();
      const today=new Date(); const todayRows=reservations.filter(item=>item.arrival_date&&new Date(item.arrival_date+"T00:00:00").toDateString()===today.toDateString()).slice(0,4);
      if(!todayRows.length) arrivals.append(emptyRow("No arrivals scheduled today","Confirmed guest arrivals will appear here"));
      todayRows.forEach(item=>{const card=safeText("div","","ar");card.append(safeText("span",String(item.status||"Scheduled"),"tag"),safeText("div",String(item.confirmation_code||"Arrival"),"h"),safeText("b","Guest arrival"),safeText("small",String(item.arrival_date||"")+" · "+String(item.status||"")));makeNavigable(card,"Open arrival booking",()=>{selectedReservationId=String(item.id||"");setActiveTab("bookings");});arrivals.append(card);});
    }
    const totalRooms=rooms.length;
    const today=new Date();
    const occupiedIds=new Set(reservations.filter(item=>item.room_id&&["confirmed","checked_in","in_house","occupied"].includes(String(item.status||"").toLowerCase())&&item.arrival_date&&new Date(item.arrival_date+"T00:00:00")<=today&&(!item.departure_date||new Date(item.departure_date+"T00:00:00")>today)).map(item=>String(item.room_id)));
    const occupied=rooms.filter(room=>String(room.status||"").toLowerCase()==="occupied"||occupiedIds.has(String(room.id))).length;
    const rate=totalRooms?Math.round(occupied/totalRooms*100):0;
    const rateNode=root!.querySelector("#occupancy-rate"); if(rateNode)rateNode.textContent=totalRooms?rate+"%":"—";
    const roomsNode=root!.querySelector("#occupancy-rooms");if(roomsNode)roomsNode.textContent=totalRooms?occupied+"/"+totalRooms:"—";
    const arrivalsNode=root!.querySelector("#occupancy-arrivals");if(arrivalsNode)arrivalsNode.textContent=String(arrivals?reservations.filter(item=>item.arrival_date&&new Date(item.arrival_date+"T00:00:00").toDateString()===today.toDateString()).length:0);
    const adrNode=root!.querySelector("#occupancy-adr");if(adrNode)adrNode.textContent="—";
    const arc=root!.querySelector("#ga") as SVGElement|null;if(arc)arc.setAttribute("stroke-dashoffset",String(totalRooms?264*(1-rate/100):264));
    const chart=root!.querySelector("#chart") as HTMLElement;
    if(chart){chart.replaceChildren();const counts=Array.from({length:13},(_,index)=>todayCalls.filter(call=>call.started_at&&new Date(call.started_at).getHours()===index+6).length);const max=Math.max(1,...counts);const bars=safeText("div","","concierge-bars");counts.forEach((count,index)=>{const bar=safeText("div","","concierge-bar-wrap");const fill=safeText("span","","concierge-bar");fill.style.height=Math.max(3,count/max*100)+"%";fill.title=(index+6)+":00 · "+count+" calls";bar.append(fill,safeText("small",String(index+6)+":00"));bars.append(bar);});chart.append(bars);const countLabel=root!.querySelector("#cvn");if(countLabel)countLabel.textContent=String(todayCalls.length)+" calls";}
  };
  async function refreshDesk() {
    if (!activeOrgId || (window as any).__vellaraBusinessType !== "hotel") return;
    const orgId = activeOrgId;
    const pagesApi=(window as any).VP;
    if (isNativeConcierge && activeTab !== "command" && pagesApi) pagesApi.setState(activeTab === "inbox" ? "guests" : activeTab,"loading","Loading live workspace records…");
    const [calls, bookings, allBookings, numbers, channels, events, rooms, allocationReservations, recentCalls, allCalls, guests, guestReservations, workspaceReservations, todayCalls, receptionistInstances] = await Promise.all([
      db.from("calls").select("id,guest_name,caller_e164,called_e164,direction,status,started_at,answered_at,ended_at,duration_seconds,summary,outcome").eq("organization_id", orgId).in("status", ["queued","ringing", "in_progress"]).order("started_at", { ascending: false }).limit(5),
      db.from("reservations").select("id,status,arrival_date,departure_date,created_at,confirmation_code").eq("organization_id", orgId).in("status", ["inquiry", "pending"]).order("created_at", { ascending: false }).limit(5),
      db.from("reservations").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
      db.from("organization_phone_numbers").select("id,label,phone_e164,status,verification_status,created_at").eq("organization_id", orgId).order("created_at", { ascending: true }).limit(10),
      db.from("phone_number_channels").select("phone_number_id,channel,status,connected_at").eq("organization_id", orgId),
      db.from("activity_events").select("id,event_type,summary,entity_type,entity_id,created_at,metadata").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(40),
      db.from("rooms").select("id,property_id,room_type_id,room_number,room_type,status,nightly_rate_minor,currency,capacity").eq("organization_id", orgId).order("room_number", { ascending: true }),
      db.from("reservations").select("id,property_id,room_id,status,arrival_date,departure_date,confirmation_code,guest_id,created_at,total_amount_minor,currency").eq("organization_id", orgId).limit(250),
      db.from("calls").select("id,guest_name,caller_e164,called_e164,direction,status,started_at,answered_at,ended_at,duration_seconds,summary,outcome").eq("organization_id", orgId).in("status", ["completed","missed","transferred","failed"]).order("started_at", { ascending: false }).limit(1),
      db.from("calls").select("id,guest_name,caller_e164,called_e164,direction,status,started_at,answered_at,ended_at,duration_seconds,summary,outcome").eq("organization_id", orgId).order("started_at", { ascending: false }).limit(100),
      db.from("guests").select("id,guest_code,full_name,phone_e164,email,notes,tags,source,last_seen_at,created_at,updated_at").eq("organization_id", orgId).order("last_seen_at", { ascending: false, nullsFirst: false }).limit(200),
      db.from("reservations").select("id,guest_id,confirmation_code,status,arrival_date,departure_date,created_at").eq("organization_id", orgId).not("guest_id","is",null).order("created_at", { ascending: false }).limit(250),
      db.from("reservations").select("id,guest_id,room_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,total_amount_minor,currency,special_requests,created_at,updated_at").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(500),
      db.from("calls").select("id,started_at,status").eq("organization_id",orgId).gte("started_at",new Date(new Date().toISOString().slice(0,10)+"T00:00:00Z").toISOString()).lt("started_at",new Date(Date.parse(new Date().toISOString().slice(0,10)+"T00:00:00Z")+86400000).toISOString()).order("started_at",{ascending:true}),
      db.from("receptionist_instances").select("id,display_name,status,greeting,language_code,timezone,configuration").eq("organization_id",orgId).order("created_at",{ascending:true}).limit(1)
    ]);
    for (const result of [calls, bookings, allBookings, numbers, channels, events, rooms, allocationReservations, recentCalls, allCalls, guests, guestReservations, workspaceReservations, todayCalls, receptionistInstances]) {
      if (result.error) throw result.error;
    }

    allCallRows = allCalls.data || [];
    allGuestRows = guests.data || [];
    guestReservationRows = guestReservations.data || [];
    allReservationRows = workspaceReservations.data || [];
    allRoomRows = rooms.data || [];
    allPropertyRows = [];
    allPropertyMedia = [];
    propertyMediaAvailable = false;
    propertyLoadError = false;
    try {
      const propertyResult = await db.from("properties").select("id,organization_id,vertical,property_type,listing_type,nightly_price_minor,guest_capacity,bedrooms,bathrooms,size_sqm,amenities,is_available,status,name,address_line_1,city,region,country_code,created_at").eq("organization_id",orgId).eq("status","active").order("created_at",{ascending:true});
      if (!propertyResult.error) allPropertyRows = propertyResult.data || []; else propertyLoadError = true;
    } catch (propertyError) { propertyLoadError = true; console.warn("VELLARA property context is not available yet.",propertyError); }
    try {
      const roomPropertyResult = await db.from("rooms").select("id,property_id").eq("organization_id",orgId);
      if (!roomPropertyResult.error) {
        const roomPropertyRows:Row[] = roomPropertyResult.data || [];
        allRoomRows = allRoomRows.map(room=>({...room,property_id:room.property_id||roomPropertyRows.find(row=>row.id===room.id)?.property_id}));
      } else if (allPropertyRows.length === 1) {
        allRoomRows = allRoomRows.map(room => ({...room,property_id:room.property_id||allPropertyRows[0].id}));
      }
    } catch (roomPropertyError) {
      if (allPropertyRows.length === 1) allRoomRows = allRoomRows.map(room => ({...room,property_id:room.property_id||allPropertyRows[0].id}));
      console.warn("VELLARA room-to-property links are not available yet.",roomPropertyError);
    }
    try {
      const mediaResult = await db.from("property_media").select("id,organization_id,property_id,room_id,real_estate_unit_id,storage_path,mime_type,file_size_bytes,alt_text,display_order,is_cover,created_at").eq("organization_id",orgId).order("display_order",{ascending:true});
      if (!mediaResult.error) { allPropertyMedia = mediaResult.data || []; propertyMediaAvailable = true; }
      else console.warn("VELLARA property photo metadata is not available yet.",mediaResult.error);
    } catch (mediaError) { console.warn("VELLARA property photo metadata is not available yet.",mediaError); }
    let allPaymentRows: Row[] = [];
    let paymentStatusAvailable = false;
    try {
      const [paymentResult, folioResult] = await Promise.all([
        db.from("payments").select("id,folio_id,method,status,amount,created_at").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(500),
        db.from("folios").select("id,stay_id,currency").eq("organization_id", orgId).limit(500)
      ]);
      if (paymentResult.error) throw paymentResult.error;
      if (folioResult.error) throw folioResult.error;
      const folioById = new Map<string, Row>((folioResult.data || []).map((folio: Row) => [String(folio.id), folio]));
      allPaymentRows = (paymentResult.data || []).map((payment: Row) => ({ ...payment, stay_id: folioById.get(String(payment.folio_id))?.stay_id || "", currency: folioById.get(String(payment.folio_id))?.currency || "" }));
      paymentStatusAvailable = (paymentResult.data || []).length < 500 && (folioResult.data || []).length < 500 && allReservationRows.length < 500;
    } catch (paymentError) {
      console.warn("VELLARA payment status is not available for desk summaries.", paymentError);
    }
    if (activeTab !== "command" && !isNativeConcierge) {
      if (activeTab === "calls") renderCallWorkspace(allCallRows);
      if (activeTab === "inbox") renderGuestWorkspace();
      if (activeTab === "bookings") renderBookingsWorkspace();
      if (activeTab === "properties") renderPropertiesWorkspace();
    }
    const callRows: Row[] = calls.data || [];
    callExperience.render(callRows, allCallRows);
    const numberRows: Row[] = numbers.data || [];
    const channelRows: Row[] = channels.data || [];
    const lineMetric=root!.querySelector("#laneN");if(lineMetric)lineMetric.textContent=String(numberRows.length);
    const eventRows: Row[] = events.data || [];
    const humanEvents = eventRows.filter((event: Row) => /^(human_required|handoff_requested|manual_review_required|escalation_created)$/i.test(String(event.event_type || "")));
    const todayCallRows: Row[] = todayCalls.data || [];
    activeReceptionist = receptionistInstances.data?.[0] || null;
    (window as any).__vellaraSaveOwnerSettings = async (values: { greeting: string; language_code: string }) => {
      if (!activeOrgId || !activeReceptionist?.id) throw new Error("No receptionist settings record is available to save.");
      const saved = await db.from("receptionist_instances")
        .update({ greeting: values.greeting, language_code: values.language_code, updated_at: new Date().toISOString() })
        .eq("organization_id", activeOrgId).eq("id", activeReceptionist.id)
        .select("id,display_name,status,greeting,language_code,timezone,configuration").single();
      if (saved.error) throw saved.error;
      activeReceptionist = saved.data;
    };
    if (isNativeConcierge && (window as any).VP) {
      const vp = (window as any).VP;
      const shortMoney = (minor: number) => Number.isFinite(minor) ? (minor / 100).toLocaleString("en-GH", { maximumFractionDigits: 0 }) : "0";
      const dateLabel = (value: string) => value ? new Date(value + (value.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-GH", { day: "numeric", month: "short" }) : "—";
      const timeLabel = (value: string) => value ? new Date(value).toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" }) : "—";
      const todayDate = new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Accra"});
      // The supplied Desk prototype shows a rolling seven-day calendar beginning today.
      const weekStart = new Date(todayDate + "T00:00:00Z");
      const dayMs = 86400000;
      const days = Array.from({length:7},(_,i)=>{const d=new Date(weekStart.getTime()+i*dayMs);return {date:d.toISOString().slice(0,10),label:d.toLocaleDateString("en-GH",{weekday:"short",day:"numeric",timeZone:"UTC"})};});
      const reservationsForGuest = (guestId:string) => allReservationRows.filter(row=>row.guest_id===guestId);
      const pageCalls = allCallRows.map(row=>{
        const status=String(row.status||"unknown").toLowerCase();
        const missed=["missed","no_answer","failed"].includes(status);
        const summary=String(row.summary||row.outcome||"No call summary was saved.");
        const duration=Number(row.duration_seconds||0);
        const durationLabel=duration?String(Math.floor(duration/60))+":"+String(duration%60).padStart(2,"0"):"—";
        const startedAt=String(row.started_at||"");
        const dateLabel=startedAt?new Date(startedAt).toLocaleDateString("en-GH",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Accra"}):"—";
        return {id:String(row.id||""),status,direction:String(row.direction||"unknown"),startedAt, date:dateLabel,t:timeLabel(row.started_at),n:String(row.guest_name||row.caller_e164||"Unknown caller"),phone:String(row.caller_e164||row.called_e164||"Number unavailable"),i:summary,d:durationLabel,durationSeconds:duration,by:missed?"x":"g",o:String(row.outcome||"Not recorded")};
      });
      const pageGuests = allGuestRows.map(guest=>{
        const reservations=reservationsForGuest(String(guest.id));
        const spend=reservations.reduce((sum,row)=>sum+Number(row.total_amount_minor||0),0);
        const tags=Array.isArray(guest.tags)?guest.tags.map(String):[];
        const isVip=tags.some(tag=>/vip/i.test(tag));
        const kind=isVip?"vip":reservations.length>1?"ret":"new";
        const history=reservations.slice(0,8).map(row=>[dateLabel(row.arrival_date||row.created_at),String(row.status||"Reservation").replaceAll("_"," ")+" · "+String(row.confirmation_code||"Reservation")]);
        return {id:String(guest.id||""),guestCode:String(guest.guest_code||""),n:String(guest.full_name||guest.phone_e164||"Guest"),phone:String(guest.phone_e164||""),email:String(guest.email||""),notes:String(guest.notes||""),source:String(guest.source||"owner_desk"),lastSeen:guest.last_seen_at?timeLabel(guest.last_seen_at):"No recent activity",g:kind,s:reservations.length,sp:shortMoney(spend),avg:reservations.length?shortMoney(spend/reservations.length):"—",currency:reservations[0]?.currency||"GHS",l:guest.last_seen_at?timeLabel(guest.last_seen_at):"No recent activity",like:tags,h:history};
      });
      const pageRooms = allRoomRows.map(room=>{
        const bookingsForRoom=allReservationRows.filter(row=>row.room_id===room.id).map(row=>{
          const status=String(row.status||"").toLowerCase();
          if(["canceled","cancelled","checked_out","no_show","inquiry"].includes(status))return null;
          const arrival=new Date(String(row.arrival_date||"").slice(0,10)+"T00:00:00Z");
          const departure=new Date(String(row.departure_date||"").slice(0,10)+"T00:00:00Z");
          if(!Number.isFinite(arrival.getTime())||!Number.isFinite(departure.getTime())||departure.getTime()<=arrival.getTime())return null;
          const start=Math.max(0,Math.floor((arrival.getTime()-weekStart.getTime())/dayMs));
          const end=Math.min(7,Math.ceil((departure.getTime()-weekStart.getTime())/dayMs));
          if(end<=start||start>=7)return null;
          const guest=allGuestRows.find(item=>item.id===row.guest_id);
          const label=guest?.full_name||row.confirmation_code||"Reserved";
          const pending=/payment/i.test(String(row.status||""));
          return [String(label),start,end,pending?"p":"",String(row.id||"")];
        }).filter(Boolean);
        return [String(room.room_number||room.room_type||"Room"),bookingsForRoom];
      });
      const pendingReservations=allReservationRows.filter(row=>/payment/i.test(String(row.status||"")));
      const pageAttention=pendingReservations.slice(0,8).map(row=>{
        const guest=allGuestRows.find(item=>item.id===row.guest_id);
        return ["p",String(guest?.full_name||row.confirmation_code||"Reservation"),String(row.status||"").replaceAll("_"," ")+" · "+dateLabel(row.arrival_date),String(row.id||"")];
      });
      const pageProperties=allPropertyRows.map(property=>{
        const roomsForProperty=allRoomRows.filter(room=>room.property_id===property.id);
        const propertyReservations=allReservationRows.filter(row=>row.property_id===property.id||roomsForProperty.some(room=>room.id===row.room_id));
        const occupancyForDay=(date:string)=>roomsForProperty.filter(room=>propertyReservations.some(row=>row.room_id===room.id&&["confirmed","checked_in"].includes(String(row.status||"").toLowerCase())&&String(row.arrival_date||"")<=date&&String(row.departure_date||"")>date)).length;
        const occupancy=roomsForProperty.length?Math.round(occupancyForDay(todayDate)/roomsForProperty.length*100):0;
        const address=[property.city,property.region].filter(Boolean).join(" · ")||property.address_line_1||"Address not recorded";
        const trend=days.map(day=>roomsForProperty.length?Math.round(occupancyForDay(day.date)/roomsForProperty.length*10):0);
        const coverPhoto=allPropertyMedia.filter(item=>item.property_id===property.id&&item.room_id==null&&item.real_estate_unit_id==null).sort((a,b)=>Number(Boolean(b.is_cover))-Number(Boolean(a.is_cover))||Number(a.display_order||0)-Number(b.display_order||0))[0];
        // Reservation totals are not proof of payment. Until paid payment records are joined by folio/property, revenue and ADR stay explicitly untracked.
        return [String(property.name||"Property"),address+" · "+roomsForProperty.length+" rooms",occupancy,"Not tracked","Not tracked",trend,"Not tracked",null,null,String(property.id||""),String(coverPhoto?.storage_path||"")];
      });
      const todayCount=todayCallRows.length;
      const missedCount=todayCallRows.filter(row=>["missed","no_answer","failed"].includes(String(row.status||"").toLowerCase())).length;
      const pickupSamples=allCallRows.filter(row=>row.started_at&&row.answered_at).map(row=>(new Date(row.answered_at).getTime()-new Date(row.started_at).getTime())/1000).filter(value=>value>=0);
      const avgPickup=pickupSamples.length?(pickupSamples.reduce((sum,value)=>sum+value,0)/pickupSamples.length).toFixed(1)+"s":"—";
      const guestIds=new Set(allReservationRows.map(row=>row.guest_id).filter(Boolean));
      const returningGuests=pageGuests.filter(guest=>guest.g==="ret").length;
      const occupiedNow=allRoomRows.filter(room=>allReservationRows.some(row=>row.room_id===room.id&&["confirmed","checked_in"].includes(String(row.status||"").toLowerCase())&&String(row.arrival_date||"")<=todayDate&&String(row.departure_date||"")>todayDate)).length;
      const awaitingPayment=pendingReservations.length;
      let businessDisplayName = "";
      try {
        const businessProfile = await db.from("business_profiles").select("display_name").eq("organization_id", orgId).maybeSingle();
        if (!businessProfile.error) businessDisplayName = String(businessProfile.data?.display_name || "");
        else console.warn("VELLARA business display name is not available for Settings.", businessProfile.error);
      } catch (profileError) { console.warn("VELLARA business display name is not available for Settings.", profileError); }
      const callsTrendForPages = days.map(day => allCallRows.filter(row => String(row.started_at || "").slice(0, 10) === day.date).length);
      const guestsTrendForPages = days.map(day => allGuestRows.filter(row => String(row.created_at || "").slice(0, 10) === day.date).length);
      const occupancyTrendForPages = days.map(day => {
        const occupiedOnDay = allRoomRows.filter(room => allReservationRows.some(row =>
          row.room_id === room.id &&
          ["confirmed", "checked_in", "in_house", "occupied"].includes(String(row.status || "").toLowerCase()) &&
          String(row.arrival_date || "") <= day.date &&
          String(row.departure_date || "") > day.date
        )).length;
        return allRoomRows.length ? Math.round(occupiedOnDay / allRoomRows.length * 100) : 0;
      });
      const pageData: Row = {
        workspaceReady: true, workspaceId: orgId, paymentStatusAvailable, payments: allPaymentRows, roomRows: allRoomRows,
        kpi:{
          calls:[["Calls today",String(todayCount),"Saved call records",callsTrendForPages],["Answered by AI","—","Not tracked in call records",[]],["Avg pickup",avgPickup,pickupSamples.length?"From recorded answer timestamps":"Not tracked",[]],["Missed",String(missedCount),"Missed / failed records",[]]],
          guests:[["Guests",String(allGuestRows.length),"Saved profiles",guestsTrendForPages],["VIP",String(pageGuests.filter(guest=>guest.g==="vip").length),"Based on saved guest tags",[]],["Return rate",guestIds.size?String(Math.round(returningGuests/guestIds.size*100))+"%":"—","Derived from linked reservations",[]],["Guest spend","Not tracked","Paid payment totals are not available in this view",[]]],
          bookings:[["Revenue this week","Not tracked","Paid payment totals are not available in this view",[]],["Occupancy",allRoomRows.length?String(Math.round(occupiedNow/allRoomRows.length*100))+"%":"—","From room and reservation dates",occupancyTrendForPages],["Booked by AI","—","Booking source is not recorded",[]],["Awaiting payment",String(awaitingPayment),"Reservations marked for payment",[]]]
        },
        calls:pageCalls,guests:pageGuests,rooms:pageRooms,reservations:allReservationRows.map(row=>({...row,id:String(row.id||""),guest_id:String(row.guest_id||""),confirmation_code:String(row.confirmation_code||""),status:String(row.status||""),arrival_date:String(row.arrival_date||""),departure_date:String(row.departure_date||""),total_amount_minor:row.total_amount_minor==null?null:Number(row.total_amount_minor),currency:String(row.currency||"GHS"),guest_name:String(allGuestRows.find(guest=>guest.id===row.guest_id)?.full_name||"Guest details unavailable"),room_number:String(allRoomRows.find(room=>room.id===row.room_id)?.room_number||"Room not allocated")})),attn:pageAttention,props:pageProperties,days,settings:{id:String(activeReceptionist?.id||""),display_name:String(activeReceptionist?.display_name||""),status:String(activeReceptionist?.status||""),business_display_name:businessDisplayName,line_label:String(numberRows[0]?.label||numberRows[0]?.phone_e164||""),greeting:String(activeReceptionist?.greeting||""),language_code:String(activeReceptionist?.language_code||"en")}
      };
      updateVellaraDesk({ data: pageData });
      const states:Record<string,[string,string]>={calls:["",""],guests:["",""],bookings:["",""],properties:[propertyLoadError?"error":allPropertyRows.length?"":"empty",propertyLoadError?"Property records could not be loaded. Check workspace access and refresh.":"No active hospitality properties have been saved yet."],settings:["",""]};
      Object.entries(states).forEach(([key,value])=>vp.setState(key,value[0]||null,value[1]));
    }
    if (!isNativeConcierge) renderConciergeDashboard(callRows, bookings.data || [], allCalls.data || [], humanEvents, rooms.data || [], workspaceReservations.data || [], todayCallRows);
    setMetric(0, String(todayCallRows.length), "Calls today");
    setMetric(1, "—", "Answered by AI");
    setMetric(2, "—", "Booked via calls");
    setMetric(3, "—", "Avg pickup");
    const workspaceName=root!.querySelector("[data-workspace-name]");if(workspaceName)workspaceName.textContent=String((window as any).__vellaraWorkspaceName||"Your workspace");
    const topWorkspaceName=root!.querySelector(".top h2");if(topWorkspaceName)topWorkspaceName.textContent=String((window as any).__vellaraWorkspaceName||"Your workspace");
    const status=root!.querySelector("#workspace-status");if(status)status.lastChild!.textContent="Workspace connected";

    const reservationRows: Row[] = bookings.data || [];
    const needs: HTMLElement[] = [
      reservationCard(reservationRows[0]),
      needsHumanCard(humanEvents[0]),
      paymentCard(allPaymentRows, paymentStatusAvailable)
    ];

    const liveCalls: Row[] = callRows;
    const live: HTMLElement[] = [];
    for (let index = 0; index < 2; index++) {
      const number = numberRows[index];
      const numberChannels = number ? channelRows.filter((x: Row) => x.phone_number_id === number.id) : [];
      const call = liveCalls[index];
      live.push(lineCard(index, number, call, numberChannels));
    }

    const backgroundEvents = eventRows.filter((event: Row) => !/^(human_required|handoff_requested|manual_review_required|escalation_created)$/i.test(String(event.event_type || "")));
    live.push(backgroundCard(backgroundEvents));
    
    mount(needs, live);
    const todayKey = new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Accra"});
    const pickupValues = allCallRows
      .filter(row => row.started_at && row.answered_at)
      .map(row => (Date.parse(row.answered_at) - Date.parse(row.started_at)) / 1000)
      .filter(value => Number.isFinite(value) && value >= 0);
    const pickupAverage = pickupValues.length
      ? (pickupValues.reduce((sum, value) => sum + value, 0) / pickupValues.length).toFixed(1) + "s"
      : "—";
    const occupiedRoomIds = new Set(allReservationRows
      .filter(row => {
        const status = String(row.status || "").toLowerCase();
        return row.room_id && (
          ["checked_in", "in_house", "occupied"].includes(status) ||
          (status === "confirmed" && String(row.arrival_date || "") <= todayKey &&
            (!row.departure_date || String(row.departure_date) > todayKey))
        );
      })
      .map(row => String(row.room_id)));
    const occupiedCount = allRoomRows.filter(room =>
      String(room.status || "").toLowerCase() === "occupied" || occupiedRoomIds.has(String(room.id))
    ).length;
    const todayArrivals = allReservationRows.filter(row => String(row.arrival_date || "") === todayKey && !["canceled","cancelled","no_show","checked_out","rejected","inquiry"].includes(String(row.status||"").toLowerCase()));
    const inHouseArrivals = allReservationRows.filter(row => {
      const status = String(row.status || "").toLowerCase();
      // A checked-in stay remains in-house until an actual check-out changes its status.
      return ["checked_in","in_house","occupied"].includes(status) &&
        String(row.arrival_date || "") <= todayKey;
    });
    const inHouseIds = new Set(inHouseArrivals.map(row => String(row.id || "")));
    const arrivalDisplayRows = [...inHouseArrivals, ...todayArrivals.filter(row => !inHouseIds.has(String(row.id || "")))].slice(0, 4);
    const hourVolume = Array.from({ length: 24 }, (_, index) =>
      todayCallRows.filter(row => row.started_at && new Date(row.started_at).getUTCHours() === index).length
    );
    const recentDays = Array.from({ length: 7 }, (_, index) => {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - (6 - index));
      return day.toISOString().slice(0, 10);
    });
    const dailyCallTrend = recentDays.map(day => allCallRows.filter(row => String(row.started_at || "").slice(0, 10) === day).length);
    const dailyGuestTrend = recentDays.map(day => allGuestRows.filter(row => String(row.created_at || "").slice(0, 10) === day).length);
    const dailyBookingTrend = recentDays.map(day => allReservationRows.filter(row => String(row.created_at || "").slice(0, 10) === day).length);
    const dailyPickupTrend = recentDays.map(day => {
      const samples = allCallRows.filter(row => String(row.started_at || "").slice(0, 10) === day && row.started_at && row.answered_at)
        .map(row => (Date.parse(row.answered_at) - Date.parse(row.started_at)) / 1000)
        .filter(value => Number.isFinite(value) && value >= 0);
      return samples.length ? samples.reduce((sum, value) => sum + value, 0) / samples.length : null;
    });
    const needRows = [
      ...reservationRows.map(row => ({
        id: String(row.id || ""), name: String(row.confirmation_code || "Reservation request"),
        detail: String(row.status || "pending").replaceAll("_", " ") + " · " + String(row.arrival_date || "Arrival date unavailable"),
        button: "Open booking", kind: "reservation"
      })),
      ...humanEvents.map(row => ({
        id: String(row.entity_id || ""), name: String(row.summary || row.event_type || "Needs review"),
        detail: String(row.entity_type || "Activity") + " · " + formatDate(row.created_at),
        button: "Review", kind: String(row.entity_type || "activity")
      }))
    ].filter(row => row.id);
    const arrivalRows = arrivalDisplayRows.map(row => {
      const status = String(row.status || "").toLowerCase();
      const isInHouse = inHouseIds.has(String(row.id || ""));
      const linkedPayments = allPaymentRows.filter(payment => String(payment.stay_id || "") === String(row.id || ""));
      const paidMinor = linkedPayments.filter(payment => String(payment.status || "").toLowerCase() === "paid")
        .reduce((n, payment) => n + Math.round(Number(payment.amount || 0) * 100), 0);
      const paymentNeedsCheck = paymentStatusAvailable && row.total_amount_minor != null && Number(row.total_amount_minor) > paidMinor;
      const hasPaidPayment = linkedPayments.some(payment => String(payment.status || "").toLowerCase() === "paid");
      const tag = isInHouse ? "In house"
        : paymentNeedsCheck || /payment/.test(status) ? "Check payment"
        : status === "confirmed" ? (hasPaidPayment ? "Arriving" : "Confirmed")
        : status === "pending" ? "Pending"
        : status ? status.replaceAll("_", " ") : "Status unavailable";
      const guest = allGuestRows.find(item => item.id === row.guest_id);
      const room = allRoomRows.find(item => item.id === row.room_id);
      const arrivalDate = String(row.arrival_date || "");
      const arrivalLabel = arrivalDate
        ? new Date(arrivalDate + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
        : "Today";
      const roomLabel = String(room?.room_type || room?.room_number || "Room not allocated");
      const request = String(row.special_requests || "").trim();
      const departureDate = String(row.departure_date || "");
      const overdueCheckout = isInHouse && departureDate && departureDate <= todayKey;
      const overdueLabel = overdueCheckout
        ? "Checkout overdue since " + new Date(departureDate + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
        : "";
      return {
        id: String(row.id || ""), tag, time: isInHouse ? "Since " + arrivalLabel : "Today",
        name: String(guest?.full_name || row.confirmation_code || "Guest arrival"),
        detail: [roomLabel, request, overdueLabel].filter(Boolean).join(" · ")
      };
    });
    updateVellaraDesk({
      kpis: {
        calls: String(todayCallRows.length),
        answered: "—",
        booked: "—",
        pickup: pickupAverage,
        trends: { calls: dailyCallTrend, guests: dailyGuestTrend, bookings: dailyBookingTrend, pickup: dailyPickupTrend }
      },
      occupancy: {
        rate: allRoomRows.length ? Math.round(occupiedCount / allRoomRows.length * 100) : null,
        rooms: allRoomRows.length ? occupiedCount + "/" + allRoomRows.length : "—",
        adr: "—",
        arrivals: String(arrivalRows.length)
      },
      volume: hourVolume,
      live: callRows.map(row => ({
        id: String(row.id || ""), name: String(row.guest_name || row.caller_e164 || "Unknown caller"),
        detail: String(row.status || "active").replaceAll("_", " ") + " · " + formatDate(row.started_at),
        tag: String(row.status || "active").replaceAll("_", " ")
      })),
      need: needRows,
      records: allCallRows.slice(0, 4).map(row => ({
        id: String(row.id || ""), name: String(row.guest_name || row.caller_e164 || "Unknown caller"),
        detail: formatDate(row.started_at) + " · " + String(row.summary || row.outcome || row.status || "Call record"),
        tag: String(row.status || "recorded").replaceAll("_", " ")
      })),
      arrivals: arrivalRows,
      store: {
        calls: allCallRows, guests: allGuestRows, reservations: allReservationRows,
        rooms: allRoomRows, properties: allPropertyRows, propertyMedia: allPropertyMedia, payments: allPaymentRows
      }
    });
    root!.querySelector(".vellara-runtime-error")?.remove();
    document.documentElement.classList.remove("vellara-auth-pending");
  }

  async function boot() {
    try {
      if (!db) { activeOrgId = ""; showNoSession(); return; }
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      if (!data.session?.user) {
        activeOrgId = "";
        showNoSession();
        return;
      }
      await loadWorkspace(data.session.user);
    } catch (error) {
      showConnectionError(error);
    }
  }

  document.addEventListener("vellara:action", (event: Event) => {
    const detail = (event as CustomEvent<{ action?: string; id?: string }>).detail || {};
    if (detail.action !== "need.open" || !detail.id) return;
    const id = String(detail.id);
    const reservation = allReservationRows.find(row => String(row.id) === id);
    if (reservation) {
      selectedReservationId = id;
      const openReservation = (window as any).VellaraOwnerPages?.openReservation;
      if (typeof openReservation === "function") {
        void openReservation(id).catch((error: unknown) => window.alert(error instanceof Error ? error.message : "Reservation could not be opened."));
      } else {
        (window as any).VP?.selectReservation?.(id);
        setActiveTab("bookings");
      }
      return;
    }
    const call = allCallRows.find(row => String(row.id) === id);
    if (call) { selectedCallId = id; (window as any).VP?.selectCall?.(id); setActiveTab("calls"); return; }
    const guest = allGuestRows.find(row => String(row.id) === id);
    if (guest) { selectedGuestId = id; (window as any).VP?.selectGuest?.(id); setActiveTab("inbox"); return; }
    setActiveTab("calls");
  });

  (window as any).__vellaraRefreshDesk = async () => { if (activeOrgId) await refreshDesk(); };

  // The original Concierge theme control owns theme persistence; do not attach a second toggle.
  void boot();
  if (db) {
  db.auth.onAuthStateChange((_event: string, session: any) => {
    if (session?.user) void loadWorkspace(session.user).catch(showConnectionError);
    else {
      activeOrgId = "";
      showNoSession();
    }
  });

  let smsInboxRefreshTimer: number | undefined;
  const scheduleSmsInboxRefresh = () => {
    window.clearTimeout(smsInboxRefreshTimer);
    smsInboxRefreshTimer = window.setTimeout(() => {
      if (activeTab === "sms" && !smsSendInProgress) void renderSmsConversationWorkspace();
    }, 250);
  };
  let liveRefreshTimer: number | undefined;
  const scheduleLiveRefresh = () => {
    window.clearTimeout(liveRefreshTimer);
    liveRefreshTimer = window.setTimeout(() => void refreshDesk(), 240);
  };
  db.channel("vellara-owner-desk-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "calls" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "reservations" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "activity_events" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "property_media" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "properties" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "folios" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "receipts" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "receipt_deliveries" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "guests" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "organization_phone_numbers" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "phone_number_channels" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_number_routes" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_instances" }, scheduleLiveRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_conversations" }, scheduleSmsInboxRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_conversation_messages" }, scheduleSmsInboxRefresh)
    .subscribe();
  }
}
