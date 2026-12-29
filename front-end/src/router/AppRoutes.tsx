import { cameraPath, paths } from './paths'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import CameraListPage from '../app/screen/CameraListPage'
import CameraAddPage from '../app/screen/CameraAddPage'
import CameraZoomPage from '../app/screen/CameraZoomPage'
import LiveMonitoringPage from '../app/screen/LiveMonitoringPage'
import MonitoringSettingsPage from '../app/screen/MonitoringSettingsPage'
import type { CameraSource } from '../types/api/camera'
import type { CameraAddGateway } from '../types/api/cameraRegistration'
import type { Preferences } from '../features/services/monitoring-settings/monitoringPreferences'

type Props = {
  source: CameraSource
  cameraAddGateway: CameraAddGateway
  preferences: { value: Preferences; notice: string }
  applySettings: (value: Preferences) => void
}

// 관제 설정이 해시(#settings, #cameras)로 화면을 바꾸던 때의 링크를 새 경로로 보낸다.
const legacyPaths: Record<string, string> = { '#settings': paths.settings, '#cameras': paths.cameras }

export default function AppRoutes({ source, cameraAddGateway, preferences, applySettings }: Props) {
  const navigate = useNavigate()
  const { hash, search } = useLocation()
  return (
    <Routes>
      <Route path={paths.live} element={<LiveMonitoringPage source={source} preferred={preferences.value} />} />
      <Route path={paths.camera} element={<CameraZoomPage source={source} />} />
      <Route path={paths.cameras} element={<CameraListPage source={source}
        onOpenLive={camera => navigate(cameraPath(camera.cameraId))}
        onAddCamera={() => navigate(paths.addCamera)} />} />
      <Route path={paths.addCamera} element={<CameraAddPage token={source.token} gateway={cameraAddGateway}
        onCancel={() => navigate(paths.cameras)} onSaved={() => navigate(paths.cameras)} />} />
      <Route path={paths.settings} element={<MonitoringSettingsPage saved={preferences.value} source={source}
        initialNotice={preferences.notice} onSave={applySettings} />} />
      <Route path="*" element={<Navigate to={{ pathname: legacyPaths[hash] ?? paths.live, search }} replace />} />
    </Routes>
  )
}
