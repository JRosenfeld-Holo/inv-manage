import { corsHeaders, handleOptions } from '../_shared/cors.ts'

// eBay Marketplace Account Deletion notification endpoint.
// GET  → challenge-response verification (required to enable production keys)
// POST → deletion event acknowledgement (we have no buyer data to delete)

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req)
  if (optRes) return optRes

  // eBay verification: GET ?challenge_code=<code>
  // Response: SHA-256(challengeCode + verificationToken + endpointUrl) as hex
  if (req.method === 'GET') {
    const url = new URL(req.url)
    const challengeCode = url.searchParams.get('challenge_code')

    if (!challengeCode) {
      return new Response('OK', { status: 200 })
    }

    const verificationToken = Deno.env.get('EBAY_VERIFICATION_TOKEN')
    if (!verificationToken) {
      console.error('EBAY_VERIFICATION_TOKEN secret not set')
      return new Response(JSON.stringify({ error: 'misconfigured' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Use hardcoded public URL — dynamically derived URL can differ from what eBay registered
    const endpointUrl = 'https://hdejbdrniwmtlxlnowgy.supabase.co/functions/v1/ebay-deletion-webhook'

    console.log('challenge_code:', challengeCode)
    console.log('endpointUrl used in hash:', endpointUrl)

    const input = challengeCode + verificationToken + endpointUrl
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
    const hex = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')

    return new Response(JSON.stringify({ challengeResponse: hex }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // eBay deletion notification: POST with JSON body
  // We don't store any buyer personal data, so just acknowledge.
  if (req.method === 'POST') {
    try {
      const body = await req.json()
      console.log('eBay deletion notification received:', JSON.stringify(body))
    } catch {
      // ignore malformed body
    }
    return new Response(JSON.stringify({ acknowledged: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  return new Response('Method Not Allowed', { status: 405 })
})
