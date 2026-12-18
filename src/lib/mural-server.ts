import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveApprovedGuest } from "@/lib/guest/guests";
import {
  isExpired,
  MURAL_MAX_CARDS,
  parseCardInput,
  sortCards,
  type MuralCard,
  type MuralColor,
} from "@/lib/mural";

/**
 * MURAL no servidor. As funções recebem o cliente do service role (DI) para serem
 * testáveis com o fake em memória (tests/stubs/fake-admin.ts). Toda regra de
 * permissão é conferida aqui: membro da sede escreve; convidado só lê; card de
 * outra sede não existe para quem pergunta.
 */

/** Erro com status HTTP (a rota converte em resposta). */
export class MuralError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type MuralActor = { kind: "member"; userId: string } | { kind: "guest"; guestId: string };

export interface MuralAccess {
  officeId: string;
  canWrite: boolean;
  /** Conta do membro (null para convidado). */
  userId: string | null;
}

export interface CardRow {
  id: string;
  office_id: string;
  author_id: string | null;
  title: string;
  body: string;
  color: MuralColor;
  image_path: string | null;
  link_url: string | null;
  expires_at: string | null;
  pinned: boolean;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** O caminho da imagem é da pasta desta sede e tem o formato que o servidor gera. */
export function isValidImagePath(officeId: string, path: string): boolean {
  return new RegExp(`^${UUID}/${UUID}\\.(jpg|png|webp)$`).test(path) && path.startsWith(`${officeId}/`);
}

/** Confere o tipo real da imagem pelos primeiros bytes (não confia no nome/tipo enviado). */
export function sniffImage(b: Uint8Array): { mime: string; ext: "png" | "jpg" | "webp" } | null {
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

/**
 * Quem está pedindo pode ver/escrever no mural desta sede?
 * - membro ativo (não banido) da sede: vê e escreve;
 * - convidado aprovado DESTA sede: só vê;
 * - qualquer outro caso: 403.
 */
export async function resolveMuralAccess(sb: SupabaseClient, officeId: string, actor: MuralActor, now = Date.now()): Promise<MuralAccess> {
  if (actor.kind === "member") {
    const { data: m } = await sb
      .from("office_members")
      .select("role, banned")
      .eq("office_id", officeId)
      .eq("user_id", actor.userId)
      .maybeSingle();
    const row = m as { role: string; banned: boolean } | null;
    if (!row) throw new MuralError(403, "Você não é membro deste escritório.");
    if (row.banned) throw new MuralError(403, "Seu acesso a este escritório foi removido.");
    return { officeId, canWrite: true, userId: actor.userId };
  }
  const resolved = await resolveApprovedGuest(sb, actor.guestId, now);
  if (!resolved) throw new MuralError(403, "Sua entrada não está liberada.");
  if (resolved.guest.office_id !== officeId) throw new MuralError(403, "Convidado de outro escritório.");
  return { officeId, canWrite: false, userId: null };
}

function assertCanWrite(access: MuralAccess): string {
  if (!access.canWrite || !access.userId) throw new MuralError(403, "Convidados podem ver o mural, mas não podem mexer nos cards.");
  return access.userId;
}

async function namesOf(sb: SupabaseClient, ids: (string | null)[]): Promise<Map<string, string>> {
  const uniq = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!uniq.length) return new Map();
  const { data } = await sb.from("profiles").select("id, display_name").in("id", uniq);
  return new Map(((data ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
}

export function toCard(r: CardRow, names: Map<string, string>, imageUrl: string | null): MuralCard {
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    color: r.color,
    imageUrl,
    linkUrl: r.link_url,
    expiresAt: r.expires_at,
    pinned: r.pinned,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    authorId: r.author_id,
    authorName: (r.author_id && names.get(r.author_id)) || "Alguém",
    edited: r.updated_by != null,
    editedByName: r.updated_by ? names.get(r.updated_by) ?? "Alguém" : null,
  };
}

/**
 * Cards do mural da sede. "active" = no mural (sem validade ou ainda válidos);
 * "expired" = vencidos (só quem edita vê). Já em ordem: fixados, depois os mais novos.
 */
export async function listCards(
  sb: SupabaseClient,
  access: MuralAccess,
  view: "active" | "expired",
  now = Date.now(),
): Promise<{ rows: CardRow[]; names: Map<string, string> }> {
  if (view === "expired") assertCanWrite(access);
  const { data, error } = await sb.from("office_board_cards").select("*").eq("office_id", access.officeId);
  if (error) throw error;
  const all = (data ?? []) as CardRow[];
  const rows = all.filter((r) => (view === "expired" ? isExpired(r, now) : !isExpired(r, now)));
  const sorted = sortCards(rows.map((r) => ({ ...r, createdAt: r.created_at }))).map(({ createdAt: _c, ...r }) => r as CardRow);
  const names = await namesOf(sb, sorted.flatMap((r) => [r.author_id, r.updated_by]));
  return { rows: sorted, names };
}

/** Card desta sede (card de outra sede = "não encontrado", sem dizer que existe). */
export async function loadCard(sb: SupabaseClient, officeId: string, id: string): Promise<CardRow> {
  const { data } = await sb.from("office_board_cards").select("*").eq("id", id).maybeSingle();
  const row = data as CardRow | null;
  if (!row || row.office_id !== officeId) throw new MuralError(404, "Esse card não existe mais neste mural.");
  return row;
}

/** Cria um card (qualquer membro). Valida tudo de novo no servidor. */
export async function createCard(
  sb: SupabaseClient,
  access: MuralAccess,
  raw: unknown,
  imagePath: string | null,
  now = Date.now(),
): Promise<CardRow> {
  const userId = assertCanWrite(access);
  const parsed = parseCardInput(raw, now);
  if (!parsed.ok) throw new MuralError(400, parsed.error);
  if (imagePath && !isValidImagePath(access.officeId, imagePath)) throw new MuralError(400, "Imagem inválida.");
  const { data: existing } = await sb.from("office_board_cards").select("id").eq("office_id", access.officeId);
  if (((existing ?? []) as unknown[]).length >= MURAL_MAX_CARDS) {
    throw new MuralError(409, `O mural está cheio (${MURAL_MAX_CARDS} cards). Apague alguns cards antigos ou vencidos.`);
  }
  const v = parsed.value;
  const at = new Date(now).toISOString();
  const { data, error } = await sb
    .from("office_board_cards")
    .insert({
      office_id: access.officeId,
      author_id: userId,
      title: v.title,
      body: v.body,
      color: v.color,
      image_path: imagePath,
      link_url: v.linkUrl,
      expires_at: v.expiresAt,
      pinned: v.pinned,
      created_at: at,
      updated_at: at,
      updated_by: null,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as CardRow;
}

export type CardPatch =
  /** Edição do conteúdo. image: undefined = mantém; null = remove; string = nova imagem. */
  | { kind: "edit"; input: unknown; image?: string | null }
  | { kind: "pin"; pinned: boolean }
  /** Volta um card vencido para o mural (sem validade). */
  | { kind: "reactivate" };

/**
 * Altera um card (qualquer membro, inclusive cards de outras pessoas).
 * Devolve o card novo e a imagem antiga que deixou de ser usada (para apagar do Storage).
 */
export async function patchCard(
  sb: SupabaseClient,
  access: MuralAccess,
  id: string,
  patch: CardPatch,
  now = Date.now(),
): Promise<{ row: CardRow; oldImage: string | null }> {
  const userId = assertCanWrite(access);
  const cur = await loadCard(sb, access.officeId, id);
  let upd: Partial<CardRow>;
  let oldImage: string | null = null;
  if (patch.kind === "pin") {
    upd = { pinned: Boolean(patch.pinned) };
  } else if (patch.kind === "reactivate") {
    upd = { expires_at: null };
  } else {
    const parsed = parseCardInput(patch.input, now);
    if (!parsed.ok) throw new MuralError(400, parsed.error);
    const v = parsed.value;
    upd = {
      title: v.title,
      body: v.body,
      color: v.color,
      link_url: v.linkUrl,
      expires_at: v.expiresAt,
      pinned: v.pinned,
      updated_at: new Date(now).toISOString(),
      updated_by: userId,
    };
    if (patch.image !== undefined) {
      if (patch.image && !isValidImagePath(access.officeId, patch.image)) throw new MuralError(400, "Imagem inválida.");
      upd.image_path = patch.image;
      if (cur.image_path && cur.image_path !== patch.image) oldImage = cur.image_path;
    }
  }
  const { data, error } = await sb
    .from("office_board_cards")
    .update(upd)
    .eq("id", id)
    .eq("office_id", access.officeId)
    .select("*")
    .single();
  if (error) throw error;
  return { row: data as CardRow, oldImage };
}

/** Apaga um card (qualquer membro). Devolve a imagem a apagar do Storage. */
export async function deleteCard(sb: SupabaseClient, access: MuralAccess, id: string): Promise<{ row: CardRow; image: string | null }> {
  assertCanWrite(access);
  const cur = await loadCard(sb, access.officeId, id);
  const { error } = await sb.from("office_board_cards").delete().eq("id", id).eq("office_id", access.officeId);
  if (error) throw error;
  return { row: cur, image: cur.image_path };
}

/** Marca o mural da sede como visto agora (some a bolinha de novidade). */
export async function markSeen(sb: SupabaseClient, access: MuralAccess, now = Date.now()): Promise<void> {
  if (!access.userId) return; // convidado: guardado só no navegador
  const { error } = await sb
    .from("office_board_seen")
    .upsert({ office_id: access.officeId, user_id: access.userId, seen_at: new Date(now).toISOString() }, { onConflict: "office_id,user_id" });
  if (error) throw error;
}

/**
 * Situação para a bolinha de novidade: quando foi postado o card mais novo (de outra
 * pessoa, ainda no mural) e quando a pessoa abriu o mural pela última vez.
 */
export async function muralStatus(
  sb: SupabaseClient,
  access: MuralAccess,
  now = Date.now(),
): Promise<{ latestAt: string | null; seenAt: string | null; count: number }> {
  const { data } = await sb.from("office_board_cards").select("author_id, created_at, expires_at").eq("office_id", access.officeId);
  const active = ((data ?? []) as Pick<CardRow, "author_id" | "created_at" | "expires_at">[]).filter((r) => !isExpired(r, now));
  let latestAt: string | null = null;
  for (const r of active) if (r.author_id !== access.userId && (!latestAt || r.created_at > latestAt)) latestAt = r.created_at;
  let seenAt: string | null = null;
  if (access.userId) {
    const { data: s } = await sb
      .from("office_board_seen")
      .select("seen_at")
      .eq("office_id", access.officeId)
      .eq("user_id", access.userId)
      .maybeSingle();
    seenAt = (s as { seen_at: string } | null)?.seen_at ?? null;
  }
  return { latestAt, seenAt, count: active.length };
}
