-- =============================================================================
-- Reversão da migração 16 (SEDES / office_credentials).
-- Rode SÓ se precisar desfazer. NÃO apaga nada de offices/office_members.
-- Depois de rodar, as sedes voltam a depender das chaves globais (env) — ou
-- seja, só funcionam de novo se OFFICE_KEYS_FALLBACK_GLOBAL estiver ligado e as
-- variáveis ABLY_API_KEY / CF_REALTIME_* / LIVEKIT_* existirem no servidor.
-- =============================================================================

-- Volta a política de uso de mídia ao estado anterior (só admin da plataforma).
drop policy if exists media_usage_manager_read on public.media_usage;

-- Remove a tabela de chaves por sede (e, com ela, todas as chaves cadastradas).
drop table if exists public.office_credentials;
