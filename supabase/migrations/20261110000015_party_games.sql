-- =============================================================================
-- Migration 15: jogos em grupo (Gartic, Stop, Esconde-esconde) por sede.
-- Ligados na Tete à tete e na Exures; a plataforma liga/desliga no painel.
-- =============================================================================

alter table public.offices add column if not exists party_games boolean not null default false;

update public.offices set party_games = true
  where slug = 'sede' or lower(name) like '%exures%' or lower(slug) like '%exures%';
