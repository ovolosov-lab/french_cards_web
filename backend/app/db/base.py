from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


import app.models.card  # noqa: E402,F401
import app.models.section  # noqa: E402,F401
import app.models.setting  # noqa: E402,F401
import app.models.user  # noqa: E402,F401
import app.models.user_progress  # noqa: E402,F401
