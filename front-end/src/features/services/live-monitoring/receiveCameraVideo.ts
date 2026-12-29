import { serverPaths } from '../server/cameraServerConfig'
import { bearerHeaders, serverRequest } from '../server/serverRequest'

const iceGatheringPollMs = 50

export async function receiveVideo(id: string, token: string, video: HTMLVideoElement,
  signal: AbortSignal, onFrame: () => void, onError: (message: string) => void) {
  signal.throwIfAborted()
  let peer: RTCPeerConnection | undefined
  signal.addEventListener('abort', () => {
    video.onloadeddata = null
    if (peer) {
      peer.ontrack = null
      peer.onconnectionstatechange = null
      peer.close()
    }
    video.srcObject = null
  }, { once: true })
  const pc = new RTCPeerConnection({ iceServers: [] })
  signal.throwIfAborted()
  peer = pc
  pc.addTransceiver('video', { direction: 'recvonly' })
  video.onloadeddata = () => {
    if (signal.aborted || !video.videoWidth) return
    onFrame()
  }
  pc.ontrack = event => { video.srcObject = new MediaStream([event.track]) }
  pc.onconnectionstatechange = () => {
    if (['failed','disconnected'].includes(pc.connectionState)) onError('영상 연결이 끊어졌습니다. 다시 연결하세요.')
  }
  await pc.setLocalDescription(await pc.createOffer())
  while (pc.iceGatheringState !== 'complete') {
    signal.throwIfAborted()
    await new Promise(resolve => setTimeout(resolve, iceGatheringPollMs))
  }
  const answer = await serverRequest(serverPaths.offer + '?camera_id=' + encodeURIComponent(id), {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...bearerHeaders(token) },
    body: JSON.stringify(pc.localDescription),
  })
  signal.throwIfAborted()
  await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
}
