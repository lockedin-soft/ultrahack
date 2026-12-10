"""Retain native extraction arguments verbatim for audit and replay."""

import sqlalchemy as sa
from alembic import op

revision = "0008_import_tool_arguments"
down_revision = "0007_import_grouping"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("import_extractions", sa.Column("tool_arguments", sa.Text()))


def downgrade() -> None:
    op.drop_column("import_extractions", "tool_arguments")
