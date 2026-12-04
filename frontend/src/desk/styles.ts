/** Scoped styles for the desk pages. Uses the desk tokens already on :root (gold, ink, sand, no blue). */
const CSS = `
.dk{--dk-warn:#9B3A2E;--dk-warn-bg:rgba(155,58,46,.1)}
:root[data-theme="dark"] .dk{--dk-warn:#F2B5AD;--dk-warn-bg:rgba(242,181,173,.1)}
.dk-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.dk-tabs{display:flex;gap:2px;width:fit-content;max-width:100%;overflow-x:auto;scrollbar-width:none;padding:4px;margin:0 0 22px;border:1px solid var(--line);border-radius:99px;background:var(--s0);-webkit-overflow-scrolling:touch}
.dk-tabs::-webkit-scrollbar{display:none}
.dk-tabs button{flex:none;min-height:40px;padding:0 18px;border:0;border-radius:99px;background:none;color:var(--mut);font:600 13px inherit;white-space:nowrap;cursor:pointer;transition:background .18s,color .18s}
.dk-tabs button:hover{color:var(--tx)}
.dk-tabs button.a{background:var(--ink);color:var(--g1)}
:root[data-theme="dark"] .dk-tabs button.a{background:var(--glow);color:var(--g1);box-shadow:inset 0 0 0 1px var(--gold)}
.dk-tabs button:focus-visible,.dk button:focus-visible,.dk input:focus-visible,.dk select:focus-visible,.dk textarea:focus-visible{outline:2px solid var(--g2);outline-offset:2px}
.dk-body{min-height:240px;min-width:0}.dk{min-width:0;max-width:100%}.dk .vp-seg button{white-space:nowrap}.dk .card>h3:first-child{margin-bottom:10px}.dk .vp-ac+.dk-h3{margin-top:22px}.dk-warn{color:var(--dk-warn);font-weight:700}
.dk .btn[disabled]{opacity:.5;cursor:not-allowed;transform:none;filter:none}
.dk-skel{display:grid;gap:14px}.dk-skel i{display:block;height:84px;border-radius:20px;background:linear-gradient(90deg,var(--s0),var(--glow),var(--s0));background-size:200% 100%;animation:dksk 1.4s ease infinite}.dk-skel i:nth-child(n+2){height:220px}
@keyframes dksk{to{background-position:-200% 0}}
.dk-note{padding:12px 16px;border:1px solid var(--line);border-radius:14px;background:var(--s0);color:var(--mut);font-size:13px;margin:0 0 16px}
.dk-note.bad{border-color:var(--dk-warn);color:var(--dk-warn);background:var(--dk-warn-bg)}
.dk-empty{padding:40px 18px;text-align:center;color:var(--mut);border:1px dashed var(--line);border-radius:18px;font-size:13.5px}
.dk-empty b{display:block;color:var(--tx);font:400 20px 'Instrument Serif',Georgia,serif;margin-bottom:6px}
.dk-bar{height:8px;border-radius:9px;background:var(--line);margin-top:8px}.dk-bar i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,var(--g2),var(--g1))}
.dk .vp-t.bad{background:var(--dk-warn-bg);color:var(--dk-warn)}
.dk-list{display:grid;gap:2px}
.dk-list .vp-r{width:100%;border:1px solid transparent;background:none;text-align:left;color:inherit;font:inherit}
.dk-split{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:18px;align-items:start}
.dk-split>.card:last-child{position:sticky;top:18px}
@media(max-width:900px){.dk-split{grid-template-columns:1fr}.dk-split>.card:last-child{position:static}}
.dk-sub{color:var(--mut);font-size:13px;margin:-8px 0 14px}
.dk h3{text-transform:none;letter-spacing:0;color:var(--tx)}.dk-h3{margin:22px 0 10px;font:400 20px 'Instrument Serif',Georgia,serif;color:var(--tx)}
.dk-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 4px;border-top:1px solid var(--line)}.dk-row:first-child{border-top:0}
.dk-row b{display:block;font-size:14px}.dk-row small{color:var(--mut)}.dk-row .e{text-align:right}
.dk a.btn{display:inline-flex;align-items:center;text-decoration:none}.dk select.dk-in{min-height:42px;border-radius:99px;padding:0 14px}.dk-link{width:100%;display:block;text-align:left;border:0;background:none;color:inherit;padding:0;font:inherit;cursor:pointer}
.dk-hist{border-left:2px solid var(--g2);padding:2px 0 2px 14px;margin:0 0 12px;font-size:13px}.dk-hist small{display:block;color:var(--mut)}
.dk-hist button{border:0;background:none;padding:0;color:inherit;font:inherit;text-align:left;cursor:pointer;display:block;width:100%}
.dk-hist button:hover b{color:var(--gold)}
.dk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}
.dk-gt{display:grid;grid-template-columns:104px repeat(7,minmax(52px,1fr));gap:8px 0;align-items:center;font-size:12.5px;min-width:560px}
.dk-gt .d{text-align:center;color:var(--mut);font-weight:600;padding:6px 0}.dk-gt .d.t{color:var(--gold);background:var(--glow);border-radius:10px 10px 0 0}
.dk-gt .rn{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dk-gt .c{height:38px;border-left:1px dashed var(--line)}.dk-gt .c.t{background:var(--glow)}
.dk-gt .bk{appearance:none;border:0;height:32px;margin:0 3px;padding:0 10px;border-radius:10px;background:linear-gradient(180deg,#F5E2B4,#C9A15B);color:#1A1306;font:700 12px inherit;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;z-index:1;box-shadow:0 6px 12px -8px rgba(84,56,10,.6)}
.dk-gt .bk.w{box-shadow:inset 3px 0 0 #7A5516,0 6px 12px -8px rgba(84,56,10,.6)}
.dk-gt .bk.p{background:var(--glow);color:var(--tx);border:1px dashed var(--gold);box-shadow:none}
.dk-scroll{overflow-x:auto}
.dk-lg{display:flex;gap:16px;flex-wrap:wrap;margin-top:14px;font-size:12px;color:var(--mut)}.dk-lg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;background:var(--g2)}.dk-lg i.w{background:#7A5516}.dk-lg i.p{background:var(--glow);border:1px dashed var(--gold)}
.dk-spark{display:flex;align-items:flex-end;gap:8px;margin-top:10px}.dk-spark div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:6px;text-align:center;font-size:11px;color:var(--mut);min-width:0}.dk-spark i{display:block;width:100%;border-radius:8px 8px 3px 3px;background:linear-gradient(180deg,var(--g1),var(--g2))}
.dk-fld{display:grid;gap:6px;font-size:12px;font-weight:700;color:var(--mut)}
.dk-in,.dk-ta{width:100%;border:1px solid var(--line);background:var(--s0);color:var(--tx);border-radius:12px;padding:11px 13px;font:inherit}
.dk-dialog{width:min(520px,calc(100vw - 28px));border:1px solid var(--line);border-radius:20px;padding:0;background:var(--s1);color:var(--tx);box-shadow:0 28px 80px rgba(0,0,0,.32)}
.dk-dialog::backdrop{background:rgba(0,0,0,.45)}.dk-dialog form{padding:22px;display:grid;gap:12px}.dk-dialog h2{margin:0;font:400 24px 'Instrument Serif',Georgia,serif}
.dk-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,120px);background:var(--ink);color:var(--g1);padding:12px 20px;border-radius:99px;font-weight:600;font-size:13.5px;transition:transform .3s;z-index:90;max-width:92vw}.dk-toast.on{transform:translate(-50%,0)}
.dk-embed{min-width:0}
@media(max-width:680px){.dk-tabs{width:100%}.dk .vp-tb{flex-direction:column;align-items:stretch}.dk .vp-q{max-width:none;width:100%}.dk .vp-seg{max-width:100%;overflow-x:auto;scrollbar-width:none;flex-wrap:nowrap}.dk .vp-seg::-webkit-scrollbar{display:none}.dk .vp-seg button{flex:none;white-space:nowrap;min-height:38px}.dk .vp-r{gap:10px}.dk-actions{width:100%}.dk .vp-h h1{font-size:30px}.dk-split .vp-kv{grid-template-columns:repeat(2,1fr)}}
@media(prefers-reduced-motion:reduce){.dk *,.dk-toast{animation:none!important;transition:none!important}}
`;
let injected = false;
export function ensureDeskStyles(): void {
  if (injected || document.getElementById("dk-styles")) { injected = true; return; }
  const style = document.createElement("style");
  style.id = "dk-styles";
  style.textContent = CSS;
  document.head.append(style);
  injected = true;
}