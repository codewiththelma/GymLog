/* Dates are saved as "2026-12-24", in the phone's own time zone */
export const dayKey = (d = new Date()) => d.toLocaleDateString("en-CA");
export const fromKey = (key) => new Date(key + "T12:00:00");
export const shift = (key, n) => { const d = fromKey(key); d.setDate(d.getDate() + n); return dayKey(d); };
/* Monday = 0 */
export const weekday = (key) => (fromKey(key).getDay() + 6) % 7;
export const monday = (key) => shift(key, -weekday(key));
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const show = (key, opts = { day: "numeric", month: "short" }) => fromKey(key).toLocaleDateString("en-GB", opts);
export const ago = (key) => {
  const n = Math.round((fromKey(dayKey()) - fromKey(key)) / 86400000);
  return n <= 0 ? "today" : n === 1 ? "yesterday" : n < 7 ? show(key, { weekday: "long" }) : show(key);
};
