const clock = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
export function formatTime(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—'
  return clock.format(new Date(value))
}
