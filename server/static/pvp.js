"use strict";
// Đánh giá đội arena theo cơ chế game: ai đầy burst trước, ai thật sự dùng burst, skill nào giữ mạng hay phá nhịp, và mức nuôi của tài khoản. Hàm thuần.
// Bảng nạp burst và đội mẫu theo nikke-arena-planner (MIT, xem server/data/arena/LICENSE). Nguồn của luật: docs/2026-12-25-raid-sim-pvp-design.md, mục PVP.
const Pvp = (() => {
  const CYCLES = [["1RL", 1], ["3SG", 1.5], ["2RL", 2], ["5SG", 2.5], ["3RL", 3], ["7SG", 3.5], ["4RL", 4], ["5RL", 5]];
  const TIER = { SSS: 9, SS: 8, S: 7, A: 6, B: 5, C: 4, D: 3, E: 2, F: 1 }, BAND = { 100: 10, 80: 9, 60: 7, 20: 5 };
  const AXES = { speed: "Tốc độ burst", hold: "Giữ mạng", kill: "Kết liễu", disrupt: "Phá nhịp", rated: "Được đánh giá cao", invest: "Mức nuôi của bạn" };
  // ponytail: trọng số đặt tay theo thứ tự ưu tiên của các bài hướng dẫn, đủ để xếp hạng; muốn chính xác hơn thì cần kết quả trận thật.
  const WEIGHT = { attack: { speed: 25, hold: 15, kill: 20, disrupt: 10, rated: 15, invest: 15 }, defense: { speed: 20, hold: 25, kill: 15, disrupt: 10, rated: 15, invest: 15 } };
  const BUILT = 0.6; // dưới 60% lực chiến của dàn chính thì coi như chưa nuôi
  const PROVEN = 6, proof = (data) => PROVEN * (data.champion?.fade?.teams ?? 1); // đội chưa có trận thật phải hơn đội đã có trận thật chừng này điểm mới được xếp trước; bảng cũ đi thì mức này giảm
  const TRIO = ["vesti-tactical-upgrade", "eunhwa-tactical-upgrade", "emma-tactical-upgrade"]; // hạ người trước khi burst, nên không chấm theo tốc độ burst
  const sum = (a) => a.reduce((x, y) => x + y, 0), cap = (v, top = 10) => Math.max(0, Math.min(top, v));
  const soft = (v, half) => 10 * v / (v + half); // càng cộng nhiều càng ít thêm, không bao giờ chạm trần
  const plain = (id) => id.replace(/-treasure$/, "");

  // --- Đọc skill chính thức thành nhãn ---
  function kit(texts) {
    const out = [];
    texts.forEach((text, slot) => {
      for (const block of text.split("■").slice(1)) {
        // Chỉ có tác dụng với boss, hoặc đến sau full burst (trận arena thường đã xong): bỏ.
        if (/Rapture|stage target|aside from Nikkes|target's parts|Damage to Parts|Full Burst ends|end of Full Burst/i.test(block)) continue;
        const burst = slot === 2, all = /all allies/i.test(block), self = /Affects self/i.test(block);
        const n = /all enemies/i.test(block) ? 5 : Number(block.match(/(\d+)[^.\n]*enemy unit/i)?.[1] ?? 1);
        const add = (tag, v = 0) => out.push({ tag, burst, n, v });
        if (/Invulnerable for/i.test(block)) add(/Defender all/i.test(block) ? "guardDef" : all ? "guardAll" : self ? "guardSelf" : "guardOne");
        if (/Indomitab/i.test(block)) add(self ? "lastSelf" : "lastAlly");
        if (/\bTaunts?\b/i.test(block)) add("taunt");
        if (/Stuns?\b/i.test(block)) add("stun");
        if (/Removes \d+ buff/i.test(block)) add("strip");
        if (/shares damage taken/i.test(block)) add("share");
        if (/revive/i.test(block)) add("revive");
        if (all && /shield/i.test(block)) add("shield");
        const cut = block.match(/Damage Taken ▼ ([\d.]+)%/i), hit = block.match(/Deals ([\d.]+)% of final ATK/i);
        if (all && cut) add("cut", Number(cut[1]));
        if (burst && hit) add(/true damage/i.test(block) ? "trueNuke" : "nuke", Number(hit[1]));
        if (burst && self && /Changes the weapon|Attack Damage ▲|ATK ▲/i.test(block)) add("form");
        if (all && /(Attack Damage|ATK|Critical Damage|Charge Damage) ▲/i.test(block)) add("buff");
        if (/Damage Taken ▲/i.test(block) && /enem/i.test(block)) add("expose");
      }
    });
    return out;
  }

  // --- Nhân vật tài khoản đã có ---
  const line = (options, type, lo, hi) => sum(options.filter((id) => Math.floor(id / 100) % 100 === type).map((id) => lo + (id % 100 - 1) * (hi - lo) / 14));
  const QUANTUM = 1000307, ADJUTANT = 1000305; // hai cube đổi tốc độ nạp burst; các cube khác đã nằm trong lực chiến
  const cubeValue = (cubes, cube, id) => (cube?.[0] === id ? Number(cubes?.[id]?.levels[cube[1] - 1]?.[0].match(/▲ ([\d.]+)%/)?.[1] ?? 0) : 0);
  function owned(roster, chars, extra = {}) {
    const top = roster.map((r) => r.power).sort((a, b) => b - a).slice(0, 15), ref = top[top.length >> 1] || 1; // mức giữa của 15 nhân vật mạnh nhất
    const byCode = new Map(roster.map((r) => [r.code, r])), have = new Map(), band = {};
    for (const [b, codes] of Object.entries(extra.picks?.arena.bands ?? {})) for (const c of codes) band[c] = BAND[b] * (extra.picks.arena.fade ?? 1);
    for (const [id, c] of Object.entries(chars)) {
      const r = byCode.get(c.code), treasure = id.endsWith("-treasure"), s = extra.skills?.[c.code];
      if (!r || (treasure && !r.treasure)) continue;
      const options = r.options ?? [], gun = s?.gun.type, charge = gun === "RL" || gun === "SR";
      have.set(id, { id, pid: plain(id), ...c, power: r.power, share: r.power / ref, levels: r.skills ?? null, top: c.code in band || (!!c.est && (extra.buzz?.[c.code] ?? 0) >= 2), gun, el: s?.el, treasure,
        cs: charge && id !== "snow-white-heavy-arms" ? line(options, 10, 1.98, 6.09) + cubeValue(extra.cubes, r.arena_cube, ADJUTANT) : 0, fill: 1 + cubeValue(extra.cubes, r.arena_cube, QUANTUM) / 100, hasLines: options.length > 0, charge, ammo: line(options, 7, 27.84, 85.37),
        kit: s ? kit(treasure ? s.skills : s.plain ?? s.skills) : [], rated: Math.max(band[c.code] ?? 0, (TIER[c.tier] ?? 4) * 0.8) });
    }
    return have;
  }

  // --- Tốc độ burst, đơn vị là số nhịp bắn của súng phóng lựu (RL), có tính dòng tốc độ nạp ---
  function gauge(c, mode, t) {
    const g = c.gen[mode], at = c.charge ? t / (1 - c.cs / 100) : t; // súng nạp: nhịp thứ k đến sớm hơn theo tốc độ nạp
    let prev = [0, 0];
    for (const [key, x] of CYCLES) {
      if (x > at + 1e-9) return c.charge ? prev[1] : prev[1] + ((g[key] ?? 0) - prev[1]) * (at - prev[0]) / (x - prev[0]);
      prev = [x, g[key] ?? prev[1]];
    }
    return prev[1] * at / prev[0];
  }
  function fillTime(team, mode) {
    let lo = 1, hi = 6;
    for (let i = 0; i < 11; i++) { const mid = (lo + hi) / 2; sum(team.map((c) => gauge(c, mode, mid) * c.fill)) >= 1 ? hi = mid : lo = mid; }
    return hi;
  }
  const chain = (team) => { const wild = team.filter((c) => c.burst === "Λ").length; return ["I", "II", "III"].filter((s) => !team.some((c) => c.burst === s)).length <= wild; };
  // Mỗi bậc burst do người đứng bên trái dùng trước, nên chỗ đứng quyết định skill burst nào thật sự có tác dụng.
  function casters(team) {
    const first = (s) => team.find((c) => c.burst === s), wild = team.filter((c) => c.burst === "Λ"), out = ["I", "II", "III"].map(first);
    out.forEach((c, i) => { if (!c) out[i] = wild.shift(); });
    if (wild.length && team.indexOf(wild[0]) < team.indexOf(out[2])) out[2] = wild[0];
    return out;
  }

  // --- Chấm đội ở một thứ tự đứng cụ thể ---
  function skillAxes(team, cast) {
    const defenders = team.filter((c) => c.role === "defender").length;
    let hold = 0, kill = 0, disrupt = 0;
    for (const c of team) for (const k of c.kit) {
      if (k.burst && !cast.includes(c)) continue; // có skill nhưng không đến lượt burst
      const main = c === cast[2];
      switch (k.tag) {
        case "guardAll": hold += 4; break;
        case "guardDef": hold += Math.min(3, defenders * 1.5); break;
        case "guardSelf": hold += main ? 2.5 : 1.5; break;
        case "guardOne": hold += 0.5; break;
        case "lastAlly": hold += 3.5; break;
        case "lastSelf": hold += 2.5; break;
        case "share": hold += 2; break;
        case "revive": hold += 1.5; break;
        case "shield": hold += 1; break;
        case "cut": hold += k.v >= 20 ? 3 : 1; break;
        case "taunt": hold += c.role === "defender" ? 1.5 : 0.5; disrupt += 1; break;
        case "stun": disrupt += k.n >= 5 ? 5 : 1.8 * k.n; break;
        case "strip": disrupt += 3; break;
        case "expose": kill += k.n >= 5 ? 2 : 1; break;
        case "buff": kill += 0.8; break;
        case "form": if (main) kill += 2.5; break;
        case "nuke": case "trueNuke": kill += Math.min(5, k.v * { 1: 1, 2: 1.6, 5: 3 }[k.n >= 5 ? 5 : Math.min(2, k.n)] / 900) + (k.tag === "trueNuke" ? 1.5 : 0); break;
      }
    }
    kill += Math.min(2, team.filter((c) => c.role === "attacker").length * 0.7);
    return { hold: soft(hold, 5), kill: soft(kill, 5), disrupt: soft(disrupt, 4) };
  }
  // Điểm cộng cho chỗ đứng: P1 bị bắn nhiều nhất, P5 bị SR nhắm, người gây sát thương chính đứng giữa.
  function spot(c, i, team, cast) {
    const id = c.pid, ends = (team[0].role === "defender") + (team[4].role === "defender");
    if (id === "nayuta" && i === 0) return 2.5;
    if (id === "blanc" && i === 1) return 2;
    if (id === "biscuit" && (i === 2 || i === 3)) return 1 + ends / 2; // đứng giữa để cứu người đỡ đòn ở hai đầu
    if (id === "jackal" && (i === 0 || i === 4)) return 1.8;
    if (i === 0) return c.role === "defender" ? 2 : c === cast[2] ? -4 : -1;
    if (i === 4) return c.role === "defender" ? 1.2 : c === cast[2] ? -0.8 : 0;
    return c === cast[2] ? 0.6 : 0;
  }
  const PERMS = (function all(a) { return a.length < 2 ? [a] : a.flatMap((x, i) => all([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])); })([0, 1, 2, 3, 4]);
  const total = (axes, mode) => sum(Object.entries(WEIGHT[mode]).map(([k, w]) => axes[k] * w)) / 10;

  function growth(c, levels) { // phần skill đã đạt so với mức khuyên dùng
    const want = levels?.[plain(c.id)];
    return !want || !c.levels ? null : sum([0, 1, 2].map((i) => Math.min(1, c.levels[i] / want[i]))) / 3;
  }
  function basis(team, mode, ctx) {
    const time = fillTime(team, mode), early = TRIO.every((id) => team.some((c) => c.id === id));
    return { time, early, axes: { speed: early ? 6 : cap((4.2 - time) * 4), rated: sum(team.map((c) => c.rated)) / 5,
      invest: cap(10 * sum(team.map((c) => Math.min(1, c.share) * (0.7 + 0.3 * (growth(c, ctx.champion?.levels) ?? 1)))) / 5) } };
  }
  // Điểm nhanh để lọc: thử mọi cách chọn ba người burst, chưa xét chỗ đứng.
  function quick(team, mode, ctx) {
    const { axes } = basis(team, mode, ctx), pick = ["I", "II", "III"].map((s) => team.filter((c) => c.burst === s || c.burst === "Λ"));
    let best = 0;
    for (const a of pick[0]) for (const b of pick[1]) for (const c of pick[2]) if (a !== b && b !== c && a !== c) best = Math.max(best, total({ ...axes, ...skillAxes(team, [a, b, c]) }, mode));
    return best;
  }
  // Điểm đầy đủ: thử mọi thứ tự đứng, trừ khi đội đã có thứ tự thật.
  function grade(team, mode, ctx, fixed) {
    const { time, early, axes: base } = basis(team, mode, ctx);
    const seen = new Map(); // điểm skill chỉ phụ thuộc ba người burst, không phụ thuộc chỗ đứng
    let best = null;
    for (const p of fixed ? [[0, 1, 2, 3, 4]] : PERMS) {
      const order = p.map((i) => team[i]), cast = casters(order), k = cast.reduce((n, c) => n * 5 + team.indexOf(c), 0);
      if (!seen.has(k)) { const axes = { ...base, ...skillAxes(order, cast) }; seen.set(k, { axes, score: total(axes, mode) }); }
      const { axes, score } = seen.get(k);
      let value = score;
      if (!fixed) for (let i = 0; i < 5; i++) value += spot(order[i], i, order, cast);
      if (!best || value > best.value) best = { value, order, cast, axes, score };
    }
    return { ...best, time, early };
  }

  // Đội có trận thật. Champion Arena không chia công thủ; 10 bộ Special Arena là đội phòng thủ nên chỉ được ưu tiên khi phòng thủ.
  const proven = (champion, mode) => (champion ? [...champion.teams.map((t) => t.ids), ...champion.counters.flatMap((c) => (c.w > c.l ? [c.foe, c.ids] : [c.foe])), ...(champion.used ?? []), ...(mode === "attack" ? [] : champion.sets.flat())] : []);

  // --- Ứng viên: đội mẫu, đội thật ở Champion Arena, và đội thật đổi một người sang Nikke top cùng bậc burst ---
  function candidates(data, mode, have) {
    const built = (id) => have.get(id)?.share >= BUILT, best = (id) => (built(id + "-treasure") ? have.get(id + "-treasure") : built(id) ? have.get(id) : null);
    const found = new Map(), key = (team) => team.map((c) => c.code).sort((a, b) => a - b).join(), ok = (team) => new Set(team.map((c) => c.code)).size === 5 && chain(team);
    const put = (team, from, fixed) => { if (ok(team) && !found.has(key(team))) found.set(key(team), { team, from, fixed }); };
    const stars = [...have.values()].filter((c) => c.share >= BUILT && c.top && !(have.has(c.id + "-treasure") && built(c.id + "-treasure")));
    const real = proven(data.champion, mode).map((ids) => ids.map(best));
    for (const team of real) if (team.every(Boolean)) put(team, "real", true);
    for (const team of real) team.forEach((c, i) => {
      if (team.some((x, j) => !x && j !== i)) return;
      for (const s of stars) if (!team.some((x, j) => j !== i && x.code === s.code)) put(team.map((x, j) => (j === i ? s : x)), "near", false);
    });
    for (const t of data.templates) {
      if ((t.mode !== "both" && t.mode !== mode) || !t.required.every(built)) continue;
      const list = [];
      const walk = (slot, team) => {
        if (slot === t.flex.length) { if (team.length === 5 && ok(team)) list.push([sum(team.map((c) => c.rated + 10 * Math.min(1, c.share) + 12 * gauge(c, mode, 3))), team]); return; }
        for (const id of t.flex[slot]) if (built(id) && !team.some((x) => x.code === have.get(id).code)) walk(slot + 1, [...team, have.get(id)]);
      };
      walk(0, t.required.map((id) => have.get(id)));
      list.sort((a, b) => b[0] - a[0]).slice(0, 50).forEach(([, team]) => put(team, "template", false));
    }
    return [...found.values()];
  }
  function ranked(data, mode) {
    const have = owned(data.roster, data.chars, data), list = candidates(data, mode, have).map((x) => ({ ...x, order: x.team, score: quick(x.team, mode, data) - (x.from === "real" ? 0 : proof(data)) }));
    return list.sort((a, b) => b.score - a.score);
  }

  // Điểm hiển thị cũng là điểm dùng để xếp hạng: đội chưa có trận thật bị trừ PROVEN.
  function view(rough, mode, data) {
    const g = grade(rough.team, mode, data, rough.fixed), codes = g.order.map((c) => c.code);
    return { score: g.score - (rough.from === "real" ? 0 : proof(data)), axes: g.axes, seen: rough.from === "real", fame: fame(codes, data.buzz),
      team: g.order.map((c) => { const step = g.cast.indexOf(c); return { code: c.code, name: c.name, step: step < 0 ? "" : ["I", "II", "III"][step] }; }) };
  }

  // --- Đấu với đội cụ thể của đối thủ ---
  // Khả năng thắng = hệ + ai burst trước + điểm skill và tier + thành tích thật (Bradley–Terry, chỉnh theo 611 trận Champion Arena) + chênh lệch lực chiến.
  // Thử giấu từng cặp đội: đúng 15/21 cặp; giấu hẳn một đội: 10/21, nên đội chưa có trận thật bị tính thấp và được đánh dấu.
  const PRIOR = { el: 1, first: 0.3, score: 0.1 }, FIRM = 60, PULL = 3, FIELD = 8; // độ tin vào mức đặt trước, vào "đội nào cũng ngang nhau", và vào tỉ lệ thắng chung
  const POWER = 6; // ponytail: số mũ đặt tay cho chỉ số hiệu dụng, chưa có trận thật nào ghi cả lực chiến hai bên để đo
  const REAL = 10; // mô hình nặng bằng 10 trận khi trộn với kết quả đối đầu thật
  const WEAK = { 1: 2, 2: 4, 3: 1, 4: 5, 5: 3 }, sig = (z) => 1 / (1 + Math.exp(-z)), logit = (p) => Math.log(p / (1 - p)), clip = (v, a) => Math.max(-a, Math.min(a, v));
  const keyOf = (ids) => ids.map(plain).sort().join();
  // Rookie và Special Arena trừ chỉ số bên yếu hơn 15,4% trở lên (bảng StageStatIncrease của game); Champion Arena không trừ.
  const penalty = (weak) => { const gap = 1 - weak; return gap <= 0.154 ? 0 : Math.min(0.9, 0.2 + 2.8 * (gap - 0.1541)); };
  const hits = (a, b) => { const at = a.order.filter((c) => c.role === "attacker"); return at.length ? sum(at.map((c) => b.order.filter((d) => WEAK[d.el] === c.el).length)) / at.length / 5 : 0; };
  const merit = (g) => sum(["speed", "hold", "kill", "disrupt", "rated"].map((k) => g.axes[k] * WEIGHT.attack[k])) / 85;
  const features = (a, b) => ({ el: hits(a, b) - hits(b, a), first: a.early || b.early ? 0 : Math.tanh((b.time - a.time) / 0.3), score: clip(merit(a) - merit(b), 3) });

  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; if (f) { for (let k = i; k < n; k++) A[j][k] -= f * A[i][k]; b[j] -= f * b[i]; } }
    for (let i = n; i--;) { for (let k = i + 1; k < n; k++) b[i] -= A[i][k] * b[k]; b[i] /= A[i][i]; }
    return b;
  }
  function learn(data) {
    // Ai cũng có mặt và nuôi ngang nhau: dùng để đọc đội thật và đội đối thủ.
    const all = owned([...new Set(Object.values(data.chars).map((c) => c.code))].map((code) => ({ code, power: 1, treasure: true })), data.chars, data);
    const get = (id) => all.get(plain(id) + "-treasure") ?? all.get(plain(id)), ch = data.champion ?? { teams: [], versus: [], counters: [] }, teams = new Map(), real = new Map(), field = new Map();
    const team = (ids) => { const k = keyOf(ids); if (!teams.has(k)) teams.set(k, grade(ids.map(get), "attack", data, true)); return k; };
    const old = { matrix: 1, counters: 1, ...ch.fade }; // độ tin theo tuổi của từng bảng: số trận được coi như ít đi, tỉ lệ thắng giữ nguyên
    const met = (a, b, w, l, f) => { if (!real.has(`${a}|${b}`)) { real.set(`${a}|${b}`, [w * f, l * f]); real.set(`${b}|${a}`, [l * f, w * f]); } };
    for (const t of ch.teams) field.set(team(t.ids), [t.win, old.matrix]);
    for (const [a, b, w, l] of ch.versus) met(team(ch.teams[a].ids), team(ch.teams[b].ids), w, l, old.matrix);
    for (const c of ch.counters) { met(team(c.ids), team(c.foe), c.w, c.l, old.counters); if (!field.has(keyOf(c.foe))) field.set(keyOf(c.foe), [c.win, old.counters]); }
    const names = [...teams.keys()], F = Object.keys(PRIOR), n = F.length + names.length, w0 = [...F.map((k) => PRIOR[k]), ...names.map(() => 0)], w = [...w0], pull = [...F.map(() => FIRM), ...names.map(() => PULL)];
    const at = (k) => F.length + names.indexOf(k), rows = [...real].filter(([k]) => { const [a, b] = k.split("|"); return a < b; }).map(([k, [x, y]]) => {
      const [a, b] = k.split("|"), v = Array(n).fill(0), f = features(teams.get(a), teams.get(b));
      F.forEach((name, i) => (v[i] = f[name])); v[at(a)] = 1; v[at(b)] = -1;
      return { v, y: x / (x + y), N: Math.min(20, x + y) };
    });
    const rates = [...field].map(([k, [win, f]]) => [at(k), logit(win / 100), FIELD * f]), mid = sum(rates.map((r) => r[1])) / (rates.length || 1);
    for (let step = 0; step < 12 && names.length; step++) {
      const G = w.map((x, i) => pull[i] * (w0[i] - x)), H = w.map((_, i) => w.map((__, j) => (i === j ? pull[i] : 0)));
      for (const { v, y, N } of rows) { const p = sig(sum(v.map((x, i) => x * w[i]))); for (let i = 0; i < n; i++) if (v[i]) { G[i] += N * (y - p) * v[i]; for (let j = 0; j < n; j++) H[i][j] += N * p * (1 - p) * v[i] * v[j]; } }
      for (const [i, z, f] of rates) { G[i] += f * (z - mid - w[i]); H[i][i] += f; }
      solve(H, G).forEach((x, i) => (w[i] += x));
    }
    // Đội thật ở Champion Arena đã qua chọn lọc. Đội chưa có trận thật nào thì coi ngang đội thật yếu nhất; khác một đội thật đúng một người thì lấy giữa hai mức.
    const floor = Math.min(0, ...w.slice(F.length));
    const strength = (k) => { if (teams.has(k)) return w[at(k)]; const ids = k.split(","), near = names.filter((t) => t.split(",").filter((x) => ids.includes(x)).length === 4).map((t) => w[at(t)]); return near.length ? (floor + Math.max(...near)) / 2 : floor; };
    return { all, get, w: Object.fromEntries(F.map((k, i) => [k, w[i]])), strength, seen: (k) => teams.has(k), real, field };
  }

  // a, b: đội đã chấm, có thêm key, u (sức từ trận thật), cp. Trả xác suất a thắng và phần chỉ số bị trừ vì chênh lực chiến.
  function odds(a, b, m, champion) {
    const met = m.real.get(`${a.key}|${b.key}`);
    let z = sum(Object.entries(features(a, b)).map(([k, v]) => v * m.w[k])) + a.u - b.u;
    if (met) z = logit((REAL * sig(z) + met[0]) / (REAL + met[0] + met[1]));
    const r = a.cp / b.cp, cut = champion ? 0 : r < 1 ? penalty(r) : -penalty(1 / r), power = POWER * (Math.log(r) + (cut > 0 ? Math.log(1 - cut) : -Math.log(1 + cut)));
    return { p: sig(clip(z + power, 4)), cut };
  }
  const majority = (ps) => { let d = [1]; for (const p of ps) { const n = Array(d.length + 1).fill(0); d.forEach((x, i) => { n[i] += x * (1 - p); n[i + 1] += x * p; }); d = n; } return sum(d.slice(Math.floor(ps.length / 2) + 1)); };

  let ready = null; // đội của bạn đã chấm xong, giữ lại giữa các lần đổi đối thủ
  function prepare(data) {
    if (ready?.key === data.key && data.key) return ready;
    const have = owned(data.roster, data.chars, data), m = learn(data), pool = new Map();
    for (const mode of ["attack", "defense"]) for (const x of candidates(data, mode, have)) {
      const key = keyOf(x.team.map((c) => c.id));
      if (!pool.has(key)) pool.set(key, { ...grade(x.team, "attack", data, x.fixed), key, u: m.strength(key), cp: sum(x.team.map((c) => c.power)) });
    }
    const quick = [...have.values()].filter((c) => c.charge && c.share >= BUILT).map((c) => c.cs).sort((a, b) => a - b);
    return (ready = { key: data.key, m, have, pool: [...pool.values()], cs: quick[quick.length >> 1] ?? 0 });
  }
  // Đội mẫu không còn đủ người (hay gặp ở trận 4, 5 của Champion Arena): ghép từ những Nikke đã nuôi mà chưa dùng.
  function spare(data, have, used, m) {
    const worth = (c) => c.rated + 10 * Math.min(1, c.share) + 12 * gauge(c, "attack", 3) * c.fill, one = new Map();
    for (const c of have.values()) if (c.share >= BUILT && !used.has(c.code) && !(one.get(c.code)?.treasure)) one.set(c.code, c);
    const left = [...one.values()].sort((a, b) => worth(b) - worth(a)), step = (s) => left.filter((c) => c.burst === s || c.burst === "Λ").slice(0, 5), out = new Map();
    for (const a of step("I")) for (const b of step("II")) for (const c of step("III")) {
      if (new Set([a, b, c]).size < 3) continue;
      const rest = left.filter((x) => x !== a && x !== b && x !== c).slice(0, 7);
      rest.forEach((d, i) => rest.slice(i + 1).forEach((e) => { const team = [a, b, c, d, e], key = keyOf(team.map((x) => x.id)); if (!out.has(key)) out.set(key, [quick(team, "attack", data), team, key]); }));
    }
    return [...out.values()].sort((x, y) => y[0] - x[0]).slice(0, 40).map(([, team, key]) => ({ ...grade(team, "attack", data), key, u: m.strength(key), cp: sum(team.map((c) => c.power)) }));
  }
  // foes: [{ teams: [{ codes: [5 mã, đúng thứ tự P1–P5], power, quantum: số cube Quantum }] }]. Mỗi đối thủ: chọn đội không trùng Nikke sao cho khả năng thắng quá nửa số trận là cao nhất.
  function duel(data, foes, champion = false) {
    const { m, have, pool, cs } = prepare(data), byCode = new Map([...m.all.values()].map((c) => [c.code, plain(c.id)])), quantum = cubeValue(data.cubes, [QUANTUM, 15], QUANTUM) / 100;
    return foes.map(({ teams }) => {
      const them = teams.map((t) => {
        // Không biết trang bị đối thủ: coi dòng tốc độ nạp của họ ngang mức giữa của bạn.
        const team = t.codes.map((c) => m.get(byCode.get(c))).map((c) => ({ ...c, cs: c.charge && plain(c.id) !== "snow-white-heavy-arms" ? cs : 0, fill: 1 + quantum * (t.quantum ?? 0) / 5 }));
        if (!chain(team)) return null;
        const key = keyOf(team.map((c) => c.id));
        return { ...grade(team, "attack", data, true), key, u: m.strength(key), cp: t.power };
      });
      if (them.some((t) => !t)) return { bad: them.findIndex((t) => !t) };
      const lists = them.map((b) => pool.map((a) => ({ a, ...odds(a, b, m, champion) })).sort((x, y) => y.p - x.p)), top = lists.map((l) => l[0]?.p ?? 0), none = { a: null, p: 0 };
      const free = (x, used) => x.a.order.every((c) => !used.has(c.code)), codes = (pick) => new Set(pick.flatMap((x) => (x.a ? x.a.order.map((c) => c.code) : [])));
      let beam = [{ pick: [], used: new Set() }];
      them.forEach((_, j) => {
        const next = [];
        for (const s of beam) {
          let n = 0;
          for (const x of lists[j]) if (free(x, s.used)) { next.push([...s.pick, x]); if (++n === 12) break; }
          next.push([...s.pick, none]);
        }
        beam = next.map((pick) => [majority([...pick.map((x) => x.p), ...top.slice(j + 1)]), pick]).sort((a, b) => b[0] - a[0]).slice(0, 60).map(([, pick]) => ({ pick, used: codes(pick) }));
      });
      const value = (pick) => majority(pick.map((x) => x.p)) + sum(pick.map((x) => x.p)) / 1000; // hòa thì ưu tiên thắng nhiều trận hơn
      let best = null;
      for (const { pick } of beam.slice(0, 3)) {
        pick.forEach((x, j) => { if (!x.a) for (const a of spare(data, have, codes(pick), m)) { const y = { a, ...odds(a, them[j], m, champion) }; if (y.p > pick[j].p) pick[j] = y; } });
        for (let moved = true; moved;) {
          moved = false;
          for (let j = 0; j < pick.length; j++) { const used = codes(pick.filter((_, i) => i !== j)), x = lists[j].find((y) => free(y, used)); if (x && x.p > pick[j].p + 1e-9) { pick[j] = x; moved = true; } }
        }
        if (!best || value(pick) > value(best)) best = pick;
      }
      const show = (x, b) => ({ p: x.p, axes: x.a.axes, seen: m.seen(x.a.key), cut: x.cut, foeTime: b.time,
        team: x.a.order.map((c) => { const i = x.a.cast.indexOf(c); return { code: c.code, name: c.name, step: i < 0 ? "" : ["I", "II", "III"][i] }; }) });
      return { win: majority(best.map((x) => x.p)), rounds: best.map((x, j) => {
        const others = []; // vài đội khác hẳn (khác từ hai người), không xét trùng Nikke với trận khác
        for (const y of lists[j]) { if (others.length === 3) break; if ([x, ...others].every((o) => !o.a || o.a.order.filter((c) => y.a.order.some((d) => d.code === c.code)).length <= 3)) others.push(y); }
        return { best: x.a ? show(x, them[j]) : null, others: others.map((y) => show(y, them[j])) };
      }) };
    });
  }

  // Độ nổi bật của một đội, thang 10: năm người được nhắc nhiều tới đâu trong các bài arena gần đây.
  function fame(codes, buzz = {}) {
    const top = Math.max(1, ...Object.values(buzz));
    return 10 * sum(codes.map((c) => Math.sqrt((buzz[c] ?? 0) / top))) / codes.length;
  }
  // Hai danh sách mặc định, mỗi danh sách sáu đội xếp từ cao xuống thấp; đội sau khác mọi đội trước ít nhất ba người.
  // Đội nổi bật: chỉ tính đội có người dùng thật (đội mẫu, đội Champion Arena), và không kém đội tốt nhất của bạn quá BEHIND điểm.
  const BEHIND = 15;
  function lists(data, mode, list = ranked(data, mode)) {
    const all = list.slice(0, 400).map((x) => ({ ...view(x, mode, data), near: x.from === "near" })), best = Math.max(...all.map((t) => t.score)), out = {};
    for (const [key, rows] of [["score", all], ["fame", all.filter((t) => !t.near && t.score >= best - BEHIND)]]) {
      out[key] = [];
      for (const t of rows.sort((a, b) => b[key] - a[key] || b.score - a.score)) if (out[key].length < 6 && out[key].every((o) => t.team.filter((c) => o.team.some((x) => x.code === c.code)).length <= 2)) out[key].push(t);
    }
    return out;
  }

  // Mọi thứ trang PVP cần, tính một lần ở luồng nền.
  function report(data) {
    return Object.fromEntries(["attack", "defense"].map((mode) => { const list = ranked(data, mode); return [mode, { count: list.length, ...lists(data, mode, list) }]; }));
  }
  return { ranked, lists, fame, report, duel, learn, penalty, majority, owned, grade, fillTime, kit, casters, AXES, WEIGHT };
})();
if (typeof module !== "undefined") module.exports = Pvp;
