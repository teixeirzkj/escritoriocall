import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseWebhookEvent, signWebhook, verifyWebhookSignature } from "@/lib/academy/webhook";
import { type FakeAdmin, makeFakeAdmin } from "./stubs/fake-admin";

const SECRET = "segredo-webhook-teste";

// supabaseAdmin() aponta para o fake atual (trocado por teste).
let FAKE: FakeAdmin;
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => FAKE.client }));

beforeEach(() => {
  process.env.ACADEMY_CONNECT_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.ACADEMY_CONNECT_SECRET;
});

function req(body: string, headers: Record<string, string>): NextRequest {
  return new Request("https://escritoriovirtual.teteatete.com.br/api/academy/webhook", {
    method: "POST",
    headers,
    body,
  }) as unknown as NextRequest;
}
function signed(event: object, ts = String(Math.floor(Date.now() / 1000))) {
  const body = JSON.stringify(event);
  return req(body, { "x-academy-timestamp": ts, "x-academy-signature": signWebhook(SECRET, ts, body) });
}

describe("verifyWebhookSignature (puro)", () => {
  const body = JSON.stringify({ id: "e1", type: "access.revoked", company: { id: "c1" } });
  const ts = "1765900000";
  it("aceita assinatura correta na janela", () => {
    expect(verifyWebhookSignature({ secret: SECRET, timestamp: ts, signature: signWebhook(SECRET, ts, body), body, nowSeconds: Number(ts) + 10 })).toBe(true);
  });
  it("recusa assinatura errada", () => {
    expect(verifyWebhookSignature({ secret: SECRET, timestamp: ts, signature: "sha256=deadbeef", body, nowSeconds: Number(ts) })).toBe(false);
  });
  it("recusa timestamp velho (> 5 min)", () => {
    expect(verifyWebhookSignature({ secret: SECRET, timestamp: ts, signature: signWebhook(SECRET, ts, body), body, nowSeconds: Number(ts) + 600 })).toBe(false);
  });
});

describe("parseWebhookEvent", () => {
  it("aceita tipos válidos e recusa o resto", () => {
    expect(parseWebhookEvent({ id: "e1", type: "access.granted", company: { id: "c1" } })).toMatchObject({ type: "access.granted" });
    expect(parseWebhookEvent({ id: "e1", type: "qualquer", company: { id: "c1" } })).toBeNull();
    expect(parseWebhookEvent({ type: "access.granted", company: { id: "c1" } })).toBeNull();
    expect(parseWebhookEvent({ id: "e1", type: "access.granted", company: {} })).toBeNull();
  });
});

describe("POST /api/academy/webhook", () => {
  it("assinatura errada => 401", async () => {
    FAKE = makeFakeAdmin({ tables: { offices: [{ id: "o1", academy_company_id: "c1", academy_suspended: false }] } });
    const { POST } = await import("@/app/api/academy/webhook/route");
    const body = JSON.stringify({ id: "e1", type: "access.revoked", company: { id: "c1" } });
    const res = await POST(req(body, { "x-academy-timestamp": String(Math.floor(Date.now() / 1000)), "x-academy-signature": "sha256=00" }));
    expect(res.status).toBe(401);
    expect(FAKE.store.tables.offices[0].academy_suspended).toBe(false);
  });

  it("access.revoked suspende a sede; access.granted reativa", async () => {
    FAKE = makeFakeAdmin({ tables: { offices: [{ id: "o1", academy_company_id: "c1", academy_suspended: false }] } });
    const { POST } = await import("@/app/api/academy/webhook/route");

    const r1 = await POST(signed({ id: "ev-rev", type: "access.revoked", company: { id: "c1" } }));
    expect(r1.status).toBe(200);
    expect(FAKE.store.tables.offices[0].academy_suspended).toBe(true);

    const r2 = await POST(signed({ id: "ev-grant", type: "access.granted", company: { id: "c1" } }));
    expect(r2.status).toBe(200);
    expect(FAKE.store.tables.offices[0].academy_suspended).toBe(false);
  });

  it("evento repetido (mesmo id) é ignorado", async () => {
    FAKE = makeFakeAdmin({ tables: { offices: [{ id: "o1", academy_company_id: "c1", academy_suspended: false }] } });
    const { POST } = await import("@/app/api/academy/webhook/route");
    const ev = { id: "ev-x", type: "access.revoked", company: { id: "c1" } };
    expect((await POST(signed(ev))).status).toBe(200);
    // Reativa "por fora" e reenvia o MESMO id: deve ser ignorado (continua reativado).
    FAKE.store.tables.offices[0].academy_suspended = false;
    const again = await POST(signed(ev));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ repeated: true });
    expect(FAKE.store.tables.offices[0].academy_suspended).toBe(false);
  });

  it("member.removed remove só aquela pessoa da sede", async () => {
    FAKE = makeFakeAdmin({
      tables: {
        offices: [{ id: "o1", academy_company_id: "c1", academy_suspended: false }],
        profiles: [{ id: "u1", role: "user", academy_sub: "sub-1" }],
        office_members: [{ office_id: "o1", user_id: "u1", role: "member", banned: false }],
      },
    });
    const { POST } = await import("@/app/api/academy/webhook/route");
    const res = await POST(signed({ id: "ev-m", type: "member.removed", company: { id: "c1" }, sub: "sub-1" }));
    expect(res.status).toBe(200);
    expect(FAKE.store.tables.office_members).toHaveLength(0);
  });

  it("sem ACADEMY_CONNECT_SECRET => 503 (nada quebra)", async () => {
    delete process.env.ACADEMY_CONNECT_SECRET;
    FAKE = makeFakeAdmin();
    const { POST } = await import("@/app/api/academy/webhook/route");
    const res = await POST(signed({ id: "e", type: "access.revoked", company: { id: "c1" } }));
    expect(res.status).toBe(503);
  });
});
