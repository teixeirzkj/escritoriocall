import "server-only";
// Variante modular (fetch) do Ably: roda no Cloudflare Workers e no Node. A variante padrão
// para Node carrega o msgpack/bops, que usa `new Function` (proibido no Workers).
import { BaseRest, FetchRequest } from "ably/modular";
import { officeAblyKey } from "@/lib/office-credentials";

// Um cliente REST por chave (as chaves agora são por sede).
const byKey = new Map<string, BaseRest>();

/** Cliente REST do Ably para uma API key específica (cacheado por chave). */
export function ablyRestFor(apiKey: string): BaseRest {
  let rest = byKey.get(apiKey);
  if (!rest) {
    rest = new BaseRest({ key: apiKey, plugins: { FetchRequest } });
    byKey.set(apiKey, rest);
  }
  return rest;
}

/** Cliente REST do Ably DA SEDE (lança se a sede não tiver chave cadastrada). */
export async function officeAblyRest(officeId: string): Promise<BaseRest> {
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
