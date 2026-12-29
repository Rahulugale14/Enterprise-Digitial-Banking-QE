# CI/CD

| Stage | GitHub Actions job | Jenkins stage | Gate |
|---|---|---|---|
| Static | `static` (typecheck, ESLint layering, frontend build + component tests, locator contract, backend pytest) | Static checks | blocks everything |
| Functional (real MongoDB) | `functional-api` runs `--project=invariants` (api, database, security, integration, clock, invariants) | Functional | blocks merge |
| UI | `ui` matrix chromium/firefox/webkit x 2 shards, blob reports merged by `report` | Functional (`SUITE=ui`) | blocks merge (chromium), nightly (others) |
| Accessibility + visual | `nightly-quality` | `SUITE=a11y/visual` | nightly |
| Performance | `performance` (k6 smoke + concurrency integrity) | `RUN_PERF_SMOKE` | nightly |

Reproducibility: tests run in `mcr.microsoft.com/playwright:v1.66.0-noble`; `RUN_ID` namespaces test data; reports (HTML/JUnit/JSON/Allure results/summary) and
traces are always uploaded. Secrets come from the CI secret store (`edb-admin-password` in Jenkins); nothing real is in the repo.
Status: these files were validated statically only (see `KNOWN_LIMITATIONS.md`).
