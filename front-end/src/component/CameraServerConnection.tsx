import { defaultUsername } from '../features/services/camera-list/cameraServerConfig'
import { useCameraServerConnection, type CameraServerConnectionProps } from '../hook/useCameraServerConnection'

export default function CameraServerConnection(props: CameraServerConnectionProps) {
  const {
    phase, message, busy, retry, submit, logout
  } = useCameraServerConnection(props)
  return <section className="server-access" aria-label="서버 연결">
    {phase === 'ready' && <button disabled={busy} onClick={() => void logout()}>서버 관제 종료</button>}
    {phase === 'checking' && <span role="status">서버 연결 확인 중…</span>}
    {message && <span role="alert">{message} </span>}
    {phase === 'error' && <button onClick={retry}>재시도</button>}
    {phase === 'login' && <form onSubmit={submit}>
      <label>백엔드 사용자명 <input name="username" defaultValue={defaultUsername} required autoComplete="username" /></label>
      <label>비밀번호 <input name="password" type="password" required autoComplete="current-password" /></label>
      <button disabled={busy}>{busy ? '연결 중…' : '로그인'}</button>
    </form>}
  </section>
}
