import type { RegisteredCamera } from '../types/api/camera'
import { firstFrameTimeoutMs } from '../features/services/server/cameraServerConfig'
import { adminUsername } from '../features/services/authentication/loginSettings'
import { login } from '../features/services/authentication/sessionApi'
import { receiveVideo } from '../features/services/live-monitoring/receiveCameraVideo'
import { useEffect, useRef, useState } from 'react'
import { listRegisteredCameras } from '../features/services/camera-list/registeredCameraApi'

export function useRegisteredCameraVideoPreview(accessToken?: string) {
  const [token, setToken] = useState(accessToken)
  const [rows, setRows] = useState<RegisteredCamera[]>([])
  const [id, setId] = useState('')
  const [username, setUsername] = useState(adminUsername)
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState(token ? '카메라 목록을 불러오는 중입니다.' : '로그인하여 카메라 목록을 불러오세요.')
  const [active, setActive] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const player = useRef<HTMLVideoElement>(null)
  const session = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    if (!token) return
    listRegisteredCameras(controller.signal, token).then(cameras => {
      if (controller.signal.aborted) return
      setRows(cameras); setId(cameras[0]?.id ?? '')
      setStatus(cameras.length ? '카메라를 선택하고 연결하세요.' : '등록된 카메라가 없습니다.')
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('목록 조회 실패. 카메라 서버가 실행 중인지 확인하세요.')
    })
    return () => { controller.abort(); session.current?.abort() }
  }, [refresh, token])

  async function connect() {
    if (session.current || !player.current) return
    const controller = new AbortController()
    const { signal } = controller
    const video = player.current
    session.current = controller
    function end(text: string) {
      if (signal.aborted) return
      controller.abort()
      setActive(false); setStatus(text)
    }
    const timeout = window.setTimeout(() => end('영상 수신 시간 초과. 장치 번호와 카메라 사용 권한을 확인하세요.'), firstFrameTimeoutMs)
    signal.addEventListener('abort', () => {
      clearTimeout(timeout)
      session.current = null
    }, { once: true })
    try {
      setActive(true)
      if (!token) {
        setToken(await login(username, password, signal))
        setPassword('')
        end('목록 조회 중')
        return
      }
      signal.throwIfAborted()
      setStatus('카메라에 연결하고 첫 영상을 기다립니다.')
      await receiveVideo(id, token, video, signal, () => {
        clearTimeout(timeout)
        setStatus('영상 수신 중 · ' + video.videoWidth + ' × ' + video.videoHeight)
      }, end)
    } catch (error) {
      end(error instanceof Error ? error.message : '영상 연결에 실패했습니다.')
    }
  }


  function disconnect() {
    session.current?.abort()
    setActive(false)
    setStatus('연결을 종료했습니다.')
  }

  function reload() {
    setRows([])
    setId('')
    setStatus('목록 조회 중')
    setRefresh(value => value + 1)
  }

  return { rows, id, setId, username, setUsername, password, setPassword, status, active, player, connect, disconnect, reload }
}
