type LiveEvent = {
  type?: string;
  delta?: string;
  start_ms?: number;
  end_ms?: number;
  session?: { id?: string };
  delegation?: { id?: string; target?: string };
  usage?: { seconds?: number };
  error?: { message?: string; code?: string };
};

type DeskCommand = { tab: string; label: string };

export function mountLiveOwnerVoiceAssistant(hero: HTMLElement, summary: HTMLElement): void {
  if (hero.querySelector(".vellara-owner-voice")) return;

  const style = document.createElement("style");
  style.textContent = `
    .vellara-owner-voice{position:absolute;z-index:4;right:26px;top:22px;width:min(360px,calc(100% - 40px));color:var(--htx);font-family:inherit;pointer-events:none}
    .vellara-owner-voice-toggle{display:inline-flex;align-items:center;gap:8px;margin-bottom:8px;padding:8px 12px;border:1px solid var(--hbd);border-radius:999px;background:var(--hbg);color:var(--htx);font-family:inherit;font-size:11px;font-weight:700;line-height:1.2;cursor:pointer;pointer-events:auto;box-shadow:var(--hsh);transition:transform .18s ease,border-color .18s ease,background .18s ease}
    .vellara-owner-voice-toggle:hover{transform:translateY(-2px);border-color:var(--hac)}
    .vellara-owner-voice-toggle:disabled{opacity:.65;cursor:wait;transform:none}
    .vellara-owner-voice-panel{display:block;margin-top:0;padding:13px 15px;border:1px solid var(--hbd);border-radius:16px;background:var(--hbg);color:var(--htx);box-shadow:var(--hsh);backdrop-filter:blur(14px);pointer-events:auto}
    .vellara-owner-voice-status{font-size:10px;letter-spacing:.09em;text-transform:uppercase;color:var(--hac);font-weight:750}
    .vellara-owner-voice-transcript{margin-top:7px;color:var(--h70);font-size:11px;line-height:1.5;overflow-wrap:anywhere;max-height:58px;overflow:auto}
    .vellara-owner-voice-answer{margin-top:8px;color:var(--htx);font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;max-height:132px;overflow:auto}
    .vellara-owner-voice-footnote{margin-top:8px;color:var(--h70);font-size:9px;line-height:1.45}
    .vellara-owner-voice-audio{margin-top:8px;padding:7px 10px;border:1px solid var(--hbd);border-radius:9px;background:transparent;color:var(--htx);font-family:inherit;font-size:10px;font-weight:600;line-height:1.2;cursor:pointer}
    .vellara-owner-voice-audio[hidden]{display:none}
    .vellara-owner-voice[data-state="listening"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hdot);box-shadow:0 0 0 4px var(--hchipbg);vertical-align:1px}
    .vellara-owner-voice[data-state="thinking"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hac);vertical-align:1px}
    .vellara-owner-voice[data-state="speaking"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hdot);box-shadow:0 0 0 4px var(--hchipbg);vertical-align:1px}
    .vellara-owner-voice[data-state="paused"] .vellara-owner-voice-status{color:var(--hdtx)}
    #hero[data-owner-assistant-state="listening"] #orb{animation:vellara-live-listening 2.8s ease-in-out infinite;filter:drop-shadow(0 0 14px rgba(214,176,106,.34));will-change:transform,filter}
    #hero[data-owner-assistant-state="thinking"] #orb{animation:vellara-live-thinking .9s ease-in-out infinite;filter:brightness(1.18) drop-shadow(0 0 24px rgba(214,176,106,.7));will-change:transform,filter}
    #hero[data-owner-assistant-state="speaking"] #orb{animation:vellara-live-speaking .72s ease-in-out infinite;filter:brightness(1.28) drop-shadow(0 0 30px rgba(214,176,106,.82));will-change:transform,filter}
    #hero[data-owner-assistant-state="thinking"] .spot,#hero[data-owner-assistant-state="speaking"] .spot{opacity:1;filter:brightness(1.3)}
    #hero[data-owner-assistant-state="paused"] #orb{filter:saturate(.65);opacity:.72}
    @keyframes vellara-live-listening{0%,100%{transform:scale(1)}50%{transform:scale(1.025)}}
    @keyframes vellara-live-thinking{0%,100%{transform:scale(.985) rotate(-1deg)}50%{transform:scale(1.035) rotate(1deg)}}
    @keyframes vellara-live-speaking{0%,100%{transform:scale(1)}50%{transform:scale(1.055)}}
    @media(max-width:760px){.vellara-owner-voice{right:14px;top:12px;width:min(310px,calc(100% - 28px))}.vellara-owner-voice-panel{padding:10px 12px}}
    @media(prefers-reduced-motion:reduce){.vellara-owner-voice *{transition:none!important}}
  `;
  document.head.append(style);

  const host = document.createElement("section");
  host.className = "vellara-owner-voice";
  host.dataset.state = "idle";
  host.setAttribute("aria-label", "VELLARA live voice assistant");

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "vellara-owner-voice-toggle";
  toggle.setAttribute("aria-expanded", "true");
  const dot = document.createElement("span");
  dot.className = "vellara-owner-voice-dot";
  const toggleLabel = document.createElement("span");
  toggleLabel.textContent = "Start live voice";
  toggle.append(dot, toggleLabel);

  const panel = document.createElement("div");
  panel.className = "vellara-owner-voice-panel";
  const status = document.createElement("div");
  status.className = "vellara-owner-voice-status";
  status.setAttribute("aria-live", "polite");
  status.textContent = "VELLARA ready";
  const transcript = document.createElement("div");
  transcript.className = "vellara-owner-voice-transcript";
  transcript.textContent = "Start a live session once. Then speak naturally without repeating a wake phrase.";
  const answer = document.createElement("div");
  answer.className = "vellara-owner-voice-answer";
  const audioButton = document.createElement("button");
  audioButton.type = "button";
  audioButton.className = "vellara-owner-voice-audio";
  audioButton.textContent = "Enable VELLARA audio";
  audioButton.hidden = true;
  const footnote = document.createElement("div");
  footnote.className = "vellara-owner-voice-footnote";
  footnote.textContent = "Metered live voice: USD $0.05/minute, billed per second. End the session when finished.";
  panel.append(status, transcript, answer, audioButton, footnote);
  host.append(toggle, panel);
  hero.append(host);

  const audio = document.createElement("audio");
  audio.autoplay = true;
  audio.setAttribute("playsinline", "");
  audio.setAttribute("aria-label", "VELLARA voice output");
  audio.style.position = "absolute";
  audio.style.width = "1px";
  audio.style.height = "1px";
  audio.style.opacity = "0";
  audio.style.pointerEvents = "none";
  audio.style.left = "-9999px";
  document.body.append(audio);

  let wantLive = false;
  let starting = false;
  let sessionReady = false;
  let pausedForCall = false;
  let peer: RTCPeerConnection | null = null;
  let events: RTCDataChannel | null = null;
  let microphone: MediaStream | null = null;
  let closeTimer: number | null = null;
  let currentUserTurn = "";
  let currentAssistantTurn = "";
  let lastUserEndMs = 0;
  let lastAssistantEndMs = 0;
  let conversationId: string | null = null;
  let activeDelegations = new Set<string>();
  let pendingCloseReason = "";

  const callActive = () => {
    const state = String(hero.dataset.callState || "");
    return Boolean(state && !["idle", "ended", "missed", "failed", "transferred"].includes(state));
  };

  const setState = (state: string, label: string) => {
    host.dataset.state = state;
    hero.dataset.ownerAssistantState = state;
    status.textContent = label;
    toggleLabel.textContent = wantLive ? "End voice session" : "Start live voice";
    toggle.setAttribute("aria-label", wantLive ? "End VELLARA live voice session" : "Start VELLARA live voice session");
    toggle.disabled = starting;
  };

  const conversationStorageKey = () => {
    const orgId = localStorage.getItem("vellara.activeWorkspaceId") || "active";
    return "vellara.ownerConversationId:" + orgId;
  };

  const saveConversationId = (id: string | null) => {
    conversationId = id;
    try {
      if (id) localStorage.setItem(conversationStorageKey(), id);
      else localStorage.removeItem(conversationStorageKey());
    } catch { /* session still works if browser storage is unavailable */ }
  };

  try {
    conversationId = localStorage.getItem(conversationStorageKey());
  } catch { conversationId = null; }

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!events || events.readyState !== "open") return false;
    events.send(JSON.stringify(payload));
    return true;
  };

  const appendCommentary = (delegationId: string, content: string) => {
    const safeContent = String(content || "").trim().slice(0, 1400);
    if (!safeContent) return;
    sendEvent({
      type: "session.commentary.append",
      event_id: crypto.randomUUID(),
      delegation_id: delegationId,
      content: safeContent,
    });
  };

  const resolveDeskCommand = (question: string): DeskCommand | null => {
    const value = question.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(properties|property)\b/.test(value)) return { tab: "properties", label: "properties" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(bookings?|reservations?)\b/.test(value)) return { tab: "bookings", label: "bookings" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(guest inbox|inbox|guests)\b/.test(value)) return { tab: "inbox", label: "guest inbox" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(ai calls?|call records|calls)\b/.test(value)) return { tab: "calls", label: "AI calls and records" };
    if (/\b(open|show|go to|take me to|switch to|navigate to)\b.*\b(desk|home|command center|main desk)\b/.test(value)) return { tab: "command", label: "the main desk" };
    return null;
  };

  const isStopListeningCommand = (value: string) => {
    const normalized = value.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
    return /^(?:hey\s+)?vellara\s+(?:stop listening|pause listening|microphone off|turn (?:the )?microphone off|go to sleep|sleep|that'?s all|we'?re done|goodbye)$/.test(normalized) ||
      /^(?:stop listening|pause listening|microphone off|turn (?:the )?microphone off|go to sleep|that'?s all|we'?re done|goodbye)$/.test(normalized);
  };

  const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const runDelegation = async (question: string, delegationId: string) => {
    if (activeDelegations.has(delegationId)) return;
    activeDelegations.add(delegationId);
    setState("thinking", "Checking verified workspace information…");
    transcript.textContent = "You: " + question;
    try {
      const adapter = (window as any).VellaraAdapter;
      if (!adapter?.kb?.ask || !adapter?.assistant?.answerOperational || !adapter?.assistant?.recordTurn) {
        throw new Error("VELLARA's secure workspace services are not ready. Refresh the desk and try again.");
      }

      const deskCommand = resolveDeskCommand(question);
      let verifiedAnswer = "";
      if (deskCommand) {
        window.dispatchEvent(new CustomEvent("vellara:desk-navigate", { detail: { tab: deskCommand.tab } }));
        verifiedAnswer = "Opening " + deskCommand.label + ".";
        const saved = await adapter.assistant.recordTurn(question, verifiedAnswer, conversationId);
        if (saved?.ok && saved.conversation_id) saveConversationId(saved.conversation_id);
      } else {
        const operational = await adapter.assistant.answerOperational(question);
        if (!operational?.ok) throw new Error(String(operational?.why || "Live workspace figures could not be retrieved."));
        if (operational.matched) {
          verifiedAnswer = String(operational.answer || "I could not verify an operating figure.");
          const saved = await adapter.assistant.recordTurn(question, verifiedAnswer, conversationId);
          if (saved?.ok && saved.conversation_id) saveConversationId(saved.conversation_id);
        } else {
          const result = await adapter.kb.ask(question, { conversation_id: conversationId });
          if (!result?.ok) throw new Error(String(result?.why || "VELLARA could not verify an answer."));
          verifiedAnswer = String(result.answer || "I could not find a verified answer.");
          if (result.needs_human) verifiedAnswer += " A team member should verify this.";
          if (result.conversation_id) saveConversationId(String(result.conversation_id));
        }
      }

      answer.textContent = verifiedAnswer;
      appendCommentary(delegationId, verifiedAnswer);
      setState("listening", "VELLARA is listening");
    } catch (error) {
      const safeMessage = error instanceof Error ? error.message : "VELLARA could not verify that just now.";
      answer.textContent = safeMessage;
      appendCommentary(delegationId, "I couldn't verify that just now. " + safeMessage);
      setState("listening", "VELLARA is listening");
    } finally {
      activeDelegations.delete(delegationId);
    }
  };

  const handleEvent = (event: LiveEvent) => {
    if (event.type === "session.started") {
      sessionReady = true;
      setState("listening", "VELLARA is live and listening");
      if (pendingCloseReason) {
        const reason = pendingCloseReason;
        pendingCloseReason = "";
        closeSession(reason);
        return;
      }
      sendEvent({
        type: "session.commentary.append",
        event_id: crypto.randomUUID(),
        delegation_id: null,
        content: "Greet the owner in English now. Say: Hi, I'm VELLARA. What can I help you with today? Then pause and listen.",
      });
      return;
    }

    if (event.type === "session.closed") {
      cleanupConnection();
      if (pausedForCall && wantLive && !callActive()) {
        pausedForCall = false;
        void startSession();
      } else if (!wantLive) {
        setState("paused", "Microphone off");
        transcript.textContent = "VELLARA has stopped listening. Select Start live voice when you want to talk again.";
      } else if (!callActive()) {
        wantLive = false;
        setState("paused", "Live voice session ended");
        transcript.textContent = "The live voice connection ended. Select Start live voice to reconnect.";
      }
      return;
    }

    if (event.type === "session.input_transcript.delta") {
      const start = Number(event.start_ms || 0);
      const end = Number(event.end_ms || start);
      if (lastUserEndMs && start > lastUserEndMs + 2400) currentUserTurn = "";
      currentUserTurn += String(event.delta || "");
      lastUserEndMs = end;
      const heard = currentUserTurn.trim();
      if (heard) transcript.textContent = "You: " + heard;
      if (isStopListeningCommand(heard)) {
        wantLive = false;
        closeSession("Microphone off by voice command");
      }
      return;
    }

    if (event.type === "session.output_transcript.delta") {
      const start = Number(event.start_ms || 0);
      const end = Number(event.end_ms || start);
      if (lastAssistantEndMs && start > lastAssistantEndMs + 1800) currentAssistantTurn = "";
      currentAssistantTurn += String(event.delta || "");
      lastAssistantEndMs = end;
      answer.textContent = currentAssistantTurn.trim();
      setState("speaking", "VELLARA speaking");
      return;
    }

    if (event.type === "session.delegation.created") {
      const delegationId = String(event.delegation?.id || "");
      if (!delegationId) return;
      sendEvent({
        type: "session.thinking.append",
        event_id: crypto.randomUUID(),
        delegation_id: delegationId,
        content: "",
      });
      void (async () => {
        await delay(420);
        let question = currentUserTurn.trim();
        if (!question) {
          await delay(380);
          question = currentUserTurn.trim();
        }
        currentUserTurn = "";
        lastUserEndMs = 0;
        if (!question) {
          appendCommentary(delegationId, "I didn't catch the request clearly. Could you say that once more?");
          return;
        }
        await runDelegation(question, delegationId);
      })();
      return;
    }

    if (event.type === "error") {
      const message = String(event.error?.message || "The live voice session reported an error.");
      answer.textContent = message;
      setState("listening", "VELLARA is listening");
    }

    if (event.type === "session.usage.updated" && typeof event.usage?.seconds === "number") {
      host.dataset.sessionSeconds = String(event.usage.seconds);
    }
  };

  const cleanupConnection = () => {
    if (closeTimer !== null) {
      window.clearTimeout(closeTimer);
      closeTimer = null;
    }
    const channel = events;
    events = null;
    try { channel?.close(); } catch { /* already closed */ }
    const connection = peer;
    peer = null;
    try { connection?.close(); } catch { /* already closed */ }
    microphone?.getTracks().forEach((track) => track.stop());
    microphone = null;
    audio.pause();
    audio.srcObject = null;
    audio.muted = false;
    sessionReady = false;
    starting = false;
    pendingCloseReason = "";
    toggle.disabled = false;
  };

  const closeSession = (reason: string) => {
    setState("paused", reason);
    if (starting && !sessionReady) {
      pendingCloseReason = reason;
      microphone?.getTracks().forEach((track) => track.stop());
      microphone = null;
      audio.muted = true;
      return;
    }
    if (sessionReady && events?.readyState === "open") {
      microphone?.getTracks().forEach((track) => track.stop());
      microphone = null;
      audio.muted = true;
      sendEvent({ type: "session.close" });
      if (closeTimer !== null) window.clearTimeout(closeTimer);
      closeTimer = window.setTimeout(() => cleanupConnection(), 15000);
    } else {
      cleanupConnection();
    }
  };

  const waitForIceGathering = (connection: RTCPeerConnection) => new Promise<void>((resolve, reject) => {
    if (connection.iceGatheringState === "complete") {
      resolve();
      return;
    }
    const timeout = window.setTimeout(() => {
      connection.removeEventListener("icegatheringstatechange", onState);
      reject(new Error("The microphone connection timed out while preparing secure audio."));
    }, 10000);
    const onState = () => {
      if (connection.iceGatheringState !== "complete") return;
      window.clearTimeout(timeout);
      connection.removeEventListener("icegatheringstatechange", onState);
      resolve();
    };
    connection.addEventListener("icegatheringstatechange", onState);
    onState();
  });

  const startSession = async () => {
    if (!wantLive || starting || sessionReady || callActive()) return;
    starting = true;
    toggle.disabled = true;
    setState("thinking", "Connecting securely to VELLARA…");
    answer.textContent = "";
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
        throw new Error("Live voice requires a modern browser with microphone and WebRTC support.");
      }

      const adapterReady = (window as any).__vellaraAdapterReady;
      if (!(window as any).VellaraAdapter && adapterReady) {
        await Promise.race([
          Promise.resolve(adapterReady),
          new Promise((_, reject) => window.setTimeout(() => reject(new Error("VELLARA's secure workspace connection is taking too long.")), 8000)),
        ]);
      }
      const adapter = (window as any).VellaraAdapter;
      if (!adapter?.assistant?.createLiveSession) {
        throw new Error("VELLARA live voice is not connected to the secure workspace service yet.");
      }

      audio.muted = false;
      microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!wantLive || callActive()) {
        cleanupConnection();
        return;
      }

      peer = new RTCPeerConnection();
      peer.addEventListener("track", (event) => {
        if (!peer) return;
        audio.srcObject = event.streams?.[0] || new MediaStream([event.track]);
        void audio.play().then(() => { audioButton.hidden = true; }).catch(() => {
          audioButton.hidden = false;
          setState("listening", "Connected. Enable audio playback.");
          answer.textContent = "VELLARA is connected, but the browser blocked audio playback. Select Enable VELLARA audio to hear her.";
        });
      });
      for (const track of microphone.getAudioTracks()) peer.addTrack(track, microphone);

      events = peer.createDataChannel("oai-events");
      events.addEventListener("message", ({ data }) => {
        try { handleEvent(JSON.parse(String(data)) as LiveEvent); }
        catch { /* ignore malformed provider event frames */ }
      });
      events.addEventListener("close", () => {
        if (sessionReady) {
          cleanupConnection();
          if (wantLive && !pausedForCall && !callActive()) {
            wantLive = false;
            setState("paused", "Voice connection ended");
            transcript.textContent = "The live voice connection ended. Select Start live voice to reconnect.";
          }
        }
      });

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIceGathering(peer);
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("The browser did not create a valid secure audio offer.");
      if (!wantLive || callActive()) {
        cleanupConnection();
        return;
      }

      const result = await adapter.assistant.createLiveSession(sdp);
      if (!result?.ok || !result.sdp) throw new Error(String(result?.why || "VELLARA could not start the live voice session."));
      if (result.conversation_id === null && conversationId) saveConversationId(null);
      if (result.conversation_id) saveConversationId(String(result.conversation_id));

      const connection = peer;
      if (!connection) throw new Error("The live voice connection was closed before it could finish starting.");
      await connection.setRemoteDescription({ type: "answer", sdp: String(result.sdp) });
      if (pendingCloseReason && sessionReady) {
        const reason = pendingCloseReason;
        pendingCloseReason = "";
        closeSession(reason);
      } else if (!sessionReady) {
        setState("thinking", "Finishing live voice connection…");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "VELLARA could not start live voice.";
      answer.textContent = message;
      wantLive = false;
      cleanupConnection();
      setState("paused", "Live voice unavailable");
      transcript.textContent = "Check microphone permission and the live voice configuration, then try again.";
    } finally {
      starting = false;
      toggle.disabled = false;
      toggleLabel.textContent = wantLive ? "End voice session" : "Start live voice";
    }
  };

  const pauseForCall = () => {
    if (!wantLive || pausedForCall) return;
    pausedForCall = true;
    closeSession("Paused while a guest call is active");
  };

  const resumeAfterCall = () => {
    if (!pausedForCall || !wantLive || callActive()) return;
    // If the old session is still closing, leave the pause flag set.
    // The session.closed event will perform the reconnect once cleanup finishes.
    if (sessionReady || starting) return;
    pausedForCall = false;
    void startSession();
  };

  const callObserver = new MutationObserver(() => {
    if (callActive()) pauseForCall();
    else resumeAfterCall();
  });
  callObserver.observe(hero, { attributes: true, attributeFilter: ["data-call-state"] });

  audioButton.addEventListener("click", () => {
    void audio.play().then(() => { audioButton.hidden = true; }).catch(() => {
      answer.textContent = "Browser audio is still blocked. Check the site sound permission and try again.";
    });
  });

  toggle.addEventListener("click", () => {
    if (wantLive) {
      wantLive = false;
      pausedForCall = false;
      closeSession("Microphone off");
    } else {
      wantLive = true;
      void startSession();
    }
  });

  window.addEventListener("pagehide", () => {
    wantLive = false;
    cleanupConnection();
    audio.remove();
    callObserver.disconnect();
    style.remove();
  }, { once: true });

  if (callActive()) {
    setState("paused", "Paused while a guest call is active");
  } else {
    setState("idle", "VELLARA ready");
  }

  summary.addEventListener("vellara:owner-assistant-open", () => {
    host.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
  });
}
