-- =============================================================================
-- Migration 16: SEDES — chaves de serviços externos por sede (multi-tenant).
--
-- Cada sede passa a rodar NA CONTA DO CLIENTE: Ably (chat/presença) e o serviço
-- de áudio/vídeo (Cloudflare Realtime OU LiveKit) usam as chaves DA SEDE, não as
-- chaves globais da Téte à Téte.
--
-- Os segredos ficam CIFRADOS (AES-256-GCM com OFFICE_KEYS_ENCRYPTION_KEY, um
-- segredo só do servidor). Esta tabela é lida APENAS pelo service role: a RLS
-- fica ligada e SEM nenhuma policy, então nem anon nem authenticated enxergam
-- qualquer linha pelo client do Supabase.
--
-- Aditiva: não altera nada do que já existe. offices.max_members (limite de
-- pessoas por sede) já existe desde a migração 12 e continua como está.
-- =============================================================================

create table if not exists public.office_credentials (
  office_id uuid primary key references public.offices(id) on delete cascade,

  -- Serviço de áudio/vídeo escolhido para a sede. NULL = ainda não definido.
  media_provider text check (media_provider in ('cloudflare', 'livekit')),

  -- Ably (chat, presença e movimento). Guardamos a API key inteira cifrada.
  ably_key_cipher     text,
  ably_key_last4      text,
  ably_verified_at    timestamptz,

  -- Cloudflare Realtime (SFU). App ID e TURN key id NÃO são segredos (ficam em
  -- claro); o App Secret e o TURN token ficam cifrados.
  cf_app_id            text,
  cf_app_secret_cipher text,
  cf_app_secret_last4  text,
  cf_turn_key_id       text,
  cf_turn_token_cipher text,
  cf_turn_token_last4  text,
  cf_verified_at       timestamptz,

  -- LiveKit. A URL e a API key são identificadores (em claro); o secret é cifrado.
  livekit_url               text,
  livekit_api_key           text,
  livekit_api_secret_cipher text,
  livekit_api_secret_last4  text,
  livekit_verified_at       timestamptz,

  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

drop trigger if exists office_credentials_touch on public.office_credentials;
create trigger office_credentials_touch before update on public.office_credentials
  for each row execute function public.touch_updated_at();

-- RLS ligada e SEM policy: só o service role (que ignora RLS) lê/escreve.
alter table public.office_credentials enable row level security;
-- Blindagem extra: ninguém além do service role tem privilégio na tabela.
revoke all on public.office_credentials from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Uso por sede: o gestor(a) da sede passa a enxergar o uso de mídia da SUA sede
-- (o admin da plataforma já via tudo). Continua sem expor outras sedes.
-- -----------------------------------------------------------------------------
drop policy if exists media_usage_manager_read on public.media_usage;
create policy media_usage_manager_read on public.media_usage for select to authenticated
  using (public.is_office_manager(office_id));
