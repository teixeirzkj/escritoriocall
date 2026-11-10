import { describe, expect, it } from "vitest";
import { checkGuess, drawLetter, hintOf, nextReveal, normalize, pickWords, scoreStop, STOP_LETTERS, validAnswer, wordsOf } from "@/lib/party/logic";

describe("Gartic", () => {
  it("aceita palpite sem acento, maiúscula ou espaços", () => {
    expect(checkGuess("Tubarao", "tubarão")).toBe("hit");
    expect(checkGuess("  CACHORRO QUENTE ", "cachorro-quente")).toBe("hit");
    expect(checkGuess("cachorroquente", "cachorro-quente")).toBe("hit");
    expect(checkGuess("tubarai", "tubarão")).toBe("close");
    expect(checkGuess("gato", "tubarão")).toBe("miss");
    expect(checkGuess("", "gato")).toBe("miss");
  });
  it("dica mostra traços e revela letras", () => {
    expect(hintOf("pão", [])).toBe("_ _ _");
    expect(hintOf("pão", [1])).toBe("_ Ã _");
    expect(hintOf("ovo frito", [])).toContain("   ");
    const w = "girafa";
    const r = nextReveal(w, []);
    expect(r).not.toBeNull();
    expect(nextReveal("ab", [0])).toBeNull();
  });
  it("sorteia palavras diferentes do tema, sem repetir as já usadas", () => {
    const used = wordsOf("Animais").slice(0, 10);
    const ws = pickWords("Animais", used, 3);
    expect(new Set(ws).size).toBe(3);
    for (const w of ws) expect(used).not.toContain(w);
    expect(pickWords("Tudo misturado", [], 5)).toHaveLength(5);
  });
});

describe("Stop", () => {
  it("letra sorteada é das permitidas e não repete enquanto houver", () => {
    const used = STOP_LETTERS.slice(0, -1);
    expect(drawLetter(used)).toBe(STOP_LETTERS[STOP_LETTERS.length - 1]);
    expect(STOP_LETTERS).toContain(drawLetter([]));
  });
  it("valida a primeira letra sem acento", () => {
    expect(validAnswer("Ásia", "A")).toBe(true);
    expect(validAnswer("Brasil", "A")).toBe(false);
    expect(validAnswer("a", "A")).toBe(false);
  });
  it("única = 10, repetida = 5, inválida = 0, anulada = 0", () => {
    const s = scoreStop(
      {
        ana: ["Bruna", "Baleia", "Branco"],
        bia: ["bruna", "Burro", "Azul"],
        caio: ["Beatriz", "", "Bege"],
      },
      "B",
      3,
      { "caio:2": true },
    );
    expect(s.ana).toEqual([5, 10, 10]);
    expect(s.bia).toEqual([5, 10, 0]);
    expect(s.caio).toEqual([10, 0, 0]);
    expect(normalize("São Paulo!")).toBe("sao paulo");
  });
});
