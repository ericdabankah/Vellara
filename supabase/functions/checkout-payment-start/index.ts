import { createClient } from "npm:@supabase/supabase-js@2.57.0";
function isAllowedOrigin(origin:string|null):boolean {
 if(!origin)return false;
 if(origin==="http://localhost:5173")return true;
 try{const u=new URL(origin);return u.protocol==="https:"&&(u.hostname==="vellara-37a.pages.dev"||u.hostname.endsWith(".vellara-37a.pages.dev"));}catch{return false;}
}
const cors={"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, idempotency-key","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
function reply(status:number,body:Record<string,unknown>,origin:string|null){const h=new Headers({...cors,"Content-Type":"application/json"});if(isAllowedOrigin(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(JSON.stringify(body),{status,headers:h});}
function key(name:string,legacy:string){const old=Deno.env.get(legacy);if(old)return old;const raw=Deno.env.get(name);if(raw){try{const o=JSON.parse(raw);if(typeof o.default==="string")return o.default;}catch{}}throw new Error("Supabase server keys are not configured.");}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS"){const h=new Headers(cors);if(isAllowedOrigin(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(null,{status:204,headers:h});}
 if(req.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
 let paymentRef="";
 try{
  const url=Deno.env.get("SUPABASE_URL");if(!url)throw new Error("Supabase URL is not configured.");
  const paystackKey=Deno.env.get("PAYSTACK_SECRET_KEY");if(!paystackKey)return reply(503,{error:"Paystack is not configured yet. Add PAYSTACK_SECRET_KEY to Supabase Edge Function secrets."},origin);
  const bearer=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i);if(!bearer)return reply(401,{error:"Sign in before starting a payment."},origin);
  const userClient=createClient(url,key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await userClient.auth.getUser(bearer[1]);if(authError||!auth.user)return reply(401,{error:"Your session is invalid or expired."},origin);
  const body=await req.json().catch(()=>null);const stayId=body?.stayId;const method=body?.method;
  if(typeof stayId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stayId))return reply(400,{error:"A valid stay ID is required."},origin);
  if(!["momo","card"].includes(method))return reply(400,{error:"Choose Mobile Money or card."},origin);
  const clientKey=req.headers.get("idempotency-key")??"";
  if(!/^[A-Za-z0-9._:-]{8,120}$/.test(clientKey))return reply(400,{error:"A valid payment idempotency key is required."},origin);
  const admin=createClient(url,key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:stay,error:stayError}=await admin.from("reservations").select("id,organization_id,property_id,guest_id,status,source,currency").eq("id",stayId).maybeSingle();
  if(stayError)throw stayError;if(!stay)return reply(404,{error:"Stay not found."},origin);
  const isWalkinAwaitingPayment=stay.status==="pending"&&stay.source==="walk_in";
  const isWalkinConfirmed=stay.status==="confirmed"&&stay.source==="walk_in";
  if(stay.status!=="checked_in"&&!isWalkinAwaitingPayment&&!isWalkinConfirmed)return reply(409,{error:"Only a checked-in stay or an eligible walk-in booking can be settled."},origin);
  if(isWalkinAwaitingPayment&&method!=="momo")return reply(409,{error:"A pending walk-in booking can only continue through its Mobile Money checkout."},origin);
  const {data:membership,error:membershipError}=await admin.from("organization_memberships").select("role").eq("organization_id",stay.organization_id).eq("user_id",auth.user.id).eq("status","active").maybeSingle();
  if(membershipError)throw membershipError;if(!membership)return reply(403,{error:"You are not authorized for this property."},origin);
  if(membership.role!=="owner"){
   if(!["manager","operations","verification"].includes(String(membership.role)))return reply(403,{error:"Your role cannot take checkout payments."},origin);
   const {data:assignment,error:assignmentError}=await admin.from("property_staff_assignments").select("id").eq("organization_id",stay.organization_id).eq("property_id",stay.property_id).eq("user_id",auth.user.id).is("revoked_at",null).maybeSingle();
   if(assignmentError)throw assignmentError;if(!assignment)return reply(403,{error:"You are not assigned to this property."},origin);
  }
  const {data:guest,error:guestError}=await admin.from("guests").select("full_name,email").eq("id",stay.guest_id).eq("organization_id",stay.organization_id).maybeSingle();
  if(guestError)throw guestError;if(!guest||!guest.email||!/^\S+@\S+\.\S+$/.test(guest.email))return reply(422,{error:"Add a valid email address to the guest profile before starting Paystack checkout."},origin);
  const {data:folio,error:folioError}=await admin.from("folios").select("id,status,currency,deposit_held").eq("stay_id",stay.id).maybeSingle();
  if(folioError)throw folioError;if(!folio||folio.status!=="open")return reply(409,{error:"This stay does not have an open folio."},origin);
  if(folio.currency!=="GHS"||stay.currency!=="GHS")return reply(422,{error:"Paystack checkout is currently configured for GHS folios only."},origin);
  const [itemsResult,paidResult]=await Promise.all([
   admin.from("folio_items").select("amount,item_type").eq("folio_id",folio.id),
   admin.from("payments").select("amount").eq("folio_id",folio.id).eq("status","paid")
  ]);
  if(itemsResult.error)throw itemsResult.error;if(paidResult.error)throw paidResult.error;
  const total=(itemsResult.data??[]).reduce((sum:any,item:any)=>sum+(String(item.item_type)==="discount"?-Math.abs(Number(item.amount)):Number(item.amount)),0);
  const paid=(paidResult.data??[]).reduce((sum:any,p:any)=>sum+Number(p.amount),0);
  const due=total-Number(folio.deposit_held||0)-paid;
  const amountMinor=Math.round(due*100);
  if(!Number.isFinite(due)||Math.abs(due-amountMinor/100)>0.005)return reply(409,{error:"The folio total contains an invalid currency precision. Ask a manager to review it."},origin);
  if(amountMinor<=0)return reply(409,{error:"There is no outstanding balance to pay."},origin);
  const idempotencyKey=stay.id+":"+clientKey;
  const {data:existing,error:existingError}=await admin.from("payments").select("id,folio_id,method,amount,status,provider_ref,metadata").eq("idempotency_key",idempotencyKey).maybeSingle();
  if(existingError)throw existingError;
  if(existing){
   if(existing.folio_id!==folio.id||existing.method!==method||Math.round(Number(existing.amount)*100)!==amountMinor)return reply(409,{error:"This idempotency key was already used for a different payment."},origin);
   const savedUrl=existing.metadata?.authorization_url;
   if(savedUrl)return reply(200,{ref:existing.provider_ref,authorization_url:savedUrl,amount:existing.amount,currency:"GHS",reused:true},origin);
   if(existing.status==="paid")return reply(200,{ref:existing.provider_ref,authorization_url:null,status:"paid",amount:existing.amount,currency:"GHS",reused:true},origin);
   return reply(409,{error:"A payment session with this key is already being processed. Check its status before starting another payment.",ref:existing.provider_ref},origin);
  }
  const {data:pending,error:pendingError}=await admin.from("payments").select("provider_ref,amount,method,status,metadata").eq("folio_id",folio.id).eq("provider","paystack").eq("status","pending").order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(pendingError)throw pendingError;
  if(pending){
   if(pending.method!==method)return reply(409,{error:"A different payment method already has a pending Paystack session for this stay. Complete or resolve that payment before switching methods.",ref:pending.provider_ref},origin);
   const pendingUrl=typeof pending.metadata?.authorization_url==="string"?pending.metadata.authorization_url:null;
   if(pendingUrl)return reply(200,{ref:pending.provider_ref,authorization_url:pendingUrl,amount:pending.amount,currency:"GHS",reused:true,method:pending.method},origin);
   return reply(409,{error:"A previous Paystack payment is still pending. Check its status before creating another payment.",ref:pending.provider_ref},origin);
  }
  paymentRef="VLR-"+crypto.randomUUID().replaceAll("-","").toUpperCase();
  const {data:payment,error:insertError}=await admin.from("payments").insert({
   organization_id:stay.organization_id,property_id:stay.property_id,folio_id:folio.id,method,amount:(amountMinor/100).toFixed(2),
   status:"pending",provider:"paystack",provider_ref:paymentRef,idempotency_key:idempotencyKey,
   metadata:{channel:method==="momo"?"mobile_money":"card",created_by:auth.user.id,amount_minor:amountMinor,currency:"GHS"}
  }).select("id").single();
  if(insertError)throw insertError;
  const initialized=await fetch("https://api.paystack.co/transaction/initialize",{
   method:"POST",headers:{"Authorization":"Bearer "+paystackKey,"Content-Type":"application/json"},
   body:JSON.stringify({email:guest.email,amount:String(amountMinor),currency:"GHS",reference:paymentRef,channels:[method==="momo"?"mobile_money":"card"],metadata:{payment_id:payment.id,stay_id:stay.id,organization_id:stay.organization_id,property_id:stay.property_id}})
  });
  const result=await initialized.json().catch(()=>null);
  if(!initialized.ok||result?.status!==true||!result?.data?.authorization_url){
   await admin.from("payments").update({status:"failed",metadata:{channel:method==="momo"?"mobile_money":"card",init_error:"paystack_initialization_failed"}}).eq("id",payment.id);
   return reply(502,{error:"Paystack could not create a checkout session. No successful payment was recorded."},origin);
  }
  const {error:updateError}=await admin.from("payments").update({metadata:{channel:method==="momo"?"mobile_money":"card",created_by:auth.user.id,amount_minor:amountMinor,currency:"GHS",authorization_url:result.data.authorization_url,access_code:result.data.access_code}}).eq("id",payment.id);
  if(updateError)throw updateError;
  return reply(201,{ref:paymentRef,authorization_url:result.data.authorization_url,amount:amountMinor/100,currency:"GHS"},origin);
 }catch(error){console.error("checkout-payment-start failed",error);return reply(500,{error:"Unable to start the Paystack payment right now. Check the payment status before retrying."},origin);}
});