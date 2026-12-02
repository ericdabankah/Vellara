import { createClient } from "npm:@supabase/supabase-js@2.57.0";
function isAllowedOrigin(origin:string|null):boolean {
 if(!origin)return false;
 if(origin==="http://localhost:5173")return true;
 try{const u=new URL(origin);return u.protocol==="https:"&&(u.hostname==="vellara-37a.pages.dev"||u.hostname.endsWith(".vellara-37a.pages.dev"));}catch{return false;}
}
const cors={"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
function reply(status:number,body:Record<string,unknown>,origin:string|null){const h=new Headers({...cors,"Content-Type":"application/json"});if(isAllowedOrigin(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(JSON.stringify(body),{status,headers:h});}
function key(name:string,legacy:string){const old=Deno.env.get(legacy);if(old)return old;const raw=Deno.env.get(name);if(raw){try{const o=JSON.parse(raw);if(typeof o.default==="string")return o.default;}catch{}}throw new Error("Supabase server keys are not configured.");}
async function verifyPaystack(secret:string,ref:string){const r=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(ref),{headers:{Authorization:"Bearer "+secret}});const j=await r.json().catch(()=>null);if(!r.ok||j?.status!==true)throw new Error("Paystack transaction verification is temporarily unavailable.");return j.data;}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS"){const h=new Headers(cors);if(isAllowedOrigin(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(null,{status:204,headers:h});}
 if(req.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
 try{
  const url=Deno.env.get("SUPABASE_URL"),paystackKey=Deno.env.get("PAYSTACK_SECRET_KEY");if(!url)throw new Error("Supabase URL is not configured.");if(!paystackKey)return reply(503,{error:"Paystack is not configured yet."},origin);
  const bearer=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i);if(!bearer)return reply(401,{error:"Sign in before checking payment status."},origin);
  const userClient=createClient(url,key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await userClient.auth.getUser(bearer[1]);if(authError||!auth.user)return reply(401,{error:"Your session is invalid or expired."},origin);
  const body=await req.json().catch(()=>null),ref=typeof body?.ref==="string"?body.ref.trim():"";
  if(!/^VLR-[A-Z0-9]{32}$/.test(ref))return reply(400,{error:"A valid VELLARA payment reference is required."},origin);
  const admin=createClient(url,key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:payment,error:paymentError}=await admin.from("payments").select("id,organization_id,property_id,folio_id,method,amount,status,provider_ref,metadata").eq("provider_ref",ref).eq("provider","paystack").maybeSingle();
  if(paymentError)throw paymentError;if(!payment)return reply(404,{error:"Payment reference not found."},origin);
  const {data:membership,error:membershipError}=await admin.from("organization_memberships").select("role").eq("organization_id",payment.organization_id).eq("user_id",auth.user.id).eq("status","active").maybeSingle();
  if(membershipError)throw membershipError;if(!membership)return reply(403,{error:"You are not authorized for this property."},origin);
  if(membership.role!=="owner"){
   if(!["manager","operations","verification"].includes(String(membership.role)))return reply(403,{error:"Your role cannot view this payment."},origin);
   const {data:assignment,error:assignmentError}=await admin.from("property_staff_assignments").select("id").eq("organization_id",payment.organization_id).eq("property_id",payment.property_id).eq("user_id",auth.user.id).is("revoked_at",null).maybeSingle();
   if(assignmentError)throw assignmentError;if(!assignment)return reply(403,{error:"You are not assigned to this property."},origin);
  }
  const authorizationUrl=typeof payment.metadata?.authorization_url==="string"?payment.metadata.authorization_url:null;
  if(payment.status==="paid")return reply(200,{status:"paid",ref,authorization_url:authorizationUrl},origin);
  if(payment.status==="refunded")return reply(200,{status:"failed",ref},origin);
  const data=await verifyPaystack(paystackKey,ref);
  if(data.reference!==ref)return reply(409,{error:"Paystack returned a mismatched payment reference."},origin);
  if(data.status==="success"){
   if(Number(data.amount)!==Math.round(Number(payment.amount)*100)||data.currency!=="GHS")return reply(409,{error:"The verified Paystack amount or currency does not match the folio."},origin);
   const {error:applyError}=await admin.rpc("apply_paystack_payment",{p_reference:ref,p_amount_minor:Number(data.amount),p_currency:String(data.currency),p_transaction_id:String(data.id),p_channel:String(data.channel??"unknown"),p_paid_at:data.paid_at??null});
   if(applyError)throw applyError;
   return reply(200,{status:"paid",ref,authorization_url:authorizationUrl},origin);
  }
  if(["failed","abandoned","reversed"].includes(String(data.status))){
   await admin.from("payments").update({status:"failed",metadata:{...(payment.metadata||{}),paystack_status:data.status}}).eq("id",payment.id).neq("status","paid");
   return reply(200,{status:"failed",ref,authorization_url:authorizationUrl},origin);
  }
  return reply(200,{status:"pending",ref,authorization_url:authorizationUrl},origin);
 }catch(error){console.error("checkout-payment-status failed",error);return reply(500,{error:"Unable to verify the Paystack payment status right now."},origin);}
});