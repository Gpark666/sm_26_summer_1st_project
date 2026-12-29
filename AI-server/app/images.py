"""Image decoding shared by detection use cases."""
import cv2
import numpy as np


def decode_image(payload: bytes):
    if not payload:
        raise ValueError("Expected encoded JPEG or PNG bytes")
    try:
        frame = cv2.imdecode(np.frombuffer(payload, dtype=np.uint8), cv2.IMREAD_COLOR)
    except cv2.error as exc:
        raise ValueError("Expected encoded JPEG or PNG bytes") from exc
    if frame is None:
        raise ValueError("Expected encoded JPEG or PNG bytes")
    return frame
