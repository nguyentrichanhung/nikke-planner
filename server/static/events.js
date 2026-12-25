"use strict";
// Trang Event: event đang mở, lịch, bài mới, event vừa kết thúc. Vẽ lại mỗi khi app.js đọc xong /api/state.
const KIND = {
  "Cốt truyện": "M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM11 8v9h2V8z",
  "Tuyển Nikke": "M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM2 20c0-4 3-6 7-6s7 2 7 6zM18 7h2v3h3v2h-3v3h-2v-3h-3v-2h3z",
  "Mini game": "M7 7h10a5 5 0 0 1 5 5v2a4 4 0 0 1-7 3H9a4 4 0 0 1-7-3v-2a5 5 0 0 1 5-5zM7 10v1.5H5.5v2H7V15h2v-1.500h1.500v-2H9V10zM15 11h3v3h-3z",
  "Đăng nhập": "M4 5h3V3h2v2h6V3h2v2h3v16H4zM6 10v9h12v-9zM8 14l2-1 1.500 1.500L15 11l1.500 1.500-5 5z",
  "Co-op": "M8 4a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zM16 4a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zM1 20c0-4 3-7 7-7 1.500 0 3 .5 4 1.500 1-1 2.500-1.500 4-1.500 4 0 7 3 7 7z",
};
const RAID_ICON = "M11 1h2v3a8 8 0 0 1 7 7h3v2h-3a8 8 0 0 1-7 7v3h-2v-3a8 8 0 0 1-7-7H1v-2h3a8 8 0 0 1 7-7zM12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z";
const icon = (kind, size = 16) => glyph(KIND[kind] ?? RAID_ICON, "currentColor", size);
const dm = (iso) => { const [, m, d] = iso.split("-"); return `${+d}/${+m}`; };

function renderBoard(s) {
  const days = (iso) => Math.round((parse(iso) - parse(s.today)) / DAY), open = (e) => !e.start || e.start <= s.today;
  const span = (e) => (e.start ? `${dm(e.start)} đến ${dm(e.end)}` : `Tới ${dm(e.end)}`);
  const left = (e) => (!open(e) ? `Mở sau ${days(e.start)} ngày` : days(e.end) > 0 ? `Còn ${days(e.end)} ngày` : "Hết hôm nay");
  const now = s.board.filter(open), top = now.find((e) => e.kind === "Cốt truyện") ?? now[0] ?? s.board[0], rest = s.board.filter((e) => e !== top);
  const banner = (e) => el("span", { className: "banner" }, picture([e.img], el("span", { className: "blank" }, icon(e.kind, 56))));
  const kind = (e) => el("p", { className: "kind" }, icon(e.kind), e.kind);
  const go = (e, className = "") => (web(e.url) ? link(e.url, "Xem thông báo", "pill " + className) : el("span", { className: "note", textContent: "Chỉ có trên lịch game" }));
  // Event cốt truyện là thứ duy nhất làm đổi dự đoán sync, nên cho phép bỏ qua từng cái
  const skipped = s.events.filter((e) => e.skipped).map((e) => e.name);
  const skip = (e) => { const x = e.kind === "Cốt truyện" && s.events.find((y) => y.name === e.name);
    return x ? el("button", { type: "button", textContent: x.skipped ? "Tính lại vào dự đoán" : "Không tính vào dự đoán", onclick: () => save("settings", { skip_events: x.skipped ? skipped.filter((n) => n !== x.name) : [...skipped, x.name] }) }) : null; };

  $("event-title").textContent = now.length ? `${now.length} event đang mở` : "Chưa có event nào đang mở";
  $("fetched").textContent = s.fetched_at ? `Đọc nguồn công khai lúc ${clock(s.fetched_at)}` : "";
  $("event-top").replaceChildren(...(top ? [el("article", { className: "glow orange" }, banner(top), el("div", {}, kind(top), el("h2", { textContent: top.name }), el("p", { className: "big", textContent: left(top) }), el("p", { textContent: span(top) }), el("div", { className: "tools" }, go(top, "main"), skip(top))))] : []));
  $("event-cards").replaceChildren(...rest.map((e) => el("article", { className: "box event" }, banner(e), el("div", {}, kind(e), el("h3", { textContent: e.name })),
    el("div", { className: "tools" }, el("span", { textContent: `${left(e)}, ${e.start && !open(e) ? span(e) : `tới ${dm(e.end)}`}` }), go(e), skip(e)))));
  $("rhythm").textContent = s.rhythm?.length ? `Nhịp gần đây: mỗi event cốt truyện dài ${s.rhythm.length} ngày, nghỉ ${s.rhythm.gap} ngày` : "";
  drawCalendar(s, { left, span, open });

  fill("news", s.news, (n) => el("li", {}, link(n.url, n.title.replace(/[【】]/g, " ").trim()), el("small", { textContent: dm(n.date) })), "Chưa đọc được tin nào.");
  fill("ended", s.ended.slice(0, 8), (e) => el("li", {}, el("span", { className: "kind" }, icon(e.kind, 18), link(e.url, e.name)), el("small", { textContent: dm(e.end) })), "Chưa có event nào kết thúc trong 30 ngày qua.");
}

// Mỗi event một thanh trên cùng trục ngày; event cốt truyện kế tiếp chỉ là dự kiến nên vẽ viền.
function drawCalendar(s, { left, span }) {
  const next = s.expected[0], rows = [...s.board, ...(next && s.board.length ? [{ kind: "Cốt truyện", name: "Event cốt truyện kế tiếp", start: next[0], end: next[1], guess: true }] : [])].sort((a, b) => a.end.localeCompare(b.end));
  $("event-plan").parentElement.hidden = !rows.length;
  if (!rows.length) return;
  const t = (iso) => (parse(iso) - parse(s.today)) / DAY, from = Math.min(0, ...rows.filter((e) => e.start).map((e) => t(e.start))) - 1, to = Math.max(...rows.map((e) => t(e.end))) + 2, x = (d) => (d - from) / (to - from) * 100;
  const at = (d, className, text) => el("span", { className, textContent: text ?? "", style: { left: x(d) + "%" } }), date = (d) => { const v = parse(s.today); v.setDate(v.getDate() + d); return v; };
  const ticks = [], gap = 7 * Math.ceil((to - from) / 70);
  for (let d = Math.ceil(from); d < to; d++) if (date(d).getDay() === 1) { ticks.push(d); d += gap - 1; }
  $("event-plan").replaceChildren(...rows.map((e) => {
    const a = e.start ? t(e.start) : from, b = t(e.end) + 1, now = Math.min(b, Math.max(a, 0));
    return el("div", { className: "lane-row" }, el("span", { className: "who" }, icon(e.kind, 18), e.name),
      el("div", { className: "lane", title: `${e.name}, ${span(e)}` }, ...ticks.map((d) => at(d, "tick")),
        el("span", { className: e.guess ? "run guess" : "run", style: { left: x(a) + "%", width: x(b) - x(a) + "%" } }, e.guess ? null : el("span", { style: { left: (now - a) / (b - a) * 100 + "%" } })), at(0, "today")),
      el("span", { className: "left", textContent: e.guess ? "Dự kiến" : left(e) }));
  }), el("div", { className: "lane-row axis" }, el("span", { className: "who" }), el("div", { className: "lane" }, ...ticks.map((d, i) => at(d, i % 2 ? "opt" : "", `${date(d).getDate()}/${date(d).getMonth() + 1}`)))));
}
