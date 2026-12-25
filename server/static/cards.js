"use strict";
// Khung dùng chung của mọi trang: tạo thẻ HTML, logo hệ, thẻ Nikke, thẻ boss, bảng chọn Nikke.
const $ = (id) => document.getElementById(id);

// Chữ từ nguồn ngoài chỉ đi qua textContent, không bao giờ qua innerHTML.
function el(tag, props = {}, ...children) {
  const { style, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(style ?? {})) e.style.setProperty(k, v);
  e.append(...children.filter((c) => c != null));
  return e;
}
function svg(tag, attrs, ...children) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}
const web = (href) => (/^https:\/\//.test(href ?? "") ? href : null); // link từ nguồn ngoài: chỉ nhận https
const link = (href, text, className = "") => (web(href) ? el("a", { href, target: "_blank", rel: "noopener", className, textContent: text }) : el("span", { textContent: text }));

// Logo hệ vẽ lại theo bộ logo chính thức trên blablalink.
const EL = {
  1: { n: "Fire", bg: "#e0000c", on: "#ffffff", d: "M13.25 1.02L11.7 2.24L9.95 3.81L8.53 5.26L7.31 6.71L6.43 7.97L5.69 9.3L5.15 10.71L4.94 11.82L4.92 12.7L5.04 13.58L5.38 14.62L5.8 15.45L6.44 16.41L7.14 17.23L8.12 18.18L9.54 19.38L10.1 19.99L10.6 20.71L11.04 21.56L11.34 22.35L11.46 22.94L11.58 22.86L11.94 22.24L12.5 20.85L12.66 19.85L12.62 18.88L12.41 18.15L12.02 17.44L10.62 15.95L9.99 15.04L9.54 13.99L9.31 12.81L9.32 11.86L9.52 10.88L9.98 9.81L10.6 8.92L11.36 8.18L11.52 8.09L11.62 8.14L12.14 9.61L12.88 11.12L13.7 12.41L14.9 13.9L15.43 14.84L15.72 15.94L15.74 17L15.43 18.26L14.73 19.55L15.33 19.2L16.33 18.42L17.17 17.61L17.75 16.94L18.3 16.14L18.73 15.28L18.97 14.52L19.08 13.82L19.08 13.15L18.96 12.4L18.65 11.52L18.22 10.73L17.44 9.71L15.62 7.92L14.66 6.84L13.92 5.84L13.4 4.92L13.08 4.11L12.92 3.21L12.97 2.35L13.39 1.19Z" },
  2: { n: "Water", bg: "#0a6fe0", on: "#ffffff", d: "M9.18 1.07L7.85 3.91L4.72 9.5L3.36 12.22L2.46 14.7L2.29 15.7L2.29 16.57L2.59 18.15L3.08 19.32L3.83 20.45L4.72 21.35L6 22.22L7.07 22.67L8.49 22.97L9.73 22.99L10.92 22.8L12.18 22.35L13.21 21.75L14.44 20.65L15.25 19.52L15.8 18.34L16.1 17.11L16.15 15.83L15.83 14.16L14.78 11.56L10.9 4.48L9.3 1.08ZM18.94 1.01L16.81 4.68L16.32 5.76L16.17 6.36L16.3 7.38L16.77 8.19L17.62 8.85L18.77 9.15L19.6 9.09L20.71 8.56L21.39 7.79L21.71 6.83L21.67 6.13L21.24 5Z" },
  3: { n: "Wind", bg: "#1fc23c", on: "#000000", d: "M3.04 14.11L2.98 14.5L3.1 14.92L3.38 15.24L3.77 15.4L15.95 15.4L16.37 15.44L16.94 15.67L17.43 16.09L17.72 16.52L17.87 17L17.85 17.75L17.61 18.31L17.18 18.81L16.69 19.11L16.34 19.21L15.56 19.2L15.21 19.08L14.74 18.78L14.26 18.17L14.14 17.87L14.01 16.98L13.64 16.52L13.32 16.39L12.86 16.4L12.49 16.61L12.23 16.98L12.17 17.55L12.26 18.19L12.5 18.9L12.86 19.53L13.79 20.45L14.38 20.8L15 21.02L15.68 21.14L16.45 21.12L17.12 20.97L17.9 20.63L18.6 20.11L19.08 19.56L19.51 18.78L19.72 18.09L19.78 17.58L19.73 16.63L19.51 15.86L19.24 15.34L18.85 14.8L18.22 14.23L17.6 13.86L16.94 13.62L16.3 13.5L3.85 13.5L3.35 13.7ZM22.96 7.91L22.72 7.03L22.47 6.52L22.13 6.03L21.62 5.52L20.96 5.09L20.23 4.79L19.47 4.65L18.73 4.67L18.09 4.8L17.46 5.06L16.78 5.51L16.31 5.95L15.88 6.57L15.61 7.14L15.4 8L15.39 8.63L15.53 9L15.83 9.29L16.21 9.42L16.73 9.33L17.12 9L17.25 8.69L17.4 7.78L17.61 7.39L17.99 6.99L18.45 6.7L18.91 6.57L19.45 6.57L19.88 6.69L20.33 6.94L20.71 7.31L20.96 7.75L21.09 8.29L21.06 8.85L20.83 9.45L20.44 9.92L19.88 10.26L19.23 10.39L1.8 10.39L1.43 10.54L1.16 10.81L1.02 11.13L1.01 11.47L1.13 11.81L1.34 12.07L1.86 12.29L19.63 12.28L20.27 12.14L21.09 11.78L21.63 11.41L22.11 10.93L22.57 10.23L22.86 9.53L22.99 8.76ZM14.37 4.86L13.8 3.92L13.28 3.44L12.71 3.11L11.72 2.86L11.04 2.88L10.51 3L9.51 3.53L8.81 4.33L8.42 5.25L8.35 5.76L8.42 6.36L8.67 6.7L8.99 6.88L9.6 6.88L9.86 6.75L10.11 6.46L10.32 5.55L10.48 5.25L10.9 4.89L11.23 4.77L11.66 4.77L12.19 5.01L12.46 5.3L12.62 5.66L12.67 6.03L12.59 6.4L12.14 6.97L11.78 7.15L3.91 7.19L3.53 7.34L3.22 7.69L3.11 8.05L3.16 8.47L3.52 8.93L4.09 9.09L11.54 9.11L12.43 8.94L13.02 8.67L13.5 8.33L13.88 7.94L14.25 7.36L14.47 6.76L14.56 6.12L14.5 5.33Z" },
  4: { n: "Electric", bg: "#c21fc2", on: "#ffffff", d: "M13.29 1.02L13.06 1.19L12.71 1.79L6.7 13.93L6.78 14L11.21 14L11.3 14.07L10.46 22.18L10.45 22.75L10.58 22.98L10.87 22.8L11.28 22.11L17.3 10.27L17.22 10.2L12.59 10.2L12.49 10.11L13.38 1.98L13.42 1.25Z" },
  5: { n: "Iron", bg: "#ffa910", on: "#000000", d: "M12.13 11.42L7.15 14.32L7.13 19.99L7.64 20.39L11.97 22.87L12.28 22.96L17.26 20.07L17.29 14.4L17.02 14.12L12.36 11.45ZM17.86 1.04L12.89 3.91L12.85 9.63L13.14 9.9L17.71 12.51L18 12.58L22.96 9.71L22.99 3.99L22.72 3.74L18.07 1.08ZM6 1.04L1.04 3.91L1.01 9.63L1.11 9.78L5.9 12.53L6.15 12.58L11.11 9.71L11.15 3.99L10.91 3.76L6.22 1.08Z" },
};
const ELEMENT = Object.fromEntries(Object.entries(EL).map(([e, x]) => [e, x.n]));
const elem = (e) => EL[e] ?? { n: "Chưa rõ hệ", bg: "#6b6b6b", on: "#ffffff", d: "" }; // game thêm hệ hoặc đổi mã: vẫn vẽ được trang, chỉ thiếu logo
const glyph = (d, color = "currentColor", size = 16) => svg("svg", { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { "fill-rule": "evenodd", d, fill: color }));
const logo = (e, size = 18) => el("span", { className: "logo", title: elem(e).n, style: { width: size + "px", height: size + "px", background: elem(e).bg } }, glyph(elem(e).d, elem(e).on, size * 0.66));
const weakTo = (e) => el("span", { className: "elems" }, el("span", {}, logo(e), elem(e).n), EL[e] ? el("span", {}, "Yếu với", logo(Dps.WEAK[e]), elem(Dps.WEAK[e]).n) : "");

// --- Bảng skill và hình chính thức, tải một lần cho mọi trang ---
let book = null, art = null;
async function skillBook() {
  if (book) return book;
  const [b, pictures] = await Promise.all([api("skills"), api("art").catch(() => null)]), all = Object.values(b.skills).map((c) => c.name); // thiếu hình thì vẫn dùng được, chỉ còn khung trống
  b.twins = new Set(all.filter((n, i) => all.indexOf(n) !== i));
  art ??= pictures;
  return (book ??= b);
}
const STEP = ["Λ", "I", "II", "III"];
// Hai Sakura và hai Rei trùng tên: ghi thêm hệ và súng để chọn đúng người.
const nameOf = (code) => { const c = book?.skills[code]; return !c ? "Nhân vật mới" : book.twins.has(c.name) ? `${c.name} (${elem(c.el).n}, ${c.gun.type})` : c.name; };

// Thử lần lượt từng hình; hỏng hết thì 2 giây sau thử lại một lượt (mạng chập chờn), vẫn hỏng thì để hình thay thế.
function picture(paths, instead) {
  const all = paths.filter(Boolean).map((p) => (web(p) ? p : art.host + p)); let list = [...all], again = true;
  const i = el("img", { alt: "", loading: "lazy", draggable: false, referrerPolicy: "no-referrer" });
  if (!list.length) return instead ?? "";
  i.onerror = () => {
    if (list.length) i.src = list.shift();
    else if (again) { again = false; setTimeout(() => { list = [...all]; i.src = list.shift(); }, 2000); }
    else i.replaceWith(instead ?? "");
  };
  i.src = list.shift();
  return i;
}
// look: số thứ tự skin người đó đang mặc, 0 là hình gốc. Skin chưa có hình thì dùng hình gốc.
const nikkePicture = (code, look, small) => { const a = art?.nikke[code]; return picture([look && a?.[look]?.[small], a?.[0]?.[small]]); };
function portrait(code, look = 0) {
  const c = book?.skills[code];
  return el("span", { className: "portrait" }, nikkePicture(code, look, 0), ...(c ? [el("span", { className: "step", textContent: STEP[c.step] }), el("span", { className: "arms" }, el("span", { style: { background: elem(c.el).bg } }, glyph(elem(c.el).d, elem(c.el).on, 14)), el("span", { textContent: c.gun.type }))] : []));
}
const nikke = (code, look, name = nameOf(code)) => el("div", { className: "nikke" }, portrait(code, look), el("p", { textContent: name }));
const mini = (code, look) => el("span", { className: "mini", title: nameOf(code) }, nikkePicture(code, look, 1));
function bossPicture(name, e) {
  const b = art?.boss[name] ?? art?.boss[(name ?? "").replace(/^Rebuild /, "")] ?? [];
  return el("span", { className: "stage" }, picture([...b], el("span", { className: "blank" }, glyph(elem(e).d, "#ffffff", 44))));
}
const BAND = { close: "Tầm gần", mid: "Tầm giữa", far: "Tầm xa" };
const bossCard = (b, label, onclick, on) => el("button", { type: "button", className: "boss-card", ariaLabel: label, ariaPressed: String(!!on), onclick },
  bossPicture(b.name, b.e), el("strong", { textContent: b.name }), weakTo(b.e), el("small", { textContent: [BAND[b.band], b.parts ? "Có bộ phận" : "", b.season ? `Mùa ${b.season}` : ""].filter(Boolean).join(", ") }));

const options = (list, value) => list.map(([v, t]) => el("option", { value: v, textContent: t, selected: String(v) === String(value) }));
const bar = (share) => el("span", { className: "bar" }, el("span", { style: { width: Math.max(0, Math.min(100, share * 100)) + "%" } }));

// Bảng chọn Nikke. codes: thứ tự hiện; look, note: skin và dòng phụ của từng người; pick: việc làm khi bấm; extra: nút lọc thêm [[chữ, hàm lọc]].
function nikkePicker({ codes, look, note, pick, extra = [] }) {
  const on = {}, none = el("p", { className: "note", hidden: true, textContent: "Không có Nikke nào khớp. Bỏ bớt bộ lọc." });
  const cells = codes.map((code) => { const where = el("small"); return { code, where, c: book.skills[code], text: nameOf(code).toLowerCase(), b: el("button", { type: "button", className: "pick", onclick: () => take(code) }, portrait(code, look(code)), el("span", { textContent: nameOf(code) }), where) }; });
  for (const { b, code } of cells) b.dataset.code = code;
  // Enter chọn người khớp đầu tiên
  const find = el("input", { type: "search", className: "field", placeholder: "Tìm theo tên", ariaLabel: "Tìm theo tên", enterKeyHint: "done", oninput: filter, onkeydown: (e) => { const first = e.key === "Enter" && !e.isComposing && find.value.trim() && cells.find((x) => !x.b.hidden && !x.b.disabled); if (first) take(first.code); } });
  function take(code) { pick(code); if (find.value) { find.value = ""; filter(); } } // chọn xong thì xóa chữ, để tìm ngay người kế tiếp
  function filter() {
    const text = find.value.trim().toLowerCase();
    for (const { c, b, text: name } of cells) b.hidden = !((!on.el || c.el === on.el) && (!on.gun || c.gun.type === on.gun) && (!on.step || c.step === on.step || c.step === 0) && extra.every(([label, test]) => !on[label] || test(c)) && name.includes(text));
    none.hidden = cells.some((x) => !x.b.hidden);
  }
  const key = (kind, value, props, ...inside) => { const b = el("button", { type: "button", ariaPressed: "false", ...props }, ...inside);
    b.dataset.kind = kind;
    b.onclick = () => { on[kind] = on[kind] === value ? null : value; for (const x of root.querySelectorAll("[data-kind]")) if (x.dataset.kind === kind) x.ariaPressed = String(x === b && !!on[kind]); filter(); };
    return b; };
  const root = el("div", { className: "picker" },
    ...(extra.length ? [el("div", { className: "find" }, find, ...extra.map(([label]) => key(label, true, { textContent: label })))] : []),
    el("div", { className: "filters" }, el("div", { className: "by-element" }, ...Object.keys(EL).map((e) => key("el", Number(e), { ariaLabel: elem(e).n, title: elem(e).n, style: { background: EL[e].bg } }, glyph(EL[e].d, EL[e].on, 26)))),
    el("div", { className: "by-kind" }, ...["AR", "SMG", "SG", "SR", "RL", "MG"].map((g) => key("gun", g, { textContent: g })), ...[1, 2, 3].map((s) => key("step", s, { textContent: `Burst ${STEP[s]}` })))),
    extra.length ? null : find, el("div", { className: "pool" }, ...cells.map((x) => x.b)), none);
  // used(mã): nhãn đội đang dùng người đó, rỗng nếu còn trống. open: người đang dùng vẫn chọn được, chỉ mờ đi.
  return { root, find, filter, mark: (used, open) => { for (const { code, b, where } of cells) { const at = used(code); b.disabled = !open && !!at; b.style.order = !open && at ? 1 : 0; b.classList.toggle("used", !!open && !!at); where.textContent = at || note(code); } } };
}
// Bảng chọn đứng ở cột bên khi màn hình đủ rộng cho hai cột, còn không thì nằm ngay dưới ô đang chọn. Cùng mốc với .beside > aside trong style.css.
const phone = matchMedia("(max-width: 1059px)");

// --- Số và chữ dùng chung ---
const tenth = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ty = (n) => tenth.format(n / 1e9) + " tỷ";
const pct = (v) => Math.round(v * 100) + "%";
const press = (id, value) => { for (const b of $(id).querySelectorAll("button")) b.ariaPressed = String(b.value === String(value)); }; // nhóm tab: đánh dấu nút đang chọn

// --- Phần tính nặng chạy ở luồng riêng ---
const jobs = new Map();
let worker = null, jobId = 0, slow = 0;
// Một việc quá 45 giây là kẹt: báo lỗi, đừng để trang chờ mãi. Xong một việc thì tính giờ lại cho việc sau.
function watch() { clearTimeout(slow); if (jobs.size) slow = setTimeout(() => { worker?.terminate(); worker?.onerror(); }, 45000); }
function startWorker() {
  worker = new Worker("worker.js");
  worker.onmessage = ({ data }) => { const job = jobs.get(data.id); jobs.delete(data.id); watch(); data.error ? job.fail(new Error(data.error)) : job.done(data.out); };
  worker.onerror = () => { // không tải được tệp: báo mọi việc đang chờ, lần sau thử mở lại
    worker = null;
    for (const job of jobs.values()) job.fail(new Error("Không mở được luồng tính. Hãy tải lại trang."));
    jobs.clear(); watch();
  };
}
const ask = (job, input) => new Promise((done, fail) => {
  if (!worker) startWorker();
  jobs.set(++jobId, { done, fail });
  if (jobs.size === 1) watch();
  worker.postMessage({ id: jobId, job, input });
});
