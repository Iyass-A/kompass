import { unlock, openBatch } from "./crypto.js";
import { LANGS, T, CATS, EX } from "./i18n.js";

/* ------------------------------------------------------------------ small helpers */
const SVGNS = "http://www.w3.org/2000/svg";
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, kids);
  return el;
}
function s(tag, props = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  setProps(el, props);
  append(el, kids);
  return el;
}
function setProps(el, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.setAttribute("class", v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    else el.setAttribute(k, v === true ? "" : v);
  }
}
function append(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}

const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
const todayISO = () => toISO(new Date());
const dayDiff = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
const isoWeekday = (iso) => ((fromISO(iso).getDay() + 6) % 7) + 1; // Mon = 1 … Sun = 7
const toMin = (hhmm) => { if (!hhmm) return null; const [a, b] = hhmm.split(":").map(Number); return a * 60 + b; };
const norm = (x) => ((((x + 720) % 1440) + 1440) % 1440) - 720; // signed minutes in [-720, 720)
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* ------------------------------------------------------------------ state */
// Generic defaults only. Everything personal comes from the encrypted "config" record.
const DEFAULT_CFG = {
  sex: "m", activity: 1.4, deficit: 500, proteinPerKg: 1.6, fatPerKg: 0.8, fiberPer1000: 14, fiberMin: 30,
  bedTarget: "23:00", wakeTarget: "07:00", toleranceMin: 15, sleepTargetH: 8, fixedWake: null, cats: {},
};
const cat = (key) => (state.model?.cfg.cats || {})[key] || CATS[key] || CATS.other;

const state = {
  lang: localStorage.getItem("kompass.lang") || "ar",
  view: "today",
  date: todayISO(),
  keys: null,
  priv: null,
  model: null,
  animate: true,
};

const L = () => LANGS.find((l) => l.code === state.lang) || LANGS[0];
const t = (k) => T[state.lang][k] ?? T.en[k] ?? k;
const tx = (obj) => (obj == null ? "" : typeof obj === "string" ? obj : obj[state.lang] ?? obj.en ?? Object.values(obj)[0]);
const nf = (n, d = 0) => (n == null || Number.isNaN(n) ? t("empty") : new Intl.NumberFormat(L().locale, { maximumFractionDigits: d, minimumFractionDigits: d }).format(n));
const fdate = (iso, opts = { weekday: "short", day: "numeric", month: "short" }) => new Intl.DateTimeFormat(L().locale, opts).format(fromISO(iso));
function fdur(min) {
  if (min == null) return t("empty");
  const m = Math.round(Math.abs(min)), hh = Math.floor(m / 60), mm = m % 60;
  if (!hh) return `${nf(mm)} ${t("min")}`;
  return mm ? `${nf(hh)} ${t("h")} ${nf(mm)} ${t("min")}` : `${nf(hh)} ${t("h")}`;
}

/* ------------------------------------------------------------------ data model */
function buildModel(records) {
  records.sort((a, b) => String(a.ts || "").localeCompare(String(b.ts || "")));
  const cfg = structuredClone(DEFAULT_CFG);
  const days = {};
  const items = new Map();
  let lastTs = "";
  for (const r of records) {
    if (r.ts && r.ts > lastTs) lastTs = r.ts;
    if (r.type === "config") Object.assign(cfg, r.data);
    else if (r.type === "day") {
      const cur = (days[r.date] ||= {});
      for (const [k, v] of Object.entries(r.data || {})) v === null ? delete cur[k] : (cur[k] = v);
    } else if (r.type === "delete") items.delete(r.id);
    else if (["meal", "block", "workout"].includes(r.type)) items.set(r.id, r);
  }
  const by = { meal: {}, block: {}, workout: {} };
  for (const it of items.values()) (by[it.type][it.date] ||= []).push(it);
  for (const k of Object.keys(by)) for (const d of Object.keys(by[k])) by[k][d].sort((a, b) => (a.time || a.start || "").localeCompare(b.time || b.start || ""));
  const weights = Object.entries(days).filter(([, v]) => typeof v.weight === "number").map(([d, v]) => [d, v.weight]).sort((a, b) => a[0].localeCompare(b[0]));
  return { cfg, days, meals: by.meal, blocks: by.block, workouts: by.workout, weights, lastTs };
}

function refWeight(m, iso) {
  const win = m.weights.filter(([d]) => d <= iso && dayDiff(d, iso) < 7);
  if (win.length) return win.reduce((a, [, w]) => a + w, 0) / win.length;
  const before = m.weights.filter(([d]) => d <= iso);
  if (before.length) return before[before.length - 1][1];
  return m.cfg.startWeight;
}

function targetsFor(m, iso) {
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

function planWeight(c, iso) {
  const total = dayDiff(c.startDate, c.goalDate);
  const k = clamp(dayDiff(c.startDate, iso) / total, 0, 1);
  return c.startWeight + (c.goalWeight - c.startWeight) * k;
}

function totalsFor(m, iso) {
  const meals = m.meals[iso] || [];
  const sum = { kcal: 0, p: 0, c: 0, f: 0, fib: 0, salt: 0 };
  for (const x of meals) for (const k of Object.keys(sum)) sum[k] += Number(x[k] || 0);
  return { ...sum, n: meals.length, caffeine: meals.some((x) => x.caffeine) };
}

function isFixedDay(c, iso) {
  return !!c.fixedWake && iso <= c.fixedWake.until && c.fixedWake.weekdays.includes(isoWeekday(iso));
}

function sleepFor(m, iso) {
  const d = m.days[iso] || {};
  const c = m.cfg;
  const bed = toMin(d.bed), wake = toMin(d.wake);
  if (bed == null && wake == null) return { fixed: isFixedDay(c, iso) };
  const out = { bed, wake, fixed: isFixedDay(c, iso) };
  if (bed != null) { out.bedLate = norm(bed - toMin(c.bedTarget)); out.bedMiss = out.bedLate > c.toleranceMin; }
  if (wake != null) { out.wakeLate = norm(wake - toMin(c.wakeTarget)); out.wakeMiss = out.wakeLate > c.toleranceMin; }
  if (bed != null && wake != null) out.dur = (wake - bed + 1440) % 1440;
  return out;
}

const ratioStatus = {
  kcal: (r) => (r > 1.1 ? "bad" : r >= 0.9 ? "good" : r < 0.75 ? "warn" : "mid"),
  p: (r) => (r >= 1 ? "good" : "warn"),
  c: (r) => (r > 1.15 ? "bad" : "mid"),
  f: (r) => (r > 1.2 ? "bad" : r < 0.6 ? "warn" : "mid"),
  fib: (r) => (r >= 1 ? "good" : "warn"),
};

/* ------------------------------------------------------------------ boot */
const app = document.getElementById("app");

async function boot() {
  applyLang();
  try {
    state.keys = await (await fetch("data/keys.json", { cache: "no-store" })).json();
  } catch {
    return renderLock(t("loadFail"));
  }
  const stored = await idb.get("priv").catch(() => null);
  if (stored) {
    state.priv = stored;
    try { await loadData(); return renderApp(); } catch { await idb.del("priv").catch(() => {}); state.priv = null; }
  }
  renderLock();
}

async function loadData() {
  const res = await fetch(`data/log.jsonl?ts=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error("load");
  const lines = (await res.text()).split("\n").map((x) => x.trim()).filter(Boolean);
  const records = [];
  for (const line of lines) {
    const batch = await openBatch(state.priv, JSON.parse(line));
    records.push(...(Array.isArray(batch) ? batch : batch.records || [batch]));
  }
  state.model = buildModel(records);
}

function applyLang() {
  const l = L();
  document.documentElement.lang = l.code;
  document.documentElement.dir = l.dir;
  localStorage.setItem("kompass.lang", l.code);
}

function setLang(code) {
  state.lang = code;
  applyLang();
  state.priv ? renderApp() : renderLock();
}

/* ------------------------------------------------------------------ lock screen */
function langSwitch() {
  return h("div", { class: "lang", role: "group", "aria-label": t("lang") },
    LANGS.map((l) => h("button", { type: "button", class: l.code === state.lang ? "on" : "", "aria-pressed": String(l.code === state.lang), lang: l.code, onclick: () => setLang(l.code) }, l.label)));
}

function renderLock(error) {
  const input = h("input", { type: "password", id: "pw", autocomplete: "current-password", required: true, dir: "ltr" });
  const remember = h("input", { type: "checkbox", id: "rem", checked: true });
  const msg = h("p", { class: "lock-error", role: "alert" }, error || "");
  const btn = h("button", { type: "submit", class: "primary" }, t("unlock"));
  const form = h("form", {
    class: "lock-card",
    onsubmit: async (e) => {
      e.preventDefault();
      if (!state.keys) return;
      btn.disabled = true; btn.textContent = t("unlocking"); msg.textContent = "";
      try {
        state.priv = await unlock(state.keys, input.value);
      } catch {
        btn.disabled = false; btn.textContent = t("unlock"); msg.textContent = t("wrongPw"); input.select();
        return;
      }
      try {
        await loadData();
      } catch {
        btn.disabled = false; btn.textContent = t("unlock"); msg.textContent = t("loadFail");
        return;
      }
      if (remember.checked) await idb.set("priv", state.priv).catch(() => {});
      renderApp();
    },
  },
  compassMark(56),
  h("h1", {}, "Kompass"),
  h("p", { class: "lock-sub" }, t("lockText")),
  h("label", { for: "pw" }, t("password")),
  input,
  h("label", { class: "check" }, remember, h("span", {}, t("remember"))),
  btn,
  msg);
  app.replaceChildren(h("main", { class: "lock" }, h("div", { class: "lock-top" }, langSwitch()), form));
  setTimeout(() => input.focus(), 50);
}

function compassMark(size = 28) {
  return s("svg", { viewBox: "0 0 48 48", width: size, height: size, class: "mark", "aria-hidden": "true" },
    s("circle", { cx: 24, cy: 24, r: 21, class: "mark-ring" }),
    s("path", { d: "M24 7 L29 24 L24 41 L19 24 Z", class: "mark-needle" }),
    s("path", { d: "M24 7 L29 24 L19 24 Z", class: "mark-north" }),
    s("circle", { cx: 24, cy: 24, r: 2.6, class: "mark-pin" }));
}

/* ------------------------------------------------------------------ app shell */
const NAV = [
  { id: "today", icon: "M12 3v2M12 19v2M3 12h2M19 12h2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" },
  { id: "food", icon: "M7 3v8a2 2 0 0 0 2 2v8M11 3v6M3 3v6a4 4 0 0 0 4 4M17 3c-2 2-2 6 0 8v10" },
  { id: "body", icon: "M4 20h16M6 16l4-5 3 3 5-7" },
  { id: "sleep", icon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" },
  { id: "training", icon: "M4 10v4M20 10v4M7 7v10M17 7v10M7 12h10" },
];

function renderApp() {
  const m = state.model;
  const header = h("header", { class: "top" },
    h("div", { class: "brand" }, compassMark(26), h("span", {}, "Kompass")),
    langSwitch(),
    h("button", { type: "button", class: "icon-btn", "aria-label": t("lock"), title: t("lock"), onclick: lockNow },
      s("svg", { viewBox: "0 0 24 24", width: 20, height: 20, "aria-hidden": "true" },
        s("path", { d: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z", class: "stroke" }))));
  const showDate = state.view === "today" || state.view === "food";
  const datebar = showDate ? dateBar() : null;
  const views = { today: viewToday, food: viewFood, body: viewBody, sleep: viewSleep, training: viewTraining };
  const main = h("main", { class: "view", id: "main" }, views[state.view]());
  const foot = h("p", { class: "updated" }, m.lastTs ? `${t("updated")}: ${new Intl.DateTimeFormat(L().locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(m.lastTs))}` : "");
  const nav = h("nav", { class: "tabs", "aria-label": "Kompass" },
    NAV.map((n) => h("button", {
      type: "button", class: state.view === n.id ? "on" : "", "aria-current": state.view === n.id ? "page" : null,
      onclick: () => { state.view = n.id; state.animate = n.id === "today"; renderApp(); window.scrollTo({ top: 0 }); },
    }, s("svg", { viewBox: "0 0 24 24", width: 22, height: 22, "aria-hidden": "true" }, s("path", { d: n.icon, class: "stroke" })), h("span", {}, t(n.id)))));
  app.replaceChildren(...[header, datebar, main, foot, nav].filter(Boolean));
  state.animate = false;
}

async function lockNow() {
  await idb.del("priv").catch(() => {});
  state.priv = null; state.model = null;
  renderLock();
}

function dateBar() {
  const iso = state.date, today = todayISO();
  const go = (d) => { state.date = d; state.animate = state.view === "today"; renderApp(); };
  return h("div", { class: "datebar" },
    h("button", { type: "button", class: "icon-btn flip", "aria-label": t("prevDay"), onclick: () => go(addDays(iso, -1)) }, chevron()),
    h("button", { type: "button", class: "date-label", onclick: () => go(today), title: t("goToday") },
      h("strong", {}, iso === today ? t("today") : fdate(iso, { weekday: "long" })),
      h("span", {}, fdate(iso, { day: "numeric", month: "long", year: "numeric" }))),
    h("button", { type: "button", class: "icon-btn", "aria-label": t("nextDay"), onclick: () => go(addDays(iso, 1)) }, chevron(true)));
}
function chevron(next) {
  return s("svg", { viewBox: "0 0 24 24", width: 20, height: 20, "aria-hidden": "true", class: next ? "chev next" : "chev prev" },
    s("path", { d: next ? "M9 5l7 7-7 7" : "M15 5l-7 7 7 7", class: "stroke" }));
}

/* ------------------------------------------------------------------ TODAY */
function viewToday() {
  const m = state.model, iso = state.date;
  const tg = targetsFor(m, iso), tot = totalsFor(m, iso), day = m.days[iso] || {};
  return [
    day.partial ? h("p", { class: "note" }, t("partial")) : null,
    dayDial(iso, tg, tot),
    timeUse(iso),
    section(t("nutrition"), nutritionBars(tg, tot)),
    section(t("sleepToday"), sleepRow(iso)),
    section(t("trainingToday"), trainingRow(iso)),
    section(t("meals"), mealList(iso, false)),
    section(t("timeline"), timelineList(iso)),
    section(t("extras"), extras(iso, tot)),
  ];
}

function section(title, ...body) {
  return h("section", { class: "block" }, h("h2", {}, title), ...body);
}

/** The day compass: outer ring = 24 hours of the day, inner ring = calories against target. */
function dayDial(iso, tg, tot) {
  const m = state.model, cx = 160, cy = 160;
  const R = 136, RW = 20, RS = 112, RK = 92;
  const ang = (min) => (min / 1440) * Math.PI * 2 - Math.PI / 2;
  const pt = (r, min) => [cx + r * Math.cos(ang(min)), cy + r * Math.sin(ang(min))];
  const arc = (r, a, b) => {
    if (b - a >= 1440) b = a + 1439.9;
    const [x0, y0] = pt(r, a), [x1, y1] = pt(r, b);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${b - a > 720 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const svg = s("svg", { viewBox: "-14 -14 348 348", class: `dial${state.animate ? " draw" : ""}`, role: "img", "aria-label": `${t("calories")}: ${nf(tot.kcal)} / ${nf(tg.kcal)}`, dir: "ltr" });

  // track + hour ticks
  svg.append(s("circle", { cx, cy, r: R, class: "dial-track", "stroke-width": RW }));
  for (let hr = 0; hr < 24; hr++) {
    const major = hr % 6 === 0;
    const [x0, y0] = pt(R + RW / 2 + 3, hr * 60), [x1, y1] = pt(R + RW / 2 + (major ? 10 : 6), hr * 60);
    svg.append(s("line", { x1: x0, y1: y0, x2: x1, y2: y1, class: major ? "tick major" : "tick" }));
    if (major) {
      const [lx, ly] = pt(R + RW / 2 + 19, hr * 60);
      svg.append(s("text", { x: lx, y: ly, class: "hour", "text-anchor": "middle", "dominant-baseline": "central" }, pad(hr)));
    }
  }

  // sleep target window
  const c = m.cfg;
  const tb = toMin(c.bedTarget), tw = toMin(c.wakeTarget);
  svg.append(s("path", { d: arc(RS, tb, tw + (tw < tb ? 1440 : 0)), class: "sleep-window" }));

  // segments: sleep (derived) + logged blocks
  const segs = [];
  const sl = sleepFor(m, iso);
  if (sl.wake != null) segs.push({ a: sl.bed != null && sl.bed < 720 ? sl.bed : 0, b: sl.wake, cat: "sleep" });
  const next = sleepFor(m, addDays(iso, 1));
  if (next.bed != null && next.bed >= 720) segs.push({ a: next.bed, b: 1440, cat: "sleep" });
  for (const b of m.blocks[iso] || []) {
    const a = toMin(b.start), e = toMin(b.end);
    if (a == null || e == null) continue;
    segs.push({ a, b: e > a ? e : 1440, cat: b.cat });
  }
  for (const sg of segs) {
    if (sg.b - sg.a < 2) continue;
    const p = s("path", { d: arc(R, sg.a + 1.5, sg.b - 1.5), class: "seg", stroke: cat(sg.cat).color, "stroke-width": RW, pathLength: 1 });
    svg.append(p);
  }

  // calorie ring
  const ratio = tg.kcal ? tot.kcal / tg.kcal : 0;
  const st = ratioStatus.kcal(ratio);
  svg.append(s("circle", { cx, cy, r: RK, class: "kcal-track" }));
  if (ratio > 0) svg.append(s("path", { d: arc(RK, 0, Math.min(ratio, 1) * 1440), class: `kcal-fill s-${st}`, pathLength: 1 }));
  if (ratio > 1) svg.append(s("path", { d: arc(RK - 9, 0, Math.min(ratio - 1, 1) * 1440), class: "kcal-over", pathLength: 1 }));

  // now needle
  if (iso === todayISO()) {
    const now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
    const [x0, y0] = pt(RS - 6, nm), [x1, y1] = pt(R + RW / 2 + 2, nm);
    svg.append(s("line", { x1: x0, y1: y0, x2: x1, y2: y1, class: "needle" }), s("circle", { cx: x1, cy: y1, r: 4, class: "needle-dot" }));
  }

  // centre text
  const left = tg.kcal - tot.kcal;
  svg.append(
    s("text", { x: cx, y: cy - 16, class: "big", "text-anchor": "middle" }, nf(tot.kcal)),
    s("text", { x: cx, y: cy + 12, class: "small", "text-anchor": "middle", direction: L().dir }, `${t("ofTarget")} ${nf(tg.kcal)} ${t("kcal")}`),
    s("text", { x: cx, y: cy + 36, class: `small strong s-${st}`, "text-anchor": "middle", direction: L().dir },
      left >= 0 ? `${nf(left)} ${t("left")}` : `${nf(-left)} ${t("over")}`),
  );
  return h("figure", { class: "hero" }, svg);
}

function timeUse(iso) {
  const m = state.model;
  const mins = {};
  const add = (key, v) => { if (v > 0) mins[key] = (mins[key] || 0) + v; };
  const sl = sleepFor(m, iso);
  if (sl.wake != null) add("sleep", sl.wake - (sl.bed != null && sl.bed < 720 ? sl.bed : 0));
  const next = sleepFor(m, addDays(iso, 1));
  if (next.bed != null && next.bed >= 720) add("sleep", 1440 - next.bed);
  for (const b of m.blocks[iso] || []) { const a = toMin(b.start), e = toMin(b.end); if (a != null && e != null) add(b.cat, (e > a ? e : 1440) - a); }
  const list = Object.entries(mins).sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  return h("section", { class: "block", "aria-label": t("timeUse") },
    h("h2", {}, t("timeUse")),
    h("ul", { class: "legend" }, list.map(([key, v]) => h("li", {},
      h("i", { style: { background: cat(key).color } }),
      h("span", {}, tx(cat(key))),
      h("b", {}, fdur(v))))));
}

function nutritionBars(tg, tot) {
  const rows = [
    ["p", t("protein"), tot.p, tg.p],
    ["c", t("carbs"), tot.c, tg.c],
    ["f", t("fat"), tot.f, tg.f],
    ["fib", t("fiber"), tot.fib, tg.fib],
  ];
  return h("div", { class: "bars" }, rows.map(([k, label, v, target]) => {
    const r = target ? v / target : 0, st = ratioStatus[k](r), diff = target - v;
    return h("div", { class: `bar s-${st}` },
      h("div", { class: "bar-head" },
        h("span", {}, label),
        h("span", { class: "num", dir: "ltr" }, `${nf(v)} / ${nf(target)} ${t("g")}`)),
      h("div", { class: "bar-track" }, h("div", { class: "bar-fill", style: { width: `${Math.min(r, 1) * 100}%` } }), r > 1 && st === "bad" ? h("div", { class: "bar-over" }) : null),
      h("div", { class: "bar-foot" }, diff >= 0 ? `${nf(diff)} ${t("g")} ${t("left")}` : `${nf(-diff)} ${t("g")} ${t("over")}`));
  }));
}

function lateChip(late, miss) {
  if (late == null) return null;
  const word = Math.abs(late) <= 0 ? t("onTime") : late > 0 ? t("late") : t("early");
  const cls = miss ? "chip warn" : "chip good";
  return h("span", { class: cls }, late === 0 ? t("onTime") : `${fdur(late)} ${word}`);
}

function sleepRow(iso) {
  const d = state.model.days[iso] || {};
  const sl = sleepFor(state.model, iso);
  const badge = sl.fixed ? h("p", { class: `badge${sl.wakeMiss ? " bad" : ""}` }, t("mustWake")) : null;
  if (sl.bed == null && sl.wake == null) return [badge, h("p", { class: "empty" }, t("noSleep"))];
  return [badge, h("div", { class: "stats" },
    stat(t("bed"), d.bed || t("empty"), lateChip(sl.bedLate, sl.bedMiss)),
    stat(t("woke"), d.wake || t("empty"), lateChip(sl.wakeLate, sl.wakeMiss)),
    stat(t("duration"), fdur(sl.dur)))];
}

function stat(label, value, extra) {
  return h("div", { class: "stat" }, h("span", { class: "stat-label" }, label), h("strong", { class: "num" }, value), extra || null);
}

function trainingRow(iso) {
  const ws = state.model.workouts[iso] || [];
  if (!ws.length) return h("p", { class: "empty" }, t("noTraining"));
  return ws.map((w) => h("div", { class: "stats" },
    stat(tx(w.title) || t("training"), w.start || t("empty")),
    stat(t("duration"), fdur(w.minutes)),
    stat(t("exercises"), nf((w.items || []).length))));
}

function mealList(iso, open) {
  const meals = state.model.meals[iso] || [];
  if (!meals.length) return h("p", { class: "empty" }, t("noMeals"));
  return h("ul", { class: "meals" }, meals.map((x) => h("li", {},
    h("details", { open: open || null },
      h("summary", {},
        h("span", { class: "time num" }, x.time || ""),
        h("span", { class: "meal-name" }, tx(x.name)),
        h("span", { class: "meal-kcal num" }, `${nf(x.kcal)} ${t("kcal")}`)),
      h("div", { class: "meal-detail" },
        h("dl", { class: "macros" },
          [["protein", "p"], ["carbs", "c"], ["fat", "f"], ["fiber", "fib"], ["salt", "salt"]].filter(([, k]) => x[k] != null).map(([lab, k]) =>
            h("div", {}, h("dt", {}, t(lab)), h("dd", { class: "num" }, `${nf(x[k], k === "salt" ? 1 : 0)} ${t("g")}`)))),
        h("p", { class: "tags" },
          x.src === "label" ? h("span", { class: "chip" }, t("fromLabel")) : null,
          x.src === "estimate" || x.src === "mixed" ? h("span", { class: "chip" }, t("estimate")) : null,
          x.caffeine ? h("span", { class: "chip warn" }, t("caffeine")) : null),
        x.note ? h("p", { class: "meal-note" }, tx(x.note)) : null)))));
}

function timelineList(iso) {
  const m = state.model;
  const rows = [];
  const sl = sleepFor(m, iso), d = m.days[iso] || {};
  if (sl.wake != null) rows.push({ start: sl.bed != null && sl.bed < 720 ? d.bed : "00:00", end: d.wake, cat: "sleep", label: CATS.sleep });
  for (const b of m.blocks[iso] || []) rows.push(b);
  const next = sleepFor(m, addDays(iso, 1)), nd = m.days[addDays(iso, 1)] || {};
  if (next.bed != null && next.bed >= 720) rows.push({ start: nd.bed, end: "24:00", cat: "sleep", label: CATS.sleep });
  rows.sort((a, b) => a.start.localeCompare(b.start));
  if (!rows.length) return h("p", { class: "empty" }, t("noBlocks"));
  return h("ol", { class: "timeline" }, rows.map((b) => {
    const a = toMin(b.start), e = toMin(b.end);
    const dur = a != null && e != null ? (e > a ? e : 1440) - a : null;
    return h("li", { style: { "--c": cat(b.cat).color } },
      h("span", { class: "tl-time num" }, `${b.approx ? "≈ " : ""}${b.start}–${b.end}`),
      h("span", { class: "tl-label" }, tx(b.label) || tx(cat(b.cat))),
      h("span", { class: "tl-dur num" }, fdur(dur)));
  }));
}

function extras(iso, tot) {
  const d = state.model.days[iso] || {};
  const items = [
    [t("meds"), d.meds === true ? t("medsYes") : d.meds === false ? t("medsMissed") : t("medsNo"), d.meds === false ? "warn" : d.meds == null ? "mute" : "good"],
    [t("water"), d.water != null ? `${nf(d.water, 1)} ${t("liter")}` : t("empty")],
    [t("creatine"), d.creatine != null ? `${nf(d.creatine)} ${t("g")}` : t("empty")],
    [t("salt"), tot.salt ? `${nf(tot.salt, 1)} ${t("g")}` : t("empty")],
  ];
  return [
    h("div", { class: "stats" }, items.map(([a, b, st]) => h("div", { class: `stat${st ? " s-" + st : ""}` }, h("span", { class: "stat-label" }, a), h("strong", { class: "num" }, b)))),
    tot.caffeine ? h("p", { class: "chip warn" }, t("caffeine")) : null,
    d.notes ? h("p", { class: "day-note" }, tx(d.notes)) : null,
  ];
}

/* ------------------------------------------------------------------ FOOD */
function viewFood() {
  const m = state.model, iso = state.date;
  const tg = targetsFor(m, iso), tot = totalsFor(m, iso);
  const rows = [
    ["calories", "kcal", tot.kcal, tg.kcal, t("kcal")],
    ["protein", "p", tot.p, tg.p, t("g")],
    ["carbs", "c", tot.c, tg.c, t("g")],
    ["fat", "f", tot.f, tg.f, t("g")],
    ["fiber", "fib", tot.fib, tg.fib, t("g")],
  ];
  const table = h("table", { class: "ftable" },
    h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, t("eaten")), h("th", {}, t("target")), h("th", {}, "%"))),
    h("tbody", {}, rows.map(([lab, k, v, tv, u]) => {
      const r = tv ? v / tv : 0;
      return h("tr", { class: `s-${ratioStatus[k](r)}` }, h("th", {}, t(lab)), h("td", { class: "num" }, `${nf(v)} ${u}`), h("td", { class: "num" }, `${nf(tv)} ${u}`), h("td", { class: "num pct" }, `${nf(r * 100)}%`));
    })));
  const day = m.days[iso] || {};
  return [
    day.partial ? h("p", { class: "note" }, t("partial")) : null,
    section(t("nutrition"), table),
    section(t("meals"), mealList(iso, true)),
    section(`${t("last7")}: ${t("calories")}`, weekBars(iso, "kcal")),
    section(`${t("last7")}: ${t("protein")}`, weekBars(iso, "p")),
    h("section", { class: "block" }, h("details", { class: "how" }, h("summary", {}, t("howTargets")), howTargets(tg))),
  ];
}

function weekBars(iso, key) {
  const m = state.model;
  const days = Array.from({ length: 7 }, (_, i) => addDays(iso, i - 6));
  const data = days.map((d) => ({ d, v: totalsFor(m, d)[key], tv: targetsFor(m, d)[key], n: (m.meals[d] || []).length }));
  const max = Math.max(...data.map((x) => Math.max(x.v, x.tv))) * 1.1 || 1;
  const W = 320, H = 150, bw = 30, gap = (W - 7 * bw) / 7;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H + 24}`, class: "chart", dir: "ltr", role: "img", "aria-label": `${t("last7")}` });
  data.forEach((x, i) => {
    const xx = gap / 2 + i * (bw + gap);
    const hv = (x.v / max) * H, ht = (x.tv / max) * H;
    const st = x.n ? ratioStatus[key](x.v / x.tv) : "mute";
    if (x.n) svg.append(s("rect", { x: xx, y: H - hv, width: bw, height: Math.max(hv, 1), rx: 3, class: `cbar s-${st}` }));
    svg.append(s("line", { x1: xx - 3, x2: xx + bw + 3, y1: H - ht, y2: H - ht, class: "target-line" }));
    svg.append(s("text", { x: xx + bw / 2, y: H + 16, class: "axis", "text-anchor": "middle" }, fdate(x.d, { weekday: "narrow" })));
  });
  return h("figure", { class: "chart-wrap" }, svg,
    h("figcaption", {}, h("span", { class: "key-line" }), t("target")));
}

function howTargets(tg) {
  const c = state.model.cfg;
  const row = (a, b) => h("div", {}, h("dt", {}, a), h("dd", { class: "num" }, b));
  return [
    h("dl", { class: "kv" },
      row(t("weightUsed"), `${nf(tg.w, 1)} ${t("kg")}`),
      row(t("bmr"), `${nf(tg.bmr)} ${t("kcal")}`),
      row(t("activity"), `× ${nf(c.activity, 2)}`),
      row(t("tdee"), `${nf(tg.tdee)} ${t("kcal")}`),
      row(t("deficit"), `− ${nf(tg.def)} ${t("kcal")}`),
      row(t("protein"), `${nf(c.proteinPerKg, 1)} ${t("g")} ${t("perKg")}`),
      row(t("fat"), `${nf(c.fatPerKg, 1)} ${t("g")} ${t("perKg")}`),
      row(t("fiber"), `≥ ${nf(c.fiberMin)} ${t("g")}`)),
    h("p", { class: "muted" }, t("targetsNote")),
  ];
}

/* ------------------------------------------------------------------ BODY */
function viewBody() {
  const m = state.model, c = m.cfg, iso = todayISO();
  const latest = m.weights.length ? m.weights[m.weights.length - 1] : null;
  const planNow = planWeight(c, iso);
  const avgNow = m.weights.length ? refWeight(m, latest[0]) : null;
  const vs = avgNow != null ? avgNow - planWeight(c, latest[0]) : null;
  const pace = (c.startWeight - c.goalWeight) / (dayDiff(c.startDate, c.goalDate) / 7);
  return [
    section(t("weight"), weightChart(), h("div", { class: "stats" },
      stat(t("latest"), latest ? `${nf(latest[1], 1)} ${t("kg")}` : t("empty"), latest ? h("span", { class: "muted" }, fdate(latest[0]), m.days[latest[0]].weightNote ? h("br") : null, tx(m.days[latest[0]].weightNote)) : null),
      stat(t("sinceStart"), latest ? `${latest[1] - c.startWeight > 0 ? "+" : ""}${nf(latest[1] - c.startWeight, 1)} ${t("kg")}` : t("empty")),
      stat(t("toGo"), latest ? `${nf(Math.max(0, latest[1] - c.goalWeight), 1)} ${t("kg")}` : t("empty")),
      stat(t("planToday"), `${nf(planNow, 1)} ${t("kg")}`),
      stat(t("vsPlan"), vs == null ? t("empty") : Math.abs(vs) <= 0.3 ? t("onPlan") : vs < 0 ? `${nf(-vs, 1)} ${t("kg")} ${t("ahead")}` : `${nf(vs, 1)} ${t("kg")} ${t("behind")}`),
      stat(t("pace"), `${nf(pace, 2)} ${t("kg")} ${t("perWeek")}`),
      stat(t("deficitPace"), `${nf((c.deficit * 7) / 7700, 2)} ${t("kg")} ${t("perWeek")}`))),
    section(t("bp"), bpList()),
  ];
}

function weightChart() {
  const m = state.model, c = m.cfg;
  const start = c.startDate;
  const lastData = m.weights.length ? m.weights[m.weights.length - 1][0] : start;
  const end = [c.goalDate, addDays(todayISO(), 14), lastData].sort().pop();
  const span = Math.max(1, dayDiff(start, end));
  const ws = m.weights.map((x) => x[1]);
  const yMin = Math.floor(Math.min(c.goalWeight - 2, ...ws) / 5) * 5, yMax = Math.ceil(Math.max(c.startWeight + 2, ...ws) / 5) * 5;
  const W = 340, H = 220, P = { l: 30, r: 10, t: 10, b: 24 };
  const X = (iso) => P.l + (dayDiff(start, iso) / span) * (W - P.l - P.r);
  const Y = (w) => P.t + ((yMax - w) / (yMax - yMin)) * (H - P.t - P.b);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", dir: "ltr", role: "img", "aria-label": t("weight") });
  for (let w = yMin; w <= yMax; w += 5) {
    svg.append(s("line", { x1: P.l, x2: W - P.r, y1: Y(w), y2: Y(w), class: "grid" }), s("text", { x: P.l - 6, y: Y(w), class: "axis", "text-anchor": "end", "dominant-baseline": "central" }, nf(w)));
  }
  // month ticks
  const d0 = fromISO(start);
  for (let k = 0; k < 24; k++) {
    const md = new Date(d0.getFullYear(), d0.getMonth() + k + (k === 0 && d0.getDate() > 1 ? 1 : 0), 1, 12);
    const miso = toISO(md);
    if (miso > end) break;
    if (miso < start) continue;
    svg.append(s("text", { x: X(miso), y: H - 6, class: "axis", "text-anchor": "middle" }, new Intl.DateTimeFormat(L().locale, { month: "short" }).format(md)));
  }
  // goal line + plan
  svg.append(s("line", { x1: P.l, x2: W - P.r, y1: Y(c.goalWeight), y2: Y(c.goalWeight), class: "goal-line" }));
  svg.append(s("polyline", { points: `${X(start)},${Y(c.startWeight)} ${X(c.goalDate)},${Y(c.goalWeight)} ${X(end)},${Y(c.goalWeight)}`, class: "plan-line" }));
  // today
  const ti = todayISO();
  if (ti >= start && ti <= end) svg.append(s("line", { x1: X(ti), x2: X(ti), y1: P.t, y2: H - P.b, class: "today-line" }));
  // 7-day average + points
  if (m.weights.length > 1) svg.append(s("polyline", { points: m.weights.map(([d]) => `${X(d)},${Y(refWeight(m, d))}`).join(" "), class: "avg-line" }));
  for (const [d, w] of m.weights) svg.append(s("circle", { cx: X(d), cy: Y(w), r: 3.5, class: "wpt" }));
  return h("figure", { class: "chart-wrap" }, svg,
    h("figcaption", {},
      h("span", { class: "key-dot" }), t("actual"),
      h("span", { class: "key-line avg" }), t("avg7"),
      h("span", { class: "key-line plan" }), t("plan"),
      h("span", { class: "key-line goal" }), `${t("goal")} ${nf(c.goalWeight)} ${t("kg")}`));
}

function bpList() {
  const m = state.model;
  const rows = Object.entries(m.days).filter(([, d]) => d.bp).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
  if (!rows.length) return h("p", { class: "empty" }, t("noBp"));
  return h("ul", { class: "bp" }, rows.map(([d, v]) => h("li", {}, h("span", {}, fdate(d)),
    ["am", "pm"].filter((k) => v.bp[k]).map((k) => {
      const [sy, di] = v.bp[k];
      const st = sy >= 180 || di >= 110 ? "bad" : sy >= 140 || di >= 90 ? "warn" : "good";
      return h("span", { class: `chip ${st}` }, `${k.toUpperCase()} ${sy}/${di}`);
    }))));
}

/* ------------------------------------------------------------------ SLEEP */
function viewSleep() {
  const m = state.model, end = todayISO();
  const days = Array.from({ length: 14 }, (_, i) => addDays(end, i - 13));
  const logged = Object.keys(m.days).filter((d) => m.days[d].bed || m.days[d].wake).sort();
  const all = logged.map((d) => sleepFor(m, d));
  const bedN = all.filter((x) => x.bedLate != null), wakeN = all.filter((x) => x.wakeLate != null);
  const durs = all.filter((x) => x.dur != null).map((x) => x.dur);
  const last7 = logged.filter((d) => dayDiff(d, end) < 7).map((d) => sleepFor(m, d));
  const miss7 = last7.reduce((a, x) => a + (x.bedMiss ? 1 : 0) + (x.wakeMiss ? 1 : 0), 0);
  const den7 = last7.reduce((a, x) => a + (x.bedLate != null ? 1 : 0) + (x.wakeLate != null ? 1 : 0), 0);
  const pct = (a, b) => (b ? `${nf((a / b) * 100)}%` : t("empty"));
  return [
    section(t("last14"), sleepChart(days)),
    h("section", { class: "block" }, h("div", { class: "stats" },
      stat(t("nights"), nf(logged.length)),
      stat(t("bedOnTime"), pct(bedN.filter((x) => !x.bedMiss).length, bedN.length)),
      stat(t("wakeOnTime"), pct(wakeN.filter((x) => !x.wakeMiss).length, wakeN.length)),
      stat(t("avgSleep"), durs.length ? fdur(durs.reduce((a, b) => a + b, 0) / durs.length) : t("empty")),
      stat(t("missRate7"), pct(miss7, den7))),
      h("p", { class: "muted" }, sleepRulesText(m.cfg))),
  ];
}

function sleepRulesText(c) {
  let txt = t("sleepRule").replace("{bed}", c.bedTarget).replace("{wake}", c.wakeTarget).replace("{tol}", nf(c.toleranceMin));
  if (c.fixedWake && c.fixedWake.weekdays?.length) {
    const names = c.fixedWake.weekdays.map((d) => new Intl.DateTimeFormat(L().locale, { weekday: "long" }).format(new Date(2024, 0, d, 12)));
    const list = new Intl.ListFormat(L().locale, { type: "conjunction" }).format(names);
    txt += " " + t("fixedRule").replace("{days}", list).replace("{until}", fdate(c.fixedWake.until, { day: "numeric", month: "long" }));
  }
  return txt;
}

function sleepChart(days) {
  const m = state.model, c = m.cfg;
  const W = 340, H = 240, P = { l: 38, r: 6, t: 8, b: 26 };
  const SPAN = 16 * 60; // 20:00 → 12:00
  const off = (min) => clamp((((min - 1200) % 1440) + 1440) % 1440, 0, SPAN);
  const Y = (min) => P.t + (off(min) / SPAN) * (H - P.t - P.b);
  const cw = (W - P.l - P.r) / days.length;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", dir: "ltr", role: "img", "aria-label": t("last14") });
  svg.append(s("rect", { x: P.l, width: W - P.l - P.r, y: Y(toMin(c.bedTarget)), height: Y(toMin(c.wakeTarget)) - Y(toMin(c.bedTarget)), class: "band" }));
  for (const hr of [20, 23, 2, 6, 9, 12]) {
    const y = hr === 12 ? H - P.b : Y(hr * 60);
    svg.append(s("line", { x1: P.l, x2: W - P.r, y1: y, y2: y, class: "grid" }), s("text", { x: P.l - 6, y, class: "axis", "text-anchor": "end", "dominant-baseline": "central" }, `${pad(hr)}:00`));
  }
  days.forEach((d, i) => {
    const sl = sleepFor(m, d), x = P.l + i * cw;
    if (sl.fixed) svg.append(s("circle", { cx: x + cw / 2, cy: H - 4, r: 2.5, class: "fixed-dot" }));
    svg.append(s("text", { x: x + cw / 2, y: H - P.b + 12, class: "axis", "text-anchor": "middle" }, fromISO(d).getDate()));
    if (sl.bed == null || sl.wake == null) return;
    const y0 = Y(sl.bed), y1 = Y(sl.wake);
    const st = sl.bedMiss || sl.wakeMiss ? (sl.fixed && sl.wakeMiss ? "bad" : "warn") : "good";
    svg.append(s("rect", { x: x + cw * 0.2, width: cw * 0.6, y: Math.min(y0, y1), height: Math.max(2, Math.abs(y1 - y0)), rx: 3, class: `sbar s-${st}` }));
  });
  return h("figure", { class: "chart-wrap" }, svg,
    h("figcaption", {}, h("span", { class: "key-band" }), `${c.bedTarget}–${c.wakeTarget}`, h("span", { class: "key-dot fixed" }), t("mustWake")));
}

/* ------------------------------------------------------------------ TRAINING */
function viewTraining() {
  const m = state.model;
  const sessions = Object.entries(m.workouts).flatMap(([d, ws]) => ws.map((w) => ({ ...w, d }))).sort((a, b) => b.d.localeCompare(a.d));
  if (!sessions.length) return section(t("sessions"), h("p", { class: "empty" }, t("noSessions")));
  const prog = {};
  for (const sx of [...sessions].reverse()) for (const it of sx.items || []) {
    if (it.kg == null) continue;
    const p = (prog[it.ex] ||= { first: it.kg, best: it.kg, n: 0 });
    p.best = Math.max(p.best, it.kg); p.n++;
  }
  return [
    section(t("sessions"), h("ul", { class: "sessions" }, sessions.map((w) => h("li", {},
      h("details", { open: sessions[0] === w || null },
        h("summary", {}, h("strong", {}, fdate(w.d)), h("span", { class: "num" }, w.start || ""), h("span", { class: "num" }, fdur(w.minutes))),
        h("ul", { class: "ex" }, (w.items || []).map((it) => h("li", {},
          h("span", {}, tx(EX[it.ex]) || it.ex),
          h("span", { class: "num" }, [
            it.kg != null ? `${nf(it.kg, 1)} ${t("kg")}` : null,
            it.reps != null ? `${nf(it.reps)} ${t("reps")}${it.perArm ? " " + t("perArm") : ""}` : null,
            it.sec != null ? `${nf(it.sec)} ${t("sec")}` : null,
            it.min != null ? fdur(it.min) : null,
            it.km != null ? `${nf(it.km, 2)} km` : null,
          ].filter(Boolean).join("  ")),
          it.note ? h("small", {}, tx(it.note)) : null)))))))),
    section(t("progress"), h("table", { class: "ftable" },
      h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, t("first")), h("th", {}, t("best")))),
      h("tbody", {}, Object.entries(prog).map(([ex, p]) => h("tr", { class: p.best > p.first ? "s-good" : "" },
        h("th", {}, tx(EX[ex]) || ex), h("td", { class: "num" }, `${nf(p.first, 1)} ${t("kg")}`), h("td", { class: "num" }, `${nf(p.best, 1)} ${t("kg")}`)))))),
  ];
}

/* ------------------------------------------------------------------ IndexedDB for the remembered key */
const idb = {
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("kompass", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("k");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tr = db.transaction("k", mode);
      const req = fn(tr.objectStore("k"));
      tr.oncomplete = () => res(req && req.result);
      tr.onerror = () => rej(tr.error);
    });
  },
  get(k) { return this.tx("readonly", (st) => st.get(k)); },
  set(k, v) { return this.tx("readwrite", (st) => st.put(v, k)); },
  del(k) { return this.tx("readwrite", (st) => st.delete(k)); },
};

/* ------------------------------------------------------------------ refresh when coming back to the app */
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && state.priv) {
    try { await loadData(); state.date = state.date || todayISO(); renderApp(); } catch { /* keep what we have */ }
  }
});

boot();
