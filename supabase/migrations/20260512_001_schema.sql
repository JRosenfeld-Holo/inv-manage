-- ============================================================
-- 2 Kings Inventory Management — Core Schema
-- Migration: 20260512_001_schema.sql
-- ============================================================

-- ENUMS

CREATE TYPE parallel_type AS ENUM (
  'base','silver_prizm','gold_prizm','red_prizm','blue_prizm',
  'green_prizm','orange_prizm','black_prizm','white_sparkle',
  'holo','refractor','xfractor','superfractor',
  'auto','patch_auto','rpa','other'
);

CREATE TYPE card_status AS ENUM (
  'in_inventory','auction_staged','sold_live',
  'listed_ebay','sold_ebay','archived'
);

CREATE TYPE grading_company AS ENUM (
  'raw','psa','bgs','sgc','cgc','hga','ace','other'
);

CREATE TYPE auction_status AS ENUM (
  'scheduled','live','completed','cancelled'
);

-- ============================================================
-- HELPER: updated_at trigger function
-- ============================================================

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

-- ============================================================
-- TABLE: auctions (create before cards due to FK)
-- ============================================================

CREATE TABLE auctions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL,
  status          auction_status NOT NULL DEFAULT 'scheduled',
  tiktok_live_url TEXT,
  started_at      TIMESTAMPTZ,
  ended_at        TIMESTAMPTZ,

  total_hammer    NUMERIC(10,2) DEFAULT 0,
  total_cost      NUMERIC(10,2) DEFAULT 0,
  total_profit    NUMERIC(10,2) DEFAULT 0,
  card_count      INTEGER DEFAULT 0,

  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER auctions_updated_at
  BEFORE UPDATE ON auctions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- TABLE: cards (core inventory)
-- ============================================================

CREATE TABLE cards (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- AI-identified card attributes
  player_name       TEXT NOT NULL,
  year              SMALLINT,
  brand             TEXT,
  product_name      TEXT,
  set_name          TEXT,
  card_number       TEXT,
  parallel          parallel_type NOT NULL DEFAULT 'base',
  serial_number     TEXT,
  print_run         SMALLINT,

  -- Grading
  grading_company   grading_company NOT NULL DEFAULT 'raw',
  grade             NUMERIC(3,1),
  cert_number       TEXT,

  -- Pricing
  cost_basis        NUMERIC(10,2) NOT NULL,
  ebay_comp_avg     NUMERIC(10,2),
  suggested_price   NUMERIC(10,2),
  list_price        NUMERIC(10,2),

  -- Status lifecycle
  status            card_status NOT NULL DEFAULT 'in_inventory',
  ingested_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  status_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Photos (Supabase Storage public URLs)
  primary_photo_url TEXT,
  photo_urls        TEXT[] DEFAULT '{}',

  -- AI metadata
  ai_confidence     NUMERIC(4,3),
  ai_raw_response   JSONB,

  -- eBay refs
  ebay_listing_id   TEXT,
  ebay_listed_at    TIMESTAMPTZ,

  -- Auction sale refs
  sold_auction_id   UUID REFERENCES auctions(id),
  hammer_price      NUMERIC(10,2),
  sold_at           TIMESTAMPTZ,

  notes             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER cards_updated_at
  BEFORE UPDATE ON cards FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- TABLE: auction_lots (individual card per auction)
-- ============================================================

CREATE TABLE auction_lots (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id      UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  card_id         UUID NOT NULL REFERENCES cards(id),
  lot_order       SMALLINT,
  hammer_price    NUMERIC(10,2),
  sold_at         TIMESTAMPTZ,
  buyer_username  TEXT,
  winning_bid_raw TEXT,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLE: auction_bids (real-time bid stream from watcher bot)
-- ============================================================

CREATE TABLE auction_bids (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id      UUID NOT NULL REFERENCES auctions(id),
  auction_lot_id  UUID REFERENCES auction_lots(id),
  username        TEXT NOT NULL,
  amount          NUMERIC(10,2) NOT NULL,
  confidence      TEXT NOT NULL CHECK (confidence IN ('high','medium','low')),
  raw_text        TEXT,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLE: ebay_comps (24h cached eBay sold pricing)
-- ============================================================

CREATE TABLE ebay_comps (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id         UUID REFERENCES cards(id) ON DELETE SET NULL,

  search_query    TEXT NOT NULL,
  search_hash     TEXT NOT NULL,
  specificity     TEXT,

  sold_prices     NUMERIC(10,2)[] NOT NULL DEFAULT '{}',
  avg_price       NUMERIC(10,2),
  median_price    NUMERIC(10,2),
  low_price       NUMERIC(10,2),
  high_price      NUMERIC(10,2),
  sample_count    SMALLINT,
  raw_ebay_items  JSONB,

  fetched_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours'),

  UNIQUE(search_hash)
);

-- ============================================================
-- TABLE: ebay_listings (eBay listings created by this system)
-- ============================================================

CREATE TABLE ebay_listings (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id           UUID NOT NULL REFERENCES cards(id),
  ebay_listing_id   TEXT NOT NULL UNIQUE,
  ebay_item_url     TEXT,
  list_price        NUMERIC(10,2) NOT NULL,
  listing_format    TEXT NOT NULL DEFAULT 'FixedPrice',
  listed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at           TIMESTAMPTZ,
  sold_at           TIMESTAMPTZ,
  sold_price        NUMERIC(10,2),
  status            TEXT NOT NULL DEFAULT 'active',
  raw_ebay_response JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER ebay_listings_updated_at
  BEFORE UPDATE ON ebay_listings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- TABLE: stale_capital_log (audit trail)
-- ============================================================

CREATE TABLE stale_capital_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id      UUID NOT NULL REFERENCES cards(id),
  event_type   TEXT NOT NULL,
  age_days     INTEGER,
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes        TEXT
);

-- ============================================================
-- TABLE: watcher_heartbeats (bot liveness)
-- ============================================================

CREATE TABLE watcher_heartbeats (
  auction_id  UUID PRIMARY KEY REFERENCES auctions(id),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
  bot_version TEXT
);

-- ============================================================
-- POSTGRES RPC: idempotent auction sale recording
-- ============================================================

CREATE OR REPLACE FUNCTION process_auction_sale(
  p_lot_id          UUID,
  p_hammer_price    NUMERIC,
  p_buyer_username  TEXT DEFAULT NULL,
  p_winning_bid_raw TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_lot  auction_lots%ROWTYPE;
  v_card cards%ROWTYPE;
  v_profit    NUMERIC;
  v_hype_pct  NUMERIC;
BEGIN
  SELECT * INTO v_lot FROM auction_lots WHERE id = p_lot_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'lot_not_found');
  END IF;
  IF v_lot.hammer_price IS NOT NULL THEN
    RETURN jsonb_build_object('already_sold', true, 'hammer_price', v_lot.hammer_price);
  END IF;

  UPDATE auction_lots
  SET hammer_price    = p_hammer_price,
      sold_at         = now(),
      buyer_username  = p_buyer_username,
      winning_bid_raw = p_winning_bid_raw
  WHERE id = p_lot_id;

  SELECT * INTO v_card FROM cards WHERE id = v_lot.card_id;
  v_profit := p_hammer_price - v_card.cost_basis;

  UPDATE cards
  SET status            = 'sold_live',
      hammer_price      = p_hammer_price,
      sold_at           = now(),
      sold_auction_id   = v_lot.auction_id,
      status_changed_at = now()
  WHERE id = v_lot.card_id;

  UPDATE auctions
  SET total_hammer = COALESCE(total_hammer, 0) + p_hammer_price,
      total_cost   = COALESCE(total_cost, 0)   + v_card.cost_basis,
      total_profit = COALESCE(total_profit, 0) + v_profit,
      card_count   = COALESCE(card_count, 0)   + 1
  WHERE id = v_lot.auction_id;

  IF v_card.ebay_comp_avg IS NOT NULL AND v_card.ebay_comp_avg > 0 THEN
    v_hype_pct := ROUND(
      ((p_hammer_price - v_card.ebay_comp_avg) / v_card.ebay_comp_avg) * 100, 1
    );
  END IF;

  RETURN jsonb_build_object(
    'success',          true,
    'profit',           v_profit,
    'hype_premium_pct', v_hype_pct,
    'player_name',      v_card.player_name
  );
END;
$$;

-- ============================================================
-- HELPER FUNCTION: revenue by day (last 7 days) for dashboard
-- ============================================================

CREATE OR REPLACE FUNCTION revenue_by_day_7()
RETURNS TABLE(date TEXT, revenue NUMERIC) LANGUAGE sql AS $$
  SELECT
    TO_CHAR(gs.day, 'Mon DD') AS date,
    COALESCE(SUM(c.hammer_price), 0) AS revenue
  FROM generate_series(
    CURRENT_DATE - INTERVAL '6 days',
    CURRENT_DATE,
    '1 day'
  ) AS gs(day)
  LEFT JOIN cards c ON DATE_TRUNC('day', c.sold_at) = gs.day
    AND c.status IN ('sold_live', 'sold_ebay')
  GROUP BY gs.day
  ORDER BY gs.day;
$$;
