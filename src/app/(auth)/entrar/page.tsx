import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/AuthForms";
import { communityUrl } from "@/lib/academy/config";
import { safeNext } from "@/lib/safe-next";

export const metadata: Metadata = { title: "Entrar" };

const NOTICES: Record<string, string> = {
  confirmado: "E-mail confirmado! Entre para continuar.",
  "senha-alterada": "Senha alterada. Entre com a nova senha.",
  saiu: "Você saiu da sua conta.",
};

const ERRORS: Record<string, string> = {
  link: "O link expirou ou já foi usado. Peça um novo.",
  perfil: "Não encontramos seu perfil. Entre novamente.",
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Cadastro público desligado: a conta do cliente é criada pela Comunidade.
  const notice: React.ReactNode =
    sp.aviso === "comunidade" ? (
      <>
        As contas são criadas pela Comunidade.{" "}
        <a href={communityUrl()} className="font-medium underline">
          Abrir a Comunidade
        </a>
        . Já tem conta? Entre abaixo.
      </>
    ) : (
      (sp.aviso && NOTICES[sp.aviso]) || (sp.erro && ERRORS[sp.erro]) || undefined
    );
  return <LoginForm next={safeNext(sp.next)} notice={notice} />;
}
