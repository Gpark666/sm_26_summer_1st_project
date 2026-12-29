import { useEffect, useRef, useState } from 'react'
import type { CameraAddGateway, CameraDraft, DemoScenario, DraftErrors, TestReceipt } from '../types/api/cameraRegistration'
import { initialDraft, validateDraft } from '../features/services/camera-list/cameraRegistration'

export type CameraAddPageProps = { gateway: CameraAddGateway; onCancel: () => void; onSaved: () => void }
type Phase = 'idle' | 'testing' | 'tested' | 'saving' | 'failed'
function message(error: unknown) { return error instanceof Error ? error.message : '요청을 처리하지 못했습니다. 다시 시도해 주세요.' }

export type CameraRegistrationFormProps = CameraAddPageProps & { onPreview: () => void }

export function useCameraRegistrationForm({ gateway, onCancel, onSaved }: CameraRegistrationFormProps) {
  const [draft, setDraft] = useState<CameraDraft>({ ...initialDraft })
  const [errors, setErrors] = useState<DraftErrors>({})
  const [phase, setPhase] = useState<Phase>('idle')
  const [notice, setNotice] = useState('')
  const [scenario, setScenario] = useState<DemoScenario>('success')
  const [receipt, setReceipt] = useState<TestReceipt | null>(null)
  const currentReceipt = useRef<TestReceipt | null>(null)
  const request = useRef<AbortController | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const busy = phase === 'testing' || phase === 'saving'

  useEffect(() => () => {
    request.current?.abort()
    if (currentReceipt.current) gateway.release(currentReceipt.current)
  }, [gateway])
  useEffect(() => {
    if (!receipt) return
    const timer = setTimeout(() => {
      request.current?.abort()
      gateway.release(receipt)
      currentReceipt.current = null
      setReceipt(null); setPhase('idle'); setNotice('테스트 결과가 만료되었습니다. 연결 테스트를 다시 진행해 주세요.')
    }, Math.max(0, receipt.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [receipt, gateway])

  function invalidate() {
    request.current?.abort()
    if (currentReceipt.current) gateway.release(currentReceipt.current)
    const hadResult = !!currentReceipt.current || phase === 'testing'
    currentReceipt.current = null; setReceipt(null); setPhase('idle')
    setNotice(hadResult ? '입력이 변경되었습니다. 연결 테스트를 다시 진행해 주세요.' : '')
  }
  function change<K extends keyof CameraDraft>(field: K, value: CameraDraft[K]) {
    invalidate(); setDraft(previous => ({ ...previous, [field]: value })); setErrors({})
  }
  function validated() {
    const result = validateDraft(draft)
    setErrors(result.errors)
    if (!result.payload) {
      setNotice('입력 항목을 확인해 주세요.')
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
    }
    return result.payload
  }
  async function test() {
    if (request.current && !request.current.signal.aborted && busy) return
    invalidate()
    const payload = validated()
    if (!payload) return
    const controller = new AbortController(); request.current = controller
    setPhase('testing'); setNotice('')
    try {
      const next = await gateway.test(payload, scenario, controller.signal)
      if (controller.signal.aborted) { gateway.release(next); return }
      currentReceipt.current = next; setReceipt(next); setPhase('tested')
      setNotice(gateway.demo ? '시연 테스트가 완료되었습니다. 실제 장치에는 연결하지 않았습니다.' : '연결 테스트가 완료되었습니다.')
    } catch (error) {
      if (!controller.signal.aborted) { setPhase('failed'); setNotice(message(error)) }
    }
  }
  async function save() {
    if (!receipt || busy) return
    const payload = validated()
    if (!payload) return
    const controller = new AbortController(); request.current = controller
    setPhase('saving'); setNotice('')
    try {
      await gateway.save(payload, receipt, controller.signal)
      if (!controller.signal.aborted) onSaved()
    } catch (error) {
      if (!controller.signal.aborted) { setPhase('tested'); setNotice(message(error)) }
    }
  }
  function cancel() { invalidate(); onCancel() }

  const phaseText = { idle: '테스트 대기', testing: '테스트 중', tested: gateway.demo ? '시연 테스트 성공' : '연결 성공', saving: '저장 중', failed: '테스트 실패' }[phase]
  function changeScenario(value: DemoScenario) {
    invalidate()
    setScenario(value)
  }

  return {
    draft, errors, phase, phaseText, notice, scenario, changeScenario, receipt,
    form, busy, change, test, save, cancel
  }
}
