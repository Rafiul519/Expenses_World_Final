// ============================================================
// EXPENSE WORLD — api.js  (v2: fast version)
// ------------------------------------------------------------
// Talks to Google Apps Script.
//
// SPEED FEATURES
//  1. Read calls are DEDUPED: if two files ask for getSummary at
//     the same time, only ONE network request is made.
//  2. Read results are CACHED in localStorage. api.swr() paints
//     the cached copy instantly, then refreshes in the background
//     ("stale-while-revalidate"). Repeat visits feel instant.
//  3. After any write, call api.invalidate([...]) to drop stale cache.
//
// config.js must load before this file (APP_CONFIG, showToast).
// ============================================================

// ------------------------------------------------------------
// 1. CHECK API URL
// ------------------------------------------------------------
function isApiUrlReady() {
  return Boolean(APP_CONFIG.APPS_SCRIPT_URL && APP_CONFIG.APPS_SCRIPT_URL.trim() !== "");
}

// ------------------------------------------------------------
// 2. CACHE HELPERS
// ------------------------------------------------------------
const READ_ACTIONS = new Set([
  "getExpenses",
  "getSummary",
  "getClearHistory",
  "getAnalysis",
  "getCategories",
  "getRoommates"
]);

const CACHE_PREFIX = "ew_cache_v2:";
const inflightReads = new Map();
let cacheGeneration = 0; // bumps on every invalidate, so late stale replies are not cached

function cacheKey(action, payload) {
  return CACHE_PREFIX + action + ":" + JSON.stringify(payload || {});
}

function readCache(action, payload) {
  try {
    const raw = localStorage.getItem(cacheKey(action, payload));
    if (!raw) return undefined;
    return JSON.parse(raw).data;
  } catch (e) {
    return undefined;
  }
}

function writeCache(action, payload, data) {
  try {
    localStorage.setItem(
      cacheKey(action, payload),
      JSON.stringify({ t: Date.now(), data })
    );
  } catch (e) {
    // Storage full or blocked: app still works, just without cache.
  }
}

function invalidateCache(actions) {
  cacheGeneration++;

  // Let other files (data.js) know that data changed.
  try {
    document.dispatchEvent(new CustomEvent("ew:invalidate", { detail: { actions: actions || [] } }));
  } catch (e) {
    // ignore
  }

  try {
    const prefixes = (actions || []).map((a) => CACHE_PREFIX + a + ":");
    const toRemove = [];

    // Also forget requests already on the way, so the next read is fresh.
    for (const key of Array.from(inflightReads.keys())) {
      if (prefixes.some((p) => key.startsWith(p))) {
        inflightReads.delete(key);
      }
    }

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && prefixes.some((p) => key.startsWith(p))) {
        toRemove.push(key);
      }
    }

    toRemove.forEach((key) => localStorage.removeItem(key));
  } catch (e) {
    // ignore
  }
}

// ------------------------------------------------------------
// 3. RAW NETWORK CALL
// ------------------------------------------------------------
async function rawCall(action, payload, options) {
  if (!isApiUrlReady()) {
    const message = "Apps Script URL missing. Add it in config.js";
    if (!options.silent) showToast(message, "error");
    throw new Error(message);
  }

  try {
    const response = await fetch(APP_CONFIG.APPS_SCRIPT_URL, {
      method: "POST",
      // text/plain avoids a CORS preflight request with Apps Script (faster).
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, payload })
    });

    if (!response.ok) {
      throw new Error(`Server error: ${response.status}`);
    }

    const result = await response.json();

    if (!result.success) {
      throw new Error(result.error || "Unknown API error");
    }

    return result.data;
  } catch (error) {
    const message = String((error && error.message) || "");
    const isOffline =
      !navigator.onLine ||
      message.includes("Failed to fetch") ||
      message.includes("NetworkError") ||
      message.includes("Load failed");

    if (isOffline) {
      error.isOffline = true;
      if (!options.silent) showToast("Internet connection failed.", "warning");
    } else if (!options.silent) {
      showToast(message || "Something went wrong.", "error");
    }

    throw error;
  }
}

// ------------------------------------------------------------
// 4. MAIN API FUNCTION  (dedupes + caches read actions)
// ------------------------------------------------------------
function callApi(action, payload = {}, options = {}) {
  if (!READ_ACTIONS.has(action)) {
    return rawCall(action, payload, options);
  }

  const key = cacheKey(action, payload);

  if (inflightReads.has(key)) {
    return inflightReads.get(key);
  }

  const generation = cacheGeneration;

  const promise = rawCall(action, payload, options)
    .then((data) => {
      if (generation === cacheGeneration) {
        writeCache(action, payload, data);
      }
      return data;
    })
    .finally(() => {
      if (inflightReads.get(key) === promise) {
        inflightReads.delete(key);
      }
    });

  inflightReads.set(key, promise);
  return promise;
}

// ------------------------------------------------------------
// 5. STALE-WHILE-REVALIDATE
// ------------------------------------------------------------
// onData(data, fromCache) is called up to two times:
//   1st: immediately with the cached copy (if any)
//   2nd: with fresh data from the server
// Returns a promise for the fresh data. If the network fails
// but we had a cached copy, it resolves with the cached copy
// instead of throwing (and shows no error toast).
// ------------------------------------------------------------
function swr(action, payload, onData) {
  const cached = readCache(action, payload);
  const hasCache = cached !== undefined;

  if (hasCache) {
    try {
      onData(cached, true);
    } catch (e) {
      console.error("swr cache render failed:", e);
    }
  }

  return callApi(action, payload, { silent: hasCache })
    .then((fresh) => {
      try {
        onData(fresh, false);
      } catch (e) {
        console.error("swr render failed:", e);
      }
      return fresh;
    })
    .catch((error) => {
      if (hasCache) return cached;
      throw error;
    });
}

// ------------------------------------------------------------
// 6. SMALL WRAPPERS
// ------------------------------------------------------------
const api = {
  getExpenses(filters = {}) {
    return callApi("getExpenses", filters);
  },

  addExpense(expense) {
    return callApi("addExpense", expense);
  },

  addExpenseBatch(data) {
    return callApi("addExpenseBatch", data);
  },

  editExpense(data) {
    return callApi("editExpense", data);
  },

  deleteExpense(data) {
    return callApi("deleteExpense", data);
  },

  getSummary() {
    return callApi("getSummary");
  },

  clearPayment(data) {
    return callApi("clearPayment", data);
  },

  getClearHistory() {
    return callApi("getClearHistory");
  },

  getAnalysis(filters = {}) {
    return callApi("getAnalysis", filters);
  },

  getCategories() {
    return callApi("getCategories");
  },

  getRoommates() {
    return callApi("getRoommates");
  },

  verifyPassword(password) {
    return callApi("verifyPassword", { password });
  },

  // --- speed helpers ---
  swr,
  peek(action, payload = {}) {
    return readCache(action, payload);
  },
  invalidate: invalidateCache
};

// ------------------------------------------------------------
// 7. OPTIONAL TEST FUNCTION  (browser console: testApiConnection())
// ------------------------------------------------------------
async function testApiConnection() {
  try {
    const roommates = await api.getRoommates();
    console.log("API working. Roommates:", roommates);
    showToast("API connected successfully.", "success");
  } catch (error) {
    console.error("API test failed:", error);
  }
}
