import { createClient } from "npm:@supabase/supabase-js@2.57.0";
function isAllowedOrigin(origin:string|null):boolean {
 if(!origin)return false;
 if(origin==="http://localhost:5173")return true;
 try{const u=new URL(origin);return u.protocol==="https:"&&(u.hostname==="vellara-37a.pages.dev"||u.hostname.endsWith(".vellara-37a.pages.dev"));}catch{return false;}
}
const cors={"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, idempotency-key","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
function reply(status:number,body:Record<string,unknown>,origin:string|null){const h=new Headers({...cors,"Content-Type":"application/json"});if(isAllowedOrigin(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(JSON.stringify(body),{status,headers:h});}
function key(name:string,legacy:string){const old=Deno.env.get(legacy);if(old)return old;const raw=Deno.env.get(name);if(raw){try{const o=JSON.parse(raw);if(typeof o.default==="string")return o.default;}catch{}}throw new Error("Supabase server keys are not configured.");}
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha(value:string){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS"){const h=new Headers(cors);if(isAllowedOrigin(origin))h.set("Access-Control-Allow-Origin",origin);return new Response(null,{status:204,headers:h});}
 if(req.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
 try{
  const url=Deno.env.get("SUPABASE_URL");if(!url)throw new Error("Supabase URL is not configured.");
  const bearer=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i);if(!bearer)return reply(401,{error:"Sign in before completing checkout."},origin);
  const userClient=createClient(url,key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await userClient.auth.getUser(bearer[1]);if(authError||!auth.user)return reply(401,{error:"Your session is invalid or expired."},origin);
  const body=await req.json().catch(()=>null),stayId=body?.stayId;
  if(typeof stayId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stayId))return reply(400,{error:"A valid stay ID is required."},origin);
  if(body?.keyReturned!==true||body?.roomChecked!==true)return reply(422,{error:"Confirm that the key was returned and the room was checked before completing checkout."},origin);
  const idempotency=req.headers.get("idempotency-key")??"";if(!/^[A-Za-z0-9._:-]{8,120}$/.test(idempotency))return reply(400,{error:"A valid checkout idempotency key is required."},origin);
  const admin=createClient(url,key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:stay,error:stayError}=await admin.from("reservations").select("id,organization_id,property_id,status").eq("id",stayId).maybeSingle();
  if(stayError)throw stayError;if(!stay)return reply(404,{error:"Stay not found."},origin);
  const {data:membership,error:membershipError}=await admin.from("organization_memberships").select("role").eq("organization_id",stay.organization_id).eq("user_id",auth.user.id).eq("status","active").maybeSingle();
  if(membershipError)throw membershipError;if(!membership)return reply(403,{error:"You are not authorized for this property."},origin);
  if(membership.role!=="owner"){
   if(!["manager","operations","verification"].includes(String(membership.role)))return reply(403,{error:"Your role cannot complete checkout."},origin);
   const {data:assignment,error:assignmentError}=await admin.from("property_staff_assignments").select("id").eq("organization_id",stay.organization_id).eq("property_id",stay.property_id).eq("user_id",auth.user.id).is("revoked_at",null).maybeSingle();
   if(assignmentError)throw assignmentError;if(!assignment)return reply(403,{error:"You are not assigned to this property."},origin);
  }
  const token=hex(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await sha(token);
  const {data:rows,error:finishError}=await admin.rpc("checkout_finalize_stay",{
   p_stay_id:stay.id,p_idempotency_key:stay.id+":"+idempotency,p_key_returned:true,p_room_checked:true,
   p_link_token_hash:tokenHash,p_link_expires_at:new Date(Date.now()+365*24*60*60*1000).toISOString()
  });
  if(finishError){
   if(["55000","P0002","23505","23514"].includes(finishError.code??""))return reply(409,{error:finishError.message||"The stay cannot be checked out yet."},origin);
   throw finishError;
  }
  const receipt=Array.isArray(rows)?rows[0]:rows;if(!receipt?.receipt_no||!receipt?.seal_hash)return reply(500,{error:"The receipt service returned an incomplete record."},origin);
  const base=isAllowedOrigin(origin)?origin:"https://vellara-37a.pages.dev";
  const receiptUrl=base+"/receipt-verify.html?token="+token;
  return reply(200,{
   events:["Payment and folio verified","Stay marked checked out","Room moved to cleaning","Immutable receipt issued","Secure receipt QR link created"],
   receipt:{id:receipt.receipt_id,no:receipt.receipt_no,seal:receipt.seal_hash,url:receiptUrl,issuedAt:receipt.issued_at}
  },origin);
 }catch(error){console.error("checkout-complete failed",error);return reply(500,{error:"Checkout could not be completed. The stay and room have not been released unless the database transaction completed."},origin);}
});