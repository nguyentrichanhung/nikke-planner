import json
from datetime import date
from pathlib import Path

import pytest

from server import sources as s
from server.forecast import COST, Event

FX = Path(__file__).parent / "fixtures"
POSTS = json.loads((FX / "official.json").read_text(encoding="utf-8"))
CAL = json.loads((FX / "calendar.json").read_text(encoding="utf-8"))["data"]
d = date


def test_real_announcements_give_the_nine_story_events():
    got = [(e.start, e.end) for e in s.parse_events(POSTS) if e.start >= d(2026, 7, 1)]
    assert got == [
        (d(2026, 7, 2), d(2026, 7, 22)), (d(2026, 7, 23), d(2026, 8, 12)), (d(2026, 8, 13), d(2026, 9, 9)),
        (d(2026, 9, 3), d(2026, 9, 16)), (d(2026, 9, 17), d(2026, 10, 7)), (d(2026, 10, 8), d(2026, 10, 28)),
        (d(2026, 10, 29), d(2026, 11, 18)), (d(2026, 11, 19), d(2026, 12, 2)), (d(2026, 12, 3), d(2026, 12, 30))]
    names = [e.name for e in s.parse_events(POSTS)]
    assert "GREAT VILLAIN UNION" in names and "PERSONA ON FRONTLINE" in names and "MARIA-n" in names


def post(title, body, day, uuid="1"):
    from datetime import datetime, timezone
    return {"post_uuid": uuid, "title": title, "content": f"<p>{body}</p>",
            "created_on": int(datetime(*day, 3, tzinfo=timezone.utc).timestamp())}


@pytest.mark.parametrize("text,start,end", [
    ("Event Period: 7/2 (After Maintenance) ~ 7/23 04:59 (UTC+9)", d(2026, 7, 2), d(2026, 7, 22)),
    ("Event Period ~ 7/23 04:59 (UTC+9)", d(2026, 7, 6), d(2026, 7, 22)),
    ("Event Period: Until 23 Jul, 23:59 (UTC+9)", d(2026, 7, 6), d(2026, 7, 23)),
    ("Event\xa0Period 2 Jul (After Maintenance) – 23 Jul, 04:59 (UTC+9)", d(2026, 7, 2), d(2026, 7, 22))])
def test_every_date_style(text, start, end):
    assert s.parse_events([post("NEW THING Story Event is ongoing", text, (2026, 7, 6))]) == [
        Event("NEW THING", start, end)]


def test_event_across_new_year():
    p = post("【SNOW DAY】", "Event Period 31 Dec (After Maintenance) – 21 Jan, 04:59 (UTC+9)", (2026, 12, 28))
    assert s.parse_events([p]) == [Event("SNOW DAY", d(2026, 12, 31), d(2027, 1, 20))]


def test_changed_end_date_replaces_the_old_one():
    a = post("【SNOW DAY】", "Event Period 1 Jul (After Maintenance) – 15 Jul, 04:59 (UTC+9)", (2026, 6, 28))
    b = post("SNOW DAY Story Event is ongoing", "Event Period Until 22 Jul, 04:59 (UTC+9)", (2026, 7, 3))
    assert s.parse_events([b, a]) == [Event("SNOW DAY", d(2026, 7, 1), d(2026, 7, 21))]


def test_costumes_minigames_and_contests_are_not_events():
    body = "Event Period 3 Dec (After Maintenance) – 31 Dec, 04:59 (UTC+9)"
    for title in ("【Limited Costume Introduction】", "【Mini Game: MECHA PATROL DRIFT】", "【NIKKE Creators Contest】",
                  "【A.C.P.U.! HO HO HOLD IT! PV Commemoration Giveaway】"):
        assert s.parse_events([post(title, body, (2026, 12, 1))]) == []


def test_calendar_event_merges_with_its_announcement():
    cal = s.parse_calendar(CAL)
    assert [(e.start, e.end) for e in cal] == [(d(2026, 12, 3), d(2026, 12, 30))]
    both = s.merge(s.parse_events(POSTS), cal)
    assert len(both) == len(s.parse_events(POSTS)) and both[-1].name == "A.C.P.U.! HO HO HOLD IT!"


def test_gifts():
    gifts = s.parse_gifts(POSTS)
    comp = next(g for g in gifts if g["kind"] == "bù")
    assert comp["boxes"] == {r: {"24": 2} for r in ("credit", "data", "dust")}
    codes = {c for g in gifts for c in g.get("codes", [])}
    assert {"NIKKENOWAND4EVER", "TOTHEFRONTLINE", "UNBREAKABLEMEMORIES"} <= codes
    assert next(g for g in gifts if "NIKKENOWAND4EVER" in g.get("codes", []))["until"] == "2026-11-30"
    login = s.parse_logins(CAL)
    assert login[0]["until"] == "2027-01-04" and login[0]["rewards"]


def test_shop_items():
    items = [{"exchange_commodity_id": str(i), "commodity_name": n, "commodity_price": 999} for i, n in enumerate(
        ["[Global] Core Dust Case (1H) ×3", "[Global] Credit Case (1H) x9", "[Global] Gem ×30",
         "[Global] Battle Data Set Case (1H) ×6"])]
    got = s.parse_shop({"commodity_list": items})
    assert [g["boxes"] for g in got] == [{"dust": {"1": 3}}, {"credit": {"1": 9}}, {"data": {"1": 6}}]


KNOWN = {"events": [Event("CŨ", d(2026, 12, 3), d(2026, 12, 30))], "gifts": [{"id": "x"}], "news": [{"id": "n"}],
         "fetched_at": None}


def test_broken_sources_keep_what_is_known(monkeypatch):
    def boom(*a, **k):
        raise OSError("mạng hỏng")
    monkeypatch.setattr(s, "_call", boom)
    r = s.fetch_all(KNOWN)
    assert r["events"] == KNOWN["events"] and r["gifts"] == KNOWN["gifts"] and r["news"] == KNOWN["news"]
    assert len(r["errors"]) == 4 and r["fetched_at"] is None


def test_changed_api_shape_is_an_error_not_an_empty_result(monkeypatch):
    monkeypatch.setattr(s, "_call", lambda *a, **k: {"code": 0, "data": None})
    r = s.fetch_all(KNOWN)
    assert r["events"] == KNOWN["events"] and len(r["errors"]) == 4


def test_check_tables_names_the_level_that_differs(monkeypatch):
    good = "Level,Gold,CharacterExp,CharacterExp2\n" + "".join(f"{k},{a},{b},{c}\n" for k, (a, b, c) in COST.items())
    bad = good.replace("\n700,", "\n700,1", 1)
    monkeypatch.setattr(s, "_get", lambda url: good if "SkyX" in url else bad)
    monkeypatch.setattr(s, "official_cap", lambda: 1400)
    warnings = s.check_tables()
    assert len(warnings) == 1 and "700" in warnings[0]
    monkeypatch.setattr(s, "_get", lambda url: good)
    assert s.check_tables() == []
    monkeypatch.setattr(s, "official_cap", lambda: 1500)
    assert "1500" in s.check_tables()[0]


def test_a_pinned_old_post_does_not_stop_the_crawl(monkeypatch):
    new = post("tin", "x", (2026, 12, 24), "a")
    pinned = post("ghim", "x", (2026, 1, 1), "b")
    older = post("SNOW DAY Story Event is ongoing", "Event Period Until 31 Dec, 04:59 (UTC+9)", (2026, 12, 10), "c")
    ancient = post("cũ", "x", (2026, 2, 1), "d")
    pages = {"": ([new, pinned], "p2"), "p2": ([older], "p3"), "p3": ([ancient], "p4")}
    asked = []

    def call(method, body):
        cursor = body["next_page_cursor"]
        asked.append(cursor)
        posts, after = pages[cursor]
        return {"code": 0, "data": {"list": posts, "page_info": {"is_finish": False, "next_page_cursor": after}}}
    monkeypatch.setattr(s, "_call", call)
    assert [p["post_uuid"] for p in s._official_posts(d(2026, 12, 1))] == ["a", "b", "c", "d"]
    assert asked == ["", "p2", "p3"]


# --- Lỗi do bản review độc lập tìm ra ---

def test_replaying_real_posts_crawl_by_crawl_keeps_start_dates():
    """Bài "Until …" không ghi ngày bắt đầu; cào nhiều lượt cũng không được làm event đổi ngày bắt đầu."""
    from datetime import timedelta
    want = {e.name: (e.start, e.end) for e in s.parse_events(POSTS)}
    days = sorted({s._posted(p) for p in POSTS})
    known, day = [], days[0]
    while day <= days[-1]:
        window = [p for p in POSTS if day - timedelta(days=7) <= s._posted(p) <= day]
        known = s.merge(known, s.parse_events(window))
        day += timedelta(days=1)
    assert {e.name: (e.start, e.end) for e in known} == want


def test_different_events_sharing_a_start_or_end_day_stay_apart():
    a = post("【SNOW DAY】", "Event Period 3 Dec (After Maintenance) – 31 Dec, 23:59 (UTC+9)", (2026, 12, 1))
    b = post("【NEW YEAR SHRINE】", "Event Period 17 Dec (After Maintenance) – 31 Dec, 23:59 (UTC+9)", (2026, 12, 15))
    c = post("【LONG NIGHT】", "Event Period 17 Dec (After Maintenance) – 7 Jan, 23:59 (UTC+9)", (2026, 12, 15))
    assert [(e.name, e.start.day, e.end.day) for e in s.parse_events([a, b, c])] == [
        ("SNOW DAY", 3, 31), ("NEW YEAR SHRINE", 17, 31), ("LONG NIGHT", 17, 7)]


@pytest.mark.parametrize("text,start,end", [
    ("Event Period: 2027/01/01 – 2027/01/20 23:59 (UTC+9)", d(2027, 1, 1), d(2027, 1, 20)),
    ("Event Period 31 Dec, 2026 (After Maintenance) – 21 Jan, 2027, at 04:59 (UTC+9)", d(2026, 12, 31), d(2027, 1, 20))])
def test_dates_with_a_year(text, start, end):
    assert s.parse_events([post("【SNOW DAY】", text, (2026, 12, 28))]) == [Event("SNOW DAY", start, end)]


def test_one_unreadable_post_does_not_block_the_rest():
    bad = post("【NIKKE Contest】", "Event Period: 31/45 – 99/99 Redemption Period 77/88", (2026, 12, 28), "bad")
    good = post("【SNOW DAY】", "Event Period 31 Dec – 21 Jan, 04:59 (UTC+9)", (2026, 12, 28), "good")
    assert [e.name for e in s.parse_events([bad, good])] == ["SNOW DAY"]
    assert s.parse_gifts([bad, good]) == []


def test_other_capitalised_notices_are_not_story_events():
    body = "Event Period 31 Dec (After Maintenance) – 21 Jan, 04:59 (UTC+9)"
    for title in ("【SOLO RAID】", "【NEW YEAR LOGIN EVENT】", "【UNION RAID】", "【CO-OP BATTLE】"):
        assert s.parse_events([post(title, body, (2026, 12, 28))]) == [], title


def test_renamed_shop_items_are_an_error_not_a_silent_loss():
    with pytest.raises(ValueError):
        s.parse_shop({"list": [{"commodity_name": "Something new", "exchange_commodity_id": "1", "commodity_price": 1}]})


def test_until_post_of_another_event_is_not_swallowed():
    """Event chỉ biết qua bài "Until …" vẫn là event riêng dù hết cùng ngày với event đã chạy từ lâu."""
    a = post("【SNOW DAY】", "Event Period 3 Dec (After Maintenance) – 31 Dec, 23:59 (UTC+9)", (2026, 12, 1))
    b = post("【NEW YEAR SHRINE】", "Event Period Until 31 Dec, 23:59 (UTC+9)", (2026, 12, 17))
    assert [(e.name, e.start.day, e.sure) for e in s.parse_events([a, b])] == [("SNOW DAY", 3, True), ("NEW YEAR SHRINE", 17, False)]


def test_board_lists_every_running_event_with_its_post():
    out = {"events": [], "raids": [], "gifts": [], "board": s.parse_board(POSTS)}
    out["events"] = [{"name": e.name, "start": e.start.isoformat(), "end": e.end.isoformat(), "sure": e.sure} for e in s.merge(s.parse_events(POSTS), s.parse_calendar(CAL))]
    rows = s.board(out, d(2026, 12, 4))
    story = [r for r in rows if r["kind"] == "Cốt truyện"]
    assert [(r["name"], r["end"]) for r in story] == [("A.C.P.U.! HO HO HOLD IT!", "2026-12-30")] and story[0]["url"].startswith(s.POST_URL)
    assert all(r["end"] >= "2026-12-04" for r in rows) and [r["end"] for r in rows] == sorted(r["end"] for r in rows)


def test_board_reads_names_and_keeps_the_known_start():
    pick = "SSR Nikke [Sky] is coming soon! Pick Up Recruitment Period 5 Nov, 05:00 – 26 Nov, 04:59 (UTC+9)"
    first = s.parse_board([post("【Pick Up Recruitment Notice】", pick, (2026, 10, 24), "a"),
                           post("【Co-Op Battle Start Notice】", "The enemy for this Co-Op battle is [Kraken]. Event Period Until 20 Dec, 23:59 (UTC+9)", (2026, 12, 18), "b"),
                           post("【Mini Game: MECHA DRIFT】", "Event Period 3 Dec (After Maintenance) – 31 Dec, 04:59 (UTC+9)", (2026, 12, 2), "c")])
    assert [(b["kind"], b["name"], b["start"], b["end"]) for b in first] == [
        ("Tuyển Nikke", "Sky", "2026-11-05", "2026-11-25"), ("Mini game", "MECHA DRIFT", "2026-12-03", "2026-12-30"), ("Co-op", "Kraken", None, "2026-12-20")]
    later = s.parse_board([post("【Pick Up Recruitment Notice】", "SSR Nikke [Sky] Pick Up recruitment begins! Pick Up Period Until 26 Nov, 04:59 (UTC+9)", (2026, 11, 5), "z"),
                           post("【Co-Op Battle Start Notice】", "battle is [Kraken]. Event Period Until 7 Feb, 23:59 (UTC+9)", (2027, 2, 5), "y")], first)
    sky, kraken = (next(b for b in later if b["name"] == n) for n in ("Sky", "Kraken"))
    assert sky["start"] == "2026-11-05" and sky["url"].endswith("=z")
    assert kraken["start"] is None and kraken["end"] == "2027-02-07"


def test_board_keeps_the_wide_cover_picture():
    tall, wide = "https://x/a.jpg?height=8000&width=2000", "https://x/b.jpg?height=1080&width=1920"
    a = {**post("【Mini Game: DRIFT】", "Event Period 3 Dec – 31 Dec, 04:59 (UTC+9)", (2026, 12, 2), "a"), "pic_urls": [tall, wide]}
    b = post("【Mini Game: DRIFT】", "Event Period Until 31 Dec, 04:59 (UTC+9)", (2026, 12, 9), "b")
    assert [(r["img"], r["url"][-2:]) for r in s.parse_board([a, b])] == [(wide, "=b")]


def test_story_event_takes_its_banner_from_the_calendar():
    """Lịch gọi sự kiện A.C.P.U. bằng tên khác, chỉ mã banner là khớp tên trong bài thông báo."""
    cal = {"version_event": {"items": [{"name": "No Caller ID", "banner": "EVENT_BANNER_ACPUHOHOHOLDIT", "type": "FieldHubEvent", "start_time": "1796266800", "end_time": "1798660799"}]}}
    known = [r for r in s.parse_board(POSTS) if "A.C.P.U" in r["name"]]
    other = {**known[0], "id": "Cốt truyện:ban", "name": "Ban"}  # tên ngắn nằm lọt trong mã banner của event khác
    a, b = s.calendar_board(cal, [known[0], other])
    assert known[0]["img"] is None and a["img"].endswith(".webp") and b["img"] is None


def test_calendar_only_items_have_no_link():
    cal = {"version_event": {"items": [{"name": "Daily Login Event", "banner": "EVENT_BANNER_LOGIN_X", "start_time": "1796673600", "end_time": "1799092799"}]},
           "character_gacha": {"items": [{"start_time": "1796846400", "end_time": "1798729199", "characters": [{"name": "Sky"}]}]}}
    known = s.parse_board([post("【Pick Up Recruitment Notice】", "SSR Nikke [Sky] Pick Up Period Until 1 Jan, 23:59 (UTC+9)", (2026, 11, 28), "a")])
    rows = {b["name"]: b for b in s.calendar_board(cal, known)}
    assert rows["Daily Login Event"]["img"].startswith(s.CDN) and rows["Daily Login Event"]["url"] is None and rows["Sky"]["url"].endswith("=a") and rows["Sky"]["start"] == "2026-12-10"
