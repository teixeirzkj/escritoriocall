# Migração do Ably para os SDKs v3 (Pub/Sub)

Contexto: contas novas do Ably (cobrança por **MAU** — monthly active users) recusam o
pacote `ably` antigo com a mensagem:

> This version of the Ably SDK is not compatible with your account, which uses MAU
> pricing. Use `@ably/pubsub-device` 3.0.0+ on end-user devices or `@ably/pubsub-server`
> on servers.

O projeto migrou de `ably@^2.30` para os pacotes novos **`@ably/pubsub-server`** (servidor)
e **`@ably/pubsub-device`** (navegador), ambos na `3.4.0`.

---

## 1. Os pacotes

Os dois pacotes saem do mesmo monorepo do `ably-js` (`ably-pubsub-js`) e compartilham o
núcleo **`@ably/pubsub-core`** (dependência exata, instalada junto). O núcleo carrega as
declarações de API e as classes `ErrorInfo`/`EventEmitter` comuns. Mesmo protocolo de fio
do `ably` v2 — a diferença é **quem declara qual lado da conexão** (device × server), para a
cobrança por MAU.

| Pacote | Para quê | Fábrica principal | Tipo do cliente |
| --- | --- | --- | --- |
| `@ably/pubsub-server` | servidores/back-end que você opera | `createHttpClient({ key })` | `PubSubHttpClient` (REST) |
| | | `createRealtimeClient({ key })` | `PubSubRealtimeClient` |
| `@ably/pubsub-device` | navegador, mobile, apps do usuário final | `createClient({ ... })` | `PubSubClient` (Realtime) |

As **classes não são mais `new`áveis**: `new Ably.Rest`/`new Ably.Realtime` deram lugar às
fábricas (`createHttpClient`, `createClient`). A fábrica é o que injeta o header de agente
(`ably-pubsub-server` / `ably-pubsub-device`) que declara o lado da conexão ao Ably.

### O que cada lado significa (MAU)

- **Servidor** (`@ably/pubsub-server`): tráfego **isento** da contagem de MAU, do limite de
  concorrência por client-ID e da exigência de client-ID.
  - Com **API key** (nosso caso): só instalar o pacote basta — o header de agente que a
    fábrica envia é o que o Ably classifica. **Nenhuma configuração a mais.**
  - Com **token auth** (`authUrl`/`authCallback`): o Ably só concede o lado servidor com um
    claim assinado `x-ably-clientType=server` no token; sem ele a conexão é **rejeitada**.
    **Não é o nosso caso no servidor** — o servidor usa a API key direto.
- **Device** (`@ably/pubsub-device`): tráfego **conta** para o MAU. Em conta MAU, a conexão
  do device **precisa carregar um client-ID** (senão é rejeitada no connect) e fica sujeita
  ao limite de concorrência por client-ID. Device é o lado padrão — **não precisa de claim**.

> No nosso fluxo o navegador conecta com um **TokenRequest** emitido pelo servidor com
> `clientId: user.id` (ver `/api/ably/token`). Logo a conexão do device sempre carrega
> client-ID → compatível com contas MAU.

---

## 2. API do servidor — `PubSubHttpClient` (drop-in do antigo `BaseRest`)

`createHttpClient(key | ClientOptions)` devolve um `PubSubHttpClient` com exatamente os
métodos que usávamos no `BaseRest` do `ably/modular`:

| Uso antigo (`ably/modular` `BaseRest`) | Novo (`PubSubHttpClient`) |
| --- | --- |
| `rest.channels.get(ch).publish(name, data)` | igual — overload `publish(name: string, data: any, options?)` existe |
| `rest.channels.get(ch).presence.get()` → `page.items` | igual — `HttpPresence.get()` → `PaginatedResult<PresenceMessage>` |
| `rest.auth.createTokenRequest({ clientId, capability, ttl })` | igual — `auth: Auth` tem `createTokenRequest(tokenParams?, authOptions?)` |
| `rest.auth.requestToken({ ttl })` | igual — `auth.requestToken(tokenParams?, authOptions?)` |
| `rest.stats({ unit, limit, direction })` → `page.items[0].entries` | igual — `stats(params?: StatsParams)`; `Stats.entries: Partial<Record<string, number>>` |

- `StatsParams.unit` aceita a string `'month'` (`StatsIntervalGranularity` é união de
  `'minute' | 'hour' | 'day' | 'month'`).
- **`stats()` existe no SDK novo** — não foi preciso cair para a REST API HTTP crua.

Tipos a importar: `import { createHttpClient, type PubSubHttpClient } from "@ably/pubsub-server";`

---

## 3. API do navegador — `PubSubClient` (drop-in do antigo `Ably.Realtime`)

`createClient(ClientOptions | key)` devolve um `PubSubClient` (estende
`PubSubRealtimeClient`). Toda a API realtime que o hook usa continua igual:
`connection.on/id/state`, `channels.get`, `channel.subscribe/publish/detach/unsubscribe`,
`channel.presence.enter/update/leave/get/subscribe`, `auth.authorize`, `close`.

`ClientOptions` (de `@ably/pubsub-core/device`) tem `authCallback`, `echoMessages`,
`closeOnUnload` com as mesmas assinaturas. O `authCallback` é
`(data: TokenParams, callback: (error, tokenRequestOrDetails) => void) => void` — idêntico ao
do `ably` v2.

Tipos a importar:
`import { createClient, type PubSubClient, type RealtimeChannel, type PresenceMessage, type TokenRequest } from "@ably/pubsub-device";`

Observações do build web do device:
- Usa **JSON** por padrão (MessagePack fica de fora para encolher o bundle). Sem impacto no
  comportamento; se um dia quiser binário, passe o plugin `MsgPack` de
  `@ably/pubsub-device/msgpack`.
- Logs abaixo de `error` são removidos no build web; para log completo, use
  `@ably/pubsub-device/debug` (mesma API).

---

## 4. Compatibilidade com Cloudflare Workers (sem `new Function`/eval, com `fetch`)

Este é o ponto sensível. O servidor roda no **Cloudflare Workers** (via
`@opennextjs/cloudflare`), onde `new Function`/`eval` são proibidos e não há APIs Node de
rede. O código antigo resolvia isso usando `ably/modular` (`BaseRest` + `FetchRequest`).

O `@ably/pubsub-server` **não exporta** `./modular`. Ele tem dois builds no `.`:

| Build | Condição de export | `new Function` | `got` (Node http) | HTTP |
| --- | --- | --- | --- | --- |
| `dist/node.{js,mjs}` | `node` | **sim (2×)** | **sim** | got/ws |
| `dist/index.{js,mjs}` | `import`/`require` (default/web) | não | não | **fetch** + XHR |

- O build web (`dist/index.mjs`) é **auto-suficiente** (inlina o core-impl), sem `eval`, e
  escolhe o transporte HTTP em runtime: usa XHR se `XMLHttpRequest` existir, senão **`fetch`**
  (`Platform.Config.fetchSupported = !!globalThis.fetch`). No workerd não há
  `XMLHttpRequest` e há `fetch` → ele usa `fetch` **sem precisar de plugin** (ambos os
  implementadores, `XHRRequest` e `FetchRequest`, já vêm embutidos). A única dependência de
  runtime é `@ably/pubsub-core`, que é neutra (um único build, ~13 KB, sem `eval`/`got`).

### O problema de resolução no opennext

O `@opennextjs/cloudflare` empacota o servidor com esbuild em `platform: "node"` +
`conditions: ["workerd"]`. As condições efetivas ficam `["workerd", "node", "import"/"require",
"default"]`. O plugin `resolve-packages` do opennext só dá tratamento especial (manter **só**
a subárvore `workerd`, descartando `node`) a pacotes que **declaram** a condição `workerd`.
O `@ably/pubsub-server` **não declara** → o esbuild resolve o `.` pela condição `node` primeiro
→ cairia no **`dist/node.mjs`** (com `new Function` + `got`) → `EvalError` / quebra no Worker.

### Primeiro: impedir o Turbopack de embutir o build Node

Há **duas** etapas de empacotamento. O `next build` (Turbopack) roda **antes** do opennext e,
em `platform: node`, resolve `@ably/pubsub-server` pela condição `node` e **embute** o
`dist/node.mjs` (com `got` + `new Function`) direto no chunk do servidor. Nesse caso o patch do
opennext (abaixo) não adianta, porque o import já virou código embutido antes de o opennext
rodar — e o Worker quebraria com `EvalError`.

A correção é marcar os pacotes como **externos** no servidor, em `next.config.ts`:

```ts
serverExternalPackages: ["@ably/pubsub-server", "@ably/pubsub-core"],
```

Assim o Turbopack **não** embute o pacote: o import continua como especificador nu
(`@ably/pubsub-server`), e o opennext é quem resolve e empacota — aí sim pela condição `workerd`.

> Sintoma de que faltou isso: no bundle de `.open-next/server-functions/default/` aparece
> `pubsub-server/dist/node` e `fetchSupported` **não** aparece. Com a correção é o contrário:
> aparece `pubsub-server/dist/index` + `fetchSupported`, e `dist/node` some.

### Depois: condição `workerd` via patch-package

Adicionamos uma condição `workerd` ao `exports["."]` do `@ably/pubsub-server` apontando para o
build fetch, persistida com **patch-package** (`patches/@ably+pubsub-server+3.4.0.patch`,
reaplicada no `postinstall`):

```jsonc
"exports": {
  ".": {
    "workerd": {
      "import": "./dist/index.mjs",
      "require": "./dist/index.js"
    },
    "node": { /* ...original... */ },
    "import": { /* ...original... */ },
    "require": { /* ...original... */ }
  },
  // demais subpaths inalterados
}
```

Com isso, no Worker o opennext mantém só a subárvore `workerd` → resolve `dist/index.mjs`
(fetch, sem `eval`). Em Node local (`next build`, scripts de verificação) a condição `workerd`
não está ativa → resolve o `node.mjs` normal (que funciona bem em Node). O `@ably/pubsub-core`
não precisa de patch (build único, já seguro em qualquer runtime).

> O patch é aplicado automaticamente no `postinstall` (`patch-package`). Se o `patches/`
> for perdido, para recriar o patch do zero: edite o `exports` acima em
> `node_modules/@ably/pubsub-server/package.json` e rode (o patch-package ignora
> `package.json` por padrão, por isso os filtros):
>
> ```sh
> npx patch-package @ably/pubsub-server --include 'package\.json$' --exclude 'NAO_CASA_NADA'
> ```

### Patch do EPERM do opennext (Windows) — não mexer

Independente desta migração, `node_modules/@opennextjs/aws/dist/build/copyTracedFiles.js`
tem um ajuste local para o `EPERM` de symlink no Windows (no `catch` do `symlinkSync`, se
`e.code === "EPERM"`, faz `cpSync(from, to, { recursive: true, dereference: true })`). Após
qualquer `npm install`, confirme que o arquivo ainda contém `"EPERM"`; se tiver sido
sobrescrito, reaplique.

---

## 5. Contas antigas × contas MAU

Os SDKs v3 falam o **mesmo protocolo** e atendem contas antigas (não-MAU) e novas (MAU):

- Conta antiga (ex.: a da Téte à Téte, chave `ABLY_API_KEY`): o header de agente
  `ably-pubsub-server`/`ably-pubsub-device` é só informativo para a classificação; a conta
  antiga simplesmente não aplica regras de MAU. Tudo funciona como antes.
- Conta nova (MAU): o servidor fica isento (API key + header de agente) e o device é contado,
  mas conecta com client-ID (via TokenRequest) → aceito.

Ou seja, a troca é segura para os dois tipos de conta sem código condicional.

---

## 6. Arquivos tocados

- `src/lib/realtime/ably-server.ts` — `createHttpClient` + `PubSubHttpClient` (servidor).
- `src/lib/realtime/useOfficeRealtime.ts` — `createClient` + tipos de `@ably/pubsub-device`.
- `src/app/api/ably/token/route.ts`, `src/lib/office-credentials-verify.ts`,
  `src/lib/plan.ts` — sem mudança de código (usam `ablyRestFor`); só herdam o novo cliente.
- `next.config.ts` — `serverExternalPackages: ["@ably/pubsub-server", "@ably/pubsub-core"]`.
- `package.json` — remove `ably`, adiciona `@ably/pubsub-server` e `@ably/pubsub-device`,
  `patch-package` (dev) + `postinstall`.
- `patches/@ably+pubsub-server+3.4.0.patch` — condição `workerd`.

## 7. Verificação

- `scripts/ably-verify/verify.mjs` (não versionado): com a chave real
  (`ABLY_API_KEY=<chave> node scripts/ably-verify/verify.mjs`) faz o round-trip completo —
  `requestToken`, `createTokenRequest` (capability no formato da rota), `publish` em
  `teste:verificacao-v3` e `presence.get` pelo servidor; e o device (`pubsub-device`)
  conecta com o TokenRequest, entra na presença e recebe a mensagem.
- Build Workers: `npx next build` + `npx opennextjs-cloudflare build` ok; `preview` + `curl`
  em `/api/ably/token` → **401** (sem login), **sem** `EvalError`/`new Function`.
- `npm run check` (typecheck + lint + 158 testes) verde, sem alterar mocks.
