type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type DeskCommand = { tab: string; label: string };
type BookingTask = {
  step: "property" | "name" | "phone" | "arrival" | "departure" | "guests" | "room" | "payment" | "confirm";
  properties: any[];
  rooms: any[];
  propertyId: string;
  propertyName: string;
  name: string;
  phone: string;
  from: string;
  to: string;
  guests: number;
  roomId: string;
  roomLabel: string;
  method: "cash" | "later" | "";
};

export function mountGroqOwnerVoiceAssistant(hero: HTMLElement, summary: HTMLElement): void {
  if (hero.querySelector(".vellara-owner-voice")) return;

  const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const style = document.createElement("style");
  style.textContent = `
    .vellara-owner-voice{position:absolute;z-index:4;right:26px;top:22px;width:min(360px,calc(100% - 40px));color:var(--htx);font-family:inherit;pointer-events:none}
    .vellara-owner-voice-toggle{display:inline-flex;align-items:center;gap:8px;margin-bottom:8px;padding:8px 12px;border:1px solid var(--hbd);border-radius:999px;background:var(--hbg);color:var(--htx);font-family:inherit;font-size:11px;font-weight:700;line-height:1.2;cursor:pointer;pointer-events:auto;box-shadow:var(--hsh);transition:transform .18s ease,border-color .18s ease}
    .vellara-owner-voice-toggle:hover{transform:translateY(-2px);border-color:var(--hac)}
    .vellara-owner-voice-toggle:disabled{opacity:.6;cursor:wait}
    .vellara-owner-voice-panel{display:block;margin-top:0;padding:13px 15px;border:1px solid var(--hbd);border-radius:16px;background:var(--hbg);color:var(--htx);box-shadow:var(--hsh);backdrop-filter:blur(14px);pointer-events:auto}
    .vellara-owner-voice-status{font-size:10px;letter-spacing:.09em;text-transform:uppercase;color:var(--hac);font-weight:750}
    .vellara-owner-voice-transcript{margin-top:7px;color:var(--h70);font-size:11px;line-height:1.5;overflow-wrap:anywhere;max-height:58px;overflow:auto}
    .vellara-owner-voice-answer{margin-top:8px;color:var(--htx);font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;max-height:132px;overflow:auto}
    .vellara-owner-task{margin-top:9px;padding:11px 12px;border:1px solid var(--hac);border-radius:12px;background:var(--hchipbg);white-space:pre-wrap;font-size:11px;line-height:1.55;color:var(--htx)}
    .vellara-owner-task[hidden]{display:none}
    .vellara-owner-task-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:9px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--hac)}
    .vellara-owner-task-cancel{border:1px solid var(--hbd);border-radius:999px;background:transparent;color:var(--htx);padding:4px 8px;font:inherit;font-size:9px;cursor:pointer}
    .vellara-owner-voice-footnote{margin-top:8px;color:var(--h70);font-size:9px;line-height:1.45}
    .vellara-owner-voice[data-state="listening"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hdot);box-shadow:0 0 0 4px var(--hchipbg);vertical-align:1px}
    .vellara-owner-voice[data-state="thinking"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hac);vertical-align:1px}
    .vellara-owner-voice[data-state="speaking"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hdot);box-shadow:0 0 0 4px var(--hchipbg);vertical-align:1px}
    #hero[data-owner-assistant-state="listening"] #orb{animation:vellara-groq-listening 2.8s ease-in-out infinite;filter:drop-shadow(0 0 14px rgba(214,176,106,.34))}
    #hero[data-owner-assistant-state="thinking"] #orb{animation:vellara-groq-thinking .9s ease-in-out infinite;filter:brightness(1.12) drop-shadow(0 0 20px rgba(214,176,106,.5))}
    #hero[data-owner-assistant-state="speaking"] #orb{animation:vellara-groq-speaking .72s ease-in-out infinite;filter:brightness(1.2) drop-shadow(0 0 24px rgba(214,176,106,.62))}
    @keyframes vellara-groq-listening{0%,100%{transform:scale(1)}50%{transform:scale(1.025)}}
    @keyframes vellara-groq-thinking{0%,100%{transform:scale(.99)}50%{transform:scale(1.025)}}
    @keyframes vellara-groq-speaking{0%,100%{transform:scale(1)}50%{transform:scale(1.045)}}
    @media(max-width:760px){.vellara-owner-voice{right:14px;top:12px;width:min(310px,calc(100% - 28px))}.vellara-owner-voice-panel{padding:10px 12px}}
    @media(prefers-reduced-motion:reduce){.vellara-owner-voice *{animation:none!important;transition:none!important}}
  `;
  document.head.append(style);

  const host = document.createElement("section");
  host.className = "vellara-owner-voice";
  host.dataset.state = "idle";
  host.setAttribute("aria-label", "VELLARA voice assistant");

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "vellara-owner-voice-toggle";
  const toggleLabel = document.createElement("span");
  toggleLabel.textContent = "Enable VELLARA voice";
  toggle.append(toggleLabel);

  const panel = document.createElement("div");
  panel.className = "vellara-owner-voice-panel";
  const status = document.createElement("div");
  status.className = "vellara-owner-voice-status";
  status.setAttribute("aria-live", "polite");
  status.textContent = "VELLARA ready";
  const transcript = document.createElement("div");
  transcript.className = "vellara-owner-voice-transcript";
  transcript.textContent = Recognition
    ? "Select Enable once and allow microphone access. Then speak naturally. You do not need to say a wake phrase before every request."
    : "Voice input is not supported in this browser. Open the desk in the latest Chrome or Edge.";
  const taskPanel = document.createElement("div");
  taskPanel.className = "vellara-owner-task";
  taskPanel.hidden = true;
  const taskHead = document.createElement("div");
  taskHead.className = "vellara-owner-task-head";
  const taskHeadLabel = document.createElement("span");
  taskHeadLabel.textContent = "Guided task · New booking";
  const taskCancel = document.createElement("button");
  taskCancel.type = "button";
  taskCancel.className = "vellara-owner-task-cancel";
  taskCancel.textContent = "Cancel task";
  taskHead.append(taskHeadLabel, taskCancel);
  const taskBody = document.createElement("div");
  taskPanel.append(taskHead, taskBody);
  const answer = document.createElement("div");
  answer.className = "vellara-owner-voice-answer";
  const footnote = document.createElement("div");
  footnote.className = "vellara-owner-voice-footnote";
  footnote.textContent = "Groq handles VELLARA's reasoning and feminine Orpheus voice. Your browser handles microphone listening; no OpenAI API session is opened.";
  panel.append(status, transcript, taskPanel, answer, footnote);
  host.append(toggle, panel);
  hero.append(host);

  let recognition: SpeechRecognitionLike | null = null;
  let enabled = false;
  let engaged = false;
  let recognitionRunning = false;
  let processing = false;
  let pausedForCall = false;
  let restartTimer: number | null = null;
  let conversationId: string | null = null;
  let destroyed = false;
  let speechQueue: string[] = [];
  let speaking = false;
  let currentAudio: HTMLAudioElement | null = null;
  let currentAudioUrl: string | null = null;
  let playbackToken = 0;
  // Recognition is aborted during playback, then held off through the room's acoustic echo tail.
  let ignoreSpeechInputUntil = 0;
  let bookingTask: BookingTask | null = null;

  const activeCall = () => {
    const state = String(hero.dataset.callState || "");
    return Boolean(state && !["idle", "ended", "missed", "failed", "transferred"].includes(state));
  };

  const setState = (state: string, label: string) => {
    host.dataset.state = state;
    hero.dataset.ownerAssistantState = state;
    status.textContent = label;
    toggleLabel.textContent = enabled ? "Turn voice off" : "Enable VELLARA voice";
    toggle.setAttribute("aria-label", enabled ? "Turn VELLARA microphone off" : "Enable VELLARA microphone");
  };

  const storageKey = () => {
    let workspace = "active";
    try { workspace = localStorage.getItem("vellara.activeWorkspaceId") || "active"; } catch { /* storage is optional */ }
    return "vellara.ownerConversationId:" + workspace;
  };
  try { conversationId = localStorage.getItem(storageKey()); } catch { conversationId = null; }

  const saveConversation = (id: string | null) => {
    conversationId = id;
    try {
      if (id) localStorage.setItem(storageKey(), id);
      else localStorage.removeItem(storageKey());
    } catch { /* conversation persistence still works server-side */ }
  };

  const pickVoice = (): SpeechSynthesisVoice | null => {
    const voices = window.speechSynthesis?.getVoices?.() || [];
    const english = voices.filter((voice) => /^en([-_]|$)/i.test(voice.lang));
    const preferred = english.find((voice) => /female|samantha|aria|jenny|zira|susan|hazel|libby|google uk english female|google us english/i.test(voice.name));
    return preferred || english.find((voice) => /en-GB|en_GB/i.test(voice.lang)) || english[0] || voices[0] || null;
  };

  const finishSpeechPlayback = (token: number) => {
    if (token !== playbackToken || destroyed) return;
    speaking = false;
    ignoreSpeechInputUntil = Date.now() + 1300;
    if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
    currentAudio = null;
    if (speechQueue.length) {
      void speakNext();
    } else if (enabled && !processing) {
      setState("listening", engaged ? "VELLARA is listening" : "Say “Hey VELLARA”");
      scheduleRecognition(1300);
    }
  };

  const speakBrowserFallback = (text: string, token: number) => {
    if (token !== playbackToken || destroyed) return;
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || "en-GB";
    utterance.rate = 0.96;
    utterance.pitch = 1.08;
    utterance.volume = 1;
    utterance.onend = () => finishSpeechPlayback(token);
    utterance.onerror = () => finishSpeechPlayback(token);
    window.speechSynthesis.speak(utterance);
  };

  const speakNext = async () => {
    if (speaking || !speechQueue.length || destroyed) return;
    const text = speechQueue.shift() || "";
    if (!text) { void speakNext(); return; }
    speaking = true;
    const token = ++playbackToken;
    ignoreSpeechInputUntil = Number.POSITIVE_INFINITY;
    stopRecognition();
    setState("speaking", "VELLARA speaking");

    try {
      const adapter = (window as any).VellaraAdapter;
      const generated = await adapter?.assistant?.speak?.(text, "diana");
      if (token !== playbackToken || destroyed) return;
      if (!generated?.ok || typeof generated.audio_base64 !== "string") {
        speakBrowserFallback(text, token);
        return;
      }
      const binary = atob(generated.audio_base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: generated.mime_type || "audio/wav" });
      currentAudioUrl = URL.createObjectURL(blob);
      currentAudio = new Audio(currentAudioUrl);
      currentAudio.onended = () => finishSpeechPlayback(token);
      currentAudio.onerror = () => finishSpeechPlayback(token);
      await currentAudio.play();
    } catch (error) {
      if (token !== playbackToken || destroyed) return;
      console.warn("[VELLARA voice] Groq voice playback failed; using the installed browser voice.", error);
      try { speakBrowserFallback(text, token); }
      catch { finishSpeechPlayback(token); }
    }
  };

  const speak = (text: string) => {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    const chunks: string[] = [];
    let remaining = clean;
    while (remaining.length > 220) {
      let split = remaining.lastIndexOf(". ", 190);
      if (split < 80) split = remaining.lastIndexOf(", ", 190);
      if (split < 80) split = remaining.lastIndexOf(" ", 190);
      if (split < 1) split = 190;
      chunks.push(remaining.slice(0, split + (remaining[split] === "." ? 1 : 0)).trim());
      remaining = remaining.slice(split + 1).trim();
    }
    if (remaining) chunks.push(remaining);
    speechQueue.push(...chunks);
    speakNext();
  };

  const stopSpeech = () => {
    speechQueue = [];
    playbackToken++;
    speaking = false;
    ignoreSpeechInputUntil = Date.now() + 1300;
    try { currentAudio?.pause(); currentAudio && (currentAudio.src = ""); } catch { /* audio may already be idle */ }
    currentAudio = null;
    if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
    try { window.speechSynthesis?.cancel(); } catch { /* browser voice may already be idle */ }
  };

  const stopRecognition = () => {
    if (restartTimer !== null) {
      window.clearTimeout(restartTimer);
      restartTimer = null;
    }
    try { recognition?.abort(); } catch { /* recognition may already be stopped */ }
  };

  const scheduleRecognition = (delay = 180) => {
    delay = Math.max(delay, ignoreSpeechInputUntil - Date.now());
    if (!enabled || pausedForCall || activeCall() || speaking || processing || destroyed || !recognition) return;
    if (restartTimer !== null) window.clearTimeout(restartTimer);
    restartTimer = window.setTimeout(() => {
      restartTimer = null;
      if (!enabled || pausedForCall || activeCall() || speaking || processing || recognitionRunning) return;
      try { recognition?.start(); } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/already started/i.test(message)) {
          setState("paused", "Microphone needs attention");
          transcript.textContent = "The browser could not restart listening. Turn voice off and enable it again.";
        }
      }
    }, delay);
  };

  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
  const stopCommand = (value: string) => /^(?:hey )?vellara?\s+(?:please )?(?:stop listening|pause listening|go quiet|take a break|microphone off|turn (?:the )?microphone off|turn off (?:the )?(?:mic|microphone)|turn the mic off|mute (?:the )?microphone|go to sleep|sleep|that's all|thats all|we are done|we're done|i am done|i'm done|that is enough|that's enough|you can rest|goodbye|stop)$/.test(normalize(value))
    || /^(?:stop listening|pause listening|go quiet|take a break|microphone off|turn (?:the )?microphone off|turn off (?:the )?mic|mute (?:the )?microphone|go to sleep|sleep|that's all|thats all|we are done|we're done|goodbye|stop)$/.test(normalize(value));

  const deskCommand = (question: string): DeskCommand | null => {
    const value = normalize(question);
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(properties|property)\b/.test(value)) return { tab: "properties", label: "properties" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(bookings?|reservations?)\b/.test(value)) return { tab: "bookings", label: "bookings" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(guest inbox|inbox|guests?|guest profiles?)\b/.test(value)) return { tab: "inbox", label: "guest inbox" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(ai calls?|call records|calls|call history)\b/.test(value)) return { tab: "calls", label: "AI calls and records" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(knowledge|knowledge base|business knowledge|receptionist knowledge)\b/.test(value)) return { tab: "knowledge", label: "business knowledge" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(room allocation|room inventory|rooms?)\b/.test(value)) return { tab: "properties", label: "room inventory and allocation" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(arrivals?|check.?ins?)\b/.test(value)) return { tab: "bookings", label: "today's arrivals in bookings" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(desk|home|command center|main desk|dashboard)\b/.test(value)) return { tab: "command", label: "the main desk" };
    return null;
  };

  const performDeskOpen = (question: string): string | null => {
    const match = normalize(question).match(/^(?:please\\s+)?(?:open|show|view|select|click|choose|take me to)\\s+(?:the\\s+)?(.+?)\\s*$/);
    if (!match) return null;
    const target = match[1].replace(/\\b(tab|section|button|page|panel)\\b/g, "").trim();
    if (!target || /^(this|that|it|here|there)$/.test(target)) return null;
    // Voice can open safe navigation and detail controls, but must never trigger destructive,
    // payment, messaging, or save/submit actions without a dedicated confirmed workflow.
    if (/\\b(delete|remove|archive|cancel|refund|charge|pay|payment|send|submit|save|confirm|check in|issue pass|sign out|logout)\\b/.test(target)) {
      return "I can guide you to that action, but I won't execute a sensitive change by voice without a dedicated confirmation step.";
    }
    const root = document.querySelector<HTMLElement>("#desk-root, #vellara-desk, main") || document.body;
    const candidates = Array.from(root.querySelectorAll<HTMLElement>("button, a, [role='button'], [role='tab']"))
      .filter((node) => {
        if (!node.isConnected || node.getAttribute("aria-disabled") === "true" || (node as HTMLButtonElement).disabled) return false;
        if (!node.getClientRects().length) return false;
        if (node.closest("[hidden], [aria-hidden='true'], .is-hidden, .hidden")) return false;
        return true;
      });
    const norm = (value: string) => normalize(value).replace(/[^a-z0-9 ]/g, " ").replace(/\\s+/g, " ").trim();
    const wanted = norm(target);
    const scored = candidates.map((node) => {
      const label = norm([node.innerText, node.getAttribute("aria-label"), node.getAttribute("title")].filter(Boolean).join(" "));
      if (!label) return { node, score: 0, label };
      let score = 0;
      if (label === wanted) score = 100;
      else if (label.startsWith(wanted) || wanted.startsWith(label)) score = 75;
      else if (label.includes(wanted)) score = 65;
      else if (wanted.split(" ").every((word) => label.split(" ").includes(word))) score = 50;
      return { node, score, label };
    }).filter((item) => item.score > 0).sort((a,b) => b.score-a.score);
    if (!scored.length) return null;
    if (scored.length > 1 && scored[0].score === scored[1].score && scored[0].label !== scored[1].label) {
      return "I found more than one control matching " + target + ". Please say the full button label or tell me which section it is in.";
    }
    const chosen = scored[0];
    chosen.node.click();
    return "Opening " + (chosen.label || target) + ".";
  };

  const deskGuideAnswer = (question: string): string | null => {
    const value = normalize(question);
    const asksAboutSection = /\b(what is|what does|tell me about|explain|how do i use|what can i do in)\b/.test(value);
    if (asksAboutSection && /\b(command center|main desk|dashboard)\b/.test(value)) {
      return "The Command Center is the operational overview. It surfaces items needing a human, reservation and payment checks, line status for Reservations and Viewings, background work, room allocation, tonight's occupancy, today's arrivals and recent call activity. Its cards are shortcuts into the relevant workspaces.";
    }
    if (asksAboutSection && /\b(ai calls|call records|call history)\b/.test(value)) {
      return "AI Calls and Records is the call history workspace. It lets you review call direction and status, caller details where available, call summaries and outcomes. Select a call to inspect its full saved details.";
    }
    if (asksAboutSection && /\b(guest inbox|guest profiles|guest profile)\b/.test(value)) {
      return "Guest Inbox is the guest relationship workspace. It brings together saved guest profiles, contact details, tags and notes, plus each guest's linked reservations and call history when available.";
    }
    if (asksAboutSection && /\b(bookings|reservations)\b/.test(value)) {
      return "Bookings is the reservation workspace. Search and review reservations, select a row to inspect guest details, confirmation code, stay dates, guest count, assigned room, source, status, amount and special requests. Where enabled, the detail view also offers check-in and guest-pass actions.";
    }
    if (asksAboutSection && /\b(properties|property|room inventory|room allocation)\b/.test(value)) {
      return "Properties is the property and room-inventory workspace. Select a property to inspect its details and gallery, add property photos or rooms, then select a room to review its capacity, nightly rate, status and room photos. The page also links to the mini website and public property listing.";
    }
    if (asksAboutSection && /\b(business knowledge|knowledge base|receptionist knowledge)\b/.test(value)) {
      return "Business Knowledge is the source library for the receptionist. Add verified facts, choose a category and optional property scope, test how the receptionist answers, edit entries or archive outdated ones. Archived entries are no longer active knowledge.";
    }
    if (/\b(what can you do|what do you do|help me|show me how|give me a tour|explain the desk|guide me|what is on this desk)\b/.test(value)) {
      return "I can guide you around the Command Center, AI Calls and Records, Guest Inbox, Bookings, Properties and Business Knowledge. I can also read live workspace figures such as arrivals, bookings, guests, properties, rooms and recent calls. Tell me which area you want to explore.";
    }
    if (/\b(where am i|which page am i on|what page is open)\b/.test(value)) {
      const active = document.querySelector<HTMLElement>("#tabs [data-desk-tab].on");
      const label = String(active?.textContent || active?.getAttribute("aria-label") || "").trim();
      return label ? "You're currently on " + label + "." : "I can't identify the active desk page right now.";
    }
    if (/\b(command center|main desk|dashboard|needs a human|background work|room allocation|tonight occupancy|arrivals today)\b/.test(value)) {
      return "The Command Center is your live overview. It brings together items needing a human, reservation and payment checks, Reservations and Viewings line status, background work, room allocation, tonight's occupancy, today's arrivals and recent call activity. Select a card to jump into the related workspace.";
    }
    if (/\b(ai calls|call records|call history|calls workspace)\b/.test(value)) {
      return "AI Calls and Records is the call history workspace. Open it to review recorded calls, caller and call status, available summaries and outcomes. Select a call row to inspect its details.";
    }
    if (/\b(guest inbox|guest profiles|guest profile|guest workspace)\b/.test(value)) {
      return "Guest Inbox stores guest profiles and their activity. Open a guest profile to review saved contact details, tags and notes, then inspect linked reservations and calls when those records exist.";
    }
    if (/\b(bookings workspace|booking page|reservations page|booking details|reservation details)\b/.test(value)) {
      return "Bookings is where you review reservations. Select a booking to inspect its confirmation code, guest, stay dates, guest count, assigned room, source, status, amount and special requests. Where enabled, the booking detail also provides the check-in and guest-pass action.";
    }
    if (/\b(properties workspace|properties page|property page|room inventory|room allocation)\b/.test(value)) {
      return "Properties is where you manage property records and room inventory. Select a property to inspect its details and photos. You can add property photos, add rooms, select a room to inspect its capacity and rate, and add room photos. The page also provides the mini-website and property-listing links.";
    }
    if (/\b(business knowledge|knowledge base|receptionist knowledge)\b/.test(value)) {
      return "Business Knowledge stores the verified facts VELLARA can use when answering business questions. You can add an entry, choose its category and property scope, test the receptionist answer, edit an entry or archive it. Archived entries are no longer used as active knowledge.";
    }
    if (/\b(add|upload)\b.*\b(property )?(photos?|images?)\b/.test(value)) {
      return "To add property photos, open Properties, select the property, then use Add photos in the property gallery. Choose the images, review them and save. For room photos, select the room first and use Add photos in the Room photos section.";
    }
    if (/\b(add|create)\b.*\b(property|listing)\b/.test(value)) {
      return "To add a property, open Properties and select Add property. Complete the property details in the form and save. After the property is created, select it and use Add photos in the property gallery. Add rooms separately with Add room.";
    }
    if (/\b(edit|update|change)\b.*\b(property|listing)\b/.test(value)) {
      return "Open Properties, select the property you want to change, then use the property details and available edit controls. Review the changes before saving. Property photos are managed separately in the gallery.";
    }
    if (/\b(check in|check-in|issue (a )?guest pass|guest pass)\b/.test(value)) {
      return "Open Bookings and select the guest's reservation. Review the guest and stay details, then use Check in & issue pass when that action is available for the reservation. VELLARA should only confirm check-in after the desk reports that the action succeeded.";
    }
    if (/\b(mini website|public listing|property listing)\b/.test(value)) {
      return "Open Properties. Use View mini website to open the public property website, or select a property and use View property listing to open that specific listing.";
    }
    if (/\b(add|create)\b.*\b(room|room inventory)\b/.test(value)) {
      return "To add a room, open Properties and use Add room. Choose the property, enter the room number, type, capacity and rate, then save it. The new room will appear in that property's room inventory.";
    }
    return null;
  };

  const taskProgress = (task: BookingTask) => {
    const steps: BookingTask["step"][] = ["property", "name", "phone", "arrival", "departure", "guests", "room", "payment", "confirm"];
    return steps.indexOf(task.step) + 1;
  };
  const bookingPrompt = (task: BookingTask): string => {
    if (task.step === "property") return "Which property should I use? " + task.properties.map((p: any, i: number) => (i + 1) + ", " + p.name).join("; ") + ".";
    if (task.step === "name") return "What is the guest's full name?";
    if (task.step === "phone") return "What phone number should I attach to the reservation?";
    if (task.step === "arrival") return "What is the check-in date?";
    if (task.step === "departure") return "What is the check-out date?";
    if (task.step === "guests") return "How many guests will be staying?";
    if (task.step === "room") return "Which available room would you like? " + task.rooms.map((r: any, i: number) => (i + 1) + ", room " + r.room_number + ", " + r.room_type).join("; ") + ".";
    if (task.step === "payment") return "Should I record cash or pay later?";
    return "Please review the booking details and say confirm or cancel.";
  };
  const renderBookingTask = () => {
    if (!bookingTask) { taskPanel.hidden = true; taskBody.textContent = ""; return; }
    const t = bookingTask;
    taskPanel.hidden = false;
    taskHeadLabel.textContent = "Guided task · New hotel booking · " + taskProgress(t) + "/9";
    const lines = [
      "Property: " + (t.propertyName || "Not selected"),
      "Guest: " + (t.name || "Not collected"),
      "Phone: " + (t.phone || "Not collected"),
      "Stay: " + (t.from || "Check-in pending") + " → " + (t.to || "Check-out pending"),
      "Guests: " + (t.guests || "Not collected"),
      "Room: " + (t.roomLabel || "Not selected"),
      "Payment: " + (t.method === "cash" ? "Cash" : t.method === "later" ? "Pay later" : "Not selected")
    ];
    taskBody.textContent = lines.join("\n");
  };
  const cancelBookingTask = () => {
    bookingTask = null;
    renderBookingTask();
  };
  taskCancel.addEventListener("click", () => {
    cancelBookingTask();
    answer.textContent = "The booking task was cancelled. No reservation was created.";
    speak("The booking task has been cancelled. No reservation was created.");
  });
  const localIsoToday = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  };
  const parseOwnerDate = (raw: string): string | null => {
    const value = normalize(raw);
    const today = localIsoToday();
    if (value === "today") return today;
    if (value === "tomorrow") { const d = new Date(today + "T12:00:00"); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); }
    if (value === "day after tomorrow") { const d = new Date(today + "T12:00:00"); d.setDate(d.getDate() + 2); return d.toISOString().slice(0, 10); }
    const iso = value.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (iso) {
      const candidate = iso[1] + "-" + iso[2].padStart(2, "0") + "-" + iso[3].padStart(2, "0");
      const check = new Date(candidate + "T00:00:00Z");
      return Number.isFinite(check.getTime()) && check.toISOString().slice(0, 10) === candidate ? candidate : null;
    }
    const currentYear = Number(today.slice(0, 4));
    const parsed = Date.parse(raw + " " + currentYear);
    if (Number.isFinite(parsed)) {
      const d = new Date(parsed);
      let result = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      if (result < today) { const next = new Date(parsed); next.setFullYear(next.getFullYear() + 1); result = next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0") + "-" + String(next.getDate()).padStart(2, "0"); }
      return result;
    }
    return null;
  };
  const beginBookingTask = async (adapter: any): Promise<string> => {
    if (typeof adapter?.assistant?.getBookingOptions !== "function" || typeof adapter?.walkin !== "function") {
      return "I can guide you through a booking, but the secure booking service is not connected yet. No reservation was created.";
    }
    const result = await adapter.assistant.getBookingOptions("", "", "");
    if (!result?.ok) return String(result?.why || "I could not load the properties in this workspace.");
    const properties = Array.isArray(result.properties) ? result.properties : [];
    if (!properties.length) return "I cannot find an active hotel property that your workspace role can access. Add or activate a hospitality property first.";
    bookingTask = {
      step: properties.length === 1 ? "name" : "property",
      properties, rooms: [], propertyId: properties.length === 1 ? String(properties[0].id) : "",
      propertyName: properties.length === 1 ? String(properties[0].name) : "",
      name: "", phone: "", from: "", to: "", guests: 1, roomId: "", roomLabel: "", method: ""
    };
    renderBookingTask();
    if (properties.length === 1) return "I found " + bookingTask.propertyName + ". Let's create the reservation. What is the guest's full name?";
    return "Which hotel property should this booking belong to? " + properties.map((p: any, i: number) => (i + 1) + ", " + p.name).join("; ") + ".";
  };
  const continueBookingTask = async (question: string, adapter: any): Promise<string> => {
    const t = bookingTask;
    if (!t) return "";
    const value = question.trim();
    const normalized = normalize(value);
    if (/^(cancel|cancel booking|cancel task|stop this task|never mind|nevermind)$/.test(normalized)) {
      cancelBookingTask();
      return "The booking task is cancelled. No reservation was created.";
    }
    if (t.step === "property") {
      const index = Number(normalized.match(/^\d+$/)?.[0] || 0) - 1;
      const property = t.properties.find((p: any) => String(p.name).toLowerCase() === value.toLowerCase() || (index >= 0 && t.properties[index]?.id === p.id) || String(p.name).toLowerCase().includes(normalized));
      if (!property) return "I couldn't identify that property. Please say one of these: " + t.properties.map((p: any, i: number) => (i + 1) + ", " + p.name).join("; ") + ".";
      t.propertyId = String(property.id); t.propertyName = String(property.name); t.step = "name";
      renderBookingTask(); return "Selected " + t.propertyName + ". What is the guest's full name?";
    }
    if (t.step === "name") {
      if (value.length < 2 || value.length > 160 || /^\d+$/.test(value)) return "Please give me the guest's full name, for example, Ama Mensah.";
      t.name = value; t.step = "phone"; renderBookingTask();
      return "What phone number should I attach to " + t.name + "'s reservation?";
    }
    if (t.step === "phone") {
      const digits = value.replace(/\D/g, "");
      if (!(digits.length === 10 && digits.startsWith("0")) && !(digits.length === 12 && digits.startsWith("233"))) return "That phone number doesn't look complete. Please say a Ghanaian number such as 0241234567, or include the country code.";
      t.phone = value; t.step = "arrival"; renderBookingTask();
      return "What is the check-in date? You can say a date such as 12 December, or say tomorrow.";
    }
    if (t.step === "arrival") {
      const date = parseOwnerDate(value);
      if (!date || date < localIsoToday()) return "I couldn't verify that check-in date. Please say a future date, such as 12 December 2026.";
      t.from = date; t.step = "departure"; renderBookingTask();
      return "And what is the check-out date?";
    }
    if (t.step === "departure") {
      const date = parseOwnerDate(value);
      if (!date || date <= t.from) return "Check-out must be later than check-in. Please give me a later date.";
      t.to = date; t.step = "guests"; renderBookingTask();
      return "How many guests will be staying?";
    }
    if (t.step === "guests") {
      const count = Number(normalized.match(/\d+/)?.[0] || (/one/.test(normalized) ? 1 : /two/.test(normalized) ? 2 : /three/.test(normalized) ? 3 : 0));
      if (!Number.isInteger(count) || count < 1 || count > 30) return "Please give me a guest count between 1 and 30.";
      t.guests = count;
      const result = await adapter.assistant.getBookingOptions(t.from, t.to, t.propertyId);
      if (!result?.ok) return String(result?.why || "I couldn't check room availability.");
      t.rooms = (Array.isArray(result.rooms) ? result.rooms : []).filter((room: any) => Number(room.capacity || 1) >= count);
      if (!t.rooms.length) {
        t.from = ""; t.to = ""; t.step = "arrival"; renderBookingTask();
        return "I couldn't find an available room for those dates and guest count. Let's try another check-in date. What date should I check?";
      }
      t.step = "room"; renderBookingTask();
      return "I found these available rooms: " + t.rooms.map((room: any, i: number) => (i + 1) + ", room " + room.room_number + ", " + room.room_type + ", capacity " + room.capacity).join("; ") + ". Which room would you like?";
    }
    if (t.step === "room") {
      const index = Number(normalized.match(/^\d+$/)?.[0] || 0) - 1;
      const room = t.rooms.find((r: any) => String(r.room_number).toLowerCase() === normalized || String(r.room_type).toLowerCase() === normalized || (index >= 0 && t.rooms[index]?.id === r.id));
      if (!room) return "I couldn't match that room. Please choose one of these: " + t.rooms.map((r: any, i: number) => (i + 1) + ", room " + r.room_number + ", " + r.room_type).join("; ") + ".";
      t.roomId = String(room.id); t.roomLabel = "Room " + room.room_number + " · " + room.room_type; t.step = "payment"; renderBookingTask();
      return "How will the guest pay? The connected booking workflow currently supports cash or pay later. Which should I record?";
    }
    if (t.step === "payment") {
      if (/\b(cash|cash payment)\b/.test(normalized)) t.method = "cash";
      else if (/\b(pay later|later|unpaid|at checkout)\b/.test(normalized)) t.method = "later";
      else return "Please choose cash or pay later. Card and mobile money are not connected to this walk-in booking operation yet.";
      t.step = "confirm"; renderBookingTask();
      return "Please review this reservation. Guest: " + t.name + ". Phone: " + t.phone + ". Property: " + t.propertyName + ". " + t.roomLabel + ". Check-in: " + t.from + ". Check-out: " + t.to + ". Guests: " + t.guests + ". Payment: " + (t.method === "cash" ? "cash" : "pay later") + ". Should I create this booking now? Say confirm or cancel.";
    }
    if (t.step === "confirm") {
      if (/^(cancel|no|no thanks|don't create|do not create)$/.test(normalized)) {
        cancelBookingTask(); return "Understood. I did not create the reservation.";
      }
      if (!/^(yes|confirm|confirm booking|create it|create booking|go ahead|proceed|yes create it|that's correct|thats correct)$/.test(normalized)) {
        return "I haven't created anything yet. Say confirm to create the reservation, or cancel to stop.";
      }
      const payload = { room: t.roomId, name: t.name, phone: t.phone, from: t.from, to: t.to, guests: t.guests, method: t.method };
      const created = await adapter.walkin(payload);
      if (!created?.ok || !created?.r?.id || !created?.r?.code) return String(created?.why || "The booking service did not confirm a reservation. Nothing should be treated as booked.");
      const confirmation = "The reservation has been created successfully. Confirmation code: " + created.r.code + ". " + t.name + ", " + t.propertyName + ", " + t.roomLabel + ", " + t.from + " to " + t.to + ".";
      cancelBookingTask();
      return confirmation;
    }
    return "I lost the current booking step. Let's start again by saying add booking.";
  };

  const handleQuestion = async (question: string) => {
    if (processing || !question.trim()) return;
    processing = true;
    stopRecognition();
    const started = performance.now();
    setState("thinking", "Checking your workspace…");
    transcript.textContent = "You: " + question;
    answer.textContent = "";
    try {
      const adapter = (window as any).VellaraAdapter;
      if (!adapter?.assistant?.answerOperational || !adapter?.assistant?.recordTurn || !adapter?.kb?.ask) {
        throw new Error("VELLARA's secure workspace connection is not ready. Refresh the desk and try again.");
      }
      const command = deskCommand(question);
      const wasBookingTask = Boolean(bookingTask);
      const startsBooking = /\b(add|create|make|new)\s+(?:a\s+)?(?:hotel\s+)?bookings?\b|\bbook\s+(?:a\s+)?room\b/i.test(question);
      let reply = "";
      if (bookingTask && command) {
        window.dispatchEvent(new CustomEvent("vellara:desk-navigate", { detail: { tab: command.tab } }));
        reply = "Opening " + command.label + ". Your booking task is saved here. Say continue booking when you're ready to resume.";
      } else if (bookingTask && /^(continue|continue booking|resume|resume booking)$/i.test(normalize(question))) {
        reply = bookingPrompt(bookingTask);
      } else if (bookingTask) {
        reply = await continueBookingTask(question, adapter);
      } else if (startsBooking) {
        reply = await beginBookingTask(adapter);
      } else if (command) {
        window.dispatchEvent(new CustomEvent("vellara:desk-navigate", { detail: { tab: command.tab } }));
        reply = "Opening " + command.label + ".";
        const saved = await adapter.assistant.recordTurn(question.length < 2 ? "Selection: " + question : question, reply, conversationId);
        if (saved?.ok && saved.conversation_id) saveConversation(saved.conversation_id);
        else if (!saved?.ok) throw new Error(saved?.why || "The navigation worked, but I could not save this conversation turn.");
      } else if (performDeskOpen(question)) {
        reply = performDeskOpen(question) as string;
        const saved = await adapter.assistant.recordTurn(question, reply, conversationId);
        if (saved?.ok && saved.conversation_id) saveConversation(saved.conversation_id);
        else if (!saved?.ok) console.warn("[VELLARA voice] desk action turn could not be persisted", saved?.why || "Unknown persistence error");
      } else if (deskGuideAnswer(question)) {
        reply = deskGuideAnswer(question) as string;
        const saved = await adapter.assistant.recordTurn(question, reply, conversationId);
        if (saved?.ok && saved.conversation_id) saveConversation(saved.conversation_id);
        else if (!saved?.ok) console.warn("[VELLARA voice] desk guide turn could not be persisted", saved?.why || "Unknown persistence error");
      } else {
        const operational = await adapter.assistant.answerOperational(question);
        if (!operational?.ok) throw new Error(String(operational?.why || "I could not retrieve the live workspace figures."));
        if (operational.matched) {
          reply = String(operational.answer || "I could not verify that figure.");
          const saved = await adapter.assistant.recordTurn(question, reply, conversationId);
          if (saved?.ok && saved.conversation_id) saveConversation(saved.conversation_id);
          else if (!saved?.ok) throw new Error(saved?.why || "I could not save this conversation turn.");
        } else {
          const result = await adapter.kb.ask(question, { conversation_id: conversationId, response_mode: "voice" });
          if (!result?.ok) throw new Error(String(result?.why || "I could not verify an answer from the business knowledge."));
          reply = String(result.answer || "I could not find a verified answer.");
          if (result.needs_human) reply += " A team member should verify this. Would you like me to open Bookings, check today's arrivals, review payments, or open Properties?";
          if (result.conversation_id) saveConversation(String(result.conversation_id));
        }
      }
      if (wasBookingTask || bookingTask || startsBooking) {
        const saved = await adapter.assistant.recordTurn(question.length < 2 ? "Selection: " + question : question, reply, conversationId);
        if (saved?.ok && saved.conversation_id) saveConversation(saved.conversation_id);
        else console.warn("[VELLARA voice] booking task turn could not be persisted", saved?.why || "Unknown persistence error");
      }
      answer.textContent = reply;
      const elapsed = ((performance.now() - started) / 1000).toFixed(1);
      host.dataset.lastResponseSeconds = elapsed;
      footnote.textContent = "VELLARA response time: " + elapsed + "s. Listening and speech use your browser.";
      console.info("[VELLARA voice] request completed", { seconds: elapsed, route: command ? "navigation" : "workspace-or-Groq" });
      stopSpeech();
      speak(reply);
    } catch (error) {
      const message = error instanceof Error ? error.message : "I could not complete that request.";
      answer.textContent = message;
      stopSpeech();
      speak("I'm sorry, " + message);
    } finally {
      processing = false;
      if (enabled && !pausedForCall && !activeCall()) scheduleRecognition(250);
      if (!speaking && enabled) setState("listening", engaged ? "VELLARA is listening" : "Say “Hey VELLARA”");
    }
  };

  const onFinalTranscript = (raw: string) => {
    if (processing || speaking || Date.now() < ignoreSpeechInputUntil) return;
    const heard = raw.trim();
    if (!heard) return;
    transcript.textContent = "Heard: " + heard;
    if (stopCommand(heard)) {
      enabled = false;
      engaged = false;
      stopRecognition();
      stopSpeech();
      setState("paused", "Microphone off");
      transcript.textContent = "VELLARA has stopped listening. Select Enable VELLARA voice when you want to talk again.";
      return;
    }
    if (bookingTask && /^(?:cancel|cancel booking|cancel task|stop this task)$/i.test(normalize(heard))) {
      cancelBookingTask();
      void handleQuestion("cancel booking");
      return;
    }
    if (!engaged) {
      const match = heard.match(/\b(?:hey\s+)?vellara\b[,:]?\s*(.*)$/i);
      if (!match) return;
      engaged = true;
      const remainder = String(match[1] || "").trim();
      if (!remainder) {
        setState("speaking", "VELLARA is ready");
        speak("I'm here. What can I help you with?");
        return;
      }
      void handleQuestion(remainder);
      return;
    }
    void handleQuestion(heard);
  };

  const buildRecognition = () => {
    if (!Recognition) return;
    const instance = new Recognition() as SpeechRecognitionLike;
    instance.continuous = true;
    instance.interimResults = false;
    instance.lang = "en-GB";
    instance.maxAlternatives = 1;
    instance.onstart = () => {
      recognitionRunning = true;
      if (enabled && !processing && !speaking) setState("listening", engaged ? "VELLARA is listening" : "Say “Hey VELLARA”");
    };
    instance.onresult = (event: any) => {
      // SpeechRecognition can deliver buffered audio after stop(); never treat VELLARA's own TTS as owner input.
      if (processing || speaking || Date.now() < ignoreSpeechInputUntil) return;
      const result = event.results?.[event.resultIndex];
      if (result?.isFinal && result[0]?.transcript) onFinalTranscript(String(result[0].transcript));
    };
    instance.onerror = (event: any) => {
      const code = String(event?.error || "");
      if (["no-speech", "aborted"].includes(code)) return;
      if (code === "not-allowed" || code === "service-not-allowed") {
        enabled = false;
        setState("paused", "Microphone permission blocked");
        transcript.textContent = "Allow microphone access for this site in your browser settings, then enable voice again.";
        return;
      }
      console.warn("[VELLARA voice] speech recognition error", code);
      if (enabled) scheduleRecognition(650);
    };
    instance.onend = () => {
      recognitionRunning = false;
      if (enabled && !processing && !speaking && !pausedForCall && !activeCall()) scheduleRecognition(220);
    };
    recognition = instance;
  };

  const pauseForGuestCall = () => {
    if (!enabled || pausedForCall) return;
    pausedForCall = true;
    stopRecognition();
    stopSpeech();
    setState("paused", "Voice paused during guest call");
  };
  const resumeAfterGuestCall = () => {
    if (!enabled || !pausedForCall || activeCall()) return;
    pausedForCall = false;
    setState("listening", "VELLARA is listening");
    scheduleRecognition(350);
  };
  const callObserver = new MutationObserver(() => {
    if (activeCall()) pauseForGuestCall();
    else resumeAfterGuestCall();
  });
  callObserver.observe(hero, { attributes: true, attributeFilter: ["data-call-state"] });

  toggle.addEventListener("click", async () => {
    if (!Recognition) return;
    if (enabled) {
      enabled = false;
      engaged = false;
      pausedForCall = false;
      stopRecognition();
      stopSpeech();
      setState("paused", "Microphone off");
      transcript.textContent = "VELLARA has stopped listening. Select Enable VELLARA voice to start again.";
      return;
    }
    buildRecognition();
    if (!recognition) return;
    enabled = true;
    // Once the owner explicitly enables the microphone, accept natural speech immediately.
    // Requiring a wake phrase here caused ordinary requests to be silently ignored.
    engaged = true;
    if (activeCall()) {
      pausedForCall = true;
      setState("paused", "Voice will start after the guest call");
      return;
    }
    setState("thinking", "Requesting microphone access…");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot request microphone access. Use the latest Chrome or Edge on a secure connection.");
      const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionStream.getTracks().forEach((track) => track.stop());
      if (!enabled || destroyed) return;
      setState("speaking", "VELLARA is ready");
      transcript.textContent = "Microphone ready. Speak naturally, for example: “Open properties” or “How many arrivals do we have today?”";
      speak("Hello, I'm VELLARA. I'm listening. What can I help you with?");
      // Start listening when the greeting finishes. If browser speech synthesis stalls,
      // recover after a short watchdog window instead of leaving the microphone idle.
      if (!window.speechSynthesis) {
        scheduleRecognition(250);
      } else {
        window.setTimeout(() => {
          if (enabled && !destroyed && !recognitionRunning && !processing && !speaking) {
            scheduleRecognition(180);
          }
        }, 55000);
      }
    } catch (error) {
      enabled = false;
      const message = error instanceof Error ? error.message : "Microphone permission could not be granted.";
      setState("paused", "Microphone unavailable");
      transcript.textContent = message;
    }
  });

  window.addEventListener("pagehide", () => {
    destroyed = true;
    enabled = false;
    stopRecognition();
    stopSpeech();
    callObserver.disconnect();
    style.remove();
  }, { once: true });

  if (!Recognition) toggle.disabled = true;
  setState("idle", "VELLARA ready");
  summary.addEventListener("vellara:owner-assistant-open", () => host.classList.add("is-open"));
}
