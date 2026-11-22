import { useState } from 'react'
import RegisteredPreview from '../../component/RegisteredPreview'
import CameraDraftPage from './CameraDraftPage'
import type { CameraAddPageProps } from '../../hook/useCameraDraft'

export default function CameraAddPage(props: CameraAddPageProps) {
  const [preview, setPreview] = useState(false)
  if (preview) return <RegisteredPreview onBack={() => setPreview(false)} />
  return <CameraDraftPage {...props} onPreview={() => setPreview(true)} />
}
