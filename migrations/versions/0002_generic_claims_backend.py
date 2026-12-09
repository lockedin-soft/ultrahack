"""Add the generic normalized-claims and versioned fact store."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002_generic_claims_backend"
down_revision: Union[str, None] = "0001_infrastructure_baseline"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "ontology_configurations",
        sa.Column("version", sa.String(200), primary_key=True),
        sa.Column("yaml_text", sa.Text(), nullable=False),
        sa.Column("document_json", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "projections",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("config_version", sa.String(200), sa.ForeignKey("ontology_configurations.version"), nullable=False),
        sa.Column("reason", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_projections_config_created", "projections", ["config_version", "created_at"])
    op.create_table(
        "scenarios",
        sa.Column("id", sa.String(200), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "reference_records",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("config_version", sa.String(200), sa.ForeignKey("ontology_configurations.version"), nullable=False),
        sa.Column("record_id", sa.String(300), nullable=False),
        sa.Column("reference_id", sa.String(300), nullable=False),
        sa.Column("record_type", sa.String(200), nullable=False),
        sa.Column("aliases_json", sa.Text(), nullable=False),
        sa.Column("attributes_json", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_reference_records_lookup", "reference_records", ["config_version", "reference_id"])
    op.create_table(
        "claims",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("scenario_id", sa.String(200), sa.ForeignKey("scenarios.id"), nullable=False),
        sa.Column("config_version", sa.String(200), sa.ForeignKey("ontology_configurations.version"), nullable=False),
        sa.Column("projection_id", sa.String(36), sa.ForeignKey("projections.id"), nullable=False),
        sa.Column("subject_ref", sa.String(300), nullable=False),
        sa.Column("resolved_subject_id", sa.String(300), nullable=True),
        sa.Column("resolution_status", sa.String(30), nullable=False),
        sa.Column("candidate_ids_json", sa.Text(), nullable=False),
        sa.Column("property_name", sa.String(200), nullable=False),
        sa.Column("value_json", sa.Text(), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source_id", sa.String(300), nullable=False),
        sa.Column("provenance_json", sa.Text(), nullable=False),
        sa.Column("retracted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("retraction_reason", sa.Text(), nullable=True),
    )
    op.create_index("ix_claims_fact_visibility", "claims", ["scenario_id", "resolved_subject_id", "property_name", "observed_at", "recorded_at"])
    op.create_table(
        "fact_versions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("projection_id", sa.String(36), sa.ForeignKey("projections.id"), nullable=False),
        sa.Column("scenario_id", sa.String(200), sa.ForeignKey("scenarios.id"), nullable=False),
        sa.Column("fact_key", sa.String(500), nullable=False),
        sa.Column("subject_id", sa.String(300), nullable=False),
        sa.Column("property_name", sa.String(200), nullable=False),
        sa.Column("value_json", sa.Text(), nullable=True),
        sa.Column("valid_from", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("withdrawn", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("claim_id", sa.String(36), sa.ForeignKey("claims.id"), nullable=False),
        sa.Column("label", sa.String(100), nullable=False),
    )
    op.create_index("ix_fact_versions_lookup", "fact_versions", ["projection_id", "scenario_id", "fact_key", "valid_from", "recorded_at"])


def downgrade() -> None:
    op.drop_index("ix_fact_versions_lookup", table_name="fact_versions")
    op.drop_table("fact_versions")
    op.drop_index("ix_claims_fact_visibility", table_name="claims")
    op.drop_table("claims")
    op.drop_index("ix_reference_records_lookup", table_name="reference_records")
    op.drop_table("reference_records")
    op.drop_table("scenarios")
    op.drop_index("ix_projections_config_created", table_name="projections")
    op.drop_table("projections")
    op.drop_table("ontology_configurations")
