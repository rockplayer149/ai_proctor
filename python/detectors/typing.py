"""
ExamGuard — Typing Detector (Advanced)
Keystroke biometrics, paste detection, typing speed analysis,
pause-then-burst detection, and AI answer analysis.
"""

import time
import logging
import statistics
from collections import deque

logger = logging.getLogger("examguard.typing")


class TypingDetector:
    """Analyzes keystroke patterns, paste behavior, and answer text for anomalies."""

    SCORE_WEIGHTS = {
        "paste_pattern": 70,
        "suspicious_paste": 65,
        "abnormal_typing_speed": 60,
        "impossible_typing_speed": 75,
        "typing_inconsistency": 50,
        "pause_then_burst": 55,
        "no_corrections_long_text": 30,
        "copy_paste_cycle": 80,
    }

    def __init__(self, config: dict = None):
        self.config = config or {}
        self.ai_check_interval = self.config.get("ai_answer_check_interval_seconds", 30)
        self.ai_threshold = self.config.get("ai_answer_flag_threshold", 70)
        self.ollama_endpoint = self.config.get("ollama_endpoint", "http://localhost:11434")
        self.ollama_model = self.config.get("ollama_model", "llama3.2:3b")

        # Keystroke tracking
        self._key_events = deque(maxlen=500)
        self._ikd_window = deque(maxlen=50)
        self._last_keydown_ts = None
        self._char_count_history = []

        # WPM tracking
        self._word_timestamps = deque(maxlen=200)

        # Enhanced tracking
        self._total_chars_typed = 0
        self._total_backspaces = 0
        self._last_activity_ts = None
        self._pause_start = None
        self._text_length_before_pause = 0
        self._focus_lost_ts = None          # When window lost focus
        self._focus_regained_ts = None      # When window regained focus
        self._paste_after_focus = False

        # Sliding window for speed (10-second windows)
        self._keystroke_times = deque(maxlen=200)

        # AI answer detection
        self._last_ai_check = 0
        self._last_answer_text = ""
        self._ai_score = None
        self._ai_reason = None

        # Latest result
        self._latest = {
            "score": 0, "flags": [],
            "metadata": {"wpm": 0.0, "ikd_mean": 0.0, "ai_score": None, "ai_reason": None}
        }

    def record_event(self, event: dict):
        """Record a key event: { type, key, ts, textLength? }"""
        self._key_events.append(event)
        ts = event.get("ts", int(time.time() * 1000))

        if event.get("type") == "keydown":
            key = event.get("key", "")
            self._keystroke_times.append(ts)
            self._last_activity_ts = ts

            # IKD
            if self._last_keydown_ts is not None:
                ikd = ts - self._last_keydown_ts
                if 0 < ikd < 5000:
                    self._ikd_window.append(ikd)
            self._last_keydown_ts = ts

            # Word boundaries
            if key in (" ", "Enter"):
                self._word_timestamps.append(ts)

            # Track backspaces
            if key in ("Backspace", "Delete"):
                self._total_backspaces += 1
            else:
                self._total_chars_typed += 1

            # Reset pause tracking on activity
            self._pause_start = None

        elif event.get("type") == "focus_lost":
            self._focus_lost_ts = ts
        elif event.get("type") == "focus_regained":
            self._focus_regained_ts = ts

    def record_text_snapshot(self, text: str):
        """Record current answer text for paste/AI detection."""
        ts = int(time.time() * 1000)
        new_count = len(text)
        self._char_count_history.append((ts, new_count))
        self._last_answer_text = text

        if len(self._char_count_history) > 100:
            self._char_count_history = self._char_count_history[-50:]

    def analyze(self) -> dict:
        """Analyze keystroke patterns. Returns score/flags/metadata."""
        now_ms = int(time.time() * 1000)
        flags = []
        metadata = {
            "wpm": 0.0,
            "ikd_mean": 0.0,
            "total_chars": self._total_chars_typed,
            "total_backspaces": self._total_backspaces,
            "backspace_ratio": 0.0,
            "ai_score": None,
            "ai_reason": None,
        }

        # ─── IKD Analysis ────────────────────────────────
        if len(self._ikd_window) >= 10:
            ikd_list = list(self._ikd_window)
            mean_ikd = statistics.mean(ikd_list)
            std_ikd = statistics.stdev(ikd_list) if len(ikd_list) > 1 else 0
            metadata["ikd_mean"] = round(mean_ikd, 1)

            # Robotic typing (too consistent)
            if std_ikd < 15 and mean_ikd < 100:
                flags.append("typing_inconsistency")

            # Superhuman speed
            if mean_ikd < 20:
                flags.append("abnormal_typing_speed")

        # ─── Paste Detection ─────────────────────────────
        if len(self._char_count_history) >= 2:
            recent = self._char_count_history[-2:]
            ts_diff = recent[1][0] - recent[0][0]
            char_diff = recent[1][1] - recent[0][1]

            # >50 chars appearing without corresponding keystrokes
            if char_diff > 50 and ts_diff < 500:
                key_count = sum(
                    1 for e in self._key_events
                    if e.get("type") == "keydown"
                    and recent[0][0] <= e.get("ts", 0) <= recent[1][0]
                )
                if key_count < char_diff * 0.3:
                    flags.append("paste_pattern")

            # >30 chars in <200ms = definite paste
            if char_diff > 30 and ts_diff < 200:
                flags.append("suspicious_paste")

        # ─── WPM Calculation ─────────────────────────────
        window_start = now_ms - 60000
        recent_words = [t for t in self._word_timestamps if t > window_start]
        wpm = len(recent_words)
        metadata["wpm"] = float(wpm)

        if wpm > 200:
            flags.append("impossible_typing_speed")
        elif wpm > 120:
            flags.append("abnormal_typing_speed")

        # ─── Typing Speed (10s window) ───────────────────
        speed_window = now_ms - 10000
        recent_keys = [t for t in self._keystroke_times if t > speed_window]
        keys_per_sec = len(recent_keys) / 10.0
        metadata["keys_per_sec"] = round(keys_per_sec, 1)

        # >15 keys/sec sustained = probably paste
        if keys_per_sec > 15:
            flags.append("impossible_typing_speed")

        # ─── Pause-then-Burst Detection ──────────────────
        if self._last_activity_ts:
            pause_duration = (now_ms - self._last_activity_ts) / 1000
            if pause_duration > 25:
                # Currently in a long pause — track it
                if self._pause_start is None:
                    self._pause_start = self._last_activity_ts
                    if len(self._char_count_history) > 0:
                        self._text_length_before_pause = self._char_count_history[-1][1]

        # Check if burst happened after pause
        if self._pause_start and len(self._char_count_history) >= 2:
            current_len = self._char_count_history[-1][1]
            burst_chars = current_len - self._text_length_before_pause
            if burst_chars > 80:
                # Check if those chars came in quickly (within last 5s)
                burst_window = now_ms - 5000
                burst_keys = sum(1 for t in self._keystroke_times if t > burst_window)
                if burst_keys < burst_chars * 0.3:
                    flags.append("pause_then_burst")
                    self._pause_start = None

        # ─── Backspace Ratio ─────────────────────────────
        total_keys = self._total_chars_typed + self._total_backspaces
        if total_keys > 0:
            metadata["backspace_ratio"] = round(self._total_backspaces / total_keys, 3)

        # No corrections in long text (suspicious — natural typing has corrections)
        if self._total_chars_typed > 200 and self._total_backspaces == 0:
            flags.append("no_corrections_long_text")

        # ─── Copy-Paste Cycle Detection ──────────────────
        # focus_lost → focus_regained → paste within 10s = suspicious
        if (self._focus_lost_ts and self._focus_regained_ts
            and self._focus_regained_ts > self._focus_lost_ts):
            time_away = (self._focus_regained_ts - self._focus_lost_ts) / 1000
            if time_away > 2 and "paste_pattern" in flags:
                flags.append("copy_paste_cycle")
                self._focus_lost_ts = None
                self._focus_regained_ts = None

        # ─── AI Answer Detection ─────────────────────────
        if (time.time() - self._last_ai_check > self.ai_check_interval
                and len(self._last_answer_text) > 50):
            self._last_ai_check = time.time()
            ai_result = self._check_ai_generated(self._last_answer_text)
            if ai_result:
                self._ai_score = ai_result.get("score")
                self._ai_reason = ai_result.get("reason")

        metadata["ai_score"] = self._ai_score
        metadata["ai_reason"] = self._ai_reason

        # ─── Score ────────────────────────────────────────
        flags = list(set(flags))
        score = sum(self.SCORE_WEIGHTS.get(f, 0) for f in flags)
        if self._ai_score is not None and self._ai_score >= self.ai_threshold:
            score += self._ai_score
        score = min(100, score)

        self._latest = {"score": score, "flags": flags, "metadata": metadata}

        if flags:
            logger.info(f"Typing: score={score}, flags={flags}")

        return self._latest

    def _check_ai_generated(self, text: str) -> dict | None:
        """Check if text appears AI-generated."""
        try:
            import httpx
            response = httpx.post(
                f"{self.ollama_endpoint}/api/generate",
                json={
                    "model": self.ollama_model,
                    "prompt": text[:2000],
                    "system": (
                        "You are a text classifier. Given the student answer below, "
                        "rate the likelihood (0-100) it was generated by an AI rather "
                        "than a student. Consider: unnaturally structured prose, academic "
                        "phrasing beyond expected level, absence of typos, hedging language "
                        "such as 'it is worth noting', perfect bullet formatting. "
                        'Return ONLY valid JSON: {"score": N, "reason": "one sentence"}'
                    ),
                    "stream": False,
                },
                timeout=15.0,
            )
            if response.status_code == 200:
                import json
                data = response.json()
                try:
                    result = json.loads(data.get("response", "").strip())
                    if "score" in result:
                        return {"score": int(result["score"]), "reason": str(result.get("reason", ""))}
                except (json.JSONDecodeError, ValueError):
                    pass
        except Exception as e:
            logger.debug(f"Ollama unavailable: {e}")

        return self._bigram_perplexity_check(text)

    def _bigram_perplexity_check(self, text: str) -> dict:
        """Bigram perplexity heuristic for AI text detection."""
        words = text.lower().split()
        if len(words) < 10:
            return {"score": 0, "reason": "Text too short"}

        ai_markers = [
            "it is worth noting", "it's worth noting", "in conclusion",
            "furthermore", "moreover", "additionally", "in summary",
            "it is important to", "one could argue", "on the other hand",
            "this suggests that", "plays a crucial role", "it should be noted",
            "in this context", "as a result", "consequently",
        ]
        text_lower = text.lower()
        marker_count = sum(1 for m in ai_markers if m in text_lower)
        unique_ratio = len(set(words)) / len(words)

        sentences = [s.strip() for s in text.replace("!", ".").replace("?", ".").split(".") if s.strip()]
        length_std = 10
        if len(sentences) >= 3:
            lengths = [len(s.split()) for s in sentences]
            length_std = statistics.stdev(lengths) if len(lengths) > 1 else 0

        score = min(30, marker_count * 10)
        if unique_ratio < 0.5: score += 15
        if length_std < 3: score += 20
        contractions = sum(1 for w in words if "'" in w)
        if contractions == 0 and len(words) > 50: score += 10

        return {"score": min(100, score), "reason": f"Heuristic: {marker_count} AI markers, TTR={unique_ratio:.2f}"}

    def get_latest(self) -> dict:
        return self._latest
