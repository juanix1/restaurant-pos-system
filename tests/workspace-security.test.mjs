import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const apiDir = new URL("../api/", import.meta.url);
const publicRoutes = new Set(["me.ts", "create-workspace.ts", "health.ts", "public-menu.ts", "submit-qr-order.ts"]);

test("every protected API verifies identity and the selected workspace", async () => {
  const entries = await readdir(apiDir, { withFileTypes: true });
  const protectedRoutes = entries.filter(entry => entry.isFile() && entry.name.endsWith(".ts") && !publicRoutes.has(entry.name));
  assert.ok(protectedRoutes.length > 0, "protected API routes should be present");
  for (const route of protectedRoutes) {
    const source = await readFile(new URL(route.name, apiDir), "utf8");
    const handlerParam = source.match(/function handler\((\w+):\s*any,\s*\w+:\s*any\)/)?.[1];
    assert.ok(handlerParam, `${route.name} must declare a typed request handler`);
    assert.ok(source.includes(`${handlerParam}.headers["x-workspace-id"]`), `${route.name} must read the selected workspace from its handler request`);
    assert.match(source, /jwtVerify\(/, `${route.name} must verify the bearer token`);
    assert.match(source, /selectedWorkspaceId/, `${route.name} must require a selected workspace`);
    assert.match(source, /public\.memberships/, `${route.name} must verify workspace membership`);
    assert.match(source, /(?:organisation_id|workspace_id)\s*=\s*\$\{selectedWorkspaceId\}/, `${route.name} must scope membership lookup to the selected workspace`);
    assert.match(source, /(?:memberships|\bm|membership)\.length\s*!==\s*1/, `${route.name} must fail closed unless exactly one membership matches`);
  }
});

test("protected interface requests carry the active workspace", async () => {
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  const lines = app.split("\n");
  const protectedFetchLines = lines.filter(line =>
    line.includes("fetch(") &&
    /\/api\/(?!me(?:["?])|create-workspace|health|public-menu|submit-qr-order)/.test(line)
  );
  assert.ok(protectedFetchLines.length > 0, "protected interface requests should be present");
  for (const line of protectedFetchLines) {
    assert.match(line, /x-workspace-id/, `protected fetch must include the active workspace: ${line.slice(0, 140)}`);
  }
});


test("multiple memberships require an explicit active workspace selection", async () => {
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(app.includes('localStorage.getItem("active-workspace")'), "the selected workspace should persist across sessions");
  assert.ok(app.includes('available.length===1?available[0].scope_id:""'), "multiple memberships must not silently select the first workspace");
  assert.ok(app.includes("workspaces.length>1"), "users with multiple workspaces must see the selector");
  assert.ok(app.includes("function selectWorkspace(id:string)"), "workspace changes must go through the selection handler");
  assert.ok(app.includes("onChange={e=>selectWorkspace(e.target.value)}"), "the selector must update the active workspace");
});


test("M-Pesa callbacks are token-gated and only settle matching pending payments", async () => {
  const billing = await readFile(new URL("../api/billing.ts", import.meta.url), "utf8");
  assert.ok(billing.includes('action==="mpesa-callback"'), "the Daraja callback action should be explicit");
  assert.ok(billing.includes("MPESA_CALLBACK_TOKEN"), "the callback must require its private token");
  assert.ok(billing.includes("p.status='pending'"), "callbacks may only update pending M-Pesa requests");
  assert.ok(billing.includes("p.amount="), "the callback must match the provider amount");
  assert.ok(billing.includes("sendWhatsAppReceipt"), "a fully paid bill should trigger receipt delivery");
  assert.ok(billing.includes("WHATSAPP_ACCESS_TOKEN"), "WhatsApp delivery must use a server-side access token");
  assert.ok(billing.includes('action==="retry-whatsapp"'), "authorised users should be able to retry queued WhatsApp receipts");
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(app.includes("retryWhatsAppReceipt(b.id)"), "paid bills should expose a receipt retry action");
  assert.ok(billing.includes("Date.now()+3*60*60*1000"), "Daraja request timestamps must use Kenya local time");
  assert.ok(billing.includes("+03:00"), "Safaricom callback timestamps must be stored in East Africa Time");
});
