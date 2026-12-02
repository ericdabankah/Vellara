import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const cors = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
function isAllowedOrigin(origin:string|null):boolean {
 if(!origin)return false;
 if(origin==="http://localhost:5173")return true;
 try{const u=new URL(origin);return u.protocol==="https:"&&(u.hostname==="vellara-37a.pages.dev"||u.hostname.endsWith(".vellara-37a.pages.dev"));}catch{return false;}
}
function reply(status:number,body:Record<string,unknown>,origin:string|null){
  const headers=new Headers({...cors,"Content-Type":"application/json"});
  if(isAllowedOrigin(origin))headers.set("Access-Control-Allow-Origin",origin);
  return new Response(JSON.stringify(body),{status,headers});
}
function publishableKey(){
  const legacy=Deno.env.get("SUPABASE_ANON_KEY");if(legacy)return legacy;
  const raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if(raw){try{const keys=JSON.parse(raw);if(typeof keys.default==="string")return keys.default;}catch{/* fail closed */}}
  throw new Error("Supabase publishable key is not configured.");
}
function secretKey(){
  const legacy=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(legacy)return legacy;
  const raw=Deno.env.get("SUPABASE_SECRET_KEYS");
  if(raw){try{const keys=JSON.parse(raw);if(typeof keys.default==="string")return keys.default;}catch{/* fail closed */}}
  throw new Error("Supabase server secret is not configured.");
}
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin");
  if(req.method==="OPTIONS"){const headers=new Headers(cors);if(isAllowedOrigin(origin))headers.set("Access-Control-Allow-Origin",origin);return new Response(null,{status:204,headers});}
  if(req.method!=="POST")return reply(405,{error:"Method not allowed."},origin);
  try{
    const url=Deno.env.get("SUPABASE_URL");if(!url)throw new Error("Supabase URL is not configured.");
    const bearer=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i);
    if(!bearer)return reply(401,{error:"Sign in before submitting a room review."},origin);
    const userClient=createClient(url,publishableKey(),{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:authData,error:authError}=await userClient.auth.getUser(bearer[1]);
    if(authError||!authData.user)return reply(401,{error:"Your session is invalid or expired. Sign in again."},origin);
    const body=await req.json().catch(()=>null);
    const stayId=body?.stayId;
    const report=typeof body?.report==="string"?body.report.trim():"";
    if(typeof stayId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stayId))return reply(400,{error:"A valid stay ID is required."},origin);
    if(!report||report.length>2000)return reply(400,{error:"Describe the damage or missing item in 1 to 2,000 characters."},origin);
    const admin=createClient(url,secretKey(),{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:stay,error:stayError}=await admin.from("reservations").select("id,organization_id,property_id,status").eq("id",stayId).maybeSingle();
    if(stayError)throw stayError;
    if(!stay)return reply(404,{error:"Stay not found."},origin);
    if(stay.status!=="checked_in")return reply(409,{error:"Only an active checked-in stay can be sent for room review."},origin);
    const {data:membership,error:membershipError}=await admin.from("organization_memberships").select("role")
      .eq("organization_id",stay.organization_id).eq("user_id",authData.user.id).eq("status","active").maybeSingle();
    if(membershipError)throw membershipError;
    if(!membership)return reply(403,{error:"You are not authorized for this property."},origin);
    const role=String(membership.role);
    if(role!=="owner"){
      if(!["manager","operations"].includes(role))return reply(403,{error:"Only property management staff can submit room reviews."},origin);
      const {data:assignment,error:assignmentError}=await admin.from("property_staff_assignments").select("id")
        .eq("organization_id",stay.organization_id).eq("property_id",stay.property_id).eq("user_id",authData.user.id).is("revoked_at",null).maybeSingle();
      if(assignmentError)throw assignmentError;
      if(!assignment)return reply(403,{error:"You are not assigned to this property."},origin);
    }
    const {data:existing,error:existingError}=await admin.from("checkout_manager_reviews").select("id,status,created_at")
      .eq("stay_id",stay.id).eq("status","pending").order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(existingError)throw existingError;
    if(existing)return reply(200,{ok:true,review:{id:existing.id,status:existing.status,created_at:existing.created_at},existing:true},origin);
    const {data:review,error:insertError}=await admin.from("checkout_manager_reviews").insert({
      organization_id:stay.organization_id,property_id:stay.property_id,stay_id:stay.id,
      report,created_by:authData.user.id,status:"pending",
    }).select("id,status,created_at").single();
    if(insertError)throw insertError;
    return reply(201,{ok:true,review,existing:false},origin);
  }catch(error){
    console.error("checkout-manager-review failed",error);
    return reply(500,{error:"Unable to submit the room review right now."},origin);
  }
});
