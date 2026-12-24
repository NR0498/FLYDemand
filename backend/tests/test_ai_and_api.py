import pytest

from flydemand.ai import llm
from flydemand.config import settings

needs_warehouse = pytest.mark.skipif(not settings.warehouse_path.exists(),
                                     reason="run the pipeline first to build the warehouse")


def test_parse_json_tolerates_fences_and_prose():
    assert llm.parse_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert llm.parse_json('Sure! Here it is: {"a": {"b": 2}} hope it helps') == {"a": {"b": 2}}


@pytest.fixture
def no_llm(monkeypatch):
    def _raise(*a, **k):
        raise llm.LLMUnavailable("disabled in tests")
    monkeypatch.setattr(llm, "client", _raise)
    from flydemand.ai import chat
    monkeypatch.setattr(chat.settings.__class__, "llm_enabled", property(lambda self: False))


@needs_warehouse
@pytest.mark.parametrize("sql", [
    "DROP TABLE dim_route",
    "SELECT 1; DROP TABLE dim_route",
    "SELECT * FROM read_csv_auto('C:/Windows/win.ini')",
    "COPY dim_route TO 'x.csv'",
    "ATTACH 'other.db'",
    "PRAGMA database_list",
])
def test_sql_sandbox_rejects_unsafe(sql):
    from flydemand.ai.chat import safe_sql
    with pytest.raises(Exception):
        safe_sql(sql)


@needs_warehouse
def test_sql_sandbox_allows_select_with_row_cap():
    from flydemand.ai.chat import MAX_ROWS, safe_sql
    out = safe_sql("SELECT * FROM dim_airport")
    assert 0 < len(out) <= MAX_ROWS


@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient

    from flydemand.api.main import app
    return TestClient(app)


@pytest.fixture
def auth_headers(client, isolated_app_db):
    r = client.post("/api/auth/register", json={"name": "Test", "email": "t@example.com", "password": "s3cret-pass"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


@needs_warehouse
def test_core_endpoints(client):
    assert client.get("/api/health").json()["status"] == "ok"
    meta = client.get("/api/meta").json()
    assert meta["counts"]["fare_observations"] > 100_000
    assert len(meta["countries"]) > 150
    ov = client.get("/api/overview").json()
    assert ov["kpis"]["routes"] > 0 and len(ov["top_routes"]) == 10 and ov["fare_index_daily"]
    for path in ["/api/analytics/tests", "/api/analytics/drivers", "/api/analytics/segments",
                 "/api/analytics/booking-curve", "/api/analytics/seasonality", "/api/analytics/anomalies?kind=deal",
                 "/api/network/hubs?limit=5", "/api/network/flows", "/api/network/map?limit=10",
                 "/api/cities?limit=5", "/api/countries?limit=5", "/api/dq", "/api/analytics/carriers"]:
        r = client.get(path)
        assert r.status_code == 200, path


@needs_warehouse
def test_route_and_country_drilldown(client):
    routes = client.get("/api/routes", params={"limit": 3, "continent": "EU"}).json()
    assert routes["total"] > 0
    route = routes["items"][0]["route"]
    d = client.get(f"/api/routes/{route}").json()
    assert d["summary"]["route"] == route and d["daily"] and d["lead_curve"]
    assert client.get("/api/routes/ZZZ-YYY").status_code == 404
    c = client.get("/api/countries/US").json()
    assert c["profile"]["country"] == "United States" and c["forecast"] and c["hubs"]


@needs_warehouse
def test_fare_prediction_any_real_route(client):
    from datetime import date, timedelta
    dep = (date.today() + timedelta(days=60)).isoformat()
    r = client.post("/api/predict-fare", json={"origin": "LHR", "destination": "JFK", "departure_date": dep})
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["curve"]) == 10 and body["best"]["predicted_fare"] > 50
    lead = {x["lead_days"]: x["predicted_fare"] for x in body["curve"]}
    assert lead[1] > lead[45]
    assert client.post("/api/predict-fare", json={"origin": "LHR", "destination": "QQQ",
                                                  "departure_date": dep}).status_code == 404


@needs_warehouse
def test_insights_and_chat_fallback_without_llm(client, no_llm, auth_headers):
    assert client.get("/api/insights", params={"refresh": True}).status_code == 401, "refresh needs sign-in"
    for params in [{"scope": "global"}, {"scope": "country", "key": "JP"}]:
        body = client.get("/api/insights", params={**params, "refresh": True}, headers=auth_headers).json()
        assert body["source"] == "rules" and body["insights"] and body["headline"]
    route = client.get("/api/routes", params={"limit": 1}).json()["items"][0]["route"]
    body = client.get("/api/insights", params={"scope": "route", "key": route, "refresh": True},
                      headers=auth_headers).json()
    assert body["insights"]
    assert client.post("/api/chat", json={"message": "hi"}).status_code == 401, "chat needs sign-in"
    chat = client.post("/api/chat", json={"message": f"tell me about {route}"}, headers=auth_headers).json()
    assert chat["source"] == "offline" and route in chat["answer"]


@needs_warehouse
def test_airport_search_and_destinations(client):
    hits = client.get("/api/airports/search", params={"q": "syd"}).json()
    assert hits[0]["iata"] == "SYD", "exact IATA match ranks first"
    assert client.get("/api/airports/search", params={"q": "london"}).json(), "city search works"
    dests = client.get("/api/airports/LHR/destinations", params={"limit": 500}).json()
    assert len(dests) > 50 and any(d["iata"] == "JFK" for d in dests)


@needs_warehouse
def test_route_detail_deals_are_upcoming_only(client):
    from datetime import date
    d = client.get("/api/routes/LHR-JFK").json()
    assert all(a["departure_date"][:10] >= date.today().isoformat() for a in d["anomalies"])


def test_insight_normalizer_survives_malformed_llm_json():
    """Regression: a watch_outs item came back as an object and blanked the Insights page."""
    from flydemand.ai.insights import normalize
    bad = {
        "headline": {"text": "Demand up"}, "summary": ["Line one", "line two"],
        "insights": [{"title": "T", "category": "WEIRD", "detail": {"a": "x", "b": 2}, "metric": 0.17,
                      "confidence": "very"}, "just a string", {"title": "empty"}],
        "recommendations": {"recommendations": [{"audience": "Hotels", "action": "Expand", "rationale": None}]},
        "watch_outs": [{"watch_outs": "Fares are modelled"}, None, ["nested", "list"]],
    }
    out = normalize(bad)
    assert out["headline"] == "Demand up" and isinstance(out["summary"], str)
    assert all(isinstance(v, str) for i in out["insights"] for v in i.values())
    assert out["insights"][0]["category"] == "demand" and out["insights"][0]["confidence"] == "medium"
    assert len(out["insights"]) == 2, "items with no detail/metric are dropped"
    assert out["recommendations"] == [{"audience": "travellers", "action": "Expand", "rationale": ""}]
    assert out["watch_outs"] == ["Fares are modelled", "nested; list"]
    assert normalize("not even a dict")["insights"] == []
