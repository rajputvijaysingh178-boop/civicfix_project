"""add audit log created_at

Revision ID: 7b4e2d1c9a63
Revises: a41dee21ed89
Create Date: 2026-12-06 20:10:43.437000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "7b4e2d1c9a63"
down_revision: Union[str, Sequence[str], None] = "a41dee21ed89"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "audit_log",
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("audit_log", "created_at")
