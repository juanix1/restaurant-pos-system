import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
const jwksUrl=process.env.NEON_AUTH_JWKS_URL,issuer=process.env.NEON_AUTH_ISSUER,databaseUrl=process.env.DATABASE_URL;
const jwks=jwksUrl?createRemoteJWKSet(new URL(jwksUrl)):null;
export default async function handler(req:any,res:any){
 res.setHeader("Cache-Control","no-store");
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed."});}
 const h=req.headers.authorization,token=typeof h==="string"&&h.startsWith("Bearer ")?h.slice(7):"";
 if(!token)return res.status(401).json({error:"Authentication required."});
 if(!jwks||!issuer||!databaseUrl)return res.status(503).json({error:"Service is not configured."});
 let userId:string;try{const v=await jwtVerify(token,jwks,{issuer});if(typeof v.payload.sub!=="string"||!v.payload.sub)throw 0;userId=v.payload.sub;}catch{return res.status(401).json({error:"Session is invalid or expired."});}
 const billId=typeof req.query?.bill_id==="string"?req.query.bill_id:"";
 if(!/^[0-9a-f-]{36}$/i.test(billId))return res.status(400).json({error:"Choose a valid bill."});
 try{
  const selectedWorkspaceId=typeof request.headers["x-workspace-id"]==="string"?request.headers["x-workspace-id"]:"";if(!selectedWorkspaceId)return res.status(400).json({error:"Select an active workspace."});
  const sql=neon(databaseUrl),m=await sql`SELECT organisation_id FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} LIMIT 2`;
  if(m.length!==1)return res.status(m.length?409:403).json({error:m.length?"Select an organisation before viewing receipts.":"Organisation membership required."});
  const bills=await sql`SELECT b.id,b.status,b.subtotal::text,b.tax_total::text,b.service_charge::text,b.total::text,b.created_at::text,o.name AS outlet_name,COALESCE(t.table_number::text,'Off-table') AS table_label FROM public.bills b JOIN public.outlets o ON o.id=b.outlet_id LEFT JOIN public.dining_tables t ON t.id=b.table_id WHERE b.id=${billId} AND o.organisation_id=${m[0].organisation_id}`;
  if(!bills.length)return res.status(404).json({error:"Receipt not found in this workspace."});
  const lines=await sql`SELECT ri.order_number::text,oi.item_name_snapshot AS item_name,SUM(oi.quantity)::int AS quantity,oi.unit_price::text, SUM(oi.quantity*oi.unit_price)::text AS line_total FROM public.bill_orders bo JOIN public.restaurant_orders ri ON ri.id=bo.order_id JOIN public.order_items oi ON oi.order_id=ri.id WHERE bo.bill_id=${billId} AND oi.kitchen_status<>'voided' GROUP BY ri.order_number,oi.item_name_snapshot,oi.unit_price ORDER BY ri.order_number,oi.item_name_snapshot`;
  const payments=await sql`SELECT method,amount::text,provider_reference,created_at::text FROM public.bill_payments WHERE bill_id=${billId} AND status='confirmed' ORDER BY created_at`;
  const b=bills[0];
  return res.status(200).json({receipt:{...b,lines,payments,balance:(Number(b.total)-payments.reduce((s:any,p:any)=>s+Number(p.amount),0)).toFixed(2)}});
 }catch{return res.status(503).json({error:"Receipt could not be loaded. Please try again."});}
}