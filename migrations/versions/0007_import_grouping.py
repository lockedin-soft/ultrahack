"""Index versioned import grouping evidence without rewriting interpretations."""

from alembic import op

revision = "0007_import_grouping"
down_revision = "0006_client_source_evidence"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE INDEX ix_import_snapshot_origin ON import_records (
            dataset_id, scenario_id, (metadata->'report_origin'->>'series'),
            (metadata->'report_origin'->>'entry'), (metadata->'report_origin'->>'revision'), source_time
        ) WHERE metadata->'report_origin'->>'type' = 'snapshot_entry'
    """)
    op.execute("""
        CREATE INDEX ix_import_group_anchor ON import_candidates (
            (interpretation->>'kind'), (interpretation->>'name'), (interpretation->>'resolved_subject_id')
        ) WHERE interpretation->'grouping'->>'status' = 'anchor'
    """)
    op.execute("""
        CREATE INDEX ix_import_group_id ON import_candidates ((interpretation->'grouping'->>'group_id'))
        WHERE interpretation->'grouping'->>'group_id' IS NOT NULL
    """)
    op.execute("""
        CREATE INDEX ix_import_group_reference ON import_candidates ((interpretation->'grouping'->>'reference'))
        WHERE interpretation->'grouping'->>'group_id' IS NOT NULL
    """)


def downgrade() -> None:
    for index in ("ix_import_group_reference", "ix_import_group_id", "ix_import_group_anchor", "ix_import_snapshot_origin"):
        op.drop_index(index)
