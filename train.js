/*******************************************************
 *  TRAIN TAB: PLANS, EXERCISE LOOKUP, READY-MADE WORKOUTS
 *  Plans are saved to users/{uid}/plans/{id}:
 *  { name, days: [{ id, name, weekday: 0-6 or null, exercises: [{ name, id, sets, lo, hi, seconds, minutes }] }] }
 *******************************************************/
import {
  collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc,
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import { esc, findExercise, guessType, openSheet, photo, pickExercises, thumb } from "./exercises.js";
import { describeTarget, num } from "./workout.js";
import { DAYS, dayKey, weekday } from "./dates.js";
import { READY, readyItems } from "./ready.js";
import { currentView, go } from "./nav.js";

const $ = (id) => document.getElementById(id);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const typeOf = (x) => findExercise(x.name, x.id)?.t || guessType(x.name);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/* A sensible starting target, which you can change */
function withTarget({ name, id }) {
  const t = typeOf({ name, id });
  const base = { name, id: id || null };
  if (t === "cardio") return { ...base, minutes: 15 };
  if (t === "timed") return { ...base, sets: 3, seconds: 30 };
  return { ...base, sets: 3, lo: 8, hi: 12 };
}

export function initTrain({ db, uid, getWorkouts, getLogger, showError, showSuccess, onChange }) {
  const col = collection(db, "users", uid, "plans");
  const settingsRef = doc(db, "users", uid, "settings", "app");
  const failed = (msg) => (err) => { console.error(err); showError(msg); };
  let plans = [], settings = null, oldSplit = null, plansLoaded = false, fresh = false;
  let editing = null; // id of the plan on screen

  const active = () => plans.find((p) => p.id === settings?.activePlan) || plans[0] || null;
  const planDays = () => active()?.days || [];

  /*************** which workout is today? ***************/
  function today() {
    const days = planDays().filter((d) => d.exercises.length);
    if (!days.length) return null;
    if (days.some((d) => d.weekday != null)) {
      const n = weekday(dayKey());
      const now = days.find((d) => d.weekday === n);
      if (now) return { day: now, rest: false };
      const next = [...days].filter((d) => d.weekday != null).sort((a, b) => ((a.weekday - n + 7) % 7) - ((b.weekday - n + 7) % 7))[0];
      return { day: next, rest: true };
    }
    // No weekdays set: the one after whatever you did last
    const last = getWorkouts().find((w) => days.some((d) => d.id === w.dayId));
    const i = last ? days.findIndex((d) => d.id === last.dayId) : -1;
    const doneToday = last?.date === dayKey();
    return { day: days[doneToday ? i : (i + 1) % days.length], rest: false };
  }
  const startDay = (d, mode = "session") => getLogger().begin(mode, { title: d.name, dayId: d.id, items: d.exercises });

  /*************** Train screen ***************/
  function render() {
    const p = active(), t = today(), unfinished = getLogger()?.unfinished();
    $("trainResume").hidden = !unfinished;
    if (unfinished) $("trainResume").innerHTML = `<span><strong>${esc(unfinished.title)}</strong><small>Not finished yet</small></span><b>Continue</b>`;
    $("planCard").innerHTML = p ? `
      <div class="plan-top"><strong>${esc(p.name)}</strong><button type="button" class="link-btn" data-edit="${esc(p.id)}">Edit</button></div>
      ${p.days.map((d) => `<button type="button" class="plan-day${t && !t.rest && t.day.id === d.id ? " today" : ""}" data-day="${esc(d.id)}">
        <span class="wd">${d.weekday != null ? DAYS[d.weekday].slice(0, 3) : ""}</span><span class="nm">${esc(d.name)}</span>
        ${t && !t.rest && t.day.id === d.id ? `<em>${d.weekday != null ? "Today" : "Next"}</em>` : `<i class="fa-solid fa-chevron-right"></i>`}</button>`).join("") || `<p class="hint">No workouts in this plan yet. Tap Edit to add one.</p>`}`
      : `<p class="hint">A plan is your week: which workouts, on which days, with your sets and reps. Make your own, or start from a ready-made workout below.</p>
         <button type="button" class="primary-btn full-width" data-new>Make a plan</button>`;
    $("otherPlans").innerHTML = plans.filter((x) => x !== p).map((x) => `<button type="button" class="row-btn" data-edit="${esc(x.id)}"><span>${esc(x.name)}</span><small>${x.days.length} workout${x.days.length === 1 ? "" : "s"}</small></button>`).join("");
    $("readyList").innerHTML = READY.map((w, i) => `<button type="button" class="ready" data-ready="${i}">${photo(findExercise("", w.items[0][0]))}<strong>${esc(w.name)}</strong><small>${w.items.length} exercises, ${w.mins} min</small></button>`).join("");
  }

  $("trainView").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "trainResume") getLogger().resume();
    else if (b.id === "startEmpty") getLogger().begin("session");
    else if (b.id === "startList") {
      const t = today();
      if (t && !t.rest) startDay(t.day, "list"); else getLogger().begin("list");
    } else if (b.id === "findExercise") pickExercises({ browse: true, title: "Exercises", recent: getLogger().recent() });
    else if (b.id === "newPlan" || "new" in b.dataset) makePlan();
    else if (b.dataset.edit) openPlan(b.dataset.edit);
    else if (b.dataset.day) openDay(planDays().find((d) => d.id === b.dataset.day));
    else if (b.dataset.ready) openReady(READY[b.dataset.ready]);
  });

  const lines = (list) => list.map((x) => `<div class="ex-line">${thumb(findExercise(x.name, x.id) || { t: typeOf(x) })}<span>${esc(findExercise(x.name, x.id)?.n || x.name)}</span><small>${esc(describeTarget(x))}</small></div>`).join("");
  const sheetHead = (t) => `<div class="sheet-head"><h2>${esc(t)}</h2><button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>`;

  function openDay(d) {
    const { el, close } = openSheet(`${sheetHead(d.name)}<div class="sheet-body">${lines(d.exercises) || `<p class="hint">No exercises yet.</p>`}
      <div class="two-btns"><button type="button" class="primary-btn" data-go="session">Start workout</button><button type="button" class="outline-btn" data-go="list">Log as list</button></div></div>`, "demo");
    el.addEventListener("click", (e) => { const m = e.target.closest("[data-go]")?.dataset.go; if (m) { close(); startDay(d, m); } });
  }

  function openReady(w) {
    const items = readyItems(w, findExercise);
    const { el, close } = openSheet(`${sheetHead(w.name)}<div class="sheet-body"><p class="hint">${esc(w.about)} About ${w.mins} minutes.</p>${lines(items)}
      <div class="two-btns"><button type="button" class="primary-btn" data-start>Start workout</button><button type="button" class="outline-btn" data-add>Add to my plan</button></div></div>`, "demo");
    el.querySelector("[data-start]").onclick = () => { close(); getLogger().begin("session", { title: w.name, items }); };
    el.querySelector("[data-add]").onclick = () => {
      const day = { id: newId(), name: w.name, weekday: null, exercises: items.map(clean) };
      const p = active();
      if (p) savePlan(p.id, { days: [...p.days, day] });
      else createPlan("My plan", [day]);
      close();
      showSuccess(`Added to ${p?.name || "My plan"}`);
    };
  }

  /*************** saving plans ***************/
  function savePlan(id, change) {
    const p = plans.find((x) => x.id === id);
    Object.assign(p, change);
    render();
    if (currentView() === "planView") renderPlan();
    onChange();
    return updateDoc(doc(col, id), change).catch(failed("Couldn't save your plan."));
  }
  function createPlan(name, days = []) {
    const ref = doc(col);
    setDoc(ref, { name, days, createdAt: serverTimestamp() }).catch(failed("Couldn't save your plan."));
    if (!active()) useplan(ref.id);
    return ref.id;
  }
  const useplan = (id) => setDoc(settingsRef, { activePlan: id }, { merge: true }).catch(failed("Couldn't switch plan."));

  function makePlan() {
    const { el, close } = openSheet(`${sheetHead("New plan")}<form class="sheet-body"><label>Name<input name="label" required maxlength="50" placeholder="My gym plan"></label>
      <button class="primary-btn full-width">Next: add workouts</button></form>`, "demo");
    el.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const id = createPlan(e.target.label.value.trim(), [{ id: newId(), name: "Workout 1", weekday: null, exercises: [] }]);
      close();
      editing = id;
      go("planView");
    };
    el.querySelector("input").focus();
  }
  function openPlan(id) { editing = id; go("planView"); }

  /*************** plan editor ***************/
  function renderPlan() {
    const p = plans.find((x) => x.id === editing);
    if (!p) { $("planBody").innerHTML = ""; return; }
    const inp = (di, xi, f, v, label) => `<label><input type="number" inputmode="numeric" min="1" max="999" data-d="${di}" data-x="${xi}" data-t="${f}" value="${v ?? ""}" aria-label="${label}"></label>`;
    $("planBody").innerHTML = `
      <label class="field">Plan name<input id="planName" maxlength="50" value="${esc(p.name)}"></label>
      ${active() === p ? `<p class="hint">This is the plan you're using.</p>` : `<button type="button" class="primary-btn full-width" data-p="use">Use this plan</button>`}
      ${p.days.map((d, di) => `<section class="card plan-edit">
        <div class="plan-edit-top">
          <label class="field">Workout<input data-d="${di}" data-n maxlength="50" value="${esc(d.name)}"></label>
          <label class="field">Day<select data-d="${di}" data-w><option value="">Any day</option>${DAYS.map((n, i) => `<option value="${i}"${d.weekday === i ? " selected" : ""}>${n}</option>`).join("")}</select></label>
        </div>
        ${d.exercises.map((x, xi) => {
          const label = esc(findExercise(x.name, x.id)?.n || x.name);
          const t = x.minutes ? "cardio" : x.seconds ? "timed" : typeOf(x) === "cardio" ? "cardio" : typeOf(x) === "timed" ? "timed" : "reps";
          return `<div class="plan-ex"><span class="nm">${label}</span>
            <span class="moves">
              <button type="button" class="icon-button" data-p="up" data-d="${di}" data-x="${xi}" aria-label="Move ${label} up"${xi ? "" : " disabled"}><i class="fa-solid fa-arrow-up"></i></button>
              <button type="button" class="icon-button" data-p="drop" data-d="${di}" data-x="${xi}" aria-label="Remove ${label}"><i class="fa-solid fa-xmark"></i></button></span>
            <span class="target">${t === "cardio" ? `${inp(di, xi, "minutes", x.minutes, "Minutes")} minutes`
              : t === "timed" ? `${inp(di, xi, "sets", x.sets, "Sets")} sets of ${inp(di, xi, "seconds", x.seconds, "Seconds")} seconds`
              : `${inp(di, xi, "sets", x.sets, "Sets")} sets of ${inp(di, xi, "lo", x.lo, "Lowest reps")} to ${inp(di, xi, "hi", x.hi, "Highest reps")} reps`}</span></div>`;
        }).join("")}
        <div class="two-btns"><button type="button" class="outline-btn" data-p="add" data-d="${di}">Add exercises</button><button type="button" class="link-btn danger" data-p="dropday" data-d="${di}">Delete workout</button></div>
      </section>`).join("")}
      <button type="button" class="outline-btn full-width" data-p="addday">Add another workout</button>
      <button type="button" class="link-btn danger full-width" data-p="delete">Delete this plan</button>`;
  }
  $("planBack").onclick = () => go("trainView");
  $("planBody").addEventListener("change", (e) => {
    const p = plans.find((x) => x.id === editing), t = e.target;
    if (!p) return;
    if (t.id === "planName") return savePlan(p.id, { name: t.value.trim() || p.name });
    const days = structuredClone(p.days), d = days[t.dataset.d];
    if (!d) return;
    if ("n" in t.dataset) d.name = t.value.trim() || d.name;
    else if ("w" in t.dataset) d.weekday = t.value === "" ? null : Number(t.value);
    else if (t.dataset.t) {
      const x = d.exercises[t.dataset.x], n = Math.round(num(t.value) || 0);
      if (n > 0) x[t.dataset.t] = t.dataset.t === "sets" ? Math.min(n, 12) : n;
      if (x.lo && x.hi && x.lo > x.hi) { if (t.dataset.t === "lo") x.hi = x.lo; else x.lo = x.hi; }
    }
    savePlan(p.id, { days });
  });
  $("planBody").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-p]"), p = plans.find((x) => x.id === editing);
    if (!b || !p) return;
    const days = structuredClone(p.days), d = days[b.dataset.d], x = Number(b.dataset.x);
    switch (b.dataset.p) {
      case "use": useplan(p.id); return showSuccess(`Now using ${p.name}`);
      case "up": d.exercises.splice(x - 1, 0, d.exercises.splice(x, 1)[0]); break;
      case "drop": d.exercises.splice(x, 1); break;
      case "add": {
        const picks = await pickExercises({ recent: getLogger().recent(), title: `Add to ${d.name}` });
        if (!picks.length) return;
        d.exercises.push(...picks.map(withTarget));
        break;
      }
      case "addday": days.push({ id: newId(), name: `Workout ${days.length + 1}`, weekday: null, exercises: [] }); break;
      case "dropday": if (!confirm(`Delete ${d.name} from this plan? Workouts you've logged stay in History.`)) return; days.splice(b.dataset.d, 1); break;
      case "delete":
        if (!confirm(`Delete ${p.name}? Workouts you've logged stay in History.`)) return;
        plans = plans.filter((q) => q !== p);
        deleteDoc(doc(col, p.id)).catch(failed("Couldn't delete that plan."));
        render(); onChange();
        return go("trainView");
    }
    savePlan(p.id, { days });
  });

  /*************** live data ***************/
  /* Your old split becomes your first plan. Runs once, and the split itself isn't touched. */
  function bringOverSplit() {
    if (!plansLoaded || !fresh || !settings || !oldSplit) return;
    if (settings.splitMoved || !oldSplit.length) return;
    settings.splitMoved = true;
    const change = { splitMoved: true };
    if (!plans.length) {
      const days = oldSplit.map((s) => {
        const wd = DAYS.findIndex((n) => new RegExp(`\\b${n.slice(0, 3)}(${n.slice(3)})?\\b`, "i").test(s.name));
        return { id: s.id, name: s.name, weekday: wd < 0 ? null : wd, exercises: (s.exercises || []).map((n) => withTarget({ name: n, id: findExercise(n)?.id })) };
      });
      setDoc(doc(col, "split"), { name: "My split", days, createdAt: serverTimestamp() }).catch(failed("Couldn't bring over your split."));
      change.activePlan = "split";
    }
    setDoc(settingsRef, change, { merge: true }).catch(console.error);
  }
  onSnapshot(col, (snap) => {
    plans = snap.docs.map((d) => ({ days: [], ...d.data(), id: d.id })).sort((a, b) => a.name.localeCompare(b.name));
    plansLoaded = true;
    if (!snap.metadata?.fromCache) fresh = true;
    render();
    // Don't redraw a box you're typing in
    if (currentView() === "planView" && !$("planBody").contains(document.activeElement)) renderPlan();
    bringOverSplit();
    onChange();
  }, failed("Couldn't load your plans."));
  onSnapshot(settingsRef, (d) => { settings = d.exists() ? d.data() : {}; render(); if (currentView() === "planView") renderPlan(); bringOverSplit(); onChange(); }, console.error);

  return {
    onView(view) { if (view === "trainView") render(); if (view === "planView") renderPlan(); },
    refresh: render, planDays, today, startDay,
    setOldSplit(list) { oldSplit = list; bringOverSplit(); },
    settings: () => settings || {},
    saveSettings: (change) => setDoc(settingsRef, change, { merge: true }).catch(failed("Couldn't save that.")),
  };
}
