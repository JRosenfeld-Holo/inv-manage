import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Radio, ChevronRight, CheckCircle, Clock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { PageWrapper } from '../components/layout/PageWrapper'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Spinner } from '../components/ui/Spinner'
import { Modal } from '../components/ui/Modal'
import { usd, relativeDate } from '../lib/formatters'

interface Auction {
  id: string
  title: string
  status: 'scheduled' | 'live' | 'completed' | 'cancelled'
  tiktok_live_url: string | null
  started_at: string | null
  ended_at: string | null
  total_hammer: number
  total_cost: number
  total_profit: number
  card_count: number
  created_at: string
}

const STATUS_STYLES: Record<string, string> = {
  scheduled: 'bg-slate-border/60 text-white-dim',
  live:      'bg-lime/15 text-lime border border-lime/25 animate-pulse',
  completed: 'bg-green-profit/15 text-green-profit border border-green-profit/25',
  cancelled: 'bg-red-loss/15 text-red-loss border border-red-loss/25',
}

export function AuctionsPage() {
  const navigate = useNavigate()
  const [auctions, setAuctions] = useState<Auction[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [title, setTitle] = useState('')
  const [tiktokUrl, setTiktokUrl] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('auctions')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data }) => { setAuctions(data ?? []); setLoading(false) })
  }, [])

  async function createSession() {
    if (!title.trim()) { setCreateError('Session name is required'); return }
    setCreating(true)
    setCreateError(null)
    const { data, error } = await supabase
      .from('auctions')
      .insert({ title: title.trim(), tiktok_live_url: tiktokUrl.trim() || null })
      .select()
      .single()
    if (error) { setCreateError(error.message); setCreating(false); return }
    navigate(`/auctions/${data.id}`)
  }

  return (
    <PageWrapper>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Auctions</h1>
          <p className="text-white-dim text-sm mt-0.5">TikTok Live auction sessions</p>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus size={16} /> New Session
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Spinner size="lg" /></div>
      ) : auctions.length === 0 ? (
        <div className="bg-slate-mid border border-slate-border rounded-xl p-16 text-center space-y-4">
          <Radio size={48} className="text-white-dim mx-auto" />
          <div>
            <p className="text-white font-semibold">No auction sessions yet</p>
            <p className="text-white-dim text-sm mt-1">Create a session to start a TikTok Live auction.</p>
          </div>
          <Button onClick={() => setShowCreate(true)}><Plus size={16} /> New Session</Button>
        </div>
      ) : (
        <div className="space-y-3">
          {auctions.map(a => (
            <button
              key={a.id}
              onClick={() => navigate(`/auctions/${a.id}`)}
              className="w-full bg-slate-mid border border-slate-border rounded-xl p-4 flex items-center gap-4 hover:border-slate-border/80 transition-colors text-left"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <p className="text-white font-semibold leading-tight">{a.title}</p>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_STYLES[a.status] ?? ''}`}>
                    {a.status}
                  </span>
                </div>
                <p className="text-white-dim text-xs flex items-center gap-1">
                  <Clock size={11} /> {relativeDate(a.created_at)}
                  {a.card_count > 0 && <span className="ml-2">· {a.card_count} cards</span>}
                </p>
              </div>
              {a.total_hammer > 0 && (
                <div className="text-right shrink-0">
                  <p className="text-lime font-bold">{usd(a.total_hammer)}</p>
                  <p className={`text-xs ${a.total_profit >= 0 ? 'text-green-profit' : 'text-red-loss'}`}>
                    {a.total_profit >= 0 ? '+' : ''}{usd(a.total_profit)} profit
                  </p>
                </div>
              )}
              <ChevronRight size={18} className="text-white-dim shrink-0" />
            </button>
          ))}
        </div>
      )}

      <Modal open={showCreate} onClose={() => { setShowCreate(false); setTitle(''); setTiktokUrl(''); setCreateError(null) }} title="New Auction Session">
        <div className="space-y-4">
          <Input
            label="Session Name"
            placeholder="e.g. Friday Night Prizms"
            value={title}
            onChange={e => setTitle(e.target.value)}
            autoFocus
          />
          <Input
            label="TikTok Live URL (optional — for the watcher bot)"
            placeholder="https://www.tiktok.com/@you/live"
            value={tiktokUrl}
            onChange={e => setTiktokUrl(e.target.value)}
          />
          {createError && <p className="text-red-loss text-sm">{createError}</p>}
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={createSession} disabled={creating}>
              {creating ? <Spinner size="sm" /> : <CheckCircle size={16} />}
              Create Session
            </Button>
          </div>
        </div>
      </Modal>
    </PageWrapper>
  )
}
