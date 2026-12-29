from pathlib import Path
import cv2
import numpy as np
root = Path(__file__).resolve().parents[1]
p = root / "front-end/build/test-video.avi"
p.parent.mkdir(parents=True, exist_ok=True)
w = cv2.VideoWriter(str(p), cv2.VideoWriter_fourcc(*"MJPG"), 10, (160, 120))
for i in range(600):
    frame = np.zeros((120, 160, 3), dtype=np.uint8)
    frame[:, :, i % 3] = 100 + i % 150
    cv2.putText(frame, "TEST " + str(i), (5, 60), cv2.FONT_HERSHEY_SIMPLEX, .5, (255, 255, 255), 1)
    w.write(frame)
w.release()
