"""Bài công bố boss: ngày trong chữ, hệ khắc từ màu biểu tượng trong ảnh thật (đã thu nhỏ)."""
import json
from pathlib import Path

import pytest

from server import raid

DIR = Path(__file__).parent / "fixtures" / "raid"
POSTS = json.loads((DIR / "posts.json").read_text(encoding="utf-8"))


def image(name):
    if not (DIR / name).exists():
        pytest.skip("ảnh của game không kèm trong repo")
    return (DIR / name).read_bytes()


@pytest.mark.parametrize("name, elements", [("union46.jpg", [4, 2, 3, 5, 1]), ("union47.jpg", [2, 1, 4, 5, 3])])
def test_union_image_gives_the_bosses_in_order(name, elements):
    assert raid.union_elements(image(name)) == elements


@pytest.mark.parametrize("name, element", [("solo44.jpg", 5), ("solo41.jpg", 1)])
def test_solo_image_gives_the_boss_element(name, element):
    assert raid.solo_element(image(name)) == element


def test_unreadable_image_gives_nothing():
    from io import BytesIO

    from PIL import Image
    out = BytesIO()
    Image.new("RGB", (900, 1200), "white").save(out, "PNG")
    assert raid.union_elements(out.getvalue()) is None and raid.solo_element(out.getvalue()) is None


def test_real_posts_give_every_season():
    found = raid.parse(POSTS)
    assert [(r["kind"], r["start"][:16], r["end"][:16], r.get("boss")) for r in found] == [
        ("union", "2026-09-04T05:00", "2026-09-10T04:59", None), ("solo", "2026-09-24T12:00", "2026-10-01T04:59", "Liberalio Body"),
        ("union", "2026-10-09T05:00", "2026-10-15T04:59", None), ("solo", "2026-10-15T12:00", "2026-10-22T04:59", "Altruia"),
        ("union", "2026-10-30T05:00", "2026-11-05T04:59", None), ("solo", "2026-11-12T12:00", "2026-11-19T04:59", "Goddess of Victory"),
        ("union", "2026-12-04T05:00", "2026-12-10T04:59", None), ("solo", "2026-12-04T17:00", "2026-12-17T04:59", "Nostalgia")]
    assert all(r["image"].startswith("https://sg-cdn.blablalink.com/standalonesite/ugc/public/image/") and "?" not in r["image"] for r in found)


def test_new_year_is_not_a_year_off():
    post = {"post_uuid": "1", "title": "【Union Raid Enemy List】", "created_on": "1798160400",  # 25/12/2026
            "content": "Union Raid begins on 1 Jan! 📅 1 Jan, 05:00 – 7 Jan, 04:59 (UTC+9)"}
    r = raid.parse([post])[0]
    assert (r["start"][:16], r["end"][:16], r["image"]) == ("2027-01-01T05:00", "2027-01-07T04:59", None)


def test_posts_that_only_mention_the_raid_are_ignored():
    assert raid.parse([{"post_uuid": "1", "title": "Union Raid begins soon", "created_on": "1798160400", "content": "4 Jan, 05:00 – 9 Jan, 04:59"},
                       {"post_uuid": "2", "title": "【Union Raid Enemy List】", "created_on": "1798160400", "content": "no dates"}]) == []


def test_scan_keeps_what_was_read_and_survives_a_broken_image(monkeypatch):
    monkeypatch.setattr(raid, "_image", lambda url: image("union47.jpg"))
    last = [p for p in POSTS if "Union" in p["title"]][-1:]
    first = raid.scan(last, [])
    assert first[0]["elements"] == [2, 1, 4, 5, 3]
    monkeypatch.setattr(raid, "_image", lambda url: 1 / 0)
    assert raid.scan(last, first) == first  # đã đọc rồi thì không tải lại
    broken = raid.scan(last, [])
    assert broken[0]["elements"] is None and broken[0]["image"]  # vẫn báo ngày và ảnh để tự chọn hệ
    monkeypatch.setattr(raid, "_image", lambda url: image("union47.jpg"))
    assert raid.scan([], broken)[0]["elements"] == [2, 1, 4, 5, 3]  # lần sau đọc lại ảnh chưa đọc được
