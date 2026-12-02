import { createClient } from "npm:@supabase/supabase-js@2.57.0";
function key(){const old=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(old)return old;const raw=Deno.env.get("SUPABASE_SECRET_KEYS");if(raw){try{const o=JSON.parse(raw);if(typeof o.default==="string")return o.default;}catch{}}throw new Error("Supabase server secret is not configured.");}
function reply(status:number,body:Record<string,unknown>){return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"}});}
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha(value:string){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey, authorization, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"}});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed."});
 try{
  const url=Deno.env.get("SUPABASE_URL");if(!url)throw new Error("Supabase URL is not configured.");
  const body=await req.json().catch(()=>null),token=typeof body?.token==="string"?body.token.trim().toLowerCase():"";
  if(!/^[0-9a-f]{64}$/.test(token))return reply(400,{error:"The secure receipt link is invalid."});
  const admin=createClient(url,key(),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:link,error:linkError}=await admin.from("receipt_links").select("id,receipt_id,expires_at,revoked_at,locked_at,opened_count").eq("token_hash",await sha(token)).eq("channel","qr").maybeSingle();
  if(linkError)throw linkError;
  if(!link||link.revoked_at||link.locked_at||Date.parse(link.expires_at)<=Date.now())return reply(404,{error:"This receipt link is expired or unavailable. Ask the business for a fresh copy."});
  const {data:receipt,error:receiptError}=await admin.from("receipts").select("receipt_no,snapshot,seal_hash,issued_at").eq("id",link.receipt_id).maybeSingle();
  if(receiptError)throw receiptError;if(!receipt)return reply(404,{error:"Receipt not found."});
  await admin.from("receipt_links").update({opened_count:Number(link.opened_count||0)+1}).eq("id",link.id);
  return reply(200,{receipt:{number:receipt.receipt_no,snapshot:receipt.snapshot,seal:receipt.seal_hash,issuedAt:receipt.issued_at}});
 }catch(error){console.error("receipt-verify failed",error);return reply(500,{error:"The receipt could not be verified right now."});}
});