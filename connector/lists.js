/*******************************************************
 *  THE APP'S EXERCISE AND FOOD LISTS
 *  Read once when the service starts, so each request stays quick
 *******************************************************/
import exercises from "../data/exercises.json";
import foods from "../data/foods.json";

/* Same matching as exercises.js, so names line up with the app */
const norm = (s) => String(s).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  .split(" ").map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)).join(" ");
const plain = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%]+/g, " ").trim();

const byName = new Map(), byId = new Map();
const lifts = exercises.map((e) => ({ e, words: [e.n, ...(e.a || [])].map(norm) }));
lifts.forEach(({ e, words }) => { byId.set(e.id, e); byName.set(words[0], e); });
[...lifts].sort((a, b) => (a.e.r ?? 999) - (b.e.r ?? 999)).forEach(({ e, words }) => words.forEach((w) => { if (!byName.has(w)) byName.set(w, e); }));
const basics = foods.map((f) => ({ f, words: [f.n, ...(f.a || [])].map((w) => " " + plain(w)) }));

export const findExercise = (name, id) => (id && byId.get(id)) || byName.get(norm(name)) || null;
export const exerciseKey = (name, id) => findExercise(name, id)?.id || norm(name);

function rank(rows, q, bonus) {
  const parts = q.split(" ").filter(Boolean);
  if (!parts.length) return [];
  const hits = [];
  for (const row of rows) {
    let best = -1;
    for (const w0 of row.words) {
      const w = w0.trimStart();
      const s = w === q ? 100 : w.startsWith(q) ? 75 : parts.every((p) => (" " + w).includes(" " + p)) ? 50 : -1;
      if (s > best) best = s;
    }
    if (best > 0) hits.push([best + bonus(row) - row.words[0].length / 60, row]);
  }
  return hits.sort((a, b) => b[0] - a[0]).map(([, r]) => r);
}
const common = (r) => (r != null ? 30 - r / 10 : 0);
export const searchExercises = (q, n = 8) => rank(lifts, norm(q), (r) => common(r.e.r)).slice(0, n).map((r) => r.e);
export const searchFoods = (q, n = 8) => {
  let hits = rank(basics, plain(q), (r) => common(r.f.r));
  if (!hits.length) hits = rank(basics, plain(q).split(" ").map((w) => w.replace(/e?s$/, "")).join(" "), (r) => common(r.f.r));
  return hits.slice(0, n).map((r) => r.f);
};
const foodById = new Map(foods.map((f) => [f.id, f]));
export const foodFromList = (id) => foodById.get(id) || null;
