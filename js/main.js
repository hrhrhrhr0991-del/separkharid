(function () {
  "use strict";

  var FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

  /** Convert a number to Persian digits with thousand separators. */
  function toFa(n) {
    return String(n)
      .replace(/\B(?=(\d{3})+(?!\d))/g, "٬")
      .replace(/\d/g, function (d) { return FA_DIGITS[+d]; });
  }

  /** Fee rule: 1% of amount, minimum 2,000 Toman, no maximum cap.
      Delegates to the canonical escrow engine (js/escrow-engine.js);
      the local formula is only a fallback if the engine failed to load. */
  function calcFee(amount) {
    if (typeof window !== "undefined" && window.SepareKharidEscrow) {
      return window.SepareKharidEscrow.calcFee(amount);
    }
    if (!isFinite(amount) || amount <= 0) return 0;
    return Math.max(2000, Math.round(amount * 0.01));
  }

  /* ---------- Sticky header + hero parallax (rAF-throttled) ---------- */
  var header = document.getElementById("siteHeader");
  var heroVisual = document.querySelector(".hero-visual");
  var heroGrid = document.querySelector(".hero-grid");
  var auroraEl = document.querySelector(".aurora");
  function mqMatches(q) { return (typeof window.matchMedia === "function") ? window.matchMedia(q).matches : false; }
  var reduceMotion = mqMatches("(prefers-reduced-motion: reduce)");
  var scrollTicking = false;
  var scrollProgress = document.getElementById("scrollProgress");
  var backToTop = document.getElementById("backToTop");
  function onScroll() {
    header.classList.toggle("scrolled", window.scrollY > 10);
    if (scrollProgress) {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var pct = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
      scrollProgress.style.width = pct + "%";
    }
    if (backToTop) backToTop.classList.toggle("show", window.scrollY > 600);
    if (heroVisual && !reduceMotion) {
      heroVisual.style.transform = "translateY(" + (window.scrollY * 0.08) + "px)";
    }
    if (!reduceMotion) {
      // Sticky-hero feel: the whole hero gently scales down and fades as you scroll away.
      var vh = window.innerHeight || 800;
      var p = Math.min(window.scrollY / (vh * 0.9), 1);
      if (heroGrid) {
        heroGrid.style.transform = "scale(" + (1 - p * 0.06) + ")";
        heroGrid.style.opacity = String(1 - p * 0.55);
      }
      // Aurora background drifts slower than the page (scroll parallax).
      if (auroraEl) auroraEl.style.transform = "translateY(" + (window.scrollY * 0.12) + "px)";
    }
    scrollTicking = false;
  }
  if (backToTop) {
    backToTop.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    });
  }
  window.addEventListener("scroll", function () {
    if (!scrollTicking) {
      scrollTicking = true;
      requestAnimationFrame(onScroll);
    }
  }, { passive: true });
  onScroll();

  /* ---------- Aurora orb parallax on mousemove (guarded) ---------- */
  var orbs = document.querySelectorAll(".orb");
  var finePointer = mqMatches("(pointer: fine)");
  if (orbs.length && finePointer && !reduceMotion && !("ontouchstart" in window)) {
    var mx = 0, my = 0, cx = 0, cy = 0, mouseTicking = false;
    document.addEventListener("mousemove", function (e) {
      mx = (e.clientX / window.innerWidth - 0.5);
      my = (e.clientY / window.innerHeight - 0.5);
      if (!mouseTicking) {
        mouseTicking = true;
        requestAnimationFrame(function () {
          orbs.forEach(function (orb, i) {
            var depth = (i + 1) * 12;
            orb.style.translate = (mx * depth) + "px " + (my * depth) + "px";
          });
          mouseTicking = false;
        });
      }
    }, { passive: true });
  }

  /* ---------- 3D tilt on the hero phone mock (desktop, fine pointer only) ---------- */
  var phoneMock = document.querySelector(".phone-mock");
  var heroShield = document.querySelector(".hero-shield");
  if (phoneMock && finePointer && !reduceMotion && !("ontouchstart" in window) && window.innerWidth > 900) {
    var tiltTicking = false, tx = 0, ty = 0;
    document.querySelector(".hero").addEventListener("mousemove", function (e) {
      var rect = phoneMock.getBoundingClientRect();
      tx = (e.clientX - (rect.left + rect.width / 2)) / rect.width;
      ty = (e.clientY - (rect.top + rect.height / 2)) / rect.height;
      if (!tiltTicking) {
        tiltTicking = true;
        requestAnimationFrame(function () {
          phoneMock.style.transform = "rotateY(" + (tx * 10).toFixed(2) + "deg) rotateX(" + (-ty * 8).toFixed(2) + "deg)";
          if (heroShield) heroShield.style.translate = (tx * -14) + "px " + (ty * -10) + "px";
          tiltTicking = false;
        });
      }
    }, { passive: true });
    document.querySelector(".hero").addEventListener("mouseleave", function () {
      phoneMock.style.transform = "";
      if (heroShield) heroShield.style.translate = "";
    });
  }

  /* ---------- Mobile menu ---------- */
  var toggle = document.getElementById("menuToggle");
  var nav = document.getElementById("mainNav");
  toggle.addEventListener("click", function () {
    var open = nav.classList.toggle("open");
    toggle.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.querySelectorAll("a").forEach(function (link) {
    link.addEventListener("click", function () {
      nav.classList.remove("open");
      toggle.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    });
  });

  /* ---------- Scroll reveal (staggered within each parent) ---------- */
  var revealEls = document.querySelectorAll(".reveal");
  // Stagger: delay by index among .reveal siblings sharing a parent, capped at 300ms.
  var staggerByParent = {};
  revealEls.forEach(function (el) {
    var key = el.parentElement ? el.parentElement.className + "|" + el.parentElement.tagName : "root";
    var idx = staggerByParent[key] || 0;
    staggerByParent[key] = idx + 1;
    el.style.transitionDelay = Math.min(idx * 80, 300) + "ms";
  });
  if ("IntersectionObserver" in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    revealEls.forEach(function (el) { observer.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("visible"); });
  }

  /* ---------- Animated stat counters ---------- */
  var counters = document.querySelectorAll(".counter");
  function animateCounter(el) {
    var target = parseInt(el.getAttribute("data-target"), 10);
    var duration = 1400;
    var start = null;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = toFa(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  if ("IntersectionObserver" in window) {
    var counterObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateCounter(entry.target);
          counterObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.5 });
    counters.forEach(function (el) { counterObserver.observe(el); });
  } else {
    counters.forEach(animateCounter);
  }

  /* ---------- Fee calculator (animated counting, slider-synced) ---------- */
  var amountInput = document.getElementById("amountInput");
  var amountRange = document.getElementById("amountRange");
  var calcAmount = document.getElementById("calcAmount");
  var calcFeeEl = document.getElementById("calcFee");
  var calcTotal = document.getElementById("calcTotal");
  var calcNote = document.getElementById("calcNote");
  var quickBtns = document.querySelectorAll(".calc-quick button");

  // Animated number counting: ease displayed values toward target over ~300ms.
  var displayed = { amount: 400000, fee: 4000, total: 404000 };
  var calcRaf = null;
  function animateCalc(targets) {
    if (reduceMotion || typeof requestAnimationFrame !== "function") {
      displayed = { amount: targets.amount, fee: targets.fee, total: targets.total };
      calcAmount.textContent = toFa(targets.amount) + " تومان";
      calcFeeEl.textContent = toFa(targets.fee) + " تومان";
      calcTotal.textContent = toFa(targets.total) + " تومان";
      return;
    }
    if (calcRaf) cancelAnimationFrame(calcRaf);
    var from = { amount: displayed.amount, fee: displayed.fee, total: displayed.total };
    var start = null, duration = 300;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      displayed.amount = Math.round(from.amount + (targets.amount - from.amount) * eased);
      displayed.fee = Math.round(from.fee + (targets.fee - from.fee) * eased);
      displayed.total = Math.round(from.total + (targets.total - from.total) * eased);
      calcAmount.textContent = toFa(displayed.amount) + " تومان";
      calcFeeEl.textContent = toFa(displayed.fee) + " تومان";
      calcTotal.textContent = toFa(displayed.total) + " تومان";
      if (p < 1) { calcRaf = requestAnimationFrame(step); }
      else { displayed = { amount: targets.amount, fee: targets.fee, total: targets.total }; }
    }
    calcRaf = requestAnimationFrame(step);
  }

  function syncRange(amount) {
    if (!amountRange) return;
    var clamped = Math.max(0, Math.min(5000000, amount));
    amountRange.value = String(clamped);
    amountRange.style.setProperty("--fill", (clamped / 5000000 * 100) + "%");
  }

  function updateCalculator() {
    var amount = parseInt(amountInput.value, 10);
    if (!isFinite(amount) || amount < 0) amount = 0;
    var fee = calcFee(amount);
    var total = amount + fee;
    animateCalc({ amount: amount, fee: fee, total: total });
    syncRange(amount);
    if (amount <= 0) {
      calcNote.textContent = "مبلغ کالا را وارد کنید تا کارمزد محاسبه شود.";
    } else if (fee === 2000 && amount > 0) {
      calcNote.textContent = "کارمزد به حداقل ۲٬۰۰۰ تومان رسیده است.";
    } else {
      calcNote.textContent = "برای کالای " + toFa(amount) + " تومانی فقط " + toFa(fee) + " تومان کارمزد می‌پردازید.";
    }
  }

  amountInput.addEventListener("input", function () {
    quickBtns.forEach(function (b) { b.classList.remove("active"); });
    updateCalculator();
  });
  if (amountRange) {
    amountRange.addEventListener("input", function () {
      quickBtns.forEach(function (b) { b.classList.remove("active"); });
      amountInput.value = amountRange.value;
      updateCalculator();
    });
  }
  quickBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      quickBtns.forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      amountInput.value = btn.getAttribute("data-amount");
      updateCalculator();
    });
  });
  updateCalculator();

  /* ---------- Escrow simulator (step-through demo + dispute branch) ---------- */
  var SIM_MESSAGES = [
    "قدم ۱ از ۵ — لینک پرداخت ساخته شد. برای ادامه، «قدم بعد» را بزنید.",
    "قدم ۲ از ۵ — خریدار پرداخت کرد؛ پول نزد سپرخرید امانت ماند.",
    "قدم ۳ از ۵ — فروشنده کالا را ارسال کرد و کد رهگیری ثبت شد.",
    "قدم ۴ از ۵ — کالا تحویل شد؛ ۷۲ ساعت مهلت بازبینی شروع شد.",
    "قدم ۵ از ۵ — تایید شد! پول به فروشنده آزاد شد. معامله کامل شد ✅"
  ];
  var simPrice = document.getElementById("simPrice");
  var simStepsEl = document.getElementById("simSteps");
  var simStatus = document.getElementById("simStatus");
  var simDisputeBox = document.getElementById("simDispute");
  var simNext = document.getElementById("simNext");
  var simReset = document.getElementById("simReset");
  var simDisputeBtn = document.getElementById("simDisputeBtn");
  var simDisputeBack = document.getElementById("simDisputeBack");
  var simFill = document.getElementById("simProgressFill");
  var simCurrent = 1;
  var simDisputed = false;

  function simAmounts() {
    var amount = parseInt(simPrice.value, 10);
    if (!isFinite(amount) || amount < 0) amount = 0;
    var fee = calcFee(amount);
    return { amount: amount, fee: fee, total: amount + fee, payout: amount };
  }
  function renderSimulator() {
    var v = simAmounts();
    var set = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    set("simAmount", toFa(v.amount) + " تومان");
    set("simFee", toFa(v.fee) + " تومان");
    set("simTotal", toFa(v.total) + " تومان");
    set("simPayout", toFa(v.payout) + " تومان");
    set("simStepTotal", toFa(v.total) + " تومان");
    set("simStepPayout", toFa(v.payout) + " تومان");
    set("simRefund", toFa(v.total) + " تومان");
    if (simFill) simFill.style.width = (simCurrent / 5 * 100) + "%";
    if (simStepsEl) {
      simStepsEl.querySelectorAll(".sim-step").forEach(function (step) {
        var n = parseInt(step.getAttribute("data-step"), 10);
        step.classList.toggle("active", n === simCurrent && !simDisputed);
        step.classList.toggle("done", n < simCurrent && !simDisputed);
      });
    }
    if (simStatus) {
      simStatus.textContent = simDisputed
        ? "اعتراض ثبت شد — معامله متوقف است تا داوری تصمیم بگیرد."
        : SIM_MESSAGES[simCurrent - 1];
    }
    if (simNext) simNext.textContent = simCurrent >= 5 ? "معامله کامل شد ✅" : "قدم بعد ←";
    if (simNext) simNext.disabled = simCurrent >= 5 || simDisputed;
  }
  function simResetAll() {
    simCurrent = 1;
    simDisputed = false;
    if (simDisputeBox) simDisputeBox.hidden = true;
    if (simStepsEl) simStepsEl.hidden = false;
    renderSimulator();
  }
  if (simPrice) {
    simPrice.addEventListener("input", function () {
      document.querySelectorAll("[data-sim-amount]").forEach(function (b) { b.classList.remove("active"); });
      renderSimulator();
    });
    document.querySelectorAll("[data-sim-amount]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll("[data-sim-amount]").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        simPrice.value = btn.getAttribute("data-sim-amount");
        renderSimulator();
      });
    });
  }
  if (simNext) simNext.addEventListener("click", function () {
    if (simCurrent < 5 && !simDisputed) { simCurrent += 1; renderSimulator(); }
  });
  if (simReset) simReset.addEventListener("click", simResetAll);
  if (simDisputeBtn) simDisputeBtn.addEventListener("click", function () {
    simDisputed = true;
    if (simDisputeBox) simDisputeBox.hidden = false;
    renderSimulator();
  });
  if (simDisputeBack) simDisputeBack.addEventListener("click", simResetAll);
  if (simPrice) renderSimulator();

  /* ---------- Live tracking demo timeline ---------- */
  var TRACKING_LABELS = ["ثبت سفارش", "پرداخت و امانت پول", "ارسال شد", "در حال تحویل", "تحویل شد", "پول آزاد شد"];
  var trackingTimeline = document.getElementById("trackingTimeline");
  var trackingStatus = document.getElementById("trackingStatus");
  var trackingPlay = document.getElementById("trackingPlay");
  var trackingCurrent = 0;
  var trackingTimer = null;
  function renderTracking() {
    if (!trackingTimeline) return;
    trackingTimeline.querySelectorAll(".tracking-node").forEach(function (node) {
      var n = parseInt(node.getAttribute("data-node"), 10);
      node.classList.toggle("done", n < trackingCurrent);
      node.classList.toggle("active", n === trackingCurrent);
      var dot = node.querySelector(".node-dot");
      if (dot) dot.textContent = n < trackingCurrent ? "✓" : String(n + 1);
    });
    if (trackingStatus) trackingStatus.textContent = TRACKING_LABELS[trackingCurrent];
    if (trackingPlay) trackingPlay.textContent = trackingTimer ? "⏸ توقف" : "▶ پخش خودکار";
  }
  function trackingStop() {
    if (trackingTimer) { clearInterval(trackingTimer); trackingTimer = null; }
    renderTracking();
  }
  if (trackingTimeline) {
    trackingTimeline.querySelectorAll(".tracking-node").forEach(function (node) {
      node.addEventListener("click", function () {
        trackingStop();
        trackingCurrent = parseInt(node.getAttribute("data-node"), 10);
        renderTracking();
      });
    });
  }
  if (trackingPlay) {
    trackingPlay.addEventListener("click", function () {
      if (trackingTimer) { trackingStop(); return; }
      if (trackingCurrent >= TRACKING_LABELS.length - 1) trackingCurrent = 0;
      trackingTimer = setInterval(function () {
        if (trackingCurrent >= TRACKING_LABELS.length - 1) { trackingStop(); return; }
        trackingCurrent += 1;
        renderTracking();
      }, 900);
      renderTracking();
    });
  }
  if (trackingTimeline) renderTracking();

  /* ---------- Mobile sticky CTA bar (dismissible, ≤900px) ---------- */
  var mobileCta = document.getElementById("mobileCta");
  var mobileCtaClose = document.getElementById("mobileCtaClose");
  var ctaDismissed = false;
  try { ctaDismissed = window.localStorage.getItem("separekharid_cta_dismissed") === "1"; } catch (e) { /* storage unavailable */ }
  function maybeShowMobileCta() {
    if (!mobileCta || ctaDismissed) return;
    var show = window.innerWidth <= 900 && window.scrollY > 500;
    mobileCta.classList.toggle("show", show);
    document.body.classList.toggle("has-mobile-cta", show);
  }
  if (mobileCtaClose) {
    mobileCtaClose.addEventListener("click", function () {
      ctaDismissed = true;
      try { window.localStorage.setItem("separekharid_cta_dismissed", "1"); } catch (e) { /* ignore */ }
      if (mobileCta) mobileCta.classList.remove("show");
      document.body.classList.remove("has-mobile-cta");
    });
  }
  window.addEventListener("scroll", function () { maybeShowMobileCta(); }, { passive: true });
  window.addEventListener("resize", function () { maybeShowMobileCta(); });
  maybeShowMobileCta();

  /* ---------- Order app (full escrow flow, localStorage) ---------- */
  var DEMO_KEY = "separekharid_demo_orders_v1";
  /* The order app is a thin UI over the escrow engine
     (js/escrow-engine.js). All rules — fee, transitions, timeouts,
     dispute, risk — live in the engine; nothing is duplicated here.
     The demo API keeps the old lowercase status names so existing
     callers (and tests) keep working; the engine states are mapped
     through Engine.LEGACY_STATUS. */
  var Engine = (typeof window !== "undefined" && window.SepareKharidEscrow) || null;
  var DEMO_STATUS_LABELS = {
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
  var demoKeyCounter = 0;
  /* Public view of an engine order: same object, legacy status name. */
  function demoView(order) {
    if (!order) return null;
    var view = {};
    for (var k in order) { if (Object.prototype.hasOwnProperty.call(order, k)) view[k] = order[k]; }
    view.status = Engine ? (Engine.LEGACY_STATUS[order.status] || "created") : order.status;
    return view;
  }
  function legacyStatus(status) {
    return Engine ? (Engine.LEGACY_STATUS[status] || "created") : status;
  }
  var demoStore = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 };
  var demoFilter = "all";
  var demoCurrentCode = null;
  var demoCurrentRequestCode = null;
  function demoStorage() {
    try { return window.localStorage; } catch (e) { return null; }
  }
  function demoLoad() {
    var s = demoStorage();
    if (!s) return;
    try {
      var raw = s.getItem(DEMO_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && Array.isArray(data.orders)) {
        demoStore = data;
        /* Migrate orders stored by older demo versions (lowercase
           statuses, no ledger) through the engine. */
        if (Engine) demoStore.orders = demoStore.orders.map(function (o) { return Engine.migrateLegacyOrder(o); });
        if (!demoStore.seq) demoStore.seq = 1000;
        /* Requests were added later: older stored data has none. */
        if (!Array.isArray(demoStore.requests)) demoStore.requests = [];
        if (Engine) {
          demoStore.requests = demoStore.requests.map(function (r) { return Engine.migrateLegacyRequest(r); });
          demoStore.requests.forEach(function (r) { Engine.checkRequestTimeouts(r, Date.now()); });
        }
        if (!demoStore.reqSeq) demoStore.reqSeq = 1000;
        /* Sellers were added later: older stored data has none. */
        if (!Array.isArray(demoStore.sellers)) demoStore.sellers = [];
        if (Engine) demoStore.sellers = demoStore.sellers.map(function (s) { return Engine.migrateLegacySeller(s); });
      }
    } catch (e) { demoStore = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 }; }
  }
  function demoSave() {
    var s = demoStorage();
    if (!s) return;
    try { s.setItem(DEMO_KEY, JSON.stringify(demoStore)); } catch (e) { /* storage full/unavailable */ }
  }
  function demoFindRaw(code) {
    if (!code) return null;
    code = String(code).trim().toUpperCase();
    for (var i = 0; i < demoStore.orders.length; i++) {
      if (demoStore.orders[i].code === code) return demoStore.orders[i];
    }
    return null;
  }
  function demoFind(code) { return demoView(demoFindRaw(code)); }
  /* Seller history aggregated from this browser's demo orders —
     the engine turns it into a risk score at order creation. */
  function demoSellerStats(sellerName) {
    var name = String(sellerName || "").trim();
    var orders = 0, completed = 0, disputes = 0, sum = 0;
    demoStore.orders.forEach(function (o) {
      if (o.seller !== name) return;
      orders += 1; sum += o.price || 0;
      if (o.status === "RELEASED") completed += 1;
      if (o.status === "DISPUTED" || o.status === "ARBITRATION" || o.status === "REFUNDED") disputes += 1;
    });
    return { orders: orders, completed: completed, disputes: disputes, avgPrice: orders ? Math.round(sum / orders) : 0 };
  }
  function demoCreate(seller, product, price) {
    price = parseInt(price, 10);
    if (!isFinite(price) || price < 0) price = 0;
    if (!Engine) return null;
    demoStore.seq += 1;
    /* Link the order to the seller's registered payout card when
       this seller registered one (matched by name). */
    var reg = demoFindSellerByName(seller);
    var order = Engine.createOrder({
      code: "SK-" + demoStore.seq,
      seller: seller, product: product, price: price,
      sellerStats: demoSellerStats(seller),
      sellerId: reg ? reg.id : null,
      sellerPayoutCard: reg ? reg.payoutCard : null,
      sellerBank: reg ? reg.payoutBank : null
    });
    demoStore.orders.unshift(order);
    demoSave();
    return demoView(order);
  }
  /* One engine call, one fresh idempotency key per user action.
     Invalid transitions throw inside the engine and become null,
     matching the old demo contract. */
  function demoApply(code, fn) {
    var order = demoFindRaw(code);
    if (!order || !Engine) return null;
    try {
      demoKeyCounter += 1;
      var res = fn(order);
      if (!res) return null;
      demoSave();
      return demoView(order);
    } catch (e) { return null; }
  }
  function demoPay(code, receiptRef) {
    return demoApply(code, function (o) { return Engine.pay(o, receiptRef, { now: Date.now(), actor: "buyer", idempotencyKey: "demo-pay-" + code + "-" + demoKeyCounter }); });
  }
  /* Buyer submits the transfer receipt: the reference AND the
     receipt image are both required. This only RECORDS the receipt
     on the order (status stays CREATED); the money is held only
     after the operator verifies the transfer in the admin panel
     (verify payment → Engine.pay). The image lives on this device
     and must also be sent in the DM — the site cannot receive it. */
  function demoSubmitReceipt(code, receiptRef, receiptImage) {
    var order = demoFindRaw(code);
    if (!order || !Engine) return null;
    var ref = String(receiptRef || "").trim();
    var digits = ref.replace(/\D/g, "");
    if (!ref || digits.length < 6) return null;
    if (!receiptImage || typeof receiptImage !== "string" || receiptImage.indexOf("data:image/") !== 0) return null;
    order.receiptRef = ref;
    order.receiptImage = receiptImage;
    order.receiptSubmittedAt = Date.now();
    demoSave();
    return demoView(order);
  }
  /* Ready-to-send DM text after the receipt is submitted: the buyer
     sends this in the DM where they were talking, with the receipt
     image attached. */
  function demoPayDmText(order) {
    return "سلام، واریز رو انجام دادم.\n" +
      "کد سفارش: " + order.code + "\n" +
      "مبلغ واریز: " + toFa(order.total) + " تومان\n" +
      "شماره پیگیری بانکی: " + order.receiptRef + "\n" +
      "تصویر رسید رو همین‌جا ضمیمه می‌کنم.";
  }
  function demoShip(code, tracking) {
    if (!tracking || !String(tracking).trim()) return null;
    return demoApply(code, function (o) { return Engine.ship(o, tracking, { now: Date.now(), actor: "seller", idempotencyKey: "demo-ship-" + code + "-" + demoKeyCounter }); });
  }
  function demoConfirm(code) {
    return demoApply(code, function (o) { return Engine.confirm(o, { now: Date.now(), actor: "buyer", idempotencyKey: "demo-confirm-" + code + "-" + demoKeyCounter }); });
  }
  function demoDispute(code, reason) {
    return demoApply(code, function (o) { return Engine.dispute(o, reason || "کالا به دستم نرسید", { now: Date.now(), actor: "buyer", idempotencyKey: "demo-dispute-" + code + "-" + demoKeyCounter }); });
  }
  function demoRefund(code) {
    return demoApply(code, function (o) {
      var ev = Engine.evidenceFromReason(o.disputeReason);
      return Engine.arbitrate(o, ev, { now: Date.now(), actor: "arbitrator", idempotencyKey: "demo-arbitrate-" + code + "-" + demoKeyCounter });
    });
  }
  function demoList(filter) {
    var all = demoStore.orders.slice();
    if (!filter || filter === "all") return all.map(demoView);
    return all.filter(function (o) { return legacyStatus(o.status) === filter; }).map(demoView);
  }
  function demoReset() {
    demoStore = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 };
    demoCurrentCode = null;
    demoCurrentRequestCode = null;
    demoSave();
  }

  /* ---------- Seller payout-card registration (demo API) ---------- */
  /* Sellers register the card the settlement goes to. The full
     number lives only in the demo store (localStorage); every
     display uses the masked form from the engine. */
  function demoFindSellerByName(name) {
    var n = String(name || "").trim();
    if (!n) return null;
    for (var i = 0; i < demoStore.sellers.length; i++) {
      if (demoStore.sellers[i].name === n) return demoStore.sellers[i];
    }
    return null;
  }
  function demoFindSellerByHandle(handle) {
    if (!Engine) return null;
    var key = Engine.normalizeHandle(handle);
    if (!key) return null;
    for (var i = 0; i < demoStore.sellers.length; i++) {
      if (demoStore.sellers[i].handleKey === key) return demoStore.sellers[i];
    }
    return null;
  }
  function demoRegisterSeller(name, handle, payoutCard) {
    if (!Engine) return null;
    var seller = Engine.registerSeller({ name: name, instagramHandle: handle, payoutCard: payoutCard });
    /* One record per handle: re-registering replaces the old card. */
    demoStore.sellers = demoStore.sellers.filter(function (s) { return s.handleKey !== seller.handleKey; });
    demoStore.sellers.unshift(seller);
    demoSave();
    return Engine.publicSeller(seller);
  }
  function demoListSellers() {
    if (!Engine) return [];
    return demoStore.sellers.map(function (s) { return Engine.publicSeller(s); });
  }

  /* ---------- Buyer-initiated requests (demo API over the engine) ---------- */
  var REQUEST_STATUS_LABELS = {
    REQUESTED: "در انتظار پاسخ فروشنده",
    ACCEPTED: "قبول شد — سفارش ساخته شد",
    DECLINED: "رد شد",
    EXPIRED: "منقضی شد (۲۴ ساعت بدون پاسخ)"
  };
  function demoRequestView(req) {
    if (!req) return null;
    var view = {};
    for (var k in req) { if (Object.prototype.hasOwnProperty.call(req, k)) view[k] = req[k]; }
    return view;
  }
  function demoFindRequestRaw(code) {
    if (!code) return null;
    code = String(code).trim().toUpperCase();
    for (var i = 0; i < demoStore.requests.length; i++) {
      if (demoStore.requests[i].code === code) return demoStore.requests[i];
    }
    return null;
  }
  function demoFindRequest(code) { return demoRequestView(demoFindRequestRaw(code)); }
  function demoCreateRequest(sellerHandle, product, price, buyerName) {
    price = parseInt(price, 10);
    if (!isFinite(price) || price < 0) price = 0;
    if (!Engine) return null;
    demoStore.reqSeq += 1;
    var req = Engine.createRequest({
      code: "RQ-" + demoStore.reqSeq,
      sellerHandle: sellerHandle, product: product, price: price, buyerName: buyerName
    });
    demoStore.requests.unshift(req);
    demoSave();
    return demoRequestView(req);
  }
  /* Seller accepts: the engine creates the order (CREATED) linked
     to the request; the normal demo flow then continues from it. */
  function demoAcceptRequest(code) {
    var req = demoFindRequestRaw(code);
    if (!req || !Engine) return null;
    try {
      demoKeyCounter += 1;
      demoStore.seq += 1;
      /* The accepting seller's registered payout card (if any)
         becomes the order's settlement card. */
      var regSeller = demoFindSellerByHandle(req.sellerHandle);
      var res = Engine.acceptRequest(req, {
        now: Date.now(), actor: "seller",
        orderCode: "SK-" + demoStore.seq,
        sellerStats: demoSellerStats(req.sellerHandle),
        sellerId: regSeller ? regSeller.id : null,
        sellerPayoutCard: regSeller ? regSeller.payoutCard : null,
        sellerBank: regSeller ? regSeller.payoutBank : null,
        idempotencyKey: "demo-accept-" + code + "-" + demoKeyCounter
      });
      if (res.applied && res.order) {
        demoStore.orders.unshift(res.order);
        demoCurrentCode = res.order.code;
        demoSave();
        return demoView(res.order);
      }
      return null;
    } catch (e) { return null; }
  }
  function demoDeclineRequest(code) {
    var req = demoFindRequestRaw(code);
    if (!req || !Engine) return null;
    try {
      demoKeyCounter += 1;
      Engine.declineRequest(req, {
        now: Date.now(), actor: "seller",
        idempotencyKey: "demo-decline-" + code + "-" + demoKeyCounter
      });
      demoSave();
      return demoRequestView(req);
    } catch (e) { return null; }
  }
  function demoListRequests() { return demoStore.requests.map(demoRequestView); }
  /* The ready-to-send DM text for a request (buyer → seller). */
  function demoDmText(req) {
    return "سلام، می‌خوام این خرید رو با پرداخت امن سپرخرید انجام بدم.\n" +
      "کالا: " + req.product + " — قیمت: " + toFa(req.price) + " تومان (کارمزد ۱٪: " + toFa(req.fee) + " تومان)\n" +
      "کد درخواست: " + req.code + "\n" +
      "اگه قبول می‌کنی، لینک پرداخت امن رو بفرست.";
  }

  /* Demo UI */
  var demoSellerForm = document.getElementById("demoSellerForm");
  var demoLinkBox = document.getElementById("demoLinkBox");
  var demoLinkCode = document.getElementById("demoLinkCode");
  var demoCopyBtn = document.getElementById("demoCopyBtn");
  var demoCopyMsg = document.getElementById("demoCopyMsg");
  var demoOpenAsBuyerBtn = document.getElementById("demoOpenAsBuyerBtn");
  var demoCodeInput = document.getElementById("demoCodeInput");
  var demoOpenBtn = document.getElementById("demoOpenBtn");
  var demoBuyerMsg = document.getElementById("demoBuyerMsg");
  var demoOrderDetail = document.getElementById("demoOrderDetail");
  var demoBuyerEmpty = document.getElementById("demoBuyerEmpty");
  var demoOrdersList = document.getElementById("demoOrdersList");
  var demoOrdersEmpty = document.getElementById("demoOrdersEmpty");
  var demoResetBtn = document.getElementById("demoResetBtn");
  var demoLastCreated = null;
  /* Receipt image the buyer picked but has not submitted yet — kept
     in memory only until the payment is submitted. */
  var demoPendingReceipt = null; // { code, dataUrl }

  function demoSetMsg(el, txt, isError) {
    if (!el) return;
    el.textContent = txt || "";
    el.classList.toggle("error", !!isError);
  }
  /* Copy text to the clipboard; falls back to showing the text when
     the clipboard API is unavailable (in-app browsers, old devices). */
  function copyText(text, msgEl, doneMsg) {
    function done() { if (msgEl) msgEl.textContent = doneMsg || "✓ کپی شد."; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { if (msgEl) msgEl.textContent = text; });
    } else if (msgEl) { msgEl.textContent = text; }
  }
  function demoRenderOrders() {
    if (!demoOrdersList) return;
    var list = demoList(demoFilter);
    demoOrdersList.innerHTML = "";
    if (demoOrdersEmpty) demoOrdersEmpty.hidden = list.length > 0;
    list.forEach(function (o) {
      var li = document.createElement("li");
      li.className = "demo-order";
      var main = document.createElement("div");
      main.className = "demo-order-main";
      var strong = document.createElement("strong");
      strong.textContent = o.product;
      var span = document.createElement("span");
      span.textContent = o.seller + " · " + o.code;
      main.appendChild(strong);
      main.appendChild(span);
      var badge = document.createElement("span");
      badge.className = "demo-status-badge";
      badge.setAttribute("data-status", o.status);
      badge.textContent = DEMO_STATUS_LABELS[o.status];
      var price = document.createElement("span");
      price.className = "demo-order-price";
      price.textContent = toFa(o.total) + " تومان";
      var openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "btn btn-ghost btn-sm";
      openBtn.textContent = "باز کردن";
      openBtn.setAttribute("data-open-code", o.code);
      li.appendChild(main);
      li.appendChild(badge);
      li.appendChild(price);
      li.appendChild(openBtn);
      demoOrdersList.appendChild(li);
    });
  }
  function demoRenderDetail() {
    if (!demoOrderDetail) return;
    var order = demoFind(demoCurrentCode);
    if (!order) {
      demoOrderDetail.hidden = true;
      if (demoBuyerEmpty) demoBuyerEmpty.hidden = false;
      return;
    }
    demoOrderDetail.hidden = false;
    if (demoBuyerEmpty) demoBuyerEmpty.hidden = true;
    var set = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    set("demoDetailProduct", order.product);
    set("demoDetailSeller", order.seller);
    set("demoDetailCode", order.code);
    set("demoDetailPrice", toFa(order.price) + " تومان");
    set("demoDetailFee", toFa(order.fee) + " تومان");
    set("demoDetailTotal", toFa(order.total) + " تومان");
    var badge = document.getElementById("demoStatusBadge");
    if (badge) {
      badge.setAttribute("data-status", order.status);
      badge.textContent = DEMO_STATUS_LABELS[order.status];
    }
    var trackingRow = document.getElementById("demoDetailTracking");
    if (trackingRow) {
      trackingRow.hidden = !order.tracking;
      set("demoDetailTrackingCode", order.tracking);
    }
    /* Bank transfer receipt (submitted by the buyer at payment) and
       the seller's registered payout card (masked) the settlement
       goes to. */
    var receiptRow = document.getElementById("demoDetailReceipt");
    if (receiptRow) {
      receiptRow.hidden = !order.receiptRef;
      set("demoDetailReceiptRef", order.receiptRef);
    }
    /* Receipt image attached to the order (buyer's copy on this
       device, or the operator's copy attached in the admin panel). */
    var receiptImgRow = document.getElementById("demoDetailReceiptImg");
    if (receiptImgRow) {
      receiptImgRow.hidden = !order.receiptImage;
      var receiptImgLink = document.getElementById("demoDetailReceiptImgLink");
      var receiptImgEl = document.getElementById("demoDetailReceiptImgEl");
      if (receiptImgLink && receiptImgEl && order.receiptImage) {
        receiptImgLink.href = order.receiptImage;
        receiptImgEl.src = order.receiptImage;
      }
    }
    var payoutRow = document.getElementById("demoDetailPayout");
    if (payoutRow) {
      payoutRow.hidden = !order.payoutCardMasked;
      set("demoDetailPayoutCard", order.payoutCardMasked + (order.payoutBank ? " (" + order.payoutBank + ")" : ""));
    }
    /* Risk score (from the engine) and the audit ledger (last 3 entries). */
    var riskEl = document.getElementById("demoRiskLine");
    if (riskEl) {
      if (order.risk) {
        var bandFa = { LOW: "کم", MEDIUM: "متوسط", HIGH: "بالا" }[order.risk.band] || "متوسط";
        riskEl.textContent = "ریسک فروشنده: " + toFa(order.risk.score) + " از ۱۰۰ (" + bandFa + ")" +
          (order.risk.band === "HIGH" ? " — این سفارش نیازمند بررسی دستی است." : "");
        riskEl.hidden = false;
      } else { riskEl.hidden = true; }
    }
    var ledgerBox = document.getElementById("demoLedgerBox");
    var ledgerList = document.getElementById("demoLedgerList");
    if (ledgerBox && ledgerList) {
      var EV_FA = { ORDER_CREATED: "ساخت سفارش", REQUEST_CREATED: "ثبت درخواست پرداخت امن", REQUEST_ACCEPTED: "قبول درخواست — ساخت سفارش", PAY: "پرداخت", SHIP: "ارسال", MARK_DELIVERED: "تحویل", CONFIRM: "تایید و آزادسازی", DISPUTE: "اعتراض", START_ARBITRATION: "شروع داوری", ARBITRATE: "رای داوری", CANCEL: "لغو", TIMEOUT: "مهلت", MIGRATED: "مهاجرت" };
      ledgerList.innerHTML = "";
      (order.ledger || []).slice(-3).forEach(function (e) {
        var li = document.createElement("li");
        li.textContent = (EV_FA[e.event] || e.event) + " — " + (e.from || "—") + " ← " + e.to;
        ledgerList.appendChild(li);
      });
      ledgerBox.hidden = !(order.ledger && order.ledger.length);
    }
    /* Settlement card is shown only at the payment step (order awaiting payment). */
    var settlementBox = document.getElementById("demoSettlementBox");
    if (settlementBox) settlementBox.hidden = order.status !== "created";
    var actions = document.getElementById("demoActions");
    var disputeForm = document.getElementById("demoDisputeForm");
    var arbitration = document.getElementById("demoArbitration");
    if (disputeForm) disputeForm.hidden = true;
    if (arbitration) arbitration.hidden = order.status !== "disputed";
    if (order.status === "disputed") {
      var arbText = document.getElementById("demoArbitrationText");
      if (arbText) arbText.textContent = "اعتراض خریدار با دلیل «" + (order.disputeReason || "—") + "» ثبت شد. داوری مدارک هر دو طرف را بررسی می‌کند.";
    }
    if (!actions) return;
    actions.innerHTML = "";
    function actionBtn(label, cls, action) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn " + cls;
      b.textContent = label;
      b.setAttribute("data-demo-action", action);
      actions.appendChild(b);
    }
    if (order.status === "created") {
      if (order.receiptRef && order.receiptImage) {
        /* Receipt already submitted: show the DM text the buyer
           sends in the DM (with the receipt image attached) and
           the saved thumbnail. The order stays CREATED until the
           operator verifies the transfer in the admin panel. */
        var submitted = document.createElement("div");
        submitted.className = "demo-receipt-submitted";
        var okMsg = document.createElement("p");
        okMsg.className = "demo-msg";
        okMsg.textContent = "✓ رسید شما ثبت شد — در انتظار تایید واریز توسط اپراتور. پول هنوز آزاد نشده است.";
        submitted.appendChild(okMsg);
        var dmPara = document.createElement("p");
        dmPara.className = "demo-dm";
        dmPara.textContent = demoPayDmText(order);
        submitted.appendChild(dmPara);
        var dmCopyBtn = document.createElement("button");
        dmCopyBtn.type = "button";
        dmCopyBtn.className = "btn btn-ghost btn-sm";
        dmCopyBtn.textContent = "کپی پیام دایرکت";
        var dmCopyMsg = document.createElement("p");
        dmCopyMsg.className = "demo-copy-msg";
        dmCopyBtn.addEventListener("click", function () {
          copyText(demoPayDmText(order), dmCopyMsg, "✓ پیام دایرکت کپی شد.");
        });
        submitted.appendChild(dmCopyBtn);
        submitted.appendChild(dmCopyMsg);
        var dmNote = document.createElement("p");
        dmNote.className = "small-note";
        dmNote.textContent = "این پیام را در همان دایرکتی که با فروشنده صحبت می‌کردید بفرستید و تصویر رسید را هم ضمیمه کنید — سایت نمی‌تواند تصویر رسید را مستقیم دریافت کند؛ تصویر فقط روی همین دستگاه ذخیره شده است.";
        submitted.appendChild(dmNote);
        var thumbLink = document.createElement("a");
        thumbLink.href = order.receiptImage;
        thumbLink.target = "_blank";
        thumbLink.rel = "noopener";
        var thumbImg = document.createElement("img");
        thumbImg.src = order.receiptImage;
        thumbImg.alt = "تصویر رسید واریز";
        thumbImg.className = "receipt-thumb";
        thumbLink.appendChild(thumbImg);
        submitted.appendChild(thumbLink);
        actions.appendChild(submitted);
      } else {
        /* Payment step: transfer card-to-card to the escrow card
           above, then submit BOTH the bank transfer reference and
           the receipt image. Without both, nothing is recorded. */
        var receiptForm = document.createElement("div");
        receiptForm.className = "demo-receipt-form";
        var refLabel = document.createElement("label");
        refLabel.className = "demo-field";
        var refSpan = document.createElement("span");
        refSpan.textContent = "شماره پیگیری/ارجاع بانکی واریز (حداقل ۶ رقم)";
        var receiptInput = document.createElement("input");
        receiptInput.type = "text";
        receiptInput.id = "demoReceiptInput";
        receiptInput.placeholder = "مثلاً 123456789";
        receiptInput.setAttribute("dir", "ltr");
        receiptInput.setAttribute("inputmode", "numeric");
        refLabel.appendChild(refSpan);
        refLabel.appendChild(receiptInput);
        receiptForm.appendChild(refLabel);
        var fileLabel = document.createElement("label");
        fileLabel.className = "receipt-file-label";
        fileLabel.textContent = "تصویر رسید واریز (عکس یا اسکرین‌شات) — الزامی";
        var fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.id = "demoReceiptFile";
        fileInput.className = "receipt-file-input";
        fileInput.setAttribute("accept", "image/*");
        var previewImg = document.createElement("img");
        previewImg.id = "demoReceiptPreview";
        previewImg.className = "receipt-preview";
        previewImg.alt = "پیش‌نمایش تصویر رسید";
        previewImg.hidden = true;
        /* Restore a just-picked image after a re-render. */
        if (demoPendingReceipt && demoPendingReceipt.code === order.code) {
          previewImg.src = demoPendingReceipt.dataUrl;
          previewImg.hidden = false;
        }
        fileInput.addEventListener("change", function () {
          var file = fileInput.files && fileInput.files[0];
          if (!file) {
            demoPendingReceipt = null;
            previewImg.hidden = true;
            previewImg.removeAttribute("src");
            return;
          }
          var Receipt = (typeof window !== "undefined" && window.SepareKharidReceipt) || null;
          if (!Receipt) {
            demoSetMsg(demoBuyerMsg, "بارگذاری تصویر در این مرورگر ممکن نیست.", true);
            return;
          }
          Receipt.compressImageFile(file, function (err, dataUrl) {
            if (err) {
              demoSetMsg(demoBuyerMsg, "تصویر رسید خوانده نشد — یک فایل تصویری معتبر انتخاب کنید.", true);
              return;
            }
            demoPendingReceipt = { code: order.code, dataUrl: dataUrl };
            previewImg.src = dataUrl;
            previewImg.hidden = false;
            demoSetMsg(demoBuyerMsg, "");
          });
        });
        receiptForm.appendChild(fileLabel);
        receiptForm.appendChild(fileInput);
        receiptForm.appendChild(previewImg);
        var submitBtn = document.createElement("button");
        submitBtn.type = "button";
        submitBtn.className = "btn btn-primary";
        submitBtn.textContent = "ثبت رسید پرداخت — " + toFa(order.total) + " تومان";
        submitBtn.setAttribute("data-demo-action", "submit-receipt");
        receiptForm.appendChild(submitBtn);
        var receiptNote = document.createElement("p");
        receiptNote.className = "small-note";
        receiptNote.textContent = "اول مبلغ را کارت‌به‌کارت به کارت سپرخرید بالا واریز کنید، بعد شماره پیگیری بانکی و تصویر رسید را اینجا ثبت کنید. هر دو لازم است؛ بدون تصویر رسید، پرداخت ثبت نمی‌شود.";
        receiptForm.appendChild(receiptNote);
        actions.appendChild(receiptForm);
      }
    } else if (order.status === "held") {
      var wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;gap:.5rem;flex-wrap:wrap;width:100%";
      var input = document.createElement("input");
      input.type = "text";
      input.id = "demoTrackingInput";
      input.placeholder = "کد رهگیری پستی، مثلاً 12345678901";
      input.style.cssText = "flex:1;min-width:180px;font-family:inherit;font-size:1rem;padding:.7rem 1rem;border:2px solid rgba(255,255,255,.16);border-radius:14px;background:rgba(0,0,0,.32);color:#fff;min-height:48px";
      input.setAttribute("dir", "ltr");
      var shipBtn = document.createElement("button");
      shipBtn.type = "button";
      shipBtn.className = "btn btn-primary";
      shipBtn.textContent = "ثبت ارسال";
      shipBtn.setAttribute("data-demo-action", "ship");
      wrap.appendChild(input);
      wrap.appendChild(shipBtn);
      actions.appendChild(wrap);
    } else if (order.status === "shipped" || order.status === "delivered") {
      actionBtn("✓ تایید تحویل کالا", "btn-primary", "confirm");
      actionBtn("ثبت اعتراض", "btn-ghost", "dispute");
    } else if (order.status === "released") {
      var done = document.createElement("p");
      done.className = "demo-msg";
      done.textContent = order.payoutCardMasked
        ? "✅ پول به کارت تسویه فروشنده (" + order.payoutCardMasked + ") آزاد شد — معامله کامل شد."
        : "✅ پول به فروشنده آزاد شد — معامله کامل شد.";
      actions.appendChild(done);
    } else if (order.status === "refunded") {
      var refunded = document.createElement("p");
      refunded.className = "demo-msg";
      refunded.textContent = "↩️ مبلغ کامل " + toFa(order.total) + " تومان به خریدار برگشت.";
      actions.appendChild(refunded);
    }
  }
  function demoOpenOrder(code) {
    var order = demoFind(code);
    if (!order) {
      demoSetMsg(demoBuyerMsg, "سفارشی با این کد پیدا نشد. کد را بررسی کنید.", true);
      return false;
    }
    demoCurrentCode = order.code;
    demoSetMsg(demoBuyerMsg, "");
    demoRenderDetail();
    return true;
  }
  function demoRefresh() {
    demoRenderOrders();
    demoRenderDetail();
  }
  if (demoSellerForm) {
    demoSellerForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var seller = document.getElementById("demoSellerName").value;
      var product = document.getElementById("demoProduct").value;
      var price = document.getElementById("demoPrice").value;
      var order = demoCreate(seller, product, price);
      demoLastCreated = order.code;
      if (demoLinkCode) demoLinkCode.textContent = order.code;
      if (demoLinkBox) demoLinkBox.hidden = false;
      if (demoCopyMsg) demoCopyMsg.textContent = "";
      demoCurrentCode = order.code;
      demoRefresh();
      if (demoLinkBox && typeof demoLinkBox.scrollIntoView === "function") demoLinkBox.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    });
  }
  if (demoCopyBtn) {
    demoCopyBtn.addEventListener("click", function () {
      var link = "separekharid.ir/pay/" + (demoLastCreated || "");
      function done() { if (demoCopyMsg) demoCopyMsg.textContent = "✓ لینک کپی شد."; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(done, function () { if (demoCopyMsg) demoCopyMsg.textContent = "لینک: " + link; });
      } else if (demoCopyMsg) { demoCopyMsg.textContent = "لینک: " + link; }
    });
  }
  /* ---------- Buyer / seller role toggle ---------- */
  var demoRoleBuyerBtn = document.getElementById("demoRoleBuyer");
  var demoRoleSellerBtn = document.getElementById("demoRoleSeller");
  var demoSellerPanel = document.getElementById("demoSellerPanel");
  var demoBuyerRequestPanel = document.getElementById("demoBuyerRequestPanel");
  function demoSetRole(role) {
    var buyer = role !== "seller";
    if (demoRoleBuyerBtn) { demoRoleBuyerBtn.classList.toggle("active", buyer); demoRoleBuyerBtn.setAttribute("aria-pressed", buyer ? "true" : "false"); }
    if (demoRoleSellerBtn) { demoRoleSellerBtn.classList.toggle("active", !buyer); demoRoleSellerBtn.setAttribute("aria-pressed", !buyer ? "true" : "false"); }
    if (demoBuyerRequestPanel) demoBuyerRequestPanel.hidden = !buyer;
    if (demoSellerPanel) demoSellerPanel.hidden = buyer;
  }
  if (demoRoleBuyerBtn) demoRoleBuyerBtn.addEventListener("click", function () { demoSetRole("buyer"); });
  if (demoRoleSellerBtn) demoRoleSellerBtn.addEventListener("click", function () { demoSetRole("seller"); });

  /* ---------- Buyer request form ---------- */
  var demoRequestForm = document.getElementById("demoRequestForm");
  var demoRequestBox = document.getElementById("demoRequestBox");
  function demoShowRequest(req) {
    if (!demoRequestBox || !req) return;
    demoCurrentRequestCode = req.code;
    var codeEl = document.getElementById("demoRequestCode");
    var statusEl = document.getElementById("demoRequestStatus");
    var dmEl = document.getElementById("demoDmText");
    var warnEl = document.getElementById("demoDeclineWarning");
    var msgEl = document.getElementById("demoRequestMsg");
    if (codeEl) codeEl.textContent = req.code;
    if (statusEl) statusEl.textContent = REQUEST_STATUS_LABELS[req.status] || req.status;
    if (dmEl) dmEl.textContent = demoDmText(req);
    if (warnEl) warnEl.hidden = req.status !== "DECLINED";
    if (msgEl) msgEl.textContent = "";
    var dmCopy = document.getElementById("demoDmCopyMsg");
    if (dmCopy) dmCopy.textContent = "";
    demoRequestBox.hidden = false;
  }
  if (demoRequestForm) {
    demoRequestForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var seller = document.getElementById("demoReqSeller").value;
      var product = document.getElementById("demoReqProduct").value;
      var price = document.getElementById("demoReqPrice").value;
      var buyer = document.getElementById("demoReqBuyer").value;
      var req = demoCreateRequest(seller, product, price, buyer);
      if (!req) return;
      demoShowRequest(req);
      if (demoRequestBox && typeof demoRequestBox.scrollIntoView === "function") demoRequestBox.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    });
  }
  var demoCopyDmBtn = document.getElementById("demoCopyDmBtn");
  if (demoCopyDmBtn) {
    demoCopyDmBtn.addEventListener("click", function () {
      var dmEl = document.getElementById("demoDmText");
      var msgEl = document.getElementById("demoDmCopyMsg");
      var text = dmEl ? dmEl.textContent : "";
      function done() { if (msgEl) msgEl.textContent = "✓ پیام دایرکت کپی شد."; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { if (msgEl) msgEl.textContent = text; });
      } else if (msgEl) { msgEl.textContent = text; }
    });
  }
  var demoAcceptBtn = document.getElementById("demoAcceptBtn");
  if (demoAcceptBtn) {
    demoAcceptBtn.addEventListener("click", function () {
      if (!demoCurrentRequestCode) return;
      var order = demoAcceptRequest(demoCurrentRequestCode);
      var msgEl = document.getElementById("demoRequestMsg");
      var statusEl = document.getElementById("demoRequestStatus");
      if (order) {
        if (statusEl) statusEl.textContent = REQUEST_STATUS_LABELS.ACCEPTED;
        if (msgEl) msgEl.textContent = "✅ فروشنده درخواست را قبول کرد — سفارش " + order.code + " ساخته شد؛ حالا از پنل خریدار پرداخت کنید.";
        demoRefresh();
        var detail = document.getElementById("demoOrderDetail");
        if (detail && typeof detail.scrollIntoView === "function") detail.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
      } else if (msgEl) { msgEl.textContent = "این درخواست دیگر قابل قبول نیست."; }
    });
  }
  var demoDeclineBtn = document.getElementById("demoDeclineBtn");
  if (demoDeclineBtn) {
    demoDeclineBtn.addEventListener("click", function () {
      if (!demoCurrentRequestCode) return;
      var req = demoDeclineRequest(demoCurrentRequestCode);
      var statusEl = document.getElementById("demoRequestStatus");
      var warnEl = document.getElementById("demoDeclineWarning");
      if (req) {
        if (statusEl) statusEl.textContent = REQUEST_STATUS_LABELS.DECLINED;
        if (warnEl) warnEl.hidden = false;
      }
      demoSave();
    });
  }
  /* Restore the latest pending request after a reload. */
  if (demoStore.requests.length) {
    var latest = demoStore.requests[0];
    if (latest && latest.status === "REQUESTED") demoShowRequest(latest);
  }
  /* ---------- Payout-card registration forms ----------
     Shared by the demo seller panel (demoSellerRegForm) and the
     seller-onboarding section (sellerRegisterForm). Live formatting
     in groups of 4, bank name detected from the BIN, Luhn validation
     on submit — all rules come from the engine. */
  var CARD_FA_ERRORS = {
    EMPTY: "شماره کارت را وارد کنید.",
    NOT_16_DIGITS: "شماره کارت باید ۱۶ رقم باشد.",
    LUHN_FAILED: "شماره کارت معتبر نیست — ارقام را بررسی کنید."
  };
  /* Refreshers for the "registered seller" lines: they must run
     again after demoLoad() restores sellers from localStorage. */
  var cardRegRefreshers = [];
  function wireCardRegistration(ids) {
    var form = document.getElementById(ids.form);
    if (!form || !Engine) return;
    var cardInput = document.getElementById(ids.card);
    var bankEl = document.getElementById(ids.bank);
    var msgEl = document.getElementById(ids.msg);
    var currentEl = ids.current ? document.getElementById(ids.current) : null;
    function showCurrent() {
      if (!currentEl) return;
      var list = demoListSellers();
      if (list.length) {
        var s = list[0];
        currentEl.textContent = "فروشنده ثبت‌شده: " + s.name + " (" + s.instagramHandle + ") — کارت تسویه: " + s.payoutCardMasked + (s.payoutBank ? " (" + s.payoutBank + ")" : "");
        currentEl.hidden = false;
      } else { currentEl.hidden = true; }
    }
    showCurrent();
    cardRegRefreshers.push(showCurrent);
    if (cardInput) {
      cardInput.addEventListener("input", function () {
        var digits = Engine.normalizeCardDigits(cardInput.value).slice(0, 16);
        cardInput.value = Engine.formatCard(digits);
        var bank = Engine.detectBank(digits);
        if (bankEl) bankEl.textContent = digits.length >= 6 ? (bank ? "بانک " + bank : "بانک ناشناخته — اگر شماره درست است، ادامه دهید") : "";
        if (msgEl) { msgEl.textContent = ""; msgEl.classList.remove("error"); }
      });
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = document.getElementById(ids.name).value;
      var handle = document.getElementById(ids.handle).value;
      var check = Engine.validateCard(cardInput ? cardInput.value : "");
      if (!check.valid) {
        if (msgEl) {
          msgEl.textContent = CARD_FA_ERRORS[check.error] || "شماره کارت معتبر نیست.";
          msgEl.classList.add("error");
        }
        return;
      }
      try {
        var seller = demoRegisterSeller(name, handle, check.digits);
        if (msgEl) {
          msgEl.textContent = "✓ کارت تسویه ثبت شد — " + seller.payoutCardMasked + (seller.payoutBank ? " (بانک " + seller.payoutBank + ")" : "") + ". تسویه سفارش‌ها به این کارت انجام می‌شود.";
          msgEl.classList.remove("error");
        }
        showCurrent();
        /* Prefill the seller order form with the registered seller. */
        var sellerNameInput = document.getElementById("demoSellerName");
        if (sellerNameInput && !sellerNameInput.value) sellerNameInput.value = seller.name;
      } catch (err) {
        if (msgEl) {
          msgEl.textContent = err && err.message ? err.message : "ثبت انجام نشد — اطلاعات را بررسی کنید.";
          msgEl.classList.add("error");
        }
      }
    });
  }
  wireCardRegistration({ form: "demoSellerRegForm", name: "demoRegName", handle: "demoRegHandle", card: "demoRegCard", bank: "demoRegBank", msg: "demoRegMsg", current: "demoRegCurrent" });
  wireCardRegistration({ form: "sellerRegisterForm", name: "sellerRegName", handle: "sellerRegHandle", card: "sellerRegCard", bank: "sellerRegBank", msg: "sellerRegMsg", current: null });

  /* Copy settlement card number: digits are read from the page (never hardcoded here). */
  document.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest(".copy-card-btn") : null;
    if (!btn) return;
    var numEl = document.getElementById(btn.getAttribute("data-copy-target"));
    var msgEl = document.getElementById(btn.getAttribute("data-copy-msg"));
    if (!numEl) return;
    var digits = numEl.textContent.replace(/\s+/g, "");
    function done() { if (msgEl) msgEl.textContent = "✓ شماره کارت کپی شد."; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(digits).then(done, function () { if (msgEl) msgEl.textContent = "شماره کارت: " + digits; });
    } else if (msgEl) { msgEl.textContent = "شماره کارت: " + digits; }
  });
  if (demoOpenAsBuyerBtn) {
    demoOpenAsBuyerBtn.addEventListener("click", function () {
      if (demoLastCreated) {
        if (demoCodeInput) demoCodeInput.value = demoLastCreated;
        demoOpenOrder(demoLastCreated);
        var detail = document.getElementById("demoOrderDetail");
        if (detail && typeof detail.scrollIntoView === "function") detail.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
      }
    });
  }
  if (demoOpenBtn) {
    demoOpenBtn.addEventListener("click", function () {
      demoOpenOrder(demoCodeInput ? demoCodeInput.value : "");
    });
  }
  if (demoCodeInput) {
    demoCodeInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); demoOpenOrder(demoCodeInput.value); }
    });
  }
  var demoActionsEl = document.getElementById("demoActions");
  if (demoActionsEl) {
    demoActionsEl.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-demo-action]");
      if (!btn || !demoCurrentCode) return;
      var action = btn.getAttribute("data-demo-action");
      var order = demoFind(demoCurrentCode);
      if (!order) return;
      if (action === "submit-receipt") {
        var receiptInput = document.getElementById("demoReceiptInput");
        var receiptRef = receiptInput ? receiptInput.value : "";
        var pending = (demoPendingReceipt && demoPendingReceipt.code === order.code) ? demoPendingReceipt.dataUrl : null;
        if (!receiptRef || receiptRef.replace(/\D/g, "").length < 6) {
          demoSetMsg(demoBuyerMsg, "شماره پیگیری/ارجاع بانکی را وارد کنید (حداقل ۶ رقم). بدون رسید، پرداخت ثبت نمی‌شود.", true);
          return;
        }
        if (!pending) {
          demoSetMsg(demoBuyerMsg, "تصویر رسید را هم انتخاب کنید (عکس یا اسکرین‌شات واریز). بدون تصویر رسید، پرداخت ثبت نمی‌شود.", true);
          return;
        }
        var submitted = demoSubmitReceipt(order.code, receiptRef, pending);
        if (!submitted) {
          demoSetMsg(demoBuyerMsg, "رسید ثبت نشد — شماره پیگیری و تصویر رسید را بررسی کنید.", true);
          return;
        }
        demoPendingReceipt = null;
        demoSetMsg(demoBuyerMsg, "رسید ثبت شد — در انتظار تایید واریز توسط اپراتور.");
      } else if (action === "ship") {
        var input = document.getElementById("demoTrackingInput");
        var tracking = input ? input.value : "";
        if (!tracking || !tracking.trim()) {
          demoSetMsg(demoBuyerMsg, "کد رهگیری را وارد کنید.", true);
          return;
        }
        demoShip(order.code, tracking);
        demoSetMsg(demoBuyerMsg, "ارسال ثبت شد — کد رهگیری: " + tracking.trim());
      } else if (action === "confirm") {
        demoConfirm(order.code);
        demoSetMsg(demoBuyerMsg, "تحویل تایید شد — پول به فروشنده آزاد شد ✅");
      } else if (action === "dispute") {
        var form = document.getElementById("demoDisputeForm");
        if (form) form.hidden = false;
        demoSetMsg(demoBuyerMsg, "");
        return;
      }
      demoRefresh();
    });
  }
  var demoDisputeFormEl = document.getElementById("demoDisputeForm");
  if (demoDisputeFormEl) {
    demoDisputeFormEl.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!demoCurrentCode) return;
      var reasonEl = document.getElementById("demoDisputeReason");
      demoDispute(demoCurrentCode, reasonEl ? reasonEl.value : "");
      demoSetMsg(demoBuyerMsg, "اعتراض ثبت شد — پرونده به داوری رفت.");
      demoRefresh();
    });
  }
  var demoRefundBtn = document.getElementById("demoRefundBtn");
  if (demoRefundBtn) {
    demoRefundBtn.addEventListener("click", function () {
      if (!demoCurrentCode) return;
      demoRefund(demoCurrentCode);
      demoSetMsg(demoBuyerMsg, "داوری: اعتراض وارد است — مبلغ کامل به خریدار برگشت.");
      demoRefresh();
    });
  }
  document.querySelectorAll("[data-demo-filter]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("[data-demo-filter]").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      demoFilter = btn.getAttribute("data-demo-filter");
      demoRenderOrders();
    });
  });
  if (demoOrdersList) {
    demoOrdersList.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-open-code]");
      if (!btn) return;
      if (demoCodeInput) demoCodeInput.value = btn.getAttribute("data-open-code");
      demoOpenOrder(btn.getAttribute("data-open-code"));
    });
  }
  if (demoResetBtn) {
    demoResetBtn.addEventListener("click", function () {
      demoReset();
      if (demoLinkBox) demoLinkBox.hidden = true;
      if (demoRequestBox) demoRequestBox.hidden = true;
      demoSetMsg(demoBuyerMsg, "");
      demoRefresh();
    });
  }
  demoLoad();
  demoRefresh();
  cardRegRefreshers.forEach(function (fn) { fn(); });

  /* Test hook (used by the jsdom suite; harmless in the browser). */
  window.SepareKharid = {
    calcFee: calcFee, toFa: toFa,
    engine: Engine,
    demo: {
      create: demoCreate, pay: demoPay, ship: demoShip, confirm: demoConfirm,
      dispute: demoDispute, refund: demoRefund, list: demoList, reset: demoReset,
      find: demoFind, open: demoOpenOrder, labels: DEMO_STATUS_LABELS, key: DEMO_KEY,
      submitReceipt: demoSubmitReceipt, payDmText: demoPayDmText,
      createRequest: demoCreateRequest, acceptRequest: demoAcceptRequest,
      declineRequest: demoDeclineRequest, findRequest: demoFindRequest,
      listRequests: demoListRequests, dmText: demoDmText, setRole: demoSetRole,
      registerSeller: demoRegisterSeller, listSellers: demoListSellers,
      findSellerByHandle: demoFindSellerByHandle, findSellerByName: demoFindSellerByName
    }
  };

  /* ---------- FAQ accordion ---------- */
  document.querySelectorAll(".faq-item").forEach(function (item) {
    var q = item.querySelector(".faq-q");
    var a = item.querySelector(".faq-a");
    q.addEventListener("click", function () {
      var isOpen = item.classList.contains("open");
      document.querySelectorAll(".faq-item.open").forEach(function (other) {
        other.classList.remove("open");
        other.querySelector(".faq-a").style.maxHeight = null;
        other.querySelector(".faq-q").setAttribute("aria-expanded", "false");
      });
      if (!isOpen) {
        item.classList.add("open");
        a.style.maxHeight = a.scrollHeight + "px";
        q.setAttribute("aria-expanded", "true");
      }
    });
  });

  /* ---------- Buyer / seller tabs ---------- */
  var tabs = document.querySelectorAll(".tab");
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      tabs.forEach(function (t) {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      document.querySelectorAll(".tab-panel").forEach(function (panel) {
        var show = panel.id === "panel-" + tab.getAttribute("data-tab");
        panel.classList.toggle("active", show);
        panel.hidden = !show;
      });
    });
  });

  /* ---------- Waitlist form ---------- */
  var form = document.getElementById("waitlistForm");
  var msg = document.getElementById("waitlistMsg");
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    msg.hidden = false;
    form.reset();
  });

  /* ---------- Footer year (Persian digits) ---------- */
  var yearEl = document.getElementById("year");
  if (yearEl) {
    try {
      yearEl.textContent = new Intl.DateTimeFormat("fa-IR", { year: "numeric" }).format(new Date());
    } catch (e) {
      yearEl.textContent = "۲۰۲۶";
    }
  }
})();
