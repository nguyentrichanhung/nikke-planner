const assert = require("node:assert/strict"), test = require("node:test");
const Dps = require("../../server/static/dps.js"), skills = require("../../server/data/skills.json");
const find = (name) => { const c = Object.values(skills).find((x) => x.name === name); assert.ok(c, name); return Dps.parse(c); };
const team = (...names) => names.map(find), run = (names, e, o) => Dps.simulate(team(...names), e, o);
const FIRE = ["Liter", "Crown", "Snow White: Heavy Arms", "Helm", "Elegg: Boom and Shock"], WATER = ["Anis: Star", "Little Mermaid", "Arcana", "Cinderella", "Anis: Sparkling Summer"];

test("đọc được mọi skill trong bảng chính thức mà không ra số vô nghĩa", () => {
  for (const c of Object.values(skills)) for (const f of Dps.parse(c).fx) for (const k of ["value", "hit", "tick", "swap", "secs"]) assert.ok(f[k] === undefined || Number.isFinite(f[k]) || f[k] === Infinity, `${c.name} ${k}`);
});
test("bảng khắc hệ: Fire yếu Water, Water yếu Electric, Wind yếu Fire, Electric yếu Iron, Iron yếu Wind", () => { assert.deepEqual({ ...Dps.WEAK }, { 1: 2, 2: 4, 3: 1, 4: 5, 5: 3 }); });
test("đúng người khắc hệ được đánh dấu, và khắc hệ thì gây nhiều sát thương hơn hẳn", () => {
  const good = run(WATER, 2), bad = run(WATER, 5), i = WATER.indexOf("Cinderella");
  assert.ok(good.rows[i].strong && !bad.rows[i].strong); assert.ok(good.rows[i].total > bad.rows[i].total * 1.5);
  assert.deepEqual(good.rows.map((r) => r.strong), team(...WATER).map((c) => c.el === 4));
});
test("thiếu một bậc burst thì không có full burst", () => {
  const r = run(["Liter", "Snow White: Heavy Arms", "Helm", "Elegg: Boom and Shock", "Cinderella"], 1);
  assert.equal(r.valid, false); assert.equal(r.fulls, 0);
});
test("chuỗi burst hợp lệ: khoảng 9 đến 14 lần trong 3 phút, mỗi lần cách nhau ít nhất 10 giây", () => {
  for (const [names, e] of [[FIRE, 1], [WATER, 2]]) {
    const r = run(names, e);
    assert.ok(r.valid && r.fulls >= 9 && r.fulls <= 14, String(r.fulls)); assert.equal(r.log.length, r.fulls);
    assert.ok(r.log.every((t, i) => !i || t - r.log[i - 1] >= 10)); assert.equal(r.first, r.log[0]);
  }
});
test("tổng bằng cộng từng người, và chạy hai lần ra cùng kết quả", () => {
  const a = run(FIRE, 1), b = run(FIRE, 1);
  assert.equal(a.total, b.total); assert.ok(Math.abs(a.total - a.rows.reduce((s, r) => s + r.total, 0)) < 1e-6 * a.total);
  assert.ok(a.rows.every((r) => r.total >= 0 && r.gun <= r.total * (1 + 1e-9)));
});
test("có người buff thì cả đội mạnh hơn, không có lõi thì yếu hơn", () => {
  const buffed = run(FIRE, 1), sg = FIRE.with(1, "Biscuit");
  assert.ok(buffed.total > run(sg, 1).total * 1.1); assert.ok(run(FIRE, 1, { core: 0 }).total < buffed.total);
});
test("súng giữ nạp bị chặn ở nhịp bắn chính thức: nhịp cho phép cao hơn thì mới bắn được nhiều hơn", () => {
  const base = team(...WATER), i = WATER.indexOf("Cinderella"), c = base[i], free = base.with(i, { ...c, gun: { ...c.gun, rpm: c.gun.rpm * 3 } });
  assert.ok(c.gun.hold && c.gun.rpm > 60);
  assert.ok(Dps.simulate(free, 2).rows[i].gun > Dps.simulate(base, 2).rows[i].gun * 1.2);
});

const CUBES = require("../../server/data/cubes.json"), cubeId = (name) => Object.keys(CUBES).find((k) => CUBES[k].name === name);
const SQUAD = ["Liter", "Crown", "Scarlet: Black Shadow", "Neon", "Anis"].map((n) => Object.values(skills).find((c) => c.name === n));
const grown = (mine = {}, opts = {}, e = 5) => Dps.simulate(SQUAD.map((c) => Dps.build(c, mine, CUBES)), e, opts);

test("cube, dòng trang bị và level skill đều đổi kết quả đúng chiều", () => {
  const base = grown().total;
  for (const name of ["Resilience", "Wingman", "Bastion"]) assert.ok(grown({ cube: [cubeId(name), 15] }).total > base, name);
  assert.ok(grown({ cube: [cubeId("Resilience"), 15] }).total > grown({ cube: [cubeId("Resilience"), 1] }).total);
  assert.equal(grown({ cube: [cubeId("Vigor"), 3] }).total, base); // chỉ cộng máu
  assert.equal(grown({ cube: [999, 15] }).total, base); // cube chưa có trong bảng
  assert.ok(grown({ skills: [1, 1, 1] }).total < grown({ skills: [7, 7, 7] }).total && grown({ skills: [7, 7, 7] }).total < base);
  assert.equal(grown({ skills: [10, 10, 10] }).total, base);
  const atk = (lv) => grown({ options: [7000500 + 1, 7000800 + lv] }).total;
  assert.ok(atk(15) > atk(1));
});

test("thời gian, tầm, bộ phận, phòng thủ boss và điều khiển tay", () => {
  const base = grown().total;
  assert.ok(grown({}, { seconds: 90 }).total < base * 0.62);
  assert.ok(grown({}, { def: 42000 }).total < base);
  assert.ok(grown({}, { core: 0 }).total < base);
  const sr = Object.values(skills).find((c) => c.gun.type === "SR" && c.step === 3), team = [...SQUAD.slice(0, 2), sr, ...SQUAD.slice(3)].map((c) => Dps.build(c));
  const at = (o) => Dps.simulate(team, 5, o).rows[2].gun;
  assert.ok(at({ band: "far" }) > at({}) && at({}) > at({ band: "close" })); assert.ok(at({ hand: 2 }) > at({}));
});

test("ép level 400: mạnh hơn thì bị hạ, yếu hơn thì được nâng", () => {
  assert.equal(Dps.atLevel(400, 400), 1);
  assert.ok(Dps.atLevel(704, 400) > 0.24 && Dps.atLevel(704, 400) < 0.32); assert.ok(Dps.atLevel(200, 400) > 2);
  assert.ok(Dps.atLevel(5000, 400) > 0 && Number.isFinite(Dps.atLevel(0, 400)));
});
test("cube giảm sát thương phải nhận (Tempering) không làm tăng sát thương gây ra", () => {
  const skills = require("../../server/data/skills.json"), cubes = require("../../server/data/cubes.json"), team = ["Liter", "Crown", "Scarlet: Black Shadow", "Nayuta", "Liberalio"].map((n) => Object.values(skills).find((c) => c.name === n));
  const hp = (cube) => Dps.simulate(team.map((c) => Dps.build(c, { power: 5e5, cube }, cubes)), 5, { acc: 1, def: 12000, seconds: 180 }).total;
  assert.equal(hp([1000311, 15]), hp([1000308, 15])); assert.ok(hp([1000303, 15]) > hp([1000308, 15])); // ngang cube chỉ tăng máu
});

// Vị trí xếp: đổi chỗ thì ai burst và ai nhận buff đổi theo.
const placed = (names, o) => run(names, 4, { place: true, ...o });
test("đánh tự động: người burst III đứng trái luôn được burst trước", () => {
  const casts = (names) => Object.fromEntries(placed(names).rows.map((r, i) => [names[i], r.casts])), three = ["Snow White: Heavy Arms", "Helm", "Cinderella"];
  const a = casts(["Liter", "Crown", ...three]), b = casts(["Liter", "Crown", ...three.toReversed()]);
  assert.ok(a[three[0]] > a[three[2]] && b[three[2]] > b[three[0]]);
  assert.equal(run(["Liter", "Crown", ...three], 4).total.toFixed(0), run(["Liter", "Crown", ...three], 4, { hand: -1 }).total.toFixed(0));
});
test("skill theo ô đứng: Rouge phải ở hàng sau, Belorta chỉ buff người bên phải", () => {
  const r = (i) => { const t = ["Crown", "Snow White: Heavy Arms", "Helm", "Cinderella"]; t.splice(i, 0, "Rouge"); return placed(t).rows; };
  assert.ok(r(1).reduce((a, x) => a + x.total, 0) > r(0).reduce((a, x) => a + x.total, 0));
  const witch = (names) => placed(names).rows[names.indexOf("Cinderella")].total, W = "Belorta: Pumpkin Witch";
  assert.ok(witch(["Liter", W, "Cinderella", "Helm", "Snow White: Heavy Arms"]) > witch(["Liter", W, "Helm", "Cinderella", "Snow White: Heavy Arms"]) * 1.02);
});
test("buff tầm theo chỗ boss đứng: mỗi loại súng một khác, súng phóng không có", () => {
  const gun = (type, band) => { const c = Object.values(skills).find((x) => x.gun.type === type && x.step === 3); return Dps.simulate([...team("Liter", "Crown"), Dps.parse(c), ...team("Helm", "Cinderella")], 4, { band }).rows[2].gun; };
  const best = { SG: "close", SMG: "close", AR: "mid", MG: "far", SR: "far" };
  for (const [type, band] of Object.entries(best)) for (const other of ["close", "mid", "far"]) assert.ok(gun(type, band) >= gun(type, other) * 0.999, `${type} ${other}`);
  assert.equal(gun("RL", "close"), gun("RL", "far"));
});
