import { unlock, openBatch } from "./crypto.js";
import { LANGS } from "./i18n.js";
import { state, h, L, t, todayISO, mondayOf, compassMark, icon } from "./ui.js";
import { buildModel } from "./model.js";
import { viewHome, viewDay, viewWeek, viewProjects, viewAreas } from "./views-main.js";

const app = document.getElementById("app");

/* ------------------------------------------------------------------ boot */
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
    try { await loadData(); return render(); } catch { await idb.del("priv").catch(() => {}); state.priv = null; }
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
  state.priv ? render() : renderLock();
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
      state.animate = true;
      render();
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

/* ------------------------------------------------------------------ router + shell */
const NAV = [
  { id: "home", icon: "M4 11l8-7 8 7v9H4zM10 20v-5h4v5" },
  { id: "day", icon: "M12 3v2M12 19v2M3 12h2M19 12h2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" },
  { id: "week", icon: "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4" },
  { id: "projects", icon: "M5 4v16M5 5h11l-2 3.5 2 3.5H5" },
  { id: "areas", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
];

function parseRoute() {
  const parts = (location.hash.replace(/^#\/?/, "") || "home").split("/").filter(Boolean);
  const [view, a, b] = parts;
  if (view === "day") state.date = /^\d{4}-\d{2}-\d{2}$/.test(a || "") ? a : todayISO();
  if (view === "week") state.week = /^\d{4}-\d{2}-\d{2}$/.test(a || "") ? mondayOf(a) : mondayOf(todayISO());
  if (view === "areas" && a === "body" && !state.date) state.date = todayISO();
  return { view: NAV.some((n) => n.id === view) ? view : "home", a, b };
}

function render() {
  const r = parseRoute();
  const views = {
    home: () => viewHome(),
    day: () => viewDay(),
    week: () => viewWeek(),
    projects: () => viewProjects(r.a),
    areas: () => viewAreas(r.a, r.b),
  };
  const header = h("header", { class: "top" },
    h("a", { class: "brand", href: "#/home" }, compassMark(26), h("span", {}, "Kompass")),
    langSwitch(),
    h("button", { type: "button", class: "icon-btn", "aria-label": t("lock"), title: t("lock"), onclick: lockNow }, icon("M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z", 20)));
  const main = h("main", { class: "view", id: "main" }, views[r.view]());
  const m = state.model;
  const foot = h("p", { class: "updated" }, m.lastTs ? `${t("updated")}: ${new Intl.DateTimeFormat(L().locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(m.lastTs))}` : "");
  const nav = h("nav", { class: "tabs", "aria-label": "Kompass" },
    NAV.map((n) => h("a", {
      href: n.id === "day" ? `#/day/${todayISO()}` : n.id === "week" ? `#/week/${mondayOf(todayISO())}` : `#/${n.id}`,
      class: r.view === n.id ? "on" : "", "aria-current": r.view === n.id ? "page" : null,
    }, icon(n.icon), h("span", {}, t(n.id)))));
  app.replaceChildren(header, main, foot, nav);
  state.animate = false;
}

window.addEventListener("hashchange", () => {
  if (!state.priv) return;
  const r = parseRoute();
  state.animate = r.view === "day";
  render();
  window.scrollTo({ top: 0 });
});

async function lockNow() {
  await idb.del("priv").catch(() => {});
  state.priv = null; state.model = null;
  renderLock();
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
    try { await loadData(); render(); } catch { /* keep what we have */ }
  }
});

boot();
