-- =============================================================================
-- Reversão da migração 17 (ACADEMY CONNECT v1).
-- Rode SÓ se precisar desfazer. NÃO apaga nada de offices/office_members/profiles
-- além das colunas/tabelas criadas pela migração 17.
--
-- Atenção: ao remover offices.academy_company_id some o vínculo sede ⇄ empresa
-- da Comunidade (será preciso vincular de novo). profiles.academy_sub some: as
-- pessoas deixam de ser conferidas pela Comunidade (voltam a ser "só login").
-- =============================================================================

drop table if exists public.academy_events;
drop table if exists public.academy_jti;

drop index if exists public.offices_academy_company_uniq;
drop index if exists public.profiles_academy_sub_idx;

alter table public.profiles drop column if exists academy_checked_at;
alter table public.profiles drop column if exists academy_feature;
alter table public.profiles drop column if exists academy_sub;

alter table public.offices drop column if exists academy_suspended;
alter table public.offices drop column if exists academy_company_id;
