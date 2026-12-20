import { isSupabaseConfigured, supabase } from "./lib/supabase";
import "./walkin-design.css";

type Property = { id:string; name:string; currency_override:string|null };
type Room = { id:string; property_id:string; room_number:string; room_type:string; capacity:number; nightly_rate_minor:number|null; currency:string; status:string; room_type_id:string };
type Reservation = { room_id:string|null; arrival_date:string; departure_date:string; status:string };
const $ = <T extends HTMLElement>(root:ParentNode,selector:string) => root.querySelector<T>(selector);
const esc = (value:unknown) => String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const todayLocal = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
const plusDays = (date:string,n:number) => { const d=new Date(date+"T12:00:00");d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
const money = (minor:number,currency="GHS") => new Intl.NumberFormat("en-GH",{style:"currency",currency,maximumFractionDigits:2}).format(minor/100);
const normalizeGhanaPhone = (input:string):string|null => {
  const digits=input.replace(/\D/g,"");
  if(digits.length===10&&/^0[25]/.test(digits))return "+233"+digits.slice(1);
  if(digits.length===12&&digits.startsWith("233")&&/^233[25]/.test(digits))return "+"+digits;
  return null;
};

export async function mountWalkinBooking(host:HTMLElement,onSaved?:(result:any)=>void):Promise<void>{
  const client=supabase;
  if(!client||!isSupabaseConfigured){host.innerHTML='<div class="wk"><div class="card">Workspace connection is unavailable.</div></div>';return;}
  const orgId=localStorage.getItem("vellara.activeWorkspaceId")||"";
  if(!orgId){host.innerHTML='<div class="wk"><div class="card">Select a workspace before creating a booking.</div></div>';return;}
  const state={propertyId:"",roomId:"",name:"",phone:"",arrival:todayLocal(),nights:1,adults:1,children:0,discount:"",reason:"",payment:"cash",email:"",checkin:false};
  let properties:Property[]=[];
  let rooms:Room[]=[];
  let reservations:Reservation[]=[];
  let rates=new Map<string,number>();
  let saving=false;
  const load=async()=>{
    const [p,r,t]=await Promise.all([
      client.from("properties").select("id,name,currency_override").eq("organization_id",orgId).eq("status","active").order("name"),
      client.from("rooms").select("id,property_id,room_number,room_type,capacity,nightly_rate_minor,currency,status,room_type_id").eq("organization_id",orgId).eq("status","available").order("room_number"),
      client.from("room_types").select("id,default_nightly_rate_minor").eq("organization_id",orgId).eq("is_active",true)
    ]);
    if(p.error)throw p.error;if(r.error)throw r.error;if(t.error)throw t.error;
    properties=(p.data||[]) as Property[];rooms=(r.data||[]) as Room[];
    rates=new Map<string,number>((t.data||[]).map((x:any)=>[x.id,Number(x.default_nightly_rate_minor||0)] as [string,number]));
    if(!state.propertyId)state.propertyId=properties[0]?.id||"";
    await loadReservations();
  };
  const loadReservations=async()=>{
    if(!state.propertyId){reservations=[];return;}
    const {data,error}=await client.from("reservations").select("room_id,arrival_date,departure_date,status").eq("organization_id",orgId).eq("property_id",state.propertyId).in("status",["pending","confirmed","checked_in"]).lt("arrival_date",plusDays(state.arrival,state.nights)).gt("departure_date",state.arrival);
    if(error)throw error;reservations=(data||[]) as Reservation[];
  };
  const availableRooms=()=>rooms.filter(r=>r.property_id===state.propertyId&&r.capacity>=state.adults+state.children&&!reservations.some(b=>b.room_id===r.id&&b.arrival_date<plusDays(state.arrival,state.nights)&&b.departure_date>state.arrival));
  const rate=(r:Room)=>Number(r.nightly_rate_minor??rates.get(r.room_type_id)??0);
  const selected=()=>rooms.find(r=>r.id===state.roomId);
  const calc=()=>{const r=selected(),sub=r?rate(r)*state.nights:0,discount=Math.min(sub,Math.max(0,Math.round(Number(state.discount||0)*100)));return{sub,discount,total:sub-discount,departure:plusDays(state.arrival,state.nights)};};
  const render=()=>{
    const p=properties.find(x=>x.id===state.propertyId);const c=calc();const av=availableRooms();
    const canCheckin=state.arrival===todayLocal()&&state.payment==="cash";
    host.innerHTML=`<div class="wk">
      <div class="wk-h"><div><em>${esc(p?.name||"Front desk")}</em><h1 class="serif">Walk-in booking</h1><p>Book a guest arriving at the property.</p></div><button type="button" class="btn o" id="wk-close">Close</button></div>
      <div class="wk-g">
       <div class="card">
        <div class="wk-sec"><h2 class="serif"><i>1</i>Guest</h2><div class="wk-f">
         <div><label for="wk-phone">Phone number</label><input id="wk-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0244 000 000" value="${esc(state.phone)}"></div>
         <div><label for="wk-name">Full name</label><input id="wk-name" type="text" autocomplete="name" placeholder="Guest's full name" value="${esc(state.name)}"></div>
        </div><span class="h">Returning guests are matched by phone number.</span></div>
        <div class="wk-sec"><h2 class="serif"><i>2</i>Stay</h2>
         <div class="wk-f">
          <div><label for="wk-property">Property</label><select id="wk-property">${properties.map(x=>`<option value="${x.id}" ${x.id===state.propertyId?"selected":""}>${esc(x.name)}</option>`).join("")}</select></div>
          <div><label for="wk-arrival">Check-in date</label><input id="wk-arrival" type="date" min="${todayLocal()}" value="${state.arrival}"></div>
          <div><span class="lb">Nights</span><div class="wk-st" data-step="nights"><button type="button" aria-label="Fewer nights">−</button><b>${state.nights}</b><button type="button" aria-label="More nights">+</button></div><span class="h">Departure ${c.departure}</span></div>
          <div><span class="lb">Adults</span><div class="wk-st" data-step="adults"><button type="button" aria-label="Fewer adults">−</button><b>${state.adults}</b><button type="button" aria-label="More adults">+</button></div></div>
          <div><span class="lb">Children</span><div class="wk-st" data-step="children"><button type="button" aria-label="Fewer children">−</button><b>${state.children}</b><button type="button" aria-label="More children">+</button></div></div>
         </div>
         <span class="lb" style="margin-top:14px">Available rooms</span><div class="wk-rm" id="wk-rooms">${av.map(r=>`<button type="button" data-room="${r.id}" class="${state.roomId===r.id?"a":""}"><b>${esc(r.room_number)} · ${esc(r.room_type)}</b><small>${money(rate(r),p?.currency_override||r.currency)} per night · up to ${r.capacity}</small></button>`).join("")||'<p class="sub">No available rooms match these dates and guest count.</p>'}</div>
        </div>
        <div class="wk-sec"><h2 class="serif"><i>3</i>Payment</h2><div class="wk-seg" id="wk-payment"><button type="button" data-payment="cash" class="${state.payment==="cash"?"a":""}">Cash</button><button type="button" data-payment="momo" class="${state.payment==="momo"?"a":""}">Mobile Money</button><button type="button" data-payment="later" class="${state.payment==="later"?"a":""}">Pay later</button></div>
         ${state.payment==="momo"?'<div class="wk-f"><div class="w"><label for="wk-email">Guest email address</label><input id="wk-email" type="email" autocomplete="email" placeholder="guest@example.com" value="'+esc(state.email)+'" required><span class="h">Paystack sends the secure Mobile Money checkout to this email. The guest completes payment on the hosted page.</span></div></div>':'<p class="h">Mobile Money payments are verified by Paystack before VELLARA marks the booking as paid.</p>'}
         <div class="wk-f"><div><label for="wk-discount">Discount (GHS)</label><input id="wk-discount" type="number" min="0" step="0.01" value="${esc(state.discount)}" placeholder="0.00"></div>${c.discount>0?`<div><label for="wk-reason">Reason for discount</label><input id="wk-reason" value="${esc(state.reason)}" placeholder="Required"></div>`:""}</div>
        </div>
        <div class="wk-sec"><h2 class="serif"><i>4</i>After booking</h2>
         <div class="wk-sw"><div><b>Check in now</b><small>${canCheckin?"Checks the guest in after cash payment.":state.payment==="later"?"Available after payment is recorded.":"Only available for today's arrival."}</small></div><button type="button" id="wk-checkin" class="wk-tg ${state.checkin&&canCheckin?"on":""}" ${canCheckin?"":"disabled"} aria-pressed="${state.checkin&&canCheckin}"></button></div>
         <span class="h">Government ID details are not collected here until encrypted ID storage is configured.</span>
        </div>
       </div>
       <div class="card wk-sm"><h3 class="serif">Summary</h3><p class="sub">Review the details before confirming.</p>
        <div class="row"><span>Guest</span><b>${esc(state.name)||"Not entered"}</b></div><div class="row"><span>Room</span><b>${selected()?esc(selected()!.room_number):"Choose a room"}</b></div>
        <div class="row"><span>Stay</span><b>${state.arrival} to ${c.departure}</b></div><div class="row"><span>${state.nights} night(s)</span><b>${selected()?(rate(selected()!)>0?money(c.sub,p?.currency_override||"GHS"):"Rate not configured"):"Select a room first"}</b></div>
        ${c.discount?`<div class="row"><span>Discount</span><b>− ${money(c.discount,p?.currency_override||"GHS")}</b></div>`:""}
        <div class="row"><span>Total</span><b class="serif tot">${selected()&&rate(selected()!)>0?money(c.total,p?.currency_override||"GHS"):"Not calculated"}</b></div><div class="row"><span>Payment</span><span class="wk-t ${state.payment==="later"||state.payment==="momo"?"q":""}">${state.payment==="cash"?"Cash":state.payment==="momo"?"Mobile Money":"Pay later"}</span></div>
        <ul class="wk-ul"><li>Creates the walk-in booking and guest record together</li><li>Blocks the room for the selected dates</li><li>${state.payment==="cash"?"Records cash against the staff member":state.payment==="momo"?"Starts secure Paystack Mobile Money checkout":"Leaves the booking unpaid"}</li><li>Writes an audit entry</li></ul>
        <button type="button" class="btn wk-go" id="wk-save" ${saving||!selected()||rate(selected()!)<=0?"disabled":""}>${saving?"Saving…":"Confirm walk-in booking"}</button><div class="er" id="wk-error" role="alert"></div>
       </div>
      </div>
    </div>`;
    const bind=(id:string,key:keyof typeof state)=>{const input=$(host,"#"+id) as HTMLInputElement|null;if(input)input.addEventListener("input",()=>{(state as any)[key]=input.value;if(key==="discount"||key==="name"){const pos=input.selectionStart;render();const next=$(host,"#"+id) as HTMLInputElement|null;next?.focus();if(pos!==null)next?.setSelectionRange(pos,pos);}else if(key==="phone"){} });};
    $(host,"#wk-close")?.addEventListener("click",()=>{const dialog=host.closest("dialog");if(dialog instanceof HTMLDialogElement)dialog.close();});
    bind("wk-name","name");bind("wk-phone","phone");bind("wk-discount","discount");bind("wk-email","email");
    $(host,"#wk-property")?.addEventListener("change",async e=>{state.propertyId=(e.target as HTMLSelectElement).value;state.roomId="";await loadReservations();render();});
    $(host,"#wk-arrival")?.addEventListener("change",async e=>{state.arrival=(e.target as HTMLInputElement).value;state.roomId="";await loadReservations();render();});
    Array.from(host.querySelectorAll<HTMLButtonElement>(".wk-st button")).forEach(button=>button.addEventListener("click",()=>{const stepper=button.closest<HTMLElement>("[data-step]");if(!stepper)return;const key=stepper.dataset.step as "nights"|"adults"|"children";const delta=button.getAttribute("aria-label")?.startsWith("Fewer")?-1:1;const minimum=key==="children"?0:1;state[key]=Math.max(minimum,Math.min(30,state[key]+delta));state.roomId="";void loadReservations().then(render);}));
    $(host,"#wk-rooms")?.addEventListener("click",e=>{const b=(e.target as HTMLElement).closest<HTMLButtonElement>("[data-room]");if(b){state.roomId=b.dataset.room||"";render();}});
    $(host,"#wk-reason")?.addEventListener("input",e=>{state.reason=(e.target as HTMLInputElement).value;});
    $(host,"#wk-payment")?.addEventListener("click",e=>{const b=(e.target as HTMLElement).closest<HTMLButtonElement>("[data-payment]");if(b){state.payment=b.dataset.payment as "cash"|"later"|"momo";if(state.payment!=="cash")state.checkin=false;render();}});
    $(host,"#wk-checkin")?.addEventListener("click",()=>{state.checkin=!state.checkin;render();});
    $(host,"#wk-save")?.addEventListener("click",()=>void save());
  };
  const save=async()=>{
    if(saving)return;
    const setError=(message:string)=>{const currentError=$(host,"#wk-error");if(currentError)currentError.textContent=message;};
    let c:ReturnType<typeof calc>;
    try{c=calc();}catch(e){setError((e as any)?.message||"Could not calculate this booking. Check the stay dates and room rate.");return;}
    if(state.name.trim().length<2){setError("Enter the guest's full name.");return;}
    const normalizedPhone=normalizeGhanaPhone(state.phone);
    if(!normalizedPhone){setError("Enter a valid Ghana mobile number, e.g. 0593068102 or 0243123456.");return;}
    if(state.payment==="momo"&&!/^\S+@\S+\.\S+$/.test(state.email.trim())){setError("Enter a valid guest email address for Mobile Money checkout.");return;}
    if(!selected()){setError("Choose an available room.");return;}
    if(rate(selected()!)<=0){setError("This room has no configured nightly rate. Add a valid room rate before confirming the booking.");return;}
    if(c.discount>0&&state.reason.trim().length<3){setError("A reason is required for the discount.");return;}
    if(state.checkin&&(!canCheckinNow()||state.payment!=="cash")){setError("Immediate check-in requires today's arrival and cash payment.");return;}
    saving=true;render();
    try{
      const {data,error:rpcError}=await (client as any).rpc("create_walkin_booking",{
        p_property_id:state.propertyId,p_room_id:state.roomId,p_guest_name:state.name.trim(),p_guest_phone:normalizedPhone,
        p_arrival_date:state.arrival,p_departure_date:c.departure,p_adults:state.adults,p_children:state.children,
        p_discount_amount_minor:c.discount,p_discount_reason:state.reason.trim(),p_payment_method:state.payment,p_checkin_now:state.checkin,p_guest_email:state.payment==="momo"?state.email.trim():null
      });
      if(rpcError)throw rpcError;
      const result=data as any;
      let checkoutUrl:string|null=null;
      let paymentRef:string|null=null;
      let checkoutError:string|null=null;
      const startMobileMoney=async()=>{
        const {data:checkout,error}=await client.functions.invoke("checkout-payment-start",{
          body:{stayId:result.reservation_id,method:"momo"},
          headers:{"Idempotency-Key":"walkin:"+result.reservation_id+":"+crypto.randomUUID()}
        });
        if(error)throw error;
        if(!checkout?.authorization_url||!checkout?.ref)throw new Error(checkout?.error||"Paystack did not return a secure checkout link.");
        checkoutUrl=String(checkout.authorization_url);paymentRef=String(checkout.ref);checkoutError=null;
      };
      if(state.payment==="momo"){
        try{await startMobileMoney();}catch(e){checkoutError=(e as any)?.message||"The booking was created, but Mobile Money checkout could not start. Retry below.";}
      }
      const renderConfirmation=(paymentState:string)=>{
        const isPaid=paymentState==="paid";
        host.innerHTML=`<div class="wk"><div class="wk-rc"><div class="wk-rh"><small>${esc(properties.find(x=>x.id===state.propertyId)?.name||"Property")}</small><b class="serif">Booking confirmation</b></div><div class="wk-ra"><small>${isPaid?"Amount paid":"Amount due"}</small><b class="serif">${money(result.total_amount_minor,result.currency)}</b><span class="wk-t ${isPaid?"":"x"}" style="margin-top:8px">${isPaid?(state.payment==="momo"?"Paid · Mobile Money":"Paid · Cash"):paymentState==="failed"?"Payment not completed":state.payment==="momo"?"Awaiting Mobile Money payment":"Unpaid"}</span></div><div class="wk-rr"><div><span>Guest</span><b>${esc(state.name)}</b></div><div><span>Room</span><b>${esc(selected()?.room_number||"")}</b></div><div><span>Stay</span><b>${state.arrival} to ${c.departure}</b></div><div><span>Booking</span><b>${esc(result.confirmation_code)} · Walk-in</b></div><div><span>Status</span><b>${esc(String(result.status).replaceAll("_"," "))}</b></div></div>${result.guest_pass?.manual_code?`<div class="wk-rq"><code>${esc(result.guest_pass.manual_code)}</code><small>Secure guest pass code. Keep this for check-in verification.</small></div>`:""}${state.payment==="momo"&&!isPaid?`<div class="wk-rq"><b>Mobile Money checkout</b><small>${checkoutError?esc(checkoutError):"Payment is not complete until Paystack confirms it."}</small>${checkoutUrl?`<a class="btn wk-go" id="wk-open-pay" href="${esc(checkoutUrl)}" target="_blank" rel="noopener noreferrer">Open secure Paystack checkout</a>`:""}${paymentRef?`<small>Payment reference: ${esc(paymentRef)}</small><button class="btn o" type="button" id="wk-verify-pay">Verify payment status</button>`:""}${!checkoutUrl?'<button class="btn o" type="button" id="wk-retry-pay">Retry Mobile Money checkout</button>':""}<div class="er" id="wk-pay-error" role="status"></div></div>`:""}<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px"><button class="btn" type="button" id="wk-done">Done</button><button class="btn o" type="button" id="wk-print">Print confirmation</button></div></div></div>`;
        $(host,"#wk-done")?.addEventListener("click",()=>{const dialog=host.closest("dialog");if(dialog instanceof HTMLDialogElement)dialog.close();});
        $(host,"#wk-print")?.addEventListener("click",()=>window.print());
        $(host,"#wk-verify-pay")?.addEventListener("click",()=>void verifyPayment());
        $(host,"#wk-retry-pay")?.addEventListener("click",async()=>{
          const button=$(host,"#wk-retry-pay") as HTMLButtonElement|null;if(button)button.disabled=true;
          try{await startMobileMoney();renderConfirmation("pending");}
          catch(e){const el=$(host,"#wk-pay-error");if(el)el.textContent=(e as any)?.message||"Unable to start checkout.";if(button)button.disabled=false;}
        });
      };
      const verifyPayment=async()=>{
        const button=$(host,"#wk-verify-pay") as HTMLButtonElement|null;if(button)button.disabled=true;
        const errorEl=$(host,"#wk-pay-error");if(errorEl)errorEl.textContent="Checking with Paystack…";
        try{
          if(!paymentRef)throw new Error("No Paystack payment reference is available.");
          const {data:status,error}=await client.functions.invoke("checkout-payment-status",{body:{ref:paymentRef}});
          if(error)throw error;
          if(status?.status==="paid"){renderConfirmation("paid");}
          else if(status?.status==="failed"){checkoutUrl=null;paymentRef=null;checkoutError="Paystack reports that this payment was not completed. You can start a new checkout.";renderConfirmation("failed");}
          else{if(errorEl)errorEl.textContent="Payment is still pending. Complete the Mobile Money prompt, then check again.";if(button)button.disabled=false;}
        }catch(e){if(errorEl)errorEl.textContent=(e as any)?.message||"Could not verify payment yet.";if(button)button.disabled=false;}
      };
      renderConfirmation(result.payment_status==="paid"?"paid":"pending");
      onSaved?.(result);
    }catch(e){
      saving=false;render();
      const message=(e as any)?.message||"The booking could not be saved.";
      setError(message.includes("overlapping")||message.includes("not currently available")?"That room has just been booked. Refresh availability and choose another room.":message);
    }
  };
  const canCheckinNow=()=>state.arrival===todayLocal()&&state.payment==="cash";
  try{await load();render();}catch(e){host.innerHTML='<div class="wk"><div class="card">Could not load rooms for this workspace. Please refresh and try again.</div></div>';}
}
