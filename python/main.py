"""
ExamGuard — FastAPI Sidecar
REST API for AI/ML detection, session management, and exam operations.
Binds ONLY to 127.0.0.1 for security.
"""

import os
import json
import time
import uuid
import sqlite3
import logging
import string
import random
import numpy as np
from typing import Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from detectors.vision import VisionDetector
from detectors.audio import AudioDetector
from detectors.typing import TypingDetector
from detectors.risk_engine import RiskEngine
from detectors.hand import HandDetector

# ─── Logging ─────────────────────────────────────────────
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")
logger = logging.getLogger("examguard")

# ─── Config ──────────────────────────────────────────────
CONFIG_PATH = os.environ.get("EXAMGUARD_CONFIG_PATH", os.path.join(os.path.dirname(__file__), "..", "config.json"))
DB_PATH = os.environ.get("EXAMGUARD_DB_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "examguard.db"))

def load_config() -> dict:
    try:
        with open(CONFIG_PATH, "r") as f:
            return json.load(f)
    except Exception:
        return {}

config = load_config()

# ─── Detectors ───────────────────────────────────────────
vision_detector = VisionDetector(config)
audio_detector = AudioDetector(config)
typing_detector = TypingDetector(config)
risk_engine = RiskEngine(config)
hand_detector = HandDetector()

# System event score (updated by /events endpoint)
system_score = {"score": 0, "flags": []}
active_session_id: Optional[str] = None


# ─── Database Helper ────────────────────────────────────
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


# ─── Lifespan ────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting ExamGuard sidecar...")
    # Pre-warm AI models in background thread
    import threading
    def _warm_models():
        try:
            vision_detector.warmup()
        except Exception as e:
            logger.warning(f"Vision model warm-up failed: {e}")
        try:
            hand_detector.warmup()
        except Exception as e:
            logger.warning(f"Hand detector warm-up failed: {e}")
    threading.Thread(target=_warm_models, daemon=True).start()
    # Start audio detector background thread
    try:
        audio_detector.start_stream()
    except Exception as e:
        logger.warning(f"Audio stream failed to start: {e}")
    yield
    logger.info("Shutting down sidecar...")
    audio_detector.stop_stream()


# ─── FastAPI App ─────────────────────────────────────────
app = FastAPI(title="ExamGuard Sidecar", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Models ──────────────────────────────────────────────
class EventIn(BaseModel):
    session_id: Optional[str] = None
    type: str
    severity: str = "medium"
    metadata: Optional[str] = None

class SessionStartIn(BaseModel):
    exam_id: str
    student_id: str
    exam_code: Optional[str] = None

class SessionEndIn(BaseModel):
    session_id: str

class ExamCreateIn(BaseModel):
    name: str
    subject: Optional[str] = None
    scheduled_at: Optional[int] = None
    duration_min: int = 60
    instructions: Optional[str] = None
    max_students: int = 100
    created_by: str

class ExamUpdateIn(BaseModel):
    id: str
    name: Optional[str] = None
    subject: Optional[str] = None
    scheduled_at: Optional[int] = None
    duration_min: Optional[int] = None
    instructions: Optional[str] = None
    status: Optional[str] = None


# ─── Code Generation ────────────────────────────────────
# Characters excluding O, 0, I, l for readability
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

def generate_exam_code() -> str:
    return "".join(random.choices(CODE_CHARS, k=6))


# ─── Endpoints ───────────────────────────────────────────

@app.get("/status")
def get_status():
    """Returns current composite risk score and per-module breakdown."""
    global system_score

    vision_result = vision_detector.get_last_result()
    audio_result = audio_detector.get_latest()
    typing_result = typing_detector.get_latest()

    result = risk_engine.compute(
        vision=vision_result,
        audio=audio_result,
        system=system_score,
        typing=typing_result,
    )
    result["session_id"] = active_session_id
    return result


class FrameIn(BaseModel):
    frame: str  # base64-encoded JPEG image


@app.post("/session/enroll-face")
def enroll_face(data: FrameIn):
    """Capture reference face for identity verification."""
    import base64
    import cv2
    try:
        img_bytes = base64.b64decode(data.frame.split(",")[-1])
        img_arr = np.frombuffer(img_bytes, dtype=np.uint8)
        frame = cv2.imdecode(img_arr, cv2.IMREAD_COLOR)
        if frame is None:
            return {"enrolled": False, "error": "Failed to decode frame"}
        result = vision_detector.enroll_face(frame)
        return result
    except Exception as e:
        logger.error(f"Face enrollment error: {e}")
        return {"enrolled": False, "error": str(e)}


@app.post("/detect/vision")
def detect_vision(data: FrameIn):
    """Process a webcam frame through the vision detector."""
    import base64
    import cv2

    try:
        img_bytes = base64.b64decode(data.frame.split(",")[-1])
        img_arr = np.frombuffer(img_bytes, dtype=np.uint8)
        frame = cv2.imdecode(img_arr, cv2.IMREAD_COLOR)

        if frame is None:
            return {"error": "Failed to decode frame", "score": 0, "flags": []}

        # Sync audio voice state for compound flags (whispering, phone call)
        vision_detector._audio_voice_active = audio_detector.voice_active

        result = vision_detector.analyze(frame, session_id=active_session_id)

        # Store each specific flag as a separate event
        if result["flags"] and active_session_id:
            try:
                db = get_db()
                ts = int(time.time() * 1000)
                for flag in result["flags"]:
                    severity = "critical" if result["score"] >= 80 else "high" if result["score"] >= 50 else "medium"
                    db.execute(
                        "INSERT INTO events (session_id, ts, type, severity, score, metadata) VALUES (?, ?, ?, ?, ?, ?)",
                        (active_session_id, ts, flag, severity, result["score"],
                         json.dumps({"metadata": result.get("metadata", {})})),
                    )
                db.commit()
                db.close()
            except Exception as e:
                logger.warning(f"Failed to store vision event: {e}")

        return result
    except Exception as e:
        logger.error(f"Vision detection error: {e}")
        return {"score": 0, "flags": [], "error": str(e)}


@app.post("/detect/hand")
def detect_hand(data: FrameIn):
    """Process a desk/hand camera frame for object detection."""
    import base64
    import cv2

    try:
        img_bytes = base64.b64decode(data.frame.split(",")[-1])
        img_arr = np.frombuffer(img_bytes, dtype=np.uint8)
        frame = cv2.imdecode(img_arr, cv2.IMREAD_COLOR)

        if frame is None:
            return {"objects": [], "warnings": [], "score": 0, "has_violation": False}

        result = hand_detector.analyze(frame)

        # Store warnings as events
        if result["warnings"] and active_session_id:
            try:
                db = get_db()
                ts = int(time.time() * 1000)
                for w in result["warnings"]:
                    db.execute(
                        "INSERT INTO events (session_id, ts, type, severity, score, metadata) VALUES (?, ?, ?, ?, ?, ?)",
                        (active_session_id, ts, w["type"], w["severity"], result["score"],
                         json.dumps({"message": w["message"], "confidence": w["confidence"]})),
                    )
                db.commit()
                db.close()
            except Exception as e:
                logger.warning(f"Failed to store hand event: {e}")

        return result
    except Exception as e:
        logger.error(f"Hand detection error: {e}")
        return {"objects": [], "warnings": [], "score": 0, "has_violation": False, "error": str(e)}


@app.get("/session/evidence")
def get_evidence(session_id: str):
    """Return list of evidence snapshots for a session."""
    import glob
    snapshots_dir = os.path.join(os.path.dirname(__file__), "..", "data", "snapshots", session_id)
    if not os.path.exists(snapshots_dir):
        return []
    files = sorted(glob.glob(os.path.join(snapshots_dir, "*.jpg")))
    evidence = []
    for f in files:
        basename = os.path.basename(f)
        parts = basename.replace(".jpg", "").split("_", 1)
        evidence.append({
            "path": f,
            "filename": basename,
            "ts": int(parts[0]) if parts[0].isdigit() else 0,
            "flag": parts[1] if len(parts) > 1 else "unknown",
        })
    return evidence


@app.post("/events")
def post_event(event: EventIn):
    """Log a flagged event and update system score."""
    global system_score

    sid = event.session_id or active_session_id
    ts = int(time.time() * 1000)

    # Update system score based on event type
    system_flags = list(system_score.get("flags", []))
    score_delta = 0

    event_scores = {
        "focus_lost": 40,
        "clipboard_changed": 30,
        "screen_snapshot": 0,
        "key_event": 0,
    }
    score_delta = event_scores.get(event.type, 15)

    if event.type not in ("screen_snapshot", "key_event") and event.type not in system_flags:
        system_flags.append(event.type)

    system_score = {
        "score": min(100, system_score.get("score", 0) + score_delta),
        "flags": system_flags,
    }

    # Forward key events to typing detector
    if event.type == "key_event" and event.metadata:
        try:
            key_data = json.loads(event.metadata)
            typing_detector.record_event(key_data)
        except (json.JSONDecodeError, Exception):
            pass

    # Store in DB if we have a session
    if sid:
        try:
            db = get_db()
            db.execute(
                "INSERT INTO events (session_id, ts, type, severity, score, metadata) VALUES (?, ?, ?, ?, ?, ?)",
                (sid, ts, event.type, event.severity, score_delta, event.metadata),
            )
            db.commit()
            db.close()
        except Exception as e:
            logger.warning(f"Failed to store event: {e}")

    return {"status": "ok"}


@app.post("/session/start")
def start_session(data: SessionStartIn):
    """Start a new proctoring session."""
    global active_session_id, system_score

    db = get_db()

    # Validate exam code if provided
    if data.exam_code:
        code_row = db.execute(
            "SELECT * FROM exam_codes WHERE code = ? AND active = 1", (data.exam_code.upper(),)
        ).fetchone()
        if not code_row:
            db.close()
            raise HTTPException(status_code=400, detail="Exam code not recognised or expired")
        if code_row["expires_at"] < int(time.time() * 1000):
            db.close()
            raise HTTPException(status_code=400, detail="Exam code has expired")

    # Check exam exists
    exam = db.execute("SELECT * FROM exams WHERE id = ?", (data.exam_id,)).fetchone()
    if not exam:
        db.close()
        raise HTTPException(status_code=404, detail="Exam not found")

    # Create session
    session_id = f"session-{uuid.uuid4()}"
    now = int(time.time() * 1000)

    db.execute(
        "INSERT INTO sessions (id, exam_id, student_id, started_at, status) VALUES (?, ?, ?, ?, 'active')",
        (session_id, data.exam_id, data.student_id, now),
    )
    db.commit()
    db.close()

    active_session_id = session_id
    system_score = {"score": 0, "flags": []}

    logger.info(f"Session started: {session_id}")
    return {"session_id": session_id, "started_at": now}


@app.post("/session/end")
def end_session(data: SessionEndIn):
    """End a proctoring session and compute final score."""
    global active_session_id, system_score

    db = get_db()

    session = db.execute("SELECT * FROM sessions WHERE id = ?", (data.session_id,)).fetchone()
    if not session:
        db.close()
        raise HTTPException(status_code=404, detail="Session not found")

    # Compute final score
    status_data = get_status()
    final_score = status_data["composite"]
    level = status_data["level"]

    # Count flags
    events = db.execute(
        "SELECT COUNT(*) as cnt FROM events WHERE session_id = ? AND severity IN ('high', 'critical')",
        (data.session_id,),
    ).fetchone()
    flag_count = events["cnt"] if events else 0

    # Determine final status
    final_status = "ended"
    if final_score >= 81:
        final_status = "critical"
    elif final_score >= 61:
        final_status = "flagged"

    now = int(time.time() * 1000)
    db.execute(
        "UPDATE sessions SET ended_at = ?, final_score = ?, status = ? WHERE id = ?",
        (now, final_score, final_status, data.session_id),
    )
    db.commit()
    db.close()

    if active_session_id == data.session_id:
        active_session_id = None
        system_score = {"score": 0, "flags": []}

    logger.info(f"Session ended: {data.session_id} (score: {final_score}, status: {final_status})")
    return {"final_score": final_score, "flag_count": flag_count, "level": level}


@app.get("/session/report")
def session_report(session_id: str):
    """Get full event list for a session."""
    db = get_db()
    events = db.execute(
        "SELECT * FROM events WHERE session_id = ? ORDER BY ts ASC", (session_id,)
    ).fetchall()
    db.close()
    return [dict(e) for e in events]


@app.get("/session/auto-report")
def auto_report(session_id: str):
    """Generate a comprehensive auto-report with verdict, scenarios, and evidence."""
    db = get_db()

    session = db.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
    if not session:
        db.close()
        raise HTTPException(status_code=404, detail="Session not found")

    events = db.execute(
        "SELECT * FROM events WHERE session_id = ? ORDER BY ts ASC", (session_id,)
    ).fetchall()
    events = [dict(e) for e in events]

    # Categorize flags
    flag_counts = {}
    timeline = []
    for ev in events:
        etype = ev["type"]
        flag_counts[etype] = flag_counts.get(etype, 0) + 1
        timeline.append({
            "ts": ev["ts"],
            "type": etype,
            "severity": ev["severity"],
            "score": ev.get("score", 0),
        })

    # Stats
    total_flags = len(events)
    critical_flags = sum(1 for e in events if e["severity"] in ("high", "critical"))
    duration_ms = (session["ended_at"] or int(time.time() * 1000)) - session["started_at"]
    duration_min = round(duration_ms / 60000, 1)

    # Focus stats
    focus_lost_count = flag_counts.get("focus_lost", 0)
    focus_regained_events = [e for e in events if e["type"] == "focus_regained"]
    total_away = 0.0
    if focus_regained_events:
        try:
            for e in focus_regained_events:
                meta = json.loads(e.get("metadata", "{}"))
                if "totalAway" in meta:
                    total_away = max(total_away, meta["totalAway"])
        except Exception:
            pass

    # Verdict
    final_score = session["final_score"] or 0
    if final_score >= 80:
        verdict = "CRITICAL"
        verdict_color = "#991b1b"
        verdict_text = "Strong evidence of integrity violations. Session should be reviewed and potentially invalidated."
    elif final_score >= 60:
        verdict = "FLAGGED"
        verdict_color = "#ef4444"
        verdict_text = "Significant integrity concerns detected. Manual review recommended."
    elif final_score >= 30:
        verdict = "SUSPICIOUS"
        verdict_color = "#f59e0b"
        verdict_text = "Some anomalies detected. Review flagged events for context."
    else:
        verdict = "PASS"
        verdict_color = "#22c55e"
        verdict_text = "No significant integrity issues detected."

    # Category breakdown with expanded flags
    vision_flags = {"no_face_detected", "face_gone_long", "face_absent_brief", "face_absent_extended",
                    "multiple_faces", "face_identity_mismatch", "identity_mismatch", "identity_uncertain",
                    "gaze_off_screen", "gaze_sustained_away", "gaze_left", "gaze_right", "gaze_up", "gaze_down",
                    "sustained_gaze_off_screen", "reading_notes", "repeated_avoidance",
                    "phone_detected", "book_detected", "laptop_detected",
                    "multiple_persons", "extra_person_object", "earphone_suspected",
                    "head_yaw_left", "head_yaw_right", "head_pitch_down", "head_pitch_up",
                    "head_roll_extreme", "erratic_head_movement",
                    "head_turned_left", "head_turned_right", "head_turned_up", "head_turned_down",
                    "head_excessive_movement", "looking_down_sustained",
                    "phone_check_pattern", "nervous_scanning",
                    "blink_rate_low", "blink_rate_high", "eyes_closed_long",
                    "eyes_darting", "eyes_mostly_off_screen",
                    "camera_obstructed", "vision_flag",
                    "whispering_detected", "phone_call_suspected", "impersonation_suspected",
                    "hand_phone", "hand_book", "hand_device", "hand_laptop", "hand_screen"}
    audio_flags = {"voice_detected", "sustained_voice", "whispering",
                    "multiple_speakers", "background_noise_spike"}
    system_flags = {"focus_lost", "focus_regained", "clipboard_changed", "screen_snapshot",
                    "screen_capture_attempt"}
    typing_flags = {"paste_pattern", "suspicious_paste", "abnormal_typing_speed",
                    "impossible_typing_speed", "typing_inconsistency", "pause_then_burst",
                    "no_corrections_long_text", "copy_paste_cycle"}

    categories = {
        "vision": {"label": "Visual Integrity", "icon": "👁️", "flags": [], "score": 0},
        "audio": {"label": "Audio Integrity", "icon": "🎤", "flags": [], "score": 0},
        "system": {"label": "System Events", "icon": "🖥️", "flags": [], "score": 0},
        "typing": {"label": "Input Analysis", "icon": "⌨️", "flags": [], "score": 0},
    }

    for ev in events:
        etype = ev["type"]
        entry = {"type": etype, "ts": ev["ts"], "severity": ev["severity"]}
        if etype in vision_flags:
            categories["vision"]["flags"].append(entry)
        elif etype in audio_flags:
            categories["audio"]["flags"].append(entry)
        elif etype in system_flags:
            categories["system"]["flags"].append(entry)
        elif etype in typing_flags:
            categories["typing"]["flags"].append(entry)

    # Real-world scenario descriptions
    scenarios = []
    SCENARIO_MAP = {
        "phone_detected": {"title": "Phone usage detected", "desc": "A phone or mobile device was detected in the camera frame", "severity": "high"},
        "phone_check_pattern": {"title": "Repeated downward glances", "desc": "Student repeatedly looked down (>3 times in 30s), consistent with checking a hidden device", "severity": "high"},
        "multiple_faces": {"title": "Multiple faces detected", "desc": "More than one person was visible in the camera, suggesting outside help", "severity": "critical"},
        "extra_person_object": {"title": "Extra person detected", "desc": "Object detection confirmed multiple people in the frame", "severity": "critical"},
        "identity_mismatch": {"title": "Possible impersonation", "desc": "The face detected did not match the enrolled reference, suggesting a different person", "severity": "critical"},
        "identity_uncertain": {"title": "Identity uncertain", "desc": "Face partially matches the enrolled reference — could be lighting or angle changes", "severity": "medium"},
        "impersonation_suspected": {"title": "Impersonation attempt", "desc": "Identity mismatch combined with face presence strongly suggests a different person took over", "severity": "critical"},
        "gaze_left": {"title": "Sustained leftward gaze", "desc": "Student looked left for >3s, possibly reading off-screen notes or communicating", "severity": "medium"},
        "gaze_right": {"title": "Sustained rightward gaze", "desc": "Student looked right for >3s, possibly at another device or person", "severity": "medium"},
        "gaze_down": {"title": "Sustained downward gaze", "desc": "Student looked down for >2s, possibly reading hidden notes", "severity": "high"},
        "gaze_up": {"title": "Sustained upward gaze", "desc": "Student looked up for >2s, gaze away from screen", "severity": "low"},
        "sustained_gaze_off_screen": {"title": "Sustained gaze off screen", "desc": "Both eye gaze and head were turned in the same direction, strongly indicating attention away from exam", "severity": "high"},
        "reading_notes": {"title": "Reading notes detected", "desc": "Head tilted down + eyes looking down + eyes open — consistent with reading hidden material", "severity": "high"},
        "whispering_detected": {"title": "Whispering detected", "desc": "Head turned with voice activity detected — student may be communicating with someone", "severity": "high"},
        "phone_call_suspected": {"title": "Phone call suspected", "desc": "Phone detected + head turned + voice activity — consistent with an active phone call", "severity": "critical"},
        "repeated_avoidance": {"title": "Repeated screen avoidance", "desc": "Student looked away from screen >5 times in 60s — pattern of persistent avoidance", "severity": "high"},
        "head_yaw_left": {"title": "Head turned left", "desc": "Head rotated >25° left for >2s", "severity": "medium"},
        "head_yaw_right": {"title": "Head turned right", "desc": "Head rotated >25° right for >2s", "severity": "medium"},
        "head_pitch_down": {"title": "Head looking down", "desc": "Head tilted >30° downward for >3s, possibly looking at desk/notes", "severity": "high"},
        "head_pitch_up": {"title": "Head looking up", "desc": "Head tilted >20° upward for >2s", "severity": "medium"},
        "erratic_head_movement": {"title": "Erratic head movement", "desc": "Rapid, jerky head movements detected — indicating nervousness or scanning", "severity": "high"},
        "face_absent_brief": {"title": "Face briefly absent", "desc": "Face was missing from camera for 1-3 seconds", "severity": "medium"},
        "face_absent_extended": {"title": "Face absent extended", "desc": "Face was missing from camera for >3 seconds — student may have left", "severity": "high"},
        "eyes_darting": {"title": "Eyes darting around", "desc": "Eyes changed direction >8 times in 30s — nervousness or searching for answers", "severity": "high"},
        "eyes_mostly_off_screen": {"title": "Eyes mostly off screen", "desc": "Student spent <50% of time looking at screen", "severity": "high"},
        "blink_rate_low": {"title": "Abnormally low blink rate", "desc": "<6 blinks/min for >60s — intense focus or stress", "severity": "low"},
        "blink_rate_high": {"title": "High blink rate", "desc": ">40 blinks/min — anxiety spike", "severity": "low"},
        "focus_lost": {"title": "Window/tab switching", "desc": f"Student switched away from exam {focus_lost_count} times (total {round(total_away)}s away)", "severity": "high"},
        "clipboard_changed": {"title": "Clipboard activity", "desc": "Copy/paste activity was detected", "severity": "high"},
        "paste_pattern": {"title": "Suspicious text paste", "desc": "Large text block appeared without keystrokes — copy-paste from another source", "severity": "high"},
        "copy_paste_cycle": {"title": "Copy-paste from external source", "desc": "Student switched windows then pasted text — copying answers from another app", "severity": "critical"},
        "camera_obstructed": {"title": "Camera obstruction", "desc": "Camera was blocked or covered", "severity": "high"},
        "book_detected": {"title": "Unauthorized material", "desc": "Book/written material detected on desk area", "severity": "medium"},
        "hand_phone": {"title": "Phone on desk (desk cam)", "desc": "Second camera detected a phone on the student's desk", "severity": "critical"},
        "hand_book": {"title": "Book/notes on desk (desk cam)", "desc": "Second camera detected unauthorized reading material on desk", "severity": "high"},
        "hand_device": {"title": "Device on desk (desk cam)", "desc": "Second camera detected an electronic device on the desk", "severity": "high"},
        "hand_laptop": {"title": "Secondary device (desk cam)", "desc": "Second camera detected a laptop/tablet on the desk", "severity": "high"},
    }

    for flag_type, count in flag_counts.items():
        if flag_type in SCENARIO_MAP:
            scenario = SCENARIO_MAP[flag_type].copy()
            scenario["count"] = count
            scenario["flag"] = flag_type
            scenarios.append(scenario)

    scenarios.sort(key=lambda s: {"critical": 0, "high": 1, "medium": 2, "low": 3}.get(s["severity"], 4))

    # Recommendations
    recommendations = []
    if flag_counts.get("face_identity_mismatch", 0) > 0:
        recommendations.append("🔴 Face identity mismatch detected — verify the student's identity manually")
    if flag_counts.get("multiple_faces", 0) + flag_counts.get("multiple_persons", 0) > 0:
        recommendations.append("🔴 Multiple people detected — investigate whether the student received outside help")
    if flag_counts.get("phone_detected", 0) + flag_counts.get("phone_check_pattern", 0) > 0:
        recommendations.append("🟠 Phone/device usage suspected — review evidence snapshots for confirmation")
    if focus_lost_count > 3:
        recommendations.append(f"🟠 Student switched windows {focus_lost_count} times — check for unauthorized browsing")
    if flag_counts.get("paste_pattern", 0) + flag_counts.get("copy_paste_cycle", 0) > 0:
        recommendations.append("🟠 Copy-paste activity detected — answers may be from an external source")
    if flag_counts.get("gaze_sustained_away", 0) > 2:
        recommendations.append("🟡 Repeated sustained gaze away — student may have been reading off-screen notes")
    if not recommendations:
        recommendations.append("✅ No significant concerns — session appears clean")

    # Evidence snapshots
    import glob
    snapshots_dir = os.path.join(os.path.dirname(__file__), "..", "data", "snapshots", session_id)
    evidence = []
    if os.path.exists(snapshots_dir):
        files = sorted(glob.glob(os.path.join(snapshots_dir, "*.jpg")))
        for f in files[:20]:
            basename = os.path.basename(f)
            parts = basename.replace(".jpg", "").split("_", 1)
            evidence.append({
                "filename": basename,
                "ts": int(parts[0]) if parts[0].isdigit() else 0,
                "flag": parts[1] if len(parts) > 1 else "unknown",
            })

    db.close()

    return {
        "session_id": session_id,
        "duration_min": duration_min,
        "final_score": final_score,
        "verdict": verdict,
        "verdict_color": verdict_color,
        "verdict_text": verdict_text,
        "total_flags": total_flags,
        "critical_flags": critical_flags,
        "flag_counts": flag_counts,
        "categories": {
            k: {"label": v["label"], "icon": v["icon"], "count": len(v["flags"]), "score": v["score"]}
            for k, v in categories.items()
        },
        "scenarios": scenarios,
        "recommendations": recommendations,
        "evidence": evidence,
        "system_stats": {
            "tab_switches": focus_lost_count,
            "time_away_seconds": round(total_away, 1),
        },
        "timeline": timeline[-100:],
    }


@app.get("/detect/model-status")
def model_status():
    """Returns readiness status of all AI models."""
    return {
        "vision": vision_detector.get_model_status(),
        "audio": {"ready": True},
        "typing": {"ready": True},
    }


@app.post("/exam/create")
def create_exam(data: ExamCreateIn):
    """Create a new exam and generate a join code."""
    db = get_db()
    exam_id = f"exam-{uuid.uuid4()}"
    now = int(time.time() * 1000)

    db.execute(
        "INSERT INTO exams (id, name, subject, created_by, scheduled_at, duration_min, instructions, status) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')",
        (exam_id, data.name, data.subject, data.created_by, data.scheduled_at, data.duration_min, data.instructions),
    )

    # Generate exam code
    code = generate_exam_code()
    expires_at = (data.scheduled_at or now) + (data.duration_min + 30) * 60 * 1000

    db.execute(
        "INSERT INTO exam_codes (code, exam_id, created_by, expires_at, max_students, active) "
        "VALUES (?, ?, ?, ?, ?, 1)",
        (code, exam_id, data.created_by, expires_at, data.max_students),
    )

    db.commit()
    db.close()

    logger.info(f"Exam created: {exam_id} (code: {code})")
    return {"exam_id": exam_id, "code": code}


@app.get("/exam/list")
def list_exams():
    """List all exams with their codes and student counts."""
    db = get_db()
    exams = db.execute(
        "SELECT e.*, ec.code, "
        "(SELECT COUNT(*) FROM sessions s WHERE s.exam_id = e.id) as student_count "
        "FROM exams e LEFT JOIN exam_codes ec ON ec.exam_id = e.id AND ec.active = 1 "
        "ORDER BY e.scheduled_at DESC"
    ).fetchall()
    db.close()
    return [dict(e) for e in exams]


@app.post("/exam/update")
def update_exam(data: ExamUpdateIn):
    """Update an existing exam."""
    db = get_db()
    exam = db.execute("SELECT * FROM exams WHERE id = ?", (data.id,)).fetchone()
    if not exam:
        db.close()
        raise HTTPException(status_code=404, detail="Exam not found")

    if exam["status"] in ("active", "ended"):
        db.close()
        raise HTTPException(status_code=400, detail="Cannot edit an active or ended exam")

    updates = []
    params = []
    for field in ("name", "subject", "scheduled_at", "duration_min", "instructions", "status"):
        val = getattr(data, field, None)
        if val is not None:
            updates.append(f"{field} = ?")
            params.append(val)

    if updates:
        params.append(data.id)
        db.execute(f"UPDATE exams SET {', '.join(updates)} WHERE id = ?", params)
        db.commit()

    db.close()
    return {"status": "ok"}


# ─── Run with uvicorn ────────────────────────────────────
if __name__ == "__main__":
    import uvicorn
    host = os.environ.get("EXAMGUARD_HOST", "127.0.0.1")
    port = int(os.environ.get("EXAMGUARD_PORT", "8321"))
    uvicorn.run(app, host=host, port=port)
