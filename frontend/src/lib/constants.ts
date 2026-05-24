export const PARALLEL_LABELS: Record<string, string> = {
  base:          'Base',
  silver_prizm:  'Silver Prizm',
  gold_prizm:    'Gold Prizm',
  red_prizm:     'Red Prizm',
  blue_prizm:    'Blue Prizm',
  green_prizm:   'Green Prizm',
  orange_prizm:  'Orange Prizm',
  black_prizm:   'Black Prizm',
  white_sparkle: 'White Sparkle',
  holo:          'Holo',
  refractor:     'Refractor',
  xfractor:      'X-Fractor',
  superfractor:  'Superfractor',
  auto:          'Auto',
  patch_auto:    'Patch Auto',
  rpa:           'RPA',
  other:         'Other',
}

export const PARALLEL_OPTIONS = Object.entries(PARALLEL_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export const GRADING_OPTIONS = [
  { value: 'raw', label: 'Raw (Ungraded)' },
  { value: 'psa', label: 'PSA' },
  { value: 'bgs', label: 'BGS / Beckett' },
  { value: 'sgc', label: 'SGC' },
  { value: 'cgc', label: 'CGC' },
  { value: 'hga', label: 'HGA' },
  { value: 'ace', label: 'ACE' },
  { value: 'other', label: 'Other' },
]

export const CARD_STATUSES = [
  'in_inventory',
  'auction_staged',
  'sold_live',
  'listed_ebay',
  'sold_ebay',
  'archived',
] as const

export type CardStatus = typeof CARD_STATUSES[number]
