const assert = require("node:assert/strict"), test = require("node:test");
const { simSwap, simBring, simCopy, simEffect } = require("../../server/static/sim.js"), table = require("../../server/data/cubes.json");

// Hai đội: đội 0 gồm 1–5, người 2 đang đổi cube và được điều khiển; đội 1 gồm 6–9 và một ô trống.
const teams = () => [{ hand: 1, slots: [1, 2, 3, 4, 5].map((c) => (c === 2 ? { c, cube: [1000303, 9] } : { c })) }, { hand: 0, slots: [6, 7, 8, 9].map((c) => ({ c })).concat(null) }];
const codes = (l) => l.map((t) => t.slots.map((x) => x?.c ?? 0));

test("đổi chỗ trong đội: cube và điều khiển tay đi theo Nikke", () => {
  const l = teams(); simSwap(l, { d: 0, s: 1 }, { d: 0, s: 4 });
  assert.deepEqual(codes(l)[0], [1, 5, 3, 4, 2]); assert.deepEqual(l[0].slots[4].cube, [1000303, 9]); assert.equal(l[0].hand, 4);
});
test("đổi khác đội: cube đi theo; ô còn người thì giữ điều khiển tay, ô trống thì về tự động", () => {
  let l = teams(); simSwap(l, { d: 0, s: 1 }, { d: 1, s: 2 });
  assert.deepEqual(codes(l), [[1, 8, 3, 4, 5], [6, 7, 2, 9, 0]]); assert.deepEqual(l[1].slots[2].cube, [1000303, 9]); assert.deepEqual([l[0].hand, l[1].hand], [1, 0]);
  l = teams(); simSwap(l, { d: 0, s: 1 }, { d: 1, s: 4 });
  assert.deepEqual(codes(l), [[1, 0, 3, 4, 5], [6, 7, 8, 9, 2]]); assert.equal(l[0].hand, -1);
});
test("chọn người mới thì thay; chọn người đang ở đội khác thì hai người đổi chỗ, không trùng và không thủng ô", () => {
  const l = teams(); simBring(l, 20, { d: 0, s: 0 }); assert.equal(codes(l)[0][0], 20);
  simBring(l, 6, { d: 0, s: 2 }); assert.deepEqual(codes(l), [[20, 2, 6, 4, 5], [3, 7, 8, 9, 0]]);
});
test("lấy đội đã đánh: mỗi người chỉ đứng một chỗ, cube đã chỉnh được giữ", () => {
  const l = teams(); simCopy(l, 1, [2, 30, 7, 31, 1]);
  assert.deepEqual(codes(l), [[0, 0, 3, 4, 5], [2, 30, 7, 31, 1]]); assert.deepEqual(l[1].slots[0].cube, [1000303, 9]); assert.equal(l[0].hand, -1);
});
test("tác dụng cube đọc được từ lời văn của game, ở mọi cube và mọi level", () => {
  const cubes = Object.values(table.cubes ?? table), at15 = (name) => simEffect(cubes.find((c) => c.name === name).levels[14][0]);
  assert.equal(at15("Resilience"), "Nạp đạn +29,69%"); assert.equal(at15("Bastion"), "Hồi đạn +3 viên/10 phát"); assert.equal(at15("Tempering"), "Sát thương nhận −9,69%");
  for (const c of cubes) for (const [text] of c.levels) assert.match(simEffect(text), /^\D+ [+−][\d,]+(%| viên\/\d+ phát)$/, c.name);
});
