/*******************************************************
 *  HOME: JUST TODAY
 *******************************************************/
import { esc, findExercise, photo } from "./exercises.js";
import { describeTarget, fromKg, getUnit } from "./workout.js";
import { DAYS, ago, dayKey, monday, shift, show, weekday } from "./dates.js";
import { foodState } from "./food.js";
import { NUTRIENTS, sum } from "./nutrition.js";
import { currentView, go } from "./nav.js";

const $ = (id) => document.getElementById(id);

export function initHome({ getWorkouts, getBody, getLogger, getTrain }) {
  function render() {
    if (currentView() !== "homeView") return;
    const today = dayKey(), start = monday(today), workouts = getWorkouts();
    const trained = new Set(workouts.map((w) => w.date));
    $("homeTitle").textContent = DAYS[weekday(today)];
    $("weekStrip").innerHTML = DAYS.map((name, i) => {
      const key = shift(start, i);
      return `<button type="button" class="${[trained.has(key) && "trained", key === today && "today"].filter(Boolean).join(" ")}" data-view="historyView" data-detail="${key}"${key > today ? " disabled" : ""}
        aria-label="${name} ${show(key)}${trained.has(key) ? ", trained" : ""}"><span>${name[0]}</span><strong>${Number(key.slice(8))}</strong></button>`;
    }).join("");
    renderHero(workouts.filter((w) => w.date === today));
    renderFood();
    renderBody();
  }

  function hero(ex, title, text, buttons) {
    return `${ex?.i ? `<div class="hero-photo">${photo(ex)}</div>` : ""}<div class="hero-text"><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="hero-btns">${buttons}</div></div>`;
  }
  const btn = (act, label, main = false) => `<button type="button" class="${main ? "primary-btn" : "outline-btn"}" data-hero="${act}">${label}</button>`;

  function renderHero(done) {
    const t = getTrain()?.today(), open = getLogger()?.unfinished();
    const firstPhoto = (list) => list.map((x) => findExercise(x.name, x.id || x.exerciseId)).find((e) => e?.i);
    let html;
    if (open) {
      html = hero(null, open.title, "You haven't finished this one yet.", btn("resume", "Continue", true));
    } else if (done.length) {
      const w = done[0];
      html = hero(firstPhoto(w.exercises || []), "Done for today", `${done.map((x) => x.dayName).join(" and ")}, ${((n) => `${n} exercise${n === 1 ? "" : "s"}`)(done.reduce((n, x) => n + (x.exercises || []).length, 0))}.`, btn("see", "See workout", true) + btn("empty", "Start another"));
    } else if (t && !t.rest) {
      const list = t.day.exercises, cardio = list.filter((x) => x.minutes), lifts = list.length - cardio.length;
      const text = [lifts && `${lifts} exercise${lifts === 1 ? "" : "s"}`, ...cardio.map((x) => `${findExercise(x.name, x.id)?.n || x.name} ${describeTarget(x)}`)].filter(Boolean).join(", then ");
      html = hero(firstPhoto(list), t.day.name, text, btn("start", "Start workout", true) + btn("list", "Log as list"));
    } else if (t) {
      html = hero(null, "Rest day", `Next up: ${t.day.name} on ${DAYS[t.day.weekday]}.`, btn("empty", "Train anyway") + btn("blank", "Log as list"));
    } else {
      html = hero(null, "What are you training?", "Make a plan and your workout shows up here each day.", btn("plan", "Make a plan", true) + btn("empty", "Start empty"));
    }
    $("heroCard").innerHTML = html;
  }
  $("heroCard").addEventListener("click", (e) => {
    const a = e.target.closest("[data-hero]")?.dataset.hero;
    const t = getTrain()?.today();
    if (a === "resume") getLogger().resume();
    if (a === "start") getTrain().startDay(t.day);
    if (a === "list") getTrain().startDay(t.day, "list");
    if (a === "blank") getLogger().begin("list");
    if (a === "empty") getLogger().begin("session");
    if (a === "see") go("historyView", dayKey());
    if (a === "plan") go("trainView");
  });

  function renderFood() {
    const t = sum(foodState.days.get(dayKey())?.items), g = foodState.goals;
    const n = (v) => Math.round(v).toLocaleString("en-GB");
    const left = g ? g.kcal - t.kcal : 0;
    $("homeFood").innerHTML = `<div class="home-row"><p><strong class="big">${g ? n(Math.abs(left)) : n(t.kcal)}</strong> ${g ? (left >= 0 ? "kcal left" : "kcal over") : "kcal eaten"}</p>
        <button type="button" class="outline-btn" data-view="foodView">${g ? "Add food" : "Set targets"}</button></div>
      <div class="goal-bar"><i style="width:${g ? Math.min((t.kcal / g.kcal) * 100, 100) : 0}%"></i></div>
      <div class="macros">${NUTRIENTS.slice(1).map(({ key, label }) => `<div class="macro"><span>${label}</span><span><strong>${n(t[key])}</strong>${g?.[key] ? ` / ${n(g[key])}` : ""} g</span>
        <div class="macro-bar"><i class="m-${key}" style="width:${g?.[key] ? Math.min((t[key] / g[key]) * 100, 100) : 0}%"></i></div></div>`).join("")}</div>`;
  }

  function renderBody() {
    const list = getBody(), kg = list.find((b) => b.kg), fat = list.find((b) => b.fatPct);
    const text = [kg && `${fromKg(kg.kg).toFixed(1)} ${getUnit()}`, fat && `${Number(fat.fatPct.toFixed(1))}% body fat`].filter(Boolean).join(", ");
    $("homeBody").innerHTML = `<p><strong>${text || "Weight and body fat"}</strong><small>${list.length ? `Last logged ${ago(list[0].date)}` : "Nothing logged yet"}</small></p>
      <button type="button" class="outline-btn" data-view="historyView" data-detail="body">Log weight</button>`;
  }

  return { refresh: render, onView(v) { if (v === "homeView") render(); } };
}
