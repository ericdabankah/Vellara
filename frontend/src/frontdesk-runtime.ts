import { isSupabaseConfigured, supabase } from "./lib/supabase";
import "./frontdesk-design.css";
import { deskMoney, readDeskStays, renderDeskStayRow, deskElement, deskInitials } from "./native-desk-stays";

let activeStream: MediaStream | null = null;
let activeFrame = 0;

function stopCamera(): void {
  if (activeFrame) cancelAnimationFrame(activeFrame);
  activeFrame = 0;
  activeStream?.getTracks().forEach((track) => track.stop());
  activeStream = null;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function showMessage(host: HTMLElement, message: string, error = false): void {
  const status = host.querySelector<HTMLElement>("[data-checkin-status]");
  if (!status) return;
  status.textContent = message;
  status.setAttribute("role", error ? "alert" : "status");
  status.style.color = error ? "#D87970" : "var(--mut)";
}

async function ensurePassQrCode(): Promise<void> {
  if ((window as any).qrcode) return;
  await new Promise<void>(resolve => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-vellara-qr]');
    if (existing) { existing.addEventListener("load", () => resolve(), { once: true }); existing.addEventListener("error", () => resolve(), { once: true }); return; }
    const script = document.createElement("script");
    script.dataset.vellaraQr = "true";
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value.length === 10 ? value + "T12:00:00" : value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-GH", {
    day: "numeric", month: "short", year: "numeric",
  }).format(date);
}

function addFact(parent: HTMLElement, label: string, value: string): void {
  const cell = node("div");
  cell.append(node("small", label), node("b", value || "Not recorded"));
  parent.append(cell);
}

export function mountCheckinPage(host: HTMLElement): void {
  stopCamera();
  host.innerHTML = `
    <section class="vlr-checkin ck">
      <div class="ck-g">
        <div class="card">
          <h3 class="serif">Find by confirmation code</h3>
          <p class="sub">Scan the reservation QR with the camera or a handheld scanner, or type the code.</p>
          <div class="ck-vw" data-camera-view>
            <video data-camera-video playsinline muted></video>
            <div class="fr"></div>
            <div class="tx" data-camera-label>Camera is off</div>
          </div>
          <form class="ck-in" data-checkin-form>
            <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Confirmation code" aria-label="Confirmation code" required>
            <button class="btn" type="submit">Find</button>
            <button class="btn o" type="button" data-camera-toggle>Use camera</button>
          </form>
          <p class="sub" data-checkin-status aria-live="polite"></p>
          <h3 class="serif" style="margin-top:20px">Arrivals today</h3>
          <div data-checkin-arrivals class="ck-arrivals" aria-live="polite"><div class="ck-em">Loading arrivals…</div></div>
        </div>
        <div class="card" data-checkin-result aria-live="polite">
          <h3 class="serif">Reservation</h3><p class="sub">Details appear here after you find a reservation.</p><div class="ck-em">Waiting for a code…</div>
        </div>
      </div>
    </section>`;

  const form = host.querySelector<HTMLFormElement>("[data-checkin-form]")!;
  const input = form.elements.namedItem("code") as HTMLInputElement;
  const verify = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const result = host.querySelector<HTMLElement>("[data-checkin-result]")!;
  const cameraButton = host.querySelector<HTMLButtonElement>("[data-camera-toggle]")!;
  const video = host.querySelector<HTMLVideoElement>("[data-camera-video]")!;
  const cameraView = host.querySelector<HTMLElement>("[data-camera-view]")!;
  const cameraLabel = host.querySelector<HTMLElement>("[data-camera-label]")!;

  const arrivals = host.querySelector<HTMLElement>("[data-checkin-arrivals]")!;
  let selectedId = "";
  const refreshArrivals = async () => {
    try {
      const stays = await readDeskStays("confirmed");
      if (!host.isConnected) return;
      arrivals.replaceChildren(...(stays.length ? stays.map(stay => renderDeskStayRow(stay, stay.id === selectedId, stay.room + " · " + stay.code, () => { if (verify.disabled) return; input.value = stay.code; void lookup(stay.code); })) : [deskElement("div", "No confirmed arrivals.", "ck-em")]));
    } catch (error) {
      if (host.isConnected) arrivals.replaceChildren(deskElement("div", error instanceof Error ? error.message : "Arrivals could not be loaded.", "ck-em"));
    }
  };
  const lookup = async (raw: string) => {
    const code = raw.trim();
    if (!code || verify.disabled) return;
    if (!supabase || !isSupabaseConfigured) {
      showMessage(host, "Workspace connection unavailable.", true);
      return;
    }
    const orgId = localStorage.getItem("vellara.activeWorkspaceId") || "";
    if (!orgId) {
      showMessage(host, "Select a workspace first.", true);
      return;
    }

    verify.disabled = true;
    verify.textContent = "Verifying…";
    input.disabled = true;
    showMessage(host, "Checking reservation…");
    result.replaceChildren(node("div", "Retrieving reservation details…"));

    try {
      const db: any = supabase;
      const { data: reservation, error } = await db.from("reservations")
        .select("id,confirmation_code,status,arrival_date,departure_date,guest_id,room_id,total_amount_minor,currency,property_id")
        .eq("organization_id", orgId)
        .ilike("confirmation_code", code.replace(/[\\%_]/g, c => "\\" + c))
        .maybeSingle();
      if (error) throw error;
      if (!reservation) throw new Error("No reservation matches that confirmation code.");

      const [guestResult, roomResult] = await Promise.all([
        db.from("guests").select("full_name,phone_e164,email").eq("id", reservation.guest_id).maybeSingle(),
        db.from("rooms").select("room_number,room_type,status").eq("id", reservation.room_id).eq("organization_id", orgId).eq("property_id", reservation.property_id).maybeSingle(),
      ]);
      if (guestResult.error) throw guestResult.error;
      if (roomResult.error) throw roomResult.error;

      selectedId = String(reservation.id);
      void refreshArrivals();
      const guest = guestResult.data;
      const room = roomResult.data;
      const status = String(reservation.status || "").toLowerCase();
      const card = node("div");
      card.className = "ck-guest-card";
      const heading = node("div");
      heading.className = "ck-gh";
      const avatar = node("div", deskInitials(guest?.full_name || "Guest"));
      avatar.className = "ck-av";
      const identity = node("div");
      identity.append(node("b", guest?.full_name || "Guest"), node("small", reservation.confirmation_code || code));
      const statusBadge = node("span", status.replaceAll("_", " ") || "Unknown");
      statusBadge.className = "vp-t";
      heading.append(avatar, identity, statusBadge);

      const meta = node("div");
      meta.className = "ck-kv";
      addFact(meta, "Room", room?.room_number ? String(room.room_number) : "Not assigned");
      addFact(meta, "Stay", formatDate(reservation.arrival_date) + " to " + formatDate(reservation.departure_date));
      addFact(meta, "Total", deskMoney(reservation.total_amount_minor == null ? null : Number(reservation.total_amount_minor) / 100, reservation.currency || "GHS"));
      let amountPaid: number | null = null;
      try {
        const f = await db.from("folios").select("id,deposit_held").eq("stay_id", reservation.id).maybeSingle();
        if (!f.error && f.data) {
          const payments = await db.from("payments").select("amount").eq("folio_id", f.data.id).eq("status", "paid");
          if (!payments.error) amountPaid = Number(f.data.deposit_held || 0) + (payments.data || []).reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);
        }
      } catch { /* Never infer paid status from a reservation total. */ }
      addFact(meta, "Paid", deskMoney(amountPaid, reservation.currency || "GHS"));

      const contact = node("div");
      contact.className = "ck-sec";
      contact.textContent = [guest?.phone_e164, guest?.email].filter(Boolean).join(" · ") || "No guest contact details saved.";
      card.append(heading, meta, contact);

      if (status === "checked_in") {
        const done = node("div", "This guest is already checked in. The existing pass has not been reissued.");
        done.className = "ck-ok";
        card.append(done);
      } else if (status === "checked_out") {
        const done = node("div", "This stay has already been checked out and cannot be checked in again here.");
        done.className = "ck-al";
        card.append(done);
      } else if (status !== "confirmed") {
        const blocked = node("div", "This reservation is not confirmed. Only confirmed reservations can be checked in.");
        blocked.className = "ck-al";
        card.append(blocked);
      } else if (!reservation.guest_id || !guest) {
        const blocked = node("div", "A guest profile must be linked to this reservation before check-in.");
        blocked.className = "ck-al";
        card.append(blocked);
      } else if (!reservation.room_id || !room) {
        const blocked = node("div", "Assign a room to this reservation before check-in.");
        blocked.className = "ck-al";
        card.append(blocked);
      } else if (String(room.status).toLowerCase() !== "available") {
        const blocked = node("div", "The assigned room is not marked available. Resolve the room status before check-in.");
        blocked.className = "ck-al";
        card.append(blocked);
      } else {
        const verifyBox = node("div"); verifyBox.className = "ck-vf";
        const label = node("label"); label.className = "ck-ck";
        const idCheck = node("input"); idCheck.type = "checkbox";
        label.append(idCheck, document.createTextNode(" Photo ID shows the name " + (guest.full_name || "Guest")));
        const action = node("button", "Check in and issue guest pass");
        action.className = "btn ck-act";
        action.type = "button"; action.disabled = true;
        idCheck.addEventListener("change", () => { action.disabled = !idCheck.checked; });
        verifyBox.append(label, action);
        action.addEventListener("click", async () => {
          if (!idCheck.checked || action.disabled || !host.isConnected) return;
          action.disabled = true; idCheck.disabled = true; verify.disabled = true; input.disabled = true;
          action.textContent = "Issuing guest pass…";
          try {
            const { data, error } = await supabase!.functions.invoke("issue-guest-pass", {
              body: { reservation_id: reservation.id },
            });
            if (error) throw error;
            if (!data?.pass?.manual_code || !data?.pass?.token || !data?.pass?.expires_at) {
              throw new Error(data?.error || "The check-in service returned an incomplete guest pass.");
            }

            const pass = node("section");
            pass.className = "ck-pass-result";
            pass.style.marginTop = "16px";
            const passHeading = node("div");
            passHeading.className = "ck-kicker";
            passHeading.textContent = "GUEST ACCESS PASS";
            const title = node("h3", "Check-in complete");
            const codeLabel = node("small", "MANUAL ACCESS CODE");
            codeLabel.style.display = "block";
            codeLabel.style.marginTop = "16px";
            const manualCode = node("code", String(data.pass.manual_code));
            manualCode.className = "ck-pass-code";
            const expiry = node("p", "Valid until " + formatDate(data.pass.expires_at));
            expiry.className = "sub";
            const note = node("p", "Share this code with the checked-in guest through your approved guest communication channel. It is a credential, so treat it as private.");
            note.className = "sub";
            const copy = node("button", "Copy access code");
            copy.type = "button";
            copy.className = "btn o";
            copy.addEventListener("click", async () => {
              try {
                await navigator.clipboard.writeText(String(data.pass.manual_code));
                showMessage(host, "Copied");
                showMessage(host, "Guest access code copied. Share it privately with the checked-in guest.");
              } catch {
                copy.textContent = "Copy unavailable";
              }
            });
            const qrSection = node("div");
            qrSection.className = "ck-rq";
            const qrTitle = node("small", "SCAN TO VERIFY AT CHECK-OUT");
            const qrFrame = node("div");
            qrFrame.className = "qr";
            qrFrame.setAttribute("aria-label", "Guest access pass QR code");
            const qrHint = node("p", "This QR contains a private, expiring access credential. Share it only with the checked-in guest.");
            qrHint.className = "sub";
            qrSection.append(qrTitle, qrFrame, qrHint);
            pass.append(passHeading, title, qrSection, codeLabel, manualCode, expiry, copy, note);
            card.append(pass);
            void ensurePassQrCode().then(() => {
              const makeQr = (window as any).qrcode;
              if (!makeQr || !qrFrame.isConnected) {
                qrFrame.textContent = "QR display is unavailable. Use the secure manual access code below.";
                return;
              }
              try {
                const qr = makeQr(0, "M");
                qr.addData(String(data.pass.token));
                qr.make();
                qrFrame.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
                const svg = qrFrame.querySelector("svg");
                if (svg) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Private guest pass QR code"); }
              } catch {
                qrFrame.textContent = "QR display is unavailable. Use the secure manual access code below.";
              }
            });
            verifyBox.remove();
            void refreshArrivals();
            showMessage(host, "Guest checked in and a new access pass was issued.");
          } catch (error) {
            action.disabled = !idCheck.checked; idCheck.disabled = false;
            action.textContent = "Try again";
            showMessage(host, error instanceof Error ? error.message : "Check-in could not be completed.", true);
          } finally { verify.disabled = false; input.disabled = false; }
        });
        card.append(verifyBox);
      }

      result.replaceChildren(card);
      showMessage(host, "Reservation verified. Review the guest and room details before confirming check-in.");
    } catch (error) {
      result.replaceChildren(node("div", error instanceof Error ? error.message : "Could not verify reservation."));
      showMessage(host, error instanceof Error ? error.message : "Verification failed.", true);
    } finally {
      verify.disabled = false;
      verify.textContent = "Find";
      input.disabled = false;
    }
  };

  form.addEventListener("submit", event => {
    event.preventDefault();
    void lookup(input.value);
  });

  cameraButton.addEventListener("click", async () => {
    if (activeStream) {
      stopCamera();
      cameraView.classList.remove("on");
      cameraLabel.textContent = "Camera is off";
      cameraButton.textContent = "Use camera";
      return;
    }
    try {
      const w = window as any;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is unavailable in this browser. Enter the confirmation code instead.");
      if (!w.BarcodeDetector) throw new Error("QR camera scanning is not supported in this browser. Use a handheld scanner or type the confirmation code.");
      activeStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      video.srcObject = activeStream;
      await video.play();
      cameraView.classList.add("on");
      cameraLabel.textContent = "Hold the reservation QR inside the frame";
      cameraButton.textContent = "Stop camera";
      const detector = new w.BarcodeDetector({ formats: ["qr_code"] });
      let last = 0;
      const tick = async (time: number) => {
        if (!activeStream) return;
        if (!host.isConnected || host.closest("[hidden]")) { stopCamera(); return; }
        if (time - last > 220) {
          last = time;
          try {
            const found = await detector.detect(video);
            if (found[0]?.rawValue) {
              input.value = String(found[0].rawValue).trim();
              stopCamera();
              cameraView.classList.remove("on");
              cameraLabel.textContent = "Camera is off";
              cameraButton.textContent = "Use camera";
              void lookup(input.value);
              return;
            }
          } catch {
            // A transient camera frame failure should not terminate scanning.
          }
        }
        if (activeStream) activeFrame = requestAnimationFrame(tick);
      };
      activeFrame = requestAnimationFrame(tick);
    } catch (error) {
      stopCamera();
      cameraView.classList.remove("on");
      cameraLabel.textContent = "Camera is off";
      cameraButton.textContent = "Use camera";
      showMessage(host, error instanceof Error ? error.message : "Camera could not be opened.", true);
    }
  });

  host.dataset.frontdeskCheckinMounted = "true";
  host.addEventListener("vellara:frontdesk-refresh", () => { void refreshArrivals(); });
  void refreshArrivals();
}
