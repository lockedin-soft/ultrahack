"""Retain versioned relevance assessments for immutable source records."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0010_item_relevance"
down_revision = "0009_replay_retractions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "item_relevance",
        sa.Column("record_id", sa.String(64), sa.ForeignKey("import_records.id"), primary_key=True),
        sa.Column("input_revision", sa.String(64), primary_key=True),
        sa.Column("policy_version", sa.Text(), primary_key=True),
        sa.Column("context", JSONB, nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("evaluated_at", sa.DateTime(timezone=True)),
        sa.Column("result", JSONB),
        sa.Column("error", sa.Text()),
        sa.CheckConstraint(
            "(status = 'pending' AND evaluated_at IS NULL AND result IS NULL AND error IS NULL) OR "
            "(status = 'failed' AND evaluated_at IS NOT NULL AND result IS NULL AND error IS NOT NULL) OR "
            "(status = 'completed' AND evaluated_at IS NOT NULL AND result IS NOT NULL AND error IS NULL)",
            name="ck_item_relevance_status",
        ),
    )
    op.create_index("ix_import_candidates_claim_id", "import_candidates", ["claim_id"],
                    postgresql_where=sa.text("claim_id IS NOT NULL"))


def downgrade() -> None:
    op.drop_index("ix_import_candidates_claim_id", table_name="import_candidates")
    op.drop_table("item_relevance")
