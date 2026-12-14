"""add hotspot department scope

Revision ID: a41dee21ed89
Revises: cdc462d566e4
Create Date: 2026-12-06 19:18:01.934775

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a41dee21ed89'
down_revision: Union[str, Sequence[str], None] = 'cdc462d566e4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "hotspot_snapshots",
        sa.Column("department_id", sa.Integer(), nullable=True),
    )
    op.create_index(
        "ix_hotspot_snapshots_department_id",
        "hotspot_snapshots",
        ["department_id"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_hotspot_snapshots_department_id_departments",
        "hotspot_snapshots",
        "departments",
        ["department_id"],
        ["id"],
        ondelete="SET NULL",
    )

def downgrade() -> None:
    op.drop_constraint(
        "fk_hotspot_snapshots_department_id_departments",
        "hotspot_snapshots",
        type_="foreignkey",
    )
    op.drop_index(
        "ix_hotspot_snapshots_department_id",
        table_name="hotspot_snapshots",
    )
    op.drop_column("hotspot_snapshots", "department_id")