import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Linha devolvida pelo "banco" (service role). Trocada em cada teste.
let ROW: Record<string, unknown> | null = null;

// supabaseAdmin() é a ÚNICA porta para a tabela office_credentials (service role).
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: ROW }) }) }),
    }),
  }),
}));

beforeAll(() => {
  process.env.OFFICE_KEYS_ENCRYPTION_KEY = "chave-de-teste-bem-comprida-abcdefg";
});

afterEach(() => {
  ROW = null;
  delete process.env.OFFICE_KEYS_FALLBACK_GLOBAL;
  delete process.env.ABLY_API_KEY;
  delete process.env.CF_REALTIME_APP_ID;
  delete process.env.CF_REALTIME_APP_SECRET;
});

describe("escolha de chave por sede", () => {
  it("sede SEM chave: lança 'não ativado' e NUNCA cai na chave global", async () => {
    // Chaves globais existem no servidor, mas o fallback está desligado (produção).
    process.env.ABLY_API_KEY = "global.key:secret";
    process.env.CF_REALTIME_APP_ID = "gid";
    process.env.CF_REALTIME_APP_SECRET = "gsec";
    ROW = null;
    const { officeAblyKey, officeMedia, officeActivation, OfficeNotActivatedError, NOT_ACTIVATED_MESSAGE } = await import(
      "@/lib/office-credentials"
    );
    await expect(officeAblyKey("sede-1")).rejects.toBeInstanceOf(OfficeNotActivatedError);
    await expect(officeMedia("sede-1")).rejects.toThrow(NOT_ACTIVATED_MESSAGE);
    expect(await officeActivation("sede-1")).toMatchObject({ ably: false, provider: null, activated: false });
  });

  it("usa a chave DA SEDE (decifrada) para Ably e Cloudflare", async () => {
    const { encryptSecret } = await import("@/lib/crypto/office-keys");
    ROW = {
      media_provider: "cloudflare",
      ably_key_cipher: encryptSecret("sedeA.key:segredoAbly"),
      cf_app_id: "appA",
      cf_app_secret_cipher: encryptSecret("cfSecretA"),
      cf_turn_key_id: null,
      cf_turn_token_cipher: null,
      livekit_url: null,
      livekit_api_key: null,
      livekit_api_secret_cipher: null,
    };
    const { officeAblyKey, officeMedia, officeActivation } = await import("@/lib/office-credentials");
    expect(await officeAblyKey("sedeA")).toBe("sedeA.key:segredoAbly");
    expect(await officeMedia("sedeA")).toMatchObject({
      provider: "cloudflare",
      cloudflare: { appId: "appA", appSecret: "cfSecretA", turnKeyId: null, turnToken: null },
    });
    expect(await officeActivation("sedeA")).toMatchObject({ ably: true, provider: "cloudflare", activated: true });
  });

  it("LiveKit: deriva o httpUrl a partir do wss://", async () => {
    const { encryptSecret } = await import("@/lib/crypto/office-keys");
    ROW = {
      media_provider: "livekit",
      ably_key_cipher: null,
      cf_app_id: null,
      cf_app_secret_cipher: null,
      cf_turn_key_id: null,
      cf_turn_token_cipher: null,
      livekit_url: "wss://x.livekit.cloud",
      livekit_api_key: "APIk",
      livekit_api_secret_cipher: encryptSecret("lkSecret"),
    };
    const { officeMedia } = await import("@/lib/office-credentials");
    const m = await officeMedia("s");
    expect(m).toMatchObject({
      provider: "livekit",
      livekit: { url: "wss://x.livekit.cloud", httpUrl: "https://x.livekit.cloud", apiKey: "APIk", apiSecret: "lkSecret" },
    });
  });

  it("ativação exige Ably E mídia: só Ably ainda é 'não ativada'", async () => {
    const { encryptSecret } = await import("@/lib/crypto/office-keys");
    ROW = {
      media_provider: null,
      ably_key_cipher: encryptSecret("sede.key:segredo"),
      cf_app_id: null,
      cf_app_secret_cipher: null,
      cf_turn_key_id: null,
      cf_turn_token_cipher: null,
      livekit_url: null,
      livekit_api_key: null,
      livekit_api_secret_cipher: null,
    };
    const { officeActivation, officeMedia, OfficeNotActivatedError } = await import("@/lib/office-credentials");
    expect(await officeActivation("s")).toMatchObject({ ably: true, provider: null, activated: false });
    await expect(officeMedia("s")).rejects.toBeInstanceOf(OfficeNotActivatedError);
  });

  it("fallback para chaves globais só com OFFICE_KEYS_FALLBACK_GLOBAL=1 (teste local)", async () => {
    ROW = null;
    process.env.ABLY_API_KEY = "global.k:s";
    process.env.CF_REALTIME_APP_ID = "gid";
    process.env.CF_REALTIME_APP_SECRET = "gsec";
    process.env.OFFICE_KEYS_FALLBACK_GLOBAL = "1";
    const { officeAblyKey, officeMedia } = await import("@/lib/office-credentials");
    expect(await officeAblyKey("s")).toBe("global.k:s");
    expect((await officeMedia("s")).provider).toBe("cloudflare");
  });
});

describe("status das chaves (tela do admin)", () => {
  it("mostra só os 4 últimos e NUNCA o segredo", async () => {
    ROW = {
      media_provider: "cloudflare",
      ably_key_last4: "3456",
      ably_verified_at: "2026-12-01T00:00:00Z",
      cf_app_id: "appA",
      cf_app_secret_cipher: "v1.aa.bb.ccSEGREDO",
      cf_app_secret_last4: "wxyz",
      cf_turn_key_id: null,
      cf_turn_token_cipher: null,
      cf_turn_token_last4: null,
      cf_verified_at: null,
      livekit_url: null,
      livekit_api_key: null,
      livekit_api_secret_cipher: null,
      livekit_api_secret_last4: null,
      livekit_verified_at: null,
    };
    const { officeCredentialsStatus } = await import("@/lib/office-credentials");
    const s = await officeCredentialsStatus("x");
    expect(JSON.stringify(s)).not.toContain("SEGREDO");
    expect(JSON.stringify(s)).not.toContain("v1.aa");
    expect(s.provider).toBe("cloudflare");
    expect(s.ably).toMatchObject({ set: true, last4: "3456" });
    expect(s.cloudflare).toMatchObject({ secretSet: true, secretLast4: "wxyz" });
  });
});
