import { useRegisteredCameraVideoPreview } from '../hook/useRegisteredCameraVideoPreview'

export default function RegisteredCameraVideoPreview({ onBack, token }: { token?: string; onBack: () => void }) {
  const {
    rows, id, setId, username, setUsername, password, setPassword, status, active, player, connect, disconnect, reload
  } = useRegisteredCameraVideoPreview(token)
  return <main className="w10"><header className="w10-head"><h1>등록된 카메라 실제 영상</h1></header>
    <div className="w10-body"><section className="w10-card">
      <p className="w10-hint">이 PC의 백엔드에 등록된 카메라를 선택하세요. 같은 이름의 카메라는 ID로 구분할 수 있습니다.</p>
      <form onSubmit={event => { event.preventDefault(); void connect() }}>
        <label className="w10-field">카메라<select value={id} disabled={active} onChange={event => setId(event.target.value)}>
          {rows.map(c => <option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}</select></label>
        {!token && <div className="w10-columns"><label className="w10-field">백엔드 사용자명<input required disabled={active} autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></label>
          <label className="w10-field">백엔드 비밀번호<input required disabled={active} type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label></div>}
        <button disabled={active || (!!token && !id)}>{!token && !id ? "목록 불러오기" : "영상 연결"}</button>{' '}
        <button type="button" disabled={!active} onClick={disconnect}>연결 종료</button>{' '}
        <button type="button" disabled={active} onClick={reload}>목록 새로고침</button>
      </form><p className="w10-notice" role="status">{status}</p>
      <video ref={player} autoPlay playsInline muted controls aria-label="등록된 카메라 실시간 영상" className="w10-preview-stream" />
      <button type="button" onClick={onBack}>카메라 추가로 돌아가기</button>
    </section></div></main>
}
