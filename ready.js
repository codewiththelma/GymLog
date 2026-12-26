/*******************************************************
 *  READY-MADE WORKOUTS
 *  [exercise id, sets, lowest reps, highest reps] or [id, "min", minutes] / [id, sets, "s", seconds]
 *******************************************************/
export const READY = [
  { name: "Full body", about: "A bit of everything. Good if you train 2 or 3 days a week.", mins: 50, items: [
    ["Barbell_Squat", 3, 6, 10], ["Dumbbell_Bench_Press", 3, 8, 12], ["Seated_Cable_Rows", 3, 8, 12],
    ["Romanian_Deadlift", 3, 8, 10], ["Dumbbell_Shoulder_Press", 2, 10, 12], ["Plank", 3, "s", 40]] },
  { name: "Glute focus", about: "Hip thrusts first, while you're fresh.", mins: 50, items: [
    ["Barbell_Hip_Thrust", 4, 8, 12], ["Romanian_Deadlift", 3, 8, 10], ["Dumbbell_Step_Ups", 3, 10, 12],
    ["One-Legged_Cable_Kickback", 2, 12, 15], ["Thigh_Abductor", 3, 15, 20]] },
  { name: "Legs", about: "Quads, hamstrings and calves, mostly on machines.", mins: 55, items: [
    ["Hack_Squat", 3, 8, 12], ["Leg_Press", 3, 10, 15], ["Leg_Extensions", 3, 12, 15],
    ["Seated_Leg_Curl", 3, 10, 12], ["Standing_Calf_Raises", 4, 10, 15]] },
  { name: "Back and biceps", about: "Rows and pulldowns, then curls.", mins: 45, items: [
    ["Wide-Grip_Lat_Pulldown", 3, 8, 12], ["Seated_Cable_Rows", 3, 8, 12], ["One-Arm_Dumbbell_Row", 3, 10, 12],
    ["Dumbbell_Bicep_Curl", 3, 10, 12], ["Hammer_Curls", 2, 10, 12]] },
  { name: "Chest, shoulders, triceps", about: "All the pushing muscles in one go.", mins: 45, items: [
    ["Dumbbell_Bench_Press", 3, 8, 12], ["Machine_Shoulder_Military_Press", 3, 8, 12], ["Side_Lateral_Raise", 3, 12, 15],
    ["Triceps_Pushdown_-_Rope_Attachment", 3, 10, 12], ["Triceps_Overhead_Extension_with_Rope", 2, 10, 12]] },
  { name: "At home, no equipment", about: "Just you and some floor space.", mins: 25, items: [
    ["Bodyweight_Squat", 3, 12, 20], ["Pushups", 3, 6, 15], ["Bodyweight_Walking_Lunge", 3, 10, 12],
    ["Single_Leg_Glute_Bridge", 3, 10, 15], ["Dead_Bug", 3, 8, 12], ["Plank", 3, "s", 30]] },
  { name: "Core", about: "Short enough to add to another workout.", mins: 15, items: [
    ["Knee_Hip_Raise_On_Parallel_Bars", 3, 10, 15], ["Ab_Crunch_Machine", 3, 12, 15], ["Dead_Bug", 3, 8, 12], ["Plank", 3, "s", 40]] },
  { name: "Cardio", about: "Steady cardio on two machines.", mins: 35, items: [
    ["Stairmaster", "min", 15], ["Walking_Treadmill", "min", 20]] },
];

/* → the same shape as an exercise in a plan */
export const readyItems = (w, find) => w.items.map(([id, a, b, c]) => {
  const base = { id, name: find("", id)?.n || id };
  if (a === "min") return { ...base, minutes: b };
  if (b === "s") return { ...base, sets: a, seconds: c };
  return { ...base, sets: a, lo: b, hi: c };
});
