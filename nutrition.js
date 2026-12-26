/*******************************************************
 *  NUTRITION SUMS (no screen code in here)
 *  A "per" list is always [kcal, protein, carbs, fat, fibre]
 *******************************************************/
export const NUTRIENTS = [
  { key: "kcal", label: "Calories", unit: "kcal" },
  { key: "p", label: "Protein", unit: "g" },
  { key: "c", label: "Carbs", unit: "g" },
  { key: "f", label: "Fat", unit: "g" },
  { key: "fb", label: "Fibre", unit: "g" },
];
export const MIN_KCAL = 1200;

const r1 = (n) => Math.round(n * 10) / 10;

export function amounts(per, grams) {
  const out = {};
  NUTRIENTS.forEach(({ key }, i) => { out[key] = r1(((per[i] || 0) * grams) / 100); });
  out.kcal = Math.round(out.kcal);
  return out;
}

export function sum(items = []) {
  const t = { kcal: 0, p: 0, c: 0, f: 0, fb: 0 };
  items.forEach((i) => Object.keys(t).forEach((k) => { t[k] += Number(i[k]) || 0; }));
  Object.keys(t).forEach((k) => { t[k] = r1(t[k]); });
  t.kcal = Math.round(t.kcal);
  return t;
}

/* Do the calories roughly match the macros? Catches bad crowd-sourced entries. */
export function looksWrong(per) {
  const [kcal, p, c, f] = per.map((v) => v || 0);
  const fromMacros = 4 * p + 4 * c + 9 * f;
  return p + c + f > 105 || kcal > 905 || (kcal > 40 && fromMacros > 0 && (fromMacros / kcal < 0.6 || fromMacros / kcal > 1.5));
}

/*******************************************************
 *  SUGGESTED TARGETS (Mifflin-St Jeor)
 *******************************************************/
export const ACTIVITY = {
  1.4: "Mostly sitting, 1–2 workouts a week",
  1.55: "3–5 workouts a week",
  1.7: "On my feet all day, or 6+ workouts",
};

export function suggestTargets({ aim, sex, age, cm, kg, activity }) {
  if (!(age > 0 && cm > 0 && kg > 0)) return { error: "Fill in age, height and weight first." };
  if (age < 18) return { error: "These sums are only for adults. If you're under 18, talk to a doctor or dietitian about targets." };
  if (cm < 120 || cm > 230 || kg < 30 || kg > 300) return { error: "Check your height and weight." };
  if (aim === "lose" && kg / (cm / 100) ** 2 < 18.5) {
    return { error: "You're already below the healthy weight range for your height, so this won't suggest a cut. A GP or dietitian can help." };
  }
  const bmr = 10 * kg + 6.25 * cm - 5 * age + { female: -161, male: 5 }[sex];
  const uses = bmr * activity;
  const wanted = uses * { lose: 0.85, maintain: 1, gain: 1.1 }[aim];
  const kcal = Math.round(Math.max(wanted, bmr, sex === "male" ? 1500 : MIN_KCAL) / 10) * 10;
  const p = Math.round(Math.min(kg * 1.8, 200, (kcal * 0.35) / 4) / 5) * 5;
  const f = Math.round((kcal * 0.3) / 9 / 5) * 5;
  const c = Math.round((kcal - p * 4 - f * 9) / 4 / 5) * 5;
  return { kcal, p, c, f, fb: 30, uses: Math.round(uses / 10) * 10 };
}

/*******************************************************
 *  CALORIES BURNED IN WORKOUTS (rough estimate)
 *  Only counts what's above resting, so it isn't counted twice
 *******************************************************/
const MET = [
  [/stair ?master|step mill|stairs/i, 8.5], [/incline walk|hik|ruck/i, 6], [/walk/i, 3.5],
  [/skip|rope/i, 10], [/jog/i, 7.5], [/run|sprint/i, 9.5], [/swim/i, 6], [/row/i, 6.5],
  [/cycl|bike|bicycl|spin/i, 6.8], [/elliptical/i, 5],
];
const LIFTING_MET = 3.5, MIN_PER_SET = 2.5;

export function workoutBurn(workout, kg) {
  let kcal = 0;
  (workout.exercises || []).forEach((e) => {
    if (e.type === "cardio") {
      const met = (MET.find(([re]) => re.test(e.name)) || [0, 5])[1];
      const minutes = e.minutes ?? (e.distanceKm ? e.distanceKm * (met > 7 ? 6.5 : 12) : 0);
      kcal += ((met - 1) * kg * minutes) / 60;
    } else {
      const sets = Array.isArray(e.setLog) ? e.setLog.length : Math.min(Number(e.sets) || 0, 30);
      kcal += ((LIFTING_MET - 1) * kg * sets * MIN_PER_SET) / 60;
    }
  });
  return Math.round(kcal / 5) * 5;
}
