import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { verifyPaystackWebhookSignature } from "../_shared/engine/paystack-webhook-security.ts";
function json(status:number,body:Record<string,unknown>){return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});}
function key(name:string,legacy:string){const old=Deno.env.get(legacy);if(old)return old;const raw=Deno.env.get(name);if(raw){try{const o=JSON.parse(raw);if(typeof o.default==="string")return o.default;}catch{}}throw new Error("Supabase server keys are not configured.");}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL"),paystackKey=Deno.env.get("PAYSTACK_SECRET_KEY");if(!url||!paystackKey)return json(503,{error:"Payment webhook is not configured."});
  const raw=await req.text();if(raw.length>1024*1024)return json(413,{error:"Webhook payload too large."});
  const valid=await verifyPaystackWebhookSignature(req.headers.get("paystack-signature"),req.headers.get("x-paystack-signature"),raw,Deno.env.get("PAYSTACK_WEBHOOK_SECRET")??null,paystackKey);
  if(!valid)return json(401,{error:"Invalid Paystack webhook signature."});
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
