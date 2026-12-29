import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { paths } from '../router/paths'
import { requestTimeoutMs, sessionCheckIntervalMs, sessionInvalidEvent } from '../features/services/server/cameraServerConfig'
import { ServerError } from '../features/services/server/serverRequest'
import { checkSession, checkServer } from '../features/services/authentication/sessionApi'
import { savedUsername, signIn, signOut } from '../features/services/authentication/loginSession'
import { serverSource } from '../features/services/camera-list/registeredCameraSource'
import { disconnectedSource } from '../features/services/camera-list/cameraSources'
import type { CameraSource } from '../types/api/camera'

type Phase = 'checking' | 'login' | 'ready' | 'error'

export function useLoginSession() {
  const navigate = useNavigate()
  const [source, setSource] = useState<CameraSource>(disconnectedSource)
  const [savedId, setSavedId] = useState(savedUsername)
  const [connected, setConnected] = useState(false)
  const [setup, setSetup] = useState(false)
  const [phase, setPhase] = useState<Phase>('checking')
  const [message, setMessage] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const sessionToken = useRef<string | null>(null)
  const submission = useRef<AbortController | null>(null)
  useEffect(() => () => submission.current?.abort(), [])

  const invalidate = useCallback(async () => {
    if (!sessionToken.current) return
    controllerRef.current?.abort()
    sessionToken.current = null
    setSource(disconnectedSource)
    setConnected(false)
    setPhase('checking')
    try {
      await window.cameraSession?.clear()
      setMessage('로그인 세션이 유효하지 않습니다. 다시 로그인해 주세요.')
      setPhase('login')
    } catch {
      setMessage('보안 저장소를 확인해 주세요.')
      setPhase('error')
    }
  }, [])

  useEffect(() => {
    window.addEventListener(sessionInvalidEvent, invalidate)
    return () => window.removeEventListener(sessionInvalidEvent, invalidate)
  }, [invalidate])

  useEffect(() => {
    const controller = new AbortController()
    controllerRef.current = controller
    let timer: number
    let activeToken: string | null = null
    async function check() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeoutMs)])
      try {
        const token = await window.cameraSession?.read() ?? sessionToken.current
        signal.throwIfAborted()
        sessionToken.current = token
        setConnected(Boolean(token))
        if (!token) {
          const needsSetup = await window.cameraSession?.needsSetup()
          await checkServer(signal)
          signal.throwIfAborted()
          setSetup(Boolean(needsSetup))
          setPhase('login')
          return
        }
        await checkSession(token, signal)
        signal.throwIfAborted()
        if (activeToken !== token) {
          activeToken = token
          setSource(serverSource(token))
        }
        setPhase('ready')
        timer = window.setTimeout(() => void check(), sessionCheckIntervalMs)
      } catch (error) {
        if (controller.signal.aborted) return
        setSource(disconnectedSource)
        if (sessionToken.current && error instanceof ServerError && error.status === 401) {
          await invalidate()
        } else {
          setMessage(error instanceof ServerError ? error.message :
            error instanceof TypeError || signal.aborted ? '서버에 연결할 수 없음' : '보안 저장소 또는 서버 응답을 확인해 주세요.')
          setPhase('error')
        }
      }
    }
    void check()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [attempt, invalidate])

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
      const { token, savedId } = await signIn(data, setup, signal)
      controller.signal.throwIfAborted()
      setSavedId(savedId)
      setSetup(false)
      navigate(paths.live, { replace: true })
      sessionToken.current = token
      retry()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ServerError && [400, 401, 403].includes(error.status)) {
        setMessage(error.status === 400 ? error.message : '사용자명과 비밀번호를 확인해 주세요.')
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
    const token = sessionToken.current
    sessionToken.current = null
    setSource(disconnectedSource)
    setPhase('login')
    setConnected(false)
    setBusy(true)
    setMessage('')
    setMessage(await signOut(token))
    setBusy(false)
  }

  return { source, phase, message, busy, retry, submit, logout, setup, savedId, connected }
}
