import { ConfigSchema, type AppConfig } from './schema';
import { ci } from './environments/ci';
import { local } from './environments/local';
import { staging } from './environments/staging';

const overlays = { local, ci, staging } as const;

function build(): AppConfig {
  const env = (process.env['TEST_ENV'] ?? 'local') as keyof typeof overlays;
  if (!(env in overlays)) throw new Error(`Unknown TEST_ENV "${env}". Use local | ci | staging`);
  const overlay = overlays[env];
  const pw = (name: string, fallback: string) => process.env[name] ?? fallback;
  const raw = {
    env,
    baseUrl: process.env['BASE_URL'] ?? overlay.baseUrl ?? 'http://localhost:8000',
    apiUrl: process.env['API_URL'] ?? overlay.apiUrl ?? 'http://localhost:8000/api/v1',
    runId: process.env['RUN_ID'] || `r${Date.now().toString(36)}`,
    credentials: {
      admin: { username: pw('ADMIN_USERNAME', 'admin@edb.test'), password: pw('ADMIN_PASSWORD', 'Admin#Secure2026') },
      auditor: { username: pw('AUDITOR_USERNAME', 'auditor@edb.test'), password: pw('ADMIN_PASSWORD', 'Admin#Secure2026') },
      rm: { username: pw('RM_USERNAME', 'rm@edb.test'), password: pw('ADMIN_PASSWORD', 'Admin#Secure2026') },
    },
    db: {
      driver: process.env['DB_DRIVER'] ?? 'inspection',
      mongoUrl: process.env['MONGO_URL'] ?? 'mongodb://localhost:27017',
      mongoDb: process.env['MONGO_DB'] ?? 'enterprise_digital_bank',
      postgresUrl: process.env['POSTGRES_URL'] ?? 'postgres://edb:edb@localhost:5432/edb',
    },
    timeouts: overlay.timeouts ?? { test: 60_000, expect: 7_000, action: 10_000, poll: 15_000 },
    logLevel: process.env['LOG_LEVEL'] ?? overlay.logLevel ?? 'info',
    testSupportEnabled: (process.env['TEST_SUPPORT'] ?? String(overlay.testSupportEnabled ?? true)) === 'true',
  };
  const parsed = ConfigSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Invalid test configuration:\n${parsed.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  return Object.freeze(parsed.data);
}

export const config: AppConfig = build();
export type { AppConfig };
