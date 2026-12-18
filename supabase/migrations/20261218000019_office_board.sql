-- =============================================================================
-- Migration 19: MURAL da sede (quadro de recados na parede do mapa).
--
-- Cada sede tem um mural com "cards" (post-its): título, texto, cor da paleta,
-- imagem opcional, link opcional, validade opcional e "fixar no topo".
-- Qualquer membro da sede cria, edita e apaga qualquer card; convidado só vê.
--
-- Aditiva: não altera nem remove nada do que já existe. Cria:
--   * office_board_cards — os cards do mural (um mural por sede).
--   * office_board_seen  — "último visto" de cada pessoa no mural da sede
--                          (para a bolinha de novidade no quadro do mapa).
--   * bucket PRIVADO "mural" no Storage para as imagens (sem policy: só o
--     servidor envia/lê; o navegador recebe links assinados temporários).
--
-- Escrita SÓ pelo servidor (service role), que valida tudo antes (tamanhos,
-- cor da paleta, link http/https, card pertence à sede, convidado não escreve).
-- RLS ligada: membros da sede podem LER os cards (como as outras tabelas da
-- sede); ninguém escreve pelo client do Supabase.
-- =============================================================================

create table if not exists public.office_board_cards (
  id          uuid primary key default gen_random_uuid(),
  office_id   uuid not null references public.offices(id) on delete cascade,
  -- Quem postou. Fica "Alguém" se a conta for apagada.
  author_id   uuid references public.profiles(id) on delete set null,
  title       text not null check (char_length(title) between 1 and 80),
  body        text not null default '' check (char_length(body) <= 1000),
  -- Cor do post-it (paleta fixa; ver src/lib/mural.ts).
  color       text not null default 'amarelo'
              check (color in ('amarelo', 'rosa', 'verde', 'azul', 'laranja', 'lilas')),
  -- Caminho da imagem no bucket "mural" (<office_id>/<uuid>.<ext>).
  image_path  text check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  -- Link opcional: só http/https.
  link_url    text check (link_url is null or (char_length(link_url) <= 500 and link_url ~* '^https?://')),
  -- Depois desta data o card some do mural (fica no filtro "Vencidos").
  expires_at  timestamptz,
  pinned      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- Quem editou por último (null = nunca editado → sem o selo "editado").
  updated_by  uuid references public.profiles(id) on delete set null
);
create index if not exists office_board_cards_office_idx
  on public.office_board_cards (office_id, pinned desc, created_at desc);

create table if not exists public.office_board_seen (
  office_id uuid not null references public.offices(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  seen_at   timestamptz not null default now(),
  primary key (office_id, user_id)
);

-- RLS: membros leem os cards da própria sede; cada um lê o próprio "visto".
-- Nenhuma policy de escrita: só o service role (servidor) grava.
alter table public.office_board_cards enable row level security;
revoke insert, update, delete on public.office_board_cards from anon, authenticated;
drop policy if exists office_board_cards_read on public.office_board_cards;
create policy office_board_cards_read on public.office_board_cards for select to authenticated
  using (public.is_office_member(office_id) or public.is_office_manager(office_id));

alter table public.office_board_seen enable row level security;
revoke insert, update, delete on public.office_board_seen from anon, authenticated;
drop policy if exists office_board_seen_own on public.office_board_seen;
create policy office_board_seen_own on public.office_board_seen for select to authenticated
  using (user_id = (select auth.uid()));

-- Imagens do mural: bucket privado (sem policy em storage.objects → só o
-- service role envia/lê). Limite de 2 MB (o navegador já reduz a foto antes).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mural', 'mural', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
