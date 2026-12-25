const $ = (id) => document.getElementById(id);
const say = (t) => { $("message").textContent = t; };

chrome.storage.local.get(["uid", "server"]).then((s) => {
  if (s.uid) $("link").value = "https://www.blablalink.com/shiftyspad?uid=" + encodeURIComponent(btoa(s.uid));
  if (s.server) $("server").value = s.server;
});

$("form").onsubmit = async (e) => {
  e.preventDefault();
  const uid = parseUid($("link").value);
  if (!uid) return say("Link chưa đúng. Mở trang ShiftyPad của bạn rồi chép nguyên địa chỉ, có phần uid=…");
  let url;
  try { url = new URL($("server").value.trim()); } catch { return say("Địa chỉ web chưa đúng, ví dụ http://127.0.0.1:8720"); }
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) return say("NIKKE Planner chỉ chạy trên chính máy này, ví dụ http://127.0.0.1:8720");
  if (!(await chrome.permissions.request({ origins: [`http://${url.hostname}/*`] }))) return say("Chrome chưa cho phép tiện ích gọi địa chỉ này, nên chưa lưu.");
  await chrome.storage.local.set({ uid, server: url.origin });
  say("Đã lưu. Đang đọc tài khoản…");
  await chrome.runtime.sendMessage({ type: "saved" });
};

// Kết quả lần đọc đầu hiện ngay ở đây: server chưa chạy hay chưa đăng nhập đều thấy được.
chrome.runtime.onMessage.addListener((m) => { if (m.type === "status" && m.kind === "me") say(m.text); });
