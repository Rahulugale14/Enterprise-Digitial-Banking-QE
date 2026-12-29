# Defects found by the test suite while building this platform

These are real defects the tests (or the review that went with them) caught in the application under test. They are kept here
as evidence of what each layer of the framework is for.

| # | Defect | Found by | Fix |
|---|---|---|---|
| 1 | API accepted `"100"` (string) as a transfer amount (framework-default type coercion) | API test "amount string is rejected" | All money/tenure fields are `StrictInt` |
| 2 | Two parallel logins as the same user invalidated each other's OTP (correct product behaviour, but a framework race) | API suite under 2 workers | `SessionManager` retries the full handshake; worker-scoped admin session |
| 3 | `X-Frame-Options: DENY` + `frame-ancestors 'none'` blocked the app's own same-origin help iframe | Manual smoke review before writing the frame test | `SAMEORIGIN` / `frame-ancestors 'self'` |
| 4 | SPA catch-all returned `index.html` for real static files (`/terms.html`) | curl smoke | Traversal-safe static file lookup before SPA fallback |
| 5 | JWT `iat` validation failed when the controllable test clock was ahead of real time | Backend flow test (FD maturity) | `verify_iat` off; expiry is verified against the app clock |
| 6 | Free-text transfer remarks accepted `<script>` payloads | Security test "stored-XSS vectors" (written first) | `^[^<>]*$` boundary validation on all free text |
| 7 | No request body size limit | Security test "oversized body" | 413 before reading bodies above 3 MB |
| 8 | Cleanup deleted ledger rows but left shared system-account balances changed (global ledger drifted) | `invariants` project | Cleanup reverses system-account effects of the rows it deletes |
| 9 | Header "Log out" button rendered white-on-white (CSS specificity) | Review while writing the accessibility suite | Explicit header button styles |
| 10 | Skip-link pointed at a missing `#main-content` on auth pages | Review while writing the accessibility suite | `id="main-content"` on auth/register `<main>` |
| 11 | Session-expiry banner never appeared: `<Protected>`'s `<Navigate to="/login">` raced and dropped `?reason=session-expired` | Component test (jsdom + live backend) | Redirect carries the reason; request abandoned instead of rejected |
| 12 | Dead requests after session expiry produced unhandled promise rejections | Same component test | Abandon the in-flight request on session expiry |
| 13 | `.github/workflows/ci.yml` had unquoted `${{ }}` in a flow mapping and `\n` inside quoted `path:` values | YAML parse validation | Block syntax |

Test-quality defects fixed along the way: clock-moving tests could break parallel tests (isolated into the serial `clock` project),
per-account consistency checks on shared system accounts were racy (moved to the quiescent `invariants` project), and a dashboard
test asserted global deltas that parallel tests invalidate (now asserts only on data it owns).
