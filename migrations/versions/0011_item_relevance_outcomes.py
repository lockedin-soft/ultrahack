"""Retain timestamped outcomes when a relevance assessment is retried."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0011_item_relevance_outcomes"
down_revision = "0010_item_relevance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "item_relevance_outcomes",
        sa.Column("record_id", sa.String(64), primary_key=True),
        sa.Column("input_revision", sa.String(64), primary_key=True),
        sa.Column("policy_version", sa.Text(), primary_key=True),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), primary_key=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("result", JSONB),
        sa.Column("error", sa.Text()),
        sa.ForeignKeyConstraint(
            ["record_id", "input_revision", "policy_version"],
            ["item_relevance.record_id", "item_relevance.input_revision", "item_relevance.policy_version"],
        ),
        sa.CheckConstraint(
            "(status = 'failed' AND result IS NULL AND error IS NOT NULL) OR "
            "(status = 'completed' AND result IS NOT NULL AND error IS NULL)",
            name="ck_item_relevance_outcome_status",
        ),
    )
    op.execute("""
        INSERT INTO item_relevance_outcomes
            (record_id, input_revision, policy_version, evaluated_at, status, result, error)
        SELECT record_id, input_revision, policy_version, evaluated_at, status, result, error
        FROM item_relevance
        WHERE evaluated_at IS NOT NULL
    """)


def downgrade() -> None:
    op.drop_table("item_relevance_outcomes")
