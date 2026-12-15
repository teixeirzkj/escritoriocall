/** Limite de pessoas por sede (vagas). Função pura, testada. */

/**
 * A sede atingiu (ou passou) o limite de usuários?
 * limit null/undefined = sem limite. used = pessoas que contam na vaga.
 */
export function seatLimitReached(used: number, limit: number | null | undefined): boolean {
  return limit != null && used >= limit;
}
