"""
ExamGuard — Audio Detector
Voice activity detection with dual-engine approach:
  1. Silero VAD (primary, high accuracy)
  2. Energy-based VAD (fallback, always works)
"""

import time
import threading
import logging
import numpy as np
import os

logger = logging.getLogger("examguard.audio")

_vad_model = None
_vad_load_attempted = False


def _init_vad():
    """Initialize Silero VAD model with trust_repo to avoid interactive prompt."""
    global _vad_model, _vad_load_attempted
    if _vad_load_attempted:
        return _vad_model
    _vad_load_attempted = True

    try:
        import torch
        # Use trust_repo=True to skip the interactive prompt
        model, utils = torch.hub.load(
            repo_or_dir="snakers4/silero-vad",
            model="silero_vad",
            force_reload=False,
            onnx=True,
            trust_repo=True,
        )
        _vad_model = model
        logger.info("✅ Silero VAD loaded successfully")
    except TypeError:
        # Older torch version without trust_repo parameter
        try:
            import torch
            # Set the trust flag via environment
            os.environ["TORCH_HUB_TRUST_REPO"] = "1"
            model, utils = torch.hub.load(
                repo_or_dir="snakers4/silero-vad",
                model="silero_vad",
                force_reload=False,
                onnx=True,
            )
            _vad_model = model
            logger.info("✅ Silero VAD loaded (legacy path)")
        except Exception as e:
            logger.warning(f"Silero VAD not available: {e}")
            _vad_model = None
    except Exception as e:
        logger.warning(f"Silero VAD not available: {e}")
        _vad_model = None
    return _vad_model


class AudioDetector:
    """Detects voice activity, multiple speakers, and background noise."""

    SCORE_WEIGHTS = {
        "voice_detected": 50,
        "multiple_speakers": 80,
        "background_noise_spike": 20,
        "sustained_voice": 65,
        "whispering": 40,
    }

    def __init__(self, config: dict = None):
        self.config = config or {}
        self.voice_min_seconds = self.config.get("voice_detection_min_seconds", 1.5)
        self.sustained_voice_threshold = 5.0  # seconds of continuous voice

        self._running = False
        self._thread = None
        self._latest = {
            "score": 0, "flags": [],
            "metadata": {"vad_prob": 0.0, "rms_db": 0.0, "voice_active": False,
                         "voice_duration": 0.0, "engine": "none"},
        }
        self._lock = threading.Lock()

        # State
        self._voice_start = None
        self._baseline_rms = None
        self._rms_history = []
        self._energy_profiles = []
        self._voice_active = False  # exposed to vision for compound flags

    @property
    def voice_active(self) -> bool:
        """Whether voice is currently detected (for cross-module compound flags)."""
        return self._voice_active

    def start_stream(self):
        """Start background audio capture and analysis thread."""
        if self._running:
            return
        self._running = True
        self._thread = threading.Thread(target=self._audio_loop, daemon=True)
        self._thread.start()
        logger.info("Audio stream started")

    def stop_stream(self):
        """Stop audio capture."""
        self._running = False
        if self._thread:
            self._thread.join(timeout=3)
        logger.info("Audio stream stopped")

    def get_latest(self) -> dict:
        """Get the latest audio analysis result."""
        with self._lock:
            return self._latest.copy()

    def _audio_loop(self):
        """Main audio capture and analysis loop."""
        try:
            import sounddevice as sd
        except ImportError:
            logger.warning("sounddevice not available — audio detector in stub mode")
            self._stub_loop()
            return

        RATE = 16000
        CHUNK = 1536  # ~96ms at 16kHz — good for Silero VAD
        CHANNELS = 1

        try:
            dev_info = sd.query_devices(kind='input')
            logger.info(f"Audio input device: {dev_info['name']}")
        except Exception as e:
            logger.error(f"No audio input device found: {e}")
            self._stub_loop()
            return

        # Load VAD in audio thread (avoids blocking main thread)
        vad = _init_vad()
        engine = "silero" if vad is not None else "energy"
        logger.info(f"Audio VAD engine: {engine}")

        try:
            with sd.InputStream(samplerate=RATE, channels=CHANNELS,
                                dtype='float32', blocksize=CHUNK) as stream:
                while self._running:
                    try:
                        audio, overflowed = stream.read(CHUNK)
                        audio = audio.flatten()

                        flags = []
                        vad_prob = 0.0
                        now = time.time()

                        # ─── RMS energy ──────────────────────
                        rms = float(np.sqrt(np.mean(audio ** 2)))
                        rms_db = float(20 * np.log10(max(rms, 1e-10)))

                        # Baseline tracking (first 10s ≈ 160 chunks)
                        self._rms_history.append(rms_db)
                        if len(self._rms_history) <= 160:
                            self._baseline_rms = float(np.median(self._rms_history))
                        elif self._baseline_rms is not None:
                            if rms_db > self._baseline_rms + 25:
                                flags.append("background_noise_spike")

                        # ─── Voice Activity Detection ────────
                        is_voice = False

                        if vad is not None:
                            # Silero VAD (high accuracy)
                            try:
                                import torch
                                tensor = torch.from_numpy(audio)
                                vad_prob = float(vad(tensor, RATE).item())
                                is_voice = vad_prob > 0.7
                            except Exception as e:
                                logger.debug(f"Silero VAD error: {e}")
                                # Fall through to energy-based
                                is_voice = self._energy_vad(audio, rms_db)
                                engine = "energy_fallback"
                        else:
                            # Energy-based VAD (fallback)
                            is_voice = self._energy_vad(audio, rms_db)
                            if is_voice:
                                vad_prob = 0.75  # estimated

                        # ─── Voice state machine ────────────
                        self._voice_active = is_voice
                        voice_duration = 0.0

                        if is_voice:
                            if self._voice_start is None:
                                self._voice_start = now
                            voice_duration = now - self._voice_start

                            if voice_duration > self.voice_min_seconds:
                                flags.append("voice_detected")

                            if voice_duration > self.sustained_voice_threshold:
                                flags.append("sustained_voice")

                            # Whispering: voice detected but low energy
                            if vad_prob > 0.6 and rms_db < -35:
                                flags.append("whispering")

                            # Multi-speaker heuristic
                            self._track_speaker_energy(audio, RATE)
                            if self._check_multiple_speakers():
                                flags.append("multiple_speakers")
                        else:
                            if self._voice_start is not None:
                                self._voice_start = None
                            self._voice_active = False

                        # ─── Score ───────────────────────────
                        score = sum(self.SCORE_WEIGHTS.get(f, 0) for f in set(flags))
                        score = min(100, score)

                        with self._lock:
                            self._latest = {
                                "score": score,
                                "flags": list(set(flags)),
                                "metadata": {
                                    "vad_prob": round(vad_prob, 3),
                                    "rms_db": round(rms_db, 1),
                                    "voice_active": is_voice,
                                    "voice_duration": round(voice_duration, 1),
                                    "engine": engine,
                                },
                            }

                    except Exception as e:
                        logger.debug(f"Audio chunk error: {e}")
                        time.sleep(0.01)

        except Exception as e:
            logger.error(f"Audio stream error: {e}")
            self._stub_loop()

    def _energy_vad(self, audio: np.ndarray, rms_db: float) -> bool:
        """
        Energy-based voice activity detection (fallback when Silero unavailable).
        Uses spectral centroid + RMS to distinguish voice from noise.
        """
        if rms_db < -45:
            return False  # Too quiet

        # Spectral centroid — voice typically 300-3000 Hz
        fft = np.abs(np.fft.rfft(audio))
        freqs = np.fft.rfftfreq(len(audio), 1.0 / 16000)

        if np.sum(fft) < 1e-10:
            return False

        centroid = float(np.sum(freqs * fft) / np.sum(fft))

        # Voice band energy ratio
        voice_band = np.sum(fft[(freqs >= 200) & (freqs <= 3500)])
        total = np.sum(fft) + 1e-10
        voice_ratio = float(voice_band / total)

        # Voice detection: energy above threshold + centroid in voice range + high voice ratio
        is_voice = (rms_db > -35 and 200 < centroid < 3500 and voice_ratio > 0.5)
        return is_voice

    def _track_speaker_energy(self, audio: np.ndarray, rate: int):
        """Track energy profiles for multi-speaker detection."""
        fft = np.abs(np.fft.rfft(audio))
        freqs = np.fft.rfftfreq(len(audio), 1.0 / rate)

        low = float(np.mean(fft[(freqs >= 100) & (freqs < 400)]))
        mid = float(np.mean(fft[(freqs >= 400) & (freqs < 2000)]))
        high = float(np.mean(fft[(freqs >= 2000) & (freqs < 4000)]))

        # Feature vector: [low/mid ratio, mid/high ratio]
        ratio1 = mid / max(low, 1e-10)
        ratio2 = high / max(mid, 1e-10)

        self._energy_profiles.append((ratio1, ratio2, time.time()))
        if len(self._energy_profiles) > 150:
            self._energy_profiles = self._energy_profiles[-80:]

    def _check_multiple_speakers(self) -> bool:
        """Check if energy profiles suggest multiple speakers (last 5 seconds)."""
        now = time.time()
        recent = [(r1, r2) for r1, r2, t in self._energy_profiles if now - t < 5.0]
        if len(recent) < 15:
            return False

        ratios = np.array(recent)
        # High variance in both dimensions suggests different speakers
        std1 = float(np.std(ratios[:, 0]))
        std2 = float(np.std(ratios[:, 1]))
        return std1 > 1.8 and std2 > 0.5

    def _stub_loop(self):
        """Stub loop when audio is unavailable."""
        while self._running:
            with self._lock:
                self._latest = {
                    "score": 0, "flags": [],
                    "metadata": {"vad_prob": 0.0, "rms_db": -60.0,
                                 "voice_active": False, "voice_duration": 0.0,
                                 "engine": "stub"},
                }
            time.sleep(1)
