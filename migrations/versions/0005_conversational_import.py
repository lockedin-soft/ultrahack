"""Persist conversational import runs, immutable evidence and interpretations."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005_conversational_import"
down_revision = "0004_conflicts_and_corrections"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("claims", sa.Column("source_available_at", sa.DateTime(timezone=True)))
    op.create_table(
        "import_projections",
        sa.Column("config_version", sa.String(200), sa.ForeignKey("ontology_configurations.version"), primary_key=True),
        sa.Column("extractor_version", sa.Text(), primary_key=True),
        sa.Column("projection_id", sa.String(36), sa.ForeignKey("projections.id"), nullable=False, unique=True),
    )
    op.create_table(
        "import_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("dataset_id", sa.Text(), nullable=False),
        sa.Column("scenario_ids", JSONB, nullable=False),
        sa.Column("config_version", sa.String(200), sa.ForeignKey("ontology_configurations.version"), nullable=False),
        sa.Column("extractor_version", sa.Text(), nullable=False),
        sa.Column("projection_id", sa.String(36), sa.ForeignKey("projections.id")),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("spent_usd", sa.Numeric(), nullable=False, server_default="0"),
        sa.Column("reserved_usd", sa.Numeric(), nullable=False, server_default="0"),
        sa.Column("unconfirmed_usd", sa.Numeric(), nullable=False, server_default="0"),
        sa.CheckConstraint("spent_usd >= 0 AND reserved_usd >= 0 AND unconfirmed_usd >= 0"),
        sa.Column("error", sa.Text()),
    )
    op.create_index("ix_one_active_import", "import_runs", ["status"], unique=True,
                    postgresql_where=sa.text("status = 'running'"))
    op.create_table(
        "import_run_sources",
        sa.Column("run_id", sa.String(36), sa.ForeignKey("import_runs.id"), primary_key=True),
        sa.Column("path", sa.Text(), primary_key=True),
        sa.Column("scenario_id", sa.Text(), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(64)),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("record_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("processed_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unavailable", JSONB, nullable=False, server_default="[]"),
        sa.Column("errors", JSONB, nullable=False, server_default="[]"),
    )
    op.create_table(
        "import_records",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("first_run_id", sa.String(36), sa.ForeignKey("import_runs.id"), nullable=False),
        sa.Column("dataset_id", sa.Text(), nullable=False),
        sa.Column("scenario_id", sa.Text(), nullable=False),
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("locator", sa.Text(), nullable=False),
        sa.Column("conversation", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("source_time", sa.DateTime(timezone=True)),
        sa.Column("source_time_text", sa.Text()),
        sa.Column("metadata", JSONB, nullable=False),
        sa.Column("imported_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "import_extractions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("run_id", sa.String(36), sa.ForeignKey("import_runs.id"), nullable=False),
        sa.Column("record_id", sa.String(64), sa.ForeignKey("import_records.id"), nullable=False),
        sa.Column("interpretation_key", sa.String(64), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("context_ids", JSONB, nullable=False),
        sa.Column("error", sa.Text()),
        sa.Column("invalid_output", sa.Text()),
        sa.Column("imported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("max_charge_usd", sa.Numeric(), nullable=False),
        sa.Column("charged_usd", sa.Numeric()),
    )
    op.create_index("ix_import_extraction_key", "import_extractions", ["interpretation_key"], unique=True,
                    postgresql_where=sa.text("status IN ('accepted', 'rejected_candidates')"))
    op.create_table(
        "import_candidates",
        sa.Column("extraction_id", sa.String(36), sa.ForeignKey("import_extractions.id"), primary_key=True),
        sa.Column("ordinal", sa.Integer(), primary_key=True),
        sa.Column("candidate_json", sa.Text(), nullable=False),
        sa.Column("interpretation", JSONB),
        sa.Column("rejection", sa.Text()),
        sa.Column("claim_id", sa.String(36), sa.ForeignKey("claims.id")),
    )


def downgrade() -> None:
    for table in ("import_candidates", "import_extractions", "import_records", "import_run_sources",
                  "import_runs", "import_projections"):
        op.drop_table(table)
    op.drop_column("claims", "source_available_at")
