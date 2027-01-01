import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
const jwksUrl=process.env.NEON_AUTH_JWKS_URL, issuer=process.env.NEON_AUTH_ISSUER, databaseUrl=process.env.DATABASE_URL;
const jwks=jwksUrl?createRemoteJWKSet(new URL(jwksUrl)):null;
const clean=(v:unknown,min=1,max=200)=>typeof v==="string"&&v.trim().length>=min&&v.trim().length<=max?v.trim():null;
export default async function handler(req:any,res:any){
 res.setHeader("Cache-Control","no-store");
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed."});}
 const h=req.headers.authorization, token=typeof h==="string"&&h.startsWith("Bearer ")?h.slice(7):"";
 if(!token)return res.status(401).json({error:"Authentication required."});
 if(!jwks||!issuer||!databaseUrl)return res.status(503).json({error:"Service is not configured."});
 let userId:string;
 try{const v=await jwtVerify(token,jwks,{issuer});if(typeof v.payload.sub!=="string"||!v.payload.sub)throw new Error();userId=v.payload.sub;}catch{return res.status(401).json({error:"Session is invalid or expired."});}
 const body=req.body&&typeof req.body==="object"?req.body:{};
 try{
  const selectedWorkspaceId=typeof request.headers["x-workspace-id"]==="string"?request.headers["x-workspace-id"]:"";if(!selectedWorkspaceId)return res.status(400).json({error:"Select an active workspace."});
  const sql=neon(databaseUrl);
  const memberships=await sql`SELECT organisation_id AS scope_id, role FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} LIMIT 2`;
  if(memberships.length!==1)return res.status(memberships.length?409:403).json({error:memberships.length?"Select a workspace before continuing.":"Workspace membership required."});
  if(!["owner","manager","waiter"].includes(memberships[0].role))return res.status(403).json({error:"Your workspace role cannot perform this operation."});
  const scopeId=memberships[0].scope_id;
  
  const outletId=clean(body.outlet_id,36,36),tableId=clean(body.table_id,36,36),items=Array.isArray(body.items)?body.items:[];
  const customerName=clean(body.customer_name,1,120),whatsapp=clean(body.customer_whatsapp,8,20);
  if(!outletId||items.length<1||items.length>80)return res.status(400).json({error:"Choose an outlet and add between 1 and 80 menu items."});
  const list=items.map((x:any)=>({menu_item_id:clean(x?.menu_item_id,36,36),quantity:Number(x?.quantity),special_instructions:clean(x?.special_instructions,0,300)}));
  if(list.some(x=>!x.menu_item_id||!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>100))return res.status(400).json({error:"Each menu item needs a valid positive whole-number quantity."});
  const outlet=await sql`SELECT id FROM public.outlets WHERE id=${outletId} AND organisation_id=${scopeId} LIMIT 1`;
  if(!outlet.length)return res.status(400).json({error:"Choose an outlet in this workspace."});
  if(tableId){const table=await sql`SELECT id FROM public.dining_tables WHERE id=${tableId} AND outlet_id=${outletId} AND status='available' LIMIT 1`;if(!table.length)return res.status(400).json({error:"The table does not belong to this outlet."});}
  const source=tableId?"waiter":"counter";
  const rows=await sql`WITH requested AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(list)}::jsonb) AS x(menu_item_id uuid,quantity integer,special_instructions text)), matched AS (SELECT m.id,m.name,m.price,r.quantity,r.special_instructions FROM requested r JOIN public.menu_items m ON m.id=r.menu_item_id AND m.outlet_id=${outletId} AND m.is_available=true), available_table AS (SELECT id FROM public.dining_tables WHERE id=${tableId} AND outlet_id=${outletId} AND status='available' FOR UPDATE), created AS (INSERT INTO public.restaurant_orders (outlet_id,table_id,source,customer_name,customer_whatsapp,status) SELECT ${outletId},${tableId},${source},${customerName},${whatsapp},'accepted' WHERE (SELECT COUNT(*) FROM matched)=(SELECT COUNT(*) FROM requested) AND (${tableId} IS NULL OR EXISTS(SELECT 1 FROM available_table)) RETURNING id,order_number,status), lines AS (INSERT INTO public.order_items (order_id,menu_item_id,item_name_snapshot,quantity,unit_price,special_instructions) SELECT c.id,m.id,m.name,m.quantity,m.price,m.special_instructions FROM created c CROSS JOIN matched m RETURNING id), table_update AS (UPDATE public.dining_tables SET status='occupied' WHERE id IN (SELECT id FROM available_table) AND EXISTS(SELECT 1 FROM created) RETURNING id), event AS (INSERT INTO public.order_events(order_id,actor_user_id,event_type,details) SELECT id,${userId},'waiter_order_created',jsonb_build_object('source',${source}) FROM created RETURNING id) SELECT id,order_number,status FROM created`;
  if(!rows.length)return res.status(400).json({error:"One or more menu items are unavailable at this outlet."});
  return res.status(201).json({order:rows[0]});
 }catch(error){
  if(error&&typeof error==="object"&&"code" in error&&(error as any).code==="23505")return res.status(409).json({error:"A duplicate or conflicting record already exists."});
  return res.status(503).json({error:"The operation could not be completed. Please check the details and try again."});
 }
}
