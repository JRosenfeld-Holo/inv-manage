# Watcher Bot — OpenClaw Setup Guide

> **Audience:** OpenClaw / AI coding agent.
> Follow each step in order. Every code block is production-ready.
> The Watcher Bot runs **locally on your machine** during a TikTok Live stream and pipes real-time bids into Supabase.

---

## Prerequisites Checklist

Before starting, verify the following are already complete:

| Requirement | Where to verify |
|---|---|
| Supabase project created | [supabase.com/dashboard](https://supabase.com/dashboard) |
| Migrations 001–004 applied | SQL Editor → all four migration files run |
| `watcher_heartbeats` and `auction_bids` tables exist | Table Editor |
| `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on hand | Dashboard → Settings → API |
| Node.js ≥ 18 installed | `node -v` |
| An auction row exists in the `auctions` table | Insert one via the frontend or SQL |

---

## Step 1 — Scaffold the Watcher Directory

From the project root:

```bash
cd /Users/jonathanrosenfeld/Documents/2KingsInventoryManagement

mkdir -p watcher/src
cd watcher

npm init -y

npm install \
  @supabase/supabase-js \
  playwright \
  playwright-extra \
  puppeteer-extra-plugin-stealth \
  dotenv

npm install -D typescript @types/node ts-node

npx tsc --init
```

> **OpenClaw note:** Run each `npm install` call and wait for it to complete before proceeding. Do not combine them into one command—`playwright` and `playwright-extra` must resolve independently.

---

## Step 2 — Configure TypeScript

Replace the generated `watcher/tsconfig.json` with:

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "skipLibCheck": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

---

## Step 3 — Create the Source Files

### 3a. `watcher/src/chat-parser.ts`

Parses raw TikTok chat messages into structured bid objects.

```typescript
export interface ParsedBid {
  amount: number;
  raw_text: string;
  username: string;
  confidence: 'high' | 'medium' | 'low';
}

const BID_PATTERNS: Array<[RegExp, ParsedBid['confidence']]> = [
  [/^\$?(\d+(?:\.\d{1,2})?)(!|\s|$)/, 'high'],
  [/^(\d+(?:\.\d{1,2})?)(?:\s*(?:dollars?|bucks?))?!?\s*$/, 'high'],
  [/(?:^|\s)(?:i\s+)?bid\s+\$?(\d+(?:\.\d{1,2})?)/i, 'medium'],
  [/\boffer(?:ing|s?)?\s+\$?(\d+(?:\.\d{1,2})?)/i, 'medium'],
  [/\$(\d+(?:\.\d{1,2})?)/, 'medium'],
  [/\$?(\d+(?:\.\d{1,2})?)$/, 'low'],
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

---

### 3b. `watcher/src/rate-limiter.ts`

Batches bid inserts and deduplicates chat spam.

```typescript
import { SupabaseClient } from '@supabase/supabase-js';
import { ParsedBid } from './chat-parser';

export class RateLimiter {
  private buffer: (ParsedBid & { auction_id: string })[] = [];
  private recentKeys = new Map<string, number>();
  private flushInterval: ReturnType<typeof setInterval>;

  constructor(private auctionId: string, private supabase: SupabaseClient) {
    this.flushInterval = setInterval(() => this.flush(), 500);
  }

  async queue(bid: ParsedBid) {
    const key = `${bid.username}:${bid.amount}`;
    const lastSeen = this.recentKeys.get(key) ?? 0;
    if (Date.now() - lastSeen < 5000) return;
    this.recentKeys.set(key, Date.now());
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
      this.buffer.unshift(...batch.slice(0, 10));
    }
  }

  stop() { clearInterval(this.flushInterval); }
}
```

---

### 3c. `watcher/src/index.ts`

Main entry point. Launches a stealth Playwright browser, attaches a MutationObserver to TikTok's live chat DOM, and streams bids to Supabase in real time.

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

  await supabase.from('auctions').update({
    status: 'live',
    started_at: new Date().toISOString(),
  }).eq('id', auctionId);

  console.log(`Navigating to TikTok Live: ${liveUrl}`);
  await page.goto(liveUrl, { waitUntil: 'networkidle' });

  const chatSelector = '[data-e2e="live-comment-area"]';
  try {
    await page.waitForSelector(chatSelector, { timeout: 30000 });
  } catch {
    console.error('Chat container not found — is this a live stream URL?');
    process.exit(1);
  }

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
          const textEl     = node.querySelector('[data-e2e="comment-text"]');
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

  const heartbeat = setInterval(async () => {
    await supabase.from('watcher_heartbeats').upsert({
      auction_id:  auctionId,
      last_seen:   new Date().toISOString(),
      bot_version: '1.0.0',
    }, { onConflict: 'auction_id' });
  }, 10_000);

  console.log('Bot online. Ctrl+C to stop and close the auction.');

  process.on('SIGINT', async () => {
    clearInterval(heartbeat);
    await rateLimiter.flush();
    await supabase.from('auctions')
      .update({ status: 'completed', ended_at: new Date().toISOString() })
      .eq('id', auctionId);
    await browser.close();
    console.log('Bot offline. Auction marked completed.');
    process.exit(0);
  });
}

main().catch(err => { console.error(err); process.exit(1); });
```

---

## Step 4 — Environment Variables

Create `watcher/.env`:

```bash
cat > watcher/.env << EOF
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...your_service_role_key...
EOF
```

> [!CAUTION]
> Never commit `watcher/.env` to Git. Confirm `watcher/.env` appears in the root `.gitignore` before continuing.

---

## Step 5 — Install Playwright Browser

Playwright needs a local Chromium binary. Run this **once**:

```bash
cd watcher
npx playwright install chromium
```

This downloads ~150 MB and caches the binary in `~/.cache/ms-playwright`. It only needs to be run again if you upgrade Playwright.

---

## Step 6 — Build the Bot

```bash
cd watcher
npx tsc
```

Expected output: `dist/index.js`, `dist/chat-parser.js`, `dist/rate-limiter.js` with no errors.

> [!TIP]
> During active development you can skip the compile step and use `npx ts-node src/index.ts` directly. For real streams, always build with `npx tsc` first.

---

## Step 7 — First Run (Manual TikTok Login)

The bot uses a **persistent browser profile** stored in `~/.2kings-browser`. On the first run you must log into TikTok manually inside the opened Chromium window.

```bash
cd watcher
node dist/index.js \
  --auction-id=YOUR_AUCTION_UUID \
  --url=https://www.tiktok.com/@yourhandle/live
```

**What happens:**
1. A visible Chromium window opens.
2. The bot navigates to the TikTok Live URL.
3. If TikTok shows a login wall, log in manually inside the Chromium window.
4. Once the stream chat is visible, the bot attaches and prints `Bot online.`

> [!NOTE]
> Cookies are saved in `~/.2kings-browser` after the first login. All subsequent runs auto-login without any manual step.

---

## Step 8 — Running During a Live Stream

```bash
cd /Users/jonathanrosenfeld/Documents/2KingsInventoryManagement/watcher

node dist/index.js \
  --auction-id=<uuid-from-auctions-table> \
  --url=https://www.tiktok.com/@yourhandle/live
```

### How to get the auction UUID

**Option A — via the 2 Kings frontend:**
Open Auctions → create or select a session → copy the UUID from the URL (`/auctions/<uuid>`).

**Option B — via SQL:**
```sql
SELECT id, title, status FROM auctions ORDER BY created_at DESC LIMIT 5;
```

---

## Step 9 — Verify the Bot is Working

### Confirm bids are flowing

```sql
SELECT username, amount, confidence, received_at
FROM auction_bids
WHERE auction_id = 'YOUR_AUCTION_UUID'
ORDER BY received_at DESC
LIMIT 20;
```

Rows should appear within seconds of chat activity.

### Confirm the heartbeat is alive

```sql
SELECT last_seen, bot_version
FROM watcher_heartbeats
WHERE auction_id = 'YOUR_AUCTION_UUID';
```

`last_seen` should increment every ~10 seconds while the bot is running.

---

## Step 10 — Stopping the Bot

Press **Ctrl+C** in the terminal.

**Graceful shutdown sequence (automatic):**
1. Remaining bids in the buffer are flushed to Supabase.
2. Auction row is updated: `status = 'completed'`, `ended_at = now()`.
3. The browser closes.
4. Terminal prints: `Bot offline. Auction marked completed.`

> [!WARNING]
> Killing the process with `kill -9` or closing the terminal window directly will skip graceful shutdown. Manually close the auction if this happens:
> ```sql
> UPDATE auctions SET status = 'completed', ended_at = now() WHERE id = 'YOUR_UUID';
> ```

---

## Troubleshooting Reference

| Symptom | Likely Cause | Fix |
|---|---|---|
| `Chat container not found` | URL is not an active live stream | Verify the TikTok URL is for a stream in progress. Restart the bot once the stream has started. |
| `Flush error:` in console | Supabase connection issue or RLS blocking | Check `SUPABASE_SERVICE_ROLE_KEY` in `.env`. Confirm the `service_insert_bids` RLS policy was applied (Migration 002). |
| No bids appear in `auction_bids` | TikTok DOM attribute changed | TikTok occasionally renames `data-e2e` attributes. Inspect the live chat DOM in the open Chromium window and update `chatSelector` in `index.ts`. |
| Bot crashes immediately | Missing env vars | Confirm `watcher/.env` exists with both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. |
| `Cannot find module './chat-parser'` | TypeScript not compiled | Run `npx tsc` from `watcher/` before `node dist/index.js`. |
| TikTok shows CAPTCHA repeatedly | Stealth plugin not applied | Ensure `chromium.use(StealthPlugin())` is called before `launchPersistentContext`. Confirm `puppeteer-extra-plugin-stealth` is in `node_modules`. |
| Duplicate bids showing up | 5-second dedup window too short | In `rate-limiter.ts`, increase the `5000` ms value in `queue()`. |

---

## Quick-Reference Cheatsheet

```bash
# Navigate to watcher directory
cd /Users/jonathanrosenfeld/Documents/2KingsInventoryManagement/watcher

# Install dependencies (first time only)
npm install

# Install Playwright Chromium binary (first time only)
npx playwright install chromium

# Compile TypeScript
npx tsc

# Launch bot for a live stream
node dist/index.js \
  --auction-id=YOUR_AUCTION_UUID \
  --url=https://www.tiktok.com/@yourhandle/live

# Stop bot gracefully → Ctrl+C

# Verify bids (Supabase SQL Editor)
# SELECT * FROM auction_bids WHERE auction_id = 'UUID' ORDER BY received_at DESC LIMIT 20;

# Verify heartbeat
# SELECT * FROM watcher_heartbeats WHERE auction_id = 'UUID';
```

---

## Final File Structure

```
watcher/
├── .env                        ← Supabase credentials (gitignored)
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts                ← Main entry point
│   ├── chat-parser.ts          ← Bid regex engine
│   └── rate-limiter.ts         ← Batching + dedup
└── dist/                       ← Compiled JS output (gitignored)
    ├── index.js
    ├── chat-parser.js
    └── rate-limiter.js
```

---

*The Watcher Bot runs locally and requires no cloud deployment. It only needs to be running during active TikTok Live streams.*
