/*******************************************************
 *  LOGGING A WORKOUT
 *  Two ways to fill in the same workout:
 *  - sessionView: one exercise at a time, with a rest timer
 *  - logView: everything on one page, any date
 *  The unfinished workout is kept on the device until it's saved.
 *******************************************************/
import { TYPES, esc, exerciseKey, findExercise, openDemo, openSheet, pickExercises, rememberCustomType, thumb, photo } from "./exercises.js";
import {
  CARDIO, cardioFields, createModel, describeExercise, describeTarget, emptySet, fromKg, getUnit, hasData,
  num, recordsIn, round, sameSets, setDone, showVolume, toKg, touched,
} from "./workout.js";
import { dayKey } from "./dates.js";
import { currentView, go } from "./nav.js";

const $ = (id) => document.getElementById(id);
const REST_KEY = "gymLog-rest";
export const getRest = () => { const n = Number(localStorage.getItem(REST_KEY) ?? 90); return Number.isFinite(n) ? n : 90; };
export const setRest = (n) => localStorage.setItem(REST_KEY, n);
const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}` : Math.floor(s / 60)) + `:${String(Math.floor(s) % 60).padStart(2, "0")}`;

export function initLogger({ uid, getWorkouts, getPlanDays, save, showError, showSuccess, onSaved }) {
  const model = createModel(getWorkouts);
  const DRAFT_KEY = `gymLog-workout-${uid}`;

  /* { mode, title, dayId, date, items, idx, startedAt, restEnd, editId, at, durationMin } */
  let draft = null;   // the unfinished workout
  let edit = null;    // a saved workout being changed (never stored on the device)
  const cur = () => edit || draft;

  /*************** keeping the draft ***************/
  function keep() {
    if (edit) return;
    try {
      if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      else localStorage.removeItem(DRAFT_KEY);
    } catch { /* storage full or blocked */ }
  }
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (Array.isArray(d?.items) && (d.items.some(hasData) || d.date === dayKey())) draft = d;
  } catch { /* ignore a broken draft */ }

  const recent = () => getWorkouts().flatMap((w) => (w.exercises || []).map((e) => e.name));

  /*************** starting ***************/
  function begin(mode, { title = "", dayId = "", items = [], date = dayKey() } = {}) {
    if (draft?.items.some(hasData) && !confirm("You have an unfinished workout. Start a new one and lose it?")) return resume();
    edit = null;
    draft = { mode, title, dayId, date, idx: 0, startedAt: mode === "session" ? Date.now() : null, restEnd: 0, items: items.map((i) => model.newItem(i)) };
    keep();
    open();
    if (!items.length && mode === "session") addExercises();
  }
  function resume() { edit = null; open(); }
  function open() {
    if (cur().mode === "session") go("sessionView"); else go("logView");
  }
  function openEdit(w) {
    edit = {
      mode: "list", editId: w.id, title: w.dayName || "Workout", dayId: w.dayId || "", date: w.date, at: w.at || null,
      durationMin: w.durationMin || null, items: (w.exercises || []).map(model.fromSaved),
    };
    go("logView");
  }

  async function addExercises() {
    const picks = await pickExercises({ recent: recent() });
    const d = cur();
    if (!picks.length || !d) return;
    const first = d.items.length;
    d.items.push(...picks.map((p) => model.newItem(p)));
    if (d.mode === "session") d.idx = first;
    changed();
  }

  /*************** shared bits ***************/
  const setBox = (item, k, i, f, label, value, hintV) =>
    `<input type="number" inputmode="${f === "w" ? "decimal" : "numeric"}" min="0" step="any" data-k="${k}" data-i="${i}" data-f="${f}" aria-label="${esc(item.name)}, set ${i + 1}, ${label}" value="${esc(value)}" placeholder="${esc(hintV ?? "")}">`;

  function setRows(item, k, session) {
    const amount = item.type === "timed" ? "s" : "r";
    const nextUp = item.sets.findIndex((s) => !(session ? s.ok : setDone(item, s)));
    return `<div class="set-head" aria-hidden="true"><span></span><span>${item.type === "weight" ? getUnit() : `+ ${getUnit()}`}</span><span>${amount === "s" ? "Seconds" : "Reps"}</span><span></span></div>
      ${item.sets.map((s, i) => {
        const h = model.hint(item, i);
        const done = session ? s.ok : setDone(item, s);
        return `<div class="set-row${done ? " done" : ""}${i === nextUp ? " now" : ""}" data-row="${k}-${i}">
          <span class="set-no">${i + 1}</span>
          ${setBox(item, k, i, "w", getUnit(), s.w, h.kg != null ? fromKg(h.kg) : item.type === "weight" ? "" : "–")}
          ${setBox(item, k, i, amount, amount === "s" ? "seconds" : "reps", s[amount], h[amount])}
          <button type="button" class="set-tick" data-act="tick" data-k="${k}" data-i="${i}" aria-pressed="${done}" aria-label="Set ${i + 1} done"><i class="fa-solid fa-check"></i></button>
        </div>`;
      }).join("")}
      <div class="set-actions">
        <button type="button" data-act="addset" data-k="${k}">Add set</button>
        <button type="button" data-act="delset" data-k="${k}"${item.sets.length < 2 ? " disabled" : ""}>Remove set</button>
      </div>`;
  }
  function cardioBoxes(item, k, fields) {
    const last = model.lastTime(item, cur().editId)?.entry;
    return fields.map((f) => `<label><span>${CARDIO[f].label}</span>
      <input type="number" inputmode="decimal" min="0" step="any" data-k="${k}" data-c="${f}" value="${esc(item.cardio[f] ?? "")}" placeholder="${esc(last?.[f] ?? (f === "minutes" ? item.target?.minutes : "") ?? "")}"></label>`).join("");
  }

  /*******************************************************
   *  ONE EXERCISE AT A TIME
   *******************************************************/
  function renderSession() {
    const d = draft;
    if (!d || d.mode !== "session") return go("trainView");
    d.idx = Math.max(0, Math.min(d.idx, d.items.length - 1));
    const item = d.items[d.idx];
    $("sessionTitle").textContent = d.title || "Workout";
    $("sessionCount").textContent = d.items.length ? `Exercise ${d.idx + 1} of ${d.items.length}` : "No exercises yet";
    if (!item) {
      $("sessionBody").innerHTML = `<div class="empty"><p>Add your first exercise to get going.</p><button type="button" class="primary-btn" data-act="add">Add exercise</button></div>`;
      return tick();
    }
    const ex = findExercise(item.name, item.id);
    const last = model.lastTime(item);
    const next = d.items[d.idx + 1];
    const finished = item.type === "cardio" ? num(item.cardio.minutes) > 0 || num(item.cardio.distanceKm) > 0 : item.sets.every((s) => s.ok);
    const info = [item.target && `Aim for ${describeTarget(item.target)}`, last ? `Last time ${describeExercise(last.entry)}` : "First time doing this"].filter(Boolean).join(". ");
    $("sessionBody").innerHTML = `
      <div class="session-photo${ex?.i ? "" : " none"}">${photo(ex)}<button type="button" data-act="demo" data-k="${d.idx}">How to do it</button></div>
      <div class="session-main">
        <div class="session-name"><div><h2>${esc(ex?.n || item.name)}</h2><p>${esc(info)}</p></div>
          <button type="button" class="icon-button" data-act="menu" data-k="${d.idx}" aria-label="More for ${esc(item.name)}"><i class="fa-solid fa-ellipsis"></i></button></div>
        ${item.type === "cardio"
          ? `<div class="cardio-grid">${cardioBoxes(item, d.idx, cardioFields(item))}</div>`
          : setRows(item, d.idx, true)}
        <div class="session-move">
          <button type="button" class="outline-btn" data-act="prev"${d.idx ? "" : " disabled"}>Back</button>
          ${next ? `<button type="button" class="${finished ? "primary-btn" : "outline-btn"}" data-act="next">Next: ${esc(findExercise(next.name, next.id)?.n || next.name)}</button>`
            : `<button type="button" class="outline-btn" data-act="add">Add exercise</button><button type="button" class="${finished ? "primary-btn" : "outline-btn"}" data-act="finish">Finish</button>`}
        </div>
      </div>`;
    tick();
  }

  /*************** clock and rest timer ***************/
  let ringing = null, audio = null;
  function tick() {
    const d = draft;
    if (!d || currentView() !== "sessionView") return;
    $("sessionClock").textContent = clock((Date.now() - d.startedAt) / 1000);
    const left = Math.ceil((d.restEnd - Date.now()) / 1000);
    const bar = $("restBar");
    bar.hidden = left <= 0;
    if (left > 0) $("restLeft").textContent = clock(left);
    if (d.restEnd && left <= 0) {
      const late = left < -5; // the phone was asleep: don't beep minutes later
      d.restEnd = 0;
      keep();
      if (!late) ring();
    }
  }
  setInterval(tick, 500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); stayAwake(); } });
  function ring() {
    navigator.vibrate?.([200, 100, 200]);
    if (!audio) return;
    [0, 0.25].forEach((t) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, audio.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.2);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + t);
      o.stop(audio.currentTime + t + 0.2);
    });
  }
  function startRest() {
    const secs = getRest();
    draft.restEnd = secs ? Date.now() + secs * 1000 : 0;
    // Phones only allow sound after a tap, and this is one
    try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch { audio = null; }
  }
  $("restAdd").onclick = () => { draft.restEnd += 15000; keep(); tick(); };
  $("restSkip").onclick = () => { draft.restEnd = 0; keep(); tick(); };

  /* Keep the screen on during a workout, where the phone supports it */
  async function stayAwake() {
    const want = currentView() === "sessionView" && !document.hidden;
    try {
      if (want && !ringing) {
        ringing = await navigator.wakeLock?.request("screen");
        ringing?.addEventListener("release", () => { ringing = null; });
      } else if (!want && ringing) { ringing.release(); ringing = null; }
    } catch { ringing = null; }
  }

  /*******************************************************
   *  EVERYTHING ON ONE PAGE
   *******************************************************/
  function headFor(item) {
    if (item.type === "cardio") return ["Cardio", ...cardioFields(item).slice(0, 3).map((f) => CARDIO[f].short)];
    return ["Exercise", "Sets", item.type === "timed" ? "Secs" : "Reps", item.type === "weight" ? getUnit() : `+ ${getUnit()}`];
  }

  const perSet = (item) => item.open !== false || !sameSets(item);

  function lineBoxes(item, k) {
    if (item.type === "cardio") {
      const last = model.lastTime(item, cur().editId)?.entry;
      const fields = cardioFields(item).slice(0, 3);
      return fields.map((f) => `<input type="number" inputmode="decimal" min="0" step="any" data-k="${k}" data-c="${f}" aria-label="${esc(item.name)}, ${CARDIO[f].label}" value="${esc(item.cardio[f] ?? "")}" placeholder="${esc(last?.[f] ?? "–")}">`).join("")
        + "<span></span>".repeat(3 - fields.length);
    }
    const f = item.type === "timed" ? "s" : "r";
    const started = item.counted || item.sets.some(touched);
    const h = model.hint(item, 0);
    const box = (name, label, v, p) => `<input type="number" inputmode="${name === "w" ? "decimal" : "numeric"}" min="0" step="any" data-k="${k}" data-l="${name}" aria-label="${esc(item.name)}, ${label}" value="${esc(v)}" placeholder="${esc(p ?? "")}">`;
    return box("n", "sets", started ? item.sets.length : "", item.sets.length)
      + box(f, f === "s" ? "seconds" : "reps", item.sets[0][f], h[f])
      + box("w", getUnit(), item.sets[0].w, h.kg != null ? fromKg(h.kg) : "–");
  }

  function renderList() {
    const d = cur();
    if (!d) return go("trainView");
    $("logTitle").textContent = edit ? "Edit workout" : "Log workout";
    $("logSave").textContent = edit ? "Save changes" : "Save workout";
    $("logDate").value = d.date;
    $("logDate").max = dayKey();
    const days = getPlanDays();
    const known = days.some((x) => x.id === d.dayId);
    $("logDay").innerHTML = `<option value="">${!known && d.title ? esc(d.title) : "No set day"}</option>`
      + days.map((x) => `<option value="${esc(x.id)}"${x.id === d.dayId ? " selected" : ""}>${esc(x.name)}</option>`).join("");
    let head = "";
    $("logItems").innerHTML = d.items.map((item, k) => {
      const ex = findExercise(item.name, item.id);
      const h = headFor(item).join("|");
      // Every set gets its own row, unless you've chosen one line for this exercise
      const open = item.type === "cardio" ? item.open || cardioFields(item).slice(3).some((f) => item.cardio[f]) : perSet(item);
      const top = h === head || (open && item.type !== "cardio") ? "" : `<div class="line-head" aria-hidden="true">${headFor(item).map((x) => `<span>${esc(x)}</span>`).join("")}</div>`;
      head = open && item.type !== "cardio" ? "" : h;
      const name = `<button type="button" class="line-name" data-act="menu" data-k="${k}">${esc(ex?.n || item.name)}&nbsp;<i class="fa-solid fa-ellipsis" aria-hidden="true"></i></button>`;
      return `${top}<div class="line${open ? " open" : ""}" data-item="${k}">${name}${open
        ? `<div class="line-sets">${item.type === "cardio" ? `<div class="cardio-grid">${cardioBoxes(item, k, cardioFields(item))}</div>` : setRows(item, k, false)}</div>`
        : lineBoxes(item, k)}</div>`;
    }).join("") || `<p class="hint">Pick a day from your plan, or add any exercise.</p>`;
    $("logFill").hidden = !!edit || !d.items.some((i) => !hasData(i) && model.lastTime(i));
    totals();
  }
  function totals() {
    const d = cur();
    if (!d) return;
    let kg = 0, min = 0;
    d.items.map(model.toSaved).filter(Boolean).forEach((e) => { kg += e.volume; min += e.type === "cardio" ? e.minutes || 0 : 0; });
    $("logTotal").textContent = [kg && showVolume(kg), min && `${round(min, 1)} min cardio`].filter(Boolean).join(" + ");
  }

  const render = () => (currentView() === "sessionView" ? renderSession() : currentView() === "logView" ? renderList() : null);
  const changed = () => { keep(); render(); };

  /*************** typing ***************/
  function applyWeight(s, v) {
    s.w = v;
    s.kg = num(v) == null ? null : toKg(num(v));
  }
  function onInput(e) {
    const t = e.target, d = cur();
    const item = d?.items[t.dataset.k];
    if (!item) return;
    if (t.dataset.c) item.cardio[t.dataset.c] = t.value;
    else if (t.dataset.f) {
      const s = item.sets[t.dataset.i];
      if (t.dataset.f === "w") applyWeight(s, t.value); else s[t.dataset.f] = t.value;
      freshHints(Number(t.dataset.k));
    } else if (t.dataset.l === "n") {
      const n = Math.min(Math.round(num(t.value) || 0), 30);
      item.counted = n > 0;
      if (n > 0) {
        const first = item.sets[0];
        item.sets = Array.from({ length: n }, () => ({ ...first }));
      }
    } else if (t.dataset.l) {
      item.sets.forEach((s) => (t.dataset.l === "w" ? applyWeight(s, t.value) : (s[t.dataset.l] = t.value)));
    } else return;
    totals();
    keep();
  }
  /* Keep the grey numbers right while typing, without redrawing the box you're in */
  function freshHints(k) {
    const item = cur().items[k];
    item.sets.forEach((s, i) => {
      const row = document.querySelector(`.view.active [data-row="${k}-${i}"]`);
      if (!row) return;
      const h = model.hint(item, i);
      row.querySelector('[data-f="w"]').placeholder = h.kg != null ? fromKg(h.kg) : item.type === "weight" ? "" : "–";
      const a = row.querySelector('[data-f="r"],[data-f="s"]');
      a.placeholder = h[a.dataset.f];
      if (currentView() === "logView") row.classList.toggle("done", setDone(item, s));
    });
  }
  /* Typed the reps but left the weight grey? You meant the grey weight. */
  function fillWeight(item, i) {
    const s = item.sets[i], h = model.hint(item, i);
    if (s.w === "" && h.kg != null && setDone(item, s)) applyWeight(s, String(fromKg(h.kg)));
  }
  /* Fill in grey numbers once you've left that set. Not while you're moving to the
     next box in it, or what you type would be added onto the old number. */
  function onLeave(e) {
    const t = e.target, item = cur()?.items[t.dataset?.k];
    if (!item || !t.matches("input")) return;
    const box = t.closest(".set-row, .line");
    if (e.relatedTarget?.matches?.("input") && box?.contains(e.relatedTarget)) return;
    if (t.dataset.f) {
      const i = Number(t.dataset.i);
      fillWeight(item, i);
      box.querySelector('[data-f="w"]').value = item.sets[i].w;
    } else if (t.dataset.l) {
      fillLine(item);
      box.querySelector('[data-l="n"]').value = item.counted || item.sets.some(touched) ? item.sets.length : "";
      box.querySelector('[data-l="w"]').value = item.sets[0].w;
      const a = box.querySelector('[data-l="r"],[data-l="s"]');
      a.value = item.sets[0][a.dataset.l];
    } else return;
    totals();
    keep();
  }
  /* One line: fill what's still empty from last time */
  function fillLine(item) {
    if (!item.counted && !item.sets.some(touched)) return;
    const f = item.type === "timed" ? "s" : "r";
    const h = model.hint({ ...item, sets: [emptySet()] }, 0);
    item.sets.forEach((s) => {
      if (s[f] === "" && h[f] !== "") s[f] = String(h[f]);
      if (s.w === "" && h.kg != null && setDone(item, s)) applyWeight(s, String(fromKg(h.kg)));
    });
  }

  /*************** buttons ***************/
  async function onClick(e) {
    const b = e.target.closest("[data-act]");
    const d = cur();
    if (!b || !d) return;
    const k = Number(b.dataset.k), item = d.items[k];
    switch (b.dataset.act) {
      case "tick": {
        const i = Number(b.dataset.i), s = item.sets[i], f = item.type === "timed" ? "s" : "r";
        const session = d.mode === "session" && !edit;
        if (session && s.ok) { s.ok = false; s[f] = ""; return changed(); }
        const h = model.hint(item, i);
        if (s[f] === "" && h[f] !== "") s[f] = String(h[f]);
        fillWeight(item, i);
        const row = b.closest(".set-row");
        if (item.type === "weight" && s.w === "") {
          row.querySelector(`[data-f="${f}"]`).value = s[f];
          keep();
          showError(`Enter the weight in ${getUnit()} (0 is fine).`);
          return row.querySelector('[data-f="w"]').focus();
        }
        if (!setDone(item, s)) return row.querySelector(`[data-f="${f}"]`).focus();
        s.ok = true;
        const allDone = d.idx === d.items.length - 1 && item.sets.every((x) => x.ok);
        if (session && !allDone) startRest();
        return changed();
      }
      case "addset": item.sets.push(emptySet()); item.open = true; return changed();
      case "delset":
        if (touched(item.sets.at(-1)) && !confirm("Remove the last set?")) return;
        item.sets.pop();
        return changed();
      case "demo": return openDemo(item.name, item.id);
      case "menu": return openMenu(k);
      case "add": return addExercises();
      case "prev": d.idx--; changed(); return window.scrollTo(0, 0);
      case "next": d.idx++; changed(); return window.scrollTo(0, 0);
      case "finish": return finish();
    }
  }
  ["sessionView", "logView"].forEach((id) => {
    $(id).addEventListener("input", onInput);
    $(id).addEventListener("focusout", onLeave);
    // Tapping a box picks up the whole number, so typing replaces it
    $(id).addEventListener("focusin", (e) => { if (e.target.matches("input[type=number]")) e.target.select(); });
    $(id).addEventListener("click", onClick);
  });

  function openMenu(k) {
    const d = cur(), item = d.items[k];
    const list = currentView() === "logView" && item.type !== "cardio";
    const isOpen = perSet(item);
    const { el, close } = openSheet(`
      <div class="sheet-head"><h2>${esc(findExercise(item.name, item.id)?.n || item.name)}</h2><button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="sheet-body menu-list">
        ${list && !isOpen ? `<button type="button" data-m="open">Different weight or reps for each set</button>` : ""}
        ${list && isOpen && sameSets(item) ? `<button type="button" data-m="shut">Same for every set (one line)</button>` : ""}
        <button type="button" data-m="demo">How to do it, and my history</button>
        <button type="button" data-m="swap">Swap for another exercise</button>
        ${k > 0 ? `<button type="button" data-m="up">Move earlier</button>` : ""}
        ${k < d.items.length - 1 ? `<button type="button" data-m="down">Move later</button>` : ""}
        <button type="button" class="danger" data-m="remove">Remove</button>
        <label>Log it as<select data-type>${Object.entries(TYPES).map(([t, l]) => `<option value="${t}"${t === item.type ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      </div>`, "demo");
    el.querySelector("[data-type]").onchange = (e) => {
      item.type = e.target.value;
      if (!item.id) rememberCustomType(item.name, item.type);
      if (item.type !== "cardio" && !item.sets.some(touched)) model.fillSets(item);
      close();
      changed();
    };
    el.addEventListener("click", async (e) => {
      const m = e.target.closest("[data-m]")?.dataset.m;
      if (!m) return;
      close();
      const move = (to) => {
        const on = d.items[d.idx];
        d.items.splice(to, 0, d.items.splice(k, 1)[0]);
        if (d.mode === "session") d.idx = d.items.indexOf(on);
      };
      if (m === "open") item.open = true;
      if (m === "shut") item.open = false;
      if (m === "demo") return openDemo(item.name, item.id);
      if (m === "up") move(k - 1);
      if (m === "down") move(k + 1);
      if (m === "remove") {
        if (hasData(item) && !confirm(`Remove ${item.name} and what you've logged for it?`)) return;
        d.items.splice(k, 1);
      }
      if (m === "swap") {
        if (hasData(item) && !confirm(`Swap ${item.name}? What you've logged for it will be cleared.`)) return;
        const [pick] = await pickExercises({ multi: false, recent: recent(), title: `Swap ${item.name}` });
        if (!pick) return;
        // Keep the plan's target, but only the parts that make sense for the new exercise
        const t = item.target || {}, to = model.newItem(pick).type;
        const same = to === item.type || !["timed", "cardio"].some((x) => x === to || x === item.type);
        d.items[d.items.indexOf(item)] = model.newItem({ ...pick, ...(same ? t : to === "cardio" ? {} : { sets: t.sets }) });
      }
      changed();
    });
  }

  /* The exercise count opens the whole list, to jump around or add more */
  $("sessionCount").onclick = () => {
    const { el, close } = openSheet(`
      <div class="sheet-head"><h2>This workout</h2><button type="button" class="icon-button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="sheet-body menu-list">
        ${draft.items.map((i, n) => {
          const done = i.type === "cardio" ? (hasData(i) ? "Done" : "") : `${i.sets.filter((s) => s.ok).length} of ${i.sets.length}`;
          return `<button type="button" data-go="${n}"${n === draft.idx ? ' class="on"' : ""}><span>${esc(findExercise(i.name, i.id)?.n || i.name)}</span><span>${done}</span></button>`;
        }).join("")}
        <button type="button" data-add>Add exercise</button>
        <label>Rest between sets<select data-rest>${[0, 30, 45, 60, 90, 120, 150, 180, 240].map((s) => `<option value="${s}"${s === getRest() ? " selected" : ""}>${s ? clock(s) : "No timer"}</option>`).join("")}</select></label>
      </div>`, "demo");
    el.querySelector("[data-rest]").onchange = (e) => setRest(Number(e.target.value));
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-go],[data-add]");
      if (!b) return;
      close();
      if (b.dataset.go) { draft.idx = Number(b.dataset.go); changed(); window.scrollTo(0, 0); } else addExercises();
    });
  };

  $("sessionLeave").onclick = () => go("homeView");
  $("sessionFinish").onclick = finish;
  $("logAdd").onclick = addExercises;
  $("logLeave").onclick = () => {
    if (edit) { edit = null; return go("historyView"); }
    if (draft && !draft.items.some(hasData)) { draft = null; keep(); }
    go("trainView");
  };
  $("logFill").onclick = () => {
    draft.items.forEach((item) => {
      const last = model.lastTime(item);
      if (hasData(item) || !last) return;
      const from = model.fromSaved({ ...last.entry, type: item.type });
      item.sets = from.sets.map((s) => ({ ...s, ok: false }));
      item.cardio = from.cardio;
    });
    changed();
  };
  $("logDate").onchange = (e) => { cur().date = e.target.value || dayKey(); keep(); };
  /* Changing day keeps anything you've already logged */
  $("logDay").onchange = (e) => {
    const d = cur(), day = getPlanDays().find((x) => x.id === e.target.value);
    d.dayId = day?.id || "";
    d.title = day?.name || "";
    if (!edit) {
      const kept = d.items.filter(hasData);
      const have = new Set(kept.map((i) => exerciseKey(i.name, i.id)));
      d.items = [...kept, ...(day?.exercises || []).filter((x) => !have.has(exerciseKey(x.name, x.id))).map((x) => model.newItem(x))];
    }
    changed();
  };

  /*******************************************************
   *  SAVING
   *******************************************************/
  function build(d) {
    const exercises = d.items.map(model.toSaved).filter(Boolean);
    const w = {
      date: d.date, dayId: d.dayId || "",
      dayName: d.title || (exercises.length && exercises.every((x) => x.type === "cardio") ? "Cardio" : "Workout"),
      exercises, totalVolume: round(exercises.reduce((t, x) => t + x.volume, 0), 2), at: d.at || Date.now(),
    };
    if (d.durationMin) w.durationMin = d.durationMin;
    return w;
  }
  function problem(d) {
    if (!d.date) return "Pick a date first.";
    const half = d.items.find((i) => hasData(i) && !model.toSaved(i));
    if (half) return `${half.name} needs ${half.type === "cardio" ? "minutes or distance" : half.type === "timed" ? "seconds" : "reps"}.`;
    return d.items.some((i) => model.toSaved(i)) ? "" : "Fill in at least one exercise first.";
  }
  async function store(d, button) {
    const w = build(d);
    button.disabled = true;
    try {
      const synced = await save(w, d.editId);
      if (edit) edit = null; else draft = null;
      keep();
      showSuccess(synced ? (d.editId ? "Changes saved!" : "Workout saved!") : "Saved on this phone. It'll sync when you're online.");
      onSaved(w);
      return true;
    } catch (err) {
      console.error(err);
      showError("Couldn't save. Your workout is still here.");
      return false;
    } finally {
      button.disabled = false;
    }
  }
  $("logSave").onclick = (e) => {
    const d = cur();
    // Some phones don't "leave" the last box when you tap Save, so finish it here
    d.items.forEach((item) => {
      if (item.type === "cardio") return;
      if (perSet(item)) item.sets.forEach((s, i) => fillWeight(item, i)); else fillLine(item);
    });
    const p = problem(d);
    if (p) return showError(p);
    store(d, e.currentTarget);
  };

  function finish() {
    const d = draft;
    if (!d.items.some(hasData)) {
      if (confirm("Nothing logged yet. Leave this workout?")) { draft = null; keep(); go("homeView"); }
      return;
    }
    const p = problem(d);
    if (p) return showError(p);
    // Left open overnight? A 9-hour workout isn't real, so leave the length out.
    const mins = Math.round((Date.now() - d.startedAt) / 60000);
    d.durationMin = mins > 0 && mins <= 240 ? mins : null;
    const w = build(d);
    const records = recordsIn(w, getWorkouts());
    const sets = w.exercises.reduce((t, e) => t + (e.setLog?.length || 0), 0);
    const cardio = w.exercises.reduce((t, e) => t + (e.type === "cardio" ? e.minutes || 0 : 0), 0);
    const missed = d.items.length - w.exercises.length;
    const stat = (v, l) => (v ? `<div><strong>${v}</strong><span>${l}</span></div>` : "");
    const { el, close } = openSheet(`
      <div class="sheet-head"><h2>Nice work</h2><button type="button" class="icon-button" data-close aria-label="Keep going"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="sheet-body finish">
        <div class="stats">${stat(d.durationMin, d.durationMin === 1 ? "minute" : "minutes")}${stat(sets, sets === 1 ? "set" : "sets")}${stat(w.totalVolume ? showVolume(w.totalVolume) : 0, "lifted")}${stat(cardio, "min cardio")}</div>
        ${records.length ? `<div class="records"><h3>New record${records.length > 1 ? "s" : ""}</h3>${records.map((r) => `<p><span>${esc(findExercise(r.name)?.n || r.name)}</span><strong>${esc(r.text)}</strong></p>`).join("")}</div>` : ""}
        ${missed ? `<p class="hint">${missed} exercise${missed > 1 ? "s" : ""} with nothing logged won't be saved.</p>` : ""}
        <button type="button" class="primary-btn full-width" data-save>Save workout</button>
        <button type="button" class="link-btn danger" data-drop>Delete this workout</button>
      </div>`, "demo");
    el.querySelector("[data-save]").onclick = async (e) => { if (await store(d, e.currentTarget)) close(); };
    el.querySelector("[data-drop]").onclick = () => {
      if (!confirm("Delete this workout without saving?")) return;
      close();
      draft = null;
      keep();
      go("homeView");
    };
  }

  return {
    onView(view) { if (view === "sessionView" || view === "logView") render(); stayAwake(); },
    begin, resume, openEdit, recent, model,
    unfinished: () => (draft ? { title: draft.title || "Workout", mode: draft.mode, date: draft.date, exercises: draft.items.length } : null),
    refresh() {
      if (document.activeElement?.closest?.("#sessionBody, #logItems")) return;
      render();
    },
    /* Typed weights follow the kg/lb switch */
    unitChanged() {
      if (draft) draft.items.forEach((i) => i.sets.forEach((s) => { if (s.kg != null) s.w = String(fromKg(s.kg)); }));
      keep();
    },
    /* For "do this again" */
    fromWorkout: (w) => (w.exercises || []).map((e) => ({ name: e.name, id: e.exerciseId, type: e.type, sets: e.type === "cardio" ? undefined : (e.setLog?.length || Number(e.sets) || 3), minutes: e.type === "cardio" ? e.minutes : undefined })),
  };
}
