# SepareKharid — Algorithm Specification

The full, exact spec of the escrow algorithm. The canonical
implementation is `js/escrow-engine.js`; this document is its
human-readable twin. If the two ever disagree, the engine is the
authority and this document must be updated.

## 1. Money

All money is integer Toman. No floats anywhere.

```
fee    = max(round(price × 0.01), 2000)   // 1%, min 2,000, NO cap
total  = price + fee        (what the buyer pays)
payout = price              (what the seller receives)
refund = total              (price + fee, in full, when a dispute is upheld)
```

Examples: 100,000 → fee 2,000 (min) · 400,000 → 4,000 ·
1,000,000 → 10,000 · 5,000,000 → 50,000 · 10,000,000 → 100,000 · 0 → 0.
There is no maximum cap on the fee (removed 2026-11-30).

## 2. State machine

States: `CREATED, PAID_HELD, SHIPPED, DELIVERED, RELEASED,
DISPUTED, ARBITRATION, REFUNDED, EXPIRED, CANCELLED`.
Terminal states: `RELEASED, REFUNDED, EXPIRED, CANCELLED`.

```
CREATED ──PAY──▶ PAID_HELD ──SHIP──▶ SHIPPED ──MARK_DELIVERED──▶ DELIVERED
   │                                                        │
   │ CANCEL                                                 │ CONFIRM (72h window)
   ▼                                                        ▼
CANCELLED                                                RELEASED
   ▲
   │ CANCEL (after payment → REFUNDED, full total)
PAID_HELD ──DISPUTE──▶ DISPUTED ──START_ARBITRATION──▶ ARBITRATION
SHIPPED ──DISPUTE──▶ DISPUTED        DELIVERED ──DISPUTE──▶ DISPUTED
SHIPPED ──CONFIRM──▶ RELEASED  (atomic: ledger shows DELIVERED then RELEASED)
ARBITRATION ──ARBITRATE──▶ REFUNDED | RELEASED
```

Every transition is validated: an event that is not allowed from
the current state is rejected with `INVALID_TRANSITION` and changes
nothing. Every successful transition appends one ledger entry
(`seq`, `event`, `from`, `to`, `at`, `actor`, `meta`,
`idempotencyKey`).

## 3. Timeouts (`checkTimeouts(order, now)`)

Applied in order; idempotent (a second call immediately after
applies nothing, because the state has already moved).

| From | Condition | To | Money |
|---|---|---|---|
| `CREATED` | unpaid for 24h | `EXPIRED` | — |
| `PAID_HELD` | not shipped within 7 days of `paidAt` | `EXPIRED` | full refund (`total`) |
| `DELIVERED` | 72h after `deliveredAt` | `RELEASED` | `payout` to seller |
| `DISPUTED` / `ARBITRATION` | 48h after `disputedAt` | auto-arbitrated | per §4 |

## 4. Dispute & arbitration

A dispute may be filed from `PAID_HELD`, `SHIPPED` or `DELIVERED`.
It freezes the funds and starts a 48-hour evidence window, after
which the case is decided deterministically from the evidence flags:

```
evidence = { delivered, matchesDescription, isCounterfeit,
             buyerEvidence, sellerEvidence }

if !delivered                                        → REFUNDED  (NOT_DELIVERED)
else if isCounterfeit && buyerEvidence              → REFUNDED  (COUNTERFEIT)
else if !matchesDescription && buyerEvidence        → REFUNDED  (MISMATCH)
else if (isCounterfeit || !matchesDescription)
        && !buyerEvidence                           → RELEASED  (CLAIM_UNPROVEN)
else                                                 → RELEASED  (DELIVERED_AS_DESCRIBED)
```

A claim of counterfeit or mismatch without buyer evidence is
unproven, so the seller is paid. A claim that the item never
arrived needs no buyer evidence (the tracking code proves it).

Dispute reasons are mapped to evidence flags by
`evidenceFromReason(reason)`: "نرسید" → not delivered;
"تقلبی" → counterfeit + buyer evidence; "مغایرت"/"متفاوت" →
mismatch + buyer evidence; "آسیب‌دیده" → mismatch + buyer
evidence.

## 5. Idempotency

`transition(order, event, payload, { idempotencyKey })`:

- The key is checked **before** validity. A replayed key for the
  same event returns `{ applied: false, duplicate: true }` and
  changes nothing (no double release, no double refund, no second
  ledger entry).
- A key reused for a *different* event throws
  `IDEMPOTENCY_KEY_CONFLICT`.
- A fresh key falls through to normal validation.
- The demo UI uses a fresh key per user action (each click is a
  new intent); server clients pass `Idempotency-Key` headers for
  safe retries.

## 6. Risk score (0–100)

```
score = base + disputeComponent + priceComponent − experienceDiscount
  base:            35 if the seller has 0 orders
                   25 if < 3 orders
                   10 otherwise
  disputeComponent: min(60, (disputes / orders) × 100)
  priceComponent:  +25 if price > 3× seller average
                   +15 if price > 2× seller average
                   +8  if price > 1.5× seller average
  experienceDiscount: −min(15, completed × 0.5)
  clamp to [0, 100], rounded
band: <30 LOW · 30–59 MEDIUM · ≥60 HIGH (flag for manual review)
```

Reasons are returned as codes (`NEW_SELLER`, `LOW_HISTORY`,
`HIGH_DISPUTE_RATE`, `HAS_DISPUTES`, `PRICE_ABOVE_AVERAGE`,
`MANUAL_REVIEW`).

## 7. Audit ledger

Every order carries `ledger: []`. Each entry:

```
{ seq, id, event, from, to, at, actor, meta, idempotencyKey }
```

The ledger is append-only: entries are never edited or deleted.
`CONFIRM` from `SHIPPED` writes two entries (`MARK_DELIVERED`,
then `CONFIRM`) so the ledger always shows delivery before release.

## 8. Migration

Orders stored by older demo versions (lowercase statuses like
`held`, no ledger) are migrated by `migrateLegacyOrder()`: the
status is mapped to the engine state, missing fields are filled,
and one `MIGRATED` ledger entry records the old status. The
localStorage key is unchanged (`separekharid_demo_orders_v1`), so
existing demo orders keep loading.
