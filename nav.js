/*******************************************************
 *  MOVING BETWEEN SCREENS
 *******************************************************/
// Screens that open from inside a tab, and the tab they belong to
const PARENT = {
  planView: "trainView", sessionView: "trainView", logView: "trainView",
  challengeDetailView: "ChallengeView", profileView: "homeView",
};
const FULL_SCREEN = ["sessionView", "logView"]; // no bottom menu
const DONT_RESTORE = ["planView", "challengeDetailView", "logView"];
const listeners = [];
let current = "homeView";

export const onShow = (fn) => listeners.push(fn);
export const currentView = () => current;

export function go(view, detail) {
  current = view;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === view));
  document.querySelectorAll(".bottom-nav .nav-btn").forEach((b) => {
    const on = b.dataset.view === (PARENT[view] || view);
    b.classList.toggle("active", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  document.body.classList.toggle("full-screen", FULL_SCREEN.includes(view));
  try { sessionStorage.setItem("activeView", view); } catch { /* private mode */ }
  window.scrollTo(0, 0);
  listeners.forEach((fn) => fn(view, detail));
}

export function savedView() {
  const v = sessionStorage.getItem("activeView");
  return v && !DONT_RESTORE.includes(v) && document.getElementById(v)?.classList.contains("view") ? v : "homeView";
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]");
  if (b) go(b.dataset.view, b.dataset.detail);
});
