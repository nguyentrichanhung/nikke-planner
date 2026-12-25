// Chạy trên trang ShiftyPad. Chỉ gọi API đọc mà trang này vẫn gọi, bằng phiên đăng nhập có sẵn; không đụng tới cookie.
(() => {
  const API = "https://api.blablalink.com/api/game/proxy/";
  const HEADERS = {
    "content-type": "application/json", "x-language": "en", "x-channel-type": "2",
    "x-common-params": JSON.stringify({ game_id: "16", area_id: "global", source: "pc_web", intl_game_id: "29080", language: "en", env: "prod" }),
  };
  const MONEY = [1000, 2000, 3000]; // Battle Data, Credit, Core Dust
  const BUSY = [212000, 1300015]; // gọi quá nhanh, máy chủ quá tải
  const WAITS = [3000, 6000, 12000];
  const REST = 9 * 60 * 1000; // ShiftyPad tự lưu số liệu 9 phút, đọc sớm hơn cũng ra số cũ

  function parseUid(input) {
    const text = String(input ?? "").trim();
    let raw = text;
    if (/^https?:/i.test(text)) {
      try { raw = new URL(text).searchParams.get("uid") ?? ""; } catch { return null; }
    }
    if (/^\d+-\d+$/.test(raw)) return raw;
    try { raw = atob(raw); } catch { return null; }
    return /^\d+-\d+$/.test(raw) ? raw : null;
  }
  const shouldRead = (last, now) => !last || now - last >= REST;

  const caller = (fetch, wait) => async function call(path, body) {
    for (let attempt = 0; ; attempt++) {
      let json;
      try {
        const res = await fetch(API + path, { method: body ? "POST" : "GET", headers: HEADERS, credentials: "include", ...(body && { body: JSON.stringify(body) }) });
        json = await res.json();
      } catch {
        throw new Error("Không gọi được blablalink. Kiểm tra mạng rồi thử lại.");
      }
      if (json.code === 0) return json.data ?? {}; // mùa union không tham gia trả về data null
      const fail = (text) => Object.assign(new Error(text), { code: json.code });
      if (json.code === 300001) throw fail("Chưa đăng nhập blablalink trong Chrome này. Đăng nhập rồi thử lại.");
      if (json.code === 1301002) throw fail("Hồ sơ ShiftyPad này đang để riêng tư nên không đọc được.");
      if (!BUSY.includes(json.code)) throw fail(`blablalink trả về mã lạ ${json.code}. Có thể trang đã đổi, hãy cập nhật tiện ích.`);
      if (attempt >= WAITS.length) throw fail("blablalink đang bận hoặc bị gọi quá nhanh. Đợi vài phút rồi thử lại.");
      await wait(WAITS[attempt]);
    }
  };

  async function collect(fetch, uid, wait) {
    const call = caller(fetch, wait);
    const role = (await call("Tools/GetUserSavedRoleInfo?uid=" + encodeURIComponent(uid))).role_info;
    if (!role?.area_id) throw new Error("Không tìm thấy tài khoản game của link ShiftyPad đã cài. Kiểm tra link trong cài đặt tiện ích.");
    const who = { intl_open_id: uid.split("-").at(-1), nikke_area_id: Number(role.area_id) };
    const { basic_info } = await call("Game/GetUserProfileBasicInfo", who);
    const { outpost_info } = await call("Game/GetUserProfileOutpostInfo", who);
    const { synchro_level, outpost_battle_level, tactic_academy_lesson } = outpost_info ?? {};
    const out = { uid, basic: { basic_info: { currencies: basic_info?.currencies?.filter((c) => MONEY.includes(Number(c.type))) } },
      outpost: { outpost_info: { synchro_level, outpost_battle_level, tactic_academy_lesson } } };
    try { // cho mục PVP; hỏng thì mục Phát triển vẫn phải cập nhật được
      const { characters } = await call("Game/GetUserCharacters", who);
      const { character_details } = await call("Game/GetUserCharacterDetails", { ...who, name_codes: (characters ?? []).map((c) => c.name_code) });
      const skin = new Map((characters ?? []).map((c) => [c.name_code, c.costume_id])); // skin chỉ có ở danh sách, không có ở phần chi tiết
      if (!character_details?.length) throw new Error("ShiftyPad không trả về nhân vật nào.");
      out.characters = character_details.map((c) => [c.name_code, c.arena_combat || c.combat, Number(c.favorite_item_tid) >= 200000 ? 1 : 0, c.combat || c.arena_combat,
        ...[c.skill1_lv, c.skill2_lv, c.ulti_skill_lv].map((n) => Number(n) || 0),
        ["head", "torso", "arm", "leg"].flatMap((g) => [1, 2, 3].map((i) => Number(c[`${g}_equip_option${i}_id`]))).filter((id) => id > 0),
        ...[c.harmony_cube_tid, c.harmony_cube_lv, c.arena_harmony_cube_tid, c.arena_harmony_cube_lv, skin.get(c.name_code)].map((n) => Number(n) || 0)]);
    } catch (e) { out.charactersError = e.message; }
    return out;
  }

  if (typeof module !== "undefined") { module.exports = { collect, caller, parseUid, shouldRead }; return; }
  Object.assign(globalThis, { parseUid, shouldRead });
  if (typeof chrome === "undefined" || !globalThis.document || location.hostname !== "www.blablalink.com") return;

  chrome.runtime.sendMessage({ type: "shiftypad-open" }).then(async (job) => {
    if (!job?.kind) return;
    const get = window.fetch.bind(window), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const data = job.kind === "union"
        ? await collectUnion({ call: caller(get, wait), fetch: get, wait, progress: (text) => chrome.runtime.sendMessage({ type: "progress", text }).catch(() => {}) })
        : await collect(get, job.uid, wait);
      await chrome.runtime.sendMessage({ type: "collected", kind: job.kind, data });
    } catch (e) {
      await chrome.runtime.sendMessage({ type: "failed", kind: job.kind, text: e.message });
    }
  }).catch(() => {}); // tiện ích vừa được tải lại: trang cũ không còn liên lạc được
})();
