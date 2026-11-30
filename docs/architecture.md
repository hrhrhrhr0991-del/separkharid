# SepareKharid — System Architecture

## What this is

SepareKharid is a secure-payment (escrow) service for Instagram
shops in Iran. A buyer pays through a payment link; the money is
held in escrow; the seller ships; the buyer confirms delivery (or
disputes); the money is released to the seller or refunded to the
buyer. Fee: 1% of the price, min 2,000 / max 20,000 Toman, paid by
the buyer; the seller is free and receives the full price.

## System structure

```
┌────────────────────────── Instagram DM ──────────────────────────┐
│  Seller sends a payment link  ·  Buyer opens it and pays        │
└──────────────────────────────┬───────────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│  STATIC FRONT-END (cPanel, no build step)                        │
│  index.html · css/style.css · js/main.js                         │
│  · marketing landing page, fee calculator, simulator             │
│  · live demo app (localStorage)                                  │
│  · js/escrow-engine.js  ← CANONICAL RULES (shared)               │
└──────────────────────────────┬───────────────────────────────────┘
                               │ same engine, same rules
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│  API SERVER — OPTIONAL ADD-ON (Node.js, zero dependencies)       │
│  server/index.js — thin HTTP wrapper around the engine           │
│  · REST endpoints (docs/api.md)                                  │
│  · JSON file storage (server/data.json — gitignored, demo only)  │
│  · Idempotency-Key support on POSTs                              │
└──────────────────────────────┬───────────────────────────────────┘
                               │
              ┌────────────────┴────────────────┐
              ▼                                 ▼
┌──────────────────────────┐      ┌──────────────────────────────┐
│  PAYMENT PARTNER  ★      │      │  DATABASE (production)       │
│  Licensed CBI/Shaparak   │      │  PostgreSQL — docs/schema.sql│
│  gateway + bank escrow   │      │  orders · escrow_ledger      │
│  account                 │      │  disputes · payouts · users  │
│  ★ THE ONE EXTERNAL      │      └──────────────────────────────┘
│    DEPENDENCY THAT       │
│    CANNOT BE FAKED       │
└──────────────────────────┘
```

## Components

| Component | Technology | State | Notes |
|---|---|---|---|
| Static front-end | HTML/CSS/JS, Estedad font | Complete | Works without any server; deploy the ZIP to any cPanel folder |
| Escrow engine | `js/escrow-engine.js`, no dependencies | Complete | Single source of truth; used by browser demo AND server |
| API server | Node.js built-ins only (`http`, `fs`) | Complete (demo) | JSON storage; replace with PostgreSQL for production |
| Payment gateway | Licensed partner (TODO) | **Not built** | Requires a CBI/Shaparak-licensed partner — see below |
| Bank escrow account | Partner bank | **Not built** | Buyer funds must sit in a segregated escrow account |
| KYC / seller verification | Partner + manual review | **Not built** | National ID + mobile match; see launch checklist in README |
| Courier tracking API | Post / courier APIs | **Not built** | Delivery scan can auto-confirm; today the buyer confirms |

## Data flow — one order

```
CREATED ──pay──▶ PAID_HELD ──ship──▶ SHIPPED ──deliver──▶ DELIVERED
   │                                                        │ 72h
   │ cancel                                                 ▼
   ▼                                                   RELEASED
CANCELLED                                   (or auto-release on timeout)

SHIPPED / DELIVERED ──dispute──▶ DISPUTED ──▶ ARBITRATION ──▶ REFUNDED
                                                              │ RELEASED
PAID_HELD ──7 days, no ship──▶ EXPIRED (full refund)
CREATED ──24h unpaid──▶ EXPIRED
```

Every transition is validated, idempotent (Idempotency-Key), and
appended to the order's audit ledger (`escrow_ledger` in the DB).
See `docs/algorithm.md` for the full spec.

## Boundaries — what the engine does NOT do

- **It does not move real money.** `Engine.pay()` records that a
  payment happened. The server's `pay` handler is a simulation until
  a licensed gateway is integrated (marked `TODO` in the code).
- **It does not verify identity.** Seller risk scores use history
  only; real KYC is a separate, licensed process.
- **It does not deliver goods.** Tracking codes are recorded; courier
  APIs are a future integration.
- **It does not settle disputes in law.** Arbitration here is a
  deterministic rule over evidence flags; a real service needs a
  human legal/arbitration team and contracts.

## Honest status

The engine, API contract, database schema and server are complete
and ready. The **one remaining external dependency** for real use
is a licensed payment partner + bank escrow account. That part
cannot be faked, and no licence or partner is claimed anywhere in
this project.
