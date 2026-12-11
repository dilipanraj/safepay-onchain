from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


def validate_wallet(value: str) -> str:
    if len(value) != 42 or not value.startswith("0x"):
        raise ValueError("Expected an EVM address (0x followed by 40 hex characters)")
    try:
        int(value[2:], 16)
    except ValueError as exc:
        raise ValueError("Wallet address must be hexadecimal") from exc
    return value.lower()


class RiskLevel(StrEnum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


RecommendedAction = Literal["PROCEED", "REVIEW", "ESCROW", "GUARDIAN_APPROVAL", "BLOCK"]


class RiskRequest(BaseModel):
    sender_wallet: str
    recipient_wallet: str
    amount: Decimal = Field(gt=0, le=1_000_000, max_digits=20, decimal_places=6)
    recipient_first_time: bool = True
    previous_transaction_count: int = Field(default=0, ge=0)
    recipient_name: str | None = Field(default=None, max_length=80)
    address_verified: bool = False
    note: str | None = Field(default=None, max_length=280)

    @field_validator("sender_wallet", "recipient_wallet")
    @classmethod
    def wallet_format(cls, value: str) -> str:
        return validate_wallet(value)


class RiskResponse(BaseModel):
    risk_score: int = Field(ge=0, le=100)
    risk_level: RiskLevel
    reasons: list[str]
    warnings: list[str]
    requires_escrow: bool
    requires_guardian: bool
    recommended_action: RecommendedAction


class UserCreate(BaseModel):
    wallet_address: str
    display_name: str | None = Field(default=None, max_length=80)
    preferred_language: str = Field(default="en", pattern="^(en|hi|ta)$")
    phone_number: str | None = Field(default=None, max_length=24)

    @field_validator("wallet_address")
    @classmethod
    def wallet_format(cls, value: str) -> str:
        return validate_wallet(value)


class SettingsUpdate(BaseModel):
    preferred_language: str | None = Field(default=None, pattern="^(en|hi|ta)$")
    voice_alerts_enabled: bool | None = None


class GuardianCreate(BaseModel):
    sender_wallet: str
    guardian_wallet: str

    @field_validator("sender_wallet", "guardian_wallet")
    @classmethod
    def wallet_format(cls, value: str) -> str:
        return validate_wallet(value)


class GuardianApproval(BaseModel):
    sender_wallet: str
    guardian_wallet: str
    escrow_id: int = Field(ge=0)
    transaction_hash: str | None = Field(default=None, pattern="^0x[0-9a-fA-F]{64}$")

    @field_validator("sender_wallet", "guardian_wallet")
    @classmethod
    def wallet_format(cls, value: str) -> str:
        return validate_wallet(value)

    @field_validator("transaction_hash")
    @classmethod
    def normalize_hash(cls, value: str | None) -> str | None:
        return value.lower() if value else value


class TransactionCreate(BaseModel):
    sender_wallet: str
    recipient_wallet: str
    amount: Decimal = Field(gt=0, le=1_000_000, max_digits=20, decimal_places=6)
    risk_score: int = Field(ge=0, le=100)
    risk_level: RiskLevel
    transaction_hash: str | None = Field(default=None, pattern="^0x[0-9a-fA-F]{64}$")
    escrow_id: int | None = Field(default=None, ge=0)
    status: str = Field(default="SUBMITTED", pattern="^(SUBMITTED|PENDING|RELEASED|CANCELLED|FAILED)$")

    @field_validator("sender_wallet", "recipient_wallet")
    @classmethod
    def wallet_format(cls, value: str) -> str:
        return validate_wallet(value)

    @field_validator("transaction_hash")
    @classmethod
    def normalize_hash(cls, value: str | None) -> str | None:
        return value.lower() if value else value


class TransactionStatusUpdate(BaseModel):
    status: Literal["SUBMITTED", "PENDING", "RELEASED", "CANCELLED", "FAILED"]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(ORMModel):
    id: int
    wallet_address: str
    display_name: str | None
    preferred_language: str
    phone_number: str | None = None
    created_at: datetime


class GuardianOut(ORMModel):
    id: int
    sender_wallet: str
    guardian_wallet: str
    is_active: bool
    created_at: datetime


class TransactionOut(ORMModel):
    id: int
    sender_wallet: str
    recipient_wallet: str
    amount: Decimal
    risk_score: int
    risk_level: str
    transaction_hash: str | None
    escrow_id: int | None
    status: str
    created_at: datetime
