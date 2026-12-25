"""Đọc ảnh trong bài đăng: chữ bằng tesseract (thêm gói tiếng Hàn), mặt Nikke bằng cách so với hình chính thức. Không chắc thì bỏ, không đoán."""
import io
import math
import os
import re
import shutil
import statistics
import subprocess
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageChops, ImageOps, ImageStat

SIZE, SQUARE = (12, 19), (16, 16)  # khung so mặt
X = (132, 202, 272, 361, 431, 501, 590, 660, 730)  # chín cột của bảng tỉ lệ chọn, ảnh rộng 810; ba cột một bậc burst
W, H, STEP_Y, FIRST = 57, 91, 124, 32
BANDS = ("100", "80", "50", "40", "20", "0")


def tesseract():
    """Đường dẫn bộ đọc chữ, None nếu máy chưa cài. Bản cài trên Windows và Homebrew thường không nằm trong PATH."""
    usual = (r"C:\Program Files\Tesseract-OCR\tesseract.exe", os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe"),
             "/opt/homebrew/bin/tesseract", "/usr/local/bin/tesseract")
    return shutil.which("tesseract") or next(filter(os.path.isfile, usual), None)


def read(im, lang="eng", psm=7, allow=None):
    """Chữ trong một vùng ảnh. Máy không có tesseract thì ném FileNotFoundError."""
    b = io.BytesIO()
    im.save(b, "PNG")
    cmd = [tesseract() or "tesseract", "-", "-", "--psm", str(psm), "-l", lang, *(["-c", "tessedit_char_whitelist=" + allow] if allow else [])]
    return subprocess.run(cmd, input=b.getvalue(), capture_output=True, timeout=30, check=True, env={**os.environ, "OMP_THREAD_LIMIT": "1"},
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.decode().strip()


def big(im, times=4):
    """Phóng to, thêm viền trắng: tesseract đọc chữ nhỏ sát mép rất kém. Nhận ảnh xám, chữ sẫm nền sáng."""
    im = ImageOps.autocontrast(im)
    return ImageOps.expand(im.resize((im.width * times, im.height * times), Image.LANCZOS), 10, 255)


def flat(name):
    return re.sub(r"[\W_]", "", name).lower()


def _hangul(name):
    """Tesseract hay nhầm ㅇ với ㅁ và ㅠ với ㅡ ở chữ nhỏ, nên coi mỗi cặp là một."""
    return unicodedata.normalize("NFD", flat(name)).replace("\u110b", "\u1106").replace("\u1172", "\u1173")


def named(said, names):
    """Mã của tên đọc được: khớp đúng, hoặc là phần đầu của đúng một tên dài (bảng hay viết tắt đuôi). Không khớp gần đúng: 메스트 là biệt danh, không phải 마스트."""
    said = _hangul(said)
    keys = defaultdict(list)
    for code, name in names.items():
        keys[_hangul(name)].append(code)
    hit = keys.get(said) or ([c for k, v in keys.items() if k.startswith(said) for c in v] if len(said) >= 9 else [])
    return hit[0] if len(hit) == 1 else None


def _vec(im, size=SIZE):
    v = [float(x) for x in im.resize(size, Image.BOX).tobytes()]
    m = sum(v) / len(v)
    v = [x - m for x in v]
    n = math.sqrt(math.sumprod(v, v)) or 1
    return [x / n for x in v]


def _opaque(im):
    im = im.convert("RGBA")
    white = Image.new("RGBA", im.size, "white")
    white.alpha_composite(im)
    return white.convert("RGB")


def icons(pictures):
    """Kho mặt cho bảng của みさ: hình si bỏ kênh trong suốt, thử thêm vài mức xén mép. pictures: {mã: ảnh si}."""
    return {c: [_vec(im.convert("RGBA").convert("RGB").crop((z, z, im.width - z, im.height - z)), SQUARE) for z in (0, 2, 4, 6, 8)] for c, im in pictures.items()}


def bank(pictures, ratio, zooms, tops, size=SIZE):
    """pictures: {mã: [ảnh]}. Mỗi ảnh cắt sẵn ở vài mức phóng và độ cao, vì người làm bảng cắt tay."""
    out = defaultdict(list)
    for code, ims in pictures.items():
        for im in ims:
            im = _opaque(im)
            w, h = im.size
            for z in zooms:
                cw, ch = w * z, w * z * ratio
                for t in tops:
                    out[code].append(_vec(im.crop((round((w - cw) / 2), round(h * t), round((w + cw) / 2), round(h * t + ch))), size))
    return out


def face(im, bank, codes, size=SIZE):
    """[(điểm, mã)] hai người giống nhất."""
    v = _vec(im.convert("RGB"), size)
    return sorted(((max(math.sumprod(v, r) for r in bank[c]), c) for c in codes if c in bank), reverse=True)[:2]


def picks(im, bank, names, steps):
    """Bảng tỉ lệ chọn của GameMeca: ({mức: [mã]}, {biệt danh: mã}). names: {mã: tên tiếng Hàn}, steps: {mã: bậc burst, 0 là mọi bậc}.

    Mỗi ô đọc hai cách, hình và tên; hai cách nói khác nhau thì bỏ ô đó. Khác khuôn hay quá nhiều ô không rõ thì ném ValueError."""
    im = im.convert("RGB")
    lines = [y for y in range(250, im.height) if min(max(im.getpixel((x, y))) for x in (4, 14, 24)) > 110]
    lines = [y for y in lines if y - 1 not in lines]
    if im.width != 810 or len(lines) != len(BANDS):
        raise ValueError(f"bảng tỉ lệ chọn đổi khuôn: rộng {im.width}, {len(lines)} vạch")
    cells = []
    for band, y, end in zip(BANDS, lines, [*lines[1:], im.height - 60]):
        for top in range(y + FIRST, end - H, STEP_Y):
            for i, x in enumerate(X):
                box = im.crop((x + 2, top + 2, x + W - 2, top + H - 2))
                if ImageStat.Stat(box.convert("L")).stddev[0] > 15:  # ô trống chỉ có một màu
                    cells.append((band, i // 3 + 1, box, ImageOps.invert(im.crop((x - 7, top + H + 3, x + W + 7, top + H + 24)).convert("L"))))

    def who(cell):
        band, step, box, label = cell
        text = read(label.resize((label.width * 4, label.height * 4), Image.LANCZOS), "kor")
        said = named(text, names) or named(read(big(label), "kor"), names)
        best = face(box, bank, [c for c in names if steps.get(c) in (0, step)])
        sure = best[0][1] if len(best) > 1 and best[0][0] >= .7 and best[0][0] - best[1][0] >= .1 else None
        return band, None if said and sure and said != sure else said or sure, {_hangul(text): sure} if sure and not said else {}
    with ThreadPoolExecutor(4) as pool:
        read_cells = list(pool.map(who, cells))
    out, nick, blank = {b: [] for b in BANDS}, {}, 0
    for band, code, alias in read_cells:
        nick |= alias
        if code:
            out[band].append(code)
        elif band != "0":
            blank += 1
    seen = [c for codes in out.values() for c in codes]
    main = len(seen) - len(out["0"])
    if len(set(seen)) != len(seen) or main < 15 or blank > main / 4:
        raise ValueError(f"bảng tỉ lệ chọn đọc không chắc: {main} ô rõ, {blank} ô không rõ, {len(seen) - len(set(seen))} trùng")
    return out, nick


def squads(im, names, nick):
    """Các đội của một người chơi vòng 64 rồi vòng 8 (bảng thứ hai của GameMeca). Chỉ lấy đội đọc được đủ năm tên."""
    if im.size != (810, 2750):
        raise ValueError(f"bảng đội của người chơi đổi khuôn: {im.size}")
    im = im.convert("L")
    jobs = [(x - 24, top, x + 143, top + 34) for card in range(5) for top in (274 + card * 530, 520 + card * 530) for x in (51, 199, 346, 494, 641)]

    def who(box):
        text = read(big(im.crop(box), 3), "kor")
        return named(text, names) or nick.get(_hangul(text))
    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(who, jobs))
    return [t for i in range(0, 50, 5) if None not in (t := codes[i:i + 5]) and len(set(t)) == 5]


def _runs(flags, least=1):
    out, start = [], None
    for i, on in enumerate([*flags, False]):
        if on and start is None:
            start = i
        elif not on and start is not None:
            if i - start >= least:
                out.append((start, i))
            start = None
    return out


def _bands(im):
    """Các dải ngang có hình trên nền sáng: [(y0, y1, [(x0, x1)])]. Mỗi cột sáng suốt chiều cao dải là một khe."""
    r, g, b = im.split()
    low, high = ImageChops.darker(ImageChops.darker(r, g), b), ImageChops.lighter(ImageChops.lighter(r, g), b)
    ink = ImageChops.lighter(low.point(lambda v: 255 * (v < 225)), ImageChops.subtract(high, low).point(lambda v: 255 * (v > 24)))
    rows = ink.resize((1, im.height), Image.BOX).tobytes()
    return [(y0, y1, _runs([v > 0 for v in ink.crop((0, y0, im.width, y1)).resize((im.width, 1), Image.BOX).tobytes()], 8))
            for y0, y1 in _runs([v > 28 for v in rows], im.width * .045)]


def _teams(im, band, bank):
    """Các đội năm người trong một dải; rỗng nếu dải không phải dải mặt. Có mặt mà không nhận ra thì ném ValueError."""
    y0, y1, runs = band
    h, near = y1 - y0, []
    for a, b in runs:  # gom các khối sát nhau; hai mặt dính liền cũng không sao vì chia đều cả dải làm năm
        if b - a < h * .9 or abs((b - a) / h - round((b - a) / h)) > .15:  # không rộng bằng một, hai… mặt: chữ hoặc ô tỉ số
            continue
        if near and a - near[-1][1] <= h * .08:
            near[-1][1] = b
        else:
            near.append([a, b])
    near = [(a, (b - a - h) / 4) for a, b in near if 4.9 < (b - a) / h < 5.35]
    if not 1 <= len(near) <= 2:
        return []
    faces = [(round(a + step * k), round(a + step * k) + h) for a, step in near for k in range(5)]
    out = []
    for a, b in faces:
        (score, code), (second, _) = face(im.crop((a, y0, b, y1)), bank, list(bank), SQUARE)
        if score < .75 or score - second < .1:
            raise ValueError(f"không nhận ra mặt ở ({a}, {y0}): {code} {score:.2f}, thứ nhì {second:.2f}")
        out.append((code, (a, b)))
    teams = [out[i:i + 5] for i in range(0, len(out), 5)]
    if any(len({c for c, _ in t}) != 5 for t in teams):
        raise ValueError(f"đội có người trùng ở dòng {y0}")
    return [([c for c, _ in t], t[0][1][0], t[-1][1][1]) for t in teams]


def _score(im, box):
    """(thắng, thua) trong một vùng ghi '12-1 … 92.3%'. Tỉ lệ in kèm phải đúng bằng tỉ lệ tính ra, không thì coi như đọc sai."""
    im = im.crop(box).convert("L")
    if ImageStat.Stat(im).mean[0] < 150:
        im = ImageOps.invert(im)

    seen = []
    for times, psm in ((3, 6), (2, 6), (3, 11)):
        text = read(big(im, times), psm=psm)
        for m in re.finditer(r"(\d+) ?[-–—] ?(\d+)", text):
            w, l = int(m[1]), int(m[2])
            share = 100 * w / (w + l) if w + l else -1
            said = f"{share:.0f}" if share in (0, 100) else f"{share:.1f}"
            if re.search(rf"(?<![\d.]){re.escape(said)} ?%" if w * l == 0 else rf"{re.escape(said)} ?%", text[m.end():]):
                seen.append((w, l))
                break
        # 37-0 và 7-0 cùng là 100%, tỉ lệ không bắt được lỗi: cần hai lần đọc giống nhau
        if seen and (0 not in seen[-1] or seen.count(seen[-1]) > 1):
            return seen[-1]
    raise ValueError(f"tỉ số không đọc được hoặc không khớp tỉ lệ ở {box}: {text!r}")


def _share(im, box):
    """Tỉ lệ thắng chung của một đội, ví dụ 65.7. Chữ Nhật đứng trước hay bị đọc thành số nên chỉ lấy hai chữ số sát dấu chấm."""
    im = im.crop(box).convert("L")
    got = {m[1] for t in (3, 2) if (m := re.search(r"(\d\d\.\d) ?%", read(big(im, t))))}
    if len(got) != 1 or not 15 < float(min(got)) < 95:
        raise ValueError(f"không đọc được tỉ lệ thắng ở {box}: {got}")
    return float(got.pop())


def _try(work, *args):
    try:
        return work(*args)
    except ValueError:
        return None


def matchups(im, bank):
    """Bảng thắng thua kiểu みさ: {"teams": [...], "versus": [[i, j, thắng, thua]]}, {"counters": [...]} hoặc {"sets": [...]}. Khác khuôn hay đọc không chắc thì ném ValueError."""
    im = im.convert("RGB")
    bands = _bands(im)
    faces = [(b, _try(_teams, im, b, bank)) for b in bands]
    found = [(b, t) for b, t in faces if t]
    with ThreadPoolExecutor(4) as pool:
        pairs = [x for x in found if len(x[1]) == 2]
        if len(pairs) >= 6:
            def row(x):
                (y0, y1, _), ((foe, a0, a1), (ids, b0, _)) = x
                foot = y1 + round((y1 - y0) * .45)
                win, share = _try(_score, im, (b0, y1 + 1, im.width, foot)), _try(_share, im, (a0, y1 + 1, a1 + 1, foot))
                return win and share and {"foe": foe, "ids": ids, "w": win[0], "l": win[1], "win": share}
            rows = [x for x in pool.map(row, pairs) if x]
            if not rows and len(found) == len(bands) == 15:  # bộ phòng thủ: năm hàng thẻ, mỗi hàng hai bộ, mỗi bộ ba đội không trùng người
                sets = [[t[0] for _, ts in found[k:k + 3] for t in ts if (t[1] > im.width / 2) == right] for k in range(0, 15, 3) for right in (False, True)]
                sets = [s for s in sets if len(s) == 3 and len({c for t in s for c in t}) == 15]
                if len(sets) >= 6:
                    return {"sets": sets}
            if len(rows) < 6:
                raise ValueError(f"bảng khắc chế chỉ đọc chắc {len(rows)} dòng")
            return {"counters": rows}
        n = len(found)
        rows = [b for b in bands if n and b[0] < found[0][0][0]]
        if n < 4 or any(len(t) != 1 for _, t in found) or len(rows) != n or any(t is None for _, t in faces):
            raise ValueError(f"không phải bảng thắng thua đã biết: {n} dải mặt, {len(rows)} dòng phía trên")
        cells = {}
        for i, (y0, y1, runs) in enumerate(rows):
            wide = statistics.median([b - a for a, b in runs if b - a > (y1 - y0) * 1.2] or [0])
            line = [r for r in runs if abs(r[1] - r[0] - wide) <= 6]
            if len(line) == n:
                del line[i]
            if len(line) != n - 1:
                raise ValueError(f"dòng tỉ số {i + 1} có {len(line)} ô")
            cells.update({(i, j): (a + 3, y0 + 3, b - 3, y1 - 3) for j, (a, b) in zip([j for j in range(n) if j != i], line)})
        got = dict(zip(cells, pool.map(lambda box: _try(_score, im, box), cells.values())))
        shares = list(pool.map(lambda f: _share(im, (f[1][0][2] + 8, f[0][0], im.width, (f[0][0] + f[0][1]) // 2 + 4)), found))
    versus = []
    for i in range(n):
        for j in range(i + 1, n):
            a, b = got[i, j], got[j, i]
            if not (a or b) or a and b and a != b[::-1]:
                raise ValueError(f"ô {i + 1}-{j + 1} và ô đối xứng không khớp: {a} {b}")
            versus.append([i, j, *(a or b[::-1])])
    return {"teams": [{"ids": t[0][0], "win": p} for (_, t), p in zip(found, shares)], "versus": versus}


def bosses(im):
    """Tên và tầm đứng của năm boss trong ảnh "THE UNION RAID ENEMY LIST": [{"name", "band", "weak"}]. Tên trong ảnh viết hoa hết."""
    im = im.convert("L")
    k = im.width / 900

    def one(i):
        name, reach, weak = (read(ImageOps.invert(im.crop(tuple(round(v * k) for v in (a, b + 178.3 * i, c, d + 178.3 * i)))))
                             for a, b, c, d in ((490, 298, 880, 336), (415, 380, 478, 398), (345, 380, 412, 398)))
        return {"name": name.title() if name.isupper() else name, "band": {"near": "close", "mid": "mid", "far": "far"}.get(reach.lower()), "weak": weak}
    with ThreadPoolExecutor(4) as pool:
        out = list(pool.map(one, range(5)))
    if any(len(flat(b["name"])) < 3 or not b["band"] for b in out):
        raise ValueError(f"không đọc được tên hoặc tầm của boss: {out}")
    return out
