import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { mkdirSync, writeFileSync } from 'node:fs';

type Category = 'ASSERTION' | 'TIMEOUT' | 'NETWORK' | 'LOCATOR' | 'SETUP' | 'UNKNOWN';
const classify = (msg: string): Category => {
  if (/Timeout .*exceeded|Timed out/i.test(msg)) return /locator|waiting for/i.test(msg) ? 'LOCATOR' : 'TIMEOUT';
  if (/ECONN|ENOTFOUND|socket hang up|fetch failed/i.test(msg)) return 'NETWORK';
  if (/Expected 2xx but got|MFA login failed/.test(msg)) return 'SETUP';          // must precede the generic assertion pattern
  if (/Expected|expect\(|toBe|toEqual|toHaveCount|toHave|Schema violation/i.test(msg)) return 'ASSERTION';
  return 'UNKNOWN';
};

/** Aggregates results by module (first tag/folder) and failure category into reports/summary/summary.json + .md */
export default class BankingReporter implements Reporter {
  private rows: { title: string; project: string; module: string; status: string; ms: number; category?: Category; retries: number; tags: string[] }[] = [];
  onTestEnd(test: TestCase, result: TestResult) {
    const module = test.location.file.split('/tests/')[1]?.split('/').slice(0, 2).join('/') ?? 'unknown';
    const msg = result.error?.message ?? '';
    this.rows.push({ title: test.titlePath().slice(2).join(' > '), project: test.parent.project()?.name ?? '', module, status: result.status, ms: result.duration,
      category: result.status === 'passed' || result.status === 'skipped' ? undefined : classify(msg), retries: result.retry, tags: test.tags });
  }
  onEnd(result: FullResult) {
    const by = <K extends string>(f: (r: BankingReporter['rows'][number]) => K) => this.rows.reduce<Record<string, Record<string, number>>>((a, r) => { const k = f(r); (a[k] ??= {})[r.status] = (a[k]?.[r.status] ?? 0) + 1; return a; }, {});
    const failures = this.rows.filter((r) => r.category).reduce<Record<string, number>>((a, r) => { a[r.category!] = (a[r.category!] ?? 0) + 1; return a; }, {});
    const slow = [...this.rows].sort((a, b) => b.ms - a.ms).slice(0, 5).map((r) => ({ title: r.title, ms: r.ms }));
    const summary = { status: result.status, total: this.rows.length, byModule: by((r) => r.module), byProject: by((r) => r.project), failureCategories: failures, slowest: slow,
      retried: this.rows.filter((r) => r.retries > 0).length };
    mkdirSync('reports/summary', { recursive: true });
    writeFileSync('reports/summary/summary.json', JSON.stringify(summary, null, 2));
    const md = [`# Test summary (${result.status})`, `Total: ${summary.total}, retried: ${summary.retried}`, '', '## By module', ...Object.entries(summary.byModule).map(([m, s]) => `- ${m}: ${JSON.stringify(s)}`),
      '', '## Failure categories', ...Object.entries(failures).map(([c, n]) => `- ${c}: ${n}`), '', '## Slowest', ...slow.map((s) => `- ${s.title}: ${s.ms} ms`)].join('\n');
    writeFileSync('reports/summary/summary.md', md);
  }
}
