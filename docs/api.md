# SepareKharid — API Contract

Base URL (demo server): `http://127.0.0.1:3000`
All money is integer Toman. All timestamps are ms epoch.
All responses are JSON. Errors: `{ "error": { "code", "message" } }`.

## Error codes

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION` | Bad input (missing seller/product, negative price, missing tracking) |
| 404 | `NOT_FOUND` | Unknown order, route or action |
| 409 | `INVALID_TRANSITION` | Event not allowed from the order's current state |
| 409 | `IDEMPOTENCY_KEY_CONFLICT` | Key already used for a different event |
| 500 | `INTERNAL` | Unexpected error |

Send `Idempotency-Key: <unique-key>` with POSTs. Replaying the same
key + event returns the earlier result (`duplicate: true`) instead
of applying the event twice.

## Order object

```json
{
  "id": "SK-1001",
  "code": "SK-1001",
  "seller": "فروشگاه مدلینا",
  "product": "کفش کتانی",
  "price": 400000,
  "fee": 4000,
  "total": 404000,
  "payout": 400000,
  "status": "PAID_HELD",
  "receiptRef": "987654321",
  "receiptAt": 1764500001000,
  "payoutBank": "پاسارگاد",
  "payoutCardMasked": "5022…0000",
  "tracking": "",
  "disputeReason": "",
  "risk": { "score": 35, "band": "MEDIUM", "reasons": ["NEW_SELLER"] },
  "createdAt": 1764500000000,
  "paidAt": 1764500001000,
  "shippedAt": null,
  "deliveredAt": null,
  "releasedAt": null,
  "refundedAt": null,
  "refundAmount": null,
  "releaseAmount": null,
  "ledger": [
    { "seq": 1, "id": "SK-1001-1", "event": "ORDER_CREATED", "from": null, "to": "CREATED", "at": 1764500000000, "actor": "seller", "meta": {} }
  ]
}
```

States: `CREATED, PAID_HELD, SHIPPED, DELIVERED, RELEASED, DISPUTED,
ARBITRATION, REFUNDED, EXPIRED, CANCELLED`.

Request states: `REQUESTED, ACCEPTED, DECLINED, EXPIRED`.

`receiptRef` is the bank transfer reference the buyer submits at
payment (required, ≥6 digits); `payoutCardMasked` is the seller's
registered payout card in masked form — the full card is never
returned by the API (see `docs/algorithm.md` §10–§11).

## Request object

```json
{
  "id": "RQ-1001",
  "code": "RQ-1001",
  "sellerHandle": "@modelina",
  "buyerName": "علی",
  "product": "کفش کتانی",
  "price": 400000,
  "fee": 4000,
  "total": 404000,
  "payout": 400000,
  "status": "REQUESTED",
  "orderCode": null,
  "createdAt": 1764500000000,
  "expiresAt": 1764586400000,
  "respondedAt": null,
  "ledger": [
    { "seq": 1, "id": "RQ-1001-1", "event": "REQUEST_CREATED", "from": null, "to": "REQUESTED", "at": 1764500000000, "actor": "buyer", "meta": {} }
  ]
}
```

The fee preview on a request is the same rule as on an order
(1%, min 2,000 Toman, no cap); it is only charged when the
resulting order is paid.

## Endpoints

### GET /health

```json
{ "ok": true, "service": "separekharid-escrow", "version": "1.0.0", "mode": "demo — no real money" }
```

### POST /sellers — register a seller's payout card

Request:

```json
{ "name": "فروشگاه مدلینا", "instagramHandle": "@modelina", "payoutCard": "5022290000000000" }
```

Response: `201`, the seller object. The card is validated by the
engine: exactly 16 digits and a passing Luhn check, otherwise
`400 VALIDATION` (`NOT_16_DIGITS` / `LUHN_FAILED` / `EMPTY`). The
bank is detected from the BIN (see `docs/algorithm.md` §10).
Re-registering the same handle replaces the old card. The full
card number is **never** returned by the API — only the masked
form (`payoutCardMasked`, e.g. `5022…8195`) and the bank.

### GET /sellers/:handle — get one seller

Response: `200`, the seller object with the masked payout card
and bank. Unknown handle: `404 NOT_FOUND`.

### POST /orders — create an order

Request:

```json
{ "seller": "فروشگاه مدلینا", "product": "کفش کتانی", "price": 400000, "sellerStats": { "orders": 0, "completed": 0, "disputes": 0, "avgPrice": 0 } }
```

Response: `201`, the order object (status `CREATED`, fee computed:
1%, min 2,000 Toman, no cap). When the seller has registered a
payout card (matched by seller name/handle), the order is linked
to it (`sellerId`, `payoutBank`, `payoutCardMasked`); settlement
goes to that card. The full payout card is never in the response.

### GET /orders — list orders

Optional query: `?status=RELEASED` (engine state). Response:
`{ "orders": [ ... ], "count": 1 }`. Due timeouts are applied
before listing.

### GET /orders/:code — get one order

Response: `200`, the order object. Due timeouts are applied first.
Unknown code: `404 NOT_FOUND`.

### POST /orders/:code/pay — buyer pays (receipt required)

Request:

```json
{ "receiptRef": "987654321" }
```

`CREATED → PAID_HELD`. The buyer has transferred card-to-card to
the escrow card and submits the bank transfer reference
(شماره پیگیری/ارجاع بانکی, at least 6 digits). **Without
`receiptRef` the payment is rejected** (`400 VALIDATION`); with
fewer than 6 digits it is also rejected. The reference is stored
on the order (`receiptRef`, `receiptAt`) so the operator can match
it against the bank statement — see `docs/operations.md` §2. The
money is now held in escrow. (Demo server: simulated — see the
gateway TODO in `server/index.js`.)

### POST /orders/:code/ship — seller ships

Request: `{ "tracking": "12345678901" }` (required, non-empty).
`PAID_HELD → SHIPPED`.

### POST /orders/:code/deliver — mark delivered

No body required. `SHIPPED → DELIVERED`; starts the 72-hour
inspection window.

### POST /orders/:code/confirm — buyer confirms

No body required. `SHIPPED → RELEASED` (atomic: recorded as
`DELIVERED` then `RELEASED` in the ledger) or
`DELIVERED → RELEASED`. The seller is paid `payout` (= price).

### POST /orders/:code/dispute — buyer disputes

Request: `{ "reason": "کالا تقلبی است" }`. Allowed from
`PAID_HELD`, `SHIPPED`, `DELIVERED` → `DISPUTED`. The dispute
reason is mapped to evidence flags (see `docs/algorithm.md`).

### POST /orders/:code/arbitrate — decide a dispute

Request:

```json
{
  "evidence": {
    "delivered": true,
    "matchesDescription": false,
    "isCounterfeit": true,
    "buyerEvidence": true,
    "sellerEvidence": false
  }
}
```

`DISPUTED → ARBITRATION → REFUNDED | RELEASED`, decided
deterministically from the evidence (see `docs/algorithm.md`).
Refund = `price + fee` in full; release = `price` to the seller.

### POST /orders/:code/cancel — cancel the order

`CREATED → CANCELLED`. `PAID_HELD → REFUNDED` (full refund of
`total`, because the buyer already paid).

### POST /orders/:code/timeouts — apply due timeouts

Request: `{ "now": 1764500000000 }` (optional; defaults to now).
Response: `{ "order": { ... }, "applied": [ { "event", "from", "to" } ] }`.

Timeouts: unpaid `CREATED` for 24h → `EXPIRED`; `PAID_HELD`
without shipping for 7 days → `EXPIRED` (full refund); `DELIVERED`
for 72h → `RELEASED`; `DISPUTED`/`ARBITRATION` for 48h →
auto-arbitrated from the recorded evidence.

### POST /requests — buyer requests secure payment

Request:

```json
{ "sellerHandle": "@modelina", "product": "کفش کتانی", "price": 400000, "buyerName": "علی" }
```

Response: `201`, the request object (status `REQUESTED`, code
`RQ-1001`, expires 24h after creation). This is the buyer-initiated
entry path: the buyer sends the request code to the seller in
Instagram DM; the seller answers from their own app.

### GET /requests/:code — get one request

Response: `200`, the request object. A due 24h timeout is applied
first (`REQUESTED` → `EXPIRED`). Unknown code: `404 NOT_FOUND`.

### POST /requests/:code/accept — seller accepts

`REQUESTED → ACCEPTED`, and a normal order is created (status
`CREATED`, same fee rules) linked to the request
(`request.orderCode` / `order.requestCode`). Response: `200`,
`{ "request": { ... }, "order": { ... } }`. Accepting is itself
the trust signal. From a non-`REQUESTED` state: `409
INVALID_TRANSITION`.

### POST /requests/:code/decline — seller declines

`REQUESTED → DECLINED`. No order is created and no money moves.
Response: `200`, the request object. A decline is itself a warning
sign for the buyer: do not pay such a seller by card-to-card.
