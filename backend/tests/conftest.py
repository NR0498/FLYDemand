import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def isolated_app_db(tmp_path, monkeypatch):
    """Point the users/feedback SQLite store at a throwaway file."""
    from flydemand import app_db
    from flydemand.api import auth, feedback
    from flydemand.config import Settings

    monkeypatch.setattr(Settings, "app_db_path", property(lambda self: tmp_path / "app.sqlite"))
    monkeypatch.setattr(app_db, "_initialised", False)
    for t in (auth.login_throttle, auth.register_throttle, feedback.feedback_throttle):
        t.hits.clear()
    yield tmp_path / "app.sqlite"
    monkeypatch.setattr(app_db, "_initialised", False)
