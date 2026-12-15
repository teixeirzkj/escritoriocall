# Link de Convidado

Função estilo Google Meet: um membro da sede gera um link; a pessoa de fora abre,
informa só o nome, espera alguém liberar e entra no Escritório Virtual como
**convidado temporário**. Quando sai (botão Sair, fecha a aba, ou o link vence),
o acesso acaba. O convidado **não cria conta** e **não deixa perfil permanente**.

---

## 1. Como usar

### Gerar o link (qualquer membro, dentro do escritório)
1. Entre no escritório da sede.
2. No topo, clique em **"Visitante"**.
3. O sistema cria o link e **copia para a área de transferência**. A janela mostra a
   validade (**24 horas**) e a sala atual, quando você está em uma.
4. Envie o link para a pessoa (WhatsApp, e-mail, etc.).

- O link é **da sede** e pode indicar a **sala** onde você está no momento da criação
  (usada para rotear o pedido de aprovação e posicionar o convidado perto de você).
- Um mesmo link serve para **várias pessoas** — cada uma faz o próprio pedido.
- O link vale **até 24 horas** a partir da criação.

### Cancelar o link
- **Quem gerou** o link, ou um **gestor/admin**, pode cancelar antes de vencer.
- Na tela da sede (admin → escritório), seção **"Convidados de hoje"**, há a lista
  de links ativos com botão **Cancelar**. Link cancelado para de aceitar novos
  pedidos imediatamente.

### Entrar como convidado
1. A pessoa abre o link `…/convidado/<código>`.
2. Digita só o **nome** e confirma.
3. Fica na **sala de espera**: *"Aguardando alguém liberar sua entrada…"*.
4. Quem pode liberar recebe o aviso em tempo real; ao **Aceitar**, o convidado entra.
5. Resultados possíveis:
   - **Ninguém responde em 5 min** → *"Ninguém liberou sua entrada. Tente de novo."*
   - **Recusado** → mensagem neutra.
   - **Sede indisponível** (não ativada/suspensa, ou sem chave) →
     *"Este escritório não está disponível no momento."*

### Aprovar um pedido
Recebem o aviso **"Fulano (convidado) quer entrar"** com **Aceitar / Recusar**:
- quem está **na mesma sala** que o link indica; **e**
- **quem gerou** o link, esteja onde estiver no escritório (se o link não indica
  sala, também o **gestor** da sede).

O aviso some automaticamente após 5 minutos.

### Sair
- Botão **"Sair"** encerra na hora.
- **Fechar a aba** encerra pelo fim da presença (Ably) + expiração curta de
  inatividade (~150 s sem heartbeat).
- **Link vencido/cancelado** derruba quem ainda estiver dentro (o token de mídia/
  realtime dura no máximo 10 min e não é renovado; um watchdog no cliente confere
  o status a cada 20 s).
- Depois de sair, **o mesmo navegador precisa pedir aprovação de novo**.

---

## 2. O que o convidado vê (e o que não vê)

**Vê** (como visitante): o escritório inteiro — aparece no mapa com o nome e um selo
**"👋 … · Convidado"**, anda, entra nas **salas abertas**, usa **áudio/vídeo/tela**
por proximidade e dentro das salas, e o **chat da sala/geral** (apenas mensagens a
partir da entrada dele).

**NÃO vê / NÃO acessa:**
- mensagens **diretas (DM)** de outros — a aba "Privadas" do chat some, e os botões
  de tocar/DM nos participantes ficam ocultos;
- **lista de membros com e-mails**, **admin**, **configurações**, **uso/custos**,
  **chaves**, **convites**;
- **histórico de chat anterior** à entrada (o servidor devolve histórico vazio e o
  chat do convidado **não é persistido**);
- **salas trancadas/privadas** (bloqueio no cliente e no servidor);
- **agenda/quadro**, controle de música e outros recursos de membro.

---

## 3. Limites e chaves

- Convidados **não contam** no limite de membros da sede (`max_members`).
- Convidados **contam** no limite de **pessoas online** (`max_online`).
- Máximo de **10 convidados simultâneos** por sede.
- Tudo usa as **chaves da sede** (Ably e Cloudflare/LiveKit), **nunca** as globais.
  Sede não ativada ou suspensa, ou sem chave configurada → convidado vê
  *"Este escritório não está disponível no momento."*

---

## 4. Segurança

- **Sessão temporária**: cada convidado é uma linha em `office_guests`, identificada
  por um **cookie `ev_guest` httpOnly, assinado (HMAC)**, `sameSite=lax`,
  `secure` em produção, validade 24 h. **Não usa Supabase Auth.**
- **Identidade namespaced**: o convidado nunca recebe um UUID real de usuário. O
  `clientId` do Ably e a identidade de mídia são `guest:<guestId>` — isolados dos
  membros.
- **Tudo conferido no servidor** a cada requisição: cookie válido → convidado →
  status efetivo `approved` → link ainda utilizável (não vencido/cancelado) → não
  ocioso. Qualquer falha nega o acesso.
- **Capability mínima no Ably**: presença + canais públicos da sede + canais das
  salas que o convidado pode entrar. **Sem** canais de DM e **sem** o canal de
  controle de admin.
- **Mídia** (Cloudflare Realtime / LiveKit): só nas salas permitidas; sala trancada
  é recusada no servidor; capacidade re-checada no `pull`.
- **Chat não persistido**: a mensagem do convidado é publicada em tempo real, mas
  **não é gravada** no banco (também satisfaz "não gravar conteúdo").
- **Rotas compartilhadas** (`/api/ably/token`, `/api/livekit/token`, `/api/rtc`,
  `/api/messages`): quando **não há sessão de membro**, delegam para o ramo de
  convidado resolvido pelo cookie. O caminho dos membros permanece **inalterado**
  (zero regressão).
- **Status efetivo** (lógica pura, testada): `pending` > 5 min → `timeout`;
  `approved` com link inutilizável → `expired`; `approved` com heartbeat velho →
  `expired`.

---

## 5. Registro ("Convidados de hoje")

Guardado em `office_guests` para o gestor conferir depois, **sem gravar conteúdo**:
quem **gerou** o link, quem **aprovou**, **nome** do convidado, horários de
**pedido / entrada / saída** e **status**. Exibido na tela da sede
(admin → escritório → **"Convidados de hoje"**): links ativos (com cancelar) e a
tabela das últimas 24 h.

---

## 6. Banco de dados — migração para você aplicar

> **Importante:** a migração é **aditiva** e vem com **RLS ligada e sem policy**
> (acesso só via *service role*). Nada foi aplicado em produção; aplique você quando
> quiser.

- Migração: `supabase/migrations/20261217000018_office_guests.sql`
  - `office_guest_links` — id, office_id, created_by, room_id (opcional),
    expires_at, canceled_at, created_at.
  - `office_guests` — id, office_id, link_id, name (1..40), status
    (`pending`/`approved`/`denied`/`left`), approved_by, requested_at, decided_at,
    entered_at, left_at, last_seen_at, created_at.
  - Ambas com `alter table … enable row level security` e
    `revoke all … from anon, authenticated`.

### Aplicar
No painel do Supabase (SQL Editor) ou via CLI, rode o conteúdo do arquivo de
migração acima contra o banco da sede. Em produção, o fluxo normal de deploy de
migrações da sua infra também o aplica.

### Reverter
Arquivo: `docs/reverter-convidados.sql` (dá `drop table` nas duas tabelas).

---

## 7. Mapa dos arquivos

**Backend / libs**
- `src/lib/guest/cookie.ts` — cookie assinado + helpers `guest:<id>`.
- `src/lib/guest/guests.ts` — constantes, tipos, status efetivo e acesso ao banco
  (funções puras com injeção do client admin, testáveis).
- `src/lib/guest/capability.ts` — capability do Ably, acesso a sala, regra de limite.
- `src/lib/guest/server.ts` — ler/gravar/limpar o cookie na request/response.

**Rotas**
- `src/app/api/guest/link` — criar (POST) / cancelar (DELETE) link.
- `src/app/api/guest/request` — pedir entrada (público).
- `src/app/api/guest/status` — poll do status (sala de espera / watchdog).
- `src/app/api/guest/approve` — aceitar/recusar (membro).
- `src/app/api/guest/bootstrap` — dados do escritório para o convidado aprovado.
- `src/app/api/guest/leave` — encerrar sessão.
- `src/app/convidado/[code]` — página pública do link.

**UI**
- `src/components/office/GuestInviteDialog.tsx` — botão "Visitante" / copiar link.
- `src/components/guest/GuestGate.tsx` — formulário → espera → escritório.
- `src/components/office/Prompts.tsx` — card "quer entrar" (Aceitar/Recusar).
- `OfficeClient.tsx`, `TopBar.tsx`, `ParticipantsPanel.tsx`, `ChatPanel.tsx`,
  `OfficeScene.ts`, `bridge.ts`, `useOfficeRealtime.ts` — modo convidado reaproveita
  a mesma tela de escritório, com DM/admin/agenda/música desligados e o selo
  "Convidado" no mapa e na lista.

**Testes:** `tests/convidados.test.ts` (cobre link vencido/cancelado; pedido →
aprovado → capability limitada; recusado; sem resposta 5 min; sem DM/admin/sala
privada; não conta em `max_members` e conta em `max_online`; limite de 10; sair
encerra).
