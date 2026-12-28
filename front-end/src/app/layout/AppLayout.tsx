import { useState } from 'react'
import type { CameraSource } from '../../types/api/camera'
import LoginPage from '../screen/LoginPage'
import { useCameraServerConnection } from '../../hook/useCameraServerConnection'
import AppRoutes from '../../router/AppRoutes'
import MobileNavigation from '../../component/MobileNavigation'
import Sidebar from './Sidebar'
import { useMonitoringPreferences } from '../../hook/useMonitoringPreferences'
import { cameraAddGateway, initialSource, scope, usesServerSession } from '../../router/loader/cameraSourceConfiguration'

export default function AppLayout() {
  return usesServerSession ? <AuthenticatedApp /> : <Monitoring source={initialSource} />
}

function AuthenticatedApp() {
  const [source, setSource] = useState<CameraSource>(initialSource)
  const session = useCameraServerConnection({ change: setSource })
  if (session.phase !== 'ready' || !source.token) return <LoginPage {...session} />
  return <Monitoring source={source} logout={session.logout} />
}

function Monitoring({ source, logout }: { source: CameraSource; logout?: () => Promise<void> }) {
  const { preferences, collapsed, applySettings, toggleSidebar } = useMonitoringPreferences(scope)
  return <div className={'w03-shell' + (collapsed ? ' collapsed' : '')}>
    <MobileNavigation />
    <div className="shell-content">
      {logout && <section className="server-access"><button onClick={logout}>로그아웃</button></section>}
      <AppRoutes key={source.token ? 'connected' : 'initial'} source={source} cameraAddGateway={cameraAddGateway}
        preferences={preferences} applySettings={applySettings} />
    </div>
    <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
  </div>
}
