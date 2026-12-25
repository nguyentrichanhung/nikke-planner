"""Đóng gói cho máy đang chạy lệnh này: python packaging/build.py. Cần: pip install -r requirements.txt pyinstaller
Kết quả ở dist/: một tệp nén chứa chương trình, thư mục tiện ích và hướng dẫn. Tự chạy thử bản vừa đóng trước khi nén."""
import io
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from server import __version__  # noqa: E402

WIN, MAC = sys.platform == "win32", sys.platform == "darwin"
NAME = "NIKKE Planner" if WIN or MAC else "nikke-planner"
ARCH = {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64"}.get(platform.machine().lower(), platform.machine().lower())
TARGET = f"nikke-planner-{__version__}-{'windows' if WIN else 'macos' if MAC else 'linux'}-{ARCH}"
NOTE = """NIKKE Planner {v}

1. {run}
   Trang web tự mở ở http://127.0.0.1:8720
2. Mở chrome://extensions, bật "Chế độ dành cho nhà phát triển", bấm "Tải tiện ích đã giải nén"
   và chọn thư mục "extension" ở cạnh tệp này.
3. Trong trang cài đặt tự mở, dán link ShiftyPad của bạn rồi bấm "Lưu và đọc tài khoản".

Xem thử với dữ liệu giả: {demo}
Hướng dẫn đầy đủ / Full guide: https://github.com/nguyentrichanhung/nikke-planner
"""


def get(url, tries=1):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=10) as r:
                return r.read()
        except OSError:
            if i == tries - 1:
                raise
            time.sleep(1)


def smoke(exe):
    """Bật chương trình thật: chế độ xem thử phải mở đủ trang; chế độ thường phải tự tạo dữ liệu và đọc được nguồn công khai."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        env = {**os.environ, "PLANNER_NO_BROWSER": "1", "PLANNER_DB": str(Path(tmp) / "planner.db"), "PLANNER_PORT": "8755"}
        for args, port in ((["--demo"], 8730), ([], 8755)):
            log = open(Path(tmp) / f"{port}.log", "w+", encoding="utf-8", errors="replace")
            p = subprocess.Popen([str(exe), *args], env=env, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, cwd=tmp)
            try:
                base = f"http://127.0.0.1:{port}"
                assert b"NIKKE Planner" in get(base + "/", 60)
                state = json.loads(get(base + "/api/state"))
                files = zipfile.ZipFile(io.BytesIO(get(base + "/extension.zip"))).namelist()
                assert "nikke-planner/manifest.json" in files and not [f for f in files if ".test." in f], files
                assert get(base + "/favicon.ico") and get(base + "/icon.svg")
                if args:
                    assert state["account"]["sync"] == 612 and len(json.loads(get(base + "/api/union"))["members"]) == 30
                    assert json.loads(get(base + "/api/pvp"))["roster"]
                else:
                    assert Path(env["PLANNER_DB"]).exists()
                    for _ in range(150):  # mạng chậm thì lần đầu mất vài phút; nguồn ngoài có thể chặn máy dựng, nên chỉ in ra chứ không coi là hỏng
                        state = json.loads(get(base + "/api/state"))
                        if state.get("news"):
                            break
                        time.sleep(2)
                    print("Đọc nguồn công khai:", len(state.get("news") or []), "bài |", len(state.get("board") or []), "event |", state.get("warnings"))
            except BaseException:
                log.seek(0)
                print(log.read()[-4000:])
                raise
            finally:
                p.kill()
                p.wait()
                log.close()


def main():
    for out in (sys.stdout, sys.stderr):
        out.reconfigure(encoding="utf-8", errors="replace")
    work, dist = ROOT / "build", ROOT / "dist"
    ext = work / "extension"
    shutil.rmtree(work, ignore_errors=True)
    shutil.copytree(ROOT / "extension", ext, ignore=shutil.ignore_patterns("*.test.js"))
    data = [(ROOT / "server/static", "server/static"), (ROOT / "server/data", "server/data"), (ext, "extension")]
    subprocess.run([
        sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--console", "--name", NAME,
        "--icon", str(ROOT / "assets" / ("icon.icns" if MAC else "icon.ico")), "--paths", str(ROOT),
        "--hidden-import", "server.demo", "--hidden-import", "certifi",
        "--distpath", str(work / "out"), "--workpath", str(work / "pyi"), "--specpath", str(work),
        *[x for a, b in data for x in ("--add-data", f"{a}{os.pathsep}{b}")], str(ROOT / "packaging/launch.py")], check=True)
    folder, exe = work / "out" / NAME, NAME + (".exe" if WIN else "")
    shutil.copytree(ext, folder / "extension")
    for f in ("LICENSE", "THIRD_PARTY.md"):
        shutil.copy(ROOT / f, folder)
    run = (f'Bấm đúp "{exe}".' if WIN else
           f'Mở Terminal, chạy: xattr -dr com.apple.quarantine "<thư mục này>"\n   rồi bấm đúp "{exe}".' if MAC else f"Chạy ./{exe}")
    (folder / "README.txt").write_text(NOTE.format(v=__version__, run=run, demo=f'"{exe}" --demo' if WIN else f'"./{exe}" --demo'),
                                       encoding="utf-8-sig" if WIN else "utf-8")
    smoke(folder / exe)
    dist.mkdir(exist_ok=True)
    # tar giữ quyền chạy và liên kết của macOS, Linux
    out = shutil.make_archive(str(dist / TARGET), "zip" if WIN else "gztar", work / "out", NAME)
    print(out, round(os.path.getsize(out) / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
