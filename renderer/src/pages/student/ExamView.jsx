import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useDetection } from '../../hooks/useDetection';
import { useSession } from '../../hooks/useSession';
import CameraFeed from '../../components/CameraFeed';

const FLAG_LABELS = {
  no_face_detected: { icon: '⚠️', label: 'No face detected', severity: 'high' },
  face_gone_long: { icon: '🚫', label: 'Face absent too long', severity: 'critical' },
  multiple_faces: { icon: '🚨', label: 'Multiple faces', severity: 'critical' },
  face_identity_mismatch: { icon: '🎭', label: 'Identity mismatch', severity: 'critical' },
  gaze_off_screen: { icon: '👀', label: 'Looking away', severity: 'medium' },
  gaze_sustained_away: { icon: '🔴', label: 'Sustained gaze away', severity: 'high' },
  phone_detected: { icon: '📱', label: 'Phone detected', severity: 'high' },
  book_detected: { icon: '📖', label: 'Unauthorized material', severity: 'medium' },
  laptop_detected: { icon: '💻', label: 'Secondary device', severity: 'high' },
  multiple_persons: { icon: '👥', label: 'Multiple people', severity: 'critical' },
  head_turned_left: { icon: '↩️', label: 'Head turned left', severity: 'medium' },
  head_turned_right: { icon: '↪️', label: 'Head turned right', severity: 'medium' },
  head_turned_up: { icon: '⬆️', label: 'Head turned up', severity: 'medium' },
  head_turned_down: { icon: '⬇️', label: 'Head turned down', severity: 'low' },
  head_excessive_movement: { icon: '🔄', label: 'Excessive head movement', severity: 'high' },
  camera_obstructed: { icon: '🖐️', label: 'Camera obstructed', severity: 'high' },
  eyes_closed_long: { icon: '😴', label: 'Eyes closed too long', severity: 'medium' },
  eyes_darting: { icon: '👁️‍🗨️', label: 'Eyes darting around', severity: 'high' },
  eyes_mostly_off_screen: { icon: '🚨', label: 'Eyes mostly off screen', severity: 'high' },
  looking_down_sustained: { icon: '📝', label: 'Looking down sustained', severity: 'high' },
  phone_check_pattern: { icon: '📱', label: 'Phone check pattern', severity: 'high' },
  nervous_scanning: { icon: '😰', label: 'Nervous scanning', severity: 'high' },
  voice_detected: { icon: '🎤', label: 'Voice activity', severity: 'medium' },
  multiple_speakers: { icon: '🗣️', label: 'Multiple speakers', severity: 'high' },
  background_noise_spike: { icon: '🔊', label: 'Background noise', severity: 'low' },
  focus_lost: { icon: '🪟', label: 'Window focus lost', severity: 'high' },
  clipboard_changed: { icon: '📋', label: 'Clipboard activity', severity: 'high' },
  paste_pattern: { icon: '📋', label: 'Suspicious paste', severity: 'high' },
  copy_paste_cycle: { icon: '🔁', label: 'Copy-paste from outside', severity: 'critical' },
  vision_flag: { icon: '👁️', label: 'Vision anomaly', severity: 'medium' },
  // Compound flags
  sustained_gaze_off_screen: { icon: '🔴', label: 'Sustained gaze off screen', severity: 'high' },
  reading_notes: { icon: '📖', label: 'Reading notes detected', severity: 'high' },
  whispering_detected: { icon: '🤫', label: 'Whispering detected', severity: 'high' },
  phone_call_suspected: { icon: '📞', label: 'Phone call suspected', severity: 'critical' },
  impersonation_suspected: { icon: '🎭', label: 'Impersonation attempt!', severity: 'critical' },
  repeated_avoidance: { icon: '🔄', label: 'Repeated screen avoidance', severity: 'high' },
  // Head pose flags
  head_yaw_left: { icon: '↩️', label: 'Head turned left', severity: 'medium' },
  head_yaw_right: { icon: '↪️', label: 'Head turned right', severity: 'medium' },
  head_pitch_down: { icon: '⬇️', label: 'Head looking down', severity: 'high' },
  head_pitch_up: { icon: '⬆️', label: 'Head looking up', severity: 'medium' },
  head_roll_extreme: { icon: '🔄', label: 'Head tilted', severity: 'low' },
  erratic_head_movement: { icon: '🔄', label: 'Erratic head movement', severity: 'high' },
  // Gaze flags
  gaze_left: { icon: '⬅️', label: 'Gaze left sustained', severity: 'medium' },
  gaze_right: { icon: '➡️', label: 'Gaze right sustained', severity: 'medium' },
  gaze_up: { icon: '⬆️', label: 'Gaze up', severity: 'low' },
  gaze_down: { icon: '⬇️', label: 'Gaze down (notes?)', severity: 'high' },
  // Blink
  blink_rate_low: { icon: '😶', label: 'Low blink rate', severity: 'low' },
  blink_rate_high: { icon: '😰', label: 'High blink rate (stress)', severity: 'low' },
  // Face
  face_absent_brief: { icon: '⚠️', label: 'Face briefly absent', severity: 'medium' },
  face_absent_extended: { icon: '🚫', label: 'Face absent extended!', severity: 'high' },
  extra_person_object: { icon: '👥', label: 'Extra person detected', severity: 'critical' },
  identity_mismatch: { icon: '🎭', label: 'Identity mismatch!', severity: 'critical' },
  identity_uncertain: { icon: '❓', label: 'Identity uncertain', severity: 'medium' },
  // Hand camera
  hand_phone: { icon: '📱', label: 'Phone on desk!', severity: 'critical' },
  hand_book: { icon: '📖', label: 'Book/notes on desk!', severity: 'high' },
  hand_device: { icon: '📟', label: 'Device on desk!', severity: 'high' },
  hand_laptop: { icon: '💻', label: 'Secondary device!', severity: 'high' },
  hand_screen: { icon: '🖥️', label: 'Secondary screen!', severity: 'high' },
  // Audio
  voice_detected: { icon: '🎤', label: 'Voice detected', severity: 'high' },
  sustained_voice: { icon: '🗣️', label: 'Sustained voice!', severity: 'critical' },
  whispering: { icon: '🤫', label: 'Whispering detected', severity: 'high' },
  multiple_speakers: { icon: '👥', label: 'Multiple speakers!', severity: 'critical' },
  background_noise_spike: { icon: '🔊', label: 'Background noise', severity: 'medium' },
};

const RISK_COLORS = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444', critical: '#991b1b' };

function getRiskColor(score) {
  if (score >= 81) return RISK_COLORS.critical;
  if (score >= 61) return RISK_COLORS.high;
  if (score >= 31) return RISK_COLORS.medium;
  return RISK_COLORS.low;
}

export default function ExamView() {
  const { user } = useAuth();
  const { status } = useDetection(1500, true);
  const { session, startSession, endSession } = useSession();

  const [timeLeft, setTimeLeft] = useState(3600);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [stream, setStream] = useState(null);
  const [visionResult, setVisionResult] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [modelsReady, setModelsReady] = useState(false);
  const [autoReport, setAutoReport] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  // Second camera
  const [handStream, setHandStream] = useState(null);
  const [handResult, setHandResult] = useState(null);
  const [hasSecondCam, setHasSecondCam] = useState(false);
  // Warnings
  const [warnings, setWarnings] = useState([]);
  const [warningFlash, setWarningFlash] = useState(false);
  const timerRef = useRef(null);
  const videoRef = useRef(null);
  const handVideoRef = useRef(null);
  const frameLoopRef = useRef(null);
  const handLoopRef = useRef(null);

  // Request camera/mic
  useEffect(() => {
    async function initMedia() {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        setStream(s);
        setCameraReady(true);
      } catch { setCameraError(true); }
    }
    initMedia();
    return () => { if (stream) stream.getTracks().forEach(t => t.stop()); };
  }, []);

  // Detect & init second camera
  useEffect(() => {
    async function initSecondCam() {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cameras = devices.filter(d => d.kind === 'videoinput');
        if (cameras.length >= 2) {
          const secondCamId = cameras[1].deviceId;
          const s = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: secondCamId }, width: 320, height: 240 },
          });
          setHandStream(s);
          setHasSecondCam(true);
        }
      } catch (err) {
        console.log('No second camera available:', err.message);
      }
    }
    if (cameraReady) initSecondCam();
    return () => { if (handStream) handStream.getTracks().forEach(t => t.stop()); };
  }, [cameraReady]);

  // Check model readiness
  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch('http://127.0.0.1:8321/detect/model-status');
        const data = await res.json();
        setModelsReady(data?.vision?.ready || false);
      } catch {}
    };
    check();
    const timer = setInterval(check, 3000);
    return () => clearInterval(timer);
  }, []);

  // Start session + lockdown
  useEffect(() => {
    if (cameraReady && user?.examId && !session) {
      startSession({ examId: user.examId, studentId: user.id })
        .then(res => { if (res?.session_id) setSessionId(res.session_id); })
        .catch(() => {});
      // Activate lockdown
      if (window.electronAPI?.startLockdown) {
        window.electronAPI.startLockdown().catch(() => {});
      }
    }
    return () => {
      // Deactivate lockdown on unmount
      if (window.electronAPI?.stopLockdown) {
        window.electronAPI.stopLockdown().catch(() => {});
      }
    };
  }, [cameraReady, user?.examId]);

  // Timer
  useEffect(() => {
    if (!cameraReady || submitted) return;
    timerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) { handleSubmit(); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [cameraReady, submitted]);

  // ─── Frame Capture & AI Detection Loop ───────────────
  useEffect(() => {
    if (!cameraReady || !stream || submitted) return;

    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;

    const captureAndSend = async () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.6);

      try {
        const res = await fetch('http://127.0.0.1:8321/detect/vision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ frame: dataUrl }),
        });
        const result = await res.json();
        setVisionResult(result);

        if (result.flags && result.flags.length > 0) {
          const newAlerts = result.flags.map(flag => ({
            id: Date.now() + Math.random(),
            flag,
            ts: Date.now(),
            ...FLAG_LABELS[flag] || { icon: '⚡', label: flag, severity: 'low' },
          }));
          setAlerts(prev => [...newAlerts, ...prev].slice(0, 15));
        }
      } catch {}
    };

    // Every 1.2 seconds
    frameLoopRef.current = setInterval(captureAndSend, 1200);
    return () => { if (frameLoopRef.current) clearInterval(frameLoopRef.current); };
  }, [cameraReady, stream, submitted]);

  // ─── Hand Camera Detection Loop ─────────────────────
  useEffect(() => {
    if (!hasSecondCam || !handStream || submitted) return;

    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;

    const captureHand = async () => {
      const video = handVideoRef.current;
      if (!video || video.readyState < 2) return;

      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.6);

      try {
        const res = await fetch('http://127.0.0.1:8321/detect/hand', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ frame: dataUrl }),
        });
        const result = await res.json();
        setHandResult(result);

        // Show warnings
        if (result.warnings && result.warnings.length > 0) {
          const newWarnings = result.warnings.map(w => ({
            id: Date.now() + Math.random(),
            ...w,
            ts: Date.now(),
          }));
          setWarnings(prev => [...newWarnings, ...prev].slice(0, 10));
          // Flash screen
          setWarningFlash(true);
          setTimeout(() => setWarningFlash(false), 1500);
          // Also add to alerts
          const alertEntries = result.warnings.map(w => ({
            id: Date.now() + Math.random(),
            flag: w.type,
            ts: Date.now(),
            ...FLAG_LABELS[w.type] || { icon: '⚠️', label: w.message, severity: w.severity },
          }));
          setAlerts(prev => [...alertEntries, ...prev].slice(0, 15));
        }
      } catch {}
    };

    handLoopRef.current = setInterval(captureHand, 2000);
    return () => { if (handLoopRef.current) clearInterval(handLoopRef.current); };
  }, [hasSecondCam, handStream, submitted]);

  // Visibility change
  useEffect(() => {
    const handler = () => {
      if (document.hidden && window.electronAPI) {
        window.electronAPI.sendSystemEvent({ type: 'focus_lost', severity: 'high' });
        setAlerts(prev => [{ id: Date.now(), flag: 'focus_lost', ts: Date.now(), ...FLAG_LABELS.focus_lost }, ...prev].slice(0, 15));
      }
    };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);

  // Disable right-click + keyboard shortcuts
  useEffect(() => {
    const ctx = (e) => e.preventDefault();
    const keys = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'a', 'x'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (window.electronAPI) {
          window.electronAPI.sendSystemEvent({ type: 'clipboard_changed', severity: 'high' });
        }
        setAlerts(prev => [{ id: Date.now(), flag: 'clipboard_changed', ts: Date.now(), ...FLAG_LABELS.clipboard_changed }, ...prev].slice(0, 15));
      }
    };
    document.addEventListener('contextmenu', ctx);
    document.addEventListener('keydown', keys);
    return () => { document.removeEventListener('contextmenu', ctx); document.removeEventListener('keydown', keys); };
  }, []);

  const handleSubmit = useCallback(async () => {
    setSubmitted(true);
    clearInterval(timerRef.current);
    if (frameLoopRef.current) clearInterval(frameLoopRef.current);
    try {
      await endSession();
      // Fetch auto-report
      const sid = sessionId || session?.session_id;
      if (sid) {
        try {
          const res = await fetch(`http://127.0.0.1:8321/session/auto-report?session_id=${sid}`);
          const report = await res.json();
          setAutoReport(report);
        } catch {}
      }
    } catch {}
    if (stream) stream.getTracks().forEach(t => t.stop());
  }, [endSession, stream, sessionId, session]);

  const formatTime = (s) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  // ─── Camera Error ──────────────────
  if (cameraError) {
    return (
      <div className="modal-backdrop">
        <div className="modal" style={{ textAlign: 'center' }}>
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--color-risk-high)" strokeWidth="1.5" style={{ margin: '0 auto 16px' }}>
            <path d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z"/>
          </svg>
          <h3 style={{ marginBottom: 8 }}>Camera & Microphone Required</h3>
          <p className="text-secondary text-sm" style={{ marginBottom: 20 }}>
            Camera and microphone access is required. Please allow access and reload.
          </p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    );
  }

  // ─── Auto-Report Screen ──────────────────
  if (submitted && autoReport) {
    const verdictStyles = {
      PASS: { bg: 'rgba(34,197,94,0.08)', border: '#22c55e', icon: '✅' },
      SUSPICIOUS: { bg: 'rgba(245,158,11,0.08)', border: '#f59e0b', icon: '⚠️' },
      FLAGGED: { bg: 'rgba(153,27,27,0.08)', border: '#991b1b', icon: '🚨' },
    };
    const vs = verdictStyles[autoReport.verdict] || verdictStyles.PASS;

    return (
      <div style={{ minHeight: '100vh', background: 'var(--color-bg-primary)', padding: '40px', overflow: 'auto' }}>
        <div className="animate-fadeInUp" style={{ maxWidth: 720, margin: '0 auto' }}>
          {/* Header */}
          <div style={{ textAlign: 'center', marginBottom: 32 }}>
            <div style={{ fontSize: 48, marginBottom: 8 }}>{vs.icon}</div>
            <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 4 }}>Session Report</h1>
            <p className="text-muted">AI-Generated Integrity Assessment</p>
          </div>

          {/* Verdict Card */}
          <div className="card" style={{
            padding: 24, marginBottom: 20, textAlign: 'center',
            background: vs.bg, border: `2px solid ${vs.border}`,
          }}>
            <div style={{ fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: autoReport.verdict_color, marginBottom: 8 }}>
              VERDICT
            </div>
            <div style={{ fontSize: 36, fontWeight: 800, color: autoReport.verdict_color, marginBottom: 8 }}>
              {autoReport.verdict}
            </div>
            <p style={{ fontSize: 14, color: 'var(--color-text-secondary)', maxWidth: 480, margin: '0 auto' }}>
              {autoReport.verdict_text}
            </p>
          </div>

          {/* Stats Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
            {[
              { label: 'Risk Score', value: Math.round(autoReport.final_score), color: getRiskColor(autoReport.final_score), suffix: '/100' },
              { label: 'Duration', value: autoReport.duration_min, color: 'var(--color-text-primary)', suffix: ' min' },
              { label: 'Total Flags', value: autoReport.total_flags, color: autoReport.total_flags > 0 ? '#f59e0b' : '#22c55e' },
              { label: 'Critical', value: autoReport.critical_flags, color: autoReport.critical_flags > 0 ? '#ef4444' : '#22c55e' },
            ].map((stat, i) => (
              <div key={i} className="card" style={{ padding: 16, textAlign: 'center' }}>
                <div className="text-muted text-xs" style={{ marginBottom: 4 }}>{stat.label}</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: stat.color }}>
                  {stat.value}{stat.suffix && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--color-text-muted)' }}>{stat.suffix}</span>}
                </div>
              </div>
            ))}
          </div>

          {/* Category Breakdown */}
          <div className="card" style={{ padding: 20, marginBottom: 20 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Detection Breakdown</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {Object.entries(autoReport.categories || {}).map(([key, cat]) => (
                <div key={key} style={{
                  padding: 14, borderRadius: 'var(--radius-md)',
                  background: cat.count > 0 ? 'rgba(239,68,68,0.05)' : 'rgba(34,197,94,0.05)',
                  border: `1px solid ${cat.count > 0 ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)'}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span style={{ fontSize: 18 }}>{cat.icon}</span>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{cat.label}</span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: cat.count > 0 ? '#ef4444' : '#22c55e' }}>
                    {cat.count} <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--color-text-muted)' }}>flags</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Flag Details */}
          {autoReport.flag_counts && Object.keys(autoReport.flag_counts).length > 0 && (
            <div className="card" style={{ padding: 20, marginBottom: 20 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Flag Details</h3>
              {Object.entries(autoReport.flag_counts).map(([flag, count]) => {
                const info = FLAG_LABELS[flag] || { icon: '⚡', label: flag };
                return (
                  <div key={flag} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                    background: 'var(--color-bg-tertiary)', marginBottom: 4,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>{info.icon}</span>
                      <span style={{ fontSize: 13 }}>{info.label}</span>
                    </div>
                    <span style={{ fontWeight: 700, fontSize: 14, color: count > 3 ? '#ef4444' : '#f59e0b' }}>
                      ×{count}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Timeline */}
          {autoReport.timeline && autoReport.timeline.length > 0 && (
            <div className="card" style={{ padding: 20 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Event Timeline</h3>
              <div style={{ maxHeight: 300, overflow: 'auto' }}>
                {autoReport.timeline.map((ev, i) => {
                  const info = FLAG_LABELS[ev.type] || { icon: '⚡', label: ev.type };
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0',
                      borderBottom: i < autoReport.timeline.length - 1 ? '1px solid var(--color-border)' : 'none',
                    }}>
                      <span className="text-xs text-muted" style={{ width: 70, fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                        {new Date(ev.ts).toLocaleTimeString()}
                      </span>
                      <span style={{
                        width: 6, height: 6, borderRadius: '50%', flexShrink: 0,
                        background: RISK_COLORS[ev.severity] || '#666',
                      }} />
                      <span style={{ fontSize: 13 }}>{info.icon} {info.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ─── Simple Submitted (no report) ──────────
  if (submitted) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-bg-primary)', flexDirection: 'column', gap: 16 }}>
        <div className="spinner" style={{ width: 40, height: 40 }} />
        <h2 style={{ fontSize: 20, fontWeight: 700 }}>Generating report...</h2>
        <p className="text-muted">Analyzing session data</p>
      </div>
    );
  }

  // ─── Main Exam View ──────────────────
  return (
    <div style={{ display: 'flex', height: '100vh', background: 'var(--color-bg-primary)', overflow: 'hidden', position: 'relative' }}>
      {/* Warning Flash Overlay */}
      {warningFlash && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(239,68,68,0.15)', pointerEvents: 'none',
          animation: 'warningPulse 1.5s ease-out',
        }} />
      )}
      {/* Floating Warning Toast */}
      {warnings.length > 0 && warnings[0].ts > Date.now() - 5000 && (
        <div style={{
          position: 'fixed', top: 20, left: '50%', transform: 'translateX(-50%)',
          zIndex: 9998, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center',
        }}>
          {warnings.filter(w => w.ts > Date.now() - 5000).slice(0, 3).map((w, i) => (
            <div key={w.id} style={{
              padding: '10px 24px', borderRadius: 12,
              background: w.severity === 'critical' ? 'rgba(153,27,27,0.95)' : 'rgba(239,68,68,0.9)',
              color: '#fff', fontSize: 14, fontWeight: 700,
              boxShadow: '0 4px 20px rgba(239,68,68,0.4)',
              animation: 'fadeInDown 0.3s ease-out',
              display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <span style={{ fontSize: 20 }}>⚠️</span>
              {w.message}
            </div>
          ))}
        </div>
      )}
      {/* Left: Exam Content (68%) */}
      <div style={{ flex: '0 0 68%', display: 'flex', flexDirection: 'column', borderRight: '1px solid var(--color-border)' }}>
        {/* Header */}
        <div style={{
          padding: '12px 20px', borderBottom: '1px solid var(--color-border)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700 }}>Exam Session</h2>
            <span className="text-muted text-xs">AI proctoring active • All activity monitored</span>
          </div>
          <div style={{
            fontSize: 26, fontWeight: 700, fontFamily: 'var(--font-mono)',
            color: timeLeft < 300 ? '#ef4444' : timeLeft < 600 ? '#f59e0b' : 'var(--color-text-primary)',
            transition: 'color 0.3s',
          }}>
            {formatTime(timeLeft)}
          </div>
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflow: 'auto', padding: 20, userSelect: 'none' }}>
          <div className="card" style={{ minHeight: 180, marginBottom: 16 }}>
            <h3 style={{ marginBottom: 12, fontWeight: 600 }}>Question Area</h3>
            <p className="text-secondary">Exam content will be displayed here. Questions can be loaded from PDF or displayed as text.</p>
          </div>
          <textarea className="form-input" placeholder="Type your answer here..."
            style={{ minHeight: 220, resize: 'vertical', fontSize: 15 }}
            onKeyDown={(e) => {
              if (window.electronAPI) {
                window.electronAPI.sendKeyEvent({ type: 'keydown', key: e.key, ts: Date.now() });
              }
            }}
          />
        </div>

        {/* Footer */}
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--color-border)', display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn btn-primary" onClick={() => setShowConfirm(true)} style={{ padding: '10px 32px' }}>
            Submit Exam
          </button>
        </div>
      </div>

      {/* Right: AI Monitoring Panel (32%) */}
      <div style={{ flex: '0 0 32%', display: 'flex', flexDirection: 'column', padding: 12, gap: 10, overflow: 'auto' }}>
        {/* Camera Feed */}
        {stream && (
          <div style={{ borderRadius: 'var(--radius-md)', overflow: 'hidden', position: 'relative', flexShrink: 0 }}>
            <CameraFeed stream={stream} videoRef={videoRef} />
            {/* Face count badge */}
            <div style={{
              position: 'absolute', top: 6, left: 6, display: 'flex', gap: 4,
            }}>
              <span style={{
                background: 'rgba(0,0,0,0.7)', color: '#fff', padding: '2px 8px',
                borderRadius: 10, fontSize: 10, fontWeight: 600,
              }}>
                {visionResult?.metadata?.face_count === 0 ? '❌ No face' :
                 visionResult?.metadata?.face_count === 1 ? '✅ 1 face' :
                 visionResult?.metadata?.face_count > 1 ? `⚠️ ${visionResult.metadata.face_count} faces` :
                 '⏳ Loading...'}
              </span>
              {/* Gaze Level Badge */}
              {visionResult?.metadata?.gaze_level && visionResult.metadata.gaze_level !== 'focused' && (
                <span style={{
                  background: visionResult.metadata.gaze_level === 'extreme' ? 'rgba(153,27,27,0.95)' :
                    visionResult.metadata.gaze_level === 'severe' ? 'rgba(239,68,68,0.9)' :
                    visionResult.metadata.gaze_level === 'moderate' ? 'rgba(245,158,11,0.9)' :
                    'rgba(100,116,139,0.8)',
                  color: '#fff', padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 600,
                }}>
                  👀 {visionResult.metadata.gaze_level} {visionResult.metadata.gaze_deg ? `${Math.round(visionResult.metadata.gaze_deg)}°` : ''}
                </span>
              )}
              {/* Audio status badge */}
              {status?.modules?.audio?.flags?.includes('voice_detected') && (
                <span style={{
                  background: 'rgba(239,68,68,0.9)', color: '#fff',
                  padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 600,
                  animation: 'pulse 1s infinite',
                }}>
                  🎤 Voice
                </span>
              )}
            </div>
            {/* Risk score overlay */}
            <div style={{
              position: 'absolute', top: 6, right: 6,
              background: getRiskColor(status.composite), color: '#fff',
              padding: '2px 10px', borderRadius: 10, fontSize: 11, fontWeight: 700,
            }}>
              {Math.round(status.composite)}%
            </div>
            {/* Head pose overlay */}
            {visionResult?.metadata?.head_yaw !== undefined && (
              <div style={{ position: 'absolute', bottom: 50, right: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {Math.abs(visionResult.metadata.head_yaw) > 15 && (
                  <span style={{ background: 'rgba(239,68,68,0.85)', color: '#fff', padding: '1px 6px', borderRadius: 8, fontSize: 9, fontWeight: 600 }}>
                    🔄 Yaw {Math.round(visionResult.metadata.head_yaw)}°
                  </span>
                )}
                {Math.abs(visionResult.metadata.head_pitch) > 15 && (
                  <span style={{ background: 'rgba(245,158,11,0.85)', color: '#fff', padding: '1px 6px', borderRadius: 8, fontSize: 9, fontWeight: 600 }}>
                    ↕️ Pitch {Math.round(visionResult.metadata.head_pitch)}°
                  </span>
                )}
                {visionResult.metadata.head_movement_speed > 12 && (
                  <span style={{ background: 'rgba(153,27,27,0.85)', color: '#fff', padding: '1px 6px', borderRadius: 8, fontSize: 9, fontWeight: 600 }}>
                    ⚡ Fast movement
                  </span>
                )}
              </div>
            )}
            {/* Objects detected overlay */}
            {visionResult?.metadata?.objects?.length > 0 && (
              <div style={{ position: 'absolute', bottom: 28, left: 6, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {visionResult.metadata.objects.filter(o => o.name !== 'person').map((obj, i) => (
                  <span key={i} style={{
                    background: 'rgba(239,68,68,0.9)', color: '#fff',
                    padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 600,
                  }}>
                    {obj.name} ({Math.round(obj.confidence * 100)}%)
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Behavior Score Bar */}
        {visionResult?.metadata?.behavior_score > 0 && (
          <div className="card" style={{ padding: 8, background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.15)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span className="text-xs" style={{ fontWeight: 600 }}>🧠 Behavior Score</span>
              <span className="text-xs" style={{ fontWeight: 700, color: getRiskColor(visionResult.metadata.behavior_score) }}>
                {Math.round(visionResult.metadata.behavior_score)}
              </span>
            </div>
            <div style={{ height: 4, background: 'var(--color-border)', borderRadius: 2, overflow: 'hidden' }}>
              <div style={{
                width: `${Math.min(100, visionResult.metadata.behavior_score)}%`, height: '100%', borderRadius: 2,
                background: getRiskColor(visionResult.metadata.behavior_score), transition: 'width 0.4s',
              }} />
            </div>
          </div>
        )}

        {/* Eye Tracking Panel */}
        {visionResult?.metadata?.eye_focus && (
          <div className="card" style={{ padding: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span className="text-xs" style={{ fontWeight: 700 }}>👁️ Eye Tracking</span>
              <span className="text-xs" style={{
                padding: '1px 8px', borderRadius: 8, fontWeight: 700, fontSize: 10,
                background: visionResult.metadata.eye_focus === 'on_screen' ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
                color: visionResult.metadata.eye_focus === 'on_screen' ? '#22c55e' : '#ef4444',
              }}>
                {visionResult.metadata.eye_focus === 'on_screen' ? '✅ On Screen' : '❌ Off Screen'}
              </span>
            </div>
            {/* Screen Focus % */}
            <div style={{ marginBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <span className="text-xs text-muted">Screen Focus</span>
                <span className="text-xs" style={{
                  fontWeight: 700,
                  color: (visionResult.metadata.eye_on_screen_pct ?? 100) >= 70 ? '#22c55e' :
                         (visionResult.metadata.eye_on_screen_pct ?? 100) >= 50 ? '#f59e0b' : '#ef4444',
                }}>{Math.round(visionResult.metadata.eye_on_screen_pct ?? 100)}%</span>
              </div>
              <div style={{ height: 4, background: 'var(--color-border)', borderRadius: 2, overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.min(100, visionResult.metadata.eye_on_screen_pct ?? 100)}%`, height: '100%', borderRadius: 2,
                  background: (visionResult.metadata.eye_on_screen_pct ?? 100) >= 70 ? '#22c55e' :
                             (visionResult.metadata.eye_on_screen_pct ?? 100) >= 50 ? '#f59e0b' : '#ef4444',
                  transition: 'width 0.5s ease',
                }} />
              </div>
            </div>
            {/* Eye movement stats */}
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{
                flex: 1, padding: '4px 8px', borderRadius: 6, background: 'var(--color-bg-tertiary)',
                textAlign: 'center',
              }}>
                <div className="text-xs text-muted" style={{ fontSize: 9 }}>Dir Changes/30s</div>
                <div className="text-xs" style={{
                  fontWeight: 800, fontSize: 14,
                  color: (visionResult.metadata.eye_direction_changes_30s ?? 0) > 8 ? '#ef4444' :
                         (visionResult.metadata.eye_direction_changes_30s ?? 0) > 4 ? '#f59e0b' : '#22c55e',
                }}>{visionResult.metadata.eye_direction_changes_30s ?? 0}</div>
              </div>
              <div style={{
                flex: 1, padding: '4px 8px', borderRadius: 6, background: 'var(--color-bg-tertiary)',
                textAlign: 'center',
              }}>
                <div className="text-xs text-muted" style={{ fontSize: 9 }}>Moves/min</div>
                <div className="text-xs" style={{
                  fontWeight: 800, fontSize: 14,
                  color: (visionResult.metadata.eye_changes_per_min ?? 0) > 20 ? '#ef4444' :
                         (visionResult.metadata.eye_changes_per_min ?? 0) > 10 ? '#f59e0b' : '#22c55e',
                }}>{Math.round(visionResult.metadata.eye_changes_per_min ?? 0)}</div>
              </div>
              <div style={{
                flex: 1, padding: '4px 8px', borderRadius: 6, background: 'var(--color-bg-tertiary)',
                textAlign: 'center',
              }}>
                <div className="text-xs text-muted" style={{ fontSize: 9 }}>Looking</div>
                <div style={{ fontSize: 16 }}>
                  {(() => {
                    const d = visionResult.metadata.eye_direction || {};
                    const max = Math.max(d.left || 0, d.right || 0, d.up || 0, d.down || 0);
                    if (max < 0.25) return '🎯';
                    if ((d.left || 0) >= max) return '⬅️';
                    if ((d.right || 0) >= max) return '➡️';
                    if ((d.up || 0) >= max) return '⬆️';
                    return '⬇️';
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Hand/Desk Camera */}
        {hasSecondCam && handStream && (
          <div className="card" style={{ padding: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span className="text-xs" style={{ fontWeight: 700 }}>🖐️ Desk Camera</span>
              <span className="text-xs" style={{
                padding: '1px 8px', borderRadius: 8, fontWeight: 700, fontSize: 10,
                background: handResult?.has_violation ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)',
                color: handResult?.has_violation ? '#ef4444' : '#22c55e',
              }}>
                {handResult?.has_violation ? '⚠️ Violation' : '✅ Clear'}
              </span>
            </div>
            <div style={{ borderRadius: 'var(--radius-md)', overflow: 'hidden', position: 'relative', aspectRatio: '4/3' }}>
              <video
                autoPlay muted playsInline
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                ref={(el) => {
                  handVideoRef.current = el;
                  if (el && handStream) el.srcObject = handStream;
                }}
              />
              {/* Detection overlay */}
              {handResult?.objects?.filter(o => o.flag).map((obj, i) => (
                <span key={i} style={{
                  position: 'absolute', bottom: 4 + i * 22, left: 4,
                  background: 'rgba(239,68,68,0.9)', color: '#fff',
                  padding: '1px 8px', borderRadius: 8, fontSize: 9, fontWeight: 600,
                }}>
                  {obj.class} ({Math.round(obj.confidence * 100)}%)
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Model Status */}
        {!modelsReady && (
          <div className="card" style={{ padding: 10, background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="spinner" style={{ width: 14, height: 14 }} />
              <span className="text-xs" style={{ color: '#f59e0b', fontWeight: 600 }}>AI models loading...</span>
            </div>
          </div>
        )}

        {/* Risk Score */}
        <div className="card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>Threat Level</span>
            <span style={{
              padding: '2px 10px', borderRadius: 10, fontSize: 10, fontWeight: 700,
              background: getRiskColor(status.composite) + '18',
              color: getRiskColor(status.composite),
              textTransform: 'uppercase',
            }}>
              {status.level}
            </span>
          </div>
          <div style={{ height: 8, background: 'var(--color-border)', borderRadius: 4, overflow: 'hidden', marginBottom: 6 }}>
            <div style={{
              width: `${Math.min(100, status.composite)}%`, height: '100%', borderRadius: 4,
              background: `linear-gradient(90deg, ${getRiskColor(Math.max(0, status.composite - 20))}, ${getRiskColor(status.composite)})`,
              transition: 'width 0.6s ease, background 0.6s ease',
            }} />
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, color: getRiskColor(status.composite), lineHeight: 1 }}>
            {Math.round(status.composite)}
            <span style={{ fontSize: 13, color: 'var(--color-text-muted)', fontWeight: 400 }}>/100</span>
          </div>
        </div>

        {/* Module Breakdown */}
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ marginBottom: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-muted)' }}>
            Detection Modules
          </div>
          {[
            { key: 'vision', icon: '👁️', label: 'Vision AI' },
            { key: 'audio', icon: '🎤', label: 'Audio AI' },
            { key: 'system', icon: '🖥️', label: 'System' },
            { key: 'typing', icon: '⌨️', label: 'Typing' },
          ].map(mod => {
            const m = status.modules?.[mod.key] || { score: 0, flags: [] };
            return (
              <div key={mod.key} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 15, width: 22 }}>{mod.icon}</span>
                <span style={{ flex: 1, fontSize: 12, fontWeight: 500 }}>{mod.label}</span>
                <div style={{ width: 70, height: 5, background: 'var(--color-border)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{
                    width: `${m.score}%`, height: '100%', borderRadius: 3,
                    background: getRiskColor(m.score), transition: 'width 0.5s',
                  }} />
                </div>
                <span style={{ width: 24, textAlign: 'right', fontSize: 11, fontWeight: 700, color: getRiskColor(m.score) }}>
                  {m.score}
                </span>
                {m.flags?.length > 0 && (
                  <span style={{
                    width: 6, height: 6, borderRadius: '50%',
                    background: '#ef4444', animation: 'pulse 1s infinite',
                  }} />
                )}
              </div>
            );
          })}
        </div>

        {/* Live Alerts */}
        <div className="card" style={{ padding: 14, flex: 1, overflow: 'auto', minHeight: 120 }}>
          <div className="text-xs" style={{ marginBottom: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-muted)' }}>
            Live Alerts {alerts.length > 0 && <span style={{ color: '#ef4444' }}>({alerts.length})</span>}
          </div>
          {alerts.length === 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#22c55e', animation: 'pulse 2s infinite' }} />
              <span className="text-sm text-muted">All clear</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {alerts.map(a => (
                <div key={a.id} className="animate-fadeIn" style={{
                  padding: '5px 8px', borderRadius: 'var(--radius-sm)', fontSize: 11,
                  background: a.severity === 'critical' ? 'rgba(153,27,27,0.1)' :
                              a.severity === 'high' ? 'rgba(239,68,68,0.08)' :
                              'rgba(245,158,11,0.08)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}>
                  <span>{a.icon} {a.label}</span>
                  <span className="text-muted" style={{ fontSize: 9 }}>
                    {new Date(a.ts).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Submit Confirmation */}
      {showConfirm && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginBottom: 8 }}>Submit your exam?</h3>
            <p className="text-secondary text-sm" style={{ marginBottom: 20 }}>
              This action cannot be undone. An AI integrity report will be generated.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowConfirm(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSubmit}>Submit & Generate Report</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
