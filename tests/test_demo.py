from fastapi.testclient import TestClient
from test_app import HOME

from server import app as a
from server import demo


def test_demo_fills_every_page_with_invented_data(tmp_path):
    app = a.create_app(tmp_path / "d.db", background=False)
    demo.fill(app.state.store)
    with TestClient(app, **HOME) as c:
        s = c.get("/api/state").json()
        assert s["account"]["sync"] == 612 and s["forecasts"]["announced"]["days"] > 0 and s["board"]
        u = c.get("/api/union").json()
        assert len(u["members"]) == 30 and u["phase"] == "prep" and all(b["name"] for b in u["now"]["bosses"])
        for season in {r["season"] for r in u["runs"]}:
            for m in u["members"]:
                mine = [n for r in u["runs"] if r["season"] == season and r["p"] == m["id"] for n, _ in r["team"]]
                assert len(mine) == len(set(mine)) and (not mine or min(mine) > 0)
        assert len(c.get("/api/pvp").json()["roster"]) > 150
