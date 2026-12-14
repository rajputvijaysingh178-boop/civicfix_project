"""Enable row-level security on CivicFix tables.

Revision ID: e6f9c14a7d32
Revises: 7b4e2d1c9a63
Create Date: 2026-12-09

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = "e6f9c14a7d32"
down_revision: Union[str, Sequence[str], None] = "7b4e2d1c9a63"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.users ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.complaint_media ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.complaint_supports ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.duplicate_links ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.status_history ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.resolution_verifications ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.hotspot_snapshots ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.execute("ALTER TABLE public.users DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.departments DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.categories DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.complaints DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.complaint_media DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.complaint_supports DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.duplicate_links DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.status_history DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.resolution_verifications DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.hotspot_snapshots DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.audit_log DISABLE ROW LEVEL SECURITY")
