(function () {
  "use strict";

  var FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

  /** Convert a number to Persian digits with thousand separators. */
  function toFa(n) {
    return String(n)
      .replace(/\B(?=(\d{3})+(?!\d))/g, "٬")
      .replace(/\d/g, function (d) { return FA_DIGITS[+d]; });
  }

  /** Fee rule: 1% of amount, clamped to [2000, 20000] Toman. */
  function calcFee(amount) {
    if (!isFinite(amount) || amount <= 0) return 0;
    return Math.min(20000, Math.max(2000, Math.round(amount * 0.01)));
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
    } else if (fee === 20000) {
      calcNote.textContent = "کارمزد به سقف ۲۰٬۰۰۰ تومان رسیده است؛ بیشتر از این نمی‌شود!";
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

  /* Test hook (used by the jsdom suite; harmless in the browser). */
  window.SepareKharid = { calcFee: calcFee, toFa: toFa };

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

  /* ---------- Waitlist form (demo only) ---------- */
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
