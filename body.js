/*******************************************************
 *  WEIGHT, BODY FAT AND WAIST
 *  Saved to users/{uid}/body/{date} as { date, kg, fatPct, waistCm }
 *******************************************************/
import {
  collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc,
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import { esc, openSheet } from "./exercises.js";
import { dayKey, shift, show } from "./dates.js";
import { fromKg, getUnit, toKg } from "./workout.js";
import { drawLine } from "./chart.js";

/* A plain text box, because some browsers drop the dot in number boxes. 69.5 and 69,5 both work. */
const read = (input) => Number(input.value.trim().replace(",", "."));

/* Average of the 7 days ending on that date */
export function weekAverage(entries, date, field = "kg") {
  const from = shift(date, -6);
  const w = entries.filter((e) => e[field] && e.date >= from && e.date <= date);
  return w.length ? w.reduce((t, e) => t + e[field], 0) / w.length : null;
}

export function initBody({ db, uid, getSettings, saveSettings, getSex, showError, onChange }) {
  const $ = (id) => document.getElementById(id);
  const form = $("bodyForm");
  let entries = []; // newest first
  let chartOf = "fatPct";
  let picked = false;

  form.date.value = dayKey();
  form.date.max = dayKey();
  form.onsubmit = (e) => {
    e.preventDefault();
    const date = form.date.value;
    const w = read(form.weight), fat = read(form.fat), waist = read(form.waist);
    if ([w, fat, waist].some(Number.isNaN)) return showError("Use numbers only, like 69.5.");
    if (!date || (!w && !fat && !waist)) return showError("Fill in at least one.");
    const kg = w ? toKg(w) : null;
    // Say which one is wrong and what was read, so a slip is easy to spot
    if (kg && (kg < 25 || kg > 350)) return showError(`Check your weight. The app read ${w} ${getUnit()}.`);
    if (fat && (fat < 3 || fat > 70)) return showError(`Check your body fat. The app read ${fat}%.`);
    if (waist && (waist < 30 || waist > 250)) return showError(`Check your waist. The app read ${waist} cm, and it needs cm, not inches.`);
    const data = { date, updatedAt: serverTimestamp() };
    if (kg) data.kg = kg;
    if (fat) data.fatPct = fat;
    if (waist) data.waistCm = waist;
    setDoc(doc(db, "users", uid, "body", date), data, { merge: true }).catch((err) => { console.error(err); showError("Couldn't save that."); });
    form.weight.value = form.fat.value = form.waist.value = "";
    form.date.value = dayKey();
  };

  $("bodyView").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.date && confirm(`Delete the entry for ${show(b.dataset.date)}?`)) {
      deleteDoc(doc(db, "users", uid, "body", b.dataset.date)).catch((err) => { console.error(err); showError("Couldn't delete that."); });
    }
    if (b.dataset.chart) { chartOf = b.dataset.chart; picked = true; render(); }
    if (b.id === "fatTarget") openTarget();
  });

  function openTarget() {
    const s = getSettings();
    const { el, close } = openSheet(`<div class="sheet-head"><h2>Body fat target</h2><button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
      <form class="sheet-body"><p class="hint">What do you want your body fat to be?</p><div class="amount-row"><label>Lowest (%)<input name="lo" type="text" class="num" inputmode="decimal" autocomplete="off" value="${s.fatLo ?? ""}" required></label>
      <label>Highest (%)<input name="hi" type="text" class="num" inputmode="decimal" autocomplete="off" value="${s.fatHi ?? ""}" required></label></div>
      <button class="primary-btn full-width">Save</button></form>`, "demo");
    el.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const [lo, hi] = [read(e.target.lo), read(e.target.hi)].sort((a, b) => a - b); // either way round is fine
      const least = getSex() === "male" ? 8 : 14;
      if (Number.isNaN(lo + hi)) return showError("Use numbers only, like 20.5.");
      if (hi > 60) return showError(`That's too high. The app read ${hi}%.`);
      if (lo < least) return showError(`Below ${least}% can be bad for your health. Aim higher, or ask a doctor or dietitian.`);
      saveSettings({ fatLo: lo, fatHi: hi });
      close();
    };
  }

  const FIELDS = {
    fatPct: { label: "Body fat", unit: "%", conv: (v) => Math.round(v * 10) / 10 },
    kg: { label: "Weight", get unit() { return ` ${getUnit()}`; }, conv: fromKg },
    waistCm: { label: "Waist", unit: " cm", conv: (v) => Math.round(v * 10) / 10 },
  };
  const one = (f, v) => `${FIELDS[f].conv(v).toFixed(1)}${FIELDS[f].unit}`;

  function render() {
    document.querySelectorAll("[data-body-unit]").forEach((el) => { el.textContent = getUnit(); });
    const has = Object.keys(FIELDS).filter((f) => entries.some((e) => e[f]));
    if (!picked && has.length && !has.includes(chartOf)) chartOf = has[0];

    $("bodyStats").innerHTML = has.map((f) => {
      const list = entries.filter((e) => e[f]), now = list[0];
      const old = list.find((e) => e.date <= shift(now.date, -28)) || (list.length > 1 ? list.at(-1) : null);
      const avg = f === "kg";
      const a = avg ? weekAverage(entries, now.date) : now[f];
      const b = old && (avg ? weekAverage(entries, old.date) : old[f]);
      const d = b != null ? FIELDS[f].conv(a) - FIELDS[f].conv(b) : null;
      return `<div><strong>${one(f, now[f])}</strong><span>${FIELDS[f].label}</span><small>${d == null ? show(now.date) : Math.abs(d) < 0.05 ? "no change" : `${d < 0 ? "down" : "up"} ${Math.abs(d).toFixed(1)} since ${show(old.date)}`}</small></div>`;
    }).join("");

    const s = getSettings();
    $("fatTarget").textContent = s.fatLo ? `Body fat target: ${s.fatLo}–${s.fatHi}%` : "Set a body fat target";

    const list = entries.filter((e) => e[chartOf]).slice(0, 120).reverse();
    $("bodyTabs").innerHTML = has.length > 1 ? has.map((f) => `<button type="button" class="chip" data-chart="${f}" aria-pressed="${f === chartOf}">${FIELDS[f].label}</button>`).join("") : "";
    $("bodyChart").innerHTML = list.length < 2
      ? `<p class="hint">${entries.length ? "Log it twice and your chart starts here." : "Fill in what you have. Even just your weight is a start."}</p>`
      : drawLine({
        label: FIELDS[chartOf].label,
        points: list.map((e) => ({ x: e.date, y: FIELDS[chartOf].conv(e[chartOf]) })),
        line: chartOf === "kg" ? list.map((e) => ({ x: e.date, y: FIELDS.kg.conv(weekAverage(entries, e.date)) })) : null,
        band: chartOf === "fatPct" && s.fatLo ? [s.fatLo, s.fatHi] : null,
        unit: FIELDS[chartOf].unit,
      }) + (chartOf === "kg" ? `<p class="hint">The line is your 7-day average. Dots are single weigh-ins.</p>` : chartOf === "fatPct" ? `<p class="hint">Measure the same way each time, because scales and scans give different numbers.</p>` : "");

    $("bodyList").innerHTML = entries.slice(0, 8).map((e) => `<div class="body-row"><span>${show(e.date)}</span>
      <strong>${esc(Object.keys(FIELDS).filter((f) => e[f]).map((f) => one(f, e[f]) + (f === "fatPct" ? " fat" : f === "waistCm" ? " waist" : "")).join(", "))}</strong>
      <button type="button" class="icon-button" data-date="${e.date}" aria-label="Delete ${show(e.date)}"><i class="fa-solid fa-trash"></i></button></div>`).join("");
  }

  onSnapshot(query(collection(db, "users", uid, "body"), orderBy("date", "desc")), (snap) => {
    entries = snap.docs.map((d) => d.data());
    render();
    onChange();
  }, (e) => console.error(e));
  return { refresh: render, entries: () => entries };
}
