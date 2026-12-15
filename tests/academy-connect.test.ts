import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  connectPerson,
  consumeJti,
  ensureMembership,
  ensureOfficeForCompany,
  mapAcademyRole,
} from "@/lib/academy/connect";
import type { AcademyPayload } from "@/lib/academy/jwt";
import { makeFakeAdmin } from "./stubs/fake-admin";

beforeAll(() => {
  process.env.OFFICE_KEYS_ENCRYPTION_KEY = "chave-de-teste-bem-comprida-abcdefg";
});

const as = (c: unknown) => c as SupabaseClient;

function payload(over: Partial<AcademyPayload> = {}): AcademyPayload {
  return {
    iss: "academy.teteatete.com.br",
    aud: "escritorio-virtual",
    sub: "sub-1",
    jti: "jti-1",
    iat: 0,
    exp: 0,
    email: "joao@empresa.com.br",
    name: "João",
    role: "MANAGER",
    company: { id: "grupo-1", name: "Agência X" },
    feature: "escritorio-virtual",
    ...over,
  };
}

describe("mapAcademyRole", () => {
  it("MANAGER vira gestor da sede (moderator); ATTENDANT vira membro", () => {
    expect(mapAcademyRole("MANAGER")).toBe("moderator");
    expect(mapAcademyRole("ATTENDANT")).toBe("member");
  });
});

describe("ensureOfficeForCompany", () => {
  it("cria a sede na primeira empresa e reaproveita na segunda vez", async () => {
    const { client, store } = makeFakeAdmin();
    const first = await ensureOfficeForCompany(as(client), { id: "grupo-1", name: "Agência X" }, "user-1", 25);
    expect(store.tables.offices).toHaveLength(1);
    expect(store.tables.offices[0]).toMatchObject({ academy_company_id: "grupo-1", max_members: 25, name: "Agência X" });
    // Nasce com as 2 salas padrão.
    expect(store.tables.rooms).toHaveLength(2);

    const again = await ensureOfficeForCompany(as(client), { id: "grupo-1", name: "Agência X" }, "user-2", 25);
    expect(again.id).toBe(first.id);
    expect(store.tables.offices).toHaveLength(1); // não criou outra
    expect(store.tables.rooms).toHaveLength(2);
  });
});

describe("ensureMembership — limite e cargos", () => {
  it("respeita o limite de pessoas da sede (cheio => ok:false)", async () => {
    const { client } = makeFakeAdmin({
      tables: {
        offices: [{ id: "o1", max_members: 2, academy_company_id: "g1" }],
        office_members: [
          { office_id: "o1", user_id: "a", role: "member", banned: false },
          { office_id: "o1", user_id: "b", role: "member", banned: false },
        ],
        profiles: [
          { id: "a", role: "user" },
          { id: "b", role: "user" },
        ],
      },
    });
    const res = await ensureMembership(as(client), { officeId: "o1", userId: "c", desiredRole: "member", isPlatformAdmin: false });
    expect(res).toEqual({ ok: false, reason: "full" });
  });

  it("MANAGER entra como moderator quando há vaga", async () => {
    const { client, store } = makeFakeAdmin({
      tables: { offices: [{ id: "o1", max_members: 10, academy_company_id: "g1" }], office_members: [], profiles: [] },
    });
    const res = await ensureMembership(as(client), {
      officeId: "o1",
      userId: "c",
      desiredRole: mapAcademyRole("MANAGER"),
      isPlatformAdmin: false,
    });
    expect(res).toEqual({ ok: true });
    expect(store.tables.office_members).toContainEqual(expect.objectContaining({ office_id: "o1", user_id: "c", role: "moderator" }));
  });

  it("nunca rebaixa o dono atual nem o admin da plataforma", async () => {
    const { client, store } = makeFakeAdmin({
      tables: {
        offices: [{ id: "o1", max_members: 10 }],
        office_members: [
          { office_id: "o1", user_id: "dono", role: "owner", banned: false },
          { office_id: "o1", user_id: "adm", role: "moderator", banned: false },
        ],
        profiles: [
          { id: "dono", role: "user" },
          { id: "adm", role: "admin" },
        ],
      },
    });
    await ensureMembership(as(client), { officeId: "o1", userId: "dono", desiredRole: "member", isPlatformAdmin: false });
    await ensureMembership(as(client), { officeId: "o1", userId: "adm", desiredRole: "member", isPlatformAdmin: true });
    expect(store.tables.office_members.find((m) => m.user_id === "dono")?.role).toBe("owner");
    expect(store.tables.office_members.find((m) => m.user_id === "adm")?.role).toBe("moderator");
  });
});

describe("connectPerson — fluxo completo", () => {
  it("cria conta, sede e vínculo; reaproveita a conta existente pelo e-mail", async () => {
    const { client, store } = makeFakeAdmin();
    const r1 = await connectPerson(as(client), payload(), 25);
    expect(r1.ok).toBe(true);
    expect(store.users).toHaveLength(1);
    expect(store.tables.offices).toHaveLength(1);
    // academy_sub e feature gravados no perfil.
    const prof = store.tables.profiles.find((p) => p.academy_sub === "sub-1");
    expect(prof).toMatchObject({ academy_feature: "escritorio-virtual", academy_checked_at: null });

    // Segundo acesso da mesma pessoa (mesmo e-mail/empresa): não duplica nada.
    const r2 = await connectPerson(as(client), payload({ jti: "jti-2" }), 25);
    expect(r2.ok).toBe(true);
    expect(store.users).toHaveLength(1);
    expect(store.tables.offices).toHaveLength(1);
    expect(store.tables.office_members.filter((m) => m.user_id)).toHaveLength(1);
  });
});

describe("consumeJti — uso único", () => {
  it("primeira vez consome; repetido é recusado", async () => {
    const { client } = makeFakeAdmin();
    expect(await consumeJti(as(client), "link-1")).toBe(true);
    expect(await consumeJti(as(client), "link-1")).toBe(false);
  });
});
