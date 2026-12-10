"""Retire the single server job and track source membership for client receipts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_client_source_evidence"
down_revision = "0005_conversational_import"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index("ix_one_active_import", table_name="import_runs")
    op.add_column("import_run_sources", sa.Column("record_ids", JSONB, nullable=False, server_default="[]"))
    # No worker remains to settle an abandoned pre-upgrade job. Preserve its
    # evidence, outcomes and conservative accounting; never restart it.
    op.execute("""
        UPDATE import_extractions SET status = 'interrupted', error = 'legacy server import retired'
        WHERE status = 'running' AND run_id IN (SELECT id FROM import_runs WHERE status = 'running')
    """)
    op.execute("""
        UPDATE import_run_sources SET status = 'interrupted' WHERE status IN ('pending', 'parsed')
        AND run_id IN (SELECT id FROM import_runs WHERE status = 'running')
    """)
    op.execute("""
        UPDATE import_runs SET status = 'interrupted', finished_at = now(), error = 'legacy server import retired',
          unconfirmed_usd = unconfirmed_usd + reserved_usd, reserved_usd = 0 WHERE status = 'running'
    """)


def downgrade() -> None:
    op.drop_column("import_run_sources", "record_ids")
    op.create_index("ix_one_active_import", "import_runs", ["status"], unique=True,
                    postgresql_where=sa.text("status = 'running'"))
