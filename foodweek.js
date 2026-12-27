/*******************************************************
 *  FOOD OVER A WEEK: averages against your targets
 *  Only counts finished days with food logged, and not
 *  ones you've left out (foodDays/{date}.skip).
 *******************************************************/
import { MIN_KCAL, NUTRIENTS, sum } from "./nutrition.js";
import { weekAverage } from "./body.js";
import { drawBars } from "./chart.js";
import { dayKey, monday, shift, show } from "./dates.js";
import { fromKg, getUnit } from "./workout.js";

const fmt = (n) => Math.round(n).toLocaleString("en-GB");
const days = (from, n = 7) => Array.from({ length: n }, (_, i) => shift(from, i));
const has = (d) => d?.items?.length > 0;
const counts = (log, key) => key < dayKey() && has(log.get(key)) && !log.get(key).skip;

export function average(log, keys) {
  const list = keys.filter((k) => counts(log, k)).map((k) => sum(log.get(k).items));
  if (!list.length) return null;
  const out = { n: list.length, of: keys.filter((k) => k < dayKey()).length };
  NUTRIENTS.forEach(({ key }) => { out[key] = list.reduce((t, x) => t + x[key], 0) / list.length; });
  return out;
}

/* "40 over your 1,800 target" */
function against(v, goal, unit) {
  const d = Math.round(v) - goal;
  if (Math.abs(d) <= goal * 0.03) return `right on your ${fmt(goal)}${unit} target`;
  return `${fmt(Math.abs(d))}${unit} ${d > 0 ? "over" : "under"} your ${fmt(goal)}${unit} target`;
}

/* Compares average weights, because one weigh-in jumps about too much */
function weightLine(body, end, back, words) {
  const now = weekAverage(body, end), before = weekAverage(body, shift(end, -back));
  if (!now || !before) return "";
  const d = fromKg(now) - fromKg(before), size = Math.abs(d).toFixed(1);
  return size === "0.0" ? `Your average weight stayed the same ${words}.` : `Your average weight went ${d < 0 ? "down" : "up"} ${size} ${getUnit()} ${words}.`;
}

function averageHtml(a, goals) {
  return `<p class="avg"><strong>${fmt(a.kcal)}</strong> kcal a day</p>
    <p class="hint">${goals?.kcal ? `That's ${against(a.kcal, goals.kcal, "")}. ` : ""}${a.n} of ${a.of} day${a.of === 1 ? "" : "s"} counted.</p>
    <div class="macros">${NUTRIENTS.slice(1).map(({ key, label }) => `<div class="macro"><span>${label}</span><span><strong>${fmt(a[key])}</strong>${goals?.[key] ? ` / ${fmt(goals[key])}` : ""} g</span>
      <div class="macro-bar"><i class="m-${key}" style="width:${goals?.[key] ? Math.min((a[key] / goals[key]) * 100, 100) : 0}%"></i></div></div>`).join("")}</div>
    ${a.n > 2 && a.kcal < Math.max(MIN_KCAL, (goals?.kcal || 0) * 0.75) ? `<p class="hint">That's a lot less than you planned. If those days are fully logged, try to eat closer to your target.</p>` : ""}`;
}

/* On the Food tab: the last 7 finished days */
export function weekCard(log, goals) {
  const end = shift(dayKey(), -1), a = average(log, days(shift(end, -6)));
  if (!a) return [...log.values()].some(has) ? `<h2>Last 7 days</h2><p class="hint">Your daily average shows here after your first full day of logging.</p>` : "";
  return `<div class="week-top"><h2>Last 7 days</h2><button type="button" class="link-btn" data-view="historyView" data-detail="food">See more</button></div>
    <p class="avg"><strong>${fmt(a.kcal)}</strong> kcal a day</p>
    <p class="hint">${goals?.kcal ? `That's ${against(a.kcal, goals.kcal, "")}. ` : ""}${a.n} of ${a.of} days counted.</p>
    <div class="stats">${NUTRIENTS.slice(1, 4).map(({ key, label }) => `<div><strong>${fmt(a[key])} g</strong><span>${label}</span>${goals?.[key] ? `<small>of ${fmt(goals[key])} g</small>` : ""}</div>`).join("")}</div>`;
}

/* In History: one week day by day, then the last 12 weeks */
export function weekPage({ log, goals, body, week, nutrient, first }) {
  const today = dayKey(), keys = days(week), a = average(log, keys), end = shift(week, 6);
  const { label, unit } = NUTRIENTS.find((n) => n.key === nutrient), u = unit === "kcal" ? "" : " g";
  const total = (k) => (has(log.get(k)) ? sum(log.get(k).items)[nutrient] : 0);
  const logged = keys.filter((k) => k <= today && has(log.get(k)));
  const weeks = Array.from({ length: 12 }, (_, i) => shift(monday(today), (i - 11) * 7));
  const averages = weeks.map((w) => average(log, days(w)));
  const month = average(log, days(shift(today, -28), 28));
  const weight = end < today ? weightLine(body, end, 7, "from the week before") : "";
  const long = month?.n >= 14 ? weightLine(body, shift(today, -1), 21, "over the last 3 weeks") : "";
  return `<div class="month-head"><div><h2>${week === monday(today) ? "This week" : week === shift(monday(today), -7) ? "Last week" : `${show(week)} to ${show(end)}`}</h2><p>${a ? `${a.n} of ${a.of} day${a.of === 1 ? "" : "s"} counted` : "Nothing to average yet"}</p></div>
      <span><button type="button" class="round-btn" data-foodweek="-1" aria-label="Week before"${shift(week, -7) < first ? " disabled" : ""}><i class="fa-solid fa-chevron-left"></i></button><button type="button" class="round-btn" data-foodweek="1" aria-label="Week after"${week >= monday(today) ? " disabled" : ""}><i class="fa-solid fa-chevron-right"></i></button></span></div>
    <div class="chip-row">${NUTRIENTS.map((n) => `<button type="button" class="chip" data-nutrient="${n.key}" aria-pressed="${n.key === nutrient}">${n.label}</button>`).join("")}</div>
    ${drawBars({ label: `${label} each day`, unit: u, goal: goals?.[nutrient], each: true, bars: keys.map((k) => ({ x: show(k, { weekday: "short" }), y: total(k), soft: !counts(log, k) })) })}
    ${a ? `<div class="card">${averageHtml(a, goals)}${weight ? `<p class="hint">${weight}</p>` : ""}</div>` : `<p class="hint">Today counts once it's over. Log a full day and your average shows here.</p>`}
    ${logged.length ? `<h2>Day by day</h2>${logged.map((k) => {
      const t = sum(log.get(k).items), skip = !!log.get(k).skip;
      return `<div class="food-day-row${skip ? " skipped" : ""}"><button type="button" data-seeday="${k}"><strong>${show(k, { weekday: "long" })}</strong><small>${fmt(t.kcal)} kcal, ${fmt(t.p)} g protein</small></button>
        ${k === today ? `<span class="hint">Not over yet</span>` : `<button type="button" class="link-btn" data-skipday="${k}" aria-label="${skip ? "Count" : "Leave out"} ${show(k, { weekday: "long" })}">${skip ? "Count it" : "Leave out"}</button>`}</div>`;
    }).join("")}<p class="hint">Leave out days you only logged part of, so they don't pull your average down.</p>` : ""}
    <h2>Last 12 weeks</h2>
    ${averages.some(Boolean) ? drawBars({ label: `Average ${label.toLowerCase()} a day`, unit: u, goal: goals?.[nutrient], bars: weeks.map((w, i) => ({ x: show(w), y: averages[i]?.[nutrient] || 0 })) })
      + `<p class="hint">Each bar is your daily average for that week.${goals?.[nutrient] ? " The line is your target now." : ""}</p>` : `<p class="hint">Your weekly averages build up here.</p>`}
    ${month?.n >= 14 ? `<p class="hint">Over the last 4 weeks you averaged ${fmt(month.kcal)} kcal and ${fmt(month.p)} g protein a day. ${long}</p>` : ""}`;
}
