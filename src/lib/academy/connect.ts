import "server-only";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_LAYOUT } from "@/lib/game/map";
import { newInviteCode, officeSlug } from "@/lib/invite";
import { seatLimitReached } from "@/lib/seats";
import type { OfficeRole } from "@/lib/types";
import type { AcademyPayload, AcademyRole } from "./jwt";

/**
 * Coração do Academy Connect no servidor: a partir de um token já conferido,
 * garante a SEDE da empresa, a CONTA da pessoa e a sua participação na sede —
 * respeitando o limite de pessoas e sem rebaixar admin/dono.
 *
 * Todas as funções recebem o cliente do service role (DI) para serem testáveis
 * com um fake em memória. Em produção o chamador passa supabaseAdmin().
 */

/** MANAGER → gestor da sede (moderator, o "Administrador(a)"); ATTENDANT → membro. */
export function mapAcademyRole(role: AcademyRole): OfficeRole {
  return role === "MANAGER" ? "moderator" : "member";
}

export interface CompanyOffice {
  id: string;
  slug: string;
  suspended: boolean;
}

/**
 * Acha a sede vinculada à empresa da Comunidade; se não existir, CRIA uma
 * (nome = nome da empresa, slug gerado, limite padrão), já com as salas padrão.
 * Nasce SEM chaves → "ainda não foi ativado" até o Gestor Max cadastrar.
 */
const normName = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function adoptOfficeByName(sb: SupabaseClient, company: { id: string; name: string }): Promise<CompanyOffice | null> {
  try {
    const { data } = await sb.from("offices").select("id, slug, name, academy_company_id, academy_suspended");
    const target = normName(company.name);
    const matches = ((data ?? []) as { id: string; slug: string; name: string; academy_company_id: string | null; academy_suspended: boolean | null }[])
      .filter((o) => !o.academy_company_id && normName(o.name ?? "") === target);
    if (matches.length !== 1) return null;
    const o = matches[0];
    // Só vincula se continuar sem vínculo (corrida entre dois acessos).
    const { data: linked } = await sb
      .from("offices")
      .update({ academy_company_id: company.id })
      .eq("id", o.id)
      .is("academy_company_id", null)
      .select("id, slug, academy_suspended")
      .maybeSingle();
    if (!linked) return null;
    return { id: linked.id as string, slug: linked.slug as string, suspended: Boolean(linked.academy_suspended) };
  } catch {
    return null;
  }
}

export async function ensureOfficeForCompany(
  sb: SupabaseClient,
  company: { id: string; name: string },
  createdBy: string | null,
  defaultMaxMembers: number,
): Promise<CompanyOffice> {
  const { data: existing } = await sb
    .from("offices")
    .select("id, slug, academy_suspended")
    .eq("academy_company_id", company.id)
    .maybeSingle();
  if (existing) {
    return { id: existing.id as string, slug: existing.slug as string, suspended: Boolean(existing.academy_suspended) };
  }

  // Sede criada antes direto no Escritório com o MESMO nome da empresa (sem vínculo):
  // vincula essa sede em vez de criar outra. Só quando há exatamente uma candidata.
  const adopted = await adoptOfficeByName(sb, company);
  if (adopted) return adopted;

  let office: { id: string; slug: string } | null = null;
  for (let i = 0; i < 5 && !office; i++) {
    const { data, error } = await sb
      .from("offices")
      .insert({
        slug: officeSlug(company.name),
        name: company.name.slice(0, 60),
        is_public: false,
        proximity_radius: 208,
        proximity_mode: "fade",
        max_online: Math.min(500, Math.max(10, defaultMaxMembers)),
        max_members: defaultMaxMembers,
        layout: DEFAULT_LAYOUT,
        invite_code: newInviteCode(),
        academy_company_id: company.id,
        created_by: createdBy,
      })
      .select("id, slug")
      .single();
    // 23505 = slug OU academy_company_id duplicado. Se foi a empresa (corrida de
    // dois acessos ao mesmo tempo), relê e reaproveita; se foi o slug, tenta outro.
    if (error && error.code !== "23505") throw error;
    if (error) {
      const { data: raced } = await sb
        .from("offices")
        .select("id, slug, academy_suspended")
        .eq("academy_company_id", company.id)
        .maybeSingle();
      if (raced) return { id: raced.id as string, slug: raced.slug as string, suspended: Boolean(raced.academy_suspended) };
      continue; // slug colidiu: novo officeSlug na próxima volta
    }
    office = data as { id: string; slug: string };
  }
  if (!office) throw new Error("Não foi possível criar a sede da empresa.");

  await sb.from("rooms").insert([
    { office_id: office.id, zone_key: "sala-01", name: "Sala de Reunião", capacity: 8, is_private: false },
    { office_id: office.id, zone_key: "sala-02", name: "Sala 2", capacity: 4, is_private: false },
  ]);
  return { id: office.id, slug: office.slug, suspended: false };
}

/** Acha uma conta pelo e-mail (minúsculo) no Supabase Auth, ou null. */
export async function findUserByEmail(sb: SupabaseClient, email: string): Promise<{ id: string } | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u) return { id: u.id };
    if (data.users.length < 1000) return null;
  }
  return null;
}

export interface PersonAccount {
  userId: string;
  isPlatformAdmin: boolean;
}

/**
 * Encontra a conta pelo e-mail; se não existir, cria com o service role (e-mail
 * confirmado, senha aleatória não revelada, nome = name do token). Guarda o
 * academy_sub/feature e zera academy_checked_at (a sede confere no 1º acesso).
 */
export async function ensurePersonAccount(
  sb: SupabaseClient,
  person: { email: string; name: string; sub: string; feature: string },
): Promise<PersonAccount> {
  let userId: string | null = null;
  const existing = await findUserByEmail(sb, person.email);
  if (existing) {
    userId = existing.id;
  } else {
    const password = randomBytes(24).toString("base64url");
    const { data, error } = await sb.auth.admin.createUser({
      email: person.email,
      password,
      email_confirm: true,
      user_metadata: { display_name: person.name.slice(0, 32) },
    });
    if (error || !data.user) {
      // Corrida: alguém criou a conta no meio do caminho.
      const again = await findUserByEmail(sb, person.email);
      if (!again) throw error ?? new Error("Não foi possível criar a conta.");
      userId = again.id;
    } else {
      userId = data.user.id;
    }
  }

  const { data: prof } = await sb.from("profiles").select("role").eq("id", userId).maybeSingle();
  const isPlatformAdmin = prof?.role === "admin";

  await sb
    .from("profiles")
    .update({ academy_sub: person.sub, academy_feature: person.feature, academy_checked_at: null })
    .eq("id", userId);

  return { userId, isPlatformAdmin };
}

/** Pessoas ativas que contam no limite (o pessoal da plataforma não conta). */
async function seatsUsed(sb: SupabaseClient, officeId: string): Promise<number> {
  const { data: members } = await sb.from("office_members").select("user_id").eq("office_id", officeId).eq("banned", false);
  const ids = (members ?? []).map((m) => m.user_id as string);
  if (!ids.length) return 0;
  const { data: staff } = await sb.from("profiles").select("id").in("id", ids).eq("role", "admin");
  return ids.length - (staff ?? []).length;
}

export type MembershipResult = { ok: true } | { ok: false; reason: "full" };

/**
 * Adiciona a pessoa à sede (se ainda não for), respeitando o limite. Nunca
 * rebaixa um admin da plataforma nem o dono atual da sede.
 */
export async function ensureMembership(
  sb: SupabaseClient,
  args: { officeId: string; userId: string; desiredRole: OfficeRole; isPlatformAdmin: boolean },
): Promise<MembershipResult> {
  const { officeId, userId, desiredRole, isPlatformAdmin } = args;
  const { data: current } = await sb
    .from("office_members")
    .select("role, banned")
    .eq("office_id", officeId)
    .eq("user_id", userId)
    .maybeSingle();

  // Já é membro ativo: no máximo ajusta o cargo, nunca rebaixa admin/dono.
  if (current && !current.banned) {
    const keep = isPlatformAdmin || current.role === "owner";
    if (!keep && current.role !== desiredRole) {
      const { error } = await sb.from("office_members").update({ role: desiredRole }).eq("office_id", officeId).eq("user_id", userId);
      if (error) throw error;
    }
    return { ok: true };
  }

  // Entrada nova (ou reativação de quem estava banido): confere o limite.
  const { data: office } = await sb.from("offices").select("max_members").eq("id", officeId).maybeSingle();
  const limit = (office?.max_members as number | null | undefined) ?? null;
  // Admin da plataforma não ocupa vaga e nunca é barrado pelo limite.
  if (!isPlatformAdmin && seatLimitReached(await seatsUsed(sb, officeId), limit)) {
    return { ok: false, reason: "full" };
  }

  if (current) {
    const { error } = await sb
      .from("office_members")
      .update({ banned: false, role: isPlatformAdmin ? current.role : desiredRole })
      .eq("office_id", officeId)
      .eq("user_id", userId);
    if (error) throw error;
  } else {
    const { error } = await sb.from("office_members").insert({ office_id: officeId, user_id: userId, role: desiredRole });
    if (error && error.code !== "23505") throw error;
  }
  return { ok: true };
}

export type ConnectResult =
  | { ok: true; officeId: string; slug: string; userId: string; email: string }
  | { ok: false; code: "cheio" };

/**
 * Orquestra o acesso a partir de um token já conferido: sede → conta → vínculo.
 * Devolve a sede e o usuário para o chamador abrir a sessão. "cheio" = limite.
 */
export async function connectPerson(
  sb: SupabaseClient,
  payload: AcademyPayload,
  defaultMaxMembers: number,
): Promise<ConnectResult> {
  const account = await ensurePersonAccount(sb, {
    email: payload.email,
    name: payload.name,
    sub: payload.sub,
    feature: payload.feature,
  });
  const office = await ensureOfficeForCompany(sb, payload.company, account.userId, defaultMaxMembers);
  const membership = await ensureMembership(sb, {
    officeId: office.id,
    userId: account.userId,
    desiredRole: mapAcademyRole(payload.role),
    isPlatformAdmin: account.isPlatformAdmin,
  });
  if (!membership.ok) return { ok: false, code: "cheio" };
  return { ok: true, officeId: office.id, slug: office.slug, userId: account.userId, email: payload.email };
}

/**
 * Consome o jti (uso único). Devolve false se já foi usado. Guarda por ~5 min e
 * limpa os vencidos de passagem. Usa o service role.
 */
export async function consumeJti(sb: SupabaseClient, jti: string, ttlSeconds = 300): Promise<boolean> {
  const expires = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const { error } = await sb.from("academy_jti").insert({ jti, expires_at: expires });
  if (error) {
    if (error.code === "23505") return false; // já usado
    throw error;
  }
  // Limpeza oportunista dos vencidos (tabela pequena).
  await sb.from("academy_jti").delete().lt("expires_at", new Date().toISOString());
  return true;
}
