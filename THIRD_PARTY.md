# Nguồn và giấy phép

Giấy phép MIT của dự án chỉ áp dụng cho mã nguồn của dự án. Các phần dưới đây thuộc chủ sở hữu của chúng. / The project's MIT licence covers its own code only; the items below belong to their owners.

## Nội dung game

GODDESS OF VICTORY: NIKKE ©PROXIMA BETA PTE. LTD. ©SHIFT UP CORP. Tên nhân vật và boss, mô tả skill, chỉ số và hình ảnh thuộc các công ty này. Dự án không liên kết với họ và không được họ chứng thực.

Hình nhân vật và boss **không** nằm trong mã nguồn hay bản cài: trình duyệt tải thẳng từ kho ảnh của blablalink khi bạn mở trang. Ảnh chụp màn hình trong `docs/images` có các hình đó để minh họa. Logo hệ trong `server/static/cards.js` được vẽ lại theo logo của game. Biểu tượng NIKKE Planner là hình vẽ riêng của dự án.

Chủ sở hữu muốn gỡ nội dung nào, xin [mở issue](https://github.com/nguyentrichanhung/nikke-planner/issues).

## Nguồn dữ liệu

| Dữ liệu | Nguồn |
|---|---|
| Tài khoản, union, lịch event, thông báo, danh sách Nikke và boss, skill, hình | [blablalink](https://www.blablalink.com/) và ShiftyPad |
| Bảng chi phí sync, phần thưởng, chỉ số quái, cube | [SkyXMoon/NikkeAssets](https://github.com/SkyXMoon/NikkeAssets), [coolguydlm123/nikkecsvlibrary](https://github.com/coolguydlm123/nikkecsvlibrary) (bảng trích từ game, hai repo không ghi giấy phép) |
| Bảng outpost | nikke-static.exynan.my.id |
| Đội hình và số nạp burst ở arena | [williamchong/nikke-arena-planner](https://github.com/williamchong/nikke-arena-planner), MIT |
| Bảng Champion Arena | Bài đăng của GameMeca và みさ trên blablalink, chỉ lấy số liệu |

## Mã được dùng lại

- **nikke-arena-planner** (MIT): dữ liệu trong `server/data/arena/characters.json` và `templates.json`. Giấy phép gốc ở `server/data/arena/LICENSE`.
- **[Wolfkid200444/blablalink-api](https://github.com/Wolfkid200444/blablalink-api)** (MIT, Copyright (c) 2026 Wolfkid200444): cách suy ra địa chỉ tệp trên kho ảnh, trong `server/skills.py`.

  > Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Thư viện trong bản cài

Python (PSF), FastAPI, Starlette, Uvicorn, Pydantic, certifi, Pillow và các thư viện đi kèm, theo giấy phép riêng của từng thư viện. Bản cài được đóng bằng PyInstaller. Phông Inter và Mona Sans (SIL Open Font License) tải từ Google Fonts khi mở trang.
