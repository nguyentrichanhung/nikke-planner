<p align="center"><img src="assets/icon.svg" width="112" height="112" alt="Biểu tượng NIKKE Planner: chữ N có cánh, nét phải là mũi tên đi lên"></p>
<h1 align="center">NIKKE Planner</h1>
<p align="center">Web cá nhân cho người chơi GODDESS OF VICTORY: NIKKE. Chạy trên máy của bạn, đọc tài khoản từ ShiftyPad.</p>
<p align="center">
  <a href="https://github.com/nguyentrichanhung/nikke-planner/releases/latest"><img src="https://img.shields.io/github/v/release/nguyentrichanhung/nikke-planner?label=b%E1%BA%A3n%20m%E1%BB%9Bi" alt="Bản mới nhất"></a>
  <a href="https://github.com/nguyentrichanhung/nikke-planner/actions/workflows/ci.yml"><img src="https://github.com/nguyentrichanhung/nikke-planner/actions/workflows/ci.yml/badge.svg" alt="Kết quả kiểm thử"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/gi%E1%BA%A5y%20ph%C3%A9p-MIT-6a4cf5" alt="Giấy phép MIT"></a>
</p>
<p align="center"><b>Tiếng Việt</b> | <a href="README.en.md">English</a></p>

![Demo năm mục của NIKKE Planner](docs/images/demo.gif)

Mọi tài khoản, tên và event trong ảnh là dữ liệu mẫu.

## Làm được gì

| Mục | Trả lời câu hỏi |
|---|---|
| **Phát triển** | Bao giờ tới mốc sync mong muốn? Tính theo tài nguyên, outpost và event nhà phát hành đã công bố, tự đổi khi có event mới. |
| **Event** | Đang có event gì, còn mấy ngày? Kèm link tới thông báo gốc. |
| **Union raid** | Ai đánh boss nào, level nào? Xếp ba lượt cho từng thành viên từ lịch sử raid và lực chiến. Khi đang raid thì hiện HP boss và lượt đã đánh. |
| **Mô phỏng** | Đội này bắn được bao nhiêu HP? Dựng 3 đội union raid hoặc 5 đội solo raid, kéo thả vị trí, chọn cube. |
| **PVP** | Đội nào hợp với nhân vật mình có? Chấm sáu tiêu chí. Nhập đội đối thủ thì tính khả năng thắng cho Rookie, Special và Champion Arena. |

<table>
  <tr><td><img src="docs/images/phat-trien.webp" alt="Mục Phát triển: ngày tới mốc sync 700 theo ba kịch bản"></td><td><img src="docs/images/union-raid.webp" alt="Mục Union raid: ba lượt đánh của một thành viên"></td></tr>
  <tr><td><img src="docs/images/mo-phong.webp" alt="Mục Mô phỏng: ba đội và bảng chọn Nikke"></td><td><img src="docs/images/pvp.webp" alt="Mục PVP: đội điểm cao nhất và sáu tiêu chí"></td></tr>
  <tr><td><img src="docs/images/event.webp" alt="Mục Event: event đang mở và sắp mở"></td><td><img src="docs/images/union-hp.webp" alt="Union raid: HP xếp cho từng boss"></td></tr>
</table>

## Cài đặt

Tải bản cho máy bạn ở trang [Releases](https://github.com/nguyentrichanhung/nikke-planner/releases/latest). Không cần cài Python, không cần tài khoản hay mật khẩu.

| Hệ điều hành | Tệp | Mở lần đầu |
|---|---|---|
| Windows 10/11 | `…-windows-x64.zip` | Giải nén, bấm đúp `NIKKE Planner.exe`. Windows cảnh báo thì chọn **Thông tin thêm**, **Vẫn chạy**. |
| macOS 15 trở lên, chip Apple | `…-macos-arm64.tar.gz` | Giải nén, chạy `xattr -dr com.apple.quarantine "NIKKE Planner"` trong Terminal, bấm đúp `NIKKE Planner`. |
| macOS 15 trở lên, chip Intel | `…-macos-x64.tar.gz` | Như trên. |
| Linux (glibc 2.35 trở lên, như Ubuntu 22.04) | `…-linux-x64.tar.gz` | `tar xzf …`, rồi `./nikke-planner/nikke-planner` |

Trang web tự mở ở <http://127.0.0.1:8720>. Sau đó cài tiện ích Chrome, vì chỉ Chrome đang đăng nhập blablalink mới đọc được tài khoản của bạn:

1. Đăng nhập [blablalink](https://www.blablalink.com/shiftyspad) và mở ShiftyPad của bạn.
2. Mở `chrome://extensions`, bật **Chế độ dành cho nhà phát triển**, bấm **Tải tiện ích đã giải nén**, chọn thư mục `extension` nằm cạnh chương trình.
3. Trong trang cài đặt tự mở, dán link ShiftyPad, bấm **Lưu và đọc tài khoản**.

Từng bước chi tiết, cách chạy từ mã nguồn, cập nhật, gỡ và xử lý lỗi: **[Hướng dẫn cài đặt](docs/cai-dat.md)**.

**Muốn xem thử trước?** Chạy chương trình với `--demo`: một tài khoản và union giả ở <http://127.0.0.1:8730>, không đọc và không lưu gì của bạn.

## Dữ liệu và riêng tư

- Dữ liệu nằm trong một file `planner.db` trên máy bạn, gồm cả tên, level, nhân vật và lượt raid của thành viên union bạn đã đọc. Chương trình không gửi các thông tin này đi đâu.
- **Không có mật khẩu.** Web chỉ mở được từ chính máy đang chạy, và từ chối lệnh gọi từ trang web khác. Ai dùng chung máy đó thì xem được.
- Tiện ích dùng phiên blablalink sẵn có trong Chrome, chỉ đọc, không đọc cookie, không nhận quà hay đổi điểm hộ.
- Chương trình tự tải thông báo, bảng nhân vật và bảng đội hình từ [nguồn công khai](THIRD_PARTY.md) mỗi 30 phút. Trình duyệt tải hình từ blablalink và phông chữ từ Google Fonts.

## Giới hạn nên biết

- Kết quả là ước tính. Cách tính, sai số đo được và phần chưa kiểm chứng: [Cách tính](docs/cach-tinh.md).
- Union raid chỉ xếp chế độ hard và không tự nghĩ ra đội: lượt nào chưa có đội phù hợp thì ghi "Tự chọn đội".
- Giao diện chỉ có tiếng Việt. Dữ liệu theo máy chủ quốc tế.
- Blablalink đổi trang thì việc đọc có thể hỏng tới khi có bản mới.

## Phát triển

Cần Python 3.12 và Node 24 trở lên (Node chỉ để chạy kiểm thử).

```bash
git clone https://github.com/nguyentrichanhung/nikke-planner && cd nikke-planner
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m server --demo
./run-tests.sh
```

Server là Python (FastAPI, SQLite), web là HTML/CSS/JS thuần, không có bước build. Xem [CONTRIBUTING.md](CONTRIBUTING.md) và [CHANGELOG.md](CHANGELOG.md).

## Bản quyền

Mã nguồn theo [giấy phép MIT](LICENSE). Đây là công cụ của người hâm mộ, không liên kết với hay được chứng thực bởi SHIFT UP, Level Infinite hoặc Proxima Beta.
Tên, hình và dữ liệu game thuộc chủ sở hữu của chúng (©PROXIMA BETA PTE. LTD. ©SHIFT UP CORP.) và không nằm trong giấy phép MIT. Nguồn dữ liệu và mã được dùng: [THIRD_PARTY.md](THIRD_PARTY.md).
