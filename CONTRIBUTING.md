# Đóng góp

- Báo lỗi hoặc đề xuất: [mở issue](https://github.com/nguyentrichanhung/nikke-planner/issues). Đừng đính kèm `planner.db` hay link ShiftyPad, vì có thông tin của bạn và union.
- Gửi mã: tạo nhánh, sửa, chạy `./run-tests.sh` (hoặc `python -m pytest tests` và `node --test "extension/*.test.js" "tests/js/*.test.js"`), rồi mở pull request.
- Kiểm thử chỉ dùng dữ liệu bịa. Ảnh thật của game không được đưa vào repo; bài kiểm thử cần ảnh sẽ tự bỏ qua khi thiếu.
- Muốn sửa giao diện mà không cần tài khoản: `python -m server --demo`.

## Mã nằm ở đâu

| Thư mục | Việc |
|---|---|
| `server/app.py` | Lưu trữ, API, vòng đọc nguồn mỗi 30 phút |
| `server/forecast.py` | Dự đoán sync |
| `server/sources.py`, `raid.py`, `charts.py`, `champion.py`, `skills.py`, `bosses.py`, `arena.py` | Đọc nguồn công khai và ảnh trong bài đăng |
| `server/static/` | Trang web. `dps.js` mô phỏng, `union.js` xếp lượt, `pvp.js` chấm đội |
| `extension/` | Tiện ích Chrome |
| `packaging/` | Đóng gói cho ba hệ điều hành |

## Phát hành

1. Sửa số trong `server/__init__.py`, và `extension/manifest.json` nếu tiện ích đổi. Thêm mục mới vào `CHANGELOG.md`.
2. `git tag v1.2.3 && git push origin v1.2.3`. GitHub Actions dựng, chạy thử và tạo release nháp.
3. Xem lại bản nháp rồi bấm **Publish release**.
