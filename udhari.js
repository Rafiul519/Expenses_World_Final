// ============================================================
// EXPENSE WORLD — udhari.js
// ------------------------------------------------------------
// Money lent to friends (returnable). Never counted in monthly
// spending or budget.
//
// Stored as normal rows in your expenses Sheet:
//    ItemName : "Udhari: Rahul"   or   "Wapas: Rahul"
//    Category : Other
//    Note     : [UDHARI:Rahul][CASH] ...   or   [RETURN:Rahul][UPI] ...
// So no Sheet / Apps Script change is needed. You can also see,
// edit or delete these rows from History.
//
// Balance for a friend = total given - total returned.
// ============================================================

(function () {
  const section = document.getElementById("udhari");
  if (!section) return;

  const els = {
    total: document.getElementById("udhariTotal"),
    sub: document.getElementById("udhariSub"),
    friends: document.getElementById("udhariFriends"),
    recent: document.getElementById("udhariRecent"),
    formCard: document.getElementById("udhariFormCard"),
    formTitle: document.getElementById("udhariFormTitle"),
    kindSeg: document.getElementById("udhariKindSeg"),
    friendInput: document.getElementById("udhariFriend"),
    friendList: document.getElementById("udhariFriendList"),
    amount: document.getElementById("udhariAmount"),
    date: document.getElementById("udhariDate"),
    paySeg: document.getElementById("udhariPaySeg"),
    note: document.getElementById("udhariNote"),
    saveBtn: document.getElementById("udhariSaveBtn")
  };

  let kindControl = null;
  let payControlU = null;
  let balances = [];
  let saving = false;

  function money(value) {
    return formatMoney(Math.round(safeNumber(value) * 100) / 100);
  }

  // ----------------------------------------------------------
  // RENDER
  // ----------------------------------------------------------
  function render() {
    if (ewMode.value !== "solo") return;

    const list = ewData.list;

    if (!list) {
      els.sub.textContent = "Loading...";
      return;
    }

    balances = ewUdhariBalances(list);

    const total = balances.reduce(function (sum, b) { return sum + b.balance; }, 0);
    const owing = balances.filter(function (b) { return b.balance > 0.5; });

    els.total.textContent = money(total);
    els.sub.textContent = owing.length
      ? owing.length + (owing.length === 1 ? " dost se" : " doston se") + " paisa wapas aana hai"
      : (balances.length ? "Sab hisaab barabar 🎉" : "Abhi koi udhari nahi");

    // ---- per friend ----
    if (balances.length === 0) {
      els.friends.innerHTML = '<p class="empty-message">Abhi koi udhari entry nahi hai.</p>';
    } else {
      els.friends.innerHTML = balances.map(function (b) {
        const settled = Math.abs(b.balance) <= 0.5;
        const over = b.balance < -0.5;

        return (
          '<div class="friend-row">' +
            '<div class="friend-info"><b>' + escapeHtml(b.name) + '</b>' +
              '<small>Diya ' + money(b.given) + ' · Wapas ' + money(b.returned) + '</small></div>' +
            '<div class="friend-right">' +
              '<span class="friend-bal' + (settled ? " settled" : over ? " over" : "") + '">' +
                (settled ? "✅ barabar" : over ? money(-b.balance) + " zyada mila" : money(b.balance)) + '</span>' +
              '<div class="friend-actions">' +
                (settled ? "" : '<button type="button" class="mini-btn" data-action="return" data-name="' + escapeHtml(b.name) + '">↩️ Wapsi</button>') +
                '<button type="button" class="mini-btn" data-action="give" data-name="' + escapeHtml(b.name) + '">➕ Aur diya</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }).join("");
    }

    // ---- name suggestions ----
    els.friendList.innerHTML = balances.map(function (b) {
      return '<option value="' + escapeHtml(b.name) + '"></option>';
    }).join("");

    // ---- recent entries ----
    const recent = list
      .map(function (row, index) { return { row: row, index: index }; })
      .filter(function (x) { return x.row.kind !== "expense"; })
      .sort(function (a, b) { return b.row.date.localeCompare(a.row.date) || b.index - a.index; })
      .slice(0, 10);

    if (recent.length === 0) {
      els.recent.innerHTML = '<p class="empty-message">Abhi koi entry nahi.</p>';
    } else {
      els.recent.innerHTML = recent.map(function (x) {
        const row = x.row;
        const isGive = row.kind === "udhari";

        return (
          '<div class="list-row"><span class="label">' + escapeHtml(formatDateForDisplay(row.date)) +
            ' · ' + (isGive ? "💸 Diya" : "↩️ Wapas") + ' · ' + escapeHtml(row.friend || "?") +
            (row.pay ? ' <small>' + ewPayLabel(row.pay) + '</small>' : '') +
          '</span><span class="value ' + (isGive ? "give" : "ret") + '">' +
            (isGive ? "-" : "+") + money(row.amount) + '</span></div>'
        );
      }).join("");
    }
  }

  // ----------------------------------------------------------
  // FORM
  // ----------------------------------------------------------
  function onKindChange(kind) {
    els.formTitle.textContent = kind === "udhari" ? "➕ Udhari diya" : "↩️ Wapsi mili";
    els.saveBtn.textContent = kind === "udhari" ? "💾 Udhari save karo" : "💾 Wapsi save karo";
  }

  function findBalance(name) {
    const key = name.toLowerCase();
    return balances.find(function (b) { return b.name.toLowerCase() === key; });
  }

  function resetForm() {
    els.friendInput.value = "";
    els.amount.value = "";
    els.note.value = "";
    els.date.value = getTodayInputDate();
  }

  async function save() {
    if (saving) return;

    const kind = kindControl.get();
    let friend = ewCleanFriend(els.friendInput.value);
    const amount = safeNumber(els.amount.value);
    const date = els.date.value;
    const pay = payControlU.get();
    const note = els.note.value.trim();

    if (!friend) {
      showToast("Dost ka naam likho.", "warning");
      els.friendInput.focus();
      return;
    }

    if (!(amount > 0)) {
      showToast("Amount 0 se zyada likho.", "warning");
      els.amount.focus();
      return;
    }

    if (!date) {
      showToast("Date chuno.", "warning");
      return;
    }

    if (!ewMode.person) {
      showToast("Roommates abhi load ho rahe hain, ek second ruko.", "warning");
      return;
    }

    // Same friend, different spelling/case -> reuse the first spelling.
    const existing = findBalance(friend);
    if (existing) friend = existing.name;

    if (kind === "return") {
      if (!existing) {
        if (!confirm('"' + friend + '" naam se koi udhari nahi mili. Phir bhi wapsi add karni hai?')) return;
      } else if (amount > existing.balance + 0.01) {
        if (!confirm(existing.name + " ke naam sirf " + money(existing.balance) + " baaki hai. Phir bhi " + money(amount) + " wapsi add karni hai?")) return;
      }
    }

    let password;
    try {
      password = await requirePassword();
    } catch (error) {
      return; // cancelled
    }

    const itemName = (kind === "udhari" ? "Udhari: " : "Wapas: ") + friend;
    const fullNote = ewBuildNote({ kind: kind, friend: friend, pay: pay, note: note });

    // Show it on screen right away; take it back if the save fails.
    const undo = ewData.pushLocal({
      ExpenseID: "local-" + Date.now(),
      Date: date,
      PaidBy: ewMode.person,
      ItemName: itemName,
      Category: "Other",
      Amount: amount,
      Quantity: "",
      Note: fullNote,
      Status: "Active"
    });

    saving = true;
    setButtonLoading(els.saveBtn, true, "Saving...");

    try {
      await api.addExpenseBatch({
        date: date,
        paidBy: ewMode.person,
        items: [{
          itemName: itemName,
          amount: amount,
          category: "Other",
          quantity: "",
          note: fullNote
        }],
        password: password
      });

      try {
        localStorage.setItem("ew_last_pay_udhari", pay);
      } catch (e) {
        // ignore
      }

      resetForm();

      api.invalidate(["getExpenses", "getSummary", "getAnalysis"]);
      if (typeof markHistoryDirty === "function") markHistoryDirty();
      if (typeof markAnalysisDirty === "function") markAnalysisDirty();

      showToast(
        kind === "udhari"
          ? "✅ " + friend + " ko " + money(amount) + " udhari save hui."
          : "✅ " + friend + " se " + money(amount) + " wapsi save hui.",
        "success"
      );
    } catch (error) {
      console.error("Udhari save failed:", error);
      undo();
      showToast("Save nahi hua. Dobara try karo.", "error");
    } finally {
      saving = false;
      setButtonLoading(els.saveBtn, false);
      onKindChange(kindControl.get());
    }
  }

  // ----------------------------------------------------------
  // INIT
  // ----------------------------------------------------------
  let savedPay = "CASH";
  try {
    savedPay = localStorage.getItem("ew_last_pay_udhari") === "UPI" ? "UPI" : "CASH";
  } catch (e) {
    savedPay = "CASH";
  }

  kindControl = ewSeg(els.kindSeg, "udhari", onKindChange);
  payControlU = ewSeg(els.paySeg, savedPay, null);
  onKindChange("udhari");
  els.date.value = getTodayInputDate();

  els.saveBtn.addEventListener("click", save);

  els.amount.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      save();
    }
  });

  els.friends.addEventListener("click", function (event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    kindControl.set(button.dataset.action === "return" ? "return" : "udhari");
    onKindChange(kindControl.get());

    els.friendInput.value = button.dataset.name;
    els.formCard.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(function () { els.amount.focus(); }, 350);
  });

  document.addEventListener("ew:expenses", render);

  document.addEventListener("ew:tab", function (event) {
    if (event.detail.id !== "udhari") return;
    render();
  });

  ewOnMode(function (mode) {
    if (mode === "solo") render();
  });
})();
