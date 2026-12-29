import { useEffect, useState } from 'react'
import type { Detection } from '../types/api/detection'
import { bearerHeaders, serverRequest } from '../features/services/server/serverRequest'

export function useDetections(cameraId: string, token: string | undefined, playing: boolean) {
  const [value, setValue] = useState<{ cameraId: string; token: string; detection: Detection | null; status: string } | null>(null)
  useEffect(() => {
    if (!token || !playing) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const data = await serverRequest('/video/cameras/' + encodeURIComponent(cameraId) + '/detections', {
          headers: bearerHeaders(token!), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
        })
        if (!controller.signal.aborted) setValue({ cameraId, token: token!,
          status: data.status, detection: data.status === 'ready' && data.detection?.cameraId === cameraId ? data.detection : null })
      } catch {
        if (!controller.signal.aborted) setValue({ cameraId, token: token!, status: 'unavailable', detection: null })
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 500)
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [cameraId, token, playing])
  return playing && value?.cameraId === cameraId && value.token === token ? value : null
}
