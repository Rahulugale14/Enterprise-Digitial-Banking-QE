# Verification status and known limitations (read this first)

## What was executed in the build sandbox
| Layer | Count | Result |
|---|---|---|
| Backend pytest (FastAPI + in-memory Mongo) | 9 | passed |
| Playwright `api` project | 100 | passed |
| Playwright `database` project (DB driver port) | 14 | passed |
| Playwright `security` project (incl. a second server with test-support OFF) | 18 | passed |
| Playwright `integration` project | 3 | passed |
| Playwright `clock` project (serial time-travel) | 7 | passed |
| Playwright `invariants` project (whole-system ledger proof) | 1 | passed |
| Vitest + jsdom component tests against the live backend (incl. structural axe checks) | 46 | passed |
| k6 `smoke` and `concurrency-integrity` | 2 scripts | thresholds passed (exactly 10/200 concurrent transfers succeeded, 0 5xx) |
| `tsc --noEmit`, ESLint (type-checked + layering rules), `verify-locators` (incl. a negative self-test) | - | clean |
| PostgreSQL DDL/procs syntax (`pglast`) and CI/Compose YAML + `needs` graph | - | valid |

The 143 Playwright tests above were run repeatedly with 2 parallel workers and were stable.

## What was written but NOT executed here
| Item | Why | How to run it |
|---|---|---|
| 68 Playwright browser tests (`chromium` 52, `e2e` 2, `accessibility` 9, `visual` 5) | The sandbox cannot download browsers | `cd automation && npx playwright install --with-deps && npx playwright test --project=chromium` (or use the Docker image) |
| Visual baselines | Need a browser | `--update-snapshots` inside the pinned container, review, commit |
| Cross-browser (firefox/webkit), mobile projects | No browsers | Tagged `@cross-browser` / `@mobile` |
| Real MongoDB behaviour (`MongoDriver`, backend on `motor`) | No `mongod` | `docker compose up -d --build --wait`, then `DB_DRIVER=mongo` |
| PostgreSQL reference schema at runtime, `PostgresDriver` | No Postgres | `docker compose --profile reference up postgres` |
| Docker images, Compose, Jenkinsfile, shared library, GitHub Actions | No Docker/Jenkins/GitHub | Static validation only (YAML parse, `needs` graph) |
| k6 load/stress/spike/soak | Smoke-scale only on 1 CPU, in-memory DB | Run against a real stack |
| Allure report generation | Results are produced; `allure generate` needs Java | `npx allure generate reports/allure-results` |

## Honest caveats
* **mongomock is not MongoDB.** Atomicity of `find_one_and_update`, unique indexes and conditional debits are exactly what real Mongo
  provides, but concurrency behaviour is only *proven* on a real server. The CI job `functional-api` runs the same suite against real MongoDB.
* **Latency numbers from k6 here mean nothing** (in-memory DB, loopback). Thresholds are placeholders to be calibrated on a real environment.
* **The jsdom accessibility checks cannot evaluate colour contrast or layout.** The Playwright `accessibility` project can.
* **No WebSocket feature exists** in the application, so no WebSocket tests were written (the spec listed it; inventing a feature just to test it was not worth it).
* `ai/` contains guidance only; no agent/MCP integration was built or verified.
* Security tests are API-level and framework-level checks, not a penetration test.
* Seed credentials in `.env.example` and defaults in code are **synthetic, for local use only**. Rotate/replace in any shared environment.
