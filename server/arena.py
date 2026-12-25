"""Ghép bộ đội hình arena (nikke-arena-planner, giấy phép MIT) với danh sách nhân vật của blablalink."""
import re
from statistics import median

ELEMENT = {"fire": 1, "water": 2, "wind": 3, "electric": 4, "iron": 5}
BURST = {"I": "Step1", "II": "Step2", "III": "Step3", "Λ": "AllStep"}
ALIAS = {"rei-ayanami-tentative-name": "Rei (Tentative Name)", "sakura-suzuhara": "Sakura", "rei-ayanami": "Rei",
         "queen": "Queen (Makoto)"}


def _key(name):
    return re.sub(r"[^a-z0-9]+", "", name.lower())


def names(nikke_list):
    """Mã nhân vật → tên, hệ, bước burst, vũ khí."""
    return {n["name_code"]: {"name": n["name_localkey"]["name"], "e": n["element_id"]["element"]["id"] // 100000,
                             "burst": n["use_burst_skill"], "weapon": n["shot_id"]["element"]["weapon_type"], "cls": n["class"], "rid": n["resource_id"],
                             "looks": sorted({c["costume_index"] for c in n.get("costumes") or []})}
            for n in nikke_list}


def tid_prefixes(id_map):
    """Raid ghi nhân vật bằng tid (mã nhóm + bậc đột phá); hai số cuối là bậc."""
    return {str(m["id"] // 100): m["name_code"] for m in id_map}


def official(nikke_list, id_map):
    """Phần chỉ cần nguồn chính thức: tên, hệ, súng, mã raid, mã ảnh, skin (mã skin → số thứ tự hình)."""
    if not nikke_list or not id_map:
        raise ValueError("danh sách Nikke chính thức trống")
    return {"tids": tid_prefixes(id_map), "resources": sorted({n["resource_id"] for n in nikke_list}),
            "names": {str(code): n for code, n in names(nikke_list).items()},
            "costumes": {str(c["id"]): c["costume_index"] for n in nikke_list for c in n.get("costumes") or []}}


def tables(characters, templates, nikke_list, id_map):
    """Mọi bảng mà mục PVP và Union cần, dạng ghi được ra JSON."""
    return {**build(characters, templates, nikke_list), **official(nikke_list, id_map)}


def fill(tables, skills):
    """Nhân vật cho PVP, thêm những Nikke mà bộ đội hình arena chưa có (mới ra, hoặc bậc thấp), dựng từ dữ liệu chính thức.

    Nạp burst lấy số giữa của các Nikke cùng loại súng và cùng mức nạp; thử giấu từng người trong 188 Nikke đã biết thì 146 người lệch dưới 10%."""
    out, step = dict(tables["chars"]), {v: k for k, v in BURST.items()}
    known = [c for i, c in tables["chars"].items() if not i.endswith("-treasure")]
    have, gun = {c["code"] for c in known}, lambda code: (skills.get(str(code)) or {}).get("gun") or {}
    for code, n in tables["names"].items():
        if int(code) in have or not n.get("cls"):
            continue
        same = [c for c in known if tables["names"][str(c["code"])]["weapon"] == n["weapon"]]
        near = [c for c in same if gun(c["code"]).get("gauge") == gun(code).get("gauge")] or same
        out[re.sub(r"[^a-z0-9]+", "-", n["name"].lower()).strip("-") + ("" if n["name"].isascii() else f"-{code}")] = {
            "code": int(code), "name": n["name"], "burst": step[n["burst"]], "role": n["cls"].lower(), "tier": None, "fit": None, "est": True,
            "gen": {mode: {k: median(c["gen"][mode][k] for c in near) for k in gen} for mode, gen in near[0]["gen"].items()}}
    return out


def build(characters, templates, nikke_list):
    by_name = {}
    for code, n in names(nikke_list).items():
        by_name.setdefault(_key(n["name"]), []).append((code, n))
    chars, missing = {}, []
    for c in characters:
        found = by_name.get(_key(ALIAS.get(c["id"]) or c["name"]["en"].replace(": Treasure", "")), [])
        if len(found) > 1:  # trùng tên (Rei, Sakura): phân biệt bằng hệ, burst, vũ khí
            found = [f for f in found if (f[1]["e"], f[1]["burst"], f[1]["weapon"]) ==
                     (ELEMENT[c["element"]], BURST[c["burst"]], c["weapon"])]
        if len(found) != 1:
            missing.append(c["id"])
            continue
        chars[c["id"]] = {"code": found[0][0], "name": c["name"]["en"], "burst": c["burst"], "role": c["role"],
                          "gen": c["burstGen"], "fit": c["suitability"], "tier": c.get("pvpTier")}
    used = {i for t in templates for i in t["required"]}
    if used - set(chars):
        raise ValueError(f"Đội hình arena có nhân vật lạ: {sorted(used - set(chars))}")
    return {"chars": chars, "missing": missing, "templates": [
        {"id": t["id"], "name": t["name"]["en"], "mode": t["mode"], "required": t["required"],
         "flex": [[o for o in f["options"] if o in chars] for f in t["flex"]], "speed": t["preferredSpeed"],
         "priority": t["priority"], "counters": t["counters"], "counteredBy": t["counteredBy"],
         "archetype": t["archetype"], "notes": t["notes"]["en"]} for t in templates]}
