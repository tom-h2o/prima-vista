import "server-only";
import { databaseUrl } from "./access";

// Datenbankzugriff: Neon (Postgres) in Produktion, PGlite (Postgres im Prozess) lokal.
// Alle Abfragen casten Zahlen und Datumswerte explizit, damit beide Treiber gleiche Typen liefern.

type Row = Record<string, unknown>;
export type Statement = [text: string, params: unknown[]];
export interface Query {
  (text: string, params?: unknown[]): Promise<Row[]>;
  /** Führt alle Anweisungen in einer Transaktion aus: entweder alle oder keine. */
  atomic(statements: Statement[]): Promise<void>;
}

const SCHEMA = `
create table if not exists rounds (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  local_date date not null,
  mode text not null,
  level int not null,
  note_count int not null,
  correct_count int not null,
  duration_ms int not null,
  completed boolean not null
);
alter table rounds add column if not exists client_id text;
create unique index if not exists rounds_client_idx on rounds(client_id);
create table if not exists answers (
  id bigserial primary key,
  round_id bigint not null references rounds(id) on delete cascade,
  clef text not null,
  note int not null,
  pressed int not null,
  correct boolean not null,
  time_ms int not null
);
create index if not exists answers_round_idx on answers(round_id);
create table if not exists note_stats (
  clef text not null,
  note int not null,
  attempts int not null,
  correct int not null,
  total_time_ms bigint not null,
  error_avg double precision not null,
  time_avg double precision not null,
  primary key (clef, note)
);
create table if not exists daily (
  local_date date primary key,
  practice_ms bigint not null default 0
);
alter table daily add column if not exists goal_ms bigint;
create table if not exists progress (
  id int primary key,
  unlocked_level int not null default 1,
  records jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb
);
insert into progress (id) values (1) on conflict (id) do nothing;
create table if not exists songs (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  title text not null,
  composer text,
  source text not null,
  xml text not null,
  systems jsonb not null default '[]'::jsonb,
  file_key text,
  file_name text,
  settings jsonb not null default '{}'::jsonb
);
create table if not exists song_runs (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  client_id text not null unique,
  song_id bigint not null references songs(id) on delete cascade,
  local_date date not null,
  hands text not null,
  percent int,
  spots jsonb not null default '[]'::jsonb,
  duration_ms int not null
);
create index if not exists song_runs_song_idx on song_runs(song_id);
update daily set goal_ms = 60000 * coalesce((select (settings->>'dailyGoalMinutes')::int from progress where id = 1), 5)
  where goal_ms is null;
`;

async function create(): Promise<Query> {
  const url = databaseUrl();
  let query: Query;
  let exec: (sql: string) => Promise<void>;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    query = Object.assign(async (text: string, params: unknown[] = []) => (await sql.query(text, params)) as Row[], {
      atomic: async (statements: Statement[]) => {
        await sql.transaction(statements.map(([text, params]) => sql.query(text, params)));
      },
    });
    exec = async (script) => {
      for (const stmt of script.split(";").map((s) => s.trim()).filter(Boolean)) await sql.query(stmt);
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.PGLITE_DIR ?? ".data/pglite";
    if (dir !== "memory") (await import("node:fs")).mkdirSync(dir, { recursive: true });
    const db = dir === "memory" ? new PGlite() : new PGlite(dir);
    await db.waitReady;
    query = Object.assign(async (text: string, params: unknown[] = []) => (await db.query<Row>(text, params)).rows, {
      atomic: async (statements: Statement[]) => {
        await db.transaction(async (tx) => {
          for (const [text, params] of statements) await tx.query(text, params);
        });
      },
    });
    exec = async (script) => {
      await db.exec(script);
    };
  }
  await exec(SCHEMA);
  return query;
}

export function db(): Promise<Query> {
  const g = globalThis as unknown as { __pvDb?: Promise<Query> };
  if (!g.__pvDb) {
    g.__pvDb = create().catch((err) => {
      g.__pvDb = undefined;
      throw err;
    });
  }
  return g.__pvDb;
}
