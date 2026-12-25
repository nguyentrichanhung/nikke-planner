// Xếp lượt đánh union raid (hard) từ đội do người chơi tự chọn. App không tự nghĩ ra đội. Mọi số đo là HP boss mất đi.
// Hàm thuần: dữ liệu vào, kế hoạch ra. Chạy được cả trên web lẫn trong node.
const Union = (() => {
  const HITS = 3; // mỗi người 3 lượt hard một mùa, không dùng lại nhân vật
  const LIMITS = { perBoss: 6, perGroup: 8, rounds: 8, levels: 6 };
  const GUESS = 0.8; // khi chọn, lượt chưa có đội bị trừ 20%: chỉ thay đội có thật khi hơn hẳn
  const worth = (h) => (h.by === "free" ? GUESS * h.dmg : h.dmg);
  const SPARE = 1.03, SIM = 0.4; // SIM: trọng số khởi điểm của mô phỏng, dò trên 645 lượt thật
  // Mức chuẩn khi union chưa đủ lịch sử, đo từ 645 lượt hard thật: k là số mũ của lực chiến, e là [log HP trung bình, log mô phỏng trung bình] theo hệ boss.
  const BASE = { k: 1.241, mx: 14.2883, slope: 0.596, e: { 1: [23.437, 22.078], 2: [23.577, 21.906], 3: [23.492, 22.197], 4: [23.473, 21.96], 5: [23.632, 22.67] } };
  const TYPICAL = Math.exp(BASE.mx); // lực chiến một đội điển hình: khoảng 1,6 triệu
  // HP boss hard theo level, giống hệt nhau ở cả 8 mùa đã đọc: [thường, lớn]. Mỗi level có 2 boss lớn. Từ level 4 boss không giới hạn HP.
  const HP = { 1: [99.9e9, 150.8e9], 2: [149.8e9, 226.3e9], 3: [292.445e9, 349.231e9] };
  const hpAt = (level, big) => HP[level]?.[big ? 1 : 0] ?? Infinity;
  const engine = typeof Dps !== "undefined" ? Dps : typeof require !== "undefined" ? require("./dps.js") : null;
  const sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => (a.length ? sum(a) / a.length : 0);
  const power = (team) => sum(team.map(([, combat]) => combat));
  const SIMULATE = { step: 0.4, seconds: 90, acc: 1, def: 12000 }, RECENT = 3, OLD = 0.5; // mùa cũ hơn 3 mùa gần nhất chỉ tính nửa phần; ba số này dò trên lượt thật
  const who = (name) => (name ?? "").replace(/^Rebuild /, ""); // bản Rebuild là cùng con boss
  const keyOf = (codes) => [...codes].sort((a, b) => a - b).join();

  // Tổng sát thương mô phỏng của một đội [[mã, lực chiến]] trước boss hệ e (log), có nhớ kết quả. ATK chia theo lực chiến từng người.
  // Đội có nhân vật chưa có trong bảng skill thì null.
  let recall = {}; // key giống nhau nghĩa là cùng bảng skill: dùng lại kết quả đã mô phỏng
  function theorist(skills, key) {
    if (!key || recall.key !== key) recall = { key, theory: simulator(skills) };
    return recall.theory;
  }
  function simulator(skills) {
    const memo = new Map();
    return (e, team) => {
      const mid = power(team) / team.length, parts = team.map(([c, p]) => [c, Math.round(p / mid * 10) / 10]), key = e + "|" + parts.map((x) => x.join(":")).sort().join();
      if (!memo.has(key)) {
        const units = parts.map(([c, share]) => skills?.[c] && engine.build(skills[c], { power: Math.max(0.1, share) })), r = units.every(Boolean) && units.length === 5 ? engine.simulate(units, e, SIMULATE) : null;
        memo.set(key, r?.valid ? Math.log(r.total) : null);
      }
      return memo.get(key);
    };
  }

  // Giải hệ đối xứng (ridge). Số ẩn vài trăm nên khử Gauss là đủ.
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const f = A[j][i] / A[i][i];
      if (f) { for (let k = i; k < n; k++) A[j][k] -= f * A[i][k]; b[j] -= f * b[i]; }
    }
    for (let i = n; i--;) { for (let k = i + 1; k < n; k++) b[i] -= A[i][k] * b[k]; b[i] /= A[i][i]; }
    return b;
  }

  /* log(HP boss mất) = lực chiến + hệ boss + chính con boss + mô phỏng + từng nhân vật + nhân vật × hệ + đội + người chơi.
     Mỗi phần có một lực kéo về 0: ít mẫu thì gần như không đổi. Bỏ lượt kết liễu vì sát thương bị cắt. */
  const PULL = { x: 0.07, e: 0.5, th: 0.5, c: 4, ce: 4, t: 2, p: 3, b: 4 };
  function fit(runs, theory = () => null) {
    const rows = runs.filter((r) => !r.final && r.dmg > 3e9 && r.team.length === 5 && power(r.team) > 0)
      .map((r) => { const codes = r.team.map(([c]) => c); return { season: r.season, p: r.p, e: r.e, b: r.b, codes, x: Math.log(power(r.team)), y: Math.log(r.dmg), th: theory(r.e, r.team) }; });
    if (rows.length < 10) return null;
    const mx = mean(rows.map((r) => r.x)), my = mean(rows.map((r) => r.y - r.x));
    const mid = new Map([1, 2, 3, 4, 5].map((e) => [e, mean(rows.filter((r) => r.e === e && r.th !== null).map((r) => r.th))]));
    const lift = (e, th) => (th === null || !mid.get(e) ? 0 : th - mid.get(e));
    const parts = (e, codes, th) => [["e" + e, 1, PULL.e], ["th", lift(e, th), PULL.th],
      ...codes.flatMap((c) => [["c" + c, 1, PULL.c], [`c${c}|${e}`, 1, PULL.ce]]), [`t${e}|${keyOf(codes)}`, 1, PULL.t]];
    const index = new Map(), pull = [], data = rows.map((r) => [["x", r.x - mx, PULL.x], ...parts(r.e, r.codes, r.th), ["p" + r.p, 1, PULL.p], ["b" + who(r.b), r.b ? 1 : 0, PULL.b]].map(([id, v, w]) => {
      if (!index.has(id)) { index.set(id, pull.length); pull.push(w); }
      return [index.get(id), v];
    }));
    const n = pull.length, A = Array.from({ length: n }, (_, i) => { const row = new Float64Array(n); row[i] = pull[i]; return row; }), b = new Float64Array(n);
    const recent = Math.max(...rows.map((r) => r.season)) - RECENT;
    data.forEach((f, i) => { const say = rows[i].season > recent ? 1 : OLD; for (const [j, v] of f) { b[j] += say * v * (rows[i].y - rows[i].x - my - SIM * lift(rows[i].e, rows[i].th)); for (const [k, u] of f) A[j][k] += say * v * u; } });
    const w = solve(A, b), at = (id) => (index.has(id) ? w[index.get(id)] : 0), k = 1 + at("x");
    const boss = (b) => at("b" + who(b)), member = (p, combat) => k * (Math.log(combat) - mx) + at("p" + p);
    const part = (e, team, b) => { const th = theory(e, team); return my + mx + SIM * lift(e, th) + sum(parts(e, team.map(([c]) => c), th).map(([id, v]) => v * at(id))) + boss(b); };
    const guess = (p, e, team, b) => Math.exp(part(e, team, b) + member(p, power(team)));
    const known = new Set(rows.map((r) => r.e + "|" + keyOf(r.codes)));
    return { guess, part, member, blank: (e, b) => my + mx + at("e" + e) + boss(b), known: (e, codes) => known.has(e + "|" + keyOf(codes)), k, count: rows.length };
  }
  // Chưa đủ lịch sử: dùng mức chuẩn. blank(e) là một đội trung bình trước boss hệ e.
  function standard(theory = () => null) {
    const blank = (e) => BASE.e[e][0], member = (p, combat) => BASE.k * (Math.log(combat) - BASE.mx);
    const part = (e, team) => { const th = theory(e, team); return blank(e) + (th === null ? 0 : BASE.slope * (th - BASE.e[e][1])); };
    return { guess: (p, e, team) => Math.exp(part(e, team) + member(p, power(team))), part, member, blank, known: () => false, k: BASE.k, count: 0 };
  }

  // Lực chiến từng nhân vật: đọc từ hồ sơ; hồ sơ riêng tư thì lấy lần ra trận gần nhất.
  function roster(member, runs) {
    if (member.chars) return new Map(Object.entries(member.chars).map(([c, v]) => [Number(c), v]));
    const seen = new Map();
    for (const r of runs) if (r.p === member.id) for (const [c, v] of r.team) seen.set(c, v);
    return seen;
  }

  // Các đội một người có thể đánh: đội bạn lưu, và đội chính người đó từng dùng trước boss cùng hệ.
  function options(model, bosses, saved, past, member, chars, used, boost) {
    const out = [];
    for (const { e, name } of bosses) {
      const seen = new Set();
      let rest = [];
      for (const [by, list] of [["saved", saved], ["own", past]]) for (const t of list) {
        const key = keyOf(t.codes);
        if (t.e !== e || seen.has(key) || !t.codes.every((c) => chars.get(c) > 0 && !used.has(c))) continue;
        seen.add(key);
        const team = t.codes.map((c) => [c, chars.get(c)]);
        rest.push({ e, by, team, codes: t.codes, power: power(team), dmg: model.guess(member.id, e, team, name) * (boost.get(e) ?? 1) });
      }
      rest.sort((a, b) => b.dmg - a.dmg);
      // Đội mạnh thường chung người hỗ trợ: lấy vài đội đầu, rồi vài đội không đụng ai với đội đầu, để đủ 3 lượt.
      for (let n = 0; n < HITS && rest.length; n++) {
        const top = rest[0];
        out.push(...rest.slice(0, LIMITS.perBoss / HITS));
        rest = rest.filter((t) => !t.codes.some((c) => top.codes.includes(c)));
      }
    }
    return out;
  }

  // Lượt chưa có đội: ước theo chỉ số của từng nhóm 5 Nikke mạnh nhất còn lại, người đó tự chọn đội.
  // Hồ sơ riêng tư không đủ nhân vật thì suy từ sync, theo quan hệ sync và lực chiến của những người còn lại trong union.
  function strength(members, rosters, past) {
    const groups = (chars, skip) => { const v = [...chars].filter(([c, p]) => p > 0 && !skip.has(c)).map(([, p]) => p).sort((a, b) => b - a); return [0, 1, 2].map((n) => (v.length >= n * 5 + 5 ? sum(v.slice(n * 5, n * 5 + 5)) : 0)); };
    const open = members.filter((m) => m.chars), none = new Set(), base = new Map(open.map((m) => [m.id, groups(rosters.get(m.id), none)]));
    // Đội thật không lấy trọn 5 người mạnh nhất: đo xem thường bằng bao nhiêu phần.
    const share = open.flatMap((m) => past.get(m.id).map((t) => { const chars = rosters.get(m.id); return t.codes.every((c) => chars.get(c) > 0) && base.get(m.id)[0] ? sum(t.codes.map((c) => chars.get(c))) / base.get(m.id)[0] : 0; })).filter(Boolean).sort((a, b) => a - b);
    const ratio = Math.min(1, share[share.length >> 1] ?? 0.9);
    const bySync = [0, 1, 2].map((n) => {
      const pts = open.filter((m) => m.sync > 0 && base.get(m.id)[n]).map((m) => [Math.log(m.sync), Math.log(base.get(m.id)[n])]);
      if (pts.length < 3) return () => 0;
      const x = mean(pts.map((p) => p[0])), y = mean(pts.map((p) => p[1])), v = sum(pts.map((p) => (p[0] - x) ** 2)), slope = v > 1e-9 ? sum(pts.map((p) => (p[0] - x) * (p[1] - y))) / v : 0;
      return (sync) => (sync > 0 ? Math.exp(y + slope * (Math.log(sync) - x)) : 0);
    });
    return (m, skip, from) => groups(rosters.get(m.id), skip).map((v, n) => ratio * (v || (m.chars ? 0 : bySync[Math.min(2, n + from)](m.sync))));
  }

  // Mọi cách chọn tối đa `hits` đội không trùng nhân vật, kể cả không chọn đội nào.
  function choices(opts, hits) {
    const clash = opts.map((a) => opts.map((b) => a.codes.some((c) => b.codes.includes(c))));
    let level = [[]];
    const sets = [[]];
    for (let n = 0; n < hits && level.length; n++) {
      level = level.flatMap((set) => opts.flatMap((_, j) => ((!set.length || j > set.at(-1)) && set.every((i) => !clash[i][j]) ? [[...set, j]] : [])));
      sets.push(...level);
    }
    return sets;
  }

  // Lấp HP một boss bằng nhóm lượt có tổng nhỏ nhất mà vẫn đủ hạ (quy hoạch động, bước 0,05 tỷ). pool xếp giảm dần.
  function fill(hp, pool) {
    if (hp <= 0) return { hits: [], left: 0 };
    let use = pool.map((_, i) => i);
    if (sum(pool.map((h) => h.dmg)) >= hp) {
      const unit = 5e7, size = pool.map((h) => Math.floor(h.dmg / unit));
      const need = Math.min(Math.ceil(hp * SPARE / unit), sum(size)); // nhắm dư một chút vì dự đoán có sai số
      const top = need + Math.max(...size), last = new Int32Array(top + 1).fill(-1); // last[s]: lượt cuối của nhóm có tổng s
      size.forEach((w, i) => { for (let s = top; s >= w; s--) if (last[s] < 0 && (s === w || last[s - w] >= 0) && w) last[s] = i; });
      let s = need;
      while (s <= top && last[s] < 0) s++;
      if (s <= top) for (use = []; s > 0; s -= size[last[s]]) use.unshift(last[s]);
    }
    use.sort((a, b) => a - b); // lượt nhỏ nhất đánh cuối; boss chết mà vẫn còn lượt thì trả lượt đó về
    while (use.length > 1 && sum(use.slice(0, -1).map((i) => pool[i].dmg)) >= hp) use.pop();
    const hits = use.map((i) => { hp -= pool[i].dmg; return { ...pool[i], kill: hp <= 0, left: Math.max(0, hp) }; });
    for (const i of use.toReversed()) pool.splice(i, 1);
    return { hits, left: Math.max(0, hp) };
  }

  function schedule(bosses, level, picked) {
    const pools = new Map(bosses.map((b) => [b.e, picked.filter((h) => h.e === b.e).sort((a, b) => b.dmg - a.dmg)]));
    const levels = [];
    let total = 0;
    for (let l = level; ; l++) {
      const row = bosses.map((b) => {
        const hp = l === level ? b.hp : hpAt(l, b.big);
        const { hits, left } = fill(hp, pools.get(b.e));
        total += Math.min(hp, sum(hits.map((h) => h.dmg)));
        return { e: b.e, name: b.name, hp, hits, left };
      });
      if (row.some((b) => b.hits.length)) levels.push({ level: l, bosses: row });
      if (row.some((b) => b.left > 0)) break; // còn boss sống thì chưa mở level sau
    }
    return { levels, total, reserve: [...pools.values()].flat() };
  }

  /* members: [{id, name, sync, chars: {mã: lực chiến} | null}]
     runs:    lượt hard các mùa, cũ → mới: [{season, p, e, dmg, final, team: [[mã, lực chiến]]}]
     now:     {season, level, bosses: [{e, name, hp, big}]}; lượt của mùa này nằm trong runs
     saved:   đội người chơi tự dựng [{p: mã thành viên, e, codes}] */
  function plan({ members, runs, now, skills, saved = [], book }) {
    now = { ...now, bosses: now.bosses.map((b) => ({ ...b, hp: b.hp ?? hpAt(now.level, b.big) })) }; // chưa có mùa thì boss đầy máu
    const theory = theorist(skills, book), model = fit(runs.filter((r) => r.season !== now.season), theory) ?? fit(runs, theory) ?? standard(theory);
    const current = runs.filter((r) => r.season === now.season), elements = now.bosses.map((b) => b.e);
    // Lượt đã đánh mùa này cho biết boss đang dễ hay khó hơn dự đoán.
    const boost = new Map(elements.map((e) => {
      const off = current.filter((r) => r.e === e && !r.final && r.dmg > 3e9 && power(r.team) > 0).map((r) => Math.log(r.dmg / model.guess(r.p, e, r.team, r.b)));
      return [e, Math.exp(sum(off) / (off.length + 2))];
    }));
    const rosters = new Map(members.map((m) => [m.id, roster(m, runs)])), past = new Map(members.map((m) => [m.id, []]));
    for (const r of runs) if (r.team.length === 5 && r.season >= now.season - RECENT) past.get(r.p)?.push({ e: r.e, codes: r.team.map(([c]) => c) });
    const guessPower = strength(members, rosters, past);
    const people = members.map((m) => {
      const mine = current.filter((r) => r.p === m.id), used = new Set(mine.flatMap((r) => r.team.map(([c]) => c)));
      const left = Math.max(0, HITS - mine.length), opts = options(model, now.bosses, saved.filter((t) => t.p === m.id), past.get(m.id), m, rosters.get(m.id), used, boost), all = [], groups = new Map();
      // Lượt không dùng đội có thật thì ước theo 5 Nikke mạnh nhất còn lại.
      for (const set of left ? choices(opts, left) : []) {
        const spare = left - set.length ? guessPower(m, new Set([...used, ...set.flatMap((i) => opts[i].codes)]), mine.length + set.length) : [];
        let grown = [set.map((i) => opts[i])];
        for (const p of spare.slice(0, left - set.length)) if (p > 0) grown = grown.flatMap((g) => now.bosses.map(({ e, name }) => [...g, { e, by: "free", team: [], codes: [], power: p, dmg: Math.exp(model.blank(e, name) + model.member(m.id, p)) * (boost.get(e) ?? 1) }]));
        for (const g of grown) if (g.length) all.push([sum(g.map(worth)), g, set.length]);
      }
      // Dùng nhiều đội có thật nhất; bớt một đội có thật chỉ khi chính người đó lấy được nhiều HP hơn hẳn.
      const most = all.reduce((a, x) => Math.max(a, x[2]), 0), bar = all.reduce((a, x) => (x[2] === most ? Math.max(a, x[0]) : a), 0);
      for (const x of all) if (x[2] === most || x[0] > bar) { const key = x[1].map((h) => h.e).sort().join(); groups.has(key) || groups.set(key, []); groups.get(key).push(x); }
      // Cùng đánh những boss như nhau thì chỉ giữ vài cách mạnh nhất, để leo dốc nhanh.
      return { left, m, sets: [...groups.values()].flatMap((l) => l.sort((a, b) => b[0] - a[0]).slice(0, LIMITS.perGroup).map(([, g]) => g)) };
    });
    // Leo dốc: lần lượt đổi lựa chọn của từng người tới khi tổng sát thương có ích của cả union hết tăng.
    const need = now.bosses.map((b) => Array.from({ length: LIMITS.levels }, (_, i) => (i ? hpAt(now.level + i, b.big) : b.hp)));
    const value = (dealt) => {
      let v = 0, open = 1;
      const rest = dealt.map((d) => d * 0.97); // chừa phần thừa ở lượt kết liễu
      for (let l = 0; l < LIMITS.levels; l++) {
        let done = true;
        rest.forEach((d, n) => { const a = Math.min(d, need[n][l]); v += a * open; rest[n] -= a; if (a < need[n][l]) done = false; });
        if (!done) open *= 0.3; // level trước chưa xong thì sát thương ở level sau chưa dùng được
      }
      return v;
    };
    const index = new Map(elements.map((e, n) => [e, n])), dealt = elements.map(() => 0);
    for (const p of people) p.gain = p.sets.map((set) => set.reduce((g, h) => { g[index.get(h.e)] += worth(h); return g; }, elements.map(() => 0)));
    const move = (g, sign) => g?.forEach((d, n) => { dealt[n] += sign * d; });
    for (let round = 0, changed = true; changed && round < LIMITS.rounds; round++) {
      changed = false;
      for (const p of people) {
        move(p.gain[p.pick], -1);
        let top = p.pick, topValue = p.pick === undefined ? -1 : value(dealt.map((d, n) => d + p.gain[p.pick][n])) * (1 + 1e-9);
        p.gain.forEach((g, i) => { const v = value(dealt.map((d, n) => d + g[n])); if (v > topValue) { topValue = v; top = i; } });
        if (top !== p.pick) { p.pick = top; changed = true; }
        move(p.gain[p.pick], 1);
      }
    }
    const picked = people.flatMap(({ m, sets, pick }) => (sets[pick] ?? []).map((h) => ({ ...h, id: m.id, member: m.name, sync: m.sync, private: !m.chars })));
    const best = schedule(now.bosses, now.level, picked);
    return { ...best, short: people.filter((p) => (p.sets[p.pick]?.length ?? 0) < p.left).map((p) => ({ member: p.m.name, left: p.left, found: p.sets[p.pick]?.length ?? 0 })),
      hitsLeft: sum(people.map((p) => p.left)), basis: model.count, season: now.season };
  }

  // Sát thương (HP boss mất đi) của từng đội người chơi tự dựng: [{e, b: tên boss, team: [[mã, lực chiến]]}]. key để lần sau cùng dữ liệu thì khỏi học lại.
  let kept = {};
  function estimate({ teams, runs = [], skills, me = "", key, book }) {
    if (!key || kept.key !== key) { const theory = theorist(skills, book); kept = { key, theory, model: fit(runs, theory) ?? standard(theory) }; }
    const { theory, model } = kept;
    return { count: model.count, teams: teams.map(({ e, b, team }) => ({ known: model.known(e, team.map(([c]) => c)), dmg: power(team) > 0 && theory(e, team) !== null ? model.guess(me, e, team, b) : null })) };
  }
  return { plan, estimate, fit, fill, roster, hpAt, TYPICAL, HITS };
})();
if (typeof module !== "undefined") module.exports = Union;
