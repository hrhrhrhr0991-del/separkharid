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

## 9. Buyer-initiated requests

The natural entry path: the buyer asks for secure payment instead
of waiting for the seller to offer it. A seller offering secure
payment can look suspicious and work against them; a buyer asking
costs the seller nothing. An honest seller accepts — acceptance
itself is a sign of trust. A seller who declines is itself a
warning sign, and no money should be sent to them by card-to-card.

Request states: `REQUESTED, ACCEPTED, DECLINED, EXPIRED`.
Terminal states: `ACCEPTED, DECLINED, EXPIRED`.

```
REQUESTED ──ACCEPT──▶ ACCEPTED ──(creates order)──▶ order CREATED
    │
    ├──DECLINE──▶ DECLINED   (no order, no money moves)
    └──24h without an answer──▶ EXPIRED
```

- `createRequest({ sellerHandle, product, price, buyerName })` →
  request `RQ-1001, RQ-1002, …` in state `REQUESTED`, with
  `expiresAt = createdAt + 24h`. The request carries the same fee
  preview as the order it may become (1%, min 2,000, no cap); the
  fee is only charged when the order is paid.
- `acceptRequest(request, { orderCode })` → `ACCEPTED` and creates
  a normal order (`CREATED`, same fee rules) linked both ways
  (`request.orderCode` / `order.requestCode`). The order's ledger
  records `REQUEST_ACCEPTED` with the request code.
- `declineRequest(request)` → `DECLINED`. No order, no money.
- `checkRequestTimeouts(request, now)`: `REQUESTED` past
  `expiresAt` → `EXPIRED`. Idempotent.
- Every request transition is validated (`INVALID_TRANSITION`
  otherwise), idempotent via the same key contract as §5, and
  appended to the request's own audit ledger
  (`REQUEST_CREATED, ACCEPT, DECLINE, TIMEOUT`).
- `migrateLegacyRequest()` migrates stored requests the same way
  §8 migrates orders. The demo's localStorage shape is extended
  (`{ orders, requests, seq, reqSeq }`) under the same key
  (`separekharid_demo_orders_v1`); old data without `requests`
  loads with an empty request list.

## 10. Sellers & payout cards

A seller registers the card the settlement goes to — the flow
says "settled to the seller's registered card", so registration
is a real step, not a promise:

- `registerSeller({ name, instagramHandle, payoutCard })` →
  seller `SL-…` with `payoutCard` (digits), `payoutBank`
  (detected from the BIN), `payoutCardMasked` (e.g. `5022…8195`).
- Card validation (`validateCard`): the number must be exactly
  16 digits (`NOT_16_DIGITS` otherwise) and pass the Luhn check
  (`LUHN_FAILED` otherwise). An empty card is `EMPTY`.
- Bank detection (`detectBank`): the first 6 digits (BIN) map to
  the bank — 603799/610433 ملت، 621986 سامان، 622106 پارسیان،
  627648 صادرات، 627353 تجارت، 603770 کشاورزی، 589210 سپه،
  627412 اقتصاد نوین، 639346 سینا، 502229 پاسارگاد، 504706 شهر،
  628023 مسکن، 505785 ایران زمین، 505759 دی، 606373 قرض‌الحسنه
  مهر، 505416 گردشگری. An unknown BIN does not fail validation;
  only the bank name is then unknown.
- `maskCard(digits)` → first 4 + `…` + last 4. The full card is
  never shown outside the operator's own record: `publicSeller()`
  and the API strip it, and the demo shows only the masked form.
- `createOrder({ …, sellerPayoutCard, sellerBank, sellerId })`:
  the payout card is validated again at order creation, so an
  order can never carry a bad card. `acceptRequest()` passes the
  accepting seller's registered card through the same way.
- Re-registering the same handle replaces the old card; past
  settlements are unaffected.
- `migrateLegacySeller()` fills `handleKey`, `payoutCardMasked`
  and `payoutBank` on stored sellers.

## 11. Payment receipt (pay requires a reference)

Paying is not a click. The buyer transfers card-to-card to the
escrow card and submits the bank transfer reference (شماره
پیگیری/ارجاع بانکی):

- `pay(order, receiptRef, opts)` / `transition(order, PAY,
  { receiptRef })` — `receiptRef` is **required**. Missing →
  `VALIDATION` ("receipt reference is required"); fewer than 6
  digits in the reference → `VALIDATION` ("receipt reference must
  contain at least 6 digits").
- On success the order stores `receiptRef` + `receiptAt`, moves
  to `PAID_HELD`, and the ledger entry carries the reference in
  `meta.receiptRef`. The operator matches amount + order code +
  receipt reference against the bank statement before confirming
  the payment — see `docs/operations.md` (§2).
- The demo's payment step asks for the reference after showing
  the escrow card; the order detail shows it, and the success
  message is «رسید ثبت شد — در انتظار تایید واریز».
