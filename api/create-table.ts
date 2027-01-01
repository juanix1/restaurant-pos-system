import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
const issuer = process.env.NEON_AUTH_ISSUER;
const databaseUrl = process.env.DATABASE_URL;
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;

export default async function handler(request: any, response: any) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Method not allowed." });
  }
  const authorization = request.headers.authorization;
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return response.status(401).json({ error: "Authentication required." });
  if (!jwks || !issuer || !databaseUrl) return response.status(503).json({ error: "Table setup is not configured." });
  let userId: string;
  try {
    const verified = await jwtVerify(token, jwks, { issuer });
    if (typeof verified.payload.sub !== "string" || !verified.payload.sub) return response.status(401).json({ error: "Invalid session identity." });
    userId = verified.payload.sub;
  } catch {
    return response.status(401).json({ error: "Session is invalid or expired." });
  }
  const body = request.body && typeof request.body === "object" ? request.body : {};
  const outletId = typeof body.outlet_id === "string" ? body.outlet_id.trim() : "";
  const tableNumber = typeof body.table_number === "string" ? body.table_number.trim() : "";
  if (!outletId || !tableNumber || tableNumber.length > 30) return response.status(400).json({ error: "Choose an outlet and enter a table number." });
  try {
    const selectedWorkspaceId=typeof request.headers["x-workspace-id"]==="string"?request.headers["x-workspace-id"]:"";if(!selectedWorkspaceId)return response.status(400).json({error:"Select an active workspace."});
  const sql = neon(databaseUrl);
    const memberships = await sql`SELECT organisation_id AS scope_id, role FROM public.memberships WHERE auth_user_id=${userId} AND organisation_id=${selectedWorkspaceId} ORDER BY id LIMIT 2`;
    if (memberships.length !== 1) return response.status(memberships.length ? 409 : 403).json({ error: memberships.length ? "Select a single workspace before creating tables." : "Workspace membership required." });
    if (!["owner","manager"].includes(memberships[0].role)) return response.status(403).json({ error: "Your workspace role cannot create tables." });
    const outlet = await sql`SELECT id FROM public.outlets WHERE id = ${outletId} AND organisation_id = ${memberships[0].scope_id} LIMIT 1`;
    if (!outlet.length) return response.status(400).json({ error: "The selected outlet does not belong to this workspace." });
    const created = await sql`INSERT INTO public.dining_tables (outlet_id, table_number) VALUES (${outletId}, ${tableNumber}) RETURNING id, outlet_id, table_number, qr_token, status`;
    return response.status(201).json({ table: created[0] });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as any).code === "23505") return response.status(409).json({ error: "That table number already exists at this outlet." });
    return response.status(503).json({ error: "The table could not be created. Please try again." });
  }
}
