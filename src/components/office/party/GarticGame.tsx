"use client";

import { Eraser, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PartyApi, Stroke } from "@/lib/party/useParty";

const CW = 800;
const CH = 480;
const COLORS = ["#111111", "#ffffff", "#e5484d", "#f5a524", "#facc15", "#22c55e", "#0ea5e9", "#2b6af3", "#8b5cf6", "#ec4899", "#8b5a2b", "#9ca3af"];
const SIZES = [3, 7, 14, 26];

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  const p = s.p;
  if (p.length < 2) return;
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  ctx.lineWidth = s.w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (p.length === 2) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
}

/** Gartic: quem está na vez desenha a palavra; os outros tentam adivinhar no chat. */
export function GarticGame({ party, meId }: { party: PartyApi; meId: string }) {
  const st = party.state!;
  const g = st.gartic!;
  const drawing = g.drawer === meId;
  const canDraw = drawing && g.phase === "drawing";
  const joined = st.players.some((p) => p.id === meId);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [eraser, setEraser] = useState(false);
  const [guess, setGuess] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const current = useRef<Stroke | null>(null);
  const outbox = useRef<Stroke[]>([]);
  const feedRef = useRef<HTMLDivElement>(null);

  const clearCanvas = () => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, CW, CH);
  };

  // Tela branca no começo e a cada vez nova.
  useEffect(() => {
    clearCanvas();
  }, [g.turn]);

  // Traços de quem desenha.
  useEffect(() => {
    return party.onStrokes((s) => {
      const ctx = canvasRef.current?.getContext("2d");
      if (!ctx) return;
      if (s === "clear") clearCanvas();
      else for (const x of s) drawStroke(ctx, x);
    });
  }, [party]);

  // Envia os traços em lotes (a cada 80 ms).
  useEffect(() => {
    if (!canDraw) return;
    const t = window.setInterval(() => {
      const cur = current.current;
      const batch = outbox.current;
      outbox.current = [];
      if (cur && cur.p.length >= 4) {
        // Pedaço do traço em andamento (continua do último ponto).
        batch.push({ ...cur, p: [...cur.p] });
        current.current = { ...cur, p: cur.p.slice(-2) };
      }
      if (batch.length) party.sendStrokes(batch);
    }, 80);
    return () => window.clearInterval(t);
  }, [canDraw, party]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight });
  }, [st.feed.length]);

  const toCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * CW), Math.round(((e.clientY - r.top) / r.height) * CH)];
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = toCanvas(e);
    current.current = { c: eraser ? "#ffffff" : color, w: eraser ? size * 2 : size, p: [x, y] };
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStroke(ctx, current.current);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = current.current;
    if (!canDraw || !cur) return;
    const [x, y] = toCanvas(e);
    const n = cur.p.length;
    if (Math.hypot(x - cur.p[n - 2], y - cur.p[n - 1]) < 2) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStroke(ctx, { ...cur, p: [cur.p[n - 2], cur.p[n - 1], x, y] });
    cur.p.push(x, y);
  };
  const onUp = () => {
    const cur = current.current;
    if (cur) outbox.current.push(cur);
    current.current = null;
  };

  const secs = Math.max(0, Math.ceil((g.endsAt + party.offset - now) / 1000));
  const drawerName = st.players.find((p) => p.id === g.drawer)?.name ?? "Alguém";
  const ranking = [...st.players].sort((a, b) => b.score - a.score);
  const word = party.secret?.word;

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_260px]">
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2">
          <div className="text-sm text-white">
            {g.phase === "choosing" && (drawing ? "Escolha a palavra para desenhar" : `${drawerName} está escolhendo a palavra…`)}
            {g.phase === "drawing" &&
              (drawing ? (
                <>
                  Desenhe: <strong className="text-lg text-[var(--amber)]">{word}</strong>
                </>
              ) : (
                <>
                  {drawerName} está desenhando · <span className="font-mono text-lg tracking-widest text-white">{g.hint}</span>
                </>
              ))}
            {g.phase === "reveal" && (
              <>
                A palavra era <strong className="text-lg text-[var(--amber)]">{g.reveal}</strong>
              </>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs text-[var(--muted)]">
            <span>
              Vez {Math.min(g.turn + 1, g.order.length)} de {g.order.length} · {g.theme}
            </span>
            <span className={`rounded-lg px-2 py-0.5 font-semibold tabular-nums ${secs <= 10 ? "bg-[#3a2228] text-[#ff9b92]" : "bg-white/10 text-white"}`}>⏱ {secs}s</span>
          </div>
        </div>

        <div className="relative">
          <canvas
            ref={canvasRef}
            width={CW}
            height={CH}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            className={`aspect-[800/480] w-full touch-none rounded-xl bg-white ${canDraw ? "cursor-crosshair" : ""}`}
            aria-label="Quadro do Gartic"
          />
          {g.phase === "choosing" && drawing && party.secret?.choices && (
            <div className="absolute inset-0 grid place-items-center rounded-xl bg-black/55">
              <div className="flex flex-wrap justify-center gap-2 px-4">
                {party.secret.choices.map((w) => (
                  <button key={w} type="button" onClick={() => party.act({ type: "choose", word: w })} className="btn-primary h-11 px-5 text-base">
                    {w}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {canDraw && (
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Cor ${c}`}
                onClick={() => {
                  setColor(c);
                  setEraser(false);
                }}
                className={`h-7 w-7 rounded-full border-2 ${color === c && !eraser ? "border-[var(--amber)]" : "border-white/20"}`}
                style={{ background: c }}
              />
            ))}
            <span className="mx-1 h-6 w-px bg-white/15" />
            {SIZES.map((s) => (
              <button
                key={s}
                type="button"
                aria-label={`Espessura ${s}`}
                onClick={() => setSize(s)}
                className={`grid h-8 w-8 place-items-center rounded-lg ${size === s ? "bg-[var(--amber)]/30" : "bg-white/5"}`}
              >
                <span className="rounded-full bg-white" style={{ width: Math.min(22, s), height: Math.min(22, s) }} />
              </button>
            ))}
            <button type="button" onClick={() => setEraser((v) => !v)} className={`btn-ghost h-8 px-2 text-xs ${eraser ? "ring-1 ring-[var(--amber)]" : ""}`}>
              <Eraser size={14} /> Borracha
            </button>
            <button
              type="button"
              onClick={() => {
                clearCanvas();
                party.sendStrokes([{ c: "#ffffff", w: 4000, p: [CW / 2, CH / 2] }]);
              }}
              className="btn-ghost h-8 px-2 text-xs"
            >
              <Trash2 size={14} /> Limpar
            </button>
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-col gap-2">
        <div className="rounded-xl bg-white/5 p-2">
          {ranking.map((p, i) => (
            <div key={p.id} className="flex items-center justify-between px-1 py-0.5 text-sm">
              <span className={`truncate ${p.id === g.drawer ? "text-[var(--amber)]" : g.guessed.includes(p.id) ? "text-emerald-300" : "text-white"}`}>
                {i + 1}. {p.name}
                {p.id === g.drawer ? " ✏️" : g.guessed.includes(p.id) ? " ✓" : ""}
              </span>
              <span className="tabular-nums text-[var(--muted)]">{p.score}</span>
            </div>
          ))}
        </div>
        <div ref={feedRef} className="h-56 overflow-y-auto rounded-xl bg-black/20 p-2 text-sm lg:h-72">
          {st.feed.map((f) => (
            <div
              key={f.n}
              className={
                f.tone === "hit" ? "text-emerald-300" : f.tone === "close" ? "text-[#ffcf8a]" : f.tone === "info" ? "text-[var(--muted)] italic" : "text-white"
              }
            >
              {f.who && <strong>{f.who}: </strong>}
              {f.text}
            </div>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const t = guess.trim();
            if (!t) return;
            party.act({ type: "guess", text: t });
            setGuess("");
          }}
        >
          <input
            value={guess}
            onChange={(e) => setGuess(e.target.value)}
            disabled={!joined || drawing}
            maxLength={60}
            placeholder={drawing ? "Você está desenhando" : g.guessed.includes(meId) ? "Você acertou! Pode conversar" : "Seu palpite…"}
            className="input h-10 w-full text-sm"
            aria-label="Palpite"
          />
        </form>
      </div>
    </div>
  );
}
