importScripts("collect.js"); // parseUid, shouldRead

const DAY = 24 * 3600 * 1000;
const local = (keys) => chrome.storage.local.get(keys);
chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {}); chrome.storage.local.remove("password"); // bản 1.3 trở về trước còn lưu mật khẩu, nay không dùng nữa

// Mỗi loại việc ("me": tài khoản của bạn, "union": cả union) chạy riêng, mỗi việc một tab ShiftyPad.
const LIMIT = { me: 1, union: 5 }; // phút; đọc 30 người mất khoảng 1,5 phút, chừa phần chờ khi máy chủ bận
const URLS = { me: "snapshot", union: "union" };
const START = { me: "Đang đọc tài khoản…", union: "Đang đọc union, khoảng 2 phút…" };
const opening = new Set(); // giữa lúc mở tab và lúc ghi lại: chặn hai lần bấm sát nhau
const getJob = async (kind) => (await chrome.storage.session.get("job-" + kind))["job-" + kind];
const setJob = (kind, job) => (job ? chrome.storage.session.set({ ["job-" + kind]: job }) : chrome.storage.session.remove("job-" + kind));
const jobOfTab = async (tab) => {
  for (const kind of Object.keys(LIMIT)) if ((await getJob(kind))?.tab === tab) return kind;
};

async function tell(kind, job, state, text) {
  chrome.action.setBadgeText({ text: { busy: "…", done: "", error: "!" }[state] });
  chrome.action.setTitle({ title: text });
  const msg = { type: "status", kind, state, text };
  chrome.runtime.sendMessage(msg).catch(() => {}); // trang cài đặt, nếu đang mở
  if (job?.webTab != null) await chrome.tabs.sendMessage(job.webTab, msg).catch(() => {});
}

async function start(kind, webTab) {
  const { uid, server } = await local(["uid", "server"]);
  if (!uid || !server) return chrome.runtime.openOptionsPage();
  const running = await getJob(kind);
  if (opening.has(kind) || (running && Date.now() - running.at < LIMIT[kind] * 60000)) {
    if (running && webTab != null) await setJob(kind, { ...running, webTab });
    return tell(kind, { webTab }, "busy", START[kind]);
  }
  opening.add(kind);
  try {
    await tell(kind, { webTab }, "busy", START[kind]);
    // Mở tab trống trước để biết id, rồi mới vào ShiftyPad: trang hỏi việc là đã có câu trả lời.
    const tab = await chrome.tabs.create({ url: "about:blank", active: false });
    await setJob(kind, { webTab, at: Date.now(), tab: tab.id });
    chrome.alarms.create("timeout-" + kind, { delayInMinutes: LIMIT[kind] });
    await chrome.tabs.update(tab.id, { url: "https://www.blablalink.com/shiftyspad?uid=" + encodeURIComponent(btoa(uid)) });
  } finally { opening.delete(kind); }
}

async function finish(kind, state, text) {
  const job = await getJob(kind);
  await setJob(kind, null);
  chrome.alarms.clear("timeout-" + kind);
  await tell(kind, job, state, text);
  if (job?.tab != null) await chrome.tabs.remove(job.tab).catch(() => {});
}

async function send(kind, data) {
  const { server } = await local("server");
  let res;
  try {
    res = await fetch(server + "/api/" + URLS[kind], {
      method: "POST", body: JSON.stringify(data), credentials: "omit",
      headers: { "content-type": "application/json" },
    });
  } catch {
    throw new Error(`Không kết nối được tới ${server}. Kiểm tra server có đang chạy không.`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : `Server trả về lỗi ${res.status}.`);
  if (kind === "union") return `Đã đọc ${body.members} thành viên, ${body.private} người để riêng tư`;
  await chrome.storage.local.set({ lastRead: Date.now() });
  return `Đã cập nhật, sync ${body.sync}`;
}

async function onMessage(msg, sender) {
  const url = sender.url ?? "";
  if (url.startsWith("https://www.blablalink.com/")) {
    if (msg.type === "shiftypad-open") {
      const { uid, server, lastRead } = await local(["uid", "server", "lastRead"]);
      if (!uid || !server) return null;
      const kind = await jobOfTab(sender.tab.id);
      if (kind) return { kind, uid };
      // Tab bạn tự mở, kể cả hồ sơ người khác: đọc tài khoản đã cài nếu lần trước đã quá 9 phút.
      return !(await getJob("me")) && shouldRead(lastRead, Date.now()) ? { kind: "me", uid } : null;
    }
    if (!(msg.kind in LIMIT) && msg.type !== "progress") return;
    if (msg.type === "progress") return tell("union", await getJob("union"), "busy", msg.text);
    if (msg.type === "collected") return send(msg.kind, msg.data).then((t) => finish(msg.kind, "done", t), (e) => finish(msg.kind, "error", e.message));
    if (msg.type === "failed") return finish(msg.kind, "error", msg.text);
  }
  const { server } = await local("server");
  if (server && new URL(url).origin === server) {
    if (msg.type === "web-open") return true;
    if (msg.type === "collect" && msg.kind in LIMIT) return start(msg.kind, sender.tab.id);
  }
  if (url.startsWith(chrome.runtime.getURL("")) && msg.type === "saved") return registerWeb().then(() => start("me"));
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  onMessage(msg, sender).then(reply, (e) => { console.error(e); reply(null); });
  return true;
});

// Nối nút trên trang web với tiện ích. Chrome xóa đăng ký này mỗi khi tiện ích được tải lại hoặc cập nhật.
async function registerWeb() {
  const { server } = await local("server");
  if (!server) return;
  const { protocol, hostname } = new URL(server), matches = [`${protocol}//${hostname}/*`];
  if (!(await chrome.permissions.contains({ origins: matches }))) return;
  await chrome.scripting.unregisterContentScripts({ ids: ["web"] }).catch(() => {});
  await chrome.scripting.registerContentScripts([{ id: "web", matches, js: ["page.js"], runAt: "document_idle" }]);
  for (const tab of await chrome.tabs.query({ url: matches })) // trang đang mở sẵn thì khỏi phải tải lại
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["page.js"] }).catch(() => {});
}

chrome.action.onClicked.addListener(() => start("me"));
chrome.tabs.onRemoved.addListener(async (id) => {
  const kind = await jobOfTab(id);
  if (kind) await finish(kind, "error", "Tab ShiftyPad bị đóng trước khi đọc xong. Thử lại.");
});
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  const kind = name.replace("timeout-", "");
  if (kind in LIMIT && (await getJob(kind))) await finish(kind, "error", `Quá ${LIMIT[kind]} phút mà chưa đọc xong. Mở ShiftyPad kiểm tra đã đăng nhập chưa rồi thử lại.`);
  if (name === "daily") {
    const { lastRead, lastTry, uid } = await local(["lastRead", "lastTry", "uid"]);
    if (!uid || Date.now() - Math.max(lastRead ?? 0, lastTry ?? 0) < DAY) return;
    await chrome.storage.local.set({ lastTry: Date.now() }); // hỏng thì mai thử lại, không mở tab liên tục
    await start("me");
  }
});
const daily = () => chrome.alarms.create("daily", { delayInMinutes: 1, periodInMinutes: 60 });
chrome.runtime.onStartup.addListener(() => { daily(); registerWeb(); });
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  daily();
  await registerWeb();
  if (reason === "install") chrome.runtime.openOptionsPage();
});
