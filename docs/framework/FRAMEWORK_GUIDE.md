# Framework guide

## Run it
```bash
# one-time
cd apps/banking-frontend && npm ci && npm run build && cd ../../automation && npm ci
pip install -r ../apps/banking-backend/requirements.txt
# fast checks
npm run typecheck && npm run lint && npm run verify:locators
# executable layers (starts the backend itself via Playwright webServer)
BACKEND_PYTHON=python3 npx playwright test --project=invariants        # api+database+security+integration+clock+invariants
# browser layers (needs `npx playwright install --with-deps`)
npx playwright test --project=chromium --project=e2e
npx playwright test --project=accessibility
npx playwright test --project=visual --update-snapshots                # first run only, inside the pinned image
# component tests (jsdom, live backend)
cd ../apps/banking-frontend && BACKEND_PYTHON=python3 npm test
```
Useful switches: `WORKERS=n`, `KEEP_DATA=true` (skip cleanup for debugging), `TEST_ENV=local|ci|staging`, `DB_DRIVER=inspection|mongo|postgres`,
`NO_WEBSERVER=1` (point at an already-running stack via `BASE_URL`/`API_URL`).

## Adding things
* **New API endpoint**: Zod schema in `api/schemas`, method on the matching service in `api/services/services.ts`, spec in `tests/api`.
  Assert the error envelope with `expectError`, and money movement with `expectLedgerIntegrity`.
* **New screen**: `data-testid` in the React page, page object in `pages/`, register it in `pages/index.ts`, run `npm run verify:locators`.
* **New business flow across screens**: a workflow in `workflows/`; tests call the workflow, not the page methods in sequence.
* **Test data**: always via `setup.customer({...})` / factories. Never hard-code emails, PANs or account numbers.
* **Anything that moves the clock** goes in `tests/clock/` and nowhere else.

## Conventions
* Tags: `@smoke` (fast gate), `@regression`, area tags (`@transfers`...), `@security`, `@a11y`, `@visual`, `@cross-browser`, `@mobile`, `@clock`.
* Locators: `data-testid` for structure, roles/labels where they are part of the contract (accessibility). No XPath, no fixed sleeps (lint-enforced).
* Money in tests is always integer minor units via `rupees()`; expected values come from the independent oracles in `utils/money.ts`.
* Every negative API test asserts **status + error code + no leaked internals** (`expectError`).

## Reporting
HTML, JUnit, JSON, Allure results, plus `reports/summary/summary.{json,md}` from `BankingReporter` (by module and project,
failure categories ASSERTION/TIMEOUT/LOCATOR/NETWORK/SETUP, slowest tests). Traces/screenshots/video retained on failure.
