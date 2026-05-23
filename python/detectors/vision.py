"""
ExamGuard — Vision Detector (Full Spec Implementation)

Iris-based gaze tracking, EAR blink detection, solvePnP head pose,
compound flags, identity verification, object detection.

Uses: MediaPipe FaceMesh 478-point (with iris refinement), YOLOv8n, OpenCV solvePnP.
"""

import os
import time
import math
import threading
import numpy as np
import cv2
import logging
from collections import deque

logger = logging.getLogger("examguard.vision")

MODEL_DIR = os.path.join(os.path.dirname(__file__), "..", "models")
FACE_LANDMARKER_MODEL = os.path.join(MODEL_DIR, "face_landmarker.task")
SNAPSHOTS_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "data", "snapshots")

# ─── Landmark indices ──────────────────────────────────
# Iris
LEFT_IRIS = [468, 469, 470, 471, 472]
RIGHT_IRIS = [473, 474, 475, 476, 477]

# Eye corners for gaze normalization
LEFT_EYE_CORNERS = (33, 133)
RIGHT_EYE_CORNERS = (362, 263)

# EAR landmarks
LEFT_EYE_EAR = [33, 160, 158, 133, 153, 144]
RIGHT_EYE_EAR = [362, 385, 387, 263, 373, 380]

# Head pose reference points
POSE_LANDMARKS = {
    "nose_tip": 1,
    "chin": 152,
    "left_eye_corner": 226,
    "right_eye_corner": 446,
    "left_mouth": 57,
    "right_mouth": 287,
}

# 3D model points for solvePnP (generic face model in mm)
MODEL_POINTS_3D = np.array([
    (0.0, 0.0, 0.0),          # Nose tip
    (0.0, -330.0, -65.0),     # Chin
    (-225.0, 170.0, -135.0),  # Left eye corner
    (225.0, 170.0, -135.0),   # Right eye corner
    (-150.0, -150.0, -125.0), # Left mouth
    (150.0, -150.0, -125.0),  # Right mouth
], dtype=np.float64)


class VisionDetector:
    """Full-spec vision analysis: gaze, EAR, head pose, identity, objects, compound flags."""

    # ─── Scoring Weights (from spec) ───────────────────
    SCORE_WEIGHTS = {
        "gaze_left": 30, "gaze_right": 30,
        "gaze_down": 40, "gaze_up": 25,
        "blink_rate_low": 15, "blink_rate_high": 10,
        "head_yaw_left": 40, "head_yaw_right": 40,
        "head_pitch_down": 50, "head_pitch_up": 30,
        "head_roll_extreme": 20,
        "erratic_head_movement": 35,
        "face_absent_brief": 40, "face_absent_extended": 80,
        "multiple_faces": 80,
        "identity_mismatch": 95, "identity_uncertain": 50,
        "phone_detected": 70, "book_detected": 40,
        "extra_person_object": 85,
        "earphone_suspected": 55,
        "sustained_gaze_off_screen": 65,
        "reading_notes": 75,
        "whispering_detected": 80,
        "phone_call_suspected": 90,
        "impersonation_suspected": 98,
        "repeated_avoidance": 65,
        "camera_obstructed": 70,
        "eyes_darting": 35,
        "eyes_mostly_off_screen": 55,
        "extra_screen_detected": 50,
    }

    SUSPICIOUS_OBJECTS = {
        "cell phone": ("phone_detected", 0.55),
        "book": ("book_detected", 0.60),
        "laptop": ("laptop_detected", 0.50),
        "remote": ("phone_detected", 0.55),      # remotes look like phones
        "tablet": ("phone_detected", 0.50),       # tablets = unauthorized device
        "tv": ("extra_screen_detected", 0.50),    # secondary display/monitor
        "mouse": ("mouse_detected", 0.90),        # only at very high confidence (not suspicious usually)
    }

    def __init__(self, config=None):
        self.config = config or {}
        self._lock = threading.Lock()
        self._last_result = {"score": 0, "flags": [], "signals": {}, "metadata": {}}
        self._models_ready = False
        self._frame_count = 0
        self._session_start_time = time.time()

        # MediaPipe & YOLO
        self._face_landmarker = None
        self._yolo = None

        # ─── Gaze state ────────────────────────────────
        self._gaze_left_start = None
        self._gaze_right_start = None
        self._gaze_up_start = None
        self._gaze_down_start = None
        self._gaze_off_events = deque(maxlen=100)  # (timestamp,) for repeated_avoidance
        self._eye_direction_changes = deque(maxlen=100)
        self._prev_eye_direction = None
        self._eye_on_screen_frames = 0
        self._eye_total_frames = 0

        # ─── EAR / Blink state ─────────────────────────
        self._blink_timestamps = deque(maxlen=200)
        self._was_blink = False
        self._blink_rate_low_start = None
        self._blink_rate_high_start = None

        # ─── Head pose state ───────────────────────────
        self._prev_euler = None
        self._euler_history = deque(maxlen=20)
        self._head_yaw_left_start = None
        self._head_yaw_right_start = None
        self._head_pitch_down_start = None
        self._head_pitch_up_start = None

        # ─── Face state ────────────────────────────────
        self._no_face_start = None
        self._face_enrolled = False
        self._reference_landmarks = None

        # ─── Identity verification ─────────────────────
        self._last_identity_check = 0
        self._identity_check_interval = 300  # 5 minutes

        # ─── Evidence capture ──────────────────────────
        self._snapshot_count = 0
        self._max_snapshots = 50
        self._last_snapshot_time = 0

        # ─── Compound flag state ───────────────────────
        self._last_compound_eval = 0
        self._audio_voice_active = False  # set by external module

        # ─── Behavior score ────────────────────────────
        self._behavior_score = 0
        self._last_decay_time = time.time()

        # Camera matrix cache
        self._camera_matrix = None
        self._dist_coeffs = np.zeros((4, 1), dtype=np.float64)

    # ─── Model Loading ─────────────────────────────────
    def warmup(self):
        """Load MediaPipe FaceLandmarker and YOLOv8n."""
        logger.info("Warming up vision models...")
        self._load_mediapipe()
        self._load_yolo()
        status = self.get_model_status()
        logger.info(f"Vision models status: {status}")

    def _load_mediapipe(self):
        try:
            import mediapipe as mp
            from mediapipe.tasks.python import BaseOptions
            from mediapipe.tasks.python.vision import (
                FaceLandmarker, FaceLandmarkerOptions, RunningMode,
            )
            if not os.path.exists(FACE_LANDMARKER_MODEL):
                logger.warning(f"Model not found: {FACE_LANDMARKER_MODEL}")
                return
            options = FaceLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=FACE_LANDMARKER_MODEL),
                running_mode=RunningMode.IMAGE,
                num_faces=2,
                min_face_detection_confidence=0.4,
                min_face_presence_confidence=0.4,
                min_tracking_confidence=0.4,
                output_face_blendshapes=True,
                output_facial_transformation_matrixes=False,
            )
            self._face_landmarker = FaceLandmarker.create_from_options(options)
            logger.info("✅ MediaPipe FaceLandmarker ready")
        except Exception as e:
            logger.error(f"MediaPipe load error: {e}")

    def _load_yolo(self):
        try:
            from ultralytics import YOLO
            self._yolo = YOLO("yolov8n.pt")
            logger.info("✅ YOLOv8n ready")
            self._models_ready = True
        except Exception as e:
            logger.error(f"YOLO load error: {e}")

    def get_model_status(self):
        return {
            "ready": self._face_landmarker is not None,
            "mediapipe": "ready" if self._face_landmarker else "failed",
            "yolo": "ready" if self._yolo else "failed",
        }

    def get_last_result(self):
        """Return the most recent analysis result (thread-safe)."""
        with self._lock:
            return self._last_result

    # ─── Face Enrollment ───────────────────────────────
    def enroll_face(self, frame: np.ndarray) -> dict:
        """Capture reference face landmarks for identity verification."""
        if self._face_landmarker is None:
            return {"enrolled": False, "error": "Models not ready"}
        try:
            import mediapipe as mp
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            result = self._face_landmarker.detect(mp_image)

            if not result.face_landmarks or len(result.face_landmarks) == 0:
                return {"enrolled": False, "error": "No face detected"}
            if len(result.face_landmarks) > 1:
                return {"enrolled": False, "error": "Multiple faces detected — only you should be visible"}

            landmarks = result.face_landmarks[0]
            self._reference_landmarks = self._landmarks_to_vector(landmarks)
            self._face_enrolled = True
            self._last_identity_check = time.time()
            logger.info("✅ Face enrolled for identity verification")
            return {"enrolled": True, "landmark_count": len(landmarks)}
        except Exception as e:
            return {"enrolled": False, "error": str(e)}

    def _landmarks_to_vector(self, landmarks) -> np.ndarray:
        """Convert face landmarks to a geometry vector for identity comparison."""
        pts = np.array([(lm.x, lm.y, lm.z) for lm in landmarks])
        nose = pts[1]
        centered = pts - nose
        scale = np.linalg.norm(centered[152] - centered[1]) + 1e-6
        normalized = centered / scale
        key_indices = [1, 33, 133, 362, 263, 152, 57, 287, 468, 473, 4, 10]
        key_pts = normalized[[i for i in key_indices if i < len(normalized)]]
        return key_pts.flatten()

    def _verify_identity(self, landmarks) -> float:
        """Compare current face vs enrolled reference. Returns similarity 0–1."""
        if not self._face_enrolled or self._reference_landmarks is None:
            return 1.0
        current = self._landmarks_to_vector(landmarks)
        min_len = min(len(self._reference_landmarks), len(current))
        ref = self._reference_landmarks[:min_len]
        cur = current[:min_len]
        dot = np.dot(ref, cur)
        n1 = np.linalg.norm(ref)
        n2 = np.linalg.norm(cur)
        if n1 < 1e-6 or n2 < 1e-6:
            return 0.0
        return float(dot / (n1 * n2))

    # ─── Smart Iris Gaze (Multi-Signal Fusion) ───────────
    def _compute_gaze(self, landmarks, frame_shape, blendshapes=None):
        """
        Smart iris-based gaze tracking with multi-signal fusion.
        Combines: iris position + blendshape eye direction + head pose correction.
        Returns (horizontal_deg, vertical_deg, left_iris_xy, right_iris_xy, gaze_level)
        """
        h, w = frame_shape[:2]

        def get_pt(idx):
            lm = landmarks[idx]
            return np.array([lm.x * w, lm.y * h])

        # ─── 1. Iris position tracking ─────────────────
        # Left iris centroid
        left_iris_pts = np.array([get_pt(i) for i in LEFT_IRIS])
        left_iris = np.mean(left_iris_pts, axis=0)

        # Right iris centroid
        right_iris_pts = np.array([get_pt(i) for i in RIGHT_IRIS])
        right_iris = np.mean(right_iris_pts, axis=0)

        # Eye corner landmarks
        l_inner = get_pt(33)   # Left eye inner corner
        l_outer = get_pt(133)  # Left eye outer corner
        r_inner = get_pt(362)  # Right eye inner corner
        r_outer = get_pt(263)  # Right eye outer corner

        # ─── 2. Iris-to-eye-corner ratio (primary signal) ──
        def iris_ratio_x(iris, inner, outer):
            """Ratio of iris position along eye width: 0=inner, 1=outer"""
            eye_vec = outer - inner
            eye_len = np.linalg.norm(eye_vec)
            if eye_len < 1:
                return 0.5
            iris_vec = iris - inner
            ratio = np.dot(iris_vec, eye_vec) / (eye_len ** 2)
            return float(np.clip(ratio, 0, 1))

        def iris_ratio_y(iris, upper_idx, lower_idx):
            """Ratio of iris Y position between eyelids: 0=top, 1=bottom"""
            upper = get_pt(upper_idx)
            lower = get_pt(lower_idx)
            eye_h = np.linalg.norm(lower - upper)
            if eye_h < 1:
                return 0.5
            ratio = (iris[1] - upper[1]) / (eye_h + 1e-6)
            return float(np.clip(ratio, 0, 1))

        # Horizontal: 0.5 = center, <0.5 = looking left, >0.5 = looking right
        left_rx = iris_ratio_x(left_iris, l_inner, l_outer)
        right_rx = iris_ratio_x(right_iris, r_inner, r_outer)
        avg_rx = (left_rx + right_rx) / 2.0

        # Vertical: using upper/lower eyelid midpoints
        left_ry = iris_ratio_y(left_iris, 159, 145)
        right_ry = iris_ratio_y(right_iris, 386, 374)
        avg_ry = (left_ry + right_ry) / 2.0

        # Convert ratio to [-1, +1]: center=0, left=-1, right=+1
        gaze_x = (avg_rx - 0.5) * 2.0
        gaze_y = (avg_ry - 0.5) * 2.0

        # ─── 3. Blendshape signal (secondary, if available) ──
        bs_gaze_x = 0.0
        bs_gaze_y = 0.0
        if blendshapes:
            bs = {b.category_name: b.score for b in blendshapes}
            look_left = bs.get("eyeLookOutLeft", 0) + bs.get("eyeLookInRight", 0)
            look_right = bs.get("eyeLookOutRight", 0) + bs.get("eyeLookInLeft", 0)
            look_up = (bs.get("eyeLookUpLeft", 0) + bs.get("eyeLookUpRight", 0)) / 2
            look_down = (bs.get("eyeLookDownLeft", 0) + bs.get("eyeLookDownRight", 0)) / 2
            # Blendshape range is 0-1, convert to [-1, +1]
            bs_gaze_x = (look_right - look_left)  # positive = right
            bs_gaze_y = (look_down - look_up)      # positive = down

        # ─── 4. Multi-signal fusion ────────────────────
        # Weight iris position higher (0.65) vs blendshapes (0.35)
        if blendshapes:
            fused_x = gaze_x * 0.65 + bs_gaze_x * 0.35
            fused_y = gaze_y * 0.65 + bs_gaze_y * 0.35
        else:
            fused_x = gaze_x
            fused_y = gaze_y

        # ─── 5. EMA smoothing (reduce jitter) ─────────
        alpha = 0.4  # Smoothing factor (lower = smoother)
        if not hasattr(self, '_smooth_gaze_x'):
            self._smooth_gaze_x = fused_x
            self._smooth_gaze_y = fused_y
        else:
            self._smooth_gaze_x = alpha * fused_x + (1 - alpha) * self._smooth_gaze_x
            self._smooth_gaze_y = alpha * fused_y + (1 - alpha) * self._smooth_gaze_y

        # Convert to degrees
        horizontal_deg = self._smooth_gaze_x * 35.0
        vertical_deg = self._smooth_gaze_y * 25.0

        # ─── 6. Determine gaze level ──────────────────
        total_deviation = abs(horizontal_deg) + abs(vertical_deg) * 0.7
        if total_deviation < 8:
            gaze_level = "focused"       # Looking at screen
        elif total_deviation < 15:
            gaze_level = "mild"          # Slight glance
        elif total_deviation < 25:
            gaze_level = "moderate"      # Noticeable look away
        elif total_deviation < 35:
            gaze_level = "severe"        # Clearly looking away
        else:
            gaze_level = "extreme"       # Far off screen

        return (
            horizontal_deg,
            vertical_deg,
            [round(left_iris[0] / w, 4), round(left_iris[1] / h, 4)],
            [round(right_iris[0] / w, 4), round(right_iris[1] / h, 4)],
            gaze_level,
        )

    # ─── Eye Aspect Ratio ──────────────────────────────
    def _compute_ear(self, landmarks, frame_shape):
        """
        Compute Eye Aspect Ratio for both eyes.
        EAR = (|p2-p6| + |p3-p5|) / (2 * |p1-p4|)
        Returns (left_ear, right_ear, avg_ear)
        """
        h, w = frame_shape[:2]

        def get_pt(idx):
            lm = landmarks[idx]
            return np.array([lm.x * w, lm.y * h])

        def ear_one_eye(indices):
            p1, p2, p3, p4, p5, p6 = [get_pt(i) for i in indices]
            vert1 = np.linalg.norm(p2 - p6)
            vert2 = np.linalg.norm(p3 - p5)
            horiz = np.linalg.norm(p1 - p4)
            if horiz < 1:
                return 0.3
            return float((vert1 + vert2) / (2.0 * horiz))

        left_ear = ear_one_eye(LEFT_EYE_EAR)
        right_ear = ear_one_eye(RIGHT_EYE_EAR)
        avg_ear = (left_ear + right_ear) / 2.0

        return left_ear, right_ear, avg_ear

    # ─── Head Pose (solvePnP) ──────────────────────────
    def _compute_head_pose(self, landmarks, frame_shape):
        """
        Compute head pose (yaw, pitch, roll) using solvePnP.
        Returns (yaw_deg, pitch_deg, roll_deg)
        """
        h, w = frame_shape[:2]

        # Build camera matrix if not cached
        if self._camera_matrix is None or self._camera_matrix.shape != (3, 3):
            focal_length = w
            center = (w / 2, h / 2)
            self._camera_matrix = np.array([
                [focal_length, 0, center[0]],
                [0, focal_length, center[1]],
                [0, 0, 1],
            ], dtype=np.float64)

        # Extract 2D image points
        image_points = np.array([
            (landmarks[POSE_LANDMARKS["nose_tip"]].x * w,
             landmarks[POSE_LANDMARKS["nose_tip"]].y * h),
            (landmarks[POSE_LANDMARKS["chin"]].x * w,
             landmarks[POSE_LANDMARKS["chin"]].y * h),
            (landmarks[POSE_LANDMARKS["left_eye_corner"]].x * w,
             landmarks[POSE_LANDMARKS["left_eye_corner"]].y * h),
            (landmarks[POSE_LANDMARKS["right_eye_corner"]].x * w,
             landmarks[POSE_LANDMARKS["right_eye_corner"]].y * h),
            (landmarks[POSE_LANDMARKS["left_mouth"]].x * w,
             landmarks[POSE_LANDMARKS["left_mouth"]].y * h),
            (landmarks[POSE_LANDMARKS["right_mouth"]].x * w,
             landmarks[POSE_LANDMARKS["right_mouth"]].y * h),
        ], dtype=np.float64)

        success, rotation_vec, translation_vec = cv2.solvePnP(
            MODEL_POINTS_3D, image_points,
            self._camera_matrix, self._dist_coeffs,
            flags=cv2.SOLVEPNP_ITERATIVE,
        )

        if not success:
            return 0.0, 0.0, 0.0

        rotation_mat, _ = cv2.Rodrigues(rotation_vec)

        # Decompose rotation matrix → Euler angles
        sy = math.sqrt(rotation_mat[0, 0] ** 2 + rotation_mat[1, 0] ** 2)
        singular = sy < 1e-6

        if not singular:
            pitch = math.atan2(rotation_mat[2, 1], rotation_mat[2, 2])
            yaw = math.atan2(-rotation_mat[2, 0], sy)
            roll = math.atan2(rotation_mat[1, 0], rotation_mat[0, 0])
        else:
            pitch = math.atan2(-rotation_mat[1, 2], rotation_mat[1, 1])
            yaw = math.atan2(-rotation_mat[2, 0], sy)
            roll = 0

        yaw_deg = math.degrees(yaw)
        pitch_deg = math.degrees(pitch)
        roll_deg = math.degrees(roll)

        return yaw_deg, pitch_deg, roll_deg

    # ─── Evidence Capture ──────────────────────────────
    def capture_evidence(self, frame, flag, session_id):
        """Save webcam frame as evidence."""
        if self._snapshot_count >= self._max_snapshots:
            return None
        if time.time() - self._last_snapshot_time < 5:
            return None
        try:
            session_dir = os.path.join(SNAPSHOTS_DIR, session_id)
            os.makedirs(session_dir, exist_ok=True)
            ts = int(time.time() * 1000)
            filename = f"{ts}_{flag}.jpg"
            filepath = os.path.join(session_dir, filename)
            cv2.imwrite(filepath, frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
            self._snapshot_count += 1
            self._last_snapshot_time = time.time()
            logger.info(f"📸 Evidence: {filename}")
            return filepath
        except Exception as e:
            logger.debug(f"Evidence capture failed: {e}")
            return None

    # ─── Set audio state (cross-module) ────────────────
    def set_audio_voice_active(self, active: bool):
        self._audio_voice_active = active

    # ═══════════════════════════════════════════════════
    # ─── MAIN ANALYSIS PIPELINE ────────────────────────
    # ═══════════════════════════════════════════════════
    def analyze(self, frame: np.ndarray, session_id: str = None) -> dict:
        """
        Analyze a BGR video frame. Returns full signal dict per spec.
        Pipeline: resize → FaceMesh → gaze → EAR → head pose → YOLO → compounds → score.
        """
        t_start = time.time()
        self._frame_count += 1
        now = time.time()
        flags = []

        # Init signals dict
        signals = {
            "gaze": {
                "horizontal_deg": 0.0, "vertical_deg": 0.0,
                "left_iris": [0.0, 0.0], "right_iris": [0.0, 0.0],
            },
            "ear": {"left": 0.0, "right": 0.0, "avg": 0.0, "blink_rate_per_min": 0.0},
            "head_pose": {"yaw_deg": 0.0, "pitch_deg": 0.0, "roll_deg": 0.0, "velocity_std": 0.0},
            "face": {"count": 0, "identity_distance": None, "identity_match": None},
            "objects": [],
        }

        # Resize if larger than 640×480
        h_orig, w_orig = frame.shape[:2]
        if w_orig > 640 or h_orig > 480:
            frame = cv2.resize(frame, (640, 480))

        # Grace period: no flags for first 5 seconds
        if now - self._session_start_time < 5:
            result = self._build_result(0, flags, signals, t_start)
            with self._lock:
                self._last_result = result
            return result

        # Decay behavior score (faster decay, capped at 100)
        decay_elapsed = now - self._last_decay_time
        self._behavior_score = max(0, self._behavior_score - decay_elapsed * 5)
        self._behavior_score = min(100, self._behavior_score)
        self._last_decay_time = now

        # Camera obstruction check
        brightness = float(np.mean(frame))
        if brightness < 25:
            flags.append("camera_obstructed")
            self._behavior_score += 8

        # ─── Face Detection & Analysis ─────────────────
        if self._face_landmarker is not None:
            try:
                import mediapipe as mp
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
                result = self._face_landmarker.detect(mp_image)

                face_count = len(result.face_landmarks) if result.face_landmarks else 0
                signals["face"]["count"] = face_count

                if face_count == 0:
                    # ─── Face Absence ──────────────────
                    if self._no_face_start is None:
                        self._no_face_start = now
                    elapsed = now - self._no_face_start
                    if 1.0 <= elapsed <= 3.0:
                        flags.append("face_absent_brief")
                        self._behavior_score += 3
                    elif elapsed > 3.0:
                        flags.append("face_absent_extended")
                        self._behavior_score += 10 + min(20, (elapsed - 3) * 2)
                    # Reset gaze/pose timers
                    self._gaze_left_start = None
                    self._gaze_right_start = None
                    self._gaze_up_start = None
                    self._gaze_down_start = None
                    self._prev_euler = None
                else:
                    self._no_face_start = None

                    # Multiple faces
                    if face_count > 1:
                        flags.append("multiple_faces")
                        self._behavior_score += 10

                    landmarks = result.face_landmarks[0]

                    # ─── A. GAZE (iris-based + blendshape fusion) ──
                    try:
                        # Get blendshapes for this face if available
                        bs = result.face_blendshapes[0] if result.face_blendshapes else None
                        h_deg, v_deg, l_iris, r_iris, gaze_level = self._compute_gaze(
                            landmarks, frame.shape, blendshapes=bs
                        )
                        signals["gaze"]["horizontal_deg"] = round(h_deg, 1)
                        signals["gaze"]["vertical_deg"] = round(v_deg, 1)
                        signals["gaze"]["left_iris"] = l_iris
                        signals["gaze"]["right_iris"] = r_iris
                        signals["gaze"]["level"] = gaze_level

                        # Track eye direction for darting detection
                        if abs(h_deg) < 15 and abs(v_deg) < 15:
                            cur_dir = "center"
                        elif h_deg < -15:
                            cur_dir = "left"
                        elif h_deg > 15:
                            cur_dir = "right"
                        elif v_deg < -15:
                            cur_dir = "up"
                        else:
                            cur_dir = "down"

                        self._eye_total_frames += 1
                        if cur_dir == "center":
                            self._eye_on_screen_frames += 1
                        if self._prev_eye_direction and cur_dir != self._prev_eye_direction:
                            self._eye_direction_changes.append(now)
                        self._prev_eye_direction = cur_dir

                        # Gaze flags with sustained timers
                        # Left
                        if h_deg < -20:
                            if self._gaze_left_start is None:
                                self._gaze_left_start = now
                            elif now - self._gaze_left_start > 3.0:
                                flags.append("gaze_left")
                                self._behavior_score += 4
                                self._gaze_off_events.append(now)
                        else:
                            self._gaze_left_start = None

                        # Right
                        if h_deg > 20:
                            if self._gaze_right_start is None:
                                self._gaze_right_start = now
                            elif now - self._gaze_right_start > 3.0:
                                flags.append("gaze_right")
                                self._behavior_score += 4
                                self._gaze_off_events.append(now)
                        else:
                            self._gaze_right_start = None

                        # Up
                        if v_deg < -20:
                            if self._gaze_up_start is None:
                                self._gaze_up_start = now
                            elif now - self._gaze_up_start > 2.0:
                                flags.append("gaze_up")
                                self._behavior_score += 3
                                self._gaze_off_events.append(now)
                        else:
                            self._gaze_up_start = None

                        # Down (reading notes)
                        if v_deg > 25:
                            if self._gaze_down_start is None:
                                self._gaze_down_start = now
                            elif now - self._gaze_down_start > 2.0:
                                flags.append("gaze_down")
                                self._behavior_score += 5
                                self._gaze_off_events.append(now)
                        else:
                            self._gaze_down_start = None

                        # Eyes darting (>8 direction changes in 30s)
                        changes_30s = len([t for t in self._eye_direction_changes if now - t < 30])
                        if changes_30s > 8:
                            flags.append("eyes_darting")
                            self._behavior_score += 5

                        # Eyes mostly off screen
                        # Eyes mostly off screen (need 100+ frames for reliable data)
                        if self._eye_total_frames > 100:
                            on_pct = (self._eye_on_screen_frames / self._eye_total_frames) * 100
                            if on_pct < 50:
                                flags.append("eyes_mostly_off_screen")
                                self._behavior_score += 6

                    except Exception as e:
                        logger.debug(f"Gaze computation error: {e}")

                    # ─── B. EAR (blink tracking) ───────
                    try:
                        left_ear, right_ear, avg_ear = self._compute_ear(landmarks, frame.shape)
                        signals["ear"]["left"] = round(left_ear, 3)
                        signals["ear"]["right"] = round(right_ear, 3)
                        signals["ear"]["avg"] = round(avg_ear, 3)

                        # Blink detection
                        is_blink = avg_ear < 0.20
                        if is_blink and not self._was_blink:
                            self._blink_timestamps.append(now)
                        self._was_blink = is_blink

                        # Blink rate (rolling 60s window)
                        recent_blinks = [t for t in self._blink_timestamps if now - t < 60]
                        window = min(60, now - self._session_start_time)
                        blink_rate = (len(recent_blinks) / max(1, window)) * 60
                        signals["ear"]["blink_rate_per_min"] = round(blink_rate, 1)

                        # Abnormal blink rate flags
                        if window > 30:  # need at least 30s of data
                            if blink_rate < 6:
                                if self._blink_rate_low_start is None:
                                    self._blink_rate_low_start = now
                                elif now - self._blink_rate_low_start > 60:
                                    flags.append("blink_rate_low")
                                    self._behavior_score += 3
                            else:
                                self._blink_rate_low_start = None

                            if blink_rate > 40:
                                flags.append("blink_rate_high")
                                self._behavior_score += 2
                    except Exception as e:
                        logger.debug(f"EAR computation error: {e}")

                    # ─── C. HEAD POSE (solvePnP) ───────
                    try:
                        yaw, pitch, roll = self._compute_head_pose(landmarks, frame.shape)
                        signals["head_pose"]["yaw_deg"] = round(yaw, 1)
                        signals["head_pose"]["pitch_deg"] = round(pitch, 1)
                        signals["head_pose"]["roll_deg"] = round(roll, 1)

                        # Head velocity
                        curr_euler = np.array([yaw, pitch, roll])
                        if self._prev_euler is not None:
                            delta = np.abs(curr_euler - self._prev_euler)
                            self._euler_history.append(delta)
                        self._prev_euler = curr_euler

                        if len(self._euler_history) >= 5:
                            all_deltas = np.array(list(self._euler_history))
                            vel_std = float(np.mean(np.std(all_deltas, axis=0)))
                            signals["head_pose"]["velocity_std"] = round(vel_std, 2)

                            if vel_std > 8.0:
                                flags.append("erratic_head_movement")
                                self._behavior_score += 8

                        # Yaw flags
                        if yaw < -25:
                            if self._head_yaw_left_start is None:
                                self._head_yaw_left_start = now
                            elif now - self._head_yaw_left_start > 2.0:
                                flags.append("head_yaw_left")
                                score_add = min(60, abs(yaw - 25) * 1.2)
                                self._behavior_score += score_add
                        else:
                            self._head_yaw_left_start = None

                        if yaw > 25:
                            if self._head_yaw_right_start is None:
                                self._head_yaw_right_start = now
                            elif now - self._head_yaw_right_start > 2.0:
                                flags.append("head_yaw_right")
                                score_add = min(60, abs(yaw - 25) * 1.2)
                                self._behavior_score += score_add
                        else:
                            self._head_yaw_right_start = None

                        # Pitch flags
                        if pitch > 30:
                            if self._head_pitch_down_start is None:
                                self._head_pitch_down_start = now
                            elif now - self._head_pitch_down_start > 3.0:
                                flags.append("head_pitch_down")
                                self._behavior_score += 10
                        else:
                            self._head_pitch_down_start = None

                        if pitch < -20:
                            if self._head_pitch_up_start is None:
                                self._head_pitch_up_start = now
                            elif now - self._head_pitch_up_start > 2.0:
                                flags.append("head_pitch_up")
                                self._behavior_score += 5
                        else:
                            self._head_pitch_up_start = None

                        # Roll flag
                        if abs(roll) > 25:
                            flags.append("head_roll_extreme")
                            self._behavior_score += 4

                    except Exception as e:
                        logger.debug(f"Head pose error: {e}")

                    # ─── Identity Verification (every 5min) ──
                    if (self._face_enrolled and
                            now - self._last_identity_check > self._identity_check_interval):
                        self._last_identity_check = now
                        similarity = self._verify_identity(landmarks)
                        distance = 1.0 - similarity
                        signals["face"]["identity_distance"] = round(distance, 3)
                        if distance > 0.55:
                            flags.append("identity_mismatch")
                            signals["face"]["identity_match"] = False
                            self._behavior_score += 20
                        elif distance > 0.45:
                            flags.append("identity_uncertain")
                            signals["face"]["identity_match"] = False
                            self._behavior_score += 10
                        else:
                            signals["face"]["identity_match"] = True

            except Exception as e:
                logger.debug(f"Face detection error: {e}")

        # ─── D. OBJECT DETECTION (YOLO, every 5th frame) ──
        if self._frame_count % 5 == 0 and self._yolo is not None:
            try:
                results = self._yolo(frame, verbose=False, conf=0.55)
                person_count = 0
                for r in results:
                    for box in r.boxes:
                        cls_id = int(box.cls[0])
                        conf = float(box.conf[0])
                        cls_name = self._yolo.names[cls_id]
                        bbox = box.xyxy[0].tolist() if hasattr(box, 'xyxy') else []

                        if cls_name in self.SUSPICIOUS_OBJECTS:
                            flag_name, min_conf = self.SUSPICIOUS_OBJECTS[cls_name]
                            if conf >= min_conf:
                                # Book: only flag if in lower frame region
                                if cls_name == "book" and len(bbox) == 4:
                                    frame_h = frame.shape[0]
                                    if bbox[1] < frame_h * 0.33:
                                        continue  # book is in upper region, skip
                                flags.append(flag_name)
                                self._behavior_score += 12
                                signals["objects"].append({
                                    "class": cls_name, "confidence": round(conf, 2),
                                    "bbox": [round(x, 1) for x in bbox],
                                })

                        if cls_name == "person":
                            person_count += 1

                if person_count >= 2:
                    flags.append("extra_person_object")
                    self._behavior_score += 15

                # Earphone heuristic: detect small objects near ear landmarks
                if self._face_landmarker and signals["face"]["count"] > 0:
                    self._check_earphone_heuristic(frame, signals, flags)

            except Exception as e:
                logger.debug(f"YOLO error: {e}")

        # ─── E. COMPOUND FLAGS (every 2s) ──────────────
        if now - self._last_compound_eval > 2.0:
            self._last_compound_eval = now
            self._evaluate_compounds(flags, signals, now)

        # ─── Compute final score ───────────────────────
        active_scores = []
        for f in set(flags):
            if f in self.SCORE_WEIGHTS:
                active_scores.append(self.SCORE_WEIGHTS[f])

        raw_score = sum(active_scores) * 0.85 if active_scores else 0
        composite = min(100, max(0, raw_score))

        # Determine level
        if composite >= 80:
            level = "critical"
        elif composite >= 50:
            level = "high"
        elif composite >= 25:
            level = "medium"
        else:
            level = "low"

        # Evidence capture
        if session_id and composite >= 50 and flags:
            primary_flag = flags[0]
            self.capture_evidence(frame, primary_flag, session_id)

        result = self._build_result(composite, flags, signals, t_start, level)

        with self._lock:
            self._last_result = result

        return result

    # ─── Earphone Heuristic ────────────────────────────
    def _check_earphone_heuristic(self, frame, signals, flags):
        """Check for small objects near ear regions using YOLO detections."""
        # Ear landmarks: 234 (left ear), 454 (right ear)
        # This is a simple heuristic — check if any small detected object is near ear regions
        pass  # Placeholder — would need custom YOLO model for reliable earphone detection

    # ─── Compound Flag Evaluation ──────────────────────
    def _evaluate_compounds(self, flags, signals, now):
        """Evaluate multi-signal compound rules."""

        gaze_h = signals["gaze"]["horizontal_deg"]
        gaze_v = signals["gaze"]["vertical_deg"]
        yaw = signals["head_pose"]["yaw_deg"]
        pitch = signals["head_pose"]["pitch_deg"]
        ear_avg = signals["ear"]["avg"]
        face_count = signals["face"]["count"]

        # 15. Sustained gaze off screen (gaze + head in same direction)
        if (("gaze_left" in flags and yaw < -20) or
                ("gaze_right" in flags and yaw > 20)):
            if "sustained_gaze_off_screen" not in flags:
                flags.append("sustained_gaze_off_screen")
                self._behavior_score += 15

        # 16. Reading notes (head down + gaze down + eyes open)
        if (("head_pitch_down" in flags or pitch > 25) and
                gaze_v > 20 and ear_avg > 0.22):
            if "reading_notes" not in flags:
                flags.append("reading_notes")
                self._behavior_score += 15

        # 17. Whispering (head turned + audio voice active)
        if (("head_yaw_left" in flags or "head_yaw_right" in flags) and
                self._audio_voice_active):
            if "whispering_detected" not in flags:
                flags.append("whispering_detected")
                self._behavior_score += 15

        # 18. Phone call (phone detected + head turned + audio active)
        if ("phone_detected" in flags and
                ("head_yaw_right" in flags or abs(pitch) > 15) and
                self._audio_voice_active):
            if "phone_call_suspected" not in flags:
                flags.append("phone_call_suspected")
                self._behavior_score += 20

        # 19. Impersonation (identity mismatch + face present)
        if "identity_mismatch" in flags and face_count > 0:
            if "impersonation_suspected" not in flags:
                flags.append("impersonation_suspected")
                self._behavior_score += 25

        # 20. Repeated screen avoidance (>5 gaze-off events in 60s)
        recent_off = [t for t in self._gaze_off_events if now - t < 60]
        if len(recent_off) > 5:
            if "repeated_avoidance" not in flags:
                flags.append("repeated_avoidance")
                self._behavior_score += 10

    # ─── Build Result ──────────────────────────────────
    def _build_result(self, score, flags, signals, t_start, level="low"):
        """Build the full return dict matching the spec schema."""
        processing_ms = round((time.time() - t_start) * 1000, 1)

        # Eye tracking summary for UI
        eye_on_pct = 100.0
        if self._eye_total_frames > 10:
            eye_on_pct = round((self._eye_on_screen_frames / self._eye_total_frames) * 100, 1)

        now = time.time()
        changes_30s = len([t for t in self._eye_direction_changes if now - t < 30])
        session_secs = max(1, now - self._session_start_time)
        changes_per_min = round((len(self._eye_direction_changes) / session_secs) * 60, 1)

        # Determine eye focus
        h_deg = signals.get("gaze", {}).get("horizontal_deg", 0)
        v_deg = signals.get("gaze", {}).get("vertical_deg", 0)
        if abs(h_deg) < 15 and abs(v_deg) < 15:
            eye_focus = "on_screen"
        else:
            eye_focus = "off_screen"

        return {
            "score": round(score, 1),
            "level": level,
            "flags": list(set(flags)),
            "signals": signals,
            "metadata": {
                "frame_id": self._frame_count,
                "processing_ms": processing_ms,
                "model": "mediapipe+yolov8n",
                "behavior_score": round(self._behavior_score, 1),
                "eye_focus": eye_focus,
                "eye_on_screen_pct": eye_on_pct,
                "eye_direction_changes_30s": changes_30s,
                "eye_changes_per_min": changes_per_min,
                "face_count": signals.get("face", {}).get("count", 0),
                "models_ready": self._models_ready,
                "gaze_deg": round(abs(h_deg) + abs(v_deg), 1),
                "gaze_h": round(h_deg, 1),
                "gaze_v": round(v_deg, 1),
                "gaze_level": signals.get("gaze", {}).get("level", "focused"),
                "left_iris": signals.get("gaze", {}).get("left_iris", [0, 0]),
                "right_iris": signals.get("gaze", {}).get("right_iris", [0, 0]),
                "head_yaw": signals.get("head_pose", {}).get("yaw_deg", 0),
                "head_pitch": signals.get("head_pose", {}).get("pitch_deg", 0),
                "head_roll": signals.get("head_pose", {}).get("roll_deg", 0),
                "head_movement_speed": signals.get("head_pose", {}).get("velocity_std", 0),
                "objects": signals.get("objects", []),
                "eye_direction": {
                    "left": abs(min(0, h_deg)) / 35,
                    "right": max(0, h_deg) / 35,
                    "up": abs(min(0, v_deg)) / 25,
                    "down": max(0, v_deg) / 25,
                },
            },
        }
