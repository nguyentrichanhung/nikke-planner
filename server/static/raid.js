"use strict";
// Trang Union raid: lượt của từng người, HP từng boss, lượt đánh cả union. Kế hoạch do union.js xếp trong luồng riêng.
const RAID_HITS = 3, RAID_PAST = 3;
let union = null, raid = null, raidRun = 0, raidReading = false, raidTab = null, raidWho = null; // raidReading: tiện ích đang đọc union, dòng trạng thái là của nó
const raidNo = (id) => id - 1000000, raidTy = (n) => num.format(Math.round(n / 1e9)) + " tỷ", raidLv = (l) => (l >= 4 ? "L4+" : `L${l}`);

async function loadUnion() {
  let next;
  try { [next] = await Promise.all([api("union"), skillBook().catch(() => null)]); } catch (e) { $("union-status").textContent = `Không đọc được server: ${e.message}`; return; }
  if (next.at !== union?.at || JSON.stringify(next.now) !== JSON.stringify(union.now)) raid = null; // số liệu đổi thì bỏ kế hoạch cũ, còn không thì giữ để trang khỏi nháy
  union = next;
  for (const id of ["union-body", "who-part", "union-tabs"]) $(id).hidden = !union.at;
  if (!union.at) { $("union-phase").textContent = 'Chưa có dữ liệu union. Bấm "Cập nhật union".'; return; }
  const first = (m) => m.id === union.me;
  $("who").replaceChildren(...options(union.members.toSorted((a, b) => first(b) - first(a) || a.name.localeCompare(b.name)).map((m) => [m.id, first(m) ? `${m.name} (bạn)` : m.name]), raidWho ?? union.me));
  raidTab ??= union.phase === "ended" ? "history" : "plan";
  raidDraw();
  await raidPlan();
}

async function raidPlan() {
  const run = ++raidRun, busy = "Đang xếp lượt đánh…", tell = (t) => { if ($("union-status").textContent === busy) $("union-status").textContent = t; }; // đừng đè lên báo lỗi hay tiến độ của tiện ích
  if (!raidReading) $("union-status").textContent = busy;
  try {
    const [{ skills }, kept] = await Promise.all([skillBook(), api("saved/decks")]);
    const saved = (kept?.union ?? []).filter((d) => new Set(d.slots.map((x) => x?.c).filter(Boolean)).size === 5).map((d) => ({ p: union.me, e: d.e, codes: d.slots.map((x) => x.c) })); // ba đội bạn dựng ở mục Mô phỏng
    const out = await ask("plan", { members: union.members, runs: union.runs, now: union.now, skills, saved, book: book.at });
    if (run !== raidRun) return;
    raid = out;
    tell(`Đọc lúc ${clock(union.at)}`);
  } catch (e) { if (run === raidRun) tell(`Không xếp được lượt đánh: ${e.message}`); return; }
  raidDraw();
}

// --- Một lượt đánh, đã đánh hay mới xếp, cùng một dạng: {id, level, e, name, dmg, kill, done, codes, looks, no?, by?, power?} ---
const raidPlayed = (season) => union.runs.filter((r) => r.season === season).map((r) => ({ id: r.p, level: r.l, e: r.e, name: r.b || `Boss hệ ${elem(r.e).n}`, dmg: r.dmg, kill: r.final, done: true, codes: r.team.map(([c]) => c), looks: r.looks ?? [] }));
function raidPlanned() {
  if (!raid) return [];
  const looks = new Map(union.members.map((m) => [m.id, m.looks ?? {}])), turn = (h, level, name, no) => ({ ...h, level, name, no, looks: h.codes.map((c) => looks.get(h.id)?.[c] ?? 0) });
  return [...raid.levels.flatMap((l) => l.bosses.flatMap((b) => b.hits.map((h, i) => turn(h, l.level, b.name, i + 1)))), ...raid.reserve.map((h) => turn(h, 0, union.now.bosses.find((b) => b.e === h.e).name))]; // level 0: lượt dự phòng
}
const raidSeasons = (before) => [...new Set(union.runs.map((r) => r.season))].filter((s) => s < before).sort((a, b) => b - a);
const raidSum = (list) => list.reduce((s, h) => s + h.dmg, 0);
const raidOrder = (list) => list.toSorted((a, b) => !!b.done - !!a.done || (a.done ? 0 : (a.level || 99) - (b.level || 99))); // đã đánh trước, rồi tới lượt được xếp, dự phòng sau cùng
const raidMinis = (h) => el("span", { className: "minis" }, ...h.codes.map((c, k) => mini(c, h.looks[k])));

function raidDraw() {
  const { phase, notice, now, live } = union, last = raidSeasons(now.season)[0];
  if (!last) raidTab = "plan";
  const history = raidTab === "history", season = history ? last : now.season, done = raidPlayed(season), plan = history ? [] : raidPlanned(), turns = [...done, ...plan];
  const left = (ms) => { const h = Math.max(0, Math.floor((ms - Date.now()) / 36e5)); return h >= 24 ? `còn ${Math.floor(h / 24)} ngày${h % 24 ? ` ${h % 24} giờ` : ""}` : `còn ${h} giờ`; };
  const about = history ? [`đã đánh ${done.length} lượt, lấy ${raidTy(raidSum(done))} HP`]
    : live ? [`level ${now.level}`, left(now.end * 1000), `đã đánh ${done.length} trên ${union.members.length * RAID_HITS} lượt`]
      : [phase === "prep" ? `bắt đầu ${clock(notice.start)}, ${left(new Date(notice.start))}` : phase === "live" ? `đang đánh${notice?.end ? `, ${left(new Date(notice.end))}` : ""}` : "", raid ? `dự kiến ${raid.hitsLeft} lượt lấy ${raidTy(raid.total)} HP` : ""];
  $("union-name").textContent = `Union raid mùa ${raidNo(season)}`;
  $("union-phase").textContent = [union.union, ...about].filter(Boolean).join(", ") + (phase === "live" && !live && !history ? '. Bấm "Cập nhật union" để đọc boss.' : "") + (union.live_error ? `. Lỗi đọc mùa đang đánh: ${union.live_error}` : "");

  const [a, b] = $("union-tabs").children;
  $("union-tabs").hidden = !last;
  a.textContent = `Mùa ${raidNo(now.season)}, ${phase === "live" ? "đang đánh" : "kế hoạch"}`;
  b.textContent = last ? `Mùa ${raidNo(last)}, đã đánh` : "";
  press("union-tabs", raidTab);

  raidMine(turns, history);
  $("bosses-title").textContent = history ? "HP đã lấy của từng boss" : live ? "HP boss hiện tại" : "HP xếp cho từng boss";
  raidBars(history ? raidPastBosses(done) : live ? raidLiveBosses(done, plan) : raidPlanBosses(plan));
  $("union-next").hidden = history || live;
  if (!history && !live) raidNext();
  raidTable(turns, season, history);
  $("copy").hidden = history || !raid;
  $("copy-text").hidden = true;
  $("union-short").textContent = !history && raid?.short.length ? `Thiếu chỉ số: ${raid.short.map((x) => `${x.member} (${x.found}/${x.left} lượt)`).join(", ")}` : "";
}

// Ba thẻ lượt của người đang chọn. Lượt chưa đánh đầu tiên được tô nổi.
function raidMine(turns, history) {
  const mine = raidOrder(turns.filter((h) => h.id === $("who").value)), next = mine.findIndex((h) => !h.done), live = union.live && !history;
  const card = (h, i) => {
    const state = h?.level === 0 ? ", dự phòng" : live && h?.done ? ", đã đánh" : live && h && i === next ? ", đánh kế tiếp" : "", top = (stage) => el("div", { className: "top" }, stage, el("span", { className: "turn", textContent: `Lượt ${i + 1}${state}` }));
    if (!h) return el("article", { className: "shot" }, top(el("span", { className: "stage" })), el("p", { className: "sum soft", textContent: history ? "Không đánh" : raid ? "Thiếu chỉ số" : "Đang xếp lượt đánh…" }));
    const more = [h.no ? `Đánh thứ ${h.no}` : "", h.kill ? "hạ boss" : "", h.by === "free" ? `power ${num.format(Math.round(h.power / 1e3))}K` : ""].filter(Boolean).join(", ");
    return el("article", { className: i === next ? "shot magenta" : "shot" }, top(bossPicture(h.name, h.e)),
      el("div", { className: "title" }, el("div", {}, el("h3", { textContent: h.name }), weakTo(h.e)), h.level ? el("p", { className: "big", textContent: raidLv(h.level) }) : null),
      el("p", { className: "sum", textContent: `${h.done ? "" : "Dự kiến "}${ty(h.dmg)} HP` }), el("p", { className: "order", textContent: more && more[0].toUpperCase() + more.slice(1) }),
      h.codes.length ? el("div", { className: "five" }, ...h.codes.map((c, k) => nikke(c, h.looks[k]))) : el("p", { className: "free", textContent: "Tự chọn đội" }));
  };
  $("union-mine").replaceChildren(...Array.from({ length: Math.max(RAID_HITS, mine.length) }, (_, i) => card(mine[i], i)));
}

// --- HP từng boss: mỗi boss một thanh, mỗi đoạn một level. bars: [level, HP của đoạn, phần đã lấy 0..1] ---
const raidGroups = (list) => [...new Set(list.map((h) => h.level))].sort((a, b) => (a || 99) - (b || 99)).map((l) => [l ? `Level ${l}` : "Lượt dự phòng", list.filter((h) => h.level === l)]);
const raidDeep = (list) => raidSum(list.filter((h) => h.level >= 4)); // từ level 4 boss không giới hạn HP: đoạn dài theo HP đã lấy
const raidPlanBosses = (plan) => union.now.bosses.map((b) => {
  const levels = (raid?.levels ?? []).map((l) => [l.level, l.bosses.find((x) => x.e === b.e)]), at = new Map(levels), list = plan.filter((h) => h.e === b.e), deep = raidDeep(list);
  return { ...b, bars: [...[1, 2, 3].map((l) => { const x = at.get(l); return [l, Union.hpAt(l, b.big), x?.hp ? 1 - x.left / x.hp : 0]; }), ...(deep ? [[4, deep, 1]] : [])],
    a: raid ? raidTy(levels.reduce((s, [, x]) => s + Math.min(x.hp, raidSum(x.hits)), 0)) : "", z: raid ? `${list.filter((h) => h.level).length} lượt` : "", groups: raidGroups(list) };
});
const raidLiveBosses = (done, plan) => union.now.bosses.map((b) => {
  const lv = union.now.level, full = b.max || Union.hpAt(lv, b.big), left = b.hp ?? full, deep = raidDeep(done.filter((h) => h.e === b.e));
  return { ...b, bars: [...[1, 2, 3].map((l) => (l === lv ? [l, full, 1 - left / full] : [l, Union.hpAt(l, b.big), l < lv ? 1 : 0])), ...(lv >= 4 ? [[4, Math.max(5e10, deep), 1]] : [])],
    a: lv >= 4 ? raidTy(deep) : left > 0 ? `Còn ${ty(left)}` : "Đã hạ", z: lv >= 4 ? "Không giới hạn HP" : `Level ${lv}`, groups: raidGroups(plan.filter((h) => h.e === b.e)) };
});
const raidPastBosses = (done) => Object.keys(EL).map(Number).filter((e) => done.some((h) => h.e === e)).map((e) => {
  const list = done.filter((h) => h.e === e), at = (l) => list.filter((h) => h.level === l), first = raidSum(at(1)), deep = raidDeep(list), big = Math.abs(first - Union.hpAt(1, true)) < Math.abs(first - Union.hpAt(1, false)); // boss lớn hay thường: nhìn HP level 1 đã mất
  return { e, name: list[0].name, bars: [...[1, 2, 3].map((l) => { const hp = Union.hpAt(l, big); return [l, hp, at(l).some((h) => h.kill) ? 1 : raidSum(at(l)) / hp]; }), ...(deep ? [[4, deep, 1]] : [])], a: raidTy(raidSum(list)), z: `${list.length} lượt`, groups: raidGroups(list) };
});

function raidBars(rows) {
  const box = $("union-bosses"), open = new Set([...box.querySelectorAll("details[open]")].map((d) => d.dataset.e)), size = (b) => b.bars.reduce((s, x) => s + x[1], 0), max = Math.max(...rows.map(size)), names = new Map(union.members.map((m) => [m.id, m.name]));
  const hit = (h, i) => el("li", { className: h.id === $("who").value ? "me" : "" }, el("span", { textContent: i + 1 }), el("div", {}, names.get(h.id) ?? "Đã rời union", h.codes.length ? raidMinis(h) : el("small", { textContent: "Tự chọn đội" })),
    el("div", { className: "get" }, ty(h.dmg), h.kill ? el("small", { textContent: "Hạ boss" }) : null));
  box.replaceChildren(...rows.map((b) => {
    const more = el("details", { className: "more", hidden: !b.groups.length, open: open.has(String(b.e)) }, el("summary", { textContent: "Xem thứ tự đánh" }), el("div", { className: "levels" }, ...b.groups.map(([title, list]) => el("div", {}, el("h3", { textContent: title }), el("ol", {}, ...list.map(hit))))));
    more.dataset.e = b.e;
    return el("div", { className: "boss" }, el("div", { className: "line" }, bossPicture(b.name, b.e),
      el("div", {}, el("h3", { textContent: b.name }), el("p", { className: "weak" }, logo(b.e, 20), ...(EL[b.e] ? ["Yếu với", logo(Dps.WEAK[b.e], 20)] : [elem(b.e).n]))),
      el("div", { className: "hp", role: "img", ariaLabel: `${b.name}: ${b.bars.map(([l, , p]) => `${raidLv(l)} ${l >= 4 ? "không giới hạn HP" : pct(p)}`).join(", ")}`, style: { width: size(b) / max * 100 + "%" } },
        ...b.bars.map(([l, hp, p]) => el("div", { style: { flex: `${hp / 1e9} 1 0` } }, bar(p), el("p", {}, raidLv(l), l >= 4 ? null : el("span", { className: "opt", textContent: `, ${ty(hp)}` }))))),
      el("div", { className: "get" }, el("p", { textContent: b.a }), el("p", { className: "note", textContent: b.z }))), more);
  }));
}

// Boss mùa tới: đọc từ bài công bố, sửa được. Đổi hệ ở một chỗ thì chỗ đang giữ hệ đó nhận hệ cũ.
function raidNext() {
  const list = union.now.bosses, n = raidNo(union.now.season), rows = () => list.map((b) => ({ e: b.e, name: union.known.includes(b.name) ? b.name : "" }));
  const send = async (bosses) => {
    try { union = await api("raid", { bosses }); } catch (e) { $("union-status").textContent = `Chưa lưu được boss: ${e.message}`; return; }
    raid = null; raidDraw(); await raidPlan();
  };
  $("union-next").replaceChildren(el("h3", { textContent: `Boss mùa ${n}${union.now.guess ? `, tạm theo mùa ${n - 1}` : ""}` }),
    el("ol", { className: "next" }, ...list.map((b, i) => el("li", {}, bossPicture(b.name, b.e),
      el("select", { className: "field", ariaLabel: `Tên của boss ${i + 1}`, onchange: (x) => { const r = rows(); r[i].name = x.target.value; send(r); } }, ...options([["", "Boss mới"], ...union.known.map((t) => [t, t])], b.name)),
      el("select", { className: "field", ariaLabel: `Hệ của boss ${i + 1}`, onchange: (x) => { const r = rows(), e = Number(x.target.value), j = r.findIndex((y) => y.e === e); r[j].e = r[i].e; r[i].e = e; send(r); } }, ...options(Object.entries(ELEMENT), b.e)),
      el("small", { textContent: `L1, ${ty(Union.hpAt(1, b.big))} HP` })))),
    web(union.notice?.image) ? el("img", { src: union.notice.image, alt: "Bài công bố boss mùa tới", loading: "lazy", referrerPolicy: "no-referrer" }) : "");
}

// Mỗi thành viên một dòng: ba lượt của mùa đang xem, rồi lượt thật của ba mùa trước đó.
function raidTable(turns, season, history) {
  const who = $("who").value, seasons = raidSeasons(season).slice(0, RAID_PAST), old = seasons.map(raidPlayed), live = union.live && !history, sum = live || history, soft = (textContent) => el("span", { className: "soft", textContent });
  const run = (h) => el("span", { className: "go" }, logo(h.e, 20), el("b", { textContent: h.level ? raidLv(h.level) : "Dự phòng" }), tenth.format(h.dmg / 1e9), h.kill ? el("small", { title: "Hạ boss", textContent: "Hạ" }) : null);
  const cell = (h) => (!h ? el("td", {}, soft(history ? "Không đánh" : raid ? "Thiếu chỉ số" : ""))
    : el("td", {}, run(h), live && !h.done ? soft(h.codes.length ? "Chưa đánh" : "Chưa đánh, tự chọn đội") : h.codes.length ? null : soft("Tự chọn đội"), h.codes.length ? raidMinis(h) : null));
  const rows = union.members.map((m) => ({ m, now: raidOrder(turns.filter((h) => h.id === m.id)), was: old.map((l) => l.filter((h) => h.id === m.id)) })), rank = (x) => raidSum(history ? x.now : x.was[0] ?? []);
  rows.sort((a, b) => (b.m.id === who) - (a.m.id === who) || rank(b) - rank(a)); // người đang xem đứng đầu
  const head = (textContent) => el("th", { scope: "col", textContent });
  $("union-members").replaceChildren(el("div", { className: "scroll" }, el("table", {},
    el("thead", {}, el("tr", {}, head("Thành viên"), ...Array.from({ length: RAID_HITS }, (_, i) => head(`Lượt ${i + 1}`)), sum ? head("Tổng") : null, ...seasons.map((s, i) => head(`Mùa ${raidNo(s)}, ${raidTy(raidSum(old[i]))}`)))),
    el("tbody", {}, ...rows.map(({ m, now, was }) => { const done = now.filter((h) => h.done); return el("tr", { className: m.id === who ? "me" : "" },
      el("th", { scope: "row" }, m.name, m.sync ? el("small", { textContent: `Sync ${m.sync}` }) : null, m.chars ? null : el("small", { textContent: "Hồ sơ riêng tư" })),
      ...Array.from({ length: RAID_HITS }, (_, i) => cell(now[i])), sum ? el("td", {}, el("b", { className: "go", textContent: done.length ? raidTy(raidSum(done)) : "" })) : null, ...was.map((l) => el("td", {}, ...l.map(run)))); })))));
}

const raidText = () => raid.levels.map((l) => `LEVEL ${l.level}\n` + l.bosses.filter((b) => b.hits.length).map((b) =>
  `${b.name} (${elem(b.e).n}, ${b.hp === Infinity ? "không giới hạn" : ty(b.hp)} HP)\n` + b.hits.map((h, i) => `${i + 1}. ${h.member}: ${h.by === "free" ? "tự chọn đội" : h.codes.map((c) => nameOf(c)).join(", ")} (~${ty(h.dmg)}${h.kill ? ", hạ boss" : ""})`).join("\n")).join("\n\n")).join("\n\n");

$("who").onchange = () => { raidWho = $("who").value; raidDraw(); };
for (const b of $("union-tabs").children) b.onclick = () => { raidTab = b.value; raidDraw(); };
$("copy").onclick = async () => {
  const box = $("copy-text");
  box.value = raidText(); box.hidden = false; box.select();
  let ok = false; // trang mở bằng http trong mạng nhà thì navigator.clipboard không có
  try { await navigator.clipboard.writeText(box.value); ok = true; } catch { ok = document.execCommand("copy"); }
  $("union-status").textContent = ok ? "Đã chép danh sách." : "Trình duyệt không cho chép tự động. Hãy chép từ ô bên dưới.";
};

// --- Tiện ích Chrome đọc union ---
function raidReady() {
  const on = !!document.documentElement.dataset.planner;
  $("collect-union").disabled = !on;
  $("collect-union").title = on ? "" : "Cần tiện ích NIKKE Planner trong Chrome đã đăng nhập blablalink";
}
document.addEventListener("planner-ready", raidReady);
raidReady();
$("collect-union").onclick = () => {
  $("collect-union").disabled = raidReading = true;
  $("union-status").textContent = "Đang đọc union, khoảng 2 phút…";
  postMessage({ planner: "collect", kind: "union" }, location.origin);
};
addEventListener("message", async (e) => {
  if (e.source !== window || e.data?.planner !== "status") return;
  if (e.data.kind === "me" && e.data.state === "done" && !$("view-union").hidden) return loadUnion();
  if (e.data.kind !== "union") return;
  $("collect-union").disabled = raidReading = e.data.state === "busy";
  try { if (e.data.state === "done") await loadUnion(); } finally { $("union-status").textContent = e.data.text; } // trang vẽ hỏng cũng phải báo là đã đọc xong
});
