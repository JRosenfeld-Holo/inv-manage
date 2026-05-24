import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus, Package, ChevronLeft, ChevronRight, Radio } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Spinner } from '../components/ui/Spinner'
import { Modal } from '../components/ui/Modal'
import { StatusBadge } from '../components/ui/Badge'
import { usd, pct, daysAgo } from '../lib/formatters'
import { PARALLEL_LABELS } from '../lib/constants'

// ─── Types ──────────────────────────────────────────────────────────────────

interface Auction {
  id: string
  title: string
  status: 'scheduled' | 'live' | 'completed' | 'cancelled'
  tiktok_live_url: string | null
  started_at: string | null
  total_hammer: number
  total_profit: number
  card_count: number
}

interface LotCard {
  id: string
  player_name: string
  year: number | null
  brand: string | null
  product_name: string | null
  card_number: string | null
  parallel: string
  serial_number: string | null
  grading_company: string
  grade: number | null
  cost_basis: number
  list_price: number | null
  suggested_price: number | null
  ebay_comp_avg: number | null
  primary_photo_url: string | null
}

interface AuctionLot {
  id: string
  auction_id: string
  card_id: string
  position: number
  hammer_price: number | null
  sold_at: string | null
  buyer_username: string | null
  card: LotCard
}

interface AuctionBid {
  id: string
  auction_id: string
  username: string
  amount: number
  confidence: 'high' | 'medium' | 'low'
  raw_text: string | null
  received_at: string
}

interface InventoryCard {
  id: string
  player_name: string
  year: number | null
  brand: string | null
  product_name: string | null
  parallel: string
  list_price: number | null
  suggested_price: number | null
  ingested_at: string
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatElapsed(seconds: number) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const BID_STYLES = {
  high:   'bg-lime/10 border-lime/25 text-lime',
  medium: 'bg-amber-warn/10 border-amber-warn/25 text-amber-warn',
  low:    'bg-slate-deep border-slate-border text-white-dim',
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function AuctionSessionPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [auction, setAuction] = useState<Auction | null>(null)
  const [lots, setLots] = useState<AuctionLot[]>([])
  const [bids, setBids] = useState<AuctionBid[]>([])
  const [loading, setLoading] = useState(true)

  // current lot index (within the unsold deck)
  const [deckIndex, setDeckIndex] = useState(0)

  // hammer modal
  const [hammerOpen, setHammerOpen] = useState(false)
  const [hammerPrice, setHammerPrice] = useState('')
  const [hammerLoading, setHammerLoading] = useState(false)
  const [hammerError, setHammerError] = useState<string | null>(null)
  const [saleResult, setSaleResult] = useState<{ profit: number; hype_premium_pct: number | null } | null>(null)

  // sold button lockout
  const [soldLocked, setSoldLocked] = useState(false)

  // add cards modal
  const [showAddCards, setShowAddCards] = useState(false)
  const [inventoryCards, setInventoryCards] = useState<InventoryCard[]>([])
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(new Set())
  const [addingCards, setAddingCards] = useState(false)

  // elapsed timer
  const [elapsed, setElapsed] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // highest high-confidence bid
  const currentHighBid = bids.find(b => b.confidence === 'high')?.amount ?? null

  // ── Load auction + lots ───────────────────────────────────────────────────

  const loadData = useCallback(async () => {
    if (!id) return
    const [{ data: auctionData }, { data: lotsData }] = await Promise.all([
      supabase.from('auctions').select('*').eq('id', id).single(),
      supabase
        .from('auction_lots')
        .select(`*, card:cards(*)`)
        .eq('auction_id', id)
        .order('position'),
    ])
    if (auctionData) setAuction(auctionData)
    if (lotsData) setLots(lotsData as AuctionLot[])
    setLoading(false)
  }, [id])

  useEffect(() => { loadData() }, [loadData])

  // ── Elapsed timer ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (auction?.status === 'live' && auction.started_at) {
      const start = new Date(auction.started_at).getTime()
      setElapsed(Math.floor((Date.now() - start) / 1000))
      timerRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - start) / 1000))
      }, 1000)
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [auction?.status, auction?.started_at])

  // ── Realtime bid subscription ─────────────────────────────────────────────

  useEffect(() => {
    if (!id) return
    const channel = supabase
      .channel(`bids-${id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'auction_bids', filter: `auction_id=eq.${id}` },
        payload => {
          setBids(prev => [payload.new as AuctionBid, ...prev].slice(0, 80))
        }
      )
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [id])

  // ── Go Live ───────────────────────────────────────────────────────────────

  async function goLive() {
    if (!auction) return
    const { error } = await supabase
      .from('auctions')
      .update({ status: 'live', started_at: new Date().toISOString() })
      .eq('id', auction.id)
    if (!error) setAuction(a => a ? { ...a, status: 'live', started_at: new Date().toISOString() } : a)
  }

  // ── SOLD ──────────────────────────────────────────────────────────────────

  function openHammer() {
    if (soldLocked) return
    setSoldLocked(true)
    setTimeout(() => setSoldLocked(false), 2000)
    setHammerPrice(currentHighBid ? String(currentHighBid) : '')
    setHammerError(null)
    setSaleResult(null)
    setHammerOpen(true)
  }

  async function confirmSale() {
    const price = parseFloat(hammerPrice)
    if (isNaN(price) || price <= 0) { setHammerError('Enter a valid price'); return }
    const currentLot = unsoldLots[deckIndex]
    if (!currentLot) return

    setHammerLoading(true)
    setHammerError(null)
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('process-auction-sale', {
        body: {
          lot_id: currentLot.id,
          hammer_price: price,
          buyer_username: bids.find(b => b.confidence === 'high' && b.amount === currentHighBid)?.username ?? null,
          winning_bid_raw: bids.find(b => b.confidence === 'high')?.raw_text ?? null,
        },
      })
      if (fnErr) throw fnErr
      if (data?.error) throw new Error(data.error)

      setSaleResult(data)
      // Update local lots state
      setLots(prev => prev.map(l =>
        l.id === currentLot.id ? { ...l, hammer_price: price, sold_at: new Date().toISOString() } : l
      ))
      setAuction(a => a ? {
        ...a,
        total_hammer: (a.total_hammer ?? 0) + price,
        total_profit: (a.total_profit ?? 0) + (data?.profit ?? 0),
        card_count: (a.card_count ?? 0) + 1,
      } : a)
      setBids([]) // clear bid feed for next card
    } catch (e) {
      setHammerError(e instanceof Error ? e.message : 'Sale failed')
    } finally {
      setHammerLoading(false)
    }
  }

  function nextCard() {
    setHammerOpen(false)
    setSaleResult(null)
    // advance to next unsold lot (deckIndex stays — sold lots drop out of unsoldLots)
  }

  // ── Add Cards ─────────────────────────────────────────────────────────────

  async function openAddCards() {
    const { data } = await supabase
      .from('cards')
      .select('id, player_name, year, brand, product_name, parallel, list_price, suggested_price, ingested_at')
      .eq('status', 'in_inventory')
      .order('ingested_at', { ascending: false })
    setInventoryCards(data ?? [])
    setSelectedCardIds(new Set())
    setShowAddCards(true)
  }

  async function addSelectedCards() {
    if (selectedCardIds.size === 0 || !auction) return
    setAddingCards(true)
    const nextPosition = lots.length
    const inserts = Array.from(selectedCardIds).map((cardId, i) => ({
      auction_id: auction.id,
      card_id: cardId,
      position: nextPosition + i,
    }))
    const { error } = await supabase.from('auction_lots').insert(inserts)
    if (!error) {
      // Mark cards as staged
      await supabase.from('cards').update({ status: 'auction_staged' }).in('id', Array.from(selectedCardIds))
      setShowAddCards(false)
      await loadData()
    }
    setAddingCards(false)
  }

  // ── Derived ───────────────────────────────────────────────────────────────

  const unsoldLots = lots.filter(l => l.hammer_price === null)
  const soldCount = lots.length - unsoldLots.length
  const currentLot = unsoldLots[deckIndex] ?? null
  const card = currentLot?.card ?? null

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-slate-deep">
        <Spinner size="lg" />
      </div>
    )
  }

  if (!auction) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-slate-deep">
        <p className="text-white-dim">Auction not found.</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-deep flex flex-col">

      {/* ── Top bar ──────────────────────────────────────────────────────── */}
      <div className="bg-slate-mid border-b border-slate-border px-4 py-3 flex items-center gap-3 shrink-0">
        <button onClick={() => navigate('/auctions')} className="text-white-dim hover:text-white transition-colors">
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-white font-semibold truncate">{auction.title}</p>
          <div className="flex items-center gap-3 text-xs text-white-dim mt-0.5">
            {auction.status === 'live' && (
              <span className="flex items-center gap-1 text-lime font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-lime animate-pulse" />
                {formatElapsed(elapsed)}
              </span>
            )}
            <span>{soldCount}/{lots.length} sold</span>
          </div>
        </div>
        {auction.total_hammer > 0 && (
          <div className="text-right shrink-0">
            <p className="text-lime font-bold tabular-nums">{usd(auction.total_hammer)}</p>
            <p className="text-white-dim text-xs">hammer total</p>
          </div>
        )}
      </div>

      <div className="flex-1 flex flex-col gap-4 p-4 max-w-2xl mx-auto w-full">

        {/* ── Not live yet ─────────────────────────────────────────────── */}
        {auction.status === 'scheduled' && (
          <div className="bg-slate-mid border border-slate-border rounded-xl p-6 text-center space-y-3">
            <Radio size={32} className="text-white-dim mx-auto" />
            <p className="text-white font-semibold">Session is ready to go live</p>
            <p className="text-white-dim text-sm">Add cards below, then tap Go Live when your stream starts.</p>
            {lots.length > 0 && (
              <Button onClick={goLive} size="lg" className="w-full">
                <Radio size={18} /> Go Live
              </Button>
            )}
          </div>
        )}

        {/* ── Session complete ─────────────────────────────────────────── */}
        {auction.status === 'completed' && (
          <div className="bg-slate-mid border border-slate-border rounded-xl p-6 text-center space-y-3">
            <p className="text-white font-bold text-xl">Session Complete</p>
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-slate-deep rounded-lg p-3">
                <p className="text-white-dim text-xs mb-1">Hammer</p>
                <p className="text-lime font-bold">{usd(auction.total_hammer)}</p>
              </div>
              <div className="bg-slate-deep rounded-lg p-3">
                <p className="text-white-dim text-xs mb-1">Profit</p>
                <p className={`font-bold ${auction.total_profit >= 0 ? 'text-lime' : 'text-red-loss'}`}>
                  {usd(auction.total_profit)}
                </p>
              </div>
              <div className="bg-slate-deep rounded-lg p-3">
                <p className="text-white-dim text-xs mb-1">Cards</p>
                <p className="text-white font-bold">{auction.card_count}</p>
              </div>
            </div>
          </div>
        )}

        {/* ── Current card on deck ─────────────────────────────────────── */}
        {(auction.status === 'live' || auction.status === 'scheduled') && (
          <>
            {card ? (
              <div className="bg-slate-mid border border-slate-border rounded-xl overflow-hidden">
                <div className="flex gap-4 p-4">
                  {/* Photo */}
                  <div className="w-28 h-40 bg-slate-deep rounded-lg flex items-center justify-center shrink-0">
                    {card.primary_photo_url ? (
                      <img src={card.primary_photo_url} alt={card.player_name} className="h-full w-full object-contain rounded-lg" />
                    ) : (
                      <Package size={28} className="text-white-dim/30" />
                    )}
                  </div>

                  {/* Card info */}
                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-white font-bold text-2xl leading-tight">{card.player_name}</p>
                    <p className="text-white-dim text-sm">
                      {[card.year, card.brand, card.product_name].filter(Boolean).join(' ')}
                      {card.card_number && ` · #${card.card_number}`}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {card.parallel !== 'base' && (
                        <span className="text-xs px-2 py-0.5 bg-slate-deep border border-slate-border rounded-full text-white-dim">
                          {PARALLEL_LABELS[card.parallel] ?? card.parallel}
                        </span>
                      )}
                      {card.serial_number && (
                        <span className="text-xs px-2 py-0.5 bg-slate-deep border border-slate-border rounded-full text-white">
                          {card.serial_number}
                        </span>
                      )}
                      {card.grading_company !== 'raw' && card.grade != null && (
                        <span className="text-xs px-2 py-0.5 bg-slate-deep border border-slate-border rounded-full text-white">
                          {card.grading_company.toUpperCase()} {card.grade}
                        </span>
                      )}
                    </div>
                    <div className="pt-1 space-y-0.5">
                      {card.ebay_comp_avg && (
                        <p className="text-white-dim text-xs">eBay comp: {usd(card.ebay_comp_avg)}</p>
                      )}
                      <p className="text-white font-semibold">
                        List: {usd(card.list_price ?? card.suggested_price)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : lots.length === 0 ? (
              <div className="bg-slate-mid border-2 border-dashed border-slate-border rounded-xl p-10 text-center space-y-3">
                <Package size={36} className="text-white-dim/40 mx-auto" />
                <p className="text-white font-semibold">No cards in deck</p>
                <p className="text-white-dim text-sm">Add cards from your inventory to start the auction.</p>
              </div>
            ) : (
              <div className="bg-slate-mid border border-slate-border rounded-xl p-10 text-center">
                <p className="text-lime font-bold text-xl">All cards sold!</p>
                <p className="text-white-dim text-sm mt-1">Hammer total: {usd(auction.total_hammer)}</p>
              </div>
            )}

            {/* ── Bid feed ─────────────────────────────────────────────── */}
            {auction.status === 'live' && (
              <div className="bg-slate-mid border border-slate-border rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-border flex items-center justify-between">
                  <p className="text-white-dim text-xs font-medium uppercase tracking-wider">Live Bids</p>
                  {currentHighBid && (
                    <p className="text-lime font-bold tabular-nums">Top: {usd(currentHighBid)}</p>
                  )}
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-border">
                  {bids.length === 0 ? (
                    <p className="text-white-dim text-sm text-center py-6">Waiting for bids...</p>
                  ) : (
                    bids.slice(0, 20).map(bid => (
                      <div key={bid.id} className={`flex items-center gap-3 px-4 py-2.5 border-l-2 ${BID_STYLES[bid.confidence]}`}>
                        <span className="font-bold tabular-nums text-sm w-16 shrink-0">{usd(bid.amount)}</span>
                        <span className="text-xs font-medium shrink-0">@{bid.username}</span>
                        {bid.raw_text && <span className="text-xs opacity-60 truncate">{bid.raw_text}</span>}
                        <span className="ml-auto text-xs opacity-50 shrink-0 uppercase">{bid.confidence}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ── Deck nav + SOLD ──────────────────────────────────────── */}
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={openAddCards}
                  className="flex items-center gap-1.5 text-white-dim hover:text-white text-sm transition-colors"
                >
                  <Plus size={15} /> Add Cards
                </button>
                <span className="text-white-dim text-xs ml-auto">
                  {unsoldLots.length > 0 ? `Card ${deckIndex + 1} of ${unsoldLots.length} unsold` : ''}
                </span>
                <div className="flex gap-1">
                  <button
                    onClick={() => setDeckIndex(i => Math.max(0, i - 1))}
                    disabled={deckIndex === 0}
                    className="p-1.5 rounded-lg text-white-dim hover:text-white hover:bg-slate-mid disabled:opacity-30 transition-colors"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    onClick={() => setDeckIndex(i => Math.min(unsoldLots.length - 1, i + 1))}
                    disabled={deckIndex >= unsoldLots.length - 1}
                    className="p-1.5 rounded-lg text-white-dim hover:text-white hover:bg-slate-mid disabled:opacity-30 transition-colors"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>

              {auction.status === 'live' && card && (
                <button
                  onClick={openHammer}
                  disabled={soldLocked}
                  className="w-full py-5 rounded-xl font-bold text-2xl tracking-wide text-slate-deep bg-lime hover:bg-lime-dark disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  SOLD
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* ── Hammer Modal ─────────────────────────────────────────────────── */}
      <Modal open={hammerOpen} onClose={() => { if (!hammerLoading) { setHammerOpen(false); setSaleResult(null) } }} title="Record Sale">
        {saleResult ? (
          <div className="text-center space-y-4 py-2">
            <p className="text-white text-lg font-bold">Sold for {usd(parseFloat(hammerPrice))}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-deep rounded-xl p-4">
                <p className="text-white-dim text-xs mb-1">Profit</p>
                <p className={`text-2xl font-bold ${saleResult.profit >= 0 ? 'text-lime' : 'text-red-loss'}`}>
                  {saleResult.profit >= 0 ? '+' : ''}{usd(saleResult.profit)}
                </p>
              </div>
              <div className="bg-slate-deep rounded-xl p-4">
                <p className="text-white-dim text-xs mb-1">Hype Premium</p>
                <p className={`text-2xl font-bold ${(saleResult.hype_premium_pct ?? 0) >= 0 ? 'text-lime' : 'text-red-loss'}`}>
                  {saleResult.hype_premium_pct != null ? pct(saleResult.hype_premium_pct) : '—'}
                </p>
              </div>
            </div>
            <Button onClick={nextCard} size="lg" className="w-full">
              Next Card →
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {currentHighBid && (
              <p className="text-white-dim text-sm">
                Last high bid: <span className="text-lime font-bold">{usd(currentHighBid)}</span>
              </p>
            )}
            <Input
              label="Hammer Price"
              type="number"
              min="0"
              step="0.01"
              value={hammerPrice}
              onChange={e => setHammerPrice(e.target.value)}
              autoFocus
              placeholder="0.00"
            />
            {hammerError && <p className="text-red-loss text-sm">{hammerError}</p>}
            <div className="flex gap-3 justify-end">
              <Button variant="secondary" onClick={() => setHammerOpen(false)} disabled={hammerLoading}>Cancel</Button>
              <Button onClick={confirmSale} disabled={hammerLoading} size="lg">
                {hammerLoading ? <Spinner size="sm" /> : '✓'} Confirm Sale
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Add Cards Modal ───────────────────────────────────────────────── */}
      <Modal open={showAddCards} onClose={() => setShowAddCards(false)} title="Add Cards to Deck" maxWidth="lg">
        <div className="space-y-3">
          <p className="text-white-dim text-sm">{selectedCardIds.size} selected</p>
          <div className="max-h-96 overflow-y-auto space-y-1 -mx-2">
            {inventoryCards.length === 0 ? (
              <p className="text-white-dim text-sm text-center py-8">No cards in inventory.</p>
            ) : (
              inventoryCards.map(c => {
                const selected = selectedCardIds.has(c.id)
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCardIds(prev => {
                      const next = new Set(prev)
                      selected ? next.delete(c.id) : next.add(c.id)
                      return next
                    })}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                      selected ? 'bg-lime/10 border border-lime/25' : 'hover:bg-slate-deep border border-transparent'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center ${
                      selected ? 'bg-lime border-lime' : 'border-slate-border'
                    }`}>
                      {selected && <span className="text-slate-deep text-xs font-bold">✓</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-sm font-medium leading-tight">{c.player_name}</p>
                      <p className="text-white-dim text-xs truncate">
                        {[c.year, c.brand, c.product_name].filter(Boolean).join(' ')}
                        {c.parallel !== 'base' && ` · ${PARALLEL_LABELS[c.parallel] ?? c.parallel}`}
                      </p>
                    </div>
                    <p className="text-white text-sm shrink-0">{usd(c.list_price ?? c.suggested_price)}</p>
                  </button>
                )
              })
            )}
          </div>
          <div className="flex gap-3 justify-end pt-2 border-t border-slate-border">
            <Button variant="secondary" onClick={() => setShowAddCards(false)}>Cancel</Button>
            <Button onClick={addSelectedCards} disabled={selectedCardIds.size === 0 || addingCards}>
              {addingCards ? <Spinner size="sm" /> : <Plus size={16} />}
              Add {selectedCardIds.size > 0 ? `${selectedCardIds.size} ` : ''}Cards
            </Button>
          </div>
        </div>
      </Modal>

    </div>
  )
}
