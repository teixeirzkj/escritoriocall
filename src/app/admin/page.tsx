import { CheckCircle2, CircleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { integrationStatus } from "@/lib/env";
import { officeActivation } from "@/lib/office-credentials";
import { presenceMembers } from "@/lib/realtime/ably-server";
import { ch } from "@/lib/realtime/channels";
import type { Office } from "@/lib/types";

export const metadata: Metadata = { title: "Administração" };

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}
export const dynamic = "force-dynamic";

export default async function Page() {
  const { supabase } = await requireAdmin();
  const status = integrationStatus();
  const since = hoursAgoIso(24);
  const [users, offices, rooms, msgs] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }),
    supabase.from("offices").select("*").order("created_at"),
    supabase.from("rooms").select("id", { count: "exact", head: true }),
    supabase.from("messages").select("id", { count: "exact", head: true }).gte("created_at", since),
  ]);

  const officeList = (offices.data ?? []) as Office[];
  // Presença é por sede agora: cada sede usa a chave do Ably dela.
  const online = await Promise.all(
    officeList.map(async (o) => {
      const act = await officeActivation(o.id).catch(() => null);
      if (!act?.ably) return { office: o, count: null as number | null, names: [] as string[], activated: Boolean(act?.activated) };
      try {
        const members = await presenceMembers(o.id, ch.office(o.id));
        const uniq = new Map(members.map((m) => [m.clientId, (m.data as { name?: string })?.name ?? "Pessoa"]));
        return { office: o, count: uniq.size, names: Array.from(uniq.values()), activated: act.activated };
      } catch {
        return { office: o, count: null, names: [], activated: act.activated };
      }
    }),
  );

  const stats = [
    { label: "Usuários cadastrados", value: users.count ?? 0 },
    { label: "Escritórios", value: officeList.length },
    { label: "Salas de reunião", value: rooms.count ?? 0 },
    { label: "Mensagens (24h)", value: msgs.count ?? 0 },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-pixel text-3xl text-white">Visão geral</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">Situação da plataforma agora.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="card p-4">
            <div className="text-2xl font-semibold tabular-nums text-white">{s.value}</div>
            <div className="text-xs text-[var(--muted)]">{s.label}</div>
          </div>
        ))}
      </div>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold text-white">Online agora</h2>
        <ul className="divide-y divide-white/5">
          {online.map(({ office, count, names, activated }) => (
            <li key={office.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <Link href={`/admin/escritorios/${office.id}`} className="font-medium text-white hover:underline">{office.name}</Link>
                {names.length > 0 && <p className="text-xs text-[var(--muted)]">{names.slice(0, 8).join(", ")}{names.length > 8 ? "…" : ""}</p>}
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs ${activated ? "bg-white/5 text-[var(--text)]" : "bg-[var(--amber)]/15 text-[var(--amber)]"}`}>
                {!activated ? "não ativada" : count === null ? "—" : `${count} online`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 font-semibold text-white">Integrações do servidor</h2>
        <p className="mb-4 text-xs text-[var(--muted)]">
          As chaves de Ably, Cloudflare Realtime e LiveKit agora são <strong className="text-white">por sede</strong> (cadastradas em
          cada cliente, em Clientes e sedes). Aqui ficam só os segredos globais do servidor.
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {[
            ["Supabase (autenticação e banco)", status.supabase],
            ["Supabase — chave secreta (gestão de usuários)", status.supabaseSecret],
            ["OFFICE_KEYS_ENCRYPTION_KEY (cifra as chaves das sedes)", status.officeKeys],
            ["Fallback para chaves globais (só teste local)", status.globalFallback],
          ].map(([label, ok]) => (
            <li key={label as string} className="flex items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2.5 text-sm">
              {ok ? <CheckCircle2 size={16} className="text-emerald-400" /> : <CircleAlert size={16} className="text-[var(--amber)]" />}
              <span className="text-[var(--text)]">{label}</span>
              <span className={`ml-auto text-xs ${ok ? "text-emerald-300" : "text-[var(--amber)]"}`}>{ok ? "ligado" : "—"}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
