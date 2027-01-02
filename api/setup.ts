import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
const issuer = process.env.NEON_AUTH_ISSUER;
const databaseUrl = process.env.DATABASE_URL;
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;
const clean = (value: unknown, min: number, max: number) => typeof value === "string" && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
const optional = (value: unknown, max: number) => value == null || value === "" ? null : clean(value, 1, max);
const money = (value: unknown): string | null => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 999999999999 ? n.toFixed(2) : null;
};

export default async function handler(request: any, response: any) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Method not allowed." });
  }
  const authorization = request.headers.authorization;
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return response.status(401).json({ error: "Authentication required." });
  if (!jwks || !issuer || !databaseUrl) return response.status(503).json({ error: "Restaurant setup is not configured." });

  let userId: string;
  try {
    const verified = await jwtVerify(token, jwks, { issuer });
    if (typeof verified.payload.sub !== "string" || !verified.payload.sub) return response.status(401).json({ error: "Invalid session identity." });
    userId = verified.payload.sub;
  } catch {
    return response.status(401).json({ error: "Session is invalid or expired." });
  }

  const body = request.body && typeof request.body === "object" ? request.body : {};
  const selectedWorkspaceId = typeof request.headers["x-workspace-id"] === "string" ? request.headers["x-workspace-id"] : "";
  if (!selectedWorkspaceId) return response.status(400).json({ error: "Select an active workspace." });

  try {
    const sql = neon(databaseUrl);
    const memberships = await sql\`SELECT organisation_id AS scope_id, role FROM public.memberships WHERE auth_user_id = \${userId} AND organisation_id = \${selectedWorkspaceId} ORDER BY id LIMIT 2\`;
    if (memberships.length !== 1) return response.status(memberships.length ? 409 : 403).json({ error: memberships.length ? "Select a single workspace before creating records." : "Workspace membership required." });
    const scopeId = memberships[0].scope_id;
    if (!["owner", "manager"].includes(memberships[0].role)) return response.status(403).json({ error: "Your workspace role cannot create this record." });

    if (body.kind === "table") {
      const outletId = clean(body.outlet_id, 36, 36);
      const tableNumber = clean(body.table_number, 1, 30);
      if (!outletId || !tableNumber) return response.status(400).json({ error: "Choose an outlet and enter a table number." });
      const outlet = await sql\`SELECT id FROM public.outlets WHERE id = \${outletId} AND organisation_id = \${scopeId} LIMIT 1\`;
      if (!outlet.length) return response.status(400).json({ error: "The selected outlet does not belong to this workspace." });
      const created = await sql\`INSERT INTO public.dining_tables (outlet_id, table_number) VALUES (\${outletId}, \${tableNumber}) RETURNING id, outlet_id, table_number, qr_token, status\`;
      return response.status(201).json({ table: created[0] });
    }

    if (body.kind === "outlet") {
      const outletName = clean(body.name, 2, 120);
      const outletCode = clean(body.code, 2, 30)?.toUpperCase();
      if (!outletName || !outletCode) return response.status(400).json({ error: "Enter an outlet name and unique outlet code." });
      const rows = await sql\`INSERT INTO public.outlets (organisation_id, name, code) VALUES (\${scopeId}, \${outletName}, \${outletCode}) RETURNING id, name, code\`;
      return response.status(201).json({ record: rows[0] });
    }

    const outletId = clean(body.outlet_id, 36, 36);
    const name = clean(body.name, 2, 160);
    const category = clean(body.category, 2, 80);
    const description = optional(body.description, 500);
    const price = money(body.price);
    if (!outletId || !name || !category || price === null) return response.status(400).json({ error: "Choose an outlet and enter a menu item, category and valid price." });
    const outlet = await sql\`SELECT id FROM public.outlets WHERE id = \${outletId} AND organisation_id = \${scopeId} LIMIT 1\`;
    if (!outlet.length) return response.status(400).json({ error: "The selected outlet does not belong to this workspace." });
    const rows = await sql\`INSERT INTO public.menu_items (outlet_id, name, description, category, price) VALUES (\${outletId}, \${name}, \${description}, \${category}, \${price}) RETURNING id, name, category, price\`;
    return response.status(201).json({ record: rows[0] });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as any).code === "23505") return response.status(409).json({ error: "A record with that code or reference already exists." });
    return response.status(503).json({ error: "The restaurant setup record could not be created. Please check the details and try again." });
  }
}
