# Mural da equipe

Um **quadro de recados na parede do escritório**. Cada sede tem o seu. A equipe
posta avisos, links, fotos e lembretes em "post-its" coloridos, e todo mundo vê.

Branch `feat/mural`. **Nada foi aplicado em produção**: a migração não rodou, não
houve publicação nem push.

![Mural aberto](capturas-mural/02-mural-aberto-varios-cards.png)

---

## 1. Como usar (para a equipe)

### Abrir o mural
- No mapa, o mural fica na **parede de cima da área de trabalho** (um quadro de
  cortiça com papeizinhos coloridos).
- **Chegue perto** dele com o personagem: aparece o aviso **"Mural da equipe ·
  Abrir mural"**. Clique em **Abrir mural** (ou aperte **E** no teclado).
- Ou **clique direto no quadro**: o personagem vai até ele e o mural abre.

### Bolinha vermelha = recado novo
- Quando alguém posta um card novo, o quadro no mapa ganha uma **bolinha vermelha**
  piscando. Ela some quando você abre o mural.
- Quem está online também recebe um aviso no canto da tela:
  **"Fulana postou no mural: título"** com o botão **Ver**, que abre o mural.
- Se o mural já está aberto, a lista se atualiza sozinha (novo, editado ou apagado).

### Postar um card
1. Abra o mural e clique em **Novo card**.
2. Escreva o **título** (obrigatório) e, se quiser, o **texto**.
3. Escolha a **cor** (amarelo, rosa, verde, azul, laranja ou lilás).
4. Opcional:
   - **Imagem**: "Adicionar imagem". Fotos grandes são reduzidas sozinhas.
   - **Link**: cole o endereço. No card ele vira o botão **"Abrir link"** (abre em
     outra aba). Pode colar sem `https://` (ex.: `www.site.com.br`).
   - **Validade**: "Até amanhã", "1 semana", "1 mês" ou "Escolher dia". Depois desse
     dia o card **sai do mural sozinho**.
   - **Fixar no topo**: o card fica sempre em primeiro.
5. Clique em **Publicar no mural**.

### Editar, fixar, apagar
- Todo card mostra **quem postou e quando** ("por Fulana · há 2 h") e "editado" se
  alguém mudou depois.
- **Qualquer pessoa da equipe** pode **Fixar/Desafixar**, **Editar** e **Apagar**
  qualquer card (inclusive de outra pessoa).
- **Apagar pede confirmação** e não dá para desfazer.

### Vencidos
- Na aba **Vencidos** ficam os cards que passaram da validade.
- **Reativar** devolve o card ao mural (sem validade). Também dá para **Editar**
  (escolhendo uma nova validade) ou **Apagar** de vez.

### Convidados (link de visitante)
- O convidado **vê** o mural (cards ativos), mas **não posta, não edita, não fixa,
  não apaga** e não vê a aba Vencidos. Os botões nem aparecem, e o servidor recusa.

### Celular
- Funciona no celular (testado em 390 px): mural em tela cheia, um card por linha,
  formulário em tela cheia com botões grandes.

---

## 2. Capturas (`docs/capturas-mural/`)

| Arquivo | O que mostra |
| --- | --- |
| `01-quadro-no-mapa-com-bolinha.png` | Quadro na parede com a bolinha de novidade e a dica "Abrir mural" |
| `02-mural-aberto-varios-cards.png` | Mural com cores, imagem, links, validade, card fixado e "editado" |
| `03-criar-card.png` / `03b-link-invalido.png` | Formulário de novo card; link `javascript:` recusado com mensagem |
| `04-card-publicado.png` | Card novo publicado (imagem, link e validade de 1 semana) |
| `05-editar-card.png` | Editando o card de outra pessoa |
| `06-confirmar-apagar.png` | Confirmação antes de apagar |
| `07-filtro-vencidos.png` | Aba Vencidos com "Reativar" |
| `08-toast-aviso-e-bolinha.png` / `08b-ver-abre-o-mural.png` | Aviso "Fulana postou no mural" com "Ver", bolinha de volta, e o "Ver" abrindo o mural |
| `09`, `10`, `11` (celular) | Mapa com a dica, mural e novo card em 390 px |
| `12-convidado-so-ve.png` | Convidado: só leitura, sem botões de edição |

As capturas foram feitas na **prévia local** `/dev/mural` (ver item 6): o mapa e os
componentes são os de verdade; só os dados vêm de uma API em memória, porque o
projeto não tem banco local (o Supabase é o de produção e não foi tocado).

---

## 3. Banco de dados — migração para você aplicar

> **A migração é aditiva** (só cria coisas novas) e **não foi aplicada**. Aplique
> quando aprovar, no SQL Editor do Supabase ou com `npx supabase db push`.

Arquivo: `supabase/migrations/20261218000019_office_board.sql`

- **`office_board_cards`** — os cards: `office_id` (sede), `author_id`, `title`
  (1–80), `body` (até 1000), `color` (paleta fixa), `image_path`, `link_url`
  (só `http(s)://`, até 500), `expires_at`, `pinned`, `created_at`, `updated_at`,
  `updated_by` (null = nunca editado). Checks no banco repetem as regras do servidor.
- **`office_board_seen`** — "último visto" por pessoa e sede (`office_id`,
  `user_id`, `seen_at`), para a bolinha de novidade.
- **Bucket `mural` (privado)** no Storage, 2 MB, PNG/JPG/WEBP. Sem policy: só o
  servidor envia e lê; o navegador recebe **links assinados que valem 6 horas**.
- **RLS ligada** nas duas tabelas: membro da sede pode **ler** os cards da própria
  sede; cada pessoa lê o próprio "visto". **Nenhuma policy de escrita** — tudo é
  gravado pelo servidor (service role) depois de validar.

### Reverter
Arquivo: `docs/reverter-mural.sql` (apaga as duas tabelas). O bucket com as
imagens precisa ser esvaziado pelo painel antes de ser removido (instruções no
arquivo).

---

## 4. Como funciona por dentro

| Parte | Arquivo |
| --- | --- |
| Regras compartilhadas (paleta, limites, link, validade, textos de data) | `src/lib/mural.ts` |
| Acesso e banco (membro/convidado/sede, criar, editar, fixar, reativar, apagar, visto) | `src/lib/mural-server.ts` |
| Ajudantes das rotas (sessão ou cookie de convidado, aviso em tempo real, imagens) | `src/lib/mural-http.ts` |
| Rotas | `src/app/api/mural/route.ts` (GET/POST/PATCH/DELETE), `src/app/api/mural/seen/route.ts` |
| Quadro no mapa | `src/lib/game/map.ts` (item `muralBoard`), `art/environment.ts` (desenho), `OfficeScene.ts` (bolinha) |
| Tela | `src/components/office/mural/` (`MuralDialog`, `MuralCardView`, `MuralEditor`, `MuralPrompt`, `useMural`, `api.ts`) |
| Aviso com botão "Ver" | `src/components/office/Toasts.tsx` |
| Testes | `tests/mural.test.ts` |

- **Validação no servidor**: título/texto/tamanhos, cor só da paleta, link só
  http/https (bloqueia `javascript:`, `data:`, `ftp:`), validade futura e de até 1
  ano, imagem conferida pelos **bytes** (não pelo nome) e caminho dentro da pasta
  da sede, card precisa ser **da mesma sede** (card de outra sede = "não
  encontrado"), convidado não escreve, limite de 300 cards por sede e de 20
  alterações por minuto por pessoa.
- **Tempo real**: o servidor publica o evento `mural` no canal do chat geral da
  sede (`office:<id>:chat`), que membros **e** convidados já assinam e só o
  servidor publica. Se o Ably falhar, a alteração fica salva mesmo assim (quem
  abrir o mural vê).
- **Imagem**: o navegador reduz para no máximo 1600 px (JPEG 85%) antes de enviar.
  Ao trocar/remover a imagem ou apagar o card, o arquivo antigo é apagado.
- **Posição do quadro**: parede de cima da área de trabalho, no mapa clássico
  (entre a planta e a porta) e no mapa gerado (ao lado do painel da logo). Nas
  sedes com área de trabalho pequena (até 6 lugares), o painel da logo ficou um
  pouco mais estreito para o quadro caber.
- **Editor de itens**: o projeto **não tem** editor de itens do mapa (o mapa é
  gerado pela configuração da sede). O quadro segue a posição automática acima e
  acompanha as mudanças de layout da sede (ex.: mais mesas = área maior).

---

## 5. Verificação feita

- `npm run check` (typecheck + lint + 198 testes, 23 novos do mural) — passou.
- `npm run build` — passou; `/dev/mural` responde **404** no build de produção.
- Testes novos (`tests/mural.test.ts`): membro cria, **outro membro edita, fixa e
  apaga**; **convidado bloqueado** (criar/editar/fixar/apagar/vencidos) e convidado
  de outra sede ou não aprovado barrado; **outra sede bloqueada** (não membro,
  banido, card de outra sede = 404); **vencido some** do mural e aparece em
  Vencidos, e reativar devolve; **URL inválida rejeitada** (`javascript:`, `ftp:`
  e lixo); imagem conferida por bytes e pasta; limite de cards; bolinha de
  novidade (não acende para o próprio card, some ao abrir, volta com card novo);
  quadro presente e clicável em todos os mapas, sem cobrir a logo.
- Navegador (Chrome, roteiro automatizado): abrir pela dica, criar com imagem/link/
  validade, link inválido, editar card de outra pessoa, confirmar apagar, Vencidos,
  aviso "Ver" com bolinha, celular 390 px e convidado só leitura — **sem erros no
  console**.
- Rotas reais no servidor local sem Supabase: respondem `400` para dados inválidos e
  `503` "integração não configurada" (como as outras rotas).

**Não testado de ponta a ponta**: gravação real no Supabase (tabelas, bucket e
links assinados) e o aviso real pelo Ably — dependem da migração aplicada. Depois
de aplicar, vale um teste rápido com duas pessoas numa sede de teste.

---

## 6. Prévia local (para desenvolvimento)

`npm run dev` e abra `http://localhost:3000/dev/mural`:
- `?abrir=1` abre o mural direto; `?convidado=1` mostra como convidado.
- Botão **"Simular post de outra pessoa"** dispara o aviso e a bolinha.
- Só existe em desenvolvimento (em produção dá 404).

---

## 7. Riscos e cuidados

- **Aplicar a migração antes de publicar o código.** Sem as tabelas, o mural abre
  com "Não foi possível carregar o mural" (o resto do escritório funciona normal).
- **Qualquer membro apaga qualquer card** (decisão do cliente). Não há lixeira nem
  histórico de quem apagou; o apagar pede confirmação.
- **Links assinados das imagens valem 6 h**. Quem deixa o mural aberto mais que isso
  pode ver imagem quebrada até reabrir (reabrir renova).
- **Imagens apagadas do Storage na hora**: se o banco falhar depois do envio, o
  servidor tenta remover o arquivo; em falhas raras pode sobrar um arquivo órfão no
  bucket (sem link para ninguém, pois o bucket é privado).
- **Limite de frequência em memória** (como o resto do projeto): vale por instância.
- **Conteúdo é livre**: o mural não modera texto/imagem. Links abrem em nova aba com
  `noopener noreferrer`; o card nunca renderiza HTML (texto puro).
- **Convidado** vê os cards ativos da sede inteira (como vê o chat geral). Se algum
  recado for só interno, não poste no mural enquanto houver convidado, ou use
  validade curta.
- O aviso em tempo real usa o canal do chat geral: conta como uma mensagem do Ably
  por alteração (volume muito baixo).
