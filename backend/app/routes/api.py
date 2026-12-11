from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.limiter import limiter
from app.models import Guardian, RiskAnalysis, Transaction, User, UserSettings
from app.schemas.api import (
    GuardianApproval, GuardianCreate, GuardianOut, RiskRequest, RiskResponse,
    SettingsUpdate, TransactionCreate, TransactionOut, TransactionStatusUpdate, UserCreate, UserOut, validate_wallet,
)
from app.services.gemini_service import analyze_risk

router = APIRouter(prefix="/api")


def normalize_wallet_path(wallet_address: str) -> str:
    try:
        return validate_wallet(wallet_address)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/health")
@limiter.limit("120/minute")
def health(request: Request) -> dict[str, str]:
    return {"status": "ok"}


@router.post("/risk/analyze", response_model=RiskResponse)
@limiter.limit("20/minute")
def risk_analyze(body: RiskRequest, request: Request, db: Session = Depends(get_db)) -> RiskResponse:
    result = analyze_risk(body)
    db.add(RiskAnalysis(wallet_address=body.sender_wallet, recipient_address=body.recipient_wallet,
                        amount=body.amount, risk_score=result.risk_score,
                        risk_level=result.risk_level.value, risk_reasons=result.reasons + result.warnings))
    db.commit()
    return result


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("20/minute")
def create_user(body: UserCreate, request: Request, db: Session = Depends(get_db)) -> User:
    existing = db.scalar(select(User).where(User.wallet_address == body.wallet_address))
    if existing:
        if body.display_name is not None:
            existing.display_name = body.display_name
        if body.phone_number is not None:
            existing.phone_number = body.phone_number
        existing.preferred_language = body.preferred_language
        db.commit()
        db.refresh(existing)
        return existing
    user = User(**body.model_dump())
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.get("/users/lookup")
@limiter.limit("60/minute")
def lookup_user(query: str = Query(min_length=2, max_length=80), request: Request = None,
                db: Session = Depends(get_db)) -> list[UserOut]:
    """Look up registered SafePay users by display name, phone, or wallet address."""
    term = query.strip()
    if not term:
        return []
    pattern = f"%{term}%"
    matches = db.scalars(select(User).where(or_(
        User.display_name.ilike(pattern), User.phone_number.ilike(pattern), User.wallet_address.ilike(pattern)
    )).limit(20))
    return list(matches)


@router.get("/users/{wallet_address}", response_model=UserOut)
@limiter.limit("60/minute")
def get_user(wallet_address: str, request: Request, db: Session = Depends(get_db)) -> User:
    wallet = normalize_wallet_path(wallet_address)
    user = db.scalar(select(User).where(User.wallet_address == wallet))
    if not user:
        raise HTTPException(404, "User not found")
    return user


@router.put("/users/{wallet_address}/settings")
@limiter.limit("20/minute")
def update_settings(wallet_address: str, body: SettingsUpdate, request: Request, db: Session = Depends(get_db)) -> dict:
    wallet = normalize_wallet_path(wallet_address)
    settings = db.scalar(select(UserSettings).where(UserSettings.wallet_address == wallet))
    if not settings:
        settings = UserSettings(wallet_address=wallet)
        db.add(settings)
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(settings, key, value)
    db.commit()
    db.refresh(settings)
    return {"wallet_address": settings.wallet_address, "preferred_language": settings.preferred_language,
            "voice_alerts_enabled": settings.voice_alerts_enabled, "updated_at": settings.updated_at}


@router.get("/users/{wallet_address}/settings")
@limiter.limit("60/minute")
def get_user_settings(wallet_address: str, request: Request, db: Session = Depends(get_db)) -> dict:
    wallet = normalize_wallet_path(wallet_address)
    settings = db.scalar(select(UserSettings).where(UserSettings.wallet_address == wallet))
    if not settings:
        return {"wallet_address": wallet, "preferred_language": "en", "voice_alerts_enabled": True, "updated_at": None}
    return {"wallet_address": settings.wallet_address, "preferred_language": settings.preferred_language,
            "voice_alerts_enabled": settings.voice_alerts_enabled, "updated_at": settings.updated_at}


@router.post("/guardians", response_model=GuardianOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/minute")
def add_guardian(body: GuardianCreate, request: Request, db: Session = Depends(get_db)) -> Guardian:
    if body.sender_wallet == body.guardian_wallet:
        raise HTTPException(422, "Sender cannot be their own guardian")
    guardian = db.scalar(select(Guardian).where(
        Guardian.sender_wallet == body.sender_wallet, Guardian.guardian_wallet == body.guardian_wallet
    ))
    if guardian:
        guardian.is_active = True
    else:
        guardian = Guardian(**body.model_dump())
        db.add(guardian)
    db.commit()
    db.refresh(guardian)
    return guardian


@router.get("/guardians/{wallet_address}", response_model=list[GuardianOut])
@limiter.limit("60/minute")
def list_guardians(wallet_address: str, request: Request, db: Session = Depends(get_db)) -> list[Guardian]:
    wallet = normalize_wallet_path(wallet_address)
    return list(db.scalars(select(Guardian).where(Guardian.sender_wallet == wallet, Guardian.is_active)))


@router.post("/guardians/approve")
@limiter.limit("10/minute")
def guardian_approval_request(body: GuardianApproval, request: Request, db: Session = Depends(get_db)) -> dict:
    guardian = db.scalar(select(Guardian).where(
        Guardian.sender_wallet == body.sender_wallet,
        Guardian.guardian_wallet == body.guardian_wallet,
        Guardian.is_active.is_(True),
    ))
    if not guardian:
        raise HTTPException(403, "No active trusted guardian matches this request")
    # The caller must still submit approveByGuardian(escrowId) from the guardian wallet.
    return {"accepted": True, "escrow_id": body.escrow_id,
            "transaction_hash": body.transaction_hash,
            "onchain_action_required": True,
            "message": "Guardian registration validated; this API cannot approve an escrow onchain."}


@router.post("/transactions", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
def add_transaction(body: TransactionCreate, request: Request, db: Session = Depends(get_db)) -> Transaction:
    transaction = Transaction(**body.model_dump())
    db.add(transaction)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Transaction hash already recorded") from exc
    db.refresh(transaction)
    return transaction


@router.get("/transactions/{wallet_address}", response_model=list[TransactionOut])
@limiter.limit("60/minute")
def list_transactions(wallet_address: str, request: Request, db: Session = Depends(get_db)) -> list[Transaction]:
    wallet = normalize_wallet_path(wallet_address)
    query = select(Transaction).where(Transaction.sender_wallet == wallet).order_by(Transaction.created_at.desc()).limit(100)
    return list(db.scalars(query))


@router.put("/transactions/{transaction_id}", response_model=TransactionOut)
@limiter.limit("30/minute")
def update_transaction_status(transaction_id: int, body: TransactionStatusUpdate, request: Request,
                              db: Session = Depends(get_db)) -> Transaction:
    transaction = db.get(Transaction, transaction_id)
    if not transaction:
        raise HTTPException(404, "Transaction not found")
    transaction.status = body.status
    db.commit()
    db.refresh(transaction)
    return transaction


@router.get("/escrows", response_model=list[TransactionOut])
@limiter.limit("60/minute")
def list_escrow_metadata(wallet_address: str, request: Request, db: Session = Depends(get_db)) -> list[Transaction]:
    """List escrow-related transaction metadata; live escrow state remains onchain."""
    wallet = normalize_wallet_path(wallet_address)
    guardian_senders = select(Guardian.sender_wallet).where(
        Guardian.guardian_wallet == wallet, Guardian.is_active.is_(True)
    )
    query = (
        select(Transaction)
        .where(or_(Transaction.sender_wallet == wallet, Transaction.recipient_wallet == wallet,
                   Transaction.sender_wallet.in_(guardian_senders)),
               Transaction.escrow_id.is_not(None))
        .order_by(Transaction.created_at.desc())
        .limit(100)
    )
    return list(db.scalars(query))


@router.post("/escrows", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
def record_escrow_metadata(body: TransactionCreate, request: Request, db: Session = Depends(get_db)) -> Transaction:
    """Persist escrow transaction metadata; contract state remains authoritative."""
    if body.escrow_id is None:
        raise HTTPException(422, "escrow_id is required")
    return add_transaction(body, request, db)


@router.get("/security/status/{wallet_address}")
@limiter.limit("60/minute")
def security_status(wallet_address: str, request: Request, db: Session = Depends(get_db)) -> dict:
    wallet = normalize_wallet_path(wallet_address)
    user = db.scalar(select(User).where(User.wallet_address == wallet))
    return {"wallet_address": wallet, "profile_exists": user is not None,
            "source_of_truth": "blockchain", "message": "Escrow and freeze status must be read from the deployed contract."}
