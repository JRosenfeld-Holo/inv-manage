const STATUS_STYLES: Record<string, string> = {
  in_inventory:   'bg-slate-border/60 text-white-dim',
  auction_staged: 'bg-blue-900/50 text-blue-300 border border-blue-800/50',
  sold_live:      'bg-lime/15 text-lime border border-lime/25',
  listed_ebay:    'bg-amber-warn/15 text-amber-warn border border-amber-warn/25',
  sold_ebay:      'bg-green-profit/15 text-green-profit border border-green-profit/25',
  archived:       'bg-slate-deep text-white-dim border border-slate-border',
}

const STATUS_LABELS: Record<string, string> = {
  in_inventory:   'In Inventory',
  auction_staged: 'Staged',
  sold_live:      'Sold Live',
  listed_ebay:    'On eBay',
  sold_ebay:      'Sold eBay',
  archived:       'Archived',
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full ${
        STATUS_STYLES[status] ?? 'bg-slate-border text-white-dim'
      }`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  )
}

interface BadgeProps {
  children: React.ReactNode
  color?: 'lime' | 'amber' | 'red' | 'green' | 'default'
}

export function Badge({ children, color = 'default' }: BadgeProps) {
  const colors = {
    lime:    'bg-lime/15 text-lime border border-lime/25',
    amber:   'bg-amber-warn/15 text-amber-warn border border-amber-warn/25',
    red:     'bg-red-loss/15 text-red-loss border border-red-loss/25',
    green:   'bg-green-profit/15 text-green-profit border border-green-profit/25',
    default: 'bg-slate-border/60 text-white-dim',
  }
  return (
    <span className={`inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full ${colors[color]}`}>
      {children}
    </span>
  )
}
