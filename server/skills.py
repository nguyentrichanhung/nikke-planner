"""Bảng vũ khí và skill chính thức của mọi Nikke, đọc từ CDN mà ShiftyPad dùng. Đầu vào của trình mô phỏng DPS.

Cách băm đường dẫn CDN theo dự án Wolfkid200444/blablalink-api (giấy phép MIT).
"""
import hashlib
import json
import re
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

from . import sources

SALTS = (224737, 1000639, 2654435761, 2654435769, 1000621, 4294967291)
STEP = {"Step1": 1, "Step2": 2, "Step3": 3, "AllStep": 0}
LEVEL = 600  # mức sync để lấy chỉ số gốc: mọi nhân vật so ở cùng một mức nuôi


@lru_cache(4096)
def cdn_path(path):
    parts = path.split("/")
    out = []
    for salt in SALTS[:len(parts) - 1]:
        h = salt
        for ch in path:
            h = (h * 33 + ord(ch)) & 0xffffffff
        h = (h - 2 ** 32 if h >= 2 ** 31 else h) % salt
        out.append(f"{chr(97 + h // 26 % 26)}{chr(97 + h % 26)}-{h % 99:02d}")
    return "/".join([*out, f"{hashlib.md5(path.encode()).hexdigest()}.{path.rsplit('.', 1)[1]}"])


def _get(path):
    return json.loads(sources._get(sources.CDN + cdn_path(path)))


def _text(skill, level=10):
    """Lời văn skill ở một level, đã điền số."""
    values = [v.get("description_value") for v in skill.get("description_value_list") or []]

    def value(m):
        v = values[int(m[1]) - 1] if int(m[1]) <= len(values) else None
        return v[min(level - 1, len(v) - 1)] if v else "?"
    return re.sub(r"\{description_value_(\d+)\}", value, re.sub(r"<[^>]+>", "", skill.get("description_localkey") or ""))


def character(c):
    s, atk, hp = c["shot_detail"], c["character_level_attack_list"], c["character_level_hp_list"]
    at = min(LEVEL, len(atk)) - 1
    return {
        "code": c["name_code"], "name": c["name_localkey"], "el": int(str(c["element_id"][0])[0]), "cls": c["class"],
        "step": STEP.get(c["use_burst_skill"], 3), "cd": c["ulti_skill_detail"]["skill_cooltime"] / 100, "atk": atk[at],
        "gun": {"type": s["weapon_type"], "dmg": s["damage"] / 10000, "pellets": s["shot_count"], "ammo": s["max_ammo"],
                "reload": s["reload_time"], "rpm": s["rate_of_fire"], "ramp": s["rate_of_fire_change_pershot"],
                "charge": s["charge_time"], "full": s["full_charge_damage"] / 10000, "hold": s["input_type"] == "DOWN_Charge",
                "stance": s["maintain_fire_stance"], "gauge": s["target_burst_energy_pershot"]},
        "hp": hp[at], "skills": [_text(c[k]) for k in ("skill1_detail", "skill2_detail", "ulti_skill_detail")]}


def download(ids, old):
    """Bảng mới cho các mã `ids`. Nhân vật nào không đọc được thì giữ bản cũ; không đọc được ai thì báo lỗi."""
    errors = []

    def read(path, build=lambda x: x):
        try:
            return build(_get(path))
        except Exception as e:
            errors.append(e)

    rare = read("equip/favorite_rare_map.json") or {}
    with ThreadPoolExecutor(8) as pool:
        chars = list(pool.map(lambda i: read(f"roledata/{i}-v2-en.json", character), ids))
        treasures = list(pool.map(lambda i: read(f"equip/en/favorite_{i}.json"), rare.get("SSR", [])))
    table = {str(c["code"]): c for c in chars if c}
    if not table:
        raise errors[0]
    for t in filter(None, treasures):
        if c := table.get(str(t["name_code"])):  # skill của bản có Treasure thay skill thường
            c["plain"] = list(c["skills"])  # lời văn khi chưa có Treasure, để đánh giá đội arena của người chưa có
            for g in t["favoriteitem_skill_group_data"]:
                if g.get("skill_change_slot"):
                    c["skills"][g["skill_change_slot"] - 1] = _text(g["info"])
            c["treasure"] = 1
    lost = {k: c for k, c in old.items() if k not in table or (c.get("treasure") and not table[k].get("treasure"))}
    return {**table, **lost}


CUBE = 1000301  # mã cube đầu tiên; các cube sau nối tiếp nhau


def cube(c):
    """Tên, hình và lời văn hai skill theo từng level cube. Mô phỏng đọc hiệu ứng từ lời văn như skill nhân vật."""
    first, second = c["harmonycube_skill_group"][:2]
    return {"name": c["name_localkey"].removesuffix(" Cube"), "img": cdn_path(f"icon/equip/ie_{c['resource_id']}.webp"),
            "levels": [[_text(s, lv) if lv else "" for s, lv in ((first, a), (second, b))] for a, b in zip(c["level1"], c["level2"])]}


def cubes():
    out = {}
    for i in range(CUBE, CUBE + 60):
        try:
            out[str(i)] = cube(_get(f"equip/en/cube_{i}.json"))
        except urllib.error.HTTPError as e:
            if e.code != 404 or not out:
                raise
            return out
    return out
