import { Building2, Lock, Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { maybeRunAccessCheck } from "@/lib/academy/check";
import { communityUrl } from "@/lib/academy/config";
import { Logo } from "@/components/Logo";
import { OfficeClient } from "@/components/office/OfficeClient";
import { isOfficeManager, requireUser } from "@/lib/auth";
import { parseAvatar } from "@/lib/avatar";
import { NOT_ACTIVATED_MESSAGE, officeActivation } from "@/lib/office-credentials";
import { layoutSpecFor } from "@/lib/office-layout";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Office, Room, RoomInfo, UserSettings } from "@/lib/types";

export const metadata: Metadata = { title: "Escritório" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const path = `/escritorio/${slug}`;
  const { user, profile, supabase } = await requireUser(path);
  if (!profile.avatar_config) redirect(`/personagem?next=${encodeURIComponent(path)}`);

  const { data: officeRow } = await supabase.from("offices").select("*").eq("slug", slug).maybeSingle();
  if (!officeRow) notFound();
  const office = officeRow as Office;

  // Sede privada: só membros entram (o administrador da plataforma entra em qualquer uma).
  let { data: member } = await supabase
    .from("office_members")
    .select("role, banned")
    .eq("office_id", office.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member && profile.role === "admin") {
    const { data } = await supabase
      .from("office_members")
      .insert({ office_id: office.id, user_id: user.id, role: "member" })
      .select("role, banned")
      .single();
    member = data;
  }
  if (!member) redirect("/escritorio?erro=sem-acesso");
  if (member.banned) redirect("/escritorio?erro=banido");

  // Acesso da sede suspenso pela Comunidade (webhook access.revoked): o admin da
  // plataforma continua entrando; os demais veem a mensagem e voltam à Comunidade.
  if (office.academy_suspended && profile.role !== "admin") {
    return <AcademySuspended office={office} />;
  }

  // Conferência de acesso (item 2): só quem entrou pela Comunidade (academy_sub),
  // no máximo a cada 24 h. active=false encerra a sessão; falha de rede mantém.
  const check = await maybeRunAccessCheck(supabaseAdmin(), profile, user.email);
  if (check.action === "block") redirect("/academy/sair");

  const manager = await isOfficeManager(supabase, office.id);

  // Sede sem as chaves necessárias NÃO funciona: nenhuma chamada usa chaves
  // globais — a pessoa vê uma mensagem clara e o gestor/admin, o atalho de ativação.
  const activation = await officeActivation(office.id);
  if (!activation.activated) {
    return <NotActivated office={office} isAdmin={profile.role === "admin"} />;
  }

  const [{ data: rooms }, { data: invites }, { data: settingsRow }] = await Promise.all([
    supabase.from("rooms").select("*").eq("office_id", office.id).order("name"),
    supabase.from("room_members").select("room_id").eq("user_id", user.id),
    supabase.from("user_settings").select("*").eq("user_id", user.id).maybeSingle(),
  ]);
  const invited = new Set((invites ?? []).map((i) => i.room_id as string));
  const roomInfos: RoomInfo[] = ((rooms ?? []) as Room[]).map((r) => ({
    id: r.id,
    zoneKey: r.zone_key,
    name: r.name,
    capacity: r.capacity,
    isPrivate: r.is_private,
    canAccess: manager || !r.is_private || invited.has(r.id),
    lockedBy: ((r as unknown as { locked_by?: string | null }).locked_by ?? null) || null,
    theme: r.theme || null,
    logoUrl: r.logo_url || null,
  }));
  const layout = layoutSpecFor(office.layout, (rooms ?? []) as Room[]);
  const provider = activation.provider ?? "cloudflare";

  // Mesas fixas (nome de quem é dono de cada mesa). Lido com a chave do servidor:
  // a pessoa já foi validada como membro acima.
  const admin = supabaseAdmin();
  const { data: deskRows } = await admin
    .from("office_members")
    .select("user_id, desk")
    .eq("office_id", office.id)
    .not("desk", "is", null);
  const deskUserIds = (deskRows ?? []).map((d) => d.user_id as string);
  const { data: deskProfiles } = deskUserIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", deskUserIds)
    : { data: [] as { id: string; display_name: string }[] };
  const nameOf = new Map((deskProfiles ?? []).map((p) => [p.id as string, p.display_name as string]));
  const desks = (deskRows ?? []).map((d) => ({
    index: d.desk as number,
    userId: d.user_id as string,
    name: nameOf.get(d.user_id as string) ?? "Alguém",
  }));

  const settings: UserSettings = {
    user_id: user.id,
    mic_on_join: false,
    cam_on_join: false,
    audio_input_id: null,
    video_input_id: null,
    audio_output_id: null,
    master_volume: 1,
    show_names: true,
    ...((settingsRow as Partial<UserSettings> | null) ?? {}),
  };

  return (
    <OfficeClient
      // Mudou a estrutura (salas, mesas, lazer): recria o jogo com o mapa novo.
      key={`${office.id}:${provider}:${JSON.stringify(layout)}`}
      layout={layout}
      office={{
        id: office.id,
        slug: office.slug,
        name: office.name,
        proximityRadius: office.proximity_radius,
        proximityMode: office.proximity_mode,
        maxOnline: office.max_online,
        // Cadastro fechado: a equipe entra pelas contas criadas no painel (sem link de convite).
        inviteCode: null,
        logoUrl: office.logo_url || null,
        brandBackgrounds: office.slug === "sede",
        partyGames: Boolean((office as unknown as { party_games?: boolean }).party_games),
        mediaProvider: provider,
      }}
      rooms={roomInfos}
      desks={desks}
      me={{
        id: user.id,
        name: profile.display_name,
        avatar: parseAvatar(profile.avatar_config),
        isAdmin: profile.role === "admin",
        isManager: manager,
      }}
      settings={settings}
    />
  );
}

/** Tela mostrada quando a sede ainda não teve as chaves cadastradas pelo admin. */
function NotActivated({ office, isAdmin }: { office: Office; isAdmin: boolean }) {
  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="pixel-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 text-center shadow-2xl shadow-black/40 sm:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--amber)]/15 text-[var(--amber)]">
            <Building2 size={26} />
          </span>
          <h1 className="mt-4 font-pixel text-2xl text-white">{office.name}</h1>
          <p className="mt-3 text-sm text-[var(--muted)]">{NOT_ACTIVATED_MESSAGE}</p>
          {isAdmin && (
            <Link href={`/admin/escritorios/${office.id}`} className="btn-primary mt-6 inline-flex h-11 w-full items-center justify-center gap-2">
              <Settings size={16} /> Ativar esta sede
            </Link>
          )}
          <Link href="/escritorio" className="btn-ghost mt-3 h-11 w-full">
            Voltar
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Sede com acesso suspenso pela Comunidade (webhook access.revoked). */
function AcademySuspended({ office }: { office: Office }) {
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
          <h1 className="mt-4 font-pixel text-2xl text-white">{office.name}</h1>
          <p className="mt-3 text-sm text-[var(--muted)]">O acesso deste escritório não está ativo. Fale com o suporte pela Comunidade.</p>
          <a href={communityUrl()} className="btn-primary mt-6 inline-flex h-11 w-full items-center justify-center">
            Voltar para a Comunidade
          </a>
        </div>
      </div>
    </div>
  );
}
