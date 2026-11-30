import { requestTimeoutMs, sessionCheckIntervalMs, serverPaths } from '../features/services/camera-list/cameraServerConfig'
import { serverSource } from '../features/services/camera-list/registeredCameraSource'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { CameraSource } from '../types/api/camera'
import { disconnectedSource } from '../features/services/camera-list/cameraSources'
import { api, login, ServerError } from '../features/services/camera-list/cameraServerApi'

type Phase = 'checking' | 'login' | 'ready' | 'error'

export type CameraServerConnectionProps = { change: (source: CameraSource) => void }

export function useCameraServerConnection({ change }: CameraServerConnectionProps) {
  const [phase, setPhase] = useState<Phase>('checking')
  const [message, setMessage] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const memory = useRef<string | null>(null)
  const submission = useRef<AbortController | null>(null)
  useEffect(() => () => submission.current?.abort(), [])
  useEffect(() => {
    const invalidate = () => {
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
    let timer: number
    let activeToken: string | null = null
    async function check() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeoutMs)])
      try {
        const token = memory.current ?? await window.cameraSession?.read()
        signal.throwIfAborted()
        await api(serverPaths.health, { signal })
        signal.throwIfAborted()
        if (!token) { setPhase('login'); return }
        let expires = 0
        try { expires = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp }
        catch { expires = 0 }
        if (!Number.isFinite(expires) || expires * 1000 <= Date.now()) throw new ServerError(401, '인증 만료')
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
    if (submission.current) return
    const data = new FormData(event.currentTarget)
    const controller = new AbortController()
    submission.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeoutMs)])
    setBusy(true)
    setMessage('')
    try {
      const token = await login(String(data.get('username')), String(data.get('password')), signal)
      signal.throwIfAborted()
      if (window.location.protocol === 'file:' && !window.cameraSession) throw new Error('보안 저장소를 열 수 없습니다.')
      await window.cameraSession?.write(token)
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
    setBusy(true)
    try {
      await window.cameraSession?.clear()
      memory.current = null
      change(disconnectedSource)
      retry()
    } catch {
      setMessage('보안 저장소에서 인증 정보를 지울 수 없습니다.')
    } finally {
      setBusy(false)
    }
  }

  return {
    phase, message, busy, retry, submit, logout
  }
}
