/*******************************************************
 *  EXERCISE LIST, PICKER AND DEMOS
 *  Data: data/exercises.json, built from
 *  https://github.com/yuhonas/free-exercise-db
 *******************************************************/
const IMG_BASE =
  "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a304abf2afcf2d2e89db658431f2a1ae52b5ebf1/exercises/";
const CUSTOM_KEY = "gymLog-custom-exercises";
const PAGE = 40;

/* How each kind of exercise is logged */
export const TYPES = {
  weight: "Weight × reps",
  body: "Bodyweight reps",
  timed: "Timed (seconds)",
  cardio: "Cardio (time, distance)",
};

const MUSCLES = ["All", "Glutes", "Quads", "Hamstrings", "Calves", "Inner thigh", "Back", "Core",
  "Biceps", "Triceps", "Shoulders", "Chest", "Forearms", "Neck", "Cardio", "Stretch"];
const EQUIPMENT = ["Barbell", "Dumbbell", "Machine", "Cable", "Bodyweight", "Kettlebell", "Bands",
  "EZ bar", "Medicine ball", "Exercise ball", "Foam roller", "Other"];

let catalogue = [];
let byId = new Map();
let byName = new Map();
let stepsPromise = null;

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const norm = (s) =>
  String(s).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
    .split(" ").map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)).join(" ");

export async function loadCatalogue() {
  const res = await fetch("data/exercises.json");
  if (!res.ok) throw new Error("Exercise list failed to load");
  catalogue = await res.json();
  byId = new Map(catalogue.map((e) => [e.id, e]));
  byName = new Map();
  catalogue.forEach((e) => {
    e.key = norm(e.n);
    e.words = [e.key, ...(e.a || []).map(norm)];
    byName.set(e.key, e);
  });
  // Other names only fill gaps, with the most common exercise winning
  [...catalogue].sort((a, b) => (a.r ?? 999) - (b.r ?? 999)).forEach((e) =>
    e.words.forEach((w) => { if (!byName.has(w)) byName.set(w, e); }));
}

export const findExercise = (name, id) => (id && byId.get(id)) || byName.get(norm(name)) || null;

/* Same exercise = same key, even if it was typed slightly differently before */
export const exerciseKey = (name, id) => findExercise(name, id)?.id || norm(name);

function customTypes() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY)) || {}; } catch { return {}; }
}
export function rememberCustomType(name, type) {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify({ ...customTypes(), [norm(name)]: type })); } catch { /* private mode */ }
}
export function guessType(name) {
  const saved = customTypes()[norm(name)];
  if (saved) return saved;
  if (/\b(run|running|jog|walk|cycl|bike|spin|swim|row(er|ing machine)|cardio|treadmill|elliptical|stair ?master|stairs|hike|class|zumba|football|gaa|tennis)/i.test(name)) return "cardio";
  if (/\b(plank|hold|stretch|wall sit|hang)\b/i.test(name)) return "timed";
  return "weight";
}

/*******************************************************
 *  SEARCH
 *******************************************************/
function score(e, q, words) {
  if (!q) return 1000 - (e.r ?? 500);
  let best = -1;
  e.words.forEach((w, i) => {
    let s = -1;
    if (w === q) s = 100;
    else if (w.startsWith(q)) s = 80;
    else if ((" " + w).includes(" " + q)) s = 60;
    else if (words.every((x) => (" " + w).includes(" " + x))) s = 45;
    if (s > 0 && i) s -= 5;
    best = Math.max(best, s);
  });
  // "cable glute" and "machine quads" should work too
  if (best < 0 && words.every((x) => norm(`${e.n} ${(e.a || []).join(" ")} ${e.g} ${e.e}`).includes(x))) best = 25;
  if (best < 0) return -1;
  return best + (e.r != null ? 30 - e.r / 10 : 0) - e.n.length / 100;
}

export function searchExercises(query, muscle = "All", equipment = "", extra = []) {
  const q = norm(query);
  const words = q.split(" ").filter(Boolean);
  return [...extra, ...catalogue]
    .filter((e) => (muscle === "All" || e.g === muscle) && (!equipment || e.e === equipment))
    .map((e) => [score(e, q, words), e])
    .filter(([s]) => s >= 0)
    .sort((a, b) => b[0] - a[0] || a[1].n.localeCompare(b[1].n))
    .map(([, e]) => e);
}

/*******************************************************
 *  SHEETS (picker + demo)
 *******************************************************/
export function openSheet(html, className = "") {
  const opener = document.activeElement;
  const el = document.createElement("div");
  el.className = `sheet ${className}`;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="sheet-card">${html}</div>`;
  const onKey = (e) => {
    if (e.key === "Escape" && el === [...document.querySelectorAll(".sheet")].at(-1)) close();
  };
  function close() {
    document.removeEventListener("keydown", onKey);
    el.remove();
    if (!document.querySelector(".sheet")) document.body.classList.remove("sheet-open");
    opener?.focus?.({ preventScroll: true });
    el.onclosed?.();
  }
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest("[data-close]")) close();
  });
  document.addEventListener("keydown", onKey);
  document.body.append(el);
  document.body.classList.add("sheet-open");
  return { el, close };
}

export const thumb = (ex) =>
  ex?.i
    ? `<img class="ex-thumb" src="${IMG_BASE}${encodeURIComponent(ex.id)}/0.jpg" alt="" loading="lazy" onerror="this.classList.add('broken')">`
    : `<span class="ex-thumb ex-thumb-icon"><i class="fa-solid ${ex?.t === "cardio" ? "fa-heart-pulse" : "fa-dumbbell"}"></i></span>`;

export const photo = (ex, n = 0) =>
  ex?.i ? `<img src="${IMG_BASE}${encodeURIComponent(ex.id)}/${n}.jpg" alt="" loading="lazy" onerror="this.classList.add('broken')">` : "";

/* Set by history.js, so the how-to screen can show what you've lifted */
let historyHtml = null;
export const setHistoryHtml = (fn) => { historyHtml = fn; };

/**
 * Opens the exercise list. Resolves to an array of { name, id, type }, or [] if closed.
 * recent: exercise names already used, newest first.
 */
export function pickExercises({ multi = true, recent = [], title = "Choose exercises", browse = false } = {}) {
  return new Promise((resolve) => {
    const picked = new Map();
    const seen = new Set();
    const used = recent
      .map((name) => findExercise(name) || {
        id: null, n: name, key: norm(name), words: [norm(name)], g: "Your own", e: "", t: guessType(name), i: 0,
      })
      .filter((e) => !seen.has(e.id || e.key) && seen.add(e.id || e.key));
    const own = used.filter((e) => !e.id);
    let muscle = "All", results = [], shown = 0;

    const { el, close } = openSheet(`
      <div class="sheet-head">
        <h2>${esc(title)}</h2>
        <button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="picker-search">
        <i class="fa-solid fa-magnifying-glass"></i>
        <input type="search" placeholder="Search exercises" aria-label="Search exercises" autocomplete="off" enterkeyhint="search">
      </div>
      <div class="chips" role="group" aria-label="Muscle">
        ${MUSCLES.map((m) => `<button type="button" class="chip" data-muscle="${m}" aria-pressed="${m === "All"}">${m}</button>`).join("")}
      </div>
      <select class="picker-equipment" aria-label="Equipment">
        <option value="">Any equipment</option>
        ${EQUIPMENT.map((e) => `<option>${e}</option>`).join("")}
      </select>
      <div class="picker-list"></div>
      <div class="sheet-foot"><button type="button" class="primary-btn full-width" data-done disabled>Pick an exercise</button></div>
    `, "picker");

    const list = el.querySelector(".picker-list");
    const input = el.querySelector("input");
    const equip = el.querySelector("select");
    const done = el.querySelector("[data-done]");
    if (!multi || browse) done.parentElement.remove();

    const keyOf = (e) => e.id || e.key;
    const rowHtml = (e) => `
      <div class="picker-row${picked.has(keyOf(e)) ? " picked" : ""}">
        <button type="button" class="picker-main" data-key="${esc(keyOf(e))}" aria-pressed="${picked.has(keyOf(e))}">
          ${thumb(e)}
          <span class="picker-text"><strong>${esc(e.n)}</strong><small>${esc([e.g, e.e].filter(Boolean).join(" · "))}</small></span>
          <i class="picker-tick fa-solid fa-circle-check"></i>
        </button>
        ${e.id && !browse ? `<button type="button" class="icon-button" data-demo="${esc(e.id)}" aria-label="How to do ${esc(e.n)}"><i class="fa-solid fa-circle-info"></i></button>` : ""}
      </div>`;

    const more = new IntersectionObserver((en) => en[0].isIntersecting && appendPage(), { root: list, rootMargin: "300px" });
    function appendPage() {
      list.querySelector(".picker-more")?.remove();
      const next = results.slice(shown, shown + PAGE);
      shown += next.length;
      const box = document.createElement("div");
      box.innerHTML = next.map(rowHtml).join("");
      list.append(...box.children);
      if (shown < results.length) {
        const s = document.createElement("div");
        s.className = "picker-more";
        list.append(s);
        more.disconnect();
        more.observe(s);
      }
    }

    function refresh() {
      const q = input.value.trim();
      results = searchExercises(q, muscle, equip.value, own);
      shown = 0;
      list.innerHTML = "";
      list.scrollTop = 0;
      const plain = !q && muscle === "All" && !equip.value;
      if (plain && used.length) {
        const top = used.slice(0, 12);
        list.innerHTML = `<p class="picker-label">Your recent exercises</p>${top.map(rowHtml).join("")}<p class="picker-label">All exercises</p>`;
        results = results.filter((e) => !top.includes(e));
      }
      if (!results.length) list.innerHTML = `<p class="picker-empty">Nothing matches${q ? ` “${esc(q)}”` : " those filters"}.</p>`;
      appendPage();
      if (q && !browse && !results.some((e) => e.key === norm(q))) {
        const add = document.createElement("div");
        add.className = "picker-create";
        add.innerHTML = `
          <p>Not in the list? Add <strong>“${esc(q)}”</strong> as your own:</p>
          <select aria-label="How to log it">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${guessType(q) === k ? " selected" : ""}>${v}</option>`).join("")}</select>
          <button type="button" class="secondary-btn" data-create>Add</button>`;
        if (results.length) list.append(add); else list.prepend(add);
      }
    }

    const find = (key) => byId.get(key) || own.find((e) => e.key === key) || picked.get(key);
    function updateDone() {
      if (!multi || browse) return;
      done.disabled = !picked.size;
      done.textContent = picked.size ? `Add ${picked.size} exercise${picked.size > 1 ? "s" : ""}` : "Pick an exercise";
    }
    function choose(e) {
      if (browse) return openDemo(e.n, e.id);
      const key = keyOf(e);
      if (!multi) { picked.set(key, e); return close(); }
      if (!picked.delete(key)) picked.set(key, e);
      list.querySelectorAll(".picker-main").forEach((b) => {
        if (b.dataset.key !== key) return;
        b.setAttribute("aria-pressed", picked.has(key));
        b.parentElement.classList.toggle("picked", picked.has(key));
      });
      updateDone();
    }

    el.onclosed = () => {
      more.disconnect();
      resolve(el.cancelled ? [] : [...picked.values()].map((e) => ({ name: e.n, id: e.id, type: e.t })));
    };
    el.cancelled = multi;
    done.onclick = () => { el.cancelled = false; close(); };
    input.oninput = refresh;
    equip.onchange = refresh;
    el.addEventListener("click", (ev) => {
      const chip = ev.target.closest(".chip");
      const main = ev.target.closest(".picker-main");
      const demo = ev.target.closest("[data-demo]");
      if (chip) {
        muscle = chip.dataset.muscle;
        el.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === chip));
        refresh();
      } else if (demo) {
        openDemo(byId.get(demo.dataset.demo).n);
      } else if (main) {
        choose(find(main.dataset.key));
      } else if (ev.target.closest("[data-create]")) {
        const name = input.value.trim();
        const type = el.querySelector(".picker-create select").value;
        rememberCustomType(name, type);
        const e = { id: null, n: name, key: norm(name), words: [norm(name)], g: "Your own", e: "", t: type, i: 0 };
        own.push(e);
        if (multi) { input.value = ""; choose(e); used.unshift(e); refresh(); } else choose(e);
      }
    });
    refresh();
  });
}

/*******************************************************
 *  HOW-TO SHEET
 *******************************************************/
export async function openDemo(name, id) {
  const ex = findExercise(name, id);
  const title = ex?.n || name;
  const video = `https://www.youtube.com/results?search_query=${encodeURIComponent(`how to ${title} proper form`)}`;
  const { el } = openSheet(`
    <div class="sheet-head">
      <h2>${esc(title)}</h2>
      <button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="demo-body">
      ${ex?.i ? `<div class="demo-frames">${[0, 1].map((n) => `<img src="${IMG_BASE}${encodeURIComponent(ex.id)}/${n}.jpg" alt="${n ? "End" : "Start"} position" onerror="this.parentElement.classList.add('broken')">`).join("")}</div>` : ""}
      <p class="demo-muscles"></p>
      <div class="demo-history">${historyHtml?.(title, ex?.id) || ""}</div>
      <a class="demo-video" href="${video}" target="_blank" rel="noopener"><i class="fa-brands fa-youtube"></i> Watch videos on YouTube</a>
      ${ex ? "<h3>How to do it</h3>" : ""}<ol class="demo-steps"></ol>
    </div>`, "demo");
  if (!ex) return;
  try {
    stepsPromise ??= fetch("data/exercise-steps.json").then((r) => r.json());
    const s = (await stepsPromise)[ex.id];
    el.querySelector(".demo-muscles").textContent =
      `Works: ${s.m.join(", ")}${s.o.length ? ` (also ${s.o.join(", ")})` : ""}`;
    el.querySelector(".demo-steps").innerHTML = s.s.map((t) => `<li>${esc(t)}</li>`).join("");
  } catch {
    stepsPromise = null;
    el.querySelector(".demo-muscles").textContent = "Couldn't load the steps. Check your connection.";
  }
}
