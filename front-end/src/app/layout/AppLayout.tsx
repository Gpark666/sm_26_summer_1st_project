import { useState } from 'react'
import type { CameraSource } from '../../types/api/camera'
import ServerAccess from '../../component/ServerAccess'
import AppRoutes from '../../router/AppRoutes'
import MobileNav from '../../component/MobileNav'
import Sidebar from './Sidebar'
import { useMonitoringPreferences } from '../../hook/useMonitoringPreferences'
import { cameraAddGateway, initialSource, scope, usesServerSession } from '../../router/loader/cameraRuntime'

export default function AppLayout() {
  const [source, setSource] = useState<CameraSource>(initialSource)
  const { preferences, collapsed, applySettings, toggleSidebar } = useMonitoringPreferences(scope)
  return <div className={'w03-shell' + (collapsed ? ' collapsed' : '')}>
    <MobileNav />
    <div className="shell-content">
      {usesServerSession && <ServerAccess change={setSource} />}
      <AppRoutes key={source.token ? 'connected' : 'initial'} source={source} cameraAddGateway={cameraAddGateway}
        preferences={preferences} applySettings={applySettings} />
    </div>
    <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
  </div>
}
