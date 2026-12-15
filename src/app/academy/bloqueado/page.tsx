import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { communityUrl } from "@/lib/academy/config";

export const metadata: Metadata = { title: "Acesso não ativo", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Mostrada quando a conferência de acesso (item 2) deu active=false: a sessão já
 * foi encerrada em /academy/sair; aqui só explicamos e levamos à Comunidade.
 */
export default function Page() {
  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="pixel-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 text-center shadow-2xl shadow-black/40 sm:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--amber)]/15 text-[var(--amber)]">
            <Lock size={26} />
          </span>
          <h1 className="mt-4 font-pixel text-2xl text-white">Acesso não ativo</h1>
          <p className="mt-3 text-sm text-[var(--muted)]">Teu acesso a este recurso não está ativo. Fala com o suporte pela Comunidade.</p>
          <a href={communityUrl()} className="btn-primary mt-6 inline-flex h-11 w-full items-center justify-center">
            Voltar para a Comunidade
          </a>
        </div>
      </div>
    </div>
  );
}
