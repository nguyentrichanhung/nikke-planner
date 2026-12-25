"""Dự đoán ngày đạt mốc sync. Thứ tự tài nguyên luôn là (credit, data, dust)."""
import csv
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from pathlib import Path
from statistics import median

RES = ("credit", "data", "dust")
CREDIT, DATA, DUST = range(3)
_DATA = Path(__file__).parent / "data"


def _table(name):
    with open(_DATA / name, newline="", encoding="utf-8") as f:
        return {int(r["level"]): tuple(int(r[k]) for k in RES) for r in csv.DictReader(f)}


COST = _table("sync_cost.csv")  # hàng L = chi phí từ L lên L+1
OUTPOST = _table("outpost.csv")
with open(_DATA / "academy.csv", newline="", encoding="utf-8") as _f:
    ACADEMY = [(int(r["lesson"]), RES.index(r["resource"]), int(r["bonus"])) for r in csv.DictReader(_f)]
MAX_SYNC, MAX_OUTPOST = max(COST), max(OUTPOST)

# Nguồn nào cũng tắt được trên web, vì không phải ai cũng làm hết.
DEFAULTS = {"wipe": True, "daily": True, "recycling": True, "points": True, "season_pass": True,
            "story": True, "challenge": True, "event_shop": True, "buy_runs": False}  # buy_runs: True, hoặc tên một event

# Số lượng theo bảng game tháng 3/2026; khóa là số ngày đã qua của event.
CHALLENGE_DUST = ((18, 400), (15, 368), (12, 352), (9, 320), (6, 24), (3, 16), (0, 8))
SMALL_CHALLENGE_CAP = 352
HARD_AFTER_DAYS = 7
FREE_RUNS = 5
RUN_GEMS = 20


@dataclass(frozen=True)
class Event:
    name: str
    start: date
    end: date  # ngày cuối còn đánh được
    announced: bool = True
    sure: bool = field(default=True, compare=False)  # False: thông báo chỉ ghi "Until …", ngày bắt đầu là ngày đăng bài

    @property
    def length(self):
        return (self.end - self.start).days + 1

    @property
    def small(self):
        return self.length <= 15

    @property
    def extra_runs(self):
        return 45 if self.small else 70

    def run_hours(self, day):
        return 4 if (day - self.start).days >= HARD_AFTER_DAYS else 2


@dataclass(frozen=True)
class Account:
    sync: int
    outpost: int
    lesson: int
    stock: tuple
    boxes_h: tuple = (0, 0, 0)


def hourly(outpost, lesson):
    base = OUTPOST[max(1, min(outpost, MAX_OUTPOST))]
    bonus = [10000, 10000, 10000]
    for row, res, value in ACADEMY:
        if row <= lesson:
            bonus[res] += value
    credit, data, dust = (b * m / 10000 for b, m in zip(base, bonus))
    return credit * 3 / 10000 * 60, data * 3 / 10000 * 60, dust / 10000 * 60


def _scarcest(stock, level):
    need = COST[min(level, MAX_SYNC)]
    return min(range(3), key=lambda i: stock[i] / need[i] if need[i] else float("inf"))  # dưới Lv.10 không cần Core Dust


def _add_day(stock, level, day, today, hr, events, opts, other):
    """Cộng thu nhập của một ngày vào stock."""
    for i in range(3):
        stock[i] += hr[i] * 24 + other[i]
        stock[i] += hr[i] * ((2 if opts["wipe"] else 0) + (10 / 30 if opts["season_pass"] else 0))
    if opts["daily"]:
        stock[DUST] += 50
        stock[CREDIT] += hr[CREDIT] * (2 + 16 / 7)
    if opts["recycling"]:
        stock[DUST] += hr[DUST] * 36 / 7
    if opts["points"]:
        stock[DUST] += (9 * hr[DUST] + 30) / 30
    for e in events:
        if not e.start <= day <= e.end:
            continue
        passed = (day - e.start).days
        if opts["challenge"]:
            dust = next(v for k, v in CHALLENGE_DUST if passed >= k)
            stock[DUST] += min(dust, SMALL_CHALLENGE_CAP) if e.small else dust
        runs = FREE_RUNS if opts["story"] else 0
        # Mua lượt vào ngày đầu tiên đánh được hard; event đang chạy dở thì mua ngay.
        if opts["buy_runs"] in (True, e.name) and day == max(e.start + timedelta(days=HARD_AFTER_DAYS), today + timedelta(days=1)):
            runs += e.extra_runs
        for _ in range(runs * e.run_hours(day) // 2):
            k = _scarcest(stock, level)
            stock[k] += 2 * hr[k]
        if opts["event_shop"] and day == e.end:
            stock[DATA] += 30 * hr[DATA]
            stock[DUST] += 30 * hr[DUST] + 1500


def _opened(acc, hr):
    return [s + b * h for s, b, h in zip(acc.stock, acc.boxes_h, hr)]


def boxes_worth(acc):
    """Số level có thêm nếu mở hết hộp ngay bây giờ; phần lẻ là quãng đã đủ tài nguyên của level kế tiếp."""
    def reach(stock):
        level = acc.sync
        while level < MAX_SYNC and all(s >= c for s, c in zip(stock, COST[level])):
            stock = [s - c for s, c in zip(stock, COST[level])]
            level += 1
        return level + (min(s / c for s, c in zip(stock, COST[level]) if c) if level < MAX_SYNC else 0)
    return round(max(0, reach(_opened(acc, hourly(acc.outpost, acc.lesson))) - reach(list(acc.stock))), 1)


def simulate(acc, goal, today, events=(), opts=DEFAULTS, other=(0, 0, 0), max_days=12000):
    """Mô phỏng từng ngày; days=None nếu không tới mục tiêu."""
    if goal > MAX_SYNC:
        raise ValueError(f"Mục tiêu tối đa là {MAX_SYNC}, trần level hiện tại của game")
    hr = hourly(acc.outpost, acc.lesson)
    stock, level, n = _opened(acc, hr), acc.sync, 0
    path, blocked = [(0, level)], Counter()

    def level_up():
        nonlocal stock, level
        while level < goal and all(s >= c for s, c in zip(stock, COST[level])):
            stock = [s - c for s, c in zip(stock, COST[level])]
            level += 1

    level_up()
    while level < goal and n < max_days:
        blocked[_scarcest(stock, level)] += 1
        n += 1
        before = level
        _add_day(stock, level, today + timedelta(days=n), today, hr, events, opts, other)
        level_up()
        if level != before:
            path.append((n, level))
    done = level >= goal
    return {"days": n if done else None, "date": (today + timedelta(days=n)).isoformat() if done else None,
            "path": path, "blocking": RES[blocked.most_common(1)[0][0]] if blocked else None}


def income(acc, today, days, events, opts):
    """Thu nhập mô hình dự kiến trong `days` ngày sau `today`, không trừ chi phí level."""
    hr = hourly(acc.outpost, acc.lesson)
    stock = list(acc.stock)
    for n in range(1, days + 1):
        _add_day(stock, acc.sync, today + timedelta(days=n), today, hr, events, opts, (0, 0, 0))
    return tuple(s - a for s, a in zip(stock, acc.stock))


def measured_other(a, b, start, days, hours, events):
    """Thu nhập thật mỗi ngày ngoài mô hình, đo từ hai lần đọc a (ngày start) và b (`hours` giờ, `days` ngày game sau).

    Luôn so với mô hình đủ nguồn miễn phí (DEFAULTS), để bật tắt nguồn hôm nay không làm đổi quá khứ.
    """
    spent = [sum(COST[lv][i] for lv in range(a.sync, b.sync)) for i in range(3)]
    before, after = (_opened(x, hourly(x.outpost, x.lesson)) for x in (a, b))
    now = replace(a, outpost=b.outpost, lesson=b.lesson)
    (model_a, hr_a), (model_b, hr_b) = ((income(x, start, days, events, DEFAULTS), hourly(x.outpost, x.lesson)) for x in (a, now))
    out = []
    for i in range(3):  # outpost có thể đã lên trong lúc đo, nên lấy trung bình hai đầu
        model = (model_a[i] + model_b[i]) / 2 + (hr_a[i] + hr_b[i]) / 2 * (hours - 24 * days)
        out.append((after[i] - before[i] + spent[i] - model) / days)  # phần chênh là việc làm theo ngày game
    return tuple(out)


def cadence(events):
    """(độ dài, khoảng nghỉ) trung vị tính bằng ngày; event chồng nhau tính là nghỉ 0."""
    ev = sorted(events, key=lambda e: e.start)
    if not ev:
        return 0, 0
    gaps = [(b.start - a.end).days - 1 for a, b in zip(ev, ev[1:])]
    return round(median(e.length for e in ev)), max(0, round(median(gaps))) if gaps else 0


def project(events, today, until):
    """Event đã biết, nối thêm event giả định theo nhịp 6 tháng gần nhất cho tới `until`."""
    out = sorted(events, key=lambda e: e.start)
    length, gap = cadence([e for e in out if e.end >= today - timedelta(days=183)] or out)
    if not length:
        return out
    start = max(max(e.end for e in out) + timedelta(days=1 + gap), today + timedelta(days=1))
    while start <= until:
        out.append(Event("Event dự kiến", start, start + timedelta(days=length - 1), announced=False))
        start += timedelta(days=length + gap)
    return out


def advice(acc, goal, today, events, opts, other=(0, 0, 0)):
    """Mục "nên dồn vào đâu": chỉ những điều tính được."""
    hr = hourly(acc.outpost, acc.lesson)
    stock = _opened(acc, hr)

    def days(a=acc, o=opts):
        return simulate(a, goal, today, events, o, other)["days"]

    base = simulate(acc, goal, today, events, opts, other)

    def saved(d):
        return base["days"] - d if base["days"] is not None and d is not None else None

    stages, temp = [], list(stock)
    for e in events:
        if e.announced and e.start <= today <= e.end:
            hours, runs = e.run_hours(today), Counter()
            for _ in range(FREE_RUNS):
                k = _scarcest(temp, acc.sync)
                temp[k] += hours * hr[k]
                runs[RES[k]] += 1
            stages.append({"event": e.name, "mode": "hard" if hours == 4 else "normal", "runs": dict(runs)})
    target = next((e for e in events if e.announced and e.end > today), None)
    return {
        "blocking": base["blocking"],
        "missing": {r: max(0, round(sum(COST[lv][i] for lv in range(acc.sync, goal)) - stock[i]))
                    for i, r in enumerate(RES)},
        "stage_today": stages,
        "outpost_plus10_days": saved(days(replace(acc, outpost=min(acc.outpost + 10, MAX_OUTPOST)))),
        "gem": target and {"event": target.name, "runs": target.extra_runs, "gems": target.extra_runs * RUN_GEMS,
                           "days_saved": saved(days(o={**opts, "buy_runs": opts["buy_runs"] or target.name}))},
    }
