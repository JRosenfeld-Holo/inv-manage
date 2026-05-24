import type { SupabaseClient } from '@supabase/supabase-js'
import type { ParsedBid } from './chat-parser'

interface QueuedBid extends ParsedBid {
  auction_id: string
}

export class RateLimiter {
  private buffer: QueuedBid[] = []
  private recentKeys = new Map<string, number>() // `${username}:${amount}` → timestamp
  private flushInterval: ReturnType<typeof setInterval>

  constructor(private auctionId: string, private supabase: SupabaseClient) {
    this.flushInterval = setInterval(() => this.flush(), 500)
  }

  async queue(bid: ParsedBid): Promise<void> {
    const key = `${bid.username}:${bid.amount}`
    const lastSeen = this.recentKeys.get(key) ?? 0

    // Deduplicate: same user + same amount within 5s
    if (Date.now() - lastSeen < 5_000) return
    this.recentKeys.set(key, Date.now())

    // Drop low-confidence bids when buffer is flooding
    if (this.buffer.length >= 50 && bid.confidence === 'low') return

    this.buffer.push({ ...bid, auction_id: this.auctionId })
  }

  async flush(): Promise<void> {
    if (this.buffer.length === 0) return
    const batch = this.buffer.splice(0, this.buffer.length)
    try {
      const { error } = await this.supabase.from('auction_bids').insert(
        batch.map(b => ({
          auction_id:  b.auction_id,
          username:    b.username,
          amount:      b.amount,
          confidence:  b.confidence,
          raw_text:    b.raw_text,
          received_at: new Date().toISOString(),
        }))
      )
      if (error) throw error
    } catch (err) {
      console.error('Flush error:', err)
      // Re-queue a limited subset on failure
      this.buffer.unshift(...batch.slice(0, 10))
    }
  }

  stop(): void {
    clearInterval(this.flushInterval)
  }
}
