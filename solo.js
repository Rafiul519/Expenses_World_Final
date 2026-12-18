// ============================================================
// EXPENSE WORLD — solo.js
// ------------------------------------------------------------
// The Dashboard for ONE person (shown automatically when only one
// active name is in the Roommates sheet).
//
//   • Month navigator (◀ December 2026 ▶)
//   • Monthly budget + progress + "roz kitna kharch kar sakte ho"
//   • Category limits with warnings
//   • Comparison with last month
//   • Cash / UPI split, top items, 6-month trend
//
// Everything is calculated here in the browser from the expense
// list (data.js). Udhari entries are NEVER counted as spending.
// Budget and limits are saved in this browser (localStorage).
// ============================================================

(function () {
  const root = document.getElementById("soloDashboard");
  if (!root) return;

  root.innerHTML =
    '<div id="soloMain"></div>' +
    '<div id="soloSettings"></div>' +
    '<div id="soloFooter"></div>';

  const mainEl = document.getElementById("soloMain");
  const settingsEl = document.getElementById("soloSettings");
  const footerEl = document.getElementById("soloFooter");

  let selectedMonth = ewMonthKey();
  let settingsOpen = false;

  // ----------------------------------------------------------
  // CALCULATIONS
  // ----------------------------------------------------------
  function statsFor(list, monthKey, uptoDay) {
    const out = {
      total: 0,
      count: 0,
      byCat: {},
      byPay: { CASH: 0, UPI: 0, NONE: 0 },
      items: {}
    };

    list.forEach(function (row) {
      if (row.kind !== "expense" || row.month !== monthKey) return;
      if (uptoDay && Number(row.date.slice(8, 10)) > uptoDay) return;

      out.total += row.amount;
      out.count += 1;
      out.byCat[row.category] = (out.byCat[row.category] || 0) + row.amount;
      out.byPay[row.pay || "NONE"] += row.amount;

      const key = row.item.trim().toLowerCase();
      if (key) {
        const item = out.items[key] || (out.items[key] = { name: row.item.trim(), total: 0, count: 0 });
        item.total += row.amount;
        item.count += 1;
      }
    });

    return out;
  }

  function pctChange(current, base) {
    if (!(base > 0)) return null;
    return ((current - base) / base) * 100;
  }

  function shortMoney(value) {
    if (value >= 100000) return (value / 100000).toFixed(1).replace(/\.0$/, "") + "L";
    if (value >= 1000) return (value / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(Math.round(value));
  }

  function barClass(ratio) {
    if (ratio >= 1) return "over";
    if (ratio >= 0.8) return "warn";
    return "ok";
  }

  function money(value) {
    return formatMoney(Math.round(safeNumber(value) * 100) / 100);
  }

  // ----------------------------------------------------------
  // RENDER: MAIN
  // ----------------------------------------------------------
  function renderMain() {
    const list = ewData.list;

    if (!list) {
      mainEl.innerHTML = '<p class="empty-message">Loading...</p>';
      return;
    }

    const budget = ewGetBudget();
    const thisMonth = ewMonthKey();
    const isCurrent = selectedMonth === thisMonth;
    const today = new Date();
    const todayDay = today.getDate();

    const cur = statsFor(list, selectedMonth, 0);
    const prevKey = ewAddMonths(selectedMonth, -1);
    const prevFull = statsFor(list, prevKey, 0);
    const prevBase = isCurrent ? statsFor(list, prevKey, todayDay) : prevFull;

    // keep the chip on the Add screen in sync (always the REAL current month)
    const realCur = isCurrent ? cur : statsFor(list, thisMonth, 0);
    if (typeof window.setMonthChip === "function") {
      window.setMonthChip(realCur.total, budget.monthly);
    }

    const alerts = [];
    let html = "";

    // ---------- month navigator ----------
    html +=
      '<div class="month-nav">' +
        '<button class="month-btn" type="button" data-action="prev" aria-label="Pichla mahina">◀</button>' +
        '<div class="month-title">' + escapeHtml(ewMonthLabel(selectedMonth)) +
          (isCurrent ? "" : ' <button class="link-btn" type="button" data-action="today">Is mahine par jao</button>') +
        '</div>' +
        '<button class="month-btn" type="button" data-action="next" aria-label="Agla mahina"' +
          (isCurrent ? " disabled" : "") + '>▶</button>' +
      '</div>';

    // ---------- main card + budget ----------
    const daysInMonth = ewDaysInMonth(selectedMonth);
    const elapsedDays = isCurrent ? todayDay : daysInMonth;
    const dailyAvg = elapsedDays > 0 ? cur.total / elapsedDays : 0;

    html += '<div class="card highlight-card">';
    html += '<p class="card-label">' + (isCurrent ? "Is mahine ka kharch" : escapeHtml(ewMonthLabel(selectedMonth, true)) + " ka kharch") + '</p>';
    html += '<p class="card-value">' + money(cur.total) + '</p>';
    html += '<p class="card-sub">' + cur.count + (cur.count === 1 ? " entry" : " entries") +
      (cur.count ? " · roz ka average " + money(dailyAvg) : "") + '</p>';
    html += '</div>';

    html += '<div class="card budget-card">';

    if (budget.monthly > 0) {
      const ratio = cur.total / budget.monthly;
      const left = budget.monthly - cur.total;

      html += '<div class="budget-head"><span>🎯 Budget ' + money(budget.monthly) + '</span>' +
        '<span class="budget-pct ' + barClass(ratio) + '">' + Math.round(ratio * 100) + '%</span></div>';
      html += '<div class="bar"><div class="bar-fill ' + barClass(ratio) + '" style="width:' +
        Math.min(ratio * 100, 100).toFixed(1) + '%"></div></div>';

      if (left >= 0) {
        html += '<p class="budget-line">✅ <b>' + money(left) + '</b> bache hain</p>';
      } else {
        html += '<p class="budget-line bad">⚠️ Budget se <b>' + money(-left) + '</b> zyada gaya</p>';
      }

      if (isCurrent) {
        const daysLeft = daysInMonth - todayDay + 1;

        if (left > 0) {
          html += '<p class="budget-line">📅 Mahine ke <b>' + daysLeft + '</b> din baaki — roz ≈ <b>' +
            money(left / daysLeft) + '</b> tak kharch kar sakte ho</p>';
        }

        if (todayDay >= 3 && cur.total > 0) {
          const projected = (cur.total / todayDay) * daysInMonth;
          const over = projected > budget.monthly;
          html += '<p class="budget-line' + (over ? " bad" : "") + '">📈 Is raftaar se mahine ant tak ≈ <b>' +
            money(projected) + '</b>' + (over ? " (budget se upar)" : "") + '</p>';
        }
      }

      if (ratio >= 1) alerts.push("Monthly budget poora ho gaya");
      else if (ratio >= 0.8) alerts.push("Monthly budget ka " + Math.round(ratio * 100) + "% ho gaya");
    } else {
      html += '<p class="budget-line">🎯 Mahine ka budget set karo — phir yahan dikhega kitna bacha aur roz kitna kharch kar sakte ho.</p>';
      html += '<button class="btn btn-secondary" type="button" data-action="settings">Budget set karo</button>';
    }

    html += '</div>';

    // ---------- category limit alerts ----------
    Object.keys(budget.limits).forEach(function (cat) {
      const limit = safeNumber(budget.limits[cat]);
      if (!(limit > 0)) return;

      const ratio = (cur.byCat[cat] || 0) / limit;
      if (ratio >= 1) alerts.push(cat + " ka limit paar ho gaya");
      else if (ratio >= 0.8) alerts.push(cat + " limit ka " + Math.round(ratio * 100) + "% ho gaya");
    });

    if (alerts.length) {
      html += '<div class="alert-box">' + alerts.map(function (text) {
        return '<div>⚠️ ' + escapeHtml(text) + '</div>';
      }).join("") + '</div>';
    }

    // ---------- compare with last month ----------
    html += '<div class="card"><h3>📊 Pichle mahine se tulna</h3>';

    if (prevFull.count === 0) {
      html += '<p class="soft-note">' + escapeHtml(ewMonthLabel(prevKey)) + ' ka koi data nahi hai.</p>';
    } else {
      const baseLabel = isCurrent
        ? ewMonthLabel(prevKey, true) + " me " + todayDay + " tareekh tak"
        : ewMonthLabel(prevKey);
      const diff = cur.total - prevBase.total;
      const pct = pctChange(cur.total, prevBase.total);

      html += '<div class="list">' +
        '<div class="list-row"><span class="label">' + (isCurrent ? "Ab tak (is mahine)" : escapeHtml(ewMonthLabel(selectedMonth))) +
          '</span><span class="value">' + money(cur.total) + '</span></div>' +
        '<div class="list-row"><span class="label">' + escapeHtml(baseLabel) +
          '</span><span class="value">' + money(prevBase.total) + '</span></div>';

      if (isCurrent) {
        html += '<div class="list-row"><span class="label">Poora ' + escapeHtml(ewMonthLabel(prevKey)) +
          '</span><span class="value">' + money(prevFull.total) + '</span></div>';
      }

      html += '</div>';

      if (Math.abs(diff) < 0.5) {
        html += '<p class="delta same">Bilkul pichle mahine jitna</p>';
      } else if (pct === null) {
        html += '<p class="delta bad">▲ ' + money(diff) + ' zyada (pehle kuch nahi tha)</p>';
      } else if (diff > 0) {
        html += '<p class="delta bad">▲ ' + Math.abs(pct).toFixed(0) + '% zyada · ' + money(diff) + ' upar</p>';
      } else {
        html += '<p class="delta good">▼ ' + Math.abs(pct).toFixed(0) + '% kam · ' + money(-diff) + ' bachaye</p>';
      }
    }

    html += '</div>';

    // ---------- categories ----------
    const catNames = Object.keys(cur.byCat);
    Object.keys(budget.limits).forEach(function (cat) {
      if (safeNumber(budget.limits[cat]) > 0 && catNames.indexOf(cat) === -1) catNames.push(cat);
    });
    catNames.sort(function (a, b) { return (cur.byCat[b] || 0) - (cur.byCat[a] || 0); });

    html += '<div class="card"><h3>🗂️ Category-wise</h3>';

    if (catNames.length === 0) {
      html += '<p class="soft-note">Is mahine koi kharch nahi.</p>';
    }

    catNames.forEach(function (cat) {
      const spent = cur.byCat[cat] || 0;
      const limit = safeNumber(budget.limits[cat]);
      const share = cur.total > 0 ? (spent / cur.total) * 100 : 0;
      const ratio = limit > 0 ? spent / limit : 0;
      const prevSpent = prevBase.byCat[cat] || 0;
      const catPct = pctChange(spent, prevSpent);

      let sub = "";
      if (limit > 0) {
        sub += spent <= limit
          ? "Limit " + money(limit) + " · " + money(limit - spent) + " bache"
          : "Limit " + money(limit) + " · " + money(spent - limit) + " zyada";
      }
      if (catPct !== null && Math.abs(catPct) >= 1) {
        sub += (sub ? " · " : "") + '<span class="' + (catPct > 0 ? "bad" : "good") + '">' +
          (catPct > 0 ? "▲" : "▼") + Math.abs(catPct).toFixed(0) + '% pichle mahine se</span>';
      }

      html +=
        '<div class="cat-row">' +
          '<div class="cat-head"><span class="cat-name">' + escapeHtml(cat) + '</span>' +
            '<span class="cat-amt">' + money(spent) + ' <small>' + Math.round(share) + '%</small></span></div>' +
          '<div class="bar"><div class="bar-fill ' + (limit > 0 ? barClass(ratio) : "ok") + '" style="width:' +
            Math.min(limit > 0 ? ratio * 100 : share, 100).toFixed(1) + '%"></div></div>' +
          (sub ? '<div class="cat-sub">' + sub + '</div>' : '') +
        '</div>';
    });

    html += '</div>';

    // ---------- Cash / UPI ----------
    if (cur.total > 0) {
      const parts = [
        { key: "CASH", label: "💵 Cash", cls: "pay-cash" },
        { key: "UPI", label: "📱 UPI", cls: "pay-upi" },
        { key: "NONE", label: "Tag nahi (purani entries)", cls: "pay-none" }
      ].filter(function (part) { return cur.byPay[part.key] > 0; });

      html += '<div class="card"><h3>💳 Cash vs UPI</h3><div class="stack-bar">' +
        parts.map(function (part) {
          return '<div class="stack-seg ' + part.cls + '" style="width:' +
            ((cur.byPay[part.key] / cur.total) * 100).toFixed(1) + '%"></div>';
        }).join("") + '</div><div class="list">' +
        parts.map(function (part) {
          return '<div class="list-row"><span class="label"><i class="dot ' + part.cls + '"></i>' + part.label +
            '</span><span class="value">' + money(cur.byPay[part.key]) + ' · ' +
            Math.round((cur.byPay[part.key] / cur.total) * 100) + '%</span></div>';
        }).join("") + '</div></div>';
    }

    // ---------- top items ----------
    const topItems = Object.keys(cur.items)
      .map(function (key) { return cur.items[key]; })
      .sort(function (a, b) { return b.total - a.total; })
      .slice(0, 5);

    if (topItems.length) {
      html += '<div class="card"><h3>🏆 Sabse zyada kharch (items)</h3><div class="list">' +
        topItems.map(function (item) {
          return '<div class="list-row"><span class="label">' + escapeHtml(item.name) +
            ' <small>· ' + item.count + ' baar</small></span><span class="value">' + money(item.total) + '</span></div>';
        }).join("") + '</div></div>';
    }

    // ---------- 6-month trend ----------
    const months = [];
    for (let i = 5; i >= 0; i--) months.push(ewAddMonths(selectedMonth, -i));

    const totals = months.map(function (key) { return statsFor(list, key, 0).total; });
    const maxTotal = Math.max.apply(null, totals.concat([1]));

    html += '<div class="card"><h3>📆 Pichle 6 mahine</h3><div class="trend-bars">' +
      months.map(function (key, i) {
        return '<button type="button" class="trend-col' + (key === selectedMonth ? " selected" : "") +
          '" data-action="month" data-month="' + key + '">' +
          '<span class="trend-val">' + (totals[i] > 0 ? shortMoney(totals[i]) : "-") + '</span>' +
          '<span class="trend-bar"><span style="height:' + Math.max((totals[i] / maxTotal) * 100, totals[i] > 0 ? 4 : 0).toFixed(1) + '%"></span></span>' +
          '<span class="trend-lbl">' + escapeHtml(ewMonthLabel(key, true)) + '</span></button>';
      }).join("") + '</div>' +
      (budget.monthly > 0 ? '<p class="soft-note">Budget: ' + money(budget.monthly) + ' / mahina</p>' : "") +
      '</div>';

    // ---------- udhari summary (not part of spending) ----------
    const balances = ewUdhariBalances(list);
    if (balances.length) {
      const owed = balances.reduce(function (sum, b) { return sum + b.balance; }, 0);
      const people = balances.filter(function (b) { return b.balance > 0.5; }).length;

      html += '<div class="card udhari-peek"><div><h3>🤝 Udhari baaki</h3>' +
        '<p class="soft-note">Ye upar ke kharch / budget me count nahi hai.</p></div>' +
        '<button class="btn btn-secondary" type="button" data-action="udhari">' + money(owed) +
        (people ? " · " + people + " dost" : "") + ' ›</button></div>';
    }

    mainEl.innerHTML = html;
  }

  // ----------------------------------------------------------
  // RENDER: SETTINGS (budget + category limits)
  // Drawn separately so typing is never interrupted by data refresh.
  // ----------------------------------------------------------
  function categoryNamesForSettings() {
    const names = [];

    function add(name) {
      if (name && name !== "Other" && names.indexOf(name) === -1) names.push(name);
    }

    const cached = api.peek("getCategories");
    (Array.isArray(cached) ? cached : []).forEach(function (cat) {
      add(cat.CategoryName || cat.categoryName || cat.name);
    });

    (ewData.list || []).forEach(function (row) {
      if (row.kind === "expense") add(row.category);
    });

    Object.keys(ewGetBudget().limits).forEach(add);

    return names.sort(function (a, b) { return a.localeCompare(b); }).concat(["Other"]);
  }

  function renderSettings() {
    if (!settingsOpen) {
      settingsEl.innerHTML =
        '<button class="btn btn-secondary" type="button" data-action="settings">⚙️ Budget &amp; Limits</button>';
      return;
    }

    const budget = ewGetBudget();

    let html =
      '<div class="card settings-card"><h3>⚙️ Budget &amp; Limits</h3>' +
      '<p class="soft-note">Ye sirf is phone/browser me save hota hai.</p>' +
      '<label for="setBudget">Mahine ka budget (₹)</label>' +
      '<input type="number" id="setBudget" inputmode="decimal" min="0" step="1" placeholder="e.g. 15000" value="' +
        (budget.monthly > 0 ? budget.monthly : "") + '" />' +
      '<h4>Category limit (optional)</h4>';

    categoryNamesForSettings().forEach(function (cat) {
      const value = safeNumber(budget.limits[cat]);
      html +=
        '<div class="limit-row"><span>' + escapeHtml(cat) + '</span>' +
        '<input type="number" class="set-limit" inputmode="decimal" min="0" step="1" placeholder="no limit" ' +
        'data-cat="' + escapeHtml(cat) + '" value="' + (value > 0 ? value : "") + '" /></div>';
    });

    html +=
      '<div class="modal-actions">' +
        '<button class="btn btn-secondary" type="button" data-action="cancelSettings">Cancel</button>' +
        '<button class="btn btn-primary" type="button" data-action="saveSettings">Save</button>' +
      '</div></div>';

    settingsEl.innerHTML = html;
  }

  function saveSettings() {
    const monthly = safeNumber(document.getElementById("setBudget").value);
    const limits = {};

    settingsEl.querySelectorAll(".set-limit").forEach(function (input) {
      const value = safeNumber(input.value);
      if (value > 0) limits[input.dataset.cat] = value;
    });

    if (ewSetBudget({ monthly: monthly > 0 ? monthly : 0, limits: limits })) {
      showToast("✅ Budget save ho gaya.", "success");
    } else {
      showToast("Save nahi ho paya (browser storage band hai).", "error");
    }

    settingsOpen = false;
    renderSettings();
    renderMain();
  }

  function renderFooter() {
    footerEl.innerHTML =
      '<button class="btn btn-secondary" type="button" data-action="csv">⬇️ CSV Backup</button>';
  }

  // ----------------------------------------------------------
  // EVENTS
  // ----------------------------------------------------------
  root.addEventListener("click", function (event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;

    const action = target.dataset.action;

    if (action === "prev") {
      selectedMonth = ewAddMonths(selectedMonth, -1);
      renderMain();
    } else if (action === "next") {
      if (selectedMonth < ewMonthKey()) {
        selectedMonth = ewAddMonths(selectedMonth, 1);
        renderMain();
      }
    } else if (action === "today") {
      selectedMonth = ewMonthKey();
      renderMain();
    } else if (action === "month") {
      selectedMonth = target.dataset.month;
      renderMain();
    } else if (action === "settings") {
      settingsOpen = true;
      renderSettings();
      settingsEl.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (action === "cancelSettings") {
      settingsOpen = false;
      renderSettings();
    } else if (action === "saveSettings") {
      saveSettings();
    } else if (action === "udhari") {
      if (typeof window.ewShowTab === "function") window.ewShowTab("udhari");
    } else if (action === "csv") {
      ewExportCsv(target);
    }
  });

  function refresh() {
    if (ewMode.value !== "solo") return;
    renderMain();
  }

  document.addEventListener("ew:expenses", refresh);

  document.addEventListener("ew:tab", function (event) {
    if (event.detail.id === "dashboard") refresh();
  });

  ewOnMode(function (mode) {
    if (mode === "solo") refresh();
  });

  renderSettings();
  renderFooter();
})();
