const assert = require("node:assert/strict"), test = require("node:test");
const Union = require("../../server/static/union.js");

// Union giả: sát thương thật = lực chiến^1.4, đội hệ e gồm mã e*100+(0..4); mỗi người đủ 5 đội.
const K = 1.4, E = [1, 2, 3, 4, 5], dmg = (c) => 20e9 * (c / 2.5e6) ** K;
const team = (e, unit) => [0, 1, 2, 3, 4].map((i) => [e * 100 + i, unit]);
const people = Array.from({ length: 30 }, (_, i) => ({ id: "p" + i, name: "N" + i, sync: 500 + i * 10, unit: 400000 + i * 10000 }));
const members = people.map((p) => ({ ...p, chars: Object.fromEntries(E.flatMap((e) => team(e, p.unit))) }));
const history = [1, 2].flatMap((season) => people.flatMap((p, i) => [0, 1, 2].map((n) => { const e = E[(i + n + season) % 5]; return { season, p: p.id, e, dmg: dmg(5 * p.unit), final: false, team: team(e, p.unit) }; })));
const bosses = E.map((e) => ({ e, name: "B" + e, big: e === 3 || e === 5, hp: Union.hpAt(1, e === 3 || e === 5) }));
const now = { season: 3, level: 1, bosses };
const all = (p) => p.levels.flatMap((l) => l.bosses.flatMap((b) => b.hits.map((h) => ({ ...h, level: l.level }))));

test("học được quan hệ lực chiến và sát thương", () => {
  const m = Union.fit(history);
  assert.ok(Math.abs(m.k - K) < 0.08);
  assert.ok(Math.abs(m.guess("p7", 2, team(2, 470000)) / dmg(5 * 470000) - 1) < 0.03);
});

test("mỗi người tối đa 3 lượt, không lặp nhân vật; boss nào cũng chết mới sang level sau", () => {
  const p = Union.plan({ members, runs: history, now }), hits = all(p).concat(p.reserve);
  assert.equal(hits.length, 90);
  for (const m of members) {
    const codes = hits.filter((h) => h.id === m.id).flatMap((h) => h.codes);
    assert.equal(codes.length, 15); assert.equal(new Set(codes).size, 15);
  }
  p.levels.slice(0, -1).forEach((l) => l.bosses.forEach((b) => { assert.equal(b.left, 0); assert.equal(b.hits.filter((h) => h.kill).length, 1); assert.ok(b.hits.at(-1).kill); }));
  const possible = 90 * 20e9 * 1.2;
  assert.ok(p.total > 0.9 * all(p).concat(p.reserve).reduce((a, h) => a + h.dmg, 0), `phí quá nhiều: ${p.total / possible}`);
});

test("đang giữa mùa: tính theo HP còn lại, trừ lượt đã đánh và nhân vật đã dùng", () => {
  const done = people.slice(0, 10).map((p) => ({ season: 3, p: p.id, e: 1, dmg: dmg(5 * p.unit), final: false, team: team(1, p.unit) }));
  const p = Union.plan({ members, runs: [...history, ...done], now: { ...now, level: 2, bosses: bosses.map((b) => ({ ...b, hp: 30e9 })) } });
  assert.equal(p.hitsLeft, 80);
  assert.ok(all(p).concat(p.reserve).every((h) => !(h.e === 1 && done.some((d) => d.p === h.id))));
  assert.equal(p.levels[0].level, 2);
  assert.ok(p.levels[0].bosses.every((b) => b.hp === 30e9 && b.left === 0));
});

test("boss khó hơn dự đoán thì hạ số dự đoán theo", () => {
  const weak = people.slice(0, 10).map((p) => ({ season: 3, p: p.id, e: 1, dmg: dmg(5 * p.unit) * 0.5, final: false, team: team(1, p.unit) }));
  const get = (runs) => all(Union.plan({ members, runs, now })).find((h) => h.e === 1 && Number(h.id.slice(1)) >= 10);
  const a = get(history), b = get([...history, ...weak]), unit = (h) => h.dmg / dmg(5 * people[h.id.slice(1)].unit);
  assert.ok(unit(b) < unit(a) * 0.7);
});

test("ghép lượt vừa khít HP, không phí một lượt lớn vào chút máu cuối", () => {
  const pool = [31.4, 30.7, 29.7, 29.1, 28.9, 27.8, 27.5, 27.5, 26.7, 26.3, 25.1, 22.5, 20.2, 19.5, 19.1].map((d) => ({ dmg: d * 1e9 }));
  const total = pool.reduce((s, h) => s + h.dmg, 0), { hits, left } = Union.fill(150.8e9, pool);
  const used = hits.reduce((s, h) => s + h.dmg, 0);
  assert.equal(left, 0);
  assert.ok(used >= 150.8e9 * 1.03 - 1e9 && used < 150.8e9 * 1.03 + 0.5e9, `tổng ${(used / 1e9).toFixed(1)} tỷ`); // dư 3% phòng dự đoán lệch
  assert.ok(Math.abs(used + pool.reduce((s, h) => s + h.dmg, 0) - total) < 1, "lượt đã dùng rời khỏi kho");
  assert.deepEqual(hits.map((h) => h.kill), hits.map((_, i) => i === hits.length - 1));
  assert.ok(hits.every((h, i) => !i || h.dmg <= hits[i - 1].dmg));
});

test("không đủ sát thương thì dùng hết và báo HP còn lại; boss đã hạ thì không tốn lượt", () => {
  const { hits, left } = Union.fill(100e9, [{ dmg: 30e9 }, { dmg: 20e9 }]);
  assert.deepEqual([hits.length, left], [2, 50e9]);
  assert.equal(Union.fill(0, [{ dmg: 30e9 }]).hits.length, 0);
});

test("lượt thiếu đội hình không làm hỏng cả bản xếp", () => {
  const odd = { season: 3, p: "p0", e: 1, dmg: 20e9, final: false, team: [] };
  const p = Union.plan({ members, runs: [...history, odd], now });
  assert.ok(Number.isFinite(p.total) && all(p).every((h) => Number.isFinite(h.dmg)));
  assert.equal(p.hitsLeft, 89);
});

test("hồ sơ riêng tư: lấy đội đã ra trận, chưa ra trận thì suy từ level; không có gì để suy thì báo ra", () => {
  const list = members.map((m, i) => (i === 3 ? { ...m, chars: null } : m)).concat([[300, "Thap"], [900, "Cao"], [0, "Moi"]].map(([sync, name]) => ({ id: name, name, sync, chars: null })));
  const p = Union.plan({ members: list, runs: history, now }), hits = all(p).concat(p.reserve);
  assert.ok(hits.some((h) => h.id === "p3" && h.private && h.by === "own"));
  const by = (id) => hits.filter((h) => h.id === id);
  assert.ok(by("Cao").length === 3 && by("Thap").length === 3 && by("Cao").every((h) => h.by === "free" && !h.codes.length));
  assert.ok(Math.min(...by("Cao").map((h) => h.power)) > Math.max(...by("Thap").map((h) => h.power))); // level cao hơn thì được tính mạnh hơn
  assert.deepEqual(p.short, [{ member: "Moi", left: 3, found: 0 }]);
});

test("chưa có lịch sử raid: vẫn xếp theo chỉ số, và nói rõ là mức chuẩn", () => {
  const p = Union.plan({ members, runs: [], now }), hits = all(p).concat(p.reserve);
  assert.equal(p.basis, 0); assert.equal(hits.length, 90); assert.ok(hits.every((h) => h.by === "free" && h.dmg > 5e9 && h.dmg < 100e9));
  const of = (id) => hits.filter((h) => h.id === id).reduce((a, h) => a + h.power, 0);
  assert.ok(of("p29") > of("p0"));
});

const E5 = (hp) => E.map((e) => ({ e, name: "B" + e, big: e === 3 || e === 5, hp }));
test("đội mạnh chung người hỗ trợ: vẫn xếp đủ 3 lượt mỗi người", () => {
  const support = [[1, 2], [3, 4], [5, 6]], size = [30e9, 24e9, 20e9], attack = (e) => Array.from({ length: 9 }, (_, i) => e * 100 + i);
  const list = Array.from({ length: 30 }, (_, i) => ({ id: "p" + i, name: "N" + i, chars: Object.fromEntries([1, 2, 3, 4, 5, 6, ...E.flatMap(attack)].map((c) => [c, 450000 + 5000 * i])) }));
  const runs = [1, 2, 3, 4].flatMap((season) => list.flatMap((p, i) => support.map((pair, n) => {
    const e = E[(i + n * 2 + season) % 5], t = [...pair, ...[0, 1, 2].map((k) => attack(e)[(i + n + season + k * 3) % 9])];
    return { season, p: p.id, e, dmg: size[n], final: false, team: t.map((c) => [c, p.chars[c]]) };
  })));
  const p = Union.plan({ members: list, runs, now: { season: 5, level: 1, bosses: E5(undefined) } });
  assert.equal(all(p).length + p.reserve.length, 90); assert.equal(p.short.length, 0);
});

test("level 4 không giới hạn HP: mọi lượt còn lại đều tính, không ra NaN", () => {
  const p = Union.plan({ members, runs: history, now: { season: 3, level: 4, bosses: E5(null) } });
  assert.equal(p.levels.length, 1); assert.equal(all(p).length, 90); assert.equal(p.reserve.length, 0);
  assert.ok(Math.abs(p.total - all(p).reduce((a, h) => a + h.dmg, 0)) < 1e6);
  assert.equal(Union.hpAt(4, true), Infinity);
});

test("hạ boss có chừa phần dư, và không cho ai đánh boss đã chết", () => {
  const pool = [40, 30, 20, 14, 13, 12, 11].map((d) => ({ dmg: d * 1e9 })), { hits, left } = Union.fill(100e9, pool);
  const dealt = hits.reduce((a, h) => a + h.dmg, 0);
  assert.ok(dealt >= 102e9 && dealt < 105e9 && left === 0 && hits.at(-1).kill && hits.filter((h) => h.kill).length === 1);
  const tight = Union.fill(100e9, [60, 40.02, 5].map((d) => ({ dmg: d * 1e9 }))); // lượt 5 tỷ sẽ đánh boss đã chết
  assert.deepEqual([tight.hits.length, tight.left], [2, 0]);
});

const skills = require("../fixtures/skills.json"), id = Object.fromEntries(Object.values(skills).map((c) => [c.name, c.code]));
const T = (...names) => names.map((n) => id[n]);
const sorted = (codes) => [...codes].sort((a, b) => a - b).join();
test("không bao giờ tự nghĩ ra đội: chỉ đội bạn lưu hoặc đội chính người đó từng đánh trước boss cùng hệ", () => {
  const mix = [100, 101, 202, 203, 304], saved = members.map((m) => ({ p: m.id, e: 4, codes: mix })), p = Union.plan({ members, runs: history, now, saved });
  const mine = new Set(history.map((r) => `${r.p}|${r.e}|${sorted(r.team.map(([c]) => c))}`));
  for (const h of all(p).concat(p.reserve)) {
    if (h.by === "saved") assert.ok(h.e === 4 && sorted(h.codes) === sorted(mix));
    else assert.ok(h.by === "own" && mine.has(`${h.id}|${h.e}|${sorted(h.codes)}`), `${h.id} hệ ${h.e}`);
  }
});

test("đội tự dựng chỉ dùng cho người dựng nó, và chỉ khi người đó đủ Nikke", () => {
  const strong = [900, 901, 902, 903, 904], list = members.map((m, i) => (i < 10 ? { ...m, chars: { ...m.chars, ...Object.fromEntries(strong.map((c) => [c, 900000])) } } : m));
  const run = (saved) => { const p = Union.plan({ members: list, runs: history, now, saved }); return all(p).concat(p.reserve).filter((h) => h.by === "saved"); };
  assert.deepEqual(run([{ p: "p4", e: 2, codes: strong }]).map((h) => [h.id, h.e]), [["p4", 2]]);
  assert.equal(run([{ p: "p20", e: 2, codes: strong }]).length, 0);
});

test("đội từng đánh chỉ lấy từ 3 mùa gần nhất", () => {
  const old = history.map((r) => ({ ...r, season: r.season - 5 })), p = Union.plan({ members, runs: old, now }), hits = all(p).concat(p.reserve);
  assert.equal(hits.length, 90); assert.ok(hits.every((h) => h.by === "free"));
});

test("boss từng gặp dễ hơn thì được tính lấy nhiều HP hơn, kể cả khi quay lại với hệ khác hay bản Rebuild", () => {
  // Con Mace xuất hiện ở hai hệ, lần nào cũng dễ hơn boss khác.
  const mace = (r) => (r.season === 1 ? r.e === 1 : r.e === 4), runs = history.map((r) => ({ ...r, b: mace(r) ? "Mace" : `Boss ${r.e}`, dmg: r.dmg * (mace(r) ? 1.4 : 1) })), m = Union.fit(runs);
  const at = (b) => m.guess("p7", 2, team(2, 470000), b);
  assert.ok(at("Mace") > at("Chưa gặp") * 1.1, String(at("Mace") / at("Chưa gặp"))); assert.equal(at("Rebuild Mace"), at("Mace")); assert.equal(at(undefined), at("Chưa gặp"));
});

test("cùng một đội, ai có Nikke mạnh hơn thì được tính lấy nhiều HP hơn; mỗi lượt ghi level và lực chiến", () => {
  const p = Union.plan({ members, runs: history, now }), hits = all(p).concat(p.reserve);
  for (const e of E) { const l = hits.filter((h) => h.e === e).sort((a, b) => a.power - b.power); assert.ok(l.length < 2 || l.at(-1).dmg > l[0].dmg); }
  assert.ok(hits.every((h) => h.sync === people[h.id.slice(1)].sync && h.power === 5 * people[h.id.slice(1)].unit));
});

test("ước tính đội tự dựng ra tổng HP boss mất: theo lực chiến, theo khắc hệ, và theo lịch sử nếu có", () => {
  const codes = T("Liter", "Crown", "Scarlet: Black Shadow", "Neon", "Anis"), none = Object.values(skills).filter((c) => c.step === 3).slice(0, 5).map((c) => c.code);
  const ask = (x) => Union.estimate({ skills, ...x }), of = (list, each) => list.map((c) => [c, each]);
  const { count, teams: [a, b, c] } = ask({ teams: [{ e: 5, team: of(codes, 320000) }, { e: 5, team: of(codes, 640000) }, { e: 1, team: of(codes, 320000) }] });
  assert.equal(count, 0); assert.ok(a.dmg > 3e9 && a.dmg < 60e9, String(a.dmg)); // một lượt hard thật cỡ 15–20 tỷ HP
  assert.ok(b.dmg / a.dmg > 2.2 && b.dmg / a.dmg < 2.5); assert.ok(a.dmg > c.dmg); // Scarlet hệ Gió khắc Iron
  assert.equal(ask({ teams: [{ e: 5, team: of(none, 320000) }, { e: 5, team: of(codes, 0) }] }).teams.filter((t) => t.dmg !== null).length, 0);
  const runs = [1, 2, 3].flatMap((season) => [0, 1, 2, 3].map((i) => ({ season, p: "p" + i, e: 5, dmg: 30e9, final: false, team: codes.map((x) => [x, 320000]) })));
  const learnt = ask({ teams: [{ e: 5, team: of(codes, 320000) }], runs, me: "p0" });
  assert.equal(learnt.count, 12); assert.ok(learnt.teams[0].known && Math.abs(learnt.teams[0].dmg / 30e9 - 1) < 0.05);
});

test("đội yếu đã lưu không được làm kế hoạch mất HP", () => {
  const one = [{ ...members[20], chars: Object.fromEntries([...Array(20)].map((_, i) => [1000 + i, 500000]).concat([...Array(5)].map((_, i) => [2000 + i, 40000]))) }];
  const weak = [{ p: members[20].id, e: 1, codes: [2000, 2001, 2002, 2003, 2004] }], base = Union.plan({ members: one, runs: [], now }), p = Union.plan({ members: one, runs: [], now, saved: weak });
  assert.ok(all(p).concat(p.reserve).every((h) => h.by === "free")); assert.ok(p.total >= base.total * 0.999);
});

test("đội mạnh đụng người với hai đội yếu: vẫn chọn đội mạnh, không chọn hai đội yếu cho đủ số", () => {
  const strong = [1, 2, 3, 4, 5], b = [1, 11, 12, 13, 14], c = [2, 21, 22, 23, 24], chars = Object.fromEntries([...strong.map((x) => [x, 700000]), ...[...b, ...c].filter((x) => x > 5).map((x) => [x, 60000]), ...[31, 32, 33, 34, 35, 36, 37, 38, 39, 40].map((x) => [x, 400000])]);
  const p = Union.plan({ members: [{ ...members[0], chars }], runs: [], now, saved: [strong, b, c].map((codes, i) => ({ p: members[0].id, e: 2 + i, codes })) }), hits = all(p).concat(p.reserve);
  assert.equal(hits.length, 3); assert.ok(hits.some((h) => h.by === "saved" && h.codes.includes(5))); assert.ok(!hits.some((h) => h.codes.includes(11) || h.codes.includes(21)));
});

test("đội có thật vẫn được ưu tiên khi ngang ngửa với ước tính theo chỉ số", () => {
  const p = Union.plan({ members, runs: history, now });
  assert.ok(all(p).concat(p.reserve).every((h) => h.by === "own"));
});
