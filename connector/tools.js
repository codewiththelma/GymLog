/*******************************************************
 *  WHAT CLAUDE CAN DO
 *******************************************************/
import { amounts, sum } from "../nutrition.js";
import { exerciseKey, findExercise, foodFromList, searchExercises, searchFoods } from "./lists.js";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MEALS = ["Breakfast", "Lunch", "Dinner", "Snacks"];
const LB = 0.45359237;
class Mistake extends Error {} // shown to Claude, so it can fix the call

const round = (n, dp = 2) => Number(n.toFixed(dp));
const today = (env) => new Intl.DateTimeFormat("en-CA", { timeZone: env.TIMEZONE || "Europe/Dublin" }).format(new Date());
const shift = (key, n) => new Date(Date.parse(`${key}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const randomId = () => [...crypto.getRandomValues(new Uint8Array(20))].map((n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[n % 62]).join("");
async function hash(v) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(v)));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function num(v, name, { min = 0, max = 1e6, need = false } = {}) {
  if (v == null || v === "") { if (need) throw new Mistake(`${name} is needed.`); return null; }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Mistake(`${name} should be a number from ${min} to ${max}.`);
  return n;
}
const text = (v, max = 80) => String(v ?? "").trim().slice(0, max);
function day(v, env, future = false) {
  const d = v || today(env);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || shift(d, 0) !== d) throw new Mistake("Dates look like 2026-12-24.");
  if (!future && d > shift(today(env), 1)) throw new Mistake(`${d} is in the future. Today is ${today(env)}.`);
  return d;
}

/*************** workouts ***************/
function buildExercise(x, notes) {
  const name = text(x.name);
  if (!name) throw new Mistake("Each exercise needs a name.");
  const ex = findExercise(name);
  if (!ex) {
    const near = searchExercises(name, 3).map((e) => e.n);
    notes.push(`"${name}" isn't in the exercise list, so it was saved as a custom exercise.${near.length ? ` Closest in the list: ${near.join(", ")}.` : ""}`);
  }
  const base = { name: ex?.n || name, exerciseId: ex?.id || null };
  const minutes = num(x.minutes, "minutes", { max: 1440 }), km = num(x.distance_km, "distance_km", { max: 1000 });
  if (minutes || km) {
    const o = { ...base, type: "cardio", sets: 0, reps: 0, weight: 0, volume: 0 };
    if (minutes) o.minutes = minutes;
    if (km) o.distanceKm = km;
    const level = num(x.level, "level", { max: 100 }), incline = num(x.incline, "incline", { max: 100 });
    if (level != null) o.level = level;
    if (incline != null) o.incline = incline;
    return o;
  }
  const list = Array.isArray(x.sets) ? x.sets : [];
  if (!list.length || list.length > 30) throw new Mistake(`${name} needs 1 to 30 sets, or minutes / distance_km if it's cardio.`);
  const unit = x.weight_unit === "lb" ? LB : 1;
  const timed = list.some((s) => s.seconds);
  const setLog = list.map((s) => {
    const weight = round((num(s.weight, "weight", { max: 1500 }) || 0) * unit, 4);
    return timed ? { seconds: num(s.seconds, "seconds", { min: 1, max: 36000, need: true }), weight } : { reps: num(s.reps, `reps for ${name}`, { min: 1, max: 1000, need: true }), weight };
  });
  const top = setLog.reduce((a, b) => (b.weight > a.weight ? b : a));
  return {
    ...base, type: timed ? "timed" : ex?.t === "body" ? "body" : "weight", setLog, sets: setLog.length, reps: top.reps ?? 0, weight: top.weight,
    volume: timed ? 0 : round(setLog.reduce((t, s) => t + s.reps * s.weight, 0)),
  };
}
function buildWorkout(a, notes) {
  const list = Array.isArray(a.exercises) ? a.exercises : [];
  if (!list.length || list.length > 40) throw new Mistake("Give 1 to 40 exercises.");
  const exercises = list.map((x) => buildExercise(x, notes));
  return { exercises, totalVolume: round(exercises.reduce((t, e) => t + e.volume, 0)) };
}
/* Short, readable version for Claude */
const showExercise = (e) => {
  if (e.type === "cardio") return { name: e.name, minutes: e.minutes, distance_km: e.distanceKm, level: e.level, incline: e.incline };
  const sets = Array.isArray(e.setLog) ? e.setLog : Array.from({ length: Math.min(e.sets || 0, 30) }, () => ({ reps: e.reps, weight: e.weight }));
  return { name: e.name, sets: sets.map((s) => ({ reps: s.reps, seconds: s.seconds, weight_kg: s.weight ? round(s.weight, 2) : undefined })) };
};
const showWorkout = ({ id, data: w }) => ({ workout_id: id, date: w.date, name: w.dayName, minutes: w.durationMin, total_kg_lifted: w.totalVolume || undefined, exercises: (w.exercises || []).map(showExercise) });

/*************** food ***************/
async function buildFood(x) {
  const grams = num(x.grams, "grams", { min: 0.1, max: 10000 });
  if (x.food_id) {
    if (!grams) throw new Mistake("A food from the list needs grams.");
    const f = foodFromList(String(x.food_id)) || await offById(String(x.food_id));
    if (!f) throw new Mistake(`No food has the id ${x.food_id}. Use search_foods, or give the calories yourself.`);
    const per = f.v.map((n) => n ?? 0);
    return {
      name: f.n, brand: f.brand || "", src: f.src || "usda", ref: f.src ? f.id.slice(4) : f.id, grams, label: text(x.amount) || `${grams} g`,
      per, portions: (f.p || []).map(([d, g]) => ({ d, g })), perServing: false, ...amounts(per, grams),
    };
  }
  const name = text(x.name);
  if (!name) throw new Mistake("Each food needs a name or a food_id.");
  const total = [
    num(x.kcal, `kcal for ${name}`, { max: 6000, need: true }), num(x.protein_g, "protein_g", { max: 600 }) || 0, num(x.carbs_g, "carbs_g", { max: 1000 }) || 0,
    num(x.fat_g, "fat_g", { max: 600 }) || 0, num(x.fibre_g, "fibre_g", { max: 200 }) || 0,
  ].map((n) => round(n, 1));
  // With grams the app can scale it later; without, it's one serving
  const per = grams ? total.map((n) => round((n / grams) * 100, 2)) : total;
  return {
    name, brand: text(x.brand), src: "claude", ref: "", grams: grams || 100, label: text(x.amount) || (grams ? `${grams} g` : "1 × serving"),
    per, portions: [], perServing: !grams, kcal: Math.round(total[0]), p: total[1], c: total[2], f: total[3], fb: total[4],
  };
}
const OFF = "code,product_name,brands,serving_quantity,nutriments";
const UA = { "user-agent": "GymLog-connector/1.0 (private; github.com/codewiththelma/GymLog)" };
function fromOff(p) {
  const n = p.nutriments || {}, g = (k) => (n[k] == null || n[k] === "" || !Number.isFinite(Number(n[k])) ? null : round(Number(n[k]), 1));
  const v = [g("energy-kcal_100g") ?? (g("energy-kj_100g") != null ? round(g("energy-kj_100g") / 4.184, 1) : null), g("proteins_100g"), g("carbohydrates_100g"), g("fat_100g"), g("fiber_100g")];
  const brand = [p.brands].flat().map((b) => String(b || "").replace(/^[a-z]{2}:/, "").split(",")[0].trim())[0] || "";
  if (!p.product_name || v.slice(0, 4).some((x) => x == null)) return null;
  const s = Number(p.serving_quantity);
  return { id: `off:${p.code}`, n: String(p.product_name).slice(0, 100), brand: brand.slice(0, 60), v, p: s > 0 && s < 2000 ? [["serving", s]] : [], src: "off" };
}
async function offById(id) {
  const code = /^off:(\d{6,14})$/.exec(id)?.[1];
  if (!code) return null;
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF}`, { headers: UA });
  const j = res.ok ? await res.json() : null;
  return j?.product ? fromOff({ code, ...j.product }) : null;
}
const showItem = (i) => ({ item_id: i.id, meal: i.meal, name: i.name, amount: i.label, kcal: i.kcal, protein_g: i.p, carbs_g: i.c, fat_g: i.f, fibre_g: i.fb });
async function foodDay(db, date) {
  const [d, g] = await Promise.all([db.get(`foodDays/${date}`), db.get("settings/goals")]);
  const items = d?.data.items || [], t = sum(items), goal = g?.data;
  const named = (x) => ({ kcal: x.kcal, protein_g: x.p, carbs_g: x.c, fat_g: x.f, fibre_g: x.fb });
  return {
    doc: d, items,
    view: {
      items: items.map(showItem), eaten: named(t), targets: goal ? named(goal) : "none set yet (set them in the app: Food, Set targets)",
      left: goal ? Object.fromEntries(Object.entries(named(goal)).map(([k, v]) => [k, round((v || 0) - named(t)[k], 1)])) : undefined,
    },
  };
}

/*************** saved meals: kept with your own foods, and shown under Saved meals in the app ***************/
const showMeal = ({ id, data: m }) => {
  const t = sum(m.items || []);
  return { saved_meal_id: id, name: m.name, foods: (m.items || []).map(({ name, label, kcal, p }) => ({ name, amount: label, kcal, protein_g: p })), total: { kcal: t.kcal, protein_g: t.p, carbs_g: t.c, fat_g: t.f, fibre_g: t.fb } };
};
const mealsOf = async (db) => (await db.list("foods", { limit: 500 })).filter((x) => x.data.kind === "meal");
async function savedMeal(db, v) {
  const id = text(v), m = /^[\w-]+$/.test(id) && await db.get(`foods/${id}`);
  if (!m || m.data.kind !== "meal") throw new Mistake("No saved meal has that id. Call get_saved_meals.");
  return m;
}
const buildFoods = (list) => {
  if (!Array.isArray(list) || !list.length || list.length > 30) throw new Mistake("Give 1 to 30 items.");
  return Promise.all(list.map(buildFood));
};

/*************** plans ***************/
const showPlan = (p, activeId) => ({
  plan_id: p.id, name: p.data.name, in_use: p.id === activeId,
  workouts: (p.data.days || []).map((d) => ({ name: d.name, weekday: d.weekday != null ? DAYS[d.weekday] : undefined, exercises: (d.exercises || []).map((x) => ({ name: x.name, sets: x.sets, reps_from: x.lo, reps_to: x.hi, seconds: x.seconds, minutes: x.minutes })) })),
});
async function plansOf(db) {
  const [plans, s] = await Promise.all([db.list("plans", { limit: 50 }), db.get("settings/app")]);
  return { plans, active: s?.data.activePlan || [...plans].sort((a, b) => a.data.name.localeCompare(b.data.name))[0]?.id };
}
function buildDays(list, old, notes) {
  if (!Array.isArray(list) || !list.length || list.length > 14) throw new Mistake("Give 1 to 14 workouts.");
  return list.map((d) => {
    const name = text(d.name, 50);
    if (!name) throw new Mistake("Each workout needs a name.");
    const wd = d.weekday ? DAYS.findIndex((x) => x.toLowerCase().startsWith(String(d.weekday).toLowerCase().slice(0, 3))) : -1;
    if (d.weekday && wd < 0) throw new Mistake(`${d.weekday} isn't a day of the week.`);
    if (!Array.isArray(d.exercises) || d.exercises.length > 30) throw new Mistake(`${name} needs a list of up to 30 exercises.`);
    return {
      id: old.find((o) => o.name.toLowerCase() === name.toLowerCase())?.id || randomId().slice(0, 12), name, weekday: wd < 0 ? null : wd,
      exercises: d.exercises.map((x) => {
        const n = text(x.name), ex = findExercise(n);
        if (!n) throw new Mistake("Each exercise needs a name.");
        if (!ex) notes.push(`"${n}" isn't in the exercise list. Closest: ${searchExercises(n, 3).map((e) => e.n).join(", ") || "nothing similar"}.`);
        const o = { name: ex?.n || n, id: ex?.id || null };
        const minutes = num(x.minutes, "minutes", { min: 1, max: 600 });
        if (minutes) return { ...o, minutes };
        const sets = num(x.sets, `sets for ${n}`, { min: 1, max: 12, need: true }), seconds = num(x.seconds, "seconds", { min: 1, max: 3600 });
        if (seconds) return { ...o, sets, seconds };
        const lo = num(x.reps_from ?? x.reps_to, `reps_from for ${n}`, { min: 1, max: 200, need: true }), hi = num(x.reps_to ?? lo, "reps_to", { min: 1, max: 200 });
        return { ...o, sets, lo: Math.min(lo, hi), hi: Math.max(lo, hi) };
      }),
    };
  });
}

/*************** the tools ***************/
const S = (description, extra = {}) => ({ type: "string", description, ...extra });
const N = (description) => ({ type: "number", description });
const DATE = S("YYYY-MM-DD. Leave out for today.");
const EXERCISES = {
  type: "array", description: "In the order they were done.", items: { type: "object", required: ["name"], properties: {
    name: S("Exercise name, as in search_exercises where possible, such as 'Hip Thrust' or 'StairMaster'"),
    sets: { type: "array", description: "One entry per set. 4 sets of 10 means 4 entries. Leave out for cardio.", items: { type: "object", properties: { reps: N("Reps done"), weight: N("Weight used, or the weight added for bodyweight exercises"), seconds: N("For planks and holds, instead of reps") } } },
    weight_unit: S("Unit of the weights", { enum: ["kg", "lb"] }), minutes: N("Cardio only"), distance_km: N("Cardio only"), level: N("Cardio machine level"), incline: N("Treadmill incline, %"),
  } },
};
const FOODS = { type: "array", items: { type: "object", properties: {
  food_id: S("From search_foods"), grams: N("Weight eaten. Always needed with food_id."), amount: S("How the user said it, such as '2 slices' or '1 bowl'"),
  name: S("If there's no food_id"), brand: S("Optional"), kcal: N("Total eaten, not per 100 g. Needed without a food_id."), protein_g: N("Total"), carbs_g: N("Total"), fat_g: N("Total"), fibre_g: N("Total"),
} } };
const read = { readOnlyHint: true, openWorldHint: false }, add = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, change = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

export const TOOLS = [
  {
    name: "get_day", title: "See a day", annotations: read,
    description: "Everything logged on one day: workouts, food with totals and what's left against the daily targets, weight and body fat.",
    inputSchema: { type: "object", properties: { date: DATE } },
    async run(a, { db, env }) {
      const date = day(a.date, env);
      const [w, f, b] = await Promise.all([db.list("workouts", { from: date, to: date }), foodDay(db, date), db.get(`body/${date}`)]);
      return { date, today: today(env), workouts: w.map(showWorkout), food: f.view, body: b ? { weight_kg: b.data.kg, body_fat_percent: b.data.fatPct, waist_cm: b.data.waistCm } : undefined };
    },
  },
  {
    name: "get_workout_history", title: "Look back at workouts", annotations: read,
    description: "Past workouts, newest first. Give an exercise to see only the times it was done, for questions like 'what did I hip thrust last time?'",
    inputSchema: { type: "object", properties: { from: S("YYYY-MM-DD. Leave out for the last 60 days."), to: DATE, exercise: S("Only this exercise") } },
    async run(a, { db, env }) {
      const to = day(a.to, env), from = a.from ? day(a.from, env) : shift(to, -60);
      const rows = await db.list("workouts", { from, to, orderBy: "date", limit: 100 });
      if (!a.exercise) return { from, to, workouts: rows.slice(0, 30).map(showWorkout), more: rows.length > 30 || undefined };
      const key = exerciseKey(text(a.exercise));
      const times = rows.flatMap((r) => (r.data.exercises || []).filter((e) => exerciseKey(e.name, e.exerciseId) === key).map((e) => ({ date: r.data.date, workout_id: r.id, ...showExercise(e) })));
      return { from, to, exercise: findExercise(text(a.exercise))?.n || a.exercise, times: times.slice(0, 40) };
    },
  },
  {
    name: "get_body_history", title: "Look back at weight and body fat", annotations: read,
    description: "Weight, body fat and waist entries, newest first.",
    inputSchema: { type: "object", properties: { from: S("YYYY-MM-DD. Leave out for the last 90 days.") } },
    async run(a, { db, env }) {
      const from = a.from ? day(a.from, env) : shift(today(env), -90);
      const [rows, s] = await Promise.all([db.list("body", { from, orderBy: "date", limit: 200 }), db.get("settings/app")]);
      return { entries: rows.map(({ data: b }) => ({ date: b.date, weight_kg: b.kg, body_fat_percent: b.fatPct, waist_cm: b.waistCm })), body_fat_target: s?.data.fatLo ? `${s.data.fatLo}-${s.data.fatHi}%` : undefined };
    },
  },
  {
    name: "search_exercises", title: "Search exercises", annotations: read,
    description: "Find an exercise's exact name in GymLog. Use it when unsure of a name, before logging a workout or saving a plan.",
    inputSchema: { type: "object", required: ["query"], properties: { query: S("Such as 'glute kickback'") } },
    async run(a) { return { results: searchExercises(text(a.query)).map((e) => ({ name: e.n, muscle: e.g, equipment: e.e, logged_as: { weight: "sets with weight", body: "bodyweight sets", timed: "sets in seconds", cardio: "minutes / distance" }[e.t] })) }; },
  },
  {
    name: "search_foods", title: "Search foods", annotations: { ...read, openWorldHint: true },
    description: "Find a food's nutrition per 100 g. Covers basic foods (USDA) and, with packaged true, branded products (Open Food Facts, entered by the public, so check they look sensible). Returns a food_id for log_food.",
    inputSchema: { type: "object", required: ["query"], properties: { query: S("Such as 'chicken breast' or 'Brennans wholemeal'"), packaged: { type: "boolean", description: "Search branded products" } } },
    async run(a) {
      const q = text(a.query);
      let list = [];
      if (a.packaged) {
        const words = q.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").trim();
        const res = await fetch(`https://search.openfoodfacts.org/search?page_size=12&langs=en&fields=${OFF}&q=${encodeURIComponent(words)}`, { headers: UA });
        if (!res.ok) throw new Mistake("Open Food Facts isn't answering. Estimate the calories instead, and say so.");
        list = ((await res.json()).hits || []).map(fromOff).filter(Boolean).slice(0, 8);
      } else list = searchFoods(q);
      return { per: "100 g", results: list.map((f) => ({ food_id: f.id, name: f.n, brand: f.brand || undefined, kcal: f.v[0], protein_g: f.v[1], carbs_g: f.v[2], fat_g: f.v[3], fibre_g: f.v[4] ?? undefined, portions: (f.p || []).map(([d, g]) => `${d} = ${g} g`) })) };
    },
  },
  {
    name: "log_workout", title: "Log a workout", annotations: { ...add, idempotentHint: true },
    description: "Save a finished workout. Only log what the user says they did. Ask if the weight or reps for an exercise are missing, rather than guessing.",
    inputSchema: { type: "object", required: ["exercises"], properties: { date: DATE, name: S("Such as 'Glutes + Hamstrings'. Use the plan's workout name if it matches one."), minutes: N("How long the whole workout took, if known"), exercises: EXERCISES } },
    async run(a, { db, env }) {
      const date = day(a.date, env), notes = [];
      const w = buildWorkout(a, notes);
      const { plans, active } = await plansOf(db);
      const name = text(a.name, 50) || (w.exercises.every((e) => e.type === "cardio") ? "Cardio" : "Workout");
      const planned = plans.find((p) => p.id === active)?.data.days?.find((d) => d.name.toLowerCase() === name.toLowerCase());
      const length = num(a.minutes, "minutes", { min: 1, max: 1440 });
      const data = { date, dayId: planned?.id || "", dayName: planned?.name || name, ...w, at: Date.now(), createdAt: new Date(), ...(length ? { durationMin: length } : {}) };
      // The same workout sent twice gets the same id, so it can't be saved twice
      const id = `c${(await hash([date, data.dayName, w.exercises])).slice(0, 19)}`;
      const earlier = await db.list("workouts", { from: date, to: date });
      try { await db.write(`workouts/${id}`, data, { mode: "create" }); } catch (e) {
        if (e.status === "ALREADY_EXISTS" || e.status === "FAILED_PRECONDITION") return { saved: false, note: "This exact workout is already logged for that day." };
        throw e;
      }
      if (earlier.length) notes.push(`There was already a workout on ${date}: ${earlier.map((x) => x.data.dayName).join(", ")}. This was saved as another one.`);
      return { saved: true, ...showWorkout({ id, data }), notes };
    },
  },
  {
    name: "update_workout", title: "Correct a workout", annotations: change,
    description: "Fix a workout that's already logged. The exercises given replace all the exercises in it, so send the full list, not just the one that changed.",
    inputSchema: { type: "object", required: ["workout_id", "exercises"], properties: { workout_id: S("From get_day or get_workout_history"), name: S("New name"), date: S("New date, YYYY-MM-DD"), exercises: EXERCISES } },
    async run(a, { db, env }) {
      const id = text(a.workout_id), old = /^[\w-]+$/.test(id) && await db.get(`workouts/${id}`), notes = [];
      if (!old) throw new Mistake("No workout has that id.");
      const data = { ...buildWorkout(a, notes), ...(a.name ? { dayName: text(a.name, 50) } : {}), ...(a.date ? { date: day(a.date, env) } : {}) };
      await db.write(`workouts/${id}`, data, { updateTime: old.updateTime });
      return { saved: true, before: showWorkout(old), now: showWorkout({ id, data: { ...old.data, ...data } }), notes };
    },
  },
  {
    name: "log_food", title: "Log food", annotations: add,
    description: "Add food to a meal. For each item give a food_id from search_foods with grams, or a name with your own estimate of the totals eaten. For something they have saved, give saved_meal_id instead, or as well. Afterwards tell the user which portions or calories you guessed.",
    inputSchema: { type: "object", required: ["meal"], properties: {
      date: DATE, meal: S("Which meal", { enum: MEALS }),
      saved_meal_id: S("From get_saved_meals. Adds everything in that meal."), items: FOODS,
    } },
    async run(a, { db, env }) {
      const date = day(a.date, env);
      if (!MEALS.includes(a.meal)) throw new Mistake(`meal is one of ${MEALS.join(", ")}.`);
      const usual = a.saved_meal_id ? (await savedMeal(db, a.saved_meal_id)).data.items || [] : [];
      const built = [...usual.map(({ id, meal, ...f }) => f), ...(a.items?.length || !usual.length ? await buildFoods(a.items) : [])];
      const key = (await hash([date, a.meal, built])).slice(0, 10);
      const before = await foodDay(db, date);
      // Claude retrying after a lost reply shouldn't add lunch twice
      const again = before.items.some((i) => { const m = /^c([0-9a-f]{10})-(\d+)-/.exec(i.id || ""); return m?.[1] === key && Date.now() - Number(m[2]) < 120000; });
      if (again) return { saved: false, note: "This was already added a moment ago.", day: before.view };
      const items = built.map((f, i) => ({ id: `c${key}-${Date.now()}-${i}`, meal: a.meal, ...f }));
      await db.write(`foodDays/${date}`, { date, updatedAt: new Date() }, { append: { items } });
      return { saved: true, added: items.map(showItem), day: (await foodDay(db, date)).view };
    },
  },
  {
    name: "update_food", title: "Correct a food", annotations: change,
    description: "Fix one food that's already logged: a new amount in grams, new totals, or another meal.",
    inputSchema: { type: "object", required: ["item_id"], properties: { date: DATE, item_id: S("From get_day"), grams: N("New weight. Calories are worked out again from it."), amount: S("How to describe the new amount"), meal: S("Move to this meal", { enum: MEALS }), kcal: N("New total"), protein_g: N("New total"), carbs_g: N("New total"), fat_g: N("New total"), fibre_g: N("New total") } },
    async run(a, { db, env }) {
      const date = day(a.date, env), { doc, items } = await foodDay(db, date);
      const i = items.findIndex((x) => x.id === a.item_id);
      if (i < 0) throw new Mistake(`That food isn't logged on ${date}.`);
      const n = { ...items[i] };
      if (a.meal) { if (!MEALS.includes(a.meal)) throw new Mistake(`meal is one of ${MEALS.join(", ")}.`); n.meal = a.meal; }
      const grams = num(a.grams, "grams", { min: 0.1, max: 10000 });
      if (grams) {
        if (n.perServing) throw new Mistake("This one was logged without a weight. Give new totals instead.");
        Object.assign(n, { grams, label: text(a.amount) || `${grams} g`, ...amounts(n.per, grams) });
      } else if (a.amount) n.label = text(a.amount);
      const own = { kcal: a.kcal, p: a.protein_g, c: a.carbs_g, f: a.fat_g, fb: a.fibre_g };
      if (Object.values(own).some((v) => v != null)) {
        Object.entries(own).forEach(([k, v]) => { const x = num(v, k, { max: 6000 }); if (x != null) n[k] = k === "kcal" ? Math.round(x) : round(x, 1); });
        n.per = ["kcal", "p", "c", "f", "fb"].map((k) => round(((n[k] || 0) / n.grams) * 100, 2));
      }
      await db.write(`foodDays/${date}`, { items: items.map((x, k) => (k === i ? n : x)), updatedAt: new Date() }, { updateTime: doc.updateTime });
      return { saved: true, before: showItem(items[i]), now: showItem(n), day: (await foodDay(db, date)).view };
    },
  },
  {
    name: "get_saved_meals", title: "See saved meals", annotations: read,
    description: "The user's saved meals and foods they have often, with what's in each. Check here when they say something like 'my usual breakfast'.",
    inputSchema: { type: "object", properties: {} },
    async run(a, { db }) { return { saved_meals: (await mealsOf(db)).map(showMeal) }; },
  },
  {
    name: "save_meal", title: "Save a meal for next time", annotations: change,
    description: "Save a meal, or one food, so the user can add it in one tap from Saved meals in the app. This doesn't log it as eaten. Give items as in log_food, or from_meal to save what's already logged. To change a saved meal, give its saved_meal_id; the items given replace all of its items. Afterwards tell the user which portions or calories you guessed.",
    inputSchema: { type: "object", properties: {
      saved_meal_id: S("Only to change one that exists"), name: S("Such as 'Usual breakfast'. Needed for a new one."), items: FOODS,
      from_meal: S("Save what's logged for this meal, instead of giving items", { enum: MEALS }), date: S("The day for from_meal, YYYY-MM-DD. Leave out for today."),
    } },
    async run(a, { db, env }) {
      const old = a.saved_meal_id ? await savedMeal(db, a.saved_meal_id) : null, name = text(a.name, 60) || old?.data.name;
      if (!name) throw new Mistake("A new saved meal needs a name.");
      let foods = null;
      if (a.from_meal) {
        const date = day(a.date, env);
        foods = (await foodDay(db, date)).items.filter((i) => i.meal === a.from_meal).map(({ id, meal, ...f }) => f);
        if (!foods.length) throw new Mistake(`Nothing is logged for ${a.from_meal} on ${date}.`);
      } else if (a.items || !old) foods = await buildFoods(a.items);
      const items = foods?.map((f, i) => ({ id: `m${Date.now()}-${i}`, meal: a.from_meal || "", ...f })) || old.data.items;
      const same = (await mealsOf(db)).find((m) => m.id !== old?.id && m.data.name.toLowerCase() === name.toLowerCase());
      if (same) return { saved: false, note: "There's already a saved meal with that name. To change it, give its saved_meal_id.", existing: showMeal(same) };
      const id = old?.id || randomId();
      if (old) await db.write(`foods/${id}`, { name, items }, { updateTime: old.updateTime });
      else await db.write(`foods/${id}`, { kind: "meal", name, items, createdAt: new Date() }, { mode: "create" });
      return { saved: true, meal: showMeal({ id, data: { name, items } }), before: old ? showMeal(old) : undefined };
    },
  },
  {
    name: "log_body", title: "Log weight and body fat", annotations: { ...add, idempotentHint: true },
    description: "Save weight, body fat and/or waist for a day. Only the ones given change.",
    inputSchema: { type: "object", properties: { date: DATE, weight: N("Body weight"), weight_unit: S("Unit of the weight", { enum: ["kg", "lb"] }), body_fat_percent: N("Such as 23.5"), waist_cm: N("Waist in cm") } },
    async run(a, { db, env }) {
      const date = day(a.date, env), lb = a.weight_unit === "lb";
      const weight = num(a.weight, "weight", lb ? { min: 55, max: 770 } : { min: 25, max: 350 });
      const fat = num(a.body_fat_percent, "body_fat_percent", { min: 3, max: 70 }), waist = num(a.waist_cm, "waist_cm", { min: 30, max: 250 });
      if (weight == null && fat == null && waist == null) throw new Mistake("Give a weight, body fat or waist.");
      const data = { date, updatedAt: new Date() };
      if (weight != null) data.kg = round(weight * (lb ? LB : 1), 4);
      if (fat != null) data.fatPct = fat;
      if (waist != null) data.waistCm = waist;
      await db.write(`body/${date}`, data);
      return { saved: true, date, weight_kg: data.kg && round(data.kg, 1), body_fat_percent: data.fatPct, waist_cm: data.waistCm };
    },
  },
  {
    name: "get_plans", title: "See training plans", annotations: read,
    description: "All training plans, with the workouts, sets and reps in each, and which one is in use.",
    inputSchema: { type: "object", properties: {} },
    async run(a, { db }) { const { plans, active } = await plansOf(db); return { plans: plans.map((p) => showPlan(p, active)) }; },
  },
  {
    name: "save_plan", title: "Save a training plan", annotations: change,
    description: "Make a new plan, or change one by giving its plan_id. When changing one, the workouts given replace all of its workouts, so call get_plans first and send the full plan. Show the user the plan and get their OK before saving. It appears in the app's Train tab.",
    inputSchema: { type: "object", required: ["workouts"], properties: {
      plan_id: S("Only to change an existing plan"), name: S("Plan name. Needed for a new plan."), use_now: { type: "boolean", description: "Make it the plan in use. New plans are used straight away unless this is false." },
      workouts: { type: "array", items: { type: "object", required: ["name", "exercises"], properties: {
        name: S("Such as 'Glutes + Hamstrings'"), weekday: S("Leave out if it isn't tied to a day", { enum: DAYS }),
        exercises: { type: "array", items: { type: "object", required: ["name"], properties: { name: S("As in search_exercises where possible"), sets: N("Sets"), reps_from: N("Lowest reps"), reps_to: N("Highest reps"), seconds: N("Per set, for planks and holds"), minutes: N("For cardio, instead of sets") } } },
      } } },
    } },
    async run(a, { db }) {
      const id = text(a.plan_id), notes = [];
      const old = id ? /^[\w-]+$/.test(id) && await db.get(`plans/${id}`) : null;
      if (id && !old) throw new Mistake("No plan has that id. Call get_plans.");
      const name = text(a.name, 50) || old?.data.name;
      if (!name) throw new Mistake("A new plan needs a name.");
      const days = buildDays(a.workouts, old?.data.days || [], notes);
      const planId = old ? id : `c${(await hash([name, days.map((d) => ({ ...d, id: 0 }))])).slice(0, 19)}`;
      if (old) await db.write(`plans/${planId}`, { name, days }, { updateTime: old.updateTime });
      else {
        try { await db.write(`plans/${planId}`, { name, days, createdAt: new Date() }, { mode: "create" }); } catch (e) {
          if (e.status !== "ALREADY_EXISTS" && e.status !== "FAILED_PRECONDITION") throw e;
        }
      }
      if (a.use_now === true || (!old && a.use_now !== false)) await db.write("settings/app", { activePlan: planId });
      const now = await plansOf(db);
      return { saved: true, plan: showPlan({ id: planId, data: { name, days } }, now.active), before: old ? showPlan(old, now.active) : undefined, notes };
    },
  },
];

export async function callTool(name, args, ctx) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  try {
    return { content: [{ type: "text", text: JSON.stringify(await tool.run(args || {}, ctx)) }] };
  } catch (e) {
    if (e.status === "FAILED_PRECONDITION" || e.status === "ABORTED") e.message = "That changed in the app at the same moment. Read it again, then retry.";
    else if (!(e instanceof Mistake)) console.error(name, e.message);
    return { isError: true, content: [{ type: "text", text: e.message || "Something went wrong." }] };
  }
}
