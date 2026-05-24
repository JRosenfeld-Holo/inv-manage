import { createClient } from 'npm:@supabase/supabase-js@2'
import { GoogleGenerativeAI } from 'npm:@google/generative-ai@0.21.0'
import { corsHeaders, handleOptions } from '../_shared/cors.ts'

const SYSTEM_PROMPT = `You are a TCG (Trading Card Game) identification expert specializing in sports cards (basketball, football, baseball, soccer, hockey) and Pokémon cards. Analyze the provided card image and return structured JSON.

IDENTIFICATION PRIORITIES:
1. Player/Character name — read from card front text
2. Year — copyright text, set branding, or border style
3. Brand/Manufacturer — Panini, Topps, Upper Deck, Leaf, Donruss, etc.
4. Product line — Prizm, Optic, Chrome, Mosaic, Select, etc.
5. Card number — lower corners (e.g., #247, BG-12, RC-33)
6. Parallel — examine BORDER EDGES not center (glare is heaviest at center):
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
  "parallel": "base"|"silver_prizm"|"gold_prizm"|"red_prizm"|"blue_prizm"|"green_prizm"|"orange_prizm"|"black_prizm"|"white_sparkle"|"holo"|"refractor"|"xfractor"|"superfractor"|"auto"|"patch_auto"|"rpa"|"other",
  "serial_number": string | null,
  "print_run": number | null,
  "grading_company": "raw"|"psa"|"bgs"|"sgc"|"cgc"|"hga"|"ace"|"other",
  "grade": number | null,
  "cert_number": string | null,
  "confidence": number,
  "confidence_notes": string
}`

async function fetchImageAsBase64(url: string): Promise<string> {
  const res = await fetch(url)
  const buf = await res.arrayBuffer()
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
}

Deno.serve(async (req: Request) => {
  const optRes = handleOptions(req)
  if (optRes) return optRes

  try {
    const { image_base64, storage_path, cost_basis } = await req.json()

    if (cost_basis == null) {
      return new Response(JSON.stringify({ error: 'cost_basis is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const geminiKey = Deno.env.get('GEMINI_API_KEY')
    if (!geminiKey) throw new Error('GEMINI_API_KEY secret not set')

    // Upload to storage if raw base64 provided
    let publicUrl = storage_path ?? null
    let base64Data = image_base64 ?? null

    if (image_base64 && !storage_path) {
      const photoId = crypto.randomUUID()
      const photoPath = `cards/${photoId}.jpg`
      const imgBytes = Uint8Array.from(atob(image_base64), c => c.charCodeAt(0))

      const { error: uploadError } = await supabase.storage
        .from('card-photos')
        .upload(photoPath, imgBytes, { contentType: 'image/jpeg' })

      if (uploadError) {
        console.error('Storage upload error:', uploadError)
        // Continue without storage URL — still run AI
      } else {
        const { data: { publicUrl: url } } = supabase.storage
          .from('card-photos')
          .getPublicUrl(photoPath)
        publicUrl = url
      }
    }

    // If we only have a storage URL (no base64), fetch it
    if (!base64Data && publicUrl) {
      base64Data = await fetchImageAsBase64(publicUrl)
    }

    if (!base64Data) {
      return new Response(JSON.stringify({ error: 'No image provided' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Call Gemini 2.0 Flash
    const genAI = new GoogleGenerativeAI(geminiKey)
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.0-flash',
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
        maxOutputTokens: 1024,
      },
    })

    const result = await model.generateContent([
      { text: SYSTEM_PROMPT },
      {
        inlineData: {
          mimeType: 'image/jpeg',
          data: base64Data,
        },
      },
      { text: 'Identify this trading card:' },
    ])

    const rawText = result.response.text()
    let cardData: Record<string, unknown>

    try {
      cardData = JSON.parse(rawText)
    } catch {
      // Gemini returned non-JSON — return raw for manual entry
      return new Response(JSON.stringify({
        card: null,
        comps: null,
        storage_url: publicUrl,
        ai_raw_response: rawText,
        parse_error: true,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // Fetch eBay comps with 12s timeout (non-blocking on timeout)
    let comps = null
    try {
      const compsPromise = supabase.functions.invoke('fetch-ebay-comps', {
        body: {
          player_name:     cardData.player_name,
          year:            cardData.year,
          product_name:    cardData.product_name,
          card_number:     cardData.card_number,
          parallel:        cardData.parallel,
          serial_number:   cardData.serial_number,
          print_run:       cardData.print_run,
          grading_company: cardData.grading_company,
          grade:           cardData.grade,
        },
      })
      const timeoutPromise = new Promise<null>((_, rej) =>
        setTimeout(() => rej(new Error('comps_timeout')), 12_000)
      )
      const { data } = await Promise.race([compsPromise, timeoutPromise]) as { data: unknown }
      comps = data
    } catch (e) {
      console.warn('Comps fetch skipped:', (e as Error).message)
    }

    return new Response(JSON.stringify({
      card: { ...cardData, cost_basis },
      comps,
      storage_url: publicUrl,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (err) {
    console.error('scan-card error:', err)
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
