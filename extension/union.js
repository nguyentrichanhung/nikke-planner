// Đọc union: thành viên, nhân vật của từng người, các mùa raid gần nhất. `call` là hàm gọi API của collect.js.
(() => {
  const SEASONS = "https://sg-tools-cdn.blablalink.com/rm-58/a7f993363fe3e2df8a4a7e579decc872.json";
  const PAST = 8, REST = 2000; // nghỉ 2 giây giữa hai người thì máy chủ không từ chối (đã đo với 30 người)
  const tail = (id) => String(id ?? "").split("-").at(-1);
  const element = (x) => Math.floor(Number(x.element_id?.[0]) / 100000);
  const name = (x) => x.name_localvalues?.en ?? "";
  const skin = (c) => Number(c.costume_id) || 0; // 0 là hình gốc
  const run = (r) => ({ p: tail(r.openid), e: element(r), l: r.level, dmg: Number(r.total_damage), f: !!r.is_final_hit, t: (r.squad ?? []).map((c) => [c.tid, c.combat, skin(c)]) });
  const hard = (data) => (data?.participate_data ?? []).filter((r) => r.difficulty === 2).reverse().map(run); // API trả mới nhất trước

  async function collectUnion({ call, fetch, wait, progress, now = Date.now() }) {
    const card = (await call("Game/GetMyGuildInfo", {})).card;
    if (!card?.guild_id) throw new Error("Tài khoản đang đăng nhập blablalink không ở trong union nào.");
    const guild_id = String(card.guild_id), area = Number(card.nikke_area_id);
    const list = (await call("Game/GetGuildMembers", { guild_id, nikke_area_id: String(area) })).items ?? [];
    if (!list.length) throw new Error("Không đọc được danh sách thành viên union.");

    progress("Đang đọc các mùa raid…");
    let seasons;
    try { seasons = await (await fetch(SEASONS)).json(); } catch { throw new Error("Không đọc được lịch union raid của blablalink."); }
    // Mùa hết giờ đánh vẫn nằm ở API của mùa đang chạy tới một ngày sau khi tính điểm xong, giống trang chính thức.
    const t = now / 1000, open = (s) => t <= (s.caculate_ts || s.end_ts) + 86400;
    const past = seasons.filter((s) => s.start_ts <= t && !open(s)).slice(-PAST), live = seasons.find((s) => s.start_ts <= t && open(s));
    const out = { union: card.guild_name ?? "", seasons: [], live: null, liveError: null, members: [] };
    for (const s of past) {
      const data = await call("Game/GetUnionRaidDataOfGuildSeason", { guild_id, area_id: area, season_id: String(s.id) });
      const bosses = new Map((data.participate_data ?? []).map((r) => [element(r), { e: element(r), name: name(r), step: r.step }]));
      out.seasons.push({ id: s.id, runs: hard(data), bosses: [...bosses.values()].sort((a, b) => a.step - b.step) });
      await wait(700);
    }
    if (live) try {
      const body = { guild_id, nikke_area_id: area, intl_open_id: tail(card.intl_open_id) };
      const data = await call("Game/GetUnionRaidData", body), info = (await call("Game/GetUnionRaidLevelInfo", body)).level_info ?? [];
      const level = info.find((l) => l.difficulty === 2) ?? info[0];
      out.live = { id: live.id, end: live.end_ts, runs: hard(data), hard: level?.difficulty === 2, level: level?.level ?? 1,
        bosses: (level?.boss_info ?? []).map((b) => ({ e: element(b), name: name(b), hp: Number(b.current_hp), max: Number(b.max_hp) })) };
    } catch (e) {
      if (e.code === 300001) throw e;
      out.liveError = e.message; // vẫn gửi thành viên và các mùa cũ
    }
    for (const [i, m] of list.entries()) {
      progress(`Đang đọc thành viên ${i + 1}/${list.length}…`);
      const member = { id: tail(m.member_id), name: String(m.nickname ?? ""), sync: Number(m.synchro_level) || 0, chars: null };
      try {
        const { characters } = await call("Game/GetUserCharacters", { intl_open_id: member.id, nikke_area_id: Number(m.bind_area_id ?? area) });
        if (characters?.length) member.chars = characters.map((c) => [c.name_code, c.combat, skin(c)]);
      } catch (e) {
        if (e.code !== 1301002) throw e; // riêng tư thì dùng đội đã ra trận
      }
      out.members.push(member);
      if (i < list.length - 1) await wait(REST);
    }
    return out;
  }
  if (typeof module !== "undefined") module.exports = { collectUnion };
  else globalThis.collectUnion = collectUnion;
})();
