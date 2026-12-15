import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Coração dos CONVIDADOS no servidor. Funções que mexem no banco recebem o
 * cliente do service role (DI) para serem testáveis com um fake em memória; as
 * regras de tempo (timeout de 5 min, validade de 24 h, expiração curta) ficam
 * em funções puras testáveis sem relógio nem banco.
 *
 * Um convidado NÃO tem conta: a "sessão" é uma linha em office_guests. O cookie
 * assinado (cookie.ts) só diz qual linha é. Tudo é reconferido aqui.
 */

/** Um link vale por até 24 h a partir da criação. */
export const GUEST_LINK_TTL_MS = 24 * 60 * 60 * 1000;
/** Sem ninguém liberar em 5 min, o pedido vira "timeout". */
export const GUEST_APPROVAL_TIMEOUT_MS = 5 * 60 * 1000;
/** Máximo de convidados dentro ao mesmo tempo, por sede. */
export const MAX_CONCURRENT_GUESTS = 10;
/**
 * Sessão sem sinal de vida por mais que isto é encerrada (fechou a aba). O
 * navegador do convidado dá um "heartbeat" (status/token) a cada ~20 s, bem
 * abaixo deste limite, então um convidado ativo nunca cai por engano.
 */
export const GUEST_IDLE_MS = 150 * 1000;

/** Mensagem mostrada quando a sede não está ativada/suspensa (sem chaves etc.). */
export const GUEST_UNAVAILABLE_MESSAGE = "Este escritório não está disponível no momento.";

export type GuestStatus = "pending" | "approved" | "denied" | "left";
/** Status "efetivo" visto pelo convidado: inclui os calculados por tempo. */
export type EffectiveGuestStatus = GuestStatus | "timeout" | "expired";

export interface GuestLinkRow {
  id: string;
  office_id: string;
  created_by: string | null;
  room_id: string | null;
  expires_at: string;
  canceled_at: string | null;
}

export interface GuestRow {
  id: string;
  office_id: string;
  link_id: string;
  name: string;
  status: GuestStatus;
  approved_by: string | null;
  requested_at: string;
  decided_at: string | null;
  entered_at: string | null;
  left_at: string | null;
  last_seen_at: string | null;
}

const LINK_COLS = "id, office_id, created_by, room_id, expires_at, canceled_at";
const GUEST_COLS =
  "id, office_id, link_id, name, status, approved_by, requested_at, decided_at, entered_at, left_at, last_seen_at";

// --- Regras puras (sem banco) -----------------------------------------------

/** O link ainda pode ser usado agora? */
export function linkUsable(link: Pick<GuestLinkRow, "expires_at" | "canceled_at">, now: number): boolean {
  if (link.canceled_at) return false;
  return new Date(link.expires_at).getTime() > now;
}

/**
 * Status efetivo de um convidado, combinando o status guardado com o tempo:
 *  - pending há mais de 5 min -> "timeout" (ninguém liberou);
 *  - approved mas o link venceu/cancelou -> "expired" (derruba quem está dentro);
 *  - approved mas sem sinal de vida recente -> "expired" (fechou a aba);
 *  - caso contrário, o próprio status guardado.
 */
export function effectiveGuestStatus(
  guest: Pick<GuestRow, "status" | "requested_at" | "last_seen_at">,
  link: Pick<GuestLinkRow, "expires_at" | "canceled_at"> | null,
  now: number,
): EffectiveGuestStatus {
  if (guest.status === "denied") return "denied";
  if (guest.status === "left") return "left";
  if (guest.status === "pending") {
    if (now - new Date(guest.requested_at).getTime() > GUEST_APPROVAL_TIMEOUT_MS) return "timeout";
    return "pending";
  }
  // approved
  if (!link || !linkUsable(link, now)) return "expired";
  if (guest.last_seen_at && now - new Date(guest.last_seen_at).getTime() > GUEST_IDLE_MS) return "expired";
  return "approved";
}

// --- Operações no banco (service role) --------------------------------------

/** Cria um link de convidado (validade de 24 h). Qualquer membro pode gerar. */
export async function createGuestLink(
  sb: SupabaseClient,
  args: { officeId: string; createdBy: string; roomId: string | null },
  now = Date.now(),
): Promise<GuestLinkRow> {
  const expires = new Date(now + GUEST_LINK_TTL_MS).toISOString();
  const { data, error } = await sb
    .from("office_guest_links")
    .insert({ office_id: args.officeId, created_by: args.createdBy, room_id: args.roomId, expires_at: expires })
    .select(LINK_COLS)
    .single();
  if (error) throw error;
  return data as GuestLinkRow;
}

/** Cancela um link (para de aceitar novos pedidos; derruba quem entrou por ele). */
export async function cancelGuestLink(sb: SupabaseClient, linkId: string, officeId: string): Promise<void> {
  const { error } = await sb
    .from("office_guest_links")
    .update({ canceled_at: new Date().toISOString() })
    .eq("id", linkId)
    .eq("office_id", officeId)
    .is("canceled_at", null);
  if (error) throw error;
}

export async function loadLink(sb: SupabaseClient, linkId: string): Promise<GuestLinkRow | null> {
  const { data } = await sb.from("office_guest_links").select(LINK_COLS).eq("id", linkId).maybeSingle();
  return (data as GuestLinkRow | null) ?? null;
}

/** Carrega o link só se ainda for usável agora (não vencido/cancelado), senão null. */
export async function loadUsableLink(sb: SupabaseClient, linkId: string): Promise<GuestLinkRow | null> {
  const link = await loadLink(sb, linkId);
  return link && linkUsable(link, Date.now()) ? link : null;
}

export async function loadGuest(sb: SupabaseClient, guestId: string): Promise<GuestRow | null> {
  const { data } = await sb.from("office_guests").select(GUEST_COLS).eq("id", guestId).maybeSingle();
  return (data as GuestRow | null) ?? null;
}

/** Quantos convidados estão dentro agora (aprovados, não saíram), por sede. */
export async function countActiveGuests(sb: SupabaseClient, officeId: string, now = Date.now()): Promise<number> {
  const { data } = await sb
    .from("office_guests")
    .select("last_seen_at, entered_at")
    .eq("office_id", officeId)
    .eq("status", "approved");
  const rows = (data ?? []) as { last_seen_at: string | null; entered_at: string | null }[];
  // Conta quem deu sinal de vida recente (ou acabou de ser aprovado e ainda não deu).
  return rows.filter((r) => {
    const seen = r.last_seen_at ?? r.entered_at;
    return !seen || now - new Date(seen).getTime() <= GUEST_IDLE_MS;
  }).length;
}

/**
 * Cria um pedido de entrada (status pending) para um link válido. Devolve o
 * convidado criado. Lança se o link não vale mais (vencido/cancelado).
 */
export async function createGuestRequest(
  sb: SupabaseClient,
  args: { link: GuestLinkRow; name: string },
  now = Date.now(),
): Promise<GuestRow> {
  if (!linkUsable(args.link, now)) throw new Error("link_invalido");
  const name = args.name.trim().slice(0, 40) || "Convidado";
  const { data, error } = await sb
    .from("office_guests")
    .insert({ office_id: args.link.office_id, link_id: args.link.id, name, status: "pending" })
    .select(GUEST_COLS)
    .single();
  if (error) throw error;
  return data as GuestRow;
}

export type DecideResult =
  | { ok: true; guest: GuestRow }
  | { ok: false; reason: "not_pending" | "not_found" };

/**
 * Aprova ou recusa um pedido. Só age sobre pedidos ainda "pending" (evita duas
 * pessoas respondendo em corrida). Na aprovação marca entrada e sinal de vida.
 */
export async function decideGuest(
  sb: SupabaseClient,
  args: { guestId: string; approverId: string; accept: boolean },
  now = Date.now(),
): Promise<DecideResult> {
  const guest = await loadGuest(sb, args.guestId);
  if (!guest) return { ok: false, reason: "not_found" };
  if (guest.status !== "pending") return { ok: false, reason: "not_pending" };
  const iso = new Date(now).toISOString();
  const patch = args.accept
    ? { status: "approved", approved_by: args.approverId, decided_at: iso, entered_at: iso, last_seen_at: iso }
    : { status: "denied", approved_by: args.approverId, decided_at: iso };
  const { data, error } = await sb
    .from("office_guests")
    .update(patch)
    .eq("id", args.guestId)
    .eq("status", "pending") // só se ainda estiver pendente
    .select(GUEST_COLS)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, reason: "not_pending" };
  return { ok: true, guest: data as GuestRow };
}

/** Marca o sinal de vida (heartbeat) de um convidado aprovado. */
export async function touchGuest(sb: SupabaseClient, guestId: string, now = Date.now()): Promise<void> {
  await sb.from("office_guests").update({ last_seen_at: new Date(now).toISOString() }).eq("id", guestId).eq("status", "approved");
}

/** Encerra a sessão (o convidado clicou em "Sair"). */
export async function leaveGuest(sb: SupabaseClient, guestId: string, now = Date.now()): Promise<void> {
  await sb
    .from("office_guests")
    .update({ status: "left", left_at: new Date(now).toISOString() })
    .eq("id", guestId)
    .in("status", ["approved", "pending"]);
}

/** Ids das salas que o convidado pode entrar (abertas = não privadas) na sede. */
export async function accessibleGuestRoomIds(sb: SupabaseClient, officeId: string): Promise<Set<string>> {
  const { data } = await sb.from("rooms").select("id, is_private").eq("office_id", officeId);
  const rows = (data ?? []) as { id: string; is_private: boolean }[];
  return new Set(rows.filter((r) => !r.is_private).map((r) => r.id));
}

export interface ResolvedGuest {
  guest: GuestRow;
  link: GuestLinkRow;
}

/**
 * Para as rotas de token/chat: devolve o convidado SOMENTE se estiver aprovado,
 * o link ainda valer e a sessão não ter expirado. Null caso contrário. Também
 * registra o sinal de vida (cada chamada conta como heartbeat).
 */
export async function resolveApprovedGuest(sb: SupabaseClient, guestId: string, now = Date.now()): Promise<ResolvedGuest | null> {
  const guest = await loadGuest(sb, guestId);
  if (!guest) return null;
  const link = await loadLink(sb, guest.link_id);
  if (effectiveGuestStatus(guest, link, now) !== "approved" || !link) return null;
  await touchGuest(sb, guestId, now);
  return { guest, link };
}

export interface ActiveLinkRow {
  id: string;
  createdByName: string | null;
  roomName: string | null;
  expires_at: string;
  created_at: string;
}

/** Links de convidado ainda válidos (não vencidos/cancelados) da sede, para o gestor cancelar. */
export async function listActiveGuestLinks(sb: SupabaseClient, officeId: string, now = Date.now()): Promise<ActiveLinkRow[]> {
  const { data } = await sb
    .from("office_guest_links")
    .select("id, created_by, room_id, expires_at, created_at, canceled_at")
    .eq("office_id", officeId)
    .is("canceled_at", null)
    .order("created_at", { ascending: false });
  const rows = ((data ?? []) as (GuestLinkRow & { created_at: string })[]).filter((l) => new Date(l.expires_at).getTime() > now);
  if (!rows.length) return [];
  const creatorIds = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean) as string[]));
  const { data: profs } = creatorIds.length
    ? await sb.from("profiles").select("id, display_name").in("id", creatorIds)
    : { data: [] as { id: string; display_name: string }[] };
  const nameById = new Map(((profs ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  const roomIds = Array.from(new Set(rows.map((r) => r.room_id).filter(Boolean) as string[]));
  const { data: rooms } = roomIds.length ? await sb.from("rooms").select("id, name").in("id", roomIds) : { data: [] as { id: string; name: string }[] };
  const roomById = new Map(((rooms ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  return rows.map((r) => ({
    id: r.id,
    createdByName: r.created_by ? nameById.get(r.created_by) ?? null : null,
    roomName: r.room_id ? roomById.get(r.room_id) ?? null : null,
    expires_at: r.expires_at,
    created_at: r.created_at,
  }));
}

export interface GuestLogRow {
  id: string;
  name: string;
  status: GuestStatus;
  createdByName: string | null;
  approvedByName: string | null;
  roomName: string | null;
  requested_at: string;
  entered_at: string | null;
  left_at: string | null;
}

/**
 * Lista os convidados do dia (para a tela da sede): nome, status, quem gerou,
 * quem aprovou, horários. Sem conteúdo. Resolve nomes com uma leitura extra.
 */
export async function listTodayGuests(sb: SupabaseClient, officeId: string, now = Date.now()): Promise<GuestLogRow[]> {
  const since = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const { data } = await sb
    .from("office_guests")
    .select("id, name, status, approved_by, link_id, requested_at, entered_at, left_at")
    .eq("office_id", officeId)
    .gte("requested_at", since)
    .order("requested_at", { ascending: false });
  const rows = (data ?? []) as {
    id: string;
    name: string;
    status: GuestStatus;
    approved_by: string | null;
    link_id: string;
    requested_at: string;
    entered_at: string | null;
    left_at: string | null;
  }[];
  if (!rows.length) return [];

  const linkIds = Array.from(new Set(rows.map((r) => r.link_id)));
  const { data: links } = await sb.from("office_guest_links").select("id, created_by, room_id").in("id", linkIds);
  const linkById = new Map(((links ?? []) as { id: string; created_by: string | null; room_id: string | null }[]).map((l) => [l.id, l]));

  const roomIds = Array.from(new Set(((links ?? []) as { room_id: string | null }[]).map((l) => l.room_id).filter(Boolean) as string[]));
  const { data: rooms } = roomIds.length ? await sb.from("rooms").select("id, name").in("id", roomIds) : { data: [] as { id: string; name: string }[] };
  const roomById = new Map(((rooms ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));

  const profileIds = Array.from(
    new Set([
      ...rows.map((r) => r.approved_by).filter(Boolean),
      ...((links ?? []) as { created_by: string | null }[]).map((l) => l.created_by).filter(Boolean),
    ] as string[]),
  );
  const { data: profs } = profileIds.length
    ? await sb.from("profiles").select("id, display_name").in("id", profileIds)
    : { data: [] as { id: string; display_name: string }[] };
  const nameById = new Map(((profs ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));

  return rows.map((r) => {
    const link = linkById.get(r.link_id);
    return {
      id: r.id,
      name: r.name,
      status: r.status,
      createdByName: link?.created_by ? nameById.get(link.created_by) ?? null : null,
      approvedByName: r.approved_by ? nameById.get(r.approved_by) ?? null : null,
      roomName: link?.room_id ? roomById.get(link.room_id) ?? null : null,
      requested_at: r.requested_at,
      entered_at: r.entered_at,
      left_at: r.left_at,
    };
  });
}
