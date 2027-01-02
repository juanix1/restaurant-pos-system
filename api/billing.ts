import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwksUrl=process.env.NEON_AUTH_JWKS_URL, issuer=process.env.NEON_AUTH_ISSUER, databaseUrl=process.env.DATABASE_URL;
const jwks=jwksUrl?createRemoteJWKSet(new URL(jwksUrl)):null;
const clean=(value:unknown,min=1,max=200)=>typeof value==="string"&&value.trim().length>=min&&value.trim().length<=max?value.trim():null;
const digits=(value:unknown)=>typeof value==="string"?value.replace(/[^0-9]/g,""):"";
const normaliseKenyanPhone=(value:unknown)=>{
  let phone=digits(value);
  if(phone.startsWith("0"))phone="254"+phone.slice(1);
  if(phone.startsWith("7")||phone.startsWith("1"))phone="254"+phone;
  return /^254[17][0-9]{8}$/.test(phone)?phone:null;
};
async function sendWhatsAppReceipt(sql:any,billId:string){
  const details=await sql`SELECT b.id,b.total::text,b.status,o.name AS outlet_name,COALESCE(t.table_number::text,'Counter') AS table_label,(SELECT ro.customer_whatsapp FROM public.bill_orders bo JOIN public.restaurant_orders ro ON ro.id=bo.order_id WHERE bo.bill_id=b.id AND ro.customer_whatsapp IS NOT NULL AND ro.customer_whatsapp<>'' ORDER BY ro.created_at DESC LIMIT 1) AS phone FROM public.bills b JOIN public.outlets o ON o.id=b.outlet_id LEFT JOIN public.dining_tables t ON t.id=b.table_id WHERE b.id=${billId} LIMIT 1`;
  if(!details.length||details[0].status!=="paid")return {status:"not-ready"};
  const phone=normaliseKenyanPhone(details[0].phone);
  if(!phone)return {status:"no-customer-number"};
  const existing=await sql`SELECT id,status FROM public.whatsapp_receipts WHERE bill_id=${billId} ORDER BY created_at DESC LIMIT 1`;
  if(existing.length&&["sent","delivered"].includes(existing[0].status))return {status:"already-sent"};
  const receiptId=existing.length?existing[0].id:(await sql`INSERT INTO public.whatsapp_receipts(bill_id,phone_e164,status) VALUES(${billId},${"+"+phone},'queued') RETURNING id`)[0].id;
  if(existing.length)await sql`UPDATE public.whatsapp_receipts SET status='queued',phone_e164=${"+"+phone},last_error=NULL WHERE id=${receiptId}`;
  const token=process.env.WHATSAPP_ACCESS_TOKEN,phoneId=process.env.WHATSAPP_PHONE_NUMBER_ID;
  if(!token||!phoneId){
    await sql`UPDATE public.whatsapp_receipts SET last_error='WhatsApp Business credentials are not configured.' WHERE id=${receiptId}`;
    return {status:"queued",reason:"WhatsApp Business credentials are not configured."};
  }
  try{
    const lines=await sql`SELECT oi.item_name_snapshot AS name,SUM(oi.quantity)::int AS quantity,oi.unit_price::text AS unit_price FROM public.bill_orders bo JOIN public.order_items oi ON oi.order_id=bo.order_id WHERE bo.bill_id=${billId} AND oi.kitchen_status<>'voided' GROUP BY oi.item_name_snapshot,oi.unit_price ORDER BY oi.item_name_snapshot LIMIT 30`;
    const payments=await sql`SELECT COALESCE(SUM(amount),0)::text AS paid FROM public.bill_payments WHERE bill_id=${billId} AND status='confirmed'`;
    const paid=Number(payments[0]?.paid??0),total=Number(details[0].total);
    const itemText=lines.map((line:any)=>line.name+" x"+line.quantity+" — KES "+(Number(line.unit_price)*Number(line.quantity)).toLocaleString("en-KE")).join("\n");
    const body=("Thank you for dining at "+details[0].outlet_name+".\nBill: "+String(billId).slice(0,8)+" · "+details[0].table_label+"\n"+itemText+"\nTotal: KES "+total.toLocaleString("en-KE")+"\nPaid: KES "+paid.toLocaleString("en-KE")+"\nBalance: KES "+Math.max(0,total-paid).toLocaleString("en-KE")+"\nStatus: "+details[0].status.toUpperCase()).slice(0,4000);
    const version=(process.env.WHATSAPP_GRAPH_API_VERSION||"v21.0").startsWith("v")?(process.env.WHATSAPP_GRAPH_API_VERSION||"v21.0"):"v"+process.env.WHATSAPP_GRAPH_API_VERSION;
    const response=await fetch("https://graph.facebook.com/"+version+"/"+phoneId+"/messages",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"text",text:{preview_url:false,body}})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(String(payload?.error?.message||"WhatsApp provider rejected the receipt."));
    const messageId=payload?.messages?.[0]?.id??null;
    await sql`UPDATE public.whatsapp_receipts SET status='sent',provider_message_id=${messageId},sent_at=now(),last_error=NULL WHERE id=${receiptId}`;
    return {status:"sent"};
  }catch(error){
    const message=error instanceof Error?error.message:"WhatsApp receipt delivery failed.";
    await sql`UPDATE public.whatsapp_receipts SET status='failed',last_error=${message.slice(0,500)} WHERE id=${receiptId}`;
    return {status:"failed",reason:"WhatsApp receipt delivery failed."};
  }
}
function mpesaMetadata(items:any[],name:string){
  const item=Array.isArray(items)?items.find((entry:any)=>entry?.Name===name):undefined;
  return item?.Value??null;
}
async function handleMpesaCallback(req:any,res:any,sql:any){
  const callback=req.body?.Body?.stkCallback;
  const checkoutId=clean(callback?.CheckoutRequestID,5,120),merchantId=clean(callback?.MerchantRequestID,5,120);
  if(!checkoutId||!merchantId)return res.status(400).json({ResultCode:1,ResultDesc:"Invalid callback identifiers."});
  const resultCode=Number(callback?.ResultCode);
  const items=callback?.CallbackMetadata?.Item??[];
  const amount=Number(mpesaMetadata(items,"Amount"));
  const receipt=clean(mpesaMetadata(items,"MpesaReceiptNumber"),5,40);
  const phone=digits(String(mpesaMetadata(items,"PhoneNumber")??""));
  const rawDate=String(mpesaMetadata(items,"TransactionDate")??"");
  const transactionDate=/^[0-9]{14}$/.test(rawDate)?rawDate.slice(0,4)+"-"+rawDate.slice(4,6)+"-"+rawDate.slice(6,8)+"T"+rawDate.slice(8,10)+":"+rawDate.slice(10,12)+":"+rawDate.slice(12,14)+"+03:00":null;
  const validSuccess=resultCode===0&&Number.isInteger(amount)&&amount>0&&!!receipt&&/^254[17][0-9]{8}$/.test(phone);
  const rows=await sql`WITH updated_payment AS (UPDATE public.bill_payments p SET status=CASE WHEN ${validSuccess} AND p.amount=${Number.isFinite(amount)?amount:0} AND regexp_replace(COALESCE(p.phone_number,''),'[^0-9]','','g')=${phone} THEN 'confirmed' ELSE 'failed' END,provider_reference=${receipt},mpesa_receipt_number=${receipt},transaction_date=${transactionDate},callback_payload=${JSON.stringify(callback)}::jsonb WHERE p.checkout_request_id=${checkoutId} AND p.merchant_request_id=${merchantId} AND p.method='mpesa' AND p.status='pending' RETURNING p.id,p.bill_id,p.status), totals AS (SELECT b.id,b.total,b.table_id,COALESCE(SUM(p.amount) FILTER(WHERE p.status='confirmed'),0)::numeric AS paid FROM public.bills b JOIN updated_payment up ON up.bill_id=b.id LEFT JOIN public.bill_payments p ON p.bill_id=b.id GROUP BY b.id), updated_bill AS (UPDATE public.bills b SET status=CASE WHEN totals.paid>=b.total THEN 'paid' ELSE 'partially_paid' END FROM totals WHERE b.id=totals.id AND totals.paid>0 RETURNING b.id,b.status,b.table_id), updated_orders AS (UPDATE public.restaurant_orders o SET status=CASE WHEN ub.status='paid' THEN 'paid' ELSE 'partially_paid' END FROM updated_bill ub JOIN public.bill_orders bo ON bo.bill_id=ub.id WHERE o.id=bo.order_id RETURNING o.id), table_update AS (UPDATE public.dining_tables t SET status='cleaning' FROM updated_bill ub WHERE t.id=ub.table_id AND ub.status='paid' RETURNING t.id) SELECT up.id,up.bill_id,up.status,ub.status AS bill_status FROM updated_payment up LEFT JOIN updated_bill ub ON ub.id=up.bill_id`;
  if(!rows.length)return res.status(200).json({ResultCode:0,ResultDesc:"Callback acknowledged; no pending payment matched."});
  if(rows[0].status==="confirmed"&&rows[0].bill_status==="paid")await sendWhatsAppReceipt(sql,rows[0].bill_id);
  return res.status(200).json({ResultCode:0,ResultDesc:"Callback processed."});
}
export default async function handler(req:any,res:any){
  res.setHeader("Cache-Control","no-store");
  const action=String(req.query?.action||"");
  if(action==="mpesa-callback"){
    if(!process.env.MPESA_CALLBACK_TOKEN||String(req.query?.token||"")!==process.env.MPESA_CALLBACK_TOKEN)return res.status(401).json({ResultCode:1,ResultDesc:"Unauthorised callback."});
    if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({ResultCode:1,ResultDesc:"Method not allowed."});}
    if(!databaseUrl)return res.status(503).json({ResultCode:1,ResultDesc:"Service is not configured."});
    try{return await handleMpesaCallback(req,res,neon(databaseUrl));}catch{return res.status(500).json({ResultCode:1,ResultDesc:"Callback processing failed."});}
  }
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed."});}
  const header=req.headers.authorization,token=typeof header==="string"&&header.startsWith("Bearer ")?header.slice(7):"";
  if(!token)return res.status(401).json({error:"Authentication required."});
  if(!jwks||!issuer||!databaseUrl)return res.status(503).json({error:"Service is not configured."});
  let userId:string;
  try{const verified=await jwtVerify(token,jwks,{issuer});if(typeof verified.payload.sub!=="string"||!verified.payload.sub)throw new Error("Missing subject");userId=verified.payload.sub;}catch{return res.status(401).json({error:"Session is invalid or expired."});}
  const selectedWorkspaceId=typeof req.headers["x-workspace-id"]==="string"?req.headers["x-workspace-id"]:"";
  if(!selectedWorkspaceId)return res.status(400).json({error:"Select an active workspace."});
  const sql=neon(databaseUrl);
  try{
    const memberships=await sql`SELECT organisation_id,role FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} LIMIT 2`;
    if(memberships.length!==1)return res.status(memberships.length?409:403).json({error:memberships.length?"Select an organisation before billing.":"Organisation membership required."});
    const role=memberships[0].role;
    if(!["owner","manager","cashier"].includes(role))return res.status(403).json({error:"Your role cannot manage bills or payments."});
    if(action==="retry-whatsapp"){
      const billId=typeof req.body?.bill_id==="string"?req.body.bill_id:"";
      if(!/^[0-9a-f-]{36}$/i.test(billId))return res.status(400).json({error:"Choose a valid paid bill."});
      const owned=await sql`SELECT b.id FROM public.bills b JOIN public.outlets o ON o.id=b.outlet_id WHERE b.id=${billId} AND o.organisation_id=${memberships[0].organisation_id} AND b.status='paid' LIMIT 1`;
      if(!owned.length)return res.status(404).json({error:"Paid bill not found in this workspace."});
      const whatsapp=await sendWhatsAppReceipt(sql,billId);
      return res.status(200).json({whatsapp});
    }
    if(action==="create-bill"){
      const orderId=typeof req.body?.order_id==="string"?req.body.order_id:"";
      if(!/^[0-9a-f-]{36}$/i.test(orderId))return res.status(400).json({error:"Choose a valid served order."});
      const rows=await sql`WITH target AS MATERIALIZED (SELECT o.id,o.outlet_id,o.table_id,o.order_number FROM public.restaurant_orders o JOIN public.outlets x ON x.id=o.outlet_id WHERE o.id=${orderId} AND x.organisation_id=${memberships[0].organisation_id} AND o.status='served' AND NOT EXISTS(SELECT 1 FROM public.bill_orders bo WHERE bo.order_id=o.id) FOR UPDATE OF o), totals AS (SELECT t.id,t.outlet_id,t.table_id,t.order_number,COALESCE(SUM(i.quantity*i.unit_price),0)::numeric AS subtotal FROM target t JOIN public.order_items i ON i.order_id=t.id GROUP BY t.id,t.outlet_id,t.table_id,t.order_number HAVING COUNT(i.id)>0), created AS (INSERT INTO public.bills(outlet_id,table_id,status,subtotal,tax_total,service_charge,total) SELECT outlet_id,table_id,'open',subtotal,0,0,subtotal FROM totals RETURNING id,outlet_id,table_id,total), linked AS (INSERT INTO public.bill_orders(bill_id,order_id) SELECT c.id,t.id FROM created c CROSS JOIN target t RETURNING bill_id), table_state AS (UPDATE public.dining_tables dt SET status='awaiting_payment' FROM created c WHERE dt.id=c.table_id RETURNING dt.id) SELECT c.id,c.total::text,t.order_number FROM created c JOIN target t ON true`;
      if(!rows.length)return res.status(409).json({error:"Only an unbilled served order with at least one item can be billed."});
      return res.status(201).json({bill:rows[0]});
    }
    if(action==="cash-payment"){
      const billId=typeof req.body?.bill_id==="string"?req.body.bill_id:"",amount=Number(req.body?.amount);
      if(!/^[0-9a-f-]{36}$/i.test(billId)||!Number.isFinite(amount)||amount<=0||amount>100000000)return res.status(400).json({error:"Choose a bill and enter a positive cash amount."});
      const rows=await sql`WITH bill_lock AS MATERIALIZED (SELECT b.id,b.total,b.status,b.table_id FROM public.bills b JOIN public.outlets x ON x.id=b.outlet_id WHERE b.id=${billId} AND x.organisation_id=${memberships[0].organisation_id} AND b.status IN ('open','partially_paid') FOR UPDATE OF b), reserved AS (SELECT COALESCE(SUM(p.amount) FILTER(WHERE p.status IN ('confirmed','pending')),0)::numeric AS amount FROM public.bill_payments p WHERE p.bill_id=${billId}), paid AS (SELECT COALESCE(SUM(p.amount) FILTER(WHERE p.status='confirmed'),0)::numeric AS amount FROM public.bill_payments p WHERE p.bill_id=${billId}), inserted AS (INSERT INTO public.bill_payments(bill_id,method,amount,status,confirmed_by) SELECT b.id,'cash',${amount},'confirmed',${userId} FROM bill_lock b CROSS JOIN reserved r WHERE ${amount}<=b.total-r.amount RETURNING id,bill_id,amount,status), updated AS (UPDATE public.bills b SET status=CASE WHEN p.amount+i.amount>=b.total THEN 'paid' ELSE 'partially_paid' END FROM inserted i,paid p WHERE b.id=i.bill_id RETURNING b.id,b.status,b.table_id), orders AS (UPDATE public.restaurant_orders o SET status=CASE WHEN u.status='paid' THEN 'paid' ELSE 'partially_paid' END FROM updated u JOIN public.bill_orders bo ON bo.bill_id=u.id WHERE o.id=bo.order_id RETURNING o.id,o.status), table_update AS (UPDATE public.dining_tables t SET status='cleaning' FROM updated u WHERE t.id=u.table_id AND u.status='paid' RETURNING t.id) SELECT u.id,u.status,i.amount::text FROM updated u JOIN inserted i ON i.bill_id=u.id`;
      if(!rows.length)return res.status(409).json({error:"Payment exceeds the available balance, or the bill is not open."});
      const whatsapp=rows[0].status==="paid"?await sendWhatsAppReceipt(sql,billId):{status:"not-ready"};
      return res.status(200).json({bill:rows[0],whatsapp,message:"Cash payment confirmed by an authorised staff member."});
    }
    if(action==="mpesa-stk"){
      const billId=typeof req.body?.bill_id==="string"?req.body.bill_id:"";
      const phone=normaliseKenyanPhone(req.body?.phone_number);
      if(!/^[0-9a-f-]{36}$/i.test(billId)||!phone)return res.status(400).json({error:"Choose a bill and enter a valid Kenyan M-Pesa number."});
      const consumerKey=process.env.MPESA_CONSUMER_KEY,consumerSecret=process.env.MPESA_CONSUMER_SECRET,shortcode=process.env.MPESA_SHORTCODE,passkey=process.env.MPESA_PASSKEY,callbackUrl=process.env.MPESA_CALLBACK_URL;
      if(!consumerKey||!consumerSecret||!shortcode||!passkey||!callbackUrl)return res.status(503).json({error:"M-Pesa is not configured yet. Cash payment is still available."});
      if(!callbackUrl.startsWith("https://"))return res.status(503).json({error:"The M-Pesa callback URL must use HTTPS."});
      const amount=Number(req.body?.amount);
      if(!Number.isInteger(amount)||amount<=0||amount>100000000)return res.status(400).json({error:"Enter a whole-number amount in KES."});
      const pending=await sql`WITH bill_lock AS MATERIALIZED (SELECT b.id,b.total FROM public.bills b JOIN public.outlets o ON o.id=b.outlet_id WHERE b.id=${billId} AND o.organisation_id=${memberships[0].organisation_id} AND b.status IN ('open','partially_paid') FOR UPDATE OF b), reserved AS (SELECT COALESCE(SUM(p.amount) FILTER(WHERE p.status IN ('confirmed','pending')),0)::numeric AS amount FROM public.bill_payments p WHERE p.bill_id=${billId}), inserted AS (INSERT INTO public.bill_payments(bill_id,method,amount,status,confirmed_by,phone_number) SELECT b.id,'mpesa',${amount},'pending',${userId},${phone} FROM bill_lock b CROSS JOIN reserved r WHERE ${amount}<=b.total-r.amount RETURNING id) SELECT id FROM inserted`;
      if(!pending.length)return res.status(409).json({error:"That amount exceeds the remaining balance, or the bill is not open."});
      const paymentId=pending[0].id;
      const environment=process.env.MPESA_ENVIRONMENT==="production"?"https://api.safaricom.co.ke":"https://sandbox.safaricom.co.ke";
      try{
        const basic=Buffer.from(consumerKey+":"+consumerSecret).toString("base64");
        const authResponse=await fetch(environment+"/oauth/v1/generate?grant_type=client_credentials",{headers:{Authorization:"Basic "+basic}});
        const authPayload=await authResponse.json().catch(()=>({}));
        if(!authResponse.ok||!authPayload.access_token)throw new Error("M-Pesa authentication failed.");
        const timestamp=new Date(Date.now()+3*60*60*1000).toISOString().replace(/[-:TZ.]/g,"").slice(0,14);
        const password=Buffer.from(shortcode+passkey+timestamp).toString("base64");
        const pushResponse=await fetch(environment+"/mpesa/stkpush/v1/processrequest",{method:"POST",headers:{Authorization:"Bearer "+authPayload.access_token,"Content-Type":"application/json"},body:JSON.stringify({BusinessShortCode:shortcode,Password:password,Timestamp:timestamp,TransactionType:process.env.MPESA_TRANSACTION_TYPE||"CustomerPayBillOnline",Amount:amount,PartyA:phone,PartyB:shortcode,PhoneNumber:phone,CallBackURL:callbackUrl,AccountReference:"BILL-"+billId.slice(0,8),TransactionDesc:"Restaurant bill "+billId.slice(0,8)})});
        const pushPayload=await pushResponse.json().catch(()=>({}));
        if(!pushResponse.ok||String(pushPayload.ResponseCode??"")!=="0")throw new Error(String(pushPayload.errorMessage||pushPayload.ResponseDescription||"M-Pesa could not start the payment."));
        await sql`UPDATE public.bill_payments SET checkout_request_id=${pushPayload.CheckoutRequestID},merchant_request_id=${pushPayload.MerchantRequestID},provider_reference=${pushPayload.CheckoutRequestID} WHERE id=${paymentId} AND status='pending'`;
        return res.status(202).json({payment:{id:paymentId,status:"pending",checkout_request_id:pushPayload.CheckoutRequestID},message:pushPayload.CustomerMessage||"Check your phone and enter your M-Pesa PIN to complete payment."});
      }catch(error){
        await sql`UPDATE public.bill_payments SET status='failed',provider_reference=NULL WHERE id=${paymentId} AND status='pending'`;
        return res.status(502).json({error:error instanceof Error?error.message:"M-Pesa request failed."});
      }
    }
    return res.status(400).json({error:"Unknown billing action."});
  }catch(error){
    console.error("Restaurant billing request failed",error);
    return res.status(503).json({error:"The billing operation could not be completed. Please try again."});
  }
}
