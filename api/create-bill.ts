import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
const jwksUrl=process.env.NEON_AUTH_JWKS_URL,issuer=process.env.NEON_AUTH_ISSUER,databaseUrl=process.env.DATABASE_URL;
const jwks=jwksUrl?createRemoteJWKSet(new URL(jwksUrl)):null;
export default async function handler(req:any,res:any){
 res.setHeader("Cache-Control","no-store");
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed."});}
 const h=req.headers.authorization,token=typeof h==="string"&&h.startsWith("Bearer ")?h.slice(7):"";
 if(!token)return res.status(401).json({error:"Authentication required."});
 if(!jwks||!issuer||!databaseUrl)return res.status(503).json({error:"Service is not configured."});
 let userId:string;try{const v=await jwtVerify(token,jwks,{issuer});if(typeof v.payload.sub!=="string"||!v.payload.sub)throw 0;userId=v.payload.sub;}catch{return res.status(401).json({error:"Session is invalid or expired."});}
 const orderId=typeof req.body?.order_id==="string"?req.body.order_id:"";
 if(!/^[0-9a-f-]{36}$/i.test(orderId))return res.status(400).json({error:"Choose a valid served order."});
 try{
  const selectedWorkspaceId=typeof request.headers["x-workspace-id"]==="string"?request.headers["x-workspace-id"]:"";if(!selectedWorkspaceId)return res.status(400).json({error:"Select an active workspace."});
  const sql=neon(databaseUrl),m=await sql`SELECT organisation_id,role FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} LIMIT 2`;
  if(m.length!==1)return res.status(m.length?409:403).json({error:m.length?"Select an organisation before billing.":"Organisation membership required."});
  if(!["owner","manager","cashier"].includes(m[0].role))return res.status(403).json({error:"Your role cannot create bills."});
  const rows=await sql`WITH target AS MATERIALIZED (SELECT o.id,o.outlet_id,o.table_id,o.order_number FROM public.restaurant_orders o JOIN public.outlets x ON x.id=o.outlet_id WHERE o.id=${orderId} AND x.organisation_id=${m[0].organisation_id} AND o.status='served' AND NOT EXISTS(SELECT 1 FROM public.bill_orders bo WHERE bo.order_id=o.id) FOR UPDATE OF o), totals AS (SELECT t.id,t.outlet_id,t.table_id,t.order_number,COALESCE(SUM(i.quantity*i.unit_price),0)::numeric AS subtotal FROM target t JOIN public.order_items i ON i.order_id=t.id GROUP BY t.id,t.outlet_id,t.table_id,t.order_number HAVING COUNT(i.id)>0), created AS (INSERT INTO public.bills(outlet_id,table_id,status,subtotal,tax_total,service_charge,total) SELECT outlet_id,table_id,'open',subtotal,0,0,subtotal FROM totals RETURNING id,outlet_id,table_id,total), linked AS (INSERT INTO public.bill_orders(bill_id,order_id) SELECT c.id,t.id FROM created c CROSS JOIN target t RETURNING bill_id), table_state AS (UPDATE public.dining_tables dt SET status='awaiting_payment' FROM created c WHERE dt.id=c.table_id RETURNING dt.id) SELECT c.id,c.total::text,t.order_number FROM created c JOIN target t ON true`;
  if(!rows.length)return res.status(409).json({error:"Only an unbilled served order with at least one item can be billed."});
  return res.status(201).json({bill:rows[0]});
 }catch{return res.status(503).json({error:"Bill could not be created. Please try again."});}
}