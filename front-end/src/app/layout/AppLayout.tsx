import { useState } from 'react'
import type { CameraSource } from '../../types/api/camera'
import CameraServerConnection from '../../component/CameraServerConnection'
import AppRoutes from '../../router/AppRoutes'
import MobileNavigation from '../../component/MobileNavigation'
import Sidebar from './Sidebar'
import { useMonitoringPreferences } from '../../hook/useMonitoringPreferences'
import { cameraAddGateway, initialSource, scope, usesServerSession } from '../../router/loader/cameraSourceConfiguration'

export default function AppLayout() {
  const [source, setSource] = useState<CameraSource>(initialSource)
  const { preferences, collapsed, applySettings, toggleSidebar } = useMonitoringPreferences(scope)
  return <div className={'w03-shell' + (collapsed ? ' collapsed' : '')}>
    <MobileNavigation />
    <div className="shell-content">
      {usesServerSession && <CameraServerConnection change={setSource} />}
      <AppRoutes key={source.token ? 'connected' : 'initial'} source={source} cameraAddGateway={cameraAddGateway}
        preferences={preferences} applySettings={applySettings} />
    </div>
    <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
  </div>
}
