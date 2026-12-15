import { BarChart3 } from "lucide-react";
import { GB, type Meter } from "@/lib/plan";

const fmt = new Intl.NumberFormat("pt-BR");
const fmt1 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function MeterBar({ m }: { m: Meter }) {
  const unit = m.key === "cf_gb" ? " GB" : "";
  const color = m.level === "danger" ? "bg-[var(--coral)]" : m.level === "warn" ? "bg-amber-400" : "bg-emerald-400";
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="text-white">{m.label}</span>
        <span className="tabular-nums text-[var(--muted)]">
          {fmt1.format(m.used)}
          {unit} de {fmt.format(m.limit)}
          {unit} · <strong className="text-white">{fmt1.format(m.pct)}%</strong>
        </span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10" role="meter" aria-valuenow={m.pct} aria-valuemin={0} aria-valuemax={100} aria-label={m.label}>
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, m.pct)}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-[var(--muted)]">{m.hint}</div>
    </div>
  );
}

/** Uso do mês de UMA sede (mídia + Ably). Visível ao admin e ao gestor dela. */
export function OfficeUsage({
  meters,
  media,
  provider,
}: {
  meters: Meter[];
  media: { minutes: number; bytes: number };
  provider: "cloudflare" | "livekit" | null;
}) {
  const sinceLabel = "neste mês";
  return (
    <section className="card p-5">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-white">
        <BarChart3 size={17} className="text-[var(--amber)]" /> Uso desta sede
      </h2>
      <p className="mb-4 text-sm text-[var(--muted)]">
        Consumo {sinceLabel}, só desta sede. Áudio/vídeo pelo{" "}
        <strong className="text-white">{provider === "cloudflare" ? "Cloudflare Realtime" : provider === "livekit" ? "LiveKit" : "—"}</strong>.
      </p>
      {meters.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">Sem dados ainda (ou sede não ativada).</p>
      ) : (
        <div className="space-y-4">
          {meters.map((m) => (
            <MeterBar key={m.key} m={m} />
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-[var(--muted)]">
        Mídia recebida: <strong className="text-white">{fmt1.format(media.bytes / GB)} GB</strong> · minutos conectados:{" "}
        <strong className="text-white">{fmt.format(media.minutes)}</strong>.
      </p>
    </section>
  );
}
