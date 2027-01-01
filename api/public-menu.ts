import { neon } from "@neondatabase/serverless";
const databaseUrl=process.env.DATABASE_URL;
export default async function handler(req:any,res:any){
 res.setHeader("Cache-Control","no-store");
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed."});}
 const token=typeof req.query?.token==="string"?req.query.token:"";
 if(!/^[0-9a-f-]{36}$/i.test(token))return res.status(400).json({error:"Scan a valid table QR code."});
 if(!databaseUrl)return res.status(503).json({error:"Menu is not configured."});
 try{
  const sql=neon(databaseUrl);
  const tables=await sql`SELECT t.id,t.outlet_id,t.table_number,o.name AS outlet_name FROM public.dining_tables t JOIN public.outlets o ON o.id=t.outlet_id WHERE t.qr_token=${token}::uuid AND t.status IN ('available','occupied') LIMIT 1`;
  if(!tables.length)return res.status(404).json({error:"This table QR code is invalid or unavailable. Please ask a waiter for help."});
  const items=await sql`SELECT id,name,category,price::text FROM public.menu_items WHERE outlet_id=${tables[0].outlet_id} AND is_available=true ORDER BY category,name LIMIT 200`;
  return res.status(200).json({table_number:tables[0].table_number,outlet_name:tables[0].outlet_name,items});
 }catch{return res.status(503).json({error:"The menu could not be loaded. Please ask a waiter for help."});}
}