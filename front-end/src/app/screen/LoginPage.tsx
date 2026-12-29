import LoginForm from '../../component/LoginForm'
import type { useLoginSession } from '../../hook/useLoginSession'
import '../../styles/login.css'

type Props = Omit<ReturnType<typeof useLoginSession>, 'source'>

export default function LoginPage({ phase, setup, savedId, busy, submit, message, retry, connected, logout }: Props) {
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
      {phase === 'login' && <LoginForm setup={setup} savedId={savedId} busy={busy} submit={submit} />}
      {message && <p role="alert">{message}</p>}
      {phase === 'error' && <><button onClick={retry}>재시도</button>
        {connected && <button onClick={logout}>로그아웃</button>}</>}
    </section>
  </main>
}
