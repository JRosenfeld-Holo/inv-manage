-- ============================================================
-- 2 Kings Inventory Management — Performance Indexes
-- Migration: 20260512_003_indexes.sql
-- ============================================================

-- Hot path: filter cards by status (inventory page, dashboard)
CREATE INDEX idx_cards_status          ON cards(status);

-- Hot path: stale capital cron — in_inventory cards by age
CREATE INDEX idx_cards_ingested_status ON cards(ingested_at, status)
  WHERE status = 'in_inventory';

-- Hot path: revenue queries
CREATE INDEX idx_cards_sold_at         ON cards(sold_at)
  WHERE sold_at IS NOT NULL;

-- Hot path: eBay comp cache lookup
CREATE INDEX idx_ebay_comps_hash       ON ebay_comps(search_hash);
CREATE INDEX idx_ebay_comps_expires    ON ebay_comps(expires_at);

-- Hot path: auction lots per session
CREATE INDEX idx_auction_lots_auction  ON auction_lots(auction_id);

-- Hot path: live bid feed per auction
CREATE INDEX idx_auction_bids_auction  ON auction_bids(auction_id);
CREATE INDEX idx_auction_bids_received ON auction_bids(received_at);

-- Supporting: eBay listings per card
CREATE INDEX idx_ebay_listings_card    ON ebay_listings(card_id);

-- Supporting: stale capital log per card
CREATE INDEX idx_stale_log_card        ON stale_capital_log(card_id);
