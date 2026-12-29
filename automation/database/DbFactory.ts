import { config } from '../config';
import type { TestSupportService } from '../api/services/services';
import type { DbDriver } from './drivers/DbDriver';
import { InspectionApiDriver } from './drivers/InspectionApiDriver';
import { MongoDriver } from './drivers/MongoDriver';
import { PostgresDriver } from './drivers/PostgresDriver';

export function createDriver(ts: TestSupportService): DbDriver {
  switch (config.db.driver) {
    case 'mongo': return new MongoDriver(config.db.mongoUrl, config.db.mongoDb);
    case 'postgres': return new PostgresDriver(config.db.postgresUrl);
    default: return new InspectionApiDriver(ts);
  }
}
