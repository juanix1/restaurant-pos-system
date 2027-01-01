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
 const billId=typeof req.body?.bill_id==="string"?req.body.bill_id:"",amount=Number(req.body?.amount);
 if(!/^[0-9a-f-]{36}$/i.test(billId)||!Number.isFinite(amount)||amount<=0||amount>100000000)return res.status(400).json({error:"Choose a bill and enter a positive cash amount."});
 try{
  const selectedWorkspaceId=typeof request.headers["x-workspace-id"]==="string"?request.headers["x-workspace-id"]:"";if(!selectedWorkspaceId)return res.status(400).json({error:"Select an active workspace."});
  const sql=neon(databaseUrl),m=await sql`SELECT organisation_id,role FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} LIMIT 2`;
  if(m.length!==1)return res.status(m.length?409:403).json({error:m.length?"Select an organisation before recording payment.":"Organisation membership required."});
  if(!["owner","manager","cashier"].includes(m[0].role))return res.status(403).json({error:"Your role cannot confirm cash payments."});
  const rows=await sql`WITH bill_lock AS MATERIALIZED (SELECT b.id,b.total,b.status,b.table_id FROM public.bills b JOIN public.outlets x ON x.id=b.outlet_id WHERE b.id=${billId} AND x.organisation_id=${m[0].organisation_id} AND b.status IN ('open','partially_paid') FOR UPDATE OF b), paid AS (SELECT COALESCE(SUM(p.amount),0)::numeric AS amount FROM public.bill_payments p JOIN bill_lock b ON b.id=p.bill_id WHERE p.status='confirmed'), inserted AS (INSERT INTO public.bill_payments(bill_id,method,amount,status,confirmed_by) SELECT b.id,'cash',${amount},'confirmed',${userId} FROM bill_lock b CROSS JOIN paid p WHERE ${amount}<=b.total-p.amount RETURNING id,bill_id,amount,status), updated AS (UPDATE public.bills b SET status=CASE WHEN p.amount+i.amount>=b.total THEN 'paid' ELSE 'partially_paid' END FROM inserted i,paid p WHERE b.id=i.bill_id RETURNING b.id,b.status,b.table_id), orders AS (UPDATE public.restaurant_orders o SET status=CASE WHEN u.status='paid' THEN 'paid' ELSE 'partially_paid' END FROM updated u JOIN public.bill_orders bo ON bo.bill_id=u.id WHERE o.id=bo.order_id RETURNING o.id,o.status), table_update AS (UPDATE public.dining_tables t SET status='cleaning' FROM updated u WHERE t.id=u.table_id AND u.status='paid' RETURNING t.id) SELECT u.id,u.status,i.amount::text FROM updated u JOIN inserted i ON i.bill_id=u.id`;
  if(!rows.length)return res.status(409).json({error:"Payment exceeds the remaining balance, or the bill is not open."});
  return res.status(200).json({bill:rows[0],message:"Cash payment confirmed by an authorised staff member."});
 }catch{return res.status(503).json({error:"Cash payment could not be recorded. Please try again."});}
}