import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const python = resolve(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const action = process.argv[2];

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (action === 'setup') {
  if (!existsSync(python)) {
    const result = spawnSync('python', ['-m', 'venv', '.venv'], { cwd: root, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  run(python, ['-m', 'pip', 'install', '-r', 'apps/banking-backend/requirements.txt']);
} else if (action === 'test') {
  if (!existsSync(python)) {
    console.error('Python environment not found. Run "npm run setup" from the repository root first.');
    process.exitCode = 1;
  } else {
    run(python, ['-m', 'pytest', 'apps/banking-backend/tests']);
  }
} else {
  console.error('Usage: node scripts/python-project.mjs <setup|test>');
  process.exitCode = 1;
}
