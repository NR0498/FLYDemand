import pytest
from fastapi.testclient import TestClient

from flydemand.api import feedback, live
from flydemand.api.main import app
from flydemand.config import settings

client = TestClient(app)
USER = {"name": "Ada", "email": "Ada@Example.com", "password": "flying-high-42"}


def _register(**over):
    return client.post("/api/auth/register", json={**USER, **over})


def test_register_login_me_flow(isolated_app_db):
    r = _register()
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["email"] == "ada@example.com"       # normalised
    assert body["user"]["is_admin"] is True                 # first account becomes admin
    assert _register().status_code == 409                   # duplicate (case-insensitive)
    second = _register(email="b@example.com").json()["user"]
    assert second["is_admin"] is False

    tok = client.post("/api/auth/login", json={"email": "ADA@example.com", "password": USER["password"]}).json()["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()
    assert me["name"] == "Ada" and "password_hash" not in me
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401


@pytest.mark.parametrize("pw", ["short1", "aaaaaaaaaa", "1234567890"])
def test_weak_passwords_rejected(isolated_app_db, pw):
    assert _register(password=pw).status_code == 422


def test_login_throttle(isolated_app_db):
    _register()
    for _ in range(5):
        assert client.post("/api/auth/login", json={"email": USER["email"], "password": "wrong-pass-1"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": USER["email"], "password": USER["password"]}).status_code == 429


def test_password_change_invalidates_old_tokens(isolated_app_db):
    old = _register().json()["token"]
    h = {"Authorization": f"Bearer {old}"}
    r = client.post("/api/auth/change-password", headers=h,
                    json={"current_password": USER["password"], "new_password": "brand-new-pass-7"})
    assert r.status_code == 200
    assert client.get("/api/auth/me", headers=h).status_code == 401
    new_h = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/auth/me", headers=new_h).status_code == 200


def test_watchlist(isolated_app_db):
    h = {"Authorization": f"Bearer {_register().json()['token']}"}
    assert client.post("/api/me/watchlist", headers=h, json={"route": "lhr-jfk"}).status_code == 201
    assert client.post("/api/me/watchlist", headers=h, json={"route": "nope"}).status_code == 422
    assert [w["route"] for w in client.get("/api/me/watchlist", headers=h).json()] == ["LHR-JFK"]
    client.delete("/api/me/watchlist/LHR-JFK", headers=h)
    assert client.get("/api/me/watchlist", headers=h).json() == []


def test_admin_only_pipeline(isolated_app_db):
    _register()  # admin
    user = _register(email="u@example.com").json()["token"]
    assert client.post("/api/pipeline/run", headers={"Authorization": f"Bearer {user}"}).status_code == 403
    assert client.post("/api/pipeline/run").status_code == 401


def test_feedback_stored_and_emailed(isolated_app_db, monkeypatch):
    sent = {}

    def fake_post(url, json, timeout, headers):
        sent.update(url=url, payload=json, auth=headers["Authorization"])

        class R:
            status_code = 200
            text = "{}"

            @staticmethod
            def json():
                return {"id": "email_123"}
        return R()

    monkeypatch.setattr(feedback, "email_configured", lambda: True)
    monkeypatch.setattr(type(settings), "resend_api_key", property(lambda s: "re_test"), raising=False)
    monkeypatch.setattr(type(settings), "feedback_to_email", property(lambda s: "team@example.com"), raising=False)
    monkeypatch.setattr(feedback.requests, "post", fake_post)

    r = client.post("/api/feedback", json={"message": "Love the <b>map</b>!", "category": "praise", "rating": 5,
                                           "name": "Guest", "email": "guest@example.com"})
    assert r.status_code == 201 and r.json()["emailed"] is True
    assert sent["url"] == feedback.RESEND_URL and sent["payload"]["to"] == ["team@example.com"]
    assert "&lt;b&gt;map&lt;/b&gt;" in sent["payload"]["html"], "user input must be HTML-escaped"
    assert sent["payload"]["reply_to"] == "guest@example.com"

    # honeypot: silently accepted, never emailed
    sent.clear()
    assert client.post("/api/feedback", json={"message": "buy cheap stuff", "website": "spam.com"}).json()["emailed"] is False
    assert not sent


def test_feedback_without_resend_still_saved(isolated_app_db, monkeypatch):
    monkeypatch.setattr(feedback, "email_configured", lambda: False)
    r = client.post("/api/feedback", json={"message": "Route search is slow", "category": "bug"})
    assert r.status_code == 201 and r.json()["emailed"] is False
    admin = _register().json()["token"]
    items = client.get("/api/feedback", headers={"Authorization": f"Bearer {admin}"}).json()["items"]
    assert items[0]["message"] == "Route search is slow" and "not configured" in items[0]["email_error"]


def test_live_flights_compact_and_cached(monkeypatch, tmp_path):
    raw = {"time": 1_700_000_000, "states": [
        ["abc123", "QFA1    ", "Australia", 1, 1, 151.2, -33.9, 10668, False, 250.0, 90.0, 0.0, None, 10700, "1", False, 0],
        ["def456", "", "France", 1, 1, None, None, 0, True, 0, 0, 0, None, 0, "2", False, 0],   # no position
        ["aaa999", "AFR22", "France", 1, 1, 2.35, 48.85, 0, True, 0, 0, 0, None, 0, "3", False, 0],  # on ground
    ]}
    calls = {"n": 0}

    class R:
        status_code = 200
        headers = {"X-Rate-Limit-Remaining": "396"}

        @staticmethod
        def json():
            return raw

        @staticmethod
        def raise_for_status():
            pass

    def fake_get(*a, **k):
        calls["n"] += 1
        return R()

    monkeypatch.setattr(live.requests, "get", fake_get)
    monkeypatch.setattr(live, "_cache_file", lambda: tmp_path / "snap.json")
    monkeypatch.setattr(live, "_airline_by_icao", {"QFA": "Qantas", "AFR": "Air France"})
    live._state.update(snapshot=None, fetched_at=0.0, backoff_until=0.0, error=None)

    body = client.get("/api/live/flights").json()
    assert body["count"] == 1 and body["aircraft"][0][1] == "QFA1" and body["aircraft"][0][10] == "Qantas"
    assert client.get("/api/live/flights", params={"airborne_only": False}).json()["count"] == 2
    assert calls["n"] == 1, "second request must be served from cache"
    assert (tmp_path / "snap.json").exists()


def test_live_summary_has_no_positions(monkeypatch):
    monkeypatch.setattr(live, "snapshot", lambda: {"time": 1, "fetched_at": 1.0, "age_s": 5, "next_refresh_s": 60,
                                                   "stale": False, "error": None, "authenticated": False,
                                                   "aircraft": [["a", "QFA1", "Australia", 1, 1, 9000, 200, 90, 0, False, "Qantas", 1]]})
    body = client.get("/api/live/summary").json()
    assert body["count"] == 1 and "aircraft" not in body and body["stats"]["above_10km"] == 0
