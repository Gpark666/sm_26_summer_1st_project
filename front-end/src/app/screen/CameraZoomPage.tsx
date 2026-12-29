import CameraListError from '../../component/CameraListError'
import MonitoringToolbar from '../../component/MonitoringToolbar'
import VideoPlayer from '../../component/VideoPlayer'
import '../../styles/camera-zoom.css'
import { useCameraZoom, type CameraZoomPageProps } from '../../hook/useCameraZoom'

export default function CameraZoomPage(props: CameraZoomPageProps) {
  const { source } = props
  const {
    toolbar, cameraId, camera, loading, error, updated, refresh, back, doubleClick
  } = useCameraZoom(props)
  return <main className="w01 w02">
    <MonitoringToolbar {...toolbar} />
    <CameraListError error={error} hasPrevious={!!updated} className="w01-alert" onRetry={refresh} />
    {loading && !updated && <p role="status" className="w01-message">카메라 목록을 불러오는 중입니다.</p>}
    {updated && !camera && <div role="alert" className="w01-message w02-missing">
      <strong>카메라를 찾을 수 없음</strong>
      <p>‘{cameraId}’ 카메라가 목록에 없습니다. 삭제되었거나 주소가 잘못되었을 수 있습니다.</p>
      <button onClick={back}>라이브 관제로 돌아가기</button>
    </div>}
    {camera && <section className="w02-stage" aria-label={camera.name + ' 확대'} onDoubleClick={doubleClick}>
      <div className="w02-player"><VideoPlayer camera={camera} source={source} showLocation /></div>
    </section>}
  </main>
}
