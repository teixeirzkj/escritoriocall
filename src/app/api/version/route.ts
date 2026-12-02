import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { mediaProvider } from "@/lib/env";

export const dynamic = "force-dynamic";

/** ID da versão publicada no Cloudflare Workers (binding version_metadata); fora do Cloudflare, nada. */
function cloudflareVersion(): string | undefined {
  try {
    const env = getCloudflareContext().env as unknown as { CF_VERSION_METADATA?: { id?: string } };
    return env.CF_VERSION_METADATA?.id;
  } catch {
    return undefined;
  }
}

/** Versão publicada e serviço de áudio/vídeo atual (abas antigas se atualizam sozinhas). */
export function GET() {
  return NextResponse.json(
    {
      build: cloudflareVersion() ?? process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev",
      provider: mediaProvider(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
