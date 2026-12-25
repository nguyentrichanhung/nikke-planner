<p align="center"><img src="assets/icon.svg" width="112" height="112" alt="NIKKE Planner icon: a winged letter N whose right stem is an upward arrow"></p>
<h1 align="center">NIKKE Planner</h1>
<p align="center">A self-hosted companion for GODDESS OF VICTORY: NIKKE players. Runs on your own computer and reads your account from ShiftyPad.</p>
<p align="center"><a href="README.md">Tiếng Việt</a> | <b>English</b></p>

![Demo of the five pages](docs/images/demo.gif)

Every account, name and event shown is sample data. **The interface is in Vietnamese only.**

## What it does

| Page | Question it answers |
|---|---|
| **Phát triển** (Growth) | When will I reach my target sync level? Uses your resources, outpost level and announced events, and updates when new events are announced. |
| **Event** | What is running and how long is left? Links to the original notices. |
| **Union raid** | Who should hit which boss, at which level? Assigns three hits per member from raid history and combat power. Shows boss HP while the raid is live. |
| **Mô phỏng** (Simulator) | How much HP does this team take off? Build 3 union raid or 5 solo raid teams, drag to reorder, pick cubes. |
| **PVP** | Which teams suit the characters I own? Scores six criteria, and estimates win chances against an opponent's teams. |

## Install

Download the build for your system from [Releases](https://github.com/nguyentrichanhung/nikke-planner/releases/latest). No Python, account or password needed.

| System | File | First start |
|---|---|---|
| Windows 10/11 | `…-windows-x64.zip` | Unzip, double-click `NIKKE Planner.exe`. If SmartScreen appears: **More info**, **Run anyway**. |
| macOS 15+, Apple silicon | `…-macos-arm64.tar.gz` | Unpack, run `xattr -dr com.apple.quarantine "NIKKE Planner"` in Terminal, double-click `NIKKE Planner`. |
| macOS 15+, Intel | `…-macos-x64.tar.gz` | Same as above. |
| Linux (glibc 2.35+, e.g. Ubuntu 22.04) | `…-linux-x64.tar.gz` | `tar xzf …`, then `./nikke-planner/nikke-planner` |

The builds are not code-signed, which is why Windows and macOS warn on first start. `SHA256SUMS.txt` in each release lets you check your download.

The site opens at <http://127.0.0.1:8720>. Then add the Chrome extension, because only a Chrome that is signed in to blablalink can read your account:

1. Sign in to [blablalink](https://www.blablalink.com/shiftyspad) and open your ShiftyPad.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `extension` folder next to the program.
3. On the settings page that opens, paste your ShiftyPad link and click **Lưu và đọc tài khoản** (Save and read account).

To read your union, open **Union raid** and click **Cập nhật union**. It takes about two minutes; leave the ShiftyPad tab that opens alone until it closes.

**Just looking?** Start the program with `--demo` for a made-up account at <http://127.0.0.1:8730>.

**From source** (Python 3.12+): `python -m venv .venv`, install `requirements.txt` into it, then run `python -m server`.

**Optional:** install [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html) with Korean so the app can read next season's boss names and Champion Arena tables from official pictures. Everything else works without it.

**Update:** close the program, unpack the new version over the old folder, reload the extension in `chrome://extensions`. Your data lives elsewhere and is kept:
Windows `%LOCALAPPDATA%\NIKKE Planner`, macOS `~/Library/Application Support/NIKKE Planner`, Linux `~/.local/share/nikke-planner`. Delete that folder and the program to uninstall.

## Privacy

- Data stays in one `planner.db` file on your computer, including names, levels, characters and raid hits of the union members you read. The program does not send it anywhere.
- **There is no password.** The site only answers the computer it runs on and refuses calls from other websites. Anyone who shares that computer can open it.
- The extension uses the blablalink session already in Chrome, only reads, never touches cookies, and never claims or spends anything for you.

## Limits

Results are estimates; [how they are calculated and how far off they were](docs/cach-tinh.md) (Vietnamese). Union raid covers hard mode only and never invents teams. Data is for the global server. If blablalink changes its site, reading can break until an update.

## Licence

Code is [MIT](LICENSE). This is an unofficial fan tool, not affiliated with or endorsed by SHIFT UP, Level Infinite or Proxima Beta. Game names, images and data belong to their owners (©PROXIMA BETA PTE. LTD. ©SHIFT UP CORP.) and are not covered by the MIT licence. Data sources and reused code: [THIRD_PARTY.md](THIRD_PARTY.md).
