# Hướng dẫn cài đặt

Có hai phần: **chương trình** (giữ dữ liệu, chạy trang web) và **tiện ích Chrome** (đọc tài khoản trên ShiftyPad rồi gửi về chương trình). Cả hai ở trên cùng một máy.

[Windows](#windows) | [macOS](#macos) | [Linux](#linux) | [Tiện ích Chrome](#tiện-ích-chrome) | [Đọc tên boss từ ảnh](#đọc-tên-boss-từ-ảnh-tùy-chọn) | [Cập nhật và gỡ](#cập-nhật-và-gỡ) | [Chạy từ mã nguồn](#chạy-từ-mã-nguồn) | [Xử lý lỗi](#xử-lý-lỗi)

## Windows

1. Tải `nikke-planner-…-windows-x64.zip` ở trang [Releases](https://github.com/nguyentrichanhung/nikke-planner/releases/latest).
2. Bấm chuột phải vào tệp, chọn **Giải nén tất cả**. Để thư mục ở chỗ cố định, vì Chrome sẽ dùng thư mục `extension` bên trong.
3. Mở thư mục `NIKKE Planner`, bấm đúp `NIKKE Planner.exe`.
4. Bản này chưa được ký số nên Windows có thể hiện "Windows đã bảo vệ PC của bạn". Bấm **Thông tin thêm**, rồi **Vẫn chạy**.

Một cửa sổ đen hiện địa chỉ web và nơi lưu dữ liệu. Để cửa sổ đó mở; đóng nó là tắt chương trình.

**Tự chạy khi bật máy:** nhấn `Win + R`, gõ `shell:startup`, rồi tạo lối tắt tới `NIKKE Planner.exe` trong thư mục vừa mở.

## macOS

1. Tải bản `macos-arm64` (chip Apple) hoặc `macos-x64` (chip Intel). Xem loại chip ở menu Apple, **Giới thiệu về máy Mac này**.
2. Bấm đúp tệp để giải nén, rồi chuyển thư mục `NIKKE Planner` tới chỗ cố định.
3. Bản này chưa được Apple chứng thực nên macOS chặn. Mở Terminal, gõ lệnh sau (có dấu cách ở cuối), kéo thư mục `NIKKE Planner` vào cửa sổ Terminal rồi nhấn Enter:

   ```bash
   xattr -dr com.apple.quarantine 
   ```
4. Bấm đúp `NIKKE Planner` trong thư mục đó. Terminal mở ra và giữ chương trình chạy.

## Linux

Cần glibc 2.35 trở lên (Ubuntu 22.04, Debian 12, Fedora 36 trở đi).

```bash
tar xzf nikke-planner-*-linux-x64.tar.gz
```

```bash
./nikke-planner/nikke-planner
```

**Tự chạy khi bật máy:** tạo `~/.config/systemd/user/nikke-planner.service`, sửa đường dẫn cho đúng:

```ini
[Unit]
Description=NIKKE Planner

[Service]
ExecStart=/duong/dan/toi/nikke-planner/nikke-planner
Environment=PLANNER_NO_BROWSER=1
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload && systemctl --user enable --now nikke-planner
```

Muốn chạy cả khi chưa đăng nhập máy: `loginctl enable-linger`. Xem nhật ký: `journalctl --user -u nikke-planner`.

## Tiện ích Chrome

Cần Chrome 116 trở lên, trên cùng máy với chương trình.

1. Đăng nhập [blablalink](https://www.blablalink.com/shiftyspad) và mở ShiftyPad của bạn. Chép địa chỉ trang, có phần `uid=…`.
2. Mở `chrome://extensions`, bật **Chế độ dành cho nhà phát triển** ở góc phải trên.
3. Bấm **Tải tiện ích đã giải nén**, chọn thư mục `extension` nằm cạnh chương trình.
4. Trong trang cài đặt tự mở, dán địa chỉ ở bước 1. Giữ nguyên địa chỉ web, trừ khi bạn đổi cổng.
5. Bấm **Lưu và đọc tài khoản**. Vài giây sau trang web có dữ liệu.

**Cập nhật tài khoản và PVP:** bấm **Cập nhật** trên web hoặc biểu tượng tiện ích. Tiện ích cũng tự đọc khi bạn mở ShiftyPad (nếu lần trước đã quá 9 phút) và mỗi ngày một lần khi Chrome đang mở.

**Cập nhật union:** vào **Union raid**, bấm **Cập nhật union** và chờ khoảng 2 phút. Một tab ShiftyPad tự mở rồi tự đóng; đừng đóng tab đó. Người để hồ sơ riêng tư thì chỉ có lượt raid.

## Đọc tên boss từ ảnh (tùy chọn)

Tên boss union raid mùa mới và bảng Champion Arena chỉ được đăng dưới dạng ảnh. Có bộ đọc chữ Tesseract kèm tiếng Hàn thì app tự đọc; không có thì bạn tự chọn tên boss, và phần PVP dùng bảng đi kèm. Mọi thứ khác vẫn chạy.

- **Windows:** tải bộ cài ở [UB Mannheim](https://github.com/UB-Mannheim/tesseract/wiki), trong mục Additional language data chọn thêm **Korean**. Giữ thư mục cài mặc định.
- **macOS:** `brew install tesseract tesseract-lang`
- **Ubuntu, Debian:** `sudo apt install tesseract-ocr tesseract-ocr-kor`

Cài xong thì tắt và mở lại chương trình.

## Cập nhật và gỡ

**Lên bản mới:** tắt chương trình, giải nén bản mới đè lên thư mục cũ, mở lại. Rồi vào `chrome://extensions`, bấm nút tải lại ở tiện ích NIKKE Planner và tải lại trang web. Dữ liệu không nằm trong thư mục chương trình nên vẫn còn:

| Hệ điều hành | Thư mục dữ liệu |
|---|---|
| Windows | `%LOCALAPPDATA%\NIKKE Planner` |
| macOS | `~/Library/Application Support/NIKKE Planner` |
| Linux | `~/.local/share/nikke-planner` |
| Chạy từ mã nguồn | thư mục dự án |

**Sao lưu:** tắt chương trình rồi chép file `planner.db` trong thư mục đó.

**Gỡ:** xóa tiện ích trong `chrome://extensions`, xóa thư mục chương trình và thư mục dữ liệu.

## Tùy chỉnh

Tạo file `.env` trong thư mục dữ liệu (mẫu: [`.env.example`](../.env.example)):

- `PLANNER_PORT`: đổi cổng, mặc định 8720. Đổi xong thì sửa địa chỉ web trong cài đặt tiện ích.
- `X_BEARER_TOKEN`: khóa API của X, để đếm thêm bài PVP từ X. X tính phí theo bài đọc; app đọc tối đa 20 bài mỗi ngày.

## Chạy từ mã nguồn

Cần Python 3.10 trở lên.

Windows (PowerShell):

```powershell
git clone https://github.com/nguyentrichanhung/nikke-planner; cd nikke-planner
py -m venv .venv; .venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m server
```

macOS và Linux:

```bash
git clone https://github.com/nguyentrichanhung/nikke-planner && cd nikke-planner
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m server
```

Lên bản mới: `git pull`, cài lại `requirements.txt`, rồi mở lại.

## Xử lý lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| "Cổng 8720 đang có chương trình khác dùng" | Chương trình có thể đã chạy sẵn, mở <http://127.0.0.1:8720>. Nếu không phải, đặt `PLANNER_PORT` khác trong `.env`. |
| "Chỉ mở được từ chính máy đang chạy NIKKE Planner" | Bạn đang mở bằng IP hoặc tên máy. Dùng `http://127.0.0.1:8720` trên chính máy đó. Xem từ điện thoại hay máy khác không được hỗ trợ, vì web không có mật khẩu. |
| Nút **Cập nhật** bị mờ | Tiện ích chưa cài, hoặc vừa cài xong: tải lại trang web. |
| "ShiftyPad đang ẩn mục tài nguyên của bạn" | Bật hiển thị tài nguyên trong cài đặt riêng tư của ShiftyPad rồi đọc lại. |
| "Quá 1 phút mà chưa đọc xong" | Mở ShiftyPad xem còn đăng nhập không, rồi thử lại. |
| Thiếu hình hoặc phông chữ khác | Máy cần có mạng: hình tải từ blablalink, phông từ Google Fonts. |

Vẫn lỗi thì [mở issue](https://github.com/nguyentrichanhung/nikke-planner/issues), kèm hệ điều hành và dòng chữ trên cửa sổ chương trình. Đừng gửi file `planner.db`, vì trong đó có thông tin của bạn và union.
