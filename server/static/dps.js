// Ước tính DPS của đội từ mô tả skill chính thức. Hàm thuần, chạy được trên web lẫn trong node.
// Công thức: ATK × (1 + chí mạng + lõi + full burst + tầm) × khắc hệ × tụ lực × (1 + tăng sát thương) × (1 + địch nhận thêm).
// Cùng loại thì cộng, khác loại thì nhân. Mô phỏng cả trận theo thời gian; khắc hệ chỉ là một hệ số nhân, không phải điều kiện.
const Dps = (() => {
  const WEAK = { 1: 2, 2: 4, 3: 1, 4: 5, 5: 3 }; // hệ boss → hệ khắc nó
  const EL = { Fire: 1, Water: 2, Wind: 3, Electronic: 4, Electric: 4, Iron: 5 };
  const FB = 10; // full burst kéo dài 10 giây
  const CORE = { SR: 0.8, RL: 0.5, MG: 0.8, AR: 0.5, SMG: 0.25, SG: 0.25 }, RANGE = 0.5; // boss trung bình: lõi lộ một phần thời gian
  const ACC = { SG: 0.9, SMG: 0.8 }; // phần đạn trúng boss của súng tản, theo hệ số dildoro công bố
  // Súng chỉ được cộng tầm khi boss đứng trong khoảng (m) này: đúng bonusrange chính thức của từng loại súng. RL không bao giờ được cộng.
  const REACH = { SG: [0, 25], SMG: [15, 35], AR: [25, 45], MG: [35, 55], SR: [45, 100], RL: [0, 0] };
  // Bảng game chỉ ghi boss đứng gần, giữa hay xa. ponytail: quy ra mét là ước lượng; sửa ở đây khi có số đo.
  const BAND = { close: [15, 30], mid: [25, 45], far: [40, 60] };
  const reachOf = (gun, band) => { const [a, b] = BAND[band], [x, y] = REACH[gun]; return Math.max(0, Math.min(b, y) - Math.max(a, x)) / (b - a); };
  const COOL = 20; // skill chủ động 1/2: kho dữ liệu không ghi hồi chiêu, lấy mức thường gặp
  const num = (s) => Number(s);

  const STATS = [ // [khóa, mẫu tên]; thứ tự quan trọng: tên dài trước
    ["elem", /elemental advantage (?:attack )?damage|(?:superior|favored) code damage/], ["taken", /damage taken/], ["cdr", /cooldown of burst skill/],
    ["critDmg", /critical damage/], ["crit", /critical rate/], ["pierce", /pierce damage/], ["trueD", /true damage/], ["dot", /sustained damage/], ["shared", /distributed damage/],
    ["seq", /sequential attack damage/], ["boom", /projectile explosion damage/], ["stick", /projectile attachment damage/], ["parts", /damage to parts/], ["skip", /damage to|shield|max hp|hit rate|explosion radius|healing/],
    ["core", /core damage|damage dealt when attacking core/], ["charge", /charge damage/], ["cs", /charge speed/], ["reload", /reload(?:ing)? speed/], ["ammo", /max ammunition capacity/],
    ["rate", /attack speed/], ["normal", /normal attack damage/], ["dmg", /attack damage|damage dealt/], ["gauge", /burst gauge filling speed/], ["atk", /\batk\b/]];

  function trigger(raw, burstText, text = "", deep = 0) {
    const t = raw.toLowerCase(), named = raw.match(/[A-Z][\w'.]*(?: (?:of |the )?[A-Z][\w'.]*)+/g)?.filter((n) => !/Burst|Charge|Activates|Code/.test(n)) ?? [];
    for (const w of raw.match(/\b[A-Z][a-z]{3,}\b/g) ?? []) if (text.includes(w + ":")) named.push(w); // trạng thái tên một chữ, ví dụ Marcato của Julia
    let m;
    if (named.some((n) => burstText.includes(n))) return { on: "burst" }; // "khi Red Wolf có hiệu lực": trạng thái do chiêu cuối tạo ra
    if (/takes effect|state|stacks|lands/.test(t) && !/\d+ normal attack|\d+ full charge/.test(t) && deep < 2) { // trạng thái có tên: lần về điều kiện tạo ra nó
      const from = named.flatMap((n) => text.split("■").filter((b) => b.includes(n + ":") && !b.slice(0, b.indexOf("\n")).includes(n))
        .map((b) => ({ how: b.match(/Activates? ([^.■]*(?:\.\d[^.■]*)*)/)?.[1], cap: num(b.match(/up to (\d+) times/)?.[1] ?? 1) }))).filter((b) => b.how && b.how !== raw)
        .map((b) => ({ ...trigger(b.how, "", text, deep + 1), cap: b.cap })).sort((a, b) => (b.n ?? 0) - (a.n ?? 0))[0];
      if (from) return /max stacks/.test(t) && from.n ? { ...from, n: from.n * from.cap } : from;
      if (/max stacks/.test(t)) return { on: "rare" };
    }
    if (/chance|attacked|falls below|incapacitated|destroy|recover|heal|shield|cover/.test(t)) return { on: "rare" };
    if (/full burst ends|after full burst/.test(t)) return { on: "end" };
    if (/(?:only|when|while)? ?during full burst|in full burst/.test(t) && !/attack/.test(t)) return { on: "during" };
    if (/full burst|burst stage/.test(t) && !/attacks?\b/.test(t)) return { on: "fb" };
    if (/burst skill/.test(t)) return { on: "burst" };
    if ((m = t.match(/every ([\d.]+) sec/))) return { on: "every", s: num(m[1]) };
    if (/last bullet|last round/.test(t)) return { on: "mag" };
    if ((m = t.match(/([\d.]+) pellets/))) return { on: "pellet", n: num(m[1]) };
    if (/attack|full charge|hitting|landing|firing|critical hit/.test(t)) return { on: "shot", n: Math.max(1, num(t.match(/(?<![\d.])(\d+)(?![\d.])(?! sec|%)/)?.[1] ?? 1)), only: /critical/.test(t) ? "crit" : /core/.test(t) ? "core" : "" };
    if (/battle|appear|above|only|formation|if /.test(t)) return { on: "always" };
    return { on: "rare" };
  }

  // Một nhân vật: vũ khí + danh sách hiệu ứng. raw = {code, el, cls, step, cd, atk, gun, skills: [3 đoạn mô tả ở skill 10]}
  function parse(raw) {
    const fx = [];
    raw.skills.forEach((text, slot) => {
      let prev = null; // khối "Affects the same target" ăn theo điều kiện của khối ngay trước
      const forms = slot === 2 ? Math.max(1, (text.match(/■ Activates if this unit is in the/g) ?? []).length) : 1; // các dạng loại trừ nhau: chia đều
      for (const block of text.split("■").slice(1)) {
        let on = /^\s*Affects the same/.test(block) && prev ? prev : slot === 2 ? { on: "burst" } : { on: "cool" }, to = "affects self", every = 0;
        const before = text.slice(0, text.indexOf(block)).match(/When used in Burst Stage (\d)/g)?.at(-1);
        let role = before ? num(before.at(-1)) : 0;
        for (const line of block.split("\n").map((l) => l.trim()).filter(Boolean)) {
          const act = line.match(/(?:Activates?|Only activates|Attacks when) ([^.■]*(?:\.\d[^.■]*)*)/), aim = line.match(/Affects? ([^.■:]*)/);
          if (act && !/^\d+ times?/.test(act[1])) {
            on = slot === 2 && /state|stacks/.test(act[1]) ? { on: "burst", share: /this unit is in the/.test(act[1]) ? 1 / forms : 1 } : trigger(act[1], slot === 2 ? "" : raw.skills[2], raw.skills.join("\n"));
            const assist = raw.skills.join().match(/([A-Z]\w+ [A-Z]\w+): Changes to Burst Stage 1/)?.[1];
            if (assist && act[1].includes(assist)) role = /not in/.test(act[1]) ? 3 : 1;
          }
          if (aim) to = aim[1].toLowerCase();
          if (/specific timing/.test(to)) on = { on: "every", s: 2 }; // xích của Mihara: 10 đòn mỗi vòng burst
          prev = on;
          const rec = line.match(/(?:recurring interval|attack interval): ([\d.]+) sec/i);
          if (rec) { every = num(rec[1]); for (const f of fx) if (f.slot === slot && f.block === block && f.hit) f.when = { on: f.when.on === "burst" ? "burstEvery" : "every", s: every }; continue; }
          const secs = num(line.match(/(?:for|over|lasts for|duration:) ([\d.]+) sec/i)?.[1] ?? 0), rounds = num(line.match(/for ([\d.]+) round/)?.[1] ?? 0);
          const stacks = num(line.match(/stacks? up to ([\d.]+)/i)?.[1] ?? 1), low = line.toLowerCase();
          if (/once per battle/i.test(line)) continue;
          const base = { slot, block, role, when: on, to, secs, rounds, stacks, back: /back row/.test(block) };
          const hit = line.match(/([\d.]+)% (?:of )?(?:the )?(?:skill user's |caster's )?final ATK/i);
          if (/destructible projectile/.test(to)) continue;
          if (hit && /deals|damage/i.test(line)) {
            const times = num(line.match(/(?:sequentially (?:for )?|Activates )([\d.]+) times?/)?.[1] ?? (/based on the amount of ammo/.test(low + block) ? block.match(/based on the amount of ammo/) && text.match(/Max ammo[^:]*: (\d+)/)?.[1] : 1) ?? 1), tick = low.match(/every ([\d.]+ )?sec/);
            const kind = /sustained/.test(low) ? "dot" : /distributed/.test(low) ? "shared" : /true/.test(low) ? "trueD" : /explosion/.test(low) ? "boom" : /attachment/.test(low) ? "stick" : /sequential/.test(low) ? "seq" : "";
            const per = tick ? num(tick[1] ?? 1) || 1 : 0, one = num(hit[1]) / 100 * (on.share ?? 1), amount = one * times > 60 ? one : one * times;
            // Sát thương theo giây: đánh thêm chỉ làm mới và cộng tầng, không tính lại từ đầu mỗi phát.
            if (per) fx.push({ ...base, tick: amount / per * (/mirrors the stack count/i.test(block) ? 10 : 1), kind });
            else if (/^damage: /.test(low) && /changes the weapon/i.test(block)) fx.push({ ...base, swap: amount, full: num(block.match(/Full Charge Damage: ([\d.]+)%/)?.[1] ?? 0) / 100, charge: num(block.match(/Charge Time: (?:Fixed at )?([\d.]+)/i)?.[1] ?? 0) });
            else fx.push({ ...base, hit: amount, kind, additional: /additional|true/.test(low) });
            continue;
          }
          const m = low.match(/([a-z][a-z' ]*?)\s*(▲|▼)\s*([\d.]+)\s*(%|sec|round)?/);
          if (!m) {
            const conv = line.match(/Elemental Advantage damage against (\w+) Code/i);
            if (conv) fx.push({ ...base, conv: EL[conv[1]] });
            continue;
          }
          const key = STATS.find(([, re]) => re.test(m[1]))?.[0];
          if (!key || key === "skip") continue;
          const enemy = /enem|target|rapture/.test(to), sign = m[2] === "▲" ? 1 : -1;
          if (enemy && key !== "taken") continue;
          if (!enemy && key === "taken") continue;
          const value = m[4] === "%" ? sign * num(m[3]) / 100 : num(m[3]);
          fx.push({ ...base, key, value, flat: /(?:caster|skill user)'s atk/.test(low), hp: key === "atk" && /max hp/.test(low), abs: m[4] !== "%" });
        }
      }
    });
    // Trạng thái chỉ trao cho người đứng cạnh (Flora): skill nào nhắm "ai đang có trạng thái đó" cũng chỉ tới người đứng cạnh.
    const near = raw.skills.join("\n").split("■").filter((b) => /adjacent all/.test(b)).map((b) => b.match(/^([A-Z][\w ]+):/m)?.[1].toLowerCase()).filter(Boolean);
    for (const f of fx) { delete f.block; f.aim = aimAt(f.to); if (near.some((n) => f.to.includes(n + " state"))) f.aim.side = [-1, 0, 1]; }
    const own = fx.find((f) => f.key === "cdr" && f.slot < 2 && !/all/.test(f.to) && f.when.on === "always" && !f.secs);
    const assist = /Changes to Burst Stage 1/.test(raw.skills.join()); // Rapi: Red Hood: thành bậc 1 khi đội không có ai bậc 1
    return { ...raw, cd: raw.cd - (own?.value ?? 0), assist, fx };
  }

  /* Mức nuôi thật của một Nikke. mine = {skills: [3 level], options: [mã dòng trang bị], treasure, power, cube: [mã, level]}.
     Số liệu gốc của mọi skill tăng gần như thẳng theo level: level 1 bằng 59,1% level 10. */
  const skillAt = (lv) => 0.591 + 0.04544 * (Math.min(10, Math.max(1, lv || 1)) - 1);
  const GEAR = { 5: ["elem", 0.0954, 0.2916], 6: ["hit", 0.0477, 0.1463], 7: ["ammo", 0.2784, 0.8537], 8: ["atk", 0.0477, 0.1463], 9: ["charge", 0.0477, 0.1463], 10: ["cs", 0.0198, 0.0609], 11: ["crit", 0.023, 0.0707], 12: ["critDmg", 0.0664, 0.2036] };
  const parsed = new WeakMap(), once = (raw, key, make) => { const all = parsed.get(raw) ?? {}; parsed.set(raw, all); return (all[key] ??= make()); };
  function build(raw, mine = {}, cubes = {}) {
    const bare = raw.treasure && mine.treasure === false && raw.plain, base = once(raw, bare ? "plain" : "full", () => parse(bare ? { ...raw, skills: raw.plain } : raw)), add = {};
    const plus = (key, v) => { add[key] = (add[key] ?? 0) + v; };
    for (const id of mine.options ?? []) { const g = GEAR[Math.floor(id / 100) % 100]; if (g) plus(g[0], g[1] + (id % 100 - 1) * (g[2] - g[1]) / 14); }
    if (mine.options?.length) plus("elem", -1); // đã biết dòng trang bị thật: bỏ mức chuẩn 100% khắc hệ
    const [tid, lv] = mine.cube ?? [];
    for (const text of cubes[tid]?.levels[lv - 1] ?? []) {
      const m = text.toLowerCase().match(/([a-z][a-z' ]*?)\s*(▲|▼)\s*([\d.]+)\s*(%?)/), key = m && (/reloads/.test(m[1]) ? "refill" : /hit rate/.test(m[1]) ? "hit" : STATS.find(([, re]) => re.test(m[1]))?.[0]);
      if (key && key !== "skip" && key !== "taken") plus(key, m[4] ? num(m[3]) / 100 : num(m[3]) / num(text.match(/firing (\d+)/)?.[1] ?? 10));
    }
    const fx = mine.skills?.some((x) => x < 10) ? base.fx.map((f) => { const k = skillAt(mine.skills[f.slot]), g = { ...f }; for (const n of ["value", "hit", "tick", "swap"]) if (g[n] && !(n === "value" && f.abs)) g[n] *= k; return g; }) : base.fx;
    return { ...base, fx, add, force: mine.power };
  }

  const BLANK = { atk: 0, crit: 0.15, critDmg: 0.5, elem: 0, dmg: 0, taken: 0, core: 1, charge: 0, cs: 0, reload: 0, ammo: 0, ammoAbs: 0, rate: 0, normal: 0, pierce: 0, trueD: 0, dot: 0, shared: 0, seq: 0, boom: 0, stick: 0, parts: 0, gauge: 0, hit: 0, refill: 0, none: 0 };
  const NAMES = Object.keys(BLANK), AT = Object.fromEntries(NAMES.map((k, i) => [k, i])), START = Float64Array.from(Object.values(BLANK)); // chỉ số để trong mảng số cho nhanh
  const DEFAULT = { gear: 1, core: 1, seconds: 180, step: 0.2, band: null, place: false, parts: false, def: 0, acc: 0, hand: -1 }; // band: boss đứng gần/giữa/xa; place: tính theo đúng ô đứng // hand: vị trí người được điều khiển tay, -1 là tự động // gear: tổng dòng "sát thương hệ" trên trang bị (100%); core: hệ số độ dễ bắn trúng lõi. Hai số này dò trên 645 lượt raid thật.

  const WORD = { attacker: "Attacker", defender: "Defender", supporter: "Supporter" }, GUNS = [["shotgun", "SG"], ["submachine", "SMG"], ["machine gun", "MG"], ["rocket", "RL"], ["sniper", "SR"], ["rifle", "AR"]];
  function aimAt(t) {
    const code = Object.keys(EL).find((e) => t.includes(e.toLowerCase() + " code")), cls = Object.keys(WORD).find((w) => t.includes(w)), step = t.match(/burst (\d|i+)/), n = num(t.match(/(\d+) (?:ally|allies)|allies.*?(\d+)/)?.[1] ?? 0);
    return { enemy: /enem|target|rapture/.test(t), all: /all|allies|ally/.test(t), except: /except/.test(t), code: code && EL[code], cls: cls && WORD[cls], gun: GUNS.find(([w]) => t.includes(w))?.[1],
      step: step && (num(step[1]) || step[1].length), n: n < 5 ? n : 0, lowest: /lowest/.test(t), self: /self and/.test(t),
      side: /adjacent all/.test(t) ? [-1, 0, 1] : /ally to the right/.test(t) ? [1] : null, left: /leftmost/.test(t) };
  }
  function reaches(f, from, to, team, role, place) {
    const a = f.aim, at = team.indexOf(from);
    if (place && f.back && at % 2 === 0) return false; // ô 2 và 4 là hàng sau
    if (place && a.side) return a.side.includes(team.indexOf(to) - at);
    if (a.enemy) return f.key === "taken";
    if (!a.all) return from === to;
    if ((a.except && from === to) || (a.code && to.el !== a.code) || (a.cls && to.cls !== a.cls) || (a.gun && to.gun.type !== a.gun) || (a.step && role.get(to) !== a.step)) return false;
    if (place && a.left) return team.filter((c) => (!a.code || c.el === a.code) && (!a.gun || c.gun.type === a.gun)).slice(0, a.n || 1).includes(to);
    if (a.n) return team.filter((c) => !a.except || c !== from).toSorted((x, y) => (a.lowest ? x.atk - y.atk : y.atk - x.atk)).slice(0, a.n).includes(to) || (a.self && from === to);
    return true;
  }
  /* Mô phỏng một trận theo bước 0,2 giây: bắn, thay đạn, đầy thanh burst, bung bậc 1 → 2 → 3, full burst 10 giây, buff cộng tầng và hết hạn.
     team: 5 nhân vật đã parse; boss: hệ 1–5. Sát thương ở mức nuôi bằng nhau, nên chỉ dùng để so đội với đội. */
  function simulate(team, boss, options) {
    const o = { ...DEFAULT, ...options }, dt = o.step, steps = Math.round(o.seconds / dt);
    const role = new Map(team.map((c) => [c, c.step])), has = (s) => [...role.values()].includes(s);
    for (const c of team) if (c.assist && !has(1)) role.set(c, 1);
    for (const c of team) if (c.step === 0) role.set(c, [1, 2, 3].find((s) => !has(s)) ?? 3); // Red Hood: burst được ở mọi bậc
    // Có lực chiến từng người thì chia ATK theo lực chiến, giữ nguyên trung bình của đội.
    const force = team.every((c) => c.force > 0) ? team.reduce((a, c) => a + c.force, 0) / team.length : 0;
    const units = team.map((c, i) => ({ c, i, role: role.get(c), s: START.map((v, k) => v + (c.add?.[NAMES[k]] ?? 0)), atk: c.atk * (force ? c.force / force : 1),
      reach: c.gun.type === "RL" ? 0 : BAND[o.band] ? reachOf(c.gun.type, o.band) : RANGE, strong: c.el === WEAK[boss] || c.fx.some((f) => f.conv === boss), cd: 0, last: -99,
      ammo: Math.round(c.gun.ammo * (1 + (c.add?.ammo ?? 0))), reload: 0, spin: c.gun.rpm / 60, swap: null, gun: 0, skill: 0, casts: 0 }));
    const valid = [1, 2, 3].every((s) => units.some((u) => u.role === s)), log = [];
    const live = []; // buff và sát thương duy trì đang chạy
    const fxs = units.flatMap((u) => u.c.fx.filter((f) => (!f.role || f.role === u.role) && !f.conv).map((f) => ({
      f, u, kind: AT[f.kind || "none"], slot: AT[f.abs && f.key === "ammo" ? "ammoAbs" : f.key], count: 0, next: 0, until: -1, on: f.when.on,
      marks: f.key ? units.filter((v) => reaches(f, u.c, v.c, team, role, o.place)).map((v) => ({ u: v, n: 0, v: f.flat || f.hp ? f.value * (f.hp ? u.c.hp * u.atk / u.c.atk : u.atk) / v.atk : f.value })) : [{ u, n: 0, v: 0 }] })));
    const by = (on) => fxs.filter((x) => x.on === on), on = Object.fromEntries(["always", "cool", "during", "fb", "end", "burst", "shot", "pellet", "every", "burstEvery", "mag"].map((k) => [k, by(k)]));
    for (const u of units) for (const k of ["shot", "pellet", "mag"]) u[k] = on[k].filter((x) => x.u === u);
    let t = 0, gauge = 0, stage = 0, wait = 0, full = -1, fulls = 0;

    const hurt = (u, amount, core = 0, range = 0, kind = AT.none, burst = true) => amount * Math.max(0.05 * u.atk, u.atk * (1 + u.s[AT.atk]) - o.def) * (1 + Math.min(1, u.s[AT.crit]) * u.s[AT.critDmg] + core * u.s[AT.core] + (full > 0 && burst ? 0.5 : 0) + range * 0.3) *
      (u.strong ? 1.1 + o.gear + u.s[AT.elem] : 1) * (1 + u.s[AT.dmg] + u.s[kind]) * (1 + u.s[AT.taken]);
    const pace = (u) => { // số phát mỗi giây lúc này
      const g = u.c.gun, w = u.swap;
      if (w?.charge) return 1 / (w.charge * (1 - Math.min(0.9, u.s[AT.cs])) + (u.i === o.hand ? 0 : 0.2));
      if (g.charge > 0) return Math.min(g.rpm > 60 ? g.rpm / 60 : Infinity, // vũ khí giữ nút (Cinderella, Anis: Star…) có trần tốc độ bắn riêng
        1 / (Math.max(0.05, g.charge / 100 * (1 - Math.min(0.95, u.s[AT.cs]))) + (g.hold ? 0 : (u.i === o.hand ? 0 : 0.2) + (g.stance || 20) / 100)));
      return g.ramp > 0 ? u.spin : g.rpm / 60 * (1 + u.s[AT.rate]);
    };
    function fire(x, times = 1) {
      const { f, u } = x;
      if (f.hit) { u.skill += hurt(u, f.hit * times, 0, 0, x.kind, f.when.on !== "burst" || f.additional); return; }
      const span = f.secs || (f.rounds ? f.rounds / pace(u) : f.when.on === "during" ? FB : 0), end = span ? t + span : Infinity;
      if (f.swap) { u.swap = { ...f, end: t + (f.secs || FB) }; return; }
      if (f.key === "cdr") { for (const m of x.marks) m.u.cd = Math.max(0, m.u.cd - f.value); return; }
      for (const m of x.marks) {
        if (!m.n) live.push(m);
        const add = Math.min(f.stacks - m.n, Math.max(1, Math.floor(times)));
        if (add > 0) { m.n += add; if (f.key) m.u.s[x.slot] += add * m.v; }
        m.end = end; m.x = x;
      }
    }
    for (const x of [...on.always, ...on.cool, ...on.every]) { if (x.on !== "every") fire(x); x.next = x.on === "cool" ? COOL : x.f.when.s; }

    for (let k = 0; k < steps; k++, t += dt) {
      for (let i = live.length; i--;) { // hết hạn, và sát thương theo giây
        const m = live[i], f = m.x.f;
        if (m.end <= t) { if (f.key) m.u.s[m.x.slot] -= m.n * m.v; m.n = 0; live[i] = live.at(-1); live.pop(); }
        else if (f.tick) m.u.skill += hurt(m.u, f.tick * m.n * dt, 0, 0, m.x.kind);
      }
      for (const x of on.cool) if (t >= x.next) { fire(x); x.next += COOL; }
      for (const x of on.every) if (t >= x.next) { const n = Math.max(1, Math.round(dt / x.f.when.s)); fire(x, n); x.next = t + Math.max(dt, x.f.when.s); }
      for (const x of on.burstEvery) if (t < x.until && t >= x.next) { fire(x); x.next = t + Math.max(dt, x.f.when.s); }

      for (const u of units) {
        if (u.cd > 0) u.cd -= dt;
        if (u.swap && u.swap.end <= t) u.swap = null;
        if (u.reload > 0) { u.reload -= dt; if (u.reload <= 0) { u.ammo = Math.max(1, Math.round(u.c.gun.ammo * (1 + u.s[AT.ammo]) + u.s[AT.ammoAbs])); u.spin = u.c.gun.rpm / 60; } continue; }
        const g = u.c.gun, shots = Math.min(u.swap ? Infinity : u.ammo, pace(u) * dt);
        if (g.ramp > 0) u.spin = Math.min(60, u.spin * Math.exp(g.ramp / 60 * dt));
        const w = u.swap, hit = w ? w.swap * (w.full ? w.full + u.s[AT.charge] : 1) : g.dmg * (g.charge > 0 ? g.full + u.s[AT.charge] : 1);
        const core = Math.min(1, CORE[g.type] * o.core * (1 + u.s[AT.hit])), miss = o.acc && ACC[g.type] ? (1 - ACC[g.type]) * Math.max(0, 1 - u.s[AT.hit]) : 0;
        u.gun += hurt(u, shots * hit * (1 - miss), core, u.reach, g.type === "RL" ? AT.boom : AT.none) * (1 + u.s[AT.normal]) * (1 + (o.parts ? 0.5 * u.s[AT.parts] : 0) + (g.pierce ? u.s[AT.pierce] : 0));
        if (full <= 0) gauge += shots * g.pellets * g.gauge / 1e6 * (g.charge > 0 ? 2.5 : 1) * (1 + u.s[AT.gauge]);
        for (const x of u.shot) {
          const only = x.f.when.only;
          x.count += shots * (only === "crit" ? Math.min(1, u.s[AT.crit]) : only === "core" ? core : 1);
          if (x.count >= x.f.when.n) { const n = Math.floor(x.count / x.f.when.n); x.count -= n * x.f.when.n; fire(x, n); }
        }
        for (const x of u.pellet) { x.count += shots * g.pellets; if (x.count >= x.f.when.n) { x.count -= x.f.when.n; fire(x); } }
        if (!w && (u.ammo -= shots * (1 - Math.min(0.9, u.s[AT.refill]))) <= 0.001) { for (const x of u.mag) fire(x); u.reload = g.reload / 100 / Math.max(0.2, 1 + u.s[AT.reload]); }
      }

      if (full > 0 && (full -= dt) <= 0) { full = 0; gauge = 0; for (const x of on.end) fire(x); }
      if (full <= 0 && gauge >= 1 && valid) {
        if (!stage) { stage = 1; wait = 0; }
        if ((wait -= dt) <= 0) {
          // Đánh tự động: game chọn người đứng bên trái nhất đã hồi chiêu. Tự điều khiển, hoặc không biết ô đứng: luân phiên, ai burst lâu nhất rồi thì tới lượt.
          const can = units.filter((u) => u.role === stage && u.cd <= 0), ready = o.place && o.hand < 0 ? can[0] : can.sort((a, b) => a.last - b.last)[0];
          if (ready) {
            ready.cd = ready.c.cd; ready.last = t; ready.casts++;
            if (stage === 3) { full = FB; fulls++; log.push(+t.toFixed(1)); for (const x of on.fb) fire(x); for (const x of on.during) fire(x); }
            for (const x of on.burst) if (x.u === ready) fire(x);
            for (const x of on.burstEvery) if (x.u === ready) { x.until = t + (x.f.secs || FB); x.next = t; }
            stage = stage === 3 ? 0 : stage + 1; wait = o.hand < 0 ? 0.4 : 0.1; // tự bấm burst thì nối nhanh hơn
          }
        }
      }
    }
    const rows = units.map((u) => ({ code: u.c.code, strong: u.strong, role: u.role, casts: u.casts, gun: u.gun, skill: u.skill, total: u.gun + u.skill })); // tổng sát thương cả trận, không chia theo giây
    return { total: rows.reduce((a, r) => a + r.total, 0), valid, fulls, first: log[0] ?? null, log, rows };
  }
  // ATK gốc theo level, mức 1 là level 400, mỗi 50 level một mốc từ 100 đến 1400 (bảng chính thức, mọi Nikke cùng một đường).
  const LEVELS = [0.0696, 0.1399, 0.2335, 0.3728, 0.5335, 0.7598, 1, 1.3429, 1.6861, 2.1769, 2.6454, 3.3306, 3.9604, 4.8926, 5.7225, 6.9755, 8.062, 9.7236, 11.1316, 13.3201, 15.14, 18.0001, 20.3394, 24.0622, 27.0661, 31.8889, 35.7349];
  function curve(level) {
    const x = Math.min(LEVELS.length - 1, Math.max(0, level / 50 - 2)), i = Math.min(LEVELS.length - 2, Math.floor(x));
    return LEVELS[i] * (LEVELS[i + 1] / LEVELS[i]) ** (x - i);
  }
  // ATK khi bị ép về level `to` so với ở level `from`. ponytail: coi core cộng 20% và trang bị T10 bằng 0,18 lần ATK gốc ở level 400 cho mọi người.
  const atLevel = (from, to) => (1.2 * curve(to) + 0.18) / (1.2 * curve(from) + 0.18);
  return { parse, build, simulate, atLevel, WEAK, REACH };
})();
if (typeof module !== "undefined") module.exports = Dps;
