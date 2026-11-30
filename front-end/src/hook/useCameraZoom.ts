import type { MonitoringToolbarProps } from '../component/MonitoringToolbar'
import { cameraPath } from '../router/paths'
import { useEffect, useEffectEvent, useState, type MouseEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import type { Camera, CameraSource } from '../types/api/camera'
import { layoutOptions, pageOf, parseLayout, type Layout } from '../features/services/live-monitoring/monitoringGridLayout'
import { serverOrderKey, arrange, readLayouts } from '../features/services/live-monitoring/cameraGridOrder'
import { useCameraListData } from './useCameraListData'
import { backTarget, readFrom, readMoved, returnTo } from '../features/services/camera-zoom/zoomReturnNavigation'

export type CameraZoomPageProps = {
  source: CameraSource
}

// W02는 라이브 관제의 1×1 배치다. 위치·배치는 W01 주소(state.from)의 쿼리를 이어받는다.

export function useCameraZoom({ source }: CameraZoomPageProps) {
  const { cameraId = '' } = useParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const from = readFrom(state)
  const moved = readMoved(state)
  const { rows, loading, error, updated, refresh } = useCameraListData(source)
  // W01에서 바꾼 그리드·위치(전체 위치 포함)별 칸 배치를 그대로 따른다.
  const orderStorageKey = source.token ? serverOrderKey : undefined
  const [saved] = useState(() => readLayouts(undefined, orderStorageKey))
  const slotsOf = (target: Layout, place: string) =>
    arrange(place ? rows.filter(row => row.location === place) : rows, saved[target]?.[place])

  const context = new URLSearchParams(from?.search)
  const layout = parseLayout(context.get('layout'))
  const camera = rows.find(row => row.cameraId === cameraId)
  const locations = [...new Set(rows.map(row => row.location))]
  const wanted = context.get('location') ?? ''
  // 이전/다음은 W01과 같은 칸 순서(빈자리 제외)로 넘긴다.
  const cameras = (place: string) => slotsOf(layout, place).filter((row): row is Camera => row !== null)
  const filtered = cameras(locations.includes(wanted) ? wanted : '')
  // 직접 들어온 카메라가 이어받은 위치에 없으면 전체 위치 기준으로 넘긴다.
  const inFilter = !camera || filtered.includes(camera)
  const location = inFilter && locations.includes(wanted) ? wanted : ''
  const shown = inFilter ? filtered : cameras('')
  const index = camera ? shown.indexOf(camera) : -1

  // 그 그리드·위치 배치에서 카메라가 있는 W01 페이지로 돌아간다.
  const returnAt = (nextLayout: Layout, nextLocation: string, id = '') =>
    returnTo(from?.search ?? '', nextLayout, nextLocation,
      pageOf(slotsOf(nextLayout, nextLocation).findIndex(row => row?.cameraId === id), nextLayout))
  const back = () => {
    const target = backTarget(from, moved)
    if (target === -1) navigate(-1)
    else navigate(target, { replace: true })
  }
  const show = (target: Camera, nextLocation: string) =>
    navigate(cameraPath(target.cameraId),
      { replace: true, state: { from: returnAt(layout, nextLocation, target.cameraId), moved: true } })
  function changeLocation(value: string) {
    const [first] = cameras(value)
    if (first) show(first, value)
  }

  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLSelectElement)) back()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => escape(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  function doubleClick(event: MouseEvent<HTMLElement>) {
    if (!(event.target as HTMLElement).closest('button')) back()
  }

  const toolbar: MonitoringToolbarProps = {
    layout: '1x1',
    layoutOptions: [['1x1', '1×1'], ...layoutOptions],
    onLayout: value => {
      if (value !== '1x1') navigate(returnAt(parseLayout(value), location, camera?.cameraId), { replace: true })
    },
    locations, location, onLocation: changeLocation,
    unit: '카메라', position: camera ? (index + 1) + ' / ' + shown.length : '– / –',
    onPrevious: index > 0 ? () => show(shown[index - 1], location) : undefined,
    onNext: camera && index < shown.length - 1 ? () => show(shown[index + 1], location) : undefined,
    onBack: back,
  }
  return {
    toolbar, cameraId, camera, loading, error, updated, refresh, back, doubleClick
  }
}
