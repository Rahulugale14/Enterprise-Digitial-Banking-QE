import { MongoClient, type Db } from 'mongodb';
import type { DbDriver, Filter, Row } from './DbDriver';

const HIDDEN = new Set(['password_hash', 'otp_hash', 'otp_plain', 'token_hash', 'national_id']);

/** Direct MongoDB access (docker-compose / CI). Normalises `_id` -> `id` and Dates -> ISO strings so tests are driver-agnostic. */
export class MongoDriver implements DbDriver {
  readonly name = 'mongo' as const;
  private client?: MongoClient; private db?: Db;
  constructor(private readonly url: string, private readonly dbName: string) {}
  private async conn(): Promise<Db> {
    if (!this.db) { this.client = await new MongoClient(this.url, { serverSelectionTimeoutMS: 5000 }).connect(); this.db = this.client.db(this.dbName); }
    return this.db;
  }
  private norm(doc: Record<string, unknown>): Row {
    const out: Row = {};
    for (const [k, v] of Object.entries(doc)) {
      if (HIDDEN.has(k)) continue;
      out[k === '_id' ? 'id' : k] = v instanceof Date ? `${v.toISOString().slice(0, 19)}Z` : v;
    }
    if ('password_hash' in doc) out['password_hash_scheme'] = String(doc['password_hash']).split('$')[1] ?? 'PLAINTEXT';
    if ('national_id' in doc) out['national_id_stored'] = Boolean(doc['national_id']);
    return out;
  }
  private f(filter: Filter): Filter { const { id, ...rest } = filter; return id === undefined ? rest : { _id: id, ...rest }; }
  async find(collection: string, filter: Filter = {}, limit = 1000): Promise<Row[]> {
    return (await (await this.conn()).collection(collection).find(this.f(filter)).sort({ _id: 1 }).limit(limit).toArray()).map((d) => this.norm(d));
  }
  async count(collection: string, filter: Filter = {}) { return (await this.conn()).collection(collection).countDocuments(this.f(filter)); }
  async close() { await this.client?.close(); }
}
