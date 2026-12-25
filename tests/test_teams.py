"""Mục Union và PVP: nhận dữ liệu, đổi mã, và cào bài arena."""
import json
from datetime import timedelta
from pathlib import Path

import pytest
from test_app import NOW, clock, snap, web  # noqa: F401  (fixture dùng chung)

from server import app as a
from server import sources as s

DATA = Path(a.__file__).parent / "data"
TEAM = [[401911, 590000], [207301, 420000], [301705, 520000], [447202, 480000], [116207, 510000]]


def hit(p="1", e=3, dmg=44e9, final=False, level=3):
    return {"p": p, "e": e, "l": level, "dmg": dmg, "f": final, "t": TEAM}


def union(**extra):
    bosses = [{"e": e, "name": f"Boss {e}", "step": i} for i, e in enumerate((2, 1, 4, 5, 3), 1)]
    return {"union": "U", "seasons": [{"id": 1000046, "runs": [hit(dmg=20e9)], "bosses": bosses},
                                      {"id": 1000047, "runs": [hit(), hit("2", final=True)], "bosses": bosses}],
            "live": None, "members": [{"id": "1", "name": "An", "sync": 702, "chars": [[5175, 595000]]},
                                      {"id": "2", "name": "Bình", "sync": 600, "chars": None}], **extra}


def test_union_is_empty_before_the_first_read(web):  # noqa: F811
    assert web.get("/api/union").json() == {"at": None}


def test_union_round_trip_translates_raid_ids(web):  # noqa: F811
    assert web.post("/api/union", json=union()).json() == {"ok": True, "members": 2, "private": 1}
    u = web.get("/api/union").json()
    assert u["members"][0]["chars"] == {"5175": 595000} and u["members"][1]["chars"] is None
    assert [r["season"] for r in u["runs"]] == [1000046, 1000047, 1000047]
    assert u["runs"][1]["team"][0] == [5185, 590000] and u["names"]["5185"]
    assert u["live"] is False and u["now"]["season"] == 1000048 and u["now"]["level"] == 1
    assert [(b["e"], b["big"], b["hp"]) for b in u["now"]["bosses"]] == [
        (2, False, None), (1, False, None), (4, True, None), (5, False, None), (3, True, None)]


def live(clock_now, **extra):
    end = (clock_now + timedelta(days=2)).timestamp()
    bosses = [{"e": e, "name": f"Boss {e}", "hp": hp, "max": m} for e, hp, m in
              ((4, 0, 349), (2, 180, 292), (3, 1, 349), (5, 205, 292), (1, 108, 292))]
    return {"id": 1000048, "end": end, "hard": True, "level": 3, "runs": [hit()], "bosses": bosses, **extra}


def test_running_season_uses_the_remaining_hp(web, clock):  # noqa: F811
    web.post("/api/union", json=union(live=live(NOW)))
    u = web.get("/api/union").json()
    assert u["live"] is True and u["now"]["season"] == 1000048 and u["now"]["level"] == 3
    assert [(b["big"], b["hp"]) for b in u["now"]["bosses"]] == [(True, 0), (False, 180), (True, 1), (False, 205), (False, 108)]
    assert u["runs"][-1]["season"] == 1000048
    clock["now"] = NOW + timedelta(days=3)  # mùa đã hết: quay về bản xếp thử, lượt vừa đánh thành lịch sử
    u = web.get("/api/union").json()
    assert u["live"] is False and u["now"]["season"] == 1000049 and u["now"]["level"] == 1


def test_hard_not_open_yet_starts_from_level_one(web):  # noqa: F811
    web.post("/api/union", json=union(live=live(NOW, hard=False, level=7, runs=[])))
    n = web.get("/api/union").json()["now"]
    assert n["level"] == 1 and all(b["hp"] is None for b in n["bosses"])
    assert all(b["max"] is None for b in n["bosses"]) and [b["big"] for b in n["bosses"]] == [True, False, True, False, False]  # HP đang có là của chế độ thường


@pytest.mark.parametrize("bad", [{}, {"members": []}, union(members="x"), union(seasons=[{"id": 1}]),
                                 union(members=[{"id": "1"}]), union(live={"id": 1})])
def test_broken_union_data_is_refused_and_keeps_the_old(web, bad):  # noqa: F811
    web.post("/api/union", json=union())
    r = web.post("/api/union", json=bad)
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert len(web.get("/api/union").json()["members"]) == 2


def test_pvp_uses_the_roster_from_the_snapshot(web):  # noqa: F811
    p = web.get("/api/pvp").json()
    assert p["roster"] == [] and len(p["templates"]) == 21 and p["buzz"] == {}
    assert web.post("/api/snapshot", json={**snap(), "characters": [[5175, 565000, 0], [5122, 520100, 1]]}).status_code == 200
    assert [(r["code"], r["power"], r["treasure"]) for r in web.get("/api/pvp").json()["roster"]] == [
        (5175, 565000, False), (5122, 520100, True)]
    web.post("/api/snapshot", json=snap())  # lần đọc không có nhân vật thì giữ danh sách cũ
    assert len(web.get("/api/pvp").json()["roster"]) == 2
    for odd in ([["x"]], [[5175, None, 0]], "x"):  # nhân vật lạ không được chặn mục Phát triển
        assert web.post("/api/snapshot", json={**snap(sync=705), "characters": odd}).status_code == 200
        p = web.get("/api/pvp").json()
        assert len(p["roster"]) == 2 and "cấu trúc lạ" in p["roster_error"]
    assert web.get("/api/state").json()["account"]["sync"] == 705


def test_arena_tables_refresh_and_survive_a_broken_source(web, monkeypatch):  # noqa: F811
    lists = [(DATA / f).read_text(encoding="utf-8") for f in ("nikke_list.json", "nikke_ids.json")]
    chars, templates = (a._bundled("arena/" + f) for f in ("characters.json", "templates.json"))
    monkeypatch.setattr(s, "nikke_lists", lambda: lists)
    monkeypatch.setattr(s, "arena_tables", lambda: (chars, templates[:3]))
    web.store.refresh_arena()
    assert len(web.get("/api/pvp").json()["templates"]) == 3
    monkeypatch.setattr(s, "nikke_lists", lambda: 1 / 0)
    web.store.refresh_arena()
    p = web.get("/api/pvp").json()
    assert len(p["templates"]) == 3 and p["error"]


def test_a_new_nikke_reaches_every_page_by_itself(web, monkeypatch):  # noqa: F811
    """Danh sách chính thức có người mới: vào tên, skill và PVP ngay lượt cào đó, kể cả khi nguồn đội hình arena đang hỏng."""
    nikkes, ids = (json.loads((DATA / f).read_text(encoding="utf-8")) for f in ("nikke_list.json", "nikke_ids.json"))
    kept, asked = a._bundled("skills.json"), []
    monkeypatch.setattr(s, "nikke_lists", lambda: [json.dumps(nikkes), json.dumps(ids)])
    monkeypatch.setattr(s, "arena_tables", lambda: 1 / 0)
    monkeypatch.setattr(a.skills, "cubes", lambda: {})
    monkeypatch.setattr(a.skills, "download", lambda r, old: asked.append(r) or dict(kept))
    web.store.refresh_arena(), web.store.refresh_skills()
    web.store.refresh_arena(), web.store.refresh_skills()
    assert len(asked) == 1 and not web.get("/api/state").json()["changes"]  # không có gì mới thì không tải lại, không báo

    base = next(n for n in nikkes if n["name_localkey"]["name"] == "Crown")
    nikkes.append({**base, "id": 999901, "resource_id": 999, "name_code": 9999, "name_localkey": {"name": "Người Mới"}})
    ids.append({"id": 999901, "name_code": 9999})
    kept["9999"] = {**kept[str(base["name_code"])], "code": 9999, "name": "Người Mới"}
    web.store.refresh_arena(), web.store.refresh_skills()
    assert len(asked) == 2 and 999 in asked[1]
    t, p = web.store.arena()["tables"], web.get("/api/pvp").json()
    assert t["names"]["9999"]["rid"] == 999 and t["tids"]["9999"] == 9999 and "9999" in web.get("/api/skills").json()["skills"]
    new = next(c for c in p["chars"].values() if c["code"] == 9999)
    crown = next(c for c in p["chars"].values() if c["name"] == "Crown")
    assert new["est"] and new["burst"] == "II" and new["role"] == "defender" and new["gen"]["attack"]["4RL"] == crown["gen"]["attack"]["4RL"]
    assert [c["text"] for c in web.get("/api/state").json()["changes"]] == ["Nikke mới: Người Mới (Iron, MG, Burst II)"]


def test_every_official_nikke_is_scored_in_pvp(web):  # noqa: F811
    p, names = web.get("/api/pvp").json(), web.store.arena()["tables"]["names"]
    assert {c["code"] for c in p["chars"].values()} == set(map(int, names))
    late = [c for c in p["chars"].values() if c.get("est")]
    assert {"Quiry: Blind Rudolph", "Bready: Santa Stollen"} <= {c["name"] for c in late}


def search(titles):
    stamp = int(NOW.timestamp())
    return {"list": [{"post_uuid": str(i), "title": t, "created_on": stamp - i * 86400, "upvote_count": 5} for i, t in enumerate(titles)]}


def test_arena_posts_keep_only_recent_titles_about_arena(monkeypatch):
    monkeypatch.setattr(s, "_data", lambda m, b: search(["Special Arena lineup", "Solo Raid", "PvP top 8"]))
    monkeypatch.setattr(s, "_today", lambda: NOW.date())
    assert [p["title"] for p in s.arena_posts()] == ["Special Arena lineup", "PvP top 8"]
    monkeypatch.setattr(s, "_data", lambda m, b: search(["x"] * 50 + ["old arena"]))
    assert s.arena_posts() == []


def test_arena_posts_count_the_longest_name_and_follow_pages(monkeypatch):
    asked = []

    def pages(_, body):
        asked.append(body["nextPageCursor"])
        page = search(["Arena notes"])
        page["list"][0]["content"] = "<p>Anis: Star beats Noah. Noahs do not count.</p>"
        return {**page, "page_info": {"is_finish": len(asked) % 2 == 0, "next_page_cursor": "n"}}
    monkeypatch.setattr(s, "_data", pages)
    monkeypatch.setattr(s, "_today", lambda: NOW.date())
    assert s.arena_posts({"Anis", "Anis: Star", "Noah"}, 3)[0]["names"] == ["Anis: Star", "Noah"]
    assert asked == ["", "n"] * 3


def test_pvp_counts_posts_per_nikke(web):  # noqa: F811
    store = web.app.state.store
    chars = store.arena()["tables"]["chars"]
    noah = chars["noah"]["code"]
    post = {"id": "1", "title": "Arena", "date": "2026-12-20", "url": "u", "source": "blablalink"}
    store.save_public({**a.EMPTY_PUBLIC, "pvp": [{**post, "names": ["Noah"]}, {**post, "id": "2", "names": ["Noah", "Khác"]}, {**post, "id": "3"}]})
    p = web.get("/api/pvp").json()
    assert p["buzz"] == {str(noah): 2}


def test_union_and_solo_use_the_official_boss_list(web):  # noqa: F811
    store = web.app.state.store
    web.post("/api/union", json=union())
    info = {"Mace": {"img": "m", "band": "far", "parts": False}}
    store.put("bosses", {"at": None, "error": None, "key": None, "info": info, "solo": [{"season": 44, "boss": "Mace", "e": 5, "start": 1}],
                         "union": {"48": [[e, f"B{e}"] if e != 2 else [2, "Mace"] for e in (2, 1, 4, 5, 3)]}})
    n = web.get("/api/union").json()["now"]
    assert [b["name"] for b in n["bosses"]] == ["Mace", "B1", "B4", "B5", "B3"] and not n["guess"]
    assert n["bosses"][0]["band"] == "far" and n["bosses"][0]["img"] == "m" and n["bosses"][1]["band"] is None
    solos = web.get("/api/skills").json()["solos"]
    assert solos == [{"season": 44, "boss": "Mace", "e": 5, "band": "far", "parts": False, "img": "m"}]
    store.save_public({**store.public(), "raids": [{"id": "1", "kind": "solo", "start": "2026-12-20T12:00:00+09:00", "end": "2026-12-27T04:59:00+09:00", "image": None, "boss": None, "elements": [3]}]})
    assert [(x["season"], x["boss"], x["e"]) for x in web.get("/api/skills").json()["solos"]] == [(45, "Boss mới", 3), (44, "Mace", 5)]


def test_boss_table_refreshes_only_when_the_listing_changes(web, monkeypatch):  # noqa: F811
    store, loads = web.app.state.store, []
    monkeypatch.setattr(a.bosses, "listing", lambda: "v1")
    monkeypatch.setattr(a.bosses, "download", lambda raw, old: loads.append(raw) or {"info": old, "union": {}, "solo": [{"boss": "x", "e": 1, "start": 1}]})
    store.refresh_bosses()
    store.refresh_bosses()
    monkeypatch.setattr(a.bosses, "listing", lambda: "v2")
    store.refresh_bosses()
    assert loads == ["v1", "v2"]
    monkeypatch.setattr(a.bosses, "listing", lambda: 1 / 0)
    store.refresh_bosses()
    assert store.bosses()["info"] and "bản cũ" in store.bosses()["error"]


def test_x_is_read_only_with_a_key_and_twice_a_day(monkeypatch):
    seen = []

    def get(url, body=None, headers=None):
        seen.append((url, headers["authorization"]))
        return json.dumps({"data": [{"id": "9", "text": "SP arena team Noah\nhttps://t.co/x", "created_at": "2026-12-24T01:00:00.000Z"}]})
    monkeypatch.setattr(s, "_get", get)
    assert s.x_posts("KHOA", {"Noah"}) == [{"id": "x:9", "title": "SP arena team Noah https://t.co/x", "date": "2026-12-24",
                                  "url": "https://x.com/i/status/9", "source": "X", "names": ["Noah"]}]
    assert "KHOA" not in seen[0][0] and seen[0][1] == "Bearer KHOA"
    known = {**a.EMPTY_PUBLIC, "x_at": s.datetime.now(s.timezone.utc).isoformat()}
    for step in ("_official_posts", "_data"):
        monkeypatch.setattr(s, step, lambda *_: 1 / 0)
    s.fetch_all(known, "KHOA")
    s.fetch_all(a.EMPTY_PUBLIC, None)
    assert len(seen) == 1
    s.fetch_all(a.EMPTY_PUBLIC, "KHOA")
    assert len(seen) == 2


def test_endless_level_has_no_hp(web):  # noqa: F811
    s = live(NOW, level=4)
    s["bosses"] = [{**b, "hp": None, "max": None} for b in s["bosses"]]  # level 4 không có HP tối đa
    assert web.post("/api/union", json=union(live=s)).status_code == 200
    n = web.get("/api/union").json()["now"]
    assert n["level"] == 4 and all(b["hp"] is None for b in n["bosses"]) and len(n["bosses"]) == 5


def test_roster_keeps_investment_details(web):  # noqa: F811
    web.post("/api/snapshot", json={
        **snap(), "characters": [[5175, 565000, 0, 595000, 7, 7, 10, [7001005, 7000801], 1000303, 12, 0, 0], [5122, 1, 0, 2, 1, 1, 1, []], [5066, 500000, 1]]})
    a, old, oldest = web.get("/api/pvp").json()["roster"]
    assert a == {"code": 5175, "power": 565000, "treasure": False, "raid": 595000, "skills": [7, 7, 10], "options": [7001005, 7000801],
                 "cube": [1000303, 12], "arena_cube": None, "look": 0}
    assert (old["skills"], old["options"], old["cube"], old["arena_cube"]) == ([1, 1, 1], [], None, None)  # tiện ích 1.1
    assert oldest == {"code": 5066, "power": 500000, "treasure": True, "raid": 500000, "skills": None, "options": [], "cube": None, "arena_cube": None, "look": 0}


@pytest.mark.parametrize("name", ["decks", "foes"])
def test_saved_entries_round_trip(web, name):  # noqa: F811
    assert web.get(f"/api/saved/{name}").json() is None
    assert web.post(f"/api/saved/{name}", json={"a": [1, None]}).json() == {"ok": True}
    assert web.get(f"/api/saved/{name}").json() == {"a": [1, None]}
    assert web.post(f"/api/saved/{name}", json={"a": "x" * 70000}).status_code == 422
    assert web.get(f"/api/saved/{name}").json() == {"a": [1, None]}


def test_only_known_entries_can_be_saved(web):  # noqa: F811
    assert web.post("/api/saved/settings", json={}).status_code == 404 and web.get("/api/saved/settings").status_code == 404


def notice(start, days=6, **extra):
    return {"id": "9", "kind": "union", "start": start.isoformat(), "end": (start + timedelta(days=days)).isoformat(),
            "image": "https://sg-cdn.blablalink.com/x.jpg", "elements": [5, 4, 3, 2, 1], **extra}


def announce(web, *raids):  # noqa: F811
    web.store.put("public", {**web.store.public(), "raids": list(raids)})


def test_phase_follows_the_announcement_then_the_game(web, clock):  # noqa: F811
    web.post("/api/union", json=union())
    u = web.get("/api/union").json()
    assert u["phase"] == "ended" and u["notice"] is None and u["now"]["bosses"][0]["name"] == "Boss 2"
    announce(web, notice(NOW - timedelta(days=30)), notice(NOW, kind="solo"), notice(NOW + timedelta(days=5)))
    u = web.get("/api/union").json()
    assert u["phase"] == "prep" and u["notice"]["image"].endswith("x.jpg") and u["live"] is False
    assert [(b["e"], b["big"]) for b in u["now"]["bosses"]] == [(5, False), (4, False), (3, True), (2, False), (1, True)]
    clock["now"] = NOW + timedelta(days=6)  # mùa đã mở mà tiện ích chưa đọc lại
    u = web.get("/api/union").json()
    assert u["phase"] == "live" and u["live"] is False
    web.post("/api/union", json=union(live=live(clock["now"])))
    u = web.get("/api/union").json()
    assert u["phase"] == "live" and u["live"] is True and u["notice"] is None and u["now"]["bosses"][0]["max"] == 349
    clock["now"] = NOW + timedelta(days=30)
    assert web.get("/api/union").json()["phase"] == "ended"


def test_unread_announcement_falls_back_to_last_season(web):  # noqa: F811
    web.post("/api/union", json=union())
    announce(web, notice(NOW + timedelta(days=5), elements=None))
    u = web.get("/api/union").json()
    assert u["phase"] == "prep" and [b["e"] for b in u["now"]["bosses"]] == [2, 1, 4, 5, 3] and u["now"]["guess"] is True
    announce(web, notice(NOW + timedelta(days=5)))
    assert web.get("/api/union").json()["now"]["guess"] is False


def test_runs_carry_level_and_boss_and_the_owner_is_known(web):  # noqa: F811
    web.post("/api/snapshot", json=snap())
    web.post("/api/union", json=union())
    u = web.get("/api/union").json()
    assert (u["runs"][0]["l"], u["runs"][0]["b"]) == (3, "Boss 3") and u["known"] == ["Boss 1", "Boss 2", "Boss 3", "Boss 4", "Boss 5"]
    assert u["me"] == snap()["uid"].split("-")[-1]


def test_bosses_can_be_picked_until_the_next_announcement(web):  # noqa: F811
    web.post("/api/union", json=union())
    mine = [{"e": e, "name": "Tự chọn" if e == 1 else ""} for e in (1, 2, 3, 4, 5)]
    u = web.post("/api/raid", json={"bosses": mine}).json()
    assert [b["e"] for b in u["now"]["bosses"]] == [1, 2, 3, 4, 5] and u["now"]["bosses"][0]["name"] == "Tự chọn"
    announce(web, notice(NOW + timedelta(days=5)))
    assert [b["e"] for b in web.get("/api/union").json()["now"]["bosses"]] == [5, 4, 3, 2, 1]


@pytest.mark.parametrize("bad", [{}, {"bosses": 5}, {"bosses": [{"e": 1}] * 5}, {"bosses": [{"e": "x"}]}, {"bosses": [1, 2, 3, 4, 5]}])
def test_broken_boss_picks_are_refused(web, bad):  # noqa: F811
    web.post("/api/union", json=union())
    assert web.post("/api/raid", json=bad).status_code == 422
    web.post("/api/union", json=union(live=live(NOW)))
    good = {"bosses": [{"e": e, "name": ""} for e in range(1, 6)]}
    assert web.post("/api/raid", json=good).status_code == 422  # đang trong mùa


def test_boss_picks_need_union_data(web):  # noqa: F811
    assert web.post("/api/raid", json={"bosses": [{"e": e, "name": ""} for e in range(1, 6)]}).status_code == 422


def test_a_boss_keeps_one_name_across_elements():
    assert [a._boss({"name": n}) for n in ("Mace D.M.T.R.", "Rebuild Vulcan R Z.E.U.S.", "Ultra Z.E.U.S.", "Kraken", "Material H Z.E.U.S.")] == [
        "Mace", "Rebuild Vulcan R", "Ultra", "Kraken", "Material H"]


def test_each_member_keeps_the_costume_they_wear(web):  # noqa: F811
    """Skin theo từng người: từ danh sách nhân vật, người để riêng tư thì từ đội raid gần nhất. Bản tiện ích cũ không gửi skin vẫn đọc được."""
    skins = {c["id"]: (n["name_code"], c["costume_index"]) for n in a._bundled("nikke_list.json") for c in n.get("costumes") or []}
    skin, (code, look) = next(iter(skins.items()))
    tid = next(m["id"] for m in a._bundled("nikke_ids.json") if m["name_code"] == code)
    wear = lambda costume: [[tid, 5, costume], *TEAM[1:]]  # noqa: E731
    body = union(members=[{"id": "1", "name": "An", "sync": 702, "chars": [[code, 9, skin], [5175, 8, 0]]},
                          {"id": "2", "name": "Bình", "sync": 600, "chars": None}, {"id": "3", "name": "Chi", "sync": 500, "chars": [[code, 7]]}])
    body["seasons"][0]["runs"] = [{**hit("2"), "t": wear(0)}]
    body["seasons"][1]["runs"] = [{**hit("2"), "t": wear(skin)}, {**hit("1"), "t": wear(987654)}]
    assert web.post("/api/union", json=body).status_code == 200
    u = web.get("/api/union").json()
    assert [m["looks"] for m in u["members"]] == [{str(code): look}, {str(code): look}, {}]
    assert u["members"][0]["chars"] == {str(code): 9, "5175": 8}
    assert [r["looks"][0] for r in u["runs"]] == [0, look, 0]  # mã skin lạ thì dùng hình gốc
    assert all(len(c) == 2 for r in u["runs"] for c in r["team"])


def test_own_roster_keeps_the_costume(web):  # noqa: F811
    n = next(n for n in a._bundled("nikke_list.json") if n.get("costumes"))
    row = [n["name_code"], 5, 0, 5, 1, 1, 1, [], 0, 0, 0, 0]
    for tail, want in (([n["costumes"][0]["id"]], n["costumes"][0]["costume_index"]), ([], 0)):
        web.post("/api/snapshot", json={**snap(), "characters": [row + tail]})
        assert web.get("/api/pvp").json()["roster"][0]["look"] == want
