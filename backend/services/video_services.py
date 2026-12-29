import asyncio
from abc import ABC, abstractmethod
from typing import Dict, Set

import cv2
from aiortc import MediaStreamTrack, RTCPeerConnection, RTCSessionDescription, VideoStreamTrack
from aiortc.contrib.media import MediaRelay
from aiortc.mediastreams import MediaStreamError
from av import VideoFrame
from backend.services.detection_services import detection_service

# 카메라 정보(Camera)와 저장소는 JSON 파일 기반 camera_repository 를 그대로 사용합니다.
from backend.services.camera_repository import (
    Camera,
    camera_repository,
)
from backend.units.error_handler import (
    CameraNotFoundException,
    StreamDisconnectedException,
    VideoReadException,
)

# 카메라 종류에 따라 영상 프레임을 읽는 서비스입니다. 
# USB 웹캠, RTSP/HTTP 카메라, WebRTC 브라우저/휴대폰 카메라를 지원합니다.
class CameraSource(ABC):
    """카메라 종류와 관계없이 영상 프레임을 읽기 위한 공통 인터페이스입니다."""

    @abstractmethod
    async def read(self) -> VideoFrame:
        raise NotImplementedError

    @abstractmethod
    def close(self) -> None:
        raise NotImplementedError


class OpenCVCameraSource(CameraSource):
    def __init__(self, source: int | str):
        self.capture = cv2.VideoCapture(source)
        if not self.capture.isOpened():
            self.capture.release()
            raise CameraNotFoundException()

    async def read(self) -> VideoFrame:
        ret, frame = await asyncio.to_thread(self.capture.read)
        if not ret:
            raise VideoReadException()

        return VideoFrame.from_ndarray(frame, format="bgr24")

    def close(self) -> None:
        if self.capture.isOpened():
            self.capture.release()


class LocalCameraSource(OpenCVCameraSource):
    """서버에 연결된 USB 웹캠을 사용합니다."""

    def __init__(self, camera_index: int = 0):
        super().__init__(camera_index)


class NetworkCameraSource(OpenCVCameraSource):
    """RTSP 또는 HTTP 카메라 주소를 사용합니다."""

    def __init__(self, camera_url: str):
        super().__init__(camera_url)


class WebRTCSource(CameraSource):
    """브라우저 또는 휴대폰이 WebRTC로 보낸 카메라 트랙을 사용합니다."""

    def __init__(self, track: MediaStreamTrack):
        self.track = track

    async def read(self) -> VideoFrame:
        try:
            frame = await self.track.recv()
        except MediaStreamError as exc:
            raise StreamDisconnectedException() from exc

        if not isinstance(frame, VideoFrame):
            raise VideoReadException("수신한 WebRTC 트랙이 영상 트랙이 아닙니다.")

        return frame

    def close(self) -> None:
        self.track.stop()


class CameraVideoTrack(VideoStreamTrack):
    """CameraSource의 프레임을 WebRTC 송출 트랙으로 변환합니다."""

    def __init__(self, source: CameraSource, camera_id: str):
        super().__init__()
        self.source = source
        self.camera_id = camera_id
        self.frame_id = 0

    async def recv(self) -> VideoFrame:
        pts, time_base = await self.next_timestamp()
        frame = await self.source.read()
        detection_service.submit(self.camera_id, self.frame_id, frame)
        self.frame_id += 1
        frame.pts = pts
        frame.time_base = time_base
        return frame

    def stop(self) -> None:
        self.source.close()
        super().stop()


class VideoService:
    def __init__(self):
        self.peer_connections: Set[RTCPeerConnection] = set()
        self.sources: Dict[RTCPeerConnection, CameraSource] = {}
        self.incoming_sources: Dict[RTCPeerConnection, Set[WebRTCSource]] = {}
        self.incoming_tasks: Set[asyncio.Task[None]] = set()
        # 연결된 peer connection 이 사용하는 카메라 id (종료 시 상태 갱신용)
        self.connection_cameras: Dict[RTCPeerConnection, str] = {}
        self.relay = MediaRelay()

    async def create_answer(
        self,
        offer: RTCSessionDescription,
        camera: Camera,
    ) -> RTCSessionDescription:
        peer_connection = RTCPeerConnection()
        self.peer_connections.add(peer_connection)
        # 연결이 끊길 때 카메라 상태를 갱신할 수 있도록 카메라 id 를 기억해 둡니다.
        self.connection_cameras[peer_connection] = camera.id

        @peer_connection.on("connectionstatechange")
        async def on_connectionstatechange() -> None:
            if peer_connection.connectionState in {
                "failed",
                "closed",
                "disconnected",
            }:
                await self.close_connection(peer_connection)

        @peer_connection.on("track")
        def on_track(track: MediaStreamTrack) -> None:
            camera_type = camera.type
            camera_index = camera.camera_index
            camera_url = camera.camera_url
            if camera_type != "webrtc" or track.kind != "video":
                track.stop()
                return

            relayed_track = self.relay.subscribe(track)
            peer_connection.addTrack(relayed_track)

            ai_source = WebRTCSource(self.relay.subscribe(track))
            self.incoming_sources.setdefault(peer_connection, set()).add(ai_source)
            task = asyncio.create_task(self._consume_for_ai(ai_source, camera.id))
            self.incoming_tasks.add(task)
            task.add_done_callback(self.incoming_tasks.discard)

        try:
            if camera.type == "local":
                source: CameraSource = LocalCameraSource(camera.camera_index)
                self.sources[peer_connection] = source
                peer_connection.addTrack(CameraVideoTrack(source, camera.id))
            elif camera.type == "network":
                if not camera.camera_url:
                    raise CameraNotFoundException("네트워크 카메라 주소가 필요합니다.")
                source = NetworkCameraSource(camera.camera_url)
                self.sources[peer_connection] = source
                peer_connection.addTrack(CameraVideoTrack(source, camera.id))

            await peer_connection.setRemoteDescription(offer)
            answer = await peer_connection.createAnswer()
            await peer_connection.setLocalDescription(answer)

            if peer_connection.localDescription is None:
                raise StreamDisconnectedException()

            # 스트림 생성 성공 -> JSON 에 카메라 상태를 "on" 으로 기록합니다.
            camera_repository.update_status(camera.id, "on")
            return peer_connection.localDescription
        except (CameraNotFoundException, VideoReadException, StreamDisconnectedException):
            await self.close_connection(peer_connection)
            # 연결 실패 -> 카메라 상태를 "error" 로 기록합니다. (close 로 인한 off 를 덮어씀)
            camera_repository.update_status(camera.id, "error")
            raise
        except (RuntimeError, ValueError) as exc:
            await self.close_connection(peer_connection)
            camera_repository.update_status(camera.id, "error")
            raise StreamDisconnectedException() from exc

    async def _consume_for_ai(self, source: WebRTCSource, camera_id: str) -> None:
        try:
            frame_id = 0
            while True:
                frame = await source.read()
                detection_service.submit(camera_id, frame_id, frame)
                frame_id += 1
        except (StreamDisconnectedException, VideoReadException):
            source.close()
    async def close_connection(self, peer_connection: RTCPeerConnection) -> None:
        source = self.sources.pop(peer_connection, None)
        if source:
            source.close()

        for incoming_source in self.incoming_sources.pop(peer_connection, set()):
            incoming_source.close()

        self.peer_connections.discard(peer_connection)

        # 연결이 끊긴 카메라의 상태를 JSON 에 "off" 로 기록합니다.
        camera_id = self.connection_cameras.pop(peer_connection, None)
        if camera_id is not None:
            camera_repository.update_status(camera_id, "off")

        await peer_connection.close()

    async def close_all(self) -> None:
        for peer_connection in list(self.peer_connections):
            await self.close_connection(peer_connection)
        for task in self.incoming_tasks:
            task.cancel()
        await asyncio.gather(*list(self.incoming_tasks), return_exceptions=True)

video_service = VideoService()
