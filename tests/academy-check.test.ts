import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { academyCheck, maybeRunAccessCheck } from "@/lib/academy/check";
import type { Profile } from "@/lib/types";
import { makeFakeAdmin } from "./stubs/fake-admin";

const as = (c: unknown) => c as SupabaseClient;

beforeEach(() => {
  process.env.ACADEMY_CONNECT_SECRET = "segredo-teste";
  process.env.ACADEMY_URL = "https://academy.teteatete.com.br";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ACADEMY_CONNECT_SECRET;
});

function mockFetch(impl: () => Promise<Response> | Response) {
  vi.stubGlobal("fetch", vi.fn(impl));
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function profile(over: Partial<Profile> = {}): Profile {
  return {
    id: "u1",
    display_name: "João",
    avatar_id: null,
    avatar_config: null,
    photo_url: null,
    role: "user",
    academy_sub: "sub-1",
    academy_feature: "escritorio-virtual",
    academy_checked_at: null,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

describe("academyCheck", () => {
  it("active:false => inactive", async () => {
    mockFetch(() => json({ active: false }));
    expect(await academyCheck("escritorio-virtual", "sub-1", "a@b.com")).toBe("inactive");
  });
  it("active:true => active", async () => {
    mockFetch(() => json({ active: true }));
    expect(await academyCheck("escritorio-virtual", "sub-1", "a@b.com")).toBe("active");
  });
  it("404 e 5xx => unknown (mantém)", async () => {
    mockFetch(() => json({}, 404));
    expect(await academyCheck("f", "s", "e")).toBe("unknown");
    mockFetch(() => json({}, 503));
    expect(await academyCheck("f", "s", "e")).toBe("unknown");
  });
  it("erro de rede => unknown", async () => {
    mockFetch(() => {
      throw new Error("network down");
    });
    expect(await academyCheck("f", "s", "e")).toBe("unknown");
  });
});

describe("maybeRunAccessCheck", () => {
  it("sem academy_sub (equipe/admin): não confere, segue", async () => {
    const { client } = makeFakeAdmin();
    mockFetch(() => {
      throw new Error("não deveria chamar");
    });
    const d = await maybeRunAccessCheck(as(client), profile({ academy_sub: null }), "a@b.com");
    expect(d.action).toBe("allow");
  });

  it("active:false derruba (block)", async () => {
    const { client } = makeFakeAdmin({ tables: { profiles: [{ id: "u1", role: "user" }] } });
    mockFetch(() => json({ active: false }));
    const d = await maybeRunAccessCheck(as(client), profile(), "a@b.com");
    expect(d.action).toBe("block");
  });

  it("404 mantém (allow) e agenda nova tentativa (checked_at ~23h atrás)", async () => {
    const { client, store } = makeFakeAdmin({ tables: { profiles: [{ id: "u1", role: "user" }] } });
    mockFetch(() => json({}, 404));
    const d = await maybeRunAccessCheck(as(client), profile(), "a@b.com");
    expect(d.action).toBe("allow");
    const checked = Date.parse(store.tables.profiles[0].academy_checked_at as string);
    const ageH = (Date.now() - checked) / 3_600_000;
    expect(ageH).toBeGreaterThan(22);
    expect(ageH).toBeLessThan(24);
  });

  it("dentro de 24h não chama a Comunidade de novo", async () => {
    const { client } = makeFakeAdmin({ tables: { profiles: [{ id: "u1", role: "user" }] } });
    const fetchFn = vi.fn(() => json({ active: true }));
    vi.stubGlobal("fetch", fetchFn);
    const recent = new Date(Date.now() - 60_000).toISOString();
    const d = await maybeRunAccessCheck(as(client), profile({ academy_checked_at: recent }), "a@b.com");
    expect(d.action).toBe("allow");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
