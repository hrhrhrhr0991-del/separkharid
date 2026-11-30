# SepareKharid — Escrow API Server (optional add-on)

The server is a **thin HTTP wrapper** around the canonical escrow
engine in `../js/escrow-engine.js`. It adds only persistence (a JSON
file) and HTTP — every rule (fee, state machine, timeouts, dispute,
risk) lives in the engine and is shared with the browser demo.

## Run

```bash
node server/index.js
# SepareKharid escrow API (demo — no real money) on http://127.0.0.1:3000
```

Environment variables:

- `PORT` — listen port (default `3000`)
- `SEPARE_DATA_FILE` — where orders are stored (default
  `server/data.json`)

## Storage

Orders are stored in `server/data.json` (created on first write).
**`data.json` is gitignored and must never be committed** — it is
runtime state, like a database file. Delete it to reset the demo.

## Endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Service status |
| POST | `/orders` | Create an order (status `CREATED`) |
| GET | `/orders` | List orders (`?status=` filters by engine state) |
| GET | `/orders/:code` | Get one order (timeouts are applied first) |
| POST | `/orders/:code/pay` | Buyer pays — money moves to `PAID_HELD` |
| POST | `/orders/:code/ship` | Seller ships (`{ tracking }`) |
| POST | `/orders/:code/deliver` | Mark delivered — starts the 72h inspection window |
| POST | `/orders/:code/confirm` | Buyer confirms — releases the money |
| POST | `/orders/:code/dispute` | Buyer disputes (`{ reason }`) |
| POST | `/orders/:code/arbitrate` | Decide a dispute (`{ evidence }`) |
| POST | `/orders/:code/cancel` | Cancel (refund if already paid) |
| POST | `/orders/:code/timeouts` | Apply due timeouts (`{ now }`) |

Send an `Idempotency-Key` header with POSTs: replaying the same key
returns the earlier result instead of applying the event twice.
Invalid transitions return `409` with an engine error code
(`INVALID_TRANSITION`, `IDEMPOTENCY_KEY_CONFLICT`); bad input
returns `400` (`VALIDATION`); unknown orders return `404`.

Full contract with request/response examples: `docs/api.md`.

## Example

```bash
curl -X POST http://127.0.0.1:3000/orders \
  -H 'Content-Type: application/json' \
  -d '{"seller":"فروشگاه مدلینا","product":"کفش کتانی","price":400000}'
# → {"code":"SK-1001","status":"CREATED","price":400000,"fee":4000,"total":404000,...}

curl -X POST http://127.0.0.1:3000/orders/SK-1001/pay
curl -X POST http://127.0.0.1:3000/orders/SK-1001/ship \
  -H 'Content-Type: application/json' -d '{"tracking":"12345678901"}'
curl -X POST http://127.0.0.1:3000/orders/SK-1001/confirm
# → {"status":"RELEASED","releaseAmount":400000,...}
```

## Going live — payment gateway (TODO, required)

The `pay` handler is a **simulation**: it marks the payment as
received without talking to any bank. To go live you MUST:

1. Contract a **licensed CBI/Shaparak payment partner** (see
   `docs/architecture.md` — this is the one external dependency
   that cannot be faked).
2. In `server/index.js`, in the marked `pay` handler: create the
   payment at the gateway, verify the callback (signature **and**
   amount == `order.total`), and only then call `Engine.pay()`.
3. Move escrow funds to a **bank escrow account** (segregated from
   company funds) and record payouts in `escrow_ledger`
   (`docs/schema.sql`).
4. Replace the JSON file with a real database (the schema is in
   `docs/schema.sql`) and add authentication, rate limiting and
   HTTPS.

Until then this server is a demo and contract reference — it moves
no real money, has no licence and no payment partner.
