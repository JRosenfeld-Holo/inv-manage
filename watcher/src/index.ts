import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
import { createClient } from '@supabase/supabase-js'
import * as dotenv from 'dotenv'
import * as path from 'path'
import * as os from 'os'
import { parseBid } from './chat-parser'
import { RateLimiter } from './rate-limiter'

dotenv.config()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
;(chromium as any).use(StealthPlugin())

const auctionId = process.argv.find(a => a.startsWith('--auction-id='))?.split('=')[1]
const liveUrl   = process.argv.find(a => a.startsWith('--url='))?.split('=')[1]

if (!auctionId || !liveUrl) {
  console.error('Usage: node dist/index.js --auction-id=<uuid> --url=<tiktok-live-url>')
  process.exit(1)
}

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const rateLimiter = new RateLimiter(auctionId, supabase)

async function main() {
  const userDataDir = path.join(os.homedir(), '.2kings-browser')
  console.log(`Browser profile: ${userDataDir}`)
  console.log(`Auction ID: ${auctionId}`)
  console.log(`TikTok URL: ${liveUrl}`)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const browser = await (chromium as any).launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  })

  const page = await browser.newPage()

  // Mark auction live in DB
  const { error: updateErr } = await supabase
    .from('auctions')
    .update({ status: 'live', started_at: new Date().toISOString() })
    .eq('id', auctionId)
  if (updateErr) console.warn('Could not update auction status:', updateErr.message)

  console.log('Navigating to TikTok Live...')
  await page.goto(liveUrl, { waitUntil: 'networkidle' })

  // Wait for TikTok chat container (selector may vary — update if TikTok changes DOM)
  const CHAT_SELECTOR = '[data-e2e="live-comment-area"]'
  try {
    await page.waitForSelector(CHAT_SELECTOR, { timeout: 30_000 })
    console.log('Chat container found. Listening for bids...')
  } catch {
    console.error('Chat container not found — are you on a live stream URL? Is TikTok logged in?')
    console.error('Tip: First run will open a browser. Log into TikTok manually, then restart.')
    await browser.close()
    process.exit(1)
  }

  // Expose bid callback to browser context
  await page.exposeFunction(
    'onNewComment',
    async (username: string, text: string) => {
      const bid = parseBid(text, username)
      if (bid) {
        console.log(`[${bid.confidence.toUpperCase()}] @${username}: $${bid.amount}`)
        await rateLimiter.queue(bid)
      }
    }
  )

  // Inject MutationObserver into TikTok page
  await page.evaluate((selector: string) => {
    const container = document.querySelector(selector)
    if (!container) return

    new MutationObserver(mutations => {
      mutations.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          if (!(node instanceof HTMLElement)) return
          const usernameEl = node.querySelector('[data-e2e="comment-username"]')
          const textEl = node.querySelector('[data-e2e="comment-text"]')
          if (usernameEl && textEl) {
            const fn = (window as Record<string, unknown>).onNewComment as (u: string, t: string) => void
            fn(
              usernameEl.textContent?.trim() ?? '',
              textEl.textContent?.trim() ?? ''
            )
          }
        })
      })
    }).observe(container, { childList: true, subtree: true })
  }, CHAT_SELECTOR)

  // Heartbeat: update every 10s so the UI can show "Bot Online"
  const heartbeat = setInterval(async () => {
    await supabase.from('watcher_heartbeats').upsert(
      { auction_id: auctionId, last_seen: new Date().toISOString(), bot_version: '1.0.0' },
      { onConflict: 'auction_id' }
    )
  }, 10_000)

  console.log('Bot online. Press Ctrl+C to stop and close the auction.\n')

  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\nShutting down...')
    clearInterval(heartbeat)
    rateLimiter.stop()
    await rateLimiter.flush()
    await supabase
      .from('auctions')
      .update({ status: 'completed', ended_at: new Date().toISOString() })
      .eq('id', auctionId)
    await browser.close()
    console.log('Bot offline. Auction marked completed.')
    process.exit(0)
  })
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
