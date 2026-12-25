const assert = require("node:assert/strict");
const test = require("node:test");
const { collect, caller, parseUid, shouldRead } = require("./collect.js");
const { collectUnion } = require("./union.js");

const UID = "29080-1000000000001";
const OK = {
  GetUserSavedRoleInfo: { role_info: { area_id: "84", role_name: "TenNguoiChoi" } },
  GetUserProfileBasicInfo: { basic_info: { nickname: "TenNguoiChoi", currencies: [{ type: 3000, value: "8400" }, { type: 99, value: "5000" }] } },
  GetUserCharacters: { characters: [{ name_code: 5122, costume_id: 30016 }, { name_code: 5001 }] },
  GetUserCharacterDetails: { character_details: [{ name_code: 5122, combat: 500, arena_combat: 520, harmony_cube_tid: 1000303, harmony_cube_lv: 12, arena_harmony_cube_tid: 1000307, arena_harmony_cube_lv: 9, favorite_item_tid: "201801", skill1_lv: 4, skill2_lv: 7, ulti_skill_lv: 8, head_equip_option1_id: 7001005, head_equip_option2_id: 0, leg_equip_option3_id: "7000801" }, { name_code: 5001, combat: 90, arena_combat: 0, favorite_item_tid: 100602 }] },
  GetUserProfileOutpostInfo: { outpost_info: { synchro_level: 702, outpost_battle_level: 725, tactic_academy_lesson: 13003, jukebox_count: 5 } },
};
function api(codes = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const name = url.split("?")[0].split("/").at(-1);
    calls.push({ name, url, init, body: init.body && JSON.parse(init.body) });
    const code = codes[name]?.shift() ?? 0;
    return { status: 200, json: async () => ({ code, data: code ? null : OK[name] }) };
  };
  return { fetch, calls };
}
const waits = () => { const w = []; return Object.assign(async (ms) => { w.push(ms); }, { w }); };

test("đọc đúng tài khoản đã cài và chỉ gửi những gì server cần", async () => {
  const { fetch, calls } = api();
  const r = await collect(fetch, UID, waits());
  assert.deepEqual(r, { uid: UID, basic: { basic_info: { currencies: [{ type: 3000, value: "8400" }] } },
    outpost: { outpost_info: { synchro_level: 702, outpost_battle_level: 725, tactic_academy_lesson: 13003 } }, characters: [[5122, 520, 1, 500, 4, 7, 8, [7001005, 7000801], 1000303, 12, 1000307, 9, 30016], [5001, 90, 0, 90, 0, 0, 0, [], 0, 0, 0, 0, 0]] });
  assert.deepEqual(calls.map((c) => c.name), ["GetUserSavedRoleInfo", "GetUserProfileBasicInfo", "GetUserProfileOutpostInfo", "GetUserCharacters", "GetUserCharacterDetails"]);
  assert.ok(calls[0].url.endsWith("uid=" + UID));
  assert.deepEqual(calls[1].body, { intl_open_id: "1000000000001", nikke_area_id: 84 });
  assert.ok(!JSON.stringify(r).includes("TenNguoiChoi"));
});

test("bị giới hạn hai lần rồi được", async () => {
  const wait = waits();
  await collect(api({ GetUserProfileBasicInfo: [212000, 1300015] }).fetch, UID, wait);
  assert.equal(wait.w.length, 2);
  assert.ok(wait.w[1] > wait.w[0]);
});

test("bị giới hạn bốn lần thì dừng và nói rõ", async () => {
  const { fetch, calls } = api({ GetUserProfileBasicInfo: [212000, 212000, 212000, 212000, 212000] });
  await assert.rejects(collect(fetch, UID, waits()), /quá nhanh|bận/);
  assert.equal(calls.filter((c) => c.name === "GetUserProfileBasicInfo").length, 4);
});

test("chưa đăng nhập, hồ sơ riêng tư, mã lạ đều có lời giải thích", async () => {
  await assert.rejects(collect(api({ GetUserSavedRoleInfo: [300001] }).fetch, UID, waits()), /đăng nhập/);
  await assert.rejects(collect(api({ GetUserProfileBasicInfo: [1301002] }).fetch, UID, waits()), /riêng tư/);
  await assert.rejects(collect(api({ GetUserProfileBasicInfo: [999] }).fetch, UID, waits()), /999/);
  await assert.rejects(collect(async () => { throw new TypeError("Failed to fetch"); }, UID, waits()), /blablalink/);
});

test("nhận link ShiftyPad, uid mã hóa hoặc uid số; từ chối thứ khác", () => {
  const b = btoa(UID);
  for (const v of [`https://www.blablalink.com/shiftyspad?uid=${encodeURIComponent(b)}`, `https://www.blablalink.com/shiftyspad?x=1&uid=${b}`, b, UID, `  ${UID} `])
    assert.equal(parseUid(v), UID, v);
  for (const v of ["", "abc", "https://www.blablalink.com/shiftyspad", "29080-", "https://evil.test/?uid=zzzz"]) assert.equal(parseUid(v), null, v);
});

test("mở ShiftyPad: chỉ đọc lại sau 9 phút", () => {
  const now = 1e12, min = 60000;
  assert.equal(shouldRead(undefined, now), true);
  assert.equal(shouldRead(now - 8 * min, now), false);
  assert.equal(shouldRead(now - 9 * min, now), true);
});

test("không đọc được nhân vật thì phần tài khoản vẫn gửi được", async () => {
  const r = await collect(api({ GetUserCharacters: [1301002] }).fetch, UID, waits());
  assert.equal(r.outpost.outpost_info.synchro_level, 702);
  assert.equal(r.characters, undefined);
  assert.match(r.charactersError, /riêng tư/);
});

// --- Union ---
const T = Date.parse("2026-12-24T12:00:00Z"), ts = (d) => Date.parse(d) / 1000;
const SEASONS = [["1", "2026-07-01", "2026-07-07"], ["2", "2026-08-01", "2026-08-07"], ["3", "2026-09-01", "2026-09-07"], ["4", "2026-10-01", "2026-10-07"], ["5", "2026-12-01", "2026-12-07"], ["6", "2027-01-05", "2027-01-11"]]
  .toSpliced(0, 0, ...[1, 2, 3, 4, 5].map((m) => [m - 5, `2026-0${m}-01`, `2026-0${m}-07`])) // mùa -4 đến 0
  .map(([id, a, b]) => ({ id: +id, start_ts: ts(a), end_ts: ts(b) }));
const hit = (p, difficulty, dmg, extra = {}) => ({ openid: p, nickname: "x", difficulty, level: 1, step: 2, element_id: ["300001"], total_damage: String(dmg), is_final_hit: false, name_localvalues: { en: "Modernia" }, squad: [{ tid: 401911, combat: 5, lv: 9, costume_id: "40001" }], ...extra });
function union({ seasons = SEASONS, codes = {} } = {}) {
  const calls = [], data = {
    GetMyGuildInfo: { card: { guild_id: 7, nikke_area_id: 84, guild_name: "U", intl_open_id: "29080-1" } },
    GetGuildMembers: { items: [{ member_id: "29080-1", nickname: "A", synchro_level: 700, bind_area_id: 84 }, { member_id: "29080-2", nickname: "B", synchro_level: 600, bind_area_id: 84 }] },
    GetUnionRaidDataOfGuildSeason: { participate_data: [hit("2", 2, 9, { is_final_hit: true }), hit("1", 2, 5), hit("1", 1, 3)] },
    GetUnionRaidData: { participate_data: [hit("1", 2, 5)] },
    GetUnionRaidLevelInfo: { level_info: [{ difficulty: 2, level: 3, boss_info: [{ element_id: ["300001"], current_hp: "10", max_hp: "20", name_localvalues: { en: "Modernia" } }] }] },
    GetUserCharacters: { characters: [{ name_code: 5122, combat: 77, lv: 1, costume_id: 30016 }, { name_code: 5001, combat: 8 }] } };
  const fetch = async (url, init) => {
    if (url.includes("sg-tools-cdn")) return { json: async () => seasons };
    const name = url.split("/").at(-1), body = JSON.parse(init.body); calls.push({ name, body });
    const code = codes[name + ":" + (body.intl_open_id ?? "")] ?? 0;
    return { json: async () => ({ code, data: code ? null : data[name] }) };
  };
  const said = [], wait = waits();
  return { calls, said, wait, data, run: () => collectUnion({ call: caller(fetch, wait), fetch, wait, progress: (t) => said.push(t), now: T }) };
}

test("union: 8 mùa đã xong gần nhất, chỉ lượt hard theo thứ tự đánh, người riêng tư vẫn có tên", async () => {
  const u = union({ codes: { "GetUserCharacters:2": 1301002 } }), r = await u.run();
  assert.deepEqual(r.seasons.map((s) => s.id), [-2, -1, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(r.seasons[0].runs, [{ p: "1", e: 3, l: 1, dmg: 5, f: false, t: [[401911, 5, 40001]] }, { p: "2", e: 3, l: 1, dmg: 9, f: true, t: [[401911, 5, 40001]] }]);
  assert.deepEqual(r.seasons[0].bosses, [{ e: 3, name: "Modernia", step: 2 }]);
  assert.equal(r.live, null);
  assert.deepEqual(r.members, [{ id: "1", name: "A", sync: 700, chars: [[5122, 77, 30016], [5001, 8, 0]] }, { id: "2", name: "B", sync: 600, chars: null }]);
  assert.ok(u.said.some((t) => t.includes("2/2")));
  assert.ok(u.wait.w.filter((ms) => ms === 2000).length === 1, "nghỉ 2 giây giữa hai người");
});

test("union: đang có mùa thì đọc HP boss còn lại", async () => {
  const r = await union({ seasons: [...SEASONS, { id: 9, start_ts: ts("2026-12-23"), end_ts: ts("2026-12-29") }] }).run();
  assert.deepEqual([r.live.id, r.live.level, r.live.hard, r.live.runs.length], [9, 3, true, 1]);
  assert.deepEqual(r.live.bosses, [{ e: 3, name: "Modernia", hp: 10, max: 20 }]);
});

test("union: lỗi khác riêng tư thì dừng, không gửi dữ liệu thiếu", async () => {
  await assert.rejects(union({ codes: { "GetUserCharacters:2": 300001 } }).run(), /đăng nhập/);
});

test("union: mùa vừa hết, còn chờ tính điểm thì vẫn đọc từ API của mùa đang chạy", async () => {
  const justOver = { id: 9, start_ts: ts("2026-12-16"), end_ts: ts("2026-12-22"), caculate_ts: ts("2026-12-25") };
  const u = union({ seasons: [...SEASONS, justOver] }), r = await u.run();
  assert.deepEqual([r.live.id, r.live.end, r.live.runs.length], [9, justOver.end_ts, 1]);
  assert.ok(!r.seasons.some((s) => s.id === 9));
});

test("union: API của mùa đang chạy hỏng thì vẫn giữ phần còn lại và nói lý do", async () => {
  const seasons = [...SEASONS, { id: 9, start_ts: ts("2026-12-23"), end_ts: ts("2026-12-29") }];
  const r = await union({ seasons, codes: { "GetUnionRaidData:1": 12345 } }).run();
  assert.equal(r.live, null); assert.match(r.liveError, /12345/); assert.equal(r.members.length, 2); assert.equal(r.seasons.length, 8);
  await assert.rejects(union({ seasons, codes: { "GetUnionRaidData:1": 300001 } }).run(), /đăng nhập/);
});

test("union: mùa không tham gia trả về data null vẫn đọc tiếp được", async () => {
  const u = union(); u.data.GetUnionRaidDataOfGuildSeason = null;
  assert.deepEqual((await u.run()).seasons.map((s) => s.runs.length), Array(8).fill(0));
});
