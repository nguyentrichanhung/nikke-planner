"""Hình chính thức, event vừa kết thúc và event dự kiến cho giao diện."""
import re
from datetime import date

from server import app as a, skills, sources
from tests.test_app import ACPU, clock, publish, snap, web  # noqa: F401


def test_art_lists_every_nikke_look_and_boss(web):  # noqa: F811
    art = web.get("/api/art").json()
    n = next(n for n in a._bundled("nikke_list.json") if n.get("costumes"))
    looks = art["nikke"][str(n["name_code"])]
    assert set(looks) == {"0", *(str(c["costume_index"]) for c in n["costumes"])}
    rid = f"{n['resource_id']:03d}"
    assert looks["0"] == [skills.cdn_path(f"character/mi/mi_c{rid}_00_s.webp"), skills.cdn_path(f"character/si/si_c{rid}_00_s.webp")]
    assert set(art["nikke"]) == set(web.store.arena()["tables"]["names"])
    boss = web.store.bosses()["info"]["Sinister"]["img"]
    assert art["boss"]["Sinister"] == [skills.cdn_path(f"icon/monster_full/full_{boss}.webp"), skills.cdn_path(f"icon/monster/si_{boss}.webp")]
    assert art["host"] == sources.CDN and all(re.fullmatch(r"([a-z]{2}-\d\d/)+[0-9a-f]{32}\.webp", p) for x in art["nikke"].values() for v in x.values() for p in v)


def test_pages_may_load_pictures_from_both_official_hosts(web):  # noqa: F811
    csp = dict(p.split(" ", 1) for p in web.get("/").headers["content-security-policy"].split("; "))
    assert {"https://sg-cdn.blablalink.com", "https://sg-tools-cdn.blablalink.com"} <= set(csp["img-src"].split())
    assert "unsafe-inline" not in str(csp) and csp["default-src"] == "'self'"


def test_every_script_and_style_of_the_page_is_served(web):  # noqa: F811
    for name in re.findall(r'(?:src|href)="([\w-]+\.(?:js|css))"', web.get("/").text):
        assert web.get("/" + name).status_code == 200, name
    assert web.get("/app.py").status_code == 404


def test_state_keeps_events_that_just_ended_apart(web):  # noqa: F811
    old = {"kind": "Co-op", "url": "https://x", "img": None, "start": None}
    web.store.save_public({"events": [ACPU], "gifts": [], "news": [], "errors": [], "raids": [], "fetched_at": "2026-12-24T00:00:00+00:00",
                           "board": [{**old, "id": "a", "name": "A", "end": "2026-12-20"}, {**old, "id": "b", "name": "B", "end": "2026-11-01"}, {**old, "id": "c", "name": "C", "end": "2026-12-22"}]})
    s = web.get("/api/state").json()
    assert [r["name"] for r in s["ended"]] == ["C", "A"] and [r["name"] for r in s["board"]] == ["A.C.P.U."]


def test_state_lists_the_events_the_rhythm_expects(web):  # noqa: F811
    web.post("/api/snapshot", json=snap())
    publish(web, ACPU)
    got = web.get("/api/state").json()["expected"]
    assert got[0] == ["2026-12-31", "2027-01-27"] and got[1][0] == "2027-01-28"
    assert date.fromisoformat(got[-1][1]).year >= 2030


def test_boxes_are_worth_the_levels_they_open():
    from server.forecast import COST, Account, boxes_worth, hourly
    acc = Account(700, 730, 13003, COST[700], (0, 0, 0))
    assert boxes_worth(acc) == 0
    hours = tuple(1.5 * c / h for c, h in zip(COST[701], hourly(730, 13003)))
    got = boxes_worth(Account(700, 730, 13003, COST[700], hours))
    assert 1.3 <= got <= 1.6  # đủ level 701, và gần nửa của level 702 (đắt hơn một chút)
