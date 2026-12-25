"use strict";
// Trang Mô phỏng: union raid (3 đội, mỗi đội một boss) và solo raid (5 đội, một boss), không dùng lại Nikke. Dùng chung hàm của cards.js và app.js.
let decks = null; // { mode, union[3], solo[5], stage }, lưu ở saved/decks; trang Union đọc lại phần union

// --- Đổi đội hình: teams là danh sách đội, một chỗ đứng là { d: đội, s: ô } ---
/* Đổi chỗ hai ô bất kỳ. Cả ô đi theo Nikke, kể cả cube đã chỉnh. Điều khiển tay đi theo Nikke khi đổi trong đội;
   đổi khác đội thì ở lại ô đó, còn ô thành trống thì về tự động. */
function simSwap(teams, a, b) {
  const x = teams[a.d], y = teams[b.d];
  [x.slots[a.s], y.slots[b.s]] = [y.slots[b.s], x.slots[a.s]];
  if (x === y) x.hand = x.hand === a.s ? b.s : x.hand === b.s ? a.s : x.hand;
  for (const t of [x, y]) if (!t.slots[t.hand]) t.hand = -1;
}
// Đưa một Nikke vào ô. Đang đứng ở ô khác thì đổi chỗ với người ở đó, nên không bao giờ trùng người.
function simBring(teams, code, to) {
  const s = (t) => t.slots.findIndex((x) => x?.c === code), d = teams.findIndex((t) => s(t) >= 0);
  if (d >= 0) simSwap(teams, { d, s: s(teams[d]) }, to); else teams[to.d].slots[to.s] = { c: code };
}
// Xếp cả đội một lần. Ai đang ở đội khác thì dời sang, giữ cube đã chỉnh.
function simCopy(teams, d, codes) {
  const kept = new Map(teams.flatMap((t) => t.slots.filter(Boolean).map((x) => [x.c, x])));
  for (const t of teams) { t.slots.forEach((x, k) => { if (x && codes.includes(x.c)) t.slots[k] = null; }); if (!t.slots[t.hand]) t.hand = -1; }
  teams[d].slots.splice(0, 5, ...codes.map((c) => kept.get(c) ?? { c }));
}
// Tác dụng chính của cube, đọc từ lời văn của game: "Reload Speed ▲ 29.69%." thành "Nạp đạn +29,69%". Cube mới chưa có tên tiếng Việt thì giữ tiếng Anh.
const SIM_EFFECT = [[/hit rate/i, "Chính xác"], [/charge damage/i, "Sát thương charge"], [/charge speed/i, "Tốc độ charge"], [/reload speed/i, "Nạp đạn"], [/reloads/i, "Hồi đạn"], [/ammunition/i, "Số đạn"], [/burst gauge/i, "Nạp burst"], [/hp of cover/i, "HP vật chắn"],
  [/def/i, "DEF"], [/healing/i, "Hồi máu"], [/damage taken/i, "Sát thương nhận"], [/parts/i, "Sát thương bộ phận"], [/pierce/i, "Sát thương xuyên"], [/distributed/i, "Sát thương chia"]];
function simEffect(text = "") {
  const m = text.match(/([A-Za-z][A-Za-z' ]*?)\s*(▲|▼)\s*([\d.]+)\s*(%?)/), shots = text.match(/firing (\d+)/);
  return m ? `${SIM_EFFECT.find(([re]) => re.test(m[1]))?.[1] ?? m[1]} ${m[2] === "▲" ? "+" : "−"}${Number(m[3]).toLocaleString("vi-VN")}${m[4] || (shots ? ` viên/${shots[1]} phát` : "")}` : text;
}

const loadSim = typeof document === "undefined" ? null : (() => {
  const SIZE = { union: 3, solo: 5 }, STAGE = { e: 5, boss: "", now: "" }; // now: boss của mùa lúc lưu, để biết khi nào có mùa mới
  const STANDARD = { acc: 1, def: 12000 }; // boss union: thiết lập mà số HP đã học theo
  const TRIAL = { level: 400, def: 42000 }; // màn thử thách solo raid ép mọi Nikke về level 400, boss thủ khoảng 23.000, tức 18% ATK lúc đó. Mô phỏng dùng ATK level 600 nên quy ra 42.000
  const PLACE = 0.25; // vị trí xếp: 439 lượt thật cùng đội khác thứ tự chỉ chênh bằng 0,21 ± 0,28 mức mô phỏng tính ra
  const FREE = [0, 0]; // không lắp cube
  const view = $("view-mo-phong"), side = $("sim-side");
  let sim = null, loading = 0, run = 0, saving = 0, rows = [], stage = null, picker = null;
  let at = null; // đang sửa { d: đội, s: ô, part: "nikke" | "cube" | "boss" | "runs" }; boss và runs có s = -1, d = -1 là boss chung của solo raid; null: bảng chọn đóng (điện thoại)
  let moving = false; // đang chờ bấm ô thứ hai để đổi chỗ
  const past = { union: [], solo: [] }, kept = {}; // các bản trước của từng chế độ, cho nút Hoàn tác

  const list = () => decks[decks.mode], solo = () => decks.mode === "solo", slotNow = () => list()[at.d].slots[at.s];
  const button = (textContent, onclick, more) => el("button", { type: "button", textContent, onclick, ...more });
  const tell = (text) => { $("sim-status").textContent = text; }, busy = (on) => { $("sim-total").ariaBusy = String(on); };

  // Mỗi lần mở trang đều đọc lại, để theo kịp lần cập nhật tài khoản và union mới nhất.
  async function loadSim() {
    const mine = ++loading;
    if (!sim) tell("Đang tải…");
    let next, saved;
    try {
      const [bk, p, u, kept, s] = await Promise.all([skillBook(), api("pvp"), api("union"), decks ? null : api("saved/decks"), state ?? api("state")]);
      const powers = p.roster.map((r) => r.raid).sort((a, b) => a - b);
      next = { ...bk, mine: new Map(p.roster.map((r) => [r.code, r])), middle: powers[powers.length >> 1] || Union.TYPICAL / 5, sync: s.account?.sync,
        hint: !p.roster.length ? 'Chưa đọc được Nikke của bạn. Bấm "Cập nhật".' : p.roster.every((r) => !r.cube) ? 'Chưa đọc được cube đang đeo: tải lại tiện ích rồi bấm "Cập nhật".' : "", me: p.me, runs: u.runs ?? [], bosses: u.now?.bosses ?? [], key: `${u.at}|${bk.at}` };
      saved = kept;
    } catch (e) { tell(`Không đọc được server: ${e.message}`); return; }
    if (mine !== loading) return;
    sim = next;
    decks ??= tidy(saved);
    const codes = [...sim.mine.values()].sort((a, b) => b.raid - a.raid).map((r) => r.code).filter((c) => sim.skills[c]);
    codes.push(...Object.values(sim.skills).filter((c) => !sim.mine.has(c.code)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.code));
    const who = codes.map((c) => c + ":" + look(c)).join();
    if (picker?.who !== who) picker = { who, ...nikkePicker({ codes, look, note: (c) => (sim.mine.size && !sim.mine.has(c) ? "Chưa có" : ""), pick: put, extra: [["Khắc boss", (c) => c.el === Dps.WEAK[stageOf(list()[Math.max(at?.d ?? 0, 0)]).e]]] }) }; // kho không đổi thì giữ nguyên chữ đang tìm và bộ lọc
    for (const mode of Object.keys(SIZE)) kept[mode] ??= copy(mode);
    cube.fill();
    draw();
    compute();
  }
  const look = (code) => sim.mine.get(code)?.look ?? 0;

  // Dữ liệu đã lưu có thể thiếu ô hoặc có Nikke lạ: chỉ giữ phần đọc được, mỗi Nikke một chỗ.
  function tidy(saved) {
    const stage = (d) => Object.fromEntries(Object.entries(STAGE).map(([k, v]) => [k, typeof d?.[k] === typeof v ? d[k] : v]));
    const slot = (x) => (sim.skills[x?.c] ? { c: Number(x.c), ...(Array.isArray(x.cube) ? { cube: x.cube.slice(0, 2).map(Number) } : {}) } : null);
    const list = (mode) => { const seen = new Set(), once = (x) => (x && !seen.has(x.c) && seen.add(x.c) ? x : null);
      return Array.from({ length: SIZE[mode] }, (_, i) => { const d = saved?.[mode]?.[i], slots = [0, 1, 2, 3, 4].map((k) => once(slot(d?.slots?.[k]))); return { ...stage(d), ...(d ? {} : { e: sim.bosses[i]?.e ?? STAGE.e }), hand: slots[d?.hand] ? d.hand : -1, slots }; }); };
    const out = { mode: saved?.mode === "solo" ? "solo" : "union", union: list("union"), solo: list("solo"), stage: stage(saved?.stage) };
    for (const d of [...out.union, ...out.solo, out.stage]) if (!EL[d.e]) d.e = STAGE.e;
    const { boss, e } = sim.solos[0];
    if (out.stage.now !== boss) Object.assign(out.stage, { e, boss, now: boss }); // có mùa solo mới thì về boss mới
    if (!saved?.union) { // lần đầu: điền sẵn các đội chính bạn đã đánh ở mùa union gần nhất
      const mine = sim.runs.filter((r) => r.p === sim.me && r.team.length === 5), last = Math.max(0, ...mine.map((r) => r.season));
      mine.filter((r) => r.season === last).slice(0, 3).forEach((r, i) => Object.assign(out.union[i], { e: r.e, slots: r.team.map(([c]) => slot({ c })) }));
    }
    return out;
  }

  const equipped = (code) => sim.mine.get(code)?.cube ?? FREE;
  const cubeOf = (s) => s.cube ?? equipped(s.c);
  function save() {
    clearTimeout(saving);
    saving = setTimeout(async () => { try { await api("saved/decks", decks); } catch (e) { tell(`Chưa lưu được đội: ${e.message}`); } }, 500);
  }
  const copy = (mode) => JSON.stringify(mode === "solo" ? { solo: decks.solo, stage: decks.stage } : { union: decks.union });
  // Mọi thay đổi đều đi qua đây, nên việc nào cũng hoàn tác được.
  function changed() {
    const { mode } = decks, next = copy(mode);
    if (next === kept[mode]) return;
    past[mode] = [...past[mode].slice(-49), kept[mode]];
    kept[mode] = next;
    $("sim-undo").disabled = false;
    compute();
    save();
  }
  function undo() {
    const { mode } = decks;
    if (!past[mode].length) return;
    kept[mode] = past[mode].pop();
    Object.assign(decks, JSON.parse(kept[mode]));
    moving = false;
    draw();
    compute();
    save();
  }

  // Boss đang đánh: chỗ đứng và bộ phận lấy từ bảng game.
  const stageOf = (d) => (solo() ? decks.stage : d);
  const foeOf = (s) => (solo() ? sim.solos.find((b) => b.boss === s.boss && b.e === s.e) : sim.bosses.find((b) => b.e === s.e));
  const shown = (b) => ({ ...b, name: b.boss ?? b.name }); // bảng solo raid ghi tên ở "boss"
  const bossOf = (s) => shown(foeOf(s) ?? { e: s.e, name: (solo() && s.boss) || `Boss ${elem(s.e).n}` });
  const foes = () => (solo() ? sim.solos.filter((b, i, all) => all.findIndex((x) => x.boss === b.boss && x.e === b.e) === i) : sim.bosses.length ? sim.bosses : Object.keys(EL).map((e) => ({ e: Number(e), name: `Boss ${elem(e).n}` }))).map(shown);

  // Các đội bạn đã đánh thật trước boss hệ này, mới nhất trước.
  function played(e) {
    const seen = new Set();
    return sim.runs.filter((r) => r.p === sim.me && r.e === e && r.team.length === 5 && r.team.every(([c]) => sim.skills[c])).sort((a, b) => b.season - a.season)
      .filter((r) => { const key = r.team.map(([c]) => c).sort().join(); return !seen.has(key) && seen.add(key); });
  }

  // --- Vẽ. Khung dựng một lần mỗi chế độ; sau đó chỉ sửa đúng ô vừa đổi, để không mất vị trí cuộn, tiêu điểm hay chữ đang gõ ---
  function draw() {
    press("sim-modes", decks.mode);
    $("sim-undo").disabled = !past[decks.mode].length;
    $("sim-total").textContent ||= "\u00a0"; // giữ chỗ trong lần tính đầu
    stage = solo() ? bossHolder(-1) : null;
    $("sim-stage").replaceChildren(...(stage ? [el("div", { className: "box" }, stage.card)] : []));
    rows = list().map(deckRow);
    $("sim-decks").replaceChildren(...rows.map((r) => r.root));
    $("sim-bars").replaceChildren(...rows.map((r) => r.tab));
    if (picker.root.parentElement !== $("sim-side-body")) $("sim-side-body").replaceChildren(picker.root, cube.root, bosses, runs);
    if (!at || at.d >= rows.length || (at.part === "boss" && (at.d < 0) !== solo())) at = phone.matches ? null : free(0);
    paint();
  }
  function bossHolder(i) { // i = -1 là boss chung của solo raid
    const h = {};
    h.show = () => { const b = bossOf(stageOf(list()[i])), card = bossCard(b, `Đổi boss${i < 0 ? "" : ` của đội ${i + 1}`}, đang là ${b.name}, ${elem(b.e).n}`, () => choose(i, -1, "boss")); h.card?.replaceWith(card); h.card = card; };
    h.show();
    return h;
  }
  function deckRow(d, i) {
    const r = { sum: el("b"), share: bar(0), out: el("output"), note: el("p", { className: "note", textContent: "\u00a0" }), boss: solo() ? null : bossHolder(i) }, name = `Đội ${i + 1}`;
    r.slots = d.slots.map((_, k) => slotCard(d, i, k));
    r.hand = el("select", { className: "field", onchange: () => { d.hand = Number(r.hand.value); changed(); } });
    r.past = button("Đội đã đánh", () => choose(i, -1, "runs"), { ariaLabel: `Lấy đội đã đánh cho đội ${i + 1}` });
    r.clear = button("Xóa đội", () => { d.slots.fill(null); d.hand = -1; at = { d: i, s: 0, part: "nikke" }; paint(); reveal(); changed(); r.slots[0].b.focus({ preventScroll: true }); }, { ariaLabel: `Xóa đội ${i + 1}` });
    r.tab = button("", () => { at = phone.matches ? null : free(i); paint(); r.root.scrollIntoView(); });
    r.tab.append(el("span", { textContent: name }), r.sum, r.share);
    r.root = el("section", { className: "box deck", ariaLabel: name },
      el("div", { className: "head" }, el("h2", { textContent: name }), el("label", {}, el("span", { textContent: "Cách đánh" }), r.hand), r.past, r.clear, r.out),
      el("div", { className: "fight" }, r.boss?.card, el("div", { className: "five" }, ...r.slots.map((s) => s.cell))), r.note);
    return r;
  }
  function slotCard(d, i, k) {
    const s = { code: undefined, tid: undefined, bar: bar(0), hp: el("b"), miss: el("small"), icon: el("span", { className: "cube-icon" }), name: el("span"), level: el("b") };
    s.b = button("", () => choose(i, k, "nikke"), { className: "slot" });
    s.chip = button("", () => choose(i, k, "cube"), { className: "cube-chip" });
    s.chip.append(s.icon, el("span", {}, s.name, " ", s.level));
    s.cell = el("div", { className: "cell" }, s.b, s.chip);
    s.say = (hp = "") => { const x = d.slots[k]; s.b.ariaLabel = `Đội ${i + 1}, vị trí ${k + 1}, ${x ? `${nameOf(x.c)}${hp && ", " + hp}` : "trống"}`; };
    s.show = () => {
      const x = d.slots[k], [tid, lv] = x ? cubeOf(x) : FREE;
      if (s.code !== (x?.c ?? 0)) { // chỉ thay hình khi đổi người
        s.code = x?.c ?? 0;
        s.score(0, "");
        s.b.replaceChildren(...(x ? [portrait(x.c, look(x.c)), el("span", { className: "label-name", textContent: nameOf(x.c) }), s.miss, s.bar, s.hp] : [el("span", { className: "open", textContent: "Chọn" })]));
        s.miss.textContent = x && sim.mine.size && !sim.mine.has(x.c) ? "Chưa có" : "";
      }
      if (s.tid !== tid) { s.tid = tid; s.icon.replaceChildren(cubePicture(tid)); }
      s.name.textContent = cubeName(tid); s.level.textContent = tid ? lv : "";
      s.chip.hidden = !x;
      s.chip.classList.toggle("own", !!x?.cube);
      s.chip.ariaLabel = x ? `Cube của ${nameOf(x.c)}: ${s.name.textContent}${tid ? `, level ${lv}` : ""}` : "";
      s.say();
    };
    s.score = (share, hp) => { s.bar.firstChild.style.width = share * 100 + "%"; s.hp.textContent = hp; };
    return s;
  }

  // --- Bảng chọn: một khung duy nhất, là cột bên trên màn hình rộng và tấm trượt đáy trên điện thoại ---
  const bosses = el("div", { className: "boss-grid" }), runs = el("div", { className: "runs" });
  const cubeName = (tid) => (tid ? sim.cubes[tid]?.name ?? "Cube lạ" : "Không cube");
  const cubePicture = (tid) => (art && sim.cubes[tid]?.img ? picture([sim.cubes[tid].img]) : "");
  const cube = { level: el("input", { type: "range", min: 1, max: 15, ariaLabel: "Level cube" }), lv: el("output"), grid: el("div", { className: "cubes" }) };
  {
    const set = (to) => { const x = slotNow(); if (String(to) === String(equipped(x.c))) delete x.cube; else x.cube = [...to]; paint(); changed(); };
    const team = (to) => { for (const x of list()[at.d].slots) if (x) { if (to) x.cube = [...to]; else delete x.cube; } paint(); changed(); };
    const dial = () => [cubeOf(slotNow())[0], Number(cube.level.value)];
    cube.level.oninput = () => cube.show(dial());
    cube.level.onchange = () => set(dial());
    cube.all = button("Cho cả đội", () => team(cubeOf(slotNow())));
    cube.worn = button("Về cube đang đeo", () => set(equipped(slotNow().c)));
    cube.back = button("Cả đội về cube đang đeo", () => team(null));
    cube.dial = el("label", { className: "dial" }, "Level", cube.level, cube.lv);
    cube.root = el("div", {}, cube.dial, el("div", { className: "tools" }, cube.all, cube.worn, cube.back), cube.grid);
    // Cube làm đổi số HP của mô phỏng đứng trước; hệ nào cube nào cũng có "elem" nên không tính.
    const acts = (tid) => Object.keys(Dps.build(Object.values(sim.skills)[0], { cube: [tid, 15] }, sim.cubes).add).some((k) => k !== "elem");
    cube.fill = () => {
      const cell = (tid) => { const c = { tid, effect: el("small"), worn: el("small", { className: "worn", textContent: "Đang đeo" }) };
        c.b = button("", () => set(tid ? [tid, cubeOf(slotNow())[1] || 15] : FREE));
        c.b.append(el("span", { className: "cube-icon" }, cubePicture(tid)), el("span", {}, el("strong", { textContent: cubeName(tid) }), c.effect, c.worn));
        return c; };
      const all = Object.keys(sim.cubes).map(Number), first = all.filter(acts).map(cell), other = all.filter((t) => !acts(t)).map(cell), none = cell(0);
      cube.cells = [...first, none, ...other];
      cube.grid.replaceChildren(...first.map((c) => c.b), none.b, el("p", { className: "note", textContent: "Không đổi HP" }), ...other.map((c) => c.b));
    };
    cube.show = ([tid, lv]) => {
      cube.lv.textContent = lv; cube.dial.hidden = !tid;
      for (const c of cube.cells) { c.b.ariaPressed = String(c.tid === tid); c.effect.textContent = c.tid ? simEffect(sim.cubes[c.tid].levels[(lv || 15) - 1]?.[0]) : ""; }
    };
    cube.paint = () => {
      const x = slotNow(), now = cubeOf(x), worn = equipped(x.c)[0];
      cube.level.value = now[1] || 15; cube.show(now);
      for (const c of cube.cells) c.worn.hidden = !worn || c.tid !== worn;
      cube.worn.hidden = !x.cube;
      cube.back.hidden = list()[at.d].slots.filter((s) => s?.cube).length < 2;
    };
  }
  function runCard(r) {
    const codes = r.team.map(([c]) => c), away = codes.filter((c) => list().some((d, i) => i !== at.d && d.slots.some((x) => x?.c === c))).length;
    return el("button", { type: "button", onclick: () => { simCopy(list(), at.d, codes); close(); changed(); } },
      el("span", { className: "minis" }, ...codes.map((c) => mini(c, look(c)))), el("span", {}, el("strong", { textContent: ty(r.dmg) }), el("small", { textContent: `Mùa ${raidNo(r.season)}${away ? `, ${away} người đang ở đội khác` : ""}` })));
  }

  // Ô trống đầu tiên của đội; đội đã đủ thì ô đầu.
  const free = (i) => ({ d: i, s: Math.max(0, list()[i].slots.indexOf(null)), part: "nikke" });
  const buttonOf = ({ d, s, part }) => (part === "boss" ? (d < 0 ? stage : rows[d].boss).card : part === "runs" ? rows[d].past : rows[d].slots[s][part === "cube" ? "chip" : "b"]);
  const reveal = () => buttonOf(at).closest(".cell, .boss-card, .head").scrollIntoView({ block: "nearest" }); // lề cuộn trong style.css chừa chỗ cho dải tổng HP và tấm trượt đáy
  function choose(d, s, part) {
    if (moving) {
      moving = false;
      if (s >= 0 && (at.d !== d || at.s !== s)) { simSwap(list(), at, { d, s }); at = { d, s, part: "nikke" }; }
      paint(); changed();
      return;
    }
    if (at?.d === d && at.s === s && at.part === part && (phone.matches || part !== "nikke")) return close(); // bấm lại để đóng
    at = { d, s, part };
    paint(); reveal();
    const panel = $("sim-side-body").querySelector(":scope > :not([hidden])");
    (phone.matches ? side : part === "nikke" ? picker.find : panel.querySelector("[aria-pressed=true]") ?? panel.querySelector("button"))?.focus({ preventScroll: true }); // máy tính: bấm ô rồi gõ tên ngay
  }
  function close() {
    if (!at) return;
    const from = at;
    moving = false;
    at = phone.matches ? null : { d: Math.max(at.d, 0), s: Math.max(at.s, 0), part: "nikke" };
    paint();
    buttonOf(from).focus({ preventScroll: true });
  }
  function put(code) {
    if (slotNow()?.c === code) return;
    simBring(list(), code, at);
    const open = list()[at.d].slots.indexOf(null);
    if (open >= 0) at = { ...at, s: open };
    paint(); changed();
  }
  function remove({ d, s }) {
    const t = list()[d];
    t.slots[s] = null;
    if (t.hand === s) t.hand = -1;
    paint(); changed();
  }
  function setBoss(b) {
    const i = at.d;
    Object.assign(stageOf(list()[i]), solo() ? { e: b.e, boss: b.boss } : { e: b.e });
    (i < 0 ? stage : rows[i].boss).show();
    close();
    changed();
  }

  // Vẽ lại phần chọn: viền ô, và bảng chọn đúng với thứ đang sửa.
  function paint() {
    const l = list();
    if (at?.part === "cube" && !slotNow()) at.part = "nikke";
    const x = at?.s >= 0 ? slotNow() : null, part = at?.part, on = (d, s, p) => String(at?.d === d && at.s === s && part === p);
    rows.forEach((r, i) => {
      r.slots.forEach((s, k) => { s.show(); s.b.ariaPressed = on(i, k, "nikke"); s.chip.ariaPressed = on(i, k, "cube"); });
      if (r.boss) r.boss.card.ariaPressed = on(i, -1, "boss");
      r.past.ariaPressed = on(i, -1, "runs");
      r.past.hidden = !played(stageOf(l[i]).e).length;
      r.hand.replaceChildren(...options([[-1, "Tự động"], ...l[i].slots.flatMap((s, k) => (s ? [[k, `Điều khiển ${nameOf(s.c)}`]] : []))], l[i].hand));
      r.clear.disabled = l[i].slots.every((s) => !s);
      r.tab.ariaCurrent = at?.d === i ? "true" : null;
    });
    if (stage) stage.card.ariaPressed = on(-1, -1, "boss");
    side.hidden = !at;
    view.classList.toggle("moving", moving);
    if (!at) return;
    const team = `Đội ${at.d + 1}`, spot = at.s >= 0 ? `${team}, vị trí ${at.s + 1}` : at.d >= 0 ? team : "";
    $("sim-side-title").textContent = moving ? "Chọn ô để đổi" : part === "boss" ? "Chọn boss" : part === "runs" ? "Đội đã đánh" : part === "cube" ? `Cube của ${nameOf(x.c)}` : x ? nameOf(x.c) : "Chọn Nikke";
    $("sim-side-spot").textContent = moving ? `${nameOf(x.c)}, ${spot.toLowerCase()}` : spot;
    $("sim-move").hidden = part !== "nikke" || !x;
    $("sim-move").textContent = moving ? "Hủy" : "Đổi chỗ";
    $("sim-drop").hidden = $("sim-move").hidden || moving;
    $("sim-close").hidden = moving || (!phone.matches && part === "nikke");
    picker.root.hidden = part !== "nikke"; cube.root.hidden = part !== "cube"; bosses.hidden = part !== "boss"; runs.hidden = part !== "runs";
    if (part === "cube") cube.paint();
    if (part === "runs") runs.replaceChildren(...played(stageOf(l[at.d]).e).map(runCard));
    if (part === "boss") { const now = bossOf(stageOf(l[at.d])); bosses.replaceChildren(...foes().map((b) => bossCard(b, `Chọn ${b.name}, ${elem(b.e).n}`, () => setBoss(b), b.name === now.name && b.e === now.e))); }
    if (part === "nikke") { picker.filter(); picker.mark((code) => { const i = l.findIndex((d) => d.slots.some((s) => s?.c === code)); return i < 0 ? "" : `Đội ${i + 1}`; }, true); }
  }

  // --- Kéo thả: chuột kéo ngay; ngón tay giữ 0,3 giây rồi kéo, còn vuốt thì trang vẫn cuộn ---
  let drag = null; // { code, from: ô xuất phát hoặc null khi lấy từ bảng chọn, x, y, x0, y0, on: đã nhấc lên, to: chỗ đang ở dưới con trỏ }
  function under(e) {
    const cell = e?.closest(".cell");
    for (const [d, r] of rows.entries()) { const s = r.slots.findIndex((x) => x.cell === cell); if (s >= 0) return { d, s, cell }; }
    return side.contains(e) && e ? { side } : null;
  }
  function follow() {
    drag.ghost.style.transform = `translate(${drag.x}px, ${drag.y}px)`;
    drag.to?.cell?.classList.remove("over");
    drag.to = under(document.elementFromPoint(drag.x, drag.y));
    drag.to?.cell?.classList.add("over");
  }
  function lift() {
    drag.on = true;
    drag.ghost = el("div", { className: "ghost" }, portrait(drag.code, look(drag.code)));
    document.body.append(drag.ghost);
    view.classList.add("dragging");
    view.classList.toggle("from-slot", !!drag.from); // điện thoại: ẩn tấm trượt để thấy các đội khác
    follow();
    requestAnimationFrame(glide);
  }
  function glide() { // kéo tới mép trên hoặc mép dưới thì trang tự cuộn
    if (!drag?.on) return;
    const step = drag.to?.side ? 0 : drag.y < $("sim-sum").getBoundingClientRect().bottom + 24 ? -10 : drag.y > innerHeight - 40 ? 10 : 0;
    if (step) { scrollBy(0, step); follow(); }
    requestAnimationFrame(glide);
  }
  function settle(drop) {
    const { on, from, code, ghost, to, timer } = drag;
    clearTimeout(timer);
    drag = null;
    if (!on) return;
    ghost.remove();
    to?.cell?.classList.remove("over");
    view.classList.remove("dragging", "from-slot");
    if (!drop || !to || (from && to.d === from.d && to.s === from.s)) return;
    moving = false;
    if (to.side) { if (from) remove(from); return; }
    if (from) simSwap(list(), from, to); else simBring(list(), code, to);
    if (at) at = { d: to.d, s: to.s, part: "nikke" };
    paint(); changed();
  }
  view.addEventListener("pointerdown", (e) => {
    const spot = e.target.closest(".slot") && under(e.target), code = spot ? list()[spot.d].slots[spot.s]?.c : Number(e.target.closest("#sim-side .pick")?.dataset.code);
    if (e.button || !e.isPrimary || !code) return;
    const touch = e.pointerType !== "mouse";
    drag = { code, from: spot, touch, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, timer: touch ? setTimeout(lift, 300) : 0 };
  });
  document.addEventListener("pointermove", (e) => {
    if (!drag || !e.isPrimary) return;
    drag.x = e.clientX; drag.y = e.clientY;
    const far = Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 8;
    if (drag.on) { drag.far ||= far; follow(); } else if (far) { if (drag.touch) settle(false); else { lift(); drag.far = true; } }
  });
  document.addEventListener("pointerup", () => {
    if (!drag) return;
    if (drag.far) { // vừa kéo xong: bỏ cú click trình duyệt gửi kèm
      const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
      addEventListener("click", stop, true);
      setTimeout(() => removeEventListener("click", stop, true));
    }
    settle(true);
  });
  document.addEventListener("pointercancel", () => { if (drag) settle(false); });
  view.addEventListener("touchmove", (e) => { if (drag?.on) e.preventDefault(); }, { passive: false });
  view.addEventListener("contextmenu", (e) => { if (drag?.touch) e.preventDefault(); }); // giữ lâu trên hình không mở menu của trình duyệt
  document.addEventListener("keydown", (e) => {
    if (view.hidden || !sim || e.isComposing) return;
    if (e.key === "Escape") { if (drag) settle(false); else if (moving) { moving = false; paint(); } else if (!picker.find.value) close(); }
    if (e.key === "z" && (e.ctrlKey || e.metaKey) && !picker.find.value) { e.preventDefault(); undo(); }
  });

  // Thứ tự để so: thứ tự hay được dùng nhất trong các lượt thật của đúng đội này; chưa ai dùng thì lấy cách xếp burst III tốt nhất.
  function usual(codes, e, total) {
    const key = codes.toSorted((a, b) => a - b).join(), seen = new Map();
    for (const r of sim.runs) if (r.e === e && r.team.length === 5 && r.team.map(([c]) => c).sort((a, b) => a - b).join() === key) { const k = r.team.map(([c]) => c).join(); seen.set(k, (seen.get(k) ?? 0) + 1); }
    if (seen.size) return total([...seen].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number));
    const spots = codes.flatMap((c, i) => (sim.skills[c].step === 3 ? [i] : [])), orders = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
    return Math.max(...orders(spots.map((i) => codes[i])).map((o) => total(codes.map((c, i) => (spots.includes(i) ? o[spots.indexOf(i)] : c)))));
  }

  async function compute() {
    const mine = ++run, mode = decks.mode, work = [], blank = (r, out, note) => { r.out.textContent = out; r.note.textContent = note || "\u00a0"; r.dealt = 0; r.slots.forEach((s) => { s.score(0, ""); s.say(); }); };
    list().forEach((d, i) => {
      const row = rows[i], codes = d.slots.map((s) => s?.c);
      if (!codes.every(Boolean)) blank(row, "Thiếu Nikke", "");
      else {
        const s = stageOf(d), grow = (x, cube) => { const m = sim.mine.get(x.c); return Dps.build(sim.skills[x.c], { power: m?.raid ?? sim.middle, skills: m?.skills, options: m?.options, treasure: m?.treasure, cube }, sim.cubes); };
        const foe = foeOf(s), units = new Map(d.slots.map((x) => [x.c, grow(x, cubeOf(x))])), hero = codes[d.hand], here = { ...STANDARD, ...(mode === "solo" ? { def: TRIAL.def } : {}), band: foe?.band, parts: !!foe?.parts };
        const play = (order, more) => Dps.simulate(order.map((c) => units.get(c)), s.e, { ...here, place: true, hand: order.indexOf(hero), ...more }), custom = play(codes);
        if (!custom.valid) blank(row, "Thiếu burst", "Đội thiếu một bậc burst.");
        else work.push({ row, custom, ratio: play(codes, { place: false }).total / Dps.simulate(d.slots.map((x) => grow(x, equipped(x.c))), s.e, mode === "union" ? { ...STANDARD, band: here.band, parts: here.parts } : STANDARD).total *
            (play(codes, { step: 0.4 }).total / usual(codes, s.e, (o) => play(o, { step: 0.4 }).total)) ** PLACE,
          ask: { e: s.e, b: mode === "union" ? foe?.name : undefined, team: codes.map((c) => [c, sim.mine.get(c)?.raid ?? sim.middle]) } });
      }
    });
    if (work.length) { // số cũ đứng yên tới khi có số mới
      busy(true);
      let est;
      try { est = await ask("estimate", { teams: work.map((w) => w.ask), runs: sim.runs, skills: sim.skills, me: sim.me, key: sim.key, book: sim.at }); } catch (e) { if (mine === run) { work.forEach((w) => blank(w.row, "", "")); sumUp(); busy(false); tell(`Không tính được: ${e.message}`); } return; }
      if (mine !== run) return; // đã đổi đội trong lúc tính
      work.forEach(({ row, custom, ratio }, n) => {
        if (est.teams[n].dmg === null) return blank(row, "Thiếu dữ liệu", "");
        // Số HP học từ lượt raid thật; cube, cách đánh, vị trí xếp và boss khác đi thì co giãn theo mô phỏng.
        const dealt = est.teams[n].dmg * ratio * (mode === "solo" ? Dps.atLevel(state?.account?.sync ?? sim.sync ?? TRIAL.level, TRIAL.level) : 1), top = Math.max(...custom.rows.map((x) => x.total)) || 1;
        row.dealt = dealt;
        row.out.textContent = ty(dealt);
        row.note.textContent = `${custom.fulls} full burst, lần đầu ở giây ${num.format(custom.first)}`;
        custom.rows.forEach((x, k) => { const hp = ty(dealt * x.total / custom.total); row.slots[k].score(x.total / top, hp); row.slots[k].say(`${hp} HP, ${pct(x.total / custom.total)} của đội`); });
      });
    }
    sumUp();
    busy(false);
    tell(sim.hint);
  }
  function sumUp() {
    const top = Math.max(...rows.map((r) => r.dealt ?? 0)) || 1, hp = (n) => (n ? ty(n) : "0 tỷ");
    for (const r of rows) { r.sum.textContent = hp(r.dealt); r.share.firstChild.style.width = (r.dealt ?? 0) / top * 100 + "%"; }
    $("sim-total").textContent = hp(rows.reduce((t, r) => t + (r.dealt ?? 0), 0));
  }

  new ResizeObserver(() => view.style.setProperty("--bar", parseFloat(getComputedStyle($("sim-sum")).top) + $("sim-sum").offsetHeight + 16 + "px")).observe($("sim-sum")); // dải tổng cao thêm khi có báo lỗi
  $("sim-undo").onclick = undo;
  $("sim-close").onclick = close;
  $("sim-move").onclick = () => { moving = !moving; paint(); };
  $("sim-drop").onclick = () => { remove(at); buttonOf(at).focus({ preventScroll: true }); };
  for (const b of $("sim-modes").querySelectorAll("button")) b.onclick = () => { if (!sim || decks.mode === b.value) return; decks.mode = b.value; at = null; moving = false; draw(); compute(); save(); };
  phone.addEventListener("change", () => { if (!sim) return; at = phone.matches ? null : at ?? free(0); moving = false; paint(); });
  return loadSim;
})();
if (typeof module !== "undefined") module.exports = { simSwap, simBring, simCopy, simEffect };
