"""Suggest a stable crop for the requested frame shape from local samples."""

import json
from pathlib import Path
import statistics
import sys

import cv2
import numpy as np


def crop_position(width, height, faces, ratio):
    # Cover crops one axis. Work on that axis in normalized source coordinates.
    horizontal = width / height >= ratio
    axis = 0 if horizontal else 1
    size = width if horizontal else height
    span = height * ratio / width if horizontal else width / (height * ratio)
    low = min(float(face[axis]) for face in faces) / size
    high = max(float(face[axis] + face[axis + 2]) for face in faces) / size
    if high - low > 0.8 * span:
        return None
    position = ((low + high) / 2 - span / 2) / (1 - span) if span < 1 else 0.5
    position = min(1.0, max(0.0, position))
    return (position, 0.5) if horizontal else (0.5, position)


def suggest(model, directory, aspect="9:16"):
    w, h = map(int, aspect.split(":"))
    detector = cv2.FaceDetectorYN.create(model, "", (320, 320), 0.83, 0.3, 100)
    frames = sorted(Path(directory).glob("frame-*.png"))
    crop_positions = []
    crowd = 0
    for path in frames:
        frame = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            continue
        height, width = frame.shape[:2]
        detector.setInputSize((width, height))
        _, faces = detector.detect(frame)
        if faces is None:
            continue
        # Ignore background faces much smaller than the main person. Keep
        # co-presenters in view when they fit the same window.
        largest = max(float(face[2] * face[3]) for face in faces)
        prominent = [face for face in faces if face[2] * face[3] >= 0.45 * largest]
        position = crop_position(width, height, prominent, w / h)
        if position is None:
            crowd += 1
            continue
        crop_positions.append(position)

    coverage = len(crop_positions) / max(1, len(frames))
    if crowd > len(frames) * 0.20:
        reason = f"Detected faces do not fit comfortably in one {aspect} crop."
    elif coverage < 0.70:
        reason = "Face coverage is too low for a reliable crop."
    elif any(max(axis) - min(axis) > 0.28 for axis in zip(*crop_positions)):
        reason = "The subject moves across the frame. Use full picture or adjust individual shots."
    else:
        x, y = (round(statistics.median(axis), 4) for axis in zip(*crop_positions))
        return {"fit": "cover", "x": x, "y": y,
                "confidence": round(coverage, 3), "reason": "Stable face position across samples."}
    return {"fit": "contain", "x": 0.5, "y": 0.5, "confidence": round(coverage, 3), "reason": reason}


if __name__ == "__main__":
    print(json.dumps(suggest(*sys.argv[1:])))
