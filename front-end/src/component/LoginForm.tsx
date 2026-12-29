import type { FormEvent } from 'react'
import { adminUsername, minPasswordLength, maxPasswordLength } from '../features/services/authentication/loginSettings'

type Props = {
  setup: boolean
  savedId: string
  busy: boolean
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>
}

export default function LoginForm({ setup, savedId, busy, submit }: Props) {
  const desktop = window.cameraSession
  return (
    <form onSubmit={submit}>
      {setup && <p>이 PC에서 사용할 관리자 비밀번호를 {minPasswordLength}자 이상으로 설정하세요.</p>}
      <label>아이디<input name="username" required readOnly={setup} defaultValue={setup ? adminUsername : savedId}
        autoComplete="username" autoFocus={!setup && !savedId} /></label>
      <label>비밀번호<input type="password" name="password" required minLength={setup ? minPasswordLength : 1}
        maxLength={desktop?.local ? maxPasswordLength : undefined} autoFocus={setup || !!savedId}
        autoComplete={setup ? 'new-password' : 'current-password'} /></label>
      {setup && <label>비밀번호 확인<input type="password" name="confirm" required autoComplete="new-password" /></label>}
      <div className="login-options">
        <label><input type="checkbox" name="saveId" defaultChecked={!!savedId} />아이디 저장</label>
        {desktop && <label><input type="checkbox" name="automatic" />자동 로그인</label>}
      </div>
      {desktop && <p>자동 로그인은 로그아웃할 때까지 유지됩니다. 개인 PC에서만 사용하세요.</p>}
      <button disabled={busy}>{busy ? '처리 중…' : setup ? '설정하고 로그인' : '로그인'}</button>
    </form>
  )
}
