// Chạy trên trang web NIKKE Planner của bạn: nối nút "Cập nhật" với tiện ích.
chrome.runtime.sendMessage({ type: "web-open" }).then((mine) => {
  if (!mine || document.documentElement.dataset.planner) return;
  document.documentElement.dataset.planner = "1";
  document.dispatchEvent(new Event("planner-ready"));
  const post = (kind, state, text) => window.postMessage({ planner: "status", kind, state, text }, location.origin);
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.planner !== "collect") return;
    try {
      chrome.runtime.sendMessage({ type: "collect", kind: e.data.kind }).catch(() => {});
    } catch {
      post(e.data.kind, "error", "Tiện ích vừa được cập nhật. Tải lại trang này rồi thử lại.");
    }
  });
  chrome.runtime.onMessage.addListener((m) => { if (m.type === "status") post(m.kind, m.state, m.text); });
}).catch(() => {});
