import { esc, fmtDateTime } from "./format";
import { navigate } from "./route";
import { selectOnArrival } from "./store";
import { empty, mountDeskPage } from "./ui";
import { mountCheckinPage } from "../frontdesk-runtime";
import { mountCheckoutPage } from "../checkout-runtime";
import { mountReceiptPage } from "../receipt-runtime";

/** mountCheckinPage stops any running camera before it renders; mounting it into a detached node is the supported way to release the camera when leaving the tab. */
const releaseCamera = () => mountCheckinPage(document.createElement("div"));

export function mountFrontDesk(el: HTMLElement): void {
  mountDeskPage(el, {
    page: "frontdesk",
    sub: (tab) => ({ checkin: "Find the reservation, then issue the guest pass", checkout: "Finalize a stay. The backend checks the balance and issues the receipt", receipts: "Final receipts are saved snapshots and cannot be edited", activity: "What the desk and the receptionist have done recently" })[tab] ?? "",
    actions: () => `<button type="button" class="btn" data-dk-nav="bookings/walkin">+ Walk-in booking</button>`,
    needsData: (tab) => tab === "activity",
    render: (tab, body, data) => {
      if (tab !== "checkin") releaseCamera();
      if (tab === "checkin") { body.innerHTML = `<div class="dk-embed" data-host></div>`; return mountCheckinPage(body.firstElementChild as HTMLElement); }
      if (tab === "checkout") { body.innerHTML = `<div class="dk-embed" data-host></div>`; return mountCheckoutPage(body.firstElementChild as HTMLElement); }
      if (tab === "receipts") { body.innerHTML = `<div class="dk-embed" data-host></div>`; return mountReceiptPage(body.firstElementChild as HTMLElement); }
      const events = data?.events ?? [];
      body.innerHTML = `<div class="card"><h3>Activity</h3>${events.length ? events.map((e) => `<div class="dk-row"><div><b>${esc(e.summary || e.event_type.replaceAll("_", " "))}</b><small>${esc(e.event_type.replaceAll("_", " "))}${e.entity_type ? ` · ${esc(e.entity_type)}` : ""}</small></div><div class="e"><small>${esc(fmtDateTime(e.created_at))}</small>${e.entity_type === "reservation" && e.entity_id ? `<br><button type="button" class="btn o" style="min-height:30px;padding:0 11px;margin-top:4px" data-res="${esc(e.entity_id)}">Open</button>` : ""}</div></div>`).join("") : empty("No activity yet", "Check-ins, check-outs, walk-ins and receptionist actions are listed here.")}</div>`;
      body.onclick = (event) => { const b = (event.target as HTMLElement).closest<HTMLElement>("[data-res]"); if (b) { selectOnArrival("bookings", b.dataset.res || ""); navigate("bookings", "all"); } };
    },
  });
}