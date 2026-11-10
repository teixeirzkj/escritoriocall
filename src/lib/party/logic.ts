/**
 * Regras puras dos jogos em grupo (sem React/rede): palavras do Gartic, conferência de
 * palpites e pontuação do Stop. Listas próprias, escritas para o escritório.
 */

export const GARTIC_THEMES: Record<string, string[]> = {
  Animais: [
    "cachorro", "gato", "elefante", "girafa", "leão", "tigre", "macaco", "cobra", "jacaré", "tartaruga",
    "coelho", "cavalo", "vaca", "porco", "galinha", "pato", "pinguim", "urso", "baleia", "tubarão",
    "polvo", "caranguejo", "borboleta", "abelha", "formiga", "aranha", "coruja", "papagaio", "flamingo", "zebra",
    "camelo", "canguru", "rinoceronte", "hipopótamo", "esquilo", "morcego", "lobo", "raposa", "golfinho", "caracol",
  ],
  Objetos: [
    "cadeira", "mesa", "relógio", "óculos", "guarda-chuva", "tesoura", "martelo", "chave", "lâmpada", "telefone",
    "computador", "teclado", "fone de ouvido", "câmera", "mochila", "garrafa", "copo", "vela", "escada", "espelho",
    "travesseiro", "vassoura", "balde", "lápis", "caneta", "livro", "envelope", "cadeado", "ventilador", "televisão",
    "controle remoto", "microfone", "bicicleta", "patins", "skate", "violão", "piano", "tambor", "pipa", "balão",
  ],
  Comidas: [
    "pizza", "hambúrguer", "cachorro-quente", "pastel", "coxinha", "brigadeiro", "bolo", "sorvete", "pipoca", "macarrão",
    "arroz", "feijão", "ovo frito", "sushi", "taco", "batata frita", "pão de queijo", "churrasco", "salada", "sopa",
    "banana", "maçã", "melancia", "abacaxi", "uva", "morango", "laranja", "limão", "coco", "cenoura",
    "milho", "tomate", "queijo", "biscoito", "chocolate", "café", "suco", "pudim", "panqueca", "cuscuz",
  ],
  Profissões: [
    "médico", "bombeiro", "policial", "professor", "cozinheiro", "dentista", "piloto", "astronauta", "jardineiro", "pintor",
    "carteiro", "mecânico", "engenheiro", "fotógrafo", "cantor", "palhaço", "mágico", "pescador", "agricultor", "veterinário",
    "enfermeiro", "programador", "garçom", "motorista", "barbeiro", "costureira", "advogado", "juiz", "cientista", "marinheiro",
  ],
  Lugares: [
    "praia", "escola", "hospital", "aeroporto", "supermercado", "parque", "cinema", "biblioteca", "igreja", "castelo",
    "farol", "fazenda", "montanha", "deserto", "floresta", "ilha", "vulcão", "cachoeira", "estádio", "museu",
    "padaria", "academia", "piscina", "zoológico", "circo", "prisão", "ponte", "rodoviária", "shopping", "escritório",
  ],
  Esportes: [
    "futebol", "basquete", "vôlei", "tênis", "natação", "boxe", "ciclismo", "surfe", "skate", "judô",
    "corrida", "golfe", "beisebol", "handebol", "xadrez", "pingue-pongue", "esqui", "escalada", "patinação", "arco e flecha",
    "levantamento de peso", "salto em altura", "hipismo", "remo", "futevôlei",
  ],
  Natureza: [
    "sol", "lua", "estrela", "nuvem", "chuva", "arco-íris", "raio", "neve", "vento", "flor",
    "árvore", "folha", "cacto", "rio", "mar", "onda", "pedra", "areia", "fogo", "planeta",
    "cometa", "tornado", "girassol", "cogumelo", "palmeira",
  ],
  Transportes: [
    "carro", "ônibus", "avião", "helicóptero", "navio", "barco", "trem", "metrô", "moto", "caminhão",
    "ambulância", "foguete", "submarino", "patinete", "táxi", "trator", "balão de ar quente", "carroça", "jet ski", "teleférico",
  ],
  "Corpo humano": [
    "olho", "nariz", "boca", "orelha", "mão", "pé", "cabelo", "dente", "coração", "cérebro",
    "joelho", "cotovelo", "unha", "barba", "bigode", "sobrancelha", "língua", "ombro", "barriga", "esqueleto",
  ],
  Escritório: [
    "reunião", "planilha", "impressora", "grampeador", "crachá", "café", "e-mail", "chefe", "salário", "férias",
    "relatório", "videochamada", "post-it", "clipe", "calculadora", "agenda", "contrato", "apresentação", "home office", "wi-fi",
  ],
};

export const GARTIC_THEME_KEYS = [...Object.keys(GARTIC_THEMES), "Tudo misturado"];

export function wordsOf(theme: string): string[] {
  if (theme in GARTIC_THEMES) return GARTIC_THEMES[theme];
  return Object.values(GARTIC_THEMES).flat();
}

/** Sorteia n palavras diferentes que ainda não saíram. */
export function pickWords(theme: string, used: string[], n: number, rnd: () => number = Math.random): string[] {
  let pool = wordsOf(theme).filter((w) => !used.includes(w));
  if (pool.length < n) pool = wordsOf(theme);
  const out: string[] = [];
  const copy = [...pool];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rnd() * copy.length), 1)[0]);
  return out;
}

/** Texto comparável: sem acento, minúsculo, sem pontuação, espaços únicos. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** "hit" acertou; "close" quase (uma letra de diferença); "miss" errou. */
export function checkGuess(guess: string, word: string): "hit" | "close" | "miss" {
  const g = normalize(guess);
  const w = normalize(word);
  if (!g) return "miss";
  if (g === w || g.replace(/ /g, "") === w.replace(/ /g, "")) return "hit";
  if (w.length >= 4 && distance(g, w) <= 1) return "close";
  return "miss";
}

/** Dica: traços no lugar das letras; mostra as posições reveladas e os espaços/hífens. */
export function hintOf(word: string, revealed: number[]): string {
  return Array.from(word)
    .map((ch, i) => (ch === " " ? "  " : ch === "-" ? "-" : revealed.includes(i) ? ch.toUpperCase() : "_"))
    .join(" ");
}

/** Escolhe uma posição de letra ainda escondida (para a dica ir aparecendo). */
export function nextReveal(word: string, revealed: number[], rnd: () => number = Math.random): number | null {
  const hidden = Array.from(word)
    .map((ch, i) => (/[a-zà-ú]/i.test(ch) && !revealed.includes(i) ? i : -1))
    .filter((i) => i >= 0);
  if (hidden.length <= 1) return null;
  return hidden[Math.floor(rnd() * hidden.length)];
}

/** Pontos de quem acertou: mais rápido vale mais (50 a 100). */
export const guessPoints = (remainingFrac: number) => Math.round(50 + 50 * Math.max(0, Math.min(1, remainingFrac)));
/** Quem desenha ganha por acerto dos outros. */
export const DRAWER_POINTS = 25;

// ---------------------------------------------------------------------------
// Stop (adedonha)
// ---------------------------------------------------------------------------

export const STOP_CATEGORIES = [
  "Nome", "Animal", "Cor", "Fruta, verdura ou legume", "Objeto", "Cidade, estado ou país", "Profissão",
  "Marca", "Filme ou série", "Comida", "Parte do corpo", "Esporte", "Minha sogra é...", "Time de futebol",
];
export const STOP_DEFAULT = ["Nome", "Animal", "Cor", "Fruta, verdura ou legume", "Objeto", "Cidade, estado ou país", "Profissão", "Marca"];
/** Letras com bastante palavra em português (sem K, W, Y, X, Q, Z). */
export const STOP_LETTERS = "ABCDEFGHIJLMNOPRSTUV".split("");

export function drawLetter(used: string[], rnd: () => number = Math.random): string {
  let pool = STOP_LETTERS.filter((l) => !used.includes(l));
  if (!pool.length) pool = STOP_LETTERS;
  return pool[Math.floor(rnd() * pool.length)];
}

/** A resposta vale: não vazia e começa com a letra (sem contar acento). */
export function validAnswer(answer: string, letter: string): boolean {
  const n = normalize(answer);
  return n.length >= 2 && n[0] === normalize(letter)[0];
}

/**
 * Pontos da rodada: resposta válida e única = 10; repetida = 5; inválida/vazia = 0.
 * `invalid` marca respostas anuladas na conferência ("idJogador:categoria").
 */
export function scoreStop(
  answers: Record<string, string[]>,
  letter: string,
  categories: number,
  invalid: Record<string, boolean> = {},
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const id of Object.keys(answers)) out[id] = Array(categories).fill(0);
  for (let c = 0; c < categories; c++) {
    const counts = new Map<string, number>();
    const ok = (id: string) => validAnswer(answers[id]?.[c] ?? "", letter) && !invalid[`${id}:${c}`];
    for (const id of Object.keys(answers)) {
      if (!ok(id)) continue;
      const k = normalize(answers[id][c]);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const id of Object.keys(answers)) {
      if (!ok(id)) continue;
      out[id][c] = (counts.get(normalize(answers[id][c])) ?? 0) > 1 ? 5 : 10;
    }
  }
  return out;
}
