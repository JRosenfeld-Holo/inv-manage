import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Sidebar } from './components/layout/Sidebar'
import { useSession } from './hooks/useSession'
import { LoginPage } from './pages/LoginPage'
import { DashboardPage } from './pages/DashboardPage'
import { ScanPage } from './pages/ScanPage'
import { InventoryPage } from './pages/InventoryPage'
import { AuctionsPage } from './pages/AuctionsPage'
import { AuctionSessionPage } from './pages/AuctionSessionPage'
import { SettingsPage } from './pages/SettingsPage'

function App() {
  const { session, loading } = useSession()

  if (loading) {
    return <div className="min-h-screen bg-slate-deep" />
  }

  if (!session) {
    return <LoginPage />
  }

  return (
    <BrowserRouter>
      <div className="flex min-h-screen bg-slate-deep">
        <Sidebar />
        <main className="ml-56 flex-1 p-6 overflow-y-auto">
          <Routes>
            <Route path="/"                element={<DashboardPage />} />
            <Route path="/scan"            element={<ScanPage />} />
            <Route path="/inventory"       element={<InventoryPage />} />
            <Route path="/auctions"        element={<AuctionsPage />} />
            <Route path="/auctions/:id"    element={<AuctionSessionPage />} />
            <Route path="/settings"        element={<SettingsPage />} />
            <Route path="*"               element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

export default App
