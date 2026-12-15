# Academy Connect v1 — integração da Comunidade com os projetos externos

A Comunidade (academy.teteatete.com.br) é o lugar único de **compra, liberação e login**. Os projetos continuam externos (cada um no seu domínio e no seu servidor) e confiam na Comunidade para saber **quem é a pessoa** e **se ela tem acesso**.

Projetos integrados:

| Projeto | Responsável | Adicional na Comunidade (slug) |
|---|---|---|
| Escritório Virtual | Riquelme | `escritorio-virtual` / `escritorio-virtual-duda` |
| Editor de vídeos (Tom) | Erick | `tom-2-0` / `tom-2-0-duda` |
| Gestor de tráfego | Gabriel | `gestor-trafego` / `gestor-trafego-duda` |

## Regras

1. **Sem cadastro aberto nos projetos.** A conta é criada automaticamente pelo e-mail que vem da Comunidade, no primeiro acesso. A tela de "criar conta" sai (ou fica só para o administrador do próprio projeto).
2. **Entrar = clicar no botão do adicional dentro da Comunidade.** A Comunidade gera um link de entrada assinado, válido por 2 minutos e de uso único. O projeto confere a assinatura, cria ou encontra a conta pelo e-mail e abre a sessão. Não há senha nova para o cliente.
3. **Acesso pago = acesso liberado.** Quando a empresa paga (Asaas) ou o Gestor Max libera o adicional na Comunidade, quem é da empresa passa a entrar. Quando o acesso é retirado, o projeto bloqueia na próxima conferência (no máximo em 24 h; na hora, se o projeto implementar o aviso do item 6).
4. **Empresa = grupo da Comunidade.** O token leva o id e o nome da empresa e o cargo da pessoa (gestor ou atendente), para o projeto separar os dados por empresa.
5. **Um segredo por projeto** (`ACADEMY_CONNECT_SECRET`), combinado entre a Comunidade e o projeto, guardado só no servidor dos dois lados. Nunca no navegador, nunca no Git.

## 1. Link de entrada (Comunidade → projeto)

A Comunidade abre, em nova aba:

```
https://<projeto>/academy/entrar?token=<JWT>
```

O JWT é **HS256** assinado com `ACADEMY_CONNECT_SECRET`, com estes campos:

```json
{
  "iss": "academy.teteatete.com.br",
  "aud": "<slug do projeto, ex.: tom-2-0>",
  "sub": "<id da pessoa na Comunidade>",
  "jti": "<id único do link>",
  "iat": 1765900000,
  "exp": 1765900120,
  "email": "pessoa@empresa.com.br",
  "name": "Nome da Pessoa",
  "role": "MANAGER | ATTENDANT",
  "company": { "id": "<id do grupo>", "name": "Agência X" },
  "community": "FREDY | DUDA",
  "feature": "tom-2-0"
}
```

O projeto **precisa**:

1. Conferir a assinatura com o segredo, `iss`, `aud` igual ao slug dele e `exp` no futuro (tolerância de 30 s).
2. Recusar `jti` já usado (guardar os `jti` por 5 minutos).
3. Encontrar a conta pelo `email` (minúsculo) ou criar uma nova com `name`, o vínculo da empresa (`company.id`) e o cargo. Guardar o `sub` da Comunidade na conta.
4. Abrir a sessão do próprio projeto e redirecionar para a tela inicial. Token inválido ou vencido: página de erro com o botão "Voltar para a Comunidade" (`https://academy.teteatete.com.br/comunidade`).

## 2. Conferência de acesso (projeto → Comunidade)

Para bloquear quem perdeu o acesso, o projeto confere ao abrir uma sessão e depois pelo menos **1 vez a cada 24 h** (por exemplo, quando a pessoa volta e a última conferência tem mais de 24 h):

```
POST https://academy.teteatete.com.br/api/connect/v1/check
Authorization: Bearer <ACADEMY_CONNECT_SECRET>
Content-Type: application/json

{ "feature": "tom-2-0", "sub": "<id da pessoa>", "email": "pessoa@empresa.com.br" }
```

Resposta `200`:

```json
{ "active": true, "role": "MANAGER", "company": { "id": "...", "name": "Agência X" }, "checkedAt": "2026-12-15T12:00:00Z" }
```

`active: false` → encerrar a sessão e mostrar "Teu acesso a este recurso não está ativo. Fala com o suporte pela Comunidade." com o link da Comunidade. Se a Comunidade estiver fora do ar (erro de rede/5xx), manter o acesso e tentar de novo em 1 h (não derrubar cliente por instabilidade).

## 3. Aviso na hora (opcional, recomendado)

A Comunidade avisa o projeto quando a liberação muda:

```
POST https://<projeto>/api/academy/webhook
X-Academy-Timestamp: 1765900000
X-Academy-Signature: sha256=<HMAC-SHA256(segredo, timestamp + "." + corpo)>

{ "id": "<id do evento>", "type": "access.granted | access.revoked | member.removed",
  "feature": "tom-2-0", "company": { "id": "...", "name": "..." }, "sub": "<opcional>", "email": "<opcional>" }
```

O projeto confere a assinatura (recusa se o timestamp tiver mais de 5 min), ignora eventos repetidos pelo `id` e responde `200`. `access.revoked` bloqueia todas as contas da empresa naquele projeto; `member.removed` bloqueia só aquela pessoa.

## 4. O que cada projeto precisa entregar

- Rota `GET /academy/entrar` (item 1) e a conferência (item 2). O webhook (item 3) é opcional.
- Cadastro público desligado.
- Variáveis: `ACADEMY_CONNECT_SECRET`, `ACADEMY_URL=https://academy.teteatete.com.br`, `ACADEMY_FEATURE_SLUGS=tom-2-0,tom-2-0-duda` (os slugs aceitos em `aud`).
- A URL pública do projeto, para cadastrar no Gestor Max.
- Testes: token válido entra; token vencido, reaproveitado, com `aud` errado ou assinado com outro segredo é recusado; `active:false` derruba a sessão.

## 5. O que a Comunidade faz

- Gestor Max: em cada adicional, os campos "Endereço de entrada do projeto" e "Segredo de integração" (cifrado, mostra só os 4 últimos caracteres, botão de gerar novo).
- Botão do adicional: quem tem acesso recebe o link assinado e abre o projeto já logado.
- `POST /api/connect/v1/check` e o envio dos avisos com nova tentativa em caso de falha.
