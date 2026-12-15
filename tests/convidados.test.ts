import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { makeFakeAdmin } from "./stubs/fake-admin";
import { guestClientId, guestIdFromClientId, isGuestClientId, signGuestCookie, verifyGuestCookie } from "@/lib/guest/cookie";
import {
  canAcceptGuest,
  guestAblyCapability,
  guestCanAccessRoom,
} from "@/lib/guest/capability";
import {
  cancelGuestLink,
  countActiveGuests,
  createGuestLink,
  createGuestRequest,
  decideGuest,
  effectiveGuestStatus,
  GUEST_APPROVAL_TIMEOUT_MS,
  GUEST_IDLE_MS,
  leaveGuest,
  linkUsable,
  loadLink,
  resolveApprovedGuest,
  type GuestLinkRow,
} from "@/lib/guest/guests";

const SECRET = "um-segredo-de-teste-bem-longo-123456";
const OFFICE = "11111111-1111-1111-1111-111111111111";
const MEMBER = "22222222-2222-2222-2222-222222222222";
const ROOM_PUB = "33333333-3333-3333-3333-333333333333";
const ROOM_PRIV = "44444444-4444-4444-4444-444444444444";

// --- Cookie assinado --------------------------------------------------------
describe("cookie do convidado", () => {
  it("assina e confere o id", () => {
    const v = signGuestCookie("abc", SECRET);
    expect(verifyGuestCookie(v, SECRET)).toBe("abc");
  });
  it("recusa assinatura adulterada ou segredo errado", () => {
    const v = signGuestCookie("abc", SECRET);
    expect(verifyGuestCookie(v, "outro-segredo")).toBeNull();
    expect(verifyGuestCookie(v.replace(/.$/, "x"), SECRET)).toBeNull();
    expect(verifyGuestCookie("abc", SECRET)).toBeNull();
    expect(verifyGuestCookie(undefined, SECRET)).toBeNull();
  });
  it("clientId do convidado é namespaced (não colide com uuid de conta)", () => {
    const cid = guestClientId("abc");
    expect(cid).toBe("guest:abc");
    expect(isGuestClientId(cid)).toBe(true);
    expect(isGuestClientId(MEMBER)).toBe(false);
    expect(guestIdFromClientId(cid)).toBe("abc");
    expect(guestIdFromClientId(MEMBER)).toBeNull();
  });
});

// --- Capability mínima ------------------------------------------------------
describe("capability do convidado (Ably)", () => {
  it("dá presença/pub/sub no escritório e só assinar no chat geral; sem DM nem controle", () => {
    const cap = guestAblyCapability(OFFICE, null, new Set());
    expect(cap[`office:${OFFICE}`]).toEqual(["publish", "subscribe", "presence"]);
    expect(cap[`office:${OFFICE}:chat`]).toEqual(["subscribe"]);
    // Nada de DM nem de controle de admin.
    expect(Object.keys(cap).some((c) => c.includes(":dm:"))).toBe(false);
    expect(cap[`office:${OFFICE}:control`]).toBeUndefined();
  });
  it("só adiciona o canal da sala quando ela é acessível ao convidado", () => {
    const sem = guestAblyCapability(OFFICE, ROOM_PUB, new Set());
    expect(sem[`office:${OFFICE}:room:${ROOM_PUB}`]).toBeUndefined();
    const com = guestAblyCapability(OFFICE, ROOM_PUB, new Set([ROOM_PUB]));
    expect(com[`office:${OFFICE}:room:${ROOM_PUB}`]).toEqual(["subscribe"]);
  });
  it("não dá acesso a sala privada nem a sala de outra sede", () => {
    expect(guestCanAccessRoom({ office_id: OFFICE, is_private: false }, OFFICE)).toBe(true);
    expect(guestCanAccessRoom({ office_id: OFFICE, is_private: true }, OFFICE)).toBe(false);
    expect(guestCanAccessRoom({ office_id: "outra", is_private: false }, OFFICE)).toBe(false);
    expect(guestCanAccessRoom(null, OFFICE)).toBe(false);
  });
});

// --- Limites (max_members x max_online x 10 convidados) ---------------------
describe("limites de convidado", () => {
  it("convidado conta no max_online; bloqueia quando lotado", () => {
    expect(canAcceptGuest({ onlineCount: 24, guestCount: 1, maxOnline: 25 })).toEqual({ ok: true });
    expect(canAcceptGuest({ onlineCount: 25, guestCount: 1, maxOnline: 25 })).toEqual({ ok: false, reason: "office_full" });
    // max_members não entra nesta conta (convidado não ocupa vaga de usuário).
    expect(canAcceptGuest({ onlineCount: 2, guestCount: 0, maxOnline: null })).toEqual({ ok: true });
  });
  it("no máximo 10 convidados simultâneos", () => {
    expect(canAcceptGuest({ onlineCount: 3, guestCount: 9, maxOnline: 100 })).toEqual({ ok: true });
    expect(canAcceptGuest({ onlineCount: 3, guestCount: 10, maxOnline: 100 })).toEqual({ ok: false, reason: "too_many_guests" });
  });
});

// --- Status efetivo (tempo) -------------------------------------------------
describe("status efetivo do convidado", () => {
  const link = (over: Partial<GuestLinkRow> = {}): GuestLinkRow => ({
    id: "l1",
    office_id: OFFICE,
    created_by: MEMBER,
    room_id: null,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    canceled_at: null,
    ...over,
  });
  const now = Date.now();

  it("link vencido ou cancelado não é usável", () => {
    expect(linkUsable(link(), now)).toBe(true);
    expect(linkUsable(link({ expires_at: new Date(now - 1).toISOString() }), now)).toBe(false);
    expect(linkUsable(link({ canceled_at: new Date(now).toISOString() }), now)).toBe(false);
  });

  it("sem resposta em 5 min vira timeout", () => {
    const base = { status: "pending" as const, last_seen_at: null };
    expect(effectiveGuestStatus({ ...base, requested_at: new Date(now).toISOString() }, link(), now)).toBe("pending");
    const old = new Date(now - GUEST_APPROVAL_TIMEOUT_MS - 1000).toISOString();
    expect(effectiveGuestStatus({ ...base, requested_at: old }, link(), now)).toBe("timeout");
  });

  it("recusado e saiu refletem o status guardado", () => {
    const r = new Date(now).toISOString();
    expect(effectiveGuestStatus({ status: "denied", requested_at: r, last_seen_at: null }, link(), now)).toBe("denied");
    expect(effectiveGuestStatus({ status: "left", requested_at: r, last_seen_at: r }, link(), now)).toBe("left");
  });

  it("aprovado com link vencido/cancelado é derrubado (expired)", () => {
    const r = new Date(now).toISOString();
    const g = { status: "approved" as const, requested_at: r, last_seen_at: r };
    expect(effectiveGuestStatus(g, link(), now)).toBe("approved");
    expect(effectiveGuestStatus(g, link({ canceled_at: r }), now)).toBe("expired");
    expect(effectiveGuestStatus(g, link({ expires_at: new Date(now - 1).toISOString() }), now)).toBe("expired");
  });

  it("aprovado sem sinal de vida recente expira (fechou a aba)", () => {
    const r = new Date(now).toISOString();
    const stale = new Date(now - GUEST_IDLE_MS - 1000).toISOString();
    expect(effectiveGuestStatus({ status: "approved", requested_at: r, last_seen_at: stale }, link(), now)).toBe("expired");
  });
});

// --- Fluxo no banco (fake service role) -------------------------------------
function seeded() {
  const fake = makeFakeAdmin({
    tables: {
      offices: [{ id: OFFICE, slug: "sede", name: "Sede", max_online: 25, max_members: 5 }],
      rooms: [
        { id: ROOM_PUB, office_id: OFFICE, name: "Sala", is_private: false },
        { id: ROOM_PRIV, office_id: OFFICE, name: "Privada", is_private: true },
      ],
      profiles: [{ id: MEMBER, display_name: "Membro", role: "user" }],
      office_members: [{ office_id: OFFICE, user_id: MEMBER, role: "owner", banned: false }],
    },
  });
  return { sb: fake.client as unknown as SupabaseClient, store: fake.store };
}

describe("fluxo do convidado no banco", () => {
  it("pedido -> aprovado -> resolvido como aprovado; recusado não resolve", async () => {
    const { sb, store } = seeded();
    const l = await createGuestLink(sb, { officeId: OFFICE, createdBy: MEMBER, roomId: ROOM_PUB });
    const g = await createGuestRequest(sb, { link: l, name: "Cliente" });
    expect(g.status).toBe("pending");

    const dec = await decideGuest(sb, { guestId: g.id, approverId: MEMBER, accept: true });
    expect(dec.ok).toBe(true);
    const resolved = await resolveApprovedGuest(sb, g.id);
    expect(resolved?.guest.id).toBe(g.id);
    expect(resolved?.link.id).toBe(l.id);

    // Aprovar de novo não funciona (já decidido): corrida de dois aprovadores.
    const again = await decideGuest(sb, { guestId: g.id, approverId: MEMBER, accept: true });
    expect(again.ok).toBe(false);

    // Um pedido recusado nunca resolve como aprovado.
    const g2 = await createGuestRequest(sb, { link: l, name: "Outro" });
    await decideGuest(sb, { guestId: g2.id, approverId: MEMBER, accept: false });
    expect(await resolveApprovedGuest(sb, g2.id)).toBeNull();

    // Convidado NÃO vira membro da sede (não ocupa vaga de usuário / max_members).
    expect(store.tables.office_members).toHaveLength(1);
    expect(store.tables.office_members[0].user_id).toBe(MEMBER);
  });

  it("link cancelado recusa novos pedidos e derruba quem entrou", async () => {
    const { sb } = seeded();
    const l = await createGuestLink(sb, { officeId: OFFICE, createdBy: MEMBER, roomId: null });
    const g = await createGuestRequest(sb, { link: l, name: "Cliente" });
    await decideGuest(sb, { guestId: g.id, approverId: MEMBER, accept: true });
    expect(await resolveApprovedGuest(sb, g.id)).not.toBeNull();

    await cancelGuestLink(sb, l.id, OFFICE);
    const after = await loadLink(sb, l.id);
    expect(linkUsable(after!, Date.now())).toBe(false);
    // Já aprovado, mas o link não vale mais: derrubado.
    expect(await resolveApprovedGuest(sb, g.id)).toBeNull();
    // E não dá para pedir de novo com o link cancelado.
    await expect(createGuestRequest(sb, { link: after!, name: "Z" })).rejects.toThrow();
  });

  it("sair encerra a sessão", async () => {
    const { sb } = seeded();
    const l = await createGuestLink(sb, { officeId: OFFICE, createdBy: MEMBER, roomId: null });
    const g = await createGuestRequest(sb, { link: l, name: "Cliente" });
    await decideGuest(sb, { guestId: g.id, approverId: MEMBER, accept: true });
    await leaveGuest(sb, g.id);
    expect(await resolveApprovedGuest(sb, g.id)).toBeNull();
  });

  it("conta convidados ativos (para o limite de 10)", async () => {
    const { sb } = seeded();
    const l = await createGuestLink(sb, { officeId: OFFICE, createdBy: MEMBER, roomId: null });
    const g1 = await createGuestRequest(sb, { link: l, name: "A" });
    const g2 = await createGuestRequest(sb, { link: l, name: "B" });
    await decideGuest(sb, { guestId: g1.id, approverId: MEMBER, accept: true });
    await decideGuest(sb, { guestId: g2.id, approverId: MEMBER, accept: true });
    expect(await countActiveGuests(sb, OFFICE)).toBe(2);
    await leaveGuest(sb, g2.id);
    expect(await countActiveGuests(sb, OFFICE)).toBe(1);
  });
});
