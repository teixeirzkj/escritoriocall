-- =============================================================================
-- Reversão da migração 19 (MURAL da sede).
-- Rode SÓ se precisar desfazer. NÃO mexe em offices/office_members/profiles.
--
-- Atenção: apaga TODOS os cards dos murais de todas as sedes e o "último visto".
--
-- As imagens ficam no bucket "mural" do Storage. O Supabase não deixa apagar o
-- bucket por SQL enquanto houver arquivos: antes de rodar a última linha, apague
-- os arquivos pelo painel (Storage → mural → selecionar tudo → Delete) ou deixe
-- o bucket como está (sem as tabelas, ninguém mais acessa as imagens).
-- =============================================================================

drop table if exists public.office_board_seen;
drop table if exists public.office_board_cards;

-- Opcional (só depois de esvaziar o bucket pelo painel):
-- delete from storage.buckets where id = 'mural';
