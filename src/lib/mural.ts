/**
 * MURAL da sede: regras compartilhadas entre o navegador e o servidor (sem banco).
 * Paleta, limites, validação dos campos de um card, link http/https, validade e
 * textos de data em português ("há 2 h", "some em 3 dias").
 */
import { z } from "zod";

/** Cores dos post-its (a chave é o que fica no banco). */
export const MURAL_COLORS = [
  { key: "amarelo", label: "Amarelo", bg: "#fff3a6", edge: "#e8d55c", ink: "#3d3510" },
  { key: "rosa", label: "Rosa", bg: "#ffd1e0", edge: "#eea0ba", ink: "#4a1d2c" },
  { key: "verde", label: "Verde", bg: "#ccf2c9", edge: "#8fd28a", ink: "#173b15" },
  { key: "azul", label: "Azul", bg: "#cde6ff", edge: "#8fbde8", ink: "#13304d" },
  { key: "laranja", label: "Laranja", bg: "#ffdcb3", edge: "#f0ad66", ink: "#4a2a0b" },
  { key: "lilas", label: "Lilás", bg: "#e4d6ff", edge: "#b9a0ee", ink: "#2e1d52" },
] as const;

export type MuralColor = (typeof MURAL_COLORS)[number]["key"];
export const MURAL_COLOR_KEYS = MURAL_COLORS.map((c) => c.key) as [MuralColor, ...MuralColor[]];
export const DEFAULT_MURAL_COLOR: MuralColor = "amarelo";

export function colorInfo(key: string) {
  return MURAL_COLORS.find((c) => c.key === key) ?? MURAL_COLORS[0];
}

export const MURAL_TITLE_MAX = 80;
export const MURAL_BODY_MAX = 1000;
export const MURAL_LINK_MAX = 500;
/** Cards por sede (no mural + vencidos). Protege contra abuso; dá para apagar os antigos. */
export const MURAL_MAX_CARDS = 300;
/** Imagem enviada ao servidor (depois de reduzida no navegador). */
export const MURAL_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** Lado maior da imagem depois de reduzida no navegador (px). */
export const MURAL_IMAGE_MAX_SIDE = 1600;
/** Validade máxima: um ano e pouco à frente. */
export const MURAL_EXPIRES_MAX_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * Normaliza o link digitado: aceita "www.site.com" (vira https://), recusa tudo que
 * não for http/https (javascript:, data:, ftp:...). Vazio = sem link.
 */
export function normalizeLink(raw: string | null | undefined): { ok: true; url: string | null } | { ok: false; error: string } {
  const s = (raw ?? "").trim();
  if (!s) return { ok: true, url: null };
  if (s.length > MURAL_LINK_MAX) return { ok: false, error: "O link é muito longo." };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
  // "site.com:8080/x" parece ter esquema, mas não tem "//": trata como endereço sem protocolo.
  const candidate = hasScheme && !/^[a-z0-9.-]+:\d+/i.test(s) ? s : `https://${s}`;
  let u: URL;
  try {
    u = new URL(candidate);
  } catch {
    return { ok: false, error: "Esse link não parece válido. Ex.: https://site.com.br" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, error: "Use um link que comece com http:// ou https://" };
  }
  if (!u.hostname || (!u.hostname.includes(".") && u.hostname !== "localhost")) {
    return { ok: false, error: "Esse link não parece válido. Ex.: https://site.com.br" };
  }
  const url = u.toString();
  if (url.length > MURAL_LINK_MAX) return { ok: false, error: "O link é muito longo." };
  return { ok: true, url };
}

/** Campos de um card enviados pelo navegador (criar/editar). */
export const muralCardInput = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Dê um título para o card.")
    .max(MURAL_TITLE_MAX, `O título pode ter até ${MURAL_TITLE_MAX} letras.`),
  body: z.string().trim().max(MURAL_BODY_MAX, `O texto pode ter até ${MURAL_BODY_MAX} letras.`).default(""),
  color: z.enum(MURAL_COLOR_KEYS, { message: "Escolha uma das cores do mural." }).default(DEFAULT_MURAL_COLOR),
  linkUrl: z.string().max(MURAL_LINK_MAX * 2).nullish(),
  expiresAt: z.iso.datetime({ offset: true, message: "Data de validade inválida." }).nullish(),
  pinned: z.boolean().default(false),
});
export type MuralCardInput = z.input<typeof muralCardInput>;

export interface CleanCardInput {
  title: string;
  body: string;
  color: MuralColor;
  linkUrl: string | null;
  expiresAt: string | null;
  pinned: boolean;
}

/**
 * Valida e limpa os campos de um card. `checkFuture`: na criação/edição a validade
 * precisa estar no futuro (reativar um vencido = tirar a validade ou escolher outra).
 */
export function parseCardInput(
  raw: unknown,
  now = Date.now(),
): { ok: true; value: CleanCardInput } | { ok: false; error: string } {
  const r = muralCardInput.safeParse(raw);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? "Dados inválidos." };
  const link = normalizeLink(r.data.linkUrl);
  if (!link.ok) return { ok: false, error: link.error };
  let expiresAt: string | null = null;
  if (r.data.expiresAt) {
    const t = new Date(r.data.expiresAt).getTime();
    if (!Number.isFinite(t)) return { ok: false, error: "Data de validade inválida." };
    if (t <= now) return { ok: false, error: "A validade precisa ser uma data futura." };
    if (t - now > MURAL_EXPIRES_MAX_MS) return { ok: false, error: "A validade pode ser de no máximo 1 ano." };
    expiresAt = new Date(t).toISOString();
  }
  return {
    ok: true,
    value: { title: r.data.title, body: r.data.body, color: r.data.color, linkUrl: link.url, expiresAt, pinned: r.data.pinned },
  };
}

/** Card como o navegador recebe. */
export interface MuralCard {
  id: string;
  title: string;
  body: string;
  color: MuralColor;
  /** Link assinado temporário da imagem (bucket privado). */
  imageUrl: string | null;
  linkUrl: string | null;
  expiresAt: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  authorId: string | null;
  authorName: string;
  /** Alguém editou depois de postar. */
  edited: boolean;
  editedByName: string | null;
}

/** Aviso em tempo real (canal do chat geral da sede, evento "mural"; só o servidor publica). */
export interface MuralEvent {
  k: "created" | "updated" | "deleted";
  id: string;
  /** Quem fez (id da conta). */
  by: string;
  byName: string;
  title: string;
}

/** Tem novidade? (card de outra pessoa postado depois da última visita ao mural) */
export function hasNews(latestAt: string | null, seenAt: string | null): boolean {
  if (!latestAt) return false;
  if (!seenAt) return true;
  return new Date(latestAt).getTime() > new Date(seenAt).getTime();
}

export function isExpired(c: { expiresAt?: string | null; expires_at?: string | null }, now = Date.now()): boolean {
  const e = c.expiresAt ?? c.expires_at ?? null;
  return e != null && new Date(e).getTime() <= now;
}

/** Ordem do mural: fixados primeiro, depois os mais novos. */
export function sortCards<T extends { pinned: boolean; createdAt: string }>(cards: T[]): T[] {
  return [...cards].sort((a, b) => (a.pinned === b.pinned ? (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0) : a.pinned ? -1 : 1));
}

const pad = (n: number) => String(n).padStart(2, "0");
const dm = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayStart = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** "agora", "há 5 min", "há 2 h", "ontem", "há 3 dias", "12/11". */
export function timeAgo(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "agora";
  const m = Math.floor(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  const days = Math.round((dayStart(now) - dayStart(t)) / 86_400_000);
  if (days <= 1) return "ontem";
  if (days < 7) return `há ${days} dias`;
  return dm(new Date(t));
}

/** Texto da validade: "Some hoje às 18:00", "Some amanhã", "Some em 3 dias", "Venceu em 12/12". */
export function expiryLabel(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  const d = new Date(t);
  if (t <= now) return `Venceu em ${dm(d)}`;
  const days = Math.round((dayStart(t) - dayStart(now)) / 86_400_000);
  if (days === 0) return `Some hoje às ${hm(d)}`;
  if (days === 1) return "Some amanhã";
  if (days < 7) return `Some em ${days} dias`;
  return `Fica até ${dm(d)}`;
}

/** Fim do dia escolhido (23:59:59, horário local) em ISO — validade "até tal dia". */
export function endOfDayIso(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/** Data local "YYYY-MM-DD" daqui a `days` dias (para os atalhos de validade). */
export function ymdIn(days: number, now = Date.now()): string {
  const d = new Date(now + days * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" local de uma data ISO (para preencher o campo de data ao editar). */
export function ymdOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
