"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameBridge } from "@/lib/game/bridge";
import type { GameMsg } from "@/lib/realtime/channels";
import type { RosterEntry } from "@/lib/realtime/useOfficeRealtime";
import {
  checkGuess,
  DRAWER_POINTS,
  drawLetter,
  guessPoints,
  hintOf,
  nextReveal,
  pickWords,
  scoreStop,
  STOP_DEFAULT,
} from "./logic";

/**
 * Jogos em grupo (Gartic, Stop, Esconde-esconde). Um lobby por sede: quem cria comanda a
 * partida (o navegador dele roda as regras e manda o estado); os outros enviam ações.
 * Tudo passa pelo canal do escritório (mensagens "party").
 */

export type PartyKind = "gartic" | "stop" | "hide";
export const PARTY_LABEL: Record<PartyKind, string> = { gartic: "Gartic", stop: "Stop", hide: "Esconde-esconde" };

export interface PartyPlayer {
  id: string;
  name: string;
  score: number;
}
export interface FeedItem {
  n: number;
  who: string;
  text: string;
  tone: "chat" | "hit" | "close" | "info";
}
export interface GarticState {
  theme: string;
  rounds: number;
  turnSecs: number;
  order: string[];
  turn: number;
  drawer: string | null;
  phase: "choosing" | "drawing" | "reveal";
  endsAt: number;
  hint: string;
  guessed: string[];
  reveal: string | null;
}
export interface StopState {
  categories: string[];
  rounds: number;
  round: number;
  letter: string;
  phase: "answering" | "collecting" | "review";
  endsAt: number;
  stoppedBy: string | null;
  answers: Record<string, string[]>;
  invalid: Record<string, boolean>;
  scores: Record<string, number[]>;
}
export interface HideState {
  seeker: string;
  phase: "hiding" | "seeking" | "over";
  endsAt: number;
  caught: string[];
  winner: "seeker" | "hiders" | null;
}
export interface PartyState {
  id: string;
  kind: PartyKind;
  host: string;
  phase: "lobby" | "playing" | "over";
  players: PartyPlayer[];
  feed: FeedItem[];
  gartic?: GarticState;
  stop?: StopState;
  hide?: HideState;
  /** Relógio do anfitrião quando mandou (para corrigir a diferença de relógio). */
  now: number;
}
export interface Stroke {
  c: string;
  w: number;
  p: number[];
}

export type PartyAction =
  | { type: "join"; name: string }
  | { type: "leave" }
  | { type: "start"; opts: Record<string, unknown> }
  | { type: "choose"; word: string }
  | { type: "guess"; text: string }
  | { type: "stop" }
  | { type: "answers"; list: string[] }
  | { type: "invalid"; pid: string; c: number }
  | { type: "next" }
  | { type: "catch" }
  | { type: "lobby" };

type Wire =
  | { t: "hello" }
  | { t: "state"; st: PartyState | null }
  | { t: "act"; a: PartyAction }
  | { t: "word"; choices?: string[]; word?: string }
  | { t: "strokes"; s: Stroke[] }
  | { t: "clear" };

export const HIDE_SECS = 20;
export const SEEK_SECS = 180;
/** Visão (raio em px) e velocidade de cada papel no esconde-esconde. */
export const HIDE_RULES = {
  seeker: { radius: 115, speed: 1.4 },
  hider: { radius: 250, speed: 0.85 },
  catchRange: 64,
};

const shuffle = <T,>(a: T[]) => {
  const c = [...a];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
};

/** Memória só do anfitrião (palavra secreta, palavras e letras já usadas). */
interface HostMem {
  word: string | null;
  choices: string[];
  used: string[];
  revealed: number[];
  usedLetters: string[];
  feedN: number;
}
const freshMem = (): HostMem => ({ word: null, choices: [], used: [], revealed: [], usedLetters: [], feedN: 0 });

function feed(h: HostMem, st: PartyState, who: string, text: string, tone: FeedItem["tone"]) {
  st.feed = [...st.feed, { n: ++h.feedN, who, text, tone }].slice(-40);
}
const nameOf = (st: PartyState, id: string) => st.players.find((p) => p.id === id)?.name ?? "Alguém";
function addScore(st: PartyState, id: string, pts: number) {
  const p = st.players.find((x) => x.id === id);
  if (p) p.score += pts;
}
function garticReveal(h: HostMem, st: PartyState) {
  const g = st.gartic!;
  g.phase = "reveal";
  g.reveal = h.word;
  g.endsAt = Date.now() + 4500;
  feed(h, st, "", `A palavra era: ${h.word}`, "info");
}
function stopRound(h: HostMem, st: PartyState) {
  const s = st.stop!;
  const letter = drawLetter(h.usedLetters);
  h.usedLetters.push(letter);
  Object.assign(s, { letter, phase: "answering", endsAt: Date.now() + 120_000, stoppedBy: null, answers: {}, invalid: {}, scores: {} });
}

export function useParty({
  me,
  bus,
  send,
  roster,
  bridge,
}: {
  me: { id: string; name: string };
  bus: Set<(fromId: string, msg: GameMsg) => void>;
  send: (msg: GameMsg) => void;
  roster: RosterEntry[];
  bridge: GameBridge;
}) {
  const [state, setState] = useState<PartyState | null>(null);
  const [offset, setOffset] = useState(0);
  const [secret, setSecret] = useState<{ choices?: string[]; word?: string } | null>(null);
  const stRef = useRef<PartyState | null>(null);
  const hostRef = useRef<HostMem>(freshMem());
  const strokeHandlers = useRef(new Set<(s: Stroke[] | "clear") => void>());
  const rosterRef = useRef(roster);
  useEffect(() => {
    rosterRef.current = roster;
  }, [roster]);

  const wire = useCallback(
    (d: Wire, to = "*") => {
      // O Ably não devolve a quem enviou: palavra secreta e limpeza da tela valem aqui também.
      if (to === me.id || (to === "*" && d.t === "clear")) {
        if (d.t === "word") setSecret((s) => (d.word ? { ...s, word: d.word } : { choices: d.choices }));
        if (d.t === "clear") {
          setSecret((s) => (s?.word ? null : s));
          for (const h of strokeHandlers.current) h("clear");
        }
        if (to === me.id) return;
      }
      send({ k: "party", table: "party", to, d } as GameMsg);
    },
    [send, me.id],
  );
  const isHost = state?.host === me.id;

  // --- anfitrião: aplica mudança e transmite --------------------------------
  const commit = useCallback(
    (st: PartyState | null) => {
      if (st) st.now = Date.now();
      stRef.current = st;
      setState(st ? { ...st } : null);
      setOffset(0);
      wire({ t: "state", st });
    },
    [wire],
  );

  // Gartic: próxima vez de desenhar.
  const garticNext = useCallback(
    (st: PartyState) => {
      const g = st.gartic!;
      const h = hostRef.current;
      while (g.turn < g.order.length && !st.players.some((p) => p.id === g.order[g.turn])) g.turn++;
      if (g.turn >= g.order.length) {
        st.phase = "over";
        feed(hostRef.current, st, "", "Fim do jogo!", "info");
        return;
      }
      g.drawer = g.order[g.turn];
      g.phase = "choosing";
      g.endsAt = Date.now() + 12_000;
      g.guessed = [];
      g.reveal = null;
      g.hint = "";
      h.word = null;
      h.revealed = [];
      h.choices = pickWords(g.theme, h.used, 3);
      wire({ t: "word", choices: h.choices }, g.drawer);
      wire({ t: "clear" });
      feed(hostRef.current, st, "", `Vez de ${nameOf(st, g.drawer)} desenhar.`, "info");
    },
    [wire],
  );
  const garticChoose = useCallback(
    (st: PartyState, word: string) => {
      const g = st.gartic!;
      const h = hostRef.current;
      h.word = word;
      h.used.push(word);
      g.phase = "drawing";
      g.endsAt = Date.now() + g.turnSecs * 1000;
      g.hint = hintOf(word, []);
      wire({ t: "word", word }, g.drawer!);
    },
    [wire],
  );

  // Ações recebidas (no anfitrião).
  const handleAct = useCallback(
    (from: string, a: PartyAction) => {
      const st = stRef.current;
      if (!st || st.host !== me.id) return;
      const next: PartyState = structuredClone(st);
      const player = next.players.find((p) => p.id === from);
      switch (a.type) {
        case "join": {
          if (!player && next.players.length < 16) {
            next.players.push({ id: from, name: String(a.name).slice(0, 32), score: 0 });
            feed(hostRef.current, next, "", `${String(a.name).slice(0, 32)} entrou.`, "info");
          }
          break;
        }
        case "leave": {
          if (!player) return;
          next.players = next.players.filter((p) => p.id !== from);
          feed(hostRef.current, next, "", `${player.name} saiu.`, "info");
          if (next.gartic?.drawer === from && next.gartic.phase !== "reveal") garticReveal(hostRef.current, next);
          break;
        }
        case "start": {
          if (from !== me.id || next.players.length < 2) return;
          next.phase = "playing";
          next.players.forEach((p) => (p.score = 0));
          next.feed = [];
          const o = a.opts;
          if (next.kind === "gartic") {
            const rounds = Math.max(1, Math.min(3, Number(o.rounds) || 1));
            next.gartic = {
              theme: String(o.theme ?? "Tudo misturado"),
              rounds,
              turnSecs: Math.max(40, Math.min(120, Number(o.turnSecs) || 80)),
              order: Array.from({ length: rounds }, () => shuffle(next.players.map((p) => p.id))).flat(),
              turn: 0,
              drawer: null,
              phase: "choosing",
              endsAt: 0,
              hint: "",
              guessed: [],
              reveal: null,
            };
            hostRef.current.used = [];
            garticNext(next);
          } else if (next.kind === "stop") {
            const cats = Array.isArray(o.categories) && o.categories.length >= 3 ? (o.categories as string[]).slice(0, 10) : STOP_DEFAULT;
            next.stop = {
              categories: cats,
              rounds: Math.max(1, Math.min(10, Number(o.rounds) || 5)),
              round: 1,
              letter: "",
              phase: "answering",
              endsAt: 0,
              stoppedBy: null,
              answers: {},
              invalid: {},
              scores: {},
            };
            hostRef.current.usedLetters = [];
            stopRound(hostRef.current, next);
          } else {
            const ids = next.players.map((p) => p.id);
            next.hide = { seeker: ids[Math.floor(Math.random() * ids.length)], phase: "hiding", endsAt: Date.now() + HIDE_SECS * 1000, caught: [], winner: null };
            feed(hostRef.current, next, "", `${nameOf(next, next.hide.seeker)} vai procurar. Escondam-se!`, "info");
          }
          break;
        }
        case "choose": {
          const g = next.gartic;
          if (!g || g.phase !== "choosing" || g.drawer !== from || !hostRef.current.choices.includes(a.word)) return;
          garticChoose(next, a.word);
          break;
        }
        case "guess": {
          const g = next.gartic;
          const text = String(a.text).slice(0, 60).trim();
          if (!g || !player || !text) return;
          if (g.phase !== "drawing" || from === g.drawer || g.guessed.includes(from) || !hostRef.current.word) {
            feed(hostRef.current, next, player.name, text, "chat");
            break;
          }
          const r = checkGuess(text, hostRef.current.word);
          if (r === "hit") {
            g.guessed.push(from);
            const remaining = (g.endsAt - Date.now()) / (g.turnSecs * 1000);
            addScore(next, from, guessPoints(remaining));
            addScore(next, g.drawer!, DRAWER_POINTS);
            feed(hostRef.current, next, player.name, "acertou! 🎉", "hit");
            const guessers = next.players.filter((p) => p.id !== g.drawer);
            if (guessers.every((p) => g.guessed.includes(p.id))) garticReveal(hostRef.current, next);
          } else if (r === "close") {
            feed(hostRef.current, next, player.name, "está quase lá…", "close");
          } else feed(hostRef.current, next, player.name, text, "chat");
          break;
        }
        case "stop": {
          const s = next.stop;
          if (!s || s.phase !== "answering" || !player) return;
          s.phase = "collecting";
          s.stoppedBy = from;
          s.endsAt = Date.now() + 2500;
          feed(hostRef.current, next, "", `${player.name} gritou STOP!`, "info");
          break;
        }
        case "answers": {
          const s = next.stop;
          if (!s || (s.phase !== "collecting" && s.phase !== "answering") || !player) return;
          s.answers[from] = (Array.isArray(a.list) ? a.list : []).slice(0, s.categories.length).map((x) => String(x ?? "").slice(0, 40));
          if (s.phase === "collecting" && next.players.every((p) => s.answers[p.id])) {
            s.phase = "review";
            s.scores = scoreStop(s.answers, s.letter, s.categories.length, s.invalid);
          }
          break;
        }
        case "invalid": {
          const s = next.stop;
          if (!s || s.phase !== "review" || from !== me.id) return;
          const k = `${a.pid}:${a.c}`;
          if (s.invalid[k]) delete s.invalid[k];
          else s.invalid[k] = true;
          s.scores = scoreStop(s.answers, s.letter, s.categories.length, s.invalid);
          break;
        }
        case "next": {
          const s = next.stop;
          if (!s || s.phase !== "review" || from !== me.id) return;
          for (const [pid, pts] of Object.entries(s.scores)) addScore(next, pid, pts.reduce((x, y) => x + y, 0));
          if (s.round >= s.rounds) {
            next.phase = "over";
            break;
          }
          s.round++;
          stopRound(hostRef.current, next);
          break;
        }
        case "catch": {
          const h = next.hide;
          if (!h || h.phase !== "seeking" || from !== h.seeker) return;
          const pos = (id: string) => (id === me.id ? { x: bridge.local.x, y: bridge.local.y } : (() => {
            const r = bridge.remotes.get(id);
            return r ? { x: r.tx, y: r.ty } : null;
          })());
          const sp = pos(from);
          if (!sp) return;
          let best: { id: string; d: number } | null = null;
          for (const p of next.players) {
            if (p.id === h.seeker || h.caught.includes(p.id)) continue;
            const q = pos(p.id);
            if (!q) continue;
            const d = Math.hypot(q.x - sp.x, q.y - sp.y);
            if (d <= HIDE_RULES.catchRange && (!best || d < best.d)) best = { id: p.id, d };
          }
          if (!best) return;
          h.caught.push(best.id);
          addScore(next, from, 25);
          feed(hostRef.current, next, "", `${nameOf(next, from)} pegou ${nameOf(next, best.id)}!`, "hit");
          break;
        }
        case "lobby": {
          if (from !== me.id) return;
          next.phase = "lobby";
          next.gartic = undefined;
          next.stop = undefined;
          next.hide = undefined;
          wire({ t: "clear" });
          break;
        }
      }
      commit(next);
    },
    [me.id, bridge, commit, garticNext, garticChoose, wire],
  );

  // Relógio do anfitrião: avança as fases.
  useEffect(() => {
    if (!isHost) return;
    const t = window.setInterval(() => {
      const st = stRef.current;
      if (!st || st.phase !== "playing") return;
      const now = Date.now();
      // Quem sumiu do escritório sai da partida.
      const online = new Set([me.id, ...rosterRef.current.map((r) => r.id)]);
      const gone = st.players.filter((p) => !online.has(p.id));
      let next: PartyState | null = null;
      const draft = () => (next ??= structuredClone(st));
      if (gone.length) {
        const d = draft();
        d.players = d.players.filter((p) => online.has(p.id));
      }
      const g = (next ?? st).gartic;
      if (g) {
        if (g.phase === "choosing" && now >= g.endsAt && hostRef.current.choices[0]) garticChoose(draft(), hostRef.current.choices[0]);
        else if (g.phase === "drawing") {
          const word = hostRef.current.word ?? "";
          const frac = 1 - (g.endsAt - now) / (g.turnSecs * 1000);
          const want = word.replace(/[^a-zà-ú]/gi, "").length >= 5 ? (frac >= 0.75 ? 2 : frac >= 0.5 ? 1 : 0) : frac >= 0.6 ? 1 : 0;
          if (hostRef.current.revealed.length < want) {
            const r = nextReveal(word, hostRef.current.revealed);
            if (r !== null) {
              hostRef.current.revealed.push(r);
              draft().gartic!.hint = hintOf(word, hostRef.current.revealed);
            }
          }
          if (now >= g.endsAt || !(next ?? st).players.some((p) => p.id === g.drawer)) garticReveal(hostRef.current, draft());
        } else if (g.phase === "reveal" && now >= g.endsAt) {
          const d = draft();
          d.gartic!.turn++;
          garticNext(d);
        }
      }
      const s = (next ?? st).stop;
      if (s) {
        if (s.phase === "answering" && now >= s.endsAt) {
          const d = draft();
          Object.assign(d.stop!, { phase: "collecting", stoppedBy: null, endsAt: now + 2500 });
          feed(hostRef.current, d, "", "Tempo esgotado!", "info");
        } else if (s.phase === "collecting" && now >= s.endsAt) {
          const d = draft();
          const ds = d.stop!;
          for (const p of d.players) ds.answers[p.id] ??= Array(ds.categories.length).fill("");
          ds.phase = "review";
          ds.scores = scoreStop(ds.answers, ds.letter, ds.categories.length, ds.invalid);
        }
      }
      const h = (next ?? st).hide;
      if (h && h.phase !== "over") {
        const players = (next ?? st).players;
        const hiders = players.filter((p) => p.id !== h.seeker);
        if (!players.some((p) => p.id === h.seeker)) {
          const d = draft();
          Object.assign(d.hide!, { phase: "over", winner: "hiders" });
          d.phase = "over";
          feed(hostRef.current, d, "", "Quem procurava saiu. Fim de jogo.", "info");
        } else if (h.phase === "hiding" && now >= h.endsAt) {
          const d = draft();
          Object.assign(d.hide!, { phase: "seeking", endsAt: now + SEEK_SECS * 1000 });
          feed(hostRef.current, d, "", "Valendo! Quem procura já pode andar.", "info");
        } else if (h.phase === "seeking" && hiders.length && hiders.every((p) => h.caught.includes(p.id))) {
          const d = draft();
          Object.assign(d.hide!, { phase: "over", winner: "seeker" });
          addScore(d, h.seeker, 100);
          d.phase = "over";
          feed(hostRef.current, d, "", `${nameOf(d, h.seeker)} achou todo mundo!`, "info");
        } else if (h.phase === "seeking" && now >= h.endsAt) {
          const d = draft();
          Object.assign(d.hide!, { phase: "over", winner: "hiders" });
          for (const p of hiders) if (!h.caught.includes(p.id)) addScore(d, p.id, 50);
          d.phase = "over";
          feed(hostRef.current, d, "", "O tempo acabou: quem se escondeu venceu!", "info");
        }
      }
      if (next) commit(next);
    }, 500);
    return () => window.clearInterval(t);
  }, [isHost, me.id, commit, garticChoose, garticNext]);

  // Mensagens
  useEffect(() => {
    const handler = (from: string, msg: GameMsg) => {
      if (msg.k !== "party" || (msg.to !== "*" && msg.to !== me.id)) return;
      const d = (msg as { d?: Wire }).d;
      if (!d || typeof d !== "object") return;
      const st = stRef.current;
      if (d.t === "hello") {
        if (st && st.host === me.id) wire({ t: "state", st: { ...st, now: Date.now() } });
      } else if (d.t === "state") {
        if (st && st.host === me.id && from !== me.id) return; // eu comando: ignoro outro lobby
        const next = d.st;
        stRef.current = next;
        setState(next);
        if (next) setOffset(Date.now() - next.now);
        if (!next) setSecret(null);
      } else if (d.t === "act") {
        handleAct(from, d.a);
      } else if (d.t === "word") {
        setSecret((s) => (d.word ? { ...s, word: d.word } : { choices: d.choices }));
      } else if (d.t === "strokes") {
        if (Array.isArray(d.s)) for (const h of strokeHandlers.current) h(d.s);
      } else if (d.t === "clear") {
        setSecret((s) => (s?.word ? null : s));
        for (const h of strokeHandlers.current) h("clear");
      }
    };
    bus.add(handler);
    return () => {
      bus.delete(handler);
    };
  }, [bus, me.id, wire, handleAct]);

  // Pergunta se já existe um lobby aberto.
  const hello = useCallback(() => wire({ t: "hello" }), [wire]);
  useEffect(() => {
    const t = window.setTimeout(hello, 1500);
    return () => window.clearTimeout(t);
  }, [hello]);

  // Anfitrião sumiu: o lobby acaba.
  useEffect(() => {
    if (!state || state.host === me.id) return;
    if (roster.some((r) => r.id === state.host)) return;
    const t = window.setTimeout(() => {
      if (stRef.current && !rosterRef.current.some((r) => r.id === stRef.current!.host)) {
        stRef.current = null;
        setState(null);
        setSecret(null);
      }
    }, 8000);
    return () => window.clearTimeout(t);
  }, [state, roster, me.id]);

  const act = useCallback(
    (a: PartyAction) => {
      const st = stRef.current;
      if (!st) return;
      if (st.host === me.id) handleAct(me.id, a);
      else wire({ t: "act", a }, st.host);
    },
    [me.id, handleAct, wire],
  );

  const create = useCallback(
    (kind: PartyKind) => {
      if (stRef.current) return;
      hostRef.current = freshMem();
      commit({ id: `${me.id}-${Date.now()}`, kind, host: me.id, phase: "lobby", players: [{ id: me.id, name: me.name, score: 0 }], feed: [], now: Date.now() });
    },
    [me.id, me.name, commit],
  );

  const close = useCallback(() => {
    const st = stRef.current;
    if (!st) return;
    if (st.host === me.id) commit(null);
    else act({ type: "leave" });
  }, [me.id, commit, act]);

  const sendStrokes = useCallback((s: Stroke[]) => wire({ t: "strokes", s }), [wire]);
  const onStrokes = useCallback((h: (s: Stroke[] | "clear") => void) => {
    strokeHandlers.current.add(h);
    return () => {
      strokeHandlers.current.delete(h);
    };
  }, []);

  const joined = Boolean(state?.players.some((p) => p.id === me.id));
  return useMemo(
    () => ({ state, offset, isHost, joined, secret, create, close, act, hello, sendStrokes, onStrokes }),
    [state, offset, isHost, joined, secret, create, close, act, hello, sendStrokes, onStrokes],
  );
}

export type PartyApi = ReturnType<typeof useParty>;
