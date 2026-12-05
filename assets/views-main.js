// Home, week plan, projects and areas.
import { state, h, s, addDays, todayISO, dayDiff, fromISO, isoWeekday, mondayOf, toMin, nowMin, clamp, t, tx, nf, fdate, fdur, fh, fill, go, link, section, stat, chevron, icon, bar } from "./ui.js";
import { CATS } from "./i18n.js";
import { M, cat, project, targetsFor, totalsFor, ratioStatus, sleepFor, mealTiming, actualMinutes, weekDays, dayScore, planBlocks, nowAndNext, projectHours, projectPlanHours, thisWeek } from "./model.js";
import { viewToday, viewFood, viewWeight, viewSleep, viewTraining, lateChip } from "./views-body.js";

/* ------------------------------------------------------------------ areas */
export const AREAS = [
  { id: "body", icon: "M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z" },
  { id: "mind", icon: "M12 3a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V17h8v-3.5c1-1 2-2.5 2-4.5a6 6 0 0 0-6-6zM9 21h6" },
  { id: "learning", icon: "M3 7l9-4 9 4-9 4-9-4zM7 9v5c0 1.7 2.2 3 5 3s5-1.3 5-3V9" },
  { id: "work", icon: "M4 8h16v11H4zM9 8V5h6v3M4 13h16" },
  { id: "people", icon: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15.5c3 0 8 1 8 4.5" },
  { id: "basics", icon: "M4 11l8-7 8 7v9H4zM10 20v-5h4v5" },
];
const GENERIC_AREA = { sleep: "body", meal: "body", training: "body", routine: "body", uni: "learning", job: "work", project: "work", planning: "basics", chores: "basics", social: "people", personal: "mind", leisure: "mind", other: "basics" };
export const areaOf = (key) => cat(key).area || GENERIC_AREA[key] || "basics";
const areaHours = (area, dates) => dates.reduce((a, d) => {
  const act = actualMinutes(M(), d);
  return a + Object.entries(act).filter(([k]) => k !== "sleep" && areaOf(k) === area).reduce((x, [, v]) => x + v, 0) / 60;
}, 0);
const catHours = (key, dates) => dates.reduce((a, d) => a + (actualMinutes(M(), d)[key] || 0) / 60, 0);
const upcoming = (pred, n = 3) => M().events.filter((e) => (e.end || e.date) >= todayISO() && pred(e)).slice(0, n);

function countdown(iso) {
  const n = dayDiff(todayISO(), iso);
  if (n < 0) return t("overdue");
  if (n === 0) return t("today");
  if (n === 1) return t("tomorrow");
  if (state.lang === "ar") return n === 2 ? "بعد يومين" : n <= 10 ? `بعد ${nf(n)} أيام` : `بعد ${nf(n)} يوم`;
  return fill(t("inDays"), { n: nf(n) });
}
const modeChip = (mode) => h("span", { class: `chip mode-${mode}` }, t(`mode_${mode}`));

/* ------------------------------------------------------------------ HOME */
export function viewHome() {
  const m = M(), iso = todayISO();
  const hr = new Date().getHours();
  const greet = t(hr < 12 ? "goodMorning" : hr < 18 ? "goodDay" : "goodEvening");
  return [
    h("header", { class: "intro" },
      h("p", { class: "intro-date" }, fdate(iso, { weekday: "long", day: "numeric", month: "long" })),
      h("h1", {}, m.cfg.name ? `${greet}، ${tx(m.cfg.name)}`.replace("،", state.lang === "ar" ? "،" : ",") : greet),
      h("p", { class: "intro-line" }, summaryLine(iso))),
    nowNextCard(iso),
    section(t("activeProjects"), projectCards()),
    section(t("areasTitle"), areaGrid()),
    upcomingList(),
  ];
}

function summaryLine(iso) {
  const m = M();
  const parts = [];
  const sl = sleepFor(m, iso);
  parts.push(sl.dur != null ? fill(t("sumSlept"), { d: fdur(sl.dur) }) : t("sumNoSleep"));
  const tot = totalsFor(m, iso), tg = targetsFor(m, iso);
  parts.push(tot.n ? fill(t("sumAte"), { a: nf(tot.kcal), b: nf(tg.kcal) }) : t("sumNoFood"));
  parts.push((m.workouts[iso] || []).length ? t("sumTrained") : t("sumNoTraining"));
  const sep = state.lang === "ar" ? "، " : ", ";
  return parts.join(sep) + ".";
}

function nowNextCard(iso) {
  const m = M();
  const { now, next } = nowAndNext(m, iso, nowMin());
  if (!m.plans[iso]) return h("section", { class: "nownext empty-plan" }, h("p", {}, t("noPlanToday")));
  const row = (label, b, sub) => b ? h("div", { class: "nn-row", style: { "--c": cat(b.cat).color } },
    h("span", { class: "nn-label" }, label),
    h("strong", {}, tx(b.label) || tx(cat(b.cat))),
    h("span", { class: "nn-time num", dir: "ltr" }, `${b.start}–${b.end}`),
    sub ? h("span", { class: "nn-sub" }, sub) : null) : null;
  const nm = nowMin();
  return h("section", { class: "nownext", "aria-label": t("nowLabel") },
    row(t("nowLabel"), now, now ? fill(t("endsIn"), { d: fdur((toMin(now.end) > toMin(now.start) ? toMin(now.end) : 1440) - nm) }) : null),
    !now ? h("p", { class: "nn-free" }, t("freeNow")) : null,
    row(t("nextLabel"), next, next ? fill(t("startsIn"), { d: fdur(toMin(next.start) - nm) }) : null),
    link(`week/${mondayOf(iso)}`, { class: "nn-more" }, t("openWeek")));
}

function projectCards(filter) {
  const m = M();
  const order = { focus: 0, maintain: 1, planned: 2, paused: 3, done: 4 };
  const list = (m.cfg.projects || []).filter((p) => (filter ? filter(p) : ["focus", "maintain"].includes(p.mode))).sort((a, b) => order[a.mode] - order[b.mode] || String(a.deadline || "9").localeCompare(String(b.deadline || "9")));
  if (!list.length) return h("p", { class: "empty" }, t("noProjects"));
  const wk = thisWeek();
  return h("ul", { class: "pcards" }, list.map((p) => {
    const plan = projectPlanHours(m, p, wk), act = projectHours(m, p, wk);
    return h("li", { style: { "--c": cat(p.cat).color } }, link(`projects/${p.id}`, { class: "pcard" },
      h("div", { class: "pc-top" }, h("strong", {}, tx(p.name)), modeChip(p.mode)),
      h("div", { class: "pc-meta" },
        p.deadline ? h("span", { class: "num" }, countdown(p.deadline)) : h("span", { class: "muted" }, t("noDeadline")),
        plan || act ? h("span", { class: "num" }, fill(t("weekHours"), { a: fh(act), b: fh(plan) })) : null),
      plan ? bar(act, plan, act >= plan * 0.8 ? "good" : "") : null));
  }));
}

function areaGrid() {
  const m = M(), iso = todayISO(), wk = thisWeek();
  const metric = {
    body: () => { const tot = totalsFor(m, iso), tg = targetsFor(m, iso); return [tot.n ? `${nf(tot.kcal)} / ${nf(tg.kcal)}` : t("empty"), t("kcalToday")]; },
    mind: () => [fh(areaHours("mind", wk)), t("thisWeek")],
    learning: () => { const e = upcoming((x) => x.kind === "exam", 1)[0]; return e ? [countdown(e.date), fill(t("nextExam"), { x: tx(e.title) })] : [fh(areaHours("learning", wk)), t("thisWeek")]; },
    work: () => [`${nf(catHours("job", wk), 1)} / ${nf(m.cfg.jobHoursWeek || 30)} ${t("h")}`, t("jobThisWeek")],
    people: () => [fh(areaHours("people", wk)), t("thisWeek")],
    basics: () => { const e = upcoming((x) => x.kind === "appointment", 1)[0]; return e ? [countdown(e.date), tx(e.title)] : [t("empty"), t("nextAppt")]; },
  };
  return h("ul", { class: "agrid" }, AREAS.map((a) => {
    const [v, sub] = metric[a.id]();
    return h("li", {}, link(`areas/${a.id}`, { class: "acard" },
      h("span", { class: "a-icon" }, icon(a.icon, 20)),
      h("span", { class: "a-name" }, t(`area_${a.id}`)),
      h("strong", { class: "num" }, v),
      h("span", { class: "a-sub" }, sub)));
  }));
}

function upcomingList() {
  const ev = upcoming(() => true, 5);
  if (!ev.length) return null;
  return section(t("upcoming"), eventList(ev));
}

export function eventList(ev) {
  return h("ul", { class: "events" }, ev.map((e) => h("li", { class: `ev ev-${e.kind}` },
    h("span", { class: "ev-date" }, h("b", { class: "num" }, fromISO(e.date).getDate()), h("small", {}, fdate(e.date, { month: "short" }))),
    h("span", { class: "ev-body" },
      h("strong", {}, tx(e.title)),
      h("small", {},
        e.time ? h("bdi", { dir: "ltr" }, `${e.time}${e.until ? "–" + e.until : ""}`) : null,
        e.time && (e.end || e.place) ? "  " : null,
        [e.end && e.end !== e.date ? `${t("until")} ${fdate(e.end)}` : null, tx(e.place)].filter(Boolean).join("  ")),
      e.note ? h("small", { class: "ev-note" }, tx(e.note)) : null),
    h("span", { class: "ev-count num" }, countdown(e.date)))));
}

/* ------------------------------------------------------------------ DAY */
export function viewDay() {
  return [dateBar(), ...viewToday(), section(t("planVsActual"), planVsActual(state.date))];
}

function dateBar() {
  const iso = state.date, today = todayISO();
  return h("div", { class: "datebar" },
    link(`day/${addDays(iso, -1)}`, { class: "icon-btn flip", "aria-label": t("prevDay") }, chevron()),
    link(`day/${today}`, { class: "date-label", title: t("goToday") },
      h("strong", {}, iso === today ? t("today") : fdate(iso, { weekday: "long" })),
      h("span", {}, fdate(iso, { day: "numeric", month: "long", year: "numeric" }))),
    link(`day/${addDays(iso, 1)}`, { class: "icon-btn", "aria-label": t("nextDay") }, chevron(true)));
}

export function planVsActual(iso) {
  const m = M();
  const bl = planBlocks(m, iso);
  const sc = dayScore(m, iso);
  const act = actualMinutes(m, iso);
  const p = m.plans[iso] || {};
  const budgets = Object.entries(p.budgets || {});
  return [
    !bl.length ? h("p", { class: "empty" }, t("noPlan")) : h("ol", { class: "timeline plan" }, bl.map((b) => {
      const a = toMin(b.start), e = toMin(b.end);
      return h("li", { style: { "--c": cat(b.cat).color } },
        h("span", { class: "tl-time num" }, `${b.approx ? "≈ " : ""}${b.start}–${b.end}`),
        h("span", { class: "tl-label" }, tx(b.label) || tx(cat(b.cat))),
        h("span", { class: "tl-dur num" }, fdur((e > a ? e : 1440) - a)));
    })),
    budgets.length ? h("div", { class: "budgets" }, budgets.map(([k, hrs]) => {
      const done = (act[k] || 0) / 60;
      return h("div", { class: "bud", style: { "--c": cat(k).color } },
        h("div", { class: "bud-head" }, h("span", {}, tx(cat(k))), h("span", { class: "num" }, `${fh(done)} / ${fh(hrs)}`)),
        bar(done, hrs, done >= hrs * 0.8 ? "good" : ""));
    })) : null,
    sc.total ? h("div", { class: "checks" },
      h("p", { class: "score" }, h("strong", { class: "num" }, `${nf(sc.passed)} / ${nf(sc.total)}`), " ", t("checksPassed")),
      h("ul", {}, sc.checks.map((c) => h("li", { class: c.ok ? "ok" : "miss" }, h("span", { class: `chip ${c.ok ? "good" : "warn"}` }, c.ok ? t("onTime") : t("missed")), " ", checkLabel(c.key))))) : null,
  ];
}
function checkLabel(key) {
  if (key === "bed") return t("bed");
  if (key === "wake") return t("woke");
  if (key.startsWith("meal ")) return `${t("meal")} ${key.slice(5)}`;
  return tx(cat(key));
}

/* ------------------------------------------------------------------ WEEK */
export function viewWeek() {
  const m = M();
  const mon = state.week, days = weekDays(mon), today = todayISO();
  const sel = state.date && days.includes(state.date) ? state.date : days.includes(today) ? today : mon;
  const totals = {};
  for (const d of days) for (const [k, v] of Object.entries((m.plans[d] || {}).budgets || {})) totals[k] = (totals[k] || 0) + v;
  return [
    h("div", { class: "datebar" },
      link(`week/${addDays(mon, -7)}`, { class: "icon-btn flip", "aria-label": t("prevWeek") }, chevron()),
      link(`week/${mondayOf(today)}`, { class: "date-label" },
        h("strong", {}, fill(t("weekOf"), { d: fdate(mon, { day: "numeric", month: "short" }) })),
        h("span", {}, `${fdate(mon, { day: "numeric", month: "short" })} – ${fdate(addDays(mon, 6), { day: "numeric", month: "short" })}`)),
      link(`week/${addDays(mon, 7)}`, { class: "icon-btn", "aria-label": t("nextWeek") }, chevron(true))),
    h("ol", { class: "daystrip" }, days.map((d) => {
      const sc = dayScore(m, d);
      const r = sc.total ? sc.passed / sc.total : null;
      return h("li", { class: `${d === sel ? "sel" : ""} ${d === today ? "is-today" : ""}` },
        h("button", { type: "button", onclick: () => { state.date = d; go(`week/${mon}`); } },
          h("span", { class: "ds-wd" }, fdate(d, { weekday: "short" })),
          h("b", { class: "num" }, fromISO(d).getDate()),
          scoreRing(r)));
    })),
    Object.keys(totals).length ? section(t("weekBudgets"), h("div", { class: "budgets" }, Object.entries(totals).map(([k, hrs]) => {
      const done = catHours(k, days.filter((d) => d <= today));
      return h("div", { class: "bud", style: { "--c": cat(k).color } },
        h("div", { class: "bud-head" }, h("span", {}, tx(cat(k))), h("span", { class: "num" }, `${fh(done)} / ${fh(hrs)}`)),
        bar(done, hrs, done >= hrs * 0.8 ? "good" : ""));
    }))) : null,
    section(fdate(sel, { weekday: "long", day: "numeric", month: "long" }), planVsActual(sel), link(`day/${sel}`, { class: "text-link" }, t("openDay"))),
  ];
}
function scoreRing(r) {
  const R = 9, C = 2 * Math.PI * R;
  return s("svg", { viewBox: "0 0 24 24", width: 22, height: 22, class: "sring", "aria-hidden": "true" },
    s("circle", { cx: 12, cy: 12, r: R, class: "sr-track" }),
    r == null ? null : s("circle", { cx: 12, cy: 12, r: R, class: `sr-fill ${r >= 0.8 ? "good" : r >= 0.5 ? "mid" : "warn"}`, "stroke-dasharray": `${C * r} ${C}`, transform: "rotate(-90 12 12)" }));
}

/* ------------------------------------------------------------------ PROJECTS */
export function viewProjects(id) {
  if (id) return projectDetail(project(id));
  return [
    h("header", { class: "page-head" }, h("h1", {}, t("projects")), h("p", { class: "muted" }, t("projectsIntro"))),
    section(t("mode_focus"), projectCards((p) => p.mode === "focus")),
    section(t("mode_maintain"), projectCards((p) => p.mode === "maintain")),
    section(`${t("mode_planned")} / ${t("mode_paused")}`, projectCards((p) => ["planned", "paused"].includes(p.mode))),
  ];
}

function projectDetail(p) {
  if (!p) return h("p", { class: "empty" }, t("notFound"));
  const m = M(), today = todayISO();
  const wk = thisWeek();
  const plan = projectPlanHours(m, p, wk), act = projectHours(m, p, wk);
  const weeks = Array.from({ length: 6 }, (_, i) => weekDays(addDays(mondayOf(today), (i - 5) * 7)));
  const max = Math.max(1, ...weeks.map((w) => Math.max(projectPlanHours(m, p, w), projectHours(m, p, w))));
  const W = 320, H = 110, bw = 30, gap = (W - 6 * bw) / 6;
  const chart = s("svg", { viewBox: `0 0 ${W} ${H + 20}`, class: "chart", dir: "ltr", role: "img", "aria-label": t("last6weeks") });
  weeks.forEach((w, i) => {
    const x = gap / 2 + i * (bw + gap), pl = projectPlanHours(m, p, w), ac = projectHours(m, p, w);
    if (pl) chart.append(s("rect", { x, y: H - (pl / max) * H, width: bw, height: (pl / max) * H, rx: 3, class: "plan-bar" }));
    if (ac) chart.append(s("rect", { x: x + 5, y: H - (ac / max) * H, width: bw - 10, height: (ac / max) * H, rx: 2, class: "act-bar", fill: cat(p.cat).color }));
    chart.append(s("text", { x: x + bw / 2, y: H + 14, class: "axis", "text-anchor": "middle" }, fdate(w[0], { day: "numeric", month: "numeric" })));
  });
  const ms = [...(p.milestones || []), ...m.events.filter((e) => e.project === p.id).map((e) => ({ date: e.date, label: e.title }))].sort((a, b) => a.date.localeCompare(b.date));
  return [
    link("projects", { class: "back" }, chevron(), t("projects")),
    h("header", { class: "page-head", style: { "--c": cat(p.cat).color } },
      h("h1", {}, tx(p.name)), h("p", {}, modeChip(p.mode), " ", h("span", { class: "muted" }, t(`area_${p.area || areaOf(p.cat)}`)))),
    p.goal ? h("p", { class: "lead" }, tx(p.goal)) : null,
    h("div", { class: "stats" },
      stat(t("deadline"), p.deadline ? fdate(p.deadline, { day: "numeric", month: "short", year: "numeric" }) : t("noDeadline"), p.deadline ? h("span", { class: "muted" }, countdown(p.deadline)) : null),
      plan || act ? stat(t("thisWeek"), `${fh(act)} / ${fh(plan)}`) : null),
    p.weekly ? section(t("rhythm"), h("p", {}, tx(p.weekly))) : null,
    p.next ? section(t("nextStep"), h("p", {}, tx(p.next))) : null,
    p.chapters ? section(t("chapters"), chapterGrid(p)) : null,
    section(t("last6weeks"), h("figure", { class: "chart-wrap" }, chart, h("figcaption", {}, h("span", { class: "key-band plan" }), t("planned"), h("span", { class: "key-band act", style: { background: cat(p.cat).color } }), t("actualDone")))),
    ms.length ? section(t("milestones"), h("ul", { class: "milestones" }, ms.map((x) => h("li", { class: x.date < today ? "past" : "" },
      h("span", { class: "num" }, fdate(x.date, { day: "numeric", month: "short", year: "numeric" })), h("span", {}, tx(x.label)))))) : null,
  ];
}

function chapterGrid(p) {
  const m = M(), today = todayISO();
  const st = {};
  for (const r of m.progress.filter((x) => x.project === p.id)) st[r.item] = r.status;
  const done = p.chapters.filter((c) => st[c.n] === "done").length;
  return [
    h("p", { class: "muted" }, fill(t("chaptersDone"), { a: nf(done), b: nf(p.chapters.length) })),
    h("ol", { class: "chapters" }, p.chapters.map((c) => {
      const status = st[c.n] === "done" ? "done" : st[c.n] === "almost" ? "almost" : today >= c.start && today <= c.end ? "now" : c.end < today ? "late" : "next";
      return h("li", { class: `ch ch-${status}`, title: `${fdate(c.start)} – ${fdate(c.end)}` },
        h("b", { class: "num" }, nf(c.n)), h("small", { class: "num", dir: "ltr" }, fdate(c.end, { day: "numeric", month: "numeric" })));
    })),
    h("p", { class: "legend-row" }, ["done", "almost", "now", "next"].map((k) => h("span", {}, h("i", { class: `dot ch-${k}` }), t(`ch_${k}`)))),
  ];
}

/* ------------------------------------------------------------------ AREAS */
function foodDateBar() {
  const iso = state.date || todayISO(), today = todayISO();
  const to = (d) => { state.date = d; go("areas/body/food"); };
  return h("div", { class: "datebar small" },
    h("button", { type: "button", class: "icon-btn flip", "aria-label": t("prevDay"), onclick: () => to(addDays(iso, -1)) }, chevron()),
    h("button", { type: "button", class: "date-label", onclick: () => to(today) },
      h("strong", {}, iso === today ? t("today") : fdate(iso, { weekday: "long" })),
      h("span", {}, fdate(iso, { day: "numeric", month: "long" }))),
    h("button", { type: "button", class: "icon-btn", "aria-label": t("nextDay"), onclick: () => to(addDays(iso, 1)) }, chevron(true)));
}

const BODY_TABS = [["food", viewFood], ["weight", viewWeight], ["sleep", viewSleep], ["training", viewTraining]];

export function viewAreas(area, sub) {
  if (!area) return [h("header", { class: "page-head" }, h("h1", {}, t("areas")), h("p", { class: "muted" }, t("areasIntro"))), areaGrid()];
  const head = [link("areas", { class: "back" }, chevron(), t("areas")), h("header", { class: "page-head" }, h("h1", {}, t(`area_${area}`)))];
  const projs = (M().cfg.projects || []).filter((p) => (p.area || areaOf(p.cat)) === area);
  const projSec = projs.length ? section(t("projects"), projectCards((p) => projs.includes(p))) : null;
  const wk = thisWeek();
  if (area === "body") {
    const tab = BODY_TABS.find(([k]) => k === sub) || BODY_TABS[0];
    if (tab[0] === "food" && !state.date) state.date = todayISO();
    return [...head,
      h("nav", { class: "seg", "aria-label": t("area_body") }, BODY_TABS.map(([k]) => link(`areas/body/${k}`, { class: k === tab[0] ? "on" : "", "aria-current": k === tab[0] ? "page" : null }, t(k)))),
      tab[0] === "food" ? foodDateBar() : null,
      tab[1](), projSec];
  }
  if (area === "learning") {
    const exams = upcoming((e) => e.kind === "exam", 20);
    return [...head,
      h("div", { class: "stats" }, stat(t("thisWeek"), fh(areaHours("learning", wk))), exams[0] ? stat(t("nextExamShort"), countdown(exams[0].date)) : null),
      section(t("exams"), exams.length ? eventList(exams) : h("p", { class: "empty" }, t("noExams"))),
      projSec];
  }
  if (area === "work") {
    const days = wk.filter((d) => (M().plans[d]?.blocks || []).some((b) => b.cat === "job"));
    return [...head,
      h("div", { class: "stats" }, stat(t("jobThisWeek"), `${nf(catHours("job", wk), 1)} / ${nf(M().cfg.jobHoursWeek || 30)} ${t("h")}`)),
      section(t("workDays"), days.length ? h("ul", { class: "workdays" }, days.map((d) => h("li", {}, h("strong", {}, fdate(d)),
        h("span", { class: "num", dir: "ltr" }, (M().plans[d].blocks || []).filter((b) => b.cat === "job").map((b) => `${b.start}–${b.end}`).join(", "))))) : h("p", { class: "empty" }, t("noPlan"))),
      projSec];
  }
  if (area === "basics") {
    return [...head,
      section(t("appointments"), eventList(upcoming((e) => e.kind === "appointment" || e.kind === "deadline", 10))),
      section(t("trips"), eventList(upcoming((e) => e.kind === "trip" || e.kind === "holiday", 10))),
      projSec];
  }
  if (area === "mind") {
    const moods = Object.entries(M().days).filter(([, d]) => d.mood).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
    return [...head,
      h("div", { class: "stats" }, stat(t("thisWeek"), fh(areaHours("mind", wk)))),
      section(t("mood"), moods.length ? h("ul", { class: "moods" }, moods.map(([d, v]) => h("li", {}, h("span", {}, fdate(d)), h("b", { class: "num" }, `${nf(v.mood)}/10`)))) : h("p", { class: "empty" }, t("noMood"))),
      projSec];
  }
  return [...head, h("div", { class: "stats" }, stat(t("thisWeek"), fh(areaHours(area, wk)))), h("p", { class: "muted" }, t("areaSoon")), projSec];
}
