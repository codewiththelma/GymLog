/*******************************************************
 *  FOOD LOG
 *  Basic foods: data/foods.json (USDA SR28, public domain)
 *  Packaged foods and barcodes: Open Food Facts (ODbL)
 *  Saved to users/{uid}/foodDays/{date}, /foods and /settings/goals
 *******************************************************/
import {
  collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, arrayUnion, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import { esc, openSheet } from "./exercises.js";
import { weekCard } from "./foodweek.js";
import { initSavedMeals, mealRow } from "./savedmeals.js";
import { ACTIVITY, MIN_KCAL, NUTRIENTS, amounts, looksWrong, suggestTargets, sum, workoutBurn } from "./nutrition.js";
import { fromKg, getUnit, toKg } from "./workout.js";

const MEALS = ["Breakfast", "Lunch", "Dinner", "Snacks"];
const HISTORY_DAYS = 120;
const OFF_FIELDS = "code,product_name,brands,serving_size,serving_quantity,nutriments";
const SCANNER = "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js";

const $ = (id) => document.getElementById(id);
const dayKey = (d = new Date()) => d.toLocaleDateString("en-CA");
const shift = (key, n) => { const d = new Date(key + "T12:00:00"); d.setDate(d.getDate() + n); return dayKey(d); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmt = (n) => Math.round(n).toLocaleString("en-GB");
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%]+/g, " ").trim();

export const foodState = { days: new Map(), goals: null, own: [] };

/*******************************************************
 *  BASIC FOODS
 *******************************************************/
let basics = null, basicsLoading = null;
function loadBasics() {
  basicsLoading ??= fetch("data/foods.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((list) => {
    basics = list.map((f) => ({
      src: "usda", ref: f.id, name: f.n, brand: "", per: f.v, rank: f.r,
      portions: (f.p || []).map(([d, g]) => ({ d, g })),
      words: [f.n, ...(f.a || [])].map(norm),
    }));
  }).catch((e) => { basicsLoading = null; throw e; });
  return basicsLoading;
}

function match(food, q, words) {
  let best = -1;
  (food.words || [norm(`${food.name} ${food.brand || ""}`)]).forEach((w, i) => {
    let s = -1;
    if (w === q) s = 100;
    else if (w.startsWith(q)) s = 75;
    else if (words.every((x) => (" " + w).includes(" " + x))) s = 50;
    else if (words.every((x) => (" " + w).includes(" " + x.replace(/e?s$/, "")))) s = 40;
    if (s > 0 && i) s -= 3;
    best = Math.max(best, s);
  });
  return best < 0 ? -1 : best + (food.rank != null ? 40 - food.rank / 10 : 0) - food.name.length / 60;
}
export function searchFoods(list, text, limit = 25) {
  const q = norm(text), words = q.split(" ").filter(Boolean);
  if (!words.length) return [];
  return list.map((f) => [match(f, q, words), f]).filter(([s]) => s >= 0)
    .sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, f]) => f);
}

/*******************************************************
 *  OPEN FOOD FACTS
 *******************************************************/
export function fromOff(p) {
  const n = p.nutriments || {};
  const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const kj = num(n["energy-kj_100g"]);
  const per = [num(n["energy-kcal_100g"]) ?? (kj != null ? kj / 4.184 : null), num(n.proteins_100g), num(n.carbohydrates_100g), num(n.fat_100g), num(n.fiber_100g)]
    .map((v) => (v == null ? null : Math.round(v * 10) / 10));
  const brand = (Array.isArray(p.brands) ? p.brands : String(p.brands || "").split(",")).map((b) => String(b).replace(/^[a-z]{2}:/, "").trim()).filter(Boolean)[0] || "";
  const serving = num(p.serving_quantity);
  return {
    src: "off", ref: String(p.code || ""), name: String(p.product_name || "").trim(), brand, per,
    portions: serving > 0 && serving < 2000 ? [{ d: "serving", g: serving }] : [],
    complete: !!p.product_name && per.slice(0, 4).every((v) => v != null),
  };
}
async function searchPackaged(text, signal) {
  const url = `https://search.openfoodfacts.org/search?page_size=24&langs=en&fields=${OFF_FIELDS}&q=${encodeURIComponent(norm(text))}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Open Food Facts ${res.status}`);
  return ((await res.json()).hits || []).map(fromOff).filter((f) => f.complete);
}
async function lookupBarcode(code) {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts ${res.status}`);
  const j = await res.json();
  return j.status === 0 || !j.product ? null : fromOff({ code, ...j.product });
}

/*******************************************************
 *  SCREEN
 *******************************************************/
export function initFood({ db, uid, getWorkouts, getBody, showError, showSuccess, onChange }) {
  const path = (...p) => ["users", uid, ...p];
  const failed = (msg) => (err) => { console.error(err); showError(msg); };
  let day = dayKey();
  let loaded = false, goalsLoaded = false;

  const itemsOn = (key) => foodState.days.get(key)?.items || [];
  const bodyKg = () => getBody().find((b) => b.kg)?.kg || foodState.goals?.kg || null;

  /*************** saving: the screen updates straight away, even offline ***************/
  function addItems(key, items) {
    return setDoc(doc(db, ...path("foodDays", key)), { date: key, items: arrayUnion(...items), updatedAt: serverTimestamp() }, { merge: true })
      .catch(failed("Couldn't save that food."));
  }
  function setItems(key, items) {
    return updateDoc(doc(db, ...path("foodDays", key)), { items, updatedAt: serverTimestamp() }).catch(failed("Couldn't save that change."));
  }

  const toItem = (food, grams, label, meal) => ({
    id: newId(), meal, name: food.name, brand: food.brand || "", src: food.src, ref: food.ref || "",
    grams, label, per: food.per.map((v) => v ?? 0), portions: food.portions || [], perServing: !!food.perServing,
    ...amounts(food.per, grams),
  });
  const toFood = (i) => ({ src: i.src, ref: i.ref, name: i.name, brand: i.brand, per: i.per, portions: i.portions || [], perServing: i.perServing, last: { grams: i.grams, label: i.label } });

  function recentFoods() {
    const seen = new Map();
    [...foodState.days.values()].sort((a, b) => b.date.localeCompare(a.date)).forEach((d) =>
      [...(d.items || [])].reverse().forEach((i) => {
        const k = `${i.src}|${i.ref || norm(i.name)}|${i.brand}`;
        if (i.src !== "quick" && !seen.has(k)) seen.set(k, toFood(i));
      }));
    return [...seen.values()];
  }
  const ownFoods = () => foodState.own.filter((f) => f.kind === "food")
    .map((f) => ({ src: "own", ref: f.id, name: f.name, brand: f.brand || "", per: f.per, portions: f.portions || [], perServing: f.perServing, barcode: f.barcode }));
  const savedMeals = () => foodState.own.filter((f) => f.kind === "meal" && f.items?.length).sort((a, b) => a.name.localeCompare(b.name));
  const useMeal = (key, items, meal) => addItems(key, items.map((i) => ({ ...i, id: newId(), meal })));
  function saveMeal(name, items, id) {
    const saving = id ? updateDoc(doc(db, ...path("foods", id)), { name, items }) : addDoc(collection(db, ...path("foods")), { kind: "meal", name, items, createdAt: serverTimestamp() });
    saving.catch(failed("Couldn't save that meal."));
    showSuccess("Meal saved");
  }

  /*************** main view ***************/
  function render() {
    const items = itemsOn(day);
    const t = sum(items);
    const g = foodState.goals;
    const kg = bodyKg();
    const workouts = getWorkouts().filter((w) => w.date === day);
    const burned = kg ? workouts.reduce((n, w) => n + workoutBurn(w, kg), 0) : null;

    $("foodDate").textContent = day === dayKey() ? "Today" : day === shift(dayKey(), -1) ? "Yesterday"
      : new Date(day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    $("foodNext").disabled = day >= dayKey();
    $("foodPrev").disabled = day <= shift(dayKey(), -HISTORY_DAYS + 1);

    const left = g ? g.kcal - t.kcal : null;
    const pct = g ? Math.min(t.kcal / g.kcal, 1) : 0;
    $("foodSummary").innerHTML = `
      <div class="energy">
        <div><strong>${fmt(t.kcal)}</strong><span>Eaten</span></div>
        <div class="energy-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle class="fill" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${pct * 100} 100"/></svg>
          <p>${g ? `<strong>${fmt(Math.abs(left))}</strong><span>${left >= 0 ? "kcal left" : "kcal over"}</span>` : `<button type="button" class="link-btn" data-goals>Set targets</button>`}</p>
        </div>
        <div>${kg || !workouts.length ? `<strong>${burned ? "~" + fmt(burned) : 0}</strong><span>Workouts</span>` : `<strong>–</strong><span>Log your weight to see workouts</span>`}</div>
      </div>
      <div class="macros">
        ${NUTRIENTS.slice(1).map(({ key, label }) => {
          const goal = g?.[key];
          return `<div class="macro"><span>${label}</span><span><strong>${fmt(t[key])}</strong>${goal ? ` / ${fmt(goal)}` : ""} g</span>
            <div class="macro-bar"><i class="m-${key}" style="width:${goal ? Math.min((t[key] / goal) * 100, 100) : 0}%"></i></div></div>`;
        }).join("")}
      </div>
      ${g ? `<button type="button" class="link-btn" data-goals>Change targets</button>` : ""}
      ${burned ? `<p class="food-note">Workout calories are a rough guess, so they aren't added to what's left.</p>` : ""}`;

    const week = weekCard(foodState.days, g);
    $("foodWeek").innerHTML = week;
    $("foodWeek").hidden = !week;

    $("foodMeals").innerHTML = MEALS.map((meal) => {
      const list = items.filter((i) => i.meal === meal);
      const mt = sum(list);
      return `<section class="card meal">
        <header><h2>${meal}</h2>${list.length ? `<span>${fmt(mt.kcal)} kcal · ${fmt(mt.p)} g protein</span>` : ""}
          <button type="button" class="meal-add" data-add="${meal}" aria-label="Add food to ${meal}"><i class="fa-solid fa-plus"></i></button></header>
        ${list.map((i) => `<button type="button" class="food-row" data-item="${esc(i.id)}">
          <span><strong>${esc(i.name)}</strong><small>${esc([i.brand, i.label].filter(Boolean).join(" · "))}</small></span><b>${fmt(i.kcal)}</b></button>`).join("")}
        ${list.length > 1 ? `<button type="button" class="link-btn" data-savemeal="${meal}">Save as a meal</button>` : ""}
      </section>`;
    }).join("") + (loaded && !items.length && itemsOn(shift(day, -1)).length
      ? `<button type="button" class="secondary-btn full-width" data-copy>Copy everything from the day before</button>` : "");
  }

  $("foodPrev").onclick = () => { day = shift(day, -1); render(); };
  $("foodNext").onclick = () => { day = shift(day, 1); render(); };

  document.getElementById("foodView").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.add) openAdd(b.dataset.add);
    else if (b.dataset.item) {
      const item = itemsOn(day).find((i) => i.id === b.dataset.item);
      if (item) openAmount(toFood(item), item.meal, { item, key: day });
    } else if ("goals" in b.dataset) openGoals();
    else if ("saved" in b.dataset) saved.open(day);
    else if (b.dataset.savemeal) openSaveMeal(b.dataset.savemeal);
    else if ("copy" in b.dataset) {
      addItems(day, itemsOn(shift(day, -1)).map((i) => ({ ...i, id: newId() })));
    }
  });

  const head = (title) => `<div class="sheet-head"><h2>${esc(title)}</h2>
    <button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>`;

  /*************** add food ***************/
  /* collect: gives the foods to a meal you're making, instead of logging them */
  function openAdd(meal, collect) {
    const key = day;
    let timer, ctrl, results = [], packaged = "";
    const { el, close } = openSheet(`${head(collect ? "Add to your meal" : `Add to ${meal}`)}
      <div class="food-search">
        <div class="picker-search"><i class="fa-solid fa-magnifying-glass"></i>
          <input type="search" placeholder="Search food or brand" aria-label="Search food or brand" autocomplete="off" enterkeyhint="search"></div>
        <button type="button" class="scan-btn" data-scan><i class="fa-solid fa-barcode"></i> Scan</button>
      </div>
      <div class="food-shortcuts">
        ${collect ? "" : `<button type="button" class="chip" data-saved>Saved meals</button>`}
        <button type="button" class="chip" data-create>Create a food</button>
        <button type="button" class="chip" data-quick>Just add calories</button>
      </div>
      <p class="food-added" role="status"></p>
      <div class="picker-list"></div>`, "food-add");
    const input = el.querySelector("input"), list = el.querySelector(".picker-list"), status = el.querySelector(".food-added");
    const added = (name) => { status.textContent = `Added ${name}`; input.select(); };
    const ctx = { key, onAdded: added, collect };

    const row = (f) => {
      const n = results.push(f) - 1;
      if (f.kind === "meal") return mealRow(f, `data-n="${n}"`);
      const g = f.last?.grams ?? 100;
      const what = f.last?.label ?? (f.perServing ? "1 serving" : "100 g");
      return `<button type="button" class="food-row" data-n="${n}"><span><strong>${esc(f.name)}</strong><small>${esc([f.brand, what].filter(Boolean).join(" · "))}</small></span><b>${fmt(amounts(f.per, g).kcal)}</b></button>`;
    };
    const group = (title, foods) => (foods.length ? `<p class="picker-label">${title}</p>${foods.map(row).join("")}` : "");

    function show(p = packaged) {
      packaged = p;
      const q = input.value.trim();
      results = [];
      if (!q) {
        const html = group("Saved meals", savedMeals().slice(0, 5)) + group("Recent", recentFoods().slice(0, 25)) + group("Your foods", ownFoods());
        list.innerHTML = html || `<p class="picker-empty">Search for a food, or scan a barcode. What you log shows up here next time.</p>`;
        return;
      }
      const recent = searchFoods(recentFoods(), q, 5);
      const known = new Set(recent.map((f) => f.src + f.ref));
      const fresh = (f) => !known.has(f.src + f.ref);
      list.innerHTML = group("Saved meals", searchFoods(savedMeals(), q, 5)) + group("Yours", [...recent, ...searchFoods(ownFoods(), q, 5).filter(fresh)])
        + group("Basic foods", basics ? searchFoods(basics, q, 12).filter(fresh) : [])
        + (Array.isArray(packaged) ? group("Packaged foods (Open Food Facts)", packaged.filter(fresh)) || `<p class="picker-empty">No packaged foods found.</p>` : `<p class="picker-empty">${packaged}</p>`);
    }

    async function packagedSearch(q) {
      ctrl?.abort();
      ctrl = new AbortController();
      const mine = ctrl;
      try {
        const found = await searchPackaged(q, mine.signal);
        if (ctrl === mine) show(found);
      } catch (e) {
        if (e.name !== "AbortError" && ctrl === mine) show("Couldn't reach Open Food Facts. Basic foods still work.");
      }
    }
    input.oninput = () => {
      clearTimeout(timer);
      ctrl?.abort();
      const q = input.value.trim();
      show(q.length > 2 ? "Searching packaged foods…" : "");
      if (q.length > 2) timer = setTimeout(() => packagedSearch(q), 700);
    };
    loadBasics().then(() => show()).catch(() => showError("Couldn't load basic foods."));

    el.onclosed = () => { clearTimeout(timer); ctrl?.abort(); };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.n) {
        const f = results[b.dataset.n];
        if (f.kind === "meal") {
          if (collect) collect(f.items.map((i) => ({ ...i, id: newId() })));
          else useMeal(key, f.items, meal);
          added(f.name);
        } else openAmount(f, meal, ctx);
      } else if ("saved" in b.dataset) { close(); saved.open(key, meal); }
      else if ("scan" in b.dataset) openScan(meal, ctx);
      else if ("create" in b.dataset) openCreate({ name: input.value.trim() }, meal, ctx);
      else if ("quick" in b.dataset) openQuick(meal, ctx);
    });
    show();
    input.focus();
  }

  /*************** how much? ***************/
  function openAmount(food, meal, { item, key, onAdded, collect, onSave, onDelete }) {
    const making = !!(collect || onSave); // part of a meal you're making, not logged yet
    const opts = food.perServing ? [{ d: "serving", g: 100 }] : [{ d: "grams", g: 1 }, ...food.portions];
    let pick = 0, qty;
    if (food.last) {
      const m = /^([\d.]+) × (.+)$/.exec(food.last.label || "");
      const i = m ? opts.findIndex((o) => o.d === m[2]) : 0;
      pick = Math.max(i, 0);
      qty = i > 0 || food.perServing ? Number(m?.[1]) || 1 : food.last.grams;
    } else if (food.portions?.length && !food.perServing) { pick = 1; qty = 1; } else qty = food.perServing ? 1 : 100;

    const { el, close } = openSheet(`${head(food.name)}
      <form class="sheet-body">
        ${food.brand ? `<p class="food-brand">${esc(food.brand)}</p>` : ""}
        <div class="amount-row">
          <label>Amount<input type="number" inputmode="decimal" min="0" step="any" name="qty" value="${qty}" required></label>
          <label>Unit<select name="unit">${opts.map((o, i) => `<option value="${i}"${i === pick ? " selected" : ""}>${esc(o.d)}${o.g !== 1 && !food.perServing ? ` (${o.g} g)` : ""}</option>`).join("")}</select></label>
        </div>
        <label${making ? " hidden" : ""}>Meal<select name="meal">${MEALS.map((m) => `<option${m === meal ? " selected" : ""}>${m}</option>`).join("")}</select></label>
        <div class="amount-total"></div>
        ${food.src === "off" && looksWrong(food.per) ? `<p class="food-warn"><i class="fa-solid fa-triangle-exclamation"></i> These numbers don't add up. Check them against the packet.</p>` : ""}
        ${making ? "" : `<label class="keep"><input type="checkbox" name="keep"> Keep in saved meals</label>`}
        <button class="primary-btn full-width">${item ? "Save" : "Add"}</button>
        ${item ? `<button type="button" class="link-btn danger" data-del>Delete</button>` : ""}
      </form>`, "demo");
    const f = el.querySelector("form");
    const grams = () => (Number(f.qty.value) || 0) * opts[f.unit.value].g;
    const total = () => {
      const a = amounts(food.per, grams());
      f.querySelector(".amount-total").innerHTML = NUTRIENTS.map(({ key: k, label }) => `<div><strong>${k === "kcal" ? fmt(a[k]) : a[k]}${k === "kcal" ? "" : " g"}</strong><span>${label}</span></div>`).join("");
    };
    let unit = pick;
    f.qty.oninput = total;
    f.unit.onchange = () => {
      // Keep the same amount of food when switching between grams and portions
      const g = (Number(f.qty.value) || 0) * opts[unit].g;
      unit = Number(f.unit.value);
      f.qty.value = unit === 0 ? Math.round(g) : Math.max(Math.round((g / opts[unit].g) * 2) / 2, 0.5);
      total();
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      const g = grams();
      if (!(g > 0) || g > 10000) return showError("Enter how much you had.");
      const o = opts[f.unit.value];
      const label = o.d === "grams" ? `${Math.round(g * 10) / 10} g` : `${Number(f.qty.value)} × ${o.d}`;
      const next = toItem(food, Math.round(g * 10) / 10, label, making ? "" : f.meal.value);
      if (onSave) onSave({ ...next, id: item.id });
      else if (collect) collect([next]);
      else if (item) setItems(key, itemsOn(key).map((i) => (i.id === item.id ? { ...next, id: item.id } : i)));
      else addItems(key, [next]);
      if (f.keep?.checked) saveMeal(food.name, [next], savedMeals().find((m) => m.items.length === 1 && m.name === food.name)?.id);
      close();
      onAdded?.(food.name);
    };
    el.querySelector("[data-del]")?.addEventListener("click", () => {
      if (onDelete) onDelete();
      else setItems(key, itemsOn(key).filter((i) => i.id !== item.id));
      close();
    });
    total();
  }

  /*************** your own foods, meals and quick calories ***************/
  function openCreate(start, meal, ctx) {
    const v = start.per || [];
    const { el, close } = openSheet(`${head("Create a food")}
      <form class="sheet-body">
        ${start.note ? `<p class="food-warn">${esc(start.note)}</p>` : ""}
        <label>Name<input name="name" required maxlength="80" value="${esc(start.name || "")}"></label>
        <label>Numbers are for<select name="basis"><option value="100">100 g or ml (on most packets)</option><option value="serving">1 serving</option></select></label>
        <div class="amount-row wrap">
          ${NUTRIENTS.map(({ key, label, unit }, i) => `<label>${label} (${unit})<input type="number" inputmode="decimal" min="0" max="${i ? 500 : 5000}" step="any" name="${key}"${key === "kcal" ? " required" : ""} value="${v[i] ?? ""}"></label>`).join("")}
          <label data-serving>Serving size (g), optional<input type="number" inputmode="decimal" min="1" max="2000" step="any" name="serving"></label>
        </div>
        <button class="primary-btn full-width">Save and add</button>
      </form>`, "demo");
    const f = el.querySelector("form");
    f.basis.onchange = () => { el.querySelector("[data-serving]").hidden = f.basis.value === "serving"; };
    f.onsubmit = (e) => {
      e.preventDefault();
      const perServing = f.basis.value === "serving";
      const per = NUTRIENTS.map(({ key }) => Number(f[key].value) || 0);
      if (!perServing && (per[0] > 905 || per[1] + per[2] + per[3] > 105)) return showError("That's too much for 100 g. Did you mean 1 serving?");
      const food = {
        kind: "food", name: f.name.value.trim(), brand: start.brand || "", per, perServing, barcode: start.barcode || "",
        portions: !perServing && Number(f.serving.value) > 0 ? [{ d: "serving", g: Number(f.serving.value) }] : [],
      };
      const ref = doc(collection(db, ...path("foods")));
      setDoc(ref, { ...food, createdAt: serverTimestamp() }).catch(failed("Couldn't save that food."));
      close();
      openAmount({ ...food, src: "own", ref: ref.id }, meal, ctx);
    };
  }

  function openQuick(meal, ctx) {
    const { el, close } = openSheet(`${head("Just add calories")}
      <form class="sheet-body">
        <label>Name (optional)<input name="label" maxlength="60" placeholder="Dinner out"></label>
        <div class="amount-row"><label>Calories<input type="number" inputmode="numeric" min="1" max="5000" name="kcal" required></label>
        <label>Protein (g), optional<input type="number" inputmode="decimal" min="0" max="300" step="any" name="p"></label></div>
        <button class="primary-btn full-width">Add</button></form>`, "demo");
    el.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const name = f.label.value.trim() || "Quick calories";
      const item = toItem({ name, src: "quick", per: [Number(f.kcal.value), Number(f.p.value) || 0, 0, 0, 0], perServing: true }, 100, "1 × serving", meal);
      if (ctx.collect) ctx.collect([item]);
      else addItems(ctx.key, [item]);
      close();
      ctx.onAdded(name);
    };
  }

  function openSaveMeal(meal) {
    const items = itemsOn(day).filter((i) => i.meal === meal);
    const { el, close } = openSheet(`${head("Save as a meal")}
      <form class="sheet-body"><p class="food-note">${esc(items.map((i) => i.name).join(", "))}</p>
      <label>Meal name<input name="label" required maxlength="60" placeholder="Usual breakfast"></label>
      <button class="primary-btn full-width">Save meal</button></form>`, "demo");
    el.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const name = e.target.label.value.trim();
      if (!name) return showError("Give your meal a name.");
      saveMeal(name, items);
      close();
    };
  }

  /*************** barcode ***************/
  function openScan(meal, ctx) {
    let scanner = null, closed = false, busy = false;
    const { el, close } = openSheet(`${head("Scan a barcode")}
      <div class="sheet-body"><div id="scanBox"></div><p class="food-note" data-msg>Starting the camera…</p>
      <form class="scan-manual"><label>Or type the number<input name="code" inputmode="numeric" pattern="[0-9]{8,14}" title="8 to 14 digits" required></label><button class="secondary-btn">Look up</button></form></div>`, "demo");
    const msg = el.querySelector("[data-msg]");
    el.onclosed = () => { closed = true; scanner?.stop().catch(() => {}); };

    async function found(code) {
      if (busy || closed) return;
      busy = true;
      msg.textContent = `Looking up ${code}…`;
      const mine = ownFoods().find((f) => f.barcode === code);
      try {
        const food = mine || await lookupBarcode(code);
        if (closed) return;
        close();
        if (food && (mine || food.complete)) openAmount(food, meal, ctx);
        else openCreate({ ...food, barcode: code, note: food ? "Some numbers are missing. Copy them from the packet." : "Not found. Copy the numbers from the packet and it'll be saved for next time." }, meal, ctx);
      } catch (e) {
        console.error(e);
        msg.textContent = "Couldn't look that up. Check your connection and try again.";
        setTimeout(() => { busy = false; }, 1500);
      }
    }
    el.querySelector("form").onsubmit = (e) => { e.preventDefault(); found(e.target.code.value.trim()); };

    (async () => {
      try {
        await loadScanner();
        if (closed) return;
        const F = window.Html5QrcodeSupportedFormats;
        const s = new window.Html5Qrcode("scanBox", { formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E], verbose: false });
        await s.start({ facingMode: "environment" }, { fps: 10, qrbox: (w, h) => ({ width: Math.floor(w * 0.85), height: Math.floor(Math.min(h, w) * 0.45) }) }, found, () => {});
        scanner = s;
        if (closed) return s.stop().catch(() => {});
        if (!busy) msg.textContent = "Point the camera at the barcode.";
      } catch (e) {
        console.warn(e);
        if (!busy) msg.textContent = "Couldn't open the camera. Allow camera access, or type the number.";
      }
    })();
  }
  let scannerLoading;
  function loadScanner() {
    scannerLoading ??= new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = SCANNER;
      s.onload = ok;
      s.onerror = () => { scannerLoading = null; s.remove(); no(new Error("Scanner failed to load")); };
      document.head.append(s);
    });
    return scannerLoading;
  }

  const saved = initSavedMeals({
    MEALS, head, showError, saveMeal, getMeals: savedMeals, addItems: useMeal,
    addFood: (collect) => openAdd("", collect),
    editAmount: (item, on) => openAmount(toFood(item), "", { item, ...on }),
    removeMeal: (id) => deleteDoc(doc(db, ...path("foods", id))).catch(failed("Couldn't delete that meal.")),
  });

  /*************** targets ***************/
  function openGoals() {
    const g = foodState.goals || {};
    const kg = getBody().find((b) => b.kg)?.kg || g.kg;
    const opt = (list, cur) => Object.entries(list).map(([k, l]) => `<option value="${k}"${String(cur) === k ? " selected" : ""}>${l}</option>`).join("");
    const { el, close } = openSheet(`${head("Your targets")}
      <form class="sheet-body" novalidate>
        <label>I want to<select name="aim">${opt({ lose: "Lose fat slowly", maintain: "Stay the same weight", gain: "Build and gain" }, g.aim || "maintain")}</select></label>
        <details${foodState.goals ? "" : " open"}><summary>Work out a suggestion</summary>
          <div class="amount-row wrap">
            <label>Sex (for the formula)<select name="sex">${opt({ female: "Female", male: "Male" }, g.sex || "female")}</select></label>
            <label>Age<input type="number" inputmode="numeric" name="age" value="${g.age ?? ""}"></label>
            <label>Height (cm)<input type="number" inputmode="decimal" step="any" name="cm" value="${g.cm ?? ""}"></label>
            <label>Weight (${getUnit()})<input type="number" inputmode="decimal" step="any" name="kg" value="${kg ? fromKg(kg) : ""}"></label>
          </div>
          <label>Activity<select name="activity">${opt(ACTIVITY, g.activity || 1.55)}</select></label>
          <button type="button" class="secondary-btn" data-suggest>Suggest targets</button>
          <p class="food-note" data-msg></p>
        </details>
        <p class="picker-label">Daily targets</p>
        <div class="amount-row wrap">
          ${NUTRIENTS.map(({ key, label, unit }) => `<label>${label} (${unit})<input type="number" inputmode="numeric" min="0" name="${key}" value="${g[key] ?? ""}"></label>`).join("")}
        </div>
        <p class="food-note" data-check></p>
        <button class="primary-btn full-width">Save targets</button>
      </form>`, "demo");
    const f = el.querySelector("form"), msg = el.querySelector("[data-msg]");
    const val = (n) => Number(f[n].value) || 0;
    const about = () => ({ aim: f.aim.value, sex: f.sex.value, age: val("age"), cm: val("cm"), kg: val("kg") ? toKg(val("kg")) : 0, activity: Number(f.activity.value) });
    const check = () => {
      const m = val("p") * 4 + val("c") * 4 + val("f") * 9;
      el.querySelector("[data-check]").textContent = val("kcal") && val("p") && val("c") && val("f") && Math.abs(m - val("kcal")) > val("kcal") * 0.08
        ? `Your protein, carbs and fat add up to about ${fmt(m)} kcal, not ${fmt(val("kcal"))}.` : "";
    };
    f.oninput = check;
    el.querySelector("[data-suggest]").onclick = () => {
      const s = suggestTargets(about());
      if (s.error) { msg.textContent = s.error; return; }
      NUTRIENTS.forEach(({ key }) => { f[key].value = s[key]; });
      msg.textContent = `You use roughly ${fmt(s.uses)} kcal a day. This is a starting point, not medical advice. Adjust it after 2–3 weeks of real results.`;
      check();
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      if (val("kcal") < MIN_KCAL) return showError(`Set at least ${fmt(MIN_KCAL)} kcal. Lower than that needs a doctor's or dietitian's help.`);
      if (val("kcal") > 8000) return showError("Check your calorie target.");
      const data = { ...about(), updatedAt: serverTimestamp() };
      NUTRIENTS.forEach(({ key }) => { data[key] = val(key); });
      setDoc(doc(db, ...path("settings", "goals")), data).catch(failed("Couldn't save your targets."));
      close();
    };
  }

  /*************** live data ***************/
  onSnapshot(query(collection(db, ...path("foodDays")), where("date", ">=", shift(dayKey(), -HISTORY_DAYS)), orderBy("date", "desc")), (snap) => {
    foodState.days = new Map(snap.docs.map((d) => [d.id, d.data()]));
    loaded = true;
    render(); onChange();
  }, failed("Couldn't load your food log."));
  onSnapshot(doc(db, ...path("settings", "goals")), (d) => { foodState.goals = d.exists() ? d.data() : null; goalsLoaded = true; render(); onChange(); }, console.error);
  onSnapshot(collection(db, ...path("foods")), (snap) => { foodState.own = snap.docs.map((d) => ({ ...d.data(), id: d.id })); saved.refresh(); }, console.error);

  render();
  /* Leave a half-logged day out of the averages, or put it back */
  const skipDay = (key) => updateDoc(doc(db, ...path("foodDays", key)), { skip: !foodState.days.get(key)?.skip }).catch(failed("Couldn't save that change."));

  return { skipDay, refresh: render, ready: () => loaded && goalsLoaded, showToday() { day = dayKey(); render(); } };
}
