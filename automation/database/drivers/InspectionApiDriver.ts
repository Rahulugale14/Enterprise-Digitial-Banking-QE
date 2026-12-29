import type { TestSupportService } from '../../api/services/services';
import type { DbDriver, Filter, Row } from './DbDriver';

/** Reads through the backend's read-only test-support endpoint. Used where the database port is not reachable (sandbox, hosted envs). */
export class InspectionApiDriver implements DbDriver {
  readonly name = 'inspection' as const;
  constructor(private readonly ts: TestSupportService) {}
  async find(collection: string, filter: Filter = {}, limit = 1000): Promise<Row[]> { return (await this.ts.dbQuery(collection, filter, limit)).data.items; }
  async count(collection: string, filter: Filter = {}): Promise<number> { return (await this.find(collection, filter)).length; }
  async close() { /* nothing to release */ }
}
