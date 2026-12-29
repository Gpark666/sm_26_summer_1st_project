import { useEffect, useRef, useState } from 'react'
import type { Coordinates, ToiletSummary } from '../types/toilet'
import { loadNaverMaps } from '../utils/loadNaverMaps'
import { getToiletStatusInfo } from '../utils/toiletStatus'

const NAVER_MAP_CLIENT_ID = import.meta.env.VITE_NAVER_MAP_CLIENT_ID?.trim() ?? ''
const MAX_MAP_MARKERS = 300

interface NaverMapProps {
  toilets: ToiletSummary[]
  selectedId: number | null
  currentLocation: Coordinates | null
  onSelect: (id: number) => void
  onSearchHere: (center: Coordinates) => void
  searching?: boolean
  onError: (message: string) => void
}

function parseCoordinate(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function getCoordinates(latitudeValue: unknown, longitudeValue: unknown): Coordinates | null {
  const latitude = parseCoordinate(latitudeValue)
  const longitude = parseCoordinate(longitudeValue)
  // 이 서비스는 국내 시설만 다룬다. (0, 0), 0 좌표, 축이 뒤바뀐 값,
  // 국내 범위를 벗어난 원천 좌표가 fitBounds를 망가뜨려 국내 마커를
  // 화면 밖으로 밀어내지 않도록 지도에 넣기 전에 걸러낸다.
  if (latitude === null || longitude === null
    || latitude < 33 || latitude > 39.7 || longitude < 124 || longitude > 132) return null
  return { latitude, longitude }
}

function coordinateQuality(toilet: ToiletSummary): 'valid' | 'missing' | 'invalid' {
  const latitude: unknown = toilet.latitude
  const longitude: unknown = toilet.longitude
  const missing = latitude === null || latitude === undefined || latitude === ''
    || longitude === null || longitude === undefined || longitude === ''
  return missing ? 'missing' : getCoordinates(latitude, longitude) ? 'valid' : 'invalid'
}

function getMarkerColor(toilet: ToiletSummary, selected = false) {
  if (selected) return '#2878e8'
  return getToiletStatusInfo(toilet).markerColor
}

function createNumberedMarkerIcon(maps: NaverMapsNamespace, number: number, color: string, selected = false) {
  const label = String(number)
  const size = selected ? 38 : 34
  const half = size / 2
  const radius = half - 3
  const fontSize = label.length > 2 ? 11 : 13
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="1.8" flood-color="#0f172a" flood-opacity="0.28"/></filter></defs><circle cx="${half}" cy="${half}" r="${radius}" fill="${color}" stroke="#ffffff" stroke-width="2.5" filter="url(#s)"/><text x="${half}" y="${half}" dominant-baseline="central" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700" fill="#ffffff">${label}</text></svg>`
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    size: new maps.Size(size, size),
    anchor: new maps.Point(half, half),
  }
}

export function hasNaverMapClientId() {
  return NAVER_MAP_CLIENT_ID.length > 0
}

export function NaverMap({ toilets, selectedId, currentLocation, onSelect, onSearchHere, searching = false, onError }: NaverMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<NaverMapInstance | null>(null)
  const mapsRef = useRef<NaverMapsNamespace | null>(null)
  const onSelectRef = useRef(onSelect)
  const onSearchHereRef = useRef(onSearchHere)
  const onErrorRef = useRef(onError)
  const markerRefs = useRef<Map<number, NaverMarkerInstance>>(new Map())
  const overflowSelectedMarkerRef = useRef<NaverMarkerInstance | null>(null)
  const currentMarkerRef = useRef<NaverCircleInstance | null>(null)
  const selectedHighlightRef = useRef<NaverCircleInstance | null>(null)
  const infoWindowRef = useRef<NaverInfoWindowInstance | null>(null)
  const [mapReady, setMapReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [hasRenderedTiles, setHasRenderedTiles] = useState(false)

  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])
  useEffect(() => { onSearchHereRef.current = onSearchHere }, [onSearchHere])
  useEffect(() => { onErrorRef.current = onError }, [onError])

  useEffect(() => {
    let active = true
    let tileTimeout: number | undefined
    let layoutTimeout: number | undefined
    let layoutObserver: ResizeObserver | null = null
    let mapCreated = false
    let tilesLoaded = false
    const authFailure = () => {
      if (!active) return
      setLoading(false)
      onErrorRef.current('네이버 지도 인증에 실패했습니다. Web Dynamic Map 활성화와 서비스 URL을 확인해 주세요.')
    }
    window.addEventListener('naver-maps-auth-failure', authFailure)

    loadNaverMaps(NAVER_MAP_CLIENT_ID).then((maps) => {
      mapsRef.current = maps
      const initializeWhenVisible = () => {
        const container = containerRef.current
        if (!active || mapCreated || !container?.isConnected) return
        const { width, height } = container.getBoundingClientRect()
        if (width <= 0 || height <= 0) return

        mapCreated = true
        layoutObserver?.disconnect()
        try {
          const map = new maps.Map(container, {
            center: new maps.LatLng(37.5665, 126.978),
            zoom: 12,
            zoomControl: true,
            zoomControlOptions: { position: maps.Position.RIGHT_CENTER, style: maps.ZoomControlStyle.SMALL },
          })
          mapRef.current = map
          // Flex 레이아웃 안의 퍼센트 높이는 SDK가 컨테이너를 position:relative로
          // 바꾸는 순간 0으로 계산될 수 있다. 부모의 실제 크기를 픽셀 높이로 고정한다.
          const mapHost = container.parentElement
          const syncMapSize = () => {
            const hostRect = mapHost?.getBoundingClientRect()
            if (!hostRect || hostRect.width <= 0 || hostRect.height <= 0) return
            container.style.width = `${Math.round(hostRect.width)}px`
            container.style.height = `${Math.round(hostRect.height)}px`
            map.autoResize()
          }
          syncMapSize()
          if (mapHost) {
            layoutObserver = new ResizeObserver(syncMapSize)
            layoutObserver.observe(mapHost)
          }
          if (import.meta.env.DEV) {
            console.info('[OpenToilet] 지도 초기화 완료', {
              width: Math.round(width),
              height: Math.round(height),
              mapReady: true,
            })
          }
          tileTimeout = window.setTimeout(() => {
            if (!active || tilesLoaded) return
            setLoading(false)
            onErrorRef.current('지도 영역은 초기화됐지만 타일을 불러오지 못했습니다. 서비스 URL, 인증 오류 또는 네트워크를 확인해 주세요.')
          }, 12000)
          // `idle`은 지도 이동 완료 이벤트라서 최초 타일 로드 확인에 쓰지 않는다.
          maps.Event.addListener(map, 'tilesloaded', () => {
            if (!active) return
            tilesLoaded = true
            if (tileTimeout !== undefined) window.clearTimeout(tileTimeout)
            setHasRenderedTiles(true)
            setLoading(false)
          })
          setMapReady(true)
        } catch (error) {
          mapCreated = false
          setLoading(false)
          onErrorRef.current(error instanceof Error ? `네이버 지도 초기화에 실패했습니다: ${error.message}` : '네이버 지도 초기화에 실패했습니다.')
        }
      }

      const container = containerRef.current
      if (!container) {
        setLoading(false)
        onErrorRef.current('네이버 지도를 표시할 영역을 찾지 못했습니다.')
        return
      }
      layoutObserver = new ResizeObserver(initializeWhenVisible)
      layoutObserver.observe(container)
      initializeWhenVisible()
      layoutTimeout = window.setTimeout(() => {
        if (active && !mapCreated) {
          setLoading(false)
          onErrorRef.current('지도 표시 영역의 너비 또는 높이가 0입니다. 페이지 레이아웃을 확인해 주세요.')
        }
      }, 12000)
    }).catch((error: unknown) => {
      if (active) {
        setLoading(false)
        onErrorRef.current(error instanceof Error ? error.message : '네이버 지도를 불러오지 못했습니다.')
      }
    })

    return () => {
      active = false
      window.removeEventListener('naver-maps-auth-failure', authFailure)
      if (tileTimeout !== undefined) window.clearTimeout(tileTimeout)
      if (layoutTimeout !== undefined) window.clearTimeout(layoutTimeout)
      layoutObserver?.disconnect()
      markerRefs.current.forEach((marker) => marker.setMap(null))
      markerRefs.current.clear()
      overflowSelectedMarkerRef.current?.setMap(null)
      overflowSelectedMarkerRef.current = null
      currentMarkerRef.current?.setMap(null)
      currentMarkerRef.current = null
      selectedHighlightRef.current?.setMap(null)
      selectedHighlightRef.current = null
      infoWindowRef.current?.close()
      infoWindowRef.current = null
      mapRef.current?.destroy()
      mapRef.current = null
      mapsRef.current = null
    }
  }, [])

  useEffect(() => {
    const container = containerRef.current
    const map = mapRef.current
    if (!container || !map) return
    const observer = new ResizeObserver(() => map.autoResize())
    observer.observe(container)
    return () => observer.disconnect()
  }, [mapReady])

  useEffect(() => {
    const map = mapRef.current
    const maps = mapsRef.current
    const located = toilets.flatMap((toilet) => {
      const coordinates = getCoordinates(toilet.latitude, toilet.longitude)
      return coordinates ? [{ toilet, coordinates }] : []
    })

    if (!mapReady || !map || !maps) {
      console.info('[OpenToilet][MapDebug] 마커 동기화 대기', {
        toiletsLength: toilets.length,
        validCoordinateCount: located.length,
        mapReady,
        hasMapInstance: Boolean(map),
      })
      return
    }

    const removedPreviousCount = markerRefs.current.size
    markerRefs.current.forEach((marker) => marker.setMap(null))
    markerRefs.current.clear()
    overflowSelectedMarkerRef.current?.setMap(null)
    overflowSelectedMarkerRef.current = null
    currentMarkerRef.current?.setMap(null)
    currentMarkerRef.current = null
    selectedHighlightRef.current?.setMap(null)
    selectedHighlightRef.current = null

    const bounds = new maps.LatLngBounds()
    let positionCount = 0
    const markerToilets = located.slice(0, MAX_MAP_MARKERS)
    let attemptedMarkerCount = 0
    let createdMarkerCount = 0
    let setMapSuccessCount = 0
    const markerPositions: Array<{ id: number; lat: number; lng: number }> = []
    const markerErrors: Array<{ id: number; message: string }> = []
    let firstIconUrl: string | null = null

    markerToilets.forEach(({ toilet, coordinates }, index) => {
      attemptedMarkerCount += 1
      try {
        const position = new maps.LatLng(coordinates.latitude, coordinates.longitude)
        const icon = createNumberedMarkerIcon(maps, index + 1, getMarkerColor(toilet, toilet.id === selectedId), toilet.id === selectedId)
        if (firstIconUrl === null) firstIconUrl = icon.url
        const marker = new maps.Marker({
          position,
          map,
          title: `${index + 1}. ${toilet.name}`,
          icon,
        })
        createdMarkerCount += 1
        marker.setMap(map)
        setMapSuccessCount += 1
        maps.Event.addListener(marker, 'click', () => {
          console.info('[OpenToilet][MapDebug] 지도 마커 클릭', { id: toilet.id })
          onSelectRef.current(toilet.id)
        })
        markerRefs.current.set(toilet.id, marker)
        if (markerPositions.length < 10) {
          markerPositions.push({ id: toilet.id, lat: coordinates.latitude, lng: coordinates.longitude })
        }
        bounds.extend(position)
        positionCount += 1
      } catch (error) {
        markerErrors.push({
          id: toilet.id,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    })

    if (firstIconUrl) {
      const testImg = new Image()
      testImg.onload = () => console.info('[OpenToilet][MapDebug] SVG 아이콘 로딩 성공', { width: testImg.naturalWidth, height: testImg.naturalHeight })
      testImg.onerror = () => console.error('[OpenToilet][MapDebug] SVG 아이콘 로딩 실패')
      testImg.src = firstIconUrl
    }

    console.info('[OpenToilet][MapDebug] 마커 동기화 결과', {
      toiletsLength: toilets.length,
      validCoordinateCount: located.length,
      mapReady,
      hasMapInstance: Boolean(map),
      removedPreviousCount,
      attemptedMarkerCount,
      createdMarkerCount,
      setMapSuccessCount,
      markerPositionsSample: markerPositions,
      markerErrors,
    })

    const validCurrentLocation = currentLocation ? getCoordinates(currentLocation.latitude, currentLocation.longitude) : null
    if (validCurrentLocation) {
      const position = new maps.LatLng(validCurrentLocation.latitude, validCurrentLocation.longitude)
      currentMarkerRef.current = new maps.Circle({
        map,
        center: position,
        radius: 24,
        fillColor: '#2878e8',
        fillOpacity: 0.9,
        strokeColor: '#ffffff',
        strokeOpacity: 1,
        strokeWeight: 3,
      })
      bounds.extend(position)
      positionCount += 1
    }

    if (positionCount > 1) map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48, maxZoom: 16 })
    else if (located.length) {
      map.setCenter(new maps.LatLng(located[0].coordinates.latitude, located[0].coordinates.longitude))
      map.setZoom(15)
    } else if (validCurrentLocation) {
      map.setCenter(new maps.LatLng(validCurrentLocation.latitude, validCurrentLocation.longitude))
      map.setZoom(15)
    }
  }, [mapReady, toilets, currentLocation])

  useEffect(() => {
    if (!mapReady || !mapRef.current || !mapsRef.current) return
    selectedHighlightRef.current?.setMap(null)
    selectedHighlightRef.current = null
    overflowSelectedMarkerRef.current?.setMap(null)
    overflowSelectedMarkerRef.current = null
    const maps = mapsRef.current
    markerRefs.current.forEach((marker, id) => {
      marker.setZIndex(10)
      const toilet = toilets.find((item) => item.id === id)
      if (toilet && maps) {
        const number = toilets.filter((item) => getCoordinates(item.latitude, item.longitude)).findIndex((item) => item.id === id) + 1
        marker.setIcon(createNumberedMarkerIcon(maps, number, getMarkerColor(toilet)))
      }
    })

    if (selectedId === null) {
      infoWindowRef.current?.close()
      return
    }
    const selected = toilets.find((toilet) => toilet.id === selectedId)
    const coordinates = selected ? getCoordinates(selected.latitude, selected.longitude) : null
    if (!selected || !coordinates) {
      if (import.meta.env.DEV) {
        console.info('[OpenToilet] 선택 화장실 좌표 없음 또는 결과 데이터 불일치', {
          selectedId,
          foundInMapData: Boolean(selected),
          latitudeType: selected ? typeof selected.latitude : 'missing',
          longitudeType: selected ? typeof selected.longitude : 'missing',
        })
      }
      infoWindowRef.current?.close()
      return
    }

    const selectedMarkerNumber = toilets.filter((item) => getCoordinates(item.latitude, item.longitude)).findIndex((item) => item.id === selected.id) + 1

    const activeMaps = mapsRef.current
    const map = mapRef.current
    if (!activeMaps) return
    const position = new activeMaps.LatLng(coordinates.latitude, coordinates.longitude)
    map.setZoom(16)
    map.panTo(position)
    if (import.meta.env.DEV) {
      console.info('[OpenToilet] 지도 이동 함수 실행', {
        selectedId,
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        panToCalled: true,
        setZoomCalled: true,
      })
    }
    selectedHighlightRef.current = new activeMaps.Circle({
      map,
      center: position,
      radius: 42,
      fillColor: '#286fd1',
      fillOpacity: 0.12,
      strokeColor: '#174f9f',
      strokeOpacity: 0.95,
      strokeWeight: 3,
    })

    let marker = markerRefs.current.get(selected.id)
    let markerSource: 'search-results' | 'selected-overflow' = 'search-results'
    if (!marker) {
      marker = new activeMaps.Marker({
        position,
        map,
        title: `${selectedMarkerNumber}. ${selected.name}`,
        icon: createNumberedMarkerIcon(maps, selectedMarkerNumber, getMarkerColor(selected, true), true),
      })
      activeMaps.Event.addListener(marker, 'click', () => {
        if (import.meta.env.DEV) console.info('[OpenToilet] 지도 마커 클릭', { id: selected.id })
        onSelectRef.current(selected.id)
      })
      overflowSelectedMarkerRef.current = marker
      markerSource = 'selected-overflow'
    }
    marker.setIcon(createNumberedMarkerIcon(maps, selectedMarkerNumber, getMarkerColor(selected, true), true))
    if (import.meta.env.DEV) {
      console.info('[OpenToilet] 목록 선택 → 지도 이동 요청', {
        selectedId,
        markerId: selected.id,
        idMatched: selected.id === selectedId,
        markerSource,
        latitudeType: typeof selected.latitude,
        longitudeType: typeof selected.longitude,
        mapMoveRequested: true,
      })
    }
    marker.setZIndex(100)
    const content = document.createElement('div')
    content.className = 'naver-toilet-info'
    const heading = document.createElement('div')
    heading.className = 'naver-toilet-info-heading'
    const name = document.createElement('strong')
    name.textContent = selected.name
    const status = document.createElement('span')
    const isOpen = selected.isOpenNow
    status.className = `naver-toilet-info-status ${isOpen === true ? 'is-open' : isOpen === false ? 'is-closed' : 'is-unknown'}`
    status.textContent = isOpen === true ? '이용 가능' : isOpen === false ? '현재 운영 종료' : '운영 정보 없음'
    heading.append(name, status)
    const address = document.createElement('span')
    address.className = 'naver-toilet-info-address'
    address.textContent = selected.address
    const metrics = document.createElement('span')
    metrics.className = 'naver-toilet-info-metrics'
    metrics.textContent = selected.distanceMeter == null
      ? '거리 정보 없음'
      : `${selected.distanceMeter}m · 도보 약 ${Math.max(1, Math.round(selected.distanceMeter / 70))}분`
    const detailLink = document.createElement('a')
    detailLink.className = 'naver-toilet-info-link'
    detailLink.href = `/toilets/${selected.id}`
    detailLink.textContent = '상세 정보 보기'
    content.append(heading, address, metrics, detailLink)
    infoWindowRef.current ??= new activeMaps.InfoWindow({ maxWidth: 300 })
    infoWindowRef.current.setContent(content)
    infoWindowRef.current.open(map, marker)
  }, [mapReady, selectedId, toilets])

  const locatedCount = toilets.filter((toilet) => getCoordinates(toilet.latitude, toilet.longitude) !== null).length
  const selectedToilet = selectedId === null ? null : toilets.find((toilet) => toilet.id === selectedId) ?? null
  const selectedCoordinateQuality = selectedToilet ? coordinateQuality(selectedToilet) : null
  const missingCoordinateCount = toilets.filter((toilet) => coordinateQuality(toilet) === 'missing').length
  const invalidCoordinateCount = toilets.filter((toilet) => coordinateQuality(toilet) === 'invalid').length
  let statusMessage: string | null = null
  if (hasRenderedTiles) {
    if (selectedToilet && selectedCoordinateQuality !== 'valid') {
      statusMessage = selectedCoordinateQuality === 'invalid'
        ? `선택한 화장실("${selectedToilet.name}")의 좌표가 유효한 국내 위도·경도 범위가 아니어서 지도 이동이 불가능합니다. 검색 목록에서 주소를 확인해 주세요.`
        : `선택한 화장실("${selectedToilet.name}")은(는) 좌표 정보가 없어 지도 이동이 불가능합니다. 검색 목록에서 주소를 확인해 주세요.`
    } else if (toilets.length > 0 && locatedCount === 0) {
      statusMessage = invalidCoordinateCount > 0 && missingCoordinateCount === 0
        ? '검색 결과의 좌표가 유효한 국내 위도·경도 범위에 없어 마커를 표시할 수 없습니다. 주소는 목록에서 확인할 수 있습니다.'
        : invalidCoordinateCount > 0
          ? `좌표가 없는 시설 ${missingCoordinateCount}곳과 유효하지 않은 좌표 ${invalidCoordinateCount}곳은 지도에 표시하지 않습니다. 검색 목록은 계속 이용할 수 있습니다.`
          : '좌표가 있는 화장실이 없어 지도 마커를 표시할 수 없습니다. 검색 목록은 계속 이용할 수 있습니다.'
    } else if (locatedCount > MAX_MAP_MARKERS) {
      statusMessage = `좌표가 있는 ${locatedCount}곳 중 ${MAX_MAP_MARKERS}곳의 마커를 표시합니다. 목록에서 선택한 화장실은 별도로 표시됩니다.`
    }
  }

  const hasAvailabilityState = toilets.some((toilet) => toilet.isOpenNow !== null)
  return <div className="naver-map-host" role="region" aria-label="네이버 화장실 지도">
    <div className="naver-map-canvas" ref={containerRef}/>
    <button
      className="map-center-search"
      type="button"
      disabled={!mapReady || searching}
      onClick={() => {
        const center = mapRef.current?.getCenter()
        if (!center) return
        onSearchHereRef.current({ latitude: center.lat(), longitude: center.lng() })
      }}
    >
      {searching ? '이 지역 화장실 찾는 중…' : '현 지도에서 검색'}
    </button>
    {statusMessage && <div className="naver-map-status" role="status" aria-live="polite">{statusMessage}</div>}
    <div className="naver-map-legend" aria-label="지도 마커 범례">
      {hasAvailabilityState && <><span><i className="legend-dot is-open"/>이용 가능</span><span><i className="legend-dot is-closed"/>현재 운영 종료</span></>}
      {!hasAvailabilityState && <span><i className="legend-dot is-unknown"/>운영 정보 없음</span>}
      <small>점검 상태 정보는 제공되지 않습니다.</small>
    </div>
    {loading && <div className="map-loading" role="status">네이버 지도를 불러오고 있습니다.</div>}
    {selectedId !== null && <span className="sr-only">선택한 화장실: {toilets.find((item) => item.id === selectedId)?.name ?? ''}</span>}
  </div>
}
