import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

/**
 * Lightweight Cloudflare D1-compatible test shim backed by real in-memory SQLite
 * so Vitest can execute actual migrations/0001_initial_schema.sql, Drizzle ORM queries,
 * and Hono Worker routes without needing external cloud credentials.
 */
export function createTestD1Database() {
  const sqlite = new Database(":memory:");
  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    sqlite.exec(sql);
  }

  const d1 = {
    prepare(query: string) {
      let params: unknown[] = [];
      const stmt = sqlite.prepare(query);

      const bound = {
        bind(...values: unknown[]) {
          params = values;
          return bound;
        },
        async all() {
          const results = stmt.all(...params);
          return { results, success: true, meta: {} };
        },
        async raw() {
          return stmt.raw().all(...params);
        },
        async first(colName?: string) {
          const row = stmt.get(...params) as Record<string, unknown> | undefined;
          if (!row) return null;
          return colName ? row[colName] : row;
        },
        async run() {
          const info = stmt.run(...params);
          return { success: true, meta: { changes: info.changes } };
        },
      };
      return bound;
    },
    async batch(statements: Array<{ all?: () => Promise<unknown> }>) {
      return Promise.all(statements.map((s) => (s.all ? s.all() : null)));
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return { sqlite, d1: d1 as unknown as D1Database };
}

export function createTestR2Bucket() {
  const store = new Map<string, { data: ArrayBuffer; contentType?: string }>();

  const r2 = {
    async put(
      key: string,
      value: ArrayBuffer | Uint8Array | string,
      options?: { httpMetadata?: { contentType?: string } }
    ) {
      const buffer =
        typeof value === "string"
          ? new TextEncoder().encode(value).buffer
          : value instanceof Uint8Array
          ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
          : value;
      store.set(key, {
        data: buffer as ArrayBuffer,
        contentType: options?.httpMetadata?.contentType,
      });
      return { key };
    },
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        key,
        body: entry.data,
        size: entry.data.byteLength,
        httpMetadata: { contentType: entry.contentType },
      };
    },
    async head(key: string) {
      const entry = store.get(key);
      return entry ? { key, size: entry.data.byteLength } : null;
    },
    async delete(key: string) {
      store.delete(key);
    },
  };

  return { store, r2: r2 as unknown as R2Bucket };
}

export function createTestKV() {
  const map = new Map<string, string>();
  return {
    map,
    kv: {
      async get(key: string) {
        return map.get(key) ?? null;
      },
      async put(key: string, value: string) {
        map.set(key, value);
      },
      async delete(key: string) {
        map.delete(key);
      },
    } as unknown as KVNamespace,
  };
}
