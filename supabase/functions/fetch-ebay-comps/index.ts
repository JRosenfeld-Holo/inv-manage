import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptions } from '../_shared/cors.ts'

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
  superfractor:  'Superfractor',
  auto:          'Auto',
  patch_auto:    'Patch Auto',
  rpa:           'RPA',
}

type Specificity = 'precise' | 'no_serial' | 'no_parallel' | 'player_only'

function buildQuery(card: Record<string, unknown>, level: Specificity): string {
  const parts: string[] = []
  if (card.year) parts.push(String(card.year))
  parts.push(String(card.player_name))
  if (card.product_name) parts.push(String(card.product_name))

  if (level === 'precise' || level === 'no_serial') {
    const parallel = card.parallel as string
    if (parallel && parallel !== 'base' && PARALLEL_KEYWORDS[parallel]) {
      parts.push(PARALLEL_KEYWORDS[parallel])
    }
  }

  if (level === 'precise' && card.print_run) {
    parts.push(`/${card.print_run}`)
  }

  if (card.grading_company && card.grading_company !== 'raw' && card.grade) {
    parts.push(`${String(card.grading_company).toUpperCase()} ${card.grade}`)
  }

  if ((level === 'precise' || level === 'no_serial') && card.card_number) {
    parts.push(`#${card.card_number}`)
  }

  return parts.join(' ')
}

function normalizeQuery(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()
}

async function hashQuery(q: string): Promise<string> {
  const data = new TextEncoder().encode(normalizeQuery(q))
  const buf = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

function computeStats(prices: number[]) {
  if (prices.length === 0) return null
  const sorted = [...prices].sort((a, b) => a - b)
  const trimmed = prices.length > 10
    ? sorted.slice(Math.floor(sorted.length * 0.05), Math.ceil(sorted.length * 0.95))
    : sorted
  const avg = Math.round((trimmed.reduce((s, p) => s + p, 0) / trimmed.length) * 100) / 100
  const median = trimmed[Math.floor(trimmed.length / 2)]
  return {
    avg_price:      avg,
    median_price:   median,
    low_price:      trimmed[0],
    high_price:     trimmed[trimmed.length - 1],
    sample_count:   trimmed.length,
    suggested_price: Math.round(median * 0.95 * 100) / 100,
    sold_prices:    trimmed,
  }
}

async function fetchFromEbay(query: string, appId: string): Promise<number[]> {
  const host = appId.includes('-SBX-') ? 'svcs.sandbox.ebay.com' : 'svcs.ebay.com'
  const url = new URL(`https://${host}/services/search/FindingService/v1`)
  url.searchParams.set('OPERATION-NAME', 'findCompletedItems')
  url.searchParams.set('SERVICE-VERSION', '1.0.0')
  url.searchParams.set('SECURITY-APPNAME', appId)
  url.searchParams.set('RESPONSE-DATA-FORMAT', 'JSON')
  url.searchParams.set('keywords', query)
  url.searchParams.set('itemFilter(0).name', 'SoldItemsOnly')
  url.searchParams.set('itemFilter(0).value', 'true')
  url.searchParams.set('sortOrder', 'EndTimeSoonest')
  url.searchParams.set('paginationInput.entriesPerPage', '50')

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8_000) })
  const json = await res.json()
  const items = json?.findCompletedItemsResponse?.[0]?.searchResult?.[0]?.item
  if (!items?.length) return []

  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000
  return (items as Record<string, unknown>[])
    .filter(item => {
      const endTime = new Date(
        ((item.listingInfo as Record<string, string[]>[])[0].endTime[0])
      ).getTime()
      return endTime > cutoff
    })
    .map(item => {
      const val = ((item.sellingStatus as Record<string, unknown[]>[])[0]
        .currentPrice as Record<string, string>[])[0]['__value__']
      return parseFloat(val)
    })
    .filter(p => !isNaN(p) && p > 0)
}

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req)
  if (optRes) return optRes

  try {
    const body = await req.json()
    const { card_id, force_refresh, ...cardAttrs } = body

    if (!cardAttrs.player_name) {
      return new Response(JSON.stringify({ error: 'player_name required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const ebayAppId = Deno.env.get('EBAY_APP_ID')
    if (!ebayAppId) {
      return new Response(JSON.stringify({
        sample_count: 0,
        specificity: 'none',
        message: 'eBay not configured — set EBAY_APP_ID secret to enable comps',
        from_cache: false,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const levels: Specificity[] = ['precise', 'no_serial', 'no_parallel', 'player_only']

    for (const level of levels) {
      const query = buildQuery(cardAttrs, level)
      const hash = await hashQuery(query)

      // Check cache
      if (!force_refresh) {
        const { data: cached } = await supabase
          .from('ebay_comps')
          .select('*')
          .eq('search_hash', hash)
          .gt('expires_at', new Date().toISOString())
          .maybeSingle()

        if (cached) {
          return new Response(JSON.stringify({
            ...cached,
            from_cache: true,
            specificity: level,
          }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }
      }

      // Fetch from eBay
      let prices: number[] = []
      try {
        prices = await fetchFromEbay(query, ebayAppId)
      } catch (e) {
        console.warn('eBay fetch error:', e)
      }

      const stats = computeStats(prices)
      if (!stats || stats.sample_count < 3) continue // try less specific query

      // Cache result
      await supabase.from('ebay_comps').upsert({
        card_id:      card_id ?? null,
        search_query: query,
        search_hash:  hash,
        specificity:  level,
        ...stats,
        fetched_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }, { onConflict: 'search_hash' })

      // Update card's ebay_comp_avg
      if (card_id) {
        await supabase.from('cards')
          .update({ ebay_comp_avg: stats.avg_price, suggested_price: stats.suggested_price })
          .eq('id', card_id)
      }

      return new Response(JSON.stringify({
        ...stats,
        search_query: query,
        specificity:  level,
        from_cache:   false,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // No results at any specificity level
    return new Response(JSON.stringify({
      sample_count: 0,
      specificity: 'none',
      message: 'No sold comps found on eBay for this card',
      from_cache: false,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (err) {
    console.error('fetch-ebay-comps error:', err)
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
