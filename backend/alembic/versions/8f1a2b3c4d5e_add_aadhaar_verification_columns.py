"""Add Aadhaar verification columns to users.

Revision ID: 8f1a2b3c4d5e
Revises: 54f359444814
Create Date: 2026-12-20 01:30:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = "8f1a2b3c4d5e"
down_revision = "54f359444814"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("aadhaar_hash", sa.String(length=64), nullable=True))
    op.add_column("users", sa.Column("aadhaar_last4", sa.String(length=4), nullable=False, server_default=""))
    op.add_column("users", sa.Column("aadhaar_verified_at", sa.DateTime(), nullable=True))
    op.create_index("ix_users_aadhaar_hash", "users", ["aadhaar_hash"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_users_aadhaar_hash", table_name="users")
    op.drop_column("users", "aadhaar_verified_at")
    op.drop_column("users", "aadhaar_last4")
    op.drop_column("users", "aadhaar_hash")
