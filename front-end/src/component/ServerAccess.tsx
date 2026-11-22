import { defaultUsername } from '../features/services/camera-list/connection'
import { useServerAccess, type ServerAccessProps } from '../hook/useServerAccess'

export default function ServerAccess(props: ServerAccessProps) {
  const {
    phase, message, busy, retry, submit, logout
  } = useServerAccess(props)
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
