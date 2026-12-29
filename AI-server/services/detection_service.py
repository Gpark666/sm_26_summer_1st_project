import asyncio

from app.images import decode_image


class DetectionService:
    """Compose image decoding and model inference for one incoming frame."""

    def __init__(self, detector):
        self.detector = detector

    def health(self):
        return {"status": "ready", "model": self.detector.weights}

    async def detect(self, payload: bytes, camera_id: str, frame_id: int, captured_at=None):
        # Keep decoding and inference off the async HTTP event loop.
        def process():
            frame = decode_image(payload)
            result = self.detector.detect(frame, camera_id, frame_id)
            if captured_at is not None:
                result["capturedAt"] = captured_at.isoformat()
            return result

        return await asyncio.to_thread(process)
