import type { useCameraServerConnection } from '../../hook/useCameraServerConnection'
import { defaultUsername } from '../../features/services/camera-list/cameraServerConfig'
import '../../styles/login.css'

export default function LoginPage({ phase, setup, savedId, busy, submit, message, retry, connected, logout }:
  ReturnType<typeof useCameraServerConnection>) {
  return <main className="login-page">
    <section aria-labelledby="login-title">
      <div className="login-brand">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="2" y="5" width="14" height="14" rx="3" /><path d="M16 10l6-4v12l-6-4z" />
        </svg>
        CCTV 접근성 AI
      </div>
      <h1 id="login-title">{setup ? '관리자 계정 설정' : '로그인'}</h1>
      {phase === 'checking' && <p role="status">서버 연결 확인 중…</p>}
      {phase === 'login' && <form onSubmit={submit}>
        {setup && <p>이 PC에서 사용할 관리자 비밀번호를 12자 이상으로 설정하세요.</p>}
        <label>아이디<input name="username" required readOnly={setup} defaultValue={setup ? defaultUsername : savedId}
          autoComplete="username" autoFocus={!setup && !savedId} /></label>
        <label>비밀번호<input type="password" name="password" required minLength={setup ? 12 : 1}
          maxLength={window.cameraSession?.local ? 256 : undefined} autoFocus={setup || !!savedId}
          autoComplete={setup ? 'new-password' : 'current-password'} /></label>
        {setup && <label>비밀번호 확인<input type="password" name="confirm" required autoComplete="new-password" /></label>}
        <div className="login-options">
          <label><input type="checkbox" name="saveId" defaultChecked={!!savedId} />아이디 저장</label>
          {window.cameraSession && <label><input type="checkbox" name="automatic" />자동 로그인</label>}
        </div>
        {window.cameraSession && <p>자동 로그인은 인증이 만료되거나 로그아웃할 때까지 유지됩니다.</p>}
        <button disabled={busy}>{busy ? '처리 중…' : setup ? '설정하고 로그인' : '로그인'}</button>
      </form>}
      {message && <p role="alert">{message}</p>}
      {phase === 'error' && <><button onClick={retry}>재시도</button>
        {connected && <button onClick={logout}>로그아웃</button>}</>}
    </section>
  </main>
}
