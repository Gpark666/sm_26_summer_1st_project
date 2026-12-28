import { useNavigate } from 'react-router'
import { paths } from '../router/paths'
import { cameraServer, requestTimeoutMs, sessionCheckIntervalMs, serverPaths } from '../features/services/camera-list/cameraServerConfig'
import { serverSource } from '../features/services/camera-list/registeredCameraSource'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { CameraSource } from '../types/api/camera'
import { disconnectedSource } from '../features/services/camera-list/cameraSources'
import { api, login, ServerError } from '../features/services/camera-list/cameraServerApi'

type Phase = 'checking' | 'login' | 'ready' | 'error'

export type CameraServerConnectionProps = { change: (source: CameraSource) => void }

export function useCameraServerConnection({ change }: CameraServerConnectionProps) {
  const navigate = useNavigate()
  const idKey = 'login.id.' + (window.cameraSession?.local ? 'desktop' : cameraServer)
  const [savedId, setSavedId] = useState(() => localStorage.getItem(idKey) || '')
  const [connected, setConnected] = useState(false)
  const [setup, setSetup] = useState(false)
  const [phase, setPhase] = useState<Phase>('checking')
  const [message, setMessage] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const memory = useRef<string | null>(null)
  const submission = useRef<AbortController | null>(null)
  useEffect(() => () => submission.current?.abort(), [])
  useEffect(() => {
    const invalidate = () => {
      if (!memory.current) return
      controllerRef.current?.abort()
      memory.current = null
      change(disconnectedSource)
      void window.cameraSession?.clear().then(() => {
        setMessage('인증이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.')
        setPhase('login')
      }).catch(() => {
        setMessage('보안 저장소를 확인해 주세요.')
        setPhase('error')
      })
      if (!window.cameraSession) {
        setMessage('인증이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.')
        setPhase('login')
      }
    }
    window.addEventListener('camera-session-invalid', invalidate)
    return () => window.removeEventListener('camera-session-invalid', invalidate)
  }, [change])

  useEffect(() => {
    const controller = new AbortController()
    controllerRef.current = controller
    let timer: number
    let activeToken: string | null = null
    async function check() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeoutMs)])
      try {
        const token = await window.cameraSession?.read() ?? memory.current
        signal.throwIfAborted()
        setConnected(Boolean(token))
        if (!token) {
          const needsSetup = await window.cameraSession?.needsSetup()
          await api(serverPaths.health, { signal })
          signal.throwIfAborted()
          setSetup(Boolean(needsSetup))
          setPhase('login')
          return
        }
        await api(serverPaths.session, { headers: { Authorization: 'Bearer ' + token }, signal })
        signal.throwIfAborted()
        memory.current = token
        if (activeToken !== token) {
          activeToken = token
          change(serverSource(token))
        }
        setPhase('ready')
        timer = window.setTimeout(() => void check(), sessionCheckIntervalMs)
      } catch (error) {
        if (controller.signal.aborted) return
        change(disconnectedSource)
        if (error instanceof ServerError && error.status === 401) {
          memory.current = null
          try { await window.cameraSession?.clear() }
          catch {
            if (!controller.signal.aborted) {
              setMessage('보안 저장소를 확인해 주세요.')
              setPhase('error')
            }
            return
          }
          if (controller.signal.aborted) return
          setMessage('인증이 만료되었습니다. 다시 로그인해 주세요.')
          setPhase('login')
        } else {
          setMessage(error instanceof ServerError ? error.message :
            error instanceof TypeError || signal.aborted ? '서버에 연결할 수 없음' : '보안 저장소 또는 서버 응답을 확인해 주세요.')
          setPhase('error')
        }
      }
    }
    void check()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [attempt, change])

  function retry() {
    setMessage('')
    setPhase('checking')
    setAttempt(value => value + 1)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || submission.current) return
    const data = new FormData(event.currentTarget)
    const controller = new AbortController()
    submission.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeoutMs)])
    setBusy(true)
    setMessage('')
    try {
      const username = String(data.get('username')).trim()
      const password = String(data.get('password'))
      if (setup && (password !== data.get('confirm') || !password.trim())) {
        setMessage('비밀번호와 확인 입력을 다시 확인해 주세요.')
        return
      }
      const token = window.cameraSession?.local
        ? await window.cameraSession.login(username, password, setup)
        : await login(username, password, signal)
      if (!token) throw new ServerError(401, '인증 실패')
      signal.throwIfAborted()
      if (window.location.protocol === 'file:' && !window.cameraSession) throw new Error('보안 저장소를 열 수 없습니다.')
      const saved = data.has('saveId') ? username : ''
      if (saved) localStorage.setItem(idKey, saved)
      else localStorage.removeItem(idKey)
      setSavedId(saved)
      await window.cameraSession?.write(token, data.has('automatic'))
      setSetup(false)
      navigate(paths.live, { replace: true })
      controller.signal.throwIfAborted()
      memory.current = token
      retry()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ServerError && [400, 401, 403].includes(error.status)) {
        setMessage('사용자명과 비밀번호를 확인해 주세요.')
      } else {
        setMessage(error instanceof TypeError || signal.aborted ? '서버에 연결할 수 없음' :
          error instanceof ServerError ? error.message : '인증 정보를 처리할 수 없습니다. 보안 저장소를 확인해 주세요.')
        setPhase('error')
      }
    } finally {
      submission.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  async function logout() {
    controllerRef.current?.abort()
    const token = memory.current
    memory.current = null
    change(disconnectedSource)
    setPhase('login')
    setConnected(false)
    setBusy(true)
    setMessage('')
    const [local, remote] = await Promise.allSettled([
      window.cameraSession?.clear(),
      token && api(serverPaths.logout, { method: 'POST', headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(requestTimeoutMs) }),
    ])
    if (local.status === 'rejected') setMessage('저장된 자동 로그인 정보를 삭제하지 못했습니다.')
    else if (remote.status === 'rejected' && remote.reason?.status !== 401)
      setMessage('이 PC에서 로그아웃했습니다. 서버의 토큰 폐기는 확인하지 못했습니다.')
    setBusy(false)
  }

  return { phase, message, busy, retry, submit, logout, setup, savedId, connected }
}
