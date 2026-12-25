"use strict";
// Luồng riêng cho phần tính nặng, để trang không bị đứng.
importScripts("dps.js", "union.js", "pvp.js");
const RUN = { plan: Union.plan, estimate: Union.estimate, pvp: Pvp.report, duel: (x) => Pvp.duel(x.data, x.foes, x.champion) };
onmessage = ({ data: { id, job, input } }) => {
  try { postMessage({ id, out: RUN[job](input) }); } catch (e) { postMessage({ id, error: e.message }); }
};
