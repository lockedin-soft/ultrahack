"""Store replayable decisions about incident discussion membership."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0010_incident_topics"
down_revision = "0009_replay_retractions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "incident_topic_events",
        sa.Column("projection_id", sa.String(36), sa.ForeignKey("projections.id"), primary_key=True),
        sa.Column("scenario_id", sa.Text(), primary_key=True),
        sa.Column("record_id", sa.String(64), sa.ForeignKey("import_records.id"), primary_key=True),
        sa.Column("version", sa.Text(), nullable=False),
        sa.Column("valid_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("known_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decisions", JSONB, nullable=False),
    )
    op.create_index("ix_incident_topic_clock", "incident_topic_events",
                    ["projection_id", "scenario_id", "known_at", "valid_at"])


def downgrade() -> None:
    op.drop_table("incident_topic_events")
