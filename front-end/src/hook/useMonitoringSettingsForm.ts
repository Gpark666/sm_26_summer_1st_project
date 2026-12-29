import { useEffect, useState } from 'react'
import type { CameraSource } from '../types/api/camera'
import { defaults, samePreferences, validLocation, type Preferences } from '../features/services/monitoring-settings/monitoringPreferences'

export type MonitoringSettingsPageProps = {
  saved: Preferences
  source: CameraSource
  initialNotice: string
  onSave: (value: Preferences) => void
}
type Locations = { state: 'loading' | 'error' | 'ready'; names: string[] }

export function useMonitoringSettingsForm({ saved, source, initialNotice, onSave }: MonitoringSettingsPageProps) {
  const [draft, setDraft] = useState<Preferences>(() => ({ ...saved }))
  const [feedback, setFeedback] = useState(initialNotice)
  const [attempt, setAttempt] = useState(0)
  const [locations, setLocations] = useState<Locations>({ state: 'loading', names: [] })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    source.list(signal, attempt).then(rows => {
      if (!signal.aborted) setLocations({ state: 'ready', names: [...new Set(rows.map(row => row.location))] })
    }).catch(() => {
      if (!signal.aborted) setLocations({ state: 'error', names: [] })
    })
    return () => controller.abort()
  }, [source, attempt])

  const location = locations.state === 'ready' ? validLocation(draft.location, locations.names) : draft.location
  const values = { ...draft, location }
  const dirty = !samePreferences(values, saved)
  function edit(change: Partial<Preferences>) {
    setDraft(current => ({ ...current, ...change }))
    setFeedback('')
  }
  function save() {
    try {
      onSave(values)
      setDraft(values)
      setFeedback('이 브라우저에 설정을 저장했습니다.')
    } catch {
      setFeedback('저장하지 못했습니다. 브라우저의 사이트 데이터 저장 설정을 확인하고 다시 시도하세요.')
    }
  }

  const restoreDefaults = () => {
    setDraft({ ...defaults })
    setFeedback(samePreferences(defaults, saved) ? '기본값으로 복원했습니다.' : '기본값을 불러왔습니다. 설정 저장을 누르면 적용됩니다.')
  }
  function retryLocations() {
    setLocations({ state: 'loading', names: [] })
    setAttempt(value => value + 1)
  }

  return {
    draft, feedback, locations, location, dirty, edit, save,
    restoreDefaults, retryLocations
  }
}
