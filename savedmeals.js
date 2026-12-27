/*******************************************************
 *  SAVED MEALS
 *  Things you have often, added in one tap. Saved to users/{uid}/foods
 *  with kind "meal", which is also where Claude saves them.
 *******************************************************/
import { esc, openSheet } from "./exercises.js";
import { sum } from "./nutrition.js";

const fmt = (n) => Math.round(n).toLocaleString("en-GB");
/* Which meal it probably is, going by the time */
const mealNow = (h = new Date().getHours()) => (h < 11 ? "Breakfast" : h < 16 ? "Lunch" : h < 22 ? "Dinner" : "Snacks");
const contents = (m) => (m.items.length === 1 ? m.items[0].label : m.items.map((i) => i.name).join(", "));

export const mealRow = (m, attrs) => {
  const t = sum(m.items);
  return `<button type="button" class="food-row" ${attrs}><span><strong>${esc(m.name)}</strong><small class="meal-foods">${esc(contents(m))}</small><small>${fmt(t.p)} g protein</small></span><b>${fmt(t.kcal)}</b></button>`;
};

export function initSavedMeals({ MEALS, head, getMeals, addItems, addFood, editAmount, saveMeal, removeMeal, showError }) {
  let redraw = null; // the open list, so it updates when something's saved
  let draft = null; // a half-made meal, kept if you close it by accident

  function openSaved(key, start) {
    let meal = start || mealNow();
    const { el } = openSheet(`${head("Saved meals")}
      <div class="chips" role="group" aria-label="Add to">${MEALS.map((m) => `<button type="button" class="chip" data-to="${m}">${m}</button>`).join("")}</div>
      <p class="food-added" role="status"></p>
      <div class="picker-list"></div>
      <div class="sheet-foot"><button type="button" class="primary-btn full-width" data-new>Make a meal</button></div>`, "food-add");
    const draw = () => {
      el.querySelectorAll("[data-to]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.to === meal));
      const list = getMeals();
      el.querySelector(".picker-list").innerHTML = list.map((m) => `<div class="saved-row">${mealRow(m, `data-use="${esc(m.id)}"`)}
        <button type="button" class="icon-button" data-edit="${esc(m.id)}" aria-label="Change ${esc(m.name)}"><i class="fa-solid fa-pen"></i></button></div>`).join("")
        || `<p class="picker-empty">Nothing saved yet. Make a meal here, or tick “Keep in saved meals” when you add a food.</p>`;
    };
    redraw = draw;
    el.onclosed = () => { redraw = null; };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const saved = (id) => getMeals().find((m) => m.id === id);
      if (b.dataset.to) { meal = b.dataset.to; draw(); }
      else if (b.dataset.use) {
        const m = saved(b.dataset.use);
        if (!m) return;
        addItems(key, m.items, meal);
        el.querySelector(".food-added").textContent = `Added ${m.name} to ${meal}`;
      } else if (b.dataset.edit) openMake(saved(b.dataset.edit));
      else if ("new" in b.dataset) openMake();
    });
    draw();
  }

  /* Make a new one, or change one */
  function openMake(old) {
    const m = old ? { name: old.name, items: [...old.items] } : (draft ??= { name: "", items: [] });
    const { el, close } = openSheet(`${head(old ? "Change meal" : "Make a meal")}
      <form class="sheet-body">
        <label>Meal name<input name="label" maxlength="60" autocomplete="off" placeholder="Usual breakfast" value="${esc(m.name)}"></label>
        <div data-list></div>
        <button type="button" class="secondary-btn full-width" data-food><i class="fa-solid fa-plus"></i> Add food</button>
        <button class="primary-btn full-width">Save meal</button>
        ${old ? `<button type="button" class="link-btn danger" data-del>Delete meal</button>` : ""}
      </form>`, "demo");
    const f = el.querySelector("form");
    const draw = () => {
      const t = sum(m.items);
      el.querySelector("[data-list]").innerHTML = m.items.map((i, n) => `<button type="button" class="food-row" data-n="${n}"><span><strong>${esc(i.name)}</strong><small>${esc([i.brand, i.label].filter(Boolean).join(" · "))}</small></span><b>${fmt(i.kcal)}</b></button>`).join("")
        + (m.items.length ? `<p class="meal-total"><strong>${fmt(t.kcal)} kcal</strong> ${fmt(t.p)} g protein, ${fmt(t.c)} g carbs, ${fmt(t.f)} g fat</p>` : `<p class="food-note">Search for each food, scan it, or type in the calories.</p>`);
    };
    f.label.oninput = () => { m.name = f.label.value; };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if ("food" in b.dataset) addFood((items) => { m.items.push(...items); draw(); });
      else if (b.dataset.n) {
        const i = m.items[b.dataset.n];
        editAmount(i, {
          onSave: (next) => { m.items = m.items.map((x) => (x === i ? next : x)); draw(); },
          onDelete: () => { m.items = m.items.filter((x) => x !== i); draw(); },
        });
      } else if ("del" in b.dataset && confirm(`Delete “${old.name}”? What you've already logged stays.`)) { removeMeal(old.id); close(); }
    });
    f.onsubmit = (e) => {
      e.preventDefault();
      const name = f.label.value.trim();
      if (!m.items.length) return showError("Add at least one food first.");
      if (!name) return showError("Give your meal a name.");
      saveMeal(name, m.items, old?.id);
      if (!old) draft = null;
      close();
    };
    draw();
  }

  return { open: openSaved, refresh: () => redraw?.() };
}
