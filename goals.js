/*******************************************************
 *  CHALLENGE GOALS
 *  Progress comes from what's logged. Shared challenges live in
 *  sharedChallenges/{code}; each person only writes their own score.
 *******************************************************/
import {
  deleteField, doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc,
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import { esc } from "./exercises.js";
import { sum } from "./nutrition.js";
import { cardioMinutes } from "./workout.js";

export const METRICS = {
  trained: { label: "Days trained", unit: "days", done: "Log a workout" },
  cardio: { label: "Cardio minutes", unit: "min", done: "Do some cardio" },
  distance: { label: "Distance covered", unit: "km", done: null },
  protein: { label: "Days hitting your protein target", unit: "days", done: "Hit your protein target" },
  foodlog: { label: "Days food logged", unit: "days", done: "Log your food" },
};

export function dayValue(metric, day, { workouts, foodDays, goals }) {
  const w = workouts.filter((x) => x.date === day);
  const items = foodDays.get(day)?.items || [];
  switch (metric) {
    case "trained": return w.length ? 1 : 0;
    case "cardio": return w.reduce((t, x) => t + cardioMinutes(x), 0);
    case "distance": return w.reduce((t, x) => t + (x.exercises || []).reduce((n, e) => n + (Number(e.distanceKm) || 0), 0), 0);
    case "protein": return goals?.p > 0 && sum(items).p >= goals.p ? 1 : 0;
    case "foodlog": return items.length ? 1 : 0;
    default: return 0;
  }
}

export function daysBetween(start, end) {
  const out = [];
  const d = new Date(start + "T12:00:00");
  for (let i = 0; i < 1100; i++) {
    const k = d.toLocaleDateString("en-CA");
    if (k > end) break;
    out.push(k);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export function goalProgress(c, data) {
  const v = daysBetween(c.start, c.end).reduce((t, d) => t + dayValue(c.goal.metric, d, data), 0);
  return Math.round(v * 10) / 10;
}

export function goalHtml(c, value, today) {
  const m = METRICS[c.goal.metric];
  const pct = Math.min((value / c.goal.target) * 100, 100);
  const days = daysBetween(c.start, c.end);
  const left = days.filter((d) => d >= today).length;
  const need = Math.max(c.goal.target - value, 0);
  let note = "";
  if (!need) note = "Done!";
  else if (today > c.end) note = "Finished";
  else if (today < c.start) note = "Hasn't started yet";
  else if (m.unit === "days") note = `${need} more in ${left} day${left === 1 ? "" : "s"}`;
  else note = `About ${Math.ceil((need / left) * 10) / 10} ${m.unit} a day to go`;
  return `<div class="goal-line"><span>${m.label}</span><strong>${value} / ${c.goal.target}${m.unit === "days" ? "" : ` ${m.unit}`}</strong></div>
    <div class="goal-bar"><i style="width:${pct}%"></i></div><p class="goal-note">${note}</p>`;
}

/*******************************************************
 *  SHARED WITH FRIENDS
 *******************************************************/
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => [...crypto.getRandomValues(new Uint8Array(10))].map((n) => ALPHABET[n % ALPHABET.length]).join("");
export const cleanCode = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");

export function initShared({ db, uid, getName, onChange }) {
  const boards = new Map(); // code → data, or null if it's gone
  const watching = new Map();
  const sent = new Map();
  const ref = (code) => doc(db, "sharedChallenges", code);
  const me = (value) => ({ name: getName(), value, updatedAt: serverTimestamp() });

  return {
    board: (code) => boards.get(code),

    async create(c, value) {
      const code = newCode();
      await setDoc(ref(code), {
        owner: uid, title: c.title, start: c.start, end: c.end, goal: c.goal,
        members: { [uid]: me(value) }, createdAt: serverTimestamp(),
      });
      sent.set(code, value);
      return code;
    },

    async join(code) {
      const snap = await getDoc(ref(code));
      if (!snap.exists()) return null;
      await updateDoc(ref(code), { [`members.${uid}`]: me(0) });
      return snap.data();
    },

    leave: (code) => updateDoc(ref(code), { [`members.${uid}`]: deleteField() }),

    /* Follow every shared challenge and send my score when it changes */
    sync(challenges, valueOf, today) {
      const live = new Set(challenges.filter((c) => c.shareCode).map((c) => c.shareCode));
      watching.forEach((stop, code) => { if (!live.has(code)) { stop(); watching.delete(code); boards.delete(code); } });
      challenges.filter((c) => c.shareCode).forEach((c) => {
        const code = c.shareCode;
        if (!watching.has(code)) {
          watching.set(code, onSnapshot(ref(code), (d) => {
            boards.set(code, d.exists() ? d.data() : null);
            onChange(code);
          }, (e) => { console.error(e); boards.set(code, null); onChange(code); }));
        }
        const mine = boards.get(code)?.members?.[uid];
        if (!mine || today < c.start) return;
        const value = valueOf(c);
        if (mine.value === value || sent.get(code) === value) return;
        sent.set(code, value);
        updateDoc(ref(code), { [`members.${uid}`]: me(value) }).catch((e) => { sent.delete(code); console.error(e); });
      });
    },

    boardHtml(code) {
      const b = boards.get(code);
      if (b === undefined) return `<p class="goal-note">Loading the leaderboard…</p>`;
      if (!b) return `<p class="goal-note">Couldn't load the leaderboard.</p>`;
      const unit = METRICS[b.goal.metric]?.unit === "days" ? "" : ` ${METRICS[b.goal.metric]?.unit}`;
      const list = Object.entries(b.members || {}).sort((x, y) => (y[1].value || 0) - (x[1].value || 0));
      const place = (v) => 1 + list.filter(([, m]) => (m.value || 0) > (v || 0)).length;
      return `<h2>Leaderboard</h2><ol class="board">${list.map(([id, m]) => `<li${id === uid ? ' class="me"' : ""}><span class="place">${place(m.value)}</span>
        <span>${esc(m.name || "Someone")}${id === uid ? " (you)" : ""}</span><strong>${Number(m.value) || 0}${unit}</strong></li>`).join("")}</ol>`;
    },
  };
}
