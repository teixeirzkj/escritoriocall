-- =============================================================================
-- Migration 18: CONVIDADOS — link de visitante (estilo Google Meet).
--
-- Um membro da sede gera um link; alguém de fora abre, informa só o nome, espera
-- aprovação e entra como CONVIDADO temporário. O convidado NÃO tem conta nem
-- perfil permanente (não usa o Supabase Auth): a sessão dele é uma linha em
-- office_guests, lembrada no navegador por um cookie assinado httpOnly com o id.
--
-- Aditiva: não altera nem remove nada do que já existe. Duas tabelas novas:
--   * office_guest_links — os links gerados (sede, quem gerou, sala indicada,
--     validade de até 24 h, cancelamento).
--   * office_guests      — cada pedido de entrada (nome, link, status, quem
--     aprovou, horários de entrada/saída). Sem gravar conteúdo de chat.
--
-- As duas tabelas são lidas/escritas APENAS pelo service role (RLS ligada e SEM
-- policy), como office_credentials e as tabelas do Academy Connect. O servidor
-- confere o cookie do convidado + status + validade antes de qualquer acesso.
-- =============================================================================

-- --- Links de convidado -------------------------------------------------------
create table if not exists public.office_guest_links (
  id          uuid primary key default gen_random_uuid(),
  office_id   uuid not null references public.offices(id) on delete cascade,
  -- Quem gerou (qualquer membro). Fica para o registro mesmo se a conta sumir.
  created_by  uuid references public.profiles(id) on delete set null,
  -- Sala que o link indica (para a aprovação e para o convidado aparecer perto).
  -- NULL = link do escritório em geral.
  room_id     uuid references public.rooms(id) on delete set null,
  -- Validade: até 24 h a partir da criação (definida pelo servidor).
  expires_at  timestamptz not null,
  -- Cancelamento antecipado por quem gerou (ou gestor/admin).
  canceled_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists office_guest_links_office_idx on public.office_guest_links (office_id, created_at desc);

-- --- Sessões de convidado -----------------------------------------------------
create table if not exists public.office_guests (
  id          uuid primary key default gen_random_uuid(),
  office_id   uuid not null references public.offices(id) on delete cascade,
  link_id     uuid not null references public.office_guest_links(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  -- pending  = aguardando alguém liberar
  -- approved = liberado e dentro (ou pronto para entrar)
  -- denied   = recusado
  -- left     = saiu (clicou em sair). "Sem resposta em 5 min" e "link vencido"
  --            são calculados pelo servidor a partir dos horários — não viram status.
  status      text not null default 'pending' check (status in ('pending', 'approved', 'denied', 'left')),
  approved_by uuid references public.profiles(id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  -- Entrada efetiva (= quando foi aprovado) e saída.
  entered_at   timestamptz,
  left_at      timestamptz,
  -- Último sinal de vida (heartbeat do navegador): fechar a aba deixa isto
  -- "velho" e o servidor encerra a sessão por expiração curta.
  last_seen_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists office_guests_office_idx on public.office_guests (office_id, requested_at desc);
create index if not exists office_guests_office_status_idx on public.office_guests (office_id, status);
create index if not exists office_guests_link_idx on public.office_guests (link_id);

-- RLS ligada e SEM policy: só o service role (que ignora RLS) lê/escreve.
-- Blindagem extra: ninguém além do service role tem privilégio nas tabelas.
alter table public.office_guest_links enable row level security;
revoke all on public.office_guest_links from anon, authenticated;

alter table public.office_guests enable row level security;
revoke all on public.office_guests from anon, authenticated;
