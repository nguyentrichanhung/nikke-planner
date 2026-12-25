from datetime import date, timedelta

import pytest

from server import forecast as f

TODAY = date(2026, 12, 24)
ACC = f.Account(sync=702, outpost=725, lesson=13003, stock=(12500000, 98000000, 8400))
ACPU = f.Event("A.C.P.U.", date(2026, 12, 3), date(2026, 12, 30))
OFF = dict.fromkeys(f.DEFAULTS, False)
GOALS = (710, 720, 750, 800)


def days(goal, events=(), opts=f.DEFAULTS, **kw):
    return f.simulate(ACC, goal, TODAY, events, opts, **kw)["days"]


def test_hourly_is_per_hour_with_academy_bonus():
    credit, data, dust = f.hourly(700, 13003)
    assert (int(credit / 60), int(data / 60), int(dust)) == (1208, 12393, 117)


def test_academy_bonus_grows_with_lessons():
    assert f.hourly(725, 1001)[0] < f.hourly(725, 5003)[0] < f.hourly(725, 13003)[0]


def test_outpost_above_the_table_keeps_the_last_level():
    assert f.hourly(900, 13003) == f.hourly(800, 13003)


@pytest.mark.parametrize("level,cost", [
    (704, (10422826, 95082583, 18000)), (601, (9453810, 83832290, 16000)), (651, (9926501, 89700550, 17000)),
    (701, (10422826, 95082583, 18000)), (751, (10943967, 100787538, 19000)), (801, (11491166, 105826915, 20000)),
    (1001, (12985017, 119584414, 22000)), (1201, (14555024, 134043257, 24000)), (1400, (14555024, 134043257, 24000))])
def test_cost_table_tiers(level, cost):
    assert f.COST[level] == cost


def test_forecasts_for_the_sample_account():
    until = TODAY + timedelta(days=4000)
    chain = [ACPU] + [f.Event("x", date(2026, 12, 31) + timedelta(days=21 * i), date(2027, 1, 20) + timedelta(days=21 * i))
                      for i in range(200)]
    assert [days(g, opts=OFF) for g in GOALS] == [48, 110, 298, 629]
    assert [days(g, [ACPU]) for g in GOALS] == [32, 79, 221, 471]
    assert [days(g, chain) for g in GOALS] == [27, 65, 177, 374]
    assert f.project([ACPU], TODAY, until)[1].start == date(2026, 12, 31)


def test_overlapping_events_both_count():
    twin = f.Event("khác", ACPU.start, ACPU.end)
    a = f.income(ACC, TODAY, 5, [ACPU], f.DEFAULTS)
    b = f.income(ACC, TODAY, 5, [ACPU, twin], f.DEFAULTS)
    assert sum(b) > sum(a)


def test_more_events_never_slow_you_down():
    extra = f.Event("mới", date(2026, 12, 31), date(2027, 1, 20))
    for goal in GOALS:
        assert days(goal, [ACPU, extra]) <= days(goal, [ACPU])


def test_buying_runs_counts_even_when_hard_is_already_open():
    assert days(720, [ACPU], {**f.DEFAULTS, "buy_runs": True}) < days(720, [ACPU])


def test_goal_edges():
    assert days(702) == days(1) == 0
    assert days(1400) > days(1399)
    with pytest.raises(ValueError):
        days(1401)


def test_unreachable_goal_returns_none_instead_of_looping():
    r = f.simulate(ACC, 750, TODAY, [], OFF, other=(-1e9, 0, 0))
    assert r["days"] is None and r["date"] is None


def test_boxes_are_converted_at_the_outpost_rate():
    rich = f.Account(702, 725, 13003, ACC.stock, boxes_h=(0, 0, 1000))
    assert f.simulate(rich, 720, TODAY, [], OFF)["days"] < days(720, opts=OFF)


def test_blocking_resource():
    assert f.simulate(ACC, 750, TODAY, [], OFF)["blocking"] == "dust"


def test_cadence_uses_medians_and_ignores_overlap():
    d = date
    history = [f.Event("a", d(2026, 7, 23), d(2026, 8, 12)), f.Event("b", d(2026, 8, 13), d(2026, 9, 9)),
               f.Event("c", d(2026, 9, 3), d(2026, 9, 16)), f.Event("e", d(2026, 9, 17), d(2026, 10, 7)),
               f.Event("g", d(2026, 10, 8), d(2026, 10, 28))]
    assert f.cadence(history) == (21, 0)
    assert f.cadence([]) == (0, 0)
    assert f.project([], TODAY, TODAY + timedelta(days=99)) == []


def test_projection_never_starts_in_the_past():
    old = f.Event("cũ", date(2026, 11, 1), date(2026, 11, 21))
    assert f.project([old], TODAY, TODAY + timedelta(days=60))[1].start > TODAY


def test_measured_other_recovers_the_planted_income():
    planted = (0.0, 5e6, 300.0)
    n = 20
    gained = f.income(ACC, TODAY, n, [ACPU], f.DEFAULTS)
    total = [s + g + p * n for s, g, p in zip(ACC.stock, gained, planted)]
    spent = [sum(f.COST[lv][i] for lv in range(702, 704)) for i in range(3)]
    after = f.Account(704, 725, 13003, tuple(t - s for t, s in zip(total, spent)))
    got = f.measured_other(ACC, after, TODAY, n, 24 * n, [ACPU])
    assert got == pytest.approx(planted, abs=1)


def test_advice():
    a = f.advice(ACC, 750, TODAY, [ACPU], f.DEFAULTS)
    # Mua hết Core Dust ở Recycling Shop thì bụi đủ 0,215 level/ngày, Battle Data chỉ 0,213: Battle Data chặn.
    assert a["blocking"] == "data"
    assert f.advice(ACC, 750, TODAY, [ACPU], {**f.DEFAULTS, "recycling": False})["blocking"] == "dust"
    assert a["missing"]["dust"] == sum(f.COST[lv][2] for lv in range(702, 750)) - 8400
    assert a["stage_today"][0]["mode"] == "hard" and sum(a["stage_today"][0]["runs"].values()) == 5
    assert a["gem"]["gems"] == 1400 and a["gem"]["days_saved"] > 0
    assert a["outpost_plus10_days"] >= 0
    assert f.advice(ACC, 750, date(2027, 6, 1), [ACPU], f.DEFAULTS)["stage_today"] == []


# --- Lỗi do bản review độc lập tìm ra ---

def test_gem_advice_counts_only_the_named_event():
    later = f.Event("SNOW DAY", date(2026, 12, 31), date(2027, 1, 20))
    a = f.advice(ACC, 750, TODAY, [ACPU, later], f.DEFAULTS)["gem"]
    alone = f.simulate(ACC, 750, TODAY, [ACPU, later], {**f.DEFAULTS, "buy_runs": ACPU.name})["days"]
    both = f.simulate(ACC, 750, TODAY, [ACPU, later], {**f.DEFAULTS, "buy_runs": True})["days"]
    base = f.simulate(ACC, 750, TODAY, [ACPU, later], f.DEFAULTS)["days"]
    assert a["event"] == ACPU.name and a["days_saved"] == base - alone < base - both


def test_new_account_below_level_ten_works():
    r = f.simulate(f.Account(1, 1, 0, (0, 0, 0)), 20, TODAY, [ACPU])
    assert r["days"] is not None
    assert f.advice(f.Account(1, 1, 0, (0, 0, 0)), 20, TODAY, [ACPU], f.DEFAULTS)["blocking"]


def test_outpost_growth_is_not_counted_as_other_income():
    old = f.Account(702, 700, 13003, (0, 0, 0))
    hr = [(x + y) / 2 for x, y in zip(f.hourly(700, 13003), f.hourly(725, 13003))]
    after = f.Account(702, 725, 13003, tuple(h * 240 for h in hr))
    got = f.measured_other(old, after, TODAY, 10, 240, [])
    free = [(m / 10 - h * 24) for m, h in zip(f.income(old, TODAY, 10, [], f.DEFAULTS), f.hourly(700, 13003))]
    assert all(abs(g + x) / (h * 24) < 0.01 for g, x, h in zip(got, free, hr))
