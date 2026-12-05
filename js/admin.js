/**
 * SepareKharid — Admin panel (admin.html).
 *
 * A real operator workbench for the manual card-to-card flow. It
 * reads the same localStorage data as the public site
 * (separekharid_demo_orders_v1), so it sees the orders buyers and
 * sellers create there — on this device. Every state change goes
 * through the escrow engine (js/escrow-engine.js); the panel never
 * duplicates a rule.
 *
 * HONEST LIMITS (also shown on the page itself):
 * - No payment gateway and no automatic bank verification: the
 *   operator matches every transfer by hand in the bank app before
 *   confirming a payment.
 * - The settlement card is NOT a formal bank escrow account under
 *   the CBI escrow instruction, and no Shaparak/CBI licence is
 *   claimed.
 * - The passcode is a soft lock on this device only, not real
 *   security. Data lives in this browser; there is no shared
 *   backend on GitHub Pages.
 */
(function () {
  "use strict";

  var Engine = (typeof window !== "undefined" && window.SepareKharidEscrow) || null;
  var Receipt = (typeof window !== "undefined" && window.SepareKharidReceipt) || null;

  var STORE_KEY = "separekharid_demo_orders_v1";
  var PASS_KEY = "separekharid_admin_pass_v1";
  var CHECK_KEY = "separekharid_admin_checklist_v1";
  var SESSION_KEY = "separekharid_admin_unlocked";

  var FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
  function toFa(n) {
    return String(n)
      .replace(/\B(?=(\d{3})+(?!\d))/g, "٬")
      .replace(/\d/g, function (d) { return FA_DIGITS[+d]; });
  }
  function fmtDate(ts) {
    if (!ts) return "—";
    try {
      return new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short" }).format(new Date(ts));
    } catch (e) {
      return new Date(ts).toLocaleString("fa-IR");
    }
  }
  function remainingText(ms) {
    if (ms == null) return "—";
    if (ms <= 0) return "گذشته";
    var mins = Math.floor(ms / 60000);
    var days = Math.floor(mins / 1440);
    var hours = Math.floor((mins % 1440) / 60);
    var m = mins % 60;
    if (days > 0) return toFa(days) + " روز و " + toFa(hours) + " ساعت مانده";
    if (hours > 0) return toFa(hours) + " ساعت و " + toFa(m) + " دقیقه مانده";
    return toFa(m) + " دقیقه مانده";
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  /* Small synchronous hash for the soft passcode lock (NOT security). */
  function hashPass(s) {
    var str = "separekharid-admin:" + String(s || "");
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  function storage() {
    try { return window.localStorage; } catch (e) { return null; }
  }
  function sessionStorageSafe() {
    try { return window.sessionStorage; } catch (e) { return null; }
  }

  var STATUS_LABELS = {
    created: "در انتظار پرداخت",
    held: "پول در امانت",
    shipped: "ارسال‌شده",
    delivered: "تحویل شد — در مهلت بازبینی",
    released: "پول آزاد شد",
    disputed: "در داوری",
    refunded: "بازپرداخت شد",
    expired: "منقضی شد",
    cancelled: "لغو شد"
  };
  var REQUEST_STATUS_LABELS = {
    REQUESTED: "در انتظار پاسخ فروشنده",
    ACCEPTED: "قبول شد — سفارش ساخته شد",
    DECLINED: "رد شد",
    EXPIRED: "منقضی شد (۲۴ ساعت بدون پاسخ)"
  };
  var EV_FA = {
    ORDER_CREATED: "ساخت سفارش", REQUEST_CREATED: "ثبت درخواست پرداخت امن",
    REQUEST_ACCEPTED: "قبول درخواست — ساخت سفارش", PAY: "پرداخت",
    SHIP: "ارسال", MARK_DELIVERED: "تحویل", CONFIRM: "تایید و آزادسازی",
    DISPUTE: "اعتراض", START_ARBITRATION: "شروع داوری", ARBITRATE: "رای داوری",
    CANCEL: "لغو", TIMEOUT: "مهلت", MIGRATED: "مهاجرت"
  };
  function legacyStatus(status) {
    return Engine ? (Engine.LEGACY_STATUS[status] || "created") : status;
  }
  function statusFa(order) { return STATUS_LABELS[legacyStatus(order.status)] || order.status; }

  /* ---------------- Store (same data as the public site) ---------------- */
  var store = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 };
  var filter = "all";
  var currentCode = null;
  var keyCounter = 0;
  var createPendingReceipt = null; // data URL picked in the manual order form

  function loadStore() {
    var s = storage();
    if (!s) return;
    try {
      var raw = s.getItem(STORE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.orders)) return;
      store = data;
      if (Engine) {
        store.orders = store.orders.map(function (o) { return Engine.migrateLegacyOrder(o); });
        store.requests = Array.isArray(store.requests) ? store.requests.map(function (r) { return Engine.migrateLegacyRequest(r); }) : [];
        store.sellers = Array.isArray(store.sellers) ? store.sellers.map(function (x) { return Engine.migrateLegacySeller(x); }) : [];
      }
      if (!store.seq) store.seq = 1000;
      if (!store.reqSeq) store.reqSeq = 1000;
      /* Apply any timeouts that fired since the last visit. */
      var changed = false;
      if (Engine) {
        store.orders.forEach(function (o) {
          if (Engine.checkTimeouts(o, Date.now()).applied.length) changed = true;
        });
        store.requests.forEach(function (r) {
          if (Engine.checkRequestTimeouts(r, Date.now()).applied.length) changed = true;
        });
      }
      if (changed) saveStore();
    } catch (e) {
      store = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 };
    }
  }
  function saveStore() {
    var s = storage();
    if (!s) return;
    try { s.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* storage full/unavailable */ }
  }
  function findRaw(code) {
    if (!code) return null;
    code = String(code).trim().toUpperCase();
    for (var i = 0; i < store.orders.length; i++) {
      if (store.orders[i].code === code) return store.orders[i];
    }
    return null;
  }
  function findRequestRaw(code) {
    if (!code) return null;
    code = String(code).trim().toUpperCase();
    for (var i = 0; i < store.requests.length; i++) {
      if (store.requests[i].code === code) return store.requests[i];
    }
    return null;
  }
  function findSellerByName(name) {
    var n = String(name || "").trim();
    if (!n) return null;
    for (var i = 0; i < store.sellers.length; i++) {
      if (store.sellers[i].name === n) return store.sellers[i];
    }
    return null;
  }
  function apply(code, fn) {
    var order = findRaw(code);
    if (!order || !Engine) return null;
    try {
      keyCounter += 1;
      var res = fn(order);
      if (!res) return null;
      saveStore();
      return order;
    } catch (e) { return null; }
  }
  function setMsg(txt, isError) {
    var m = $("adminMsg");
    if (!m) return;
    m.textContent = txt || "";
    m.classList.toggle("error", !!isError);
  }

  /* ---------------- Deadlines ---------------- */
  function deadlines(order) {
    if (!Engine) return {};
    var T = Engine.TIMEOUTS;
    return {
      payBy: order.status === "CREATED" ? order.createdAt + T.UNPAID_ORDER_MS : null,
      shipBy: order.status === "PAID_HELD" && order.paidAt ? order.paidAt + T.SHIP_DEADLINE_MS : null,
      inspectBy: order.status === "DELIVERED" && order.deliveredAt ? order.deliveredAt + T.INSPECTION_MS : null,
      evidenceBy: (order.status === "DISPUTED" || order.status === "ARBITRATION") && order.disputedAt ? order.disputedAt + T.EVIDENCE_MS : null
    };
  }

  /* ---------------- Dashboard ---------------- */
  function renderStats() {
    var box = $("adminStats");
    if (!box) return;
    var counts = {};
    store.orders.forEach(function (o) {
      var k = legacyStatus(o.status);
      counts[k] = (counts[k] || 0) + 1;
    });
    var items = [
      ["all", "همه سفارش‌ها", store.orders.length],
      ["created", "در انتظار پرداخت", counts.created || 0],
      ["held", "پول در امانت", counts.held || 0],
      ["disputed", "در داوری", counts.disputed || 0],
      ["released", "آزاد شده", counts.released || 0]
    ];
    box.innerHTML = "";
    items.forEach(function (it) {
      var card = el("div", "admin-stat");
      card.appendChild(el("strong", null, toFa(it[2])));
      card.appendChild(el("span", null, it[1]));
      card.setAttribute("data-stat-filter", it[0]);
      card.style.cursor = "pointer";
      card.addEventListener("click", function () { setFilter(it[0]); });
      box.appendChild(card);
    });
  }

  function renderAttention() {
    var box = $("adminAttention");
    if (!box) return;
    var now = Date.now();
    var items = [];
    store.orders.forEach(function (o) {
      var d = deadlines(o);
      if (o.status === "CREATED" && o.receiptRef) {
        items.push({ code: o.code, text: "رسید در انتظار تایید واریز — " + o.product + " (" + o.code + ")" });
      }
      if (o.status === "PAID_HELD" && d.shipBy && d.shipBy - now < 48 * 3600000) {
        items.push({ code: o.code, text: "نزدیک به مهلت ۷ روز ارسال — " + o.product + " (" + o.code + ") — " + remainingText(d.shipBy - now) });
      }
      if (o.status === "DELIVERED" && d.inspectBy && d.inspectBy - now < 12 * 3600000) {
        items.push({ code: o.code, text: "نزدیک به پایان ۷۲ ساعت بازبینی — " + o.product + " (" + o.code + ") — " + remainingText(d.inspectBy - now) });
      }
      if (o.status === "DISPUTED" || o.status === "ARBITRATION") {
        items.push({ code: o.code, text: "اختلاف باز — " + o.product + " (" + o.code + ")" + (d.evidenceBy ? " — مهلت مدرک: " + remainingText(d.evidenceBy - now) : "") });
      }
    });
    box.innerHTML = "";
    if (!items.length) {
      box.appendChild(el("li", "admin-attention-empty", "چیزی نیازمند توجه نیست. 🎉"));
      return;
    }
    items.forEach(function (it) {
      var li = el("li", "admin-attention-item");
      var btn = el("button", "btn btn-ghost btn-sm", "باز کردن");
      btn.type = "button";
      btn.addEventListener("click", function () { openOrder(it.code); });
      li.appendChild(el("span", null, it.text));
      li.appendChild(btn);
      box.appendChild(li);
    });
  }

  /* ---------------- Daily checklist (operations.md §6) ---------------- */
  var CHECK_ITEMS = [
    { id: "requests", text: "درخواست‌های جدید (REQUESTED): فروشنده‌هایی که بیش از ۲۴ ساعت جواب نداده‌اند — درخواست منقضی شده است؛ به خریدار خبر بدهید." },
    { id: "createdReceipt", text: "سفارش‌های CREATED با رسید ثبت‌شده: تطبیق واریز و تایید به PAID_HELD." },
    { id: "createdUnpaid", text: "سفارش‌های CREATED بدون پرداخت، نزدیک به ۲۴ ساعت: منقضی می‌شوند؛ به خریدار یادآوری کنید." },
    { id: "heldShip", text: "سفارش‌های PAID_HELD نزدیک به ۷ روز بدون ارسال: به فروشنده اخطار بدهید؛ بعد از ۷ روز بازگشت کامل انجام دهید." },
    { id: "delivered", text: "سفارش‌های DELIVERED نزدیک به پایان ۷۲ ساعت: آمادهٔ آزادسازی/تسویه." },
    { id: "releasedUnsettled", text: "سفارش‌های RELEASED تسویه‌نشده: تسویه به کارت ثبت‌شده و نگه‌داری رسید تسویه." },
    { id: "disputes", text: "اختلاف‌های باز (DISPUTED): مهلت ۴۸ ساعتهٔ مدرک را بررسی کنید؛ مدارک رسیده را بخوانید." }
  ];
  function checkCounts() {
    var now = Date.now();
    var c = { requests: 0, createdReceipt: 0, createdUnpaid: 0, heldShip: 0, delivered: 0, releasedUnsettled: 0, disputes: 0 };
    store.requests.forEach(function (r) { if (r.status === "REQUESTED") c.requests += 1; });
    store.orders.forEach(function (o) {
      var d = deadlines(o);
      if (o.status === "CREATED" && o.receiptRef) c.createdReceipt += 1;
      if (o.status === "CREATED" && !o.receiptRef && d.payBy && d.payBy - now < 6 * 3600000) c.createdUnpaid += 1;
      if (o.status === "PAID_HELD" && d.shipBy && d.shipBy - now < 48 * 3600000) c.heldShip += 1;
      if (o.status === "DELIVERED" && d.inspectBy && d.inspectBy - now < 12 * 3600000) c.delivered += 1;
      if (o.status === "RELEASED" && !o.settlementRef) c.releasedUnsettled += 1;
      if (o.status === "DISPUTED" || o.status === "ARBITRATION") c.disputes += 1;
    });
    return c;
  }
  function loadCheckState() {
    var s = storage();
    if (!s) return {};
    try {
      var raw = s.getItem(CHECK_KEY);
      if (!raw) return {};
      var data = JSON.parse(raw);
      var today = new Date().toISOString().slice(0, 10);
      if (!data || data.date !== today) return {};
      return data.done || {};
    } catch (e) { return {}; }
  }
  function saveCheckState(done) {
    var s = storage();
    if (!s) return;
    try {
      s.setItem(CHECK_KEY, JSON.stringify({ date: new Date().toISOString().slice(0, 10), done: done }));
    } catch (e) { /* ignore */ }
  }
  function renderChecklist() {
    var box = $("adminChecklist");
    if (!box) return;
    var counts = checkCounts();
    var done = loadCheckState();
    box.innerHTML = "";
    CHECK_ITEMS.forEach(function (item) {
      var label = el("label", "admin-check-item");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!done[item.id];
      cb.addEventListener("change", function () {
        var d = loadCheckState();
        if (cb.checked) d[item.id] = true; else delete d[item.id];
        saveCheckState(d);
      });
      var span = el("span", null, item.text + " — " + toFa(counts[item.id] || 0) + " مورد");
      label.appendChild(cb);
      label.appendChild(span);
      box.appendChild(label);
    });
  }

  /* ---------------- Order list ---------------- */
  function setFilter(f) {
    filter = f;
    document.querySelectorAll("[data-admin-filter]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-admin-filter") === f);
    });
    renderOrders();
  }
  function renderOrders() {
    var box = $("adminOrderList");
    var empty = $("adminOrdersEmpty");
    if (!box) return;
    var list = store.orders.slice();
    if (filter !== "all") list = list.filter(function (o) { return legacyStatus(o.status) === filter; });
    box.innerHTML = "";
    if (empty) empty.hidden = list.length > 0;
    list.forEach(function (o) {
      var row = el("div", "admin-order");
      var main = el("div", "admin-order-main");
      main.appendChild(el("strong", null, o.product));
      main.appendChild(el("span", null, o.seller + " · " + o.code));
      row.appendChild(main);
      var badge = el("span", "demo-status-badge");
      badge.setAttribute("data-status", legacyStatus(o.status));
      badge.textContent = statusFa(o);
      row.appendChild(badge);
      row.appendChild(el("span", "demo-order-price", toFa(o.total) + " تومان"));
      var openBtn = el("button", "btn btn-ghost btn-sm", "باز کردن");
      openBtn.type = "button";
      openBtn.addEventListener("click", function () { openOrder(o.code); });
      row.appendChild(openBtn);
      box.appendChild(row);
    });
  }
  function openOrder(code) {
    currentCode = code;
    renderDetail();
    var detail = $("adminDetail");
    if (detail && typeof detail.scrollIntoView === "function") detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ---------------- Order detail ---------------- */
  function kvRow(label, value) {
    var row = el("div", "admin-kv");
    row.appendChild(el("span", "admin-kv-label", label));
    var v = el("strong", "admin-kv-value");
    v.textContent = value;
    row.appendChild(v);
    return row;
  }
  function renderDetail() {
    var box = $("adminDetail");
    if (!box) return;
    var order = findRaw(currentCode);
    if (!order) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = "";
    var head = el("div", "admin-detail-head");
    head.appendChild(el("h3", null, order.product + " — " + order.code));
    var badge = el("span", "demo-status-badge");
    badge.setAttribute("data-status", legacyStatus(order.status));
    badge.textContent = statusFa(order);
    head.appendChild(badge);
    box.appendChild(head);

    var grid = el("div", "admin-kv-grid");
    grid.appendChild(kvRow("فروشنده", order.seller));
    grid.appendChild(kvRow("مبلغ کالا", toFa(order.price) + " تومان"));
    grid.appendChild(kvRow("کارمزد (۱٪)", toFa(order.fee) + " تومان"));
    grid.appendChild(kvRow("پرداختی خریدار", toFa(order.total) + " تومان"));
    grid.appendChild(kvRow("تسویه فروشنده", toFa(order.payout) + " تومان"));
    grid.appendChild(kvRow("کارت تسویه فروشنده", order.payoutCardMasked ? order.payoutCardMasked + (order.payoutBank ? " (" + order.payoutBank + ")" : "") : "ثبت نشده"));
    grid.appendChild(kvRow("شماره پیگیری بانکی", order.receiptRef || "—"));
    grid.appendChild(kvRow("کد رهگیری", order.tracking || "—"));
    grid.appendChild(kvRow("ساخته‌شده", fmtDate(order.createdAt)));
    if (order.paidAt) grid.appendChild(kvRow("پرداخت شد", fmtDate(order.paidAt)));
    if (order.shippedAt) grid.appendChild(kvRow("ارسال شد", fmtDate(order.shippedAt)));
    if (order.deliveredAt) grid.appendChild(kvRow("تحویل شد", fmtDate(order.deliveredAt)));
    if (order.releasedAt) grid.appendChild(kvRow("آزاد شد", fmtDate(order.releasedAt)));
    if (order.refundedAt) grid.appendChild(kvRow("بازگشت شد", fmtDate(order.refundedAt)));
    if (order.refundAmount != null) grid.appendChild(kvRow("مبلغ بازگشت", toFa(order.refundAmount) + " تومان"));
    if (order.releaseAmount != null) grid.appendChild(kvRow("مبلغ آزادشده", toFa(order.releaseAmount) + " تومان"));
    if (order.settlementRef) {
      grid.appendChild(kvRow("تسویه ثبت شد", fmtDate(order.settledAt)));
      grid.appendChild(kvRow("شماره پیگیری تسویه", order.settlementRef));
    }
    box.appendChild(grid);

    /* Deadlines. */
    var d = deadlines(order);
    var dl = [];
    if (d.payBy) dl.push("مهلت پرداخت: " + fmtDate(d.payBy) + " (" + remainingText(d.payBy - Date.now()) + ")");
    if (d.shipBy) dl.push("مهلت ارسال فروشنده: " + fmtDate(d.shipBy) + " (" + remainingText(d.shipBy - Date.now()) + ")");
    if (d.inspectBy) dl.push("پایان مهلت بازبینی: " + fmtDate(d.inspectBy) + " (" + remainingText(d.inspectBy - Date.now()) + ")");
    if (d.evidenceBy) dl.push("پایان مهلت مدرک: " + fmtDate(d.evidenceBy) + " (" + remainingText(d.evidenceBy - Date.now()) + ")");
    if (dl.length) {
      var dlBox = el("div", "admin-deadlines");
      dl.forEach(function (t) { dlBox.appendChild(el("p", null, "⏱ " + t)); });
      box.appendChild(dlBox);
    }

    /* Receipt image (operator's copy, attached in this panel). */
    if (order.receiptImage) {
      var imgWrap = el("div", "admin-receipt-img");
      imgWrap.appendChild(el("span", null, "تصویر رسید:"));
      var link = el("a", null);
      link.href = order.receiptImage;
      link.target = "_blank";
      link.rel = "noopener";
      var img = el("img", "receipt-thumb");
      img.src = order.receiptImage;
      img.alt = "تصویر رسید واریز";
      link.appendChild(img);
      imgWrap.appendChild(link);
      box.appendChild(imgWrap);
    }

    /* Full ledger. */
    var ledgerBox = el("div", "demo-ledger");
    ledgerBox.appendChild(el("h5", null, "سوابق سفارش (دفتر امانت)"));
    var ul = el("ul", null);
    (order.ledger || []).forEach(function (e) {
      var li = el("li", null, (EV_FA[e.event] || e.event) + " — " + (e.from || "—") + " ← " + e.to + " · " + fmtDate(e.at) + (e.actor ? " · " + e.actor : ""));
      ul.appendChild(li);
    });
    ledgerBox.appendChild(ul);
    box.appendChild(ledgerBox);

    renderDetailActions(box, order);
  }

  function actionButton(label, cls, fn) {
    var b = el("button", "btn " + cls, label);
    b.type = "button";
    b.addEventListener("click", function () {
      var ok = fn();
      if (ok === false) return;
      refreshAll();
    });
    return b;
  }
  function renderDetailActions(box, order) {
    var actions = el("div", "admin-actions");
    var st = order.status;

    if (st === "CREATED") {
      if (order.receiptRef) {
        /* Verify payment: the three-way match from operations.md §2.
           All three boxes must be ticked before the button enables. */
        var verifyBox = el("div", "admin-verify");
        verifyBox.appendChild(el("h4", null, "تایید واریز — تطبیق سه‌طرفه (قبل از تایید، هر سه را در اپلیکیشن بانک بررسی کنید)"));
        var checks = [
          "مبلغ واریز دقیقاً برابر " + toFa(order.total) + " تومان است (قیمت + کارمزد)",
          "کد سفارش (" + order.code + ") در شرح تراکنش آمده است",
          "شماره پیگیری بانکی با رسید ثبت‌شده (" + order.receiptRef + ") جور است"
        ];
        var boxes = checks.map(function (text) {
          var label = el("label", "admin-check-item");
          var cb = document.createElement("input");
          cb.type = "checkbox";
          label.appendChild(cb);
          label.appendChild(el("span", null, text));
          verifyBox.appendChild(label);
          return cb;
        });
        var verifyBtn = el("button", "btn btn-primary", "✓ تایید واریز — انتقال به امانت");
        verifyBtn.type = "button";
        verifyBtn.disabled = true;
        boxes.forEach(function (cb) {
          cb.addEventListener("change", function () {
            verifyBtn.disabled = !boxes.every(function (x) { return x.checked; });
          });
        });
        verifyBtn.addEventListener("click", function () {
          var res = apply(order.code, function (o) {
            return Engine.pay(o, o.receiptRef, { now: Date.now(), actor: "operator", idempotencyKey: "admin-pay-" + order.code + "-" + (++keyCounter) });
          });
          if (res) setMsg("واریز تایید شد — پول در امانت ماند (" + order.code + ").");
          else setMsg("تایید انجام نشد — شماره پیگیری را بررسی کنید.", true);
          refreshAll();
        });
        verifyBox.appendChild(verifyBtn);
        actions.appendChild(verifyBox);
      } else {
        actions.appendChild(el("p", "small-note", "هنوز رسیدی برای این سفارش ثبت نشده است. وقتی خریدار واریز کرد و رسید فرستاد، رسید را اینجا ثبت کنید یا از خریدار بخواهید در سایت ثبت کند."));
      }
      actions.appendChild(actionButton("لغو سفارش", "btn-ghost", function () {
        var res = apply(order.code, function (o) {
          return Engine.cancel(o, { now: Date.now(), actor: "operator", idempotencyKey: "admin-cancel-" + order.code + "-" + (++keyCounter) });
        });
        if (res) setMsg("سفارش لغو شد (" + order.code + ").");
        else setMsg("لغو انجام نشد.", true);
      }));
    } else if (st === "PAID_HELD") {
      var shipWrap = el("div", "admin-ship-form");
      var trackingInput = el("input", null);
      trackingInput.type = "text";
      trackingInput.placeholder = "کد رهگیری پستی، مثلاً 12345678901";
      trackingInput.setAttribute("dir", "ltr");
      shipWrap.appendChild(trackingInput);
      var shipBtn = el("button", "btn btn-primary", "ثبت ارسال");
      shipBtn.type = "button";
      shipBtn.addEventListener("click", function () {
        var tracking = trackingInput.value.trim();
        if (!tracking) { setMsg("کد رهگیری را وارد کنید.", true); return; }
        var res = apply(order.code, function (o) {
          return Engine.ship(o, tracking, { now: Date.now(), actor: "operator", idempotencyKey: "admin-ship-" + order.code + "-" + (++keyCounter) });
        });
        if (res) setMsg("ارسال ثبت شد — کد رهگیری: " + tracking);
        else setMsg("ثبت ارسال انجام نشد.", true);
        refreshAll();
      });
      shipWrap.appendChild(shipBtn);
      actions.appendChild(shipWrap);
      actions.appendChild(actionButton("بازگرداندن کامل پول به خریدار", "btn-ghost", function () {
        var res = apply(order.code, function (o) {
          return Engine.cancel(o, { now: Date.now(), actor: "operator", idempotencyKey: "admin-refund-" + order.code + "-" + (++keyCounter) });
        });
        if (res) setMsg("مبلغ کامل " + toFa(order.total) + " تومان به خریدار برگشت — رسید بازگشت را نگه دارید.");
        else setMsg("بازگشت انجام نشد.", true);
      }));
      actions.appendChild(disputeButton(order));
    } else if (st === "SHIPPED" || st === "DELIVERED") {
      actions.appendChild(actionButton("✓ تایید تحویل و آزادسازی پول", "btn-primary", function () {
        var res = apply(order.code, function (o) {
          return Engine.confirm(o, { now: Date.now(), actor: "operator", idempotencyKey: "admin-confirm-" + order.code + "-" + (++keyCounter) });
        });
        if (res) setMsg("تحویل تایید شد — پول به فروشنده آزاد شد.");
        else setMsg("تایید انجام نشد.", true);
      }));
      if (st === "SHIPPED") {
        actions.appendChild(actionButton("ثبت تحویل (بدون آزادسازی)", "btn-ghost", function () {
          var res = apply(order.code, function (o) {
            return Engine.markDelivered(o, { now: Date.now(), actor: "operator", idempotencyKey: "admin-delivered-" + order.code + "-" + (++keyCounter) });
          });
          if (res) setMsg("تحویل ثبت شد — مهلت ۷۲ ساعته بازبینی شروع شد.");
          else setMsg("ثبت تحویل انجام نشد.", true);
        }));
      }
      actions.appendChild(disputeButton(order));
    } else if (st === "DISPUTED") {
      var arbBox = el("div", "admin-verify");
      arbBox.appendChild(el("h4", null, "داوری — دلیل اعتراض: «" + (order.disputeReason || "—") + "»"));
      var ev = {};
      var evChecks = [
        ["delivered", "کالا به خریدار رسیده است"],
        ["matchesDescription", "کالا با توضیحات فروشنده مطابق است"],
        ["isCounterfeit", "کالا تقلبی است"],
        ["buyerEvidence", "خریدار مدرک دارد (عکس/فیلم/کد رهگیری)"]
      ];
      evChecks.forEach(function (pair) {
        var label = el("label", "admin-check-item");
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.addEventListener("change", function () { ev[pair[0]] = cb.checked; });
        label.appendChild(cb);
        label.appendChild(el("span", null, pair[1]));
        arbBox.appendChild(label);
      });
      var arbBtn = el("button", "btn btn-primary", "ثبت رای داوری");
      arbBtn.type = "button";
      arbBtn.addEventListener("click", function () {
        var res = apply(order.code, function (o) {
          return Engine.arbitrate(o, ev, { now: Date.now(), actor: "arbitrator", idempotencyKey: "admin-arbitrate-" + order.code + "-" + (++keyCounter) });
        });
        if (res) {
          var updated = findRaw(order.code);
          setMsg(updated && updated.status === "REFUNDED"
            ? "رای داوری: اعتراض وارد است — مبلغ کامل " + toFa(order.total) + " تومان به خریدار برگشت."
            : "رای داوری: پول به فروشنده آزاد شد.");
        } else setMsg("ثبت رای انجام نشد.", true);
        refreshAll();
      });
      arbBox.appendChild(arbBtn);
      actions.appendChild(arbBox);
    } else if (st === "RELEASED") {
      if (!order.settlementRef) {
        var settleBox = el("div", "admin-verify");
        settleBox.appendChild(el("h4", null, "ثبت تسویه به فروشنده"));
        settleBox.appendChild(el("p", "small-note", "مبلغ تسویه دقیقاً " + toFa(order.payout) + " تومان است و فقط به کارت ثبت‌شدهٔ فروشنده (" + (order.payoutCardMasked || "ثبت نشده") + ") واریز می‌شود. هرگز به شماره کارتی که فروشنده در چت می‌فرستد تسویه نکنید."));
        var settleInput = el("input", null);
        settleInput.type = "text";
        settleInput.placeholder = "شماره پیگیری بانکی تسویه";
        settleInput.setAttribute("dir", "ltr");
        settleBox.appendChild(settleInput);
        var settleBtn = el("button", "btn btn-primary", "ثبت تسویه");
        settleBtn.type = "button";
        settleBtn.addEventListener("click", function () {
          var ref = settleInput.value.trim();
          if (!ref) { setMsg("شماره پیگیری تسویه را وارد کنید.", true); return; }
          var o = findRaw(order.code);
          if (!o) return;
          o.settlementRef = ref;
          o.settledAt = Date.now();
          saveStore();
          setMsg("تسویه ثبت شد — " + toFa(o.payout) + " تومان به کارت " + (o.payoutCardMasked || "فروشنده") + ". رسید تسویه را نگه دارید.");
          refreshAll();
        });
        settleBox.appendChild(settleBtn);
        actions.appendChild(settleBox);
      } else {
        actions.appendChild(el("p", "demo-msg", "✅ تسویه ثبت شده است — شماره پیگیری: " + order.settlementRef));
      }
    }
    if (actions.children.length) box.appendChild(actions);
  }
  function disputeButton(order) {
    var wrap = el("div", "admin-dispute-form");
    var select = el("select", null);
    ["کالا به دستم نرسید", "کالا تقلبی است", "کالا با توضیحات فروشنده مغایرت دارد", "کالا آسیب‌دیده رسید"].forEach(function (reason) {
      var opt = el("option", null, reason);
      opt.value = reason;
      select.appendChild(opt);
    });
    wrap.appendChild(select);
    var btn = el("button", "btn btn-ghost", "ثبت اعتراض (از طرف خریدار)");
    btn.type = "button";
    btn.addEventListener("click", function () {
      var res = apply(order.code, function (o) {
        return Engine.dispute(o, select.value, { now: Date.now(), actor: "operator", idempotencyKey: "admin-dispute-" + order.code + "-" + (++keyCounter) });
      });
      if (res) setMsg("اعتراض ثبت شد — پرونده به داوری رفت.");
      else setMsg("ثبت اعتراض انجام نشد.", true);
      refreshAll();
    });
    wrap.appendChild(btn);
    return wrap;
  }

  /* ---------------- Requests & sellers ---------------- */
  function renderRequests() {
    var box = $("adminRequests");
    var empty = $("adminRequestsEmpty");
    if (!box) return;
    box.innerHTML = "";
    if (empty) empty.hidden = store.requests.length > 0;
    store.requests.forEach(function (r) {
      var row = el("div", "admin-order");
      var main = el("div", "admin-order-main");
      main.appendChild(el("strong", null, r.product));
      main.appendChild(el("span", null, r.sellerHandle + " · " + r.code + " · " + toFa(r.total) + " تومان"));
      row.appendChild(main);
      var badge = el("span", "demo-status-badge");
      badge.setAttribute("data-status", r.status === "REQUESTED" ? "created" : r.status === "ACCEPTED" ? "released" : r.status === "DECLINED" ? "refunded" : "created");
      badge.textContent = REQUEST_STATUS_LABELS[r.status] || r.status;
      row.appendChild(badge);
      if (r.status === "REQUESTED") {
        var acceptBtn = el("button", "btn btn-primary btn-sm", "فروشنده قبول کرد ✓");
        acceptBtn.type = "button";
        acceptBtn.addEventListener("click", function () {
          var req = findRequestRaw(r.code);
          if (!req) return;
          try {
            keyCounter += 1;
            store.seq += 1;
            var res = Engine.acceptRequest(req, {
              now: Date.now(), actor: "operator", orderCode: "SK-" + store.seq,
              idempotencyKey: "admin-accept-" + r.code + "-" + keyCounter
            });
            if (res.applied && res.order) {
              store.orders.unshift(res.order);
              saveStore();
              setMsg("فروشنده قبول کرد — سفارش " + res.order.code + " ساخته شد.");
            }
          } catch (e) { setMsg("ثبت قبول انجام نشد.", true); }
          refreshAll();
        });
        row.appendChild(acceptBtn);
        var declineBtn = el("button", "btn btn-ghost btn-sm", "فروشنده رد کرد ✕");
        declineBtn.type = "button";
        declineBtn.addEventListener("click", function () {
          var req = findRequestRaw(r.code);
          if (!req) return;
          try {
            keyCounter += 1;
            Engine.declineRequest(req, { now: Date.now(), actor: "operator", idempotencyKey: "admin-decline-" + r.code + "-" + keyCounter });
            saveStore();
            setMsg("فروشنده درخواست را رد کرد — این خودش یک علامت هشدار است.");
          } catch (e) { setMsg("ثبت رد انجام نشد.", true); }
          refreshAll();
        });
        row.appendChild(declineBtn);
      } else if (r.orderCode) {
        var openBtn = el("button", "btn btn-ghost btn-sm", "باز کردن سفارش");
        openBtn.type = "button";
        openBtn.addEventListener("click", function () { openOrder(r.orderCode); });
        row.appendChild(openBtn);
      }
      box.appendChild(row);
    });
  }
  function renderSellers() {
    var box = $("adminSellers");
    var empty = $("adminSellersEmpty");
    if (!box) return;
    box.innerHTML = "";
    if (empty) empty.hidden = store.sellers.length > 0;
    store.sellers.forEach(function (s) {
      var row = el("div", "admin-order");
      var main = el("div", "admin-order-main");
      main.appendChild(el("strong", null, s.name));
      main.appendChild(el("span", null, s.instagramHandle + " · کارت تسویه: " + s.payoutCardMasked + (s.payoutBank ? " (" + s.payoutBank + ")" : "")));
      row.appendChild(main);
      box.appendChild(row);
    });
  }

  /* ---------------- Manual order creation ---------------- */
  function wireCreateForm() {
    var form = $("adminCreateForm");
    if (!form || !Engine) return;
    var fileInput = $("adminCreateReceiptFile");
    var preview = $("adminCreateReceiptPreview");
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) { createPendingReceipt = null; if (preview) preview.hidden = true; return; }
        if (!Receipt) { setMsg("بارگذاری تصویر در این مرورگر ممکن نیست.", true); return; }
        Receipt.compressImageFile(file, function (err, dataUrl) {
          if (err) { setMsg("تصویر رسید خوانده نشد — یک فایل تصویری معتبر انتخاب کنید.", true); return; }
          createPendingReceipt = dataUrl;
          if (preview) { preview.src = dataUrl; preview.hidden = false; }
        });
      });
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var seller = $("adminCreateSeller").value.trim();
      var product = $("adminCreateProduct").value.trim();
      var price = parseInt($("adminCreatePrice").value, 10);
      var receiptRef = $("adminCreateReceiptRef").value.trim();
      var msgEl = $("adminCreateMsg");
      if (!seller || !product || !isFinite(price) || price < 0) {
        if (msgEl) { msgEl.textContent = "نام فروشنده، نام کالا و مبلغ معتبر را وارد کنید."; msgEl.classList.add("error"); }
        return;
      }
      if (receiptRef && receiptRef.replace(/\D/g, "").length < 6) {
        if (msgEl) { msgEl.textContent = "شماره پیگیری بانکی باید حداقل ۶ رقم باشد."; msgEl.classList.add("error"); }
        return;
      }
      try {
        store.seq += 1;
        var reg = findSellerByName(seller);
        var order = Engine.createOrder({
          code: "SK-" + store.seq, seller: seller, product: product, price: price,
          sellerId: reg ? reg.id : null,
          sellerPayoutCard: reg ? reg.payoutCard : null,
          sellerBank: reg ? reg.payoutBank : null
        });
        if (receiptRef) {
          order.receiptRef = receiptRef;
          order.receiptSubmittedAt = Date.now();
        }
        if (createPendingReceipt) order.receiptImage = createPendingReceipt;
        store.orders.unshift(order);
        saveStore();
        createPendingReceipt = null;
        if (preview) preview.hidden = true;
        form.reset();
        $("adminCreatePrice").value = "400000";
        if (msgEl) {
          msgEl.textContent = "✓ سفارش " + order.code + " ساخته شد — مبلغ پرداختی خریدار: " + toFa(order.total) + " تومان.";
          msgEl.classList.remove("error");
        }
        currentCode = order.code;
        refreshAll();
      } catch (err) {
        if (msgEl) {
          msgEl.textContent = err && err.message ? err.message : "ساخت سفارش انجام نشد.";
          msgEl.classList.add("error");
        }
      }
    });
  }

  /* ---------------- Backup export / import ---------------- */
  function wireBackup() {
    var exportBtn = $("adminExportBtn");
    var importInput = $("adminImportFile");
    var msgEl = $("adminBackupMsg");
    if (exportBtn) {
      exportBtn.addEventListener("click", function () {
        var data = {
          version: 1,
          exportedAt: new Date().toISOString(),
          orders: store.orders, requests: store.requests, sellers: store.sellers,
          seq: store.seq, reqSeq: store.reqSeq
        };
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "separekharid-backup-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        if (msgEl) { msgEl.textContent = "✓ خروجی پشتیبان دانلود شد."; msgEl.classList.remove("error"); }
      });
    }
    if (importInput) {
      importInput.addEventListener("change", function () {
        var file = importInput.files && importInput.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var data = JSON.parse(reader.result);
            if (!data || !Array.isArray(data.orders)) throw new Error("BAD_BACKUP");
            store = {
              orders: Engine ? data.orders.map(function (o) { return Engine.migrateLegacyOrder(o); }) : data.orders,
              requests: Array.isArray(data.requests) ? (Engine ? data.requests.map(function (r) { return Engine.migrateLegacyRequest(r); }) : data.requests) : [],
              sellers: Array.isArray(data.sellers) ? (Engine ? data.sellers.map(function (s) { return Engine.migrateLegacySeller(s); }) : data.sellers) : [],
              seq: data.seq || 1000,
              reqSeq: data.reqSeq || 1000
            };
            saveStore();
            if (msgEl) { msgEl.textContent = "✓ پشتیبان وارد شد — " + toFa(store.orders.length) + " سفارش."; msgEl.classList.remove("error"); }
            currentCode = null;
            refreshAll();
          } catch (e) {
            if (msgEl) { msgEl.textContent = "فایل پشتیبان معتبر نیست."; msgEl.classList.add("error"); }
          }
          importInput.value = "";
        };
        reader.readAsText(file);
      });
    }
  }

  /* ---------------- Passcode gate ---------------- */
  function wireGate() {
    var gate = $("adminGate");
    var app = $("adminApp");
    var form = $("adminPassForm");
    var input = $("adminPassInput");
    var confirm = $("adminPassConfirm");
    var confirmWrap = $("adminPassConfirmWrap");
    var btn = $("adminPassBtn");
    var msgEl = $("adminPassMsg");
    var gateText = $("adminGateText");
    var session = sessionStorageSafe();
    function showApp() {
      if (gate) gate.hidden = true;
      if (app) app.hidden = false;
    }
    function showGate() {
      if (gate) gate.hidden = false;
      if (app) app.hidden = true;
    }
    var s = storage();
    var stored = s ? s.getItem(PASS_KEY) : null;
    var lockBtn = $("adminLockBtn");
    if (lockBtn) {
      lockBtn.addEventListener("click", function () {
        if (session) session.removeItem(SESSION_KEY);
        location.reload();
      });
    }
    if (session && session.getItem(SESSION_KEY) === "1" && stored) { showApp(); return; }
    showGate();
    if (stored) {
      if (gateText) gateText.textContent = "رمز عبور پنل را وارد کنید.";
      if (confirmWrap) confirmWrap.hidden = true;
      if (btn) btn.textContent = "ورود";
    } else {
      if (gateText) gateText.textContent = "برای باز کردن پنل، یک رمز عبور انتخاب کنید. این رمز فقط روی همین دستگاه ذخیره می‌شود.";
      if (confirmWrap) confirmWrap.hidden = false;
      if (btn) btn.textContent = "ثبت رمز و ورود";
    }
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var pass = input.value;
        var st = storage();
        if (!st) {
          if (msgEl) { msgEl.textContent = "ذخیره‌سازی در این مرورگر ممکن نیست."; msgEl.classList.add("error"); }
          return;
        }
        var current = st.getItem(PASS_KEY);
        if (!current) {
          if (!pass || pass.length < 4) {
            if (msgEl) { msgEl.textContent = "رمز عبور حداقل ۴ کاراکتر باشد."; msgEl.classList.add("error"); }
            return;
          }
          if (confirm && confirm.value !== pass) {
            if (msgEl) { msgEl.textContent = "تکرار رمز عبور با رمز یکی نیست."; msgEl.classList.add("error"); }
            return;
          }
          st.setItem(PASS_KEY, hashPass(pass));
          if (session) session.setItem(SESSION_KEY, "1");
          showApp();
        } else {
          if (hashPass(pass) === current) {
            if (session) session.setItem(SESSION_KEY, "1");
            showApp();
          } else if (msgEl) {
            msgEl.textContent = "رمز عبور درست نیست.";
            msgEl.classList.add("error");
          }
        }
      });
    }
  }

  /* ---------------- Refresh ---------------- */
  function refreshAll() {
    renderStats();
    renderAttention();
    renderChecklist();
    renderOrders();
    renderDetail();
    renderRequests();
    renderSellers();
  }

  /* ---------------- Init ---------------- */
  document.querySelectorAll("[data-admin-filter]").forEach(function (btn) {
    btn.addEventListener("click", function () { setFilter(btn.getAttribute("data-admin-filter")); });
  });
  if (!Engine) {
    var app = $("adminApp");
    if (app) {
      app.hidden = false;
      app.innerHTML = "<p class=\"admin-honest\">موتور امانی بارگذاری نشد — فایل js/escrow-engine.js را بررسی کنید.</p>";
    }
    var gate = $("adminGate");
    if (gate) gate.hidden = true;
    return;
  }
  loadStore();
  wireGate();
  wireCreateForm();
  wireBackup();
  refreshAll();
})();
