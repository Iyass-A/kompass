// Data model: merges the decrypted records and derives targets, sleep, plan adherence.
import { state, addDays, dayDiff, fromISO, isoWeekday, toMin, norm, clamp, mondayOf, todayISO } from "./ui.js";
import { CATS } from "./i18n.js";

// Generic defaults only. Everything personal comes from the encrypted "config" record.
const DEFAULT_CFG = {
  sex: "m", activity: 1.4, deficit: 500, proteinPerKg: 1.6, fatPerKg: 0.8, fiberPer1000: 14, fiberMin: 30,
  bedTarget: "23:00", wakeTarget: "07:00", toleranceMin: 15, sleepTargetH: 8, fixedWake: null, cats: {},
  mealAnchors: ["12:00", "18:00"], mealTolMin: 30, projects: [], name: "",
};

export function buildModel(records) {
  records.sort((a, b) => String(a.ts || "").localeCompare(String(b.ts || "")));
  const cfg = structuredClone(DEFAULT_CFG);
  const days = {}, plans = {}, items = new Map();
  let lastTs = "";
  for (const r of records) {
    if (r.ts && r.ts > lastTs) lastTs = r.ts;
    if (r.type === "config") Object.assign(cfg, r.data);
    else if (r.type === "day") {
      const cur = (days[r.date] ||= {});
      for (const [k, v] of Object.entries(r.data || {})) v === null ? delete cur[k] : (cur[k] = v);
    } else if (r.type === "plan") plans[r.date] = r.data;
    else if (r.type === "delete") items.delete(r.id);
    else if (["meal", "block", "workout", "event", "progress"].includes(r.type)) items.set(r.id, r);
  }
  const by = { meal: {}, block: {}, workout: {} };
  const events = [], progress = [];
  for (const it of items.values()) {
    if (it.type === "event") events.push(it);
    else if (it.type === "progress") progress.push(it);
    else (by[it.type][it.date] ||= []).push(it);
  }
  for (const k of Object.keys(by)) for (const d of Object.keys(by[k])) by[k][d].sort((a, b) => (a.time || a.start || "").localeCompare(b.time || b.start || ""));
  events.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  const weights = Object.entries(days).filter(([, v]) => typeof v.weight === "number").map(([d, v]) => [d, v.weight]).sort((a, b) => a[0].localeCompare(b[0]));
  return { cfg, days, plans, meals: by.meal, blocks: by.block, workouts: by.workout, events, progress, weights, lastTs };
}

export const M = () => state.model;
export const cat = (key) => (M()?.cfg.cats || {})[key] || CATS[key] || CATS.other;
export const project = (id) => (M().cfg.projects || []).find((p) => p.id === id);

/* ---------------- body */
export function refWeight(m, iso) {
  const win = m.weights.filter(([d]) => d <= iso && dayDiff(d, iso) < 7);
  if (win.length) return win.reduce((a, [, w]) => a + w, 0) / win.length;
  const before = m.weights.filter(([d]) => d <= iso);
  if (before.length) return before[before.length - 1][1];
  return m.cfg.startWeight;
}

export function targetsFor(m, iso) {
  const c = m.cfg;
  const w = Math.round(refWeight(m, iso) * 10) / 10;
  const age = Math.floor((fromISO(iso) - fromISO(c.birthDate)) / (365.25 * 86400000));
  const bmr = Math.round(10 * w + 6.25 * c.heightCm - 5 * age + (c.sex === "f" ? -161 : 5));
  const tdee = Math.round(bmr * c.activity);
  const def = w > c.goalWeight + 0.5 ? c.deficit : 0;
  const kcal = Math.round(Math.max(bmr, tdee - def) / 10) * 10;
  const p = Math.round(w * c.proteinPerKg);
  const f = Math.round(w * c.fatPerKg);
  const carbs = Math.max(0, Math.round((kcal - 4 * p - 9 * f) / 4));
  const fib = Math.round(Math.max(c.fiberMin, (kcal / 1000) * c.fiberPer1000));
  return { w, age, bmr, tdee, def, kcal, p, f, c: carbs, fib };
}

export function planWeight(c, iso) {
  const total = dayDiff(c.startDate, c.goalDate);
  const k = clamp(dayDiff(c.startDate, iso) / total, 0, 1);
  return c.startWeight + (c.goalWeight - c.startWeight) * k;
}

export function totalsFor(m, iso) {
  const meals = m.meals[iso] || [];
  const sum = { kcal: 0, p: 0, c: 0, f: 0, fib: 0, salt: 0 };
  for (const x of meals) for (const k of Object.keys(sum)) sum[k] += Number(x[k] || 0);
  return { ...sum, n: meals.length, caffeine: meals.some((x) => x.caffeine) };
}

export const ratioStatus = {
  kcal: (r) => (r > 1.1 ? "bad" : r >= 0.9 ? "good" : r < 0.75 ? "warn" : "mid"),
  p: (r) => (r >= 1 ? "good" : "warn"),
  c: (r) => (r > 1.15 ? "bad" : "mid"),
  f: (r) => (r > 1.2 ? "bad" : r < 0.6 ? "warn" : "mid"),
  fib: (r) => (r >= 1 ? "good" : "warn"),
};

/* ---------------- sleep */
export function isFixedDay(c, iso) {
  return !!c.fixedWake && iso <= c.fixedWake.until && c.fixedWake.weekdays.includes(isoWeekday(iso));
}
export function sleepTargets(m, iso) {
  const p = m.plans[iso] || {};
  return { bed: p.bed || m.cfg.bedTarget, wake: p.wake || m.cfg.wakeTarget };
}
export function sleepFor(m, iso) {
  const d = m.days[iso] || {};
  const c = m.cfg;
  const tg = sleepTargets(m, iso);
  const bed = toMin(d.bed), wake = toMin(d.wake);
  const out = { fixed: isFixedDay(c, iso), target: tg };
  if (bed == null && wake == null) return out;
  Object.assign(out, { bed, wake });
  if (bed != null) { out.bedLate = norm(bed - toMin(tg.bed)); out.bedMiss = out.bedLate > c.toleranceMin; }
  if (wake != null) { out.wakeLate = norm(wake - toMin(tg.wake)); out.wakeMiss = out.wakeLate > c.toleranceMin; }
  if (bed != null && wake != null) out.dur = (wake - bed + 1440) % 1440;
  return out;
}

/* ---------------- meals on time */
export function mealTiming(m, iso) {
  const anchors = (m.plans[iso] || {}).meals || m.cfg.mealAnchors || [];
  const meals = (m.meals[iso] || []).filter((x) => x.time);
  const used = new Set();
  return anchors.map((a) => {
    const am = toMin(a);
    let best = null;
    for (const x of meals) {
      if (used.has(x.id)) continue;
      const d = toMin(x.time) - am;
      if (Math.abs(d) <= 120 && (!best || Math.abs(d) < Math.abs(best.d))) best = { x, d };
    }
    if (best) used.add(best.x.id);
    return { anchor: a, meal: best ? best.x : null, diff: best ? best.d : null, ok: best ? Math.abs(best.d) <= m.cfg.mealTolMin : false };
  });
}

/* ---------------- time use */
/** Minutes per category on a date, from logged blocks and logged sleep. */
export function actualMinutes(m, iso) {
  const out = {};
  const add = (k, v) => { if (v > 0) out[k] = (out[k] || 0) + v; };
  const sl = sleepFor(m, iso);
  if (sl.wake != null) add("sleep", sl.wake - (sl.bed != null && sl.bed < 720 ? sl.bed : 0));
  const nx = sleepFor(m, addDays(iso, 1));
  if (nx.bed != null && nx.bed >= 720) add("sleep", 1440 - nx.bed);
  for (const b of m.blocks[iso] || []) {
    const a = toMin(b.start), e = toMin(b.end);
    if (a != null && e != null) add(b.cat, (e > a ? e : 1440) - a);
  }
  return out;
}

export function weekDays(monday) { return Array.from({ length: 7 }, (_, i) => addDays(monday, i)); }

/** Planned vs actual hours per budget key over a set of dates. */
export function budgetSummary(m, dates) {
  const out = {};
  for (const d of dates) {
    const p = m.plans[d] || {};
    const act = actualMinutes(m, d);
    for (const [k, hrs] of Object.entries(p.budgets || {})) {
      const o = (out[k] ||= { plan: 0, actual: 0 });
      o.plan += hrs;
    }
  }
  for (const k of Object.keys(out)) out[k].actual = dates.reduce((a, d) => a + (actualMinutes(m, d)[k] || 0) / 60, 0);
  return out;
}

/** Day score: checks with data only. Returns {passed, total, checks:[{key, ok}]}. */
export function dayScore(m, iso) {
  const checks = [];
  if (iso > todayISO()) return { passed: 0, total: 0, checks };
  const sl = sleepFor(m, iso);
  if (sl.bedLate != null) checks.push({ key: "bed", ok: !sl.bedMiss });
  if (sl.wakeLate != null) checks.push({ key: "wake", ok: !sl.wakeMiss });
  if ((m.meals[iso] || []).length) for (const mt of mealTiming(m, iso)) checks.push({ key: `meal ${mt.anchor}`, ok: mt.ok });
  const p = m.plans[iso];
  if (p && iso < todayISO()) {
    const act = actualMinutes(m, iso);
    for (const [k, hrs] of Object.entries(p.budgets || {})) if (hrs > 0) checks.push({ key: k, ok: (act[k] || 0) / 60 >= hrs * 0.8 });
  }
  return { passed: checks.filter((c) => c.ok).length, total: checks.length, checks };
}

/* ---------------- plan helpers */
export function planBlocks(m, iso) {
  const p = m.plans[iso];
  return p ? [...(p.blocks || [])].sort((a, b) => a.start.localeCompare(b.start)) : [];
}
export function nowAndNext(m, iso, minute) {
  const bl = planBlocks(m, iso);
  const now = bl.find((b) => toMin(b.start) <= minute && minute < (toMin(b.end) > toMin(b.start) ? toMin(b.end) : 1440));
  const next = bl.find((b) => toMin(b.start) > minute);
  return { now, next };
}

/* ---------------- projects */
export function projectHours(m, p, dates) {
  return dates.reduce((a, d) => a + (actualMinutes(m, d)[p.cat] || 0) / 60, 0);
}
export function projectPlanHours(m, p, dates) {
  return dates.reduce((a, d) => a + (((m.plans[d] || {}).budgets || {})[p.cat] || 0), 0);
}
export const thisWeek = () => weekDays(mondayOf(todayISO()));
