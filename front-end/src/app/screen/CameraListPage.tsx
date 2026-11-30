import { cameraStatusLabels } from '../../features/services/camera-list/cameraStatus'
import CameraListError from '../../component/CameraListError'
import { formatTime } from '../../features/services/playback/formatPlaybackTime'
import '../../styles/camera-list.css'
import { useCameraListPage, type CameraListPageProps } from '../../hook/useCameraListPage'

export default function CameraListPage(props: CameraListPageProps) {
  const { source, onOpenLive, onAddCamera } = props
  const {
    rows, loading, error, updated, query, setQuery, location,
    setLocation, status, setStatus, removing, deleteError, remove,
    online, locations, shown, refresh, reset
  } = useCameraListPage(props)
  return <main className="w03">
    <header className="w03-head"><h1>카메라 목록</h1><span>{source.demo ? '예시 데이터' : '서버 데이터'}</span></header>
    <div className="w03-body">
      <section className="w03-summary" aria-label="조회된 카메라 현황">
        {([['조회된 카메라', rows.length, 'total'], ['온라인', online, 'online'], ['오프라인', rows.filter(row => row.status === 'offline').length, 'offline']] as const)
          .map(([label, count, style]) => <div className="w03-card" key={style}>
            <span className={'w03-pill ' + style}>{label}</span><strong>{updated ? count + '대' : '—'}</strong>
          </div>)}
      </section>
      <section className="w03-tools" aria-label="검색과 조회">
        <label>카메라 검색<input type="search" placeholder="카메라명 또는 위치 검색" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <label>위치<select value={location} onChange={e => setLocation(e.target.value)}>
          <option value="">전체 위치</option>{locations.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label>상태<select value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">전체 상태</option><option value="online">온라인</option><option value="offline">오프라인</option>
        </select></label>
        <div className="w03-actions">
          <button disabled={loading} onClick={refresh}>{loading ? '조회 중…' : '상태 새로고침'}</button>
          <button disabled={!onAddCamera} onClick={onAddCamera} title={onAddCamera ? '카메라 등록' : '카메라 등록 기능 준비 중'}>+ 카메라 추가</button>
        </div>
      </section>
      {deleteError && <div role="alert" className="w03-alert">카메라 삭제 실패 · {deleteError}</div>}
      <CameraListError error={error} hasPrevious={!!updated} className="w03-alert" onRetry={refresh} />
      <section className="w03-panel" aria-label="카메라 조회 결과" aria-busy={loading}>
        <div className="w03-panel-head"><h2>카메라 목록 {updated && '· ' + shown.length}</h2><small>{updated ? '마지막 업데이트 ' + formatTime(updated) : '조회 대기'}</small></div>
        {loading && <p role="status" className="w03-message">카메라 목록을 불러오는 중입니다.</p>}
        {updated && shown.length > 0 && <div className="w03-scroll"><table>
          <thead><tr>{['카메라명','위치','상태','마지막 응답','연결 정보','작업'].map(col => <th scope="col" key={col}>{col}</th>)}</tr></thead>
          <tbody>{shown.map(row => <tr key={row.cameraId}>
            <th scope="row">{row.name}</th><td>{row.location}</td>
            <td><span className={'w03-pill ' + row.status}>{cameraStatusLabels[row.status]}</span></td>
            <td><time dateTime={row.lastSeenAt ?? undefined} title={row.lastSeenAt ?? undefined}>{formatTime(row.lastSeenAt)}</time></td>
            <td>{row.status === 'unknown' ? '영상 연결 시 확인' : row.status === 'online' ? '장비 응답 정상' : '장비 연결 끊김'}</td>
            <td><button onClick={() => onOpenLive(row)}>
              {row.status === 'offline' ? '영상 재연결' : '실시간 영상 보기'}
            </button> {source.remove && <button disabled={!!removing || loading} onClick={() => void remove(row)}
              aria-label={row.name + ' 삭제'}>{removing === row.cameraId ? '삭제 중…' : '삭제'}</button>}</td>
          </tr>)}</tbody>
        </table></div>}
        {!loading && !error && !rows.length && <p className="w03-message">조회할 수 있는 카메라가 없습니다.</p>}
        {!loading && updated && rows.length > 0 && !shown.length && <div className="w03-message">검색 조건에 맞는 카메라가 없습니다. <button onClick={reset}>조건 초기화</button></div>}
        {updated && <footer>조회된 {rows.length}대 중 {shown.length}대 표시</footer>}
      </section>
      <p className="w03-note">카메라 상태는 장비 응답을 기준으로 표시합니다. 영상 연결 상태와 재시도는 영상 화면에서 확인하세요.</p>
    </div>
  </main>
}
