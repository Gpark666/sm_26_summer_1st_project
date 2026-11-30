import type { MonitoringToolbarProps } from '../component/MonitoringToolbar'
import { cameraPath } from '../router/paths'
import { useRef, useState, type HTMLAttributes, type KeyboardEvent } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import type { Camera, CameraSource } from '../types/api/camera'
import { filterCameras } from '../features/services/camera-list/cameraSources'
import { useCameraListData } from './useCameraListData'
import { layoutOptions, layoutLabels, layouts, pageCount, parseLayout, parsePage, startView, type Layout } from '../features/services/live-monitoring/monitoringGridLayout'
import { serverOrderKey, arrange, moveSlot, neighbor, pageCells, readLayouts, saveLayout } from '../features/services/live-monitoring/cameraGridOrder'

export type LiveMonitoringPageProps = {
  source: CameraSource
  // 관제 설정(W04)에 저장한 기본 배치·위치. 주소에 값이 없을 때만 쓴다.
  preferred?: { layout: string, location: string }
}
// 재배치 중인 타일. target은 페이지 안 칸 번호. view가 바뀌면(배치·위치·페이지 변경) 자동으로 취소된다.
type Move = { id: string, target: number, view: string, keyboard: boolean }

export function useLiveMonitoring({ source, preferred }: LiveMonitoringPageProps) {
  const { rows, loading, error, updated, refresh } = useCameraListData(source)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const current = useLocation()
  const orderStorageKey = source.token ? serverOrderKey : undefined
  const [saved, setSaved] = useState(() => readLayouts(undefined, orderStorageKey))
  const [move, setMove] = useState<Move | null>(null)
  const [notice, setNotice] = useState('')
  // 카메라 고르기 창을 연 칸(페이지 안 칸 번호). view가 바뀌면 닫힌다.
  const [picking, setPicking] = useState<{ index: number, view: string } | null>(null)
  const grid = useRef<HTMLUListElement>(null)
  // 놓은 뒤 타일이 DOM에서 옮겨지며 생기는 blur를 취소로 보지 않는다.
  const settling = useRef(false)

  // 레이아웃·위치·페이지는 쿼리에 두어 W02에서 돌아올 때 같은 배치를 다시 그린다.
  const { layout, location: wanted } = startView(params, preferred)
  const locations = [...new Set(rows.map(row => row.location))]
  // 목록에 없는 위치(설정의 기본 위치 포함)는 전체 위치로 연다.
  const location = locations.includes(wanted) ? wanted : ''
  const shown = filterCameras(rows, '', location, '')
  // 그리드·위치(전체 위치 포함)마다 저장한 칸 배치. 필터를 걸면 그 위치 카메라만 그 위치 배치대로 놓는다.
  const slots = arrange(shown, saved[layout]?.[location])
  const pages = pageCount(slots.length, layout)
  const page = parsePage(params.get('page'), pages)
  const start = (page - 1) * layouts[layout]
  const items = pageCells(slots, layout, page)
  const view = [layout, location, page].join('|')
  const active = move?.view === view ? move : null
  const choosing = picking?.view === view ? picking : null

  // 레이아웃이나 위치를 바꾸면 1페이지로 돌아간다.
  function update(next: { layout?: Layout, location?: string, page?: number }) {
    setParams(previous => {
      const query = new URLSearchParams(previous)
      if (next.layout) query.set('layout', next.layout)
      // '전체 위치'도 빈 값으로 남겨 설정의 기본 위치로 되돌아가지 않게 한다.
      if (next.location !== undefined) query.set('location', next.location)
      query.set('page', String(next.page ?? 1))
      return query
    }, { replace: true })
  }
  // W02가 지금 보이는 배치(관제 설정값으로 정해진 경우 포함)를 이어받도록 실제 배치·위치·페이지를 넘긴다.
  function open(camera: Camera) {
    const query = new URLSearchParams(current.search)
    query.set('layout', layout)
    query.set('location', location)
    query.set('page', String(page))
    navigate(cameraPath(camera.cameraId),
      { state: { from: { pathname: current.pathname, search: '?' + query } } })
  }

  // 같은 페이지의 index번째 칸에 놓는다. 카메라 칸이면 맞바꾸고, 빈 칸이면 그 칸으로 옮긴다.
  // 1+5에서 큰 칸에 놓으면 메인 카메라가 바뀐다. 배치는 지금 그리드·위치 조합에만 저장한다.
  function place(id: string, index: number) {
    setMove(null)
    const from = slots.findIndex(row => row?.cameraId === id)
    const picked = slots[from]
    const other = items[index]
    if (!picked || from === start + index) {
      setNotice('제자리에 놓았습니다.')
      return
    }
    const next = moveSlot(slots.map(row => row?.cameraId ?? null), from, start + index)
    setSaved(current => ({ ...current, [layout]: { ...current[layout], [location]: next } }))
    setNotice((other ? `‘${picked.name}’, ‘${other.name}’ 카메라의 자리를 바꿨습니다.`
      : `‘${picked.name}’ 카메라를 ${index + 1}번째 빈 칸으로 옮겼습니다.`) +
      (saveLayout(layout, location, next, undefined, orderStorageKey) ? '' : ' 브라우저에 저장하지 못해 이 화면에서만 적용됩니다.'))
  }
  function resetOrder() {
    setSaved(current => ({ ...current, [layout]: { ...current[layout], [location]: [] } }))
    saveLayout(layout, location, null, undefined, orderStorageKey)
    setNotice(`${layoutLabels[layout]} · ${location || '전체 위치'} 배치를 기본 순서로 되돌렸습니다.`)
  }
  // 칸에서 카메라 고르기: 다른 페이지에 있는 카메라도 이 칸으로 가져온다.
  function choose(index: number) {
    setMove(null)
    setPicking({ index, view })
  }
  function pick(camera: Camera) {
    if (!choosing) return
    setPicking(null)
    settling.current = true
    place(camera.cameraId, choosing.index)
    requestAnimationFrame(() => {
      grid.current?.querySelector<HTMLElement>(`[data-camera-id="${CSS.escape(camera.cameraId)}"]`)?.focus()
      settling.current = false
    })
  }
  function describe(index: number) {
    const item = items[index]
    return `${index + 1}번째 칸, ` + (item ? `‘${item.name}’` : '빈 칸')
  }

  // 키보드: Space로 집기 → 방향키로 칸 고르기 → Space로 놓기, Esc로 취소
  function keyDown(event: KeyboardEvent<HTMLLIElement>, camera: Camera, index: number) {
    if (event.target !== event.currentTarget) return
    if (!(active?.keyboard && active.id === camera.cameraId)) {
      if (event.key === 'Enter') open(camera)
      else if (event.key === ' ') {
        event.preventDefault()
        setMove({ id: camera.cameraId, target: index, view, keyboard: true })
        setNotice(`‘${camera.name}’ 카메라를 집었습니다. 방향키로 옮길 칸을 고르고 Space로 놓으세요. 취소하려면 Esc를 누르세요.`)
      }
      return
    }
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      const target = neighbor(active.target, event.key, layout)
      setMove({ ...active, target })
      setNotice(describe(target))
    } else if (event.key === ' ') {
      event.preventDefault()
      settling.current = true
      place(camera.cameraId, active.target)
      requestAnimationFrame(() => {
        grid.current?.querySelector<HTMLElement>(`[data-camera-id="${CSS.escape(camera.cameraId)}"]`)?.focus()
        settling.current = false
      })
    } else if (event.key === 'Escape') {
      setMove(null)
      setNotice('옮기기를 취소했습니다.')
    } else if (event.key === 'Enter') event.preventDefault()
  }
  function blur(camera: Camera) {
    if (settling.current || !active?.keyboard || active.id !== camera.cameraId) return
    setMove(null)
    setNotice('옮기기를 취소했습니다.')
  }

  // 마우스: 타일 어디든 끌어 다른 칸에 놓는다. 마우스를 움직여야 시작돼서 더블클릭·재시도 버튼과 겹치지 않는다.
  const drag = (camera: Camera, index: number): HTMLAttributes<HTMLLIElement> => ({
    draggable: true,
    onDragStart: event => {
      const tile = event.currentTarget
      const box = tile.getBoundingClientRect()
      event.dataTransfer.setDragImage(tile, event.clientX - box.left, event.clientY - box.top)
      event.dataTransfer.setData('text/plain', camera.cameraId)
      event.dataTransfer.effectAllowed = 'move'
      // dragstart 중에 DOM을 바꾸면 브라우저가 드래그를 취소할 수 있어 다음 틱에 표시한다.
      setTimeout(() => setMove({ id: camera.cameraId, target: index, view, keyboard: false }))
    },
    onDragEnd: () => setMove(null),
  })
  const drop = (index: number): Pick<HTMLAttributes<HTMLLIElement>, 'onDragOver' | 'onDrop'> => ({
    onDragOver: event => {
      if (!active || active.keyboard) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      if (active.target !== index) setMove({ ...active, target: index })
    },
    onDrop: event => {
      if (!active || active.keyboard) return
      event.preventDefault()
      place(active.id, index)
    },
  })
  const moving = (id: string | null, index: number) =>
    !active ? undefined : active.id === id ? 'source' : active.target === index ? 'target' : undefined

  const toolbar: MonitoringToolbarProps = {
    layout, layoutOptions,
    onLayout: value => update({ layout: parseLayout(value) }),
    locations, location, onLocation: value => update({ location: value }),
    unit: '페이지', position: page + ' / ' + pages,
    onPrevious: page > 1 ? () => update({ page: page - 1 }) : undefined,
    onNext: page < pages ? () => update({ page: page + 1 }) : undefined,
    onResetOrder: saved[layout]?.[location]?.length ? resetOrder : undefined,
  }
  return {
    toolbar, rows, loading, error, updated, refresh, notice, setPicking, grid, layout,
    shown, slots, page, start, items, active, choosing, update, open, choose, pick, keyDown, blur, drag, drop, moving
  }
}
