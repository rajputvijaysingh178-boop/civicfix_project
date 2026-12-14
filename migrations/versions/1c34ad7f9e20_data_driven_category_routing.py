"""Make category names extensible and route existing categories to Public Works.

Revision ID: 1c34ad7f9e20
Revises: e6f9c14a7d32
Create Date: 2026-12-14

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "1c34ad7f9e20"
down_revision: Union[str, Sequence[str], None] = "e6f9c14a7d32"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


LEGACY_CATEGORY_NAMES = (
    "pothole",
    "garbage",
    "water_leak",
    "streetlight",
    "damaged_road",
    "other",
)


def upgrade() -> None:
    op.drop_constraint(
        "check_category_name",
        "categories",
        type_="check",
    )

    connection = op.get_bind()
    category_count = connection.execute(
        sa.text("SELECT count(*) FROM categories")
    ).scalar_one()
    if category_count == 0:
        return

    department_ids = connection.execute(
        sa.text(
            "SELECT id FROM departments "
            "WHERE lower(trim(name)) = :department_name ORDER BY id"
        ),
        {"department_name": "public works"},
    ).scalars().all()
    if len(department_ids) != 1:
        raise RuntimeError(
            "Category routing migration requires exactly one existing "
            "'Public Works' department."
        )

    connection.execute(
        sa.text(
            "UPDATE categories SET default_department_id = :department_id"
        ),
        {"department_id": department_ids[0]},
    )


def downgrade() -> None:
    connection = op.get_bind()
    unsupported_category = connection.execute(
        sa.text(
            "SELECT name FROM categories "
            "WHERE name NOT IN :category_names LIMIT 1"
        ).bindparams(sa.bindparam("category_names", expanding=True)),
        {"category_names": LEGACY_CATEGORY_NAMES},
    ).scalar_one_or_none()
    if unsupported_category is not None:
        raise RuntimeError(
            "Cannot restore the legacy category-name constraint while "
            f"category {unsupported_category!r} exists."
        )

    op.create_check_constraint(
        "check_category_name",
        "categories",
        "name IN ('pothole', 'garbage', 'water_leak', "
        "'streetlight', 'damaged_road', 'other')",
    )
