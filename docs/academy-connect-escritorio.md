# Academy Connect v1 — Escritório Virtual (entrega)

Integração do Escritório Virtual com a **Comunidade** (academy.teteatete.com.br)
pelo "Academy Connect v1". A Comunidade passa a ser o **único lugar de compra,
liberação e login** do cliente: ele clica no botão do adicional na Comunidade e
abre o Escritório **já logado**, na sede da empresa dele.

Branch `feat/academy-connect` (em cima de `feat/sedes`). **Nada foi aplicado em
produção. Nenhuma migração rodou. Sem push, sem deploy.** `npm run check` passa
(typecheck + lint + 158 testes); `npx next build` compila.

Spec seguida à risca: [`docs/academy-connect-v1.md`](./academy-connect-v1.md).
Slugs aceitos no `aud`: `escritorio-virtual`, `escritorio-virtual-duda`.

---

## 1. O que mudou (resumo)

- **Porta de entrada** `GET /academy/entrar?token=<JWT>`: confere o link assinado
  pela Comunidade, garante **sede + conta + vínculo**, abre a sessão do Supabase
  (sem senha) e redireciona para a sede. Token inválido/vencido/reaproveitado →
  página de erro com "Voltar para a Comunidade".
- **Cadastro público DESLIGADO**: `/cadastro` não cria mais conta — redireciona
  para `/entrar?aviso=comunidade` (aviso "As contas são criadas pela Comunidade"
  + link). O **login por e-mail/senha continua** para quem já tem conta (equipe,
  admins, clientes atuais). Convite por link continua funcionando para quem **já
  tem conta**; quem não tem é orientado a entrar pela Comunidade.
- **Empresa da Comunidade = sede.** Coluna nova `offices.academy_company_id`
  (único, opcional). No 1º acesso de uma empresa sem sede, a sede é **criada
  automaticamente** (nome = nome da empresa, slug gerado, limite padrão),
  vinculada ao `company.id`. Ela nasce **sem chaves** → "Este escritório ainda
  não foi ativado" até o Gestor Max cadastrar (regra das SEDES; nunca usa chaves
  globais).
- **Pessoa.** Acha a conta pelo e-mail (minúsculo) no Supabase Auth; se não
  existir, cria com o service role (e-mail confirmado, senha aleatória **não
  revelada**, nome = `name` do token). Guarda `profiles.academy_sub`. Entra na
  sede: `MANAGER` → **gestor da sede (moderator)**, `ATTENDANT` → **membro**.
  Respeita o **limite de pessoas**; nunca rebaixa admin da plataforma nem o dono
  atual da sede.
- **Conferência de acesso (item 2).** Ao entrar e depois no máximo a cada 24 h,
  o Escritório chama `POST {ACADEMY_URL}/api/connect/v1/check`. `active:false` →
  encerra a sessão e mostra a mensagem da spec. Rede/5xx/404 → mantém e tenta de
  novo em 1 h. Quem não entrou pela Comunidade (sem `academy_sub`) não é conferido.
- **Webhook (item 3).** `POST /api/academy/webhook` com HMAC. `access.revoked` →
  suspende a sede (quem entra vê "O acesso deste escritório não está ativo…";
  admin da plataforma continua entrando); `access.granted` → reativa;
  `member.removed` → remove só aquela pessoa. Eventos repetidos pelo `id` são
  ignorados.
- **Admin da sede** ganha o campo **"ID da empresa na Comunidade"** (só admin da
  plataforma) para vincular as sedes que já existem.

### Arquivos principais

| Papel | Arquivo |
| --- | --- |
| Migração (aditiva) | `supabase/migrations/20261216000017_academy_connect.sql` |
| Reversão | `docs/reverter-academy-connect.sql` |
| Verificação do link (JWT HS256, puro) | `src/lib/academy/jwt.ts` |
| Config/segredos | `src/lib/academy/config.ts` |
| Sede + conta + vínculo + jti | `src/lib/academy/connect.ts` |
| Conferência de acesso (check) | `src/lib/academy/check.ts` |
| Assinatura/forma do webhook (puro) | `src/lib/academy/webhook.ts` |
| Porta de entrada | `src/app/academy/entrar/route.ts` |
| Páginas de erro/bloqueio/saída | `src/app/academy/{erro,bloqueado,sair}` |
| Webhook | `src/app/api/academy/webhook/route.ts` |
| Porta de entrada da sede (suspensão + check) | `src/app/escritorio/[slug]/page.tsx` |
| Cadastro desligado | `src/app/(auth)/cadastro/page.tsx` |
| Campo "ID da empresa na Comunidade" | `src/app/admin/escritorios/[id]/page.tsx` + `setOfficeAcademyCompany` em `src/app/admin/actions.ts` |

---

## 2. A migração

`supabase/migrations/20261216000017_academy_connect.sql` — **aditiva**, não altera
nada do que existe:

- `offices.academy_company_id text` + índice único parcial (1 empresa ⇄ 1 sede).
- `offices.academy_suspended boolean default false` (webhook revoked/granted).
- `profiles.academy_sub`, `profiles.academy_feature`, `profiles.academy_checked_at`.
  (Ficam **fora** do grant de UPDATE de `authenticated` → só o service role grava.)
- `academy_jti (jti pk, expires_at)` — links de uso único, guardados ~5 min.
- `academy_events (id pk, type, processed_at)` — ids de webhook já processados.
  Essas duas tabelas têm **RLS ligada e sem policy** (só o service role lê/escreve),
  como `office_credentials`.

Reversão: `docs/reverter-academy-connect.sql`.

**Não aplicar em produção sem sua ordem.** Quando aprovar: SQL Editor do Supabase
**ou** `npx supabase db push`.

---

## 3. Variáveis (secrets do Worker — documentar, não criar em produção)

| Variável | Para quê |
| --- | --- |
| `ACADEMY_CONNECT_SECRET` | Segredo combinado com a Comunidade: **HS256** do link, **HMAC** do webhook e **Bearer** da conferência. Só servidor. **Sem ele o Connect fica desligado** (a rota `/academy/entrar` mostra página de erro, o webhook responde 503 — nada mais quebra). |
| `ACADEMY_URL` | `https://academy.teteatete.com.br` (base da Comunidade). |
| `ACADEMY_FEATURE_SLUGS` | `escritorio-virtual,escritorio-virtual-duda` (slugs aceitos no `aud`). |
| `ACADEMY_DEFAULT_MAX_MEMBERS` | Opcional. Limite de pessoas das sedes criadas pela Comunidade (padrão **25**). |

Cadastro (quando aprovar), como os demais secrets:

```bash
npx wrangler secret put ACADEMY_CONNECT_SECRET
npx wrangler secret put ACADEMY_URL
npx wrangler secret put ACADEMY_FEATURE_SLUGS
```

Documentadas também em `.env.example`.

---

## 4. Como vincular as sedes que já existem

As sedes atuais (Téte à Téte, ViajaFar, Teste) **não** têm empresa da Comunidade
ainda. Para ligá-las:

1. Entre em `/admin/escritorios/<id-da-sede>` (como admin da plataforma).
2. Seção **"Comunidade (Academy Connect)"** → campo **"ID da empresa na
   Comunidade"**: cole o id do grupo da empresa na Comunidade (do cadastro do
   adicional no Gestor Max) → **Salvar vínculo**.
3. Pronto: quem comprar/entrar por aquela empresa cai nessa sede.

Deixar o campo em branco **desvincula**. O id é único: se já estiver em outra
sede, o salvamento recusa com aviso.

As sedes **novas** criadas pelo próprio Connect já nascem vinculadas e **não
ativadas** (sem chaves) — o Gestor Max cadastra as chaves em "Chaves de acesso".

---

## 5. URLs para cadastrar no Gestor Max

- **Endereço de entrada do projeto:**
  `https://escritoriovirtual.teteatete.com.br/academy/entrar`
- **Webhook (aviso na hora):**
  `https://escritoriovirtual.teteatete.com.br/api/academy/webhook`
- **Segredo de integração:** o valor de `ACADEMY_CONNECT_SECRET` (o mesmo nos
  dois lados).

---

## 6. Decisões tomadas (onde a spec deixava escolha)

- **MANAGER → `moderator`** (o "Administrador(a)" da sede, que já gerencia equipe
  e salas), **ATTENDANT → `member`**. Não viram `owner` ("Admin. principal") para
  não disputar a posse nem forçar o rebaixamento de um dono existente.
- **Sessão sem senha**: `auth.admin.generateLink({ type: "magiclink" })` no
  servidor + `verifyOtp({ type: "magiclink", token_hash })` com o cliente
  `@supabase/ssr`, gravando os cookies na própria resposta do `/academy/entrar`.
- **Conferência na janela de 24 h**: guardada em `profiles.academy_checked_at`.
  Em falha (rede/5xx/404) o `checked_at` é adiado para ~23 h atrás, de modo que a
  próxima tentativa aconteça em ~1 h (sem martelar a Comunidade a cada página).
- **Suspensão por webhook**: no nível da **sede** (`offices.academy_suspended`),
  conferida na porta de entrada da sede; o admin da plataforma nunca é barrado.

---

## 7. Testes (vitest)

`tests/academy-jwt.test.ts`, `tests/academy-connect.test.ts`,
`tests/academy-check.test.ts`, `tests/academy-webhook.test.ts`,
`tests/cadastro.test.ts` (e o fake do service role em
`tests/stubs/fake-admin.ts`). Cobrem: token válido/vencido/reaproveitado/`aud`
errado/assinatura errada; criação de sede na 1ª empresa e reaproveitamento;
limite de pessoas; MANAGER vira gestor; `active:false` derruba e 404 mantém;
webhook com assinatura errada 401, `revoked` suspende, `granted` reativa,
`member.removed` remove; `/cadastro` não cria conta.

`npm run check` passa. **Não** rode `npm run build`/deploy (Windows sem symlink);
para conferir o build, `npx next build` (Turbopack) — já conferido, compila.
