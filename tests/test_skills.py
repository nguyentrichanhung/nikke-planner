"""Bảng skill chính thức: đường dẫn băm, dựng bảng, và giữ bản cũ khi nguồn hỏng."""
import json
from pathlib import Path

import pytest
from test_app import clock, web  # noqa: F401  (fixture dùng chung)

from server import skills

OFFICIAL = Path(__file__).parent / "fixtures" / "official"
BUNDLED = json.loads((Path(__file__).parent.parent / "server" / "data" / "skills.json").read_text(encoding="utf-8"))


def test_hashed_paths_match_urls_seen_on_the_site():
    assert skills.cdn_path("roledata/16-v2-en.json") == "pg-11/c8cc79fb04fb057ff8f8fa178cf7043a.json"


def fake_get(missing=()):
    def get(path):
        name = path.rsplit("/", 1)[-1]
        if name == "favorite_rare_map.json" and name not in missing:
            return {"SSR": [201401]}
        if name in missing:
            raise OSError("mạng")
        return json.loads((OFFICIAL / name).read_text(encoding="utf-8"))
    return get


def test_table_has_weapon_stats_and_level_ten_text(monkeypatch):
    monkeypatch.setattr(skills, "_get", fake_get())
    table = skills.download([401, 170], {})
    assert len(table) == 2 and all(c == BUNDLED[k] for k, c in table.items())
    privaty = table["5007"]
    assert privaty["treasure"] and len(privaty["skills"]) == 3 and "{" not in "".join(privaty["skills"]) and privaty["gun"]["type"] == "AR"


def test_one_unreachable_character_keeps_the_old_entry(monkeypatch):
    monkeypatch.setattr(skills, "_get", fake_get(missing=("401-v2-en.json",)))
    old = {"5185": {"code": 5185, "name": "Cũ"}}
    assert skills.download([16, 401], old)["5185"]["name"] == "Cũ"
    monkeypatch.setattr(skills, "_get", fake_get(missing=("favorite_201401.json",)))
    assert skills.download([170], {"5007": {"name": "Cũ", "treasure": 1}})["5007"]["name"] == "Cũ"  # đừng để mất skill Treasure
    monkeypatch.setattr(skills, "_get", fake_get(missing=("401-v2-en.json", "16-v2-en.json", "favorite_rare_map.json")))
    with pytest.raises(OSError):
        skills.download([16, 401], old)


def test_page_gets_skills(web, monkeypatch):  # noqa: F811
    r = web.get("/api/skills").json()
    picks = web.get("/api/pvp").json()["picks"]["arena"]
    assert len(r["skills"]) > 200 and all(str(c) in r["skills"] for b in picks["bands"].values() for c in b)
    monkeypatch.setattr(skills, "download", lambda ids, old: 1 / 0)
    web.store.refresh_skills()
    r = web.get("/api/skills").json()
    assert len(r["skills"]) > 200 and "skill" in r["error"]


def test_cubes_have_fifteen_levels_and_the_second_skill_comes_later(web):  # noqa: F811
    cubes = web.get("/api/skills").json()["cubes"]
    assert len(cubes) == 18 and all(len(c["levels"]) == 15 for c in cubes.values())
    assert all(c["img"].endswith(".webp") for c in cubes.values())
    first, last = cubes["1000303"]["levels"][0], cubes["1000303"]["levels"][14]
    assert "Reload Speed ▲ 14.84%" in first[0] and first[1] == "" and "Reload Speed ▲ 29.69%" in last[0] and "19.09%" in last[1]
