"""
ExamGuard — Risk Engine
Aggregates all detection module signals into a composite risk score (0-100).
"""

import logging

logger = logging.getLogger("examguard.risk")


class RiskEngine:
    """Computes weighted composite risk score from all detection modules."""

    # Default weights for each detection module
    WEIGHTS = {
        "vision": 0.30,
        "audio": 0.20,
        "system": 0.20,
        "typing": 0.15,
        "ai_answer": 0.15,
    }

    # Risk level thresholds and their properties
    LEVELS = [
        {"min": 81, "level": "critical", "color": "#991b1b", "action": "flag session, notify teacher"},
        {"min": 61, "level": "high", "color": "#ef4444", "action": "alert teacher"},
        {"min": 31, "level": "medium", "color": "#f59e0b", "action": "log event"},
        {"min": 0, "level": "low", "color": "#22c55e", "action": "none"},
    ]

    def __init__(self, config: dict = None):
        self.config = config or {}
        thresholds = self.config.get("risk_thresholds", {})
        self.amber_threshold = thresholds.get("amber", 31)
        self.red_threshold = thresholds.get("red", 61)
        self.critical_threshold = thresholds.get("critical", 81)

    def compute(
        self,
        vision: dict = None,
        audio: dict = None,
        system: dict = None,
        typing: dict = None,
    ) -> dict:
        """
        Compute composite risk score.
        
        Args:
            vision:  {"score": 0-100, "flags": [...]}
            audio:   {"score": 0-100, "flags": [...]}
            system:  {"score": 0-100, "flags": [...]}
            typing:  {"score": 0-100, "flags": [...], "metadata": {"ai_score": int|None}}
        
        Returns:
            {
                "composite": float,
                "level": str,
                "color": str,
                "action": str,
                "modules": { ... per-module breakdown ... }
            }
        """
        vision = vision or {"score": 0, "flags": []}
        audio = audio or {"score": 0, "flags": []}
        system = system or {"score": 0, "flags": []}
        typing = typing or {"score": 0, "flags": [], "metadata": {}}

        # Extract AI answer score from typing module metadata
        ai_score = 0
        typing_meta = typing.get("metadata", {})
        if typing_meta.get("ai_score") is not None:
            ai_score = typing_meta["ai_score"]

        # Weighted composite
        composite = (
            self.WEIGHTS["vision"] * vision.get("score", 0)
            + self.WEIGHTS["audio"] * audio.get("score", 0)
            + self.WEIGHTS["system"] * system.get("score", 0)
            + self.WEIGHTS["typing"] * typing.get("score", 0)
            + self.WEIGHTS["ai_answer"] * ai_score
        )
        composite = round(min(100, max(0, composite)), 1)

        # Determine risk level
        level_info = self._get_level(composite)

        return {
            "composite": composite,
            "level": level_info["level"],
            "color": level_info["color"],
            "action": level_info["action"],
            "modules": {
                "vision": {"score": vision.get("score", 0), "flags": vision.get("flags", [])},
                "audio": {"score": audio.get("score", 0), "flags": audio.get("flags", [])},
                "system": {"score": system.get("score", 0), "flags": system.get("flags", [])},
                "typing": {"score": typing.get("score", 0), "flags": typing.get("flags", [])},
                "ai_answer": {"score": ai_score, "flags": [] if ai_score < self.config.get("ai_answer_flag_threshold", 70) else ["ai_generated"]},
            },
        }

    def _get_level(self, score: float) -> dict:
        """Get the risk level info for a given composite score."""
        if score >= self.critical_threshold:
            return self.LEVELS[0]
        elif score >= self.red_threshold:
            return self.LEVELS[1]
        elif score >= self.amber_threshold:
            return self.LEVELS[2]
        else:
            return self.LEVELS[3]

    @staticmethod
    def get_severity(score: float) -> str:
        """Map a score to a severity string for event logging."""
        if score >= 81:
            return "critical"
        elif score >= 61:
            return "high"
        elif score >= 31:
            return "medium"
        return "low"
