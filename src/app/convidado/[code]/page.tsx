import { Building2, Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { GuestGate } from "@/components/guest/GuestGate";
import { GUEST_UNAVAILABLE_MESSAGE, loadUsableLink } from "@/lib/guest/guests";
import { officeActivation } from "@/lib/office-credentials";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Convite de visitante", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Link de visitante: /convidado/<id-do-link>. Mostra a sede e o formulário (só o
 * nome); valida link e disponibilidade da sede antes de deixar pedir a entrada.
 * O convidado NÃO tem conta — o fluxo todo roda em GuestGate.
 */
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const valid = /^[0-9a-f-]{36}$/i.test(code);
  const admin = supabaseAdmin();
  const link = valid ? await loadUsableLink(admin, code) : null;

  if (!link) return <GuestMessage icon="clock" title="Link indisponível" body="Este link de visitante não funciona mais (venceu ou foi cancelado). Peça um novo a quem te convidou." />;

  const { data: office } = await admin.from("offices").select("id, name, academy_suspended").eq("id", link.office_id).maybeSingle();
  if (!office) return <GuestMessage title="Escritório não encontrado" body={GUEST_UNAVAILABLE_MESSAGE} />;

  const activation = await officeActivation(link.office_id);
  if (!activation.activated || office.academy_suspended) {
    return <GuestMessage title={office.name as string} body={GUEST_UNAVAILABLE_MESSAGE} />;
  }

  return <GuestGate code={code} officeName={office.name as string} />;
}

function GuestMessage({ title, body, icon = "building" }: { title: string; body: string; icon?: "building" | "clock" }) {
  const Icon = icon === "clock" ? Clock : Building2;
  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="pixel-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 text-center shadow-2xl shadow-black/40 sm:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--amber)]/15 text-[var(--amber)]">
            <Icon size={26} />
          </span>
          <h1 className="mt-4 font-pixel text-2xl text-white">{title}</h1>
          <p className="mt-3 text-sm text-[var(--muted)]">{body}</p>
          <Link href="/" className="btn-ghost mt-6 h-11 w-full">
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}
