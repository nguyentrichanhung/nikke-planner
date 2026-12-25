"use strict";
// Trang PVP: đội tấn công, phòng thủ từ nhân vật của bạn, và đội kháng từng đối thủ bạn nhập. Phần chấm điểm nằm ở pvp.js.
let pvpRun = 0, pvp = null, pvpReport = null, pvpSide = "attack", pvpFull = false;
async function loadPvp() {
  const run = ++pvpRun, say = (text) => { $("pvp-status").textContent = text; };
  let p, bk, me;
  try { [p, bk, me] = await Promise.all([api("pvp"), skillBook(), api("state")]); } catch (e) { say(`Không đọc được server: ${e.message}`); return; }
  if (run !== pvpRun) return;
  $("foe-part").hidden = !p.roster.length;
  if (!p.roster.length) { pvp = pvpReport = null; $("pvp-teams").replaceChildren(); }
  else {
    const top = p.roster.map((x) => x.power).sort((a, b) => b - a).slice(0, 15), key = `${p.at}|${bk.at}|${p.tables_at}|${p.champion.date}|${p.picks.arena.date}`;
    if (pvp?.key !== key) { // cùng dữ liệu thì giữ nguyên bảng đội và kết quả đã tính
      pvpReport = null;
      pvp = { skills: bk.skills, cubes: bk.cubes, roster: p.roster, chars: p.chars, templates: p.templates, champion: p.champion, picks: p.picks, buzz: p.buzz, key };
      pvp.known = new Set(Object.values(p.chars).map((c) => c.code)); pvp.five = top[top.length >> 1] * 5; pvp.sync = me.account?.sync ?? 400;
      pvp.looks = new Map(p.roster.map((x) => [x.code, x.look]));
      foeDraw();
    }
    if (!foes) await foeLoad();
    if (!pvpReport) {
      say("Đang đánh giá từng đội…");
      let r;
      try { r = await ask("pvp", pvp); } catch (e) { if (run === pvpRun) say(`Không đánh giá được: ${e.message}`); return; }
      if (run !== pvpRun) return;
      pvpReport = r;
      pvpDraw();
    }
  }
  say([p.roster.length ? `Đọc tài khoản lúc ${clock(p.at)}, đã so ${num.format(pvpReport.attack.count + pvpReport.defense.count)} đội. Số liệu Champion Arena ngày ${[p.champion.date, p.picks.arena.date].sort()[1].split("-").reverse().slice(0, 2).map(Number).join("/")}` : 'Chưa có danh sách nhân vật. Bấm "Cập nhật" ở góc trên để đọc tài khoản.',
    p.roster.length && !p.roster.some((x) => x.skills) && 'Chưa có level skill và dòng trang bị: cài bản tiện ích mới rồi bấm "Cập nhật" để được tính cả hai.',
    p.roster_error && `Lần đọc gần nhất không lấy được nhân vật: ${p.roster_error}`, p.error].filter(Boolean).join(". ").replaceAll("..", "."));
}

// Nikke của bạn: đúng skin đang mặc, tên kèm ": Treasure" nếu là bản đó.
const pvpTeam = (x) => el("div", { className: "five" }, ...x.team.map((c) => nikke(c.code, pvp.looks.get(c.code), c.name)));
const pvpAxes = (x) => el("dl", { className: "axes" }, ...Object.entries(Pvp.AXES).map(([k, label]) => el("div", {}, el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: tenth.format(x.axes[k]) })), bar(x.axes[k] / 10))));
const pvpSeen = (x) => (x.seen ? "Có trận thật" : "Chưa có trận thật");
const foeSeen = (x) => (x.seen ? "Có tỉ lệ thắng thật" : "Chưa có tỉ lệ thắng thật"); // đội thật đọc hằng tuần có trong danh sách trên nhưng bài không ghi thắng thua
function pvpDraw() {
  const { score, fame } = pvpReport[pvpSide], cut = pvpFull ? 6 : 3, best = score[0], point = (t) => String(Math.round(t.score));
  press("sides", pvpSide);
  if (!best) { $("pvp-teams").replaceChildren(el("p", { className: "box", textContent: "Chưa ghép được đội nào từ nhân vật bạn đã nuôi đủ." })); return; }
  const list = (title, teams, face) => el("section", { className: "box" }, el("h2", { textContent: title }), teams.length ? el("ol", {}, ...teams.map((t) => { const [big, unit, other] = face(t);
    return el("li", { className: "team-row" }, el("div", {}, el("p", { className: "big", textContent: big }), el("p", { textContent: unit }), el("small", { textContent: other }), el("small", { textContent: pvpSeen(t) })), pvpTeam(t), pvpAxes(t)); })) : el("p", { className: "note", textContent: "Chưa ghép được đội nào từ nhân vật bạn đã nuôi đủ." }));
  $("pvp-teams").replaceChildren(
    el("article", { className: "glow coral" }, el("div", {}, el("p", { textContent: "Điểm cao nhất" }), el("p", { className: "big", textContent: point(best) }), el("p", { textContent: `Nổi bật ${tenth.format(best.fame)}` }), el("p", { textContent: pvpSeen(best) })), pvpTeam(best), el("div", { className: "well" }, pvpAxes(best))),
    list("Theo điểm", score.slice(1, cut + 1), (t) => [point(t), "điểm", `Nổi bật ${tenth.format(t.fame)}`]),
    list("Theo độ nổi bật", fame.slice(0, cut), (t) => [tenth.format(t.fame), "nổi bật", `${point(t)} điểm`]),
    el("button", { type: "button", id: "pvp-more", textContent: pvpFull ? "Thu gọn" : "Xem thêm đội", onclick: () => { pvpFull = !pvpFull; pvpDraw(); $("pvp-more").focus({ preventScroll: true }); } }));
}
for (const b of $("sides").children) b.onclick = () => { pvpSide = b.value; press("sides", pvpSide); if (pvpReport) pvpDraw(); };
press("sides", pvpSide);

// --- Đối thủ bạn nhập: mỗi người một sync và 1, 3 hoặc 5 đội. Lưu trên server; power lưu theo đơn vị gốc, hiện theo nghìn (K) ---
const FOE_TEAMS = { rookie: 1, special: 3, champion: 5 }, FOE_MAX = 10;
let foes = null, foeRun = 0, foeSaving = 0, foeAt = { i: 0, k: 0, n: 0 }, foeOut = [], foeCards = [], foePicker = null; // foeAt: đối thủ, đội, ô đang chọn; foeOut: kết quả theo thứ tự đối thủ
const foeNew = (mode, x) => ({ name: String(x?.name ?? "").slice(0, 40), sync: Number(x?.sync) || null, teams: Array.from({ length: FOE_TEAMS[mode] }, (_, i) => { const t = x?.teams?.[i]; return { codes: [0, 1, 2, 3, 4].map((k) => (book.skills[t?.codes?.[k]] ? Number(t.codes[k]) : null)), power: Number(t?.power) || null, quantum: Math.min(5, Math.max(0, Number(t?.quantum) || 0)) }; }) });
const foePower = (f) => pvp.five * Dps.atLevel(pvp.sync, f.sync ?? pvp.sync); // lực chiến một đội nuôi như bạn ở sync của đối thủ
const foeList = () => foes[foes.mode], foeNow = () => foeList()[foeAt.i];
const foeTitle = (k) => (foes.mode === "rookie" ? "Đội của đối thủ" : `Trận ${k + 1}`);
const foeDuel = (f) => { const seen = new Set(); return f.teams.map((t) => t.codes.find((c) => c && (seen.has(c) || !seen.add(c)))); }; // mỗi đội: Nikke đã dùng ở ô trước
const foeWhole = (f) => f.teams.every((t) => t.codes.every((c) => c && pvp.known.has(c))) && !foeDuel(f).some(Boolean);

async function foeLoad() {
  let kept;
  try { kept = await api("saved/foes"); } catch (e) { $("foe-status").textContent = `Chưa đọc được danh sách đối thủ: ${e.message}`; return; } // để trống foes: không ghi đè danh sách đã lưu, lần mở sau đọc lại
  if (foes) return;
  const next = { mode: kept?.mode in FOE_TEAMS ? kept.mode : "special" };
  for (const m in FOE_TEAMS) next[m] = (Array.isArray(kept?.[m]) && kept[m].length ? kept[m] : [null]).slice(0, FOE_MAX).map((x) => foeNew(m, x));
  foes = next;
  foeDraw();
}
// Mỗi lần sửa: bỏ kết quả cũ rồi lưu.
function foeChanged() {
  foeRun++; foeOut = [];
  foeMarks();
  clearTimeout(foeSaving);
  foeSaving = setTimeout(async () => { try { await api("saved/foes", foes); } catch (e) { $("foe-status").textContent = `Chưa lưu được đối thủ: ${e.message}`; } }, 500);
}
function foeMove(at) { foeAt = { ...foeAt, ...at }; foeDraw(); }

// Vẽ lại cả đối thủ đang xem. Chỉ gọi khi đổi loại arena, đổi đối thủ hay có dữ liệu mới: sửa một ô thì foeMarks lo, để không mất tiêu điểm.
function foeDraw() {
  if (!foes || !pvp) return;
  const f = foeNow(), mode = foes.mode;
  press("foe-modes", mode);
  $("foe-add").disabled = foeList().length >= FOE_MAX;
  const hints = () => foeCards.forEach((c) => { c.power.placeholder = Math.round(foePower(f) / 1000); });
  const number = (props, set) => { const x = el("input", { type: "number", className: "field", min: 0, inputMode: "decimal", ...props, onchange: () => { const v = Math.min(props.max ?? Infinity, Math.max(0, Number(x.value))) || null, kept = set(v); x.value = kept ?? ""; foeChanged(); } }); return x; };
  const name = el("input", { className: "field", placeholder: `Đối thủ ${foeAt.i + 1}`, value: f.name, maxLength: 40, autocomplete: "off", onchange: () => { f.name = name.value.trim(); foeChanged(); } });
  foeCards = f.teams.map((t, k) => {
    // Gõ nhầm cả số đầy đủ (từ 100.000 trở lên) thì hiểu là đơn vị gốc: không đội nào tới 100.000K.
    const power = number({ value: t.power ? t.power / 1000 : "", step: "any" }, (v) => { t.power = v && (v >= 1e5 ? v : Math.round(v * 1000)); return t.power && t.power / 1000; });
    const quantum = el("select", { className: "field", onchange: () => { t.quantum = Number(quantum.value); foeChanged(); } }, ...options([0, 1, 2, 3, 4, 5].map((n) => [n, n]), t.quantum));
    const slots = t.codes.map((_, n) => el("button", { type: "button", className: "slot", onclick: () => foePick(k, n) })), text = el("p", { className: "note foe-text", hidden: true }), out = el("div", { className: "foe-out" }), here = el("div", { className: "inline", hidden: true });
    return { power, slots, text, out, here, box: el("section", { className: "box round" }, el("div", { className: "head" }, el("h3", { textContent: foeTitle(k) }), el("label", {}, "Power (K)", power), el("label", {}, "Cube Quantum", quantum)), el("div", { className: "five" }, ...slots), text, here, out) };
  });
  $("foe").replaceChildren(el("div", { className: "box head foe-who" }, el("label", {}, "Tên đối thủ", name), el("label", {}, "Sync", number({ value: f.sync ?? "", max: 1400, placeholder: pvp.sync, inputMode: "numeric" }, (v) => { f.sync = v && Math.round(v); hints(); return f.sync; }))), ...foeCards.map((c) => c.box));
  hints();
  foePicker ??= nikkePicker({ codes: Object.values(book.skills).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.code), look: () => 0, note: () => "", pick: (code) => foePut(code) });
  f.teams.forEach((t, k) => t.codes.forEach((_, n) => foeSlot(k, n)));
  foePlace();
  foeMarks();
}
function foeSlot(k, n) {
  const b = foeCards[k].slots[n], c = foeNow().teams[k].codes[n];
  b.ariaLabel = `${foeTitle(k)}, vị trí ${n + 1}, ${c ? nameOf(c) : "chưa chọn"}`;
  b.replaceChildren(...(c ? [portrait(c), el("span", { className: "label-name", textContent: nameOf(c) })] : [el("span", { className: "open", textContent: "Chọn" })]));
}
// Bảng chọn: cột bên trên màn hình rộng, ngay dưới đội đang chọn trên điện thoại.
const foeAway = el("button", { type: "button", className: "foe-away", textContent: "Bỏ khỏi đội", onclick: () => foePut(null) });
function foePlace() {
  foeCards.forEach((c, k) => { c.here.hidden = !phone.matches || k !== foeAt.k; c.slots.forEach((b, n) => { b.ariaPressed = String(k === foeAt.k && n === foeAt.n); }); });
  const host = phone.matches ? foeCards[foeAt.k].here : $("foe-pick");
  if (foePicker.root.parentElement !== host) host.append(foeAway, foePicker.root); // đang nằm đúng chỗ thì để yên, giữ vị trí cuộn
  $("foe-pick-title").textContent = `Chọn Nikke cho ${foeTitle(foeAt.k).toLowerCase()}, vị trí ${foeAt.n + 1}`;
  foeAway.hidden = !foeNow().teams[foeAt.k].codes[foeAt.n];
}
function foePick(k, n) { foeAt = { ...foeAt, k, n }; foePlace(); }
function foePut(code) {
  const { k, n } = foeAt, codes = foeNow().teams[k].codes;
  codes[n] = code;
  foeSlot(k, n);
  const next = code ? codes.findIndex((c) => !c) : n; // chọn xong thì sang ô trống kế tiếp của cùng đội
  foePick(k, next < 0 ? n : next);
  const find = foePicker.root.querySelector("input"), typed = code && find.value; // vừa tìm theo tên: xóa chữ để gõ người kế tiếp
  if (typed) { find.value = ""; find.dispatchEvent(new Event("input")); }
  (typed && !phone.matches ? find : foeCards[k].slots[foeAt.n]).focus({ preventScroll: true });
  foeChanged();
}
phone.addEventListener("change", () => { if (foeCards.length) foePlace(); });

const foeAnswer = (r, k) => (r.bad !== undefined ? (r.bad === k ? [el("p", { className: "note", textContent: "Đội này thiếu một bậc burst." })] : [])
  : !r.rounds[k].best ? [el("p", { className: "note", textContent: "Không còn đội nào đủ Nikke cho trận này." })] : (({ best, others }) => {
    const label = el("summary", { textContent: "Đội khác" }), more = el("details", { className: "more", ontoggle: () => { label.textContent = more.open ? "Ẩn đội khác" : "Đội khác"; } }, label,
      el("ul", {}, ...others.map((x) => el("li", { className: "team-row" }, el("div", {}, el("p", { className: "big", textContent: pct(x.p) }), el("small", { textContent: foeSeen(x) })), pvpTeam(x), pvpAxes(x)))));
    return [el("div", { className: "answer" }, el("div", { className: "head" }, el("p", {}, "Đánh bằng ", el("small", { textContent: foeSeen(best) })), el("p", { className: "big", textContent: `Thắng ${pct(best.p)}` })), pvpTeam(best), pvpAxes(best)), ...(others.length ? [more] : [])];
  })(r.rounds[k]));

// Mọi thứ đổi theo dữ liệu nhập mà không đụng tới ô nhập: tab, thông báo, kết quả, nút tính.
function foeMarks() {
  const f = foeNow(), r = foeOut[foeAt.i], twice = foeDuel(f);
  $("foe-tabs").replaceChildren(...foeList().map((x, i) => el("button", { type: "button", ariaPressed: String(i === foeAt.i), textContent: `${x.name || `Đối thủ ${i + 1}`}${foeOut[i]?.win === undefined ? "" : `, ${pct(foeOut[i].win)}`}`, onclick: () => { foeMove({ i, k: 0, n: 0 }); $("foe-tabs").children[i].focus({ preventScroll: true }); } })));
  f.teams.forEach((t, k) => {
    const strange = t.codes.find((c) => c && !pvp.known.has(c)), { text, out } = foeCards[k];
    text.textContent = twice[k] ? `${nameOf(twice[k])} xuất hiện hai lần.` : strange ? `Chưa có dữ liệu PVP của ${nameOf(strange)}.` : "";
    text.hidden = !text.textContent;
    out.replaceChildren(...(r ? foeAnswer(r, k) : []));
  });
  foePicker.mark((code) => { const k = f.teams.findIndex((t) => t.codes.includes(code)); return k >= 0 ? (foes.mode === "rookie" ? "Đã chọn" : foeTitle(k)) : pvp.known.has(code) ? "" : "Chưa có dữ liệu"; });
  $("foe-win").textContent = r?.win === undefined ? "" : `Thắng cả lượt ${pct(r.win)}`;
  $("foe-status").textContent = "";
  $("foe-run").disabled = !foeWhole(f);
}
async function foeCount() {
  const run = ++foeRun, mode = foes.mode, list = foeList(), ready = list.flatMap((f, i) => (foeWhole(f) ? [i] : []));
  $("foe-status").textContent = "Đang tính…";
  $("foe-run").disabled = true;
  let out;
  try { out = await ask("duel", { data: pvp, champion: mode === "champion", foes: ready.map((i) => ({ teams: list[i].teams.map((t) => ({ codes: t.codes, power: t.power ?? foePower(list[i]), quantum: t.quantum })) })) }); }
  catch (e) { if (run === foeRun) { $("foe-status").textContent = `Không tính được: ${e.message}`; $("foe-run").disabled = false; } return; }
  if (run !== foeRun) return; // đã sửa đối thủ trong lúc tính
  foeOut = [];
  out.forEach((r, n) => { foeOut[ready[n]] = r; });
  foeMarks();
}
$("foe-run").onclick = () => { if (foes && pvp) foeCount(); };
for (const b of $("foe-modes").children) b.onclick = () => { if (!foes || foes.mode === b.value) return; foes.mode = b.value; foeOut = []; foeMove({ i: 0, k: 0, n: 0 }); foeChanged(); };
$("foe-add").onclick = () => { if (!foes || foeList().length >= FOE_MAX) return; foeOut = []; foeMove({ i: foeList().push(foeNew(foes.mode)) - 1, k: 0, n: 0 }); foeChanged(); };
$("foe-drop").onclick = () => { if (!foes) return; const list = foeList(); list.splice(foeAt.i, 1); if (!list.length) list.push(foeNew(foes.mode)); foeOut = []; foeMove({ i: Math.min(foeAt.i, list.length - 1), k: 0, n: 0 }); foeChanged(); };
