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
    .vellara-owner-voice{position:absolute;z-index:4;right:26px;top:22px;width:min(340px,calc(100% - 40px));color:var(--htx);font-family:inherit;pointer-events:none}
    .vellara-owner-voice-toggle{display:inline-flex;align-items:center;gap:7px;margin-bottom:8px;padding:7px 10px;border:1px solid var(--hbd);border-radius:999px;background:var(--hbg);color:var(--htx);font-family:inherit;font-size:10px;font-weight:650;line-height:1.2;cursor:pointer;pointer-events:auto;box-shadow:var(--hsh)}
    .vellara-owner-voice-panel{display:block;margin-top:0;padding:13px 15px;border:1px solid var(--hbd);border-radius:16px;background:var(--hbg);color:var(--htx);box-shadow:var(--hsh);backdrop-filter:blur(14px)}
    .vellara-owner-voice-status{font-size:10px;letter-spacing:.09em;text-transform:uppercase;color:var(--hac);font-weight:750}
    .vellara-owner-voice-transcript{margin-top:7px;color:var(--h70);font-size:11px;line-height:1.5;overflow-wrap:anywhere}
    .vellara-owner-voice-answer{margin-top:8px;color:var(--htx);font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;max-height:112px;overflow:auto}
    .vellara-owner-voice-hint,.vellara-owner-voice-record,.vellara-owner-voice-input{display:none}
    .vellara-owner-voice[data-state="listening"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hdot);box-shadow:0 0 0 4px var(--hchipbg);vertical-align:1px}
    .vellara-owner-voice[data-state="thinking"] .vellara-owner-voice-status:before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--hac);vertical-align:1px}
    .vellara-owner-voice[data-state="paused"] .vellara-owner-voice-status{color:var(--hdtx)}
    #hero[data-owner-assistant-state="listening"] #orb{animation:vellara-orbit-listening 2.8s ease-in-out infinite;filter:drop-shadow(0 0 14px rgba(214,176,106,.34));will-change:transform,filter}
    #hero[data-owner-assistant-state="thinking"] #orb{animation:vellara-orbit-thinking .9s ease-in-out infinite;filter:brightness(1.18) drop-shadow(0 0 24px rgba(214,176,106,.7));will-change:transform,filter}
    #hero[data-owner-assistant-state="speaking"] #orb{animation:vellara-orbit-speaking .72s ease-in-out infinite;filter:brightness(1.28) drop-shadow(0 0 30px rgba(214,176,106,.82));will-change:transform,filter}
    #hero[data-owner-assistant-state="thinking"] .spot,#hero[data-owner-assistant-state="speaking"] .spot{opacity:1;filter:brightness(1.3)}
    #hero[data-owner-assistant-state="paused"] #orb{filter:saturate(.65);opacity:.72}
    @keyframes vellara-orbit-listening{0%,100%{transform:scale(1)}50%{transform:scale(1.025)}}
    @keyframes vellara-orbit-thinking{0%,100%{transform:scale(.985) rotate(-1deg)}50%{transform:scale(1.035) rotate(1deg)}}
    @keyframes vellara-orbit-speaking{0%,100%{transform:scale(1)}50%{transform:scale(1.055)}}
    @media(max-width:760px){.vellara-owner-voice{right:14px;top:12px;width:min(300px,calc(100% - 28px))}.vellara-owner-voice-panel{padding:10px 12px}}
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
  let enabled = true;
  let greeted = false;
  let pausedForCall = false;
  let processing = false;
  let waitingForQuestion = false;
  let conversationActiveUntil = 0;
  let conversationId: string | null = null;
  let pendingConversationSave: Promise<void> | null = null;
  let wakeAcknowledged = false;
  let recognition: RecognitionInstance | null = null;
  let recognitionRestartTimer: number | null = null;
  let recorder: MediaRecorder | null = null;
  let recordingStream: MediaStream | null = null;
  let recordingChunks: BlobPart[] = [];
  let activeAudio: HTMLAudioElement | null = null;

  const withTimeout = <T>(task: Promise<T>, ms: number, label: string): Promise<T> => new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(label)), ms);
    task.then((value) => { window.clearTimeout(timer); resolve(value); }, (error) => { window.clearTimeout(timer); reject(error); });
  });
  const callActive = () => {
    const state = String(hero.dataset.callState || "");
    return Boolean(state && !["idle", "ended", "missed", "failed", "transferred"].includes(state));
  };
  const setState = (state: string, label: string) => {
    host.dataset.state = state;
    hero.dataset.ownerAssistantState = state;
    status.textContent = label;
    toggleLabel.textContent = enabled ? "Turn microphone off" : "Turn microphone on";
    toggle.setAttribute("aria-label", enabled ? "Turn VELLARA microphone off" : "Turn VELLARA microphone on");
  };
  const stopRecognition = () => {
    if (!recognition) return;
    try { recognition.stop(); } catch { /* already stopped */ }
    recognition = null;
  };
  const speakQuick = (text: string) => {
    if (!enabled || callActive() || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-GB";
    utterance.rate = 1;
    utterance.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const female = voices.find((voice) => /female|samantha|zira|aria|jenny/i.test(voice.name) && /^en[-_]/i.test(voice.lang));
    if (female) utterance.voice = female;
    setState("speaking", "VELLARA responding…");
    utterance.onend = () => {
      if (!enabled || callActive()) return;
      if (processing) setState("thinking", "VELLARA is working…");
      else setState("listening", "Listening for “Hey VELLARA”…");
    };
    utterance.onerror = utterance.onend;
    window.speechSynthesis.speak(utterance);
  };
  const turnMicrophoneOff = () => {
    enabled = false;
    waitingForQuestion = false;
    wakeAcknowledged = false;
    conversationActiveUntil = 0;
    stopRecognition();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    activeAudio?.pause();
    activeAudio = null;
    setState("paused", "Microphone off");
    transcript.textContent = "VELLARA is no longer listening. Use the microphone control to turn listening back on.";
  };
  const speak = async (text: string) => {
    if (callActive() || !enabled) return;
    const adapter = window.VellaraAdapter;
    const spoken = String(text || "").trim().slice(0, 200);
    setState("speaking", "VELLARA speaking…");
    if (!spoken) return;
    let audioPlayed = false;
    if (adapter?.assistant?.speak) {
      const result = await withTimeout(adapter.assistant.speak(spoken, "autumn"), 9000, "Voice generation took too long. Switching to the browser voice.");
      if (!enabled || callActive()) return;
      if (result?.ok && result.audio_base64) {
        try {
          const binary = atob(result.audio_base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const url = URL.createObjectURL(new Blob([bytes], { type: result.mime_type || "audio/wav" }));
          const audio = new Audio(url);
          audio.playbackRate = 1.05;
          audio.preservesPitch = true;
          activeAudio = audio;
          await new Promise<void>((resolve) => {
            const finish = () => { URL.revokeObjectURL(url); if (activeAudio === audio) activeAudio = null; resolve(); };
            audio.onended = finish;
            audio.onpause = finish;
            audio.onerror = finish;
            audio.play().then(() => { audioPlayed = true; }).catch(finish);
          });
          if (audioPlayed) return;
        } catch { /* use browser speech as a fallback */ }
      }
    }
    if ("speechSynthesis" in window && !callActive()) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = "en-GB";
      utterance.rate = 1;
      utterance.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const female = voices.find((voice) => /female|samantha|zira|aria|jenny/i.test(voice.name) && /^en[-_]/i.test(voice.lang));
      if (female) utterance.voice = female;
      window.speechSynthesis.speak(utterance);
    }
  };
  const resolveDeskCommand = (question: string): { tab: string; label: string } | null => {
    const value = question.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
    if (/\b(open|show|go to|take me to|switch to)\b.*\b(properties|property)\b/.test(value)) return { tab: "properties", label: "properties" };
    if (/\b(open|show|go to|take me to|switch to)\b.*\b(bookings?|reservations?)\b/.test(value)) return { tab: "bookings", label: "bookings" };
    if (/\b(open|show|go to|take me to|switch to)\b.*\b(guest inbox|inbox|guests)\b/.test(value)) return { tab: "inbox", label: "guest inbox" };
    if (/\b(open|show|go to|take me to|switch to)\b.*\b(ai calls?|call records|calls)\b/.test(value)) return { tab: "calls", label: "AI calls and records" };
    if (/\b(open|show|go to|take me to|switch to)\b.*\b(desk|home|command center)\b/.test(value)) return { tab: "command", label: "the main desk" };
    return null;
  };

  const ask = async (question: string) => {
    if (processing || !enabled || callActive()) return;
    processing = true;
    stopRecognition();
    setState("thinking", "VELLARA is checking…");
    transcript.textContent = "You asked: " + question;
    answer.textContent = "I'm checking that now.";
    speakQuick("I'm checking that now.");
    const deskCommand = resolveDeskCommand(question);
    if (deskCommand) {
      setState("thinking", "Opening " + deskCommand.label + "…");
      transcript.textContent = "You asked: " + question;
      answer.textContent = "Opening " + deskCommand.label + ".";
      window.dispatchEvent(new CustomEvent("vellara:desk-navigate", { detail: { tab: deskCommand.tab } }));
      try { await speak("Opening " + deskCommand.label + "."); }
      finally { processing = false; if (enabled && !callActive()) startRecognition(); }
      return;
    }
    const api = (window as any).VellaraAdapter;
    if (!api?.kb?.ask) {
      setState("thinking", "Connecting to your secure VELLARA workspace…");
      try {
        await withTimeout(Promise.resolve((window as any).__vellaraAdapterReady), 8000, "VELLARA's secure workspace connection did not become ready. Refresh the desk and try again.");
      } catch (error) {
        processing = false;
        answer.textContent = error instanceof Error ? error.message : "VELLARA's workspace connection failed.";
        setState("idle", "Assistant unavailable");
        if (enabled && !callActive()) startRecognition();
        return;
      }
    }
    const adapter = window.VellaraAdapter;
    if (!adapter?.kb?.ask) {
      processing = false;
      answer.textContent = "The secure business knowledge service is unavailable. Refresh the desk and try again.";
      setState("idle", "Assistant unavailable");
      if (enabled && !callActive()) startRecognition();
      return;
    }
    setState("thinking", "Checking verified business knowledge…");
    try {
      if (pendingConversationSave) await withTimeout(pendingConversationSave, 8000, "Saving the previous conversation took too long.");
      const operational = adapter.assistant?.answerOperational
        ? await withTimeout(adapter.assistant.answerOperational(question), 15000, "The live workspace lookup timed out. Please try again.")
        : null;
      if (operational && !operational.ok) throw new Error(String(operational.why || "Live workspace figures could not be retrieved."));
      if (operational?.matched) {
        const spokenAnswer = String(operational.answer || "No verified operational answer is available.");
        answer.textContent = spokenAnswer + "\\n\\nSource: " + String(operational.source || "workspace records");
        const saveTurn = adapter.assistant?.recordTurn(question, spokenAnswer, conversationId);
        if (saveTurn) {
          pendingConversationSave = Promise.resolve(saveTurn).then((savedTurn) => {
            if (savedTurn?.ok) conversationId = savedTurn.conversation_id;
            else if (savedTurn && !savedTurn.ok) transcript.textContent += "\nConversation memory could not be saved. Follow-up context may not persist.";
          }).catch(() => {
            transcript.textContent += "\nConversation memory could not be saved. Follow-up context may not persist.";
          }).finally(() => { pendingConversationSave = null; });
        }
        if (!callActive() && enabled) await speak(spokenAnswer);
        return;
      }
      const result = await withTimeout(adapter.kb.ask(question, { conversation_id: conversationId }), 20000, "VELLARA's answer service took too long. Please try again.");
      if (!result?.ok) throw new Error(String(result?.why || "VELLARA could not answer."));
      conversationId = result.conversation_id || conversationId;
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
      else if (!enabled) setState("paused", "Microphone off");
      else setState("idle", "Assistant ready");
    }
  };

  const processSpeech = (raw: string) => {
    const phrase = raw.trim();
    if (!phrase || callActive()) return;
    const normalized = phrase.toLowerCase().replace(/[.,!?]/g, "").trim();
    const stopPhrase = normalized.replace(/^(?:hey\s+)?vellara\s*/, "").trim();
    if (/^(?:stop listening|pause listening|microphone off|turn (?:the )?microphone off|go to sleep|sleep|that'?s all|thats all|that'?s enough|we'?re done|goodbye|be quiet|quiet|stop)$/.test(stopPhrase)) {
      turnMicrophoneOff();
      return;
    }
    if (processing) return;
    const wake = normalized.match(/(?:^|\b)(?:hey\s+)?vellara\b[,:\s]*(.*)$/);
    if (wake) {
      const question = String(wake[1] || "").trim();
      if (!question) {
        waitingForQuestion = true;
        setState("listening", "VELLARA awake. Ask your question.");
        transcript.textContent = "Wake phrase detected. I'm listening for your question.";
        if (!wakeAcknowledged) speakQuick("Yes, I am here.");
        wakeAcknowledged = false;
        return;
      }
      wakeAcknowledged = false;
      waitingForQuestion = false;
      conversationActiveUntil = Date.now() + 45000;
      void ask(question);
      return;
    }
    if (waitingForQuestion) {
      waitingForQuestion = false;
      conversationActiveUntil = Date.now() + 45000;
      void ask(phrase);
      return;
    }
    if (Date.now() < conversationActiveUntil) {
      conversationActiveUntil = Date.now() + 45000;
      void ask(phrase);
    }
  };

  const startRecognition = () => {
    if (!enabled || pausedForCall || callActive() || processing || !Recognition) return;
    stopRecognition();
    const instance = new Recognition() as RecognitionInstance;
    recognition = instance;
    // Chrome's Web Speech service does not reliably support the en-GH locale. Use a broadly supported English locale for wake detection.
    instance.lang = "en-GB";
    instance.continuous = true;
    instance.interimResults = true;
    instance.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const heard = result[0].transcript;
        if (!result.isFinal) {
          const interim = heard.toLowerCase().replace(/[.,!?]/g, "").trim();
          if (/\b(?:hey\s+)?vellara\b/.test(interim) && !wakeAcknowledged) {
            wakeAcknowledged = true;
            waitingForQuestion = true;
            setState("listening", "VELLARA awake. Go ahead.");
            transcript.textContent = "Wake phrase detected. Listening for your request.";
            speakQuick("Yes, I am here.");
          }
        } else {
          processSpeech(heard);
        }
      }
    };
    instance.onerror = (event) => {
      const error = String(event.error || "unknown");
      if (error === "not-allowed" || error === "service-not-allowed") {
        enabled = false;
        setState("paused", "Microphone permission denied");
        transcript.textContent = "Allow microphone access for this site in Chrome, then turn the microphone back on here.";
      } else if (error === "language-not-supported") {
        enabled = false;
        setState("paused", "Voice language unavailable");
        transcript.textContent = "This browser does not support the selected speech language. VELLARA has stopped retrying to avoid a restart loop.";
      } else if (error === "audio-capture") {
        setState("paused", "Microphone unavailable");
        transcript.textContent = "Chrome cannot access a microphone. Check that the microphone is connected and not being used exclusively by another app.";
      } else if (error !== "no-speech" && error !== "aborted") {
        setState("idle", "Voice connection interrupted");
        transcript.textContent = "Speech recognition reported: " + error + ". VELLARA will retry shortly.";
      }
    };
    instance.onend = () => {
      const wasCurrent = recognition === instance;
      if (wasCurrent) recognition = null;
      if (wasCurrent && enabled && !pausedForCall && !callActive() && !processing) {
        if (recognitionRestartTimer !== null) window.clearTimeout(recognitionRestartTimer);
        recognitionRestartTimer = window.setTimeout(() => { recognitionRestartTimer = null; startRecognition(); }, 650);
      }
    };
    try {
      instance.start();
      setState("listening", waitingForQuestion ? "VELLARA awake. Go ahead." : "Listening for “Hey VELLARA”…");
      if (!greeted) {
        greeted = true;
        window.setTimeout(() => { if (enabled && !callActive()) void speak("Hello, I’m VELLARA. How are you today? What can I help you with?"); }, 650);
      }
    } catch {
      setState("idle", "Microphone permission needed");
      transcript.textContent = "Allow microphone access for this site in your browser. This is a one-time permission, not an Ask button. Reload the desk after allowing it.";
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

  // The visible microphone control is the manual way to resume after a voice-off command.
  toggle.addEventListener("click", () => {
    if (enabled) turnMicrophoneOff();
    else {
      enabled = true;
      waitingForQuestion = false;
      setState("listening", "Listening for “Hey VELLARA”…");
      startRecognition();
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
  else if (Recognition) startRecognition();
  else {
    setState("idle", "Voice recognition unavailable");
    transcript.textContent = "This browser does not support hands-free voice recognition. Try the latest Chrome or Edge desktop browser.";
  }
  summary.addEventListener("vellara:owner-assistant-open", () => {
    host.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
  });
}
