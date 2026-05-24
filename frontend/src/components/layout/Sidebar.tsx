import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  ScanLine,
  Package,
  Radio,
  Settings,
} from 'lucide-react'

const nav = [
  { to: '/',          icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/scan',      icon: ScanLine,        label: 'Scan Card'  },
  { to: '/inventory', icon: Package,         label: 'Inventory'  },
  { to: '/auctions',  icon: Radio,           label: 'Auctions'   },
  { to: '/settings',  icon: Settings,        label: 'Settings'   },
]

export function Sidebar() {
  return (
    <aside className="fixed left-0 top-0 h-full w-56 bg-slate-mid border-r border-slate-border flex flex-col z-30">
      {/* Logo */}
      <div className="px-5 py-5 border-b border-slate-border flex items-baseline gap-1">
        <span className="text-lime font-bold text-lg tracking-tight">2 Kings</span>
        <span className="text-white-dim text-xs">TCG</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        {nav.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-lime/10 text-lime'
                  : 'text-white-dim hover:text-white hover:bg-slate-deep'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={18} className={isActive ? 'text-lime' : ''} />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-5 py-4 border-t border-slate-border">
        <p className="text-white-dim text-xs">2 Kings Inventory v1.0</p>
      </div>
    </aside>
  )
}
