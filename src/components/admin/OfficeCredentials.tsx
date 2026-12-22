import { CheckCircle2, CircleAlert, KeyRound } from "lucide-react";
import {
  saveOfficeAbly,
  saveOfficeCloudflare,
  saveOfficeLiveKit,
  setOfficeMediaProvider,
} from "@/app/admin/actions";
import { ActionForm } from "@/components/admin/ActionForm";
import { Labeled } from "@/components/admin/OfficeFields";
import type { OfficeActivation, OfficeCredentialsStatus } from "@/lib/office-credentials";
import { PasswordInput } from "@/components/ui/PasswordInput";

function Badge({ ok, okLabel, offLabel }: { ok: boolean; okLabel: string; offLabel: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs ${ok ? "bg-emerald-400/15 text-emerald-300" : "bg-[var(--amber)]/15 text-[var(--amber)]"}`}>
      {ok ? <CheckCircle2 size={12} /> : <CircleAlert size={12} />}
      {ok ? okLabel : offLabel}
    </span>
  );
}

/** Pista do segredo já guardado (só os 4 últimos) para o placeholder do campo. */
function kept(last4: string | null): string {
  return last4 ? `•••• ${last4} (deixe em branco p/ manter)` : "";
}

/**
 * Chaves de acesso de UMA sede (ativação). SÓ o admin da plataforma vê e troca.
 * Segredos nunca voltam ao navegador: mostramos apenas os 4 últimos caracteres.
 */
export function OfficeCredentials({
  officeId,
  status,
  activation,
}: {
  officeId: string;
  status: OfficeCredentialsStatus;
  activation: OfficeActivation;
}) {
  return (
    <section className="card p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-white">
          <KeyRound size={17} className="text-[var(--amber)]" /> Chaves de acesso (ativação)
        </h2>
        <Badge ok={activation.activated} okLabel="sede ativada" offLabel="não ativada" />
      </div>
      <p className="mb-5 text-sm text-[var(--muted)]">
        Cada sede roda na conta do cliente: as chaves ficam cifradas no banco, nunca aparecem no navegador (só os 4 últimos
        caracteres) e são testadas no provedor ao salvar. O gestor da sede não vê isto.
      </p>

      {/* Ably */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Ably — chat, presença e movimento</h3>
          <div className="flex gap-2">
            <Badge ok={status.ably.set} okLabel={`chave •••• ${status.ably.last4 ?? ""}`} offLabel="sem chave" />
            {status.ably.set && <Badge ok={Boolean(status.ably.verifiedAt)} okLabel="testada" offLabel="não testada" />}
          </div>
        </div>
        <ActionForm action={saveOfficeAbly} submitLabel="Salvar e testar" className="space-y-3">
          <input type="hidden" name="officeId" value={officeId} />
          <Labeled label="API key do Ably" hint="App → API Keys. Formato app.id:chave:segredo, com publish, subscribe e presence.">
            <PasswordInput name="ably_key" autoComplete="off" maxLength={300} placeholder={kept(status.ably.last4) || "cole a API key"} className="input h-10 text-sm" />
          </Labeled>
        </ActionForm>
      </div>

      {/* Serviço de áudio/vídeo */}
      <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Áudio e vídeo — serviço da sede</h3>
          <Badge ok={Boolean(activation.provider)} okLabel={activation.provider === "cloudflare" ? "Cloudflare" : activation.provider === "livekit" ? "LiveKit" : ""} offLabel="não escolhido" />
        </div>
        <ActionForm action={setOfficeMediaProvider} submitLabel="Usar este serviço" className="flex flex-wrap items-end gap-3" submitClassName="btn-ghost h-10 px-3 text-sm">
          <input type="hidden" name="officeId" value={officeId} />
          <Labeled label="Serviço">
            <select name="provider" defaultValue={status.provider ?? "cloudflare"} className="input h-10 text-sm">
              <option value="cloudflare">Cloudflare Realtime</option>
              <option value="livekit">LiveKit</option>
            </select>
          </Labeled>
        </ActionForm>

        {/* Cloudflare */}
        <div className="mt-4 border-t border-white/10 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Cloudflare Realtime</h4>
            {status.cloudflare.secretSet && <Badge ok={Boolean(status.cloudflare.verifiedAt)} okLabel="testada" offLabel="não testada" />}
          </div>
          <ActionForm action={saveOfficeCloudflare} submitLabel="Salvar e testar" className="space-y-3" submitClassName="btn-ghost h-10 px-3 text-sm">
            <input type="hidden" name="officeId" value={officeId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Labeled label="App ID" hint="Dash → Realtime → SFU">
                <input name="cf_app_id" type="text" autoComplete="off" maxLength={100} defaultValue={status.cloudflare.appId ?? ""} className="input h-10 text-sm" />
              </Labeled>
              <Labeled label="App Secret">
                <PasswordInput name="cf_app_secret" autoComplete="off" maxLength={300} placeholder={kept(status.cloudflare.secretLast4) || "cole o App Secret"} className="input h-10 text-sm" />
              </Labeled>
              <Labeled label="TURN Key ID (opcional)" hint="Dash → Realtime → TURN. Ajuda em redes restritas.">
                <input name="cf_turn_key_id" type="text" autoComplete="off" maxLength={100} defaultValue={status.cloudflare.turnKeyId ?? ""} className="input h-10 text-sm" />
              </Labeled>
              <Labeled label="TURN Token (opcional)">
                <PasswordInput name="cf_turn_token" autoComplete="off" maxLength={300} placeholder={kept(status.cloudflare.turnLast4) || "cole o TURN token"} className="input h-10 text-sm" />
              </Labeled>
            </div>
          </ActionForm>
        </div>

        {/* LiveKit */}
        <div className="mt-4 border-t border-white/10 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">LiveKit</h4>
            {status.livekit.secretSet && <Badge ok={Boolean(status.livekit.verifiedAt)} okLabel="testada" offLabel="não testada" />}
          </div>
          <ActionForm action={saveOfficeLiveKit} submitLabel="Salvar e testar" className="space-y-3" submitClassName="btn-ghost h-10 px-3 text-sm">
            <input type="hidden" name="officeId" value={officeId} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Labeled label="URL" hint="wss://seu-projeto.livekit.cloud">
                <input name="livekit_url" type="text" autoComplete="off" maxLength={200} defaultValue={status.livekit.url ?? ""} className="input h-10 text-sm" />
              </Labeled>
              <Labeled label="API Key">
                <input name="livekit_api_key" type="text" autoComplete="off" maxLength={100} defaultValue={status.livekit.apiKey ?? ""} className="input h-10 text-sm" />
              </Labeled>
              <Labeled label="API Secret">
                <PasswordInput name="livekit_api_secret" autoComplete="off" maxLength={300} placeholder={kept(status.livekit.secretLast4) || "cole o API secret"} className="input h-10 text-sm" />
              </Labeled>
            </div>
          </ActionForm>
        </div>
      </div>
    </section>
  );
}
