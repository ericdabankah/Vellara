import { useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowUpRight, BedDouble, Building2, CalendarDays,
  Check, Clock3, Headphones, LayoutDashboard, MessageSquare, Phone, ShieldCheck,
  Sparkles, Users, Wallet, X,
} from "lucide-react";
import "./owner-desk-previews.css";

const calls = [
  { name: "Ama K.", number: "+233 24 555 0101", line: "Reservations", time: "10:42 AM", duration: "04m 12s", topic: "Checking availability: Garden Suite", message: "Can I pay by mobile money?", state: "Live" },
  { name: "Kojo M.", number: "+233 55 222 0190", line: "Viewings", time: "10:38 AM", duration: "02m 48s", topic: "Collecting a time for a 3-bedroom viewing", message: "Saturday afternoon works for me.", state: "Live" },
  { name: "Nana Osei", number: "+233 20 777 0134", line: "Reservations", time: "09:18 AM", duration: "06m 03s", topic: "Room and check-out enquiry", message: "The guest asked about late checkout.", state: "Completed" },
];

const bookings = [
  { guest: "Ama K.", unit: "Garden Suite", dates: "12 to 14 Dec", nights: "2 nights", amount: "GHS 1,800", status: "Pending", payment: "Not verified" },
  { guest: "Kwame B.", unit: "Deluxe King · 204", dates: "16 to 18 Dec", nights: "2 nights", amount: "GHS 1,200", status: "Confirmed", payment: "Verified" },
  { guest: "Esi O.", unit: "Palm Court · 3 bed", dates: "20 Dec", nights: "Viewing", amount: "Not quoted", status: "Inquiry", payment: "Not applicable" },
];

const guests = [
  { name: "Ama K.", detail: "Reservations · Today, 10:42 AM", message: "Can I pay by mobile money?", unread: true },
  { name: "Kojo M.", detail: "Viewings · Today, 10:38 AM", message: "Saturday afternoon works for me.", unread: true },
  { name: "Nana Osei", detail: "Reservations · Yesterday", message: "Thank you for the information.", unread: false },
];

const properties = [
  { name: "Sample Stays Accra", type: "Hospitality", location: "East Legon, Accra", units: "24 rooms", state: "Active", mark: "SS" },
  { name: "Palm Court Apartments", type: "Real estate", location: "Airport Residential, Accra", units: "8 listings", state: "Draft", mark: "PC" },
  { name: "Blue Haven Suites", type: "Hospitality", location: "Labone, Accra", units: "16 rooms", state: "Active", mark: "BH" },
];

type LightSection = "Command centre" | "AI calls & records" | "Guest inbox" | "Bookings" | "Properties";
const lightSections: LightSection[] = ["Command centre", "AI calls & records", "Guest inbox", "Bookings", "Properties"];

export function OwnerDeskLightPreview() {
  const [active, setActive] = useState<LightSection>("Command centre");
  return (
    <div className="vdesk-light">
      <header className="vdesk-light-header">
        <div className="vdesk-light-header-main">
          <div className="vdesk-light-brand"><span className="vdesk-light-mark"><i/><i/><i/><i/><i/></span><b>Vellara</b></div>
          <nav aria-label="Light desk sections">{lightSections.map((item) => <button key={item} className={active === item ? "active" : ""} onClick={() => setActive(item)}>{item}</button>)}</nav>
        </div>
        <div className="vdesk-light-header-actions">
          <button className="vdesk-light-guest-button" disabled title="Guest-facing preview will be connected later">View guest experience</button>
          <span className="vdesk-light-workspace">Sample Stays Accra</span>
          <span className="vdesk-light-online"><i/>Receptionist on</span>
        </div>
      </header>
      {active === "Command centre" && <LightCommandCentre />}
      {active === "AI calls & records" && <LightCalls />}
      {active === "Guest inbox" && <LightInbox />}
      {active === "Bookings" && <LightBookings />}
      {active === "Properties" && <LightProperties />}
    </div>
  );
}

function LightHero() {
  return (
    <section className="vdesk-light-hero">
      <div className="vdesk-light-wave" aria-hidden="true">{Array.from({length:52},(_,i)=><i key={i} style={{height:(12+(i*17)%39)+"px"}}/>)}</div>
      <div className="vdesk-light-hero-top">
        <div className="vdesk-light-headline">The desk is live.<br/><em>You decide what matters.</em></div>
        <div className="vdesk-light-kpis"><div><b>2</b><span>calls live now</span></div><div><b>8<small>/ 10</small></b><span>task lanes busy</span></div><div><b className="gold">3</b><span>need you</span></div></div>
      </div>
    </section>
  );
}

function LightCommandCentre() {
  return (
    <>
      <LightHero/>
      <main className="vdesk-light-content">
        <section className="vdesk-light-needs">
          <div className="vdesk-light-section-title"><h2>Needs you</h2><span>Nothing is booked until you confirm it. Sample data.</span></div>
          <article className="vdesk-light-booking-card">
            <div className="vdesk-light-booking-copy">
              <div className="vdesk-light-tag-row"><span className="vdesk-light-eyebrow">RESERVATION REQUEST</span><span className="vdesk-light-status pending">Pending</span></div>
              <h3>Ama K. · Garden Suite</h3><p>12 to 14 Dec, 2 nights. Payment not verified.</p>
              <div className="vdesk-light-steps">{["Request","Availability","Payment","Verified","Confirmed"].map((step,i)=><div className={i<2?"done":i===2?"current":""} key={step}><i>{i<2?<Check size={12}/>:i===2?"•":"·"}</i><span>{step}</span></div>)}</div>
            </div>
            <div className="vdesk-light-card-actions"><button disabled title="Reservation actions require the backend">Confirm</button><button className="secondary" disabled title="Reservation actions require the backend">Decline</button></div>
          </article>
          <article className="vdesk-light-alert-card">
            <div><span className="vdesk-light-eyebrow">NEEDS A HUMAN</span><h3>Early check-in with a pet</h3><p>No approved answer on file. The assistant told the guest a person will reply.</p></div>
            <button disabled title="Human handoff will be connected to the backend">Take over chat</button>
          </article>
          <article className="vdesk-light-alert-card">
            <div><div className="vdesk-light-tag-row"><span className="vdesk-light-eyebrow">PAYMENT CHECK</span><span className="vdesk-light-status danger">Not verified</span></div><h3>Reference [REF] submitted</h3><p>A screenshot or a caller’s word is never proof.</p></div>
            <button disabled title="Payment verification will be connected to the backend">Check with provider</button>
          </article>
        </section>
        <section className="vdesk-light-happening">
          <h2>Happening now</h2>
          {calls.slice(0,2).map((call,i)=><article className="vdesk-light-live-card" key={call.name}>
            <div className="vdesk-light-live-top"><div><b>Line {i+1} · {call.line}</b><span><i/>Live {i===0?"02:14":"00:58"} · {call.name}</span></div><button disabled title="Call takeover requires the voice backend">Take over</button></div>
            <div className="vdesk-light-waveform">{Array.from({length:28},(_,j)=><i key={j} style={{height:(7+(j*13+i*5)%25)+"px"}}/>)}</div>
            <b className="vdesk-light-live-topic">{call.topic}</b><p>Guest: {call.message}</p>
          </article>)}
          <article className="vdesk-light-background-card"><div><b>Background work</b><span>8 of 10 lanes busy</span></div><div className="vdesk-light-progress">{Array.from({length:10},(_,i)=><i key={i} className={i<8?"busy":""}/>)}</div><p>Verifying payment · Updating record · 2 queued</p></article>
        </section>
      </main>
    </>
  );
}

function LightCalls() {
  return <LightPage title="AI calls & records" subtitle="Every conversation, with its context and outcome." icon={<Phone/>}>
    <div className="vdesk-light-table-wrap"><table><thead><tr><th>Caller</th><th>Line</th><th>Time</th><th>Duration</th><th>Conversation</th><th>Status</th></tr></thead><tbody>{calls.map((call)=><tr key={call.name}><td><b>{call.name}</b><small>{call.number}</small></td><td>{call.line}</td><td>{call.time}</td><td>{call.duration}</td><td>{call.topic}</td><td><span className={"vdesk-light-status "+(call.state==="Live"?"pending":"")}>{call.state}</span></td></tr>)}</tbody></table></div>
  </LightPage>;
}

function LightInbox() {
  const [selected,setSelected]=useState(0);
  return <LightPage title="Guest inbox" subtitle="Messages and handoffs from the VELLARA receptionist." icon={<MessageSquare/>}>
    <div className="vdesk-light-inbox"><div className="vdesk-light-thread-list">{guests.map((guest,i)=><button key={guest.name} className={selected===i?"selected":""} onClick={()=>setSelected(i)}><span className="vdesk-light-avatar">{guest.name.split(" ").map(x=>x[0]).join("")}</span><span><b>{guest.name}</b><small>{guest.detail}</small><em>{guest.message}</em></span>{guest.unread&&<i/>}</button>)}</div><div className="vdesk-light-thread"><div className="vdesk-light-thread-head"><b>{guests[selected].name}</b><span>Sample conversation · read only</span></div><div className="vdesk-light-message guest">{guests[selected].message}</div><div className="vdesk-light-message ai">I can help with that. Let me check the details for you.</div><div className="vdesk-light-message guest">Thank you. Please let me know what is available.</div><div className="vdesk-light-thread-disabled">Messaging controls will be enabled when the WhatsApp backend is connected.</div></div></div>
  </LightPage>;
}

function LightBookings() {
  return <LightPage title="Bookings" subtitle="Reservation requests, confirmed stays, and property enquiries." icon={<CalendarDays/>}>
    <div className="vdesk-light-booking-list">{bookings.map((booking)=><article key={booking.guest+booking.unit}><div><span className="vdesk-light-eyebrow">{booking.unit}</span><h3>{booking.guest}</h3><p>{booking.dates} · {booking.nights}</p></div><div><b>{booking.amount}</b><small>{booking.payment}</small></div><span className={"vdesk-light-status "+(booking.status==="Confirmed"?"success":"pending")}>{booking.status}</span><button disabled title="Booking actions require the backend">Review</button></article>)}</div>
  </LightPage>;
}

function LightProperties() {
  return <LightPage title="Properties" subtitle="Your hospitality locations and real-estate portfolio." icon={<Building2/>}>
    <div className="vdesk-light-property-grid">{properties.map((property)=><article key={property.name}><div className="vdesk-light-property-art"><span>{property.mark}</span></div><div className="vdesk-light-property-info"><span className="vdesk-light-eyebrow">{property.type}</span><h3>{property.name}</h3><p>{property.location}</p><div><span>{property.units}</span><span className={"vdesk-light-status "+(property.state==="Active"?"success":"pending")}>{property.state}</span></div></div></article>)}</div>
  </LightPage>;
}

function LightPage({title,subtitle,icon,children}:{title:string;subtitle:string;icon:React.ReactNode;children:React.ReactNode}) {
  return <main className="vdesk-light-page"><div className="vdesk-light-page-heading"><div><span className="vdesk-light-eyebrow">VELLARA OWNER DESK</span><h1>{title}</h1><p>{subtitle}</p></div><span className="vdesk-light-page-icon">{icon}</span></div>{children}</main>;
}

type DarkSection = "Console" | "Calls" | "Guests" | "Bookings" | "Properties";
const darkNav = [
  {name:"Console" as const,icon:<LayoutDashboard/>},
  {name:"Calls" as const,icon:<Phone/>},
  {name:"Guests" as const,icon:<Users/>},
  {name:"Bookings" as const,icon:<CalendarDays/>},
  {name:"Properties" as const,icon:<Building2/>},
];

export function OwnerDeskDarkPreview() {
  const [active,setActive]=useState<DarkSection>("Console");
  const [incoming,setIncoming]=useState(false);
  return (
    <div className="vdesk-dark">
      <aside className="vdesk-dark-rail">
        <div className="vdesk-dark-logo"><span>V</span></div>
        {darkNav.map((item)=><button key={item.name} className={active===item.name?"active":""} title={item.name} aria-label={item.name} onClick={()=>setActive(item.name)}>{item.icon}</button>)}
        <div className="vdesk-dark-rail-bottom"><ShieldCheck size={17}/><small>SECURE</small></div>
      </aside>
      <main className="vdesk-dark-main">
        <header className="vdesk-dark-top"><div><small>SATURDAY, 28 NOVEMBER 2026</small><h2 className="serif">Sample Stays Accra</h2></div><div className="vdesk-dark-top-actions"><span className="vdesk-dark-live"><i/>Receptionist on</span><span className="vdesk-dark-avatar">SS</span></div></header>
        {active==="Console" && <DarkConsole incoming={incoming} onToggle={()=>setIncoming(v=>!v)}/>}
        {active==="Calls" && <DarkPage title="Call record" subtitle="Recent voice and WhatsApp conversations."><DarkRows rows={calls.map(c=>[c.name,c.number,c.line,c.time,c.duration,c.state])} headers={["Guest","Number","Line","Time","Duration","Status"]}/></DarkPage>}
        {active==="Guests" && <DarkPage title="Guest directory" subtitle="Guest profiles and recent conversations."><DarkRows rows={guests.map(g=>[g.name,g.detail,g.message,g.unread?"Unread":"Read"])} headers={["Guest","Last activity","Last message","Inbox"]}/></DarkPage>}
        {active==="Bookings" && <DarkPage title="Bookings" subtitle="Reservations and viewing requests across your properties."><DarkRows rows={bookings.map(b=>[b.guest,b.unit,b.dates,b.amount,b.status,b.payment])} headers={["Guest","Property / room","Dates","Amount","Status","Payment"]}/></DarkPage>}
        {active==="Properties" && <DarkPage title="Properties" subtitle="Your hospitality and real-estate portfolio."><div className="vdesk-dark-property-grid">{properties.map(p=><article key={p.name}><span>{p.type}</span><h3>{p.name}</h3><p>{p.location}</p><b>{p.units}</b><small>{p.state}</small></article>)}</div></DarkPage>}
      </main>
    </div>
  );
}

function DarkConsole({incoming,onToggle}:{incoming:boolean;onToggle:()=>void}) {
  return <>
    <section className="vdesk-dark-hero" data-state={incoming?"incoming":"ready"}>
      <div className="vdesk-dark-hero-sweep"/>
      <div className="vdesk-dark-orb-wrap"><div className="vdesk-dark-orb"><i/><i/><i/></div><span className="vdesk-dark-orbit orbit-one"/><span className="vdesk-dark-orbit orbit-two"/><span className="vdesk-dark-orbit orbit-three"/></div>
      <div className="vdesk-dark-hero-copy"><span className="vdesk-dark-chip"><i/>{incoming?"INCOMING CALL · RINGING":"VELLARA RECEPTION · ONLINE"}</span><h1 className="serif">{incoming?"A guest is calling.":"The front desk is"}</h1><h1 className="serif gold">{incoming?"Ama K.":"always awake."}</h1><p>{incoming?"+233 24 555 0101 · Reservations line · This is a simulated call state.":"Your AI receptionist is ready to greet guests, answer questions, and help move every enquiry forward."}</p><div className="vdesk-dark-hero-actions"><button className="primary" disabled title="Call controls require the voice backend">{incoming?"Answer call":"Reception ready"}</button><button className="ghost" disabled title="Call controls require the voice backend">{incoming?"Decline":"Voice provider pending"}</button></div></div>
      <div className="vdesk-dark-hero-side"><strong>{incoming?"00:03":"02"}</strong><span>{incoming?"RINGING":"LIVE LINES"}</span><button onClick={onToggle}>{incoming?"End simulation":"Simulate incoming call"}</button></div>
    </section>
    <section className="vdesk-dark-kpis">
      <article><span>CALLS · TODAY</span><b>28</b><small>Across voice and WhatsApp</small></article>
      <article><span>TONIGHT</span><b>14</b><small>Arrivals and reservations</small></article>
      <article><span>LIVE LINES</span><b>02</b><small>Reception and viewings</small></article>
      <article><span>NEEDS YOU</span><b>03</b><small>Human review required</small></article>
    </section>
    <section className="vdesk-dark-grid">
      <article className="vdesk-dark-card vdesk-dark-live-card"><h3>Live lines <em>2 active</em></h3>{calls.slice(0,2).map((call,i)=><div className="vdesk-dark-call-row" key={call.name}><span className="vdesk-dark-call-avatar">{i===0?"AK":"KM"}</span><div><b>{call.line}</b><small>{call.name} · {i===0?"02:14":"00:58"}</small><p>{call.topic}</p></div><span className="vdesk-dark-wave">{Array.from({length:12},(_,j)=><i key={j} style={{height:(7+(j*5)%17)+"px"}}/>)}</span></div>)}</article>
      <article className="vdesk-dark-card"><h3>Needs you <em>3 items</em></h3>{bookings.slice(0,2).map(b=><div className="vdesk-dark-need" key={b.guest}><span className="warn-dot"/><div><b>{b.guest} · {b.unit}</b><small>{b.status} · {b.payment}</small></div><span>Review</span></div>)}<div className="vdesk-dark-need"><span className="warn-dot"/><div><b>Early check-in with a pet</b><small>Guest handoff requested</small></div><span>Open</span></div></article>
      <article className="vdesk-dark-card"><h3>Call record <em>Today</em></h3>{calls.map(c=><div className="vdesk-dark-record" key={c.name}><div><b>{c.name}</b><small>{c.line} · {c.time}</small></div><span>{c.duration}</span></div>)}</article>
      <article className="vdesk-dark-card"><h3>Arrivals today <em>2 properties</em></h3>{bookings.slice(0,2).map(b=><div className="vdesk-dark-arrival" key={b.guest}><div><b>{b.guest}</b><small>{b.unit} · {b.dates}</small></div><span>{b.status}</span></div>)}</article>
    </section>
  </>;
}

function DarkPage({title,subtitle,children}:{title:string;subtitle:string;children:React.ReactNode}) {
  return <section className="vdesk-dark-page"><div className="vdesk-dark-page-head"><div><span>VELLARA CONCIERGE</span><h1 className="serif">{title}</h1><p>{subtitle}</p></div><span className="vdesk-dark-live"><i/>DEMO DATA</span></div>{children}</section>;
}
function DarkRows({headers,rows}:{headers:string[];rows:string[][]}) {
  return <div className="vdesk-dark-table-wrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>;
}
