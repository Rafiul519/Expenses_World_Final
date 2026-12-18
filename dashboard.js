// ============================================================
// EXPENSE WORLD — dashboard.js
// Clean replacement version
// ============================================================

const dashboardEls = {
  currentActiveBill: document.getElementById("currentActiveBill"),
  lastClearedText: document.getElementById("lastClearedText"),
  personWisePaidList: document.getElementById("personWisePaidList"),
  equalShareAmount: document.getElementById("equalShareAmount"),
  settlementSuggestionList: document.getElementById("settlementSuggestionList"),
  dailyAverage: document.getElementById("dailyAverage"),
  weeklyAverage: document.getElementById("weeklyAverage"),
  monthlyAverage: document.getElementById("monthlyAverage"),
  refreshBtn: document.getElementById("refreshDashboardBtn")
};

function renderLastCleared(clearHistory) {
  if (!dashboardEls.lastClearedText) return;

  if (!Array.isArray(clearHistory) || clearHistory.length === 0) {
    dashboardEls.lastClearedText.textContent = "Last Cleared: Not cleared yet";
    return;
  }

  const sorted = clearHistory.slice().sort(function (a, b) {
    return new Date(b.ClearDate) - new Date(a.ClearDate);
  });

  dashboardEls.lastClearedText.textContent =
    "Last Cleared: " + formatDateForDisplay(sorted[0].ClearDate);
}

function renderPersonWisePaid(personWisePaid) {
  const container = dashboardEls.personWisePaidList;
  if (!container) return;

  container.innerHTML = "";

  if (!personWisePaid || Object.keys(personWisePaid).length === 0) {
    setEmptyMessage(container, "No active expenses yet.");
    return;
  }

  Object.keys(personWisePaid).forEach(function (person) {
    container.appendChild(
      createListRow(person, formatMoney(personWisePaid[person]))
    );
  });
}

function renderSettlementSuggestions(settlements) {
  const container = dashboardEls.settlementSuggestionList;
  if (!container) return;

  container.innerHTML = "";

  if (!Array.isArray(settlements) || settlements.length === 0) {
    setEmptyMessage(container, "All settled up!");
    return;
  }

  settlements.forEach(function (settlement) {
    const fromName = settlement.from || settlement.From || settlement.payFrom || "Unknown";
    const toName = settlement.to || settlement.To || settlement.payTo || "Unknown";
    const amount = settlement.amount || settlement.Amount || settlement.payAmount || 0;

    container.appendChild(
      createListRow(fromName + " → " + toName, formatMoney(amount))
    );
  });
}

function renderAverages(averages) {
  averages = averages || {};

  if (dashboardEls.dailyAverage) {
    dashboardEls.dailyAverage.textContent = formatMoney(averages.daily || 0);
  }

  if (dashboardEls.weeklyAverage) {
    dashboardEls.weeklyAverage.textContent = formatMoney(averages.weekly || 0);
  }

  if (dashboardEls.monthlyAverage) {
    dashboardEls.monthlyAverage.textContent = formatMoney(averages.monthly || 0);
  }
}

function renderDashboard(summary, clearHistory) {
  summary = summary || {};

  const totalActive = summary.totalActive || 0;

  if (dashboardEls.currentActiveBill) {
    animateMoneyCount(dashboardEls.currentActiveBill, totalActive);
  }

  if (dashboardEls.equalShareAmount) {
    dashboardEls.equalShareAmount.textContent = formatMoney(summary.equalShare || 0);
  }

  // Only draw "Last Cleared" once Clear History has really loaded,
  // otherwise it would flash "Not cleared yet" by mistake.
  if (Array.isArray(clearHistory)) {
    renderLastCleared(clearHistory);
  }
  renderPersonWisePaid(summary.personWisePaid || {});
  renderSettlementSuggestions(summary.settlements || []);
  renderAverages(summary.averages || {});

  // Tell the Add Expense screen the latest bill (small chip at the top).
  if (typeof window.updateBillChip === "function") {
    window.updateBillChip(totalActive);
  }
}

function renderDashboardLoading() {
  if (dashboardEls.currentActiveBill) dashboardEls.currentActiveBill.textContent = "...";
  if (dashboardEls.lastClearedText) dashboardEls.lastClearedText.textContent = "Last Cleared: Loading...";
  if (dashboardEls.equalShareAmount) dashboardEls.equalShareAmount.textContent = "...";
  if (dashboardEls.dailyAverage) dashboardEls.dailyAverage.textContent = "...";
  if (dashboardEls.weeklyAverage) dashboardEls.weeklyAverage.textContent = "...";
  if (dashboardEls.monthlyAverage) dashboardEls.monthlyAverage.textContent = "...";

  setEmptyMessage(dashboardEls.personWisePaidList, "Loading paid amounts...");
  setEmptyMessage(dashboardEls.settlementSuggestionList, "Loading settlement...");
}

// ------------------------------------------------------------
// LOAD DASHBOARD
// - Paints the cached copy instantly (if any), then refreshes.
// - Summary and Clear History load IN PARALLEL (was one-by-one).
// - deferHistory: on first page load, Clear History (only needed
//   for the "Last Cleared" text) waits a moment so the important
//   calls get the server first.
// ------------------------------------------------------------
let dashboardLastFetch = 0;

async function loadDashboard(options) {
  options = options || {};

  const state = { summary: null, history: null };

  function paint() {
    if (state.summary) {
      renderDashboard(state.summary, state.history);
    }
  }

  const hasCachedSummary = api.peek("getSummary") !== undefined;

  if (!hasCachedSummary) {
    renderDashboardLoading();
  }

  setButtonLoading(dashboardEls.refreshBtn, true, "Refreshing...");
  dashboardLastFetch = Date.now();

  const summaryPromise = api.swr("getSummary", {}, function (data) {
    state.summary = data;
    paint();
  });

  const startHistory = function () {
    return api.swr("getClearHistory", {}, function (data) {
      state.history = Array.isArray(data) ? data : [];
      paint();
    });
  };

  const historyPromise = options.deferHistory
    ? new Promise(function (resolve) {
        setTimeout(function () {
          startHistory().then(resolve, resolve);
        }, 1500);
      })
    : startHistory();

  const results = await Promise.allSettled([summaryPromise, historyPromise]);

  if (results[0].status === "rejected" && !state.summary) {
    console.error("Dashboard load failed:", results[0].reason);

    if (dashboardEls.currentActiveBill) {
      dashboardEls.currentActiveBill.textContent = formatMoney(0);
    }

    if (dashboardEls.lastClearedText) {
      dashboardEls.lastClearedText.textContent = "Last Cleared: Unable to load";
    }

    setEmptyMessage(dashboardEls.personWisePaidList, "Dashboard data could not be loaded.");
    setEmptyMessage(dashboardEls.settlementSuggestionList, "Check API URL or internet.");
  }

  setButtonLoading(dashboardEls.refreshBtn, false);
}

function initDashboard() {
  if (dashboardEls.refreshBtn) {
    dashboardEls.refreshBtn.addEventListener("click", function () {
      loadDashboard();
    });
  }

  // The shared-room bill is only needed when there is more than one
  // person. In solo mode solo.js shows the dashboard instead
  // (so we save one server call).
  let started = false;

  function startOnce() {
    if (started) return;
    started = true;
    loadDashboard({ deferHistory: true });
  }

  ewOnMode(function (mode) {
    if (mode === "multi") startOnce();
  });

  // First-ever visit: the mode is not known until Roommates load.
  // If that is slow or fails, fall back to the shared dashboard.
  if (!ewMode.known) {
    setTimeout(function () {
      if (!ewMode.known) startOnce();
    }, 4000);
  }

  // When the Dashboard tab opens, refresh if data is older than 20 seconds.
  document.addEventListener("ew:tab", function (event) {
    if (event.detail.id !== "dashboard") return;
    if (ewMode.value === "solo") return;

    if (Date.now() - dashboardLastFetch > 20000) {
      loadDashboard();
    }
  });
}

document.addEventListener("DOMContentLoaded", initDashboard);
