import "server-only";
// Variante modular (fetch) do Ably: roda no Cloudflare Workers e no Node. A variante padrão
// para Node carrega o msgpack/bops, que usa `new Function` (proibido no Workers).
import { BaseRest, FetchRequest } from "ably/modular";
import { serverAbly } from "@/lib/env";

let rest: BaseRest | null = null;

export function ablyRest(): BaseRest {
  if (!rest) rest = new BaseRest({ key: serverAbly().apiKey, plugins: { FetchRequest } });
  return rest;
}

export async function publishServer(channel: string, name: string, data: unknown) {
  await ablyRest().channels.get(channel).publish(name, data);
}

/** Lista quem está presente em um canal (para o painel de administração). */
export async function presenceMembers(channel: string) {
  const page = await ablyRest().channels.get(channel).presence.get();
  return page.items;
}
