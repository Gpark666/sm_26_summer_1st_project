import CameraListError from '../../component/CameraListError'
import CameraSlotSelectionDialog from '../../component/CameraSlotSelectionDialog'
import MonitoringCameraTile from '../../component/MonitoringCameraTile'
import MonitoringToolbar from '../../component/MonitoringToolbar'
import { useLiveMonitoring, type LiveMonitoringPageProps } from '../../hook/useLiveMonitoring'

export default function LiveMonitoringPage(props: LiveMonitoringPageProps) {
  const { source } = props
  const {
    toolbar, rows, loading, error, updated, refresh, notice, setPicking, grid, layout,
    shown, slots, page, start, items, active, choosing, update, open, choose, pick, keyDown, blur, drag, drop, moving
  } = useLiveMonitoring(props)
  return <main className="w01">
    <MonitoringToolbar {...toolbar} />
    <p className="w01-sr" aria-live="polite">{notice}</p>
    <CameraListError error={error} hasPrevious={!!updated} className="w01-alert" onRetry={refresh} />
    {loading && !updated && <p role="status" className="w01-message">카메라 목록을 불러오는 중입니다.</p>}
    {!loading && !error && !rows.length && <p className="w01-message">조회할 수 있는 카메라가 없습니다.</p>}
    {updated && rows.length > 0 && !shown.length && <div className="w01-message">선택한 위치에 카메라가 없습니다.
      <button onClick={() => update({ location: '' })}>전체 위치 보기</button></div>}
    {shown.length > 0 && <ul ref={grid} className={'w01-grid' + (active ? ' is-moving' : '')} data-layout={layout} aria-label={'카메라 ' + page + '페이지'}>
      {items.map((item, index) => item
        ? <MonitoringCameraTile key={item.cameraId} camera={item} source={source} onOpen={open}
          moving={moving(item.cameraId, index)} onKeyDown={event => keyDown(event, item, index)} onBlur={() => blur(item)}
          dnd={{ ...drag(item, index), ...drop(index) }}
          actions={<button className="vp-action" aria-label={`‘${item.name}’ 칸에 볼 카메라 바꾸기`} title="이 칸에 볼 카메라 바꾸기"
            onClick={() => choose(index)}>⇄</button>} />
        // 빈 칸. 옮기는 중에는 놓을 수 있다고 알려 주고, 평소에는 카메라를 골라 넣을 수 있다.
        : <li key={'slot-' + (start + index)}
          className={'w01-empty' + (moving(null, index) === 'target' ? ' is-target' : '')}
          {...drop(index)}>{active ? <span aria-hidden="true">여기에 놓기</span>
            : <button className="w01-fill" aria-label={`${index + 1}번째 빈 칸에 카메라 넣기`} onClick={() => choose(index)}>+ 카메라 넣기</button>}</li>)}
    </ul>}
    {choosing && <CameraSlotSelectionDialog slot={start + choosing.index} layout={layout} slots={slots}
      onPick={pick} onClose={() => setPicking(null)} />}
  </main>
}
