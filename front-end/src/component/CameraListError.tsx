type Props = {
  error: string
  hasPrevious: boolean
  className: string
  onRetry: () => void
}

export default function CameraListError({ error, hasPrevious, className, onRetry }: Props) {
  if (!error) return null
  return <div role="alert" className={className}>목록 조회 실패 · {error} {hasPrevious && '마지막으로 조회한 목록을 표시합니다.'} <button onClick={onRetry}>다시 조회</button></div>
}
