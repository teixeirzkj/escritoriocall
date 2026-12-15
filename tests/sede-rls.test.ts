import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// "Gestor não lê as chaves": a tabela só é acessível pelo service role.
// Garantimos aqui que a migração tranca a tabela (RLS ligada, sem policy, sem grant).
const sql = readFileSync(
  new URL("../supabase/migrations/20261215000016_office_credentials.sql", import.meta.url),
  "utf8",
).toLowerCase();

describe("office_credentials: só o service role lê", () => {
  it("liga a RLS na tabela", () => {
    expect(sql).toContain("alter table public.office_credentials enable row level security");
  });

  it("revoga qualquer privilégio de anon e authenticated", () => {
    expect(sql).toContain("revoke all on public.office_credentials from anon, authenticated");
  });

  it("NÃO cria nenhuma policy para a tabela (ninguém além do service role enxerga)", () => {
    const policiesOnTable = sql
      .split("\n")
      .filter((l) => l.includes("create policy") && l.includes("office_credentials"));
    expect(policiesOnTable).toHaveLength(0);
  });
});
