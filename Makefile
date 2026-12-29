.PHONY: component setup build test-fast test-all up down locators lint
setup:       ; cd apps/banking-frontend && npm ci && npm run build && cd ../../automation && npm ci && pip install -r ../apps/banking-backend/requirements.txt
build:       ; cd apps/banking-frontend && npm run build
test-fast:   ; cd automation && npx playwright test --project=api --grep @smoke
test-all:    ; cd automation && npx playwright test --project=invariants
locators:    ; cd automation && npm run verify:locators
component:   ; cd apps/banking-frontend && npm test
lint:        ; cd automation && npm run typecheck && npm run lint
up:          ; docker compose up -d --build --wait
down:        ; docker compose down -v
