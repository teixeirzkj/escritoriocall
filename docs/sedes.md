# SEDES — chaves por sede (cada cliente na conta dele)

Documento de entrega da branch `feat/sedes`. Explica o que mudou, as telas novas,
como cadastrar as chaves de cada provedor, o SQL da migração para você aplicar
**com aprovação** e **o que quebra no dia da publicação** (com propostas para
evitar o apagão, sem decidir por você).

Nada foi aplicado em produção. Nenhuma migração rodou. Sem push, sem deploy.

---

## 1. O que mudou (resumo)

Antes, Ably, Cloudflare Realtime e LiveKit usavam **chaves globais** (variáveis de
ambiente da Téte à Téte). Agora cada **sede** (= `public.offices`, o escritório que
já existia) tem **as suas próprias chaves**, guardadas **cifradas** no banco. Cada
cliente passa a rodar na conta dele.

- **Sede = escritório.** Cada empresa tem o seu, com mapa e salas (como já era).
- **Assinatura por sede.** O admin da plataforma (Gestor Max, `profiles.role =
  'admin'`) define o **limite de usuários** de cada sede (`offices.max_members`,
  que já existia) — diferente de `max_online` (quantos ao mesmo tempo); os dois
  continuam.
- **Gestor da sede = dono da equipe** (`office_role` `owner`/`moderator`). Ele
  adiciona e remove usuários até o limite (como já fazia). **Não vê outras sedes
  nem as chaves.**
- **Chaves por sede.** Ably (chat/presença) e o serviço de áudio/vídeo
  (Cloudflare **ou** LiveKit — o código suporta os dois). **Só o admin** cadastra
  e troca, no admin da sede (`/admin/escritorios/[id]`).
- **Sede sem as chaves necessárias NÃO funciona.** Ao entrar, a pessoa vê
  _"Este escritório ainda não foi ativado. Fale com o administrador."_ e **nenhuma
  chamada usa as chaves globais**. As globais só voltam a valer se
  `OFFICE_KEYS_FALLBACK_GLOBAL=1` (apenas para teste local; **desligado em
  produção**).
- **Uso por sede.** O consumo de cada sede (mídia em GB/minutos + Ably) aparece
  separado: no admin de cada sede e numa visão para o gestor (só a dele).

### Segurança

- Segredos cifrados com **AES-256-GCM** usando `OFFICE_KEYS_ENCRYPTION_KEY` (um
  segredo novo do servidor; no Cloudflare, um **secret do Worker**).
  Implementação: `src/lib/crypto/office-keys.ts` (formato `v1.iv.tag.dados`).
- Tabela própria `public.office_credentials` com **RLS ligada e sem nenhuma
  policy** → só o **service role** lê. Nada acessível pelo client do Supabase.
- As chaves **nunca** vão para o navegador (mostramos só os **4 últimos**
  caracteres) e **nunca** em log.
- Ao salvar, a chave é **testada no provedor** (chamada barata de leitura) e a tela
  mostra se funcionou (`src/lib/office-credentials-verify.ts`).
- Os tokens que o navegador recebe passam a ser gerados **com a chave da sede**,
  conferindo que a pessoa é membro: `/api/ably/token`, `/api/livekit/token`,
  `/api/rtc` (sessão/TURN do Cloudflare). Os passes internos (sala trancada,
  sessão de mídia) são assinados com um segredo **global** do servidor
  (`OFFICE_KEYS_ENCRYPTION_KEY`), porque é o servidor conferindo os próprios passes.
- Limite de pessoas conferido no servidor (convite aceito e cadastro manual):
  `src/lib/seats.ts` + checagens em `addOfficeUser` e `acceptInvite`.

### Arquivos principais

| Papel | Arquivo |
| --- | --- |
| Migração | `supabase/migrations/20261215000016_office_credentials.sql` |
| Reversão | `docs/reverter-sedes.sql` |
| Seed das sedes atuais (dia da publicação) | `scripts/seed-office-credentials.mjs` |
| Cifra dos segredos | `src/lib/crypto/office-keys.ts` |
| Chaves por sede (carregar/decifrar/ativação) | `src/lib/office-credentials.ts` |
| Testar chaves no provedor | `src/lib/office-credentials-verify.ts` |
| Ably por sede | `src/lib/realtime/ably-server.ts` |
| Cloudflare por sede | `src/lib/cf-realtime.ts` |
| Rotas de token | `src/app/api/{ably,livekit}/token/route.ts`, `src/app/api/rtc/route.ts` |
| Tela de chaves (admin) | `src/components/admin/OfficeCredentials.tsx` |
| Uso por sede | `src/lib/plan.ts` (`officeUsage`), `src/components/admin/OfficeUsage.tsx` |
| Porta de entrada (sede não ativada) | `src/app/escritorio/[slug]/page.tsx` |
| Limite de pessoas | `src/lib/seats.ts` |

---

## 2. Telas novas

### Admin da plataforma — `/admin/escritorios/[id]`

- **Chaves de acesso (ativação)** — só o admin vê. Três blocos:
  1. **Ably** — campo da API key (tipo senha). Mostra os 4 últimos e "testada".
  2. **Áudio e vídeo — serviço da sede** — escolha Cloudflare **ou** LiveKit.
  3. **Cloudflare** (App ID, App Secret, TURN Key ID e TURN Token — TURN opcional)
     **e** **LiveKit** (URL, API Key, API Secret). Preencha o que o serviço
     escolhido usa. Campos de segredo em branco = **manter** o que já estava.
  Ao salvar, cada bloco testa a chave no provedor e mostra "funcionou" ou o erro.
- **Uso desta sede** — mídia (GB no Cloudflare ou minutos no LiveKit) e Ably do
  mês, só desta sede, com barras de 70%/90%.
- **Aviso de "não ativada"** no topo enquanto faltar Ably ou o serviço de mídia.

### Gestor da sede — mesma página `/admin/escritorios/[id]`

- Vê **Uso desta sede** (só a dele). **Não** vê o bloco de chaves (é renderizado
  apenas para `role = 'admin'`), e a RLS impede o client dele de ler
  `office_credentials`.

### Visão geral do admin — `/admin`

- "Online agora" passa a marcar **"não ativada"** para sedes sem chave.
- "Integrações do servidor" agora lista só os segredos globais do servidor
  (Supabase, `OFFICE_KEYS_ENCRYPTION_KEY`, fallback de teste). Ably/Cloudflare/
  LiveKit saíram daqui — são por sede.

### Uso e custos — `/admin/uso`

- Continua como visão da plataforma (somando as sedes), com a quebra **por sede**.
  Mídia vem do banco (`media_usage`, já por sede); Ably é somado por sede.

---

## 3. Passo a passo para cadastrar as chaves de uma sede

Faça tudo em `/admin/escritorios/<id-da-sede>` → bloco **Chaves de acesso**.

### 3.1 Ably (chat, presença e movimento)

1. Entre em <https://ably.com/accounts> → sua conta → **Apps** → crie um app (ou
   use um por cliente).
2. Abra o app → aba **API Keys** → use a **Root** ou crie uma key com as
   capacidades **Publish, Subscribe, Presence** (e History, se quiser).
3. Copie a **chave inteira** no formato `appId.keyId:keySecret`.
4. Cole em **Ably → API key do Ably** e clique **Salvar e testar**.

### 3.2 Cloudflare Realtime (áudio, vídeo e tela) — recomendado

1. Em <https://dash.cloudflare.com> → **Realtime** → **SFU** → crie uma aplicação.
2. Copie o **App ID** e gere/copie o **App Secret**.
3. (Opcional, redes restritas) **Realtime → TURN** → crie uma TURN Key e copie o
   **Key ID** e o **Token**.
4. Em **Áudio e vídeo — serviço da sede** escolha **Cloudflare Realtime** → **Usar
   este serviço**. Preencha **App ID/App Secret** (e TURN, se tiver) → **Salvar e
   testar**.

### 3.3 LiveKit (alternativa ao Cloudflare)

1. Em <https://cloud.livekit.io> → seu projeto → **Settings → Keys** → crie uma key.
2. Copie a **URL** (`wss://seu-projeto.livekit.cloud`), a **API Key** e o
   **API Secret**.
3. Em **Áudio e vídeo** escolha **LiveKit** → **Usar este serviço**. Preencha
   **URL/API Key/API Secret** → **Salvar e testar**.

> A sede só "ativa" quando tem **Ably + um serviço de mídia** completo e escolhido.
> Enquanto não tiver, quem entrar vê "ainda não foi ativado".

### 3.4 Segredo do servidor (uma vez, antes de tudo)

Gere e cadastre `OFFICE_KEYS_ENCRYPTION_KEY` como **secret do Worker** no Cloudflare
(sem ele, não dá para cifrar/decifrar nem assinar os passes):

```bash
openssl rand -base64 48            # gere um valor longo e aleatório
# cadastre como secret (não versionar):
npx wrangler secret put OFFICE_KEYS_ENCRYPTION_KEY
```

---

## 4. SQL da migração (aplicar só com sua aprovação)

Arquivo: `supabase/migrations/20261215000016_office_credentials.sql`. É **aditivo**
(não altera nada do que existe). Reversão em `docs/reverter-sedes.sql`.

```sql
create table if not exists public.office_credentials (
  office_id uuid primary key references public.offices(id) on delete cascade,
  media_provider text check (media_provider in ('cloudflare', 'livekit')),
  ably_key_cipher     text,
  ably_key_last4      text,
  ably_verified_at    timestamptz,
  cf_app_id            text,
  cf_app_secret_cipher text,
  cf_app_secret_last4  text,
  cf_turn_key_id       text,
  cf_turn_token_cipher text,
  cf_turn_token_last4  text,
  cf_verified_at       timestamptz,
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

alter table public.office_credentials enable row level security;
revoke all on public.office_credentials from anon, authenticated;

-- Uso por sede: o gestor passa a enxergar o uso de mídia da sede dele.
drop policy if exists media_usage_manager_read on public.media_usage;
create policy media_usage_manager_read on public.media_usage for select to authenticated
  using (public.is_office_manager(office_id));
```

Como aplicar (quando você aprovar): SQL Editor do Supabase de produção, **ou**
`npx supabase db push`. **Não rode nada contra o Supabase sem sua ordem.**

---

## 5. O QUE QUEBRA NO DIA DA PUBLICAÇÃO ⚠️

No deploy desta branch, **todas as sedes existentes ficam sem chave** (a tabela
`office_credentials` nasce vazia). Como as chaves globais deixam de ser usadas para
sedes:

- **Todas as sedes param de funcionar** (incluindo a sede da própria Téte à Téte,
  `sede`): ao entrar, cada pessoa vê **"Este escritório ainda não foi ativado.
  Fale com o administrador."**
- Não conecta **chat/presença/movimento** (Ably), nem **áudio/vídeo/tela**
  (Cloudflare/LiveKit) em nenhuma sede até o admin cadastrar as chaves.
- O painel **"Online agora"** mostra as sedes como "não ativada".
- O que **continua** funcionando: login, escolher sede, admin, cadastro de
  usuários, limites, agenda (sem o aviso em tempo real do Ably) — ou seja, tudo que
  não depende de Ably/mídia.

### Decisão do dono (docs/decisao-chaves-iniciais.md) — como evitamos o apagão

Você decidiu: **as sedes que já existem (Téte à Téte e ViajaFar) continuam usando
as chaves globais atuais, cadastradas como chaves da sede na publicação, sem
interrupção. Só as sedes NOVAS (criadas daqui em diante) usam as chaves da conta
do cliente, cadastradas pelo Gestor Max; sede nova sem chave não funciona.**

Implementação: o script **`scripts/seed-office-credentials.mjs`**. Rodado **uma vez,
logo após a migração**, ele semeia `office_credentials` de **todas as sedes
existentes naquele momento** com as chaves globais atuais (Ably + Cloudflare/
LiveKit), já cifradas com o mesmo `OFFICE_KEYS_ENCRYPTION_KEY`. Como roda uma vez,
pega exatamente as sedes de hoje; as criadas depois **não** são semeadas (nascem
"não ativadas", como você quer). É idempotente (pula sedes que já têm chaves).

Passos no dia (só com sua aprovação, nesta ordem):

1. Cadastre `OFFICE_KEYS_ENCRYPTION_KEY` como secret do Worker (§3.4).
2. Aplique a migração (§4).
3. Rode o seed (confira antes com `--dry-run`):

   ```bash
   # .env.seed com NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY,
   # OFFICE_KEYS_ENCRYPTION_KEY, ABLY_API_KEY e as chaves globais de mídia
   node --env-file=.env.seed scripts/seed-office-credentials.mjs --dry-run
   node --env-file=.env.seed scripts/seed-office-credentials.mjs
   ```
4. Publique a branch. As sedes existentes seguem funcionando; as novas aparecem
   "não ativadas" até o admin cadastrar as chaves do cliente.

> Opcional, como rede de segurança: `OFFICE_KEYS_FALLBACK_GLOBAL=1` por poucos dias
> faz qualquer sede sem chave cair nas globais. **Não precisa** se o seed rodou, e
> deve ficar **desligado** em produção (durante a janela as sedes compartilhariam as
> chaves da Téte à Téte, sem isolamento real). O seed é o caminho recomendado.

---

## 6. Variáveis de ambiente

| Variável | Onde | Para quê |
| --- | --- | --- |
| `OFFICE_KEYS_ENCRYPTION_KEY` | servidor (secret do Worker) | **Obrigatória.** Cifra as chaves das sedes e assina os passes internos. |
| `OFFICE_KEYS_FALLBACK_GLOBAL` | servidor | `1` só em teste local: sedes sem chave caem nas globais. **Desligado em produção.** |
| `ABLY_API_KEY`, `CF_REALTIME_*`, `LIVEKIT_*` | servidor | Legado/teste. Em produção, deixe em branco (as sedes usam as próprias). |

---

## 7. Testes

`npm run check` (typecheck + lint + vitest) e `npm run build` passam. Testes novos:

- `tests/office-keys-crypto.test.ts` — cifrar/decifrar, IV aleatório, recusa de
  texto adulterado, `last4`.
- `tests/office-credentials.test.ts` — escolha de chave por sede; **sede sem chave
  → "não ativado", nunca cai na global**; provedor (Cloudflare/LiveKit, httpUrl);
  ativação exige Ably + mídia; status mostra só os 4 últimos (não vaza segredo);
  geração de token usa a chave da sede (via `officeAblyKey`/`officeMedia`, que as
  rotas chamam).
- `tests/seats.test.ts` — limite de pessoas bloqueia ao atingir/passar.
- `tests/sede-rls.test.ts` — a migração tranca `office_credentials` (RLS ligada,
  sem policy, sem grant) → gestor não lê as chaves.

Gestor **não gerir outra sede** continua garantido por `assertOfficeManager(id)` nas
ações e pela RLS por escritório (checagem por `office_id`), como já era no projeto.
