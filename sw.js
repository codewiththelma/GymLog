/*******************************************************
 *  OFFLINE: keeps a copy of the app on the phone
 *  Your own files: newest first, saved copy if there's no signal.
 *  Libraries and exercise photos: saved copy first (they never change).
 *  Change VERSION if a library version below changes.
 *******************************************************/
const VERSION = "gymlog-1";
const PHOTOS = "gymlog-photos";
const MAX_PHOTOS = 300;
const FIREBASE = "https://www.gstatic.com/firebasejs/10.13.1/";
const FA = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/";

const APP = [
  "./", "index.html", "login.html", "login.js", "signup.html", "signup.js", "manifest.json",
  "style.css", "workout.css", "food.css", "look.css",
  "app.js", "nav.js", "dates.js", "chart.js", "exercises.js", "workout.js", "logger.js", "train.js", "ready.js",
  "home.js", "history.js", "food.js", "foodweek.js", "savedmeals.js", "nutrition.js", "body.js", "goals.js",
  "data/exercises.json", "data/exercise-steps.json", "data/foods.json", "images/logo2.png",
  "fonts/barlow-latin-400-normal.woff2", "fonts/barlow-latin-500-normal.woff2", "fonts/barlow-latin-600-normal.woff2",
  "fonts/barlow-condensed-latin-700-normal.woff2",
];
const LIBRARIES = [
  FIREBASE + "firebase-app.js", FIREBASE + "firebase-auth.js", FIREBASE + "firebase-firestore.js",
  FA + "css/all.min.css", FA + "webfonts/fa-solid-900.woff2", FA + "webfonts/fa-brands-400.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll([...APP.map((u) => new Request(u, { cache: "reload" })), ...LIBRARIES]))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("gymlog") && k !== VERSION && k !== PHOTOS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function newestFirst(request) {
  const cache = await caches.open(VERSION);
  const saved = await cache.match(request, { ignoreSearch: true });
  const fetched = fetch(request).then((res) => {
    if (res.ok) cache.put(request, res.clone());
    return res;
  });
  if (!saved) return fetched;
  // Weak signal is worse than none: after 3 seconds, use the saved copy
  const slow = new Promise((ok) => setTimeout(() => ok(saved), 3000));
  return Promise.race([fetched.catch(() => saved), slow]);
}

async function savedFirst(request, name, max) {
  const cache = await caches.open(name);
  const saved = await cache.match(request, { ignoreVary: true });
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok || res.type === "opaque") {
    await cache.put(request, res.clone());
    if (max) {
      const keys = await cache.keys();
      if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
    }
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === location.origin) e.respondWith(newestFirst(request));
  else if (LIBRARIES.some((l) => url.href.split("?")[0] === l)) e.respondWith(savedFirst(request, VERSION));
  else if (url.hostname === "raw.githubusercontent.com") e.respondWith(savedFirst(request, PHOTOS, MAX_PHOTOS));
  // Everything else (your data, food search) goes straight to the network
});
