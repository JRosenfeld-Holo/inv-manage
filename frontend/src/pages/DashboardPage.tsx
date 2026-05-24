import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { ScanLine, AlertTriangle, TrendingUp, Clock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { PageWrapper } from '../components/layout/PageWrapper'
import { Button } from '../components/ui/Button'
import { StatTile } from '../components/ui/StatTile'
import { Spinner } from '../components/ui/Spinner'
import { usd, pct, daysAgo } from '../lib/formatters'
import { PARALLEL_LABELS } from '../lib/constants'

interface StaleCard {
  id: string
  player_name: string
  year: number | null
  brand: string | null
  product_name: string | null
  parallel: string
  list_price: number | null
  suggested_price: number | null
  cost_basis: number
  ingested_at: string
}

interface RevenueDay {
  label: string
  day: string
  revenue: number
}

export function DashboardPage() {
  const navigate = useNavigate()

  const [loading, setLoading] = useState(true)
  const [todayRev, setTodayRev]         = useState(0)
  const [weekRev, setWeekRev]           = useState(0)
  const [monthRev, setMonthRev]         = useState(0)
  const [inventoryValue, setInventoryValue] = useState(0)
  const [cardsInStock, setCardsInStock] = useState(0)
  const [staleCount, setStaleCount]     = useState(0)
  const [hypePct, setHypePct]           = useState<number | null>(null)
  const [hypeSales, setHypeSales]       = useState(0)
  const [revenueData, setRevenueData]   = useState<RevenueDay[]>([])
  const [staleCards, setStaleCards]     = useState<StaleCard[]>([])

  useEffect(() => {
    let cancelled = false

    async function load() {
      const now = new Date()
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
      const weekAgo    = new Date(Date.now() - 7  * 86_400_000).toISOString()
      const monthAgo   = new Date(Date.now() - 30 * 86_400_000).toISOString()
      const staleAt    = new Date(Date.now() - 25 * 86_400_000).toISOString()

      const [
        { data: soldMonth },
        { data: inventory },
        { data: staleData },
        { data: hypeData },
      ] = await Promise.all([
        supabase.from('cards')
          .select('hammer_price, sold_at')
          .eq('status', 'sold_live')
          .gte('sold_at', monthAgo),
        supabase.from('cards')
          .select('id, cost_basis, ingested_at')
          .eq('status', 'in_inventory'),
        supabase.from('cards')
          .select('id, player_name, year, brand, product_name, parallel, list_price, suggested_price, cost_basis, ingested_at')
          .eq('status', 'in_inventory')
          .lte('ingested_at', staleAt)
          .order('ingested_at', { ascending: true })
          .limit(25),
        supabase.from('cards')
          .select('hammer_price, ebay_comp_avg')
          .eq('status', 'sold_live')
          .not('ebay_comp_avg', 'is', null)
          .gt('ebay_comp_avg', 0)
          .gte('sold_at', monthAgo),
      ])

      if (cancelled) return

      const sold = soldMonth ?? []
      setTodayRev(sold.filter(c => c.sold_at >= todayStart).reduce((s, c) => s + (c.hammer_price ?? 0), 0))
      setWeekRev(sold.filter(c => c.sold_at >= weekAgo).reduce((s, c) => s + (c.hammer_price ?? 0), 0))
      setMonthRev(sold.reduce((s, c) => s + (c.hammer_price ?? 0), 0))

      const inv = inventory ?? []
      setInventoryValue(inv.reduce((s, c) => s + (c.cost_basis ?? 0), 0))
      setCardsInStock(inv.length)
      setStaleCount(inv.filter(c => c.ingested_at <= staleAt).length)

      setStaleCards(staleData ?? [])

      const hd = hypeData ?? []
      if (hd.length > 0) {
        const pcts = hd.map(c => ((c.hammer_price - c.ebay_comp_avg) / c.ebay_comp_avg) * 100)
        setHypePct(Math.round(pcts.reduce((s, p) => s + p, 0) / pcts.length * 10) / 10)
        setHypeSales(hd.length)
      }

      // 7-day revenue bar chart
      const days: RevenueDay[] = []
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
        const iso = d.toISOString().slice(0, 10)
        days.push({
          day: iso,
          label: i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' }),
          revenue: sold.filter(c => c.sold_at?.slice(0, 10) === iso).reduce((s, c) => s + (c.hammer_price ?? 0), 0),
        })
      }
      setRevenueData(days)
      setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [])

  async function handleListOnEbay(card: StaleCard) {
    const { error } = await supabase.from('cards').update({ status: 'listed_ebay' }).eq('id', card.id)
    if (!error) setStaleCards(cs => cs.filter(c => c.id !== card.id))
  }

  if (loading) {
    return (
      <PageWrapper>
        <div className="flex justify-center py-32"><Spinner size="lg" /></div>
      </PageWrapper>
    )
  }

  const hasRevenue = revenueData.some(d => d.revenue > 0)

  return (
    <PageWrapper>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Dashboard</h1>
          <p className="text-white-dim text-sm mt-0.5">Business intelligence at a glance</p>
        </div>
        <Button onClick={() => navigate('/scan')} size="lg">
          <ScanLine size={18} />
          Scan Card
        </Button>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatTile label="Today"       value={usd(todayRev)}      accent={todayRev > 0} />
        <StatTile label="This Week"   value={usd(weekRev)}       accent={weekRev > 0} />
        <StatTile label="30 Days"     value={usd(monthRev)}      accent={monthRev > 0} />
        <StatTile label="Inventory $" value={usd(inventoryValue)} />
        <StatTile label="In Stock"    value={String(cardsInStock)} />
        <StatTile
          label="Stale Capital"
          value={String(staleCount)}
          sub="cards > 25d"
          warn={staleCount > 0}
        />
      </div>

      {/* Hype premium meter */}
      <div className="bg-slate-mid border border-slate-border rounded-xl p-6">
        <p className="text-white-dim text-xs uppercase tracking-wider mb-4">TikTok Hype Premium · Last 30 days</p>
        {hypePct === null ? (
          <div className="flex items-center gap-3 text-white-dim">
            <TrendingUp size={28} className="shrink-0 opacity-40" />
            <p className="text-sm">
              No live auction sales yet. Start an auction session to track your hype premium vs eBay comps.
            </p>
          </div>
        ) : (
          <div className="flex items-end gap-5">
            <p className={`text-5xl font-bold tabular-nums leading-none ${hypePct >= 0 ? 'text-lime' : 'text-red-loss'}`}>
              {pct(hypePct)}
            </p>
            <div className="pb-1">
              <TrendingUp
                size={28}
                className={`${hypePct >= 0 ? 'text-lime' : 'text-red-loss rotate-180'} mb-1`}
              />
              <p className="text-white-dim text-xs">{hypeSales} sales</p>
            </div>
          </div>
        )}
      </div>

      {/* 7-day revenue chart */}
      <div className="bg-slate-mid border border-slate-border rounded-xl p-6">
        <h2 className="text-sm font-semibold text-white mb-5">Revenue — Last 7 Days</h2>
        {!hasRevenue ? (
          <div className="h-40 flex items-center justify-center text-white-dim text-sm">
            Sell cards to see your revenue chart here.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={revenueData} margin={{ top: 0, right: 0, left: -16, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#2e3a4f" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#a8b4c4', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#a8b4c4', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => `$${v}`}
              />
              <Tooltip
                contentStyle={{
                  background: '#252d3d',
                  border: '1px solid #2e3a4f',
                  borderRadius: 8,
                  color: '#fff',
                  fontSize: 13,
                }}
                formatter={(v: number) => [usd(v), 'Revenue']}
                cursor={{ fill: 'rgba(191,253,17,0.05)' }}
              />
              <Bar dataKey="revenue" fill="#bffd11" radius={[4, 4, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Stale capital list */}
      <div className="bg-slate-mid border border-slate-border rounded-xl overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-border">
          <AlertTriangle size={16} className={staleCount > 0 ? 'text-amber-warn' : 'text-white-dim'} />
          <h2 className="text-sm font-semibold text-white">Stale Capital</h2>
          <span className="text-white-dim text-xs ml-auto">cards &gt; 25 days</span>
        </div>

        {staleCards.length === 0 ? (
          <div className="px-5 py-10 text-center text-white-dim text-sm">
            No stale capital — all inventory is fresh.
          </div>
        ) : (
          <div className="divide-y divide-slate-border">
            {staleCards.map(card => {
              const days = daysAgo(card.ingested_at)
              const setLine = [card.year, card.brand, card.product_name].filter(Boolean).join(' ')
              const price = card.list_price ?? card.suggested_price
              return (
                <div key={card.id} className="flex items-center gap-4 px-5 py-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-medium text-sm leading-tight truncate">{card.player_name}</p>
                    {setLine && <p className="text-white-dim text-xs mt-0.5 truncate">{setLine}</p>}
                    {card.parallel !== 'base' && (
                      <p className="text-white-dim text-xs">{PARALLEL_LABELS[card.parallel] ?? card.parallel}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0 min-w-[56px]">
                    <p className="text-amber-warn text-sm font-semibold flex items-center gap-1 justify-end">
                      <Clock size={11} />{days}d
                    </p>
                    <p className="text-white-dim text-xs mt-0.5">{usd(price)}</p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => handleListOnEbay(card)} className="shrink-0">
                    List eBay
                  </Button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </PageWrapper>
  )
}
