import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.OFFICE_KEYS_ENCRYPTION_KEY = "chave-de-teste-bem-comprida-abcdefg";
});

describe("cifra das chaves da sede (AES-256-GCM)", () => {
  it("cifra e decifra (round-trip) sem deixar o segredo em claro", async () => {
    const { encryptSecret, decryptSecret, last4 } = await import("@/lib/crypto/office-keys");
    const plain = "app.minhaKey:umSegredoSuperSecreto";
    const blob = encryptSecret(plain);
    expect(blob.startsWith("v1.")).toBe(true);
    expect(blob).not.toContain(plain);
    expect(blob).not.toContain("umSegredo");
    expect(decryptSecret(blob)).toBe(plain);
    expect(last4(plain)).toBe("reto");
  });

  it("gera texto diferente a cada vez (IV aleatório) e decifra ambos", async () => {
    const { encryptSecret, decryptSecret } = await import("@/lib/crypto/office-keys");
    const a = encryptSecret("x");
    const b = encryptSecret("x");
    expect(a).not.toBe(b);
    expect(decryptSecret(a)).toBe("x");
    expect(decryptSecret(b)).toBe("x");
  });

  it("recusa texto cifrado adulterado ou malformado", async () => {
    const { encryptSecret, decryptSecret } = await import("@/lib/crypto/office-keys");
    const blob = encryptSecret("segredo");
    const parts = blob.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("aa") ? "bb" : "aa");
    expect(() => decryptSecret(parts.join("."))).toThrow();
    expect(() => decryptSecret("v1.aaa.bbb")).toThrow();
    expect(() => decryptSecret("texto-qualquer")).toThrow();
  });
});
