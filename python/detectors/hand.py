"""
ExamGuard — Hand/Desk Camera Detector

Monitors a second camera pointed at the student's desk/hands.
Uses YOLOv8n to detect unauthorized objects with persistence tracking.
Smart detection: tracks objects across frames, requires multi-frame confirmation
before warning, and detects "holding phone" vs "phone on desk" patterns.
"""

import time
import logging
import numpy as np
import cv2
from collections import deque

logger = logging.getLogger("examguard.hand")


# Objects suspicious when found on desk / in hands
HAND_OBJECTS = {
    "cell phone": {"flag": "hand_phone", "score": 85, "severity": "critical",
                   "warning": "📱 Phone detected on desk!"},
    "book": {"flag": "hand_book", "score": 50, "severity": "high",
             "warning": "📖 Unauthorized book/notes on desk!"},
    "remote": {"flag": "hand_device", "score": 60, "severity": "high",
               "warning": "📟 Electronic device detected!"},
    "mouse": {"flag": None, "score": 0, "severity": None, "warning": None},
    "keyboard": {"flag": None, "score": 0, "severity": None, "warning": None},
    "laptop": {"flag": "hand_laptop", "score": 70, "severity": "high",
               "warning": "💻 Secondary device detected!"},
    "tv": {"flag": "hand_screen", "score": 55, "severity": "high",
           "warning": "🖥️ Secondary screen detected!"},
    "tablet": {"flag": "hand_phone", "score": 75, "severity": "critical",
               "warning": "📱 Tablet detected on desk!"},
    "scissors": {"flag": None, "score": 0, "severity": None, "warning": None},
    "cup": {"flag": None, "score": 0, "severity": None, "warning": None},
    "bottle": {"flag": None, "score": 0, "severity": None, "warning": None},
}

MIN_CONFIDENCE = 0.50


class HandDetector:
    """Smart desk/hand camera detector with persistence tracking."""

    def __init__(self):
        self._yolo = None
        self._frame_count = 0
        self._ready = False

        # Persistence tracking: flag → deque of (timestamp, confidence)
        self._detection_history = {}
        # Require N detections in M seconds to confirm
        self._confirm_frames = 3        # need 3 detections
        self._confirm_window = 6.0      # within 6 seconds

        # Warning cooldowns
        self._last_warnings = {}
        self._warning_cooldown = 8

        # Person tracking for "person near phone" heuristic
        self._person_bboxes = []

    def warmup(self):
        """Load YOLOv8n model."""
        try:
            from ultralytics import YOLO
            self._yolo = YOLO("yolov8n.pt")
            self._ready = True
            logger.info("✅ Hand detector YOLOv8n ready")
        except Exception as e:
            logger.error(f"Hand detector YOLO load failed: {e}")

    def is_ready(self):
        return self._ready

    def analyze(self, frame: np.ndarray) -> dict:
        """
        Smart desk/hand camera frame analysis.
        Returns:
        {
            "objects": [...],
            "warnings": [...],
            "score": float,
            "has_violation": bool,
            "confirmed_objects": [...],  # objects confirmed across multiple frames
        }
        """
        self._frame_count += 1
        now = time.time()

        if self._yolo is None:
            return {"objects": [], "warnings": [], "score": 0,
                    "has_violation": False, "confirmed_objects": []}

        # Resize
        h, w = frame.shape[:2]
        if w > 640:
            scale = 640 / w
            frame = cv2.resize(frame, (640, int(h * scale)))

        detected = []
        warnings = []
        total_score = 0
        confirmed = []
        self._person_bboxes = []

        try:
            results = self._yolo(frame, verbose=False, conf=MIN_CONFIDENCE)

            for r in results:
                for box in r.boxes:
                    cls_id = int(box.cls[0])
                    conf = float(box.conf[0])
                    cls_name = self._yolo.names[cls_id]
                    bbox = box.xyxy[0].tolist() if hasattr(box, 'xyxy') else []

                    # Track persons for proximity analysis
                    if cls_name == "person":
                        self._person_bboxes.append(bbox)
                        continue

                    obj_entry = {
                        "class": cls_name,
                        "confidence": round(conf, 2),
                        "bbox": [round(x, 1) for x in bbox],
                    }
                    detected.append(obj_entry)

                    # Check if suspicious
                    if cls_name in HAND_OBJECTS:
                        obj_info = HAND_OBJECTS[cls_name]
                        if obj_info["flag"] is None:
                            continue  # allowed object

                        flag = obj_info["flag"]
                        obj_entry["flag"] = flag
                        obj_entry["severity"] = obj_info["severity"]

                        # ─── Persistence tracking ───────────
                        if flag not in self._detection_history:
                            self._detection_history[flag] = deque(maxlen=30)
                        self._detection_history[flag].append((now, conf))

                        # Count recent detections
                        recent = [(t, c) for t, c in self._detection_history[flag]
                                  if now - t < self._confirm_window]
                        is_confirmed = len(recent) >= self._confirm_frames

                        obj_entry["confirmed"] = is_confirmed
                        obj_entry["detection_count"] = len(recent)

                        if is_confirmed:
                            avg_conf = sum(c for _, c in recent) / len(recent)
                            confirmed.append({
                                "flag": flag,
                                "class": cls_name,
                                "avg_confidence": round(avg_conf, 2),
                                "detections": len(recent),
                            })

                            total_score = max(total_score, obj_info["score"])

                            # ─── Smart warning with cooldown ──
                            last = self._last_warnings.get(flag, 0)
                            if now - last > self._warning_cooldown:
                                self._last_warnings[flag] = now

                                # Determine if person is near the object (holding it)
                                proximity = self._check_person_proximity(bbox)
                                warning_msg = obj_info["warning"]
                                if proximity == "holding":
                                    warning_msg = warning_msg.replace("on desk", "in hand")
                                    warning_msg = warning_msg.replace("detected", "being held")

                                warnings.append({
                                    "type": flag,
                                    "message": warning_msg,
                                    "severity": obj_info["severity"],
                                    "confidence": round(avg_conf, 2),
                                    "proximity": proximity,
                                    "ts": int(now * 1000),
                                })

        except Exception as e:
            logger.debug(f"Hand detection error: {e}")

        # Log significant detections
        if confirmed:
            logger.info(f"🖐️ Desk cam frame #{self._frame_count}: "
                        f"confirmed={[c['flag'] for c in confirmed]}, "
                        f"score={total_score}")

        return {
            "objects": detected,
            "warnings": warnings,
            "score": total_score,
            "has_violation": total_score > 0,
            "confirmed_objects": confirmed,
        }

    def _check_person_proximity(self, obj_bbox) -> str:
        """Check if any person bbox overlaps/is near the object bbox."""
        if not self._person_bboxes or len(obj_bbox) < 4:
            return "unknown"

        ox1, oy1, ox2, oy2 = obj_bbox
        obj_cx = (ox1 + ox2) / 2
        obj_cy = (oy1 + oy2) / 2

        for pbbox in self._person_bboxes:
            if len(pbbox) < 4:
                continue
            px1, py1, px2, py2 = pbbox

            # Check if object center is inside or very close to person bbox
            margin = max(px2 - px1, py2 - py1) * 0.15
            if (px1 - margin <= obj_cx <= px2 + margin and
                    py1 - margin <= obj_cy <= py2 + margin):
                # Object overlaps person → likely holding it
                return "holding"

        return "on_desk"


# Singleton
hand_detector = HandDetector()
