/*******************************************************
 *  HISTORY TAB: CALENDAR, LIST AND LIFTS
 *******************************************************/
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import { esc, exerciseKey, findExercise, openDemo, setHistoryHtml } from "./exercises.js";
import { cardioMinutes, describeExercise, fromKg, getUnit, liftHistory, recordsIn, showVolume } from "./workout.js";
import { dayKey, fromKey, monday, shift, show, weekday } from "./dates.js";
import { sum } from "./nutrition.js";
import { drawBars, drawLine } from "./chart.js";
import { foodState } from "./food.js";
import { weekPage } from "./foodweek.js";
import { currentView } from "./nav.js";

const $ = (id) => document.getElementById(id);
const PAGE = 20;

/* A chart and list for one exercise, shown on its how-to screen */
function liftHtml(workouts, name, id) {
  const all = liftHistory(workouts, name, id);
  if (!all.length) return "";
  const kind = all.at(-1).best.kind;
  const same = all.filter((x) => x.best.kind === kind);
  const top = same.reduce((a, b) => (b.best.v > a.best.v ? b : a));
  const conv = kind === "kg" ? fromKg : (v) => v;
  const unit = { kg: ` ${getUnit()}`, km: " km", min: " min", s: "s", reps: " reps" }[kind];
  const byDay = [...new Map(same.map((x) => [x.date, x])).values()];
  return `<h3>Your history</h3><p class="best">Best: <strong>${esc(top.best.text)}</strong> on ${show(top.date)}</p>
    ${byDay.length > 1 ? drawLine({ label: name, points: byDay.slice(-40).map((x) => ({ x: x.date, y: conv(x.best.v) })), unit }) : ""}
    ${all.slice(-8).reverse().map((x) => `<p class="past"><span>${show(x.date)}</span><span>${esc(describeExercise(x.e))}</span></p>`).join("")}`;
}

export function initHistory({ db, uid, getWorkouts, getBody, getLogger, getFood, remove, showError }) {
  let tab = "calendar", month = dayKey().slice(0, 7), day = dayKey(), asList = false, shown = PAGE, trend = "count", liftQuery = "";
  let foodWeek = monday(dayKey()), nutrient = "kcal";
  const oldFood = new Map(); // days further back than the food log keeps loaded
  setHistoryHtml((name, id) => liftHtml(getWorkouts(), name, id));

  function setTab(t) {
    tab = t;
    document.querySelectorAll("#historyTabs button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === t));
    $("calendarPane").hidden = t !== "calendar";
    $("bodyView").hidden = t !== "body";
    $("foodPane").hidden = t !== "food";
    $("liftsPane").hidden = t !== "lifts";
    render();
  }

  /*************** one workout, in full ***************/
  function workoutHtml(w, withDate) {
    const records = new Map(recordsIn(w, getWorkouts()).map((r) => [r.name, r.text]));
    const mins = cardioMinutes(w);
    const facts = [w.durationMin && `${w.durationMin} min`, w.totalVolume > 0 && `${showVolume(w.totalVolume)} lifted`, mins && `${mins} min cardio`].filter(Boolean).join(", ");
    return `<article class="past-workout">
      <div class="past-top"><div><h3>${esc(w.dayName || "Workout")}</h3><p>${[withDate && show(w.date, { weekday: "short", day: "numeric", month: "short", year: w.date.slice(0, 4) === dayKey().slice(0, 4) ? undefined : "numeric" }), facts].filter(Boolean).join(". ")}</p></div>
        <button type="button" class="primary-btn" data-again="${esc(w.id)}">Do this again</button></div>
      ${(w.exercises || []).map((e) => `<button type="button" class="past-ex" data-ex="${esc(e.name)}" data-exid="${esc(e.exerciseId || "")}"><span>${esc(findExercise(e.name, e.exerciseId)?.n || e.name)}${records.has(e.name) ? ` <em>Record</em>` : ""}</span><span>${esc(describeExercise(e))}</span></button>`).join("")}
      <div class="two-btns"><button type="button" class="outline-btn" data-editw="${esc(w.id)}">Edit</button><button type="button" class="link-btn danger" data-del="${esc(w.id)}">Delete</button></div>
    </article>`;
  }

  /*************** calendar ***************/
  function renderCalendar() {
    const workouts = getWorkouts();
    const trained = new Set(workouts.map((w) => w.date));
    const today = dayKey();
    const first = `${month}-01`;
    const count = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
    const n = workouts.filter((w) => w.date.startsWith(month)).length;
    $("monthName").textContent = show(first, { month: "long", year: month.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" });
    $("monthCount").textContent = `${n} workout${n === 1 ? "" : "s"}`;
    $("monthNext").disabled = month >= today.slice(0, 7);
    $("calendarGrid").innerHTML = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span aria-hidden="true">${d}</span>`).join("")
      + "<i></i>".repeat(weekday(first))
      + Array.from({ length: count }, (_, i) => {
        const key = `${month}-${String(i + 1).padStart(2, "0")}`;
        const cls = [trained.has(key) && "trained", key === day && "on", key === today && "today"].filter(Boolean).join(" ");
        return `<button type="button" class="${cls}" data-day="${key}"${key > today ? " disabled" : ""} aria-pressed="${key === day}" aria-label="${show(key, { day: "numeric", month: "long" })}${trained.has(key) ? ", trained" : ""}">${i + 1}</button>`;
      }).join("");
  }

  async function renderDay() {
    const mine = day;
    const list = getWorkouts().filter((w) => w.date === day);
    const loadedFrom = shift(dayKey(), -119);
    if (day < loadedFrom && !oldFood.has(day)) {
      oldFood.set(day, null);
      getDoc(doc(db, "users", uid, "foodDays", day)).then((d) => { oldFood.set(mine, d.exists() ? d.data() : null); if (day === mine) renderDay(); }).catch(() => {});
    }
    const items = (foodState.days.get(day) || oldFood.get(day))?.items || [];
    const t = sum(items);
    const b = getBody().find((x) => x.date === day);
    const facts = [
      items.length && [`${t.kcal.toLocaleString("en-GB")}`, "kcal eaten"], items.length && [`${Math.round(t.p)} g`, "protein"],
      b?.kg && [`${fromKg(b.kg).toFixed(1)} ${getUnit()}`, "weight"], b?.fatPct && [`${Number(b.fatPct.toFixed(1))}%`, "body fat"], b?.waistCm && [`${b.waistCm} cm`, "waist"],
    ].filter(Boolean);
    $("dayPanel").innerHTML = `<h2>${show(day, { weekday: "long", day: "numeric", month: "long" })}</h2>
      ${list.map((w) => workoutHtml(w)).join("") || `<p class="hint">No workout logged.</p>`}
      ${facts.length ? `<div class="stats">${facts.map(([v, l]) => `<div><strong>${v}</strong><span>${l}</span></div>`).join("")}</div>` : `<p class="hint">No food or weight logged.</p>`}
      ${list.length ? "" : `<button type="button" class="outline-btn full-width" data-logday="${day}">Log a workout for this day</button>`}`;
  }

  function renderList() {
    const all = getWorkouts();
    $("pastList").innerHTML = all.slice(0, shown).map((w) => workoutHtml(w, true)).join("") || `<p class="hint">Workouts you log show up here.</p>`;
    $("pastMore").hidden = all.length <= shown;
  }

  /*************** lifts ***************/
  function renderLifts() {
    const workouts = getWorkouts();
    const start = monday(dayKey());
    const weeks = Array.from({ length: 12 }, (_, i) => shift(start, (i - 11) * 7));
    const bars = weeks.map((wk) => {
      const list = workouts.filter((w) => w.date >= wk && w.date < shift(wk, 7));
      const y = { count: list.length, volume: fromKg(list.reduce((s, w) => s + (w.totalVolume || 0), 0)), cardio: list.reduce((s, w) => s + cardioMinutes(w), 0) }[trend];
      return { x: show(wk), y };
    });
    $("trendTabs").innerHTML = [["count", "Workouts"], ["volume", "Weight lifted"], ["cardio", "Cardio"]].map(([k, l]) => `<button type="button" class="chip" data-trend="${k}" aria-pressed="${k === trend}">${l}</button>`).join("");
    $("trendChart").innerHTML = drawBars({ label: "Last 12 weeks", bars, unit: { count: "", volume: ` ${getUnit()}`, cardio: " min" }[trend] });

    const seen = new Map();
    workouts.forEach((w) => (w.exercises || []).forEach((e) => {
      const k = exerciseKey(e.name, e.exerciseId);
      const s = seen.get(k) || { name: findExercise(e.name, e.exerciseId)?.n || e.name, id: e.exerciseId || findExercise(e.name)?.id || "", n: 0, last: w.date };
      s.n++;
      seen.set(k, s);
    }));
    const q = liftQuery.trim().toLowerCase();
    const rows = [...seen.values()].filter((s) => s.name.toLowerCase().includes(q)).sort((a, b) => b.n - a.n);
    $("liftList").innerHTML = rows.map((s) => {
      const h = liftHistory(workouts, s.name, s.id || null);
      const kind = h.at(-1)?.best.kind;
      const top = h.filter((x) => x.best.kind === kind).reduce((a, b) => (!a || b.best.v > a.best.v ? b : a), null);
      return `<button type="button" class="past-ex" data-ex="${esc(s.name)}" data-exid="${esc(s.id)}"><span>${esc(s.name)}<small>${s.n} time${s.n === 1 ? "" : "s"}, last ${show(s.last)}</small></span><span>${top ? `Best ${esc(top.best.text)}` : ""}</span></button>`;
    }).join("") || `<p class="hint">${q ? "Nothing matches." : "Log a workout and each exercise gets its own chart here."}</p>`;
  }

  function render() {
    if (currentView() !== "historyView") return;
    if (tab === "calendar") {
      $("calendarPart").hidden = asList;
      $("listPart").hidden = !asList;
      document.querySelectorAll("#calendarMode button").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.mode === "list") === asList));
      if (asList) renderList(); else { renderCalendar(); renderDay(); }
    } else if (tab === "lifts") renderLifts();
    else if (tab === "food") renderFood();
  }

  function renderFood() {
    $("foodPane").innerHTML = weekPage({ log: foodState.days, goals: foodState.goals, body: getBody(), week: foodWeek, nutrient, first: shift(dayKey(), -119) });
  }

  $("historyView").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset, find = (id) => getWorkouts().find((w) => w.id === id);
    if (d.tab) setTab(d.tab);
    else if (d.mode) { asList = d.mode === "list"; shown = PAGE; render(); }
    else if (b.id === "monthPrev" || b.id === "monthNext") {
      const m = fromKey(`${month}-15`);
      m.setMonth(m.getMonth() + (b.id === "monthNext" ? 1 : -1));
      month = dayKey(m).slice(0, 7);
      renderCalendar();
    } else if (d.day) { day = d.day; renderCalendar(); renderDay(); }
    else if (d.foodweek) { foodWeek = shift(foodWeek, 7 * d.foodweek); renderFood(); }
    else if (d.nutrient) { nutrient = d.nutrient; renderFood(); }
    else if (d.seeday) openDay(d.seeday);
    else if (d.skipday) getFood().skipDay(d.skipday);
    else if (d.trend) { trend = d.trend; renderLifts(); }
    else if (d.ex) openDemo(d.ex, d.exid || undefined);
    else if (b.id === "pastMore") { shown += PAGE; renderList(); }
    else if (d.again) { const w = find(d.again); getLogger().begin("session", { title: w.dayName, dayId: w.dayId, items: getLogger().fromWorkout(w) }); }
    else if (d.editw) getLogger().openEdit(find(d.editw));
    else if (d.logday) getLogger().begin("list", { date: d.logday });
    else if (d.del && confirm("Delete this workout? This can't be undone.")) remove(d.del).catch((err) => { console.error(err); showError("Couldn't delete that."); });
  });
  $("liftSearch").oninput = (e) => { liftQuery = e.target.value; renderLifts(); };

  function openDay(key) { day = key; month = key.slice(0, 7); asList = false; setTab("calendar"); }
  return {
    onView(view, detail) {
      if (view !== "historyView") return;
      if (detail === "food") foodWeek = monday(shift(dayKey(), -1)); // on a Monday, that's last week
      if (["body", "lifts", "food"].includes(detail)) setTab(detail);
      else if (/^\d{4}-/.test(detail || "")) openDay(detail);
      else render();
    },
    refresh: render,
  };
}
