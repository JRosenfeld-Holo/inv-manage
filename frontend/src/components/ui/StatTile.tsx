interface StatTileProps {
  label: string
  value: string
  sub?: string
  accent?: boolean   // lime — for positive profit / primary metric
  warn?: boolean     // amber — for stale capital alerts
  alert?: boolean    // red — for losses
}

export function StatTile({ label, value, sub, accent, warn, alert }: StatTileProps) {
  const valueColor = accent
    ? 'text-lime'
    : warn
    ? 'text-amber-warn'
    : alert
    ? 'text-red-loss'
    : 'text-white'

  return (
    <div className="bg-slate-mid border border-slate-border rounded-xl p-4">
      <p className="text-white-dim text-xs font-medium uppercase tracking-wider truncate">
        {label}
      </p>
      <p className={`text-2xl font-bold mt-1 tabular-nums ${valueColor}`}>{value}</p>
      {sub && <p className="text-white-dim text-xs mt-0.5">{sub}</p>}
    </div>
  )
}
