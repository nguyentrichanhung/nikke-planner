"""Server web: nhận snapshot từ tiện ích, cào nguồn công khai, trả dự đoán. Dữ liệu nằm trong một file SQLite."""
import hashlib
import io
import json
import os
import re
import sqlite3
import threading
import zipfile
from collections import Counter
from contextlib import asynccontextmanager, closing
from dataclasses import asdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from . import arena, bosses, champion, charts, skills, sources
from .bosses import find as find_boss
from .forecast import (COST, DEFAULTS, MAX_OUTPOST, MAX_SYNC, RES, Account, Event, advice, boxes_worth, cadence, hourly, income,
                       measured_other, project, simulate)

STATIC = Path(__file__).parent / "static"
EXTENSION = Path(__file__).parent.parent / "extension"
LOCAL = re.compile(r"(localhost|127\.0\.0\.1|\[::1\])(:\d+)?")
CURRENCY = {"credit": 2000, "data": 1000, "dust": 3000}
BOX_HOURS = ("1", "2", "4", "6", "8", "12", "24", "48")
CRAWL_EVERY = 30 * 60
ELEMENTS = sources.ELEMENTS
TABLES_EVERY = timedelta(days=7)
RETRY = timedelta(hours=6)
STEPS = {v: k for k, v in arena.BURST.items()}
SEASON = 1000000  # mã mùa union trong tài khoản = số này + số mùa
BIG = (2, 4)  # boss thứ 3 và thứ 5 nhiều HP hơn, giống nhau ở mọi mùa đã đọc
SAVED = ("decks", "foes")  # đội mô phỏng và đội đối thủ arena do người dùng nhập
MEASURE_MIN_DAYS, MEASURE_MAX_DAYS = 7, 30
BOXES_FRESH = timedelta(days=3)  # số hộp cũ hơn thì có thể đã mở mà chưa ghi, không đo được
STALE_DAYS = 3
OPTS = {**DEFAULTS, "measured": True}
OUTPOST_ONLY = dict.fromkeys(DEFAULTS, False)
EMPTY_PUBLIC = {"events": [], "gifts": [], "news": [], "raids": [], "board": [], "pvp": [], "x_at": None, "errors": [], "fetched_at": None}

SCHEMA = """
CREATE TABLE IF NOT EXISTS snapshots(
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, uid TEXT NOT NULL, sync INTEGER NOT NULL, outpost INTEGER NOT NULL,
  lesson INTEGER NOT NULL, credit INTEGER NOT NULL, data INTEGER NOT NULL, dust INTEGER NOT NULL, gems INTEGER,
  boxes_h TEXT NOT NULL, boxes_at TEXT);
CREATE TABLE IF NOT EXISTS changes(id INTEGER PRIMARY KEY, at TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


def now():
    return datetime.now(timezone.utc)


def game_day(t=None):
    """Ngày trong game: đổi lúc 05:00 UTC+9."""
    return ((t or now()).astimezone(sources.UTC9) - timedelta(hours=5)).date()


def _within(at, span):
    return bool(at) and now() - datetime.fromisoformat(at) < span


def _short(d):
    return f"{d.day}/{d.month}"


def _event_dict(e):
    return {**asdict(e), "start": e.start.isoformat(), "end": e.end.isoformat()}


def _event(d):
    return Event(d["name"], date.fromisoformat(d["start"]), date.fromisoformat(d["end"]), d.get("announced", True),
                 d.get("sure", True))


def _bundled(name):
    return json.loads((Path(__file__).parent / "data" / name).read_text(encoding="utf-8"))


def bundled_tables():
    """Bảng nhân vật và đội hình đi kèm, dùng tới khi tải được bản mới."""
    return arena.tables(*map(_bundled, ("arena/characters.json", "arena/templates.json", "nikke_list.json", "nikke_ids.json")))


class Store:
    def __init__(self, path):
        self.path = str(path)
        self.lock = threading.RLock()
        with self.lock, closing(self._db()) as db:
            db.executescript(SCHEMA)

    def _db(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    def run(self, sql, args=()):
        with self.lock, closing(self._db()) as db, db:
            return db.execute(sql, args).fetchall()

    def get(self, key, default=None):
        rows = self.run("SELECT value FROM kv WHERE key=?", (key,))
        return json.loads(rows[0]["value"]) if rows else default

    def put(self, key, value):
        self.run("INSERT INTO kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                 (key, json.dumps(value, ensure_ascii=False)))

    # --- cài đặt ---

    def settings(self):
        s = {"goal": None, "opts": {}, "boxes": {}, "boxes_at": None, "skip_events": [],
             "claimed": [], **self.get("settings", {})}
        s["opts"] = {**OPTS, **s["opts"]}
        return s

    # --- tài khoản ---

    def latest(self):
        rows = self.run("SELECT * FROM snapshots ORDER BY id DESC LIMIT 1")
        return rows[0] if rows else None

    def account(self, row, boxes_h=None):
        return Account(row["sync"], row["outpost"], row["lesson"], (row["credit"], row["data"], row["dust"]),
                       tuple(boxes_h if boxes_h is not None else json.loads(row["boxes_h"])))

    def other(self, last, events):
        """Thu nhập đo được ngoài mô hình, từ lần đọc cũ nhất trong 30 ngày qua; None nếu chưa đủ 7 ngày."""
        end = datetime.fromisoformat(last["at"])

        def counted(row):  # chưa đếm hộp, hoặc đếm đã lâu, thì hộp cũ mở ra sẽ trông như thu nhập
            return row["boxes_at"] and datetime.fromisoformat(row["at"]) - datetime.fromisoformat(row["boxes_at"]) <= BOXES_FRESH
        rows = [r for r in self.run("SELECT * FROM snapshots WHERE uid=? AND at>=? AND sync<=? ORDER BY id", (
            last["uid"], (end - timedelta(days=MEASURE_MAX_DAYS)).isoformat(), last["sync"])) if counted(r)]
        if not rows or not counted(last):
            return None
        first = datetime.fromisoformat(rows[0]["at"])
        start, hours = game_day(first), (end - first).total_seconds() / 3600
        if hours < MEASURE_MIN_DAYS * 24:
            return None
        got = measured_other(self.account(rows[0]), self.account(last), start, (game_day(end) - start).days, hours, events)
        return {"per_day": list(got), "days": round(hours / 24)}

    def forecast(self, public=None):
        """Mọi con số dự đoán cho lần đọc mới nhất, hoặc None nếu chưa có lần đọc nào."""
        last, s = self.latest(), self.settings()
        if not last:
            return None
        events = [e for e in map(_event, (public or self.public())["events"]) if e.name not in s["skip_events"]]
        boxes_h = [sum(int(h) * n for h, n in s["boxes"].get(r, {}).items()) for r in RES]
        acc, start, today = self.account(last, boxes_h), game_day(datetime.fromisoformat(last["at"])), game_day()
        goal = s["goal"] or min(MAX_SYNC, (acc.sync // 50 + 1) * 50)
        other = self.other(last, events)
        extra, opts = (0, 0, 0), s["opts"]
        if other and opts["measured"]:  # số đo đã gồm việc có làm từng nguồn hay không
            extra, opts = tuple(other["per_day"]), {**DEFAULTS, "buy_runs": opts["buy_runs"]}
        rhythm = project(events, start, start + timedelta(days=4000))

        def run(ev, opts, add):
            r = simulate(acc, goal, start, ev, opts, add)
            soon = simulate(acc, MAX_SYNC, start, ev, opts, add, max_days=90)
            if r["days"] is not None:
                r["days"] = max(0, r["days"] - (today - start).days)
            return {**r, "due": r["days"] == 0 and acc.sync < goal, "start": start.isoformat(), "per_month": round((soon["path"][-1][1] - acc.sync) / 3, 1)}

        return {"goal": goal, "account": acc, "other": other, "events": events, "opts": opts, "extra": extra,
                "cadence": cadence([e for e in events if e.end >= start - timedelta(days=183)]),
                "outpost_only": run([], OUTPOST_ONLY, (0, 0, 0)), "announced": run(events, opts, extra),
                "with_rhythm": run(rhythm, opts, extra), "start": start,
                "expected": [[e.start.isoformat(), e.end.isoformat()] for e in rhythm if not e.announced]}

    # --- nguồn công khai ---

    def public(self):
        return self.get("public", EMPTY_PUBLIC)

    def save_public(self, found):
        """Lưu kết quả cào; event mới hoặc đổi ngày thì ghi một dòng thay đổi kèm số ngày chênh."""
        with self.lock:
            old = self.public()
            new = {**found, "events": [_event_dict(e) for e in found["events"]]}
            before = {e["name"]: e for e in old["events"]}
            lines = []
            for e in map(_event, new["events"]):
                was = before.get(e.name)
                if not was:
                    lines.append((e, f"Thêm event {e.name} ({_short(e.start)}–{_short(e.end)})"))
                elif (was["start"], was["end"]) != (e.start.isoformat(), e.end.isoformat()):
                    lines.append((e, f"Event {e.name} đổi ngày thành {_short(e.start)}–{_short(e.end)}"))
            if old["fetched_at"] and self.latest():
                known = list(old["events"])
                for e, text in lines:
                    if e.end < game_day():
                        continue
                    a = self.forecast({**old, "events": known})
                    known = [x for x in known if x["name"] != e.name] + [_event_dict(e)]
                    b = self.forecast({**old, "events": known})
                    self.run("INSERT INTO changes(at,text) VALUES(?,?)",
                             (now().isoformat(timespec="seconds"), text + _delta(a, b)))
            self.put("public", new)

    def crawl(self):
        p = self.public()
        self.save_public(sources.fetch_all({**p, "events": [_event(e) for e in p["events"]]}, os.environ.get("X_BEARER_TOKEN"),
                                           {n for t in ("chars", "names") for c in self.arena()["tables"][t].values() if len(n := _plain(c["name"])) > 1 and n != "Power"}))  # D, K và Power trùng chữ thường gặp

    def arena(self):
        return self.get("arena") or {"at": None, "error": None, "tables": bundled_tables()}

    def note(self, text):
        self.run("INSERT INTO changes(at,text) VALUES(?,?)", (now().isoformat(timespec="seconds"), text))

    def refresh_arena(self):
        """Danh sách Nikke chính thức đọc mỗi lượt cào. Chỉ dựng lại bảng khi danh sách đổi, lần trước hỏng, hoặc đã một tuần."""
        a = self.arena()
        try:
            raw = sources.nikke_lists()
            key = hashlib.md5("".join(raw).encode()).hexdigest()
            if a.get("key") == key and not a["error"] and all("looks" in n for n in a["tables"]["names"].values()) and _within(a["at"], TABLES_EVERY):
                return
            nikkes, ids = map(json.loads, raw)
            t = {**a["tables"], **arena.official(nikkes, ids)}
            if a["at"]:
                for n in (n for code, n in t["names"].items() if code not in a["tables"]["names"]):
                    self.note(f"Nikke mới: {n['name']} ({ELEMENTS[n['e']]}, {n['weapon']}, Burst {STEPS[n['burst']]})")
            a = {"at": now().isoformat(timespec="seconds"), "error": None, "key": key, "tables": t}
            t.update(arena.build(*sources.arena_tables(), nikkes))
        except Exception as e:  # nguồn hỏng hoặc đổi cấu trúc: giữ phần đang có, phần chính thức đọc được thì vẫn dùng
            a["error"] = f"Chưa cập nhật được bảng đội hình arena, đang dùng bản cũ. {e}"
        self.put("arena", a)

    def skills(self):
        return {"cubes": _bundled("cubes.json"), **(self.get("skills") or {"at": None, "error": None, "table": _bundled("skills.json")})}

    def refresh_skills(self):
        """Tải lại khi có Nikke mới hoặc đã một tuần. Nikke đã có tên mà chưa có skill, hoặc lần trước hỏng, thì thử lại sau 6 giờ."""
        k, a = self.skills(), self.arena()
        short = k["error"] or set(a["tables"]["names"]) - set(k["table"])
        if k.get("key") == a.get("key") and _within(k.get("tried"), RETRY if short else TABLES_EVERY):
            return
        k |= {"key": a.get("key"), "tried": now().isoformat(timespec="seconds")}
        try:
            k |= {"table": skills.download(a["tables"]["resources"], k["table"]), "cubes": skills.cubes(), "at": k["tried"], "error": None}
        except Exception as e:
            k["error"] = f"Chưa cập nhật được bảng skill chính thức, đang dùng bản cũ. {e}"
        self.put("skills", k)

    def bosses(self):
        return self.get("bosses") or {"at": None, "error": None, "key": None, **_bundled("bosses.json")}

    def refresh_bosses(self):
        """Danh sách chính thức đọc mỗi lượt cào; bảng game nặng hơn nên chỉ tải khi danh sách đổi hoặc đã một tuần."""
        b = self.bosses()
        try:
            raw = bosses.listing()
            key = hashlib.md5(raw.encode()).hexdigest()
            # Boss mới ra thường vào danh sách trước khi bảng game cộng đồng có chỗ đứng và bộ phận: còn thiếu thì mỗi ngày thử lại.
            if b["key"] == key and _within(b["at"], timedelta(days=1) if any(not x["band"] for x in b["info"].values()) else TABLES_EVERY):
                return
            new = bosses.download(raw, b["info"])
            for name in (n for n in new["info"] if b["at"] and n not in b["info"]):
                self.note(f"Boss mới: {name}")
            b = {"at": now().isoformat(timespec="seconds"), "error": None, "key": key, **new}
        except Exception as e:
            b["error"] = f"Chưa cập nhật được bảng boss, đang dùng bản cũ. {e}"
        self.put("bosses", b)

    def refresh_champion(self):
        """Bài mới của hai tác giả bảng Champion Arena. Mỗi bài chỉ đọc một lần; lỗi thì bảng cũ còn nguyên và lượt cào sau thử lại."""
        c = {**(self.get("champion") or {}), "error": None}
        try:
            pictures, steps = {k: n["rid"] for k, n in self.arena()["tables"]["names"].items()}, {int(k): x["step"] for k, x in self.skills()["table"].items()}
            for c in champion.refresh(c, pictures, steps, game_day()):
                self.put("champion", c)
        except Exception as e:
            c = {**c, "error": f"Chưa cập nhật được bảng Champion Arena, đang dùng bản cũ. {e}"}
        self.put("champion", {"error": None, **c, "tried": now().isoformat(timespec="seconds")})

    # --- union và PVP ---

    def union(self):
        u = self.get("union")
        if not u:
            return {"at": None}
        t, live = self.arena()["tables"], u["live"]
        look = _looks(t)
        seasons = u["seasons"] + ([live] if live else [])
        # Nhân vật mới hơn bảng mã thì giữ số âm để đội vẫn đủ 5 người.
        runs = [{"season": s["id"], "p": r["p"], "e": r["e"], "l": r["l"], "b": next((_boss(b) for b in s["bosses"] if b["e"] == r["e"]), ""),
                 "dmg": r["dmg"], "final": r["f"],
                 "team": [[t["tids"].get(str(tid // 100), -tid), power] for tid, power, *_ in r["t"]],
                 "looks": [look(skin) for _, _, *skin in r["t"]]}
                for s in seasons for r in s["runs"]]
        worn = {}  # người để riêng tư: skin ở lượt raid gần nhất của từng Nikke
        for r in runs:
            worn.setdefault(r["p"], {}).update({code: n for (code, _), n in zip(r["team"], r["looks"])})
        last, running = seasons[-1], bool(live) and now().timestamp() <= live["end"]
        notice = None if running else self.union_notice()
        phase = "live" if running or (notice and datetime.fromisoformat(notice["start"]) <= now()) else "prep" if notice else "ended"
        full = not running or not live["hard"]  # chưa mở hard thì boss level 1 còn đầy máu
        if running:
            top = max(b["max"] or 0 for b in last["bosses"])
            bosses_now = [{"e": b["e"], "name": _boss(b), "big": (b["max"] or 0) > top * 0.95, "hp": None if full or live["level"] > 3 else b["hp"], "max": b["max"] if live["hard"] else None}
                      for b in last["bosses"]]
        else:  # mùa tới: danh sách chính thức, rồi boss tự chọn, rồi tới bài công bố, cuối cùng là boss mùa trước
            pick = self.get("raid_bosses") or {}
            listed = self.bosses()["union"].get(str(last["id"] + 1 - SEASON))
            guess = not listed and pick.get("for") != [last["id"], notice and notice["id"]] and not (notice and notice.get("elements"))
            old = [{"e": b["e"], "name": _boss(b)} for b in sorted(last["bosses"], key=lambda b: b.get("step", 0))]
            rows = ([{"e": e, "name": name} for e, name in listed] if listed else pick["bosses"] if pick.get("for") == [last["id"], notice and notice["id"]] else
                    self._named({"e": e, **b} for e, b in zip(notice["elements"], notice.get("bosses") or [{"name": ""}] * 5)) if notice and notice.get("elements") else
                    old + [{"e": e, "name": ""} for e in ELEMENTS if e not in {b["e"] for b in old}])
            bosses_now = [{**b, "name": b["name"] or f"Boss hệ {ELEMENTS[b['e']]}", "big": i in BIG, "hp": None} for i, b in enumerate(rows[:5])]
        info = self.bosses()["info"]
        bosses_now = [{**b, **{k: find_boss(info, b["name"]).get(k) or b.get(k) for k in ("band", "parts", "img")}} for b in bosses_now]
        me = self.latest()
        return {"at": u["at"], "union": u["union"], "live": running, "phase": phase, "live_error": u["liveError"], "runs": runs, "names": t["names"],
                "me": me["uid"].split("-")[-1] if me else "", "known": sorted({_boss(b) for s in seasons for b in s["bosses"]}),
                "notice": notice and {k: notice.get(k) for k in ("start", "end", "image", "elements")},
                "members": [{**m, "chars": m["chars"] and {c: p for c, p, *_ in m["chars"]},
                             "looks": {c: n for c, n in (worn.get(m["id"], {}).items() if m["chars"] is None else ((c, look(skin)) for c, _, *skin in m["chars"])) if n}}
                            for m in u["members"]],
                "now": {"season": last["id"] + (not running), "level": 1 if full else live["level"], "end": live["end"] if running else None, "guess": not running and guess, "bosses": bosses_now}}

    def _named(self, rows):
        """Tên boss đọc từ ảnh, đổi về đúng tên trong danh sách chính thức; không có trong danh sách thì là boss mới, giữ tên như trong ảnh."""
        known = {charts.flat(n): n for n in self.bosses()["info"]}
        return [{**b, "name": known.get(charts.flat(b["name"]), b["name"])} for b in rows]

    def union_notice(self):
        """Mùa union raid đã công bố mà chưa kết thúc."""
        return next((r for r in self.public().get("raids", []) if r["kind"] == "union" and datetime.fromisoformat(r["end"]) > now()), None)

    def set_bosses(self, body):
        """Người dùng tự chọn năm boss mùa tới. Chỉ có hiệu lực tới khi có bài công bố mới hoặc hết mùa."""
        rows = body.get("bosses")
        try:
            rows = [{"e": int(b["e"]), "name": str(b.get("name") or "")[:80]} for b in rows]
        except (TypeError, KeyError, ValueError, AttributeError):
            _fail("Danh sách boss không đúng")
        if sorted(b["e"] for b in rows) != sorted(ELEMENTS):
            _fail("Năm boss phải đủ năm hệ, mỗi hệ một con")
        u = self.union()
        if not u["at"] or u["live"]:
            _fail("Đang trong mùa raid thì boss lấy từ game, không cần chọn")
        raw = self.get("union")
        last = (raw["seasons"] + ([raw["live"]] if raw["live"] else []))[-1]["id"]
        notice = self.union_notice()
        self.put("raid_bosses", {"for": [last, notice and notice["id"]], "bosses": rows})

    def solo(self):
        """Boss solo raid mới nhất: bài công bố có trước, danh sách chính thức có tên và hệ chắc chắn hơn."""
        found, listed = [r for r in self.public().get("raids", []) if r["kind"] == "solo"], self.bosses()["solo"][-1]
        last = found[-1] if found else None
        if not last or listed["start"] >= datetime.fromisoformat(last["start"]).timestamp() - 86400:
            last = {**(last or {}), "boss": listed["boss"], "elements": [listed["e"]]}
        return last

    def solos(self):
        """Mọi boss solo raid, boss của mùa mới nhất đứng đầu. Bài công bố có thể đi trước danh sách chính thức."""
        b, new = self.bosses(), self.solo()
        rows = [{k: x[k] for k in ("season", "boss", "e")} for x in reversed(b["solo"])]
        if new and new["elements"] and [new["boss"], new["elements"][0]] != [rows[0]["boss"], rows[0]["e"]]:
            rows.insert(0, {"season": rows[0]["season"] + 1, "boss": new["boss"] or "Boss mới", "e": new["elements"][0]})
        return [{**x, **{k: find_boss(b["info"], x["boss"]).get(k) for k in ("band", "parts", "img")}} for x in rows]

    def art(self):
        """Đường dẫn hình chính thức: Nikke theo từng skin (lớn, nhỏ), boss (cả thân, nhỏ)."""
        def pair(*paths):
            return [skills.cdn_path(p + ".webp") for p in paths]
        return {"host": sources.CDN,
                "nikke": {code: {look: pair(*(f"character/{s}/{s}_c{n['rid']:03d}_{look:02d}_s" for s in ("mi", "si"))) for look in (0, *n.get("looks", ()))}
                          for code, n in self.arena()["tables"]["names"].items()},
                "boss": {name: pair(f"icon/monster_full/full_{x['img']}", f"icon/monster/si_{x['img']}") for name, x in self.bosses()["info"].items() if x.get("img")}}

    def saved(self, name):
        return self.get("saved-" + name)

    def buzz(self, chars):
        """Mã Nikke → số bài arena gần đây có nhắc tới."""
        said = Counter(n for p in self.public().get("pvp", []) for n in p.get("names", []))
        return {c["code"]: said[_plain(c["name"])] for c in chars.values() if said[_plain(c["name"])]}

    def pvp(self):
        a, last, r = self.arena(), self.latest(), self.get("roster")
        chars = arena.fill(a["tables"], self.skills()["table"])
        look = _looks(a["tables"])
        table, picks = champion.view(self.get("champion") or {}, _bundled("arena/champion.json"), _bundled("arena/picks.json"),
                                     {c["code"]: id for id, c in reversed(chars.items()) if not id.endswith("-treasure")}, game_day())
        mine = r if r and last and r["uid"] == last["uid"] else {"at": None, "chars": [], "error": None}
        roster = [{"code": c, "power": p, "treasure": bool(t), "raid": more[0] if more else p, "skills": more[1:4] or None,
                   "options": more[4] if more else [], "cube": _cube(more, 5), "arena_cube": _cube(more, 7), "look": look(more[9:10])} for c, p, t, *more in mine["chars"]]
        return {"at": mine["at"], "me": last["uid"].split("-")[-1] if last else "", "roster": roster, "roster_error": mine["error"], "chars": chars, "templates": a["tables"]["templates"], "champion": table, "picks": picks,
                "buzz": self.buzz(chars),
                "tables_at": a["at"], "error": a["error"]}

    def check_tables(self):
        self.put("tables", {"at": now().isoformat(timespec="seconds"), "warnings": sources.check_tables()})


def _boss(b):
    """Tên boss không kèm đuôi hệ: "Mace D.M.T.R." và "Mace H.S.T.A." là cùng một con, khác hệ."""
    return re.sub(r"\s+\w(\.\w){3}\.?$", "", b["name"])


def _plain(name):
    return name.replace(": Treasure", "")


def _looks(tables):
    """Hàm đổi [mã skin] ra số thứ tự hình; 0 là hình gốc (chưa đổi, bản tiện ích cũ, hoặc skin mới hơn danh sách)."""
    index = tables.get("costumes") or {}
    return lambda skin: index.get(str(skin[0]), 0) if skin else 0


def _cube(more, i):
    """[mã, level] của cube đang lắp; None khi chưa lắp hoặc tiện ích bản cũ chưa đọc."""
    return more[i:i + 2] if len(more) > i + 1 and more[i] and more[i + 1] else None


def _delta(a, b):
    x, y = a["announced"]["days"], b["announced"]["days"]
    if x is None or y is None or x == y:
        return f": mốc {a['goal']} không đổi"
    return f": mốc {a['goal']} {'sớm' if y < x else 'muộn'} hơn {abs(x - y)} ngày"


def _fail(message, code=422):
    raise HTTPException(code, message)


def _parse_snapshot(body):
    try:
        info = body["outpost"]["outpost_info"]
        money = {int(c["type"]): int(c["value"]) for c in body["basic"]["basic_info"]["currencies"]}
        row = {"uid": str(body.get("uid") or ""), "sync": int(info["synchro_level"]),
               "outpost": int(info["outpost_battle_level"]), "lesson": int(info.get("tactic_academy_lesson") or 0),
               **{r: money.get(code, -9999) for r, code in CURRENCY.items()}, "gems": money.get(99)}
    except (KeyError, TypeError, ValueError, AttributeError):
        _fail("Dữ liệu từ blablalink có cấu trúc lạ, nên chưa lưu. Có thể trang đã đổi; hãy cập nhật tiện ích.")
    if any(row[r] < 0 for r in RES):
        _fail("ShiftyPad đang ẩn mục tài nguyên của bạn, nên chưa lưu. Hãy bật hiển thị tài nguyên trong cài đặt "
              "riêng tư của ShiftyPad rồi đọc lại.")
    if not (1 <= row["sync"] <= MAX_SYNC and row["outpost"] >= 1):
        _fail("Không đọc được level sync hoặc outpost, nên chưa lưu. Có thể ShiftyPad đang ẩn mục outpost.")
    return row


def _parse_characters(body, uid, old):
    """Danh sách nhân vật cho mục PVP. Lần đọc không có hoặc đọc lỗi thì giữ danh sách cũ của cùng tài khoản và ghi lý do."""
    error = body.get("charactersError")
    try:
        # mã, lực chiến arena, có Treasure; bản tiện ích mới thêm: lực chiến thường, 3 level skill, mã dòng trang bị, cube đánh boss (mã, level), cube arena (mã, level); rồi mã skin
        chars = [[int(c), int(p), int(t), *map(int, more[:4]), *([[int(o) for o in more[4]]] if more else []), *map(int, more[5:10])]
                 for c, p, t, *more in body.get("characters") or []]
    except (TypeError, ValueError, IndexError):
        chars, error = [], "Danh sách nhân vật có cấu trúc lạ, hãy cập nhật tiện ích."
    if not chars:
        keep = old if old and old["uid"] == uid else {"uid": uid, "at": None, "chars": []}
        return {**keep, "error": str(error)[:300] if error else None}
    return {"uid": uid, "at": now().isoformat(timespec="seconds"), "chars": chars, "error": None}


def _parse_union(body):
    def runs(s):
        return [{"p": str(r["p"]), "e": int(r["e"]), "l": int(r["l"]), "dmg": float(r["dmg"]), "f": bool(r["f"]),
                 "t": [[int(tid), int(power), *map(int, skin[:1])] for tid, power, *skin in r["t"]]} for r in s["runs"]]
    try:
        out = {"at": now().isoformat(timespec="seconds"), "union": str(body["union"]), "live": None, "liveError": str(body.get("liveError") or "")[:300] or None,
               "seasons": [{"id": int(s["id"]), "runs": runs(s), "bosses": [
                   {"e": int(b["e"]), "name": str(b["name"]), "step": int(b["step"])} for b in s["bosses"]]} for s in body["seasons"]],
               "members": [{"id": str(m["id"]), "name": str(m["name"]), "sync": int(m["sync"]),
                            "chars": None if m["chars"] is None else [[int(c), int(p), *map(int, skin[:1])] for c, p, *skin in m["chars"]]} for m in body["members"]]}
        out["seasons"] = [s for s in out["seasons"] if s["bosses"]]  # mùa union không tham gia
        s = body["live"]
        if s:
            out["live"] = {"id": int(s["id"]), "end": float(s["end"]), "hard": bool(s["hard"]), "level": int(s["level"]), "runs": runs(s),
                           "bosses": [{"e": int(b["e"]), "name": str(b["name"]), "hp": b["hp"] and float(b["hp"]), "max": b["max"] and float(b["max"])}
                                      for b in s["bosses"]]}
            if not out["live"]["bosses"]:
                out["live"] = None
    except (KeyError, TypeError, ValueError, AttributeError):
        _fail("Dữ liệu union có cấu trúc lạ, nên chưa lưu. Có thể blablalink đã đổi; hãy cập nhật tiện ích.")
    if not out["members"]:
        _fail("Không có thành viên nào, nên chưa lưu.")
    if not out["seasons"] and not out["live"]:
        _fail("Union chưa có mùa raid nào để tính, nên chưa lưu.")
    return out


def _clean_boxes(boxes):
    if not isinstance(boxes, dict) or not set(boxes) <= set(RES):
        _fail("Loại tài nguyên của hộp không đúng")
    out = {}
    for res, sizes in boxes.items():
        if not isinstance(sizes, dict) or not set(sizes) <= set(BOX_HOURS):
            _fail("Hộp chỉ có loại " + ", ".join(BOX_HOURS) + " giờ")
        for n in sizes.values():
            if type(n) is not int or not 0 <= n <= 100000:
                _fail("Số hộp phải là số nguyên từ 0 đến 100000")
        out[res] = {h: n for h, n in sizes.items() if n}
    return out


def create_app(db, background=True):
    store = Store(db)
    stop, crawling = threading.Event(), threading.Lock()

    def crawl_once():
        if not crawling.acquire(blocking=False):
            return False
        try:
            store.crawl()
            store.refresh_bosses()
            store.refresh_arena()
            store.refresh_skills()
            checked = store.get("tables")
            if not checked or now() - datetime.fromisoformat(checked["at"]) >= TABLES_EVERY:
                store.check_tables()
        finally:
            crawling.release()
        return True

    def loop():
        while True:
            try:
                crawl_once()
                store.refresh_champion()  # có bài mới thì mất vài chục giây, nên nằm ngoài nút "Cập nhật"
            except Exception as e:  # vòng cào phải sống tiếp dù một lượt hỏng
                print("Lỗi khi cào:", repr(e), flush=True)
            if stop.wait(CRAWL_EVERY):
                return

    @asynccontextmanager
    async def lifespan(_):
        if background:
            threading.Thread(target=loop, daemon=True).start()
        yield
        stop.set()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.store = store
    app.add_middleware(GZipMiddleware, minimum_size=2000)  # bảng skill 250 KB còn 40 KB

    @app.middleware("http")
    async def guard(request: Request, call_next):
        # Không có mật khẩu, nên chỉ phục vụ chính máy này: tên máy phải là localhost (chặn tên miền lạ trỏ về 127.0.0.1),
        # nơi gọi phải là chính trang web hoặc tiện ích, và chỉ nhận JSON để form ở trang khác không gửi được gì.
        host, origin = request.headers.get("host", ""), request.headers.get("origin")
        if not LOCAL.fullmatch(host) or origin not in (None, f"http://{host}") and not origin.startswith("chrome-extension://"):
            return JSONResponse({"detail": "Chỉ mở được từ chính máy đang chạy NIKKE Planner"}, 403)
        if request.method == "POST" and request.headers.get("content-type", "").split(";")[0] != "application/json":
            return JSONResponse({"detail": "Chỉ nhận JSON"}, 415)
        r = await call_next(request)
        r.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' https://sg-cdn.blablalink.com https://sg-tools-cdn.blablalink.com; "
            "style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'")
        r.headers["X-Content-Type-Options"] = "nosniff"
        r.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        r.headers["Cache-Control"] = "no-store"
        return r

    @app.get("/")
    def index():
        return FileResponse(STATIC / "index.html")

    @app.get("/extension.zip")
    def extension():
        """Tải tiện ích từ chính trang web."""
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(EXTENSION.iterdir()):
                if f.is_file() and ".test." not in f.name:
                    z.write(f, "nikke-planner/" + f.name)
        return Response(out.getvalue(), media_type="application/zip",
                        headers={"Content-Disposition": 'attachment; filename="nikke-planner-extension.zip"'})

    @app.get("/{name}.{ext}")
    def static(name: str, ext: str):
        if f"{name}.{ext}" not in ("cards.js", "app.js", "events.js", "dps.js", "union.js", "pvp.js", "raid.js", "sim.js", "arena.js", "main.js", "worker.js", "style.css", "icon.svg", "favicon.ico"):
            _fail("Không có trang này", 404)
        return FileResponse(STATIC / f"{name}.{ext}")

    @app.post("/api/snapshot")
    def snapshot(body: dict = Body()):
        row = _parse_snapshot(body)
        with store.lock:
            roster = _parse_characters(body, row["uid"], store.get("roster"))
            s = store.settings()
            boxes = s["boxes"]
            hours = [sum(int(h) * n for h, n in boxes.get(r, {}).items()) for r in RES]
            store.run("INSERT INTO snapshots(at,uid,sync,outpost,lesson,credit,data,dust,gems,boxes_h,boxes_at) "
                      "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                      (now().isoformat(timespec="seconds"), *(row[k] for k in ("uid", "sync", "outpost", "lesson", *RES, "gems")),
                       json.dumps(hours), s["boxes_at"]))
            store.put("roster", roster)
        return {"ok": True, "sync": row["sync"]}

    @app.post("/api/union")
    def save_union(body: dict = Body()):
        u = _parse_union(body)
        store.put("union", u)
        return {"ok": True, "members": len(u["members"]), "private": sum(m["chars"] is None for m in u["members"])}

    @app.get("/api/union")
    def union():
        return store.union()

    @app.post("/api/raid")
    def raid_bosses(body: dict = Body()):
        store.set_bosses(body)
        return store.union()

    @app.get("/api/saved/{name}")
    def saved(name: str):
        return store.saved(name) if name in SAVED else _fail("Không có mục này", 404)

    @app.post("/api/saved/{name}")
    def save(name: str, body: dict = Body()):
        if name not in SAVED:
            _fail("Không có mục này", 404)
        if len(json.dumps(body)) > 60000:
            _fail("Dữ liệu quá lớn nên chưa lưu")
        store.put("saved-" + name, body)
        return {"ok": True}

    @app.get("/api/pvp")
    def pvp():
        return store.pvp()

    @app.get("/api/art")
    def art():
        return store.art()

    @app.get("/api/skills")
    def skill_table():
        k = store.skills()
        return {"skills": k["table"], "cubes": k["cubes"], "at": k["at"], "error": k["error"], "solos": store.solos()}

    @app.get("/api/state")
    def state():
        s, public, last, f = store.settings(), store.public(), store.latest(), store.forecast()
        today, month = game_day(), now().strftime("%Y-%m")
        tables = store.get("tables") or {"warnings": []}
        warnings = list(tables["warnings"])
        if last and last["outpost"] > MAX_OUTPOST:
            warnings.append(f"Outpost trên {MAX_OUTPOST} chưa có trong bảng, nên đang tính theo mức của {MAX_OUTPOST}")
        age = (now() - datetime.fromisoformat(last["at"])).days if last else 0
        if age >= STALE_DAYS:
            warnings.append(f"Số liệu tài khoản đã {age} ngày tuổi. Bấm Cập nhật để dự đoán theo số mới.")
        gifts = [{**g, "claimed": _claim_key(g, month) in s["claimed"]} for g in public["gifts"]
                 if (g["until"] or g.get("date") or "9999") >= (today - timedelta(days=0 if g["until"] else 30)).isoformat()]
        return {
            "account": last and {"at": last["at"], "age_days": age, "sync": last["sync"], "outpost": last["outpost"], "gems": last["gems"],
                                 "stock": [last[r] for r in RES], "hourly": hourly(last["outpost"], last["lesson"]),
                                 "boxes_h": list(f["account"].boxes_h), "boxes_worth": boxes_worth(f["account"])},
            "forecasts": f and {"outpost_only": f["outpost_only"], "announced": f["announced"], "cadence": f["with_rhythm"]},
            "rhythm": f and {"length": f["cadence"][0], "gap": f["cadence"][1]},
            "advice": f and advice(f["account"], max(f["goal"], f["account"].sync), today, f["events"], f["opts"], f["extra"]),
            "other": f and f["other"],
            "events": [{**e, "skipped": e["name"] in s["skip_events"]} for e in public["events"]
                       if e["end"] >= today.isoformat()],
            "gifts": gifts, "news": public["news"], "board": sources.board(public, today),
            "ended": [r for r in sources.board(public, today, 30) if r["end"] < today.isoformat()][::-1], "expected": f["expected"] if f else [],
            "changes": [dict(r) for r in store.run("SELECT at, text FROM changes ORDER BY id DESC LIMIT 10")],
            "warnings": warnings, "errors": public["errors"], "fetched_at": public["fetched_at"], "today": today.isoformat(),
            "settings": {"goal": f["goal"] if f else s["goal"], "max_goal": max(COST), "opts": s["opts"],
                         "boxes": {r: s["boxes"].get(r, {}) for r in RES}, "boxes_at": s["boxes_at"], "box_hours": BOX_HOURS},
        }

    @app.post("/api/settings")
    def settings(body: dict = Body()):
        with store.lock:
            s = store.settings()
            if "goal" in body:
                if type(body["goal"]) is not int or not 1 <= body["goal"] <= MAX_SYNC:
                    _fail(f"Mục tiêu phải từ 1 đến {MAX_SYNC}, trần level hiện tại của game")
                s["goal"] = body["goal"]
            if "opts" in body:
                o = body["opts"]
                if not isinstance(o, dict) or not set(o) <= set(OPTS) or not all(type(v) is bool for v in o.values()):
                    _fail("Nguồn thu nhập không đúng")
                s["opts"].update(o)
            if "boxes" in body:
                s["boxes"] = {**s["boxes"], **_clean_boxes(body["boxes"])}
                s["boxes_at"] = now().isoformat(timespec="seconds")
            if "skip_events" in body:
                names = body["skip_events"]
                if not isinstance(names, list) or not all(isinstance(n, str) for n in names):
                    _fail("Danh sách event không đúng")
                s["skip_events"] = names[:200]
            store.put("settings", s)
        return {"ok": True}

    @app.post("/api/claim")
    def claim(body: dict = Body()):
        with store.lock:
            gift = next((g for g in store.public()["gifts"] if g["id"] == body.get("id")), None)
            if not gift:
                _fail("Không tìm thấy quà này", 404)
            add = _clean_boxes(body["boxes"]) if body.get("boxes") else gift["boxes"]
            s, key = store.settings(), _claim_key(gift, now().strftime("%Y-%m"))
            if key not in s["claimed"]:
                boxes = {r: dict(s["boxes"].get(r, {})) for r in RES}
                for res, sizes in add.items():
                    for h, n in sizes.items():
                        boxes[res][h] = boxes[res].get(h, 0) + n
                s["claimed"].append(key)
                s["boxes"] = boxes  # nhận quà không phải là đếm lại kho, nên không đổi boxes_at
                store.put("settings", s)
        return {"ok": True}

    @app.post("/api/refresh")
    def refresh(_: dict = Body(default={})):
        return {"ok": True, "busy": not crawl_once()}

    return app


def _claim_key(gift, month):
    return f"{gift['id']}:{month}" if gift["id"].startswith("shop:") else gift["id"]
