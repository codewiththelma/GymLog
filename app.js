/*******************************************************
 *  FIREBASE (MODULAR SDK)
 *******************************************************/
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-app.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  waitForPendingWrites,
  terminate,
  clearIndexedDbPersistence,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  doc,
  serverTimestamp,
  query,
  orderBy,
  onSnapshot,
  deleteField,
  getDocs,
  getDoc,
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import {
  getAuth,
  onAuthStateChanged,
  updateProfile,
  updatePassword,
  signOut,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
import { esc, loadCatalogue } from "./exercises.js";
import { getUnit, setUnit } from "./workout.js";
import { initLogger } from "./logger.js";
import { initTrain } from "./train.js";
import { initHistory } from "./history.js";
import { initHome } from "./home.js";
import { initFood, foodState } from "./food.js";
import { initBody } from "./body.js";
import { METRICS, cleanCode, dayValue, goalHtml, goalProgress, initShared } from "./goals.js";
import { currentView, go, onShow, savedView } from "./nav.js";
/*******************************************************
 *  FIREBASE INIT
 *******************************************************/
const firebaseConfig = {
  apiKey: "AIzaSyAgKoN-aP4hk4AzeTOkKnGy-QwBMVO5RDw",
  authDomain: "gymtracker-6ef97.firebaseapp.com",
  projectId: "gymtracker-6ef97",
  storageBucket: "gymtracker-6ef97.firebasestorage.app",
  messagingSenderId: "746810944434",
  appId: "1:746810944434:web:7f264137f0d1aeeb7092ab"
};

const app = initializeApp(firebaseConfig);
// Keeps a copy on the device, so logging still works with bad signal in the gym
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const auth = getAuth();

/*******************************************************
 *  STATE
 *******************************************************/
const state = { workouts: [] };
let challenges = [];
let logger = null;
let train = null;
let history = null;
let home = null;
let food = null;
let body = null;
let shared = null;
let workoutsLoaded = false;
let userDoc = null;
let pendingDeleteId = null;
const MIN_PAST_PROGRESS = 0.01;

/*******************************************************
 *  DOM SELECTORS
 *******************************************************/
const usernameInput = document.getElementById("profileName");
const emailInput = document.getElementById("profileEmail");
const createdInput = document.getElementById("profileCreated");

const changePasswordBtn = document.getElementById("changePasswordBtn");
const logoutBtn = document.getElementById("logoutBtn");
const deleteAccountBtn = document.getElementById("deleteAccountBtn");

const passwordModal = document.getElementById("passwordModal");
const closePasswordModal = document.getElementById("closePasswordModal");
const cancelPasswordBtn = document.getElementById("cancelPasswordBtn");
const savePasswordBtn = document.getElementById("savePasswordBtn");

const currentPasswordInput = document.getElementById("currentPasswordInput");
const newPasswordInput = document.getElementById("newPasswordInput");

const errorPopup = document.getElementById("errorPopup");
const errorMessage = document.getElementById("errorMessage");

const challengeList = document.getElementById("challengeList");
const emptyState = document.getElementById("challengeEmpty");
const fab = document.getElementById("addFab");

const modal = document.getElementById("challengeModal");
const closeModal = document.getElementById("closeChallengeModal");
const form = document.getElementById("challengeForm");

const challengeIdInput = document.getElementById("challengeId");
const titleInput = document.getElementById("challengeTitle");
const startInput = document.getElementById("challengeStart");
const endInput = document.getElementById("challengeEnd");

const deletePopup = document.getElementById("deletePopup");
const cancelDelete = document.getElementById("cancelDelete");
const confirmDelete = document.getElementById("confirmDelete");

const addChallengeItemModal = document.getElementById("addChallengeItemModal");
const challengeItemInput = document.getElementById("challengeItemInput");
const closeAddChallengeItemModal = document.getElementById("closeAddChallengeItemModal");
const cancelAddChallengeItem = document.getElementById("cancelAddChallengeItem");
const saveChallengeItem = document.getElementById("saveChallengeItem");

/* ---------------------------
   DELETE MODAL ELEMENTS
---------------------------- */
const deleteModal = document.getElementById("deleteModal");
const closeDeleteModal = document.getElementById("closeDeleteModal");
const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");
const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");
const deletePasswordInput = document.getElementById("deletePasswordInput");

function showError(msg) {
  errorMessage.textContent = msg;
  const icon = errorPopup.querySelector(".success-icon");
  icon.innerHTML = `<i class="fa-solid fa-xmark-circle"></i>`;
  
  icon.classList.remove("success");
  icon.classList.add("error");
  errorPopup.classList.remove("hidden");

  setTimeout(() => errorPopup.classList.add("hidden"), 1800);
}

function showSuccess(msg) {
  errorMessage.textContent = msg;
  const icon = errorPopup.querySelector(".success-icon");
  icon.innerHTML = `<i class="fa-solid fa-circle-check"></i>`;
  icon.classList.remove("error");
  icon.classList.add("success");

  errorPopup.classList.remove("hidden");

  setTimeout(() => errorPopup.classList.add("hidden"), 1800);
}

/*******************************************************
 * LOOK AND UNITS
 *******************************************************/
function showSettings() {
  const theme = document.documentElement.getAttribute("data-theme");
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.themeSet === theme));
  document.querySelectorAll("[data-unit]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.unit === getUnit()));
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0e0f12" : "#ffffff";
}
document.querySelectorAll("[data-theme-set]").forEach((b) => {
  b.onclick = () => {
    document.documentElement.setAttribute("data-theme", b.dataset.themeSet);
    localStorage.setItem("gymLog-theme", b.dataset.themeSet);
    showSettings();
  };
});
document.querySelectorAll("[data-unit]").forEach((b) => {
  b.onclick = () => {
    setUnit(b.dataset.unit);
    logger?.unitChanged();
    showSettings();
    refreshAll();
  };
});

/* Every screen draws itself from what's loaded, so just ask them all */
function refreshAll() {
  home?.refresh();
  train?.refresh();
  logger?.refresh();
  history?.refresh();
  body?.refresh();
  food?.refresh();
}

/*******************************************************
 * WORKOUTS (FIRESTORE)
 *******************************************************/
const workoutsRef = () => collection(db, "users", auth.currentUser.uid, "workouts");

// Returns true once it's on the server, false if it's queued on this device
async function saveWorkout(workout, id) {
  const write = (id
    ? updateDoc(doc(workoutsRef(), id), workout)
    : addDoc(workoutsRef(), { ...workout, createdAt: serverTimestamp() })
  ).then(() => true);

  let queued = false;
  const waited = new Promise((done) => setTimeout(() => { queued = true; done(false); }, navigator.onLine ? 4000 : 300));
  write.catch((err) => {
    if (!queued) return;
    console.error(err);
    showError("Your last workout couldn't be synced.");
  });
  return Promise.race([write, waited]);
}

function initData() {
  onSnapshot(query(workoutsRef(), orderBy("date", "desc")), (snapshot) => {
    // Newest first, and in the order you did them on days with two workouts
    const when = (w) => w.at || w.createdAt?.toMillis?.() || 0;
    state.workouts = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => b.date.localeCompare(a.date) || when(b) - when(a));
    workoutsLoaded = true;
    refreshAll();
    refreshChallenges();
  }, (err) => { console.error(err); showError("Couldn't load your workouts."); });

  // The old split, only read so it can become your first plan
  onSnapshot(query(collection(db, "users", auth.currentUser.uid, "splitDays"), orderBy("createdAt")), (snapshot) => {
    train.setOldSplit(snapshot.docs.map((d) => ({ ...d.data(), id: d.id })));
  }, console.error);
}

function getCurrentChallenge() {
  const today = todayKey();
  return challenges.find((c) => c.start <= today && c.end >= today) || null;
}

/*******************************************************
 * Challenges
 *******************************************************/
const dayMs = 1000 * 60 * 60 * 24;

function diffDays(a, b) {
  return Math.round((b - a) / dayMs) + 1;
}

function statusText(start, end) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (today < start) return `In ${Math.ceil((start - today) / dayMs)} days`;
  if (today > end) return "Past";
  return "Current";
}

function formatDates(date) {
  const d = new Date(date);
  const day = d.toLocaleDateString("en-GB", { weekday: "short" });
  const month = d.toLocaleDateString("en-GB", { month: "short" });
  const num = d.getDate();

  const suffix =
    num % 10 === 1 && num !== 11 ? "st" :
    num % 10 === 2 && num !== 12 ? "nd" :
    num % 10 === 3 && num !== 13 ? "rd" : "th";

  return `${day} ${num}${suffix} ${month}`;
}

/* =========================
   RENDER
========================= */

function renderChallenges() {
  challengeList.innerHTML = "";

  if (!challenges.length) {
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  challenges.forEach(challenge => {
    const start = new Date(challenge.start + "T00:00:00");
const end = new Date(challenge.end + "T00:00:00");
    const totalDays = diffDays(start, end);

    const card = document.createElement("div");
    card.className = "card goal-card";

    card.innerHTML = `
      <div class="card-main">

          <div class="challenge-card-text">
            <p class="challenge-title">${esc(challenge.title)}</p>
            <p class="challenge-subtitle">
              ${formatDates(challenge.start)} – ${formatDates(challenge.end)} (${totalDays} days)
            </p>
            <span class="challenge-clock">
              <i class="fa-solid fa-clock"></i>
              ${statusText(start, end)}
            </span>
            ${challenge.shareCode ? `<span class="challenge-clock"><i class="fa-solid fa-user-group"></i> With friends</span>` : ""}
            ${challenge.goal ? goalHtml(challenge, goalProgress(challenge, logData()), todayKey()) : ""}
          </div>

          <div class="challenge-card-actions">
            <button class="challenge-menu-btn">
              <i class="fa-solid fa-ellipsis-vertical"></i>
            </button>

            <div class="inline-actions hidden">
              <button class="challenge-button-only edit-btn">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button class="challenge-button-only danger delete-btn">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          </div>
        
      </div>
    `;

    card.querySelector(".challenge-card-text").onclick = async () => {
      showPreloader();
      await openChallengeDetail(challenge.id);
      hidePreloader();
    };


    const menuBtn = card.querySelector(".challenge-menu-btn");
    const inlineActions = card.querySelector(".inline-actions");
    const editBtn = card.querySelector(".edit-btn");
    const deleteBtn = card.querySelector(".delete-btn");

    menuBtn.onclick = e => {
      e.stopPropagation();
      document.querySelectorAll(".inline-actions").forEach(a => {
        if (a !== inlineActions) a.classList.add("hidden");
      });
      inlineActions.classList.toggle("hidden");
    };

    editBtn.onclick = e => {
      e.stopPropagation();
      inlineActions.classList.add("hidden");
      openEditChallenge(challenge);
    };

    deleteBtn.onclick = e => {
      e.stopPropagation();
      inlineActions.classList.add("hidden");
      pendingDeleteId = challenge.id;
      deletePopup.classList.remove("hidden");
    };

    challengeList.appendChild(card);
  });
}

async function renderHomeChallengeCard() {
  const card = document.getElementById("homeChallengeCard");
  const list = document.getElementById("homeChallengeItemList");
  const title = document.getElementById("homeChallengeTitle");

  const challenge = getCurrentChallenge();

  if (!challenge) {
    card.classList.add("hidden");
    return;
  }

  card.classList.remove("hidden");
  title.textContent = challenge.title;

  document.getElementById("homeChallengeGoal").innerHTML = challenge.goal
    ? goalHtml(challenge, goalProgress(challenge, logData()), todayKey())
    : "";

  const items = await loadChallengeItems(challenge.id);
  const completedToday = withAuto(items, todayKey(),
    await loadDayProgress(challenge.id, todayKey()));

  list.innerHTML = "";

  items.forEach(item => {
    const checked = completedToday.includes(item.id);

    const row = document.createElement("div");
    row.className = "challenge-item";

    row.innerHTML = `
      <div class="challenge-item-left">
        <input type="checkbox" ${checked ? "checked" : ""} ${item.auto ? "disabled" : ""}>
        <span class="challenge-item-text">${esc(item.text)}${item.auto ? ` <small class="auto-tag">auto</small>` : ""}</span>
      </div>
    `;

    const checkbox = row.querySelector("input");

    checkbox.onchange = async () => {
      await toggleHomeChallengeItem(
        challenge.id,
        item.id,
        checkbox.checked
      );
    };

    list.appendChild(row);
  });

  document.getElementById("openChallengeFromHome").onclick = async () => {
    showPreloader();
    await openChallengeDetail(challenge.id);
    hidePreloader();
  };
}

async function toggleHomeChallengeItem(challengeId, itemId, checked) {
  const dayKey = todayKey();

  const ref = doc(
    db,
    "users",
    auth.currentUser.uid,
    "challenges",
    challengeId,
    "days",
    dayKey
  );

  const snap = await getDoc(ref);
  const existing = snap.exists()
    ? snap.data().completedItemIds || []
    : [];

  const updated = checked
    ? [...new Set([...existing, itemId])]
    : existing.filter(id => id !== itemId);

  await setDoc(ref, {
    completedItemIds: updated,
    updatedAt: serverTimestamp()
  });

  // 🔥 Keep in-memory challenge data in sync
  const challenge = challenges.find(c => c.id === challengeId);
  if (challenge) {
    challenge.daysProgress ??= {};
    challenge.daysProgress[dayKey] = withAuto(challenge.items || [], dayKey, updated);
  }

  renderHomeChallengeCard();

  // If challenge detail is open, update it too
  if (activeChallenge?.id === challengeId) {
    activeChallenge.completedToday = withAuto(activeChallenge.items, dayKey, updated);
    renderChallengeDetail();
  }
}

/* =========================
   LOAD
========================= */

/* Everything goals and automatic ticks are worked out from */
const logData = () => ({ workouts: state.workouts, foodDays: foodState.days, goals: foodState.goals });

/* Ticked by hand, plus the ones that tick themselves */
function withAuto(items, day, ids) {
  const auto = items.filter((i) => i.auto);
  return [
    ...ids.filter((id) => !auto.some((i) => i.id === id)),
    ...auto.filter((i) => dayValue(i.auto, day, logData()) > 0).map((i) => i.id)
  ];
}

/* Called whenever a workout, food or target changes */
let refreshTimer = null;
function refreshChallenges() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    renderChallenges();
    renderHomeChallengeCard();
    if (activeChallenge?.items && document.getElementById("challengeDetailView").classList.contains("active")) {
      activeChallenge.days.forEach((d) => {
        activeChallenge.daysProgress[d] = withAuto(activeChallenge.items, d, activeChallenge.daysProgress[d] || []);
      });
      activeChallenge.completedToday = activeChallenge.daysProgress[activeDay];
      renderChallengeDetail();
    }
    // Never send a score before everything has loaded
    if (workoutsLoaded && food?.ready()) {
      shared?.sync(challenges, (c) => goalProgress(c, logData()), todayKey());
    }
  }, 150);
}

async function loadChallenges() {
  const snap = await getDocs(
    collection(db, "users", auth.currentUser.uid, "challenges")
  );

  challenges = snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => {
      return new Date(b.end) - new Date(a.end); // 🔥 descending by end date
    });

  refreshChallenges();
}

function getLocalDateInputValue() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/* =========================
   MODALS
========================= */

fab.onclick = () => {
  document.getElementById("challengeModalTitle").textContent = "Add Challenge";
  challengeIdInput.value = "";
  form.reset();

  const today = getLocalDateInputValue();

  if (!startInput.value) {
    startInput.value = today;
  }

  if (!endInput.value) {
    endInput.value = today;
  }

  setGoalFields(null);
  modal.classList.remove("hidden");
};

closeModal.onclick = () => modal.classList.add("hidden");

const metricInput = document.getElementById("challengeMetric");
const targetInput = document.getElementById("challengeTarget");
function showTargetRow() {
  document.getElementById("challengeTargetRow").classList.toggle("hidden", !metricInput.value);
  targetInput.required = !!metricInput.value;
}
function setGoalFields(goal) {
  metricInput.value = goal?.metric || "";
  targetInput.value = goal?.target || "";
  showTargetRow();
}
metricInput.onchange = showTargetRow;

function openEditChallenge(challenge) {
  if (challenge.shareCode) {
    showError("Shared challenges can't be changed once friends can join.");
    return;
  }
  document.getElementById("challengeModalTitle").textContent = "Edit Challenge";
  challengeIdInput.value = challenge.id;
  titleInput.value = challenge.title;
  startInput.value = challenge.start;
  endInput.value = challenge.end;
  setGoalFields(challenge.goal);
  modal.classList.remove("hidden");
}

/* =========================
   DELETE POPUP
========================= */

cancelDelete.onclick = () => {
  pendingDeleteId = null;
  deletePopup.classList.add("hidden");
};

confirmDelete.onclick = async () => {
  if (!pendingDeleteId) return;

  const gone = challenges.find((c) => c.id === pendingDeleteId);
  if (gone?.shareCode) shared.leave(gone.shareCode).catch(console.error);

  await deleteDoc(
    doc(db, "users", auth.currentUser.uid, "challenges", pendingDeleteId)
  );

  pendingDeleteId = null;
  deletePopup.classList.add("hidden");
  showSuccess("Challenge deleted");
  loadChallenges();
};

/* =========================
   SAVE Challenge
========================= */

form.onsubmit = async e => {
  e.preventDefault();

  const startDate = new Date(startInput.value);
  const endDate = new Date(endInput.value);
  startDate.setHours(0, 0, 0, 0);
  endDate.setHours(0, 0, 0, 0);

  if (endDate < startDate) {
    showError("End date cannot be before start date");
    return;
  }


  const data = {
    title: titleInput.value.trim(),
    start: startInput.value,
    end: endInput.value,
    createdAt: serverTimestamp()
  };
  const metric = metricInput.value;
  const target = Number(targetInput.value);
  if (metric) {
    const days = diffDays(startDate, endDate);
    if (!(target > 0)) return showError("Set a target for your goal.");
    if (METRICS[metric].unit === "days" && target > days) {
      return showError(`That's ${target} days, but the challenge is only ${days} long.`);
    }
    data.goal = { metric, target };
  }

  if (challengeIdInput.value) {
    await updateDoc(
      doc(db, "users", auth.currentUser.uid, "challenges", challengeIdInput.value),
      { ...data, goal: data.goal || deleteField() }
    );
    showSuccess("Challenge updated");
  } else {
    await addDoc(
      collection(db, "users", auth.currentUser.uid, "challenges"),
      data
    );
    showSuccess("Challenge added");
  }

  modal.classList.add("hidden");
  loadChallenges();
};

let activeChallenge = null;
let activeDay = null;
let challengeEditMode = false;

async function loadChallengeItems(challengeId) {
  const snap = await getDocs(
    collection(
      db,
      "users",
      auth.currentUser.uid,
      "challenges",
      challengeId,
      "items"
    )
  );

  return snap.docs.map(d => ({
    id: d.id,
    ...d.data()
  }));
}
async function loadDayProgress(challengeId, dayKey) {
  const ref = doc(
    db,
    "users",
    auth.currentUser.uid,
    "challenges",
    challengeId,
    "days",
    dayKey
  );

  const snap = await getDoc(ref);
  return snap.exists() ? snap.data().completedItemIds || [] : [];
}

async function openChallengeDetail(challengeId) {
  try {
  sessionStorage.setItem("activeChallengeId", challengeId);
  activeChallenge = challenges.find(c => c.id === challengeId);
  if (!activeChallenge) return;

  document.getElementById("challengeDetailTitle").textContent =
    activeChallenge.title;

  generateChallengeDays();
  const today = todayKey();

if (activeChallenge.days.includes(today)) {
  activeDay = today;
} else if (today < activeChallenge.days[0]) {
  activeDay = activeChallenge.days[0]; // not started yet
} else {
  activeDay = activeChallenge.days.at(-1); // challenge ended
}

  // One read for all days, instead of one per day
  const [items, daySnap] = await Promise.all([
    loadChallengeItems(challengeId),
    getDocs(collection(db, "users", auth.currentUser.uid, "challenges", challengeId, "days"))
  ]);
  const ticked = new Map(daySnap.docs.map((d) => [d.id, d.data().completedItemIds || []]));

  activeChallenge.items = items;
  activeChallenge.daysProgress = {};
  activeChallenge.days.forEach((day) => {
    activeChallenge.daysProgress[day] = withAuto(items, day, ticked.get(day) || []);
  });
  activeChallenge.completedToday = activeChallenge.daysProgress[activeDay];


  go("challengeDetailView");

  renderChallengeDetail();
  updateChallengeDayLabel(); 
  requestAnimationFrame(scrollDayStripToActive);
  } finally {
    hidePreloader();
  }
}


function generateChallengeDays() {
  const start = new Date(activeChallenge.start + "T00:00:00");
  const end = new Date(activeChallenge.end + "T00:00:00");

  activeChallenge.days = [];

  let current = new Date(start);

  while (current <= end) {
    const year = current.getFullYear();
    const month = String(current.getMonth() + 1).padStart(2, "0");
    const day = String(current.getDate()).padStart(2, "0");

    activeChallenge.days.push(`${year}-${month}-${day}`);

    current.setDate(current.getDate() + 1);
  }
}


function renderChallengeGoal() {
  const box = document.getElementById("challengeGoal");
  const c = activeChallenge;
  box.classList.toggle("hidden", !c.goal);

  // A goal with no checklist doesn't need the daily ring
  const checklist = !c.goal || c.items.length > 0;
  document.getElementById("challengeDayStrip").classList.toggle("hidden", !checklist);
  document.querySelector(".challenge-ring-wrapper").classList.toggle("hidden", !checklist);
  document.getElementById("challengeCalendarBtn").style.visibility = checklist ? "" : "hidden";
  if (!c.goal) return;

  box.innerHTML = goalHtml(c, goalProgress(c, logData()), todayKey()) + (c.shareCode
    ? `${shared.boardHtml(c.shareCode)}<div class="invite"><span>Invite code <strong>${esc(c.shareCode)}</strong></span>
        <button type="button" class="secondary-btn" id="copyInvite">${navigator.share ? "Send" : "Copy"}</button></div>`
    : `<button type="button" class="secondary-btn" id="inviteFriends"><i class="fa-solid fa-user-plus"></i> Invite friends</button>
       <p class="goal-note">They'll see your username and score, nothing else.</p>`);
}

document.getElementById("challengeGoal").addEventListener("click", async (e) => {
  const c = activeChallenge;
  if (e.target.closest("#inviteFriends")) {
    e.target.closest("button").disabled = true;
    try {
      const code = await shared.create(c, goalProgress(c, logData()));
      await updateDoc(doc(db, "users", auth.currentUser.uid, "challenges", c.id), { shareCode: code });
      c.shareCode = code;
      refreshChallenges();
    } catch (err) {
      console.error(err);
      showError("Couldn't share this. Check that the new database rules are published.");
    }
    renderChallengeGoal();
  }
  if (e.target.closest("#copyInvite")) {
    const text = `Join my GymLog challenge "${c.title}" with code ${c.shareCode}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); showSuccess("Invite copied!"); }
    } catch (err) {
      if (err.name !== "AbortError") showError(`The code is ${c.shareCode}`);
    }
  }
});

document.getElementById("joinChallengeBtn").onclick = async () => {
  const code = cleanCode(prompt("Enter the invite code") || "");
  if (!code) return;
  const mine = challenges.find((c) => c.shareCode === code);
  if (mine) return showError("You're already in that one.");
  try {
    const c = await shared.join(code);
    if (!c) return showError("No challenge has that code.");
    await addDoc(collection(db, "users", auth.currentUser.uid, "challenges"), {
      title: c.title, start: c.start, end: c.end, goal: c.goal, shareCode: code, createdAt: serverTimestamp()
    });
    showSuccess("You're in!");
    loadChallenges();
  } catch (err) {
    console.error(err);
    showError("Couldn't join. Check your connection and try again.");
  }
};

function renderChallengeDetail() {
  renderChallengeGoal();
  renderDayStrip();
  renderProgressRing();
  renderChallengeItems();
  const editBtn = document.getElementById("editChallengeItemsBtn");
  editBtn.classList.toggle("active", challengeEditMode);

}
function scrollDayStripToActive() {
  const strip = document.getElementById("challengeDayStrip");
  const activeEl = strip.querySelector(".challenge-day.active");

  if (!activeEl) return;

  activeEl.scrollIntoView({
    behavior: "smooth",
    inline: "center",
    block: "nearest"
  });
}

function renderDayStrip() {
  const strip = document.getElementById("challengeDayStrip");
  strip.innerHTML = "";

  const totalItems = activeChallenge.items.length;

  activeChallenge.days.forEach((day, index) => {
    const completed =
  activeChallenge.daysProgress?.[day]?.length || 0;
    let percent = totalItems ? completed / totalItems : 0;
    if (
      percent === 0 &&
      isPastDay(day)
    ) {
      percent = MIN_PAST_PROGRESS;
    }
    const dash = 2 * Math.PI * 12;
    const offset = dash - dash * percent;

    const el = document.createElement("div");
    el.className = "challenge-day";
    el.dataset.day = day; 

    if (day === todayKey()) el.classList.add("today");
    if (day === activeDay) el.classList.add("active");

    el.innerHTML = `
      <svg class="challenge-day-ring" viewBox="0 0 28 28">
        <circle cx="14" cy="14" r="12" class="day-ring-bg" />
        <circle
          cx="14"
          cy="14"
          r="12"
          class="day-ring-progress"
          stroke-dasharray="${dash}"
          stroke-dashoffset="${offset}"
        />
      </svg>
      <span class="challenge-day-number">${index + 1}</span>
      <div class="challenge-day-dot"></div>
    `;

    el.onclick = async () => {
      activeDay = day;

      const progress = withAuto(activeChallenge.items, activeDay,
        await loadDayProgress(activeChallenge.id, activeDay));

      activeChallenge.completedToday = progress;
      activeChallenge.daysProgress[activeDay] = progress;

      renderChallengeDetail();
      updateChallengeDayLabel(); 
    };


    strip.appendChild(el);
  });
}



function renderProgressRing() {
  const total = activeChallenge.items.length;
  const completed = activeChallenge.completedToday.length;

  let percent = total ? completed / total : 0;
  if (
      percent === 0 &&
      isPastDay(activeDay)
    ) {
      percent = MIN_PAST_PROGRESS;
    }
  const circle = document.querySelector(".ring-progress");

  circle.style.strokeDashoffset = 314 - percent * 314;

  document.getElementById("challengeProgressText").textContent =
    `${completed} of ${total} completed`;
}

function updateChallengeDayLabel() {
  const index = activeChallenge.days.indexOf(activeDay);
  if (index === -1) return;

  document.getElementById("challengeDayLabel").textContent =
    `Day ${index + 1}`;
}

async function renderChallengeItems() {
  const list = document.getElementById("challengeItemList");
  list.innerHTML = "";

  for (const item of activeChallenge.items) {
    const checked =
      activeChallenge.completedToday?.includes(item.id);

    const row = document.createElement("div");
    row.className = "challenge-item";
    if (challengeEditMode) row.classList.add("edit-mode");

    row.innerHTML = `
      <div class="challenge-item-left">
        <input type="checkbox" ${checked ? "checked" : ""} ${item.auto ? "disabled" : ""}>
        <span class="challenge-item-text">${esc(item.text)}${item.auto ? ` <small class="auto-tag">auto</small>` : ""}</span>
      </div>

      <button class="delete-item" data-id="${item.id}">
        <i class="fa-solid fa-trash"></i>
      </button>
    `;


    const checkbox = row.querySelector('input[type="checkbox"]');

    checkbox.onchange = async () => {
      if (!isToday(activeDay)) {
        checkbox.checked = !checkbox.checked; // revert UI
        showError("You can only complete tasks for today");
        return;
      }
      await toggleItemCompletion(item.id, checkbox.checked);
    };


    list.appendChild(row);
  }
}
async function toggleItemCompletion(itemId, checked) {
  if (!isToday(activeDay)) {
  showError("You can only complete today’s tasks");
  return;
}

  const ref = doc(
    db,
    "users",
    auth.currentUser.uid,
    "challenges",
    activeChallenge.id,
    "days",
    activeDay
  );

  const snap = await getDoc(ref);
  const existing = snap.exists()
    ? snap.data().completedItemIds || []
    : [];

  const updated = checked
    ? [...new Set([...existing, itemId])]
    : existing.filter(id => id !== itemId);

  await setDoc(ref, {
    completedItemIds: updated,
    updatedAt: serverTimestamp()
  });

  activeChallenge.completedToday = withAuto(activeChallenge.items, activeDay, updated);
  activeChallenge.daysProgress[activeDay] = activeChallenge.completedToday;

  renderProgressRing();
  renderDayStrip();
  renderChallengeCalendar();
  renderChallengeItems();
}

document.getElementById("challengeBackBtn").onclick = () => {
  sessionStorage.removeItem("activeChallengeId");
  go("ChallengeView");
};

const challengeCalendarModal =
  document.getElementById("challengeCalendarModal");

document.addEventListener("click", (e) => {
  if (e.target.closest("#challengeCalendarBtn")) {
    openChallengeCalendar();
  }

  if (
    e.target.closest("#closeChallengeCalendar") ||
    e.target === challengeCalendarModal
  ) {
    challengeCalendarModal.classList.add("hidden");
  }
});
function openChallengeCalendar() {
  renderChallengeCalendar();
  challengeCalendarModal.classList.remove("hidden");
}
function renderChallengeCalendar() {
  const grid = document.getElementById("challengeCalendarGrid");
  grid.innerHTML = "";

  const totalItems = activeChallenge.items?.length || 0;

  activeChallenge.days.forEach((day, index) => {
    const completed =
  activeChallenge.daysProgress?.[day]?.length || 0;
    let percent = totalItems ? completed / totalItems : 0;
    if (
      percent === 0 &&
      isPastDay(day)
    ) {
      percent = MIN_PAST_PROGRESS;
    }

    const dash = 2 * Math.PI * 14; // circumference
    const offset = dash - dash * percent;

    const cell = document.createElement("div");
    cell.className = "challenge-calendar-day";
    
    if (day === todayKey()) cell.classList.add("today");
    if (day === activeDay) cell.classList.add("active");

    cell.innerHTML = `
      <svg class="challenge-mini-ring" viewBox="0 0 36 36">
        <circle
          cx="18"
          cy="18"
          r="14"
          class="challenge-mini-bg"
        />
        <circle
          cx="18"
          cy="18"
          r="14"
          class="challenge-mini-progress"
          stroke-dasharray="${dash}"
          stroke-dashoffset="${offset}"
        />
      </svg>
      <span>${index + 1}</span>
    `;

   cell.onclick = async () => {
  activeDay = day;

  const progress = withAuto(activeChallenge.items, activeDay,
    await loadDayProgress(activeChallenge.id, activeDay));

  activeChallenge.completedToday = progress;
  activeChallenge.daysProgress[activeDay] = progress;

  challengeCalendarModal.classList.add("hidden");
  renderChallengeDetail();
  updateChallengeDayLabel();
  requestAnimationFrame(scrollDayStripToActive);
};



    grid.appendChild(cell);
  });
}

function toggleChallengeEditMode() {
  challengeEditMode = !challengeEditMode;
  renderChallengeItems();
}
const itemAutoInput = document.getElementById("challengeItemAuto");
itemAutoInput.onchange = () => {
  const names = Object.values(METRICS).map((m) => m.done);
  if (itemAutoInput.value && (!challengeItemInput.value.trim() || names.includes(challengeItemInput.value))) {
    challengeItemInput.value = METRICS[itemAutoInput.value].done;
  }
};
function openAddChallengeItemModal() {
  challengeItemInput.value = "";
  itemAutoInput.value = "";
  addChallengeItemModal.classList.remove("hidden");
  setTimeout(() => challengeItemInput.focus(), 50);
}
closeAddChallengeItemModal.onclick = () =>
  addChallengeItemModal.classList.add("hidden");

cancelAddChallengeItem.onclick = () =>
  addChallengeItemModal.classList.add("hidden");

saveChallengeItem.onclick = async () => {
  const text = challengeItemInput.value.trim();
  if (!text || !activeChallenge) return;

  await addDoc(
    collection(
      db,
      "users",
      auth.currentUser.uid,
      "challenges",
      activeChallenge.id,
      "items"
    ),
    {
      text,
      ...(itemAutoInput.value ? { auto: itemAutoInput.value } : {}),
      createdAt: serverTimestamp()
    }
  );

  addChallengeItemModal.classList.add("hidden");
  showSuccess("Item added");

  activeChallenge.items =
    await loadChallengeItems(activeChallenge.id);
  activeChallenge.days.forEach((d) => {
    activeChallenge.daysProgress[d] = withAuto(activeChallenge.items, d, activeChallenge.daysProgress[d] || []);
  });
  activeChallenge.completedToday = activeChallenge.daysProgress[activeDay];

  renderChallengeDetail();
};

document.addEventListener("click", async (e) => {
  const btn = e.target.closest(".delete-item");
  if (!btn || !challengeEditMode) return;

  const itemId = btn.dataset.id;
  const uid = auth.currentUser.uid;
  const challengeId = activeChallenge.id;

  /* 1️⃣ Delete item document */
  await deleteDoc(
    doc(
      db,
      "users",
      uid,
      "challenges",
      challengeId,
      "items",
      itemId
    )
  );

  /* 2️⃣ Remove itemId from ALL day completion docs */
  const daysSnap = await getDocs(
    collection(
      db,
      "users",
      uid,
      "challenges",
      challengeId,
      "days"
    )
  );

  for (const dayDoc of daysSnap.docs) {
    const data = dayDoc.data();
    if (!data.completedItemIds?.includes(itemId)) continue;

    await updateDoc(dayDoc.ref, {
      completedItemIds: data.completedItemIds.filter(id => id !== itemId)
    });
  }

  /* 3️⃣ Reload items + today progress */
  activeChallenge.items = await loadChallengeItems(challengeId);
  activeChallenge.completedToday = withAuto(activeChallenge.items, activeDay,
    await loadDayProgress(challengeId, activeDay));
  activeChallenge.daysProgress[activeDay] = activeChallenge.completedToday;

  renderChallengeDetail();
});
function todayKey() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isPastDay(day) {
  return day < todayKey();
}

function isFutureDay(day) {
  return day > todayKey();
}

function isToday(day) {
  return day === todayKey();
}





/*******************************************************
 * PROFILE
 *******************************************************/

usernameInput.addEventListener("change", async () => {
  const user = auth.currentUser;
  if (!user) return;

  const old = userDoc?.data()?.username || "";
  const name = usernameInput.value.trim().toLowerCase();
  if (name === old) return;
  if (!/^[a-z0-9]{3,}$/.test(name)) {
    usernameInput.value = old;
    return showError("Use at least 3 letters or numbers, no spaces.");
  }

  try {
    const taken = await getDoc(doc(db, "usernames", name));
    if (taken.exists() && taken.data().uid !== user.uid) {
      usernameInput.value = old;
      return showError("That username is taken.");
    }
    await setDoc(doc(db, "usernames", name), { uid: user.uid, email: user.email });
    await updateDoc(doc(db, "users", user.uid), { username: name });
    if (old) await deleteDoc(doc(db, "usernames", old)).catch(console.warn);
    await updateProfile(user, { displayName: name });
    userDoc = await getDoc(doc(db, "users", user.uid));
    showSuccess("Username updated!");
  } catch (err) {
    console.error(err);
    usernameInput.value = old;
    showError("Unable to update username.");
  }
});

// Lets people who signed up before the usernames list existed keep logging in by username
async function registerUsername(user) {
  const username = userDoc?.data()?.username;
  if (!username) return;
  try {
    const ref = doc(db, "usernames", username);
    if (!(await getDoc(ref)).exists()) await setDoc(ref, { uid: user.uid, email: user.email });
  } catch (err) {
    console.warn("Username list not available yet", err);
  }
}

// Deletes everything saved under the account, not just the profile
async function deleteAllData(user) {
  const at = (...p) => collection(db, "users", user.uid, ...p);
  const wipe = async (ref) => {
    const snap = await getDocs(ref);
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  };
  const all = await getDocs(at("challenges"));
  for (const c of all.docs) {
    if (c.data().shareCode) await shared.leave(c.data().shareCode).catch(console.warn);
    await wipe(at("challenges", c.id, "items"));
    await wipe(at("challenges", c.id, "days"));
    await deleteDoc(c.ref);
  }
  for (const name of ["workouts", "splitDays", "plans", "foodDays", "foods", "settings", "body"]) await wipe(at(name));
  const username = userDoc?.data()?.username;
  if (username) await deleteDoc(doc(db, "usernames", username)).catch(console.warn);
  await deleteDoc(doc(db, "users", user.uid));
}

changePasswordBtn.addEventListener("click", () => {
  currentPasswordInput.value = "";
  newPasswordInput.value = "";
  passwordModal.classList.remove("hidden");
});

closePasswordModal.addEventListener("click", () => {
  passwordModal.classList.add("hidden");
});

cancelPasswordBtn.addEventListener("click", () => {
  passwordModal.classList.add("hidden");
});

savePasswordBtn.addEventListener("click", async () => {
  const user = auth.currentUser;
  if (!user) return;

  const currentPass = currentPasswordInput.value.trim();
  const newPass = newPasswordInput.value.trim();

  if (newPass.length < 6) return showError("New password too short.");

  try {
    // Reauthenticate
    const credential = EmailAuthProvider.credential(user.email, currentPass);
    await reauthenticateWithCredential(user, credential);

    await updatePassword(user, newPass);

    passwordModal.classList.add("hidden");
    showSuccess("Password updated!");
  } catch (err) {
    console.error(err);
    if (
    err.code === "auth/wrong-password" ||
    err.code === "auth/invalid-credential"
  ) {

    showError("Incorrect current password.");
  } else {
    showError("Unable to update password.");
  }
  }
});

logoutBtn.addEventListener("click", async () => {
  const uid = auth.currentUser.uid;
  // Clear the copy on this device, unless something hasn't synced yet
  const synced = await Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise((done) => setTimeout(() => done(false), 3000))
  ]);
  if (!synced && !confirm("You have changes that haven't synced yet. Log out anyway?")) return;
  if (synced) {
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch (err) {
      console.warn("Couldn't clear the offline copy", err);
    }
  }
  await signOut(auth);
  sessionStorage.clear();
  localStorage.removeItem(`gymLog-workout-${uid}`);
  window.location.href = "login.html";
});

deleteAccountBtn.addEventListener("click", () => {
  deletePasswordInput.value = "";
  deleteModal.classList.remove("hidden");
});

closeDeleteModal.onclick = () => deleteModal.classList.add("hidden");
cancelDeleteBtn.onclick = () => deleteModal.classList.add("hidden");

confirmDeleteBtn.addEventListener("click", async () => {
  const user = auth.currentUser;
  const password = deletePasswordInput.value.trim();

  if (!password) {
    showError("Please enter your password.");
    return;
  }

  try {
    // Reauthenticate
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);

    await deleteAllData(user);
    await deleteUser(user);

    showSuccess("Account deleted");
    setTimeout(() => (window.location.href = "signup.html"), 600);
  } catch (err) {
    console.error(err);

    if (
    err.code === "auth/wrong-password" ||
    err.code === "auth/invalid-credential"
  ) {
      showError("Incorrect password.");
    } else {
      showError("Could not delete account.");
    }
  }
});

document.addEventListener("click", (e) => {

  /* ===== ADD CHALLENGE ITEM ===== */
  if (e.target.closest("#addChallengeItemBtn")) {
    e.stopPropagation();
    openAddChallengeItemModal();
    return;
  }

  /* ===== TOGGLE EDIT MODE ===== */
  if (e.target.closest("#editChallengeItemsBtn")) {
    e.stopPropagation();
    toggleChallengeEditMode();
    return;
  }

});
function showPreloader() {
  document.body.classList.add("spa-preload");
  document.getElementById("preloader").style.display = "flex";
}

function hidePreloader() {
  document.body.classList.remove("spa-preload");
  document.getElementById("preloader").style.display = "none";
}


async function init() {
  try {
    await loadCatalogue();
  } catch (err) {
    console.error(err);
    showError("Couldn't load the exercise list.");
  }

  const setup = { db, uid: auth.currentUser.uid, showError, showSuccess };
  const getWorkouts = () => state.workouts;
  const getBody = () => body?.entries() || [];
  const getLogger = () => logger;
  const updateToday = () => { home?.refresh(); history?.refresh(); };

  shared = initShared({
    db,
    uid: auth.currentUser.uid,
    getName: () => userDoc?.data()?.username || auth.currentUser.displayName || "Someone",
    onChange: (code) => {
      if (activeChallenge?.items && activeChallenge.shareCode === code) renderChallengeGoal();
      refreshChallenges();
    }
  });
  logger = initLogger({
    ...setup,
    getWorkouts,
    getPlanDays: () => train?.planDays() || [],
    save: saveWorkout,
    onSaved: (w) => go("historyView", w.date)
  });
  train = initTrain({ ...setup, getWorkouts, getLogger, onChange: () => { home?.refresh(); body?.refresh(); } });
  body = initBody({
    ...setup,
    getSettings: () => train.settings(),
    saveSettings: (change) => train.saveSettings(change),
    getSex: () => foodState.goals?.sex,
    onChange: () => { updateToday(); food?.refresh(); }
  });
  food = initFood({ ...setup, getWorkouts, getBody, onChange: () => { updateToday(); refreshChallenges(); history?.refresh(); } });
  history = initHistory({ ...setup, getWorkouts, getBody, getLogger, getFood: () => food, remove: (id) => deleteDoc(doc(workoutsRef(), id)) });
  home = initHome({ getWorkouts, getBody, getLogger, getTrain: () => train });

  onShow((view, detail) => {
    [home, train, logger, history].forEach((screen) => screen.onView(view, detail));
    if (view === "foodView") food.showToday();
    if (view === "homeView") renderHomeChallengeCard();
  });
}

function initProfile(user) {
  const data = userDoc?.data() || {};
  usernameInput.value = data.username || user.displayName || "";
  emailInput.value = user.email;
  if (createdInput && data.createdOn) createdInput.value = new Date(data.createdOn).toLocaleDateString();
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }
  showSettings();
  await init();
  initData();
  // With no signal these come from the copy on the phone, or not at all
  try {
    userDoc = await getDoc(doc(db, "users", user.uid));
  } catch (err) {
    console.warn("Profile not available offline", err);
  }
  await loadChallenges().catch(console.warn);

  const openChallenge = sessionStorage.getItem("activeView") === "challengeDetailView" && sessionStorage.getItem("activeChallengeId");
  // Don't pull someone out of a workout they opened while this was loading
  if (currentView() === "homeView") go(savedView());
  if (openChallenge) await openChallengeDetail(openChallenge).catch(console.warn);

  initProfile(user);
  hidePreloader();
  if (userDoc?.exists()) registerUsername(user);
});

/* Lets the app open with no signal */
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(console.warn);
