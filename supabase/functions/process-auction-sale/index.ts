import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptions } from '../_shared/cors.ts'

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req)
  if (optRes) return optRes

  try {
    const { lot_id, hammer_price, buyer_username, winning_bid_raw } = await req.json()

    if (!lot_id || hammer_price == null) {
      return new Response(JSON.stringify({ error: 'lot_id and hammer_price required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const { data, error } = await supabase.rpc('process_auction_sale', {
      p_lot_id:          lot_id,
      p_hammer_price:    hammer_price,
      p_buyer_username:  buyer_username ?? null,
      p_winning_bid_raw: winning_bid_raw ?? null,
    })

    if (error) throw error

    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('process-auction-sale error:', err)
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
