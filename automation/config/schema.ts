import { z } from 'zod';

export const ConfigSchema = z.object({
  env: z.enum(['local', 'ci', 'staging']),
  baseUrl: z.url(),
  apiUrl: z.url(),
  runId: z.string().min(4),
  credentials: z.object({
    admin: z.object({ username: z.string().min(3), password: z.string().min(8) }),
    auditor: z.object({ username: z.string().min(3), password: z.string().min(8) }),
    rm: z.object({ username: z.string().min(3), password: z.string().min(8) }),
  }),
  db: z.object({
    driver: z.enum(['inspection', 'mongo', 'postgres']),
    mongoUrl: z.string(), mongoDb: z.string(), postgresUrl: z.string(),
  }),
  timeouts: z.object({ test: z.number().int().positive(), expect: z.number().int().positive(), action: z.number().int().positive(), poll: z.number().int().positive() }),
  logLevel: z.enum(['debug', 'info', 'warn', 'error', 'silent']),
  testSupportEnabled: z.boolean(),
});
export type AppConfig = z.infer<typeof ConfigSchema>;
