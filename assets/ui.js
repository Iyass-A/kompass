// Shared state, DOM helpers and formatting.
import { LANGS, T } from "./i18n.js";

export const state = {
  lang: localStorage.getItem("kompass.lang") || "ar",
  route: [],
  date: null, // day page
  week: null, // Monday of the week page
  keys: null,
  priv: null,
  model: null,
  animate: true,
};

const SVGNS = "http://www.w3.org/2000/svg";
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, kids);
  return el;
}
export function s(tag, props = {}, ...kids) {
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

/* dates */
export const pad = (n) => String(n).padStart(2, "0");
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
export const todayISO = () => toISO(new Date());
export const dayDiff = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
export const isoWeekday = (iso) => ((fromISO(iso).getDay() + 6) % 7) + 1; // Mon = 1 … Sun = 7
export const mondayOf = (iso) => addDays(iso, 1 - isoWeekday(iso));
export const toMin = (hhmm) => { if (!hhmm) return null; const [a, b] = hhmm.split(":").map(Number); return a * 60 + b; };
export const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
export const norm = (x) => ((((x + 720) % 1440) + 1440) % 1440) - 720;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* language */
export const L = () => LANGS.find((l) => l.code === state.lang) || LANGS[0];
export const t = (k) => T[state.lang][k] ?? T.en[k] ?? k;
export const tx = (obj) => (obj == null ? "" : typeof obj === "string" ? obj : obj[state.lang] ?? obj.en ?? Object.values(obj)[0]);
export const nf = (n, d = 0) => (n == null || Number.isNaN(n) ? t("empty") : new Intl.NumberFormat(L().locale, { maximumFractionDigits: d, minimumFractionDigits: d }).format(n));
export const fdate = (iso, opts = { weekday: "short", day: "numeric", month: "short" }) => new Intl.DateTimeFormat(L().locale, opts).format(fromISO(iso));
export function fdur(min) {
  if (min == null) return t("empty");
  const m = Math.round(Math.abs(min)), hh = Math.floor(m / 60), mm = m % 60;
  if (!hh) return `${nf(mm)} ${t("min")}`;
  return mm ? `${nf(hh)} ${t("h")} ${nf(mm)} ${t("min")}` : `${nf(hh)} ${t("h")}`;
}
export const fh = (hours) => fdur(Math.round((hours || 0) * 60));
export const fill = (str, vars) => str.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

/* navigation */
export function go(path) {
  if (location.hash !== `#/${path}`) location.hash = `#/${path}`;
  else window.dispatchEvent(new HashChangeEvent("hashchange"));
}
export const link = (path, props, ...kids) => h("a", { href: `#/${path}`, ...props }, ...kids);

/* small building blocks */
export function section(title, ...body) {
  return h("section", { class: "block" }, title ? h("h2", {}, title) : null, ...body);
}
export function stat(label, value, extra) {
  return h("div", { class: "stat" }, h("span", { class: "stat-label" }, label), h("strong", { class: "num" }, value), extra || null);
}
export function chevron(next) {
  return s("svg", { viewBox: "0 0 24 24", width: 20, height: 20, "aria-hidden": "true", class: next ? "chev next" : "chev prev" },
    s("path", { d: next ? "M9 5l7 7-7 7" : "M15 5l-7 7 7 7", class: "stroke" }));
}
export function icon(d, size = 22) {
  return s("svg", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" }, s("path", { d, class: "stroke" }));
}
export function compassMark(size = 28) {
  return s("svg", { viewBox: "0 0 48 48", width: size, height: size, class: "mark", "aria-hidden": "true" },
    s("circle", { cx: 24, cy: 24, r: 21, class: "mark-ring" }),
    s("path", { d: "M24 7 L29 24 L24 41 L19 24 Z", class: "mark-needle" }),
    s("path", { d: "M24 7 L29 24 L19 24 Z", class: "mark-north" }),
    s("circle", { cx: 24, cy: 24, r: 2.6, class: "mark-pin" }));
}
export function bar(value, max, cls = "") {
  const r = max ? value / max : 0;
  return h("div", { class: `mini-track ${cls}` }, h("div", { class: "mini-fill", style: { width: `${clamp(r, 0, 1) * 100}%` } }));
}
