import { randomUUID } from "node:crypto";

/**
 * Fake em memória do cliente do service role (supabaseAdmin()) para os testes do
 * Academy Connect. Cobre só o que connect.ts usa: from().select/insert/update/
 * delete com eq/in/lt, maybeSingle/single, e auth.admin.listUsers/createUser.
 * Respeita chaves primárias e colunas únicas (devolve { error: { code: 23505 } }).
 */

type Row = Record<string, unknown>;

interface TableConfig {
  pk: string[]; // chave primária (simples ou composta)
  unique?: string[]; // colunas únicas adicionais (ignoram null)
  autoId?: boolean; // gera "id" se vier sem
}

const TABLES: Record<string, TableConfig> = {
  offices: { pk: ["id"], unique: ["slug", "academy_company_id"], autoId: true },
  rooms: { pk: ["id"], autoId: true },
  office_members: { pk: ["office_id", "user_id"] },
  profiles: { pk: ["id"] },
  academy_jti: { pk: ["jti"] },
  academy_events: { pk: ["id"] },
  office_guest_links: { pk: ["id"], autoId: true },
  office_guests: { pk: ["id"], autoId: true },
  office_credentials: { pk: ["office_id"] },
  office_board_cards: { pk: ["id"], autoId: true },
  office_board_seen: { pk: ["office_id", "user_id"] },
};

type Filter = { kind: "eq" | "neq" | "lt" | "gte" | "lte" | "in" | "is"; col: string; val: unknown };

interface Store {
  tables: Record<string, Row[]>;
  users: { id: string; email: string; user_metadata?: Row }[];
}

class Query {
  private filters: Filter[] = [];
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private payload: Row | Row[] = {};
  private wantSingle: "none" | "maybe" | "single" = "none";
  private orderBy: { col: string; ascending: boolean } | null = null;
  private limitN: number | null = null;

  constructor(private store: Store, private table: string) {}

  private cfg() {
    return TABLES[this.table] ?? { pk: ["id"] };
  }

  select() {
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters.push({ kind: "eq", col, val });
    return this;
  }
  neq(col: string, val: unknown) {
    this.filters.push({ kind: "neq", col, val });
    return this;
  }
  lt(col: string, val: unknown) {
    this.filters.push({ kind: "lt", col, val });
    return this;
  }
  gte(col: string, val: unknown) {
    this.filters.push({ kind: "gte", col, val });
    return this;
  }
  lte(col: string, val: unknown) {
    this.filters.push({ kind: "lte", col, val });
    return this;
  }
  is(col: string, val: unknown) {
    this.filters.push({ kind: "is", col, val });
    return this;
  }
  in(col: string, val: unknown[]) {
    this.filters.push({ kind: "in", col, val });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: opts?.ascending !== false };
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  insert(data: Row | Row[]) {
    this.op = "insert";
    this.payload = data;
    return this;
  }
  /** Insere ou atualiza pela chave primária (como upsert com onConflict = pk). */
  upsert(data: Row | Row[]) {
    this.op = "upsert";
    this.payload = data;
    return this;
  }
  update(data: Row) {
    this.op = "update";
    this.payload = data;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  maybeSingle() {
    this.wantSingle = "maybe";
    return this.run();
  }
  single() {
    this.wantSingle = "single";
    return this.run();
  }
  then<T>(resolve: (v: { data: unknown; error: unknown }) => T) {
    return this.run().then(resolve);
  }

  private rows(): Row[] {
    return this.store.tables[this.table] ?? (this.store.tables[this.table] = []);
  }
  private match(r: Row): boolean {
    return this.filters.every((f) => {
      if (f.kind === "eq") return r[f.col] === f.val;
      if (f.kind === "neq") return r[f.col] !== f.val;
      if (f.kind === "lt") return (r[f.col] as string) < (f.val as string);
      if (f.kind === "gte") return (r[f.col] as string) >= (f.val as string);
      if (f.kind === "lte") return (r[f.col] as string) <= (f.val as string);
      if (f.kind === "is") return f.val === null ? r[f.col] == null : r[f.col] === f.val;
      if (f.kind === "in") return (f.val as unknown[]).includes(r[f.col]);
      return true;
    });
  }
  private keyOf(r: Row, cols: string[]): string {
    return cols.map((c) => JSON.stringify(r[c])).join("|");
  }
  private conflicts(candidate: Row): boolean {
    const cfg = this.cfg();
    const rows = this.rows();
    const pkKey = this.keyOf(candidate, cfg.pk);
    if (rows.some((r) => this.keyOf(r, cfg.pk) === pkKey)) return true;
    for (const u of cfg.unique ?? []) {
      const v = candidate[u];
      if (v == null) continue;
      if (rows.some((r) => r[u] === v)) return true;
    }
    return false;
  }

  private async run(): Promise<{ data: unknown; error: unknown }> {
    const cfg = this.cfg();
    if (this.op === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted: Row[] = [];
      for (const item of items) {
        const row: Row = { ...item };
        if (cfg.autoId && row.id == null) row.id = randomUUID();
        if (this.conflicts(row)) return { data: null, error: { code: "23505", message: "duplicate" } };
        this.rows().push(row);
        inserted.push(row);
      }
      if (this.wantSingle === "single") return { data: inserted[0] ?? null, error: null };
      if (this.wantSingle === "maybe") return { data: inserted[0] ?? null, error: null };
      return { data: inserted, error: null };
    }
    if (this.op === "upsert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const item of items) {
        const key = this.keyOf(item, cfg.pk);
        const cur = this.rows().find((r) => this.keyOf(r, cfg.pk) === key);
        if (cur) Object.assign(cur, item);
        else this.rows().push({ ...item });
      }
      return { data: null, error: null };
    }
    if (this.op === "update") {
      const changed: Row[] = [];
      for (const r of this.rows())
        if (this.match(r)) {
          Object.assign(r, this.payload);
          changed.push(r);
        }
      // update(...).select().maybeSingle()/single() devolve as linhas alteradas.
      if (this.wantSingle === "maybe") return { data: changed[0] ?? null, error: null };
      if (this.wantSingle === "single") {
        if (!changed.length) return { data: null, error: { code: "PGRST116", message: "no rows" } };
        return { data: changed[0], error: null };
      }
      return { data: null, error: null };
    }
    if (this.op === "delete") {
      const keep = this.rows().filter((r) => !this.match(r));
      this.store.tables[this.table] = keep;
      return { data: null, error: null };
    }
    // select
    let found = this.rows().filter((r) => this.match(r));
    if (this.orderBy) {
      const { col, ascending } = this.orderBy;
      found = [...found].sort((a, b) => {
        const av = a[col] as string;
        const bv = b[col] as string;
        const c = av < bv ? -1 : av > bv ? 1 : 0;
        return ascending ? c : -c;
      });
    }
    if (this.limitN != null) found = found.slice(0, this.limitN);
    if (this.wantSingle === "maybe") return { data: found[0] ?? null, error: null };
    if (this.wantSingle === "single") {
      if (!found.length) return { data: null, error: { code: "PGRST116", message: "no rows" } };
      return { data: found[0], error: null };
    }
    return { data: found, error: null };
  }
}

export interface FakeAdmin {
  client: unknown; // passar como supabaseAdmin() (cast para SupabaseClient no teste)
  store: Store;
}

export function makeFakeAdmin(seed?: Partial<Store>): FakeAdmin {
  const store: Store = { tables: {}, users: [], ...seed };
  if (seed?.tables) store.tables = { ...seed.tables };

  const client = {
    from(table: string) {
      return new Query(store, table);
    },
    auth: {
      admin: {
        async listUsers({ page }: { page: number; perPage: number }) {
          return { data: { users: page === 1 ? store.users : [] }, error: null };
        },
        async createUser({ email, user_metadata }: { email: string; user_metadata?: Row }) {
          if (store.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
            return { data: { user: null }, error: { message: "email exists" } };
          }
          const id = randomUUID();
          store.users.push({ id, email, user_metadata });
          // Simula o trigger handle_new_user: cria o profile.
          (store.tables.profiles ?? (store.tables.profiles = [])).push({
            id,
            display_name: (user_metadata?.display_name as string) ?? email.split("@")[0],
            role: "user",
            academy_sub: null,
            academy_feature: null,
            academy_checked_at: null,
          });
          return { data: { user: { id } }, error: null };
        },
      },
    },
  };

  return { client, store };
}
