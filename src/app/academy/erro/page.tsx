import { AlertTriangle } from "lucide-react";
import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { communityUrl } from "@/lib/academy/config";

export const metadata: Metadata = { title: "Acesso pela Comunidade", robots: { index: false } };
export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  desligado: "A integração com a Comunidade ainda não foi ligada neste projeto. Fale com o suporte pela Comunidade.",
  expirado: "Este link de entrada expirou (ele vale por pouco tempo). Volte à Comunidade e clique de novo no botão do Escritório.",
  reaproveitado: "Este link já foi usado. Cada acesso gera um link novo: volte à Comunidade e clique de novo no botão do Escritório.",
  projeto: "Este link não é deste projeto.",
  cheio: "A sua sede atingiu o limite de pessoas. Fale com o gestor.",
  sessao: "Não foi possível abrir a sua sessão agora. Volte à Comunidade e clique de novo no botão do Escritório.",
};
const FALLBACK = "Não foi possível validar o seu acesso. Volte à Comunidade e clique de novo no botão do Escritório.";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { motivo } = await searchParams;
  const message = (motivo && MESSAGES[motivo]) || FALLBACK;
  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="pixel-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 text-center shadow-2xl shadow-black/40 sm:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--coral)]/15 text-[var(--coral)]">
            <AlertTriangle size={26} />
          </span>
          <h1 className="mt-4 font-pixel text-2xl text-white">Acesso pela Comunidade</h1>
          <p className="mt-3 text-sm text-[var(--muted)]">{message}</p>
          <a href={communityUrl()} className="btn-primary mt-6 inline-flex h-11 w-full items-center justify-center">
            Voltar para a Comunidade
          </a>
        </div>
      </div>
    </div>
  );
}
