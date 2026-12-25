"""Đọc bảng trong ảnh: ảnh tự vẽ có đáp án, và ảnh công bố boss thật (đã thu nhỏ). Điều quan trọng nhất là sai thì phải từ chối."""
import random
from datetime import date
from io import BytesIO

import pytest
from PIL import Image, ImageDraw, ImageFont
from test_raid import image

from server import champion, charts, raid

needs_ocr = pytest.mark.skipif(not charts.tesseract(), reason="máy không có tesseract")
rnd = random.Random(7)
FACES = {c: Image.frombytes("RGB", (8, 8), bytes(rnd.randrange(30, 200) for _ in range(192))).resize((128, 128), Image.BICUBIC) for c in range(1, 31)}
BANK = charts.icons(FACES)


def text(d, xy, s, size, fill="black"):
    d.text(xy, s, fill=fill, font=ImageFont.load_default(size))


def strip(im, x, y, codes, side=70):
    for i, c in enumerate(codes):
        im.paste(FACES[c].resize((side, side)), (x + i * (side + 4), y))


def counters(rows):
    im = Image.new("RGB", (1200, 60 + 150 * len(rows)), "white")
    d = ImageDraw.Draw(im)
    for n, (foe, ids, win, foe_share, share) in enumerate(rows):
        y = 40 + 150 * n
        strip(im, 60, y, foe), strip(im, 620, y, ids)
        text(d, (60, y + 74), f"games - {foe_share}%", 22), text(d, (620, y + 74), f"{win}  {share}%", 22, "darkred")
    return im


def matrix(teams, scores, shares):
    n = len(teams)
    im = Image.new("RGB", (1200, 90 * n + 60 + 100 * n), "white")
    d = ImageDraw.Draw(im)
    for i in range(n):
        for j in range(n):
            x, y = 200 + 160 * j, 20 + 90 * i
            d.rectangle((x, y, x + 155, y + 85), fill=(214, 214, 214) if i == j else (30, 80, 200) if scores[i, j][0] > scores[i, j][1] else (225, 120, 110))
            if i != j:
                w, lost = scores[i, j]
                fill = "white" if w > lost else "black"
                text(d, (x + 35, y + 10), f"{w}-{lost}", 26, fill), text(d, (x + 30, y + 50), f"{100 * w / (w + lost):.1f}% ({w + lost})", 17, fill)
        y = 90 * n + 60 + 100 * i
        strip(im, 60, y, teams[i], 64), text(d, (460, y + 4), f"team {shares[i]}%", 24)
    return im


TEAMS = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 15], [16, 17, 18, 19, 20], [21, 22, 23, 24, 25]]
PAIRS = [[0, 1, 32, 7], [0, 2, 21, 17], [0, 3, 1, 17], [0, 4, 21, 7], [1, 2, 9, 24], [1, 3, 18, 23], [1, 4, 5, 20], [2, 3, 5, 14], [2, 4, 1, 35], [3, 4, 17, 14]]
BOTH = {(a, b): (w, lost) for a, b, w, lost in PAIRS} | {(b, a): (lost, w) for a, b, w, lost in PAIRS} | {(i, i): (0, 0) for i in range(5)}


@needs_ocr
def test_matrix_is_read_exactly():
    got = charts.matchups(matrix(TEAMS, BOTH, [61.6, 54.6, 46.8, 65.7, 69.6]), BANK)
    assert got["versus"] == PAIRS and [t["ids"] for t in got["teams"]] == TEAMS and [t["win"] for t in got["teams"]] == [61.6, 54.6, 46.8, 65.7, 69.6]


@needs_ocr
def test_matrix_with_two_cells_that_disagree_is_refused():
    with pytest.raises(ValueError, match="đối xứng"):
        charts.matchups(matrix(TEAMS, {**BOTH, (1, 0): (8, 32)}, [61.6, 54.6, 46.8, 65.7, 69.6]), BANK)


@needs_ocr
def test_counter_rows_that_do_not_add_up_are_dropped():
    rows = [(TEAMS[i % 5], [*TEAMS[(i + 1) % 5][:4], 26 + i % 5], "12-4", 44.5 + i, "75.0") for i in range(8)]
    rows[2] = (*rows[2][:2], "21-4", 40.5, "75.0")  # 21-4 là 84%, không phải 75%
    got = charts.matchups(counters(rows), BANK)["counters"]
    assert [r["win"] for r in got] == [44.5, 45.5, 47.5, 48.5, 49.5, 50.5, 51.5] and all((r["w"], r["l"]) == (12, 4) for r in got)
    assert [r["ids"] for r in got] == [r[1] for i, r in enumerate(rows) if i != 2]


def test_other_pictures_are_refused():
    for im in (Image.new("RGB", (1200, 1500), "white"), Image.open(BytesIO(image("union47.jpg")))):
        with pytest.raises(ValueError):
            charts.matchups(im, BANK)
        with pytest.raises(ValueError):
            charts.picks(im, BANK, {}, {})
        with pytest.raises(ValueError):
            charts.squads(im, {}, {})


def test_korean_names_match_exactly_or_not_at_all():
    names = {1: "아니스", 2: "아니스 : 스타", 3: "마스트", 4: "베이", 5: "미하라 : 본딩 체인", 6: "홍련", 7: "홍련 : 흑영"}
    assert charts.named("마니스", names) == 1 and charts.named("베미", names) == 4  # tesseract nhầm ㅇ với ㅁ
    assert charts.named("미하라 본딩", names) == 5  # bảng viết tắt phần đuôi
    assert charts.named("홍련", names) == 6
    assert charts.named("메스트", names) is None  # biệt danh của một nhân vật khác, không được sửa thành 마스트


@needs_ocr
@pytest.mark.parametrize("name, elements, bosses", [
    ("names46.jpg", [4, 2, 3, 5, 1], ["Obelisk", "Crystal Armor", "Alteisen", "Rebuild Armstrong", "Black Smith"]),
    ("names47.jpg", [2, 1, 4, 5, 3], ["Sinister", "Heavy Metal", "Mother Whale", "Rebuild Spook", "Modernia"])])
def test_boss_names_and_range_come_from_the_official_picture(name, elements, bosses):
    data = image(name)
    got = raid.union_bosses(data, elements)
    assert [charts.flat(b["name"]) for b in got] == [charts.flat(b) for b in bosses]
    assert all(b["band"] in ("close", "mid", "far") for b in got)
    assert raid.union_bosses(data, elements[::-1]) is None  # chữ và màu nói khác nhau thì không dùng


CHAMPION = {"date": "2026-12-16", "teams": [{"ids": ["a"], "win": 50}], "versus": [], "counters": [], "sets": [], "levels": {}}
PICKS = {"arena": {"date": "2026-12-24", "bands": {"100": [1]}}}


def test_view_prefers_the_newer_table_and_hides_teams_with_unknown_nikkes():
    today, slug = date(2026, 12, 30), {i: f"n{i}" for i in range(1, 21)}
    state = {"parts": {"matrix": {"at": "2026-12-28", "teams": [{"ids": [1, 2, 3, 4, 5], "win": 60}, {"ids": [1, 2, 3, 4, 99], "win": 55}, {"ids": [6, 7, 8, 9, 10], "win": 40}], "versus": [[0, 1, 9, 1], [0, 2, 8, 2]]},
                       "picks": {"at": "2026-12-10", "url": "", "bands": {"100": [2]}}},
             "used": [{"at": "2026-12-24", "ids": [11, 12, 13, 14, 15]}, {"at": "2026-12-24", "ids": [15, 14, 13, 12, 11]}, {"at": "2026-09-01", "ids": [1, 2, 3, 4, 6]}]}
    c, p = champion.view(state, CHAMPION, PICKS, slug, today)
    assert [t["win"] for t in c["teams"]] == [60, 40] and c["versus"] == [[0, 1, 8, 2]]
    assert p["arena"]["bands"] == {"100": [1]}  # bảng đi kèm mới hơn
    assert len(c["used"]) == 1 and c["date"] == "2026-12-28" and c["fade"] == {"matrix": 1, "counters": 1, "sets": 1, "teams": 1}
    empty, _ = champion.view({}, CHAMPION, PICKS, slug, today)
    assert empty["teams"] == CHAMPION["teams"] and empty["used"] == []


def test_old_tables_count_for_less():
    assert champion.fade("2026-12-16", date(2027, 1, 10)) == 1
    assert champion.fade("2026-12-16", date(2027, 3, 16)) == .5
    assert champion.fade("2026-12-16", date(2027, 5, 15)) == .25


def test_each_post_is_read_once_and_a_failed_one_waits_for_the_next_round(monkeypatch):
    author, ts = next(iter(champion.AUTHORS)), 1798000000  # 23/12/2026
    monkeypatch.setattr(charts, "tesseract", lambda: "/bin/true")
    monkeypatch.setattr(champion, "posts", lambda: [{"post_uuid": k, "created_on": ts + i, "user": {"intl_openid": author}} for i, k in enumerate(["mạng", "lạ", "tốt"])])
    read, down = [], [True]

    def fake(p, tools):
        read.append(p["post_uuid"])
        if p["post_uuid"] == "mạng" and down[0]:
            raise OSError("mất mạng")
        if p["post_uuid"] == "lạ":
            raise IndexError("ảnh lạ")
        return {"picks": {"100": [1]}, "used": [[1, 2, 3, 4, 5]]}
    monkeypatch.setattr(champion, "read_post", fake)
    state, today = {}, date(2026, 12, 25)
    with pytest.raises(OSError):
        for state in champion.refresh(state, {}, {}, today):
            pass
    assert read == ["tốt", "lạ", "mạng"] and state["seen"] == ["tốt", "lạ"] and state["parts"]["picks"]["bands"] == {"100": [1]}
    down[0] = False
    for state in champion.refresh(state, {}, {}, today):
        pass
    assert read[3:] == ["mạng"] and len(state["used"]) == 2
    assert list(champion.refresh(state, {}, {}, today)) == []


def test_a_broken_picture_is_skipped_but_a_lost_connection_is_not(monkeypatch):
    class Reply:
        def __init__(self, data): self.data = data
        def __enter__(self): return self
        def __exit__(self, *_): return False
        def read(self, _): return self.data

    def gone(*_, **__):
        raise champion.urllib.error.HTTPError("u", 404, "gone", {}, None)

    def down(*_, **__):
        raise champion.urllib.error.URLError("mất mạng")
    post = {"content": 'src="https://sg-cdn.example/a.png"', "user": {"intl_openid": list(champion.AUTHORS)[1]}}
    for reply in (lambda *_, **__: Reply(b"khong phai anh"), gone):
        monkeypatch.setattr(champion.urllib.request, "urlopen", reply)
        assert champion.read_post(post, {}) == {}
    monkeypatch.setattr(champion.urllib.request, "urlopen", down)
    with pytest.raises(OSError):
        champion.read_post(post, {})
