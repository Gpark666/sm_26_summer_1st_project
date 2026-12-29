from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import AwareDatetime

from services.detection_service import DetectionService

router = APIRouter()
MAX_BYTES = 10 * 1024 * 1024


def get_detection_service(request: Request) -> DetectionService:
    return request.app.state.detection_service


@router.get("/health")
def health(service: DetectionService = Depends(get_detection_service)):
    return service.health()


@router.post("/detect")
async def detect(
    request: Request,
    camera_id: str = Query(min_length=1, max_length=128),
    frame_id: int = Query(default=0, ge=0),
    captured_at: AwareDatetime | None = Query(default=None),
    service: DetectionService = Depends(get_detection_service),
):
    """Stream server submits JPEG/PNG; response contains original-frame boxes."""
    payload = bytearray()
    async for chunk in request.stream():
        payload.extend(chunk)
        if len(payload) > MAX_BYTES:
            raise HTTPException(413, "Image exceeds 10 MiB")
    try:
        return await service.detect(bytes(payload), camera_id, frame_id, captured_at)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
