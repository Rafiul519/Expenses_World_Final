// ============================================================
// EXPENSE WORLD — data.js  (shared helpers, v3)
// ------------------------------------------------------------
// No Google Sheet / Apps Script change is needed for anything here.
//
// HOW EXTRA INFO IS STORED
//   Cash/UPI and Udhari are kept as small tags at the START of the
//   existing "Note" column:
//        [UPI] chai with friends
//        [UDHARI:Rahul][CASH] diya
//        [RETURN:Rahul][UPI] wapas aaya
//   The app hides these tags and shows clean badges instead.
//   In the Sheet you will see them in the Note column.
//
// SOLO MODE
//   Automatic. If the Roommates sheet has exactly ONE active person
//   the app switches to solo layout (budget, month view, udhari).
//   Add a second active name in the Sheet and it goes back to the
//   shared-room layout by itself.
//
// Load order: config.js -> api.js -> auth.js -> data.js -> the rest
// ============================================================

// Everything (Active, Cleared) in one request. "Deleted" rows are
// dropped on our side after loading.
const EW_ALL_FILTERS = { status: "All", category: "", startDate: "", endDate: "" };

// ------------------------------------------------------------
// 1. NOTE TAGS  ([UPI], [CASH], [UDHARI:name], [RETURN:name])
// ------------------------------------------------------------
function ewCleanFriend(name) {
  return String(name || "").replace(/[\[\]\r\n]/g, " ").replace(/\s+/g, " ").trim();
}

function ewParseNote(rawNote) {
  let text = String(rawNote == null ? "" : rawNote);
  let pay = "";
  let kind = "expense"; // expense | udhari | return
  let friend = "";

  for (let i = 0; i < 4; i++) {
    const match = text.match(/^\s*\[([A-Za-z]+)(?::([^\]]*))?\]\s*/);
    if (!match) break;

    const tag = match[1].toUpperCase();

    if (tag === "CASH" || tag === "UPI") {
      pay = tag;
    } else if (tag === "UDHARI") {
      kind = "udhari";
      friend = ewCleanFriend(match[2]);
    } else if (tag === "RETURN") {
      kind = "return";
      friend = ewCleanFriend(match[2]);
    } else {
      break; // someone's own "[something]" — leave it in the note
    }

    text = text.slice(match[0].length);
  }

  return { pay, kind, friend, note: text.trim() };
}

function ewBuildNote(parts) {
  const p = parts || {};
  let tags = "";

  if (p.kind === "udhari") tags += "[UDHARI:" + ewCleanFriend(p.friend) + "]";
  else if (p.kind === "return") tags += "[RETURN:" + ewCleanFriend(p.friend) + "]";

  if (p.pay === "CASH" || p.pay === "UPI") tags += "[" + p.pay + "]";

  const note = String(p.note || "").trim();

  if (!tags) return note;
  return note ? tags + " " + note : tags;
}

function ewPayLabel(pay) {
  if (pay === "CASH") return "💵 Cash";
  if (pay === "UPI") return "📱 UPI";
  return "";
}

// ------------------------------------------------------------
// 2. DATES / MONTHS
// ------------------------------------------------------------
function ewPad2(n) {
  return String(n).padStart(2, "0");
}

// "2026-12-17" in the browser's own timezone (same rule history.js uses)
function ewDateKey(value) {
  if (!value) return "";

  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return text.slice(0, 10);

  return d.getFullYear() + "-" + ewPad2(d.getMonth() + 1) + "-" + ewPad2(d.getDate());
}

function ewMonthKey(date) {
  const d = date || new Date();
  return d.getFullYear() + "-" + ewPad2(d.getMonth() + 1);
}

function ewAddMonths(key, n) {
  const parts = key.split("-").map(Number);
  return ewMonthKey(new Date(parts[0], parts[1] - 1 + n, 1));
}

function ewMonthLabel(key, short) {
  const parts = key.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, 1);

  return short
    ? d.toLocaleDateString("en-IN", { month: "short" })
    : d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function ewDaysInMonth(key) {
  const parts = key.split("-").map(Number);
  return new Date(parts[0], parts[1], 0).getDate();
}

function ewRound2(value) {
  return Math.round(safeNumber(value) * 100) / 100;
}

// ------------------------------------------------------------
// 3. NORMALIZE ONE SHEET ROW
// ------------------------------------------------------------
function ewNormalize(raw) {
  const parsed = ewParseNote(raw.Note);
  const date = ewDateKey(raw.Date);

  return {
    id: raw.ExpenseID,
    date: date,
    month: date.slice(0, 7),
    paidBy: raw.PaidBy || "",
    item: String(raw.ItemName || ""),
    category: raw.Category || "Other",
    amount: safeNumber(raw.Amount),
    qty: safeNumber(raw.Quantity),
    note: parsed.note,
    pay: parsed.pay,
    kind: parsed.kind,
    friend: parsed.friend,
    status: raw.Status || "Active",
    raw: raw
  };
}

// ------------------------------------------------------------
// 4. ALL-EXPENSES STORE  (used by Solo Dashboard, Udhari, CSV)
// ------------------------------------------------------------
const ewData = {
  list: null, // normalized rows (without Deleted), or null until loaded
  _seq: 0,
  _timer: null,

  _set(data) {
    ewData.list = (Array.isArray(data) ? data : [])
      .map(ewNormalize)
      .filter((row) => row.status !== "Deleted");

    document.dispatchEvent(new CustomEvent("ew:expenses"));
  },

  // Cached copy first (instant), then fresh from the server.
  load() {
    const mine = ++ewData._seq;

    return api
      .swr("getExpenses", EW_ALL_FILTERS, (data) => {
        // A newer request started meanwhile? Ignore this older answer.
        if (mine !== ewData._seq) return;
        ewData._set(data);
      })
      .then(() => ewData.list);
  },

  ensure() {
    return ewData.list ? Promise.resolve(ewData.list) : ewData.load();
  },

  refresh() {
    clearTimeout(ewData._timer);
    ewData._timer = setTimeout(() => {
      ewData.load().catch(() => {});
    }, 150);
  },

  // Show a new row on screen immediately, before the server confirms.
  // Returns a function that takes it back out again if the save fails.
  pushLocal(raw) {
    const row = ewNormalize(raw);
    if (!ewData.list) ewData.list = [];
    ewData.list.push(row);
    document.dispatchEvent(new CustomEvent("ew:expenses"));

    return function undo() {
      if (!ewData.list) return;
      ewData.list = ewData.list.filter((r) => r !== row);
      document.dispatchEvent(new CustomEvent("ew:expenses"));
    };
  }
};

// Any write (add / edit / delete) clears the cache -> reload fresh data.
document.addEventListener("ew:invalidate", (event) => {
  const actions = (event.detail && event.detail.actions) || [];

  if (!actions.includes("getExpenses")) return;

  if (ewMode.value === "solo" || ewData.list) {
    ewData.refresh();
  }
});

// ------------------------------------------------------------
// 5. UDHARI BALANCES
// ------------------------------------------------------------
function ewUdhariBalances(list) {
  const map = new Map();

  (list || []).forEach((row) => {
    if (row.kind === "expense") return;

    const key = (row.friend || "").toLowerCase() || "(naam nahi)";
    const entry = map.get(key) || {
      name: row.friend || "(naam nahi)",
      given: 0,
      returned: 0,
      last: ""
    };

    if (row.kind === "udhari") entry.given += row.amount;
    else entry.returned += row.amount;

    if (row.date > entry.last) entry.last = row.date;
    map.set(key, entry);
  });

  return Array.from(map.values())
    .map((e) => ({
      name: e.name,
      given: ewRound2(e.given),
      returned: ewRound2(e.returned),
      balance: ewRound2(e.given - e.returned),
      last: e.last
    }))
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------
// 6. SOLO / SHARED MODE  (automatic, from the Roommates sheet)
// ------------------------------------------------------------
const ewMode = { value: "multi", person: "", known: false };

function ewIsActivePerson(person) {
  return Boolean(person) && (person.Active === true || String(person.Active).toLowerCase() === "true");
}

function ewApplyRoommates(list) {
  const active = (Array.isArray(list) ? list : []).filter(ewIsActivePerson);
  const next = active.length === 1 ? "solo" : "multi";
  const person = next === "solo" ? active[0].Name || active[0].UserID || "" : "";

  const changed = !ewMode.known || next !== ewMode.value || person !== ewMode.person;

  ewMode.value = next;
  ewMode.person = person;
  ewMode.known = true;

  document.body.dataset.mode = next;

  if (changed) {
    document.dispatchEvent(new CustomEvent("ew:mode", { detail: { mode: next, person: person } }));
  }
}

// Calls fn now (if the mode is already known) and again on every change.
function ewOnMode(fn) {
  if (ewMode.known) fn(ewMode.value, ewMode.person);

  document.addEventListener("ew:mode", (event) => {
    fn(event.detail.mode, event.detail.person);
  });
}

// Use the saved roommate list right away so the layout is correct
// from the very first paint (no flicker on repeat visits).
(function applyCachedMode() {
  try {
    const cached = api.peek("getRoommates");
    if (Array.isArray(cached)) {
      const active = cached.filter(ewIsActivePerson);
      ewMode.value = active.length === 1 ? "solo" : "multi";
      ewMode.person = ewMode.value === "solo" ? active[0].Name || active[0].UserID || "" : "";
      ewMode.known = true;
      document.body.dataset.mode = ewMode.value;
    }
  } catch (e) {
    // ignore
  }
})();

// Tabs that don't exist in the current mode -> go to the Dashboard.
function ewFixHiddenTab() {
  const tab = document.body.dataset.tab;
  const hiddenInSolo = tab === "settle" || tab === "analysis";
  const hiddenInMulti = tab === "udhari";

  if (
    ((ewMode.value === "solo" && hiddenInSolo) || (ewMode.value === "multi" && hiddenInMulti)) &&
    typeof window.ewShowTab === "function"
  ) {
    window.ewShowTab("dashboard");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  // The roommate list is also used by add.js (same request is shared).
  api
    .swr("getRoommates", {}, (data) => ewApplyRoommates(data))
    .catch(() => {});

  ewOnMode((mode) => {
    if (mode === "solo" && !ewData.list) {
      ewData.load().catch(() => {});
    }
    setTimeout(ewFixHiddenTab, 0);
  });
});

// ------------------------------------------------------------
// 7. BUDGET + CATEGORY LIMITS  (saved in this browser only)
// ------------------------------------------------------------
const EW_BUDGET_KEY = "ew_budget_v1";

function ewGetBudget() {
  try {
    const obj = JSON.parse(localStorage.getItem(EW_BUDGET_KEY));
    return {
      monthly: safeNumber(obj && obj.monthly),
      limits: obj && typeof obj.limits === "object" && obj.limits ? obj.limits : {}
    };
  } catch (e) {
    return { monthly: 0, limits: {} };
  }
}

function ewSetBudget(budget) {
  try {
    localStorage.setItem(EW_BUDGET_KEY, JSON.stringify(budget));
    return true;
  } catch (e) {
    return false;
  }
}

// ------------------------------------------------------------
// 8. SMALL TOGGLE BUTTONS  (Cash | UPI, Diya | Wapas ...)
// ------------------------------------------------------------
function ewSeg(element, initialValue, onChange) {
  function set(value, fire) {
    element.dataset.value = value;

    element.querySelectorAll(".seg-btn").forEach((button) => {
      button.classList.toggle("active", button.dataset.v === value);
    });

    if (fire && onChange) onChange(value);
  }

  element.addEventListener("click", (event) => {
    const button = event.target.closest(".seg-btn");
    if (!button) return;
    set(button.dataset.v, true);
  });

  set(initialValue, false);

  return {
    get: () => element.dataset.value,
    set: (value) => set(value, false)
  };
}

// ------------------------------------------------------------
// 9. CSV BACKUP
// ------------------------------------------------------------
function ewCsvCell(value, isText) {
  let text = String(value == null ? "" : value);

  // Stop spreadsheets from running text like "=1+1" as a formula.
  if (isText && /^[=+\-@\t\r]/.test(text)) text = "'" + text;

  return '"' + text.replace(/"/g, '""') + '"';
}

async function ewExportCsv(button) {
  setButtonLoading(button, true, "Preparing...");

  try {
    const list = await ewData.ensure();

    if (!list || list.length === 0) {
      showToast("Export karne ke liye abhi koi data nahi hai.", "warning");
      return;
    }

    const header = [
      "Date", "Item", "Category", "Amount", "Quantity", "Type",
      "Friend", "Payment", "Note", "PaidBy", "Status", "ExpenseID"
    ];

    const typeLabel = { expense: "Expense", udhari: "Udhari diya", return: "Udhari wapas" };

    const rows = list
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => [
        ewCsvCell(r.date, false),
        ewCsvCell(r.item, true),
        ewCsvCell(r.category, true),
        ewCsvCell(r.amount, false),
        ewCsvCell(r.qty || "", false),
        ewCsvCell(typeLabel[r.kind], false),
        ewCsvCell(r.friend, true),
        ewCsvCell(r.pay, false),
        ewCsvCell(r.note, true),
        ewCsvCell(r.paidBy, true),
        ewCsvCell(r.status, false),
        ewCsvCell(r.id, false)
      ].join(","));

    // BOM so Excel shows ₹ and Hindi/Bangla letters correctly.
    const csv = "\uFEFF" + header.map((h) => ewCsvCell(h, false)).join(",") + "\r\n" + rows.join("\r\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "expenses_world_" + getTodayInputDate() + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 2000);

    showToast("✅ " + list.length + " entries ka CSV backup ban gaya.", "success");
  } catch (error) {
    console.error("CSV export failed:", error);
    showToast("CSV nahi ban paya. Internet check karke dobara try karo.", "error");
  } finally {
    setButtonLoading(button, false);
  }
}
