"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Fliperama: quebra-tijolos com fases infinitas. A cada fase a bola fica mais rápida, a
 * raquete diminui e aparecem tijolos mais duros (2 e 3 batidas). Pontos crescem com a fase,
 * com combo (vários tijolos sem tocar na raquete) e bônus ao limpar a fase.
 * Quem está do lado pode assistir: o jogador transmite a tela enquanto houver alguém vendo.
 */
const W = 480;
const H = 400;
const PAD_H = 10;
const R = 6;
const COLS = 10;
const BRICK_H = 16;
const COLORS = ["#2b6af3", "#5b8def", "#1f9d8a", "#f0a83a", "#e0564c", "#a855f7", "#ec4899", "#14b8a6"];
const BEST_KEY = "fredy:fliperama-recorde-v2";

export interface ArcadeNet {
  send: (d: unknown) => void;
  listen: (h: (d: unknown) => void) => () => void;
}

interface Brick {
  x: number;
  y: number;
  hp: number;
  max: number;
  c: string;
}

function readBest(): number {
  try {
    return Number(window.localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

const padWidth = (level: number) => Math.max(46, 84 - (level - 1) * 5);
const baseSpeed = (level: number) => Math.min(560, 300 + (level - 1) * 30);

/** Monta a fase: mais fileiras e tijolos mais duros conforme avança. */
function buildLevel(level: number): Brick[] {
  const rows = Math.min(8, 4 + Math.floor((level + 1) / 2));
  const bw = (W - 20) / COLS;
  const out: Brick[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLS; c++) {
      // Padrões com buracos a partir da fase 3.
      if (level >= 3 && (r + c + level) % 7 === 0) continue;
      let hp = 1;
      if (level >= 2 && r < Math.min(rows - 1, level - 1)) hp = 2;
      if (level >= 4 && r < Math.floor((level - 2) / 2)) hp = 3;
      out.push({ x: 10 + c * bw, y: 46 + r * (BRICK_H + 4), hp, max: hp, c: COLORS[r % COLORS.length] });
    }
  }
  return out;
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  s: { pad: number; padW: number; bx: number; by: number; stuck: boolean; over: boolean; level: number; bricks: Brick[] },
  note: string | null,
) {
  const bw = (W - 20) / COLS;
  ctx.fillStyle = "#0b1029";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  for (const b of s.bricks) {
    if (b.hp <= 0) continue;
    ctx.fillStyle = b.c;
    ctx.globalAlpha = b.max > 1 ? 0.45 + 0.55 * (b.hp / b.max) : 1;
    ctx.fillRect(b.x, b.y, bw - 4, BRICK_H);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.fillRect(b.x, b.y, bw - 4, 3);
    if (b.hp > 1) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(b.hp), b.x + (bw - 4) / 2, b.y + 12);
    }
  }
  ctx.fillStyle = "#eef2ff";
  ctx.fillRect(s.pad - s.padW / 2, H - 30, s.padW, PAD_H);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(s.bx, s.by, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`Fase ${s.level}`, 10, 24);
  if (note) {
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "14px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(note, W / 2, H - 70);
  }
}

export function ArcadeGame({
  net = null,
  watch = false,
  playerId = null,
  playerName = "",
}: {
  net?: ArcadeNet | null;
  /** Só assistindo a partida de outra pessoa. */
  watch?: boolean;
  /** Quem está jogando (para pedir a transmissão). */
  playerId?: string | null;
  playerName?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef(W / 2);
  const keysRef = useRef({ left: false, right: false });
  const [hud, setHud] = useState({ score: 0, lives: 3, level: 1, over: false, combo: 0 });
  const [best, setBest] = useState(() => (typeof window === "undefined" ? 0 : readBest()));
  const [round, setRound] = useState(0);
  const watchersUntilRef = useRef(0);

  useEffect(() => {
    if (watch) return;
    const down = (e: KeyboardEvent) => {
      if (["ArrowLeft", "a", "A"].includes(e.key)) keysRef.current.left = true;
      if (["ArrowRight", "d", "D"].includes(e.key)) keysRef.current.right = true;
      if (e.key.startsWith("Arrow")) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (["ArrowLeft", "a", "A"].includes(e.key)) keysRef.current.left = false;
      if (["ArrowRight", "d", "D"].includes(e.key)) keysRef.current.right = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [watch]);

  // Jogador: alguém pediu para assistir? Transmite por 10 s a cada pedido.
  useEffect(() => {
    if (watch || !net) return;
    return net.listen((d) => {
      if (d && typeof d === "object" && (d as { t?: string }).t === "watch") watchersUntilRef.current = Date.now() + 10_000;
    });
  }, [net, watch]);

  // Espectador: pede a transmissão e desenha o que chega.
  useEffect(() => {
    if (!watch || !net) return;
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    let frame: { pad: number; padW: number; bx: number; by: number; stuck: boolean; over: boolean; level: number; bricks: Brick[] } | null = null;
    let lastAt = 0;
    const ask = () => net.send({ t: "watch", to: playerId });
    ask();
    const askTimer = window.setInterval(ask, 4000);
    const off = net.listen((d) => {
      const f = d as { t?: string; s?: number[]; b?: number[][] };
      if (f?.t !== "frame" || !Array.isArray(f.s)) return;
      const [pad, padW, bx, by, stuck, over, level, score, lives, combo] = f.s;
      const bricks = Array.isArray(f.b)
        ? f.b.map(([x, y, hp, max, ci]) => ({ x, y, hp, max, c: COLORS[ci % COLORS.length] }))
        : (frame?.bricks ?? []);
      frame = { pad, padW, bx, by, stuck: Boolean(stuck), over: Boolean(over), level, bricks };
      lastAt = Date.now();
      setHud({ score, lives, level, over: Boolean(over), combo });
    });
    let raf = 0;
    const loop = () => {
      if (frame) drawFrame(ctx, frame, Date.now() - lastAt > 5000 ? "Sem sinal… a pessoa pode ter parado de jogar" : null);
      else drawFrame(ctx, { pad: W / 2, padW: 80, bx: W / 2, by: H / 2, stuck: true, over: false, level: 1, bricks: [] }, "Conectando à partida…");
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(askTimer);
      off();
    };
  }, [watch, net, playerId]);

  // Jogo
  useEffect(() => {
    if (watch) return;
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const bw = (W - 20) / COLS;
    let level = 1;
    let bricks = buildLevel(level);
    let padW = padWidth(level);
    const fresh = () => {
      const sp = baseSpeed(level);
      return { x: padRef.current, y: H - 60, vx: sp * 0.55, vy: -sp * 0.83, stuck: true };
    };
    let ball = fresh();
    let score = 0;
    let lives = 3;
    let combo = 0;
    let over = false;
    let raf = 0;
    let last = performance.now();
    let sendAcc = 0;
    let bricksSig = "";
    const push = () => setHud({ score, lives, level, over, combo });

    const finish = () => {
      over = true;
      push();
      setBest((prev) => {
        const nb = Math.max(prev, score);
        try {
          window.localStorage.setItem(BEST_KEY, String(nb));
        } catch {
          /* ignora */
        }
        return nb;
      });
    };

    const loop = (now: number) => {
      const dt = Math.min(0.03, (now - last) / 1000);
      last = now;
      if (keysRef.current.left) padRef.current -= 520 * dt;
      if (keysRef.current.right) padRef.current += 520 * dt;
      padRef.current = Math.max(padW / 2, Math.min(W - padW / 2, padRef.current));
      if (!over) {
        if (ball.stuck) {
          ball.x = padRef.current;
          ball.y = H - 30 - R;
        } else {
          // A bola acelera aos poucos dentro da fase.
          const accel = 1 + dt * 0.012;
          ball.vx *= accel;
          ball.vy *= accel;
          const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * dt) / 4));
          for (let i = 0; i < steps && !over; i++) {
            const sdt = dt / steps;
            ball.x += ball.vx * sdt;
            ball.y += ball.vy * sdt;
            if (ball.x < R || ball.x > W - R) ball.vx *= -1;
            ball.x = Math.max(R, Math.min(W - R, ball.x));
            if (ball.y < R) {
              ball.y = R;
              ball.vy = Math.abs(ball.vy);
            }
            // raquete
            if (ball.vy > 0 && ball.y > H - 30 - R && ball.y < H - 30 + PAD_H && Math.abs(ball.x - padRef.current) < padW / 2 + R) {
              const off = (ball.x - padRef.current) / (padW / 2);
              const speed = Math.min(baseSpeed(level) * 1.6, Math.hypot(ball.vx, ball.vy) * 1.02);
              ball.vx = off * speed * 0.8;
              ball.vy = -Math.sqrt(Math.max(1, speed * speed - ball.vx * ball.vx));
              combo = 0;
            }
            // tijolos
            for (const b of bricks) {
              if (b.hp <= 0) continue;
              if (ball.x > b.x - R && ball.x < b.x + bw - 4 + R && ball.y > b.y - R && ball.y < b.y + BRICK_H + R) {
                b.hp--;
                ball.vy *= -1;
                if (b.hp <= 0) {
                  combo++;
                  // Tijolo duro vale mais; combo multiplica; fase multiplica tudo.
                  score += 10 * b.max * level * Math.min(8, combo);
                } else score += 5 * level;
                push();
                break;
              }
            }
            if (bricks.every((b) => b.hp <= 0)) {
              // Fase limpa: bônus e próxima fase (mais difícil).
              score += 250 * level + lives * 100 * level;
              level++;
              bricks = buildLevel(level);
              padW = padWidth(level);
              combo = 0;
              ball = fresh();
              if (level % 3 === 0) lives = Math.min(5, lives + 1);
              push();
            }
            if (ball.y > H + R) {
              lives--;
              combo = 0;
              ball = fresh();
              if (lives <= 0) finish();
              else push();
            }
          }
        }
      }
      drawFrame(ctx, { pad: padRef.current, padW, bx: ball.x, by: ball.y, stuck: ball.stuck, over, level, bricks }, ball.stuck && !over ? "Clique ou aperte espaço para lançar" : null);

      // Transmissão para quem está assistindo (só enquanto alguém pede).
      sendAcc += dt;
      if (net && Date.now() < watchersUntilRef.current && sendAcc >= 0.125) {
        sendAcc = 0;
        const sig = bricks.map((b) => b.hp).join("");
        const msg: { t: string; s: number[]; b?: number[][] } = {
          t: "frame",
          s: [Math.round(padRef.current), padW, Math.round(ball.x), Math.round(ball.y), ball.stuck ? 1 : 0, over ? 1 : 0, level, score, lives, combo],
        };
        if (sig !== bricksSig || Math.random() < 0.05) {
          bricksSig = sig;
          msg.b = bricks.map((b) => [Math.round(b.x), b.y, b.hp, b.max, COLORS.indexOf(b.c)]);
        }
        net.send(msg);
      }
      raf = requestAnimationFrame(loop);
    };
    const launch = () => {
      ball.stuck = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        launch();
      }
    };
    cv.addEventListener("pointerdown", launch);
    window.addEventListener("keydown", onKey);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      cv.removeEventListener("pointerdown", launch);
      window.removeEventListener("keydown", onKey);
    };
  }, [round, watch, net]);

  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (watch) return;
    const r = e.currentTarget.getBoundingClientRect();
    padRef.current = ((e.clientX - r.left) / r.width) * W;
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex w-full items-center justify-between px-1 text-sm text-white">
        <span>
          Pontos: <strong className="tabular-nums">{hud.score.toLocaleString("pt-BR")}</strong>
          {hud.combo > 1 && <span className="ml-2 text-[var(--amber)]">combo ×{Math.min(8, hud.combo)}</span>}
        </span>
        <span>Fase {hud.level}</span>
        <span>{"❤️".repeat(Math.max(0, hud.lives))}</span>
        {!watch && <span className="text-[var(--muted)]">Recorde: {best.toLocaleString("pt-BR")}</span>}
      </div>
      <div className="relative w-full max-w-[480px]">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerMove={onPointer}
          className="aspect-[480/400] w-full touch-none rounded-xl"
          aria-label={watch ? `Assistindo ${playerName} no fliperama` : "Fliperama"}
        />
        {hud.over && (
          <div className="absolute inset-0 grid place-items-center rounded-xl bg-black/60 text-center text-white">
            <div>
              <div className="font-pixel text-3xl">Fim de jogo</div>
              <div className="mt-1 text-sm">
                {hud.score.toLocaleString("pt-BR")} pontos · fase {hud.level}
                {!watch && hud.score >= best && hud.score > 0 ? " · recorde!" : ""}
              </div>
              {!watch && (
                <button
                  type="button"
                  onClick={() => {
                    setHud({ score: 0, lives: 3, level: 1, over: false, combo: 0 });
                    setRound((r) => r + 1);
                  }}
                  className="btn-primary mt-3 h-10 px-5"
                >
                  Jogar de novo
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-[var(--muted)]">
        {watch
          ? `Assistindo ${playerName}.`
          : "Mouse ou ←/→ para mover. Cada fase fica mais rápida e com a raquete menor; tijolos com número precisam de mais batidas. Combo: vários tijolos sem tocar na raquete."}
      </p>
    </div>
  );
}
