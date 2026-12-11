from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, Index, Integer, JSON, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    wallet_address: Mapped[str] = mapped_column(String(42), unique=True)
    display_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    phone_number: Mapped[str | None] = mapped_column(String(24), nullable=True)
    preferred_language: Mapped[str] = mapped_column(String(8), default="en")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Guardian(Base):
    __tablename__ = "trusted_guardians"
    __table_args__ = (UniqueConstraint("sender_wallet", "guardian_wallet", name="uq_guardian_pair"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sender_wallet: Mapped[str] = mapped_column(String(42), index=True)
    guardian_wallet: Mapped[str] = mapped_column(String(42), index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (Index("ix_transactions_wallet_created", "sender_wallet", "created_at"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sender_wallet: Mapped[str] = mapped_column(String(42), index=True)
    recipient_wallet: Mapped[str] = mapped_column(String(42), index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    risk_level: Mapped[str] = mapped_column(String(12), default="LOW")
    transaction_hash: Mapped[str | None] = mapped_column(String(66), unique=True, nullable=True)
    escrow_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="SUBMITTED")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RiskAnalysis(Base):
    __tablename__ = "risk_analysis"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    wallet_address: Mapped[str] = mapped_column(String(42), index=True)
    recipient_address: Mapped[str] = mapped_column(String(42), index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    risk_score: Mapped[int] = mapped_column(Integer)
    risk_level: Mapped[str] = mapped_column(String(12))
    risk_reasons: Mapped[list] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserSettings(Base):
    __tablename__ = "user_settings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    wallet_address: Mapped[str] = mapped_column(String(42), unique=True)
    preferred_language: Mapped[str] = mapped_column(String(8), default="en")
    voice_alerts_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
