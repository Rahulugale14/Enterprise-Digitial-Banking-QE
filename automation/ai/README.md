# AI-assisted testing (experimental, isolated)

Nothing in this folder runs in the regression suite, in CI, or in any pipeline gate.

## Status: NOT implemented (documented intent only)
I did not build or verify any agent/MCP integration in this repository. Playwright has been adding AI-assisted features
(test planning/generation/healing agents and an MCP server). Their interfaces change quickly, so before adopting any of them:

1. Read the current Playwright docs for the pinned version in `package.json` (1.66.0) to see what exists and how it is invoked.
2. Treat every generated test as **untrusted draft code**: it must pass `npm run typecheck`, `npm run lint` (layering rules),
   `npm run verify:locators`, and a human review before it enters `tests/`.
3. Never give an agent production credentials or a database that is not disposable. Use the same synthetic data and the
   `ENABLE_TEST_SUPPORT` stack used by CI.
4. Generated tests must use page objects/workflows from this framework, not raw selectors in specs.

## Where it would plug in
- Exploration: point an agent at `http://localhost:8000` (test-support enabled) and ask it to draft scenarios for a module.
- Healing: when `verify:locators` fails after a UI change, an agent may propose page-object edits as a pull request only.
