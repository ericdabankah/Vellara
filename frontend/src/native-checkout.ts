import { checkoutApi, checkoutIdempotencyKey } from "./checkout-runtime";
import { deskDate, deskElement as el, deskInitials, deskMoney, readDeskStays, renderDeskStayRow, type DeskStay } from "./native-desk-stays";

/** Approved Desk layout. The existing checkout API remains the only payment and finalization boundary. */
export function mountNativeCheckout(host: HTMLElement, openReceipts: () => void): void {
  host.innerHTML = `<div class="ck-g"><div class="card"><h3 class="serif">In house</h3><div data-in-house><div class="ck-em">Loading stays…</div></div></div><div class="card" data-checkout-detail><div class="ck-em">Select a stay.</div></div></div>`;
  const list = host.querySelector<HTMLElement>("[data-in-house]")!;
  const detail = host.querySelector<HTMLElement>("[data-checkout-detail]")!;
  let stays: DeskStay[] = [];
  let selected: DeskStay | null = null;
  let verified: any = null;
  let folio: Awaited<ReturnType<typeof checkoutApi.getFolio>> | null = null;
  let busy = false;
  let paymentRef = "", paymentUrl = "";
  let done = false;
  let stream: MediaStream | null = null;
  let frame = 0;
  let context = 0;
  const org = localStorage.getItem("vellara.activeWorkspaceId") || "";
  const current = () => host.isConnected && host.getClientRects().length > 0 && !host.closest("[hidden]") && (localStorage.getItem("vellara.activeWorkspaceId") || "") === org;
  const stopCamera = () => { cancelAnimationFrame(frame); stream?.getTracks().forEach(track => track.stop()); stream = null; };
  const button = (text: string, cls: string, fn: () => void) => { const b = el("button", text, cls); b.type = "button"; b.addEventListener("click", fn); return b; };
  const input = (placeholder: string, label: string) => { const i = el("input"); i.placeholder = placeholder; i.setAttribute("aria-label", label); i.autocomplete = "off"; return i; };
  const fact = (label: string, value: string) => { const cell = el("div"); cell.append(el("small", label), el("b", value)); return cell; };
  const amount = () => folio ? Math.round((folio.items.reduce((s: number, i: [string, number]) => s + Number(i[1]), 0) - folio.deposit - folio.paid) * 100) / 100 : null;
  const select = (stay: DeskStay) => {
    if (busy || paymentRef) return;
    stopCamera(); context++; selected = stay; verified = folio = null; paymentRef = paymentUrl = ""; done = false;
    drawList(); drawDetail();
  };
  const drawList = () => {
    list.replaceChildren(...(stays.length ? stays.map(stay => renderDeskStayRow(stay, selected?.id === stay.id, stay.room + " · leaves " + deskDate(stay.to), () => select(stay))) : [el("div", "Nobody is checked in.", "ck-em")]));
  };
  const refresh = async () => {
    try {
      const rows = await readDeskStays("checked_in");
      if (!current()) return;
      stays = rows;
      if (!selected && stays.length) select(stays[0]); else drawList();
    } catch (err) { if (current()) list.replaceChildren(el("div", err instanceof Error ? err.message : "Could not load stays.", "ck-em")); }
  };
  const drawDetail = () => {
    detail.replaceChildren();
    if (!selected) { detail.append(el("div", "Select a stay.", "ck-em")); return; }
    const stay = selected;
    const heading = el("div", "", "ck-gh");
    const identity = el("div"); identity.append(el("b", stay.guest), el("small", stay.code + " · " + stay.room));
    heading.append(el("div", deskInitials(stay.guest), "ck-av"), identity);
    detail.append(heading);
    const kv = el("div", "", "ck-kv");
    kv.append(fact("Folio total", deskMoney(folio ? folio.items.reduce((sum: number, item: [string, number]) => sum + Number(item[1]), 0) : null, stay.currency)), fact("Paid", deskMoney(folio ? folio.paid + folio.deposit : null, stay.currency)), fact("Outstanding", deskMoney(amount(), stay.currency)), fact("Leaves", deskDate(stay.to)));
    detail.append(kv);
    if (done) return;
    const status = el("div", "", "ck-al"); status.hidden = true; status.setAttribute("role", "status");
    const message = (text: string, error = true) => { status.hidden = !text; status.className = error ? "ck-al" : "ck-ok"; status.textContent = text; };
    if (!verified) {
      const vf = el("div", "", "ck-vf");
      vf.append(el("h3", "Verify guest pass", "serif"));
      const camView = el("div", "", "ck-vw"), video = el("video"); video.playsInline = true; video.muted = true;
      const cameraLabel = el("div", "Camera is off", "tx"); camView.append(video, el("div", "", "fr"), cameraLabel); vf.append(camView);
      const form = el("form", "", "ck-in"), code = input("Guest access code", "Guest access code"), last4 = input("Last 4 phone digits", "Last four digits of guest phone"); last4.inputMode = "numeric"; last4.maxLength = 4; code.required = last4.required = true;
      const verifyButton = el("button", "Verify", "btn"); verifyButton.type = "submit";
      const verify = async (credential: string) => {
        if (busy || !credential.trim() || !current()) return;
        busy = true; stopCamera(); verifyButton.disabled = true; message("Verifying pass…", false);
        const at = context;
        try {
          const result = await checkoutApi.verifyToken(credential);
          if (!current() || at !== context) return;
          if (String(result.stay.id) !== stay.id) throw new Error("This pass belongs to a different stay.");
          if (!result.checks.every((check: any[]) => Boolean(check[2]))) throw new Error("Pass verification was refused.");
          const loaded = await checkoutApi.getFolio(stay.id);
          if (!current() || at !== context) return;
          verified = result; folio = loaded; busy = false;
          drawDetail();
        } catch (err) { message(err instanceof Error ? err.message : "Verification failed."); }
        finally { busy = false; verifyButton.disabled = false; }
      };
      const camera = button("Use camera", "btn o", () => {
        if (stream) { stopCamera(); camView.classList.remove("on"); camera.textContent = "Use camera"; return; }
        void (async () => {
          try {
            const Detector = (window as any).BarcodeDetector;
            if (!Detector || !navigator.mediaDevices?.getUserMedia) throw new Error("Camera scanning is unavailable. Enter the access code instead.");
            const captured = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
            if (!current() || !camView.isConnected) { captured.getTracks().forEach(t => t.stop()); return; }
            stream = captured; video.srcObject = stream; await video.play(); camView.classList.add("on"); cameraLabel.textContent = "Hold the guest pass in the frame"; camera.textContent = "Stop camera";
            const detector = new Detector({ formats: ["qr_code"] }); let last = 0;
            const tick = async (t: number) => {
              if (!stream) return;
              if (!current() || !camView.isConnected) { stopCamera(); return; }
              if (t - last > 250) { last = t; try { const found = await detector.detect(video); if (found[0]?.rawValue) { stopCamera(); void verify(String(found[0].rawValue)); return; } } catch { /* transient frame failure */ } }
              if (stream) frame = requestAnimationFrame(tick);
            };
            frame = requestAnimationFrame(tick);
          } catch (err) { stopCamera(); message(err instanceof Error ? err.message : "Camera could not open."); }
        })();
      });
      form.append(code, last4, verifyButton, camera);
      form.addEventListener("submit", event => { event.preventDefault(); if (!/^\d{4}$/.test(last4.value.trim())) { message("Enter the last four digits of the guest's phone."); return; } void verify(code.value.trim() + ":" + last4.value.trim()); });
      vf.append(form, status); detail.append(vf); return;
    }
    const vf = el("div", "", "ck-vf");
    const checkbox = (label: string) => { const wrap = el("label", "", "ck-ck"), check = el("input"); check.type = "checkbox"; wrap.append(check, document.createTextNode(" " + label)); vf.append(wrap); return check; };
    const id = checkbox("Photo ID shows the name " + stay.guest);
    const balance = amount();
    let payButton: HTMLButtonElement | null = null;
    let method: HTMLSelectElement | null = null;
    if (balance != null && balance > 0) {
      const alert = el("div", "Outstanding balance of " + deskMoney(balance, stay.currency) + ".", "ck-al");
      method = el("select"); method.setAttribute("aria-label", "Payment method");
      for (const [value, label] of [["momo", "Mobile money"], ["card", "Card"]]) { const option = el("option", label); option.value = value; method.append(option); }
      const selectedMethod = method;
      payButton = button(paymentRef ? "Check payment status" : "Collect payment", "btn o", () => {
        if (busy || !id.checked || !current()) return;
        const popup = paymentRef ? null : window.open("about:blank", "_blank");
        if (!paymentRef && !popup) { message("Allow pop-ups to open Paystack."); return; }
        busy = true; sync();
        void (async () => {
          try {
            if (!paymentRef) {
              const started = await checkoutApi.startPayment(stay.id, selectedMethod.value);
              paymentRef = started.ref; paymentUrl = started.authorization_url;
              if (started.status === "pending") { if (popup && paymentUrl) popup.location.href = paymentUrl; message("Payment pending. Check status after the guest pays.", false); return; }
              popup?.close();
            }
            const payment = await checkoutApi.pollPayment(paymentRef);
            if (payment.status === "paid") { folio = await checkoutApi.getFolio(stay.id); paymentRef = paymentUrl = ""; busy = false; drawDetail(); }
            else if (payment.status === "failed") { paymentRef = paymentUrl = ""; message("Payment failed or was abandoned. You may retry."); }
            else { if (payment.authorization_url) paymentUrl = payment.authorization_url; message("Payment is still pending. No second payment has been started.", false); }
          } catch (err) { if (!paymentUrl) popup?.close(); message(err instanceof Error ? err.message : "Could not confirm payment."); }
          finally { busy = false; sync(); }
        })();
      });
      alert.append(el("div"), method, payButton); vf.append(alert);
    } else if (balance != null && balance < 0) vf.append(el("div", "Overpaid folio. A manager must resolve the balance before checkout.", "ck-al"));
    const key = checkbox("Room key returned"), room = checkbox("Room checked"), damage = checkbox("Report damage or a missing item");
    const report = el("textarea"); report.placeholder = "Describe the damage or missing item"; report.setAttribute("aria-label", "Manager review report"); report.hidden = true; vf.append(report);
    const finish = button("Finalize check-out", "btn ck-act", () => {
      if (busy || !current() || !id.checked || !key.checked || (!room.checked && !damage.checked) || (damage.checked ? !report.value.trim() : amount() !== 0)) return;
      busy = true; sync(); message(damage.checked ? "Sending for manager review…" : "Finalizing checkout…", false);
      void (async () => {
        try {
          if (damage.checked) { await checkoutApi.sendManagerReview(report.value.trim()); message("Manager review requested. Stay remains open.", false); finish.disabled = true; done = true; return; }
          const latestFolio = await checkoutApi.getFolio(stay.id); folio = latestFolio;
          if (amount() !== 0) { busy = false; drawDetail(); return; }
          const result = await checkoutApi.complete(stay.id, checkoutIdempotencyKey(stay.id), { keyReturned: key.checked, roomChecked: room.checked });
          done = true; stopCamera(); detail.replaceChildren(heading, el("div", "Checked out. Receipt " + result.receipt.no, "ck-ok"));
          const receiptActions = el("div", "", "ck-btns");
          receiptActions.append(button("Open receipt", "btn", openReceipts), button("Copy secure receipt link", "btn o", () => { void navigator.clipboard.writeText(String(result.receipt.url)).then(() => message("Receipt link copied.", false)).catch(() => message("Copy unavailable.")); }));
          detail.append(receiptActions, status); status.hidden = true; void refresh();
        } catch (err) { message(err instanceof Error ? err.message : "Checkout could not be confirmed. Check the stay before retrying."); }
        finally { busy = false; sync(); }
      })();
    });
    const sync = () => {
      report.hidden = !damage.checked;
      room.disabled = busy || damage.checked;
      for (const control of [id, key, damage, report]) control.disabled = busy || done;
      if (method) method.disabled = busy || !!paymentRef;
      if (payButton) { payButton.disabled = busy || !id.checked || done; payButton.textContent = paymentRef ? "Check payment status" : "Collect payment"; }
      finish.textContent = damage.checked ? "Send to manager review" : "Finalize check-out";
      finish.disabled = busy || done || !id.checked || !key.checked || (damage.checked ? !report.value.trim() : !room.checked || amount() !== 0);
    };
    [id, key, room, damage, report].forEach(control => control.addEventListener("input", sync));
    vf.append(finish, status); detail.append(vf); sync();
  };
  host.addEventListener("vellara:frontdesk-refresh", () => { void refresh(); });
  void refresh();
}
