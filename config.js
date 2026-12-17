const APP_CONFIG = {
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbyT9JayTrgqZnCu_0yIV9GhBEb9UNvfNhCFWM7TDziiqCbYwKiOLZ3mIoGXmiN4RqHd/exec",
  CURRENCY_SYMBOL: "₹",
  DRAFT_KEY: "expense_world_unsaved_draft",
  PASSWORD_KEY: "expense_world_password",
  DEFAULT_CATEGORY: "Other"
};

function $(selector) {
  return document.querySelector(selector);
}

function $$(selector) {
  return document.querySelectorAll(selector);
}

function showElement(element) {
  if (!element) return;
  element.classList.remove("hidden");
}

function hideElement(element) {
  if (!element) return;
  element.classList.add("hidden");
}

// ------------------------------------------------------------
// TOAST  (timers are cleared so quick messages don't overlap)
// ------------------------------------------------------------
let toastShowTimer = null;
let toastHideTimer = null;
let toastRemoveTimer = null;

function showToast(message, type = "default") {
  const toast = document.getElementById("toast");
  if (!toast) {
    alert(message);
    return;
  }

  clearTimeout(toastShowTimer);
  clearTimeout(toastHideTimer);
  clearTimeout(toastRemoveTimer);

  toast.textContent = message;
  toast.classList.remove("hidden");

  if (type === "success") toast.style.backgroundColor = "#1F8A70";
  else if (type === "error") toast.style.backgroundColor = "#D6483B";
  else if (type === "warning") toast.style.backgroundColor = "#F2542D";
  else toast.style.backgroundColor = "#1E2A26";

  toastShowTimer = setTimeout(() => toast.classList.add("show"), 10);

  toastHideTimer = setTimeout(() => {
    toast.classList.remove("show");
    toastRemoveTimer = setTimeout(() => toast.classList.add("hidden"), 300);
  }, 3200);
}

function formatMoney(value) {
  const number = Number(value);
  if (Number.isNaN(number) || !Number.isFinite(number)) {
    return APP_CONFIG.CURRENCY_SYMBOL + "0";
  }

  return APP_CONFIG.CURRENCY_SYMBOL + number.toLocaleString("en-IN", {
    maximumFractionDigits: 2
  });
}

function formatDateForDisplay(dateValue) {
  if (!dateValue) return "-";

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return String(dateValue);

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function getTodayInputDate() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function safeNumber(value) {
  const number = Number(value);
  return Number.isNaN(number) || !Number.isFinite(number) ? 0 : number;
}

// Counts from the PREVIOUSLY shown number (not from 0), so cached ->
// fresh updates don't replay the whole animation.
function animateMoneyCount(selectorOrElement, finalValue, duration = 400) {
  const element =
    typeof selectorOrElement === "string"
      ? document.querySelector(selectorOrElement)
      : selectorOrElement;

  if (!element) return;

  const target = safeNumber(finalValue);
  const from = safeNumber(element.dataset.value || 0);
  element.dataset.value = String(target);

  if (from === target) {
    element.textContent = formatMoney(target);
    return;
  }

  const startTime = performance.now();

  function update(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const currentValue = Math.round(from + (target - from) * progress);

    element.textContent = formatMoney(currentValue);

    if (progress < 1) {
      requestAnimationFrame(update);
    } else {
      element.textContent = formatMoney(target);
    }
  }

  requestAnimationFrame(update);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function createListRow(label, value) {
  const row = document.createElement("div");
  row.className = "list-row";

  row.innerHTML = `
    <span class="label">${escapeHtml(label)}</span>
    <span class="value">${escapeHtml(value)}</span>
  `;

  return row;
}

function setEmptyMessage(container, message) {
  if (!container) return;

  container.innerHTML = `
    <p class="empty-message">${escapeHtml(message)}</p>
  `;
}

function setButtonLoading(button, isLoading, loadingText = "Please wait...") {
  if (!button) return;

  if (isLoading) {
    button.dataset.originalText = button.textContent;
    button.textContent = loadingText;
    button.disabled = true;
    button.style.opacity = "0.7";
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
    button.style.opacity = "1";
  }
}

// ============================================================
// SCROLL-TO-TOP BUTTON
// ============================================================
function initScrollTopButton() {
  const scrollBtn = document.getElementById("scrollTopBtn");
  if (!scrollBtn) return;

  let ticking = false;

  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;

    requestAnimationFrame(() => {
      ticking = false;

      if (window.scrollY > 350) {
        scrollBtn.classList.remove("hidden");
        scrollBtn.classList.add("show");
      } else {
        scrollBtn.classList.remove("show");
        scrollBtn.classList.add("hidden");
      }
    });
  }, { passive: true });

  scrollBtn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

document.addEventListener("DOMContentLoaded", initScrollTopButton);

// ============================================================
// CALCULATOR
// ------------------------------------------------------------
// "Use" button sends the result into whichever Amount field
// was focused last (add.js provides window.useCalculatorValue).
// ============================================================
function evaluateCalcExpression(expression) {
  const cleaned = String(expression || "")
    .replace(/(\d+(?:\.\d+)?)%/g, "($1/100)")
    .replace(/\s+/g, "");

  if (!cleaned) return "0";

  // Only digits, operators, dots and brackets are allowed.
  if (!/^[0-9+\-*/().]+$/.test(cleaned)) {
    throw new Error("Invalid expression");
  }

  const result = Function('"use strict"; return (' + cleaned + ")")();

  if (typeof result !== "number" || !Number.isFinite(result)) {
    throw new Error("Invalid result");
  }

  return String(Math.round(result * 100) / 100);
}

function initCalculator() {
  const fab = document.getElementById("calculatorFab");
  const modal = document.getElementById("calculatorModal");
  const closeBtn = document.getElementById("calculatorCloseBtn");
  const display = document.getElementById("calculatorDisplay");
  const useBtn = document.getElementById("calculatorUseBtn");
  const buttons = document.querySelectorAll("[data-calc]");

  if (!fab || !modal || !display) return;

  let expression = "";
  let justEvaluated = false;

  function closeCalc() {
    modal.classList.add("hidden");
  }

  fab.addEventListener("click", () => {
    modal.classList.remove("hidden");
  });

  document.getElementById("calcBarBtn")?.addEventListener("click", () => {
    modal.classList.remove("hidden");
  });

  closeBtn.addEventListener("click", closeCalc);

  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeCalc();
  });

  function evaluateNow() {
    try {
      expression = evaluateCalcExpression(expression);
      display.value = expression;
      justEvaluated = true;
      return true;
    } catch {
      display.value = "Error";
      expression = "";
      justEvaluated = false;
      return false;
    }
  }

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const value = btn.dataset.calc;

      if (value === "C") {
        expression = "";
        justEvaluated = false;
        display.value = "0";
        return;
      }

      if (value === "DEL") {
        expression = expression.slice(0, -1);
        display.value = expression || "0";
        return;
      }

      if (value === "=") {
        evaluateNow();
        return;
      }

      const isOperator = ["+", "-", "*", "/", "%"].includes(value);

      // Typing a number after "=" starts a fresh calculation.
      if (justEvaluated && !isOperator) {
        expression = "";
      }
      justEvaluated = false;

      expression += value;
      display.value = expression;
    });
  });

  useBtn?.addEventListener("click", () => {
    if (!expression) {
      showToast("Pehle kuch calculate karo.", "warning");
      return;
    }

    if (!evaluateNow()) return;

    const sent =
      typeof window.useCalculatorValue === "function" &&
      window.useCalculatorValue(expression);

    if (sent) {
      closeCalc();
      expression = "";
      justEvaluated = false;
      display.value = "0";
    } else {
      showToast("Pehle kisi Amount box par tap karo.", "warning");
    }
  });
}

document.addEventListener("DOMContentLoaded", initCalculator);

// ============================================================
// TABS  (one screen at a time — instant, no long scrolling)
// ------------------------------------------------------------
// Fires a "ew:tab" event whenever a tab opens, so each section
// can lazy-load its own data the first time it is visited.
// ============================================================
const EW_DEFAULT_TAB = "addExpense";

function initQuickTabs() {
  const tabs = document.querySelectorAll(".quick-tabs button");
  const sections = document.querySelectorAll("main > section");
  const validIds = Array.from(sections).map((s) => s.id);

  function showTab(id, updateHash) {
    if (!validIds.includes(id)) id = EW_DEFAULT_TAB;

    sections.forEach((section) => {
      section.classList.toggle("active", section.id === id);
    });

    tabs.forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.target === id);
    });

    // CSS uses this (e.g. calculator button moves into the Add bar)
    document.body.dataset.tab = id;

    if (updateHash) {
      try {
        history.replaceState(null, "", "#" + id);
      } catch (e) {
        // ignore
      }
    }

    window.scrollTo({ top: 0 });

    document.dispatchEvent(new CustomEvent("ew:tab", { detail: { id } }));
  }

  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      showTab(btn.dataset.target, true);
    });
  });

  window.ewShowTab = (id) => showTab(id, true);

  const startId = (location.hash || "").replace("#", "") || EW_DEFAULT_TAB;
  document.body.dataset.tab = EW_DEFAULT_TAB; // correct before JS finishes

  // Run after every other file has registered its own listeners.
  setTimeout(() => showTab(startId, false), 0);
}

document.addEventListener("DOMContentLoaded", initQuickTabs);
