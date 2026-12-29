import { canRetry } from '../features/services/playback/videoPlayerState'
import cameraIcon from '../assets/icons/camera.svg'
import errorIcon from '../assets/icons/error.svg'
import loadingIcon from '../assets/icons/loading.svg'
import offlineIcon from '../assets/icons/offline.svg'
import '../styles/video-player.css'
import { useVideoPlayer, type VideoPlayerProps } from '../hook/useVideoPlayer'
import { useDetections } from '../hook/useDetections'
import DetectionOverlay from './DetectionOverlay'

const badges = { connecting: '연결 중', playing: '온라인', failed: '오류', offline: '오프라인' }

export default function VideoPlayer(props: VideoPlayerProps) {
  const { camera, source, actions, children } = props
  const {
    state, video, again, lastSeen, label
  } = useVideoPlayer(props)
  const analysis = useDetections(camera.cameraId, source.token, state.kind === 'playing')
  const retryButton = canRetry(state) && <button className="vp-retry" onClick={again}>재시도</button>

  return <section className={'vp ' + state.kind} aria-label={camera.name + ' 영상'}>
    {source.token && <video ref={video} autoPlay playsInline muted aria-label={camera.name + ' 실시간 영상'}
      className="vp-stream" />}
    {analysis?.detection && <DetectionOverlay detection={analysis.detection} />}
    {source.token && state.kind === 'playing' && <span className="vp-ai-status">
      {analysis?.status === 'ready' ? 'AI 분석 중' : analysis?.status === 'disabled' ? 'AI 미설정' : analysis?.status === 'unavailable' ? 'AI 연결 확인 필요' : 'AI 대기'}
    </span>}
    {!source.token && state.kind === 'playing' && <>
      <div className="vp-center"><img src={cameraIcon} alt="" width={48} height={48} /><span>재생 중</span></div>
      <div className="vp-overlay">{children}</div>
    </>}
    {state.kind !== 'offline' && <div className="vp-bottom">{lastSeen}</div>}
    {state.kind === 'connecting' && <div className="vp-cover" role="status">
      <img src={loadingIcon} alt="" width={32} height={32} /><strong>연결 중...</strong>
    </div>}
    {state.kind === 'offline' && <div className="vp-cover" role="status">
      <img src={offlineIcon} alt="" width={32} height={32} /><strong>연결 끊김</strong><p>{lastSeen}</p>{retryButton}
    </div>}
    {state.kind === 'failed' && <div className="vp-cover" role="status">
      <img src={errorIcon} alt="" width={32} height={32} /><strong>연결 실패</strong><p>{state.message}</p>{retryButton}
    </div>}
    <div className="vp-top">
      <span className="vp-name" title={label}>{label}</span>
      <span className="vp-badge">{badges[state.kind]}</span>
      {actions}
    </div>
  </section>
}
