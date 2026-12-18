// ============================================================
// EXPENSE WORLD — add.js  (v2: fast + friendly)
// ------------------------------------------------------------
// WHAT'S NEW
//  1. Quick add: type "mash 250, anda 60 x 12" -> rows are made for you.
//  2. Compact rows (Name + Amount). Qty/Note hidden behind "+ Qty / Note".
//  3. Enter key flow: Name -> Amount -> next row.
//  4. One-tap chips for items you buy often.
//  5. Sticky bottom bar with live total + Save.
//  6. INSTANT save: form clears at once, upload happens in the
//     background (queue). Offline? It waits and syncs later.
//  7. Date / Paid By collapsed into one line; remembers last person.
//  8. Category auto-detect no longer overwrites a manual choice.
//
// Depends on: config.js, api.js, auth.js
// ============================================================

// ============================================================
// 1. DOM ELEMENTS
// ============================================================

const addEls = {
  expenseDate: document.getElementById("expenseDate"),
  paidBySelect: document.getElementById("paidBySelect"),
  itemRowsContainer: document.getElementById("itemRowsContainer"),
  itemRowTemplate: document.getElementById("itemRowTemplate"),
  itemNameSuggestions: document.getElementById("itemNameSuggestions"),
  addAnotherBtn: document.getElementById("addAnotherItemBtn"),
  saveBtn: document.getElementById("saveExpensesBtn"),
  draftMessage: document.getElementById("draftMessage"),
  syncLaterBtn: document.getElementById("syncLaterBtn"),

  ctxToggle: document.getElementById("ctxToggle"),
  ctxSummary: document.getElementById("ctxSummary"),
  ctxFields: document.getElementById("ctxFields"),

  quickInput: document.getElementById("quickAddInput"),
  quickBtn: document.getElementById("quickAddBtn"),
  chips: document.getElementById("frequentChips"),

  barTotal: document.getElementById("addBarTotal"),
  barCount: document.getElementById("addBarCount"),
  billChip: document.getElementById("billChip"),
  payModeSeg: document.getElementById("payModeSeg"),
  section: document.getElementById("addExpense")
};

// ============================================================
// 2. LOCAL STATE
// ============================================================

let addCategories = [];
let addRoommates = [];
let aliasIndex = [];
let lastAmountInput = null;
let knownBill = null; // last bill amount known from the server

let payControl = null;      // Cash | UPI toggle
let monthSpent = null;      // solo mode: this month's spending (udhari not included)
let monthBudget = 0;        // solo mode: monthly budget, if set

const LAST_PAY_KEY = "ew_last_pay";
const FREQ_KEY = "ew_item_freq_v1";
const LAST_PAIDBY_KEY = "ew_last_paidby";

// ============================================================
// 3. DEFAULT CATEGORY SEED
// ------------------------------------------------------------
// Fallback + instant start. The Google Sheet "Categories" tab
// overrides this as soon as it loads.
// ============================================================

const DEFAULT_CATEGORY_ALIASES = [
  { CategoryName: "Fish", Aliases: "fish, mash, mas, mach, machh", TrackSeparately: true },
  { CategoryName: "Chicken", Aliases: "chicken, boiler, boilar, bhol" },
  { CategoryName: "Mirchi", Aliases: "mirchi, mirsi, moris, maris, morcha" },
  { CategoryName: "Lemon", Aliases: "lemon, nebu, nimo, nemo" },
  { CategoryName: "Soybean", Aliases: "soybean, soyabin, suabin, sabin" },
  {
    CategoryName: "Vegetables",
    Aliases: "alu, allu, piyaj, tomato, tometo, begun, bagun, khira, jika, jinga, lau, potol, vendi"
  },
  { CategoryName: "Oil", Aliases: "oil, tel, anupam oil", TrackSeparately: true },
  { CategoryName: "Egg", Aliases: "egg, anda, onda", TrackSeparately: true },
  { CategoryName: "Rice", Aliases: "rice, chawal, rich", TrackSeparately: true },
  { CategoryName: "Gas", Aliases: "gas, ges" },
  { CategoryName: "Transport", Aliases: "car, gari, auto, vara, bhara" },
  { CategoryName: "Household", Aliases: "sabun, brush, brash, vim, agarbati, jharu" },
  { CategoryName: "Other", Aliases: "" }
];

// ============================================================
// 4. SMALL HELPERS
// ============================================================

function categoryNameOf(category) {
  return category.CategoryName || category.categoryName || category.name || "";
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function capitalizeFirst(text) {
  const value = String(text || "").trim();
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
}

function getRows() {
  return Array.from(addEls.itemRowsContainer.querySelectorAll(".item-row"));
}

function rowIsEmpty(row) {
  return (
    !row.querySelector(".item-name-input").value.trim() &&
    !row.querySelector(".item-amount-input").value
  );
}

function rowIsFilled(row) {
  return (
    row.querySelector(".item-name-input").value.trim() &&
    safeNumber(row.querySelector(".item-amount-input").value) > 0
  );
}

function focusSoon(element) {
  if (!element) return;
  setTimeout(() => element.focus(), 30);
}

// ============================================================
// 5. ITEM FREQUENCY MEMORY  (chips + suggestions)
// ============================================================

function loadFreq() {
  try {
    return JSON.parse(localStorage.getItem(FREQ_KEY)) || {};
  } catch (e) {
    return {};
  }
}

function saveFreq(freq) {
  try {
    const entries = Object.entries(freq)
      .sort((a, b) => (b[1].count || 0) - (a[1].count || 0))
      .slice(0, 80);

    localStorage.setItem(FREQ_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch (e) {
    // ignore
  }
}

function bumpFrequencies(items) {
  const freq = loadFreq();

  items.forEach((item) => {
    const key = String(item.itemName || "").trim().toLowerCase();
    if (!key) return;

    const entry = freq[key] || { name: item.itemName, count: 0 };
    entry.count = (entry.count || 0) + 1;
    entry.category = item.category;
    entry.last = item.amount;
    entry.t = Date.now();

    freq[key] = entry;
  });

  saveFreq(freq);
  renderChips();
  refreshDatalist();
}

function topFrequentItems(limit) {
  return Object.values(loadFreq())
    .sort((a, b) => (b.count || 0) - (a.count || 0) || (b.t || 0) - (a.t || 0))
    .slice(0, limit);
}

function renderChips() {
  if (!addEls.chips) return;

  const chips = topFrequentItems(8).map((entry) => ({
    name: capitalizeFirst(entry.name),
    hint: entry.last
  }));

  // Not enough history yet? Fill with category names.
  if (chips.length < 6) {
    const have = new Set(chips.map((c) => c.name.toLowerCase()));

    addCategories.forEach((category) => {
      const name = categoryNameOf(category);
      if (!name || name === "Other" || have.has(name.toLowerCase())) return;
      if (chips.length >= 8) return;

      chips.push({ name, hint: "" });
      have.add(name.toLowerCase());
    });
  }

  addEls.chips.innerHTML = "";

  chips.forEach((chip) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.dataset.name = chip.name;
    if (chip.hint) button.dataset.hint = chip.hint;
    button.textContent = chip.name;
    addEls.chips.appendChild(button);
  });
}

function refreshDatalist() {
  if (!addEls.itemNameSuggestions) return;

  const names = new Set();

  Object.values(loadFreq()).forEach((entry) => names.add(entry.name));
  addCategories.forEach((category) => {
    const name = categoryNameOf(category);
    if (name && name !== "Other") names.add(name);
  });

  addEls.itemNameSuggestions.innerHTML = "";

  names.forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    addEls.itemNameSuggestions.appendChild(option);
  });
}

// ============================================================
// 6. CATEGORY DETECTION
// ------------------------------------------------------------
// 1) exact name you used before (remembers manual choices)
// 2) alias match at the START of a word ("eggs" -> "egg",
//    but "enriched" no longer matches "rich")
// ============================================================

function buildAliasIndex() {
  aliasIndex = addCategories
    .map((category) => {
      const aliases = String(category.Aliases || category.aliases || "")
        .split(",")
        .map((alias) => alias.trim().toLowerCase())
        .filter(Boolean)
        .map((alias) => new RegExp("(^|[^a-z0-9])" + escapeRegExp(alias)));

      return { name: categoryNameOf(category), aliases };
    })
    .filter((entry) => entry.name);
}

function detectCategory(itemName) {
  const text = String(itemName || "").toLowerCase().trim();

  if (!text) return APP_CONFIG.DEFAULT_CATEGORY;

  const remembered = loadFreq()[text];
  if (remembered && remembered.category) return remembered.category;

  for (const entry of aliasIndex) {
    if (entry.aliases.some((regex) => regex.test(text))) {
      return entry.name;
    }
  }

  return APP_CONFIG.DEFAULT_CATEGORY;
}

// ============================================================
// 7. QUICK-ADD PARSER
// ------------------------------------------------------------
//   "mash 250"              -> Mash, 250
//   "anda 60 x 12"          -> Anda, 60, qty 12
//   "rice 2kg 120"          -> Rice, 120, qty 2, note "kg"
//   "alu 40+20"             -> Alu, 60
//   "mash 250, tel 180"     -> two items
// ============================================================

const QTY_UNITS =
  "kgs?|gms?|grams?|g|ltrs?|litres?|liters?|l|ml|pcs?|pieces?|dozen|dz|packets?|pkts?";

function parseQuickLine(line) {
  let text = String(line || "").trim();
  if (!text) return null;

  text = text
    .replace(/₹|\/-|\brs\.?(?=\s|\d|$)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  let quantity = "";
  let note = "";

  // qty as "x 12"
  const xMatch = text.match(/(?:^|\s)[x×]\s*(\d+(?:\.\d+)?)(?=\s|$)/i);
  if (xMatch) {
    quantity = xMatch[1];
    text = text.replace(xMatch[0], " ");
  } else {
    // qty with a unit: "2kg", "1 litre"
    const unitMatch = text.match(
      new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + QTY_UNITS + ")(?=\\s|$)", "i")
    );

    if (unitMatch) {
      quantity = unitMatch[1];
      note = unitMatch[2].toLowerCase();
      text = text.replace(unitMatch[0], " ");
    }
  }

  text = text.replace(/\s+/g, " ").trim();

  // amount = LAST number (supports 40+20)
  const amountRegex = /\d+(?:\.\d+)?(?:\s*\+\s*\d+(?:\.\d+)?)*/g;
  const matches = text.match(amountRegex);

  if (!matches) {
    return { error: "amount nahi mila", raw: line.trim() };
  }

  const amountText = matches[matches.length - 1];
  const amount = amountText
    .split("+")
    .reduce((sum, part) => sum + safeNumber(part), 0);

  const index = text.lastIndexOf(amountText);
  const name = (text.slice(0, index) + " " + text.slice(index + amountText.length))
    .replace(/[-:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!name) {
    return { error: "item ka naam nahi mila", raw: line.trim() };
  }

  if (!(amount > 0)) {
    return { error: "amount 0 se zyada likho", raw: line.trim() };
  }

  return {
    itemName: capitalizeFirst(name),
    amount: Math.round(amount * 100) / 100,
    quantity,
    note
  };
}

function parseQuickInput(input) {
  const cleaned = String(input || "")
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1") // 1,200 -> 1200
    .trim();

  return cleaned
    .split(/[,;\n]+/)
    .map((part) => parseQuickLine(part))
    .filter(Boolean);
}

function handleQuickAdd() {
  const raw = addEls.quickInput.value;
  if (!raw.trim()) return;

  const results = parseQuickInput(raw);
  const good = results.filter((r) => !r.error);
  const bad = results.filter((r) => r.error);

  good.forEach((item) => {
    fillOrAddRow({
      itemName: item.itemName,
      amount: item.amount,
      quantity: item.quantity,
      note: item.note
    });
  });

  if (bad.length > 0) {
    showToast(
      `"${bad[0].raw}" — ${bad[0].error}. Aise likho: mash 250`,
      "warning"
    );
    // keep only the part that failed so it can be fixed
    addEls.quickInput.value = bad.map((b) => b.raw).join(", ");
  } else {
    addEls.quickInput.value = "";
  }

  if (good.length > 0) {
    updateAddBar();
  }

  addEls.quickInput.focus();
}

// ============================================================
// 8. LOAD STARTUP DATA  (cached -> instant, then refreshed)
// ============================================================

function loadAddFormData() {
  const roommatesPromise = api
    .swr("getRoommates", {}, (data) => {
      addRoommates = Array.isArray(data) ? data : [];
      renderPaidByDropdown();
    })
    .catch((error) => {
      console.warn("Using fallback roommates:", error);

      addRoommates = [
        { UserID: "Rafiul", Name: "Rafiul", Active: true },
        { UserID: "Chetry", Name: "Chetry", Active: true }
      ];
      renderPaidByDropdown();
    });

  const categoriesPromise = api
    .swr("getCategories", {}, (data) => {
      addCategories =
        Array.isArray(data) && data.length > 0 ? data : DEFAULT_CATEGORY_ALIASES;

      buildAliasIndex();
      renderCategoryDropdowns();
      renderChips();
      refreshDatalist();
    })
    .catch((error) => {
      console.warn("Using default categories:", error);
    });

  return Promise.all([roommatesPromise, categoriesPromise]);
}

// ============================================================
// 9. PAID BY DROPDOWN  (remembers the last person)
// ============================================================

function renderPaidByDropdown() {
  if (!addEls.paidBySelect) return;

  const previous = addEls.paidBySelect.value;
  let remembered = "";

  try {
    remembered = localStorage.getItem(LAST_PAIDBY_KEY) || "";
  } catch (e) {
    remembered = "";
  }

  addEls.paidBySelect.innerHTML = "";

  const activeRoommates = addRoommates.filter((person) => {
    return person.Active === true || String(person.Active).toLowerCase() === "true";
  });

  activeRoommates.forEach((person) => {
    const option = document.createElement("option");
    option.value = person.Name || person.UserID;
    option.textContent = person.Name || person.UserID;
    addEls.paidBySelect.appendChild(option);
  });

  const options = Array.from(addEls.paidBySelect.options).map((o) => o.value);
  const wanted = [previous, remembered].find((value) => value && options.includes(value));

  if (wanted) addEls.paidBySelect.value = wanted;

  updateCtxSummary();
}

// ============================================================
// 10. CATEGORY DROPDOWNS
// ============================================================

function fillCategorySelect(selectElement, selectedCategory = "") {
  if (!selectElement) return;

  selectElement.innerHTML = "";

  addCategories.forEach((category) => {
    const name = categoryNameOf(category);
    if (!name) return;

    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    selectElement.appendChild(option);
  });

  if (![...selectElement.options].some((opt) => opt.value === "Other")) {
    const option = document.createElement("option");
    option.value = "Other";
    option.textContent = "Other";
    selectElement.appendChild(option);
  }

  const wanted = selectedCategory || "Other";
  if ([...selectElement.options].some((opt) => opt.value === wanted)) {
    selectElement.value = wanted;
  }
}

function renderCategoryDropdowns() {
  getRows().forEach((row) => {
    const select = row.querySelector(".item-category-select");
    fillCategorySelect(select, select.value || "Other");
  });
}

// ============================================================
// 11. ITEM ROWS
// ============================================================

function applyCategoryDetection(row) {
  const nameInput = row.querySelector(".item-name-input");
  const select = row.querySelector(".item-category-select");
  const autoTag = row.querySelector(".auto-tag");

  // The user picked a category by hand -> never overwrite it.
  if (select.dataset.manual === "1") return;

  const detected = detectCategory(nameInput.value);

  if ([...select.options].some((opt) => opt.value === detected)) {
    select.value = detected;
  }

  const isAuto =
    nameInput.value.trim() && detected !== APP_CONFIG.DEFAULT_CATEGORY;

  autoTag.classList.toggle("hidden", !isAuto);
}

function addItemRow(data = {}) {
  if (!addEls.itemRowTemplate || !addEls.itemRowsContainer) return null;

  const fragment = addEls.itemRowTemplate.content.cloneNode(true);
  const row = fragment.querySelector(".item-row");

  const nameInput = row.querySelector(".item-name-input");
  const amountInput = row.querySelector(".item-amount-input");
  const categorySelect = row.querySelector(".item-category-select");
  const quantityInput = row.querySelector(".item-quantity-input");
  const noteInput = row.querySelector(".item-note-input");

  fillCategorySelect(categorySelect, data.category || "Other");

  nameInput.value = data.itemName || "";
  amountInput.value = data.amount || "";
  quantityInput.value = data.quantity || "";
  noteInput.value = data.note || "";

  if (data.category) {
    categorySelect.dataset.manual = "1";
  } else if (data.itemName) {
    applyCategoryDetection(row);
  }

  // quantity/note filled? show that part
  if (data.quantity || data.note) {
    row.querySelector(".item-more").classList.remove("hidden");
    row.querySelector(".more-toggle").textContent = "− Qty / Note";
  }

  addEls.itemRowsContainer.appendChild(row);
  return row;
}

// Fill the first empty row, otherwise add a new one.
function fillOrAddRow(data) {
  const emptyRow = getRows().find(rowIsEmpty);

  if (!emptyRow) {
    return addItemRow(data);
  }

  emptyRow.querySelector(".item-name-input").value = data.itemName || "";
  emptyRow.querySelector(".item-amount-input").value = data.amount || "";
  emptyRow.querySelector(".item-quantity-input").value = data.quantity || "";
  emptyRow.querySelector(".item-note-input").value = data.note || "";

  if (data.quantity || data.note) {
    emptyRow.querySelector(".item-more").classList.remove("hidden");
    emptyRow.querySelector(".more-toggle").textContent = "− Qty / Note";
  }

  applyCategoryDetection(emptyRow);
  return emptyRow;
}

function removeRow(row) {
  const rows = getRows();

  // Last row: just clear it instead of showing an error.
  if (rows.length <= 1) {
    row.querySelector(".item-name-input").value = "";
    row.querySelector(".item-amount-input").value = "";
    row.querySelector(".item-quantity-input").value = "";
    row.querySelector(".item-note-input").value = "";

    const select = row.querySelector(".item-category-select");
    select.dataset.manual = "";
    select.value = "Other";
    row.querySelector(".auto-tag").classList.add("hidden");

    updateAddBar();
    return;
  }

  row.remove();
  updateAddBar();
}

// ============================================================
// 12. LIVE TOTAL BAR + BILL CHIP
// ============================================================

function collectItems() {
  return getRows()
    .map((row) => ({
      itemName: row.querySelector(".item-name-input").value.trim(),
      amount: safeNumber(row.querySelector(".item-amount-input").value),
      category: row.querySelector(".item-category-select").value,
      quantity: row.querySelector(".item-quantity-input").value,
      note: row.querySelector(".item-note-input").value.trim()
    }))
    .filter((item) => item.itemName && item.amount > 0);
}

function updateAddBar() {
  const items = collectItems();
  const total = items.reduce((sum, item) => sum + item.amount, 0);

  if (addEls.barTotal) addEls.barTotal.textContent = formatMoney(total);
  if (addEls.barCount) {
    addEls.barCount.textContent = items.length + (items.length === 1 ? " item" : " items");
  }
  if (addEls.saveBtn) addEls.saveBtn.disabled = items.length === 0;
}

function pendingTotal(monthOnly) {
  const thisMonth = ewMonthKey();

  return getQueue().reduce((sum, job) => {
    if (monthOnly && String(job.date || "").slice(0, 7) !== thisMonth) return sum;

    return (
      sum +
      (job.items || []).reduce((s, item) => s + safeNumber(item.amount), 0)
    );
  }, 0);
}

function refreshBillChip(bump) {
  if (!addEls.billChip) return;

  if (document.body.dataset.mode === "solo") {
    // Solo: show THIS MONTH's spending (udhari is never included).
    if (monthSpent === null) {
      addEls.billChip.textContent = "";
      return;
    }

    addEls.billChip.textContent =
      "Is mahine: " + formatMoney(monthSpent + pendingTotal(true)) +
      (monthBudget > 0 ? " / " + formatMoney(monthBudget) : "");
    addEls.billChip.title = "Is mahine ka kharch (udhari alag hai)";
  } else {
    if (knownBill === null) return;

    addEls.billChip.textContent = "Bill: " + formatMoney(knownBill + pendingTotal(false));
    addEls.billChip.title = "Current active bill";
  }

  if (bump) {
    addEls.billChip.classList.remove("bump");
    void addEls.billChip.offsetWidth; // restart animation
    addEls.billChip.classList.add("bump");
  }
}

// dashboard.js calls this whenever it gets the latest shared bill.
window.updateBillChip = function (totalActive) {
  knownBill = safeNumber(totalActive);
  refreshBillChip(false);
};

// solo.js calls this with this month's spending + budget.
window.setMonthChip = function (spent, budget) {
  monthSpent = safeNumber(spent);
  monthBudget = safeNumber(budget);
  refreshBillChip(false);
};

// ============================================================
// 13. DATE / PAID BY SUMMARY LINE
// ============================================================

function updateCtxSummary() {
  if (!addEls.ctxSummary) return;

  const dateValue = addEls.expenseDate.value;
  const today = getTodayInputDate();

  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday =
    yesterdayDate.getFullYear() +
    "-" +
    String(yesterdayDate.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(yesterdayDate.getDate()).padStart(2, "0");

  let dateLabel = "Date chuno";
  if (dateValue === today) dateLabel = "Aaj";
  else if (dateValue === yesterday) dateLabel = "Kal";
  else if (dateValue) dateLabel = formatDateForDisplay(dateValue);

  const person = addEls.paidBySelect.value || "…";

  const isSolo = document.body.dataset.mode === "solo";

  addEls.ctxSummary.textContent =
    "📅 " + dateLabel + (isSolo ? "" : "  ·  👤 " + person);
}

// ============================================================
// 14. SAVE QUEUE  (instant UI, upload in background)
// ------------------------------------------------------------
// Stored in localStorage under APP_CONFIG.DRAFT_KEY so nothing
// is lost if the tab closes or internet drops.
// ============================================================

function getQueue() {
  try {
    const raw = localStorage.getItem(APP_CONFIG.DRAFT_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);

    if (Array.isArray(parsed)) return parsed;

    // Old single-draft format from v1
    if (parsed && Array.isArray(parsed.items)) {
      return [{ id: "legacy-" + Date.now(), ...parsed }];
    }
  } catch (e) {
    // fall through
  }

  localStorage.removeItem(APP_CONFIG.DRAFT_KEY);
  return [];
}

function setQueue(queue) {
  try {
    if (queue.length === 0) {
      localStorage.removeItem(APP_CONFIG.DRAFT_KEY);
    } else {
      localStorage.setItem(APP_CONFIG.DRAFT_KEY, JSON.stringify(queue));
    }
  } catch (e) {
    console.warn("Could not store pending queue:", e);
  }
}

function updateQueueUI() {
  const count = getQueue().length;

  // While an upload is running, don't scare the user with a warning.
  if (count > 0 && !flushing) {
    addEls.draftMessage.textContent =
      count + (count === 1 ? " entry" : " entries") +
      " abhi sync nahi hui (phone me safe hai).";
    showElement(addEls.draftMessage);
    showElement(addEls.syncLaterBtn);
  } else {
    hideElement(addEls.draftMessage);
    hideElement(addEls.syncLaterBtn);
  }

  refreshBillChip(false);
}

let flushing = false;

async function flushQueue(manual) {
  if (flushing) return;
  flushing = true;

  let savedCount = 0;
  let savedTotal = 0;

  try {
    let queue = getQueue();

    while (queue.length > 0) {
      const job = queue[0];

      try {
        const password = await requirePassword();

        await api.addExpenseBatch({
          date: job.date,
          paidBy: job.paidBy,
          items: job.items,
          password
        });

        const jobTotal = (job.items || []).reduce(
          (sum, item) => sum + safeNumber(item.amount),
          0
        );

        savedCount += (job.items || []).length;
        savedTotal += jobTotal;

        queue = getQueue().filter((entry) => entry.id !== job.id);
        setQueue(queue);

        if (knownBill !== null) knownBill += jobTotal;

        if (monthSpent !== null && String(job.date || "").slice(0, 7) === ewMonthKey()) {
          monthSpent += jobTotal;
        }
        updateQueueUI();
      } catch (error) {
        console.error("Background save failed:", error);

        if (error && error.isOffline) {
          showToast("Offline: entry phone me safe hai, net aate hi sync hogi.", "warning");
        } else if (/password/i.test(String(error && error.message))) {
          clearSessionPassword();
          showToast("Password dobara daalna padega. 'Sync Later' dabao.", "warning");
        } else {
          showToast("Save nahi hua, entry safe hai. 'Sync Later' se dobara try karo.", "error");
        }

        break;
      }
    }
  } finally {
    flushing = false;
    updateQueueUI();
  }

  if (savedCount > 0) {
    api.invalidate(["getSummary", "getExpenses", "getAnalysis"]);

    if (typeof markHistoryDirty === "function") markHistoryDirty();
    if (typeof markAnalysisDirty === "function") markAnalysisDirty();
    if (typeof loadDashboard === "function") loadDashboard();

    showToast(
      "✅ " + savedCount + (savedCount === 1 ? " item" : " items") +
        " · " + formatMoney(savedTotal) + " saved",
      "success"
    );

    refreshBillChip(true);
  } else if (manual && getQueue().length === 0) {
    showToast("Kuch sync karne ko nahi hai.", "warning");
  }
}

// ============================================================
// 15. SAVE BUTTON
// ============================================================

function validateExpenseData(data) {
  if (!data.date) {
    showToast("Date chuno.", "warning");
    return false;
  }

  if (!data.paidBy) {
    showToast("Paid By abhi load ho raha hai, ek second ruko.", "warning");
    return false;
  }

  if (data.items.length === 0) {
    showToast("Kam se kam ek item aur amount likho.", "warning");
    return false;
  }

  return true;
}

function resetAddExpenseForm() {
  addEls.itemRowsContainer.innerHTML = "";
  addItemRow();
  addEls.quickInput.value = "";
  lastAmountInput = null;
  updateAddBar();
}

async function handleSaveExpenses() {
  const data = {
    date: addEls.expenseDate.value,
    paidBy: addEls.paidBySelect.value,
    items: collectItems()
  };

  if (!validateExpenseData(data)) return;

  // Cash / UPI goes into the Note as a small tag (hidden in the app).
  const pay = payControl ? payControl.get() : "";

  data.items = data.items.map((item) => ({
    ...item,
    note: ewBuildNote({ pay: pay, note: item.note })
  }));

  // First save of a session asks for the household password once.
  try {
    await requirePassword();
  } catch (error) {
    return; // user cancelled
  }

  try {
    localStorage.setItem(LAST_PAIDBY_KEY, data.paidBy);
  } catch (e) {
    // ignore
  }

  const queue = getQueue();
  queue.push({
    id: "job-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    date: data.date,
    paidBy: data.paidBy,
    items: data.items,
    queuedAt: Date.now()
  });
  setQueue(queue);

  bumpFrequencies(data.items);

  const total = data.items.reduce((sum, item) => sum + item.amount, 0);

  // Start the background upload first (it marks itself as "running"),
  // then update the screen. The form is ready for the next entry at once.
  flushQueue(false);

  resetAddExpenseForm();
  updateQueueUI();
  refreshBillChip(true);

  showToast(
    "💾 " + data.items.length + (data.items.length === 1 ? " item" : " items") +
      " · " + formatMoney(total) + " save ho raha hai…",
    "default"
  );

  addEls.quickInput.focus();
}

// ============================================================
// 16. EVENTS
// ============================================================

function setupRowEvents() {
  const container = addEls.itemRowsContainer;

  container.addEventListener("input", (event) => {
    const target = event.target;

    if (target.classList.contains("item-name-input")) {
      applyCategoryDetection(target.closest(".item-row"));
    }

    updateAddBar();
  });

  container.addEventListener("change", (event) => {
    const target = event.target;

    if (target.classList.contains("item-category-select")) {
      target.dataset.manual = "1";
      target.closest(".item-row").querySelector(".auto-tag").classList.add("hidden");
    }

    updateAddBar();
  });

  container.addEventListener("focusin", (event) => {
    if (event.target.classList.contains("item-amount-input")) {
      lastAmountInput = event.target;
    }
  });

  container.addEventListener("click", (event) => {
    const removeBtn = event.target.closest(".remove-row-btn");
    if (removeBtn) {
      removeRow(removeBtn.closest(".item-row"));
      return;
    }

    const moreBtn = event.target.closest(".more-toggle");
    if (moreBtn) {
      const row = moreBtn.closest(".item-row");
      const more = row.querySelector(".item-more");
      const isHidden = more.classList.toggle("hidden");

      moreBtn.textContent = isHidden ? "+ Qty / Note" : "− Qty / Note";

      if (!isHidden) focusSoon(row.querySelector(".item-quantity-input"));
    }
  });

  // ENTER key flow: Name -> Amount -> next row
  container.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;

    const target = event.target;
    const row = target.closest(".item-row");
    if (!row) return;

    if (target.classList.contains("item-name-input")) {
      event.preventDefault();
      row.querySelector(".item-amount-input").focus();
      return;
    }

    if (target.classList.contains("item-amount-input")) {
      event.preventDefault();

      const nextRow = row.nextElementSibling;

      if (nextRow) {
        nextRow.querySelector(".item-name-input").focus();
      } else if (rowIsFilled(row)) {
        const newRow = addItemRow();
        focusSoon(newRow.querySelector(".item-name-input"));
      } else {
        showToast("Item aur amount likho, phir Enter.", "warning");
      }
    }
  });
}

function setupChipEvents() {
  addEls.chips.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (!chip) return;

    const row =
      getRows().find(rowIsEmpty) || addItemRow();

    const nameInput = row.querySelector(".item-name-input");
    const amountInput = row.querySelector(".item-amount-input");

    nameInput.value = chip.dataset.name;
    amountInput.placeholder = chip.dataset.hint ? "last ₹" + chip.dataset.hint : "₹";

    applyCategoryDetection(row);
    updateAddBar();

    amountInput.focus();
  });
}

function setupContextEvents() {
  addEls.ctxToggle.addEventListener("click", () => {
    addEls.ctxFields.classList.toggle("hidden");
  });

  addEls.expenseDate.addEventListener("change", () => {
    addEls.expenseDate.dataset.touched = "1";
    updateCtxSummary();
  });

  addEls.paidBySelect.addEventListener("change", updateCtxSummary);
}

// The Calculator's "Use" button puts its result in the Amount box.
window.useCalculatorValue = function (value) {
  if (!addEls.section || !addEls.section.classList.contains("active")) {
    return false;
  }

  let target =
    lastAmountInput && document.body.contains(lastAmountInput)
      ? lastAmountInput
      : null;

  if (!target) {
    const rows = getRows();
    const emptyAmountRow = rows.find(
      (row) => !row.querySelector(".item-amount-input").value
    );
    target = (emptyAmountRow || rows[rows.length - 1]).querySelector(".item-amount-input");
  }

  target.value = value;
  target.dispatchEvent(new Event("input", { bubbles: true }));
  lastAmountInput = target;

  showToast("Amount me daal diya: " + formatMoney(value), "success");
  return true;
};

// ============================================================
// 17. INIT
// ------------------------------------------------------------
// The form is drawn IMMEDIATELY (no waiting for the network).
// Roommates/categories fill in from cache, then refresh quietly.
// ============================================================

function initAddExpense() {
  if (!addEls.itemRowsContainer) return;

  addEls.expenseDate.value = getTodayInputDate();

  let savedPay = "CASH";
  try {
    savedPay = localStorage.getItem(LAST_PAY_KEY) === "UPI" ? "UPI" : "CASH";
  } catch (e) {
    savedPay = "CASH";
  }

  payControl = ewSeg(addEls.payModeSeg, savedPay, (value) => {
    try {
      localStorage.setItem(LAST_PAY_KEY, value);
    } catch (e) {
      // ignore
    }
  });

  // Solo <-> shared layout changes what the top line and chip show.
  ewOnMode(() => {
    updateCtxSummary();
    refreshBillChip(false);
  });

  addCategories = DEFAULT_CATEGORY_ALIASES;
  buildAliasIndex();

  addItemRow();
  renderChips();
  refreshDatalist();
  updateCtxSummary();
  updateAddBar();

  setupRowEvents();
  setupChipEvents();
  setupContextEvents();

  addEls.addAnotherBtn?.addEventListener("click", () => {
    const row = addItemRow();
    focusSoon(row.querySelector(".item-name-input"));
  });

  addEls.saveBtn?.addEventListener("click", handleSaveExpenses);

  addEls.quickBtn?.addEventListener("click", handleQuickAdd);
  addEls.quickInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleQuickAdd();
    }
  });

  addEls.syncLaterBtn?.addEventListener("click", async () => {
    setButtonLoading(addEls.syncLaterBtn, true, "Syncing...");
    try {
      await flushQueue(true);
    } finally {
      setButtonLoading(addEls.syncLaterBtn, false);
    }
  });

  // Show last known bill right away (from cache), if we have it.
  const cachedSummary = api.peek("getSummary");
  if (cachedSummary && cachedSummary.totalActive !== undefined) {
    knownBill = safeNumber(cachedSummary.totalActive);
  }

  loadAddFormData();

  // Unsynced entries from last time?
  updateQueueUI();

  if (getQueue().length > 0) {
    showToast("Kuch entries sync hone baaki hain.", "warning");

    // Only auto-sync if the password is already saved (no surprise popup).
    if (getSessionPassword() && navigator.onLine) {
      flushQueue(false);
    }
  }

  // Internet came back -> sync automatically.
  window.addEventListener("online", () => {
    if (getQueue().length > 0 && getSessionPassword()) {
      flushQueue(false);
    }
  });

  // Coming back to the Add tab: keep "today" fresh if date wasn't changed by hand.
  document.addEventListener("ew:tab", (event) => {
    if (event.detail.id !== "addExpense") return;

    if (addEls.expenseDate.dataset.touched !== "1") {
      addEls.expenseDate.value = getTodayInputDate();
      updateCtxSummary();
    }
  });
}

document.addEventListener("DOMContentLoaded", initAddExpense);
