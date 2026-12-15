import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";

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

/** Versão publicada (abas antigas avisam que saiu versão nova). */
export function GET() {
  return NextResponse.json(
    { build: cloudflareVersion() ?? process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
