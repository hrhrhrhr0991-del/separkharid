/**
 * SepareKharid — Escrow API server (optional add-on)
 * =================================================
 * A thin HTTP wrapper around the canonical escrow engine in
 * ../js/escrow-engine.js. Same rules, same state machine — the server
 * adds only persistence (JSON file) and HTTP.
 *
 * Run:  node server/index.js            (listens on PORT, default 3000)
 * Env:  PORT, SEPARE_DATA_FILE (default: server/data.json)
 *
 * This server moves NO real money. It simulates the escrow ledger.
 *
 * >>> PAYMENT GATEWAY INTEGRATION POINT (TODO) <<<
 * The pay handler below currently marks the payment as received
 * without talking to any bank. To go live you MUST replace the
 * marked section with a call to a LICENSED CBI/Shaparak payment
 * partner (see docs/architecture.md): create the payment at the
 * gateway, verify the callback signature + amount, and only then
 * call Engine.pay(). Until that integration exists, this server is
 * a demo/contract reference, not a production payment service.
 * There is no licence, no partner and no real money here.
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const Engine = require("../js/escrow-engine.js");

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = process.env.SEPARE_DATA_FILE || path.join(__dirname, "data.json");

/* ---------------- Store (JSON file) ---------------- */
let store = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 };
function loadStore() {
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const data = JSON.parse(raw);
    if (data && Array.isArray(data.orders)) {
      store = data;
      if (!Array.isArray(store.requests)) store.requests = [];
      if (!store.reqSeq) store.reqSeq = 1000;
      if (!Array.isArray(store.sellers)) store.sellers = [];
      store.sellers = store.sellers.map((s) => Engine.migrateLegacySeller(s));
    }
  } catch (e) {
    /* No data file yet (or unreadable): start empty. data.json is
       gitignored — it is runtime state, never committed. */
    store = { orders: [], requests: [], sellers: [], seq: 1000, reqSeq: 1000 };
  }
}
function saveStore() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2) + "\n", "utf8");
}
loadStore();

function findOrder(code) {
  const c = String(code || "").trim().toUpperCase();
  return store.orders.find((o) => o.code === c) || null;
}
function findRequest(code) {
  const c = String(code || "").trim().toUpperCase();
  return store.requests.find((r) => r.code === c) || null;
}
function findSellerByHandle(handle) {
  const key = Engine.normalizeHandle(handle);
  if (!key) return null;
  return store.sellers.find((s) => s.handleKey === key) || null;
}
function publicSeller(seller) {
  /* The full payout card is never exposed by the API — only the
     masked form (e.g. 5022…8195) and the bank. */
  return Engine.publicSeller(seller);
}
function publicOrder(order) {
  /* The ledger and risk are part of the public contract; the
     idempotency key map is internal and is stripped from responses.
     The seller's full payout card is never exposed either — only
     the masked form (payoutCardMasked) and the bank. */
  const copy = Object.assign({}, order);
  delete copy.idempotencyKeys;
  delete copy.payoutCard;
  return copy;
}
function publicRequest(req) {
  const copy = Object.assign({}, req);
  delete copy.idempotencyKeys;
  return copy;
}

/* ---------------- HTTP helpers ---------------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}
function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code: code, message: message } });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = "";
    req.on("data", (chunk) => {
      buf += chunk;
      if (buf.length > 1024 * 1024) { req.destroy(); reject(new Error("body too large")); }
    });
    req.on("end", () => {
      if (!buf) return resolve({});
      try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error("invalid JSON")); }
    });
    req.on("error", reject);
  });
}
function engineErrorToHttp(res, err) {
  if (err && err.name === "EscrowEngineError") {
    if (err.code === "VALIDATION") return sendError(res, 400, err.code, err.message);
    if (err.code === "INVALID_TRANSITION" || err.code === "IDEMPOTENCY_KEY_CONFLICT") {
      return sendError(res, 409, err.code, err.message);
    }
  }
  return sendError(res, 500, "INTERNAL", "unexpected error");
}

/* Apply due timeouts to an order before answering (uses wall clock). */
function applyTimeouts(order) {
  try { Engine.checkTimeouts(order, Date.now()); } catch (e) { /* timeouts never throw on valid orders */ }
}

/* ---------------- Route handlers ---------------- */
async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const parts = url.pathname.split("/").filter(Boolean);
  const method = req.method;
  const idemKey = req.headers["idempotency-key"] || null;

  if (method === "GET" && parts.length === 1 && parts[0] === "health") {
    return sendJson(res, 200, { ok: true, service: "separekharid-escrow", version: Engine.VERSION, mode: "demo — no real money" });
  }

  /* POST /sellers — register a seller's payout card (Luhn + BIN checked by the engine). */
  if (method === "POST" && parts.length === 1 && parts[0] === "sellers") {
    const body = await readBody(req);
    try {
      const seller = Engine.registerSeller({
        name: body.name,
        instagramHandle: body.instagramHandle,
        payoutCard: body.payoutCard,
      });
      store.sellers = store.sellers.filter((s) => s.handleKey !== seller.handleKey);
      store.sellers.unshift(seller);
      saveStore();
      return sendJson(res, 201, publicSeller(seller));
    } catch (err) { return engineErrorToHttp(res, err); }
  }

  /* GET /sellers/:handle — public seller record (masked payout card). */
  if (method === "GET" && parts.length === 2 && parts[0] === "sellers") {
    const seller = findSellerByHandle(parts[1]);
    if (!seller) return sendError(res, 404, "NOT_FOUND", "seller not found");
    return sendJson(res, 200, publicSeller(seller));
  }

  /* POST /orders — create an order (status CREATED). */
  if (method === "POST" && parts.length === 1 && parts[0] === "orders") {
    const body = await readBody(req);
    try {
      store.seq += 1;
      const code = "SK-" + store.seq;
      /* Link the registered payout card when the seller registered one. */
      const reg = findSellerByHandle(body.seller) || findSellerByHandle(body.sellerHandle);
      const order = Engine.createOrder({
        code: code,
        seller: body.seller,
        product: body.product,
        price: body.price,
        sellerStats: body.sellerStats || {},
        sellerId: reg ? reg.id : null,
        sellerPayoutCard: reg ? reg.payoutCard : (body.sellerPayoutCard || null),
        sellerBank: reg ? reg.payoutBank : (body.sellerBank || null),
      });
      store.orders.unshift(order);
      saveStore();
      return sendJson(res, 201, publicOrder(order));
    } catch (err) { return engineErrorToHttp(res, err); }
  }

  /* POST /requests — buyer requests secure payment (RQ-XXXX). */
  if (method === "POST" && parts.length === 1 && parts[0] === "requests") {
    const body = await readBody(req);
    try {
      store.reqSeq += 1;
      const code = "RQ-" + store.reqSeq;
      const request = Engine.createRequest({
        code: code,
        sellerHandle: body.sellerHandle,
        product: body.product,
        price: body.price,
        buyerName: body.buyerName,
      });
      store.requests.unshift(request);
      saveStore();
      return sendJson(res, 201, publicRequest(request));
    } catch (err) { return engineErrorToHttp(res, err); }
  }

  /* GET /requests/:code */
  if (method === "GET" && parts.length === 2 && parts[0] === "requests") {
    const request = findRequest(parts[1]);
    if (!request) return sendError(res, 404, "NOT_FOUND", "request not found");
    Engine.checkRequestTimeouts(request, Date.now());
    saveStore();
    return sendJson(res, 200, publicRequest(request));
  }

  /* POST /requests/:code/accept — seller accepts, order is created. */
  if (method === "POST" && parts.length === 3 && parts[0] === "requests" && parts[2] === "accept") {
    const request = findRequest(parts[1]);
    if (!request) return sendError(res, 404, "NOT_FOUND", "request not found");
    const body = await readBody(req);
    const opts = { now: Date.now(), actor: body.actor || "seller", idempotencyKey: idemKey };
    try {
      store.seq += 1;
      opts.orderCode = "SK-" + store.seq;
      const reg = findSellerByHandle(request.sellerHandle);
      if (reg) {
        opts.sellerId = reg.id;
        opts.sellerPayoutCard = reg.payoutCard;
        opts.sellerBank = reg.payoutBank;
      }
      const result = Engine.acceptRequest(request, opts);
      if (result.applied && result.order) store.orders.unshift(result.order);
      saveStore();
      return sendJson(res, 200, { request: publicRequest(request), order: result.order ? publicOrder(result.order) : null, applied: result.applied, duplicate: !!result.duplicate });
    } catch (err) { return engineErrorToHttp(res, err); }
  }

  /* POST /requests/:code/decline — seller declines, no order. */
  if (method === "POST" && parts.length === 3 && parts[0] === "requests" && parts[2] === "decline") {
    const request = findRequest(parts[1]);
    if (!request) return sendError(res, 404, "NOT_FOUND", "request not found");
    const body = await readBody(req);
    const opts = { now: Date.now(), actor: body.actor || "seller", idempotencyKey: idemKey };
    try {
      const result = Engine.declineRequest(request, opts);
      saveStore();
      return sendJson(res, 200, Object.assign(publicRequest(request), { applied: result.applied, duplicate: !!result.duplicate }));
    } catch (err) { return engineErrorToHttp(res, err); }
  }

  /* GET /orders — list, optional ?status= (engine state, e.g. RELEASED). */
  if (method === "GET" && parts.length === 1 && parts[0] === "orders") {
    const status = (url.searchParams.get("status") || "").toUpperCase();
    store.orders.forEach(applyTimeouts);
    const list = status ? store.orders.filter((o) => o.status === status) : store.orders;
    return sendJson(res, 200, { orders: list.map(publicOrder), count: list.length });
  }

  /* GET /orders/:code */
  if (method === "GET" && parts.length === 2 && parts[0] === "orders") {
    const order = findOrder(parts[1]);
    if (!order) return sendError(res, 404, "NOT_FOUND", "order not found");
    applyTimeouts(order);
    saveStore();
    return sendJson(res, 200, publicOrder(order));
  }

  /* POST /orders/:code/<action> */
  if (method === "POST" && parts.length === 3 && parts[0] === "orders") {
    const order = findOrder(parts[1]);
    if (!order) return sendError(res, 404, "NOT_FOUND", "order not found");
    const action = parts[2];
    const body = await readBody(req);
    const opts = { now: Date.now(), actor: body.actor || "api", idempotencyKey: idemKey };
    try {
      let result;
      if (action === "pay") {
        /* >>> GATEWAY INTEGRATION POINT (TODO) <<<
           Real flow: the buyer transfers card-to-card to the escrow
           card and submits the bank transfer reference (receiptRef).
           The operator verifies the transfer in the bank app (amount
           + order code + receipt reference) and only then calls
           Engine.pay(). Right now the payment is simulated: no bank,
           no gateway, no real money — but the receipt is still
           required, because the manual flow cannot be verified
           without it. */
        result = Engine.pay(order, body.receiptRef, opts);
      } else if (action === "ship") {
        result = Engine.ship(order, body.tracking, opts);
      } else if (action === "deliver") {
        result = Engine.markDelivered(order, opts);
      } else if (action === "confirm") {
        result = Engine.confirm(order, opts);
      } else if (action === "dispute") {
        result = Engine.dispute(order, body.reason, opts);
      } else if (action === "arbitrate") {
        result = Engine.arbitrate(order, body.evidence || null, opts);
      } else if (action === "cancel") {
        result = Engine.cancel(order, opts);
      } else if (action === "timeouts") {
        const out = Engine.checkTimeouts(order, body.now || Date.now());
        saveStore();
        return sendJson(res, 200, { order: publicOrder(order), applied: out.applied });
      } else {
        return sendError(res, 404, "NOT_FOUND", "unknown action: " + action);
      }
      saveStore();
      return sendJson(res, 200, Object.assign(publicOrder(order), { applied: result.applied, duplicate: !!result.duplicate }));
    } catch (err) { return engineErrorToHttp(res, err); }
  }

  return sendError(res, 404, "NOT_FOUND", "route not found");
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (!res.headersSent) sendError(res, 500, "INTERNAL", String(err && err.message));
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("SepareKharid escrow API (demo — no real money) on http://127.0.0.1:" + PORT);
  console.log("Data file: " + DATA_FILE);
});
