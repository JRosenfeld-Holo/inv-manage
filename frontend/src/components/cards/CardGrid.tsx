import { Clock, Package } from 'lucide-react'
import { daysAgo, usd } from '../../lib/formatters'
import { PARALLEL_LABELS } from '../../lib/constants'
import { StatusBadge } from '../ui/Badge'
import { Button } from '../ui/Button'

export interface Card {
  id: string
  player_name: string
  year: number | null
  brand: string | null
  product_name: string | null
  set_name: string | null
  card_number: string | null
  parallel: string
  grading_company: string
  grade: number | null
  cost_basis: number
  list_price: number | null
  suggested_price: number | null
  ebay_comp_avg: number | null
  status: string
  ingested_at: string
  primary_photo_url: string | null
}

interface CardGridProps {
  cards: Card[]
  onAction?: (card: Card, action: 'stage' | 'list' | 'archive') => void
}

export function CardGrid({ cards, onAction }: CardGridProps) {
  if (cards.length === 0) {
    return (
      <div className="bg-slate-mid border border-slate-border rounded-xl p-16 text-center space-y-3">
        <Package size={48} className="text-white-dim mx-auto" />
        <div>
          <p className="text-white font-semibold">No cards match</p>
          <p className="text-white-dim text-sm mt-1">Try adjusting your filters.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {cards.map(card => (
        <CardTile key={card.id} card={card} onAction={onAction} />
      ))}
    </div>
  )
}

function CardTile({ card, onAction }: { card: Card; onAction?: CardGridProps['onAction'] }) {
  const days = daysAgo(card.ingested_at)
  const isStale = days >= 25 && card.status === 'in_inventory'
  const setInfo = [card.year, card.brand, card.product_name].filter(Boolean).join(' ')
  const displayPrice = card.list_price ?? card.suggested_price

  return (
    <div className="bg-slate-mid border border-slate-border rounded-xl overflow-hidden flex flex-col">
      {/* Photo */}
      <div className="h-40 bg-slate-deep flex items-center justify-center">
        {card.primary_photo_url ? (
          <img
            src={card.primary_photo_url}
            alt={card.player_name}
            className="h-full w-full object-contain"
          />
        ) : (
          <Package size={32} className="text-white-dim/30" />
        )}
      </div>

      {/* Body */}
      <div className="p-4 flex flex-col gap-3 flex-1">
        <div>
          <p className="text-white font-semibold leading-tight">{card.player_name}</p>
          {setInfo && <p className="text-white-dim text-xs mt-0.5">{setInfo}</p>}
          {card.card_number && <p className="text-white-dim text-xs">#{card.card_number}</p>}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {card.parallel !== 'base' && (
            <span className="text-xs px-2 py-0.5 bg-slate-deep border border-slate-border rounded-full text-white-dim">
              {PARALLEL_LABELS[card.parallel] ?? card.parallel}
            </span>
          )}
          {card.grading_company !== 'raw' && card.grade != null && (
            <span className="text-xs px-2 py-0.5 bg-slate-deep border border-slate-border rounded-full text-white">
              {card.grading_company.toUpperCase()} {card.grade}
            </span>
          )}
          <StatusBadge status={card.status} />
        </div>

        <div className="flex items-center justify-between text-xs mt-auto">
          <span className={`flex items-center gap-1 ${isStale ? 'text-amber-warn' : 'text-white-dim'}`}>
            <Clock size={12} />
            {days === 0 ? 'Today' : `${days}d ago`}
          </span>
          <span className="text-white font-semibold">{usd(displayPrice)}</span>
        </div>

        {onAction && card.status === 'in_inventory' && (
          <div className="flex gap-1.5 pt-2 border-t border-slate-border">
            <Button variant="ghost" size="sm" className="flex-1 text-xs" onClick={() => onAction(card, 'stage')}>
              Stage
            </Button>
            <Button variant="ghost" size="sm" className="flex-1 text-xs" onClick={() => onAction(card, 'list')}>
              List eBay
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 text-xs !text-red-loss hover:!text-red-400"
              onClick={() => onAction(card, 'archive')}
            >
              Archive
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
