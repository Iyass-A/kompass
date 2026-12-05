// Body and day views: the day compass, food, weight, sleep and training.
import { state, h, s, pad, addDays, fromISO, todayISO, dayDiff, toMin, clamp, L, t, tx, nf, fdate, fdur, section, stat } from "./ui.js";
import { EX } from "./i18n.js";
import { cat, refWeight, targetsFor, planWeight, totalsFor, ratioStatus, sleepFor, sleepTargets, isFixedDay, mealTiming } from "./model.js";

/* ------------------------------------------------------------------ TODAY */
export function viewToday() {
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


/** The day compass: outer ring = 24 hours of the day, inner ring = calories against target. */
export function dayDial(iso, tg, tot) {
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
  const stg = sleepTargets(m, iso);
  const tb = toMin(stg.bed), tw = toMin(stg.wake);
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

export function timeUse(iso) {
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

export function nutritionBars(tg, tot) {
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

export function lateChip(late, miss) {
  if (late == null) return null;
  const word = Math.abs(late) <= 0 ? t("onTime") : late > 0 ? t("late") : t("early");
  const cls = miss ? "chip warn" : "chip good";
  return h("span", { class: cls }, late === 0 ? t("onTime") : `${fdur(late)} ${word}`);
}

export function sleepRow(iso) {
  const d = state.model.days[iso] || {};
  const sl = sleepFor(state.model, iso);
  const badge = sl.fixed ? h("p", { class: `badge${sl.wakeMiss ? " bad" : ""}` }, t("mustWake")) : null;
  if (sl.bed == null && sl.wake == null) return [badge, h("p", { class: "empty" }, t("noSleep"))];
  return [badge, h("div", { class: "stats" },
    stat(t("bed"), d.bed || t("empty"), lateChip(sl.bedLate, sl.bedMiss)),
    stat(t("woke"), d.wake || t("empty"), lateChip(sl.wakeLate, sl.wakeMiss)),
    stat(t("duration"), fdur(sl.dur)))];
}


export function trainingRow(iso) {
  const ws = state.model.workouts[iso] || [];
  if (!ws.length) return h("p", { class: "empty" }, t("noTraining"));
  return ws.map((w) => h("div", { class: "stats" },
    stat(tx(w.title) || t("training"), w.start || t("empty")),
    stat(t("duration"), fdur(w.minutes)),
    stat(t("exercises"), nf((w.items || []).length))));
}

export function mealList(iso, open) {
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

export function timelineList(iso) {
  const m = state.model;
  const rows = [];
  const sl = sleepFor(m, iso), d = m.days[iso] || {};
  if (sl.wake != null) rows.push({ start: sl.bed != null && sl.bed < 720 ? d.bed : "00:00", end: d.wake, cat: "sleep", label: cat("sleep") });
  for (const b of m.blocks[iso] || []) rows.push(b);
  const next = sleepFor(m, addDays(iso, 1)), nd = m.days[addDays(iso, 1)] || {};
  if (next.bed != null && next.bed >= 720) rows.push({ start: nd.bed, end: "24:00", cat: "sleep", label: cat("sleep") });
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

export function extras(iso, tot) {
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
export function viewFood() {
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

export function weekBars(iso, key) {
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

export function howTargets(tg) {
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
export function viewWeight() {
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

export function weightChart() {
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

export function bpList() {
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
export function viewSleep() {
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

export function sleepRulesText(c) {
  let txt = t("sleepRule").replace("{bed}", c.bedTarget).replace("{wake}", c.wakeTarget).replace("{tol}", nf(c.toleranceMin));
  if (c.fixedWake && c.fixedWake.weekdays?.length) {
    const names = c.fixedWake.weekdays.map((d) => new Intl.DateTimeFormat(L().locale, { weekday: "long" }).format(new Date(2024, 0, d, 12)));
    const list = new Intl.ListFormat(L().locale, { type: "conjunction" }).format(names);
    txt += " " + t("fixedRule").replace("{days}", list).replace("{until}", fdate(c.fixedWake.until, { day: "numeric", month: "long" }));
  }
  return txt;
}

export function sleepChart(days) {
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
export function viewTraining() {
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

