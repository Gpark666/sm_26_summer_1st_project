import MonitoringLayout from '../app/layout/MonitoringLayout'
import LoginPage from '../app/screen/LoginPage'
import { useLoginSession } from '../hook/useLoginSession'

export default function LoginRequired() {
  const { source, ...session } = useLoginSession()
  if (session.phase !== 'ready' || !source.token) return <LoginPage {...session} />
  return <MonitoringLayout source={source} logout={session.logout} />
}
