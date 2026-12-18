// ============================================================
// EXPENSE WORLD — sw.js  (service worker)
// ------------------------------------------------------------
// Lets the app install on the phone and open even with no internet
// (it shows the last saved screens + your cached data).
//
// - Own files (html/css/js): network first, so updates show up
//   right away; falls back to the saved copy when offline or slow.
// - Google Apps Script calls are NOT touched here (api.js has its
//   own cache and offline queue).
//
// When you change files, bump CACHE below (v3 -> v4) so old copies
// are removed.
// ============================================================

const CACHE = "ew-shell-v3";

const CORE = [
  "./",
  "index.html",
  "style.css?v=3",
  "config.js?v=3",
  "api.js?v=3",
  "auth.js?v=3",
  "data.js?v=3",
  "dashboard.js?v=3",
  "add.js?v=3",
  "history.js?v=3",
  "settle.js?v=3",
  "analysis.js?v=3",
  "solo.js?v=3",
  "udhari.js?v=3",
  "manifest.webmanifest",
  "icon-192.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // One missing file must not break the install.
      Promise.allSettled(CORE.map((url) => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function networkFirst(request) {
  return new Promise((resolve) => {
    let done = false;

    function finish(response) {
      if (done) return;
      done = true;
      resolve(response);
    }

    // Slow network (3s)? Use the saved copy if there is one.
    const timer = setTimeout(() => {
      caches.match(request).then((hit) => {
        if (hit) finish(hit);
      });
    }, 3000);

    fetch(request)
      .then((response) => {
        clearTimeout(timer);

        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }

        finish(response);
      })
      .catch(() => {
        clearTimeout(timer);

        caches.match(request).then((hit) => {
          if (hit) return finish(hit);

          if (request.mode === "navigate") {
            return caches.match("index.html").then((page) => finish(page || Response.error()));
          }

          finish(Response.error());
        });
      });
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Apps Script, fonts, CDN: leave alone

  event.respondWith(networkFirst(request));
});
