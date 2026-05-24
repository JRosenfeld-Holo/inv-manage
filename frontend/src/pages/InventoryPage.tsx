import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScanLine, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { PageWrapper } from '../components/layout/PageWrapper'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { CardGrid, type Card } from '../components/cards/CardGrid'

const STATUS_FILTERS = [
  { value: 'all',            label: 'All' },
  { value: 'in_inventory',   label: 'In Stock' },
  { value: 'auction_staged', label: 'Staged' },
  { value: 'listed_ebay',    label: 'eBay Listed' },
  { value: 'sold_live',      label: 'Sold Live' },
  { value: 'sold_ebay',      label: 'Sold eBay' },
  { value: 'archived',       label: 'Archived' },
]

const SORT_OPTIONS = [
  { value: 'newest',     label: 'Newest First' },
  { value: 'oldest',     label: 'Oldest First' },
  { value: 'price_high', label: 'Price: High–Low' },
  { value: 'price_low',  label: 'Price: Low–High' },
]

export function InventoryPage() {
  const navigate = useNavigate()
  const [cards, setCards] = useState<Card[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('in_inventory')
  const [sort, setSort] = useState('newest')

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      let query = supabase.from('cards').select('*')
      if (statusFilter !== 'all') query = query.eq('status', statusFilter)

      if (sort === 'newest')     query = query.order('ingested_at', { ascending: false })
      else if (sort === 'oldest') query = query.order('ingested_at', { ascending: true })
      else if (sort === 'price_high') query = query.order('list_price', { ascending: false, nullsFirst: false })
      else if (sort === 'price_low')  query = query.order('list_price', { ascending: true, nullsFirst: false })

      const { data } = await query
      if (!cancelled) {
        setCards(data ?? [])
        setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
  }, [statusFilter, sort])

  async function handleAction(card: Card, action: 'stage' | 'list' | 'archive') {
    const status =
      action === 'stage'   ? 'auction_staged' :
      action === 'list'    ? 'listed_ebay'    : 'archived'
    const { error } = await supabase.from('cards').update({ status }).eq('id', card.id)
    if (!error) setCards(cs => cs.map(c => c.id === card.id ? { ...c, status } : c))
  }

  const visible = search
    ? cards.filter(c => c.player_name.toLowerCase().includes(search.toLowerCase()))
    : cards

  return (
    <PageWrapper>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Inventory</h1>
          <p className="text-white-dim text-sm mt-0.5">{cards.length} cards</p>
        </div>
        <Button onClick={() => navigate('/scan')}>
          <ScanLine size={16} />
          Scan New Card
        </Button>
      </div>

      {/* Search + filters */}
      <div className="space-y-3">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white-dim pointer-events-none" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by player name..."
            className="w-full bg-slate-mid border border-slate-border rounded-lg pl-9 pr-3 py-2 text-white text-sm outline-none placeholder:text-white-dim/50 focus:ring-1 focus:ring-lime focus:border-lime"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map(f => (
            <button
              key={f.value}
              onClick={() => setStatusFilter(f.value)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                statusFilter === f.value
                  ? 'bg-lime text-slate-deep'
                  : 'bg-slate-mid text-white-dim border border-slate-border hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}

          <div className="ml-auto">
            <select
              value={sort}
              onChange={e => setSort(e.target.value)}
              className="bg-slate-mid border border-slate-border rounded-lg px-3 py-1.5 text-white text-xs outline-none focus:ring-1 focus:ring-lime"
            >
              {SORT_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : (
        <CardGrid cards={visible} onAction={handleAction} />
      )}
    </PageWrapper>
  )
}
