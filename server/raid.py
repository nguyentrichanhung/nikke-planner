"""Bài công bố boss union raid và solo raid. Ngày nằm trong chữ; hệ khắc chỉ có trong ảnh, đọc từ màu biểu tượng."""
import colorsys
import io
import re
import urllib.request
from datetime import datetime, time

from PIL import Image

from . import charts, sources

WEAK = {1: 2, 2: 4, 3: 1, 4: 5, 5: 3}  # hệ boss → hệ khắc nó
BOSS = {v: k for k, v in WEAK.items()}
HUES = {1: 0, 5: 43, 3: 138, 2: 208, 4: 300}  # màu biểu tượng: Fire đỏ, Iron vàng, Wind lục, Water lam, Electric tím
KEEP = 6  # số mùa gần nhất còn giữ
_IMAGE = re.compile(r"https://sg-cdn\.blablalink\.com/standalonesite/ugc/public/image/[\w/.-]+")


def _hue(im, x, y, r):
    """Hệ của biểu tượng quanh tâm (x, y), None nếu ở đó không có màu nào rõ."""
    hot = []
    for i in range(x - r, x + r):
        for j in range(y - r, y + r):
            h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in im.getpixel((i, j))))
            if s > .6 and v > .5:
                hot.append(h * 360)
    if len(hot) < r * r / 4:
        return None
    # Màu đỏ nằm hai bên mốc 0 nên đếm phiếu theo màu gần nhất, không lấy trung vị.
    votes = [min(HUES, key=lambda e: min(abs(h - HUES[e]), 360 - abs(h - HUES[e]))) for h in hot]
    top = max(HUES, key=votes.count)
    return top if votes.count(top) > len(votes) * .5 else None


def _open(data, size):
    return Image.open(io.BytesIO(data)).convert("RGB").resize(size)


# ponytail: tọa độ theo khuôn ảnh của mùa 44–47 (union) và 41–44 (solo). Nhà phát hành đổi khuôn thì trả None và người dùng tự chọn hệ.
def union_elements(data):
    im = _open(data, (900, 1200))
    weak = [_hue(im, 377, 417 + round(178.3 * i), 17) for i in range(5)]
    return [BOSS[w] for w in weak] if None not in weak and len(set(weak)) == 5 else None


def union_bosses(data, elements):
    """[{"name", "band"}] theo thứ tự trong ảnh; None nếu chữ không đọc được hoặc hệ khắc bằng chữ không khớp màu biểu tượng."""
    try:
        rows = charts.bosses(Image.open(io.BytesIO(data)))
    except ValueError:
        return None
    if [b["weak"] for b in rows] != [sources.ELEMENTS[WEAK[e]] for e in elements]:
        return None
    return [{"name": b["name"], "band": b["band"]} for b in rows]


def solo_element(data):
    im = _open(data, (1000, 563))
    boss, weak = _hue(im, 553, 284, 20), _hue(im, 680, 284, 20)
    return boss if boss and WEAK[boss] == weak else None


def _image(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"}), timeout=20) as r:
        return r.read(20_000_000)


def _when(m, posted):
    day = sources._near(m, posted)
    return day and datetime.combine(day, time(int(m["h"]), int(m[0][-2:])), sources.UTC9)


def parse(posts):
    """Mỗi bài công bố một mùa, cũ trước: {id, kind, start, end, image, boss?}. Bài không đủ ngày thì bỏ qua."""
    out = []
    for p in posts:
        kind = re.search(r"(union) raid enemy list|(solo) raid start notice", p.get("title") or "", re.I)
        if not kind:
            continue
        text, posted = sources._text(p.get("content")), sources._posted(p)
        times = [_when(m, posted) for m in sources._DATE.finditer(text) if m["h"]][:2]
        if not times or None in times:
            continue
        # Bài đăng khi mùa đã mở chỉ ghi "Until …": lấy giờ đăng làm lúc bắt đầu.
        start = times[0] if len(times) == 2 else datetime.fromtimestamp(int(p["created_on"]), sources.UTC9)
        if start >= times[-1]:
            continue
        image, boss = _IMAGE.search(p.get("content") or ""), re.search(r"Boss for this season is ([^.]+)\.", text)
        out.append({"id": str(p["post_uuid"]), "kind": kind[0].split()[0].lower(), "start": start.isoformat(), "end": times[-1].isoformat(),
                    "image": image and image[0], **({"boss": boss[1].strip()} if boss else {})})
    return sorted(out, key=lambda r: r["start"])


def scan(posts, known):
    """Gộp bài mới với các mùa đã biết. Ảnh chỉ tải một lần; ảnh chưa đọc được thì thử lại ở lần cào sau."""
    old = {r["id"]: r for r in known}
    out = []
    for r in {**old, **{r["id"]: r for r in parse(posts)}}.values():
        r = {**r, "elements": (old.get(r["id"]) or {}).get("elements")}
        if "bosses" in (old.get(r["id"]) or {}):
            r["bosses"] = old[r["id"]]["bosses"]
        names = r["kind"] == "union" and "bosses" not in r and charts.tesseract()  # máy không có tesseract thì chỉ có hệ, người dùng tự chọn tên
        if r["image"] and (not r["elements"] or names):
            try:
                data = _image(r["image"])
                one = None if r["kind"] == "union" else solo_element(data)
                r["elements"] = union_elements(data) if r["kind"] == "union" else [one] if one else None
                if names and r["elements"]:
                    r["bosses"] = union_bosses(data, r["elements"])
            except Exception:  # ảnh hỏng hoặc mất mạng: vẫn báo ngày và đường dẫn ảnh, người dùng tự chọn hệ
                pass
        out.append(r)
    return sorted(out, key=lambda r: r["start"])[-KEEP:]
