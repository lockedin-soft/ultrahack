"""Distinguish replay withdrawals from explicit claim retractions."""

import sqlalchemy as sa
from alembic import op

revision = "0009_replay_retractions"
down_revision = "0008_import_tool_arguments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("import_extractions", sa.Column("response_output", sa.Text()))
    op.add_column("claims", sa.Column("retracted_by_replay", sa.Boolean(), nullable=False,
                                      server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("claims", "retracted_by_replay")
    op.drop_column("import_extractions", "response_output")
