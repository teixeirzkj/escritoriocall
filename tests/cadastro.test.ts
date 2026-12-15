import { describe, expect, it, vi } from "vitest";

// /cadastro não cria conta: redireciona para o login com o aviso da Comunidade.
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({ redirect }));

describe("/cadastro (cadastro público desligado)", () => {
  it("redireciona para /entrar?aviso=comunidade e não renderiza formulário", async () => {
    const mod = await import("@/app/(auth)/cadastro/page");
    expect(() => mod.default()).toThrow("REDIRECT:/entrar?aviso=comunidade");
    expect(redirect).toHaveBeenCalledWith("/entrar?aviso=comunidade");
  });
});
