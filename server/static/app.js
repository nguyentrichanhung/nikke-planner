"use strict";
const RES = { credit: "Credit", data: "Battle Data", dust: "Core Dust" };
const SCENARIOS = [["cadence", "Nhịp event như gần đây", "1 0", "#c4c4c4"], ["announced", "Chỉ event đã công bố", "9 5", "#a6a6a6"], ["outpost_only", "Chỉ outpost", "2 5", "#8a8a8a"]]; // mã, tên, nét, màu khi không chọn
const OPTS = {
  wipe: "Càn quét miễn phí mỗi ngày", daily: "Nhiệm vụ ngày và tuần",
  recycling: "Recycling Shop: mua hết 36 giờ Core Dust mỗi tuần (3.475 Broken Core)",
  points: "Shop đổi điểm blablalink: Core Dust mỗi tháng", season_pass: "Pass mùa, phần miễn phí",
  story: "Màn story event: 5 lượt miễn phí mỗi ngày", challenge: "Màn thử thách event mỗi ngày",
  event_shop: "Shop event: mua hết Core Dust và Battle Data",
  buy_runs: "Mua thêm lượt event bằng gem (20 gem mỗi lượt)",
  measured: "Phần chênh lệch đo được từ tài khoản của bạn",
};
const num = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const DAY = 86400000;
const parse = (iso) => new Date(iso + "T00:00:00");
const day = (d) => d.toLocaleDateString("vi-VN", { day: "numeric", month: "numeric", year: "numeric" });
const clock = (iso) => new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" });
let state = null, picked = "cadence";

async function api(path, body) {
  const r = await fetch("api/" + path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : `Server trả về lỗi ${r.status}`);
  return data;
}
async function save(path, body) {
  try {
    await api(path, body);
    await load();
  } catch (e) { say(e.message); }
}
// quiet: giờ đọc gần nhất, điện thoại không hiện để chừa chỗ
const say = (text, quiet = false) => { $("status").textContent = text; $("status").classList.toggle("quiet", quiet); };

async function load() {
  try {
    state = await api("state");
  } catch (e) { say(`Không đọc được server: ${e.message}`); return; }
  render();
}

function render() {
  const s = state, a = s.account;
  $("empty").hidden = !!a;
  $("full").hidden = !a;
  const first = s.fetched_at ? [] : ["Server đang đọc lịch event và thông báo lần đầu, có thể mất vài phút. Dự đoán chưa tính event."];
  if (first.length) setTimeout(load, 10000);
  const notices = [...first, ...s.warnings, ...s.errors.map((e) => `Chưa cập nhật được nguồn công khai, đang dùng dữ liệu cũ. ${e}`)];
  $("notices").replaceChildren(...notices.map((t) => el("p", { textContent: t })));
  renderBoard(s);
  if (!a) return;
  if (!$("collect").dataset.busy) say(`Đọc lúc ${clock(a.at)}`, true);
  if (document.activeElement !== $("goal")) $("goal").value = s.settings.goal;
  renderForecast(s);
  renderMonths(s);
  renderAdvice(s);
  fill("changes", s.changes, (c) => el("li", {}, el("span", { textContent: c.text }), el("small", { textContent: clock(c.at) })), "Chưa có thay đổi.");
  renderBoxes(s);
  renderOpts(s);
  renderGifts(s);
}
const fill = (id, list, make, empty) => $(id).replaceChildren(...(list.length ? list.map(make) : [el("li", { textContent: empty })]));

const stroke = (color, dash, w = 28) => svg("svg", { width: w, height: 8, viewBox: `0 0 ${w} 8`, "aria-hidden": "true" }, svg("path", { d: `M1 4H${w - 1}`, stroke: color, "stroke-width": 2.5, "stroke-dasharray": dash, "stroke-linecap": "round", fill: "none" }));
const VIOLET = "#8b73ff";
function renderForecast(s) {
  const f = s.forecasts[picked], { goal } = s.settings, { sync, outpost } = s.account, slow = s.forecasts.outpost_only;
  $("headline").textContent = goal <= sync ? `Đã đạt sync ${goal}` : f.due ? `Sync ${goal} có thể đã tới` : f.date ? `Sync ${goal} vào ${day(parse(f.date))}` : `Sync ${goal} chưa có ngày tới`;
  $("subline").textContent = `Đang ở sync ${sync}, outpost ${outpost}` + (goal > sync ? `, còn ${goal - sync} level` : "");
  $("scenarios").replaceChildren(...SCENARIOS.map(([k, name, dash, ink]) => {
    const x = s.forecasts[k], on = k === picked, gap = slow.days != null && x.days != null ? slow.days - x.days : 0;
    return el("button", { type: "button", className: on ? "glow violet" : "box", ariaPressed: String(on), onclick: () => { picked = k; renderForecast(s); } },
      el("span", { className: "name" }, stroke(on ? "#ffffff" : ink, dash), name),
      el("span", { className: "big", textContent: x.due ? "Cần cập nhật" : x.days === 0 ? "Đã đạt" : x.days == null ? "Không tới" : `${num.format(x.days)} ngày` }),
      el("span", { textContent: `${x.date && !x.due && x.days ? day(parse(x.date)) + ", " : ""}${num.format(x.per_month)} level mỗi tháng` }),
      el("span", { className: "note", textContent: k === "outpost_only" ? "Không tính event nào" : gap > 0 ? `Nhanh hơn ${num.format(gap)} ngày so với chỉ outpost` : x.days === 0 ? "" : "Không nhanh hơn chỉ outpost" }));
  }));
  renderChart(s);
}

const levelAt = (path, d) => {
  let lv = path[0][1];
  for (const [n, l] of path) { if (n > d) break; lv = l; }
  return lv;
};
const between = (path, d) => { const i = path.findIndex((p) => p[0] >= d); if (i < 0) return path.at(-1)[1]; if (!i) return path[0][1]; const [[a, p], [b, q]] = [path[i - 1], path[i]]; return p + (d - a) / (b - a || 1) * (q - p); };

function renderChart(s) {
  const box = $("chart"), goal = s.settings.goal, base = s.account.sync, narrow = innerWidth < 810;
  $("months").closest("details").hidden = goal <= base;
  if (goal <= base) { box.replaceChildren(el("p", { textContent: `Bạn đã qua sync ${goal}. Đặt mục tiêu cao hơn để xem dự đoán.` })); return; }
  const F = SCENARIOS.map(([k, name, dash, ink]) => { const f = s.forecasts[k]; return { k, name, dash, ink: k === picked ? VIOLET : ink, path: f.path, end: f.date ? f.path.at(-1)[0] : null }; }), me = F.find((f) => f.k === picked);
  // Trục ngày: tới lúc đường chậm nhất chạm đích, nhưng không quá ba lần đường nhanh nhất, để đường đang xem không bị ép sát lề.
  const ends = F.flatMap((f) => (f.end == null ? [] : [f.end])), X = Math.max(7, ends.length ? Math.min(Math.max(...ends), 3 * Math.max(30, Math.min(...ends))) : 3650, me.end ?? 0) * 1.04;
  const start = parse(s.forecasts[picked].start), date = (d) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.round(d)), since = (d) => Math.round((d - start) / DAY);
  const top = goal + (goal - base) * 0.17, x = (d) => d / X * 100, y = (lv) => 100 - (lv - base) / (top - base) * 100, G = y(goal);
  const lv = (f, d) => Math.min(goal, between(f.path, d)), short = (d) => day(d).replace(/\/20(\d\d)$/, "/$1");
  const line = (f) => { const p = f.path.filter(([n]) => n <= X); if (f.path.at(-1)[0] > X) p.push([X, between(f.path, X)]); return "M" + p.map(([n, l]) => `${x(n).toFixed(2)} ${y(l).toFixed(2)}`).join("L"); };
  const at = (className, style, ...inside) => el("div", { className, style }, ...inside);

  const plot = at("plot", {}), step = [1, 2, 5, 10, 20, 50, 100, 200].find((n) => (goal - base) / n <= 6) ?? 500;
  for (let l = base; l < goal - step * 0.4; l = (Math.floor((l + step * 0.4) / step) + 1) * step) plot.append(at("grid", { top: y(l) + "%" }, el("span", { textContent: l })));
  const path = (f, w) => svg("path", { d: line(f), fill: "none", stroke: f.ink, "stroke-width": w, "stroke-dasharray": f.dash, "stroke-linecap": "round", "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" });
  plot.append(svg("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" },
    svg("defs", {}, svg("linearGradient", { id: "under", gradientUnits: "userSpaceOnUse", x1: 0, y1: 0, x2: 0, y2: 100 }, svg("stop", { offset: 0, "stop-color": VIOLET, "stop-opacity": 0.38 }), svg("stop", { offset: 1, "stop-color": VIOLET, "stop-opacity": 0 }))),
    svg("path", { d: `${line(me)}L${x(Math.min(X, me.path.at(-1)[0]))} 100L0 100Z`, fill: "url(#under)" }), ...F.toReversed().filter((f) => f !== me).map((f) => path(f, 2)), path(me, 3.5)));
  plot.append(at("goal", { top: G + "%" }, el("span", { textContent: goal })));
  // Ngày đạt mục tiêu ghi ngay chỗ đường chạm đích, xếp theo thứ tự ngày và đẩy nhau ra khi quá gần.
  const marks = F.filter((f) => f.end != null && f.end <= X).sort((a, b) => a.end - b.end), spot = marks.map((f) => x(f.end));
  for (let i = 1; i < spot.length; i++) spot[i] = Math.max(spot[i], spot[i - 1] + 9);
  for (let i = spot.length - 1; i >= 0; i--) spot[i] = Math.max(5, Math.min(spot[i], 96 - (spot.length - 1 - i) * 9));
  marks.forEach((f, i) => plot.append(at("dot", { left: x(f.end) + "%", top: G + "%", background: f.ink }), at(f === me ? "mark me" : "mark opt", { left: spot[i] + "%", top: G + "%" }, short(date(f.end)))));

  // Mốc đầu tháng, thưa dần khi khoảng dài; dưới 75 ngày thì chia theo tuần.
  const weekly = X < 75, every = [1, 2, 3, 6, 12, 24, 60].find((n) => X / 30.4 / n <= 14) ?? 120, starts = [];
  for (let i = weekly ? 0 : 1; ; i += weekly ? 1 : every) { const d = weekly ? i * 7 : since(new Date(start.getFullYear(), start.getMonth() + i, 1)); starts.push(d); if (d > X) break; }
  const seen = starts.filter((d) => d < X * 0.98), thin = Math.ceil(seen.length / (narrow ? 5 : 14));
  const months = at("months", {}, ...seen.map((d, i) => el("span", { hidden: i % thin > 0, style: { left: x(d) + "%" }, textContent: weekly ? `${date(d).getDate()}/${date(d).getMonth() + 1}` : `${date(d).getMonth() + 1}/${String(date(d).getFullYear()).slice(2)}` })));

  const events = [...s.events.filter((e) => !e.skipped).map((e) => [e.name, e.start, e.end, true]), ...s.expected.map(([a, b]) => ["Event dự kiến", a, b, false])]
    .map(([name, a, b, sure]) => ({ name, sure, a: Math.max(0, since(parse(a))), b: Math.min(X, since(parse(b)) + 1), title: `${name}, ${day(parse(a))} đến ${day(parse(b))}` })).filter((e) => e.a < X && e.b > 0);
  const strip = at("strip", {}, ...events.map((e) => el("div", { className: e.sure ? "sure" : "", title: e.title, style: { left: x(e.a) + "%", width: `max(2px, calc(${x(e.b - e.a)}% - 2px))` } })));

  const stop = me.end ?? X, gains = seen.map((d, i) => [d, Math.min(starts[i + 1] ?? X, stop, X)]).filter(([a, b]) => b - a > (weekly ? 2 : 9)).map(([a, b]) => [a, b, lv(me, b) - lv(me, a)]), high = Math.max(1, ...gains.map((g) => g[2])), few = Math.ceil(gains.length / (narrow ? 6 : 16));
  const bars = at("gains", {}, ...gains.map(([a, b, v], i) => el("div", { title: `${day(date(a))} đến ${day(date(b))}: ${num.format(v)} level`, style: { left: x(a) + "%", width: `calc(${x(b - a)}% - 4px)`, height: v / high * 78 + "%" } }, el("span", { hidden: i % few > 0, textContent: num.format(v) }))));

  const dots = F.map((f) => at("dot", { background: f.ink })), tip = at("tip", {}), cross = el("div", { className: "cross", hidden: true }, at("plot", {}, ...dots), tip);
  const inner = el("div", { className: "chart", role: "img", ariaLabel: `Sync từ ${base} tới ${goal}: ${F.map((f) => `${f.name.toLowerCase()} ${f.end == null ? "không tới" : day(date(f.end))}`).join(", ")}` }, plot, months,
    el("div", { className: "label" }, el("h3", { textContent: "Event cốt truyện" }), el("span", { className: "key sure" }, "Đã công bố"), el("span", { className: "key" }, "Dự kiến")), strip,
    ...(gains.length ? [el("div", { className: "label" }, el("h3", { textContent: weekly ? "Level tăng mỗi tuần" : every > 1 ? `Level tăng mỗi ${every} tháng` : "Level tăng mỗi tháng" })), bars] : []), cross);
  inner.onpointermove = inner.onpointerdown = (ev) => {
    const r = inner.getBoundingClientRect(), d = Math.round((ev.clientX - r.left) / r.width * X), e = events.find((q) => q.a <= d && d < q.b);
    if (d < 0 || d > X) { cross.hidden = true; return; }
    cross.hidden = false; cross.style.left = x(d) + "%";
    F.forEach((f, i) => { dots[i].style.top = y(lv(f, d)) + "%"; });
    tip.replaceChildren(el("strong", { textContent: day(date(d)) }), ...F.map((f) => el("p", {}, stroke(f.ink, f.dash, 20), el("span", { textContent: f.name }), el("b", { textContent: Math.min(goal, levelAt(f.path, d)) }))), el("p", { className: "note", textContent: e ? e.name : "Không có event" }));
    const px = d / X * r.width; // chừa hai lề để khung số không tràn khỏi biểu đồ
    tip.style.left = Math.max(-px, Math.min(px > r.width * 0.55 ? -14 - tip.offsetWidth : 14, r.width - px - tip.offsetWidth)) + "px";
  };
  inner.onpointerleave = () => { cross.hidden = true; };
  box.replaceChildren(inner);
}

function renderMonths(s) {
  const list = SCENARIOS.map(([k, name]) => [s.forecasts[k], name]);
  const start = parse(list[0][0].start), last = Math.max(...list.map(([f]) => f.path.at(-1)[0]));
  const rows = [];
  for (let i = 1; i <= 36; i++) {
    const m = new Date(start.getFullYear(), start.getMonth() + i, 1), d = Math.round((m - start) / DAY);
    rows.push(el("tr", {}, el("th", { scope: "row", textContent: day(m) }), ...list.map(([f]) => el("td", { textContent: levelAt(f.path, d) }))));
    if (d > last) break;
  }
  $("months").replaceChildren(
    el("thead", {}, el("tr", {}, el("th", { scope: "col", textContent: "Đầu ngày" }), ...list.map(([, name]) => el("th", { scope: "col", textContent: name })))),
    el("tbody", {}, ...rows));
}

function renderAdvice(s) {
  const a = s.advice, items = [];
  if (!a) return;
  for (const t of a.stage_today) {
    const runs = Object.entries(t.runs).map(([r, n]) => `${RES[r]} ${n} lượt`).join(", ");
    items.push([`${t.event}: đánh màn ${t.mode}, ${runs}`, "Chọn loại đang thiếu nhất cho level kế tiếp. Thêm một lượt màn thử thách nếu hôm nay chưa đánh."]);
  }
  if (!a.stage_today.length) items.push(["Hôm nay không có event cốt truyện để đánh màn."]);
  if (a.blocking) items.push([`${RES[a.blocking]} là thứ thiếu lâu nhất trên cả đường tới ${s.settings.goal}`,
    "Còn thiếu: " + Object.entries(a.missing).map(([r, n]) => `${RES[r]} ${num.format(n)}`).join(", ")]);
  if (a.gem?.days_saved > 0) items.push([`Mua ${a.gem.runs} lượt hard của ${a.gem.event} tốn ${num.format(a.gem.gems)} gem, tới nơi sớm hơn ${a.gem.days_saved} ngày`,
    "Mỗi lượt 20 gem cho 4 giờ một loại tài nguyên. Càn quét trả phí đầu tiên là 50 gem cho 2 giờ cả ba loại."]);
  if (a.outpost_plus10_days > 0) items.push([`Tăng outpost thêm 10 level thì tới nơi sớm hơn ${a.outpost_plus10_days} ngày`]);
  if (s.other) items.push([`Thu nhập đo được trong ${s.other.days} ngày qua khác mô hình mỗi ngày: ` +
    s.other.per_day.map((v, i) => `${Object.values(RES)[i]} ${v > 0 ? "+" : ""}${num.format(Math.round(v))}`).join(", ")]);
  else items.push(["Chưa đo được thu nhập thật", "Cần nhập số hộp chưa mở, rồi sau ít nhất 7 ngày nhập lại số hộp và bấm Cập nhật. Không có số hộp thì hộp cũ mở ra sẽ bị tính nhầm là thu nhập."]);
  fill("advice", items, ([t, more]) => el("li", { className: "deep" }, el("span", { textContent: t }), more && el("small", { textContent: more })), "");
}

function renderBoxes(s) {
  if ($("boxes-form").contains(document.activeElement)) return;
  const { boxes, boxes_at, box_hours } = s.settings;
  $("boxes-note").textContent = boxes_at ? `Nhập lần cuối ${clock(boxes_at)}` : "ShiftyPad không cho biết số hộp trong kho, nên bạn nhập ở đây.";
  $("boxes-worth").textContent = s.account.boxes_worth ? `Mở hết được ${num.format(s.account.boxes_worth)} level` : "";
  $("boxes").replaceChildren(
    el("thead", {}, el("tr", {}, el("th", { scope: "col", textContent: "Loại" }), ...box_hours.map((h) => el("th", { scope: "col", textContent: `${h}h` })))),
    el("tbody", {}, ...Object.entries(RES).map(([r, name]) => el("tr", {}, el("th", { scope: "row", textContent: name }), ...box_hours.map((h) => {
      const i = el("input", { type: "number", className: "field", min: 0, max: 100000, value: boxes[r][h] ?? "", placeholder: "0", inputMode: "numeric", ariaLabel: `Số hộp ${name} ${h} giờ` });
      i.dataset.res = r; i.dataset.h = h;
      return el("td", {}, i);
    })))));
}

function renderOpts(s) {
  const measured = s.other && s.settings.opts.measured;
  $("opts-note").textContent = measured ? "Đã đo được thu nhập thật nên các nguồn miễn phí không cần chọn nữa. Tắt dòng cuối để tự chọn lại."
    : "Bỏ chọn những gì bạn không làm.";
  $("opts").replaceChildren(...Object.entries(OPTS).map(([k, name]) => {
    const i = el("input", { type: "checkbox", checked: s.settings.opts[k], disabled: measured && k !== "measured" && k !== "buy_runs" });
    i.onchange = () => save("settings", { opts: { [k]: i.checked } });
    return el("label", {}, i, el("span", { textContent: name }));
  }));
}

function renderGifts(s) {
  const text = (b) => Object.entries(b).flatMap(([r, sizes]) => Object.entries(sizes).map(([h, n]) => `${n} hộp ${h} giờ ${RES[r]}`)).join(", ");
  fill("gifts", s.gifts, (g) => {
    const known = Object.keys(g.boxes).length > 0;
    const body = el("div", {}, link(g.url, g.title),
      el("small", { textContent: [g.kind === "mã" ? "Mã: " + g.codes.join(", ") : null, known ? text(g.boxes) : null,
        g.price ? `${num.format(g.price)} điểm, mỗi tháng một lần` : null, g.rewards?.length ? g.rewards.join(", ") : null,
        g.until ? `Hạn ${day(parse(g.until))}` : null].filter(Boolean).join(". ") }));
    const b = el("button", { type: "button", textContent: g.claimed ? "Đã ghi" : "Đã nhận", disabled: g.claimed });
    if (known || g.claimed) b.onclick = () => save("claim", { id: g.id });
    else {
      // Nguồn không ghi số lượng: hỏi số hộp ngay tại chỗ, bỏ trống nếu không có hộp nào.
      const n = el("input", { type: "number", className: "field", min: 0, placeholder: "0" }), h = el("select", { className: "field" }, ...s.settings.box_hours.map((v) => el("option", { value: v, textContent: `hộp ${v} giờ` })));
      const r = el("select", { className: "field" }, ...Object.entries(RES).map(([v, name]) => el("option", { value: v, textContent: name })));
      n.setAttribute("aria-label", "Số hộp"); h.setAttribute("aria-label", "Loại hộp"); r.setAttribute("aria-label", "Tài nguyên");
      body.append(el("div", { className: "gift-boxes" }, n, h, r));
      b.onclick = () => save("claim", { id: g.id, ...(+n.value > 0 ? { boxes: { [r.value]: { [h.value]: Math.floor(+n.value) } } } : {}) });
    }
    return el("li", {}, body, b);
  }, "Chưa có quà nào.");
}

$("goal").onchange = () => { if ($("goal").reportValidity()) save("settings", { goal: +$("goal").value }); };
$("goal-form").onsubmit = (e) => { e.preventDefault(); $("goal").blur(); }; // rời ô thì onchange tự chạy
$("boxes-form").onsubmit = (e) => {
  e.preventDefault();
  const boxes = { credit: {}, data: {}, dust: {} };
  for (const i of $("boxes").querySelectorAll("input")) if (+i.value) boxes[i.dataset.res][i.dataset.h] = +i.value;
  document.activeElement?.blur();
  save("settings", { boxes });
};

// Tiện ích Chrome đặt dấu data-planner; máy không cài thì nút "Cập nhật" mờ.
function ready() {
  const on = !!document.documentElement.dataset.planner;
  $("collect").disabled = !on;
  $("collect").title = on ? "" : "Cần tiện ích NIKKE Planner trong Chrome đã đăng nhập blablalink";
}
document.addEventListener("planner-ready", ready);
ready();
$("collect").onclick = () => {
  $("collect").disabled = true; $("collect").dataset.busy = 1;
  say("Đang đọc tài khoản…");
  window.postMessage({ planner: "collect", kind: "me" }, location.origin);
  api("refresh", {}).catch(() => {});
};
window.addEventListener("message", async (e) => {
  if (e.source !== window || e.data?.planner !== "status" || e.data.kind !== "me") return;
  say(e.data.text);
  if (e.data.state === "busy") return;
  $("collect").disabled = false; delete $("collect").dataset.busy;
  if (e.data.state === "done") await load();
});
let resize;
addEventListener("resize", () => { clearTimeout(resize); resize = setTimeout(() => state?.account && renderChart(state), 150); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, 5 * 60 * 1000);
