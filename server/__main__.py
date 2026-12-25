"""Chạy: python -m server [--demo]"""
import os
import socket
import ssl
import sys
import tempfile
import threading
import webbrowser
from pathlib import Path

if sys.version_info < (3, 12):  # charts.py dùng math.sumprod
    sys.exit("NIKKE Planner cần Python 3.12 trở lên.")

import uvicorn

from . import __version__
from .app import create_app

APP = getattr(sys, "frozen", False)  # bản đóng gói sẵn


def home():
    """Nơi giữ planner.db và .env. Chạy từ mã nguồn thì là thư mục dự án; bản đóng gói thì là thư mục dữ liệu của người dùng, để cập nhật bản mới không mất gì."""
    if not APP:
        return Path(__file__).parent.parent
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local") / "NIKKE Planner"
    elif sys.platform == "darwin":
        base = Path.home() / "Library/Application Support/NIKKE Planner"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "nikke-planner"
    base.mkdir(parents=True, exist_ok=True)
    return base


def outside():
    """Để đọc được các trang https và gọi được chương trình khác, trên mọi máy."""
    where = ssl.get_default_verify_paths()
    if sys.platform != "win32" and not where.cafile and not (where.capath and os.listdir(where.capath)):  # Python trên macOS, bản đóng gói
        import certifi
        os.environ["SSL_CERT_FILE"] = certifi.where()
    if APP and sys.platform.startswith("linux"):  # bản đóng gói trỏ LD_LIBRARY_PATH vào thư viện của nó, tesseract và trình duyệt không được dùng lây
        old = os.environ.pop("LD_LIBRARY_PATH_ORIG", None)
        os.environ.pop("LD_LIBRARY_PATH", None)
        if old:
            os.environ["LD_LIBRARY_PATH"] = old


def stop(text):
    print(text, flush=True)
    if APP and sys.stdin and sys.stdin.isatty():  # mở bằng cách bấm đúp thì cửa sổ đóng ngay, phải chờ người dùng đọc
        input("Nhấn Enter để đóng.")
    sys.exit(1)


def main():
    for out in (sys.stdout, sys.stderr):  # Windows có thể dùng bảng mã không có chữ Việt
        if out:
            out.reconfigure(encoding="utf-8", errors="replace")
    outside()
    folder, demo = home(), "--demo" in sys.argv[1:]
    if (folder / ".env").exists():
        for line in (folder / ".env").read_text(encoding="utf-8").splitlines():
            key, eq, value = line.partition("=")
            if eq and not key.lstrip().startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip("\"'"))
    port = 8730 if demo else int(os.environ.get("PLANNER_PORT") or 8720)
    url = f"http://127.0.0.1:{port}"
    with socket.socket() as s:
        s.settimeout(1)
        if s.connect_ex(("127.0.0.1", port)) == 0:
            stop(f"Cổng {port} đang có chương trình khác dùng. Nếu NIKKE Planner đã chạy sẵn thì mở {url}; nếu không, đặt PLANNER_PORT khác trong {folder / '.env'}.")
    if demo:
        from .demo import fill
        db = Path(tempfile.mkdtemp(prefix="nikke-planner-demo-")) / "demo.db"
        app = create_app(db, background=False)
        fill(app.state.store)
        print("Bản xem thử với tài khoản và union giả, không đọc hay lưu gì của bạn.", flush=True)
    else:
        db = Path(os.environ.get("PLANNER_DB") or folder / "planner.db")
        app = create_app(db)
    print(f"NIKKE Planner {__version__}: {url}\nDữ liệu: {db}\nĐóng cửa sổ này hoặc nhấn Ctrl+C để tắt.", flush=True)
    if APP and not os.environ.get("PLANNER_NO_BROWSER"):
        threading.Timer(1.5, webbrowser.open, [url]).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning" if APP else "info")


if __name__ == "__main__":
    main()
