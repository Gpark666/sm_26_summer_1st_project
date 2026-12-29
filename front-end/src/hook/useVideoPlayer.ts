import { firstFrameTimeoutMs } from '../features/services/server/cameraServerConfig'
import { formatTime } from '../features/services/playback/formatPlaybackTime'
import { useEffect, useEffectEvent, useReducer, useRef, useState, type ReactNode } from 'react'
import type { Camera, CameraSource } from '../types/api/camera'
import { failureMessage, nextState, startState } from '../features/services/playback/videoPlayerState'
import { receiveVideo } from '../features/services/live-monitoring/receiveCameraVideo'

export type VideoPlayerProps = {
  camera: Camera
  source: CameraSource
  // 상단 바에 '카메라명 · 위치'로 표시 (W02)
  showLocation?: boolean
  // 상단 바 오른쪽에 둘 버튼 (W01의 '카메라 바꾸기')
  actions?: ReactNode
  // 재생 중일 때 영상 위에 얹을 감지 오버레이 자리 (2차)
  children?: ReactNode
}



export function useVideoPlayer({ camera, source, showLocation }: VideoPlayerProps) {
  const [state, dispatch] = useReducer(nextState, camera.status, startState)
  // 재시도 횟수는 누른 카메라에만 적용한다. 카메라가 바뀌면 상태대로 다시 시작한다.
  const [retry, setRetry] = useState({ cameraId: '', count: 0 })
  const retried = retry.cameraId === camera.cameraId ? retry.count : 0
  const { cameraId, status } = camera

  // 목록 새로고침으로 객체만 바뀐 경우에는 다시 요청하지 않도록 ID·상태만 본다.
  const video = useRef<HTMLVideoElement>(null)
  const request = useEffectEvent((signal: AbortSignal) => source.playback?.(camera, signal))
  useEffect(() => {
    if (retried) dispatch({ type: 'retry' })
    else {
      dispatch({ type: 'start', status })
      if (status === 'offline') return
    }
    const controller = new AbortController()
    if (source.token && video.current) {
      function fail(message: string) {
        if (controller.signal.aborted) return
        controller.abort()
        dispatch({ type: 'stream-error', message })
      }
      const timer = window.setTimeout(() => fail('첫 영상 수신 시간 초과'), firstFrameTimeoutMs)
      controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
      void receiveVideo(cameraId, source.token, video.current, controller.signal, () => {
        clearTimeout(timer)
        dispatch({ type: 'success', session: cameraId })
      }, fail).catch(error => fail(failureMessage(error)))
      return () => controller.abort()
    }
    request(controller.signal)?.then(
      session => { if (!controller.signal.aborted) dispatch({ type: 'success', session }) },
      error => { if (!controller.signal.aborted) dispatch({ type: 'failure', message: failureMessage(error) }) })
    return () => controller.abort()
  }, [source, cameraId, status, retried])

  const again = () => setRetry(previous => ({ cameraId,
    count: previous.cameraId === cameraId ? previous.count + 1 : 1 }))
  const lastSeen = '마지막 응답 ' + formatTime(camera.lastSeenAt)
  const label = showLocation ? camera.name + ' · ' + camera.location : camera.name

  return {
    state, video, again, lastSeen, label
  }
}
