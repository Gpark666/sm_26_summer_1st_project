import { useEffect, useState } from 'react'
import { idleAfterMs } from '../features/services/authentication/loginSettings'

const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']

export function useMonitoringIdle() {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let timer: number
    function reset() {
      window.clearTimeout(timer)
      setIdle(false)
      timer = window.setTimeout(() => setIdle(true), idleAfterMs)
    }
    timer = window.setTimeout(() => setIdle(true), idleAfterMs)
    activityEvents.forEach(event => window.addEventListener(event, reset, { passive: true }))
    return () => {
      window.clearTimeout(timer)
      activityEvents.forEach(event => window.removeEventListener(event, reset))
    }
  }, [])
  return idle
}
