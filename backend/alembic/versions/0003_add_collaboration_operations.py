"""Add collaboration operations, registry, and user action history.

Revision ID: 0003_add_collaboration_operations
Revises: 0002_add_sessions_and_rbac
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa

revision = "0003_add_collaboration_operations"
down_revision = "0002_add_sessions_and_rbac"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. operation_registry
    op.create_table(
        "operation_registry",
        sa.Column("op_id", sa.String(length=64), primary_key=True),
        sa.Column(
            "project_id",
            sa.String(length=36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("client_id", sa.String(length=64), nullable=False),
        sa.Column("base_revision", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("result_revision", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_operation_registry_project_id", "operation_registry", ["project_id"])
    op.create_index("ix_operation_registry_project_status", "operation_registry", ["project_id", "status"])

    # 2. project_operations
    op.create_table(
        "project_operations",
        sa.Column("op_id", sa.String(length=64), primary_key=True),
        sa.Column(
            "project_id",
            sa.String(length=36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("client_id", sa.String(length=64), nullable=False),
        sa.Column("op_type", sa.String(length=64), nullable=False),
        sa.Column("payload_json", sa.Text(), nullable=False),
        sa.Column("inverse_payload_json", sa.Text(), nullable=True),
        sa.Column("preconditions_json", sa.Text(), nullable=True),
        sa.Column("undone_by_op_id", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("project_id", "revision", name="uq_project_operations_revision"),
    )
    op.create_index("ix_project_operations_project_id", "project_operations", ["project_id"])
    op.create_index("ix_project_operations_undone_by_op_id", "project_operations", ["undone_by_op_id"])

    # 3. user_action_history
    op.create_table(
        "user_action_history",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "project_id",
            sa.String(length=36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column(
            "op_id",
            sa.String(length=64),
            sa.ForeignKey("project_operations.op_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("branch_id", sa.String(length=36), nullable=False, server_default="main"),
        sa.Column("sequence_number", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(length=16), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("project_id", "user_id", "branch_id", "sequence_number", name="uq_user_action_seq"),
    )
    op.create_index("ix_user_action_history_project_id", "user_action_history", ["project_id"])
    op.create_index("ix_user_action_history_user_id", "user_action_history", ["user_id"])
    op.create_index("ix_user_action_history_op_id", "user_action_history", ["op_id"])


def downgrade() -> None:
    op.drop_index("ix_user_action_history_op_id", table_name="user_action_history")
    op.drop_index("ix_user_action_history_user_id", table_name="user_action_history")
    op.drop_index("ix_user_action_history_project_id", table_name="user_action_history")
    op.drop_table("user_action_history")

    op.drop_index("ix_project_operations_undone_by_op_id", table_name="project_operations")
    op.drop_index("ix_project_operations_project_id", table_name="project_operations")
    op.drop_table("project_operations")

    op.drop_index("ix_operation_registry_project_status", table_name="operation_registry")
    op.drop_index("ix_operation_registry_project_id", table_name="operation_registry")
    op.drop_table("operation_registry")
