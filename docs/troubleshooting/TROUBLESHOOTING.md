# Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `429 RATE_LIMITED` during setup | Too many logins for one username | Use worker-scoped `adminSession`; never log in per test as staff. `POST /_test/rate-limit/reset` |
| `OTP_NOT_FOUND` on login | Another login for the same user consumed/replaced the OTP | `SessionManager.login` already retries; do not bypass it |
| Many unrelated tests fail with `TOKEN_EXPIRED` | A test advanced the server clock and did not reset it | Move it to `tests/clock/`, reset in `finally` |
| `invariants` fails with balance drift | A test wrote data without using `setup` (no cleanup), or cleanup was skipped (`KEEP_DATA=true`) | Restart the backend (in-memory DB) or fix the test |
| `Executable doesn't exist` / browser download fails | Browsers not installed / no network | `npx playwright install --with-deps`, or use `docker/automation.Dockerfile` |
| `verify:locators` fails | UI `data-testid` renamed/removed | Update page object or restore id; it lists exactly which |
| `address already in use :8000` | Previous backend still running | `reuseExistingServer` is on locally; stop the old process or set `NO_WEBSERVER=1` |
| Visual diffs on every run | Baselines made on another OS/fonts | Regenerate in the pinned Playwright image only |
| Component tests hang at start | Backend could not start (Python path) | `BACKEND_PYTHON=/path/to/python` |
