import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Acesso pela Comunidade" };

/**
 * Cadastro público DESLIGADO (Academy Connect): as contas são criadas pela
 * Comunidade. A página não cria mais nada — leva ao login com o aviso.
 */
export default function Page() {
  redirect("/entrar?aviso=comunidade");
}
