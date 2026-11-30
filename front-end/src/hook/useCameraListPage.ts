import { useCameraListData } from './useCameraListData'
import { failureMessage } from '../features/services/playback/videoPlayerState'
import { useState } from 'react'
import type { Camera, CameraSource } from '../types/api/camera'
import { filterCameras } from '../features/services/camera-list/cameraSources'

export type CameraListPageProps = {
  source: CameraSource
  onOpenLive: (camera: Camera) => void
  onAddCamera?: () => void
}


export function useCameraListPage({ source }: CameraListPageProps) {
  const { rows, setRows, updated, loading, error, refresh } = useCameraListData(source)
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState('')

  const [removing, setRemoving] = useState('')
  const [deleteError, setDeleteError] = useState('')
  async function remove(row: Camera) {
    if (!source.remove || removing || !window.confirm(row.name + ' 카메라를 목록에서 삭제할까요?')) return
    setRemoving(row.cameraId)
    setDeleteError('')
    try {
      await source.remove(row.cameraId)
      setRows(current => current.filter(camera => camera.cameraId !== row.cameraId))
      refresh()
    } catch (err) { setDeleteError(failureMessage(err)) }
    finally { setRemoving('') }
  }
  const online = rows.filter(row => row.status === 'online').length
  const locations = [...new Set(rows.map(row => row.location).concat(location ? [location] : []))]
  const shown = filterCameras(rows, query, location, status)
  const reset = () => { setQuery(''); setLocation(''); setStatus('') }

  return {
    rows, loading, error, updated, query, setQuery, location,
    setLocation, status, setStatus, removing, deleteError, remove,
    online, locations, shown, refresh, reset
  }
}
