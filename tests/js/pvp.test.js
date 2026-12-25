const assert = require("node:assert/strict"), test = require("node:test"), { execFileSync } = require("node:child_process"), path = require("node:path");
const Pvp = require("../../server/static/pvp.js");
const root = path.join(__dirname, "../.."), read = (f) => require(path.join(root, "server/data", f));
const arena = JSON.parse(execFileSync(process.env.PYTHON || path.join(root, ".venv/bin/python"), ["-c", `
import json; from server import arena
r=lambda f: json.load(open("server/data/"+f)); print(json.dumps(arena.build(r("arena/characters.json"),r("arena/templates.json"),r("nikke_list.json"))))`], { cwd: root, maxBuffer: 1e8, env: { ...process.env, PYTHONUTF8: "1" } }));
const extra = { skills: read("skills.json"), picks: read("arena/picks.json"), champion: read("arena/champion.json") };
const codes = [...new Set(Object.values(arena.chars).map((c) => c.code))], code = (id) => arena.chars[id].code;
const data = (power = () => 5e5, treasure = true, more = () => ({})) => ({ ...arena, ...extra, roster: codes.map((c) => ({ code: c, power: power(c), treasure, skills: [7, 7, 7], options: [], ...more(c) })) });
const best = (d) => { const have = Pvp.owned(d.roster, d.chars, d); return (id) => have.get(id + "-treasure") ?? have.get(id); };
const real = [...extra.champion.teams.map((t) => t.ids), ...extra.champion.sets.flat()];

test("không dùng nhân vật chưa nuôi, và không coi bản thường là bản Treasure", () => {
  const weak = code("noah");
  assert.ok(Pvp.ranked(data((c) => (c === weak ? 6000 : 5e5)), "attack").every((t) => t.team.every((c) => c.code !== weak)));
  assert.ok(Pvp.ranked(data(undefined, false), "attack").every((t) => t.team.every((c) => !c.id.endsWith("-treasure"))));
});
test("chưa có Treasure thì skill được đọc theo lời văn trước Treasure", () => {
  const strip = (d) => best(d)("rosanna").kit.some((k) => k.tag === "strip"), plain = extra.skills[code("rosanna")].plain;
  assert.ok(strip(data()));
  assert.equal(strip(data(undefined, false)), Pvp.kit(plain).some((k) => k.tag === "strip"));
  assert.notDeepEqual(plain, extra.skills[code("rosanna")].skills);
});
test("đọc đúng skill quyết định trong arena", () => {
  const tags = (id) => best(data())(id).kit.map((k) => k.tag + (k.burst ? "*" : ""));
  assert.ok(tags("noah").includes("guardAll*")); assert.ok(tags("biscuit").includes("guardDef")); assert.ok(tags("blanc").includes("lastAlly*"));
  assert.ok(tags("jackal").includes("share")); assert.ok(tags("rosanna").includes("strip")); assert.ok(tags("soda").includes("stun*")); assert.ok(tags("vesti-tactical-upgrade").includes("trueNuke*"));
  assert.ok(!tags("biscuit").includes("buff"), "buff đến sau full burst không được tính");
});
test("chỉ người bên trái của mỗi bậc được burst, nên đổi chỗ Noah và Trina làm mất lớp bất tử", () => {
  const get = best(data()), ids = ["moran", "noah", "neon-vision-eye", "helm", "trina"], swap = ["moran", "trina", "neon-vision-eye", "helm", "noah"];
  const [a, b] = [ids, swap].map((l) => Pvp.grade(l.map(get), "defense", data(), true));
  assert.equal(a.cast[1].id, "noah"); assert.equal(b.cast[1].id, "trina"); assert.ok(a.axes.hold > b.axes.hold);
});
test("Red Hood lấp bậc burst còn thiếu", () => {
  const get = best(data()), g = Pvp.grade(["nayuta", "helm", "red-hood", "snow-white-heavy-arms", "emilia"].map(get), "attack", data(), true);
  assert.deepEqual(g.cast.map((c) => c.id), ["red-hood", "nayuta", "helm-treasure"]);
});
test("tốc độ burst: đội 2RL nhanh hơn đội 3RL, dòng tốc độ nạp rút ngắn thêm, Snow White: Heavy Arms thì không", () => {
  const lines = (c) => ({ options: Array(4).fill(7001010) }), slow = best(data()), quick = best(data(undefined, true, lines)), t = (get, ids) => Pvp.fillTime(ids.map(get), "attack");
  const two = ["trina", "anis", "centi", "jackal", "anis-star"], three = ["moran", "bay", "biscuit", "anis-star", "neon-vision-eye"];
  assert.ok(t(slow, two) <= 2.01 && t(slow, three) > 2.5);
  assert.ok(t(quick, three) < t(slow, three) * 0.9);
  assert.equal(quick("snow-white-heavy-arms").cs, 0); assert.ok(quick("jackal").cs > 15);
});
test("22 đội thật ở Champion Arena điểm cao hơn hẳn đội ghép bừa, kể cả khi bỏ phần được đánh giá cao", () => {
  const d = data(), have = Pvp.owned(d.roster, d.chars, d), pool = [...have.values()].filter((c) => !have.has(c.id + "-treasure")), get = best(d);
  let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const rand = () => { for (;;) { const t = new Set(); while (t.size < 5) t.add(pool[Math.floor(rnd() * pool.length)]); const l = [...t]; if (["I", "II", "III"].every((s) => l.some((c) => c.burst === s))) return l; } };
  const s = (g) => g.score - g.axes.rated * Pvp.WEIGHT.defense.rated / 10, noise = Array.from({ length: 200 }, () => s(Pvp.grade(rand(), "defense", d))).sort((a, b) => a - b);
  const scores = real.map((ids) => s(Pvp.grade(ids.map(get), "defense", d, true))).sort((a, b) => a - b);
  assert.ok(scores[0] > noise[150], "đội thật thấp nhất vẫn hơn 75% đội ghép bừa"); assert.ok(scores[scores.length >> 1] > noise[195]);
});
test("đội đã có trận thật được giữ nguyên thứ tự đứng", () => {
  const d = data(), ids = extra.champion.teams[2].ids, only = new Set(ids.map(code)), [t] = Pvp.lists({ ...d, roster: d.roster.filter((r) => only.has(r.code)) }, "defense").score;
  assert.deepEqual(t.team.map((c) => c.code), ids.map(code)); assert.equal(t.seen, true);
});
test("tài khoản trống, bản tiện ích cũ hoặc thiếu bảng skill không làm hỏng trang", () => {
  for (const mode of ["attack", "defense"]) assert.deepEqual(Pvp.lists({ ...data(), roster: [] }, mode), { score: [], fame: [] });
  const old = { ...arena, roster: codes.map((c) => ({ code: c, power: 5e5, treasure: true, skills: null, options: [] })) };
  assert.equal(Pvp.report(old).attack.score.length, 6);
  assert.equal(Pvp.report({ ...old, ...extra }).defense.score.length, 6);
});
test("bảng khắc chế: đúng 10 đội, đủ người, đủ số trận", () => {
  const c = extra.champion.counters;
  assert.equal(c.length, 10); assert.ok(c.every((x) => [...x.foe, ...x.ids].every((id) => arena.chars[id]) && new Set(x.ids).size === 5 && x.w + x.l >= 10));
});
test("đội phòng thủ thật chỉ thành ứng viên khi phòng thủ", () => {
  const set = extra.champion.sets[0], key = (ids) => [...ids].sort().join(), wanted = new Set(set.slice(1).map(key)); // đội đầu trùng với một đội Champion Arena
  const only = { ...data(), templates: [], picks: { arena: { bands: {} } }, champion: { ...extra.champion, teams: [extra.champion.teams[2]], counters: [], versus: [], sets: [set] } };
  const found = (mode) => Pvp.ranked(only, mode).filter((t) => wanted.has(key(t.team.map((c) => c.id.replace("-treasure", ""))))).length;
  assert.ok(found("defense") > 0); assert.equal(found("attack"), 0);
});

// --- Đấu với đội cụ thể ---
const champ = extra.champion, cubes = read("cubes.json"), foe = (ids, power = 2.5e6, more = {}) => ({ codes: ids.map(code), power, ...more });
const full = (more) => ({ ...data(undefined, true, more), cubes, key: more ? "" : "full" });
test("phạt lực chiến đúng bảng của game: dưới 15,4% không trừ, từ đó trừ 20% rồi tăng dần tới 90%", () => {
  assert.equal(Pvp.penalty(0.85), 0); assert.ok(Math.abs(Pvp.penalty(0.8459) - 0.2) < 1e-9);
  assert.ok(Math.abs(Pvp.penalty(0.8359) - 0.228) < 1e-9); assert.equal(Pvp.penalty(0.3), 0.9);
});
test("đánh lại các cặp Champion Arena đã có kết quả thật: bên thắng thật có khả năng thắng cao hơn", () => {
  const m = Pvp.learn(full()), rows = champ.versus.filter(([, , w, l]) => w + l >= 10 && Math.abs(w - l) > 4);
  const d = (a, b) => { const only = new Set(champ.teams[a].ids.map(code)), r = full(); return Pvp.duel({ ...r, key: "", roster: r.roster.filter((x) => only.has(x.code)), templates: [] }, [{ teams: [foe(champ.teams[b].ids)] }], true)[0].win; };
  const right = rows.filter(([a, b, w, l]) => (d(a, b) > 0.5) === (w > l)).length;
  assert.ok(right >= rows.length - 1, `${right}/${rows.length}`); assert.ok(m.w.el > 0 && m.w.first > 0);
});
test("đối thủ mạnh hơn thì khó thắng hơn; Champion Arena không phạt lực chiến", () => {
  const d = full(), win = (power, champion) => Pvp.duel(d, [{ teams: [foe(champ.teams[1].ids, power)] }], champion)[0];
  assert.ok(win(2e6).win > win(2.5e6).win && win(2.5e6).win > win(3.2e6).win);
  assert.ok(win(3.2e6).win < win(3.2e6, true).win); assert.ok(win(3.2e6).rounds[0].best.cut > 0.2); assert.equal(win(3.2e6, true).rounds[0].best.cut, 0);
});
test("3 và 5 trận: không dùng lại Nikke, khả năng thắng cả trận khớp với từng trận, đủ đội", () => {
  for (const n of [1, 3, 5]) {
    const [r] = Pvp.duel(full(), [{ teams: champ.teams.slice(0, n).map((t) => foe(t.ids)) }], n === 5), all = r.rounds.flatMap((x) => x.best.team.map((c) => c.code));
    assert.equal(r.rounds.length, n); assert.equal(new Set(all).size, n * 5); assert.ok(Math.abs(r.win - Pvp.majority(r.rounds.map((x) => x.best.p))) < 1e-9);
    assert.ok(r.rounds.every((x) => x.others.length && x.best.p > 0 && x.best.p < 1 && x.best.team.filter((c) => c.step).length === 3));
  }
  assert.ok(Math.abs(Pvp.majority([0.5, 0.5, 0.5]) - 0.5) < 1e-12);
});
test("đội mẫu không đủ người cho 5 trận thì ghép từ Nikke còn lại, vẫn không trùng ai", () => {
  const d = full(), few = new Set(champ.teams.slice(0, 2).flatMap((t) => t.ids).map(code));
  const [r] = Pvp.duel({ ...d, key: "", templates: [], champion: { ...champ, sets: [], counters: [], teams: champ.teams.slice(0, 2), versus: [champ.versus[0]] }, picks: { arena: { bands: {} } } }, [{ teams: champ.teams.slice(0, 5).map((t) => foe(t.ids)) }], true);
  const all = r.rounds.flatMap((x) => x.best?.team.map((c) => c.code) ?? []);
  assert.ok(few.size === 10 && r.rounds.every((x) => x.best && x.best.p > 0)); assert.equal(new Set(all).size, 25);
});
test("cube Quantum làm đầy burst nhanh hơn ở đội có đủ súng bắn liên tục, không bao giờ làm chậm đi", () => {
  const get = (more) => { const h = Pvp.owned(full(more).roster, arena.chars, { ...extra, cubes }); return (ids) => Pvp.fillTime(ids.map((id) => h.get(id)), "attack"); };
  const with_ = get(() => ({ arena_cube: [1000307, 15] })), without = get();
  assert.ok(real.every((ids) => with_(ids) <= without(ids))); assert.ok(real.filter((ids) => with_(ids) < without(ids) - 0.01).length > 5);
  const them = (i, quantum) => Pvp.duel(full(), [{ teams: [foe(champ.teams[i].ids, 2.5e6, { quantum })] }])[0].rounds[0].best.foeTime;
  assert.ok(champ.teams.some((_, i) => them(i, 5) < them(i, 0)));
});
test("đội đối thủ thiếu bậc burst thì báo đúng đội; tài khoản ít Nikke thì trận thiếu đội để trống", () => {
  assert.deepEqual(Pvp.duel(full(), [{ teams: [foe(champ.teams[0].ids), foe(["noah", "biscuit", "crown", "blanc", "rosanna"])] }])[0].bad, 1);
  const d = full(), only = new Set(champ.teams[1].ids.map(code)), [r] = Pvp.duel({ ...d, key: "", roster: d.roster.filter((x) => only.has(x.code)) }, [{ teams: champ.teams.slice(0, 3).map((t) => foe(t.ids)) }]);
  assert.equal(r.rounds.filter((x) => x.best).length, 1); assert.equal(r.win, 0);
});

test("đội chưa có trận thật không được coi ngang đội Champion Arena: toàn Nikke ít dùng thì thua đội mạnh, và được đánh dấu", () => {
  const d = full(), used = new Set([...champ.teams.flatMap((t) => t.ids), ...champ.counters.flatMap((c) => [...c.ids, ...c.foe]), ...champ.sets.flat(2)].map(code)), top = new Set(Object.values(extra.picks.arena.bands).flat());
  const odd = { ...d, key: "", roster: d.roster.filter((r) => !used.has(r.code) && !top.has(r.code)) }, foes = champ.teams.map((t) => ({ teams: [foe(t.ids)] })), p = Pvp.duel(odd, foes, true).map((r) => r.win);
  const m = Pvp.learn(d), best = champ.teams.map((t) => m.strength([...t.ids].sort().join())), strongest = best.indexOf(Math.max(...best));
  assert.ok(p[strongest] < 0.35, String(p[strongest])); assert.ok(p.reduce((a, b) => a + b) / p.length < 0.5, p.map((x) => x.toFixed(2)).join(" "));
  assert.equal(Pvp.duel(odd, foes.slice(0, 1), true)[0].rounds[0].best.seen, false); assert.equal(Pvp.duel(d, foes.slice(0, 1), true)[0].rounds[0].best.seen, true);
});
test("hai danh sách mặc định: xếp đúng theo số hiển thị, sáu đội khác nhau rõ rệt, đội nào cũng đủ burst và sáu tiêu chí", () => {
  const buzz = Object.fromEntries(["moran", "noah", "blanc", "jackal", "noise"].map((id, i) => [code(id), 10 - i])), d = { ...data(), buzz };
  for (const mode of ["attack", "defense"]) {
    const l = Pvp.lists(d, mode);
    for (const [key, rows] of Object.entries(l)) {
      assert.equal(rows.length, 6);
      rows.forEach((t, i) => {
        assert.ok(!i || rows[i - 1][key] >= t[key], `${mode} ${key}: ${rows.map((x) => x[key].toFixed(1))}`);
        assert.deepEqual(t.team.map((c) => c.step).filter(Boolean).sort(), ["I", "II", "III"]); assert.deepEqual(Object.keys(t.axes).sort(), Object.keys(Pvp.AXES).sort());
        for (const o of rows.slice(0, i)) assert.ok(t.team.filter((c) => o.team.some((x) => x.code === c.code)).length <= 2);
      });
    }
    assert.ok(l.fame.every((t) => !t.near && t.score >= l.score[0].score - 15)); assert.ok(l.fame[0].team.some((c) => buzz[c.code]));
  }
  assert.equal(Pvp.fame([1, 2, 3, 4, 5], {}), 0); assert.equal(Pvp.fame([1, 1, 1, 1, 1], { 1: 7 }), 10);
});

test("Nikke mới chỉ thành ứng viên mạnh khi có ít nhất hai bài arena gần đây nhắc tới", () => {
  const d = data(), [id, c] = Object.entries(d.chars).find(([i, x]) => !i.endsWith("-treasure") && !Object.values(d.picks.arena.bands).flat().includes(x.code));
  const top = (n) => Pvp.owned([{ code: c.code, power: 1000 }], { [id]: { ...c, tier: null, fit: null, est: true } }, { ...d, buzz: { [c.code]: n } }).get(id).top;
  assert.deepEqual([top(0), top(1), top(2)], [false, false, true]);
});

test("bảng Champion Arena cũ đi thì bớt nặng tay: các đội được coi là gần ngang nhau hơn, đội chưa có trận thật bớt bị trừ", () => {
  const at = (f) => ({ ...data(), champion: { ...extra.champion, fade: { matrix: f, counters: f, teams: f } } }), [now, old] = [1, 0.1].map((f) => Pvp.learn(at(f)));
  const [k, [w, l]] = [...now.real][0]; assert.deepEqual(old.real.get(k), [w * 0.1, l * 0.1]);
  const spread = (m) => { const u = [...m.field.keys()].map(m.strength); return Math.max(...u) - Math.min(...u); }; assert.ok(spread(old) < spread(now) * 0.7, `${spread(now)} ${spread(old)}`);
  const gap = (f) => { const d = at(f), l = Pvp.ranked(d, "attack"); return l.find((x) => x.from !== "real").score; };
  assert.ok(gap(0.1) > gap(1) + 3);
});
test("đội thật đọc hằng tuần được tính là đội có trận thật", () => {
  const ids = ["moran", "nayuta", "helm", "drake", "snow-white-heavy-arms"], only = new Set(ids.map(code)), d = data(), mine = d.roster.filter((r) => only.has(r.code));
  const seen = (used) => Pvp.lists({ ...d, roster: mine, champion: { ...extra.champion, used } }, "attack").score[0];
  assert.equal(seen([])?.seen ?? false, false); assert.equal(seen([ids]).seen, true);
});
