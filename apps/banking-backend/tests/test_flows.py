import uuid
from tests.conftest import add_active_beneficiary, hdr, login, make_customer


def test_health_and_headers(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200 and r.headers["x-correlation-id"]
    assert r.headers["x-content-type-options"] == "nosniff"


def test_transfer_imps_success_and_ledger(client, admin):
    c = make_customer(client, admin, balance=1_000_000)
    bid = add_active_beneficiary(client, c, admin)
    key = str(uuid.uuid4())
    body = {"source_account_id": c["account"]["id"], "beneficiary_id": bid, "amount": 250_000, "mode": "IMPS", "remarks": "rent"}
    r = client.post("/api/v1/transfers", headers={**c["h"], "Idempotency-Key": key}, json=body)
    assert r.status_code == 201, r.text
    ref = r.json()["reference"]
    assert r.json()["status"] == "SUCCESS"
    led = client.get(f"/api/v1/_test/ledger/{ref}").json()
    assert led["balanced"] and led["entry_count"] == 2
    acc = client.get(f"/api/v1/accounts/{c['account']['id']}", headers=c["h"]).json()
    assert acc["balance"] == 750_000
    # idempotent replay: same response, no second debit
    r2 = client.post("/api/v1/transfers", headers={**c["h"], "Idempotency-Key": key}, json=body)
    assert r2.status_code == 201 and r2.headers["idempotent-replay"] == "true" and r2.json()["reference"] == ref
    assert client.get(f"/api/v1/accounts/{c['account']['id']}", headers=c["h"]).json()["balance"] == 750_000
    # same key, different payload
    r3 = client.post("/api/v1/transfers", headers={**c["h"], "Idempotency-Key": key}, json={**body, "amount": 1000})
    assert r3.status_code == 422 and r3.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"


def test_insufficient_funds_no_debit(client, admin):
    c = make_customer(client, admin, balance=10_000)
    bid = add_active_beneficiary(client, c, admin)
    r = client.post("/api/v1/transfers", headers={**c["h"], "Idempotency-Key": str(uuid.uuid4())},
                    json={"source_account_id": c["account"]["id"], "beneficiary_id": bid, "amount": 20_000, "mode": "IMPS"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "INSUFFICIENT_FUNDS"
    ref = r.json()["error"]["details"]["reference"]
    assert client.get(f"/api/v1/_test/ledger/{ref}").json()["entry_count"] == 0
    assert client.get(f"/api/v1/accounts/{c['account']['id']}", headers=c["h"]).json()["balance"] == 10_000


def test_neft_pending_then_settle(client, admin):
    c = make_customer(client, admin, balance=500_000)
    bid = add_active_beneficiary(client, c, admin)
    r = client.post("/api/v1/transfers", headers={**c["h"], "Idempotency-Key": str(uuid.uuid4())},
                    json={"source_account_id": c["account"]["id"], "beneficiary_id": bid, "amount": 100_000, "mode": "NEFT"})
    assert r.status_code == 201 and r.json()["status"] == "PENDING"
    ref = r.json()["reference"]
    assert client.post(f"/api/v1/admin/transactions/{ref}/settle", headers=admin).json()["status"] == "SUCCESS"
    assert client.get(f"/api/v1/_test/ledger/{ref}").json()["entry_count"] == 4


def test_lockout_and_admin_unlock(client, admin):
    c = make_customer(client, admin, approve=False)
    codes = [client.post("/api/v1/auth/login", json={"username": c["email"], "password": "Wrong#Pass123"}).status_code for _ in range(5)]
    assert codes == [401, 401, 401, 401, 423]
    assert client.post("/api/v1/auth/login", json={"username": c["email"], "password": c["password"]}).status_code == 423
    uid = [u for u in client.get("/api/v1/admin/users?page_size=100", headers=admin).json()["items"] if u["username"] == c["email"]]
    users = client.get("/api/v1/admin/users?page_size=100", headers=admin).json()
    uid = next(u["id"] for u in users["items"] if u["username"] == c["email"]) if any(u["username"] == c["email"] for u in users["items"]) else None
    if uid is None:
        # beyond first page of users: use customer's user_id
        uid = client.get(f"/api/v1/customers/{c['customer_id']}", headers=admin).json().get("user_id")
    assert client.post(f"/api/v1/admin/users/{uid}/unlock", headers=admin).status_code == 200
    login(client, c["email"], c["password"])
    logs = client.get("/api/v1/admin/audit-logs", params={"action": "ACCOUNT_LOCKED"}, headers=admin).json()
    assert logs["total"] >= 1


def test_idor_and_authz(client, admin):
    a = make_customer(client, admin, balance=1000)
    b = make_customer(client, admin)
    assert client.get(f"/api/v1/accounts/{a['account']['id']}", headers=b["h"]).status_code == 404
    assert client.get("/api/v1/admin/dashboard", headers=b["h"]).status_code == 403
    assert client.get("/api/v1/accounts").status_code == 401


def test_fixed_deposit_maturity(client, admin):
    c = make_customer(client, admin, balance=5_000_000)
    r = client.post("/api/v1/fixed-deposits", headers=c["h"], json={"account_id": c["account"]["id"], "principal": 2_000_000, "tenure_months": 12})
    assert r.status_code == 201, r.text
    fd = r.json()
    assert fd["maturity_amount"] > fd["principal"]
    assert client.get(f"/api/v1/accounts/{c['account']['id']}", headers=c["h"]).json()["balance"] == 3_000_000
    assert client.post(f"/api/v1/fixed-deposits/{fd['id']}/mature", headers=admin).status_code == 409
    client.post("/api/v1/_test/clock/advance", json={"seconds": 400 * 86400})
    try:
        c["h"] = hdr(login(client, c["email"], c["password"]))
        r = client.post(f"/api/v1/fixed-deposits/{fd['id']}/mature", headers=hdr(login(client, "admin@edb.test", "Admin#Secure2026")))
        assert r.status_code == 200 and r.json()["status"] == "MATURED"
        assert client.get(f"/api/v1/accounts/{c['account']['id']}", headers=c["h"]).json()["balance"] == 3_000_000 + fd["maturity_amount"]
    finally:
        client.post("/api/v1/_test/clock/reset")


def test_loan_flow(client, admin):
    c = make_customer(client, admin, balance=100_000)
    r = client.post("/api/v1/loans", headers=c["h"], json={"account_id": c["account"]["id"], "loan_type": "PERSONAL", "amount": 10_000_000, "tenure_months": 24, "monthly_income": 20_000_000})
    assert r.status_code == 201 and r.json()["status"] == "PENDING_APPROVAL", r.text
    loan = r.json()
    assert client.post(f"/api/v1/loans/{loan['id']}/decision", headers=admin, json={"decision": "APPROVE"}).json()["status"] == "ACTIVE"
    rep = client.post(f"/api/v1/loans/{loan['id']}/repayments", headers=c["h"], json={})
    assert rep.status_code == 201, rep.text
    j = rep.json()
    assert j["interest_component"] + j["principal_component"] == j["amount"]
    assert j["outstanding_after"] == 10_000_000 - j["principal_component"]


def test_card_decline_when_blocked(client, admin):
    c = make_customer(client, admin, balance=1_000_000)
    card = client.post("/api/v1/cards", headers=c["h"], json={"account_id": c["account"]["id"], "card_type": "DEBIT"}).json()
    assert "number" not in card and len(card["last4"]) == 4
    ok = client.post(f"/api/v1/cards/{card['id']}/transactions", headers=c["h"], json={"amount": 5000, "merchant": "Cafe"})
    assert ok.json()["status"] == "APPROVED"
    client.post(f"/api/v1/cards/{card['id']}/block", headers=c["h"])
    bad = client.post(f"/api/v1/cards/{card['id']}/transactions", headers=c["h"], json={"amount": 5000, "merchant": "Cafe"})
    assert bad.json()["status"] == "DECLINED" and bad.json()["decline_reason"] == "CARD_BLOCKED"
