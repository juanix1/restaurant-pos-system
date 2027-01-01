import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
const issuer = process.env.NEON_AUTH_ISSUER;
const databaseUrl = process.env.DATABASE_URL;
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;

export default async function handler(request: any, response: any) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({ error: "Method not allowed." });
  }
  const authorization = request.headers.authorization;
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return response.status(401).json({ error: "Authentication required." });
  if (!jwks || !issuer || !databaseUrl) return response.status(503).json({ error: "Overview is not configured." });
  let userId: string;
  try {
    const verified = await jwtVerify(token, jwks, { issuer });
    if (typeof verified.payload.sub !== "string" || !verified.payload.sub) return response.status(401).json({ error: "Invalid session identity." });
    userId = verified.payload.sub;
  } catch {
    return response.status(401).json({ error: "Session is invalid or expired." });
  }
  const selectedWorkspaceId = typeof request.headers["x-workspace-id"] === "string" ? request.headers["x-workspace-id"] : "";
  if (!selectedWorkspaceId) return response.status(400).json({ error: "Select an active workspace." });
  try {
    const sql = neon(databaseUrl);
    const memberships = await sql`SELECT organisation_id AS scope_id FROM public.memberships WHERE auth_user_id = ${userId} AND organisation_id = ${selectedWorkspaceId} LIMIT 2`;
    if (memberships.length !== 1) return response.status(403).json({ error: "The selected workspace is not available to this account." });
    const scopeId = memberships[0].scope_id;
    const [outlets, orders, recent] = await Promise.all([
      sql`SELECT COUNT(*)::int AS total FROM public.outlets WHERE organisation_id = ${scopeId}`,
      sql`SELECT COUNT(*) FILTER (WHERE o.created_at >= date_trunc('day', now()))::int AS today_count, COUNT(*) FILTER (WHERE o.status = 'submitted')::int AS awaiting FROM public.restaurant_orders o JOIN public.outlets x ON x.id = o.outlet_id WHERE x.organisation_id = ${scopeId}`,
      sql`SELECT o.order_number, o.source, o.status, o.created_at, COALESCE(t.table_number::text, 'Off-table') AS table_label FROM public.restaurant_orders o JOIN public.outlets x ON x.id = o.outlet_id LEFT JOIN public.dining_tables t ON t.id = o.table_id WHERE x.organisation_id = ${scopeId} ORDER BY o.created_at DESC LIMIT 6`
    ]);
    const activeOrders = await sql`SELECT o.id, o.order_number::text, COALESCE(t.table_number::text, 'Off-table') AS table_label, o.source, o.status, o.created_at::text FROM public.restaurant_orders o JOIN public.outlets x ON x.id = o.outlet_id LEFT JOIN public.dining_tables t ON t.id = o.table_id WHERE x.organisation_id = ${scopeId} AND o.status IN ('submitted','accepted','preparing','ready') ORDER BY o.created_at LIMIT 100`;
    const billableOrders = await sql`SELECT o.id,o.order_number::text,COALESCE(t.table_number::text,'Off-table') AS table_label FROM public.restaurant_orders o JOIN public.outlets x ON x.id=o.outlet_id LEFT JOIN public.dining_tables t ON t.id=o.table_id WHERE x.organisation_id=${scopeId} AND o.status='served' AND NOT EXISTS (SELECT 1 FROM public.bill_orders bo WHERE bo.order_id=o.id) ORDER BY o.created_at LIMIT 100`;
    const openBills = await sql`SELECT b.id,COALESCE(t.table_number::text,'Off-table') AS table_label,b.total::text,COALESCE(SUM(p.amount) FILTER (WHERE p.status='confirmed'),0)::text AS paid,GREATEST(b.total-COALESCE(SUM(p.amount) FILTER (WHERE p.status='confirmed'),0),0)::text AS outstanding FROM public.bills b JOIN public.outlets x ON x.id=b.outlet_id LEFT JOIN public.dining_tables t ON t.id=b.table_id LEFT JOIN public.bill_payments p ON p.bill_id=b.id WHERE x.organisation_id=${scopeId} AND b.status IN ('open','partially_paid') GROUP BY b.id,t.table_number ORDER BY b.created_at LIMIT 100`;
    const recentBills = await sql`SELECT b.id,b.status,b.total::text,COALESCE(t.table_number::text,'Off-table') AS table_label,b.created_at::text FROM public.bills b JOIN public.outlets x ON x.id=b.outlet_id LEFT JOIN public.dining_tables t ON t.id=b.table_id WHERE x.organisation_id=${scopeId} ORDER BY b.created_at DESC LIMIT 50`;
    const outletList = await sql`SELECT id, name, code FROM public.outlets WHERE organisation_id = ${scopeId} ORDER BY name`;
    const tableList = await sql`SELECT t.id, t.outlet_id, t.table_number, t.qr_token, t.status, o.name AS outlet_name FROM public.dining_tables t JOIN public.outlets o ON o.id = t.outlet_id WHERE o.organisation_id = ${scopeId} ORDER BY o.name, t.table_number`;
        const menuOptions = await sql`SELECT id, outlet_id, name, category, price FROM public.menu_items WHERE outlet_id IN (SELECT id FROM public.outlets WHERE organisation_id = ${scopeId}) AND is_available = true ORDER BY category, name LIMIT 200`;
    return response.status(200).json({ metrics: [["Outlets", String(outlets[0].total), "Service locations"], ["Orders today", String(orders[0].today_count), "Across all outlets"], ["Awaiting acceptance", String(orders[0].awaiting), "Submitted orders needing a waiter"]], records: recent.map((r:any)=>["#"+r.order_number, r.table_label+" · "+r.source, "—", r.status]), outlets: outletList, tables: tableList , menuItems: menuOptions, activeOrders, billableOrders, openBills, recentBills});
  } catch {
    return response.status(503).json({ error: "Workspace overview could not be loaded." });
  }
}
