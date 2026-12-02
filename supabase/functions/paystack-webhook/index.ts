import { createClient } from "npm:@supabase/supabase-js@2.57.0";
function json(status:number,body:Record<string,unknown>){return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});}
function key(name:string,legacy:string){const old=Deno.env.get(legacy);if(old)return old;const raw=Deno.env.get(name);if(raw){try{const o=JSON.parse(raw);if(typeof o.default==="string")return o.default;}catch{}}throw new Error("Supabase server keys are not configured.");}
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function hmac(secret:string,value:string){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]);return hex(new Uint8Array(await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(value))));}
function equal(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function validSignature(req:Request,raw:string,secretKey:string){
 const modern=req.headers.get("paystack-signature");
 if(modern){
  const secret=Deno.env.get("PAYSTACK_WEBHOOK_SECRET");if(!secret)return false;
  const parts=modern.split(",").map(x=>x.trim());const t=parts.find(x=>x.startsWith("t="))?.slice(2);
  if(!t||!/^\d{10,13}$/.test(t))return false;
  const seconds=Number(t.length===13?Math.floor(Number(t)/1000):t);if(Math.abs(Date.now()/1000-seconds)>300)return false;
  const signed=await hmac(secret,t+"."+raw);
  return parts.filter(x=>x.startsWith("v1=")).some(x=>{const value=x.slice(3);const colon=value.indexOf(":");const sig=colon>=0?value.slice(colon+1):value;return /^[0-9a-f]{128}$/.test(sig)&&equal(signed,sig);});
 }
 const legacy=req.headers.get("x-paystack-signature");if(!legacy)return false;
 return /^[0-9a-f]{128}$/i.test(legacy)&&equal(await hmac(secretKey,raw),legacy.toLowerCase());
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL"),paystackKey=Deno.env.get("PAYSTACK_SECRET_KEY");if(!url||!paystackKey)return json(503,{error:"Payment webhook is not configured."});
  const raw=await req.text();if(raw.length>1024*1024)return json(413,{error:"Webhook payload too large."});
  if(!await validSignature(req,raw,paystackKey))return json(401,{error:"Invalid Paystack webhook signature."});
  const event=JSON.parse(raw);
  if(event?.event!=="charge.success")return json(200,{received:true,ignored:true});
  const ref=String(event?.data?.reference??"");if(!/^VLR-[A-Z0-9]{32}$/.test(ref))return json(200,{received:true,ignored:true});
  const verified=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(ref),{headers:{Authorization:"Bearer "+paystackKey}});
  const result=await verified.json().catch(()=>null);if(!verified.ok||result?.status!==true)return json(503,{error:"Could not independently verify Paystack transaction."});
  const data=result.data;if(data.reference!==ref||data.status!=="success")return json(200,{received:true,settled:false});
  const admin=createClient(url,key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {error}=await admin.rpc("apply_paystack_payment",{p_reference:ref,p_amount_minor:Number(data.amount),p_currency:String(data.currency),p_transaction_id:String(data.id),p_channel:String(data.channel??"unknown"),p_paid_at:data.paid_at??null});
  if(error){console.error("Paystack settlement RPC failed",error);return json(503,{error:"Verified payment could not be applied yet."});}
  return json(200,{received:true,settled:true});
 }catch(error){console.error("paystack-webhook failed",error);return json(500,{error:"Webhook processing failed."});}
});