"""Đọc nguồn công khai: lịch event, thông báo chính thức, shop điểm, bảng game. Không cần đăng nhập."""
import csv
import html
import io
import json
import re
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone

from . import raid
from .forecast import COST, MAX_SYNC, Event

UTC9 = timezone(timedelta(hours=9))
API = "https://api.blablalink.com/api/"
DYNAMICS = "ugc/direct/standalonesite/Dynamics/"
SHOP = "lip/direct/commodity/Commodity/GetCommodityList"
POST_URL = "https://www.blablalink.com/post/detail?post_uuid="
HEADERS = {
    "content-type": "application/json", "x-language": "en", "x-channel-type": "2",
    "origin": "https://www.blablalink.com", "referer": "https://www.blablalink.com/", "user-agent": "Mozilla/5.0",
    "x-common-params": json.dumps({"game_id": "16", "area_id": "global", "source": "pc_web",
                                   "intl_game_id": "29080", "language": "en", "env": "prod"}),
}
MAX_PAGES = 60
FIRST_RUN_DAYS = 120  # đủ event để tính nhịp
NEWS = 10


def _get(url, body=None, headers=None):
    req = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None,
                                 headers or {"user-agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8-sig")


def _call(method, body):
    return json.loads(_get(API + method, body, HEADERS))


def _data(method, body):
    r = _call(method, body)
    if r.get("code") != 0 or not isinstance(r.get("data"), dict):
        raise ValueError(f"{method} trả về mã {r.get('code')}, cấu trúc lạ")
    return r["data"]


# --- Đọc chữ trong thông báo ---

MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
_DATE = re.compile(r"(?:(?:(?P<y>20\d\d)/)?(?P<m>\d{1,2})/(?P<d>\d{1,2})|(?P<d2>\d{1,2})\s+(?P<mon>" + "|".join(MONTHS)
                   + r")[a-z]*(?:,?\s*(?P<y2>20\d\d))?)(?:,?\s*(?:at\s+)?(?P<h>\d{1,2}):\d\d)?")


def _text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def _posted(post):
    return datetime.fromtimestamp(int(post["created_on"]), UTC9).date()


def _near(x, posted):
    """Ngày của một chỗ khớp _DATE, None nếu không có thật. Không ghi năm thì lấy năm cho ngày gần lúc đăng nhất."""
    month, day = int(x["m"] or MONTHS.index(x["mon"]) + 1), int(x["d"] or x["d2"])
    year, options = x["y"] or x["y2"], []
    for year in [int(year)] if year else (posted.year - 1, posted.year, posted.year + 1):
        try:
            options.append(date(year, month, day))
        except ValueError:
            pass
    return min(options, key=lambda o: abs(o - posted), default=None)


def _period(text, label, posted):
    """(bắt đầu hoặc None, ngày cuối còn hiệu lực) sau chữ `label`, hoặc None."""
    m = re.search(label + r"(.{0,110})", text, re.I)
    if not m:
        return None
    found = list(_DATE.finditer(m[1].split("(UTC")[0]))
    if not found:
        return None
    days = [_near(x, posted) for x in found[:2]]
    if None in days:
        return None
    end = days[-1]
    if found[:2][-1]["h"] and int(found[:2][-1]["h"]) < 12:  # hết lúc 04:59 thì hôm trước là ngày cuối
        end -= timedelta(days=1)
    return (days[0] if len(days) == 2 else None), end


def _story_name(title, text):
    """Tên event cốt truyện, hoặc None nếu bài nói về thứ khác (trang phục, minigame, cuộc thi…)."""
    title = re.sub(r"\s+", " ", title or "").strip()
    head = title.split(" | ")[0].split(" |『")[0]
    if re.search(r"giveaway|contest|commemoration|mini ?game|costume|cutscene|\bPV\b|\bOST\b|\bBGM\b|\braid\b|log-?in|co-?op|"
                 r"coordinated|recruit|maintenance|update|livestream|\barena\b", head, re.I):
        return None
    if re.search(r"story( 2| ii)? event", head, re.I):
        quoted = re.search(r"[「\[]([^」\]]+)[」\]]", head)
        # Phân biệt hoa thường: tên event viết hoa ("NEW THING") không bị cắt nhầm.
        name = quoted[1] if quoted else re.sub(
            r"\b(New|Fully Voiced|Collab(oration)?|Story (2 |II )?Event|[Ii]s [Oo]ngoing)\b", " ", head)
    else:
        # Bài báo trước: tiêu đề chỉ có tên event viết hoa, ví dụ 【GREAT VILLAIN UNION】.
        m = re.fullmatch(r"【([^】]+)】", head)
        if not m or not (m[1].upper() == m[1] or re.search(r"story event", text[:400], re.I)):
            return None
        name = m[1]
    return re.sub(r"\s+", " ", re.sub(r"[【】]", " ", re.sub(r"\bstory (2|ii)\b", " ", name, flags=re.I))).strip() or None


def _key(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _same(e, name, start, first, end):
    """Cùng tên; khác tên (lịch ghi khác thông báo) thì phải khớp cả hai đầu. Bài "Until …" không ghi ngày bắt đầu:
    chỉ coi là cùng event khi đăng quanh ngày event kia bắt đầu."""
    if _key(e.name) == _key(name):
        return True
    if start and e.sure:
        return abs(e.start - start).days <= 1 and abs(e.end - end).days <= 1
    return e.end == end and abs(e.start - first).days <= 5


def _absorb(events, name, start, end, fallback_start):
    """Thêm event, hoặc cập nhật ngày của event đã có. start=None khi thông báo không ghi ngày bắt đầu."""
    first = start or fallback_start
    near = [i for i, e in enumerate(events) if abs(e.start - first) < timedelta(days=60)]
    match = [i for i in near if _key(events[i].name) == _key(name)] or [i for i in near if _same(events[i], name, start, first, end)]
    if match:
        e = events[match[0]]
        begin = start or (e.start if e.sure else min(e.start, first))
        if begin <= end:
            events[match[0]] = Event(e.name, begin, end, sure=bool(start) or e.sure)
    elif first <= end and (end - first).days < 60:
        events.append(Event(name, first, end, sure=bool(start)))


def parse_events(posts):
    events = []
    for p in sorted(posts, key=lambda p: int(p["created_on"])):
        text, posted = _text(p.get("content")), _posted(p)
        name, period = _story_name(p.get("title"), text), _period(text, "Event Period", posted)
        if name and period:
            _absorb(events, name, *period, posted)
    return sorted(events, key=lambda e: e.start)


def _calendar_items(data):
    return data["version_event"]["items"]


def _last_day(ts):
    return (datetime.fromtimestamp(int(ts), UTC9) - timedelta(hours=5)).date()


def parse_calendar(data):
    """Event cốt truyện trong lịch là mục có thưởng tiền event story."""
    out = []
    for e in _calendar_items(data):
        if "event_story_currency" in json.dumps(e.get("rewards") or []):
            name = (e.get("banner") or e["name"]).replace("EVENT_BANNER_", "")
            out.append(Event(name, datetime.fromtimestamp(int(e["start_time"]), UTC9).date(), _last_day(e["end_time"])))
    return out


def merge(*lists):
    """Gộp nhiều nguồn; danh sách sau cập nhật ngày, tên giữ theo danh sách trước."""
    events = []
    for lst in lists:
        for e in lst:
            _absorb(events, e.name, e.start if e.sure else None, e.end, e.start)
    return sorted(events, key=lambda e: e.start)


ELEMENTS = {1: "Fire", 2: "Water", 3: "Wind", 4: "Electric", 5: "Iron"}  # mùa raid nào cũng có đủ năm hệ


# --- Bảng event kèm link bài thông báo, để xem; dự đoán không đọc bảng này ---

BOARD = (("Co-op", r"co-?op battle start", r"battle is \[([^\]]+)\]"),
         ("Tuyển Nikke", r"recruitment|new nikke", r"Nikke \[([^\]]+)\]|【([^】]+)】"),
         ("Mini game", r"mini ?game:", r"mini ?game: *([^】]+)"))


def _row(kind, name, start, end, url=None, img=None):
    return {"id": f"{kind}:{_key(name)}", "kind": kind, "name": name, "start": start and start.isoformat(), "end": end.isoformat(), "url": url, "img": img}


def _cover(post):
    """Ảnh bìa nằm ngang đầu tiên; ảnh dọc là bảng luật chơi, không làm bìa được."""
    size = lambda u: [int(n) for n in re.findall(r"(?:height|width)=(\d+)", u)]  # noqa: E731
    return next((u for u in post.get("pic_urls") or [] if len(size(u)) == 2 and size(u)[1] > size(u)[0]), None)


def parse_board(posts, known=()):
    """Mỗi event một dòng, link tới bài mới nhất. Bài chỉ ghi "Until …" thì giữ ngày bắt đầu của bài trước, không đoán."""
    out = {b["id"]: b for b in known}
    for p in sorted(posts, key=lambda p: int(p["created_on"])):
        title, text, posted = _text(p.get("title")), _text(p.get("content")), _posted(p)
        # Tìm trong lời bài trước, tiêu đề sau: bài tuyển nhiều Nikke không ghi tên trong ngoặc thì lấy tiêu đề.
        kind, name = next(((k, next(filter(None, m.groups()))) for k, t, n in BOARD
                           if re.search(t, title, re.I) and (m := re.search(n, f"{text} {title}", re.I))), ("Cốt truyện", None))
        name = name or _story_name(p.get("title"), text)
        period = name and _period(text, r"(?:Period|following time)", posted)
        if not period:
            continue
        row = _row(kind, name.strip(), *period, POST_URL + str(p["post_uuid"]), _cover(p))
        old = out.get(row["id"])
        if old and old["end"] >= posted.isoformat():
            row |= {"start": row["start"] or old["start"], "img": row["img"] or old.get("img")}
        out[row["id"]] = row
    return list(out.values())


def calendar_board(data, known):
    """Lịch chính thức có ngày đúng nhưng không có link: sửa ngày cho dòng đã biết, chưa biết thì thêm dòng không link."""
    from .skills import cdn_path  # skills cũng dùng file này, nên không nhập ở đầu được
    banner = lambda i: i.get("banner") and CDN + cdn_path(f"schedule/banner/{i['banner']}.webp")  # noqa: E731
    found = [("Tuyển Nikke", c["name"], i) for i in (data.get("character_gacha") or {}).get("items") or [] for c in i.get("characters") or []]
    found += [("Đăng nhập", i["name"], i) for i in _calendar_items(data) if "LOGIN" in (i.get("banner") or "")]
    out = {b["id"]: b for b in known}
    for kind, name, i in found:
        row = _row(kind, name, datetime.fromtimestamp(int(i["start_time"]), UTC9).date(), _last_day(i["end_time"]))
        old = out.get(row["id"]) or row
        out[row["id"]] = {**row, "url": old["url"], "img": banner(i) or old.get("img")}
    for i in (i for part in data.values() for i in (part or {}).get("items") or [] if i.get("banner")):
        for b in (b for b in out.values() if not b.get("img") and _key(b["name"]) == _key(i["banner"].removeprefix("EVENT_BANNER_"))):
            out[b["id"]] = {**b, "img": banner(i)}
    return list(out.values())


def board(public, today, back=0):
    """Mọi event đang mở hoặc sắp mở, hết hạn sớm đứng trước. back: lấy thêm event đã hết trong chừng ấy ngày."""
    since = (today - timedelta(days=back)).isoformat()
    posts = {b["id"]: b for b in public.get("board", [])}
    rows = [b for b in public.get("board", []) if b["kind"] != "Cốt truyện"]
    for e in public["events"]:
        post = posts.get(f"Cốt truyện:{_key(e['name'])}", {})
        rows.append({**e, "id": f"Cốt truyện:{_key(e['name'])}", "kind": "Cốt truyện", "start": e["start"] if e.get("sure", True) else None,
                     "url": post.get("url"), "img": post.get("img")})
    rows += [{"id": r["id"], "kind": f"{r['kind'].capitalize()} raid", "name": r.get("boss") or "Boss " + (", ".join(ELEMENTS[e] for e in r.get("elements") or []) or "chưa công bố"),
              "start": r["start"][:10], "end": _last_day(datetime.fromisoformat(r["end"]).timestamp()).isoformat(), "url": POST_URL + r["id"], "img": r.get("image")} for r in public.get("raids", [])]
    return sorted(({k: r.get(k) for k in ("id", "kind", "name", "start", "end", "url", "img")} for r in rows if r["end"] >= since), key=lambda r: r["end"])


# --- Quà ---

BOX = {"growth set": ("credit", "data", "dust"), "core dust": ("dust",), "credit": ("credit",), "battle data": ("data",)}
_BOX_A = re.compile(r"(Growth Set|Core Dust|Credit|Battle Data)[^\d\-×]{0,14}?\(?(\d{1,2})H\)?\s*[x×]\s*(\d+)", re.I)


def _boxes(text):
    out = {}
    for kind, hours, count in _BOX_A.findall(text):
        for res in BOX[kind.lower()]:
            slot = out.setdefault(res, {})
            slot[hours] = slot.get(hours, 0) + int(count)
    return out


def parse_gifts(posts):
    out = []
    for p in posts:
        text, title, posted = _text(p.get("content")), _text(p.get("title")), _posted(p)
        base = {"id": "post:" + str(p["post_uuid"]), "title": title, "date": posted.isoformat(),
                "url": POST_URL + str(p["post_uuid"])}
        m = re.search(r"(?:Redemption Code|CD-?Key)s?:?\s(.{0,200}?)Redemption Period", text)
        codes = re.findall(r"\b(?=[A-Z0-9]*[A-Z]{4})[A-Z0-9]{8,}\b", m[1]) if m else []
        if codes:
            period = _period(text, "Redemption Period", posted)
            out.append({**base, "kind": "mã", "codes": codes, "boxes": _boxes(text),
                        "until": period[1].isoformat() if period else None})
        elif re.search(r"compensat|gift", title + text, re.I) and (boxes := _boxes(text)):
            out.append({**base, "kind": "bù", "boxes": boxes, "until": None})
    return out


def parse_logins(data):
    return [{"id": f"login:{e.get('banner') or e['name']}:{e['end_time']}", "kind": "đăng nhập", "title": e["name"],
             "until": _last_day(e["end_time"]).isoformat(), "boxes": {},
             "rewards": [r["name"] for r in e.get("rewards") or []]}
            for e in _calendar_items(data) if "LOGIN" in (e.get("banner") or "")]


def parse_shop(data):
    """Chỉ giữ món là hộp tài nguyên; đồ khác không ảnh hưởng tới sync."""
    items = next(v for v in data.values() if isinstance(v, list))
    out = []
    for i in items:
        name = i["commodity_name"].replace("[Global]", "").strip()
        if boxes := _boxes(name.replace(" Set Case", "")):
            out.append({"id": "shop:" + i["exchange_commodity_id"], "kind": "shop điểm", "title": name, "boxes": boxes,
                        "price": i["commodity_price"], "until": None})
    if not out:
        raise ValueError("không nhận ra hộp tài nguyên nào trong shop")
    return out


# --- Cào ---

def _official_posts(since):
    """Mới nhất trước. Dừng khi cả trang đều cũ hơn `since`, vì đầu danh sách có thể có bài ghim cũ."""
    posts, cursor = [], ""
    for _ in range(MAX_PAGES):
        page = _data(DYNAMICS + "GetPostList", {"plate_id": 43, "plate_unique_id": "official", "limit": 10,
                                                "next_page_cursor": cursor, "order_by": 1, "regions": ["en"]})
        posts += page["list"]
        info = page["page_info"]
        if info["is_finish"] or not page["list"] or max(_posted(p) for p in page["list"]) < since:
            break
        cursor = info["next_page_cursor"]
    return posts


def _by_id(new, old):
    seen = {x["id"] for x in new}
    return new + [x for x in old if x["id"] not in seen]


ARENA_DAYS = 45  # bài cũ hơn thì không còn phản ánh đội hình đang được dùng
X_EVERY = timedelta(hours=12)  # X tính tiền theo bài đọc, nên chỉ 2 lần/ngày, mỗi lần 10 bài
X_QUERY = '(NIKKE OR ニケ OR 니케) ("special arena" OR "champion arena" OR アリーナ OR 아레나) has:images -is:retweet'


def _today():
    return datetime.now(UTC9).date()


def _said(names, text):
    """Tên Nikke được nhắc trong bài. Tên dài xét trước, để "Anis: Star" không bị tính thành "Anis"."""
    return sorted(set(re.findall(r"(?<![A-Za-z])(?:" + "|".join(map(re.escape, sorted(names, key=len, reverse=True))) + r")(?![A-Za-z])", text))) if names else []


def arena_posts(names=(), pages=1):
    """Bài về arena trên blablalink, mới nhất trước, kèm tên Nikke được nhắc trong bài để đo ai đang được dùng nhiều."""
    out = {}
    for word in ("arena", "PVP", "champion arena"):
        cursor = ""
        for _ in range(pages):
            page = _data(DYNAMICS + "SearchPost", {"keyword": word, "limit": "20", "search_type": 0, "plate_unique_id": "",
                                                   "nextPageCursor": cursor})
            for p in page["list"]:
                title, posted = _text(p.get("title")), _posted(p)
                if re.search(r"arena|pvp", title, re.I) and posted >= _today() - timedelta(days=ARENA_DAYS):
                    out[str(p["post_uuid"])] = {"id": str(p["post_uuid"]), "title": title, "date": posted.isoformat(),
                                                "url": POST_URL + str(p["post_uuid"]), "source": "blablalink",
                                                "names": _said(names, f"{title}\n{_text(p.get('content'))}")}
            info = page.get("page_info") or {}
            cursor = info.get("next_page_cursor") or ""
            if info.get("is_finish") or not cursor:
                break
    return sorted(out.values(), key=lambda p: p["date"], reverse=True)


def x_posts(token, names=()):
    query = urllib.parse.urlencode({"query": X_QUERY, "max_results": 10, "tweet.fields": "created_at"})
    data = json.loads(_get("https://api.x.com/2/tweets/search/recent?" + query, headers={"authorization": f"Bearer {token}"}))
    return [{"id": "x:" + t["id"], "title": _text(t["text"])[:140], "date": t["created_at"][:10],
             "url": "https://x.com/i/status/" + t["id"], "source": "X", "names": _said(names, _text(t["text"]))} for t in data.get("data", [])]


def fetch_all(known, x_token=None, names=()):
    """Cào mọi nguồn. Nguồn nào lỗi thì giữ phần đã biết và ghi vào errors."""
    today = datetime.now(UTC9).date()
    last = known.get("fetched_at")
    fresh = not last or any("img" not in b for b in known.get("board", [{}]))  # bản cũ chưa từng lưu bảng event kèm ảnh bìa: đọc lại đủ xa một lần
    since = (datetime.fromisoformat(last).date() if last else today) - timedelta(days=FIRST_RUN_DAYS if fresh else 7)
    out = {"events": list(known["events"]), "gifts": list(known["gifts"]), "news": list(known["news"]),
           "raids": list(known.get("raids", [])), "board": [b for b in known.get("board", []) if b["end"] >= (today - timedelta(days=60)).isoformat()], "pvp": list(known.get("pvp", [])), "x_at": known.get("x_at"), "errors": [], "fetched_at": last}

    def official():
        posts = _official_posts(since)
        if not posts:
            raise ValueError("không có bài nào")
        out["events"] = merge(out["events"], parse_events(posts))
        out["gifts"] = _by_id(parse_gifts(posts), out["gifts"])
        out["news"] = _by_id([{"id": str(p["post_uuid"]), "title": _text(p["title"]), "date": _posted(p).isoformat(),
                               "url": POST_URL + str(p["post_uuid"])} for p in posts[:NEWS]], out["news"])[:NEWS]
        out["raids"] = raid.scan(posts, out["raids"])
        out["board"] = parse_board(posts, out["board"])
        # Chỉ ghi mốc khi kênh thông báo đọc được, để lần sau đọc bù đủ phần bị lỡ.
        out["fetched_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")

    def calendar():
        data = _data(DYNAMICS + "GetCalendarDetail", {})
        out["events"] = merge(out["events"], parse_calendar(data))
        out["gifts"] = _by_id(parse_logins(data), out["gifts"])
        out["board"] = calendar_board(data, out["board"])

    def shop():
        items = parse_shop(_data(SHOP, {"game_id_list": ["29080"], "page_num": 1, "page_size": 50, "is_bind_lip": False}))
        out["gifts"] = _by_id(items, [g for g in out["gifts"] if g.get("kind") != "shop điểm"])

    def arena():
        oldest = (_today() - timedelta(days=ARENA_DAYS)).isoformat()
        counted = [p for p in out["pvp"] if p["source"] == "X" or ("names" in p and p["date"] >= oldest)]
        out["pvp"] = _by_id(arena_posts(names, 1 if any("names" in p for p in counted) else 3), counted)  # lần đầu đọc sâu, sau đó chỉ thêm bài mới

    def x():
        if not x_token or (out["x_at"] and datetime.now(timezone.utc) - datetime.fromisoformat(out["x_at"]) < X_EVERY):
            return
        out["x_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")  # ghi trước, hỏng cũng không gọi dồn
        out["pvp"] = [p for p in out["pvp"] if p["source"] != "X"] + x_posts(x_token, names)

    for name, step in (("Thông báo chính thức", official), ("Lịch event", calendar), ("Shop đổi điểm", shop),
                       ("Bài về arena", arena), ("X", x)):
        try:
            step()
        except Exception as e:  # nguồn ngoài hỏng kiểu gì cũng không được làm mất dữ liệu đã có
            out["errors"].append(f"{name}: {e}")
    return out


# --- Đối chiếu bảng game hằng tuần ---

RAW = "https://raw.githubusercontent.com/"
CDN = "https://sg-tools-cdn.blablalink.com/"
NIKKE_LIST_URL = CDN + "yl-57/hd-03/1bf030193826e243c2e195f951a4be00.json"
NIKKE_IDS_URL = CDN + "kx-19/bc64a706accd3c7ec1f9a9f2afd8f1bc.json"
ARENA_URL = RAW + "williamchong/nikke-arena-planner/HEAD/app/data/"


def nikke_lists():
    """Danh sách Nikke và bảng mã chính thức, dạng chữ để so xem có đổi không."""
    return [_get(u) for u in (NIKKE_LIST_URL, NIKKE_IDS_URL)]


def arena_tables():
    """Nhân vật và đội hình của nikke-arena-planner. Nguồn này do cộng đồng giữ nên Nikke mới thường vào chậm."""
    return [json.loads(_get(ARENA_URL + f)) for f in ("characters.json", "templates.json")]

COST_URLS = (RAW + "SkyXMoon/NikkeAssets/HEAD/global/staticdata/csv/CharacterLevelTable.csv",
             RAW + "coolguydlm123/nikkecsvlibrary/HEAD/Data/CharacterLevelTable.csv")
CAP_URL = "https://sg-tools-cdn.blablalink.com/pg-11/c8cc79fb04fb057ff8f8fa178cf7043a.json"  # roledata của một nhân vật trên ShiftyPad


def _read_costs(text):
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        r = {k.lower().replace("_", ""): v for k, v in r.items() if k}
        out[int(r["level"])] = tuple(int(r[k]) for k in ("gold", "characterexp", "characterexp2"))
    return out


def official_cap():
    return len(json.loads(_get(CAP_URL))["character_level_attack_list"])


def check_tables():
    """Cảnh báo khi bảng chi phí hoặc trần level ở nguồn đã khác bảng đang dùng. Không tự thay bảng."""
    warnings = []
    for url in COST_URLS:
        source = url.removeprefix(RAW).split("/HEAD/")[0]
        try:
            diff = [lv for lv, cost in _read_costs(_get(url)).items() if lv in COST and COST[lv] != cost]
        except Exception as e:
            warnings.append(f"Không đối chiếu được bảng chi phí với {source}: {e}")
            continue
        if diff:
            warnings.append(f"Bảng chi phí khác nguồn {source} ở {len(diff)} level, từ Lv.{min(diff)} đến Lv.{max(diff)}")
    try:
        if (cap := official_cap()) != MAX_SYNC:
            warnings.append(f"Trần level chính thức là {cap}, bảng đang dùng dừng ở {MAX_SYNC}")
    except Exception as e:
        warnings.append(f"Không đọc được trần level chính thức: {e}")
    return warnings
