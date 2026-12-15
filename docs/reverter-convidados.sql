-- =============================================================================
-- Reversão da migração 18 (CONVIDADOS — link de visitante).
-- Rode SÓ se precisar desfazer. NÃO apaga nada de offices/office_members/rooms/
-- profiles além das tabelas criadas pela migração 18.
--
-- Atenção: apaga o registro de todos os convidados e links gerados (quem gerou,
-- quem aprovou, horários de entrada/saída). Não há conteúdo de chat guardado.
-- =============================================================================

drop table if exists public.office_guests;
drop table if exists public.office_guest_links;
