/* Render the final VELLARA desk prototype's page structure with workspace data.
   This module is read-only except for actions delegated to the existing backend. */
const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ini=n=>E(String(n||'?').split(/\s+/).filter(Boolean).map(x=>x[0]).slice(0,2).join('').toUpperCase());
const dateKey=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Accra'});
const dateLabel=d=>d&&Number.isFinite(Date.parse(d+'T00:00:00Z'))?new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}):'—';
const daysBetween=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
const money=(amount,currency='GHS')=>amount==null||!Number.isFinite(amount)?'—':currency+' '+amount.toLocaleString('en-GH',{maximumFractionDigits:2});
const human=s=>String(s||'Not recorded').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const SRC={walk_in:'Walk-in',whatsapp:'WhatsApp',voice:'Phone call',website:'Mini website',owner_desk:'Owner desk',sms:'SMS',other:'Other'};
const ST={confirmed:'Confirmed',checked_in:'In house',checked_out:'Checked out',pending:'Pending',inquiry:'Inquiry',canceled:'Canceled',no_show:'No show'};
const source=s=>SRC[s]||human(s);
const missed=c=>['missed','no_answer','failed'].includes(String(c.status||'').toLowerCase());
const handler=c=>missed(c)?'x':c.handledBy==='ai'?'ai':c.handledBy==='human'?'hu':'unknown';
const closed=r=>['canceled','cancelled','checked_out','no_show','rejected','inquiry'].includes(r.status);
const tag=s=>`<span class="vp-t ${['canceled','no_show','rejected'].includes(s)?'x':s==='pending'?'q':''}">${E(ST[s]||human(s))}</span>`;
const seg=(a,cur,attr,css='vp-seg')=>`<div class="${css}" role="group">${a.map(([k,l])=>`<button type="button" ${attr}="${k}" class="${k===cur?'a':''}" aria-pressed="${k===cur}">${l}</button>`).join('')}</div>`;
const head=(em,name,sub,action='')=>`<div class="vp-h"><div><em>${em}</em><h1 class="serif">${name}</h1><p>${sub}</p></div>${action}</div>`;
const kp=a=>`<div class="vp-k">${a.map(x=>`<div class="card"><small>${E(x[0])}</small><b class="serif">${E(x[1])}</b><i>${E(x[2]||'')}</i></div>`).join('')}</div>`;
const empty=msg=>`<small class="approved-desk-empty">${msg}</small>`;
const row=(id,selected,body)=>`<button type="button" class="vp-r approved-row ${id===selected?'s':''}" data-row="${E(id)}" aria-pressed="${id===selected}">${body}</button>`;
const panel=(content)=>`<div class="card">${content}</div>`;
const nav=(pg,tab)=>{try{history.replaceState(null,'','#'+pg+'/'+tab)}catch{}};
const opts={calls:[['log','Call log'],['missed','Missed'],['insights','Insights']],guests:[['dir','Directory'],['seg','Segments'],['val','Value']],bookings:[['tl','Timeline'],['wi','Walk-in booking'],['all','All bookings'],['rev','Revenue']]};
const kpiGrid=arr=>`<div class="vp-kv">${arr.map(([v,l])=>`<div><b>${E(v)}</b><small>${l}</small></div>`).join('')}</div>`;
const css=`
#owner-desk .approved-page .vp-h p{display:block!important}
#owner-desk #vp-pg-calls.approved-page .vp-h p{display:none!important}
#owner-desk #vp-pg-guests.approved-page .vp-h p,
#owner-desk #vp-pg-bookings.approved-page .vp-h p{display:none!important}
#owner-desk .approved-page .vp-week-controls{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:-2px 0 12px}
#owner-desk .approved-page .vp-week-controls strong{color:var(--mut);font-size:12px;font-weight:650;min-width:120px;text-align:center}
#owner-desk .approved-page .vp-week-controls button{min-width:36px;min-height:34px;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:var(--s0);color:var(--tx);font:600 12px/1 Manrope,system-ui,sans-serif;cursor:pointer}
#owner-desk .approved-page .vp-week-controls button:hover{border-color:var(--gold);color:var(--gold)}
#owner-desk .approved-page .vp-bk{position:relative;z-index:4;pointer-events:auto;cursor:pointer}
#owner-desk .approved-page .vp-bk:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
#owner-desk .approved-page .vp-gt .c{pointer-events:none}
#owner-desk .approved-page .vp-r.approved-row{width:100%;text-align:left;font:inherit;color:var(--tx);background:transparent}
#owner-desk .approved-page .vp-r.approved-row:hover,#owner-desk .approved-page .vp-r.approved-row.s{background:var(--glow)}
#owner-desk .approved-page .approved-row>div,#owner-desk .approved-page .approved-row>span{min-width:0}
#owner-desk .approved-page .vp-r b,#owner-desk .approved-page .vp-r small{overflow-wrap:anywhere}
#owner-desk .approved-page .vp-bk{cursor:pointer;text-align:left;font:inherit;font-weight:700}
#owner-desk .approved-page .vp-bk:not(.p){border:0}
#owner-desk .approved-page .vp-wv{justify-content:space-between;color:var(--mut);font-size:12px}
#owner-desk .approved-page .card{background:var(--s1);box-shadow:none;border-radius:24px}
#owner-desk .approved-page .vp-k .card{min-height:132px;padding:20px 22px}
#owner-desk .approved-page .vp-k i{color:var(--mut);font-weight:600}
#owner-desk .approved-page .vp-k b{font-weight:500}
#owner-desk .approved-page .vp-seg{background:transparent;gap:0;padding:3px}
#owner-desk .approved-page .vp-seg .a{background:var(--glow);color:var(--gold);box-shadow:inset 0 0 0 1px var(--line)}
#owner-desk .approved-page .ck-seg.st-tabs .a{background:var(--ink);color:var(--g1)}
#owner-desk .approved-page .approved-history{font:inherit;color:var(--tx);background:none;border:0;padding:0;text-align:left;cursor:pointer}
#owner-desk .approved-page .approved-history:hover{color:var(--gold)}
#owner-desk .approved-page .vp-ms>.card,#owner-desk .approved-page .vp-bl>.card{padding:22px}
#owner-desk .approved-page .approved-empty-panel{min-height:220px}
#owner-desk .approved-page .vp-h .vp-seg{max-width:100%;overflow-x:auto;white-space:nowrap}
#owner-desk .approved-page .approved-desk-empty{color:var(--mut);display:block;padding:8px 0}
#owner-desk .approved-page button:disabled{cursor:not-allowed;opacity:.55}
#owner-desk .approved-page .vp-tb .vp-seg{max-width:100%;overflow-x:auto;white-space:nowrap}
@media(max-width:700px){#owner-desk .approved-page .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}#owner-desk .approved-page .vp-k .card{min-height:0}#owner-desk .approved-page .vp-kv{grid-template-columns:repeat(3,minmax(0,1fr))}#owner-desk .approved-page .vp-kv div{min-width:0}#owner-desk .approved-page .vp-kv b{overflow-wrap:anywhere}#owner-desk .approved-page .vp-tb .vp-q{width:100%;max-width:none}}
`;

export function registerApprovedDeskPages(vp, getData, actions) {
  const states={calls:{tab:'log',q:'',f:'all',id:''},guests:{tab:'dir',q:'',f:'all',id:''},bookings:{tab:'tl',q:'',f:'all',id:'',weekStart:dateKey()}};
  const d=()=>getData()||{};
  const R=()=>d().reservations||[];
  const G=()=>d().guests||[];
  const rooms=()=>d().roomRows||[];
  const P=()=>d().payments||[];
  const ready=()=>d().workspaceReady===true&&d().workspaceId===localStorage.getItem('vellara.activeWorkspaceId');
  const payReady=()=>ready()&&d().paymentStatusAvailable===true;
  const count=n=>ready()?n:'—';
  const m=(n,c)=>payReady()?money(n,c):'—';
  // Do not mix currencies in aggregate revenue/spend.
  const currencies=()=>[...new Set([...R().map(r=>r.currency),...P().map(p=>p.currency)].filter(Boolean))];
  const currency=()=>currencies()[0]||'GHS';
  const totalMoney=n=>currencies().length>1||P().some(p=>p.status==='paid'&&!p.currency)?'—':m(n,currency());
  const payAmount=p=>Number.isFinite(Number(p.amount))&&p.amount!=null?Math.round(Number(p.amount)*100)/100:0;
  const paidPayments=()=>P().filter(p=>p.status==='paid');
  const paid=id=>payReady()?paidPayments().filter(p=>String(p.stay_id)===String(id)).reduce((sum,p)=>sum+payAmount(p),0):null;
  const due=r=>!payReady()||r.total_amount_minor==null?null:Math.max(0,Math.round(Number(r.total_amount_minor)-paid(r.id)*100)/100);
  const bookingTotal=r=>r.total_amount_minor==null?'—':money(Number(r.total_amount_minor)/100,r.currency||currency());
  const guestStats=g=>{
    const reservations=R().filter(r=>r.guest_id===g.id), cs=new Set(reservations.map(r=>r.currency).filter(Boolean));
    const sp=payReady()&&cs.size<=1?reservations.reduce((s,r)=>s+paid(r.id),0):null;
    const active=reservations.filter(r=>!['canceled','no_show','rejected','inquiry'].includes(r.status));
    const balance=payReady()&&cs.size<=1&&active.every(r=>due(r)!=null)?active.reduce((s,r)=>s+due(r),0):null;
    return {reservations,n:reservations.length,done:reservations.filter(r=>r.status==='checked_out').length,act:reservations.filter(r=>r.status==='checked_in').length,up:reservations.filter(r=>['confirmed','pending'].includes(r.status)&&r.arrival_date>dateKey()).length,sp,balance,currency:[...cs][0]||currency()};
  };
  const vip=g=>(g.like||[]).some(t=>String(t).toLowerCase()==='vip');
  const returning=g=>guestStats(g).done>=2;
  const kind=g=>vip(g)?'vip':returning(g)?'ret':'new';
  const findGuest=c=>G().find(g=>c.guestId&&g.id===c.guestId)||G().find(g=>g.phone&&c.phone&&g.phone===c.phone);
  const switchPage=(key,id,tab)=>{states[key].id=String(id||'');states[key].tab=tab;states[key].q='';states[key].f='all';nav(key,tab);window.dispatchEvent(new CustomEvent('vellara:desk-navigate',{detail:{tab:key==='guests'?'inbox':key}}))};
  vp.selectReservation=id=>{states.bookings.id=String(id||'');states.bookings.tab='all';states.bookings.q='';states.bookings.f='all';nav('bookings','all');return true};
  vp.selectCall=id=>{states.calls.id=String(id||'');states.calls.tab='log';states.calls.q='';states.calls.f='all';nav('calls','log')};
  vp.selectGuest=id=>{states.guests.id=String(id||'');states.guests.tab='dir';states.guests.q='';states.guests.f='all';nav('guests','dir')};
  const style=document.createElement('style');style.textContent=css;document.head.append(style);
  const setTab=(key,tab)=>{const s=states[key];s.tab=tab;s.q='';s.f='all';nav(key,tab)};
  function renderCalls(el,s){
    const calls=d().calls||[],rows=calls.filter(c=>(s.f==='all'||handler(c)===s.f)&&[c.n,c.i,c.phone].join(' ').toLowerCase().includes(s.q));
    if(!rows.some(c=>c.id===s.id))s.id=rows[0]?.id||'';
    const c=rows.find(c=>c.id===s.id);
    const header=head('Front desk','Calls','',`<button type="button" class="btn o" data-export-calls ${calls.length?'':'disabled'}>Export records</button>`)+seg(opts.calls,s.tab,'data-sub','ck-seg st-tabs');
    const kpi=d().kpi?.calls||[['Calls today','—',''],['Answered by AI','—',''],['Avg pickup','—',''],['Missed','—','']];
    const callList=(list)=>list.map(x=>row(x.id,s.id,`<span class="vp-d ${missed(x)?'x':handler(x)==='ai'?'ai':''}"></span><div><b>${E(x.n)}</b><small>${E(x.i)}</small></div><div class="e">${E(x.t||'—')} · ${E(x.d||'—')}<br><span class="vp-t ${missed(x)?'x':handler(x)==='unknown'?'q':''}">${E(x.o&&x.o!=='Not recorded'?human(x.o):human(x.status))}</span></div>`)).join('');
    const detail=x=>{
      if(!x)return `<div class="card approved-empty-panel"><div class="vp-dh"><div><b>Call details</b><small>Select a recorded call</small></div></div>${empty('No call selected.')}</div>`;
      const who=handler(x),g=findGuest(x);
      return panel(`<div class="vp-dh"><div class="vp-av">${ini(x.n)}</div><div><b>${E(x.n)}</b><small>${E(x.t||'—')} · ${E(x.i)}</small></div><span class="vp-t ${who==='x'?'x':'q'}">${E(who==='ai'?'AI handled':who==='hu'?'Front desk':who==='x'?'Missed':human(x.status))}</span></div><div class="vp-wv"><span>Audio unavailable</span><span>${E(x.d||'—')}</span></div><div class="vp-tx"><p><span>Call summary</span>${E(x.i||'No call summary was saved.')}</p><p><span>Transcript</span>No transcript available</p></div><div class="vp-ac"><span class="vp-t q">${E(x.o&&x.o!=='Not recorded'?human(x.o):human(x.status))}</span><button class="btn o" type="button" style="margin-left:auto" data-open-guest="${E(g?.id||'')}" ${g?'':'disabled'}>Open guest</button><button class="btn" type="button" disabled title="Outbound calling is not connected">Call back</button></div>`);
    };
    if(s.tab==='log')el.innerHTML=header+kp(kpi)+`<div class="vp-tb"><input class="vp-q" data-search placeholder="Search callers or topics" value="${E(s.q)}">${seg([['all','All'],['ai','AI handled'],['hu','Human'],['x','Missed']],s.f,'data-filter')}</div><div class="vp-ms">${panel(callList(rows)||empty(calls.length?'No calls match.':'No call records have been saved yet.'))}${detail(c)}</div>`;
    else if(s.tab==='missed'){
      const list=calls.filter(missed);if(!list.some(x=>x.id===s.id))s.id=list[0]?.id||'';
      el.innerHTML=header+`<div class="vp-ms">${panel(callList(list)||empty('No missed call records.'))}${detail(list.find(x=>x.id===s.id))}</div>`;
    }else{
      const total=calls.length,known=calls.filter(c=>handler(c)!=='unknown'),samples=calls.filter(c=>Number.isFinite(c.durationSeconds)&&c.durationSeconds>0),avg=samples.length?Math.round(samples.reduce((n,c)=>n+c.durationSeconds,0)/samples.length):null;
      const outcomes=new Map();calls.forEach(c=>{const k=human(c.o&&c.o!=='Not recorded'?c.o:c.status);outcomes.set(k,(outcomes.get(k)||0)+1)});
      el.innerHTML=header+kp([['Calls listed',count(total),'Most recent records'],['AI handled',known.length===total&&total?Math.round(calls.filter(c=>handler(c)==='ai').length/total*100)+'%':'—','Recorded handlers only'],['Front desk',known.length===total?count(calls.filter(c=>handler(c)==='hu').length):'—','Handled by a person'],['Average length',avg==null?'—':Math.floor(avg/60)+':'+String(avg%60).padStart(2,'0'),'Recorded duration']])+panel('<h3 class="serif">How calls ended</h3>'+([...outcomes].sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<div class="vp-r" style="grid-template-columns:1fr auto;cursor:default"><div><b>${E(k)}</b><div class="vd-bar2"><i style="width:${100*v/total}%"></i></div></div><b>${v}</b></div>`).join('')||empty('No call records.')));
    }
  }
  function renderGuests(el,s){
    const guests=G(),list=guests.filter(g=>(s.f==='all'||s.f==='vip'&&vip(g)||s.f==='ret'&&returning(g)||s.f==='new'&&!vip(g)&&!returning(g))&&[g.n,g.phone,g.guestCode].join(' ').toLowerCase().includes(s.q));
    if(!list.some(g=>g.id===s.id))s.id=list[0]?.id||'';
    const g=list.find(g=>g.id===s.id);
    const header=sub=>head('Relationships','Guests',sub,seg(opts.guests,s.tab,'data-sub'));
    const all=guests.map(guestStats);
    if(s.tab==='dir'){
      const detail=g?(()=>{const t=guestStats(g);return panel(`<div class="vp-dh"><div class="vp-av ${vip(g)?'vip':''}">${ini(g.n)}</div><div><b>${E(g.n)}</b><small>${E(g.phone||'No phone saved')}</small></div></div>`+kpiGrid([[t.n,'Reservations'],[money(t.sp,t.currency),'Paid'],[t.balance==null?'—':t.balance?money(t.balance,t.currency):'None','Outstanding']])+kpiGrid([[t.done,'Completed'],[t.act,'In house'],[t.up,'Upcoming']])+`<div class="vp-ac" style="margin:0 0 6px"><button class="btn o" type="button" data-vip="${E(g.id)}">${vip(g)?'Remove VIP tag':'Mark as VIP'}</button></div><h3 class="serif">Reservations</h3>`+(t.reservations.map(r=>`<div class="vp-hi"><button class="approved-history" type="button" data-booking="${E(r.id)}">${E(r.room_number||'Unassigned')} · ${E(dateLabel(r.arrival_date))} to ${E(dateLabel(r.departure_date))} · ${E(bookingTotal(r))}</button> ${tag(r.status)}<small>${E(r.confirmation_code)} · ${E(source(r.source))}</small></div>`).join('')||empty('No reservations.')));})():`<div class="card approved-empty-panel"><div class="vp-dh"><div><b>Guest profile</b><small>Select a guest</small></div></div>${empty('No guest selected.')}</div>`;
      el.innerHTML=header('Who stays with you, what they have spent, and what is outstanding')+kp([['Guests',count(guests.length),'In this organization'],['VIP',count(guests.filter(vip).length),'Tagged vip'],['Returning',count(guests.filter(returning).length),'2 or more stays'],['Paid spend',all.every(x=>x.sp!=null)?totalMoney(all.reduce((n,x)=>n+x.sp,0)):'—','Paid payments only']])+`<div class="vp-tb"><input class="vp-q" data-search placeholder="Search by name or phone" value="${E(s.q)}">${seg([['all','All'],['vip','VIP'],['ret','Returning'],['new','New']],s.f,'data-filter')}<button class="btn" type="button" data-register>+ Register guest</button></div><div class="vp-ms">${panel(list.map(x=>{const t=guestStats(x);return row(x.id,s.id,`<div class="vp-av ${vip(x)?'vip':''}">${ini(x.n)}</div><div><b>${E(x.n)}</b><small>${t.n} reservation${t.n===1?'':'s'} · ${E(source(x.source))}</small></div><span class="vp-t ${vip(x)?'':'q'}">${{vip:'VIP',ret:'Returning',new:'New'}[kind(x)]}</span>`)}).join('')||empty(guests.length?'No guests match.':'No guest profiles have been saved yet.'))}${detail}</div>`;
    }else if(s.tab==='seg'){
      const groups=[['VIP','Tagged vip',vip],['Returning','2 or more completed stays',returning],['New','Fewer than 2 completed stays',g=>!returning(g)],['At risk','Last completed stay over 90 days ago',g=>{const completed=guestStats(g).reservations.filter(r=>r.status==='checked_out'&&r.departure_date);return completed.length>0&&completed.every(r=>daysBetween(r.departure_date,dateKey())>90)}]];
      const tot=all.every(x=>x.sp!=null)?all.reduce((n,x)=>n+x.sp,0):null;
      el.innerHTML=header('Groups of guests and how much each is worth')+`<div class="vp-pg2">${groups.map(([l,t,f])=>{const members=guests.filter(f),vals=members.map(guestStats),sp=vals.every(x=>x.sp!=null)?vals.reduce((n,x)=>n+x.sp,0):null;return panel(`<h3 class="serif">${l}</h3><p class="sub">${t}</p><div class="vp-oc"><div style="flex:1"><b class="serif">${count(members.length)}</b><small>guests</small><div class="vd-bar2"><i style="width:${tot&&sp!=null?sp/tot*100:0}%"></i></div><small>${sp==null?'—':totalMoney(sp)} paid revenue</small></div></div><button class="btn o" disabled title="Segment messaging is not connected">Draft a message</button>`)}).join('')}</div>`;
    }else{
      const a=guests.map(g=>({g,...guestStats(g)})).sort((a,b)=>(b.sp??-1)-(a.sp??-1)),mx=Math.max(1,...a.map(x=>x.sp||0));
      el.innerHTML=header('Guests ranked by what they have paid')+panel(a.map((x,i)=>`<div class="vp-r" style="grid-template-columns:30px 1fr auto;cursor:default"><b class="serif">${payReady()?i+1:'—'}</b><div><b>${E(x.g.n)}</b><div class="vd-bar2"><i style="width:${x.sp==null?0:x.sp/mx*100}%"></i></div></div><div class="e"><b>${E(money(x.sp,x.currency))}</b><small>${x.n&&x.sp!=null?E(money(x.sp/x.n,x.currency))+' per reservation':''}</small></div></div>`).join('')||empty('No guest profiles.'));
    }
  }
  function renderBookings(el,s){
    const today=dateKey(),res=R(),rs=rooms(),active=res.filter(r=>!closed(r)),payments=paidPayments();
    const weekStart=s.weekStart||today;const days=Array.from({length:7},(_,i)=>{const day=new Date(weekStart+'T00:00:00Z');day.setUTCDate(day.getUTCDate()+i);return {key:day.toISOString().slice(0,10),label:day.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',timeZone:'UTC'})}});
    const header=sub=>head('Revenue','Bookings',sub,seg(opts.bookings,s.tab,'data-sub'));
    const weekControls=`<div class="vp-week-controls"><button type="button" data-week-step="-7" aria-label="Previous seven days" title="Previous seven days">‹</button><strong>${E(dateLabel(weekStart))} – ${E(dateLabel(days[6].key))}</strong><button type="button" data-week-step="7" aria-label="Next seven days" title="Next seven days">›</button><button type="button" data-week-today title="Return to today">Today</button></div>`;
    const unpaid=active.filter(r=>due(r)>0);
    const occ=rs.filter(r=>String(r.status).toLowerCase()==='occupied').length;
    if(s.tab==='tl'){
      const grid=`<div class="vp-gt"><span></span>${days.map((d,i)=>`<span class="d ${i?'':'t'}">${d.label}</span>`).join('')}${rs.map((r,i)=>`<span class="rn" style="grid-row:${i+2}">${E(r.room_number||r.room_type||'Room')}</span>`+days.map((_,k)=>`<span class="c ${k?'t0':'t'}" style="grid-row:${i+2};grid-column:${k+2}"></span>`).join('')+active.filter(b=>b.room_id===r.id).map(b=>{const a=daysBetween(weekStart,b.arrival_date),z=daysBetween(weekStart,b.departure_date);if(!Number.isFinite(a)||!Number.isFinite(z)||z<=a||z<=0||a>=7)return '';const from=Math.max(0,a),to=Math.min(7,z),name=b.guest_name||b.confirmation_code||'Reservation';return `<button type="button" class="vp-bk ${b.source==='walk_in'?'ai':''} ${b.status==='pending'||due(b)>0?'p':''}" title="Open reservation: ${E(name)}" aria-label="Open reservation details for ${E(name)}" data-booking="${E(b.id)}" style="grid-row:${i+2};grid-column:${from+2}/${to+2}">${E(name)}</button>`}).join('')).join('')}</div>`;
      const attention=active.filter(r=>r.status==='pending'||due(r)>0||r.arrival_date===today);
      el.innerHTML=header('')+weekControls+kp([['Revenue today',totalMoney(payments.filter(p=>String(p.created_at||'').slice(0,10)===today).reduce((n,p)=>n+payAmount(p),0)),'Paid payments'],['Occupied rooms',ready()?occ+' of '+rs.length:'—','Right now'],['Arrivals today',count(res.filter(r=>r.arrival_date===today&&['confirmed','pending'].includes(r.status)).length),'Confirmed or pending'],['Unpaid balances',payReady()?unpaid.length:'—',totalMoney(unpaid.reduce((n,r)=>n+due(r),0))]])+`<div class="vp-bl">${panel(grid+(rs.length?'':empty('No room records.'))+'<div class="vp-lg"><span><i></i>Reservation</span><span><i class="ai"></i>Walk-in</span><span><i class="p"></i>Pending or unpaid</span></div>')}${panel('<h3 class="serif">Needs attention</h3>'+(attention.map(r=>`<button class="vp-r approved-row" type="button" style="grid-template-columns:1fr" data-booking="${E(r.id)}"><div><b>${E(r.guest_name)} · ${E(r.room_number)}</b><small>${r.status==='pending'?'Pending, not yet confirmed':due(r)>0?'Balance due '+E(money(due(r),r.currency)):'Arrives today'}</small></div></button>`).join('')||empty('Nothing needs attention.')))}</div>`;
    }else if(s.tab==='wi'){
      // Mount the existing production booking form, without replacing entered data during realtime updates.
      if(el.querySelector('[data-inline-walkin]')?.dataset.workspace===String(d().workspaceId||'')&&ready())return;
      el.innerHTML=header('Book a guest who is standing at the desk')+'<div data-inline-walkin></div>';
      el.querySelector('[data-inline-walkin]').dataset.workspace=String(d().workspaceId||'');
      if(!ready()){el.querySelector('[data-inline-walkin]').innerHTML=empty('Sign in to create a booking.');return}
      void actions.mountWalkin(el.querySelector('[data-inline-walkin]'),()=>{void actions.refresh()});
    }else if(s.tab==='all'){
      const list=res.filter(r=>(s.f==='all'||r.status===s.f)&&[r.guest_name,r.confirmation_code,r.room_number].join(' ').toLowerCase().includes(s.q)).sort((a,b)=>String(b.arrival_date||'').localeCompare(String(a.arrival_date||'')));
      if(!list.some(r=>r.id===s.id))s.id=list[0]?.id||'';
      const r=list.find(r=>r.id===s.id);
      const detail=r?panel(`<div class="vp-dh"><div class="vp-av">${ini(r.guest_name)}</div><div><b>${E(r.guest_name)}</b><small>${E(r.confirmation_code)} · ${E(source(r.source))}</small></div>${tag(r.status)}</div>`+kpiGrid([[r.room_number||'Unassigned','Room'],[Number.isFinite(daysBetween(r.arrival_date,r.departure_date))?daysBetween(r.arrival_date,r.departure_date)+' nights':'—',dateLabel(r.arrival_date)+' to '+dateLabel(r.departure_date)],[bookingTotal(r),'Total']])+kpiGrid([[money(paid(r.id),r.currency),'Paid'],[money(due(r),r.currency),'Outstanding'],[r.discount_amount_minor==null?'—':money(r.discount_amount_minor/100,r.currency),'Discount']])+`<div class="vp-ac"><button class="btn o" type="button" data-booking="${E(r.id)}">Reservation details</button></div>`):`<div class="card approved-empty-panel"><div class="vp-dh"><div><b>Reservation details</b><small>Select a booking</small></div></div>${empty('No reservation selected.')}</div>`;
      el.innerHTML=header('Every reservation, searchable by guest, code or room')+`<div class="vp-tb"><input class="vp-q" data-search placeholder="Search guest, code or room" value="${E(s.q)}">${seg([['all','All'],['confirmed','Confirmed'],['pending','Pending'],['checked_in','In house'],['checked_out','Checked out']],s.f,'data-filter')}</div><div class="vp-ms">${panel(list.map(x=>row(x.id,s.id,`<div class="vp-av">${ini(x.guest_name)}</div><div><b>${E(x.guest_name)}</b><small>${E(x.room_number)} · ${E(dateLabel(x.arrival_date))} to ${E(dateLabel(x.departure_date))} · ${E(x.confirmation_code)}</small></div><div class="e">${tag(x.status)}<br><small>${E(bookingTotal(x))}</small></div>`)).join('')||empty(res.length?'No reservations match.':'No reservations have been saved yet.'))}${detail}</div>`;
    }else{
      const sum=payments.reduce((n,p)=>n+payAmount(p),0),by=(title,getKey)=>{const map=new Map();payments.forEach(p=>{const key=getKey(p);map.set(key,(map.get(key)||0)+payAmount(p))});return panel(`<h3 class="serif">${title}</h3>`+([...map].map(([k,v])=>`<div class="vp-r" style="grid-template-columns:1fr auto"><div><b>${E(k)}</b><div class="vd-bar2"><i style="width:${sum?v/sum*100:0}%"></i></div></div><b>${E(totalMoney(v))}</b></div>`).join('')||empty(payReady()?'No paid payments.':'Payment records unavailable.')))};
      el.innerHTML=header('Only payments with status paid count as revenue')+kp([['Today',totalMoney(payments.filter(p=>String(p.created_at||'').slice(0,10)===today).reduce((n,p)=>n+payAmount(p),0)),'Paid'],['All paid',totalMoney(sum),payReady()?payments.length+' payments':''],['Walk-in share',payReady()&&sum?Math.round(payments.filter(p=>res.find(r=>r.id===p.stay_id)?.source==='walk_in').reduce((n,p)=>n+payAmount(p),0)/sum*100)+'%':'—','Of paid revenue'],['Not counted',payReady()?P().filter(p=>p.status!=='paid').length:'—','Unpaid or unconfirmed']])+`<div class="vp-ms">${by('By method',p=>human(p.method))}${by('By booking source',p=>source(res.find(r=>r.id===p.stay_id)?.source))}</div><div class="card" style="margin-top:18px"><h3 class="serif">Payments</h3>${P().map(p=>{const r=res.find(r=>r.id===p.stay_id);return `<div class="wk-r"><div><b>${E(r?.guest_name||'Payment')}</b><small>${E(r?.confirmation_code||'')} · ${E(human(p.method))} · ${E(human(p.status))}</small></div><div class="e"><b>${E(money(payAmount(p),r?.currency||currency()))}</b><small>${E(dateLabel(String(p.created_at||'').slice(0,10)))}</small></div></div>`}).join('')||empty('No payments available.')}</div>`;
    }
  }
  const pages={calls:renderCalls,guests:renderGuests,bookings:renderBookings};
  for(const key of Object.keys(pages)){
    vp.registerPage(key,el=>{
      const s=states[key],hash=location.hash.slice(1).split('/');
      if(hash[0]===key&&opts[key].some(t=>t[0]===hash[1])&&s.tab!==hash[1]){s.tab=hash[1];s.q='';s.f='all'}
      el.classList.add('approved-page');
      if(s.tab!=='wi'){const walk=el.querySelector('[data-inline-walkin]');if(walk)walk.remove()}
      pages[key](el,s);
      el.onclick=async e=>{
        const b=e.target.closest('button');if(!b)return;
        const a=b.dataset;
        if(a.weekStep){const next=new Date((s.weekStart||dateKey())+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+Number(a.weekStep));s.weekStart=next.toISOString().slice(0,10);pages[key](el,s);return}
        if('weekToday' in a){s.weekStart=dateKey();pages[key](el,s);return}
        if(a.sub){e.stopPropagation();setTab(key,a.sub);pages[key](el,s);return}
        if(a.filter){e.stopPropagation();s.f=a.filter;pages[key](el,s);return}
        if(a.row){e.stopPropagation();s.id=a.row;pages[key](el,s);return}
        if('register' in a){e.stopPropagation();actions.registerGuest();return}
        if(a.openGuest){e.stopPropagation();switchPage('guests',a.openGuest,'dir');return}
        if(a.booking){e.stopPropagation();try{await actions.openReservation(a.booking)}catch(err){window.alert(err?.message||'Reservation could not be opened.')}return}
        if(a.vip){e.stopPropagation();b.disabled=true;try{await actions.toggleVip(a.vip);await actions.refresh()}catch(err){window.alert(err?.message||'VIP tag could not be saved.')}finally{if(b.isConnected)b.disabled=false}}
      };
      el.oninput=e=>{if(!e.target.matches('[data-search]'))return;e.stopPropagation();const pos=e.target.selectionStart;s.q=e.target.value.toLowerCase();pages[key](el,s);const q=el.querySelector('[data-search]');q?.focus();q?.setSelectionRange(pos,pos)};
    });
  }
}
