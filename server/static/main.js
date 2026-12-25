"use strict";
// Chuyển trang theo #địa-chỉ, rồi khởi động. Nạp sau cùng vì gọi tới hàm của mọi trang.
const VIEWS = { "phat-trien": () => dispatchEvent(new Event("resize")), event: () => {}, union: loadUnion, "mo-phong": loadSim, pvp: loadPvp }; // resize: vẽ lại biểu đồ theo bề rộng thật
function show() {
  const name = location.hash.slice(1) in VIEWS ? location.hash.slice(1) : "phat-trien";
  for (const v of Object.keys(VIEWS)) $("view-" + v).hidden = v !== name;
  for (const a of document.querySelectorAll("header nav a")) a.ariaCurrent = a.hash === "#" + name ? "page" : null;
  $("menu").open = false;
  VIEWS[name]();
}
addEventListener("hashchange", () => { scrollTo(0, 0); show(); });
// Tiện ích vừa đọc xong tài khoản hoặc union: trang đang mở nào dùng số đó thì đọc lại. Trạng thái của "Cập nhật union" do raid.js lo.
addEventListener("message", (e) => {
  if (e.source !== window || e.data?.planner !== "status" || e.data.state !== "done") return;
  if (e.data.kind === "me" && !$("view-pvp").hidden) loadPvp();
  if (!$("view-mo-phong").hidden) loadSim();
});
load();
show();
