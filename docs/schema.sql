-- SepareKharid — Database Schema (PostgreSQL)
-- Production target for the escrow service. The demo server uses a
-- JSON file instead; this schema is the contract for the real
-- database. Money is integer Toman. Times are timestamptz.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Order states (must match js/escrow-engine.js STATES).
CREATE TYPE order_status AS ENUM (
  'CREATED', 'PAID_HELD', 'SHIPPED', 'DELIVERED', 'RELEASED',
  'DISPUTED', 'ARBITRATION', 'REFUNDED', 'EXPIRED', 'CANCELLED'
);

CREATE TYPE risk_band AS ENUM ('LOW', 'MEDIUM', 'HIGH');
CREATE TYPE arbitration_outcome AS ENUM ('REFUNDED', 'RELEASED');

-- ------------------------------------------------------------------
-- Users: buyers and sellers share one table; a seller is a user
-- with a verified seller profile.
-- ------------------------------------------------------------------
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone         TEXT NOT NULL UNIQUE,
  full_name     TEXT NOT NULL,
  national_id   TEXT UNIQUE,          -- verified at KYC time
  email         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sellers (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  shop_name     TEXT NOT NULL,
  instagram_handle TEXT,
  verified      BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at   TIMESTAMPTZ,
  dispute_rate  NUMERIC(5,4) NOT NULL DEFAULT 0,  -- disputes / orders
  completed_orders INT NOT NULL DEFAULT 0,
  avg_price     BIGINT NOT NULL DEFAULT 0,        -- Toman
  risk_score    INT NOT NULL DEFAULT 35,          -- 0..100, see docs/algorithm.md
  risk_band     risk_band NOT NULL DEFAULT 'MEDIUM',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (risk_score BETWEEN 0 AND 100)
);

-- ------------------------------------------------------------------
-- Orders: one escrow transaction. fee = clamp(1% * price, 2000, 20000).
-- total = price + fee (what the buyer pays). payout = price.
-- ------------------------------------------------------------------
CREATE TABLE orders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT NOT NULL UNIQUE,           -- e.g. 'SK-1001'
  seller_id       UUID NOT NULL REFERENCES sellers(user_id),
  buyer_id        UUID REFERENCES users(id),
  product_name    TEXT NOT NULL,
  price           BIGINT NOT NULL CHECK (price >= 0),
  fee             BIGINT NOT NULL CHECK (fee >= 0),
  total           BIGINT NOT NULL CHECK (total = price + fee),
  payout          BIGINT NOT NULL CHECK (payout = price),
  status          order_status NOT NULL DEFAULT 'CREATED',
  tracking_code   TEXT,
  dispute_reason  TEXT,
  risk_score      INT NOT NULL DEFAULT 35,
  risk_band       risk_band NOT NULL DEFAULT 'MEDIUM',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at         TIMESTAMPTZ,
  shipped_at      TIMESTAMPTZ,
  delivered_at    TIMESTAMPTZ,
  released_at     TIMESTAMPTZ,
  refunded_at     TIMESTAMPTZ,
  disputed_at     TIMESTAMPTZ,
  refund_amount   BIGINT,
  release_amount  BIGINT,
  CHECK (fee = LEAST(20000, GREATEST(2000, (price * 1 / 100))) OR price = 0),
  CHECK (refund_amount IS NULL OR refund_amount = total),
  CHECK (release_amount IS NULL OR release_amount = payout)
);
CREATE INDEX idx_orders_seller ON orders (seller_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders (status, created_at DESC);
CREATE INDEX idx_orders_buyer ON orders (buyer_id, created_at DESC);

-- ------------------------------------------------------------------
-- Escrow ledger: append-only audit trail. Every state transition
-- writes exactly one row (CONFIRM from SHIPPED writes two: the
-- delivery step, then the release). Never UPDATE or DELETE rows.
-- ------------------------------------------------------------------
CREATE TABLE escrow_ledger (
  id              BIGSERIAL PRIMARY KEY,
  order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seq             INT NOT NULL,
  event           TEXT NOT NULL,   -- PAY, SHIP, CONFIRM, DISPUTE, ARBITRATE, TIMEOUT, ...
  from_status     order_status,
  to_status       order_status NOT NULL,
  actor           TEXT NOT NULL DEFAULT 'system',  -- buyer | seller | system | arbitrator
  meta            JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, seq),
  UNIQUE (order_id, idempotency_key)
);
CREATE INDEX idx_ledger_order ON escrow_ledger (order_id, seq);

-- ------------------------------------------------------------------
-- Disputes: one row per dispute; arbitration decides it.
-- ------------------------------------------------------------------
CREATE TABLE disputes (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reason                TEXT NOT NULL,
  evidence_delivered    BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_matches      BOOLEAN NOT NULL DEFAULT TRUE,
  evidence_counterfeit  BOOLEAN NOT NULL DEFAULT FALSE,
  buyer_evidence        BOOLEAN NOT NULL DEFAULT FALSE,
  seller_evidence       BOOLEAN NOT NULL DEFAULT FALSE,
  outcome               arbitration_outcome,
  outcome_reason        TEXT,   -- NOT_DELIVERED | COUNTERFEIT | MISMATCH | CLAIM_UNPROVEN | DELIVERED_AS_DESCRIBED
  decided_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id)
);

-- ------------------------------------------------------------------
-- Payouts: money actually leaving escrow (release to seller or
-- refund to buyer). One row per money movement; amounts must match
-- the order's release_amount / refund_amount.
-- ------------------------------------------------------------------
CREATE TABLE payouts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('RELEASE', 'REFUND')),
  amount          BIGINT NOT NULL CHECK (amount > 0),
  destination     TEXT NOT NULL,   -- seller bank account / buyer refund route
  gateway_ref     TEXT,            -- licensed gateway reference (TODO: real integration)
  status          TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ
);
CREATE INDEX idx_payouts_order ON payouts (order_id);
