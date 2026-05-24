import { PageWrapper } from '../components/layout/PageWrapper'
import { Button } from '../components/ui/Button'
import { supabase } from '../lib/supabase'
import { Settings, LogOut, Key, ShoppingBag, Wifi } from 'lucide-react'

export function SettingsPage() {
  async function handleSignOut() {
    await supabase.auth.signOut()
  }

  return (
    <PageWrapper>
      <div className="flex items-center gap-3">
        <Settings size={24} className="text-lime" />
        <h1 className="text-2xl font-bold text-white">Settings</h1>
      </div>

      <div className="space-y-4 max-w-xl">
        {/* API Keys */}
        <div className="bg-slate-mid border border-slate-border rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Key size={18} className="text-lime" />
            <h2 className="text-white font-semibold">API Keys</h2>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between py-2 border-b border-slate-border">
              <div>
                <p className="text-white text-sm font-medium">Gemini API Key</p>
                <p className="text-white-dim text-xs">Stored in Supabase Vault</p>
              </div>
              <span className="text-lime text-xs font-medium px-2 py-0.5 bg-lime/10 rounded-full border border-lime/20">
                Configured
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="text-white text-sm font-medium">eBay Developer</p>
                <p className="text-white-dim text-xs">Required for comp lookup and auto-listing</p>
              </div>
              <span className="text-amber-warn text-xs font-medium px-2 py-0.5 bg-amber-warn/10 rounded-full border border-amber-warn/20">
                Not Connected
              </span>
            </div>
          </div>
        </div>

        {/* eBay Connection */}
        <div className="bg-slate-mid border border-slate-border rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShoppingBag size={18} className="text-lime" />
            <h2 className="text-white font-semibold">eBay Account</h2>
          </div>
          <p className="text-white-dim text-sm">
            Connect your eBay seller account to enable comp lookups and auto-listing.
            Setup instructions are in the IMPLEMENTATION_GUIDE.md.
          </p>
          <Button variant="secondary" disabled>Connect eBay Account</Button>
        </div>

        {/* Watcher Bot */}
        <div className="bg-slate-mid border border-slate-border rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Wifi size={18} className="text-lime" />
            <h2 className="text-white font-semibold">Watcher Bot</h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-slate-border" />
            <p className="text-white-dim text-sm">Offline — no heartbeat detected</p>
          </div>
          <p className="text-white-dim text-xs">
            Run <code className="bg-slate-deep px-1.5 py-0.5 rounded text-white-dim font-mono">
              node dist/index.js --auction-id=&lt;uuid&gt;
            </code> from the <code className="bg-slate-deep px-1.5 py-0.5 rounded text-white-dim font-mono">watcher/</code> directory before going live.
          </p>
        </div>

        {/* Sign out */}
        <div className="pt-2">
          <Button variant="danger" onClick={handleSignOut}>
            <LogOut size={16} />
            Sign Out
          </Button>
        </div>
      </div>
    </PageWrapper>
  )
}
