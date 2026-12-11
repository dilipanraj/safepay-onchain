"""Add phone number to user profiles for verified phone lookup."""
from alembic import op
import sqlalchemy as sa

revision = "0002_user_phone"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("phone_number", sa.String(24), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "phone_number")
