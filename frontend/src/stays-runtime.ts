import { supabase } from "./lib/supabase";

type Stay = {
  id: string; name: string; type: string; loc: string; price: number;
  cap: number; beds: number; baths: number; size?: number | null;
  am: string[]; desc: string; img: string; avail: boolean; ts: number;
  currency?: string;
};
type Catalog = {
  business: { name: string; description: string; phone: string; city: string; region: string; currency: string };
  owner: boolean; properties: Stay[];
};
const $ = (id: string) => document.getElementById(id)!;
const db: any = supabase;
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c] || c));
const money = (n: number, currency = "GHS") => currency + " " + Math.round(n || 0).toLocaleString("en-US");
const workspaceId = new URLSearchParams(location.search).get("workspace") || localStorage.getItem("vellara.activeWorkspaceId") || "";
const requestedPropertyId = new URLSearchParams(location.search).get("property") || "";
const apiUrl = import.meta.env.VITE_SUPABASE_URL as string;
const apiKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string;
let P: Stay[] = [], W: string[] = [], owner = false, CT = "", currency = "GHS", loaded = false;
let F = { q: "", ty: "All", g: 1, mp: 0, bd: 0, am: [] as string[], av: false, so: "r" };
let types: string[] = [], amenities: string[] = [];
try { W = JSON.parse(localStorage.getItem("vs-w") || "[]"); } catch { W = []; }
const saveW = () => { try { localStorage.setItem("vs-w", JSON.stringify(W)); } catch {} $("sc").textContent = String(W.length); };
const maxP = () => Math.max(500, ...P.map(p => +p.price || 0));
const filtered = () => {
  let list = P.filter(p => (F.ty === "All" || p.type === F.ty) && (+p.cap || 0) >= F.g &&
    (+p.price || 0) <= (F.mp || 1e9) && (+p.beds || 0) >= F.bd &&
    F.am.every(a => (p.am || []).includes(a)) && (!F.av || p.avail !== false) &&
    ((p.name || "") + " " + (p.loc || "")).toLowerCase().includes(F.q));
  if ($("gr").dataset.w) list = list.filter(p => W.includes(p.id));
  if (F.so === "pa") list.sort((a,b) => a.price-b.price);
  else if (F.so === "pd") list.sort((a,b) => b.price-a.price);
  else if (F.so === "c") list.sort((a,b) => b.cap-a.cap);
  else list.sort((a,b) => b.ts-a.ts);
  return list;
};
const cover = (p: Stay, big = false) => {
  const tone = Math.abs([...p.id].reduce((n,c)=>n+c.charCodeAt(0),0)) % 5;
  return '<div class="cv g'+tone+'" '+(p.img?'style="background-image:url(\''+esc(p.img)+'\')"':'')+'>' +
    (p.img ? "" : '<i>'+esc((p.name || "?")[0])+'</i>') +
    '<span class="t">'+esc(p.type)+'</span>' +
    (big ? "" : '<button class="hb '+(W.includes(p.id)?"on":"")+'" data-h="'+esc(p.id)+'" aria-label="Save property">'+(W.includes(p.id)?"♥":"♡")+'</button>')+'</div>';
};
const draw = () => {
  const list = filtered();
  $("ct").textContent = loaded ? list.length+" of "+P.length+" properties" : "Loading properties…";
  $("gr").innerHTML = !loaded ? "" : list.map(p =>
    '<div class="card" role="button" tabindex="0" data-o="'+esc(p.id)+'">'+cover(p)+
    '<div class="cb"><h3 class="ser">'+esc(p.name)+'</h3><small>'+esc(p.loc)+'</small><div class="sp">'+
    '<span>'+p.cap+' guests</span><span>'+p.beds+' bed'+(p.beds===1?"":"s")+'</span><span>'+p.baths+' bath'+(p.baths===1?"":"s")+'</span>'+
    (p.size?'<span>'+p.size+' m²</span>':"")+'</div><div class="pr"><span><b>'+money(p.price,p.currency||currency)+'</b> <small>a night</small></span>'+
    (p.avail===false?'<span class="na">Booked out</span>':"")+'</div></div></div>').join("") ||
    '<div class="em">'+(P.length?"No property matches these filters. Try widening them.":"No properties are listed yet. Please check back soon.")+'</div>';
};
const controls = () => {
  $("ty").innerHTML = ["All",...types].map(t=>'<button type="button" data-t="'+esc(t)+'" class="'+(F.ty===t?"a":"")+'">'+esc(t)+'</button>').join("");
  $("am").innerHTML = amenities.map(a=>'<label><input type="checkbox" data-a="'+esc(a)+'" '+(F.am.includes(a)?"checked":"")+'> '+esc(a)+'</label>').join("");
  $("gv").textContent=String(F.g); const max=maxP(); const slider=$("pm") as HTMLInputElement;
  slider.max=String(max);slider.min="0";if(!F.mp)F.mp=max;slider.value=String(F.mp);$("pv").textContent=money(F.mp,currency);
};
const renderCatalog = (catalog: Catalog) => {
  P=catalog.properties||[];owner=Boolean(catalog.owner&&location.hash==="#owner");
  CT=catalog.business.phone||"";currency=catalog.business.currency||"GHS";
  types=[...new Set(["Room","Studio","Suite","Apartment","Villa",...P.map(p=>p.type).filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
  amenities=[...new Set(["Wi-Fi","Air conditioning","Pool","Parking","Kitchen","Breakfast","Airport pickup","Generator",...P.flatMap(p=>p.am||[]).filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
  $("sv").querySelector("span")!.textContent=String(W.length);
  document.querySelector("header b")!.textContent=catalog.business.name||"Browse properties";
  const heading=document.querySelector(".hero h1");if(heading)heading.textContent="Find the stay that suits your trip.";
  const intro=document.querySelector(".hero p");if(intro)intro.textContent=catalog.business.description||"Browse available properties, compare amenities and send a booking request directly to the property team.";
  $("own").hidden=!owner;$("add").hidden=!owner;
  controls();loaded=true;draw();
};
async function loadCatalog() {
  if (!supabase || !apiUrl || !apiKey) throw new Error("The VELLARA database connection is not configured.");
  if (!workspaceId) throw new Error("This mini website needs its workspace link. Open it using the link generated from the VELLARA Owner Desk.");
  const {data:{session}}=await supabase.auth.getSession();
  const headers:Record<string,string>={apikey:apiKey,Authorization:session?.access_token?"Bearer "+session.access_token:"Bearer "+apiKey};
  const response=await fetch(apiUrl+"/functions/v1/public-property-catalog?organization_id="+encodeURIComponent(workspaceId),{headers});
  const payload=await response.json();
  if(!response.ok)throw new Error(payload.error||"Properties could not be loaded.");
  renderCatalog(payload as Catalog);
  if (requestedPropertyId) {
    const target = P.find(property => property.id === requestedPropertyId);
    if (target) open(target.id);
    else $("ct").textContent = "This property is not currently published. Showing the full property collection instead.";
  }
}
const open = (id:string) => {
  const p=P.find(x=>x.id===id);if(!p)return;const d=$("dd") as HTMLDialogElement;
  d.innerHTML='<button class="x" aria-label="Close" onclick="this.closest(\'dialog\').close()">×</button><div class="dm"><div class="l">'+cover(p,true)+
    '<div class="in"><h2 class="ser" style="font-size:30px;margin:0 0 4px">'+esc(p.name)+'</h2><span style="color:var(--mut)">'+esc(p.loc)+'</span>'+
    '<div class="sp4"><div><small>Type</small><b>'+esc(p.type)+'</b></div><div><small>Capacity</small><b>'+p.cap+' guests</b></div><div><small>Bedrooms</small><b>'+p.beds+'</b></div><div><small>Bathrooms</small><b>'+p.baths+'</b></div></div>'+
    '<p style="margin:0 0 14px">'+esc(p.desc)+'</p><div class="tg">'+(p.am||[]).map(a=>'<span>'+esc(a)+'</span>').join("")+'</div></div></div>'+
    '<div class="r"><div class="ser" style="font-size:26px"><b>'+money(p.price,p.currency||currency)+'</b> <small style="font-size:14px;color:var(--mut)">a night</small></div>'+
    '<div class="f2"><div><label for="ci">Check in</label><input type="date" id="ci"></div><div><label for="co">Check out</label><input type="date" id="co"></div></div>'+
    '<label for="gs">Guests</label><select id="gs">'+Array.from({length:Math.max(1,p.cap)},(_,i)=>'<option>'+(i+1)+'</option>').join("")+'</select>'+
    '<div class="tot"><span id="nt">Choose your dates</span><b id="tt"></b></div><input id="nm" placeholder="Your name" aria-label="Your name" style="margin-bottom:8px">'+
    '<input id="ph" type="tel" placeholder="Phone or WhatsApp number" aria-label="Phone"><div class="er" id="er"></div>'+
    '<button class="btn p" id="bk" style="width:100%;margin-top:6px" '+(p.avail===false?"disabled":"")+'>'+(p.avail===false?"Booked out":"Request on WhatsApp")+'</button>'+
    '<p style="font-size:12.5px;color:var(--mut)">This opens WhatsApp with your request. Nothing is charged now.</p>'+
    (owner?'<div style="display:flex;gap:8px;margin-top:10px"><button class="btn" id="ed">Edit</button></div>':"")+'</div></div>';
  const today=new Date().toISOString().slice(0,10),ci=$("ci") as HTMLInputElement,co=$("co") as HTMLInputElement;ci.min=co.min=today;let nights=0;
  const calc=()=>{nights=ci.value&&co.value?Math.round((new Date(co.value).getTime()-new Date(ci.value).getTime())/864e5):0;$("nt").textContent=nights>0?nights+" night"+(nights>1?"s":""):"Choose your dates";$("tt").textContent=nights>0?money(nights*p.price,p.currency||currency):"";};
  ci.onchange=()=>{if(co.value<=ci.value)co.value="";co.min=ci.value||today;calc();};co.onchange=calc;
  $("bk").addEventListener("click",()=>{const er=$("er");er.textContent="";if(nights<1){er.textContent="Please choose check in and check out dates.";return;}if(!($("nm") as HTMLInputElement).value.trim()||($("ph") as HTMLInputElement).value.trim().length<7){er.textContent="Please add your name and a phone number.";return;}const phone=CT.replace(/\D/g,"");if(!phone){er.textContent="Booking contact is not set up yet. Please contact the property directly.";return;}const msg="Hello, I would like to book "+p.name+" from "+ci.value+" to "+co.value+" for "+($("gs") as HTMLSelectElement).value+" guests ("+money(nights*p.price,p.currency||currency)+"). My name is "+($("nm") as HTMLInputElement).value.trim()+", phone "+($("ph") as HTMLInputElement).value.trim()+".";window.open("https://wa.me/"+phone+"?text="+encodeURIComponent(msg),"_blank","noopener");});
  if(owner)$("ed").addEventListener("click",()=>{d.close();form(p);});
  d.showModal();
};
const form = (existing?:Stay) => {
  const d=$("df") as HTMLDialogElement;const p=existing||({type:types[0]||"Room",am:[],avail:true} as unknown as Stay);
  d.innerHTML='<button class="x" aria-label="Close" onclick="this.closest(\'dialog\').close()">×</button><div class="fm"><h2 class="ser" style="margin:0;font-size:26px">'+(existing?"Edit property":"Add a property")+'</h2>'+
    '<div><label for="fn">Name</label><input id="fn" value="'+esc(p.name||"")+'"></div><div class="f2"><div><label for="ft2">Type</label><select id="ft2">'+types.map(t=>'<option '+(t===p.type?"selected":"")+'>'+esc(t)+'</option>').join("")+'</select></div><div><label for="fl">Area</label><input id="fl" value="'+esc(p.loc||"")+'" placeholder="East Legon, Accra"></div></div>'+
    '<div class="f2"><div><label for="fp">Price a night (GHS)</label><input id="fp" type="number" min="0" value="'+(p.price||"")+'"></div><div><label for="fc">Capacity (guests)</label><input id="fc" type="number" min="1" value="'+(p.cap||2)+'"></div></div>'+
    '<div class="f2"><div><label for="fb">Bedrooms</label><input id="fb" type="number" min="0" value="'+(p.beds||0)+'"></div><div><label for="fh">Bathrooms</label><input id="fh" type="number" min="0" value="'+(p.baths||0)+'"></div></div>'+
    '<div class="f2"><div><label for="fs">Size (m²)</label><input id="fs" type="number" min="0" value="'+(p.size||"")+'"></div><div><label for="fi">Photo</label><input id="fi" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></div></div>'+
    '<div><label>Amenities</label><div class="ck">'+amenities.map(a=>'<label><input type="checkbox" value="'+esc(a)+'" '+((p.am||[]).includes(a)?"checked":"")+'>'+esc(a)+'</label>').join("")+'</div></div>'+
    '<div><label for="fd">Description</label><textarea id="fd" rows="3">'+esc(p.desc||"")+'</textarea></div><label class="ck" style="display:flex"><input type="checkbox" id="fa" '+(p.avail!==false?"checked":"")+'>Available to book</label><div class="er" id="fe"></div><button class="btn p" id="fv">Save property</button></div>';
  $("fv").addEventListener("click",async()=>{
    const fe=$("fe"),value=(id:string)=>($(id) as HTMLInputElement).value.trim();fe.textContent="";
    if(!value("fn")||!(Number(value("fp"))>0)||!(Number(value("fc"))>0)){fe.textContent="Name, price and capacity are needed.";return;}
    const save=$("fv") as HTMLButtonElement;save.disabled=true;save.textContent="Saving…";
    try{
      const {data:{user},error:userError}=await db.auth.getUser();if(userError||!user)throw new Error("Sign in again to manage this property.");
      const {data:profile,error:profileError}=await db.from("business_profiles").select("business_type").eq("organization_id",workspaceId).single();if(profileError)throw profileError;
      const vertical=profile.business_type==="real_estate"?"real_estate":"hospitality";
      const propertyType=vertical==="real_estate"?"apartment":"hotel";
      const slug=value("fn").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,80)+"-"+crypto.randomUUID().slice(0,8);
      let propertyId=existing?.id;
      if(!propertyId){
        const {data,error}=await db.rpc("create_property",{p_organization_id:workspaceId,p_vertical:vertical,p_name:value("fn"),p_slug:slug,p_description:($("fd") as HTMLTextAreaElement).value.trim(),p_city:value("fl"),p_region:undefined,p_timezone_override:undefined,p_currency_override:"GHS",p_property_type:propertyType});
        if(error)throw error;const row=Array.isArray(data)?data[0]:data;propertyId=row?.id;if(!propertyId)throw new Error("The property record was not returned.");
      }
      const selectedAmenities=Array.from(d.querySelectorAll<HTMLInputElement>('.ck input[type="checkbox"]:checked')).map(x=>x.value);
      const payload={listing_type:($("ft2") as HTMLSelectElement).value,description:($("fd") as HTMLTextAreaElement).value.trim(),city:value("fl"),nightly_price_minor:Math.round(Number(value("fp"))*100),guest_capacity:Number(value("fc")),bedrooms:Number(value("fb"))||0,bathrooms:Number(value("fh"))||0,size_sqm:value("fs")?Number(value("fs")):null,amenities:selectedAmenities,is_available:($("fa") as HTMLInputElement).checked,status:"active"};
      const {error:updateError}=await db.from("properties").update(payload).eq("id",propertyId).eq("organization_id",workspaceId);if(updateError)throw updateError;
      const file=($("fi") as HTMLInputElement).files?.[0];
      if(file){
        if(!["image/jpeg","image/png","image/webp","image/avif"].includes(file.type)||file.size>20*1024*1024)throw new Error("Use JPG, PNG, WebP or AVIF up to 20 MB.");
        const ext=({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/avif":"avif"} as Record<string,string>)[file.type];
        const path=workspaceId+"/"+propertyId+"/"+crypto.randomUUID()+"."+ext;
        const {error:uploadError}=await db.storage.from("property-assets").upload(path,file,{upsert:false,contentType:file.type});if(uploadError)throw uploadError;
        const {error:mediaError}=await db.from("property_media").insert({organization_id:workspaceId,property_id:propertyId,room_id:null,real_estate_unit_id:null,bucket_id:"property-assets",storage_path:path,mime_type:file.type,file_size_bytes:file.size,alt_text:value("fn")+" · Property photo",display_order:0,is_cover:true,uploaded_by:user.id});if(mediaError)throw mediaError;
      }
      d.close();await loadCatalog();
    }catch(error){fe.textContent=error instanceof Error?error.message:"Could not save property.";save.disabled=false;save.textContent="Save property";}
  });
  d.showModal();
};
$("ty").addEventListener("click",e=>{const t=(e.target as HTMLElement).dataset.t;if(t){F.ty=t;controls();draw();}});
$("am").addEventListener("change",e=>{const input=e.target as HTMLInputElement;const a=input.dataset.a;if(a){F.am=input.checked?[...F.am,a]:F.am.filter(x=>x!==a);draw();}});
$("gm").addEventListener("click",()=>{F.g=Math.max(1,F.g-1);$("gv").textContent=String(F.g);draw();});
$("gp").addEventListener("click",()=>{F.g=Math.min(20,F.g+1);$("gv").textContent=String(F.g);draw();});
$("pm").addEventListener("input",e=>{F.mp=Number((e.target as HTMLInputElement).value);$("pv").textContent=money(F.mp,currency);draw();});
$("bd").addEventListener("change",e=>{F.bd=Number((e.target as HTMLInputElement).value);draw();});
$("av").addEventListener("change",e=>{F.av=(e.target as HTMLInputElement).checked;draw();});
$("so").addEventListener("change",e=>{F.so=(e.target as HTMLSelectElement).value;draw();});
$("q").addEventListener("input",e=>{F.q=(e.target as HTMLInputElement).value.toLowerCase().trim();draw();});
$("rs").addEventListener("click",()=>{F={q:"",ty:"All",g:1,mp:0,bd:0,am:[],av:false,so:"r"};($("q") as HTMLInputElement).value="";($("bd") as HTMLSelectElement).value="0";($("av") as HTMLInputElement).checked=false;($("so") as HTMLSelectElement).value="r";controls();draw();});
$("ft").addEventListener("click",()=>{const side=$("side");side.classList.toggle("open");$("ft").textContent=side.classList.contains("open")?"Hide":"Show";});
const mq=matchMedia("(max-width:860px)");const updateMobile=()=>{($("ft") as HTMLElement).style.display=mq.matches?"inline-block":"none";};updateMobile();mq.addEventListener("change",updateMobile);
$("gr").addEventListener("click",e=>{const target=e.target as HTMLElement;const heart=target.closest("[data-h]") as HTMLElement|null;if(heart){e.stopPropagation();const id=heart.dataset.h!;W=W.includes(id)?W.filter(x=>x!==id):[...W,id];saveW();draw();return;}const card=target.closest("[data-o]") as HTMLElement|null;if(card)open(card.dataset.o!);});
$("gr").addEventListener("keydown",e=>{if((e as KeyboardEvent).key==="Enter"){const card=(e.target as HTMLElement).closest("[data-o]") as HTMLElement|null;if(card)open(card.dataset.o!);}});
$("sv").addEventListener("click",()=>{const on=$("sv").classList.toggle("p");if(on)$("gr").dataset.w="1";else delete $("gr").dataset.w;draw();});
$("add").addEventListener("click",()=>form());
$("own").addEventListener("click",async()=>{const value=prompt("Business WhatsApp number with country code, for example +233201234567",CT);if(value===null)return;const phone=value.trim();if(phone&&!/^\+[1-9][0-9]{7,14}$/.test(phone)){alert("Use international format, e.g. +233201234567.");return;}const {error}=await db.from("business_profiles").update({contact_phone_e164:phone||null}).eq("organization_id",workspaceId);if(error)alert("Could not save the booking contact: "+error.message);else{CT=phone;alert("Booking contact saved.");}});
$("sc").textContent=String(W.length);
const emptyState=(message:string)=>{loaded=true;$("ct").textContent="";$("gr").innerHTML='<div class="em">'+esc(message)+'</div>';};
loadCatalog().catch(error=>emptyState(error instanceof Error?error.message:"This mini website could not connect to VELLARA."));
