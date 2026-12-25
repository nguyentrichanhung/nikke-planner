"""Dữ liệu mẫu cho `python -m server --demo`: tài khoản, union và event đều bịa ra, số ngẫu nhiên cố định."""
import random
from datetime import timedelta

from . import app

ME = "1000000000001"
NAMES = ["Commander", "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliett", "Kilo", "Lima", "Mike", "November",
         "Oscar", "Papa", "Quebec", "Romeo", "Sierra", "Tango", "Uniform", "Victor", "Whiskey", "Xray", "Yankee", "Zulu", "Orion", "Vega", "Lyra"]
HELP = [["Liter", "Crown"], ["Little Mermaid", "Mast: Romantic Maid"], ["Tia", "Naga"], ["Volume", "Blanc"], ["Dorothy", "Mana"]]
DEALERS = 3
HP = {1: (99.9e9, 150.8e9), 2: (149.8e9, 226.3e9), 3: (292.4e9, 349.2e9)}  # như union.js
WEAK = {1: 2, 2: 4, 3: 1, 4: 5, 5: 3}  # hệ boss → hệ khắc nó, như dps.js


def _runs(rnd, members, listed, tid, teams):
    """Union đánh lần lượt từ level 1; mỗi người ba lượt ở ba boss khác nhau, không dùng lại Nikke."""
    big = {e for e, _ in rnd.sample(listed, 2)}
    level, left, out = 1, {}, []
    left = {e: HP[1][e in big] for e, _ in listed}
    turns = [m for _ in range(3) for m in rnd.sample(members, len(members))]
    used = {m["id"]: set() for m in members}
    while turns:
        alive = [e for e, hp in left.items() if hp > 0]
        if not alive:
            level += 1
            left = {e: HP[min(level, 3)][e in big] for e, _ in listed}
            alive = list(left)
        # người kế tiếp còn đội cho một boss đang sống; không ai còn thì bỏ lượt
        m = next((m for m in turns if set(alive) - used[m["id"]]), None)
        if not m:
            break
        turns.remove(m)
        e = max(set(alive) - used[m["id"]], key=lambda x: (left[x], x))
        used[m["id"]].add(e)
        team = teams[e]
        powers = [m["power"][c] for c in team]
        hit = 30e9 * (sum(powers) / 2.4e6) ** 1.4 * rnd.lognormvariate(0, .1)
        dmg = min(hit, left[e])
        left[e] -= dmg
        out.append({"p": m["id"], "e": e, "l": level, "dmg": round(dmg), "f": left[e] <= 0,
                    "t": [[tid[c], p] for c, p in zip(team, powers)]})
    return out


def fill(store):
    rnd, today, now = random.Random(47), app.now().date(), app.now()
    tables, table = app.bundled_tables(), app._bundled("skills.json")
    tid = {code: int(t) * 100 + 1 for t, code in tables["tids"].items()}  # mã thật có thêm hai số cuối là bậc giới hạn
    code = {n["name"]: int(c) for c, n in tables["names"].items()}
    known = [int(c) for c in tables["names"] if int(c) in tid and c in table]
    helpers = [[code[n] for n in pair] for pair in HELP]
    hot = [c for band in app._bundled("arena/picks.json")["arena"]["bands"].values() for c in band]

    # Mỗi boss một đội: hai hỗ trợ và ba Nikke gây sát thương có hệ khắc boss.
    teams, taken = {}, {c for pair in helpers for c in pair}
    for (e, weak), pair in zip(WEAK.items(), helpers):
        best = sorted((c for c in known if c not in taken and table[str(c)]["step"] == 3 and table[str(c)]["cls"] == "Attacker" and table[str(c)]["el"] == weak),
                      key=lambda c: (c not in hot, -c))[:DEALERS]
        taken.update(best)
        teams[e] = pair + best

    # --- tài khoản ---
    for ago, sync, share in ((12, 610, .35), (0, 612, .55)):
        store.run("INSERT INTO snapshots(at,uid,sync,outpost,lesson,credit,data,dust,gems,boxes_h,boxes_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                  ((now - timedelta(days=ago)).isoformat(timespec="seconds"), "29080-" + ME, sync, 640, 9005, *(round(c * share) for c in app.COST[sync]), 5000, "[0, 0, 0]", None))
    star = {c for t in teams.values() for c in t} | set(hot)

    def power(base, c):
        return round(base * (1 if c in star else .72) * rnd.uniform(.9, 1.1))

    chars = []
    for c in known:
        p, lv = power(430000, c), rnd.randint(7, 10) if c in star else rnd.randint(1, 5)
        cube = rnd.choice((1000301, 1000303, 1000307)) if c in star else 0
        chars.append([c, p, 0, p, lv, max(1, lv - 1), lv, [], cube, 10 if cube else 0, cube, 10 if cube else 0, 0])
    store.put("roster", {"uid": "29080-" + ME, "at": now.isoformat(timespec="seconds"), "chars": chars, "error": None})
    store.put("settings", {**store.settings(), "goal": 700})

    # --- union ---
    members = []
    for i, name in enumerate(NAMES):
        sync = 612 if not i else rnd.randint(480, 760)
        base = 430000 * (sync / 612) ** 1.6
        members.append({"id": ME if not i else str(2000000000000 + i), "name": name, "sync": sync,
                        "power": {c: next(x[3] for x in chars if x[0] == c) if not i else power(base, c) for c in known}})
    listed = {int(s): [(e, n) for e, n in rows] for s, rows in app._bundled("bosses.json")["union"].items()}
    seasons = [{"id": 1000000 + s, "runs": _runs(rnd, members, rows, tid, teams), "bosses": [{"e": e, "name": n, "step": i + 1} for i, (e, n) in enumerate(rows)]}
               for s, rows in sorted(listed.items())[-4:]]
    store.put("union", {"at": now.isoformat(timespec="seconds"), "union": "DEMO UNION", "live": None, "liveError": None, "seasons": seasons,
                        "members": [{"id": m["id"], "name": m["name"], "sync": m["sync"],
                                     "chars": None if i in (9, 17) else [[c, p, 0] for c, p in m["power"].items()]} for i, m in enumerate(members)]})

    # --- event và mùa raid sắp tới ---
    day = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731
    url = "https://www.blablalink.com/"
    rows = [("Cốt truyện", "DEMO: WINTER FESTIVAL", -6, 14), ("Cốt truyện", "DEMO: SPRING PARADE", 18, 38), ("Cốt truyện", "DEMO: HARVEST NIGHT", -30, -10),
            ("Tuyển Nikke", "DEMO: Recruit A", -6, 14), ("Tuyển Nikke", "DEMO: Recruit B", 1, 21), ("Co-op", "DEMO: Co-op Battle", 2, 9), ("Mini game", "DEMO: Mini Game", -6, 14)]
    board = [{"id": f"{kind}:{app.sources._key(name)}", "kind": kind, "name": name, "start": day(a), "end": day(b), "url": url, "img": None} for kind, name, a, b in rows]
    last = max(listed)
    start = (now + timedelta(days=3)).replace(hour=2, minute=0, second=0, microsecond=0)
    raid = {"id": "demo-raid", "kind": "union", "start": start.isoformat(), "end": (start + timedelta(days=7)).isoformat(), "image": None,
            "elements": [e for e, _ in listed[last - 1]], "bosses": [{"name": n} for _, n in listed[last - 1]]}
    name = {int(c): app._plain(n["name"]) for c, n in tables["names"].items()}
    posts = [{"id": f"demo:{i}", "title": "DEMO: bài PVP", "date": day(-i), "url": url, "source": "demo", "names": rnd.sample([name[c] for c in hot if c in name], 9) + [name[c] for c in hot[:4] if c in name]} for i in range(12)]
    store.put("public", {**app.EMPTY_PUBLIC, "events": [{"name": n, "start": day(a), "end": day(b), "announced": True, "sure": True} for k, n, a, b in rows if k == "Cốt truyện"],
                         "gifts": [{"id": "demo:1", "kind": "bù", "title": "DEMO: quà bù", "date": day(-1), "url": url, "boxes": {"credit": {"24": 2}, "data": {"24": 2}, "dust": {"24": 2}}, "until": None}],
                         "raids": [raid], "board": board, "pvp": posts, "fetched_at": now.isoformat(timespec="seconds")})
