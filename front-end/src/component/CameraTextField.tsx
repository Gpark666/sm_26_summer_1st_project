import { fieldLimits } from '../features/services/camera-list/cameraRegistration'
import type { CameraDraft } from '../types/api/cameraRegistration'
import CameraFormField from './CameraFormField'

type Props = {
  field: keyof CameraDraft
  label: string
  value: string
  error?: string
  placeholder?: string
  type?: string
  onChange: (field: keyof CameraDraft, value: string) => void
}

export default function CameraTextField({ field, label, value, error, placeholder, type = 'text', onChange }: Props) {
  return <CameraFormField name={field} label={label} error={error}>
    <input id={'w10-' + field} type={type} value={value} placeholder={placeholder}
      autoComplete={field === 'password' ? 'new-password' : 'off'}
      maxLength={field === 'name' || field === 'location' || field === 'memo' ? fieldLimits[field] : 2048}
      aria-invalid={!!error} aria-describedby={error ? 'w10-' + field + '-error' : undefined}
      onChange={event => onChange(field, event.target.value)} />
  </CameraFormField>
}
