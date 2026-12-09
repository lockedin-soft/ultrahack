"""Persist source correction links and operator decisions."""

import sqlalchemy as sa
from alembic import op

revision = "0003_conflicts_and_corrections"
down_revision = "0002_generic_claims_backend"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("claims", sa.Column("corrects_claim_id", sa.String(36)))
    op.create_foreign_key("fk_claims_correction", "claims", "claims", ["corrects_claim_id"], ["id"])
    op.create_table(
        "conflicts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("projection_id", sa.String(36), sa.ForeignKey("projections.id"), nullable=False),
        sa.Column("scenario_id", sa.String(200), sa.ForeignKey("scenarios.id"), nullable=False),
        sa.Column("fact_key", sa.String(500), nullable=False),
        sa.Column("first_id", sa.String(36), sa.ForeignKey("claims.id"), nullable=False),
        sa.Column("second_id", sa.String(36), sa.ForeignKey("claims.id"), nullable=False),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("opened_recorded_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_conflicts_fact", "conflicts", ["projection_id", "scenario_id", "fact_key", "opened_at"])
    op.create_table(
        "conflict_resolutions",
        sa.Column("id", sa.String(36), sa.ForeignKey("conflicts.id"), primary_key=True),
        sa.Column("operator_id", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("valid_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("conflict_resolutions")
    op.drop_table("conflicts")
    op.drop_constraint("fk_claims_correction", "claims", type_="foreignkey")
    op.drop_column("claims", "corrects_claim_id")
