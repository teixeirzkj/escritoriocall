-- =============================================================================
-- Migration 17: ACADEMY CONNECT v1 — login/liberação vindos da Comunidade.
--
-- A Comunidade (academy.teteatete.com.br) é o lugar único de compra, liberação
-- e login do cliente. O Escritório confia num link assinado (JWT HS256) para
-- saber QUEM é a pessoa e a QUAL empresa (= sede) ela pertence.
--
-- Esta migração é ADITIVA: não altera nem remove nada do que já existe.
--   * offices.academy_company_id  — vínculo sede ⇄ empresa da Comunidade (único).
--   * offices.academy_suspended   — acesso da sede suspenso por webhook (revoked).
--   * profiles.academy_sub        — id da pessoa na Comunidade (quem entrou por lá).
--   * profiles.academy_feature    — slug do adicional usado (para a conferência).
--   * profiles.academy_checked_at — última conferência de acesso (janela de 24 h).
--   * academy_jti                 — ids de link já usados (uso único, 5 min).
--   * academy_events              — ids de webhook já processados (idempotência).
--
-- As duas tabelas novas são lidas/escritas APENAS pelo service role (RLS ligada
-- e SEM policy), como em office_credentials. As colunas novas de profiles ficam
-- fora do grant de UPDATE de 'authenticated' (migração 1), então só o service
-- role as grava.
-- =============================================================================

-- --- offices: vínculo com a empresa da Comunidade e suspensão por webhook -----
alter table public.offices add column if not exists academy_company_id text;
alter table public.offices add column if not exists academy_suspended boolean not null default false;

-- Uma empresa da Comunidade vale para no máximo UMA sede (vínculo 1:1, opcional).
create unique index if not exists offices_academy_company_uniq
  on public.offices (academy_company_id)
  where academy_company_id is not null;

-- --- profiles: identidade e conferência de quem entrou pela Comunidade --------
alter table public.profiles add column if not exists academy_sub text;
alter table public.profiles add column if not exists academy_feature text;
alter table public.profiles add column if not exists academy_checked_at timestamptz;

create index if not exists profiles_academy_sub_idx
  on public.profiles (academy_sub)
  where academy_sub is not null;

-- --- academy_jti: cada link vale UMA vez (jti), guardado por ~5 min -----------
create table if not exists public.academy_jti (
  jti        text primary key,
  expires_at timestamptz not null
);
create index if not exists academy_jti_expires_idx on public.academy_jti (expires_at);

alter table public.academy_jti enable row level security;
revoke all on public.academy_jti from anon, authenticated;

-- --- academy_events: ids de webhook já processados (ignora repetidos) ---------
create table if not exists public.academy_events (
  id           text primary key,
  type         text,
  processed_at timestamptz not null default now()
);
create index if not exists academy_events_processed_idx on public.academy_events (processed_at);

alter table public.academy_events enable row level security;
revoke all on public.academy_events from anon, authenticated;
