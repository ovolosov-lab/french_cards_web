from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a6c8d3e4f901"
down_revision: Union[str, Sequence[str], None] = "56e847d04cf4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "sections",
        sa.Column("shuffle_enabled", sa.Integer(), server_default=sa.text("1"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("sections", "shuffle_enabled")
