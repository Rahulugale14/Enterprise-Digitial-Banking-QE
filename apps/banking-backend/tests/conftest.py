import os
os.environ.setdefault("MONGO_URL", "mock://")
os.environ["BENEFICIARY_COOLING_SECONDS"] = "1800"
import itertools
import pytest
from fastapi.testclient import TestClient
from app.main import app

_n = itertools.count(1)
ADMIN = ("admin@edb.test", os.getenv("SEED_ADMIN_PASSWORD", "Admin#Secure2026"))


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def login(c, username, password):
    r = c.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    otp = c.get("/api/v1/_test/otp", params={"username": username}).json()["otp"]
    r = c.post("/api/v1/auth/mfa/verify", json={"mfa_token": r.json()["mfa_token"], "otp": otp})
    assert r.status_code == 200, r.text
    return r.json()


def hdr(tok):
    return {"Authorization": f"Bearer {tok['access_token']}"}


@pytest.fixture
def admin(client):
    return hdr(login(client, *ADMIN))


def make_customer(c, admin_h, balance=0, approve=True):
    i = next(_n)
    email = f"qe-unit-{i}-{os.getpid()}@qe.test"
    pw = "Valid#Passw0rd1"
    body = {"first_name": "Test", "last_name": "Person", "email": email, "phone": "9876543210",
            "date_of_birth": "1990-05-17", "national_id": "ABCDE%04dF" % (i % 10000), "monthly_income": 20_000_000,
            "address": {"line1": "1 Test Street", "city": "Pune", "state": "MH", "postal_code": "411001"}, "password": pw}
    r = c.post("/api/v1/customers", json=body)
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    tok = login(c, email, pw)
    h = hdr(tok)
    acc = None
    if approve:
        r = c.post(f"/api/v1/customers/{cid}/kyc-documents", headers=h, data={"document_type": "PAN"},
                   files={"file": ("pan.pdf", b"%PDF-1.4 synthetic", "application/pdf")})
        assert r.status_code == 201, r.text
        r = c.post(f"/api/v1/customers/{cid}/approve", headers=admin_h)
        assert r.status_code == 200, r.text
        acc = r.json()["default_account"]
        if balance:
            r = c.post(f"/api/v1/admin/accounts/{acc['id']}/deposit", headers=admin_h, json={"amount": balance})
            assert r.status_code == 201, r.text
    return {"email": email, "password": pw, "customer_id": cid, "h": h, "account": acc}


def add_active_beneficiary(c, cust, admin_h, account_number="EXT123456789", ifsc="HDFC0001234"):
    r = c.post("/api/v1/beneficiaries", headers=cust["h"], json={"name": "Asha Rao", "account_number": account_number, "ifsc": ifsc})
    assert r.status_code == 201, r.text
    bid = r.json()["id"]
    assert c.post(f"/api/v1/beneficiaries/{bid}/verify", headers=cust["h"]).status_code == 200
    assert c.post(f"/api/v1/beneficiaries/{bid}/approve", headers=admin_h).status_code == 200
    return bid
