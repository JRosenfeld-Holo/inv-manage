export interface ParsedBid {
  amount: number
  raw_text: string
  username: string
  confidence: 'high' | 'medium' | 'low'
}

const BID_PATTERNS: Array<[RegExp, ParsedBid['confidence']]> = [
  [/^\$?(\d+(?:\.\d{1,2})?)(!|\s|$)/, 'high'],                   // "$30", "30!", "30 "
  [/^(\d+(?:\.\d{1,2})?)(?:\s*(?:dollars?|bucks?))?!?\s*$/i, 'high'], // "30", "30 dollars"
  [/(?:^|\s)(?:i\s+)?bid\s+\$?(\d+(?:\.\d{1,2})?)/i, 'medium'], // "I bid 30"
  [/\boffer(?:ing|s?)?\s+\$?(\d+(?:\.\d{1,2})?)/i, 'medium'],   // "offering 30"
  [/\$(\d+(?:\.\d{1,2})?)/, 'medium'],                            // "$30" anywhere in text
  [/\$?(\d+(?:\.\d{1,2})?)$/, 'low'],                             // ends with number
]

const MIN_BID = 1
const MAX_BID = 50_000

export function parseBid(text: string, username: string): ParsedBid | null {
  const trimmed = text.trim()
  for (const [pattern, confidence] of BID_PATTERNS) {
    const match = trimmed.match(pattern)
    if (!match) continue
    const amount = parseFloat(match[1])
    if (isNaN(amount) || amount < MIN_BID || amount > MAX_BID) continue
    return { amount, raw_text: trimmed, username, confidence }
  }
  return null
}
