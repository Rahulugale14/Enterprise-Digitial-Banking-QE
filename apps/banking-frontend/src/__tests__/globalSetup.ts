import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

let proc: ChildProcess | undefined;
const PORT = 8012;
const venvPython = resolve('..', '..', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env['BACKEND_PYTHON'] ?? (existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3');

/** Starts the real FastAPI backend (in-memory DB) so component tests exercise the real contract, not mocks. */
export async function setup() {
  proc = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--port', String(PORT)], {
    cwd: '../banking-backend', env: { ...process.env, MONGO_URL: 'mock://', ENABLE_TEST_SUPPORT: 'true', LOGIN_RATE_LIMIT_PER_MIN: '1000' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${PORT}/api/v1/health`)).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('backend did not start for component tests');
}
export async function teardown() { proc?.kill(); }
