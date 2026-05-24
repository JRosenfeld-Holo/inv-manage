# 2 Kings Inventory Management — Full Implementation Guide

> **For use with OpenClaw / AI coding agents.**
> This document is the complete specification for the 2 Kings trading card inventory
> management platform. Follow sections in order. Every code block is production-ready.

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Project Scaffold](#2-project-scaffold)
3. [Design System](#3-design-system)
4. [Database Schema (Supabase)](#4-database-schema)
5. [Supabase Edge Functions](#5-edge-functions)
6. [Frontend — Layout & UI Primitives](#6-frontend-layout--ui-primitives)
7. [Frontend — Pages](#7-frontend-pages)
8. [OpenClaw TikTok Watcher Bot](#8-watcher-bot)
9. [pg_cron Automation Jobs](#9-pg_cron-jobs)
10. [Authentication & Deployment](#10-auth--deployment)
11. [Environment Variables Reference](#11-environment-variables)
12. [Build Order & Checkpoints](#12-build-order)
13. [Testing Checklist](#13-testing-checklist)

---

## 1. System Overview

### Business Problem
A TikTok Live trading card auction business does 100% of its workflow manually:
photograph card → Google comp price → sell live → write down sale → manually list stale inventory on eBay. Target: 6× productivity multiplier.

### Four Core Flows

| Flow | Trigger | Output |
|------|---------|--------|
| **Scan** | Owner photographs card | Card identified, eBay comp fetched, saved to inventory |
| **Live Auction** | Owner starts TikTok stream | Real-time bid feed, one-tap SOLD, instant P&L |
| **Auto-List** | pg_cron at 30 days | Stale card auto-listed on eBay, capital unlocked |
| **BI Dashboard** | Always-on | Revenue, stale capital alerts, hype premium metrics |

### Architecture
```
┌─────────────────────────────────────────────────────────┐
│  Frontend (React/Vite → Vercel)                         │
│  Dashboard | Scan | Inventory | Live Auction | Settings  │
└─────────────────────┬───────────────────────────────────┘
                      │ Supabase JS Client (anon key + Realtime)
┌─────────────────────▼───────────────────────────────────┐
│  Supabase                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │  Postgres DB │  │ Edge Functions│  │   Storage    │  │
│  │  + pg_cron   │  │ (Deno/TS)    │  │ (card photos)│  │
│  └──────────────┘  └──────┬───────┘  └──────────────┘  │
└─────────────────────────── │ ──────────────────────────┘
                             │ external APIs
          ┌──────────────────┼──────────────────┐
          │                  │                  │
    Gemini 2.0 Flash    eBay Finding      eBay Inventory
    (card vision AI)    API (comps)       API (listing)

┌─────────────────────────────────────────────────────────┐
│  Watcher Bot (Node.js / local machine during stream)    │
│  Playwright + Stealth → TikTok Live Chat DOM            │
│  → parse bids → INSERT auction_bids → Supabase Realtime │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Project Scaffold

### Step 1 — Initialize directories

```bash
cd /Users/jonathanrosenfeld/Documents/2KingsInventoryManagement

# Frontend
npm create vite@latest frontend -- --template react-ts
cd frontend
npm install
npm install -D tailwindcss postcss autoprefixer @tailwindcss/forms
npm install @supabase/supabase-js react-router-dom recharts
npm install -D @types/react @types/react-dom
npx tailwindcss init -p
cd ..

# Watcher bot
mkdir -p watcher/src
cd watcher
npm init -y
npm install @supabase/supabase-js playwright playwright-extra puppeteer-extra-plugin-stealth dotenv
npm install -D typescript @types/node ts-node
npx tsc --init
cd ..

# Supabase functions directory
mkdir -p supabase/migrations supabase/functions/_shared
mkdir -p supabase/functions/scan-card
mkdir -p supabase/functions/fetch-ebay-comps
mkdir -p supabase/functions/create-ebay-listing
mkdir -p supabase/functions/process-auction-sale
```

### Step 2 — .gitignore

```
# Root
.env
.env.local
node_modules/

# Frontend
frontend/.env
frontend/.env.local
frontend/dist/

# Watcher
watcher/.env
watcher/dist/

# Supabase
supabase/.env
```

### Step 3 — Root .env.example

```bash
# Supabase (from your existing project Settings → API)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...

# Gemini (Google AI Studio → Get API key)
GEMINI_API_KEY=AIza...

# eBay Developer (developer.ebay.com → My Keys)
EBAY_APP_ID=YourApp-...
EBAY_CERT_ID=SandboxOrProd-...
EBAY_DEV_ID=your-dev-id
EBAY_REDIRECT_URI=https://your-vercel-app.vercel.app/settings/ebay-callback
EBAY_SANDBOX_MODE=false   # set true for testing

# Frontend (copy to frontend/.env)
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
```

---

## 3. Design System

### Tailwind Config (`frontend/tailwind.config.ts`)

```typescript
import type { Config } from 'tailwindcss'
import forms from '@tailwindcss/forms'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'slate-deep':   '#1e2535',
        'slate-mid':    '#252d3d',
        'slate-border': '#2e3a4f',
        'white-dim':    '#a8b4c4',
        'lime':         '#bffd11',
        'lime-dark':    '#9fd600',
        'amber-warn':   '#f59e0b',
        'red-loss':     '#ef4444',
        'green-profit': '#22c55e',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [forms],
} satisfies Config
```

### Global CSS (`frontend/src/index.css`)

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');

body {
  background-color: #1e2535;
  color: #ffffff;
  font-family: 'Inter', system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}

/* Scrollbar styling */
::-webkit-scrollbar { width: 6px; }
::-webkit-scrollbar-track { background: #1e2535; }
::-webkit-scrollbar-thumb { background: #2e3a4f; border-radius: 3px; }
```

### Design Rules (enforce these everywhere)
- `#bffd11` Lime **only** on: primary CTA buttons + positive profit/hype premium numbers
- Background: `slate-deep` (`#1e2535`) for page, `slate-mid` (`#252d3d`) for cards/panels
- Borders: `slate-border` (`#2e3a4f`)
- Warning state (stale capital, low AI confidence): `amber-warn` (`#f59e0b`)
- Loss: `red-loss` | Profit (non-live): `green-profit`

---

## 4. Database Schema

Run these migrations in order on your Supabase project (SQL Editor or Supabase CLI).

### Migration 001 — Core Schema

```sql
-- supabase/migrations/20260512_001_schema.sql

-- =====================================================
-- ENUMS
-- =====================================================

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

-- =====================================================
-- HELPER: updated_at trigger
-- =====================================================

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

-- =====================================================
-- TABLE: cards (core inventory)
-- =====================================================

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

  -- Photos (Supabase Storage)
  primary_photo_url TEXT,
  photo_urls        TEXT[] DEFAULT '{}',

  -- AI metadata
  ai_confidence     NUMERIC(4,3),
  ai_raw_response   JSONB,

  -- eBay listing refs (populated when auto-listed)
  ebay_listing_id   TEXT,
  ebay_listed_at    TIMESTAMPTZ,

  -- Auction sale refs (populated when sold live)
  sold_auction_id   UUID,
  hammer_price      NUMERIC(10,2),
  sold_at           TIMESTAMPTZ,

  notes             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER cards_updated_at
  BEFORE UPDATE ON cards FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================
-- TABLE: auctions (TikTok Live sessions)
-- =====================================================

CREATE TABLE auctions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL,
  status          auction_status NOT NULL DEFAULT 'scheduled',
  tiktok_live_url TEXT,
  started_at      TIMESTAMPTZ,
  ended_at        TIMESTAMPTZ,

  -- Computed at session close
  total_hammer    NUMERIC(10,2) DEFAULT 0,
  total_cost      NUMERIC(10,2) DEFAULT 0,
  total_profit    NUMERIC(10,2) DEFAULT 0,
  card_count      INTEGER DEFAULT 0,

  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER auctions_updated_at
  BEFORE UPDATE ON auctions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Add FK after both tables exist
ALTER TABLE cards ADD CONSTRAINT fk_cards_auction
  FOREIGN KEY (sold_auction_id) REFERENCES auctions(id);

-- =====================================================
-- TABLE: auction_lots (individual card ↔ auction)
-- =====================================================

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

-- =====================================================
-- TABLE: auction_bids (real-time bid stream from bot)
-- =====================================================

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

-- =====================================================
-- TABLE: ebay_comps (cached eBay sold comps, 24h TTL)
-- =====================================================

CREATE TABLE ebay_comps (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id         UUID REFERENCES cards(id) ON DELETE SET NULL,

  search_query    TEXT NOT NULL,
  search_hash     TEXT NOT NULL,

  sold_prices     NUMERIC(10,2)[] NOT NULL DEFAULT '{}',
  avg_price       NUMERIC(10,2),
  median_price    NUMERIC(10,2),
  low_price       NUMERIC(10,2),
  high_price      NUMERIC(10,2),
  sample_count    SMALLINT,
  specificity     TEXT,            -- 'precise' | 'no_serial' | 'no_parallel' | 'player_only'
  raw_ebay_items  JSONB,

  fetched_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours'),

  UNIQUE(search_hash)
);

-- =====================================================
-- TABLE: ebay_listings (listings created by this system)
-- =====================================================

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

-- =====================================================
-- TABLE: stale_capital_log (audit trail)
-- =====================================================

CREATE TABLE stale_capital_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id      UUID NOT NULL REFERENCES cards(id),
  event_type   TEXT NOT NULL,  -- 'warning_25d' | 'auto_listed_30d' | 'ebay_auth_error'
  age_days     INTEGER,
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes        TEXT
);

-- =====================================================
-- TABLE: watcher_heartbeats (bot liveness tracking)
-- =====================================================

CREATE TABLE watcher_heartbeats (
  auction_id  UUID PRIMARY KEY REFERENCES auctions(id),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
  bot_version TEXT
);

-- =====================================================
-- POSTGRES RPC: idempotent auction sale
-- =====================================================

CREATE OR REPLACE FUNCTION process_auction_sale(
  p_lot_id         UUID,
  p_hammer_price   NUMERIC,
  p_buyer_username TEXT DEFAULT NULL,
  p_winning_bid_raw TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_lot  auction_lots%ROWTYPE;
  v_card cards%ROWTYPE;
  v_profit    NUMERIC;
  v_hype_pct  NUMERIC;
BEGIN
  -- Idempotency: lock row, check if already sold
  SELECT * INTO v_lot FROM auction_lots WHERE id = p_lot_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'lot_not_found');
  END IF;
  IF v_lot.hammer_price IS NOT NULL THEN
    RETURN jsonb_build_object('already_sold', true, 'hammer_price', v_lot.hammer_price);
  END IF;

  -- Record the sale
  UPDATE auction_lots
  SET hammer_price    = p_hammer_price,
      sold_at         = now(),
      buyer_username  = p_buyer_username,
      winning_bid_raw = p_winning_bid_raw
  WHERE id = p_lot_id;

  -- Update card status
  SELECT * INTO v_card FROM cards WHERE id = v_lot.card_id;
  v_profit := p_hammer_price - v_card.cost_basis;

  UPDATE cards
  SET status            = 'sold_live',
      hammer_price      = p_hammer_price,
      sold_at           = now(),
      sold_auction_id   = v_lot.auction_id,
      status_changed_at = now()
  WHERE id = v_lot.card_id;

  -- Update auction running totals
  UPDATE auctions
  SET total_hammer = COALESCE(total_hammer, 0) + p_hammer_price,
      total_cost   = COALESCE(total_cost, 0)   + v_card.cost_basis,
      total_profit = COALESCE(total_profit, 0) + v_profit,
      card_count   = COALESCE(card_count, 0)   + 1
  WHERE id = v_lot.auction_id;

  -- Hype premium
  IF v_card.ebay_comp_avg IS NOT NULL AND v_card.ebay_comp_avg > 0 THEN
    v_hype_pct := ROUND(
      ((p_hammer_price - v_card.ebay_comp_avg) / v_card.ebay_comp_avg) * 100, 1
    );
  END IF;

  RETURN jsonb_build_object(
    'success',           true,
    'profit',            v_profit,
    'hype_premium_pct',  v_hype_pct,
    'player_name',       v_card.player_name
  );
END;
$$;
```

### Migration 002 — RLS Policies

```sql
-- supabase/migrations/20260512_002_rls.sql

-- Single-owner pattern: all authenticated requests = owner
-- Edge Functions and pg_cron use service_role (bypasses RLS)

ALTER TABLE cards             ENABLE ROW LEVEL SECURITY;
ALTER TABLE auctions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_lots      ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_bids      ENABLE ROW LEVEL SECURITY;
ALTER TABLE ebay_comps        ENABLE ROW LEVEL SECURITY;
ALTER TABLE ebay_listings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE stale_capital_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE watcher_heartbeats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner_all" ON cards             FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON auctions          FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON auction_lots      FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON auction_bids      FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON ebay_comps        FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON ebay_listings     FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON stale_capital_log FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner_all" ON watcher_heartbeats FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Allow watcher bot to insert bids (uses service_role in practice, but also allow anon for local testing)
CREATE POLICY "service_insert_bids" ON auction_bids FOR INSERT TO service_role WITH CHECK (true);
```

### Migration 003 — Indexes

```sql
-- supabase/migrations/20260512_003_indexes.sql

CREATE INDEX idx_cards_status           ON cards(status);
CREATE INDEX idx_cards_ingested_status  ON cards(ingested_at, status) WHERE status = 'in_inventory';
CREATE INDEX idx_cards_sold_at          ON cards(sold_at) WHERE sold_at IS NOT NULL;
CREATE INDEX idx_ebay_comps_hash        ON ebay_comps(search_hash);
CREATE INDEX idx_ebay_comps_expires     ON ebay_comps(expires_at);
CREATE INDEX idx_auction_lots_auction   ON auction_lots(auction_id);
CREATE INDEX idx_auction_bids_auction   ON auction_bids(auction_id);
CREATE INDEX idx_auction_bids_received  ON auction_bids(received_at);
CREATE INDEX idx_ebay_listings_card     ON ebay_listings(card_id);
CREATE INDEX idx_stale_log_card         ON stale_capital_log(card_id);
```

### Migration 004 — pg_cron Jobs

```sql
-- supabase/migrations/20260512_004_cron.sql
-- PREREQUISITE: Enable pg_cron and pg_net in Supabase Dashboard → Database → Extensions

-- Set configuration (run these as superuser / database owner)
ALTER DATABASE postgres SET "app.functions_url" = 'https://your-project.supabase.co/functions/v1';
ALTER DATABASE postgres SET "app.service_role_key" = 'eyJ...your_service_role_key...';

-- JOB 1: 25-day stale capital WARNING (8:00 AM UTC daily)
SELECT cron.schedule(
  'stale-capital-warning',
  '0 8 * * *',
  $$
    INSERT INTO stale_capital_log (card_id, event_type, age_days)
    SELECT
      id,
      'warning_25d',
      EXTRACT(DAY FROM now() - ingested_at)::INTEGER
    FROM cards
    WHERE
      status = 'in_inventory'
      AND ingested_at <= now() - INTERVAL '25 days'
      AND id NOT IN (
        SELECT card_id FROM stale_capital_log
        WHERE event_type = 'warning_25d'
          AND triggered_at > now() - INTERVAL '1 day'
      );
  $$
);

-- JOB 2: 30-day AUTO-LIST via Edge Function (8:05 AM UTC daily)
SELECT cron.schedule(
  'stale-capital-auto-list',
  '5 8 * * *',
  $$
    SELECT net.http_post(
      url     := current_setting('app.functions_url') || '/create-ebay-listing',
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', 'Bearer ' || current_setting('app.service_role_key')
      ),
      body    := jsonb_build_object('card_id', id::TEXT)::TEXT
    )
    FROM cards
    WHERE
      status = 'in_inventory'
      AND ingested_at <= now() - INTERVAL '30 days';
  $$
);

-- JOB 3: Hourly comp cache cleanup
SELECT cron.schedule(
  'ebay-comp-cleanup',
  '0 * * * *',
  $$
    DELETE FROM ebay_comps WHERE expires_at < now() - INTERVAL '7 days';
  $$
);
```

---

## 5. Edge Functions

All Edge Functions live in `supabase/functions/`. Deploy with:
```bash
supabase functions deploy scan-card
supabase functions deploy fetch-ebay-comps
supabase functions deploy create-ebay-listing
supabase functions deploy process-auction-sale
```

### Shared: `_shared/cors.ts`

```typescript
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function handleOptions(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  return null;
}
```

### Shared: `_shared/vault.ts`

```typescript
import { createClient } from 'npm:@supabase/supabase-js@2';

export async function getSecret(name: string): Promise<string> {
  const client = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const { data, error } = await client.rpc('vault.decrypted_secrets')
    .select('decrypted_secret')
    .eq('name', name)
    .single();
  if (error || !data) throw new Error(`Vault secret '${name}' not found`);
  return data.decrypted_secret;
}
```

> **Note:** Store API keys in Supabase Vault via Dashboard → Settings → Vault.
> Key names: `GEMINI_API_KEY`, `EBAY_APP_ID`, `EBAY_REFRESH_TOKEN`, `EBAY_CERT_ID`

### Function 1: `scan-card/index.ts`

```typescript
import { createClient } from 'npm:@supabase/supabase-js@2';
import { GoogleGenerativeAI } from 'npm:@google/generative-ai@0.21.0';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { getSecret } from '../_shared/vault.ts';

const GEMINI_SYSTEM_PROMPT = `You are a TCG (Trading Card Game) identification expert
specializing in sports cards (basketball, football, baseball, soccer, hockey) and Pokémon.
Analyze the provided card image and return structured JSON.

IDENTIFICATION PRIORITIES:
1. Player/Character name — read from card front text
2. Year — copyright text, set branding, or border style
3. Brand/Manufacturer — Panini, Topps, Upper Deck, Leaf, Donruss, etc.
4. Product line — Prizm, Optic, Chrome, Mosaic, Select, etc.
5. Card number — lower corners (e.g., #247, BG-12, RC-33)
6. Parallel — examine BORDER EDGES not center (glare heaviest at center):
   - base: standard non-shiny surface
   - silver_prizm: silver/rainbow shimmer border
   - gold_prizm: gold holo pattern
   - red_prizm/blue_prizm/etc: color-specific holo
   - refractor: rainbow sheen at angles (Topps Chrome)
   - auto: physical ink signature or "Autograph" text
   - patch_auto/rpa: jersey/patch piece embedded
7. Serial number — look ALL four corners + edges for foil stamp (e.g., "23/49")
   Common print runs: /10 /25 /49 /99 /149 /199 /299 /499 /999
8. Grading slab: PSA=red label, BGS=black label, SGC=black, CGC=blue
   Read grade number AND cert number from label.

RULES:
- NEVER fabricate card numbers or serial numbers — use null if unreadable.
- If parallel unclear due to glare: return best guess with low confidence_notes.
- Return ONLY valid JSON, no markdown, no explanation.

JSON SCHEMA:
{
  "player_name": string,
  "year": number | null,
  "brand": string | null,
  "product_name": string | null,
  "set_name": string | null,
  "card_number": string | null,
  "parallel": "base"|"silver_prizm"|"gold_prizm"|"red_prizm"|"blue_prizm"|
              "green_prizm"|"orange_prizm"|"black_prizm"|"white_sparkle"|
              "holo"|"refractor"|"xfractor"|"superfractor"|
              "auto"|"patch_auto"|"rpa"|"other",
  "serial_number": string | null,
  "print_run": number | null,
  "grading_company": "raw"|"psa"|"bgs"|"sgc"|"cgc"|"hga"|"ace"|"other",
  "grade": number | null,
  "cert_number": string | null,
  "confidence": number,
  "confidence_notes": string
}`;

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req);
  if (optRes) return optRes;

  try {
    const { image_base64, storage_path, cost_basis } = await req.json();
    if (!cost_basis) {
      return new Response(JSON.stringify({ error: 'cost_basis required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );
    const geminiKey = await getSecret('GEMINI_API_KEY');

    // Handle image: upload to storage if raw base64 provided
    let imageBase64 = image_base64;
    let publicUrl = storage_path;

    if (image_base64 && !storage_path) {
      const photoId = crypto.randomUUID();
      const photoPath = `cards/${photoId}.jpg`;
      const imgBuffer = Uint8Array.from(atob(image_base64), c => c.charCodeAt(0));
      const { error: uploadError } = await supabase.storage
        .from('card-photos')
        .upload(photoPath, imgBuffer, { contentType: 'image/jpeg' });
      if (uploadError) throw uploadError;
      const { data: { publicUrl: url } } = supabase.storage
        .from('card-photos')
        .getPublicUrl(photoPath);
      publicUrl = url;
    }

    // Call Gemini 2.0 Flash
    const genAI = new GoogleGenerativeAI(geminiKey);
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.0-flash',
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
        maxOutputTokens: 1024,
      },
    });

    const result = await model.generateContent([
      { text: GEMINI_SYSTEM_PROMPT },
      {
        inlineData: {
          mimeType: 'image/jpeg',
          data: imageBase64 ?? await fetchImageAsBase64(publicUrl!),
        },
      },
      { text: 'Identify this trading card:' },
    ]);

    const rawText = result.response.text();
    let cardData: Record<string, unknown>;
    try {
      cardData = JSON.parse(rawText);
    } catch {
      // Gemini parse failure — return raw for manual fill
      return new Response(JSON.stringify({
        card: null,
        ai_raw_response: rawText,
        ai_confidence: 0,
        storage_url: publicUrl,
        parse_error: true,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Fetch eBay comps (10s timeout)
    let comps = null;
    try {
      const compsRes = await Promise.race([
        fetchComps(cardData, supabase),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10_000)),
      ]);
      comps = compsRes;
    } catch {
      // comps timed out — frontend will poll
    }

    return new Response(JSON.stringify({
      card: { ...cardData, cost_basis },
      comps,
      storage_url: publicUrl,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

async function fetchImageAsBase64(url: string): Promise<string> {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

async function fetchComps(cardData: Record<string, unknown>, supabase: ReturnType<typeof createClient>) {
  const res = await supabase.functions.invoke('fetch-ebay-comps', {
    body: {
      player_name:      cardData.player_name,
      year:             cardData.year,
      product_name:     cardData.product_name,
      card_number:      cardData.card_number,
      parallel:         cardData.parallel,
      serial_number:    cardData.serial_number,
      print_run:        cardData.print_run,
      grading_company:  cardData.grading_company,
      grade:            cardData.grade,
    },
  });
  return res.data;
}
```

### Function 2: `fetch-ebay-comps/index.ts`

```typescript
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { getSecret } from '../_shared/vault.ts';

const PARALLEL_KEYWORDS: Record<string, string> = {
  silver_prizm:  'Silver Prizm',
  gold_prizm:    'Gold Prizm',
  red_prizm:     'Red Prizm',
  blue_prizm:    'Blue Prizm',
  green_prizm:   'Green Prizm',
  orange_prizm:  'Orange Prizm',
  black_prizm:   'Black Prizm',
  refractor:     'Refractor',
  xfractor:      'X-Fractor',
  superfractor:  'Superfractor 1/1',
  auto:          'Auto',
  patch_auto:    'Patch Auto',
  rpa:           'RPA',
};

function buildQuery(card: Record<string, unknown>, level: 'precise'|'no_serial'|'no_parallel'|'player_only'): string {
  const parts: string[] = [];
  if (card.year) parts.push(String(card.year));
  parts.push(String(card.player_name));
  if (card.product_name) parts.push(String(card.product_name));

  if (level === 'precise' || level === 'no_serial') {
    const parallel = card.parallel as string;
    if (parallel && parallel !== 'base' && PARALLEL_KEYWORDS[parallel]) {
      parts.push(PARALLEL_KEYWORDS[parallel]);
    }
  }
  if (level === 'precise' && card.print_run) {
    parts.push(`/${card.print_run}`);
  }
  if (card.grading_company && card.grading_company !== 'raw' && card.grade) {
    parts.push(`${String(card.grading_company).toUpperCase()} ${card.grade}`);
  }
  if ((level === 'precise' || level === 'no_serial') && card.card_number) {
    parts.push(`#${card.card_number}`);
  }
  return parts.join(' ');
}

function normalize(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

async function md5(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function computeStats(prices: number[]) {
  if (prices.length === 0) return null;
  const sorted = [...prices].sort((a, b) => a - b);
  const trimmed = prices.length > 10
    ? sorted.slice(Math.floor(sorted.length * 0.05), Math.ceil(sorted.length * 0.95))
    : sorted;
  const sum = trimmed.reduce((s, p) => s + p, 0);
  const avg = Math.round((sum / trimmed.length) * 100) / 100;
  const median = trimmed[Math.floor(trimmed.length / 2)];
  return {
    avg_price:    avg,
    median_price: median,
    low_price:    trimmed[0],
    high_price:   trimmed[trimmed.length - 1],
    sample_count: trimmed.length,
    suggested_price: Math.round(median * 0.95 * 100) / 100,
    sold_prices:  trimmed,
  };
}

async function fetchEbayComps(query: string, appId: string): Promise<number[]> {
  const url = new URL('https://svcs.ebay.com/services/search/FindingService/v1');
  url.searchParams.set('OPERATION-NAME', 'findCompletedItems');
  url.searchParams.set('SERVICE-VERSION', '1.0.0');
  url.searchParams.set('SECURITY-APPNAME', appId);
  url.searchParams.set('RESPONSE-DATA-FORMAT', 'JSON');
  url.searchParams.set('keywords', query);
  url.searchParams.set('itemFilter(0).name', 'SoldItemsOnly');
  url.searchParams.set('itemFilter(0).value', 'true');
  url.searchParams.set('itemFilter(1).name', 'ListingType');
  url.searchParams.set('itemFilter(1).value', 'AuctionWithBIN');
  url.searchParams.set('itemFilter(2).name', 'ListingType');
  url.searchParams.set('itemFilter(2).value(0)', 'Auction');
  url.searchParams.set('itemFilter(2).value(1)', 'FixedPrice');
  url.searchParams.set('sortOrder', 'EndTimeSoonest');
  url.searchParams.set('paginationInput.entriesPerPage', '50');

  const res = await fetch(url.toString());
  const json = await res.json();
  const items = json?.findCompletedItemsResponse?.[0]?.searchResult?.[0]?.item;
  if (!items?.length) return [];

  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  return items
    .filter((item: Record<string, unknown[]>) => {
      const endTime = new Date((item.listingInfo as Record<string, string[]>[])[0].endTime[0]);
      return endTime > cutoff;
    })
    .map((item: Record<string, unknown[]>) => {
      const priceStr = ((item.sellingStatus as Record<string, unknown[]>[])[0]
        .currentPrice as Record<string, string>[])[0]['__value__'];
      return parseFloat(priceStr);
    })
    .filter((p: number) => !isNaN(p) && p > 0);
}

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req);
  if (optRes) return optRes;

  try {
    const body = await req.json();
    const { card_id, force_refresh, ...cardAttrs } = body;

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );
    const ebayAppId = await getSecret('EBAY_APP_ID');

    // Try cache first
    const levels: Array<'precise'|'no_serial'|'no_parallel'|'player_only'> =
      ['precise', 'no_serial', 'no_parallel', 'player_only'];

    for (const level of levels) {
      const query = buildQuery(cardAttrs, level);
      const hash = await md5(normalize(query));

      // Cache check
      if (!force_refresh) {
        const { data: cached } = await supabase
          .from('ebay_comps')
          .select('*')
          .eq('search_hash', hash)
          .gt('expires_at', new Date().toISOString())
          .maybeSingle();
        if (cached) {
          return new Response(JSON.stringify({ ...cached, from_cache: true, specificity: level }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }

      // Fetch from eBay
      const prices = await fetchEbayComps(query, ebayAppId);
      const stats = computeStats(prices);

      if (!stats || stats.sample_count < 3) continue; // try less specific query

      // Save to cache
      await supabase.from('ebay_comps').upsert({
        card_id:      card_id ?? null,
        search_query: query,
        search_hash:  hash,
        specificity:  level,
        ...stats,
        fetched_at:   new Date().toISOString(),
        expires_at:   new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }, { onConflict: 'search_hash' });

      // Update card's ebay_comp_avg if card_id provided
      if (card_id) {
        await supabase.from('cards')
          .update({ ebay_comp_avg: stats.avg_price, suggested_price: stats.suggested_price })
          .eq('id', card_id);
      }

      return new Response(JSON.stringify({
        ...stats,
        search_query: query,
        specificity:  level,
        from_cache:   false,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // No results at any level
    return new Response(JSON.stringify({
      sample_count: 0,
      specificity:  'none',
      message: 'No sold comps found on eBay for this card',
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
```

### Function 3: `process-auction-sale/index.ts`

```typescript
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req);
  if (optRes) return optRes;

  try {
    const { auction_lot_id, hammer_price, buyer_username, winning_bid_raw } = await req.json();

    if (!auction_lot_id || !hammer_price) {
      return new Response(JSON.stringify({ error: 'auction_lot_id and hammer_price required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const { data, error } = await supabase.rpc('process_auction_sale', {
      p_lot_id:          auction_lot_id,
      p_hammer_price:    hammer_price,
      p_buyer_username:  buyer_username ?? null,
      p_winning_bid_raw: winning_bid_raw ?? null,
    });

    if (error) throw error;

    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
```

### Function 4: `create-ebay-listing/index.ts`

```typescript
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { getSecret } from '../_shared/vault.ts';

const PARALLEL_LABELS: Record<string, string> = {
  silver_prizm: 'Silver Prizm', gold_prizm: 'Gold Prizm',
  red_prizm: 'Red Prizm', blue_prizm: 'Blue Prizm',
  green_prizm: 'Green Prizm', orange_prizm: 'Orange Prizm',
  refractor: 'Refractor', xfractor: 'X-Fractor',
  superfractor: 'Superfractor', auto: 'Auto', patch_auto: 'Patch Auto', rpa: 'RPA',
};

function buildTitle(card: Record<string, unknown>): string {
  const parts = [
    card.year, card.brand, card.product_name,
    card.card_number ? `#${card.card_number}` : null,
    card.player_name,
    card.parallel !== 'base' ? PARALLEL_LABELS[card.parallel as string] : null,
    card.serial_number ?? null,
    card.grading_company !== 'raw'
      ? `${String(card.grading_company).toUpperCase()} ${card.grade}`
      : null,
  ].filter(Boolean).join(' ');
  return parts.substring(0, 80);
}

async function getEbayAccessToken(certId: string, refreshToken: string): Promise<string> {
  const creds = btoa(`${await getSecret('EBAY_APP_ID')}:${certId}`);
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${creds}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}&scope=https://api.ebay.com/oauth/api_scope/sell.inventory`,
  });
  const json = await res.json();
  if (!json.access_token) throw new Error(`eBay OAuth failed: ${JSON.stringify(json)}`);
  return json.access_token;
}

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req);
  if (optRes) return optRes;

  try {
    const { card_id, price_override, listing_duration = 'GTC' } = await req.json();

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Fetch card
    const { data: card, error: cardErr } = await supabase
      .from('cards').select('*').eq('id', card_id).single();
    if (cardErr || !card) throw new Error(`Card not found: ${card_id}`);
    if (card.status !== 'in_inventory') {
      return new Response(JSON.stringify({ skipped: true, reason: `Card status is ${card.status}` }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Get eBay credentials
    let certId: string, refreshToken: string;
    try {
      certId = await getSecret('EBAY_CERT_ID');
      refreshToken = await getSecret('EBAY_REFRESH_TOKEN');
    } catch {
      // Store auth error in stale_capital_log
      await supabase.from('stale_capital_log').insert({
        card_id, event_type: 'ebay_auth_error', notes: 'No eBay credentials in Vault',
      });
      return new Response(JSON.stringify({ error: 'eBay not connected' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const accessToken = await getEbayAccessToken(certId, refreshToken);
    const sku = `2KINGS-${card_id.substring(0, 8)}`;
    const listPrice = price_override ?? card.list_price ?? card.suggested_price ?? card.ebay_comp_avg;
    if (!listPrice) throw new Error('No price available for listing');

    const imageUrls = [card.primary_photo_url, ...(card.photo_urls ?? [])].filter(Boolean);

    // Step 1: Create inventory item
    const inventoryRes = await fetch(
      `https://api.ebay.com/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`,
      {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Content-Language': 'en-US',
        },
        body: JSON.stringify({
          condition: card.grading_company !== 'raw' ? 'LIKE_NEW' : 'USED_EXCELLENT',
          product: {
            title: buildTitle(card),
            imageUrls,
            aspects: {
              Sport: ['Basketball'],
              Player: [card.player_name],
              Year: card.year ? [String(card.year)] : [],
              Set: card.product_name ? [card.product_name] : [],
              Parallel: [card.parallel],
              ...(card.grade ? { Grade: [String(card.grade)] } : {}),
              ...(card.grading_company !== 'raw' ? { 'Grading Company': [card.grading_company.toUpperCase()] } : {}),
            },
          },
          availability: {
            shipToLocationAvailability: { quantity: 1 },
          },
        }),
      }
    );
    if (!inventoryRes.ok) {
      const errText = await inventoryRes.text();
      throw new Error(`eBay inventory PUT failed: ${errText}`);
    }

    // Step 2: Create offer
    const offerRes = await fetch('https://api.ebay.com/sell/inventory/v1/offer', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Content-Language': 'en-US',
      },
      body: JSON.stringify({
        sku,
        marketplaceId: 'EBAY_US',
        format: 'FIXED_PRICE',
        pricingSummary: {
          price: { value: String(listPrice), currency: 'USD' },
        },
        listingDuration: listing_duration,
        categoryId: '261328',
        merchantLocationKey: '2KINGS_MAIN',
      }),
    });
    const offerJson = await offerRes.json();
    if (!offerJson.offerId) throw new Error(`eBay offer creation failed: ${JSON.stringify(offerJson)}`);

    // Step 3: Publish offer
    const publishRes = await fetch(
      `https://api.ebay.com/sell/inventory/v1/offer/${offerJson.offerId}/publish`,
      { method: 'POST', headers: { 'Authorization': `Bearer ${accessToken}` } }
    );
    const publishJson = await publishRes.json();
    const listingId = publishJson.listingId;
    const itemUrl = `https://www.ebay.com/itm/${listingId}`;

    // Update DB
    await Promise.all([
      supabase.from('cards').update({
        status: 'listed_ebay',
        ebay_listing_id: listingId,
        ebay_listed_at: new Date().toISOString(),
        list_price: listPrice,
        status_changed_at: new Date().toISOString(),
      }).eq('id', card_id),
      supabase.from('ebay_listings').insert({
        card_id,
        ebay_listing_id: listingId,
        ebay_item_url: itemUrl,
        list_price: listPrice,
        raw_ebay_response: publishJson,
      }),
      supabase.from('stale_capital_log').insert({
        card_id, event_type: 'auto_listed_30d',
        age_days: Math.floor((Date.now() - new Date(card.ingested_at).getTime()) / 86400000),
      }),
    ]);

    return new Response(JSON.stringify({
      success: true,
      ebay_listing_id: listingId,
      ebay_item_url: itemUrl,
      list_price: listPrice,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
```

---

## 6. Frontend — Layout & UI Primitives

### `frontend/src/lib/supabase.ts`

```typescript
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);
```

### `frontend/src/lib/formatters.ts`

```typescript
export const usd = (n: number | null | undefined): string =>
  n == null ? '—' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const pct = (n: number | null | undefined): string =>
  n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

export const daysAgo = (iso: string): number =>
  Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
```

### `frontend/src/components/ui/Button.tsx`

```tsx
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({ variant = 'primary', size = 'md', className = '', children, ...props }: ButtonProps) {
  const base = 'font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-deep disabled:opacity-50';
  const variants = {
    primary:   'bg-lime text-slate-deep hover:bg-lime-dark focus:ring-lime',
    secondary: 'bg-slate-mid text-white border border-slate-border hover:bg-slate-border focus:ring-slate-border',
    ghost:     'text-white-dim hover:text-white hover:bg-slate-mid focus:ring-slate-border',
    danger:    'bg-red-loss text-white hover:bg-red-600 focus:ring-red-loss',
  };
  const sizes = { sm: 'px-3 py-1.5 text-sm', md: 'px-4 py-2 text-sm', lg: 'px-6 py-3 text-base' };
  return (
    <button className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
      {children}
    </button>
  );
}
```

### `frontend/src/components/ui/StatTile.tsx`

```tsx
interface StatTileProps {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;   // true = value in Lime
  warn?: boolean;     // true = value in amber
  alert?: boolean;    // true = value in red
}

export function StatTile({ label, value, sub, accent, warn, alert }: StatTileProps) {
  const valueColor = accent ? 'text-lime' : warn ? 'text-amber-warn' : alert ? 'text-red-loss' : 'text-white';
  return (
    <div className="bg-slate-mid border border-slate-border rounded-xl p-4">
      <p className="text-white-dim text-xs font-medium uppercase tracking-wider">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${valueColor}`}>{value}</p>
      {sub && <p className="text-white-dim text-xs mt-0.5">{sub}</p>}
    </div>
  );
}
```

### `frontend/src/components/ui/Badge.tsx`

```tsx
const STATUS_STYLES: Record<string, string> = {
  in_inventory:   'bg-slate-border text-white-dim',
  auction_staged: 'bg-blue-900 text-blue-200',
  sold_live:      'bg-lime/20 text-lime border border-lime/30',
  listed_ebay:    'bg-amber-warn/20 text-amber-warn',
  sold_ebay:      'bg-green-profit/20 text-green-profit',
  archived:       'bg-slate-deep text-white-dim',
};

const STATUS_LABELS: Record<string, string> = {
  in_inventory:   'In Inventory',
  auction_staged: 'Staged',
  sold_live:      'Sold Live',
  listed_ebay:    'On eBay',
  sold_ebay:      'Sold eBay',
  archived:       'Archived',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLES[status] ?? 'bg-slate-border text-white-dim'}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}
```

### `frontend/src/components/layout/Sidebar.tsx`

```tsx
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, ScanLine, Package, Radio, Settings } from 'lucide-react';

const nav = [
  { to: '/',          icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/scan',      icon: ScanLine,        label: 'Scan Card'  },
  { to: '/inventory', icon: Package,         label: 'Inventory'  },
  { to: '/auctions',  icon: Radio,           label: 'Auctions'   },
  { to: '/settings',  icon: Settings,        label: 'Settings'   },
];

export function Sidebar() {
  return (
    <aside className="fixed left-0 top-0 h-full w-56 bg-slate-mid border-r border-slate-border flex flex-col z-30">
      <div className="px-5 py-5 border-b border-slate-border">
        <span className="text-lime font-bold text-lg tracking-tight">2 Kings</span>
        <span className="text-white-dim text-xs ml-1">TCG</span>
      </div>
      <nav className="flex-1 px-3 py-4 space-y-1">
        {nav.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} end={to === '/'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors
               ${isActive
                 ? 'bg-lime/10 text-lime'
                 : 'text-white-dim hover:text-white hover:bg-slate-deep'}`
            }>
            <Icon size={18} />
            {label}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
```

---

## 7. Frontend Pages

### `frontend/src/App.tsx`

```tsx
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Sidebar } from './components/layout/Sidebar';
import { DashboardPage } from './pages/DashboardPage';
import { ScanPage } from './pages/ScanPage';
import { InventoryPage } from './pages/InventoryPage';
import { AuctionPage } from './pages/AuctionPage';
import { AuctionSessionPage } from './pages/AuctionSessionPage';
import { SettingsPage } from './pages/SettingsPage';
import { useSession } from './hooks/useSession';
import { LoginPage } from './pages/LoginPage';

export default function App() {
  const { session, loading } = useSession();
  if (loading) return <div className="h-screen bg-slate-deep" />;
  if (!session) return <LoginPage />;

  return (
    <BrowserRouter>
      <div className="flex min-h-screen bg-slate-deep">
        <Sidebar />
        <main className="ml-56 flex-1 p-6">
          <Routes>
            <Route path="/"                   element={<DashboardPage />} />
            <Route path="/scan"               element={<ScanPage />} />
            <Route path="/inventory"          element={<InventoryPage />} />
            <Route path="/auctions"           element={<AuctionPage />} />
            <Route path="/auctions/:id"       element={<AuctionSessionPage />} />
            <Route path="*"                   element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
```

### `frontend/src/pages/ScanPage.tsx`

```tsx
import { useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { supabase } from '../lib/supabase';
import { usd } from '../lib/formatters';
import { useNavigate } from 'react-router-dom';

type ScanState = 'idle' | 'capturing' | 'analyzing' | 'review' | 'saving';

interface CardResult {
  player_name: string;
  year: number | null;
  brand: string | null;
  product_name: string | null;
  set_name: string | null;
  card_number: string | null;
  parallel: string;
  serial_number: string | null;
  print_run: number | null;
  grading_company: string;
  grade: number | null;
  cert_number: string | null;
  ai_confidence: number;
  cost_basis: number;
}

interface CompsResult {
  avg_price: number;
  median_price: number;
  low_price: number;
  high_price: number;
  sample_count: number;
  suggested_price: number;
  search_query: string;
  specificity: string;
}

export function ScanPage() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [state, setState] = useState<ScanState>('idle');
  const [mode, setMode] = useState<'camera' | 'upload'>('upload');
  const [costBasis, setCostBasis] = useState('');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [storageUrl, setStorageUrl] = useState<string | null>(null);
  const [card, setCard] = useState<CardResult | null>(null);
  const [comps, setComps] = useState<CompsResult | null>(null);
  const [listPrice, setListPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function startCamera() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (videoRef.current) videoRef.current.srcObject = stream;
  }

  function captureFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    const base64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    setCapturedImage(base64);
  }

  async function analyzeCard() {
    if (!capturedImage && !storageUrl) return;
    if (!costBasis || isNaN(Number(costBasis))) {
      setError('Enter what you paid for this card');
      return;
    }
    setState('analyzing');
    setError(null);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('scan-card', {
        body: {
          image_base64: capturedImage ?? undefined,
          storage_path:  storageUrl ?? undefined,
          cost_basis:    Number(costBasis),
        },
      });
      if (fnErr) throw fnErr;
      setCard({ ...data.card, cost_basis: Number(costBasis) });
      setComps(data.comps ?? null);
      setListPrice(data.comps?.suggested_price ? String(data.comps.suggested_price) : '');
      setStorageUrl(data.storage_url);
      setState('review');
    } catch (err) {
      setError(String(err));
      setState('idle');
    }
  }

  async function saveCard() {
    if (!card) return;
    setState('saving');
    const { error: insertErr } = await supabase.from('cards').insert({
      ...card,
      list_price:        Number(listPrice) || null,
      ebay_comp_avg:     comps?.avg_price ?? null,
      suggested_price:   comps?.suggested_price ?? null,
      primary_photo_url: storageUrl,
      ai_raw_response:   card,
    });
    if (insertErr) { setError(insertErr.message); setState('review'); return; }
    navigate('/inventory');
  }

  // Render: idle → show camera/upload + cost basis
  // analyzing → spinner
  // review → editable form + comps + save

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-white">Scan Card</h1>

      {state === 'idle' && (
        <div className="bg-slate-mid border border-slate-border rounded-xl p-6 space-y-4">
          {/* Mode toggle */}
          <div className="flex gap-2">
            {(['upload', 'camera'] as const).map(m => (
              <button key={m} onClick={() => { setMode(m); if (m === 'camera') startCamera(); }}
                className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors
                  ${mode === m ? 'bg-lime/10 text-lime border-lime/30' : 'text-white-dim border-slate-border hover:text-white'}`}>
                {m === 'upload' ? 'Upload Image' : 'Camera'}
              </button>
            ))}
          </div>

          {mode === 'upload' && (
            <div onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-slate-border rounded-xl p-12 text-center cursor-pointer hover:border-lime/30 transition-colors">
              <p className="text-white-dim text-sm">Click to upload card photo</p>
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = ev => setCapturedImage((ev.target?.result as string).split(',')[1]);
                  reader.readAsDataURL(file);
                }} />
            </div>
          )}

          {mode === 'camera' && (
            <div className="space-y-2">
              <video ref={videoRef} autoPlay playsInline className="w-full rounded-lg" />
              <canvas ref={canvasRef} className="hidden" />
              <Button onClick={captureFrame} variant="secondary" className="w-full">Capture</Button>
            </div>
          )}

          {capturedImage && (
            <img src={`data:image/jpeg;base64,${capturedImage}`}
              className="w-full h-48 object-cover rounded-lg" alt="Captured card" />
          )}

          <div>
            <label className="text-white-dim text-sm block mb-1">What did you pay? ($) *</label>
            <input type="number" min="0" step="0.01" value={costBasis}
              onChange={e => setCostBasis(e.target.value)}
              placeholder="0.00"
              className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm focus:ring-1 focus:ring-lime focus:border-lime outline-none" />
          </div>

          {error && <p className="text-red-loss text-sm">{error}</p>}

          <Button onClick={analyzeCard} className="w-full"
            disabled={(!capturedImage && !storageUrl) || !costBasis}>
            Analyze with Gemini
          </Button>
        </div>
      )}

      {state === 'analyzing' && (
        <div className="bg-slate-mid border border-slate-border rounded-xl p-12 text-center space-y-3">
          <div className="w-10 h-10 border-2 border-lime border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-white-dim text-sm">Analyzing with Gemini... usually 3–5 seconds</p>
        </div>
      )}

      {state === 'review' && card && (
        <div className="space-y-4">
          {/* AI result form */}
          <div className="bg-slate-mid border border-slate-border rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-white">AI Detection</h2>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                card.ai_confidence >= 0.8 ? 'bg-green-profit/20 text-green-profit' :
                card.ai_confidence >= 0.6 ? 'bg-lime/20 text-lime' : 'bg-amber-warn/20 text-amber-warn'
              }`}>
                {Math.round(card.ai_confidence * 100)}% confidence
              </span>
            </div>
            {/* Editable fields — render all card fields as inputs */}
            {([
              ['Player Name', 'player_name', 'text'],
              ['Year', 'year', 'number'],
              ['Brand', 'brand', 'text'],
              ['Product', 'product_name', 'text'],
              ['Card #', 'card_number', 'text'],
              ['Serial Number', 'serial_number', 'text'],
              ['Grade', 'grade', 'number'],
              ['Cert #', 'cert_number', 'text'],
            ] as [string, keyof CardResult, string][]).map(([label, field, type]) => (
              <div key={field}>
                <label className="text-white-dim text-xs block mb-0.5">{label}</label>
                <input type={type} value={String(card[field] ?? '')}
                  onChange={e => setCard(prev => prev ? { ...prev, [field]: e.target.value } : prev)}
                  className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime focus:border-lime" />
              </div>
            ))}
          </div>

          {/* eBay comps panel */}
          {comps ? (
            <div className="bg-slate-mid border border-slate-border rounded-xl p-6 space-y-3">
              <h2 className="font-semibold text-white">eBay Sold Comps</h2>
              <p className="text-white-dim text-xs">Search: "{comps.search_query}" ({comps.specificity})</p>
              <div className="grid grid-cols-3 gap-3">
                <div><p className="text-white-dim text-xs">Avg</p><p className="text-white font-semibold">{usd(comps.avg_price)}</p></div>
                <div><p className="text-white-dim text-xs">Median</p><p className="text-white font-semibold">{usd(comps.median_price)}</p></div>
                <div><p className="text-white-dim text-xs">Range</p><p className="text-white font-semibold">{usd(comps.low_price)}–{usd(comps.high_price)}</p></div>
              </div>
              <p className="text-white-dim text-xs">{comps.sample_count} sold in last 90 days</p>
              {comps.sample_count < 3 && (
                <p className="text-amber-warn text-xs">Thin market — fewer than 3 comps found. Price with caution.</p>
              )}
              <div>
                <label className="text-white-dim text-xs block mb-1">List Price ($)</label>
                <input type="number" value={listPrice} onChange={e => setListPrice(e.target.value)}
                  className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime focus:border-lime" />
                <p className="text-white-dim text-xs mt-1">Suggested: {usd(comps.suggested_price)} (5% below median)</p>
              </div>
            </div>
          ) : (
            <div className="bg-slate-mid border border-amber-warn/20 rounded-xl p-4">
              <p className="text-amber-warn text-sm">eBay comps loading... enter a list price manually.</p>
              <input type="number" value={listPrice} onChange={e => setListPrice(e.target.value)}
                placeholder="List price"
                className="mt-2 w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime focus:border-lime" />
            </div>
          )}

          <Button onClick={saveCard} className="w-full" size="lg"
            disabled={state === 'saving'}>
            {state === 'saving' ? 'Saving...' : 'Save to Inventory'}
          </Button>
        </div>
      )}
    </div>
  );
}
```

### `frontend/src/pages/DashboardPage.tsx`

```tsx
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { StatTile } from '../components/ui/StatTile';
import { usd, pct, daysAgo } from '../lib/formatters';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';

export function DashboardPage() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({
    todayRevenue: 0, weekRevenue: 0, monthRevenue: 0,
    inventoryValue: 0, inventoryCount: 0, staleCount: 0,
    hypePremium: null as number | null,
  });
  const [staleCards, setStaleCards] = useState<Record<string, unknown>[]>([]);
  const [revenueData, setRevenueData] = useState<{ date: string; revenue: number }[]>([]);

  useEffect(() => {
    loadDashboard();
  }, []);

  async function loadDashboard() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const weekStart = new Date(Date.now() - 7 * 86400000).toISOString();
    const monthStart = new Date(Date.now() - 30 * 86400000).toISOString();
    const staleThreshold = new Date(Date.now() - 25 * 86400000).toISOString();

    const [todayRes, weekRes, monthRes, inventoryRes, staleRes, hypeRes, revenueRes] = await Promise.all([
      supabase.from('cards').select('hammer_price').eq('status', 'sold_live').gte('sold_at', todayStart),
      supabase.from('cards').select('hammer_price').in('status', ['sold_live', 'sold_ebay']).gte('sold_at', weekStart),
      supabase.from('cards').select('hammer_price').in('status', ['sold_live', 'sold_ebay']).gte('sold_at', monthStart),
      supabase.from('cards').select('list_price, id').eq('status', 'in_inventory'),
      supabase.from('cards').select('id, player_name, ingested_at, list_price').eq('status', 'in_inventory').lte('ingested_at', staleThreshold),
      supabase.from('cards').select('hammer_price, ebay_comp_avg').eq('status', 'sold_live').gte('sold_at', monthStart).not('ebay_comp_avg', 'is', null),
      supabase.rpc('revenue_by_day_7'), // create this view/function
    ]);

    const sumHammer = (rows: Record<string, unknown>[]) =>
      (rows ?? []).reduce((s, r) => s + (Number(r.hammer_price) || 0), 0);

    const hypePrices = (hypeRes.data ?? []).filter((r: Record<string, unknown>) => r.ebay_comp_avg && Number(r.ebay_comp_avg) > 0);
    const avgHype = hypePrices.length > 0
      ? hypePrices.reduce((s: number, r: Record<string, unknown>) =>
          s + ((Number(r.hammer_price) - Number(r.ebay_comp_avg)) / Number(r.ebay_comp_avg)) * 100, 0)
        / hypePrices.length
      : null;

    setStats({
      todayRevenue:   sumHammer(todayRes.data ?? []),
      weekRevenue:    sumHammer(weekRes.data ?? []),
      monthRevenue:   sumHammer(monthRes.data ?? []),
      inventoryValue: (inventoryRes.data ?? []).reduce((s, r) => s + (Number(r.list_price) || 0), 0),
      inventoryCount: (inventoryRes.data ?? []).length,
      staleCount:     (staleRes.data ?? []).length,
      hypePremium:    avgHype ? Math.round(avgHype * 10) / 10 : null,
    });
    setStaleCards(staleRes.data ?? []);
    setRevenueData(revenueRes.data ?? []);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Dashboard</h1>
        <Button onClick={() => navigate('/scan')}>+ Scan Card</Button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatTile label="Today"        value={usd(stats.todayRevenue)} />
        <StatTile label="This Week"    value={usd(stats.weekRevenue)} />
        <StatTile label="30 Days"      value={usd(stats.monthRevenue)} />
        <StatTile label="Inventory $"  value={usd(stats.inventoryValue)} />
        <StatTile label="Cards in Stock" value={String(stats.inventoryCount)} />
        <StatTile label="Stale Capital"
          value={String(stats.staleCount)}
          warn={stats.staleCount > 0}
          sub={stats.staleCount > 0 ? 'cards > 25 days' : 'All fresh'} />
      </div>

      {/* Hype Premium */}
      {stats.hypePremium !== null && (
        <div className="bg-slate-mid border border-slate-border rounded-xl p-5">
          <p className="text-white-dim text-xs uppercase tracking-wider">TikTok Hype Premium (30d avg)</p>
          <p className={`text-4xl font-bold mt-1 ${stats.hypePremium >= 0 ? 'text-lime' : 'text-red-loss'}`}>
            {pct(stats.hypePremium)}
          </p>
          <p className="text-white-dim text-xs mt-1">vs eBay sold comps</p>
        </div>
      )}

      {/* Revenue Chart */}
      {revenueData.length > 0 && (
        <div className="bg-slate-mid border border-slate-border rounded-xl p-5">
          <h2 className="text-sm font-semibold text-white mb-4">Revenue — Last 7 Days</h2>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={revenueData}>
              <XAxis dataKey="date" tick={{ fill: '#a8b4c4', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#a8b4c4', fontSize: 11 }} axisLine={false} tickLine={false}
                tickFormatter={v => `$${v}`} />
              <Tooltip
                contentStyle={{ background: '#252d3d', border: '1px solid #2e3a4f', borderRadius: 8 }}
                labelStyle={{ color: '#fff' }}
                itemStyle={{ color: '#bffd11' }}
                formatter={(v: number) => [usd(v), 'Revenue']} />
              <Bar dataKey="revenue" fill="#bffd11" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Stale Capital Alert */}
      {staleCards.length > 0 && (
        <div className="bg-slate-mid border border-amber-warn/20 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-amber-warn mb-3">⚠ Stale Capital ({staleCards.length} cards)</h2>
          <div className="space-y-2">
            {staleCards.slice(0, 5).map((card: Record<string, unknown>) => (
              <div key={card.id as string} className="flex items-center justify-between">
                <div>
                  <p className="text-white text-sm">{card.player_name as string}</p>
                  <p className="text-white-dim text-xs">{daysAgo(card.ingested_at as string)} days in inventory</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-white text-sm font-medium">{usd(card.list_price as number)}</span>
                  <Button variant="secondary" size="sm"
                    onClick={async () => {
                      await supabase.functions.invoke('create-ebay-listing', { body: { card_id: card.id } });
                      loadDashboard();
                    }}>
                    List on eBay
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
```

### `frontend/src/pages/AuctionSessionPage.tsx`

```tsx
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { usd, pct } from '../lib/formatters';
import { Button } from '../components/ui/Button';

interface Bid { id: string; username: string; amount: number; confidence: string; received_at: string; }
interface Lot { id: string; card_id: string; lot_order: number; cards: Record<string, unknown>; }

export function AuctionSessionPage() {
  const { id: auctionId } = useParams<{ id: string }>();
  const [lots, setLots] = useState<Lot[]>([]);
  const [currentLotIndex, setCurrentLotIndex] = useState(0);
  const [bids, setBids] = useState<Bid[]>([]);
  const [showSoldModal, setShowSoldModal] = useState(false);
  const [hammerPrice, setHammerPrice] = useState('');
  const [saleResult, setSaleResult] = useState<Record<string, unknown> | null>(null);
  const [runningTotal, setRunningTotal] = useState(0);
  const [soldButtonCooldown, setSoldButtonCooldown] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  const currentLot = lots[currentLotIndex];
  const highestBid = bids.filter(b => b.confidence === 'high').sort((a, b) => b.amount - a.amount)[0];

  useEffect(() => {
    loadLots();
    subscribeToRealtime();
  }, [auctionId]);

  useEffect(() => {
    // Auto-scroll chat to bottom
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [bids]);

  async function loadLots() {
    const { data } = await supabase.from('auction_lots')
      .select('*, cards(*)')
      .eq('auction_id', auctionId)
      .is('sold_at', null)
      .order('lot_order');
    setLots(data ?? []);

    const { data: auction } = await supabase.from('auctions')
      .select('total_hammer').eq('id', auctionId).single();
    setRunningTotal(auction?.total_hammer ?? 0);
  }

  function subscribeToRealtime() {
    const channel = supabase
      .channel(`auction-bids-${auctionId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'auction_bids',
        filter: `auction_id=eq.${auctionId}`,
      }, (payload) => {
        setBids(prev => [payload.new as Bid, ...prev].slice(0, 50));
        // Pre-fill hammer price with highest high-confidence bid
        if ((payload.new as Bid).confidence === 'high') {
          setHammerPrice(String((payload.new as Bid).amount));
        }
      })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }

  async function markSold() {
    if (!currentLot || soldButtonCooldown) return;
    setSoldButtonCooldown(true);
    setTimeout(() => setSoldButtonCooldown(false), 2000);

    const { data } = await supabase.functions.invoke('process-auction-sale', {
      body: {
        auction_lot_id: currentLot.id,
        hammer_price:   Number(hammerPrice),
        winning_bid_raw: highestBid?.raw_text ?? null,
        buyer_username:  highestBid?.username ?? null,
      },
    });

    setSaleResult(data);
    setRunningTotal(prev => prev + Number(hammerPrice));
    setShowSoldModal(false);
    setHammerPrice('');
    setBids([]);
    // Advance to next lot
    setTimeout(() => {
      setCurrentLotIndex(prev => prev + 1);
      setSaleResult(null);
    }, 3000);
  }

  if (!currentLot) {
    return (
      <div className="text-center py-20 space-y-4">
        <p className="text-white text-xl font-bold">All lots sold!</p>
        <Button onClick={() => window.location.href = `/auctions/${auctionId}/summary`}>
          View Session Summary
        </Button>
      </div>
    );
  }

  const card = currentLot.cards;

  return (
    <div className="flex flex-col lg:flex-row gap-4 h-[calc(100vh-5rem)]">
      {/* Left: Current card */}
      <div className="flex-1 flex flex-col gap-4">
        {/* Session header */}
        <div className="bg-slate-mid border border-slate-border rounded-xl p-4 flex items-center justify-between">
          <p className="text-white font-semibold">Running Total</p>
          <p className="text-lime text-xl font-bold">{usd(runningTotal)}</p>
        </div>

        {/* Card display */}
        <div className="bg-slate-mid border border-slate-border rounded-xl p-6 flex-1">
          {card.primary_photo_url && (
            <img src={card.primary_photo_url as string}
              className="w-full h-64 object-contain rounded-lg mb-4" alt="Card" />
          )}
          <h2 className="text-white text-xl font-bold">{card.player_name as string}</h2>
          <p className="text-white-dim">
            {card.year as string} {card.brand as string} {card.product_name as string}
            {card.parallel !== 'base' ? ` — ${card.parallel}` : ''}
            {card.serial_number ? ` #${card.serial_number}` : ''}
          </p>
          {card.grading_company !== 'raw' && (
            <p className="text-white-dim text-sm mt-1">
              {String(card.grading_company).toUpperCase()} {card.grade as string}
            </p>
          )}
          <p className="text-lime font-bold text-lg mt-2">List: {usd(card.list_price as number)}</p>
          <p className="text-white-dim text-sm">eBay comp avg: {usd(card.ebay_comp_avg as number)}</p>
        </div>

        {/* Sale result flash */}
        {saleResult && (
          <div className="bg-lime/10 border border-lime/30 rounded-xl p-4 text-center">
            <p className="text-lime text-xl font-bold">SOLD — {usd(Number(hammerPrice))}</p>
            <p className="text-white text-sm">
              Profit: {usd(saleResult.profit as number)}
              {saleResult.hype_premium_pct != null && (
                <span className="ml-2 text-lime">({pct(saleResult.hype_premium_pct as number)} hype premium)</span>
              )}
            </p>
          </div>
        )}

        {/* SOLD button */}
        <button
          onClick={() => { setShowSoldModal(true); setHammerPrice(String(highestBid?.amount ?? '')); }}
          disabled={soldButtonCooldown}
          className="w-full py-6 bg-lime hover:bg-lime-dark disabled:opacity-50 text-slate-deep font-black text-2xl rounded-xl transition-colors">
          SOLD
        </button>

        {/* Lot navigation */}
        <div className="flex items-center justify-between text-sm text-white-dim">
          <span>Lot {currentLotIndex + 1} of {lots.length}</span>
          <button onClick={() => setCurrentLotIndex(prev => Math.min(prev + 1, lots.length - 1))}
            className="text-white-dim hover:text-white">Skip →</button>
        </div>
      </div>

      {/* Right: Chat feed */}
      <div className="w-full lg:w-80 bg-slate-mid border border-slate-border rounded-xl flex flex-col">
        <div className="px-4 py-3 border-b border-slate-border">
          <h3 className="text-white font-semibold text-sm">Live Bids</h3>
          {highestBid && (
            <p className="text-lime font-bold">Top: {usd(highestBid.amount)} — @{highestBid.username}</p>
          )}
        </div>
        <div ref={chatRef} className="flex-1 overflow-y-auto p-3 space-y-1">
          {bids.map(bid => (
            <div key={bid.id}
              className={`flex items-center justify-between px-2 py-1 rounded text-sm
                ${bid.confidence === 'high' ? 'bg-lime/10 text-lime' : 'text-white-dim'}`}>
              <span>@{bid.username}</span>
              <span className="font-bold">{usd(bid.amount)}</span>
            </div>
          ))}
          {bids.length === 0 && (
            <p className="text-white-dim text-xs text-center pt-4">Waiting for bids...</p>
          )}
        </div>
      </div>

      {/* Hammer Modal */}
      {showSoldModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-mid border border-slate-border rounded-xl p-6 w-full max-w-sm space-y-4">
            <h3 className="text-white font-bold text-lg">Confirm Sale</h3>
            <p className="text-white-dim text-sm">{card.player_name as string}</p>
            <div>
              <label className="text-white-dim text-sm block mb-1">Hammer Price ($)</label>
              <input type="number" value={hammerPrice} onChange={e => setHammerPrice(e.target.value)}
                className="w-full bg-slate-deep border border-slate-border rounded-lg px-4 py-3 text-white text-xl font-bold outline-none focus:ring-2 focus:ring-lime" />
            </div>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setShowSoldModal(false)}>Cancel</Button>
              <Button className="flex-1" onClick={markSold} disabled={!hammerPrice}>Confirm SOLD</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
```

---

## 8. Watcher Bot

### `watcher/src/index.ts`

```typescript
import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import { parseBid } from './chat-parser';
import { RateLimiter } from './rate-limiter';
import * as path from 'path';

dotenv.config();

chromium.use(StealthPlugin());

const auctionId = process.argv.find(a => a.startsWith('--auction-id='))?.split('=')[1];
const liveUrl   = process.argv.find(a => a.startsWith('--url='))?.split('=')[1];

if (!auctionId || !liveUrl) {
  console.error('Usage: node dist/index.js --auction-id=<uuid> --url=<tiktok-live-url>');
  process.exit(1);
}

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const rateLimiter = new RateLimiter(auctionId, supabase);

async function main() {
  const userDataDir = path.join(process.env.HOME!, '.2kings-browser');
  const browser = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1280, height: 800 },
  });

  const page = await browser.newPage();

  // Mark auction as live
  await supabase.from('auctions').update({ status: 'live', started_at: new Date().toISOString() })
    .eq('id', auctionId);

  console.log(`Navigating to TikTok Live: ${liveUrl}`);
  await page.goto(liveUrl, { waitUntil: 'networkidle' });

  // Wait for chat container
  const chatSelector = '[data-e2e="live-comment-area"]';
  try {
    await page.waitForSelector(chatSelector, { timeout: 30000 });
  } catch {
    console.error('Chat container not found — is this a live stream URL?');
    process.exit(1);
  }

  // Inject MutationObserver to forward new comments to the page context
  await page.exposeFunction('onNewComment', async (username: string, text: string) => {
    const bid = parseBid(text, username);
    if (bid) await rateLimiter.queue(bid);
  });

  await page.evaluate((selector) => {
    const container = document.querySelector(selector);
    if (!container) return;
    const observer = new MutationObserver(mutations => {
      mutations.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          if (!(node instanceof HTMLElement)) return;
          const usernameEl = node.querySelector('[data-e2e="comment-username"]');
          const textEl = node.querySelector('[data-e2e="comment-text"]');
          if (usernameEl && textEl) {
            (window as Record<string, (u: string, t: string) => void>).onNewComment(
              usernameEl.textContent?.trim() ?? '',
              textEl.textContent?.trim() ?? ''
            );
          }
        });
      });
    });
    observer.observe(container, { childList: true, subtree: true });
  }, chatSelector);

  // Heartbeat
  const heartbeat = setInterval(async () => {
    await supabase.from('watcher_heartbeats').upsert({
      auction_id: auctionId,
      last_seen: new Date().toISOString(),
      bot_version: '1.0.0',
    }, { onConflict: 'auction_id' });
  }, 10_000);

  console.log('Bot online. Ctrl+C to stop.');

  // Graceful shutdown
  process.on('SIGINT', async () => {
    clearInterval(heartbeat);
    await rateLimiter.flush();
    await supabase.from('auctions')
      .update({ status: 'completed', ended_at: new Date().toISOString() })
      .eq('id', auctionId);
    await browser.close();
    console.log('Bot offline. Auction closed.');
    process.exit(0);
  });
}

main().catch(err => { console.error(err); process.exit(1); });
```

### `watcher/src/chat-parser.ts`

```typescript
export interface ParsedBid {
  amount: number;
  raw_text: string;
  username: string;
  confidence: 'high' | 'medium' | 'low';
}

const BID_PATTERNS: Array<[RegExp, ParsedBid['confidence']]> = [
  [/^\$?(\d+(?:\.\d{1,2})?)(!|\s|$)/, 'high'],                  // "$30", "30!", "30 "
  [/^(\d+(?:\.\d{1,2})?)(?:\s*(?:dollars?|bucks?))?!?\s*$/, 'high'],  // "30 dollars", "30"
  [/(?:^|\s)(?:i\s+)?bid\s+\$?(\d+(?:\.\d{1,2})?)/i, 'medium'], // "I bid 30"
  [/\boffer(?:ing|s?)?\s+\$?(\d+(?:\.\d{1,2})?)/i, 'medium'],   // "offering 30"
  [/\$(\d+(?:\.\d{1,2})?)/, 'medium'],                           // "$30" anywhere
  [/\$?(\d+(?:\.\d{1,2})?)$/, 'low'],                            // ends with number
];

export function parseBid(text: string, username: string): ParsedBid | null {
  const trimmed = text.trim();
  for (const [pattern, confidence] of BID_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) {
      const amount = parseFloat(match[1]);
      if (isNaN(amount) || amount < 1 || amount > 50000) continue;
      return { amount, raw_text: trimmed, username, confidence };
    }
  }
  return null;
}
```

### `watcher/src/rate-limiter.ts`

```typescript
import { SupabaseClient } from '@supabase/supabase-js';
import { ParsedBid } from './chat-parser';

export class RateLimiter {
  private buffer: (ParsedBid & { auction_id: string })[] = [];
  private recentKeys = new Map<string, number>(); // key → timestamp
  private flushInterval: ReturnType<typeof setInterval>;

  constructor(private auctionId: string, private supabase: SupabaseClient) {
    this.flushInterval = setInterval(() => this.flush(), 500);
  }

  async queue(bid: ParsedBid) {
    const key = `${bid.username}:${bid.amount}`;
    const lastSeen = this.recentKeys.get(key) ?? 0;

    // Deduplicate: same user + same amount within 5s
    if (Date.now() - lastSeen < 5000) return;
    this.recentKeys.set(key, Date.now());

    // Drop low-confidence bids when buffer is flooding
    if (this.buffer.length >= 50 && bid.confidence === 'low') return;

    this.buffer.push({ ...bid, auction_id: this.auctionId });
  }

  async flush() {
    if (this.buffer.length === 0) return;
    const batch = this.buffer.splice(0, this.buffer.length);
    try {
      await this.supabase.from('auction_bids').insert(
        batch.map(b => ({
          auction_id:  b.auction_id,
          username:    b.username,
          amount:      b.amount,
          confidence:  b.confidence,
          raw_text:    b.raw_text,
          received_at: new Date().toISOString(),
        }))
      );
    } catch (err) {
      console.error('Flush error:', err);
      // Re-queue on failure (once)
      this.buffer.unshift(...batch.slice(0, 10));
    }
  }

  stop() { clearInterval(this.flushInterval); }
}
```

### Running the watcher bot

```bash
cd watcher

# Create .env
cat > .env << EOF
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
EOF

# Install Playwright browser
npx playwright install chromium

# Build and run
npx tsc && node dist/index.js \
  --auction-id=YOUR_AUCTION_UUID \
  --url=https://www.tiktok.com/@yourhandle/live

# First run: browser opens — log into TikTok manually.
# Cookies are persisted in ~/.2kings-browser so future runs auto-login.
```

---

## 9. pg_cron Jobs

Enable extensions first (Supabase Dashboard → Database → Extensions):
- `pg_cron` — enable
- `pg_net` — enable

Then run **Migration 004** from Section 4.

Create a helper Postgres view for the Dashboard revenue chart:

```sql
CREATE OR REPLACE FUNCTION revenue_by_day_7()
RETURNS TABLE(date TEXT, revenue NUMERIC) LANGUAGE sql AS $$
  SELECT
    TO_CHAR(DATE_TRUNC('day', COALESCE(sold_at, ingested_at)), 'Mon DD') AS date,
    COALESCE(SUM(hammer_price), 0) AS revenue
  FROM generate_series(
    CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, '1 day'
  ) AS gs(day)
  LEFT JOIN cards ON DATE_TRUNC('day', sold_at) = gs.day
    AND status IN ('sold_live', 'sold_ebay')
  GROUP BY gs.day
  ORDER BY gs.day;
$$;
```

---

## 10. Auth & Deployment

### Supabase Auth Setup

1. Supabase Dashboard → Authentication → Settings
2. Enable "Email" provider
3. Dashboard → Authentication → Users → "Invite user" → enter your email
4. You'll receive a magic link to set your password

### Frontend Login Page (`frontend/src/pages/LoginPage.tsx`)

```tsx
import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { Button } from '../components/ui/Button';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function login() {
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { setError(error.message); setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-slate-deep flex items-center justify-center">
      <div className="bg-slate-mid border border-slate-border rounded-xl p-8 w-full max-w-sm space-y-5">
        <div>
          <h1 className="text-lime font-bold text-2xl">2 Kings TCG</h1>
          <p className="text-white-dim text-sm mt-1">Inventory Management</p>
        </div>
        <input type="email" value={email} onChange={e => setEmail(e.target.value)}
          placeholder="Email"
          className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime" />
        <input type="password" value={password} onChange={e => setPassword(e.target.value)}
          placeholder="Password"
          className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime" />
        {error && <p className="text-red-loss text-sm">{error}</p>}
        <Button onClick={login} className="w-full" disabled={loading}>
          {loading ? 'Signing in...' : 'Sign In'}
        </Button>
      </div>
    </div>
  );
}
```

### `frontend/src/hooks/useSession.ts`

```typescript
import { useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  return { session, loading };
}
```

### Vercel Deployment

```bash
cd frontend

# Install Vercel CLI
npm i -g vercel

# Deploy
vercel

# Set environment variables in Vercel Dashboard or via CLI:
vercel env add VITE_SUPABASE_URL
vercel env add VITE_SUPABASE_ANON_KEY

# Production deploy
vercel --prod
```

Add to `frontend/vite.config.ts`:
```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist' },
});
```

Add `vercel.json` in `frontend/`:
```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

### Supabase Storage Setup

Create a public bucket for card photos:

```sql
-- Run in SQL Editor
INSERT INTO storage.buckets (id, name, public) VALUES ('card-photos', 'card-photos', true);
CREATE POLICY "Public read" ON storage.objects FOR SELECT USING (bucket_id = 'card-photos');
CREATE POLICY "Auth upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'card-photos');
```

---

## 11. Environment Variables

### `frontend/.env`
```
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...anon...
```

### `watcher/.env`
```
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...service_role...
```

### Supabase Vault (Dashboard → Settings → Vault → Add secret)
| Secret Name | Description |
|-------------|-------------|
| `GEMINI_API_KEY` | Google AI Studio API key |
| `EBAY_APP_ID` | eBay developer App ID |
| `EBAY_CERT_ID` | eBay developer Cert ID |
| `EBAY_REFRESH_TOKEN` | eBay user OAuth refresh token (set after OAuth flow) |

### eBay Developer Account Setup
1. Go to [developer.ebay.com](https://developer.ebay.com) → Sign up / Sign in
2. My Account → Application Keys → "Create a keyset" → Production
3. Note your: `App ID (Client ID)`, `Cert ID (Client Secret)`, `Dev ID`
4. Store `EBAY_APP_ID` and `EBAY_CERT_ID` in Supabase Vault
5. For Finding API (comp lookup): App ID alone is enough — no OAuth required
6. For Inventory API (listing): complete user OAuth flow via Settings page → eBay will redirect with authorization code → exchange for refresh token → store in Vault

---

## 12. Build Order

### Phase 1 — Foundation (Days 1–2)
- [ ] Run Supabase migrations 001–004 (in order, in SQL Editor)
- [ ] Enable pg_cron, pg_net, and vault extensions in Supabase Dashboard
- [ ] Create `card-photos` storage bucket (SQL above)
- [ ] Scaffold frontend with Vite + Tailwind
- [ ] Build: `Sidebar`, `Button`, `StatTile`, `Badge`, `StatusBadge`
- [ ] Set up React Router with placeholder pages
- [ ] Build `LoginPage` + `useSession` hook
- [ ] Deploy to Vercel, set env vars, create auth user

### Phase 2 — Card Scanning (Days 3–5) ← BIGGEST WIN
- [ ] Store Gemini API key in Supabase Vault
- [ ] Deploy `scan-card` Edge Function → test with 5 real card photos, iterate Gemini prompt
- [ ] Deploy `fetch-ebay-comps` Edge Function → test eBay Finding API with real cards
- [ ] Build `ScanPage` end-to-end: camera/upload → analysis → edit form → comps → save
- [ ] Build `InventoryPage` with `CardGrid` and status filters
- **CHECKPOINT: Full Scan → Inventory flow working. Already 3× productivity gain.**

### Phase 3 — Dashboard (Days 6–7)
- [ ] Build `DashboardPage` with all 6 `StatTile` KPIs
- [ ] Build `RevenueChart` with recharts
- [ ] Build `StaleCapitalList` with "List on eBay" buttons
- [ ] Build `HypePremiumMeter`
- [ ] Create `revenue_by_day_7` Postgres function

### Phase 4 — Live Auction Mode (Days 8–12)
- [ ] Deploy `process-auction-sale` Edge Function
- [ ] Build `AuctionPage` (session list + new session creation)
- [ ] Build `AuctionSessionPage` with `ChatFeed`, `SoldButton`, `HammerModal`
- [ ] Build watcher bot: install, configure, run test against a TikTok Live
- [ ] Test full loop: bot sends bids → ChatFeed updates → SOLD button → P&L displayed

### Phase 5 — eBay Auto-Listing (Days 13–15)
- [ ] Set up eBay developer account, get credentials
- [ ] Build eBay OAuth connect flow in `SettingsPage`
- [ ] Deploy `create-ebay-listing` Edge Function → test with eBay Sandbox
- [ ] Set `app.functions_url` and `app.service_role_key` Postgres config vars
- [ ] Verify pg_cron jobs are running (check `cron.job` table)
- [ ] Test auto-list by inserting a card with `ingested_at = now() - 31 days`

### Phase 6 — Polish (Days 16–18)
- [ ] Session summary page with CSV export
- [ ] Watcher heartbeat display in Settings
- [ ] Error boundaries throughout frontend
- [ ] Mobile touch target audit (SOLD button especially — must be fingertip-sized)
- [ ] Test full end-to-end on tablet: scan → inventory → auction → dashboard

---

## 13. Testing Checklist

### Scan Flow
- [ ] Photograph a graded PSA card → Gemini returns correct player + grade + cert number
- [ ] Photograph a silver prizm → returns `parallel: "silver_prizm"`
- [ ] Photograph a numbered card (e.g., 23/49) → `serial_number: "23/49"`, `print_run: 49`
- [ ] eBay comps appear within 10 seconds
- [ ] Comps with < 3 results show "thin market" warning
- [ ] All fields editable in review form before saving
- [ ] Saved card appears in Inventory with correct status badge

### Dashboard
- [ ] Revenue tiles update after recording a sale
- [ ] Stale capital list appears when any card > 25 days in inventory
- [ ] Hype premium is positive (Lime) when hammer > eBay comp
- [ ] Hype premium is negative (red) when hammer < eBay comp
- [ ] Revenue chart bars render with correct day labels

### Auction Live Mode
- [ ] Bot launches, logs into TikTok (first run: manual login)
- [ ] Typing a bid amount in TikTok chat appears in ChatFeed within 1 second
- [ ] High-confidence bids highlighted in Lime
- [ ] Tapping SOLD → HammerModal pre-filled with highest bid
- [ ] Confirming SOLD → card removed from active lots → running total updates
- [ ] Double-tapping SOLD (within 2s cooldown) → no duplicate sale recorded
- [ ] Session summary shows correct P&L after stream ends

### Auto-Listing
- [ ] Card with `ingested_at = now() - 31 days` gets listed by pg_cron (check next morning)
- [ ] eBay listing appears in `ebay_listings` table with valid `ebay_listing_id`
- [ ] Card status updates to `listed_ebay`
- [ ] If no eBay credentials: `stale_capital_log` entry with `ebay_auth_error` event type

### Auth & Security
- [ ] Unauthenticated browser → redirected to login page
- [ ] Inventory not accessible without valid session
- [ ] Vercel deployment accessible on tablet browser at production URL

---

*Built for 2 Kings TCG. Every line moves inventory from Scanned → Sold with minimum clicks.*
