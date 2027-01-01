import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
const jwksUrl=process.env.NEON_AUTH_JWKS_URL,issuer=process.env.NEON_AUTH_ISSUER,databaseUrl=process.env.DATABASE_URL;
const jwks=jwksUrl?createRemoteJWKSet(new URL(jwksUrl)):null;
const transitions:Record<string,{from:string;roles:string[]}>={
 accepted:{from:"submitted",roles:["owner","manager","waiter"]},
 preparing:{from:"accepted",roles:["owner","manager","kitchen"]},
 ready:{from:"preparing",roles:["owner","manager","kitchen"]},
 served:{from:"ready",roles:["owner","manager","waiter"]}
};
export default async function handler(req:any,res:any){
 res.setHeader("Cache-Control","no-store");
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed."});}
 const h=req.headers.authorization,token=typeof h==="string"&&h.startsWith("Bearer ")?h.slice(7):"";
 if(!token)return res.status(401).json({error:"Authentication required."});
 if(!jwks||!issuer||!databaseUrl)return res.status(503).json({error:"Service is not configured."});
 let userId:string;try{const v=await jwtVerify(token,jwks,{issuer});if(typeof v.payload.sub!=="string"||!v.payload.sub)throw 0;userId=v.payload.sub;}catch{return res.status(401).json({error:"Session is invalid or expired."});}
 const id=typeof req.body?.order_id==="string"?req.body.order_id:"",next=typeof req.body?.status==="string"?req.body.status:"",step=transitions[next];
 if(!/^[0-9a-f-]{36}$/i.test(id)||!step)return res.status(400).json({error:"Choose a valid order and next workflow status."});
 try{
  const selectedWorkspaceId=typeof request.headers["x-workspace-id"]==="string"?request.headers["x-workspace-id"]:"";if(!selectedWorkspaceId)return res.status(400).json({error:"Select an active workspace."});
  const sql=neon(databaseUrl),m=await sql`SELECT organisation_id,role FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} LIMIT 2`;
  if(m.length!==1)return res.status(m.length?409:403).json({error:m.length?"Select a workspace before updating orders.":"Workspace membership required."});
  if(!step.roles.includes(m[0].role))return res.status(403).json({error:"Your role cannot perform this order transition."});
  const rows=await sql`WITH target AS (SELECT o.id,o.status FROM public.restaurant_orders o JOIN public.outlets u ON u.id=o.outlet_id WHERE o.id=${id} AND u.organisation_id=${m[0].organisation_id} FOR UPDATE OF o), changed AS (UPDATE public.restaurant_orders o SET status=${next} FROM target t WHERE o.id=t.id AND t.status=${step.from} RETURNING o.id,o.order_number,o.status,t.status AS previous_status), event AS (INSERT INTO public.order_events(order_id,actor_user_id,event_type,details) SELECT id,${userId},'status_changed',jsonb_build_object('from',previous_status,'to',status) FROM changed RETURNING id) SELECT id,order_number,status FROM changed`;
  if(!rows.length){const found=await sql`SELECT o.status FROM public.restaurant_orders o JOIN public.outlets u ON u.id=o.outlet_id WHERE o.id=${id} AND u.organisation_id=${m[0].organisation_id}`;if(!found.length)return res.status(404).json({error:"Order not found in this workspace."});if(found[0].status===next)return res.status(200).json({order:{id,status:next},unchanged:true});return res.status(409).json({error:"This order is not in the expected previous state. Refresh the order queue."});}
  return res.status(200).json({order:rows[0]});
 }catch{return res.status(503).json({error:"Order status could not be updated. Please try again."});}
}