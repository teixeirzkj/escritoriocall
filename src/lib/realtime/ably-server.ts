import "server-only";
// Cliente HTTP (REST) do Ably para servidores. O `@ably/pubsub-server` declara o lado
// "servidor" (isento da cobrança por MAU das contas novas) pelo header de agente que a
// fábrica envia — com API key basta instalar o pacote. No Cloudflare Workers resolve o
// build "web" do pacote (baseado em `fetch`, sem `new Function`/eval), forçado por uma
// condição de exportação `workerd` aplicada ao package.json do pacote via patch-package
// (ver docs/ably-v3.md). Em Node (build/verificação) resolve o build node normal.
import { createHttpClient, type PubSubHttpClient } from "@ably/pubsub-server";
import { officeAblyKey } from "@/lib/office-credentials";

// Um cliente REST por chave (as chaves agora são por sede).
const byKey = new Map<string, PubSubHttpClient>();

/** Cliente REST do Ably para uma API key específica (cacheado por chave). */
export function ablyRestFor(apiKey: string): PubSubHttpClient {
  let rest = byKey.get(apiKey);
  if (!rest) {
    rest = createHttpClient({ key: apiKey });
    byKey.set(apiKey, rest);
  }
  return rest;
}

/** Cliente REST do Ably DA SEDE (lança se a sede não tiver chave cadastrada). */
export async function officeAblyRest(officeId: string): Promise<PubSubHttpClient> {
  return ablyRestFor(await officeAblyKey(officeId));
}

/** Publica no canal usando a chave do Ably DA SEDE. */
export async function publishServer(officeId: string, channel: string, name: string, data: unknown) {
  const rest = await officeAblyRest(officeId);
  await rest.channels.get(channel).publish(name, data);
}

/** Lista quem está presente em um canal (presença do Ably DA SEDE). */
export async function presenceMembers(officeId: string, channel: string) {
  const rest = await officeAblyRest(officeId);
  const page = await rest.channels.get(channel).presence.get();
  return page.items;
}
