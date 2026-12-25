"""Bảng Champion Arena tự cập nhật từ hai người đăng bài đều đặn trên blablalink. Đọc ảnh gốc, không chắc thì giữ bảng cũ."""
import http.client
import io
import json
import re
import subprocess
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from functools import cache

from PIL import Image

from . import charts, skills, sources

# Nhận tác giả bằng mã tài khoản vì tên hiển thị đổi được và có thể bị giả.
AUTHORS = {"29080-13924451886171906034": "ko", "29080-2052869875456120858": "ja"}  # 국민트리 (GameMeca, gần như hằng tuần) và みさ (bảng thắng thua)
SEARCH = (("메카 랭킹", "ko"), ("アリーナ相性表", "ja"), ("ベストカウンター", "ja"))
KO_NAMES = "character/ko/nikke_list_v2.json"
DAYS = 30  # bài cũ hơn thì không đọc nữa
USED = 40  # số đội thật gần nhất còn giữ
_IMAGE = re.compile(r"https://sg-cdn[^\"\\ ?<>]+")


def _headers(lang):
    """Hỏi bằng đúng ngôn ngữ của bài, nếu không trang trả về ảnh đã dịch máy."""
    common = {**json.loads(sources.HEADERS["x-common-params"]), "language": lang}
    return {**sources.HEADERS, "x-language": lang, "x-common-params": json.dumps(common)}


def posts():
    """Bài gần đây của các tác giả đã biết, cũ trước."""
    found = {}
    for word, lang in SEARCH:
        body = {"keyword": word, "limit": "20", "search_type": 0, "plate_unique_id": "", "nextPageCursor": ""}
        r = json.loads(sources._get(sources.API + sources.DYNAMICS + "SearchPost", body, _headers(lang)))
        if r.get("code") != 0:
            raise ValueError(f"tìm bài trả về mã {r.get('code')}")
        for p in r["data"]["list"]:
            if AUTHORS.get(str((p.get("user") or {}).get("intl_openid"))) == lang:
                found[str(p["post_uuid"])] = p
    return sorted(found.values(), key=lambda p: int(p["created_on"]))


def _picture(url):
    """Mất mạng thì ném OSError hoặc HTTPException để thử lại sau; ảnh đã bị gỡ hoặc không mở được thì ValueError, thử lại cũng vậy."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"}), timeout=20) as r:
            data = r.read(20_000_000)
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            raise ValueError("ảnh đã bị gỡ") from e
        raise
    try:
        return Image.open(io.BytesIO(data)).convert("RGBA")
    except OSError as e:
        raise ValueError("ảnh không mở được") from e


def _faces(kind, resources):
    """{mã: hình chính thức}. Thiếu một vài hình thì vẫn đọc được bảng, chỉ không nhận ra người đó."""
    def one(item):
        code, rid = item
        try:
            return int(code), _picture(sources.CDN + skills.cdn_path(f"character/{kind}/{kind}_c{int(rid):03d}_00_s.webp"))
        except (OSError, http.client.HTTPException, ValueError):
            return int(code), None
    with ThreadPoolExecutor(12) as pool:
        out = {c: im for c, im in pool.map(one, resources.items()) if im}
    if len(out) < len(resources) * .9:
        raise OSError("không tải đủ hình Nikke chính thức")
    return out


def read_post(post, tools):
    """Mọi bảng đọc được trong một bài: picks, used, matrix, counters, sets. Mỗi ảnh khác khuôn thì bỏ qua."""
    text, out, nick, pictures = sources._text(post.get("content")), {}, {}, []
    for u in dict.fromkeys(_IMAGE.findall(post.get("content") or "")):
        try:
            pictures.append(_picture(u).convert("RGB"))
        except ValueError:
            pass
    if AUTHORS[str(post["user"]["intl_openid"])] == "ko":
        if "챔피언 아레나" not in text:
            return {}
        names, steps = tools["names"](), tools["steps"]
        for im in pictures:
            try:
                bands, more = charts.picks(im, tools["tall"](), names, steps)
                nick |= more
                if re.search(r"(\d+)강 진출 랭커 기준", text)[1] == "64":  # bảng vòng 8 chỉ có 8 người nên tỉ lệ không so được
                    out["picks"] = {"100": bands["100"], "80": bands["80"], "60": bands["50"], "20": bands["40"] + bands["20"]}
                continue
            except (ValueError, TypeError):
                pass
            try:
                out["used"] = charts.squads(im, names, nick)
            except ValueError:
                pass
        return out
    for im in pictures:
        try:
            got = charts.matchups(im, tools["square"]())
        except ValueError:
            continue
        out["matrix" if "teams" in got else next(iter(got))] = got
    return out


def refresh(state, resources, steps, today):
    """state: {"seen": [mã bài], "parts": {tên bảng: {at, url, ...}}, "used": [...]}. Trả state mới sau từng bài để bài đọc rồi khỏi đọc lại.
    Mất mạng hoặc bộ đọc chữ hỏng thì bài đó để lần sau và báo lỗi ở cuối; bài có ảnh lạ làm hỏng phép đọc thì bỏ hẳn."""
    if not charts.tesseract():
        raise RuntimeError("Máy chưa có bộ đọc chữ tesseract kèm tiếng Hàn")
    tools = {"steps": steps,  # mỗi món chỉ tải khi có bài cần tới
             "names": cache(lambda: {n["name_code"]: n["name_localkey"]["name"] for n in skills._get(KO_NAMES) if n.get("name_code")}),
             "tall": cache(lambda: charts.bank({c: [im.resize((64, 128))] for c, im in _faces("mi", resources).items()}, charts.H / charts.W, (.65, .72, .8, .88, .96), (.05, .1, .15, .2))),
             "square": cache(lambda: charts.icons(_faces("si", resources)))}
    state = {"seen": list(state.get("seen", [])), "parts": dict(state.get("parts", {})), "used": list(state.get("used", []))}
    failed = None
    for p in reversed(posts()):  # mới trước: lần chạy đầu có ngay bảng mới nhất
        key, day = str(p["post_uuid"]), sources._posted(p)
        if key in state["seen"] or day < today - timedelta(days=DAYS):
            continue
        try:
            got = read_post(p, tools)
        except (OSError, http.client.HTTPException, subprocess.SubprocessError) as e:
            failed = e
            continue
        except Exception as e:
            print("Bỏ qua bài Champion Arena", key, repr(e), flush=True)
            got = {}
        tag = {"at": day.isoformat(), "url": sources.POST_URL + key}
        for name, part in got.items():
            if name == "used":
                state["used"] = sorted([*state["used"], *({**tag, "ids": t} for t in part)], key=lambda u: u["at"])[-USED:]
            elif tag["at"] >= (state["parts"].get(name) or tag)["at"]:
                state["parts"][name] = {**tag, **({"bands": part} if name == "picks" else part)}
        state["seen"] = [*state["seen"], key][-60:]
        yield state
    if failed:
        raise failed


def fade(at, today):
    """Độ tin của một bảng theo tuổi: đủ trong 30 ngày đầu, rồi cứ 60 ngày còn một nửa vì đội hình đổi theo Nikke mới."""
    return round(min(1, .5 ** (((today - date.fromisoformat(at)).days - 30) / 60)), 3)


def view(state, champion, picks, slug, today):
    """Gộp bảng tự đọc với bảng đi kèm, bản nào mới hơn thì dùng. slug: {mã: tên trong bảng đội hình}; đội có Nikke chưa vào bảng thì tạm ẩn."""
    parts, out = state.get("parts", {}), {**champion, "fade": {}}
    at = dict.fromkeys(("matrix", "counters", "sets"), champion["date"])

    def newer(name):
        return parts.get(name) if name in parts and parts[name]["at"] >= champion["date"] else None

    def ids(codes):
        return [slug[c] for c in codes] if all(c in slug for c in codes) else None
    if m := newer("matrix"):
        keep = {i: n for n, i in enumerate(i for i, t in enumerate(m["teams"]) if ids(t["ids"]))}
        out["teams"] = [{**t, "ids": ids(t["ids"])} for i, t in enumerate(m["teams"]) if i in keep]
        out["versus"] = [[keep[a], keep[b], w, l] for a, b, w, l in m["versus"] if a in keep and b in keep]
        at["matrix"] = m["at"]
    if c := newer("counters"):
        out["counters"] = [{**r, "foe": ids(r["foe"]), "ids": ids(r["ids"])} for r in c["counters"] if ids(r["foe"]) and ids(r["ids"])]
        at["counters"] = c["at"]
    if s := newer("sets"):
        out["sets"] = [[ids(t) for t in x] for x in s["sets"] if all(map(ids, x))]
        at["sets"] = s["at"]
    fresh = {tuple(sorted(u["ids"])): u for u in state.get("used", []) if date.fromisoformat(u["at"]) >= today - timedelta(days=60)}
    out["used"] = [t for u in fresh.values() if (t := ids(u["ids"]))]
    out["date"] = newest = max([*at.values(), *(u["at"] for u in fresh.values())])
    out["fade"] = {**{k: fade(v, today) for k, v in at.items()}, "teams": fade(newest, today)}
    p = parts.get("picks")
    arena = {**picks["arena"], **({"date": p["at"], "url": p["url"], "bands": p["bands"]} if p and p["at"] >= picks["arena"]["date"] else {})}
    return out, {"arena": {**arena, "fade": fade(arena["date"], today)}}
