import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', globals: false, globalSetup: ['./src/__tests__/globalSetup.ts'], setupFiles: ['./src/__tests__/setup.ts'], testTimeout: 20000, hookTimeout: 40000, include: ['src/__tests__/**/*.test.{ts,tsx}'], fileParallelism: false },
});
