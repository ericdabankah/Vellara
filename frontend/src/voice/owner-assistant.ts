type RecognitionResult = { [index: number]: { transcript: string }; isFinal: boolean };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionInstance = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};

export function mountOwnerVoiceAssistant(hero: HTMLElement, summary: HTMLElement): void {
  const style = document.createElement("style");
  style.textContent = `
    .vellara-owner-voice{position:absolute;z-index:4;right:28px;top:22px;width:min(360px,calc(100% - 40px));color:#F4F1EA;font-family:Inter,Arial,sans-serif}
    .vellara-owner-voice-toggle{display:flex;align-items:center;gap:9px;margin-left:auto;padding:9px 13px;border:1px solid rgba(224,169,59,.5);border-radius:999px;background:rgba(12,35,27,.76);color:#F4F1EA;font:650 11px Inter,Arial,sans-serif;cursor:pointer;box-shadow:0 8px 22px rgba(0,0,0,.16);backdrop-filter:blur(12px)}
    .vellara-owner-voice-toggle:hover{border-color:#E0A93B;background:rgba(18,52,40,.94)}
    .vellara-owner-voice-toggle:focus-visible{outline:2px solid #E0A93B;outline-offset:3px}
    .vellara-owner-voice-dot{width:8px;height:8px;border-radius:50%;background:#8A9289;box-shadow:0 0 0 4px rgba(138,146,137,.12)}
    .vellara-owner-voice[data-state="listening"] .vellara-owner-voice-dot{background:#79C49C;box-shadow:0 0 0 4px rgba(121,196,156,.16)}
    .vellara-owner-voice[data-state="thinking"] .vellara-owner-voice-dot{background:#E0A93B;box-shadow:0 0 0 4px rgba(224,169,59,.17)}
    .vellara-owner-voice[data-state="paused"] .vellara-owner-voice-dot{background:#D98C63;box-shadow:0 0 0 4px rgba(217,140,99,.14)}
    .vellara-owner-voice-panel{display:none;margin-top:10px;padding:14px;border:1px solid rgba(224,169,59,.35);border-radius:15px;background:rgba(12,31,25,.94);box-shadow:0 16px 34px rgba(0,0,0,.22);backdrop-filter:blur(16px)}
    .vellara-owner-voice.is-open .vellara-owner-voice-panel{display:block}
    .vellara-owner-voice-status{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#E0B65F;font-weight:750}
    .vellara-owner-voice-transcript{margin-top:9px;color:rgba(244,241,234,.7);font-size:11px;line-height:1.5;overflow-wrap:anywhere}
    .vellara-owner-voice-answer{margin-top:9px;color:#F4F1EA;font-size:12px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;max-height:132px;overflow:auto}
    .vellara-owner-voice-hint{margin-top:10px;color:rgba(244,241,234,.48);font-size:9px;line-height:1.5}
    .vellara-owner-voice-record{display:flex;gap:7px;margin-top:11px}
    .vellara-owner-voice-record button{height:34px;padding:0 11px;border:1px solid rgba(224,169,59,.45);border-radius:8px;background:rgba(224,169,59,.12);color:#F4F1EA;font:650 10px Inter,Arial,sans-serif;cursor:pointer}
    .vellara-owner-voice-record button:disabled{opacity:.42;cursor:not-allowed}
    .vellara-owner-voice[data-state="recording"] .vellara-owner-voice-dot{background:#D66C61;box-shadow:0 0 0 4px rgba(214,108,97,.18)}
    .vellara-owner-voice-input{display:flex;gap:7px;margin-top:11px}
    .vellara-owner-voice-input input{width:100%;min-width:0;height:36px;border:1px solid rgba(244,241,234,.2);border-radius:8px;background:rgba(255,255,255,.07);color:#fff;padding:0 10px;font:11px Inter,Arial,sans-serif}
    .vellara-owner-voice-input input:focus{outline:2px solid rgba(224,169,59,.55);outline-offset:1px}
    .vellara-owner-voice-input button{flex:none;border:1px solid #D9A43B;border-radius:8px;background:#D9A43B;color:#17291F;padding:0 12px;font:700 10px Inter,Arial,sans-serif;cursor:pointer}
    @media(max-width:760px){.vellara-owner-voice{right:14px;top:12px;width:min(320px,calc(100% - 28px))}.vellara-owner-voice-toggle{padding:8px 11px}}
    @media(prefers-reduced-motion:reduce){.vellara-owner-voice *{transition:none!important}}
  `;
  document.head.append(style);

  const host = document.createElement("section");
  host.className = "vellara-owner-voice";
  host.dataset.state = "idle";
  host.setAttribute("aria-label", "VELLARA owner voice assistant");
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "vellara-owner-voice-toggle";
  toggle.setAttribute("aria-expanded", "false");
  const dot = document.createElement("span");
  dot.className = "vellara-owner-voice-dot";
  const toggleLabel = document.createElement("span");
  toggleLabel.textContent = "Ask VELLARA";
  toggle.append(dot, toggleLabel);
  const panel = document.createElement("div");
  panel.className = "vellara-owner-voice-panel";
  const status = document.createElement("div");
  status.className = "vellara-owner-voice-status";
  status.setAttribute("aria-live", "polite");
  status.textContent = "Assistant off";
  const transcript = document.createElement("div");
  transcript.className = "vellara-owner-voice-transcript";
  transcript.textContent = "Enable the assistant, then say “Hey VELLARA” followed by your question.";
  const answer = document.createElement("div");
  answer.className = "vellara-owner-voice-answer";
  const hint = document.createElement("div");
  hint.className = "vellara-owner-voice-hint";
  hint.textContent = "Groq answers saved business knowledge. Arrivals, collected payments, pending bookings, call activity and occupancy use live workspace records.";
  const recordControls = document.createElement("div");
  recordControls.className = "vellara-owner-voice-record";
  const recordButton = document.createElement("button");
  recordButton.type = "button";
  recordButton.textContent = "Record a question";
  const stopButton = document.createElement("button");
  stopButton.type = "button";
  stopButton.textContent = "Stop & ask";
  stopButton.disabled = true;
  recordControls.append(recordButton, stopButton);
  const manual = document.createElement("form");
  manual.className = "vellara-owner-voice-input";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 500;
  input.placeholder = "Type a question instead…";
  input.setAttribute("aria-label", "Ask VELLARA a question");
  const send = document.createElement("button");
  send.type = "submit";
  send.textContent = "Ask";
  manual.append(input, send);
  panel.append(status, transcript, answer, hint, recordControls, manual);
  host.append(toggle, panel);
  hero.append(host);

  const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  let enabled = false;
  let pausedForCall = false;
  let processing = false;
  let waitingForQuestion = false;
  let recognition: RecognitionInstance | null = null;\n  let recorder: MediaRecorder | null = null;\n  let recordingStream: MediaStream | null = null;\n  let recordingChunks: BlobPart[] = [];\n  let activeAudio: HTMLAudioElement | null = null;

  const callActive = () => {
    const state = String(hero.dataset.callState || "");
    return Boolean(state && !["idle", "ended", "missed", "failed", "transferred"].includes(state));
  };
  const setState = (state: string, label: string) => {
    host.dataset.state = state;
    status.textContent = label;
    toggleLabel.textContent = state === "listening" ? "Listening for VELLARA" : state === "paused" ? "Paused for guest call" : state === "thinking" ? "VELLARA is thinking" : enabled ? "VELLARA is on" : "Ask VELLARA";
  };
  const stopRecognition = () => {
    if (!recognition) return;
    try { recognition.stop(); } catch { /* already stopped */ }
    recognition = null;
  };
  const speak = async (text: string) => {
    if (callActive()) return;
    const adapter = window.VellaraAdapter;
    const spoken = String(text || "").trim().slice(0, 200);
    if (!spoken) return;
    if (adapter?.assistant?.speak) {
      const result = await adapter.assistant.speak(spoken, "hannah");
      if (result?.ok && result.audio_base64) {
        try {
          const binary = atob(result.audio_base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const url = URL.createObjectURL(new Blob([bytes], { type: result.mime_type || "audio/wav" }));
          const audio = new Audio(url);
          activeAudio = audio;
          await new Promise<void>((resolve) => {
            const finish = () => { URL.revokeObjectURL(url); if (activeAudio === audio) activeAudio = null; resolve(); };
            audio.onended = finish;
            audio.onpause = finish;
            audio.onerror = finish;
            audio.play().catch(finish);
          });
          return;
        } catch { /* use browser speech as a fallback */ }
      }
    }
    if ("speechSynthesis" in window && !callActive()) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = "en-GH";
      window.speechSynthesis.speak(utterance);
    }
  };
  const ask = async (question: string) => {
    const api = (window as any).VellaraAdapter;
    if (!api?.kb?.ask) {
      setState("thinking", "Connecting to your secure VELLARA workspace…");
      try { await (window as any).__vellaraAdapterReady; } catch { /* surfaced below */ }
    }
    const adapter = window.VellaraAdapter;
    if (!adapter?.kb?.ask) {
      answer.textContent = "The secure business knowledge service is unavailable. Refresh the desk and try again.";
      setState("idle", "Assistant unavailable");
      return;
    }
    processing = true;
    setState("thinking", "Checking verified business knowledge…");
    transcript.textContent = "You asked: " + question;
    answer.textContent = "";
    try {
      const operational = await adapter.assistant?.answerOperational(question);
      if (operational && !operational.ok) throw new Error(String(operational.why || "Live workspace figures could not be retrieved."));
      if (operational?.matched) {
        answer.textContent = String(operational.answer || "No verified operational answer is available.") + "\\n\\nSource: " + String(operational.source || "workspace records");
        if (!callActive()) await speak(String(operational.answer || ""));
        return;
      }
      const result = await adapter.kb.ask(question);
      if (!result?.ok) throw new Error(String(result?.why || "VELLARA could not answer."));
      answer.textContent = String(result.answer || "I could not find a verified answer.");
      if (result.matched_count) {
        answer.textContent += "\n\nBased on " + result.matched_count + " verified knowledge entr" + (result.matched_count === 1 ? "y." : "ies.");
      }
      if (result.needs_human) answer.textContent += "\nA team member should verify this.";
      if (result.model) answer.textContent += "\n\nAI engine: Groq · " + result.model;
      if (!callActive()) await speak(String(result.answer || ""));
    } catch (error) {
      answer.textContent = error instanceof Error ? error.message : "VELLARA could not answer right now.";
    } finally {
      processing = false;
      if (enabled && !callActive()) startRecognition();
      else if (callActive()) setState("paused", "Paused while a guest call is active");
      else setState("idle", "Assistant ready");
    }
  };

  const processSpeech = (raw: string) => {
    const phrase = raw.trim();
    if (!phrase || processing || callActive()) return;
    const normalized = phrase.toLowerCase().replace(/[.,!?]/g, "").trim();
    const wake = normalized.match(/^(?:hey\s+)?vellara\b[,:\s]*(.*)$/);
    if (wake) {
      const question = String(wake[1] || "").trim();
      if (!question) {
        waitingForQuestion = true;
        setState("listening", "VELLARA awake. Ask your question.");
        transcript.textContent = "Wake phrase detected. I'm listening for your question.";
        return;
      }
      waitingForQuestion = false;
      void ask(question);
      return;
    }
    if (waitingForQuestion) {
      waitingForQuestion = false;
      void ask(phrase);
    }
  };

  const startRecognition = () => {
    if (!enabled || pausedForCall || callActive() || processing || !Recognition) return;
    stopRecognition();
    const instance = new Recognition() as RecognitionInstance;
    recognition = instance;
    instance.lang = "en-GH";
    instance.continuous = true;
    instance.interimResults = false;
    instance.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) processSpeech(event.results[i][0].transcript);
      }
    };
    instance.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        enabled = false;
        setState("idle", "Microphone permission denied");
        transcript.textContent = "Allow microphone access in your browser settings, then enable the assistant again.";
      }
    };
    instance.onend = () => {
      if (recognition === instance) recognition = null;
      if (enabled && !pausedForCall && !callActive() && !processing) startRecognition();
    };
    try {
      instance.start();
      setState("listening", waitingForQuestion ? "VELLARA awake. Ask your question." : "Listening for “Hey VELLARA”…");
    } catch {
      setState("idle", "Microphone could not start");
    }
  };

  const pauseForCall = () => {
    if (pausedForCall) return;
    pausedForCall = true;
    stopRecognition();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    activeAudio?.pause();
    activeAudio = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    if (enabled) setState("paused", "Paused while a guest call is active");
  };
  const resumeAfterCall = () => {
    if (!pausedForCall) return;
    pausedForCall = false;
    if (enabled) startRecognition();
  };
  const callObserver = new MutationObserver(() => {
    if (callActive()) pauseForCall();
    else resumeAfterCall();
  });
  callObserver.observe(hero, { attributes: true, attributeFilter: ["data-call-state"] });

  recordButton.addEventListener("click", async () => {
    if (callActive() || processing || recorder) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      transcript.textContent = "Audio recording is not supported in this browser. Use the question box below.";
      return;
    }
    try {
      recordingStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      stopRecognition();
      recordingChunks = [];
      const preferredType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
      recorder = new MediaRecorder(recordingStream, preferredType ? { mimeType: preferredType } : undefined);
      recorder.ondataavailable = (event) => { if (event.data.size) recordingChunks.push(event.data); };
      recorder.onstop = async () => {
        const recorded = new Blob(recordingChunks, { type: recorder?.mimeType || "audio/webm" });
        recorder = null;
        recordingStream?.getTracks().forEach((track) => track.stop());
        recordingStream = null;
        recordButton.disabled = false;
        stopButton.disabled = true;
        if (callActive()) { setState("paused", "Recording discarded while a guest call is active"); return; }
        if (recorded.size < 1024) {
          setState("idle", "Recording too short");
          transcript.textContent = "I didn't capture enough audio. Record your question again.";
          return;
        }
        processing = true;
        setState("thinking", "Groq Whisper is transcribing…");
        try {
          const result = await window.VellaraAdapter?.assistant?.transcribe(recorded);
          if (!result?.ok) throw new Error(String(result?.why || "The recording could not be transcribed."));
          const question = String(result.text || "").trim();
          if (question.length < 2) throw new Error("No clear question was detected.");
          processing = false;
          await ask(question);
        } catch (error) {
          processing = false;
          answer.textContent = error instanceof Error ? error.message : "The recording could not be transcribed.";
          if (enabled && !callActive()) startRecognition();
          else setState("idle", "Assistant ready");
        }
      };
      recorder.start(250);
      recordButton.disabled = true;
      stopButton.disabled = false;
      host.classList.add("is-open");
      toggle.setAttribute("aria-expanded", "true");
      setState("recording", "Recording. Stop when your question is complete.");
      transcript.textContent = "Speak your question, then select “Stop & ask”.";
    } catch (error) {
      recordingStream?.getTracks().forEach((track) => track.stop());
      recordingStream = null;
      recorder = null;
      recordButton.disabled = false;
      stopButton.disabled = true;
      setState("idle", "Microphone unavailable");
      transcript.textContent = error instanceof Error ? error.message : "Microphone access was unavailable.";
    }
  });
  stopButton.addEventListener("click", () => {
    if (recorder && recorder.state !== "inactive") {
      stopButton.disabled = true;
      setState("thinking", "Sending your recording to Groq Whisper…");
      recorder.stop();
    }
  });

  toggle.addEventListener("click", () => {
    host.classList.toggle("is-open");
    toggle.setAttribute("aria-expanded", String(host.classList.contains("is-open")));
    if (enabled) {
      enabled = false;
      waitingForQuestion = false;
      stopRecognition();
      if (recorder && recorder.state !== "inactive") recorder.stop();
      recordingStream?.getTracks().forEach((track) => track.stop());
      recordingStream = null;
      activeAudio?.pause();
      activeAudio = null;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      setState("idle", "Assistant off");
      toggleLabel.textContent = "Ask VELLARA";
    } else {
      enabled = true;
      pausedForCall = callActive();
      if (pausedForCall) setState("paused", "Paused while a guest call is active");
      else if (Recognition) startRecognition();
      else {
        setState("idle", "Voice recognition unavailable");
        transcript.textContent = "This browser does not support continuous voice recognition. Type your question below.";
      }
    }
  });
  manual.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (question.length < 2) return;
    input.value = "";
    void ask(question);
  });

  if (callActive()) pauseForCall();
  summary.addEventListener("vellara:owner-assistant-open", () => {
    host.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
  });
}
