"""Boss raid: tên, hệ, ảnh, chỗ đứng và bộ phận. Danh sách mùa lấy từ trang chính thức, phần còn lại từ bảng game."""
import csv
import io
import json
import re
from collections import Counter, defaultdict

from . import skills, sources

LISTING = "boss/ai_lineup_boss.json"  # danh sách trang xếp đội của ShiftyPad dùng, có cả union raid lẫn solo raid
GAME = sources.RAW + "SkyXMoon/NikkeAssets/HEAD/global/staticdata/csv/"
WAVES = sources.RAW + "coolguydlm123/nikkecsvlibrary/HEAD/WaveDataTable/WaveDataTable.wave_Intercept_001.csv"
UNION, SOLO = 19, 21
BANDS = ("close", "mid", "far")


def listing():
    return sources._get(sources.CDN + skills.cdn_path(LISTING))


def _rows(url):
    return list(csv.DictReader(io.StringIO(sources._get(url).lstrip("\ufeff"))))


def table(rows, monsters, models, parts, waves, old):
    """rows: danh sách chính thức. Trả về đặc tính theo tên boss, năm boss của từng mùa union và boss solo raid của từng mùa."""
    model = {m["Id"]: m["MonsterModelId"] for m in monsters}
    code = {m["Id"]: m["MonPrefab"] for m in models}
    breakable = {p["MonsterModelId"] for p in parts if p["IsMainPart"] == "0" and p["IsPartsDamageAble"] == "1"}
    stands = defaultdict(Counter)  # gốc tên model → chỗ đứng; cùng một con boss thì đứng cùng chỗ ở mọi mùa
    for w in waves:
        counts = [int(w[f"{b}_monster_count"] or 0) for b in BANDS]
        first = next((int(v) for k, v in w.items() if k.endswith("/wave_monster_id") and v and int(v)), 0)
        found = next((model[i] for i in (str(first), str(first + 2 ** 32)) if i in model), None)  # bảng ghi mã bằng số 32 bit nên bị tràn
        if any(counts) and found:
            stands[code.get(found, "").split("_")[0]][BANDS[counts.index(max(counts))]] += 1
    info, union, solo = {}, defaultdict(dict), {}
    named = {(x["img"] or "").split("_")[0]: n for n, x in old.items() if re.search("[A-Za-z]", n)}
    named |= {code.get(model.get(str(r["bosses"][0]["id"])), "").split("_")[0]: r["wave_name"]["en"] for r in rows if r.get("bosses") and re.search("[A-Za-z]", r["wave_name"]["en"])}
    named.pop("", None)
    for r in sorted(rows, key=lambda r: (r.get("season_start_ts") or 0)):
        if not r.get("bosses"):
            continue
        name, m = r["wave_name"]["en"], model.get(str(r["bosses"][0]["id"]))
        e, img = int(str(r["bosses"][0]["element_id"][0])[0]), code.get(m, "")
        if not re.search("[A-Za-z]", name):  # danh sách chính thức có mùa ghi tên bằng số; cùng model thì cùng boss
            name = named.get(img.split("_")[0]) or f"Boss {r['preset_group_id'] - 10000}"
        band = stands.get(img.split("_")[0])
        info[name] = {"img": img or old.get(name, {}).get("img"), "parts": m in breakable if m else old.get(name, {}).get("parts"),
                      "band": band.most_common(1)[0][0] if band else old.get(name, {}).get("band")}
        if r["type"] == UNION and r.get("difficulty_type") == "Hard":
            union[str(r["preset_group_id"] - 10000)][r["wave_order"]] = [e, name]
        elif r["type"] == SOLO:
            solo[r["preset_group_id"]] = {"season": r["preset_group_id"] - 10000, "boss": name, "e": e, "start": r["season_start_ts"]}
    if not info or not union:
        raise ValueError("danh sách boss chính thức đổi cấu trúc")
    return {"info": {n: x for n, x in {**old, **info}.items() if re.search("[A-Za-z]", n)}, "union": {s: [b[i] for i in sorted(b)] for s, b in union.items() if len(b) == 5}, "solo": [solo[k] for k in sorted(solo)]}


def download(raw, old):
    return table(json.loads(raw), *(_rows(GAME + f"Monster{t}Table.csv") for t in ("", "Model", "Parts")), _rows(WAVES), old)


def find(info, name):
    """Đặc tính của một boss. Bản Rebuild chưa có trong bảng thì lấy theo bản gốc."""
    return info.get(name) or info.get(re.sub(r"^Rebuild ", "", name or "")) or {}
