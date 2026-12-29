import { initialSource, usesServerSession } from '../../router/loader/cameraSourceConfiguration'
import LoginRequired from '../../router/LoginRequired'
import MonitoringLayout from './MonitoringLayout'

export default function AppLayout() {
  return usesServerSession ? <LoginRequired /> : <MonitoringLayout source={initialSource} />
}
