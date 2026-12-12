type OwnerAssistantAdapter = {
  assistant?: {
    answerOperational?: (question: string) => Promise<any>;
    recordTurn?: (question: string, answer: string, conversationId?: string | null) => Promise<any>;
    getHistory?: (conversationId: string) => Promise<any>;
  };
  kb?: { ask?: (question: string, options?: any) => Promise<any> };
};

export function mountOwnerCommandPanel(): void {
  if (document.querySelector("[data-vellara-command-root]")) return;

  const style = document.createElement("style");
  style.textContent = `
    [data-vellara-command-root]{font-family:inherit;color:var(--tx)}
    .vc-launch{position:relative;z-index:30;display:inline-flex;align-items:center;gap:9px;min-height:42px;padding:0 16px;border:1px solid rgba(201,161,91,.55);border-radius:999px;background:linear-gradient(145deg,#24251d,#10120f);color:#F3E7CC;font:700 12px inherit;letter-spacing:.02em;box-shadow:0 8px 24px rgba(0,0,0,.18);cursor:pointer;transition:transform .2s,border-color .2s,box-shadow .2s}
    .vc-launch:hover{transform:translateY(-2px);border-color:#D6B06A;box-shadow:0 12px 30px rgba(0,0,0,.24)}
    .vc-spark{width:8px;height:8px;border-radius:50%;background:#C9A15B;box-shadow:0 0 12px #C9A15B}
    .vc-panel{position:fixed;z-index:40;inset:0 0 0 auto;width:min(520px,40vw);min-width:380px;height:100dvh;display:flex;flex-direction:column;background:var(--s1,#fffdf7);color:var(--tx,#15130e);border-left:1px solid var(--line,rgba(96,66,16,.16));box-shadow:-24px 0 70px rgba(12,13,10,.22);transform:translateX(105%);visibility:hidden;transition:transform .32s cubic-bezier(.2,.75,.25,1),visibility .32s;overflow:hidden}
    .vc-panel.open{transform:translateX(0);visibility:visible}
    /* Keep the drawer fully opaque; desk surface tokens are intentionally translucent. */
    :root[data-theme="light"] .vc-panel{background:#fffdf7}
    :root[data-theme="dark"] .vc-panel{background:#11140f}
    @media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .vc-panel{background:#11140f}}
    .vc-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:22px 22px 18px;border-bottom:1px solid var(--line,rgba(96,66,16,.16));background:linear-gradient(120deg,rgba(201,161,91,.12),transparent 65%)}
    .vc-brand{display:flex;align-items:center;gap:12px;min-width:0}
    .vc-mark{width:38px;height:38px;display:grid;place-items:center;border-radius:13px;background:linear-gradient(145deg,#29291f,#10120e);border:1px solid rgba(201,161,91,.5);color:#E8CD94;font-size:17px}
    .vc-title{font-size:15px;font-weight:800;letter-spacing:-.02em}
    .vc-sub{margin-top:3px;color:var(--mut,#756f61);font-size:11px}
    .vc-close{width:36px;height:36px;border:1px solid var(--line,rgba(96,66,16,.16));border-radius:11px;background:var(--s0,rgba(255,251,240,.72));color:var(--tx);font-size:20px;cursor:pointer}
    .vc-close:hover{border-color:#C9A15B}
    .vc-messages{flex:1;min-height:0;overflow:auto;padding:22px;display:flex;flex-direction:column;gap:14px;scroll-behavior:smooth}
    .vc-welcome{padding:17px;border:1px solid var(--line,rgba(96,66,16,.16));border-radius:18px;background:linear-gradient(145deg,rgba(201,161,91,.12),var(--s0,rgba(255,251,240,.72)))}
    .vc-welcome strong{display:block;font-size:14px;margin-bottom:6px}
    .vc-welcome p{margin:0;color:var(--mut,#756f61);font-size:12px;line-height:1.6}
    .vc-suggestions{display:flex;flex-wrap:wrap;gap:8px;margin-top:13px}
    .vc-suggestions button{border:1px solid var(--line,rgba(96,66,16,.16));border-radius:999px;padding:8px 11px;background:var(--s1,#fffdf7);color:var(--tx);font:600 11px inherit;cursor:pointer}
    .vc-suggestions button:hover{border-color:#C9A15B}
    .vc-msg{max-width:88%;padding:12px 14px;border-radius:16px;font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
    .vc-msg.user{align-self:flex-end;background:#273025;color:#F5EBD6;border-bottom-right-radius:5px}
    .vc-msg.assistant{align-self:flex-start;background:var(--s0,rgba(255,251,240,.72));border:1px solid var(--line,rgba(96,66,16,.16));border-bottom-left-radius:5px}
    .vc-msg.error{border-color:rgba(190,74,60,.45)}
    .vc-thinking{align-self:flex-start;color:var(--mut,#756f61);font-size:11px;padding:4px 2px}
    .vc-composer{padding:14px 18px max(18px,env(safe-area-inset-bottom));border-top:1px solid var(--line,rgba(96,66,16,.16));background:var(--s1,#fffdf7)}
    .vc-composebox{display:flex;align-items:flex-end;gap:9px;padding:9px;border:1px solid var(--line,rgba(96,66,16,.16));border-radius:17px;background:var(--s0,rgba(255,251,240,.72));transition:border-color .2s,box-shadow .2s}
    .vc-composebox:focus-within{border-color:#C9A15B;box-shadow:0 0 0 3px rgba(201,161,91,.12)}
    .vc-input{flex:1;min-width:0;max-height:120px;resize:vertical;border:0;outline:0;background:transparent;color:var(--tx);font:12px inherit;line-height:1.5;padding:7px}
    .vc-send{width:38px;height:38px;flex:none;border:0;border-radius:12px;background:linear-gradient(145deg,#EBD29D,#B98D48);color:#211A0C;font-size:17px;font-weight:800;cursor:pointer}
    .vc-send:disabled{opacity:.45;cursor:wait}
    .vc-note{margin:9px 3px 0;color:var(--mut,#756f61);font-size:10px;line-height:1.5}
    @media(max-width:760px){.vc-launch{min-height:40px;padding:0 12px}.vc-panel{width:100%;min-width:0;border-left:0}.vc-head{padding-top:max(18px,env(safe-area-inset-top))}}
    @media(prefers-reduced-motion:reduce){.vc-panel,.vc-launch{transition:none}}
  `;
  document.head.append(style);

  const root = document.createElement("div");
  root.dataset.vellaraCommandRoot = "true";
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "vc-launch";
  launch.innerHTML = '<span class="vc-spark"></span><span>Ask VELLARA</span>';
  launch.setAttribute("aria-haspopup", "dialog");
  launch.setAttribute("aria-expanded", "false");

  const panel = document.createElement("aside");
  panel.className = "vc-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-label", "VELLARA Command");
  const header = document.createElement("header");
  header.className = "vc-head";
  header.innerHTML = '<div class="vc-brand"><div class="vc-mark">✦</div><div><div class="vc-title">VELLARA Command</div><div class="vc-sub">Your operational assistant</div></div></div>';
  const close = document.createElement("button");
  close.type = "button";
  close.className = "vc-close";
  close.setAttribute("aria-label", "Close VELLARA Command");
  close.textContent = "×";
  header.append(close);

  const messages = document.createElement("div");
  messages.className = "vc-messages";
  const welcome = document.createElement("div");
  welcome.className = "vc-welcome";
  welcome.innerHTML = '<strong>What would you like me to check?</strong><p>Ask about your workspace, bookings, guests or property operations. I will only report information I can verify.</p>';
  const suggestions = document.createElement("div");
  suggestions.className = "vc-suggestions";
  ["Check today’s bookings","Show room availability","Review guest enquiries"].forEach(label => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => { input.value = label; void send(); });
    suggestions.append(button);
  });
  welcome.append(suggestions);
  messages.append(welcome);

  const composer = document.createElement("form");
  composer.className = "vc-composer";
  const composebox = document.createElement("div");
  composebox.className = "vc-composebox";
  const input = document.createElement("textarea");
  input.className = "vc-input";
  input.rows = 1;
  input.placeholder = "Message VELLARA…";
  input.setAttribute("aria-label", "Message VELLARA");
  const submit = document.createElement("button");
  submit.className = "vc-send";
  submit.type = "submit";
  submit.textContent = "↑";
  submit.setAttribute("aria-label", "Send message");
  composebox.append(input, submit);
  const note = document.createElement("div");
  note.className = "vc-note";
  note.textContent = "Workspace-aware answers. Actions that change bookings, payments or send messages will require secure workflows and confirmation.";
  composer.append(composebox, note);
  panel.append(header, messages, composer);
  root.append(panel);
  document.body.append(root);
  // The production desk header is a sibling of #owner-desk in the page shell,
  // so do not scope this lookup to the desk content root.
  const headerActions = document.querySelector(".top .tr");
  if (headerActions) {
    headerActions.append(launch);
  } else {
    console.warn("VELLARA Command: header actions were not found; using a fixed fallback launcher.");
    launch.style.position = "fixed";
    launch.style.top = "18px";
    launch.style.right = "24px";
    launch.style.zIndex = "100";
    document.body.append(launch);
  }

  let busy = false;
  let conversationId: string | null = null;
  const workspaceId = () => {
    try { return localStorage.getItem("vellara.activeWorkspaceId") || "active"; } catch { return "active"; }
  };
  const storageKey = () => "vellara.ownerConversationId:" + workspaceId();
  try { conversationId = localStorage.getItem(storageKey()); } catch { /* optional */ }

  let historyLoadedFor: string | null = null;
  async function loadHistory() {
    if (!conversationId || historyLoadedFor === conversationId) return;
    const adapter = (window as any).VellaraAdapter as OwnerAssistantAdapter | undefined;
    if (!adapter?.assistant?.getHistory) return;
    const requestedId = conversationId;
    const result = await adapter.assistant.getHistory(requestedId);
    if (!result?.ok || requestedId !== conversationId) return;
    messages.querySelectorAll(".vc-msg").forEach(node => node.remove());
    for (const item of result.messages || []) {
      if (!["user", "assistant"].includes(String(item.role))) continue;
      bubble(String(item.content || ""), item.role);
    }
    historyLoadedFor = requestedId;
  }

  const open = () => {
    panel.classList.add("open");
    void loadHistory();
    launch.setAttribute("aria-expanded", "true");
    window.setTimeout(() => input.focus(), 330);
  };
  const shut = () => {
    panel.classList.remove("open");
    launch.setAttribute("aria-expanded", "false");
    launch.focus();
  };
  launch.addEventListener("click", open);
  close.addEventListener("click", shut);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel.classList.contains("open")) shut();
  });

  const bubble = (value: string, role: "user" | "assistant" | "error") => {
    const node = document.createElement("div");
    node.className = "vc-msg " + (role === "error" ? "assistant error" : role);
    node.textContent = value;
    messages.append(node);
    messages.scrollTop = messages.scrollHeight;
  };

  async function send() {
    const question = input.value.trim();
    if (!question || busy) return;
    input.value = "";
    bubble(question, "user");
    busy = true;
    submit.disabled = true;
    const waiting = document.createElement("div");
    waiting.className = "vc-thinking";
    waiting.textContent = "VELLARA is checking your workspace…";
    messages.append(waiting);
    messages.scrollTop = messages.scrollHeight;
    try {
      const adapter = (window as any).VellaraAdapter as OwnerAssistantAdapter | undefined;
      if (!adapter?.assistant?.answerOperational || !adapter?.assistant?.recordTurn || !adapter?.kb?.ask) {
        throw new Error("The secure workspace connection is not ready. Refresh the desk and try again.");
      }
      const operational = await adapter.assistant.answerOperational(question);
      let answer = "";
      if (operational?.ok && operational.matched) {
        answer = String(operational.answer || "I could not verify that information.");
      } else {
        const result = await adapter.kb.ask(question, { conversation_id: conversationId, response_mode: "text" });
        if (!result?.ok) throw new Error(String(result?.why || operational?.why || "I could not verify an answer from your business knowledge."));
        answer = String(result.answer || "I could not find a verified answer.");
        if (result.needs_human) answer += "\n\nThis needs a team member to verify before acting.";
        if (result.conversation_id) conversationId = String(result.conversation_id);
      }
      const saved = await adapter.assistant.recordTurn(question, answer, conversationId);
      if (saved?.ok && saved.conversation_id) conversationId = String(saved.conversation_id);
      try { if (conversationId) localStorage.setItem(storageKey(), conversationId); } catch { /* server history remains available */ }
      bubble(answer, "assistant");
    } catch (error) {
      bubble(error instanceof Error ? error.message : "Something went wrong while checking your workspace.", "error");
    } finally {
      waiting.remove();
      busy = false;
      submit.disabled = false;
      input.focus();
    }
  }
  composer.addEventListener("submit", event => { event.preventDefault(); void send(); });
}
