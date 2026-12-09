"""Create the empty infrastructure baseline.

Revision ID: 0001_infrastructure_baseline
Revises:
Create Date: 2026-12-09
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0001_infrastructure_baseline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # The baseline intentionally creates no product or domain tables.
    pass


def downgrade() -> None:
    pass
