export type Row = Record<string, unknown>;
export type Filter = Record<string, unknown>;

/** Read-oriented persistence port. Tests depend on this, never on a concrete database. */
export interface DbDriver {
  readonly name: 'inspection' | 'mongo' | 'postgres';
  find(collection: string, filter?: Filter, limit?: number): Promise<Row[]>;
  count(collection: string, filter?: Filter): Promise<number>;
  close(): Promise<void>;
}
