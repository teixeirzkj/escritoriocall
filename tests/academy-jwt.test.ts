import { describe, expect, it } from "vitest";
import { AcademyTokenError, signAcademyToken, verifyAcademyToken } from "@/lib/academy/jwt";

const SECRET = "segredo-de-teste-bem-comprido-123456";
const AUDS = ["escritorio-virtual", "escritorio-virtual-duda"];
const NOW = 1_765_900_000;

function base(over: Record<string, unknown> = {}) {
  return {
    iss: "academy.teteatete.com.br",
    aud: "escritorio-virtual",
    sub: "pessoa-1",
    jti: "link-1",
    iat: NOW - 10,
    exp: NOW + 120,
    email: "Pessoa@Empresa.com.BR",
    name: "Nome da Pessoa",
    role: "MANAGER",
    company: { id: "grupo-1", name: "Agência X" },
    community: "FREDY",
    feature: "escritorio-virtual",
    ...over,
  };
}

const verify = (token: string, now = NOW) => verifyAcademyToken(token, { audiences: AUDS, secret: SECRET, nowSeconds: now });

describe("Academy JWT — link de entrada", () => {
  it("token válido: devolve o payload (e-mail em minúsculo)", () => {
    const p = verify(signAcademyToken(base(), SECRET));
    expect(p.email).toBe("pessoa@empresa.com.br");
    expect(p.role).toBe("MANAGER");
    expect(p.company).toEqual({ id: "grupo-1", name: "Agência X" });
    expect(p.feature).toBe("escritorio-virtual");
  });

  it("vencido: lança (code=expired), mas aceita dentro da tolerância de 30 s", () => {
    // exp 60 s no passado: fora da tolerância => expirado.
    const token = signAcademyToken(base({ exp: NOW - 60 }), SECRET);
    expect(() => verify(token)).toThrowError(AcademyTokenError);
    try {
      verify(token);
    } catch (e) {
      expect((e as AcademyTokenError).code).toBe("expired");
    }
    // exp só 20 s no passado: ainda passa (tolerância 30 s).
    expect(() => verify(signAcademyToken(base({ exp: NOW - 20 }), SECRET), NOW)).not.toThrow();
  });

  it("aud errado: recusa (code=bad_aud)", () => {
    const token = signAcademyToken(base({ aud: "tom-2-0" }), SECRET);
    try {
      verify(token);
      throw new Error("deveria ter lançado");
    } catch (e) {
      expect((e as AcademyTokenError).code).toBe("bad_aud");
    }
  });

  it("assinatura com outro segredo: recusa (code=bad_signature)", () => {
    const token = signAcademyToken(base(), "outro-segredo-qualquer");
    try {
      verify(token);
      throw new Error("deveria ter lançado");
    } catch (e) {
      expect((e as AcademyTokenError).code).toBe("bad_signature");
    }
  });

  it("emissor errado e campos faltando: recusam", () => {
    expect(() => verify(signAcademyToken(base({ iss: "outra" }), SECRET))).toThrowError(/Emissor/);
    expect(() => verify(signAcademyToken(base({ role: "CHEFE" }), SECRET))).toThrowError(AcademyTokenError);
    expect(() => verify(signAcademyToken(base({ company: {} }), SECRET))).toThrowError(AcademyTokenError);
  });

  it("formato inválido (não é JWT): recusa (code=bad_format)", () => {
    try {
      verify("isto.nao-e");
      throw new Error("deveria ter lançado");
    } catch (e) {
      expect((e as AcademyTokenError).code).toBe("bad_format");
    }
  });
});
