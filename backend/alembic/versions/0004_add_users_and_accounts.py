"""Add users table and user_id foreign key on sessions.

Revision ID: 0004_add_users_and_accounts
Revises: 0003_add_collaboration_operations
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa

revision = "0004_add_users_and_accounts"
down_revision = "0003_add_collaboration_operations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. users table
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("display_name", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    # 2. Add user_id column to sessions using batch mode for SQLite compatibility
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(
            sa.Column(
                "user_id",
                sa.String(length=36),
                sa.ForeignKey("users.id", ondelete="SET NULL", name="fk_sessions_user_id"),
                nullable=True,
            )
        )
        batch_op.create_index("ix_sessions_user_id", ["user_id"])


def downgrade() -> None:
    # 1. Remove user_id from sessions using batch mode for SQLite compatibility
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_index("ix_sessions_user_id")
        batch_op.drop_constraint("fk_sessions_user_id", type_="foreignkey")
        batch_op.drop_column("user_id")

    # 2. Drop users table
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
