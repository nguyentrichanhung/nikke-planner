import json
from pathlib import Path

from server import arena

DATA = Path(__file__).parent.parent / "server" / "data"
LIST, IDS = (json.loads((DATA / f).read_text(encoding="utf-8")) for f in ("nikke_list.json", "nikke_ids.json"))
CHARS, TEMPLATES = (json.loads((DATA / "arena" / f).read_text(encoding="utf-8")) for f in ("characters.json", "templates.json"))


def test_every_template_character_has_a_game_code():
    a = arena.build(CHARS, TEMPLATES, LIST)
    assert a["missing"] == []
    assert all(i in a["chars"] for t in a["templates"] for i in t["required"] + sum(t["flex"], []))
    assert all(len(t["required"]) + len(t["flex"]) == 5 for t in a["templates"])
    codes = [c["code"] for i, c in a["chars"].items() if not i.endswith("-treasure")]
    assert len(codes) == len(set(codes))


def test_raid_ids_point_to_one_character():
    p, n = arena.tid_prefixes(IDS), arena.names(LIST)
    assert len({(m["id"] // 100, m["name_code"]) for m in IDS}) == len(p)
    assert n[p["4019"]]["name"]  # tid 401911 trong một lượt raid thật


def test_template_with_unknown_required_character_is_reported():
    try:
        arena.build(CHARS, [{**TEMPLATES[0], "required": ["khong-co"]}], LIST)
    except ValueError as e:
        assert "khong-co" in str(e)
    else:
        raise AssertionError("phải báo lỗi")
