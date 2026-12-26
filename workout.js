/*******************************************************
 *  WORKOUT DATA: units, reading, writing, records
 *  Weights are always stored in kg, distance in km.
 *  No screen code in here.
 *******************************************************/
import { exerciseKey, findExercise, guessType } from "./exercises.js";

const KG_PER_LB = 0.45359237;
const UNIT_KEY = "gymLog-unit";
const DEFAULT_SETS = 3;
export const setUnit = (u) => localStorage.setItem(UNIT_KEY, u);

/*******************************************************
 *  UNITS
 *******************************************************/
export function getUnit() {
  return localStorage.getItem(UNIT_KEY) === "lb" ? "lb" : "kg";
}
export const round = (n, dp) => Number(n.toFixed(dp));
export const toKg = (n) => (getUnit() === "lb" ? round(n * KG_PER_LB, 4) : n);
export const fromKg = (kg) => (getUnit() === "lb" ? round(kg / KG_PER_LB, 1) : round(kg, 2));
export const showVolume = (kg) => `${Math.round(getUnit() === "lb" ? kg / KG_PER_LB : kg).toLocaleString("en-GB")} ${getUnit()}`;

/* "" or rubbish → null, so an empty box is never saved as 0 */
export const num = (v) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/*******************************************************
 *  READING SAVED WORKOUTS (old and new format)
 *  Old: { name, sets: 3, reps: 10, weight: 40 }
 *  New: adds type, setLog: [{ reps, weight, seconds }] or minutes/distanceKm/level/incline
 *******************************************************/
export function readSets(e) {
  if (Array.isArray(e.setLog)) return e.setLog;
  return Array.from({ length: Math.min(Number(e.sets) || 0, 30) }, () => ({ reps: Number(e.reps) || 0, weight: Number(e.weight) || 0 }));
}

function describeSet(s) {
  const w = s.weight ? `${fromKg(s.weight)} ${getUnit()}` : "";
  if (s.seconds != null) return { n: `${s.seconds}s`, w };
  return { n: `${s.reps}`, w };
}

export function describeExercise(e) {
  if (e.type === "cardio") {
    return [
      e.minutes != null && `${e.minutes} min`,
      e.distanceKm != null && `${e.distanceKm} km`,
      e.level != null && `level ${e.level}`,
      e.incline != null && `${e.incline}% incline`,
    ].filter(Boolean).join(" · ");
  }
  const sets = readSets(e).map(describeSet);
  if (!sets.length) return "";
  if (sets.every((s) => s.n === sets[0].n && s.w === sets[0].w)) {
    return `${sets.length} × ${sets[0].n}${sets[0].w ? ` @ ${sets[0].w}` : ""}`;
  }
  return sets.map((s) => (s.w ? `${s.w} × ${s.n}` : s.n)).join(", ");
}

export const cardioMinutes = (w) =>
  (w.exercises || []).reduce((t, e) => t + (e.type === "cardio" ? Number(e.minutes) || 0 : 0), 0);

/*******************************************************
 *  THE WORKOUT BEING LOGGED
 *  item: { name, id, type, target, sets: [{ w, kg, r, s, ok }], cardio: {} }
 *  w/r/s are exactly what's typed in the boxes
 *******************************************************/
export const CARDIO = {
  minutes: { label: "Minutes", short: "Min" },
  distanceKm: { label: "Distance (km)", short: "km" },
  level: { label: "Level", short: "Level" },
  incline: { label: "Incline (%)", short: "Incline" },
};
const FIELD_NAMES = { dist: "distanceKm", level: "level", incline: "incline" };
export const cardioFields = (item) => {
  const f = findExercise(item.name, item.id)?.f;
  const fields = ["minutes", ...(f ? f.map((x) => FIELD_NAMES[x]) : ["distanceKm", "level", "incline"])];
  Object.keys(item.cardio).forEach((k) => { if (item.cardio[k] !== "" && !fields.includes(k)) fields.push(k); });
  return fields;
};

export const emptySet = () => ({ w: "", kg: null, r: "", s: "" });
export const setDone = (item, s) => (item.type === "timed" ? num(s.s) > 0 : num(s.r) > 0);
export const touched = (s) => s.w !== "" || s.r !== "" || s.s !== "";
export const hasData = (item) =>
  item.type === "cardio" ? Object.values(item.cardio).some((v) => v !== "") : item.sets.some(touched);
export const sameSets = (item) => {
  const f = item.type === "timed" ? "s" : "r";
  return item.sets.every((s) => s.w === item.sets[0]?.w && s[f] === item.sets[0]?.[f]);
};

/* "4 × 8–12", "15 min" */
export function describeTarget(t) {
  if (!t) return "";
  if (t.minutes) return `${t.minutes} min`;
  if (t.seconds) return `${t.sets} × ${t.seconds}s`;
  if (!t.sets) return "";
  if (!t.lo && !t.hi) return `${t.sets} set${t.sets === 1 ? "" : "s"}`;
  return `${t.sets} × ${t.lo && t.hi && t.lo !== t.hi ? `${t.lo}–${t.hi}` : t.hi || t.lo}`;
}

export function createModel(getWorkouts) {
  /* Most recent time this exercise was logged in the same way */
  function lastTime(item, skipId) {
    const key = exerciseKey(item.name, item.id);
    for (const w of getWorkouts()) {
      if (w.id === skipId) continue;
      const e = (w.exercises || []).find((x) => exerciseKey(x.name, x.exerciseId) === key);
      if (!e) continue;
      const isCardio = e.type === "cardio";
      if (isCardio !== (item.type === "cardio")) continue;
      if (!isCardio && (item.type === "timed") !== readSets(e).some((s) => s.seconds != null)) continue;
      return { entry: e, date: w.date, sets: isCardio ? [] : readSets(e) };
    }
    return null;
  }

  function resolveType(name, id) {
    const key = exerciseKey(name, id);
    for (const w of getWorkouts()) {
      const e = (w.exercises || []).find((x) => x.type && exerciseKey(x.name, x.exerciseId) === key);
      if (e) return e.type;
    }
    return findExercise(name, id)?.t || guessType(name);
  }

  function fillSets(item) {
    const n = Math.min(item.target?.sets || lastTime(item)?.sets.length || DEFAULT_SETS, 12);
    item.sets = Array.from({ length: n }, emptySet);
  }

  /* from a plan, a ready-made workout or the exercise picker */
  function newItem({ name, id = null, type, sets, lo, hi, seconds, minutes }) {
    const ex = findExercise(name, id);
    const target = sets || minutes ? { sets, lo, hi, seconds, minutes } : null;
    const item = { name, id: ex?.id || null, type: type && !ex ? type : resolveType(name, id), target, sets: [], cardio: {} };
    fillSets(item);
    return item;
  }

  /* from a saved workout, to edit it */
  function fromSaved(e) {
    const ex = findExercise(e.name, e.exerciseId);
    const timed = readSets(e).some((s) => s.seconds != null);
    const type = e.type || (timed ? "timed" : ex?.t === "body" || ex?.t === "weight" ? ex.t : "weight");
    const item = { name: e.name, id: e.exerciseId || ex?.id || null, type, target: null, sets: [], cardio: {} };
    if (type === "cardio") Object.keys(CARDIO).forEach((f) => { if (e[f] != null) item.cardio[f] = String(e[f]); });
    else item.sets = readSets(e).map((s) => ({
      w: s.weight ? String(fromKg(s.weight)) : "", kg: s.weight || null,
      r: s.reps != null ? String(s.reps) : "", s: s.seconds != null ? String(s.seconds) : "", ok: true,
    }));
    if (type !== "cardio" && !item.sets.length) item.sets = [emptySet()];
    return item;
  }

  /* Grey numbers: the set above if you've filled it in, otherwise last session */
  function hint(item, i) {
    for (let j = i - 1; j >= 0; j--) {
      if (setDone(item, item.sets[j])) return { kg: item.sets[j].kg, r: item.sets[j].r, s: item.sets[j].s };
    }
    const last = lastTime(item)?.sets;
    const l = last?.[Math.min(i, last.length - 1)];
    if (l) return { kg: l.weight || null, r: l.reps ?? "", s: l.seconds ?? "" };
    return { kg: null, r: item.target?.lo ?? "", s: item.target?.seconds ?? "" };
  }

  function toSaved(item) {
    const base = { name: item.name, exerciseId: item.id, type: item.type };
    if (item.type === "cardio") {
      const out = { ...base, sets: 0, reps: 0, weight: 0, volume: 0 };
      Object.keys(CARDIO).forEach((f) => { if (num(item.cardio[f]) != null) out[f] = num(item.cardio[f]); });
      return out.minutes > 0 || out.distanceKm > 0 ? out : null;
    }
    const timed = item.type === "timed";
    const setLog = item.sets.filter((s) => setDone(item, s)).map((s) => ({
      ...(timed ? { seconds: num(s.s) } : { reps: num(s.r) }),
      weight: s.kg || 0,
    }));
    if (!setLog.length) return null;
    const top = setLog.reduce((a, b) => (b.weight > a.weight ? b : a));
    // sets/reps/weight stay as plain numbers so older versions of the app can still read this
    return {
      ...base, setLog, sets: setLog.length, reps: top.reps ?? 0, weight: top.weight,
      volume: timed ? 0 : round(setLog.reduce((t, s) => t + s.reps * s.weight, 0), 2),
    };
  }

  return { lastTime, fillSets, newItem, fromSaved, hint, toSaved };
}

/*******************************************************
 *  RECORDS AND LIFT HISTORY
 *******************************************************/
/* The one number that counts for an exercise in one workout */
export function best(e) {
  if (e.type === "cardio") {
    if (e.distanceKm > 0) return { kind: "km", v: e.distanceKm, text: `${e.distanceKm} km` };
    return e.minutes > 0 ? { kind: "min", v: e.minutes, text: `${e.minutes} min` } : null;
  }
  const sets = readSets(e);
  if (!sets.length) return null;
  if (sets.some((s) => s.seconds != null)) {
    const v = Math.max(...sets.map((s) => s.seconds || 0));
    return { kind: "s", v, text: `${v}s` };
  }
  const top = Math.max(...sets.map((s) => s.weight || 0));
  if (top > 0) {
    const reps = Math.max(...sets.filter((s) => s.weight === top).map((s) => s.reps));
    return { kind: "kg", v: top, text: `${fromKg(top)} ${getUnit()} × ${reps}` };
  }
  const v = Math.max(...sets.map((s) => s.reps || 0));
  return v ? { kind: "reps", v, text: `${v} reps` } : null;
}

/* Oldest first: [{ date, e, best }] */
export function liftHistory(workouts, name, id) {
  const key = exerciseKey(name, id);
  return workouts.flatMap((w) => (w.exercises || [])
    .filter((e) => exerciseKey(e.name, e.exerciseId) === key)
    .map((e) => ({ date: w.date, workoutId: w.id, e, best: best(e) })))
    .filter((x) => x.best).sort((a, b) => a.date.localeCompare(b.date));
}

/* Exercises in this workout that beat every earlier one. The first time doesn't count. */
export function recordsIn(workout, workouts) {
  const earlier = workouts.filter((w) => w.id !== workout.id && w.date <= workout.date
    && (w.date < workout.date || (w.at || 0) < (workout.at || Infinity)));
  return (workout.exercises || []).map((e) => {
    const b = best(e);
    const past = b ? liftHistory(earlier, e.name, e.exerciseId).filter((x) => x.best.kind === b.kind) : [];
    return past.length && b.v > Math.max(...past.map((x) => x.best.v)) ? { name: e.name, text: b.text } : null;
  }).filter(Boolean);
}
