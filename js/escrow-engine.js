/**
 * SepareKharid — Escrow Engine (canonical implementation)
 * ======================================================
 * A deterministic, dependency-free escrow state machine for secure
 * payment between an Instagram buyer and seller.
 *
 * This file is the SINGLE source of truth for escrow rules. It is used
 * in two places:
 *   1. In the browser (window.SepareKharidEscrow) by the live demo in
 *      js/main.js — the demo calls this engine, it does not duplicate
 *      its rules.
 *   2. On the server (require('../js/escrow-engine.js')) by
 *      server/index.js, which is a thin HTTP wrapper around it.
 *
 * Money is always an integer number of Toman. Times are ms epoch
 * (Date.now()). All transition functions are pure except for the
 * order object they mutate, and every successful transition is
 * appended to the order's audit ledger.
 *
 * STATE MACHINE
 *   CREATED → PAID_HELD → SHIPPED → DELIVERED → RELEASED
 *   DISPUTED → ARBITRATION → REFUNDED | RELEASED
 *   CREATED → CANCELLED · PAID_HELD → REFUNDED (seller cancels)
 *   Timeouts (checkTimeouts): CREATED → EXPIRED (24h unpaid),
 *   PAID_HELD → EXPIRED (7 days without shipping, full refund),
 *   DELIVERED → RELEASED (72h inspection, auto-release),
 *   DISPUTED/ARBITRATION → auto-arbitrated after 48h evidence window.
 *
 * BUYER-INITIATED REQUESTS (the natural entry path)
 *   A buyer can request secure payment from a seller instead of
 *   waiting for the seller to offer it: a seller offering it can
 *   look suspicious and work against them, while a buyer asking
 *   costs the seller nothing — an honest seller accepts, and
 *   acceptance itself is a sign of trust. A seller who declines
 *   is itself a warning sign.
 *   REQUESTED → ACCEPTED (creates a normal order, CREATED) |
 *   DECLINED | EXPIRED (24h without an answer).
 *   See createRequest / acceptRequest / declineRequest below.
 *
 * FEE RULE
 *   fee = max(1% of price, 2000) Toman, paid by the buyer.
 *   There is NO maximum cap: the fee is always exactly 1% of the
 *   price (subject only to the 2,000 Toman minimum; 0 for a 0 price).
 *   Seller payout = price (the fee is never taken from the seller).
 *   Refund (when upheld) = price + fee (the buyer's full payment).
 *
 * HONESTY NOTE
 *   This engine models the escrow *logic* completely and correctly,
 *   but it moves no real money. Real money movement needs a licensed
 *   CBI/Shaparak payment partner and a bank escrow account — see
 *   docs/architecture.md. The engine has a clearly marked gateway
 *   integration point in server/index.js.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SepareKharidEscrow = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ---------------- Constants ---------------- */
  var VERSION = "1.0.0";
  var FEE_RATE = 0.01;
  var FEE_MIN = 2000;
  /* No maximum cap (removed 2026-11-30 by the owner's decision). */

  var STATES = {
    CREATED: "CREATED",
    PAID_HELD: "PAID_HELD",
    SHIPPED: "SHIPPED",
    DELIVERED: "DELIVERED",
    RELEASED: "RELEASED",
    DISPUTED: "DISPUTED",
    ARBITRATION: "ARBITRATION",
    REFUNDED: "REFUNDED",
    EXPIRED: "EXPIRED",
    CANCELLED: "CANCELLED"
  };

  var EVENTS = {
    PAY: "PAY",
    SHIP: "SHIP",
    MARK_DELIVERED: "MARK_DELIVERED",
    CONFIRM: "CONFIRM",
    DISPUTE: "DISPUTE",
    START_ARBITRATION: "START_ARBITRATION",
    ARBITRATE: "ARBITRATE",
    CANCEL: "CANCEL",
    TIMEOUT: "TIMEOUT"
  };

  /* Timeouts (ms) */
  var TIMEOUTS = {
    UNPAID_ORDER_MS: 24 * 60 * 60 * 1000,       // CREATED → EXPIRED after 24h unpaid
    SHIP_DEADLINE_MS: 7 * 24 * 60 * 60 * 1000,  // PAID_HELD → EXPIRED if not shipped in 7 days
    INSPECTION_MS: 72 * 60 * 60 * 1000,         // DELIVERED → RELEASED after 72h inspection
    EVIDENCE_MS: 48 * 60 * 60 * 1000,           // DISPUTED/ARBITRATION → auto-decide after 48h
    REQUEST_MS: 24 * 60 * 60 * 1000             // REQUESTED → EXPIRED after 24h without an answer
  };

  /* Buyer-initiated secure-payment requests. A request is the
     buyer's ask; it becomes an order only when the seller accepts. */
  var REQUEST_STATES = {
    REQUESTED: "REQUESTED",
    ACCEPTED: "ACCEPTED",
    DECLINED: "DECLINED",
    EXPIRED: "EXPIRED"
  };

  var REQUEST_EVENTS = {
    REQUEST_CREATED: "REQUEST_CREATED",
    ACCEPT: "ACCEPT",
    DECLINE: "DECLINE",
    TIMEOUT: "TIMEOUT"
  };

  var REQUEST_TRANSITIONS = {
    REQUESTED: { ACCEPT: "ACCEPTED", DECLINE: "DECLINED" },
    ACCEPTED: {},
    DECLINED: {},
    EXPIRED: {}
  };

  var REQUEST_TERMINAL_STATES = ["ACCEPTED", "DECLINED", "EXPIRED"];

  /* Legacy (lowercase) status names used by the demo UI and its tests. */
  var LEGACY_STATUS = {
    CREATED: "created",
    PAID_HELD: "held",
    SHIPPED: "shipped",
    DELIVERED: "delivered",
    RELEASED: "released",
    DISPUTED: "disputed",
    ARBITRATION: "disputed",
    REFUNDED: "refunded",
    EXPIRED: "expired",
    CANCELLED: "cancelled"
  };

  var TERMINAL_STATES = ["RELEASED", "REFUNDED", "EXPIRED", "CANCELLED"];

  /* Allowed transitions: current state → { event: next state }.
     CONFIRM from SHIPPED is a documented atomic shortcut: the buyer
     confirms receipt AND releases the money, recorded as two ledger
     entries (SHIPPED → DELIVERED → RELEASED). */
  var TRANSITIONS = {
    CREATED: { PAY: "PAID_HELD", CANCEL: "CANCELLED" },
    PAID_HELD: { SHIP: "SHIPPED", DISPUTE: "DISPUTED", CANCEL: "REFUNDED" },
    SHIPPED: { MARK_DELIVERED: "DELIVERED", CONFIRM: "RELEASED", DISPUTE: "DISPUTED" },
    DELIVERED: { CONFIRM: "RELEASED", DISPUTE: "DISPUTED" },
    DISPUTED: { START_ARBITRATION: "ARBITRATION" },
    ARBITRATION: { ARBITRATE: null }, // outcome decided by decideArbitration()
    RELEASED: {},
    REFUNDED: {},
    EXPIRED: {},
    CANCELLED: {}
  };

  /* ---------------- Errors ---------------- */
  function EngineError(code, message) {
    var err = new Error(message);
    err.name = "EscrowEngineError";
    err.code = code;
    return err;
  }

  function isFiniteNumber(n) {
    return typeof n === "number" && isFinite(n);
  }

  /* ---------------- Fee ---------------- */
  function calcFee(amount) {
    if (!isFiniteNumber(amount) || amount <= 0) return 0;
    return Math.max(FEE_MIN, Math.round(amount * FEE_RATE));
  }

  function calcTotals(price) {
    var fee = calcFee(price);
    return { price: price, fee: fee, total: price + fee, payout: price };
  }

  /* ---------------- Risk score ---------------- */
  /**
   * Risk score 0–100 for a seller, from their history.
   * sellerStats: { orders, completed, disputes, avgPrice }
   * price: the price of the order being scored.
   * Bands: <30 LOW, <60 MEDIUM, >=60 HIGH (flag for manual review).
   */
  function riskScore(sellerStats, price) {
    var s = sellerStats || {};
    var orders = Math.max(0, s.orders || 0);
    var completed = Math.max(0, s.completed || 0);
    var disputes = Math.max(0, s.disputes || 0);
    var avgPrice = s.avgPrice || 0;
    var reasons = [];
    var score = 0;

    if (orders === 0) { score += 35; reasons.push("NEW_SELLER"); }
    else if (orders < 3) { score += 25; reasons.push("LOW_HISTORY"); }
    else { score += 10; }

    var disputeRate = disputes / Math.max(1, orders);
    score += Math.min(60, disputeRate * 100);
    if (disputeRate >= 0.2) reasons.push("HIGH_DISPUTE_RATE");
    else if (disputeRate > 0) reasons.push("HAS_DISPUTES");

    if (avgPrice > 0 && isFiniteNumber(price) && price > 0) {
      var ratio = price / avgPrice;
      if (ratio > 3) { score += 25; reasons.push("PRICE_ABOVE_AVERAGE"); }
      else if (ratio > 2) { score += 15; reasons.push("PRICE_ABOVE_AVERAGE"); }
      else if (ratio > 1.5) { score += 8; reasons.push("PRICE_ABOVE_AVERAGE"); }
    }

    score -= Math.min(15, completed * 0.5);
    score = Math.max(0, Math.min(100, Math.round(score)));
    var band = score < 30 ? "LOW" : score < 60 ? "MEDIUM" : "HIGH";
    if (band === "HIGH") reasons.push("MANUAL_REVIEW");
    return { score: score, band: band, reasons: reasons };
  }

  /* ---------------- Arbitration ---------------- */
  /**
   * Deterministic arbitration decision from evidence flags.
   * evidence: { delivered, matchesDescription, isCounterfeit,
   *             buyerEvidence, sellerEvidence }
   * Outcome REFUNDED means the buyer gets price + fee back in full.
   * Outcome RELEASED means the seller is paid the price.
   */
  function decideArbitration(evidence) {
    var e = evidence || {};
    if (!e.delivered) {
      return { outcome: "REFUNDED", reason: "NOT_DELIVERED" };
    }
    if (e.isCounterfeit && e.buyerEvidence) {
      return { outcome: "REFUNDED", reason: "COUNTERFEIT" };
    }
    if (!e.matchesDescription && e.buyerEvidence) {
      return { outcome: "REFUNDED", reason: "MISMATCH" };
    }
    if ((e.isCounterfeit || !e.matchesDescription) && !e.buyerEvidence) {
      return { outcome: "RELEASED", reason: "CLAIM_UNPROVEN" };
    }
    return { outcome: "RELEASED", reason: "DELIVERED_AS_DESCRIBED" };
  }

  /* Evidence flags derived from a dispute reason string (demo/server
     convenience — the API accepts explicit evidence too). */
  function evidenceFromReason(reason) {
    var r = String(reason || "");
    if (/نرسید/.test(r)) {
      return { delivered: false, matchesDescription: false, isCounterfeit: false, buyerEvidence: true, sellerEvidence: false };
    }
    if (/تقلبی/.test(r)) {
      return { delivered: true, matchesDescription: false, isCounterfeit: true, buyerEvidence: true, sellerEvidence: false };
    }
    if (/مغایرت|متفاوت/.test(r)) {
      return { delivered: true, matchesDescription: false, isCounterfeit: false, buyerEvidence: true, sellerEvidence: false };
    }
    if (/آسیب/.test(r)) {
      return { delivered: true, matchesDescription: false, isCounterfeit: false, buyerEvidence: true, sellerEvidence: false };
    }
    return { delivered: true, matchesDescription: true, isCounterfeit: false, buyerEvidence: true, sellerEvidence: false };
  }

  /* ---------------- Ledger ---------------- */
  function ledgerEntry(order, event, from, to, opts) {
    var entry = {
      seq: order.ledger.length + 1,
      id: order.code + "-" + (order.ledger.length + 1),
      event: event,
      from: from,
      to: to,
      at: (opts && opts.now) || Date.now(),
      actor: (opts && opts.actor) || "system",
      meta: (opts && opts.meta) || {},
      idempotencyKey: (opts && opts.idempotencyKey) || null
    };
    order.ledger.push(entry);
    return entry;
  }

  /* ---------------- Order creation ---------------- */
  function createOrder(input, opts) {
    var now = (opts && opts.now) || Date.now();
    input = input || {};
    var seller = String(input.seller || "").trim();
    var product = String(input.product || "").trim();
    var price = Math.floor(Number(input.price));
    if (!seller) throw EngineError("VALIDATION", "seller is required");
    if (!product) throw EngineError("VALIDATION", "product is required");
    if (!isFiniteNumber(price) || price < 0) throw EngineError("VALIDATION", "price must be a non-negative number");
    var totals = calcTotals(price);
    var order = {
      id: input.id || input.code || ("SK-" + now),
      code: input.code || input.id || ("SK-" + now),
      seller: seller,
      product: product,
      price: totals.price,
      fee: totals.fee,
      total: totals.total,
      payout: totals.payout,
      status: STATES.CREATED,
      tracking: "",
      disputeReason: "",
      evidence: {},
      risk: riskScore(input.sellerStats || {}, price),
      createdAt: now,
      paidAt: null,
      shippedAt: null,
      deliveredAt: null,
      releasedAt: null,
      refundedAt: null,
      disputedAt: null,
      refundAmount: null,
      releaseAmount: null,
      ledger: [],
      idempotencyKeys: {}
    };
    ledgerEntry(order, "ORDER_CREATED", null, STATES.CREATED, { now: now, actor: "seller" });
    return order;
  }

  /* ---------------- Core transition ---------------- */
  function transition(order, event, payload, opts) {
    if (!order || typeof order !== "object") throw EngineError("VALIDATION", "order is required");
    if (!EVENTS[event] && event !== "ORDER_CREATED") throw EngineError("VALIDATION", "unknown event: " + event);
    opts = opts || {};
    var now = opts.now || Date.now();
    var from = order.status;
    var allowed = TRANSITIONS[from] || {};

    /* Idempotency runs BEFORE the validity check: a replayed key for
       the same event is a no-op that reports the earlier result
       instead of double-applying (or erroring because the state has
       since moved on). A key reused for a *different* event is a
       conflict. Fresh keys (no prior record) fall through to the
       validity check below. */
    var key = opts.idempotencyKey || null;
    if (key) {
      var seen = order.idempotencyKeys[key];
      if (seen) {
        if (seen.event !== event) {
          throw EngineError("IDEMPOTENCY_KEY_CONFLICT", "idempotency key was already used for event " + seen.event);
        }
        return { order: order, applied: false, duplicate: true, to: order.status };
      }
    }

    if (!Object.prototype.hasOwnProperty.call(allowed, event)) {
      throw EngineError("INVALID_TRANSITION", "event " + event + " is not allowed from state " + from);
    }

    payload = payload || {};
    var to = allowed[event];
    var meta = {};

    /* Per-event validation and side effects. */
    if (event === EVENTS.SHIP) {
      var tracking = String(payload.tracking || "").trim();
      if (!tracking) throw EngineError("VALIDATION", "tracking code is required to ship");
      order.tracking = tracking;
      meta.tracking = tracking;
    }
    if (event === EVENTS.DISPUTE) {
      var reason = String(payload.reason || "کالا به دستم نرسید");
      order.disputeReason = reason;
      order.evidence = payload.evidence || evidenceFromReason(reason);
      order.disputedAt = now;
      meta.reason = reason;
    }
    if (event === EVENTS.ARBITRATE) {
      var decision = decideArbitration(payload.evidence || order.evidence || {});
      to = decision.outcome === "REFUNDED" ? STATES.REFUNDED : STATES.RELEASED;
      meta.decision = decision;
      if (to === STATES.REFUNDED) {
        order.refundAmount = order.total;
        order.refundedAt = now;
      } else {
        order.releaseAmount = order.payout;
        order.releasedAt = now;
      }
    }

    /* CONFIRM from SHIPPED is atomic: record the delivery step, then
       the release, so the ledger always shows DELIVERED before
       RELEASED. */
    if (event === EVENTS.CONFIRM && from === STATES.SHIPPED) {
      order.deliveredAt = now;
      ledgerEntry(order, EVENTS.MARK_DELIVERED, STATES.SHIPPED, STATES.DELIVERED, { now: now, actor: opts.actor || "buyer", meta: { via: "CONFIRM" } });
      order.status = STATES.DELIVERED;
      from = STATES.DELIVERED;
    }

    order.status = to;
    if (to === STATES.PAID_HELD) order.paidAt = now;
    if (to === STATES.SHIPPED) order.shippedAt = now;
    if (to === STATES.DELIVERED) order.deliveredAt = now;
    if (to === STATES.RELEASED) { order.releasedAt = now; order.releaseAmount = order.payout; }
    if (to === STATES.REFUNDED && order.refundAmount == null) { order.refundAmount = order.total; order.refundedAt = now; }
    if (event === EVENTS.CANCEL && to === STATES.REFUNDED) meta.reason = "CANCELLED_AFTER_PAYMENT";

    ledgerEntry(order, event, from, to, { now: now, actor: opts.actor || "system", meta: meta, idempotencyKey: key });
    if (key) order.idempotencyKeys[key] = { event: event, to: to, at: now };
    return { order: order, applied: true, duplicate: false, to: to };
  }

  /* Convenience wrappers (same validation, same ledger). */
  function pay(order, opts) { return transition(order, EVENTS.PAY, {}, opts); }
  function ship(order, tracking, opts) { return transition(order, EVENTS.SHIP, { tracking: tracking }, opts); }
  function markDelivered(order, opts) { return transition(order, EVENTS.MARK_DELIVERED, {}, opts); }
  function confirm(order, opts) { return transition(order, EVENTS.CONFIRM, {}, opts); }
  function dispute(order, reason, opts) { return transition(order, EVENTS.DISPUTE, { reason: reason }, opts); }
  function startArbitration(order, opts) { return transition(order, EVENTS.START_ARBITRATION, {}, opts); }
  function arbitrate(order, evidence, opts) {
    var o = order;
    if (o.status === STATES.DISPUTED) {
      /* The internal START_ARBITRATION step must not consume the
         caller's idempotency key — otherwise the ARBITRATE step would
         collide with it (IDEMPOTENCY_KEY_CONFLICT). Derive a key. */
      var startOpts = opts ? Object.assign({}, opts) : {};
      if (startOpts.idempotencyKey) startOpts.idempotencyKey = startOpts.idempotencyKey + ":start-arbitration";
      transition(o, EVENTS.START_ARBITRATION, {}, startOpts);
    }
    return transition(o, EVENTS.ARBITRATE, { evidence: evidence }, opts);
  }
  function cancel(order, opts) { return transition(order, EVENTS.CANCEL, {}, opts); }

  /* ---------------- Timeouts ---------------- */
  /**
   * Applies every timeout that has fired for this order at `now`.
   * Returns { order, applied: [ { event, from, to } ] }.
   * Idempotent: calling it again immediately applies nothing.
   */
  function checkTimeouts(order, now) {
    now = now || Date.now();
    var applied = [];
    function applyTimeout(event, to, meta) {
      var from = order.status;
      order.status = to;
      if (to === STATES.EXPIRED) { order.refundAmount = order.total; order.refundedAt = now; }
      if (to === STATES.RELEASED) { order.releasedAt = now; order.releaseAmount = order.payout; }
      ledgerEntry(order, EVENTS.TIMEOUT, from, to, { now: now, actor: "system", meta: meta || {} });
      applied.push({ event: event, from: from, to: to });
    }

    if (order.status === STATES.CREATED && now - order.createdAt >= TIMEOUTS.UNPAID_ORDER_MS) {
      applyTimeout(EVENTS.TIMEOUT, STATES.EXPIRED, { reason: "UNPAID_ORDER_TIMEOUT" });
    } else if (order.status === STATES.PAID_HELD && order.paidAt && now - order.paidAt >= TIMEOUTS.SHIP_DEADLINE_MS) {
      applyTimeout(EVENTS.TIMEOUT, STATES.EXPIRED, { reason: "SHIP_DEADLINE_EXCEEDED", refundAmount: order.total });
    } else if (order.status === STATES.DELIVERED && order.deliveredAt && now - order.deliveredAt >= TIMEOUTS.INSPECTION_MS) {
      applyTimeout(EVENTS.TIMEOUT, STATES.RELEASED, { reason: "INSPECTION_WINDOW_EXPIRED" });
    }
    /* Dispute evidence window: 48h after the dispute was filed. */
    if ((order.status === STATES.DISPUTED || order.status === STATES.ARBITRATION) && order.disputedAt) {
      if (now - order.disputedAt >= TIMEOUTS.EVIDENCE_MS) {
        if (order.status === STATES.DISPUTED) {
          var fromD = order.status;
          order.status = STATES.ARBITRATION;
          ledgerEntry(order, EVENTS.START_ARBITRATION, fromD, STATES.ARBITRATION, { now: now, actor: "system", meta: { reason: "EVIDENCE_WINDOW_EXPIRED" } });
          applied.push({ event: EVENTS.START_ARBITRATION, from: fromD, to: STATES.ARBITRATION });
        }
        var decision = decideArbitration(order.evidence || {});
        var to = decision.outcome === "REFUNDED" ? STATES.REFUNDED : STATES.RELEASED;
        var fromA = order.status;
        order.status = to;
        if (to === STATES.REFUNDED) { order.refundAmount = order.total; order.refundedAt = now; }
        else { order.releaseAmount = order.payout; order.releasedAt = now; }
        ledgerEntry(order, EVENTS.ARBITRATE, fromA, to, { now: now, actor: "system", meta: { decision: decision, via: "TIMEOUT" } });
        applied.push({ event: EVENTS.ARBITRATE, from: fromA, to: to });
      }
    }
    return { order: order, applied: applied };
  }

  /* Track when a dispute was filed (used by checkTimeouts). The
     transition() wrapper records it via this helper on DISPUTE. */
  function isTerminal(status) { return TERMINAL_STATES.indexOf(status) !== -1; }

  /* ---------------- Migration (old demo orders) ---------------- */
  var LEGACY_TO_ENGINE = {
    created: STATES.CREATED,
    held: STATES.PAID_HELD,
    shipped: STATES.SHIPPED,
    delivered: STATES.DELIVERED,
    released: STATES.RELEASED,
    disputed: STATES.DISPUTED,
    refunded: STATES.REFUNDED,
    expired: STATES.EXPIRED,
    cancelled: STATES.CANCELLED
  };

  function migrateLegacyOrder(old) {
    if (!old || typeof old !== "object") throw EngineError("VALIDATION", "order is required");
    if (old.status && STATES[old.status]) {
      /* Already an engine order: fill any missing fields. */
      old.ledger = Array.isArray(old.ledger) ? old.ledger : [];
      old.idempotencyKeys = old.idempotencyKeys || {};
      old.evidence = old.evidence || {};
      old.risk = old.risk || riskScore({}, old.price || 0);
      return old;
    }
    var now = Date.now();
    var order = {
      id: old.code || old.id || ("SK-" + now),
      code: old.code || old.id || ("SK-" + now),
      seller: old.seller || "فروشنده نمونه",
      product: old.product || "کالا",
      price: old.price || 0,
      fee: old.fee != null ? old.fee : calcFee(old.price || 0),
      total: old.total != null ? old.total : (old.price || 0) + calcFee(old.price || 0),
      payout: old.price || 0,
      status: LEGACY_TO_ENGINE[old.status] || STATES.CREATED,
      tracking: old.tracking || "",
      disputeReason: old.disputeReason || "",
      evidence: old.evidence || {},
      risk: riskScore({}, old.price || 0),
      createdAt: old.createdAt || now,
      paidAt: null, shippedAt: null, deliveredAt: null,
      releasedAt: null, refundedAt: null,
      disputedAt: null,
      refundAmount: null, releaseAmount: null,
      disputedAt: null,
      ledger: [],
      idempotencyKeys: {}
    };
    if (order.status === STATES.RELEASED) { order.releasedAt = now; order.releaseAmount = order.payout; }
    if (order.status === STATES.REFUNDED) { order.refundAmount = order.total; order.refundedAt = now; }
    ledgerEntry(order, "MIGRATED", null, order.status, { now: now, actor: "system", meta: { fromLegacyStatus: old.status || null } });
    return order;
  }

  /* ---------------- Buyer-initiated requests ---------------- */
  /**
   * A buyer asks a seller for secure payment.
   * createRequest({ sellerHandle, product, price, buyerName })
   * → request in state REQUESTED, expires 24h after creation.
   * The request carries the same fee preview as the order it may
   * become (1%, min 2,000, no cap) so the buyer sees the cost
   * up front; the fee is only charged when the order is paid.
   */
  function createRequest(input, opts) {
    var now = (opts && opts.now) || Date.now();
    input = input || {};
    var sellerHandle = String(input.sellerHandle || input.seller || "").trim();
    var product = String(input.product || "").trim();
    var price = Math.floor(Number(input.price));
    var buyerName = String(input.buyerName || "").trim() || "خریدار";
    if (!sellerHandle) throw EngineError("VALIDATION", "sellerHandle is required");
    if (!product) throw EngineError("VALIDATION", "product is required");
    if (!isFiniteNumber(price) || price < 0) throw EngineError("VALIDATION", "price must be a non-negative number");
    var totals = calcTotals(price);
    var req = {
      id: input.id || input.code || ("RQ-" + now),
      code: input.code || input.id || ("RQ-" + now),
      sellerHandle: sellerHandle,
      seller: sellerHandle,
      buyerName: buyerName,
      product: product,
      price: totals.price,
      fee: totals.fee,
      total: totals.total,
      payout: totals.payout,
      status: REQUEST_STATES.REQUESTED,
      orderCode: null,
      createdAt: now,
      expiresAt: now + TIMEOUTS.REQUEST_MS,
      respondedAt: null,
      ledger: [],
      idempotencyKeys: {}
    };
    /* ledgerEntry only needs .ledger and .code — it works for requests. */
    ledgerEntry(req, REQUEST_EVENTS.REQUEST_CREATED, null, REQUEST_STATES.REQUESTED, { now: now, actor: "buyer" });
    return req;
  }

  /* Core request transition: same idempotency contract as orders
     (key checked before validity; replay → duplicate; key reused
     for a different event → conflict). */
  function requestTransition(req, event, opts) {
    if (!req || typeof req !== "object") throw EngineError("VALIDATION", "request is required");
    if (!REQUEST_EVENTS[event]) throw EngineError("VALIDATION", "unknown request event: " + event);
    opts = opts || {};
    var now = opts.now || Date.now();
    var from = req.status;
    var allowed = REQUEST_TRANSITIONS[from] || {};
    var key = opts.idempotencyKey || null;
    if (key) {
      var seen = req.idempotencyKeys[key];
      if (seen) {
        if (seen.event !== event) {
          throw EngineError("IDEMPOTENCY_KEY_CONFLICT", "idempotency key was already used for event " + seen.event);
        }
        return { request: req, applied: false, duplicate: true, to: req.status };
      }
    }
    if (!Object.prototype.hasOwnProperty.call(allowed, event)) {
      throw EngineError("INVALID_TRANSITION", "request event " + event + " is not allowed from state " + from);
    }
    var to = allowed[event];
    req.status = to;
    req.respondedAt = now;
    ledgerEntry(req, event, from, to, { now: now, actor: opts.actor || "seller", idempotencyKey: key });
    if (key) req.idempotencyKeys[key] = { event: event, to: to, at: now };
    return { request: req, applied: true, duplicate: false, to: to };
  }

  /**
   * Seller accepts: REQUESTED → ACCEPTED, and a normal order is
   * created (CREATED state, same fee rules) linked both ways
   * (request.orderCode / order.requestCode). Accepting is itself
   * the trust signal — the seller agrees to be held to escrow.
   * opts.orderCode may be supplied by the caller (demo/server
   * sequences); otherwise one is generated.
   */
  function acceptRequest(req, opts) {
    opts = opts || {};
    var res = requestTransition(req, REQUEST_EVENTS.ACCEPT, opts);
    if (!res.applied) {
      return { request: req, order: null, applied: false, duplicate: true, orderCode: req.orderCode, to: res.to };
    }
    var orderCode = opts.orderCode || ("SK-" + (opts.now || Date.now()));
    var order = createOrder({
      code: orderCode,
      seller: req.sellerHandle,
      product: req.product,
      price: req.price,
      sellerStats: opts.sellerStats || {}
    }, opts);
    order.requestCode = req.code;
    order.buyerName = req.buyerName;
    ledgerEntry(order, "REQUEST_ACCEPTED", null, STATES.CREATED, { now: opts.now || Date.now(), actor: opts.actor || "seller", meta: { requestCode: req.code } });
    req.orderCode = order.code;
    return { request: req, order: order, applied: true, duplicate: false, orderCode: order.code, to: "ACCEPTED" };
  }

  /**
   * Seller declines: REQUESTED → DECLINED. No order is created
   * and no money moves. The decline itself is the warning sign:
   * a seller who will not accept secure payment should not be
   * paid by card-to-card either.
   */
  function declineRequest(req, opts) {
    var res = requestTransition(req, REQUEST_EVENTS.DECLINE, opts);
    return { request: req, applied: res.applied, duplicate: res.duplicate, to: res.to };
  }

  /* REQUESTED past its 24h expiry → EXPIRED. Idempotent. */
  function checkRequestTimeouts(req, now) {
    now = now || Date.now();
    var applied = [];
    if (req && req.status === REQUEST_STATES.REQUESTED && now >= req.expiresAt) {
      var from = req.status;
      req.status = REQUEST_STATES.EXPIRED;
      ledgerEntry(req, REQUEST_EVENTS.TIMEOUT, from, REQUEST_STATES.EXPIRED, { now: now, actor: "system", meta: { reason: "REQUEST_EXPIRED" } });
      applied.push({ event: REQUEST_EVENTS.TIMEOUT, from: from, to: REQUEST_STATES.EXPIRED });
    }
    return { request: req, applied: applied };
  }

  function isRequestTerminal(status) { return REQUEST_TERMINAL_STATES.indexOf(status) !== -1; }

  var LEGACY_REQUEST_STATUS = {
    requested: REQUEST_STATES.REQUESTED,
    accepted: REQUEST_STATES.ACCEPTED,
    declined: REQUEST_STATES.DECLINED,
    expired: REQUEST_STATES.EXPIRED
  };

  function migrateLegacyRequest(old) {
    if (!old || typeof old !== "object") throw EngineError("VALIDATION", "request is required");
    if (old.status && REQUEST_STATES[old.status]) {
      old.ledger = Array.isArray(old.ledger) ? old.ledger : [];
      old.idempotencyKeys = old.idempotencyKeys || {};
      old.sellerHandle = old.sellerHandle || old.seller || "";
      old.buyerName = old.buyerName || "خریدار";
      return old;
    }
    var now = Date.now();
    var req = {
      id: old.code || old.id || ("RQ-" + now),
      code: old.code || old.id || ("RQ-" + now),
      sellerHandle: old.sellerHandle || old.seller || "",
      seller: old.sellerHandle || old.seller || "",
      buyerName: old.buyerName || "خریدار",
      product: old.product || "کالا",
      price: old.price || 0,
      fee: old.fee != null ? old.fee : calcFee(old.price || 0),
      total: old.total != null ? old.total : (old.price || 0) + calcFee(old.price || 0),
      payout: old.price || 0,
      status: LEGACY_REQUEST_STATUS[old.status] || REQUEST_STATES.REQUESTED,
      orderCode: old.orderCode || null,
      createdAt: old.createdAt || now,
      expiresAt: old.expiresAt || now + TIMEOUTS.REQUEST_MS,
      respondedAt: old.respondedAt || null,
      ledger: [],
      idempotencyKeys: {}
    };
    ledgerEntry(req, "MIGRATED", null, req.status, { now: now, actor: "system", meta: { fromLegacyStatus: old.status || null } });
    return req;
  }

  /* ---------------- Public API ---------------- */
  return {
    VERSION: VERSION,
    FEE_RATE: FEE_RATE, FEE_MIN: FEE_MIN, FEE_MAX: null, // no cap
    STATES: STATES, EVENTS: EVENTS, TIMEOUTS: TIMEOUTS,
    REQUEST_STATES: REQUEST_STATES, REQUEST_EVENTS: REQUEST_EVENTS,
    LEGACY_STATUS: LEGACY_STATUS, TRANSITIONS: TRANSITIONS,
    calcFee: calcFee, calcTotals: calcTotals,
    createOrder: createOrder, transition: transition,
    createRequest: createRequest, acceptRequest: acceptRequest,
    declineRequest: declineRequest, checkRequestTimeouts: checkRequestTimeouts,
    isRequestTerminal: isRequestTerminal,
    migrateLegacyRequest: migrateLegacyRequest,
    pay: pay, ship: ship, markDelivered: markDelivered, confirm: confirm,
    dispute: dispute, startArbitration: startArbitration,
    arbitrate: arbitrate, cancel: cancel, checkTimeouts: checkTimeouts,
    decideArbitration: decideArbitration, evidenceFromReason: evidenceFromReason,
    riskScore: riskScore, migrateLegacyOrder: migrateLegacyOrder,
    isTerminal: isTerminal
  };
});
