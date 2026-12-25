"""Bảng boss: ghép danh sách chính thức với bảng game."""
import pytest

from server import bosses as b


def row(name, mid, e, season, order=1, type=19, start=100):
    return {"type": type, "difficulty_type": "Hard" if type == 19 else "Common", "preset_group_id": 10000 + season, "wave_order": order,
            "wave_name": {"en": name}, "bosses": [{"id": mid, "element_id": [e * 100000 + 1]}], "season_start_ts": start + season}


def wave(mid, close=0, mid_=0, far=0):
    return {"stage_id": "1", "close_monster_count": str(close), "mid_monster_count": str(mid_), "far_monster_count": str(far),
            "wave_data/0/wave_monster_list/0/wave_monster_id": str(mid), "wave_data/0/wave_monster_list/1/wave_monster_id": "0"}


MONSTERS = [{"Id": str(i), "MonsterModelId": f"m{i % 10}"} for i in (11, 12, 13, 14, 15)] + [{"Id": str(2 ** 32 + 5), "MonsterModelId": "m1"}]
MODELS = [{"Id": "m1", "MonPrefab": "abc001_zeus"}, {"Id": "m2", "MonPrefab": "xyz002"}, {"Id": "m3", "MonPrefab": "c3"}, {"Id": "m4", "MonPrefab": "c4"}, {"Id": "m5", "MonPrefab": "c5"}]
PARTS = [{"MonsterModelId": "m1", "IsMainPart": "1", "IsPartsDamageAble": "1"}, {"MonsterModelId": "m2", "IsMainPart": "0", "IsPartsDamageAble": "1"}]
FIVE = [row(n, 11 + i, e, 48, i + 1) for i, (n, e) in enumerate([("Mace", 1), ("Kraken", 2), ("C", 3), ("D", 4), ("E", 5)])]


def test_joins_name_picture_distance_and_parts():
    t = b.table(FIVE, MONSTERS, MODELS, PARTS, [wave(5, far=1)], {})  # mã 5 là 2^32 + 5 bị tràn số
    assert t["info"]["Mace"] == {"img": "abc001_zeus", "parts": False, "band": "far"}
    assert t["info"]["Kraken"] == {"img": "xyz002", "parts": True, "band": None}
    assert t["union"] == {"48": [[1, "Mace"], [2, "Kraken"], [3, "C"], [4, "D"], [5, "E"]]}


def test_unknown_values_keep_what_was_known_before():
    t = b.table(FIVE, [], [], [], [], {"Mace": {"img": "old", "parts": True, "band": "mid"}, "Gone": {"img": "g", "parts": False, "band": None}})
    assert t["info"]["Mace"] == {"img": "old", "parts": True, "band": "mid"} and "Gone" in t["info"]


def test_latest_solo_boss_and_half_listed_season():
    t = b.table([*FIVE, row("Old", 11, 1, 43, type=21), row("New", 12, 5, 44, type=21), row("X", 11, 1, 49)], MONSTERS, MODELS, PARTS, [], {})
    assert t["solo"][-1] == {"season": 44, "boss": "New", "e": 5, "start": 144}
    assert [x["boss"] for x in t["solo"]] == ["Old", "New"]
    assert "49" not in t["union"]  # mới liệt kê một boss thì chưa dùng


def test_changed_listing_is_an_error():
    with pytest.raises(ValueError):
        b.table([], [], [], [], [], {})


def test_rebuild_falls_back_to_the_original():
    info = {"Stout": {"band": "mid"}}
    assert b.find(info, "Rebuild Stout") == {"band": "mid"} and b.find(info, "Nobody") == {} and b.find(info, None) == {}


def test_numeric_name_becomes_the_boss_with_the_same_model():
    t = b.table([*FIVE, row("98108", 11, 3, 5, type=21), row("77", 99, 3, 6, type=21)], MONSTERS, MODELS, PARTS, [], {"98108": {"img": "abc001", "parts": True, "band": "far"}})
    assert [x["boss"] for x in t["solo"]] == ["Mace", "Boss 6"] and "98108" not in t["info"]
