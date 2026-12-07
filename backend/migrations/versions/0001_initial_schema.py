"""Initial SafePay metadata tables."""
from alembic import op
import sqlalchemy as sa

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table("users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("wallet_address", sa.String(42), nullable=False, unique=True),
        sa.Column("display_name", sa.String(80)),
        sa.Column("preferred_language", sa.String(8), nullable=False, server_default="en"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))

    op.create_table("trusted_guardians",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sender_wallet", sa.String(42), nullable=False),
        sa.Column("guardian_wallet", sa.String(42), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("sender_wallet", "guardian_wallet", name="uq_guardian_pair"))
    op.create_index("ix_trusted_guardians_sender_wallet", "trusted_guardians", ["sender_wallet"])
    op.create_index("ix_trusted_guardians_guardian_wallet", "trusted_guardians", ["guardian_wallet"])

    op.create_table("transactions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sender_wallet", sa.String(42), nullable=False),
        sa.Column("recipient_wallet", sa.String(42), nullable=False),
        sa.Column("amount", sa.Numeric(20, 6), nullable=False),
        sa.Column("risk_score", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("risk_level", sa.String(12), nullable=False, server_default="LOW"),
        sa.Column("transaction_hash", sa.String(66), unique=True),
        sa.Column("escrow_id", sa.Integer()),
        sa.Column("status", sa.String(24), nullable=False, server_default="SUBMITTED"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_transactions_sender_wallet", "transactions", ["sender_wallet"])
    op.create_index("ix_transactions_recipient_wallet", "transactions", ["recipient_wallet"])
    op.create_index("ix_transactions_wallet_created", "transactions", ["sender_wallet", "created_at"])

    op.create_table("risk_analysis",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("wallet_address", sa.String(42), nullable=False),
        sa.Column("recipient_address", sa.String(42), nullable=False),
        sa.Column("amount", sa.Numeric(20, 6), nullable=False),
        sa.Column("risk_score", sa.Integer(), nullable=False),
        sa.Column("risk_level", sa.String(12), nullable=False),
        sa.Column("risk_reasons", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_risk_analysis_wallet_address", "risk_analysis", ["wallet_address"])
    op.create_index("ix_risk_analysis_recipient_address", "risk_analysis", ["recipient_address"])

    op.create_table("user_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("wallet_address", sa.String(42), nullable=False, unique=True),
        sa.Column("preferred_language", sa.String(8), nullable=False, server_default="en"),
        sa.Column("voice_alerts_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))


def downgrade() -> None:
    op.drop_table("user_settings")
    op.drop_index("ix_risk_analysis_recipient_address", table_name="risk_analysis")
    op.drop_index("ix_risk_analysis_wallet_address", table_name="risk_analysis")
    op.drop_table("risk_analysis")
    op.drop_index("ix_transactions_wallet_created", table_name="transactions")
    op.drop_index("ix_transactions_recipient_wallet", table_name="transactions")
    op.drop_index("ix_transactions_sender_wallet", table_name="transactions")
    op.drop_table("transactions")
    op.drop_index("ix_trusted_guardians_guardian_wallet", table_name="trusted_guardians")
    op.drop_index("ix_trusted_guardians_sender_wallet", table_name="trusted_guardians")
    op.drop_table("trusted_guardians")
    op.drop_table("users")
