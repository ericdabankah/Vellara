import { isSupabaseConfigured, supabase } from "./lib/supabase";
import "./frontdesk-design.css";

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
  if (text) element.textContent = text;
  return element;
}

function showMessage(host: HTMLElement, message: string, error = false): void {
  const status = host.querySelector<HTMLElement>("[data-checkin-status]");
  if (!status) return;
  status.textContent = message;
  status.style.color = error ? "#D87970" : "var(--mut)";
}

export function mountCheckinPage(host: HTMLElement): void {
  stopCamera();
  host.innerHTML = `
    <section class="vlr-checkin ck">
      <div class="ck-g">
        <div class="card">
          <h3 class="serif">Scan guest receipt</h3>
          <div class="ck-vw" data-camera-view>
            <video data-camera-video playsinline muted></video>
            <div class="fr"></div>
            <div class="tx" data-camera-label>Camera is off</div>
          </div>
          <form class="ck-in" data-checkin-form>
            <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Scan QR or enter confirmation code" aria-label="Receipt QR or booking confirmation code" required>
            <button class="btn" type="submit">Verify</button>
            <button class="btn o" type="button" data-camera-toggle>Use camera</button>
          </form>
          <p class="sub" data-checkin-status aria-live="polite"></p>
        </div>
        <div class="card" data-checkin-result aria-live="polite">
          <div class="ck-em">Guest verification</div>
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

  const lookup = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    if (!supabase || !isSupabaseConfigured) {
      showMessage(host, "Workspace connection unavailable.", true);
      return;
    }
    const client = supabase;\n    if (!client) { showMessage(host, "Workspace connection unavailable.", true); return; }\n    const orgId = localStorage.getItem("vellara.activeWorkspaceId") || "";
    if (!orgId) {
      showMessage(host, "Select a workspace first.", true);
      return;
    }
    verify.disabled = true;
    verify.textContent = "Verifying";
    showMessage(host, "Checking booking…");
    result.replaceChildren(node("div", "Checking booking…",));
    try {
      const db: any = supabase;
      const { data: reservation, error } = await db.from("reservations")
        .select("id,confirmation_code,status,arrival_date,departure_date,guest_id,room_id,total_amount_minor,currency")
        .eq("organization_id", orgId)
        .ilike("confirmation_code", code)
        .maybeSingle();
      if (error) throw error;
      if (!reservation) throw new Error("No booking found for that code.");
      const [guestResult, roomResult] = await Promise.all([
        db.from("guests").select("full_name,phone_e164").eq("id", reservation.guest_id).maybeSingle(),
        db.from("rooms").select("room_number,room_type").eq("id", reservation.room_id).maybeSingle(),
      ]);
      if (guestResult.error) throw guestResult.error;
      if (roomResult.error) throw roomResult.error;
      const guest = guestResult.data;
      const room = roomResult.data;
      const card = node("div");
      card.className = "ck-guest-card";
      const heading = node("div"); heading.className = "ck-gh";
      const avatar = node("div", (guest?.full_name || "G").slice(0,1).toUpperCase()); avatar.className = "ck-av";
      const identity = node("div");
      identity.append(node("b", guest?.full_name || "Guest"), node("small", reservation.confirmation_code || code));
      heading.append(avatar, identity);
      const meta = node("div"); meta.className = "ck-kv";
      [[room?.room_number || "Unassigned","Room"],[reservation.status.replaceAll("_"," "),"Booking status"],[reservation.arrival_date,"Arrival"],[reservation.departure_date,"Departure"]].forEach(([value,label])=>{const cell=node("div");cell.append(node("small",label),node("b",value));meta.append(cell);});
      card.append(heading,meta);
      if (String(reservation.status).toLowerCase() === "checked_in") {
        const done=node("div","Guest is already checked in.");done.className="ck-al";card.append(done);
      } else if (String(reservation.status).toLowerCase() === "checked_out") {
        const done=node("div","This stay is already closed.");done.className="ck-al";card.append(done);
      } else {
        const action=node("button","Confirm check-in");action.className="btn";action.type="button";
        action.addEventListener("click",async()=>{
          action.disabled=true;action.textContent="Confirming…";
          try {
            const {data,error}=await client.functions.invoke("issue-guest-pass",{body:{reservation_id:reservation.id}});
            if(error)throw error;
            if(!data?.pass?.manual_code)throw new Error(data?.error||"Guest pass could not be issued.");
            const pass=node("div");pass.className="card";pass.style.marginTop="14px";
            pass.append(node("small","GUEST PASS"),node("h3","Check-in complete"),node("b",data.pass.manual_code));
            card.append(pass);action.remove();showMessage(host,"Guest checked in.");
          } catch(error) {
            action.disabled=false;action.textContent="Try again";
            showMessage(host,error instanceof Error?error.message:"Check-in could not be completed.",true);
          }
        });
        card.append(action);
      }
      result.replaceChildren(card);
      showMessage(host,"Booking verified.");
    } catch(error) {
      result.replaceChildren(node("div",error instanceof Error?error.message:"Could not verify booking."));
      showMessage(host,error instanceof Error?error.message:"Verification failed.",true);
    } finally {
      verify.disabled=false;verify.textContent="Verify";
    }
  };
  form.addEventListener("submit",event=>{event.preventDefault();void lookup(input.value);});
  input.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();void lookup(input.value);}});
  cameraButton.addEventListener("click",async()=>{
    if(activeStream){stopCamera();cameraView.classList.remove("on");cameraLabel.textContent="Camera is off";cameraButton.textContent="Use camera";return;}
    try {
      const w=window as any;
      if(!w.BarcodeDetector)throw new Error("QR camera scanning is not supported in this browser. Use a handheld scanner or type the code.");
      activeStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
      video.srcObject=activeStream;await video.play();cameraView.classList.add("on");cameraLabel.textContent="Hold the QR inside the frame";cameraButton.textContent="Stop camera";
      const detector=new w.BarcodeDetector({formats:["qr_code"]});let last=0;
      const tick=async(time:number)=>{if(!activeStream)return;if(time-last>220){last=time;try{const found=await detector.detect(video);if(found[0]?.rawValue){input.value=found[0].rawValue;stopCamera();cameraView.classList.remove("on");cameraButton.textContent="Use camera";void lookup(input.value);return;}}catch{}}activeFrame=requestAnimationFrame(tick);};
      activeFrame=requestAnimationFrame(tick);
    } catch(error) {
      stopCamera();showMessage(host,error instanceof Error?error.message:"Camera could not be opened.",true);
    }
  });
  host.dataset.frontdeskCheckinMounted="true";
}
