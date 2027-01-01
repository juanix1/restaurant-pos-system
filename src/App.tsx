import { useEffect, useState, type FormEvent, type CSSProperties } from "react";
import { authClient } from "./platform/neon-auth";
const p={"repo":"restaurant-pos-system","brand":"Serviceflow","tag":"HOSPITALITY OPERATIONS","accent":"#b65b3b","bg":"#f5f1eb","nav":["Floor","Orders","Kitchen","Menu","Bills","Reports"],"headline":"A calm command centre for every service.","metrics":[["Open tables","12","4 awaiting service"],["Kitchen queue","8","2 ready to serve"],["Today’s covers","96","+9 from yesterday"],["Unsettled bills","3","KES 8,450 outstanding"]],"records":[["T-04","2 guests · QR menu","KES 2,300","Preparing"],["T-08","4 guests · Waiter","KES 5,600","Ready"],["T-11","3 guests · QR menu","KES 1,850","Awaiting waiter"]]} as const;
export default function App(){
 const [qrToken]=useState(()=>new URLSearchParams(window.location.search).get("table"));
 const {data:session,isPending}=authClient.useSession();
 const [workspaceLoading,setWorkspaceLoading]=useState(true);
 const [workspaceAccess,setWorkspaceAccess]=useState(false);
 const [workspaceMessage,setWorkspaceMessage]=useState("Checking your workspace access…");
 const [workspaceName,setWorkspaceName]=useState("");
 const [workspaceBusy,setWorkspaceBusy]=useState(false);
 const [overview,setOverview]=useState<{metrics:string[][];records:string[][];outlets?:{id:string;name:string;code:string}[];tables?:{id:string;outlet_id:string;table_number:string;qr_token:string;status:string;outlet_name:string}[];menuItems?:{id:string;outlet_id:string;name:string;category:string;price:string|number}[];activeOrders?:{id:string;order_number:string;table_label:string;source:string;status:string;created_at:string}[];billableOrders?:{id:string;order_number:string;table_label:string}[];openBills?:{id:string;table_label:string;total:string;paid:string;outstanding:string}[];recentBills?:{id:string;status:string;total:string;table_label:string;created_at:string}[]}|null>(null);
 const [overviewStatus,setOverviewStatus]=useState<"loading"|"ready"|"error">("loading");
 const [createBusy,setCreateBusy]=useState(false);
 const [receipt,setReceipt]=useState<any>(null);
 const [createMessage,setCreateMessage]=useState("");
 useEffect(()=>{
  let cancelled=false;
  async function checkWorkspace(){
   setWorkspaceLoading(true);setWorkspaceAccess(false);
   if(!session?.user){setWorkspaceLoading(false);setWorkspaceAccess(false);return;}
   try{
    const tokenResult=await authClient.token();
    const token=tokenResult.data?.token;
    if(!token)throw new Error("Could not verify your secure session. Please sign in again.");
    const result=await fetch("/api/me",{headers:{Authorization:"Bearer "+token}});
    const body=await result.json();
    if(!result.ok)throw new Error(body.error||"Workspace access is unavailable.");
    if(!cancelled){setWorkspaceAccess(Array.isArray(body.memberships)&&body.memberships.length>0);setWorkspaceMessage("Workspace access verified.");}
   }catch(error){
    if(!cancelled){setWorkspaceAccess(false);setWorkspaceMessage(error instanceof Error?error.message:"Unable to verify workspace access.");}
   }finally{if(!cancelled)setWorkspaceLoading(false);}
  }
  checkWorkspace();
  return ()=>{cancelled=true;};
 },[session?.user?.id]);
 useEffect(()=>{
  let cancelled=false;
  if(!session?.user||!workspaceAccess){setOverview(null);setOverviewStatus("loading");return;}
  setOverviewStatus("loading");
  async function loadOverview(){
   try{
    const tokenResult=await authClient.token();
    const token=tokenResult.data?.token;
    if(!token)throw new Error("Secure session unavailable.");
    const result=await fetch("/api/overview",{headers:{Authorization:"Bearer "+token}});
    const body=await result.json();
    if(!result.ok)throw new Error(body.error||"Live workspace data is unavailable.");
    if(!cancelled){setOverview({metrics:Array.isArray(body.metrics)?body.metrics:[],records:Array.isArray(body.records)?body.records:[],outlets:Array.isArray(body.outlets)?body.outlets:[],tables:Array.isArray(body.tables)?body.tables:[],menuItems:Array.isArray(body.menuItems)?body.menuItems:[],activeOrders:Array.isArray(body.activeOrders)?body.activeOrders:[],billableOrders:Array.isArray(body.billableOrders)?body.billableOrders:[],openBills:Array.isArray(body.openBills)?body.openBills:[],recentBills:Array.isArray(body.recentBills)?body.recentBills:[]});setOverviewStatus("ready");}
   }catch{
    if(!cancelled){setOverview(null);setOverviewStatus("error");}
   }
  }
  loadOverview();
  return ()=>{cancelled=true;};
 },[workspaceAccess,session?.user?.id]);
 async function createRecord(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const form=e.currentTarget;
  setCreateBusy(true);setCreateMessage("");
  try{
   const tokenResult=await authClient.token();
   const token=tokenResult.data?.token;
   if(!token)throw new Error("Your secure session has expired. Sign in again.");
   const payload:any=Object.fromEntries(new FormData(form).entries());
   let endpoint=payload.kind==="table"?"/api/create-table":"/api/create-record";
   if(payload.kind==="order"){endpoint="/api/create-order";payload.items=[{menu_item_id:payload.menu_item_id,quantity:Number(payload.quantity)}];}
   const result=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(payload)});
   const body=await result.json();
   if(!result.ok)throw new Error(body.error||"The record could not be saved.");
   form.reset();
   setCreateMessage("Saved successfully.");
   try{
    const freshToken=await authClient.token();
    const refreshed=await fetch("/api/overview",{headers:{Authorization:"Bearer "+freshToken.data?.token}});
    if(refreshed.ok){const data=await refreshed.json();setOverview({metrics:Array.isArray(data.metrics)?data.metrics:[],records:Array.isArray(data.records)?data.records:[],outlets:Array.isArray(data.outlets)?data.outlets:[],tables:Array.isArray(data.tables)?data.tables:[],menuItems:Array.isArray(data.menuItems)?data.menuItems:[],activeOrders:Array.isArray(data.activeOrders)?data.activeOrders:[],billableOrders:Array.isArray(data.billableOrders)?data.billableOrders:[],openBills:Array.isArray(data.openBills)?data.openBills:[],recentBills:Array.isArray(data.recentBills)?data.recentBills:[]});setOverviewStatus("ready");}
   }catch{}
  }catch(error){setCreateMessage(error instanceof Error?error.message:"The record could not be saved.");}
  finally{setCreateBusy(false);}
 }
 async function refreshServiceQueue(){setCreateBusy(true);try{const t=await authClient.token();const token=t.data?.token;if(!token)throw new Error("Your secure session has expired. Sign in again.");const r=await fetch("/api/overview",{headers:{Authorization:"Bearer "+token}});const b=await r.json();if(!r.ok)throw new Error(b.error||"Queue refresh failed.");setOverview({metrics:Array.isArray(b.metrics)?b.metrics:[],records:Array.isArray(b.records)?b.records:[],outlets:Array.isArray(b.outlets)?b.outlets:[],tables:Array.isArray(b.tables)?b.tables:[],menuItems:Array.isArray(b.menuItems)?b.menuItems:[],activeOrders:Array.isArray(b.activeOrders)?b.activeOrders:[]});setOverviewStatus("ready");setCreateMessage("Service queue refreshed.");}catch(e){setCreateMessage(e instanceof Error?e.message:"Queue refresh failed.");}finally{setCreateBusy(false);}}
 async function updateOrderStatus(id:string,status:"accepted"|"preparing"|"ready"|"served"){
  setCreateBusy(true);setCreateMessage("");
  try{
   const tokenResult=await authClient.token();const token=tokenResult.data?.token;if(!token)throw new Error("Your secure session has expired. Sign in again.");
   const result=await fetch("/api/update-order-status",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({order_id:id,status})});
   const body=await result.json();if(!result.ok)throw new Error(body.error||"The order could not be updated.");
   const fresh=await authClient.token();const refreshed=await fetch("/api/overview",{headers:{Authorization:"Bearer "+fresh.data?.token}});
   if(refreshed.ok){const data=await refreshed.json();setOverview({metrics:Array.isArray(data.metrics)?data.metrics:[],records:Array.isArray(data.records)?data.records:[],outlets:Array.isArray(data.outlets)?data.outlets:[],tables:Array.isArray(data.tables)?data.tables:[],menuItems:Array.isArray(data.menuItems)?data.menuItems:[],activeOrders:Array.isArray(data.activeOrders)?data.activeOrders:[],billableOrders:Array.isArray(data.billableOrders)?data.billableOrders:[],openBills:Array.isArray(data.openBills)?data.openBills:[]});}
   setCreateMessage("Order moved to "+status+".");
  }catch(error){setCreateMessage(error instanceof Error?error.message:"The order could not be updated.");}
  finally{setCreateBusy(false);}
 }
 async function createBill(orderId:string){setCreateBusy(true);setCreateMessage("");try{const t=await authClient.token();const token=t.data?.token;if(!token)throw new Error("Your secure session has expired. Sign in again.");const r=await fetch("/api/create-bill",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({order_id:orderId})});const b=await r.json();if(!r.ok)throw new Error(b.error||"Bill could not be created.");setCreateMessage("Bill created for order "+b.bill.order_number+".");const fresh=await authClient.token();const q=await fetch("/api/overview",{headers:{Authorization:"Bearer "+fresh.data?.token}});if(q.ok){const d=await q.json();setOverview({metrics:d.metrics??[],records:d.records??[],outlets:d.outlets??[],tables:d.tables??[],menuItems:d.menuItems??[],activeOrders:d.activeOrders??[],billableOrders:d.billableOrders??[],openBills:d.openBills??[],recentBills:d.recentBills??[]});}}catch(e){setCreateMessage(e instanceof Error?e.message:"Bill could not be created.");}finally{setCreateBusy(false);}}
 async function recordCashPayment(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget;setCreateBusy(true);setCreateMessage("");try{const t=await authClient.token();const token=t.data?.token;if(!token)throw new Error("Your secure session has expired. Sign in again.");const payload=Object.fromEntries(new FormData(form).entries());const r=await fetch("/api/record-bill-payment",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(payload)});const b=await r.json();if(!r.ok)throw new Error(b.error||"Cash payment could not be recorded.");setCreateMessage("Cash payment confirmed. Bill status: "+b.bill.status+".");form.reset();const fresh=await authClient.token();const q=await fetch("/api/overview",{headers:{Authorization:"Bearer "+fresh.data?.token}});if(q.ok){const d=await q.json();setOverview({metrics:d.metrics??[],records:d.records??[],outlets:d.outlets??[],tables:d.tables??[],menuItems:d.menuItems??[],activeOrders:d.activeOrders??[],billableOrders:d.billableOrders??[],openBills:d.openBills??[]});}}catch(e){setCreateMessage(e instanceof Error?e.message:"Cash payment could not be recorded.");}finally{setCreateBusy(false);}}
 async function loadReceipt(billId:string){setCreateBusy(true);setCreateMessage("");try{const t=await authClient.token();if(!t.data?.token)throw new Error("Your secure session has expired.");const r=await fetch("/api/receipt?bill_id="+encodeURIComponent(billId),{headers:{Authorization:"Bearer "+t.data.token}});const b=await r.json();if(!r.ok)throw new Error(b.error||"Receipt could not be loaded.");setReceipt(b.receipt);}catch(e){setCreateMessage(e instanceof Error?e.message:"Receipt could not be loaded.");}finally{setCreateBusy(false);}}
 async function createWorkspace(e:FormEvent){
  e.preventDefault();setWorkspaceBusy(true);setWorkspaceMessage("");
  try{
   const tokenResult=await authClient.token();
   const token=tokenResult.data?.token;
   if(!token)throw new Error("Your session could not be verified. Please sign in again.");
   const result=await fetch("/api/create-workspace",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({name:workspaceName})});
   const body=await result.json();
   if(!result.ok)throw new Error(body.error||"Workspace setup failed.");
   setWorkspaceAccess(true);setWorkspaceMessage("Workspace created successfully.");
  }catch(error){setWorkspaceMessage(error instanceof Error?error.message:"Workspace setup failed.");}
  finally{setWorkspaceBusy(false);}
 }

 const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [fullName,setFullName]=useState("");const [mode,setMode]=useState<"signin"|"signup">("signin");const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [active,setActive]=useState<string>(p.nav[0]);
 async function signIn(e:FormEvent){
  e.preventDefault();setBusy(true);setError("");
  try{
   if(mode==="signup"){
    if(fullName.trim().length<2)throw new Error("Enter your full name.");
    const created=await authClient.signUp.email({email,password,name:fullName.trim()});
    if(created.error)throw new Error(created.error.message||"Account creation failed.");
   }
   const result=await authClient.signIn.email({email,password});
   if(result.error)throw new Error(result.error.message||"Sign-in failed. Check your details.");
  }catch(error){setError(error instanceof Error?error.message:"Unable to complete authentication.");}
  finally{setBusy(false);}
 }
 if(qrToken)return <PublicQrMenu token={qrToken}/>;
 if(isPending||workspaceLoading)return <div className="auth-page">Checking secure workspace access…</div>;
 if(session?.user&&!workspaceAccess)return <div className="auth-page"><section className="login"><div className="mark">!</div><small>ACCESS CONTROL</small><h1>Workspace access pending.</h1><p>{workspaceMessage}</p><p className="note">Create your first workspace below, or ask an administrator to invite you to an existing one.</p><form onSubmit={createWorkspace}><label>Workspace name<input value={workspaceName} onChange={e=>setWorkspaceName(e.target.value)} minLength={2} maxLength={100} required placeholder="e.g. Acacia Business" /></label><button type="submit" disabled={workspaceBusy}>{workspaceBusy?"Creating workspace…":"Create workspace"}</button></form><button type="button" onClick={()=>authClient.signOut()}>Sign out</button></section></div>;
 if(isPending)return <div className="auth-page">Opening secure workspace…</div>;
 if(!session?.user)return <div className="auth-page"><form className="login" onSubmit={signIn}><div className="mark">{p.brand[0]}</div><small>{p.tag}</small><h1>{mode==="signin"?"Welcome back.":"Create your account."}</h1><p>{mode==="signin"?"Sign in to your "+p.brand+" workspace.":"Create an account to set up your workspace."}</p>{mode==="signup"&&<label>Full name<input value={fullName} onChange={e=>setFullName(e.target.value)} minLength={2} required autoComplete="name"/></label>}<label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<div className="error">{error}</div>}<button disabled={busy}>{busy?(mode==="signin"?"Signing in…":"Creating account…"):(mode==="signin"?"Sign in securely":"Create account")}</button><button type="button" className="quiet" onClick={()=>{setMode(mode==="signin"?"signup":"signin");setError("");}}>{mode==="signin"?"New here? Create an account":"Already registered? Sign in"}</button><small className="note">Workspace access is managed by your administrator.</small></form></div>;
 return <div className="layout" style={{"--accent":p.accent,"--paper":p.bg} as CSSProperties}><aside><div className="identity"><b className="mark">{p.brand[0]}</b><strong>{p.brand}</strong></div><small className="tag">{p.tag}</small><nav>{p.nav.map(n=><button className={active===n?"selected":""} onClick={()=>setActive(n)} key={n}>{n}</button>)}</nav><div className="connection"><i/> Secure workspace</div></aside><main><header><div><small>{p.tag} / WORKSPACE</small><h1>{active}</h1></div><div className="account"><span>{session.user.name||session.user.email}</span><button className="out" onClick={()=>authClient.signOut()}>Sign out</button></div></header><section className="intro"><div><small>OPERATIONS SNAPSHOT</small><h2>{p.headline}</h2><p>Purpose-built tools for the work your team handles every day.</p></div><span className="date">01 JAN 2027 · DEVELOPMENT</span></section><section className="metrics">{(overview?.metrics??p.metrics.map(m=>[m[0],"—",overviewStatus==="error"?"Live data unavailable":"Loading live data…"] as string[])).map(m=><article key={m[0]}><label>{m[0]}</label><strong>{m[1]}</strong><small>{m[2]}</small></article>)}</section><section className="quick-create"><div><p className="eyebrow">WORKSPACE SETUP</p><h3>Register an outlet</h3></div><form onSubmit={createRecord}><input type="hidden" name="kind" value="outlet"/><label>Outlet name<input name="name" required minLength={2} maxLength={120} placeholder="e.g. Main dining room"/></label><label>Outlet code<input name="code" required minLength={2} maxLength={30} placeholder="e.g. MAIN"/></label><button type="submit" disabled={createBusy}>{createBusy?"Saving…":"Save record"}</button>{createMessage&&<p className="form-feedback" role="status">{createMessage}</p>}</form></section>
<section className="quick-create"><div><p className="eyebrow">MENU MANAGEMENT</p><h3>Add a menu item</h3></div><form onSubmit={createRecord}><input type="hidden" name="kind" value="menu_item"/><label>Outlet<select name="outlet_id" required defaultValue=""><option value="" disabled>Select outlet</option>{(overview?.outlets??[]).map(o=><option key={o.id} value={o.id}>{o.name} · {o.code}</option>)}</select></label><label>Item name<input name="name" required minLength={2} maxLength={160}/></label><label>Category<input name="category" required minLength={2} maxLength={80} placeholder="e.g. Main course"/></label><label>Price (KES)<input name="price" type="number" min="0" step="0.01" required/></label><label>Description<input name="description" maxLength={500}/></label><button type="submit" disabled={createBusy||!(overview?.outlets?.length)}>{createBusy?"Saving…":"Add menu item"}</button>{createMessage&&<p className="form-feedback" role="status">{createMessage}</p>}</form></section>
<section className="quick-create"><div><p className="eyebrow">FLOOR SETUP</p><h3>Add a dining table</h3></div><form onSubmit={createRecord}><input type="hidden" name="kind" value="table"/><label>Outlet<select name="outlet_id" required defaultValue=""><option value="" disabled>Select outlet</option>{(overview?.outlets??[]).map(o=><option key={o.id} value={o.id}>{o.name} · {o.code}</option>)}</select></label><label>Table number<input name="table_number" required maxLength={30} placeholder="e.g. T-01"/></label><button type="submit" disabled={createBusy||!(overview?.outlets?.length)}>{createBusy?"Saving…":"Add table"}</button>{createMessage&&<p className="form-feedback" role="status">{createMessage}</p>}</form>{(overview?.tables?.length??0)>0&&<p className="form-feedback">Registered tables: {(overview?.tables??[]).map(t=>t.outlet_name+" · "+t.table_number+" ("+t.status+")").join(" · ")}</p>}</section><section className="quick-create"><div><p className="eyebrow">SERVICE</p><h3>Create a waiter order</h3></div><form onSubmit={createRecord}><input type="hidden" name="kind" value="order"/><label>Outlet<select name="outlet_id" required defaultValue=""><option value="" disabled>Choose outlet</option>{(overview?.outlets??[]).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><label>Table<select name="table_id" defaultValue=""><option value="">Counter / no table</option>{(overview?.tables??[]).filter(t=>t.status==="available").map(t=><option key={t.id} value={t.id}>{t.outlet_name} · {t.table_number}</option>)}</select></label><label>Menu item<select name="menu_item_id" required defaultValue=""><option value="" disabled>Choose item</option>{(overview?.menuItems??[]).map(m=><option key={m.id} value={m.id}>{m.name} · KES {Number(m.price).toLocaleString("en-KE")}</option>)}</select></label><label>Quantity<input name="quantity" type="number" min="1" max="100" defaultValue="1" required/></label><label>Customer name<input name="customer_name" maxLength={120}/></label><label>WhatsApp<input name="customer_whatsapp" maxLength={20} placeholder="+2547…"/></label><button type="submit" disabled={createBusy||!overview?.outlets?.length||!overview?.menuItems?.length}>{createBusy?"Saving…":"Send order"}</button>{createMessage&&<p className="form-feedback" role="status">{createMessage}</p>}</form></section><section className="work"><div className="work-head"><div><small>LIVE SERVICE</small><h3>Waiter and kitchen queue</h3></div><span>{overview?.activeOrders?.length??0} active orders <button type="button" className="quiet" disabled={createBusy} onClick={refreshServiceQueue}>Refresh queue</button></span></div><div className="scroll"><table><thead><tr><th>ORDER</th><th>TABLE / SOURCE</th><th>STATUS</th><th>NEXT ACTION</th></tr></thead><tbody>{(overview?.activeOrders??[]).map(o=><tr key={o.id}><td>#{o.order_number}</td><td>{o.table_label} · {o.source}</td><td>{o.status}</td><td>{o.status==="submitted"?<button type="button" disabled={createBusy} onClick={()=>updateOrderStatus(o.id,"accepted")}>Accept</button>:o.status==="accepted"?<button type="button" disabled={createBusy} onClick={()=>updateOrderStatus(o.id,"preparing")}>Start preparation</button>:o.status==="preparing"?<button type="button" disabled={createBusy} onClick={()=>updateOrderStatus(o.id,"ready")}>Mark ready</button>:o.status==="ready"?<button type="button" disabled={createBusy} onClick={()=>updateOrderStatus(o.id,"served")}>Mark served</button>:"—"}</td></tr>)}{(!overview?.activeOrders?.length)&&<tr><td colSpan={4}>No active orders are waiting for service.</td></tr>}</tbody></table></div>{createMessage&&<p className="form-feedback" role="status">{createMessage}</p>}</section><section className="work"><div className="work-head"><div><small>BILLING DESK</small><h3>Served orders awaiting a bill</h3></div><span>{overview?.billableOrders?.length??0} orders</span></div><div className="scroll"><table><thead><tr><th>ORDER</th><th>TABLE</th><th>ACTION</th></tr></thead><tbody>{(overview?.billableOrders??[]).map(o=><tr key={o.id}><td>#{o.order_number}</td><td>{o.table_label}</td><td><button type="button" disabled={createBusy} onClick={()=>createBill(o.id)}>Create bill</button></td></tr>)}{(!overview?.billableOrders?.length)&&<tr><td colSpan={3}>No served orders are waiting for billing.</td></tr>}</tbody></table></div></section><section className="quick-create"><div><p className="eyebrow">PAYMENT DESK</p><h3>Confirm a cash payment</h3></div><form onSubmit={recordCashPayment}><label>Open bill<select name="bill_id" required defaultValue=""><option value="" disabled>Choose bill</option>{(overview?.openBills??[]).map(b=><option key={b.id} value={b.id}>{b.table_label} · KES {Number(b.outstanding).toLocaleString("en-KE")} outstanding</option>)}</select></label><label>Cash amount (KES)<input name="amount" type="number" min="0.01" step="0.01" required/></label><small>Cash is confirmed by the signed-in cashier. M-Pesa and card payments require provider confirmation and are not enabled here.</small><button type="submit" disabled={createBusy||!overview?.openBills?.length}>Confirm cash received</button></form></section><section className="work"><div className="work-head"><div><small>RECEIPT CENTRE</small><h3>Recent bills and receipts</h3></div><span>{overview?.recentBills?.length??0} bills</span></div><div className="scroll"><table><thead><tr><th>TABLE</th><th>DATE</th><th>TOTAL</th><th>STATUS</th><th>RECEIPT</th></tr></thead><tbody>{(overview?.recentBills??[]).map(b=><tr key={b.id}><td>{b.table_label}</td><td>{new Date(b.created_at).toLocaleString("en-KE")}</td><td>KES {Number(b.total).toLocaleString("en-KE")}</td><td>{b.status}</td><td><button type="button" disabled={createBusy} onClick={()=>loadReceipt(b.id)}>View / print</button></td></tr>)}{!overview?.recentBills?.length&&<tr><td colSpan={5}>No bills have been created yet.</td></tr>}</tbody></table></div>{receipt&&<div className="receipt-view"><div className="work-head"><div><small>RECEIPT PREVIEW</small><h3>{receipt.outlet_name}</h3></div><button type="button" onClick={()=>window.print()}>Print receipt</button></div><p>Bill: {receipt.id} · {receipt.table_label} · {new Date(receipt.created_at).toLocaleString("en-KE")}</p><div className="scroll"><table><thead><tr><th>ITEM</th><th>QTY</th><th>UNIT PRICE</th><th>LINE TOTAL</th></tr></thead><tbody>{receipt.lines.map((line:any,i:number)=><tr key={i}><td>{line.item_name}</td><td>{line.quantity}</td><td>KES {Number(line.unit_price).toLocaleString("en-KE")}</td><td>KES {Number(line.line_total).toLocaleString("en-KE")}</td></tr>)}</tbody></table></div><p>Subtotal: KES {Number(receipt.subtotal).toLocaleString("en-KE")} · Tax: KES {Number(receipt.tax_total).toLocaleString("en-KE")} · Service: KES {Number(receipt.service_charge).toLocaleString("en-KE")}</p><h3>Total: KES {Number(receipt.total).toLocaleString("en-KE")}</h3><p>Payments: {(receipt.payments??[]).map((p:any)=>p.method+" KES "+Number(p.amount).toLocaleString("en-KE")).join(" · ")||"No confirmed payments"} · Balance: KES {Number(receipt.balance).toLocaleString("en-KE")}</p></div>}</section><section className="work"><div className="work-head"><div><small>WORK QUEUE</small><h3>Recent activity</h3></div><span>{overviewStatus==="ready"?"Live workspace data":overviewStatus==="error"?"Live data unavailable":"Loading live data…"}</span></div><div className="scroll"><table><thead><tr><th>REFERENCE</th><th>DETAIL</th><th>VALUE / CONTEXT</th><th>STATUS</th></tr></thead><tbody>{(overview?.records??[]).map((r,i)=><tr key={r[0]}>{r.map((v,j)=><td key={j}>{j===3?<em className={"s s"+i}>{v}</em>:v}</td>)}</tr>)}{(!overview||overview.records.length===0)&&<tr><td colSpan={4}>{overviewStatus==="error"?"Unable to load live records.":overviewStatus==="loading"?"Loading records…":"No records have been created yet."}</td></tr>}</tbody></table></div></section><footer>{p.brand} · Development workspace · Live workspace data</footer></main></div>
}


function PublicQrMenu({token}:{token:string}){
 const [menu,setMenu]=useState<{table_number:string;outlet_name:string;items:{id:string;name:string;category:string;price:string|number}[]}|null>(null);
 const [quantities,setQuantities]=useState<Record<string,number>>({});
 const [customerName,setCustomerName]=useState("");
 const [whatsapp,setWhatsapp]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 useEffect(()=>{let live=true;fetch("/api/public-menu?token="+encodeURIComponent(token)).then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.error||"This table menu is unavailable.");return b;}).then(b=>{if(live)setMenu(b);}).catch(e=>{if(live)setMessage(e instanceof Error?e.message:"Menu could not be loaded.");});return()=>{live=false;};},[token]);
 async function submit(e:FormEvent){e.preventDefault();const items=Object.entries(quantities).filter(([,q])=>q>0).map(([menu_item_id,quantity])=>({menu_item_id,quantity}));if(!items.length){setMessage("Add at least one item before submitting.");return;}setBusy(true);setMessage("");try{const r=await fetch("/api/submit-qr-order",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({qr_token:token,customer_name:customerName.trim()||null,customer_whatsapp:whatsapp.trim()||null,items})});const b=await r.json();if(!r.ok)throw new Error(b.error||"Order could not be submitted.");setMessage("Order "+b.order.order_number+" has been sent to the waiter. Please wait for acceptance.");setQuantities({});}catch(e){setMessage(e instanceof Error?e.message:"Order could not be submitted.");}finally{setBusy(false);}}
 if(!menu)return <main className="auth-page"><section className="login"><h1>Table menu</h1><p>{message||"Loading this table's menu…"}</p></section></main>;
 return <main className="auth-page"><section className="login" style={{maxWidth:760,width:"100%"}}><small>{menu.outlet_name}</small><h1>Welcome to your table</h1><p>Table {menu.table_number} · Scan, choose your dishes and send the order to your waiter.</p><form onSubmit={submit}><div className="scroll"><table><thead><tr><th>MENU ITEM</th><th>PRICE</th><th>QUANTITY</th></tr></thead><tbody>{menu.items.map(item=><tr key={item.id}><td>{item.name}<small>{item.category}</small></td><td>KES {Number(item.price).toLocaleString("en-KE")}</td><td><input aria-label={"Quantity for "+item.name} type="number" min="0" max="50" step="1" value={quantities[item.id]??0} onChange={e=>setQuantities(old=>({...old,[item.id]:Math.max(0,Math.min(50,Number(e.target.value)||0))}))}/></td></tr>)}</tbody></table></div><label>Your name (optional)<input value={customerName} onChange={e=>setCustomerName(e.target.value)} maxLength={120}/></label><label>WhatsApp number (optional)<input value={whatsapp} onChange={e=>setWhatsapp(e.target.value)} maxLength={20} placeholder="+2547…"/></label>{message&&<p className="form-feedback" role="status">{message}</p>}<button type="submit" disabled={busy}>{busy?"Sending order…":"Send order to waiter"}</button></form><p className="note">Submitting an order does not charge you. The waiter will confirm it before preparation.</p></section></main>;
}

