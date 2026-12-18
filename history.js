const historyEls = {
  filterStatus: document.getElementById("filterStatus"),
  filterCategory: document.getElementById("filterCategory"),
  filterStartDate: document.getElementById("filterStartDate"),
  filterEndDate: document.getElementById("filterEndDate"),
  applyFiltersBtn: document.getElementById("applyFiltersBtn"),
  historyList: document.getElementById("historyList"),

  editModal: document.getElementById("editExpenseModal"),
  editExpenseId: document.getElementById("editExpenseId"),
  editDate: document.getElementById("editDate"),
  editPaidBy: document.getElementById("editPaidBy"),
  editItemName: document.getElementById("editItemName"),
  editCategory: document.getElementById("editCategory"),
  editAmount: document.getElementById("editAmount"),
  editQuantity: document.getElementById("editQuantity"),
  editNote: document.getElementById("editNote"),
  editPayMode: document.getElementById("editPayMode"),
  searchInput: document.getElementById("historySearch"),
  summary: document.getElementById("historySummary"),
  exportBtn: document.getElementById("exportCsvBtn"),
  rateTrend: document.getElementById("rateTrend"),
  editCancelBtn: document.getElementById("editCancelBtn"),
  editSaveBtn: document.getElementById("editSaveBtn")
};

let historyCategories = [];
let historyRoommates = [];

let historyLoadedOnce = false;
let historyDirty = false;

const HISTORY_PAGE = 60;      // cards drawn at a time (keeps the page fast)
let historyLimit = HISTORY_PAGE;
let historyRows = [];         // normalized rows from the last load
let searchTimer = null;
let editTagState = { kind: "expense", friend: "" }; // udhari tag kept while editing

function markHistoryDirty() {
  historyDirty = true;
}

function initHistory() {
  if (!historyEls.historyList) {
    return;
  }

  // Buttons work immediately (they used to wait for dropdown data).
  historyEls.applyFiltersBtn.addEventListener("click", function () {
    historyLimit = HISTORY_PAGE;
    loadHistory();
  });

  // Search runs on the already-loaded list: instant, no server call.
  historyEls.searchInput.addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      historyLimit = HISTORY_PAGE;
      applyHistoryView();
    }, 120);
  });

  historyEls.exportBtn.addEventListener("click", function () {
    ewExportCsv(historyEls.exportBtn);
  });

  historyEls.historyList.addEventListener("click", function (event) {
    if (event.target.closest("#historyMoreBtn")) {
      historyLimit += HISTORY_PAGE;
      applyHistoryView();
    }
  });

  historyEls.editCancelBtn.addEventListener("click", closeEditModal);
  historyEls.editSaveBtn.addEventListener("click", saveEditedExpense);

  // The list loads only when the History tab is opened.
  document.addEventListener("ew:tab", function (event) {
    if (event.detail.id !== "history") return;

    if (!historyLoadedOnce || historyDirty) {
      loadHistory();
    }
  });

  loadHistoryMeta();
}

function loadHistoryMeta() {
  // Categories and Roommates load in PARALLEL and are cached.
  const defaults = [{ Name: "Rafiul" }, { Name: "Chetry" }];

  const categoriesPromise = api.swr("getCategories", {}, function (data) {
    historyCategories = Array.isArray(data) ? data : [];
    fillCategoryFilter();
    fillEditDropdowns();
  }).catch(function () {
    historyCategories = [];
  });

  const roommatesPromise = api.swr("getRoommates", {}, function (data) {
    historyRoommates = Array.isArray(data) ? data : [];
    fillEditDropdowns();
  }).catch(function () {
    historyRoommates = defaults;
    fillEditDropdowns();
  });

  return Promise.all([categoriesPromise, roommatesPromise]);
}

function fillCategoryFilter() {
  const previousValue = historyEls.filterCategory.value;
  historyEls.filterCategory.innerHTML = '<option value="">All Categories</option>';

  historyCategories.forEach(function (cat) {
    const name = cat.CategoryName || cat.name;
    if (!name) return;

    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    historyEls.filterCategory.appendChild(opt);
  });

  historyEls.filterCategory.value = previousValue || "";
}

function fillEditDropdowns() {
  const prevPaidBy = historyEls.editPaidBy.value;
  const prevCategory = historyEls.editCategory.value;

  historyEls.editPaidBy.innerHTML = "";
  historyRoommates.forEach(function (p) {
    const name = p.Name || p.UserID;
    if (!name) return;

    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    historyEls.editPaidBy.appendChild(opt);
  });

  historyEls.editCategory.innerHTML = "";
  historyCategories.forEach(function (cat) {
    const name = cat.CategoryName || cat.name;
    if (!name) return;

    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    historyEls.editCategory.appendChild(opt);
  });

  if (prevPaidBy) historyEls.editPaidBy.value = prevPaidBy;
  if (prevCategory) historyEls.editCategory.value = prevCategory;
}

function getFilters() {
  return {
    status: historyEls.filterStatus.value || "All",
    category: historyEls.filterCategory.value || "",
    startDate: historyEls.filterStartDate.value || "",
    endDate: historyEls.filterEndDate.value || ""
  };
}

async function loadHistory() {
  const filters = getFilters();
  const hasCache = api.peek("getExpenses", filters) !== undefined;

  historyDirty = false;
  historyLoadedOnce = true;

  if (!hasCache) {
    historyEls.historyList.innerHTML = '<p class="empty-message">Loading history...</p>';
  }

  try {
    await api.swr("getExpenses", filters, function (expenses) {
      renderHistory(expenses);
    });
  } catch (err) {
    // api.js already showed an error toast.
    historyEls.historyList.innerHTML = '<p class="empty-message">Could not load history.</p>';
  }
}

function renderHistory(expenses) {
  const list = Array.isArray(expenses) ? expenses : [];

  // Newest first (the Sheet may send oldest first).
  historyRows = list
    .map(function (expense, index) {
      const row = ewNormalize(expense);
      row.order = index;
      return row;
    })
    .sort(function (a, b) {
      return b.date.localeCompare(a.date) || b.order - a.order;
    });

  applyHistoryView();
}

function rowMatches(row, terms) {
  const haystack = (
    row.item + " " + row.category + " " + row.note + " " + row.friend + " " +
    ewPayLabel(row.pay) + " " + row.pay + " " + row.amount + " " + row.date
  ).toLowerCase();

  return terms.every(function (term) {
    return haystack.indexOf(term) !== -1;
  });
}

function applyHistoryView() {
  const query = (historyEls.searchInput.value || "").trim().toLowerCase();
  const terms = query ? query.split(/\s+/) : [];
  const rows = terms.length
    ? historyRows.filter(function (row) { return rowMatches(row, terms); })
    : historyRows;

  historyEls.historyList.innerHTML = "";
  historyEls.rateTrend.innerHTML = "";

  if (historyRows.length === 0) {
    historyEls.historyList.innerHTML = '<p class="empty-message">No expenses found.</p>';
    historyEls.summary.textContent = "";
    return;
  }

  if (rows.length === 0) {
    historyEls.historyList.innerHTML =
      '<p class="empty-message">"' + escapeHtml(query) + '" se kuch nahi mila.</p>';
    historyEls.summary.textContent = "0 entries";
    return;
  }

  rows.slice(0, historyLimit).forEach(function (row) {
    historyEls.historyList.appendChild(createExpenseCard(row.raw));
  });

  if (rows.length > historyLimit) {
    const more = document.createElement("button");
    more.id = "historyMoreBtn";
    more.type = "button";
    more.className = "btn btn-secondary";
    more.textContent = "Aur dikhao (" + (rows.length - historyLimit) + " baaki)";
    historyEls.historyList.appendChild(more);
  }

  // Summary line: spending only (udhari is not spending).
  const spent = rows
    .filter(function (row) { return row.kind === "expense"; })
    .reduce(function (sum, row) { return sum + row.amount; }, 0);
  const udhariCount = rows.filter(function (row) { return row.kind !== "expense"; }).length;

  historyEls.summary.textContent =
    rows.length + (rows.length === 1 ? " entry" : " entries") +
    " · kharch " + formatMoney(spent) +
    (udhariCount ? " · 🤝 " + udhariCount + " udhari" : "");

  renderRateTrend(rows, query);
}

// ------------------------------------------------------------
// RATE TREND  (shows when you search an item, e.g. "tel")
// Rate = Amount / Quantity, so write Qty when you buy.
// ------------------------------------------------------------
function detectUnit(rows) {
  const counts = {};

  rows.forEach(function (row) {
    const match = row.note.match(/\b(kgs?|kilo|gms?|grams?|g|ltrs?|litres?|liters?|l|ml|pcs?|pieces?|dozen|dz)\b/i);
    if (!match) return;

    const text = match[1].toLowerCase();
    let unit = text;
    if (/^(kgs?|kilo)$/.test(text)) unit = "kg";
    else if (/^(gms?|grams?|g)$/.test(text)) unit = "g";
    else if (/^(ltrs?|litres?|liters?|l)$/.test(text)) unit = "L";
    else if (/^(pcs?|pieces?)$/.test(text)) unit = "pc";
    else if (/^(dozen|dz)$/.test(text)) unit = "dozen";

    counts[unit] = (counts[unit] || 0) + 1;
  });

  const best = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
  return best || "unit";
}

function sparklineSvg(values) {
  const n = values.length;
  const min = Math.min.apply(null, values);
  const max = Math.max.apply(null, values);
  const span = max - min || 1;

  const points = values.map(function (value, i) {
    const x = 8 + (n === 1 ? 100 : (i * 204) / (n - 1));
    const y = 48 - ((value - min) / span) * 38;
    return x.toFixed(1) + "," + y.toFixed(1);
  });

  const last = points[points.length - 1].split(",");

  return (
    '<svg class="spark" viewBox="0 0 220 56" role="img" aria-label="Rate trend">' +
      '<polyline class="spark-line" points="' + points.join(" ") + '"></polyline>' +
      '<circle class="spark-dot" cx="' + last[0] + '" cy="' + last[1] + '" r="4"></circle>' +
    '</svg>'
  );
}

function renderRateTrend(rows, query) {
  if (!query) return;

  const spend = rows.filter(function (row) {
    return row.kind === "expense" && row.amount > 0 && row.item.trim();
  });

  if (spend.length === 0) return;

  // If the search matches several different items, use the best one.
  const groups = {};
  spend.forEach(function (row) {
    const key = row.item.trim().toLowerCase();
    if (!groups[key]) groups[key] = { name: row.item.trim(), rows: [] };
    groups[key].rows.push(row);
  });

  let best = null;
  Object.keys(groups).forEach(function (key) {
    const g = groups[key];
    g.priced = g.rows.filter(function (row) { return row.qty > 0; });

    if (
      !best ||
      g.priced.length > best.priced.length ||
      (g.priced.length === best.priced.length && g.rows.length > best.rows.length)
    ) {
      best = g;
    }
  });

  const total = best.rows.reduce(function (sum, row) { return sum + row.amount; }, 0);
  const average = total / best.rows.length;

  let html = '<div class="card trend-card">';
  html += '<h3>📈 ' + escapeHtml(best.name) + '</h3>';

  if (best.priced.length === 0) {
    html +=
      '<p class="trend-meta">' + best.rows.length + ' baar liya · kul ' + formatMoney(total) +
      ' · average ' + formatMoney(average) + '</p>' +
      '<p class="soft-note">Rate trend ke liye add karte waqt <b>Qty</b> bhi likho ' +
      '(jaise "tel 180 1 litre" ya "+ Qty / Note").</p></div>';

    historyEls.rateTrend.innerHTML = html;
    return;
  }

  // oldest -> newest, last 8
  const priced = best.priced.slice().sort(function (a, b) {
    return a.date.localeCompare(b.date) || a.order - b.order;
  }).slice(-8);

  const unit = detectUnit(priced);
  const rates = priced.map(function (row) { return row.amount / row.qty; });
  const latest = rates[rates.length - 1];

  function money(value) {
    return formatMoney(Math.round(value * 100) / 100);
  }

  html += '<div class="trend-now"><span class="trend-big">' + money(latest) + ' / ' + escapeHtml(unit) + '</span>';

  if (rates.length >= 2) {
    const previous = rates[rates.length - 2];
    const pct = previous > 0 ? ((latest - previous) / previous) * 100 : 0;

    if (Math.abs(pct) < 0.5) {
      html += '<span class="trend-delta same">pichli baar jaisa</span>';
    } else {
      html +=
        '<span class="trend-delta ' + (pct > 0 ? "up" : "down") + '">' +
        (pct > 0 ? "▲ " : "▼ ") + Math.abs(pct).toFixed(0) + '% (pichli baar ' + money(previous) + ')</span>';
    }

    html += sparklineSvg(rates);
  }

  html +=
    '<p class="trend-meta">' + priced.length + ' entries · sabse kam ' + money(Math.min.apply(null, rates)) +
    ' · sabse zyada ' + money(Math.max.apply(null, rates)) + '</p>';

  html += '<div class="trend-list">';
  priced.slice().reverse().slice(0, 5).forEach(function (row) {
    html +=
      '<div class="list-row"><span class="label">' + escapeHtml(formatDateForDisplay(row.date)) +
      ' · ' + formatMoney(row.amount) + ' ÷ ' + row.qty + '</span><span class="value">' +
      money(row.amount / row.qty) + '</span></div>';
  });
  html += '</div></div>';

  historyEls.rateTrend.innerHTML = html;
}

function createExpenseCard(expense) {
  const row = ewNormalize(expense);

  const card = document.createElement("div");
  card.className = "card expense-item";

  const id = expense.ExpenseID;
  const status = expense.Status || "Active";
  const canEdit = status === "Active";

  const title = escapeHtml(expense.ItemName || "");
  const category = escapeHtml(expense.Category || "Other");
  const amount = formatMoney(expense.Amount || 0);
  const paidBy = escapeHtml(expense.PaidBy || "");
  const date = escapeHtml(formatDateForDisplay(expense.Date));
  const note = escapeHtml(row.note);
  const qty = escapeHtml(expense.Quantity || "");

  let badges = "";
  if (row.kind === "udhari") {
    badges += '<span class="badge badge-udhari">🤝 Udhari' + (row.friend ? " · " + escapeHtml(row.friend) : "") + '</span>';
  } else if (row.kind === "return") {
    badges += '<span class="badge badge-return">↩️ Wapas' + (row.friend ? " · " + escapeHtml(row.friend) : "") + '</span>';
  }
  if (row.pay) {
    badges += '<span class="badge badge-pay">' + ewPayLabel(row.pay) + '</span>';
  }

  card.innerHTML =
    '<div class="expense-top-row">' +
      '<div>' +
        '<strong>' + title + '</strong>' +
        '<div><span class="category-tag">' + category + '</span>' + badges + '</div>' +
      '</div>' +
      '<div class="expense-amount' + (row.kind !== "expense" ? " udhari-amt" : "") + '">' + amount + '</div>' +
    '</div>' +
    '<div class="expense-meta">' + date +
      '<span class="multi-only"> • Paid by ' + paidBy + '</span>' +
      (status !== "Active" ? ' • ' + escapeHtml(status) : '<span class="multi-only"> • Status: Active</span>') +
    '</div>' +
    '<div class="expense-meta">' +
      (qty ? 'Qty: ' + qty + ' ' : '') +
      (note ? 'Note: ' + note : '') +
    '</div>' +
    '<div class="expense-actions">' +
      '<button class="btn btn-secondary edit-btn" type="button">Edit</button>' +
      '<button class="btn btn-danger delete-btn" type="button">Delete</button>' +
    '</div>';

  const editBtn = card.querySelector(".edit-btn");
  const deleteBtn = card.querySelector(".delete-btn");

  if (!canEdit) {
    editBtn.disabled = true;
    deleteBtn.disabled = true;
    editBtn.style.opacity = "0.5";
    deleteBtn.style.opacity = "0.5";
  }

  editBtn.addEventListener("click", function () {
    openEditModal(expense);
  });

  deleteBtn.addEventListener("click", function () {
    deleteExpense(id, card);
  });

  return card;
}

function openEditModal(expense) {
  historyEls.editExpenseId.value = expense.ExpenseID;
  historyEls.editDate.value = dateToInput(expense.Date);
  historyEls.editPaidBy.value = expense.PaidBy || "";
  historyEls.editItemName.value = expense.ItemName || "";
  historyEls.editCategory.value = expense.Category || "Other";
  historyEls.editAmount.value = expense.Amount || "";
  historyEls.editQuantity.value = expense.Quantity || "";

  // Cash/UPI and Udhari tags are shown as a dropdown, not as raw text.
  const parsed = ewParseNote(expense.Note);
  editTagState = { kind: parsed.kind, friend: parsed.friend };
  historyEls.editNote.value = parsed.note;
  historyEls.editPayMode.value = parsed.pay;

  showElement(historyEls.editModal);
}

function closeEditModal() {
  hideElement(historyEls.editModal);
}

function dateToInput(value) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value).slice(0, 10);

  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + day;
}

function afterExpenseChange() {
  api.invalidate(["getSummary", "getExpenses", "getAnalysis"]);

  if (typeof markAnalysisDirty === "function") markAnalysisDirty();
  if (typeof loadDashboard === "function") loadDashboard();
}

async function saveEditedExpense() {
  try {
    const password = await requirePassword();

    setButtonLoading(historyEls.editSaveBtn, true, "Saving...");

    await api.editExpense({
      password: password,
      expenseId: historyEls.editExpenseId.value,
      date: historyEls.editDate.value,
      paidBy: historyEls.editPaidBy.value,
      itemName: historyEls.editItemName.value,
      category: historyEls.editCategory.value,
      amount: historyEls.editAmount.value,
      quantity: historyEls.editQuantity.value,
      note: ewBuildNote({
        kind: editTagState.kind,
        friend: editTagState.friend,
        pay: historyEls.editPayMode.value,
        note: historyEls.editNote.value
      })
    });

    closeEditModal();
    showToast("Expense updated.", "success");

    api.invalidate(["getExpenses"]);
    loadHistory();
    afterExpenseChange();
  } catch (err) {
    console.error("Edit failed:", err);
  } finally {
    setButtonLoading(historyEls.editSaveBtn, false);
  }
}

async function deleteExpense(id, card) {
  if (!confirm("Delete this expense?")) return;

  try {
    const password = await requirePassword();

    // Optimistic: card disappears right away, no waiting for the server.
    if (card) {
      card.style.transition = "opacity 0.2s, transform 0.2s";
      card.style.opacity = "0";
      card.style.transform = "translateX(24px)";
      setTimeout(function () {
        card.style.display = "none";
      }, 200);
    }

    await api.deleteExpense({
      password: password,
      expenseId: id
    });

    showToast("Expense deleted.", "success");

    api.invalidate(["getExpenses"]);
    afterExpenseChange();
  } catch (err) {
    console.error("Delete failed:", err);

    // Put the card back if the delete did not go through.
    if (card) {
      card.style.display = "";
      card.style.opacity = "1";
      card.style.transform = "";
    }
  }
}

document.addEventListener("DOMContentLoaded", initHistory);