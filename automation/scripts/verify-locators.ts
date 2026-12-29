/**
 * Locator contract check (executable without a browser).
 * Every data-testid used by page objects / tests must exist in the React source, and (as a hygiene report) every
 * page-object test id should be used. Frontend ids built from templates ("admin-tab-${k}") are matched as patterns.
 *   npm run verify:locators
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === 'node_modules' || f === 'dist' ? [] : walk(p, ext)) : ext.test(p) ? [p] : []; });

const FRONT = process.env['FRONTEND_SRC'] ?? '../apps/banking-frontend/src';
const frontFiles = walk(FRONT, /\.(tsx|ts)$/);
const literal = new Set<string>(); const patterns: RegExp[] = [];
const add = (id: string) => {
  if (id.includes('${')) patterns.push(new RegExp(`^${id.replace(/[.*+?^()|[\]\\]/g, '\\$&').replace(/\$\{[^}]*\}/g, '.+')}$`));
  else literal.add(id);
};
for (const f of frontFiles) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/data-testid=(?:"([^"]+)"|\{`([^`]+)`\})/g)) add((m[1] ?? m[2])!);
  for (const m of src.matchAll(/testId=(?:"([^"]+)"|\{`([^`]+)`\})/g)) add((m[1] ?? m[2])!);
  for (const m of src.matchAll(/testId = '([^']+)'/g)) add(m[1]!);           // default props
}
// Modal derives `${testId}-close` from its testId prop
for (const id of [...literal]) if (/modal$/.test(id)) literal.add(`${id}-close`);

const exists = (id: string) => literal.has(id) || patterns.some((r) => r.test(id));

const autoFiles = [...walk('pages', /\.ts$/), ...walk('components', /\.ts$/), ...walk('workflows', /\.ts$/), ...walk('tests', /\.ts$/)];
const used = new Map<string, string[]>();
for (const f of autoFiles) {
  const src = readFileSync(f, 'utf8');
  const ids = [
    ...src.matchAll(/(?:tid|getByTestId)\(\s*['"]([^'"]+)['"]\s*\)/g),
    ...src.matchAll(/new (?:DataTable|Modal)\([^,]*,\s*'([^']+)'\)/g),
    ...src.matchAll(/new Modal\(this\.page,\s*'([^']+)'\)/g),
    ...src.matchAll(/tid\(`([^`]+)`\)/g),
  ];
  for (const m of ids) { const id = m[1]!; used.set(id, [...(used.get(id) ?? []), f]); }
}
const missing = [...used.entries()].filter(([id]) => !id.includes('${') && !exists(id));
const templated = [...used.keys()].filter((id) => id.includes('${'));
console.log(`Frontend ids: ${literal.size} literal + ${patterns.length} templated | automation references: ${used.size}`);
if (templated.length) console.log(`Skipped (dynamic in automation): ${templated.join(', ')}`);
if (missing.length) {
  console.error(`\nFAIL: ${missing.length} locator(s) referenced by automation do not exist in the frontend:`);
  for (const [id, files] of missing) console.error(`  - ${id}   (${[...new Set(files)].join(', ')})`);
  process.exit(1);
}
const unusedByAuto = [...literal].filter((id) => !used.has(id)).sort();
console.log(`OK: every automation locator exists in the frontend. ${unusedByAuto.length} frontend ids are not referenced by any automation (informational).`);
