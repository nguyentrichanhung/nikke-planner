"""Điểm vào của bản đóng gói (PyInstaller cần một tệp chạy được, không phải python -m)."""
from server.__main__ import main

if __name__ == "__main__":
    main()
