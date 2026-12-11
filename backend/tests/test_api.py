from collections.abc import Generator
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models import Guardian, RiskAnalysis, Transaction
from app.services.gemini_service import settings as gemini_settings
from app.services import gemini_service

SENDER = "0x1111111111111111111111111111111111111111"
RECIPIENT = "0x2222222222222222222222222222222222222222"
GUARDIAN = "0x3333333333333333333333333333333333333333"


@pytest.fixture
def api() -> Generator[tuple[TestClient, sessionmaker], None, None]:
    app.state.limiter.reset()
    engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    def override_get_db() -> Generator:
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestingSessionLocal
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.state.limiter.reset()
        engine.dispose()


def test_health(api: tuple[TestClient, sessionmaker]) -> None:
    client, _ = api
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_risk_analyze_uses_deterministic_fallback_and_persists_result(
    api: tuple[TestClient, sessionmaker], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, sessions = api
    monkeypatch.setattr(gemini_settings, "gemini_api_key", None)
    response = client.post(
        "/api/risk/analyze",
        json={
            "sender_wallet": SENDER,
            "recipient_wallet": RECIPIENT,
            "amount": "500",
            "recipient_first_time": True,
            "previous_transaction_count": 0,
            "recipient_name": "Sample contact",
            "address_verified": False,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["risk_score"] == 85
    assert body["risk_level"] == "CRITICAL"
    assert body["requires_escrow"] is True
    assert body["requires_guardian"] is True
    assert body["recommended_action"] == "GUARDIAN_APPROVAL"
    assert body["reasons"]
    assert body["warnings"]

    with sessions() as session:
        saved = session.scalar(select(RiskAnalysis))
        assert saved is not None
        assert saved.wallet_address == SENDER
        assert saved.recipient_address == RECIPIENT
        assert saved.amount == Decimal("500.000000")
        assert saved.risk_score == 85


def test_risk_analyze_low_risk_and_rejects_invalid_wallet(
    api: tuple[TestClient, sessionmaker], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, _ = api
    monkeypatch.setattr(gemini_settings, "gemini_api_key", None)
    response = client.post(
        "/api/risk/analyze",
        json={
            "sender_wallet": SENDER,
            "recipient_wallet": RECIPIENT,
            "amount": "1.25",
            "recipient_first_time": False,
            "previous_transaction_count": 3,
            "address_verified": True,
        },
    )
    assert response.status_code == 200
    assert response.json()["risk_score"] == 0
    assert response.json()["risk_level"] == "LOW"
    assert response.json()["recommended_action"] == "PROCEED"

    invalid = client.post(
        "/api/risk/analyze",
        json={"sender_wallet": "not-a-wallet", "recipient_wallet": RECIPIENT, "amount": 1},
    )
    assert invalid.status_code == 422


def test_risk_note_phone_lookup_and_escrow_metadata_round_trip(
    api: tuple[TestClient, sessionmaker], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, _ = api
    monkeypatch.setattr(gemini_settings, "gemini_api_key", None)
    risk = client.post("/api/risk/analyze", json={
        "sender_wallet": SENDER, "recipient_wallet": RECIPIENT, "amount": "12.50",
        "recipient_first_time": True, "address_verified": True, "note": "test payment",
    })
    assert risk.status_code == 200

    created = client.post("/api/users", json={"wallet_address": RECIPIENT,
        "display_name": "Demo recipient", "phone_number": "+91 9876543210"})
    assert created.status_code == 201
    assert client.get("/api/users/lookup", params={"query": "9876543210"}).json()[0]["wallet_address"] == RECIPIENT

    metadata = {"sender_wallet": SENDER, "recipient_wallet": RECIPIENT, "amount": "12.50",
        "risk_score": 30, "risk_level": "MEDIUM", "transaction_hash": "0x" + "c" * 64,
        "escrow_id": 7, "status": "PENDING"}
    stored = client.post("/api/escrows", json=metadata)
    assert stored.status_code == 201
    assert stored.json()["escrow_id"] == 7
    assert client.get("/api/escrows", params={"wallet_address": SENDER}).json()[0]["transaction_hash"] == "0x" + "c" * 64
    updated = client.put(f"/api/transactions/{stored.json()['id']}", json={"status": "CANCELLED"})
    assert updated.status_code == 200
    assert updated.json()["status"] == "CANCELLED"


@pytest.mark.parametrize(
    "wallet_address",
    ["not-a-wallet", "0X" + "1" * 40, "0x" + "g" * 40, "0x1234"],
)
def test_profile_endpoint_rejects_malformed_wallets(
    api: tuple[TestClient, sessionmaker], wallet_address: str
) -> None:
    client, _ = api
    response = client.post("/api/users", json={"wallet_address": wallet_address})
    assert response.status_code == 422


def test_user_profile_and_settings_endpoints(api: tuple[TestClient, sessionmaker]) -> None:
    client, _ = api
    created = client.post(
        "/api/users",
        json={"wallet_address": SENDER.upper().replace("0X", "0x"), "display_name": "Dilipan", "preferred_language": "en"},
    )
    assert created.status_code == 201
    assert created.json()["wallet_address"] == SENDER

    fetched = client.get(f"/api/users/{SENDER}")
    assert fetched.status_code == 200
    assert fetched.json()["display_name"] == "Dilipan"

    settings = client.put(
        f"/api/users/{SENDER}/settings",
        json={"preferred_language": "ta", "voice_alerts_enabled": False},
    )
    assert settings.status_code == 200
    assert settings.json()["preferred_language"] == "ta"
    assert settings.json()["voice_alerts_enabled"] is False

    malformed_path = client.get("/api/users/not-an-address")
    assert malformed_path.status_code == 422
    assert client.get(f"/api/users/{GUARDIAN}").status_code == 404


def test_guardian_endpoints_and_approval_is_only_a_validation_response(
    api: tuple[TestClient, sessionmaker]
) -> None:
    client, sessions = api
    body = {"sender_wallet": SENDER, "guardian_wallet": GUARDIAN}
    added = client.post("/api/guardians", json=body)
    assert added.status_code == 201
    assert added.json()["is_active"] is True

    # Repeated registration reactivates the existing pair instead of duplicating it.
    assert client.post("/api/guardians", json=body).status_code == 201
    listed = client.get(f"/api/guardians/{SENDER}")
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    approval = client.post(
        "/api/guardians/approve",
        json={"sender_wallet": SENDER, "guardian_wallet": GUARDIAN, "escrow_id": 7},
    )
    assert approval.status_code == 200
    assert approval.json()["onchain_action_required"] is True
    assert "cannot approve" in approval.json()["message"]

    rejected = client.post(
        "/api/guardians/approve",
        json={"sender_wallet": SENDER, "guardian_wallet": RECIPIENT, "escrow_id": 7},
    )
    assert rejected.status_code == 403
    assert client.post(
        "/api/guardians", json={"sender_wallet": SENDER, "guardian_wallet": SENDER}
    ).status_code == 422

    with sessions() as session:
        assert session.scalar(select(func.count()).select_from(Guardian)) == 1


def test_sensitive_guardian_endpoint_enforces_rate_limit(api: tuple[TestClient, sessionmaker]) -> None:
    client, _ = api
    statuses = []
    for index in range(1, 12):
        guardian_wallet = f"0x{index:040x}"
        response = client.post(
            "/api/guardians",
            json={"sender_wallet": SENDER, "guardian_wallet": guardian_wallet},
        )
        statuses.append(response.status_code)
    assert statuses == [201] * 10 + [429]


@pytest.mark.parametrize("failure", [RuntimeError("Gemini API unavailable"), TimeoutError("Gemini timed out")])
def test_gemini_api_error_and_timeout_use_deterministic_fallback(
    api: tuple[TestClient, sessionmaker], monkeypatch: pytest.MonkeyPatch, failure: Exception
) -> None:
    client, _ = api
    monkeypatch.setattr(gemini_settings, "gemini_api_key", "test-key-not-used")

    class BrokenGeminiModels:
        def generate_content(self, **kwargs):
            raise failure

    class BrokenGeminiClient:
        models = BrokenGeminiModels()

    monkeypatch.setattr(gemini_service.genai, "Client", lambda **kwargs: BrokenGeminiClient())
    response = client.post(
        "/api/risk/analyze",
        json={
            "sender_wallet": SENDER,
            "recipient_wallet": RECIPIENT,
            "amount": "500",
            "recipient_first_time": True,
            "previous_transaction_count": 0,
            "address_verified": False,
        },
    )
    assert response.status_code == 200
    assert response.json()["risk_score"] == 75
    assert response.json()["risk_level"] == "HIGH"
    assert response.json()["recommended_action"] == "ESCROW"


def test_transaction_create_list_duplicate_hash_and_security_status(
    api: tuple[TestClient, sessionmaker]
) -> None:
    client, sessions = api
    tx_hash = "0x" + "A" * 64
    transaction_body = {
        "sender_wallet": SENDER,
        "recipient_wallet": RECIPIENT,
        "amount": "12.345678",
        "risk_score": 42,
        "risk_level": "MEDIUM",
        "transaction_hash": tx_hash,
        "escrow_id": 3,
        "status": "PENDING",
    }

    created = client.post("/api/transactions", json=transaction_body)
    assert created.status_code == 201
    assert Decimal(created.json()["amount"]) == Decimal("12.345678")
    assert created.json()["transaction_hash"] == tx_hash.lower()

    listed = client.get(f"/api/transactions/{SENDER}")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["status"] == "PENDING"

    escrow_metadata = client.get("/api/escrows", params={"wallet_address": SENDER})
    assert escrow_metadata.status_code == 200
    assert len(escrow_metadata.json()) == 1
    assert escrow_metadata.json()[0]["escrow_id"] == 3
    assert client.get("/api/escrows", params={"wallet_address": "not-a-wallet"}).status_code == 422

    duplicate = client.post(
        "/api/transactions",
        json={**transaction_body, "transaction_hash": tx_hash.lower()},
    )
    assert duplicate.status_code == 409

    security = client.get(f"/api/security/status/{SENDER}")
    assert security.status_code == 200
    assert security.json()["source_of_truth"] == "blockchain"

    invalid = client.post("/api/transactions", json={**transaction_body, "amount": 0})
    assert invalid.status_code == 422
    invalid_hash = client.post(
        "/api/transactions", json={**transaction_body, "transaction_hash": "0x1234"}
    )
    assert invalid_hash.status_code == 422
    with sessions() as session:
        assert session.scalar(select(func.count()).select_from(Transaction)) == 1
