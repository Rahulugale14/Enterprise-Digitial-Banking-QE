# Database

* **Live store**: MongoDB (`database/schemas/mongo-collections.md`). Indexes are created at startup (`app/core/db.py`).
* **Reference store**: PostgreSQL (`database/postgres-reference/`): `001_init_schema.sql` (tables + CHECK constraints), `002_indexes.sql`,
  `003_ledger_integrity.sql` (append-only triggers, deferred balanced-ledger constraint trigger, `v_balance_drift` view),
  `stored-procedures/post_transfer.sql` (row-locked atomic debit/credit, `fd_maturity`), `seeds/`. Syntax-validated with `pglast`; not run here.
* **Test access** goes through the `DbDriver` port: `inspection` (read-only backend endpoint; default, works anywhere), `mongo`, `postgres`.
* **Data lifecycle**: every test customer has a run-scoped email; `POST /_test/cleanup` cascades through all collections and reverses the
  effect on shared system accounts so the global ledger stays provable.

Invariants asserted continuously: ledger balanced per transaction; stored balance == ledger-derived balance; all balances net to zero;
no negative customer balance; failed transactions have zero ledger rows; one idempotency key => one transaction; audit is append-only.
