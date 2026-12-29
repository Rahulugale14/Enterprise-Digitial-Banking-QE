import { Pool } from 'pg';
import type { DbDriver, Filter, Row } from './DbDriver';

/** Reference driver for the PostgreSQL schema in database/postgres-reference. Same logical collections, relational tables. */
const TABLES: Record<string, string> = { ledger: 'transaction_ledger', idempotency: 'idempotency_keys', audit_logs: 'audit_logs' };
const IDENT = /^[a-z_][a-z0-9_]*$/;

export class PostgresDriver implements DbDriver {
  readonly name = 'postgres' as const;
  private pool: Pool;
  constructor(url: string) { this.pool = new Pool({ connectionString: url, max: 3 }); }
  private where(filter: Filter): { sql: string; values: unknown[] } {
    const parts: string[] = []; const values: unknown[] = [];
    for (const [k, v] of Object.entries(filter)) {
      if (!IDENT.test(k)) throw new Error(`Illegal column name: ${k}`);          // never interpolate untrusted identifiers
      if (v && typeof v === 'object' && '$in' in (v)) { values.push((v as { $in: unknown[] }).$in); parts.push(`${k} = ANY($${values.length})`); }
      else { values.push(v); parts.push(`${k} = $${values.length}`); }
    }
    return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', values };
  }
  private table(c: string) { const t = TABLES[c] ?? c; if (!IDENT.test(t)) throw new Error(`Illegal table: ${t}`); return t; }
  async find(collection: string, filter: Filter = {}, limit = 1000): Promise<Row[]> {
    const { sql, values } = this.where(filter);
    const res = await this.pool.query(`SELECT * FROM ${this.table(collection)} ${sql} ORDER BY id LIMIT ${Math.min(limit, 1000)}`, values);
    return (res.rows as Row[]).map((r) => {
      const { password_hash, national_id, ...rest } = r;
      const hash = typeof password_hash === 'string' ? password_hash : undefined;
      return { ...rest, ...(hash ? { password_hash_scheme: hash.split('$')[1] ?? 'PLAINTEXT' } : {}), ...(national_id !== undefined ? { national_id_stored: Boolean(national_id) } : {}) };
    });
  }
  async count(collection: string, filter: Filter = {}) {
    const { sql, values } = this.where(filter);
    return Number((await this.pool.query(`SELECT COUNT(*) AS n FROM ${this.table(collection)} ${sql}`, values)).rows[0].n);
  }
  async close() { await this.pool.end(); }
}
