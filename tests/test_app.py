import json
import sqlite3
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from server import app as a
from server.forecast import Event

HOME = {"base_url": "http://127.0.0.1:8720", "headers": {"origin": "http://127.0.0.1:8720"}}
NOW = datetime(2026, 12, 24, 12, tzinfo=timezone.utc)
ACPU = Event("A.C.P.U.", date(2026, 12, 3), date(2026, 12, 30))


def snap(sync=702, credit=12500000, data=98000000, dust=8400, uid="29080-1", **outpost):
    money = {1000: data, 2000: credit, 3000: dust, 99: 5000}
    return {"uid": uid, "basic": {"basic_info": {"currencies": [{"type": k, "value": str(v)} for k, v in money.items()]}},
            "outpost": {"outpost_info": {"synchro_level": sync, "outpost_battle_level": 725,
                                         "tactic_academy_lesson": 13003, **outpost}}}


@pytest.fixture
def clock(monkeypatch):
    t = {"now": NOW}
    monkeypatch.setattr(a, "now", lambda: t["now"])
    return t


@pytest.fixture
def web(tmp_path, clock):
    app = a.create_app(tmp_path / "t.db", background=False)
    with TestClient(app, **HOME) as c:
        c.store = app.state.store
        yield c


def publish(web, *events, gifts=(), fetched="2026-12-24T00:00:00+00:00"):
    web.store.save_public({"events": list(events), "gifts": list(gifts), "news": [], "errors": [], "fetched_at": fetched})


def test_opens_without_a_password_on_this_machine(web):
    for host in ("127.0.0.1:8720", "localhost:8720", "[::1]:8720", "localhost"):
        assert web.get("/api/state", headers={"host": host, "origin": f"http://{host}"}).status_code == 200


def test_other_websites_cannot_reach_the_server(web):
    # tên miền lạ trỏ về 127.0.0.1 (DNS rebinding), kể cả tên trông giống
    for host in ("evil.example", "evil.example:8720", "127.0.0.1.evil.example:8720", "localhost.evil.example", "192.168.1.5:8720", ""):
        assert web.get("/api/state", headers={"host": host}).status_code == 403
    # trang khác gọi thẳng vào địa chỉ đúng; trang ở cổng khác cũng là trang khác
    for origin in ("https://evil.example", "http://127.0.0.1:9999", "null", "https://127.0.0.1:8720"):
        assert web.post("/api/snapshot", json=snap(), headers={"origin": origin}).status_code == 403
    assert web.get("/api/state").json()["account"] is None
    assert web.get("/api/state").headers["cross-origin-resource-policy"] == "same-origin"


def test_the_extension_may_send_data(web):
    assert web.post("/api/snapshot", json=snap(), headers={"origin": "chrome-extension://abcdefghijklmnop"}).status_code == 200


def test_form_posts_are_refused(web):
    r = web.post("/api/snapshot", content=json.dumps(snap()), headers={"content-type": "text/plain"})
    assert r.status_code == 415


def test_empty_state_before_the_first_snapshot(web):
    s = web.get("/api/state").json()
    assert s["account"] is None and s["forecasts"] is None


def test_snapshot_then_state(web):
    publish(web, ACPU)
    assert web.post("/api/snapshot", json=snap()).json() == {"ok": True, "sync": 702}
    s = web.get("/api/state").json()
    assert s["account"]["sync"] == 702 and s["account"]["stock"] == [12500000, 98000000, 8400]
    f = s["forecasts"]
    assert s["settings"]["goal"] == 750
    assert (f["outpost_only"]["days"], f["announced"]["days"]) == (298, 221)
    assert f["cadence"]["days"] < 221 and f["cadence"]["per_month"] > f["outpost_only"]["per_month"]
    assert s["advice"]["stage_today"][0]["event"] == "A.C.P.U."


def test_days_left_shrink_while_no_new_snapshot_arrives(web, clock):
    publish(web, ACPU)
    web.post("/api/snapshot", json=snap())
    clock["now"] = NOW + timedelta(days=4)
    assert web.get("/api/state").json()["forecasts"]["announced"]["days"] == 217


@pytest.mark.parametrize("bad", [snap(dust=-9999), snap(sync=0), snap(sync=9999), {"basic": {}, "outpost": {}},
                                 {**snap(), "basic": {"basic_info": {"currencies": []}}}])
def test_hidden_or_broken_data_is_refused_and_not_saved(web, bad):
    r = web.post("/api/snapshot", json=bad)
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert web.get("/api/state").json()["account"] is None


def test_hidden_data_explains_what_to_do(web):
    assert "ShiftyPad" in web.post("/api/snapshot", json=snap(dust=-9999)).json()["detail"]


def test_new_event_writes_one_change_line(web):
    publish(web, ACPU)
    web.post("/api/snapshot", json=snap())
    new = Event("SNOW DAY", date(2026, 12, 31), date(2027, 1, 20))
    publish(web, ACPU, new)
    publish(web, ACPU, new)
    lines = [c["text"] for c in web.get("/api/state").json()["changes"]]
    assert lines == ["Thêm event SNOW DAY (31/12–20/1): mốc 750 sớm hơn 6 ngày"]
    publish(web, ACPU, Event("SNOW DAY", date(2026, 12, 31), date(2027, 1, 27)))
    lines = [c["text"] for c in web.get("/api/state").json()["changes"]]
    assert len(lines) == 2 and lines[0].startswith("Event SNOW DAY đổi ngày thành 31/12–27/1")


def test_first_crawl_is_not_a_change(web):
    web.post("/api/snapshot", json=snap())
    publish(web, ACPU)
    assert web.get("/api/state").json()["changes"] == []


def test_skipped_event_is_left_out(web):
    publish(web, ACPU)
    web.post("/api/snapshot", json=snap())
    before = web.get("/api/state").json()["forecasts"]["announced"]["days"]
    assert web.post("/api/settings", json={"skip_events": ["A.C.P.U."]}).status_code == 200
    s = web.get("/api/state").json()
    assert s["forecasts"]["announced"]["days"] > before and s["events"][0]["skipped"] is True


def test_settings_validation(web):
    web.post("/api/snapshot", json=snap())
    for bad in ({"goal": 1401}, {"goal": 0}, {"boxes": {"dust": {"5": 1}}}, {"boxes": {"dust": {"1": -1}}},
                {"boxes": {"gem": {"1": 1}}}, {"opts": {"la": True}}, {"goal": "abc"}):
        assert web.post("/api/settings", json=bad).status_code == 422, bad
    assert web.post("/api/settings", json={"goal": 700}).status_code == 200
    assert web.get("/api/state").json()["forecasts"]["announced"]["days"] == 0


def test_boxes_by_size_shorten_the_wait(web):
    web.post("/api/snapshot", json=snap())
    before = web.get("/api/state").json()["forecasts"]["outpost_only"]["days"]
    web.post("/api/settings", json={"boxes": {"dust": {"24": 10, "1": 5}}})
    s = web.get("/api/state").json()
    assert s["account"]["boxes_h"] == [0, 0, 245] and s["forecasts"]["outpost_only"]["days"] < before


GIFTS = [{"id": "shop:abc", "kind": "shop điểm", "title": "Core Dust Case (1H) ×3", "boxes": {"dust": {"1": 3}}, "until": None},
         {"id": "login:x", "kind": "đăng nhập", "title": "Daily", "boxes": {}, "until": "2027-01-04"},
         {"id": "post:old", "kind": "mã", "title": "cũ", "boxes": {}, "codes": ["OLDCODE1"], "until": "2026-11-30"}]


def test_claiming_twice_counts_once(web, clock):
    publish(web, gifts=GIFTS)
    for _ in range(2):
        assert web.post("/api/claim", json={"id": "shop:abc"}).status_code == 200
    s = web.get("/api/state").json()
    assert s["settings"]["boxes"]["dust"]["1"] == 3
    assert [g["claimed"] for g in s["gifts"]] == [True, False]  # mã đã hết hạn không hiện
    clock["now"] = datetime(2027, 1, 2, tzinfo=timezone.utc)  # shop làm mới đầu tháng
    assert web.get("/api/state").json()["gifts"][0]["claimed"] is False


def test_claim_with_typed_amounts(web):
    publish(web, gifts=GIFTS)
    assert web.post("/api/claim", json={"id": "login:x", "boxes": {"credit": {"2": 4}}}).status_code == 200
    assert web.get("/api/state").json()["settings"]["boxes"]["credit"]["2"] == 4
    assert web.post("/api/claim", json={"id": "khong-co"}).status_code == 404


def played(hours, extra_dust=0, boxes=0):
    """Số dư sau `hours` giờ của người chỉ có outpost, không lên level."""
    hr = a.hourly(725, 13003)
    return snap(credit=round(12500000 + hr[0] * hours), data=round(98000000 + hr[1] * hours),
                dust=round(8400 + hr[2] * hours + extra_dust))


def inventory(web, **boxes):
    assert web.post("/api/settings", json={"boxes": boxes}).status_code == 200


def reference(days, start=date(2026, 12, 24)):
    """Thu nhập mô hình ngoài outpost với mọi nguồn miễn phí, là mốc so của phần đo được."""
    acc = a.Account(702, 725, 13003, (12500000, 98000000, 8400))
    hr = a.hourly(725, 13003)
    return [x - h * 24 * days for x, h in zip(a.income(acc, start, days, [], a.DEFAULTS), hr)]


def test_measured_income_needs_seven_days_and_a_box_count(web, clock):
    web.post("/api/snapshot", json=snap())
    clock["now"] = NOW + timedelta(days=9)
    web.post("/api/snapshot", json=played(216))
    assert web.get("/api/state").json()["other"] is None  # chưa nhập hộp thì hộp cũ mở ra trông như thu nhập
    inventory(web)
    web.post("/api/snapshot", json=played(216))
    clock["now"] = NOW + timedelta(days=15)
    web.post("/api/snapshot", json=played(360))
    assert web.get("/api/state").json()["other"] is None  # mới 6 ngày
    clock["now"] = NOW + timedelta(days=19)
    inventory(web)
    web.post("/api/snapshot", json=played(456, extra_dust=3000))
    o = web.get("/api/state").json()["other"]
    want = [-x / 10 for x in reference(10, date(2027, 1, 2))]
    want[2] += 300
    assert o["days"] == 10 and o["per_day"] == pytest.approx(want, abs=1.5)


def test_claiming_a_gift_does_not_start_the_box_count(web, clock):
    publish(web, gifts=GIFTS)
    web.post("/api/claim", json={"id": "shop:abc"})
    web.post("/api/snapshot", json=snap())
    clock["now"] = NOW + timedelta(days=8)
    inventory(web, credit={"24": 40}, data={"24": 40}, dust={"24": 40})
    web.post("/api/snapshot", json=played(192))
    assert web.get("/api/state").json()["other"] is None


def test_stale_box_count_stops_the_measurement(web, clock):
    inventory(web)
    web.post("/api/snapshot", json=snap())
    clock["now"] = NOW + timedelta(days=10)
    web.post("/api/snapshot", json=played(240))
    assert web.get("/api/state").json()["other"] is None  # hộp có thể đã mở mà chưa ghi


def test_boxes_opened_long_before_a_recount_are_not_income(web, clock):
    """Đếm kho ngày 0, mở 80 hộp ngày 3, ngày 45 mới đếm lại: các lần đọc ở giữa mang số hộp cũ nên không làm mốc đầu được."""
    inventory(web, dust={"1": 100})
    for day in range(0, 46, 5):
        clock["now"] = NOW + timedelta(days=day)
        web.post("/api/snapshot", json=played(24 * day, extra_dust=80 * 120 if day >= 3 else 0))
    inventory(web, dust={"1": 20})
    assert web.get("/api/state").json()["other"] is None  # lần đọc cuối vẫn mang số hộp cũ
    web.post("/api/snapshot", json=played(24 * 45, extra_dust=80 * 120))
    assert web.get("/api/state").json()["other"] is None
    clock["now"] = NOW + timedelta(days=54)
    inventory(web, dust={"1": 20})
    web.post("/api/snapshot", json=played(24 * 54, extra_dust=80 * 120))
    o = web.get("/api/state").json()["other"]
    assert o["days"] == 9 and o["per_day"][2] == pytest.approx(-reference(9, date(2027, 2, 7))[2] / 9, abs=1.5)


@pytest.mark.parametrize("first,then", [(14, 23), (23, 14)])  # 23:00 rồi 08:00 giờ Việt Nam, và ngược lại
def test_measurement_uses_hours_not_calendar_days(web, clock, first, then):
    t0 = datetime(2026, 12, 24, first, tzinfo=timezone.utc)
    t1 = datetime(2027, 1, 2, then, tzinfo=timezone.utc)
    clock["now"] = t0
    inventory(web)
    web.post("/api/snapshot", json=snap())
    clock["now"] = t1
    inventory(web)
    hours = (t1 - t0).total_seconds() / 3600
    web.post("/api/snapshot", json=played(hours))
    s = web.get("/api/state").json()
    assert abs(s["forecasts"]["announced"]["days"] - s["forecasts"]["outpost_only"]["days"]) <= 4


def test_options_do_not_rewrite_the_measured_past(web, clock):
    inventory(web)
    web.post("/api/snapshot", json=snap())
    clock["now"] = NOW + timedelta(days=10)
    inventory(web)
    web.post("/api/snapshot", json=played(240))
    publish(web, Event("SNOW DAY", date(2026, 12, 31), date(2027, 1, 20)))
    days = lambda: web.get("/api/state").json()["forecasts"]["announced"]["days"]
    before = days()
    web.post("/api/settings", json={"opts": {"story": False}})
    assert days() == before  # thu nhập đo được đã gồm việc có đánh story hay không
    web.post("/api/settings", json={"opts": {"story": True, "buy_runs": True}})
    assert days() < before


def test_other_account_does_not_mix_into_history(web, clock):
    web.post("/api/snapshot", json=snap(uid="29080-2", sync=300))
    clock["now"] = NOW + timedelta(days=9)
    web.post("/api/snapshot", json=snap())
    s = web.get("/api/state").json()
    assert s["other"] is None and s["account"]["sync"] == 702


def test_restart_keeps_everything(tmp_path, clock):
    db = tmp_path / "t.db"
    for i in range(2):
        with TestClient(a.create_app(db, background=False), **HOME) as c:
            if i == 0:
                c.post("/api/snapshot", json=snap())
                c.post("/api/settings", json={"goal": 800})
            else:
                s = c.get("/api/state").json()
                assert s["account"]["sync"] == 702 and s["settings"]["goal"] == 800


def test_no_cookie_or_name_is_stored(tmp_path, clock):
    db = tmp_path / "t.db"
    with TestClient(a.create_app(db, background=False), **HOME) as c:
        body = snap()
        body["basic"]["basic_info"]["nickname"] = "TenNguoiChoi"
        c.post("/api/snapshot", json=body)
    dump = "\n".join(sqlite3.connect(db).iterdump())
    assert "TenNguoiChoi" not in dump


def test_tiny_account_does_not_break_the_page(web):
    publish(web, ACPU)
    assert web.post("/api/snapshot", json=snap(sync=1, outpost_battle_level=1, credit=0, data=0, dust=0)).status_code == 200
    assert web.get("/api/state").status_code == 200


def test_old_snapshot_is_not_reported_as_goal_reached(web, clock):
    web.post("/api/settings", json={"goal": 706})
    web.post("/api/snapshot", json=snap())
    clock["now"] = NOW + timedelta(days=20)
    s = web.get("/api/state").json()
    assert s["account"]["age_days"] == 20 and s["forecasts"]["announced"]["due"] is True
    assert any("20 ngày" in w for w in s["warnings"])


def test_extension_can_be_downloaded_from_the_page(web):
    import io
    import zipfile
    r = web.get("/extension.zip")
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert "nikke-planner/manifest.json" in names and not any("test" in n for n in names)
