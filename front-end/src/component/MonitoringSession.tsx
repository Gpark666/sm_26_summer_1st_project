import '../styles/monitoring-session.css'
import { useMonitoringIdle } from '../hook/useMonitoringIdle'

export default function MonitoringSession({ logout }: { logout: () => Promise<void> }) {
  const idle = useMonitoringIdle()
  return <section className="server-access">
    <button onClick={logout}>로그아웃</button>
    <span role="status">{idle ? '대기 중 · 영상 연결 유지' : '사용 중'}</span>
  </section>
}
