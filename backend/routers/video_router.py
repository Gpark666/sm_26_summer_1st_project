import logging
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from aiortc import RTCSessionDescription

# 카메라 정보/저장소는 JSON 파일 기반 저장소(camera_repository)를 사용합니다.
from backend.services.camera_repository import (
    Camera,
    CameraType,
    camera_repository,
    get_camera_list_response,
)
# 실제 카메라 소스 생성과 WebRTC 협상은 video_service 가 담당합니다.
from backend.services.video_services import video_service
from backend.units.error_handler import (
    CameraNotFoundException,
    InvalidCameraRequestException,
    InvalidTokenException,
)
from backend.services.auth_services import verify_access_token


# 라우터 등록 및 태그 지정
router = APIRouter(prefix="/video", tags=["video"])
bearer_scheme = HTTPBearer(auto_error=False)
logger = logging.getLogger(__name__)


class CameraCreateRequest(BaseModel):
    """카메라 등록(API 등록 방식) 요청 본문입니다."""

    name: str = Field(min_length=1, max_length=100)
    type: Literal["local", "network"]
    camera_index: int | None = Field(default=None, ge=0)
    camera_url: str | None = Field(default=None, min_length=1)
    location: str | None = Field(default=None, max_length=100)


class WebRTCOffer(BaseModel):
    sdp: str = Field(min_length=1)
    type: Literal["offer"]


class WebRTCAnswer(BaseModel):
    status: int = 200
    message: str = "영상 연결 인증 및 협상이 완료되었습니다."
    sdp: str
    type: str


# (등록 방식 2) API 로 카메라 등록 -> JSON 파일 기록
@router.post("/cameras", status_code=201)
async def register_camera(request: CameraCreateRequest):
    """네트워크 카메라(RTSP/HTTP) 등을 JSON 파일에 등록합니다."""
    validate_camera_request(request)

    camera = camera_repository.create(
        name=request.name,
        camera_type=request.type,
        camera_index=request.camera_index,
        camera_url=request.camera_url,
        location=request.location,
    )

    return {
        "status": 201,
        "message": "카메라가 등록되었습니다.",
        "camera": {
            "id": camera.id,
            "name": camera.name,
            "type": camera.type,
            "location": camera.location,
            "status": camera.status,
        },
    }


# (목록) JSON 파일 기반 카메라 공개 목록 -> 프론트엔드 1차 전달
@router.get("/cameras")
async def list_cameras():
    """프론트엔드에 전달할 카메라 목록을 JSON 파일에서 읽어 반환합니다."""
    return get_camera_list_response()


# (등록 방식 1) 서버 로컬 카메라 탐색 -> JSON 파일 기록
@router.post("/cameras/scan")
async def scan_cameras():
    """서버에 연결된 로컬 카메라(웹캠/USB)를 탐색해 JSON 파일에 기록합니다."""
    cameras = camera_repository.scan_local_cameras()
    return {
        "status": 200,
        "message": "로컬 카메라 탐색이 완료되었습니다.",
        "cameras": camera_repository.list_for_frontend(),
        "count": len(camera_repository.list_for_frontend()),
    }


# (영상 연결) 프론트엔드 요청 종류에 따라 두 가지 흐름을 처리합니다.
#   - 서버 카메라(USB/네트워크): camera_id 로 JSON 조회 후 백엔드가 카메라와 직접 연결
#   - 휴대폰/브라우저 카메라    : camera_type=webrtc, 프론트가 보낸 WebRTC 트랙을 재송출
@router.post("/offer", response_model=WebRTCAnswer)
async def create_video_answer(
    offer: WebRTCOffer,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    camera_id: str | None = Query(
        default=None,
        description="등록된 카메라 ID (서버 USB/네트워크 카메라)",
    ),
    camera_type: CameraType | None = Query(
        default=None,
        description="휴대폰/브라우저 카메라인 경우 webrtc",
    ),
) -> WebRTCAnswer:
    # 영상 연결 전에 Bearer 토큰을 확인하여 인증된 사용자만 연결을 만들 수 있게 합니다.
    if credentials is None or credentials.scheme.lower() != "bearer":
        logger.warning("영상 연결 거부: Bearer 인증 정보 없음")
        raise InvalidTokenException()

    username = verify_access_token(credentials.credentials)

    # 요청 종류(서버 카메라 / 브라우저 카메라)에 맞는 카메라 정보를 확정합니다.
    camera = resolve_camera(camera_id, camera_type)

    logger.info(
        "영상 연결 인증 완료: username=%s, camera_id=%s, camera_type=%s",
        username,
        camera.id,
        camera.type,
    )

    remote_offer = RTCSessionDescription(
        sdp=offer.sdp,
        type=offer.type,
    )

    # 실제 카메라 소스 생성과 SDP 협상은 video_service 가 담당합니다.
    answer = await video_service.create_answer(
        remote_offer,
        camera=camera,
    )
    logger.info("영상 연결 응답 생성 완료: username=%s, camera_type=%s", username, camera.type)

    return WebRTCAnswer(
        status=200,
        message="영상 연결 인증 및 협상이 완료되었습니다.",
        sdp=answer.sdp,
        type=answer.type,
    )


def resolve_camera(camera_id: str | None, camera_type: CameraType | None) -> Camera:
    """
    프론트엔드의 요청 종류에 따라 연결할 카메라 정보를 확정합니다.

    - camera_id 가 오면  : JSON 저장소에서 해당 카메라를 찾습니다. (서버 카메라)
    - camera_type=webrtc : 프론트가 WebRTC 트랙을 보내는 별도 흐름입니다. (휴대폰/브라우저)
    """
    if camera_id:
        camera = camera_repository.get(camera_id)
        if camera is None:
            raise CameraNotFoundException("등록된 카메라가 없습니다.")
        return camera

    if camera_type == "webrtc":
        # JSON 에 저장되지 않는 임시 카메라 정보입니다. (프론트가 트랙을 직접 전송)
        return Camera(id="webrtc", name="브라우저 카메라", type="webrtc", status="on")

    raise InvalidCameraRequestException(
        "camera_id 또는 camera_type=webrtc 값이 필요합니다."
    )


# 등록 요청 검증 함수 / 카메라 종류에 따라 필요한 값이 있는지 확인 / error 400, 500 검증 차이를 두려고 작성
def validate_camera_request(request: CameraCreateRequest) -> None:
    if request.type == "local":
        if request.camera_index is None:
            raise InvalidCameraRequestException(
                "local 카메라는 camera_index가 필요합니다."
            )

        if request.camera_url is not None:
            raise InvalidCameraRequestException(
                "local 카메라는 camera_url을 사용할 수 없습니다."
            )

    elif request.type == "network":
        if not request.camera_url:
            raise InvalidCameraRequestException(
                "network 카메라는 camera_url이 필요합니다."
            )

        if request.camera_index is not None:
            raise InvalidCameraRequestException(
                "network 카메라는 camera_index를 사용할 수 없습니다."
            )
