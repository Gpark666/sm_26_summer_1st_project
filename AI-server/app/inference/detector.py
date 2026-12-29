import math
import threading
from datetime import datetime, timezone


class Detector:
    """One model instance; outputs use original-image pixel coordinates."""

    def __init__(self, weights="yolo11n.pt", confidence=0.25, image_size=640, device="cpu", model=None):
        if not 0 <= confidence <= 1 or image_size <= 0:
            raise ValueError("Invalid confidence or image size")
        if model is None:
            from ultralytics import YOLO
            model = YOLO(weights)
        self.model = model
        self.weights = weights
        self.confidence = confidence
        self.image_size = image_size
        self.device = device
        self.lock = threading.Lock()

    def detect(self, frame, camera_id, frame_id, received_at=None):
        height, width = frame.shape[:2]
        with self.lock:
            result = self.model.predict(
                source=frame, conf=self.confidence, imgsz=self.image_size,
                device=self.device, verbose=False,
            )[0]
            objects = []
            if result.boxes is not None:
                for row in result.boxes.data.cpu().tolist():
                    x1, y1, x2, y2, score, class_id = row[:6]
                    if not all(math.isfinite(v) for v in row[:6]):
                        continue
                    box = [max(0., min(float(width), x1)), max(0., min(float(height), y1)),
                           max(0., min(float(width), x2)), max(0., min(float(height), y2))]
                    if box[2] <= box[0] or box[3] <= box[1]:
                        continue
                    name = result.names[int(class_id)]
                    objects.append({"classId": int(class_id), "className": name,
                                    "category": "person" if name == "person" else "other",
                                    "confidence": float(score), "bbox": box})
        return {"cameraId": camera_id, "frameId": frame_id,
                "receivedAt": received_at or datetime.now(timezone.utc).isoformat(),
                "imageWidth": width, "imageHeight": height,
                "coordinateFormat": "xyxy_pixels", "modelVersion": self.weights,
                "objects": objects}
