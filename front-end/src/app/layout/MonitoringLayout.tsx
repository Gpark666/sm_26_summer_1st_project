import type { CameraSource } from '../../types/api/camera'
import MonitoringSession from '../../component/MonitoringSession'
import AppRoutes from '../../router/AppRoutes'
import MobileNavigation from '../../component/MobileNavigation'
import Sidebar from './Sidebar'
import { useMonitoringPreferences } from '../../hook/useMonitoringPreferences'
import { cameraAddGateway, scope } from '../../router/loader/cameraSourceConfiguration'

export default function MonitoringLayout({ source, logout }: { source: CameraSource; logout?: () => Promise<void> }) {
  const { preferences, collapsed, applySettings, toggleSidebar } = useMonitoringPreferences(scope)
  return <div className={'w03-shell' + (collapsed ? ' collapsed' : '')}>
    <MobileNavigation />
    <div className="shell-content">
      {logout && <MonitoringSession logout={logout} />}
      <AppRoutes key={source.token ? 'connected' : 'initial'} source={source} cameraAddGateway={cameraAddGateway}
        preferences={preferences} applySettings={applySettings} />
    </div>
    <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
  </div>
}
