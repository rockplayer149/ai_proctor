import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import CameraFeed from '../../components/CameraFeed';

const STEPS = [
  { id: 'system', icon: '🔧', title: 'System Check', desc: 'Verifying camera, mic, and AI models' },
  { id: 'face', icon: '👤', title: 'Face Enrollment', desc: 'Capturing your reference photo' },
  { id: 'rules', icon: '📋', title: 'Exam Rules', desc: 'Review and accept proctoring terms' },
  { id: 'ready', icon: '🚀', title: 'Ready', desc: 'You\'re all set to begin' },
];

const CHECK_ITEMS = [
  { id: 'camera', label: 'Camera access', icon: '📹' },
  { id: 'mic', label: 'Microphone access', icon: '🎤' },
  { id: 'models', label: 'AI detection models', icon: '🧠' },
  { id: 'display', label: 'Display check', icon: '🖥️' },
];

const RULES = [
  { icon: '📱', text: 'No phones or unauthorized devices allowed in view' },
  { icon: '👤', text: 'Only you should be visible in the camera at all times' },
  { icon: '🪟', text: 'Do not switch windows or tabs during the exam' },
  { icon: '📹', text: 'Camera and microphone must remain active throughout' },
  { icon: '🤖', text: 'AI will automatically detect and flag suspicious behavior' },
  { icon: '📸', text: 'Evidence screenshots are captured on violations' },
  { icon: '🔒', text: 'Keyboard shortcuts (Alt+Tab, Ctrl+C/V) are restricted' },
  { icon: '📊', text: 'An automated integrity report will be generated after submission' },
];

export default function PreExamCheck() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [checks, setChecks] = useState({ camera: 'pending', mic: 'pending', models: 'pending', display: 'pending' });
  const [stream, setStream] = useState(null);
  const [enrollStatus, setEnrollStatus] = useState('idle'); // idle, capturing, success, error
  const [enrollMessage, setEnrollMessage] = useState('');
  const [countdown, setCountdown] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const videoRef = useRef(null);

  // Step 1: System checks
  useEffect(() => {
    if (step !== 0) return;
    runChecks();
  }, [step]);

  async function runChecks() {
    // Camera
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setStream(s);
      setChecks(prev => ({ ...prev, camera: 'pass', mic: 'pass' }));
    } catch {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: true });
        setStream(s);
        setChecks(prev => ({ ...prev, camera: 'pass', mic: 'fail' }));
      } catch {
        setChecks(prev => ({ ...prev, camera: 'fail', mic: 'fail' }));
      }
    }

    // AI Models
    try {
      const res = await fetch('http://127.0.0.1:8321/detect/model-status');
      const data = await res.json();
      setChecks(prev => ({ ...prev, models: data?.vision?.ready ? 'pass' : 'loading' }));
      if (!data?.vision?.ready) {
        // Poll until ready
        const poll = setInterval(async () => {
          try {
            const r = await fetch('http://127.0.0.1:8321/detect/model-status');
            const d = await r.json();
            if (d?.vision?.ready) {
              setChecks(prev => ({ ...prev, models: 'pass' }));
              clearInterval(poll);
            }
          } catch {}
        }, 2000);
        setTimeout(() => clearInterval(poll), 30000);
      }
    } catch {
      setChecks(prev => ({ ...prev, models: 'fail' }));
    }

    // Display check
    if (window.electronAPI?.getDisplayCount) {
      try {
        const count = await window.electronAPI.getDisplayCount();
        setChecks(prev => ({ ...prev, display: count > 1 ? 'warn' : 'pass' }));
      } catch {
        setChecks(prev => ({ ...prev, display: 'pass' }));
      }
    } else {
      setChecks(prev => ({ ...prev, display: 'pass' }));
    }
  }

  const allChecksPassed = Object.values(checks).every(v => v === 'pass' || v === 'warn');

  // Step 2: Face enrollment
  async function enrollFace() {
    if (!stream || !videoRef.current) return;
    setEnrollStatus('capturing');
    setEnrollMessage('Hold still... capturing your face');

    // Countdown
    for (let i = 3; i >= 1; i--) {
      setCountdown(i);
      await new Promise(r => setTimeout(r, 1000));
    }
    setCountdown(null);

    // Capture frame
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    const video = videoRef.current;
    ctx.drawImage(video, 0, 0, 320, 240);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);

    try {
      const res = await fetch('http://127.0.0.1:8321/session/enroll-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frame: dataUrl }),
      });
      const result = await res.json();
      if (result.enrolled) {
        setEnrollStatus('success');
        setEnrollMessage('Face enrolled successfully!');
      } else {
        setEnrollStatus('error');
        setEnrollMessage(result.error || 'Failed to enroll face. Please try again.');
      }
    } catch {
      setEnrollStatus('error');
      setEnrollMessage('Connection error. Please try again.');
    }
  }

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (stream && step === 3) {
        // Don't stop stream if going to exam
      }
    };
  }, [stream, step]);

  function goToExam() {
    navigate('/student/exam');
  }

  const checkIcon = (status) => {
    if (status === 'pass') return <span style={{ color: '#22c55e', fontSize: 18 }}>✅</span>;
    if (status === 'fail') return <span style={{ color: '#ef4444', fontSize: 18 }}>❌</span>;
    if (status === 'warn') return <span style={{ color: '#f59e0b', fontSize: 18 }}>⚠️</span>;
    if (status === 'loading') return <div className="spinner" style={{ width: 16, height: 16 }} />;
    return <div style={{ width: 16, height: 16, borderRadius: '50%', border: '2px solid var(--color-border)' }} />;
  };

  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-bg-primary)',
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: '40px 20px',
    }}>
      {/* Progress Bar */}
      <div style={{ width: '100%', maxWidth: 640, marginBottom: 40 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', position: 'relative' }}>
          {/* Line */}
          <div style={{
            position: 'absolute', top: 18, left: '12%', right: '12%', height: 2,
            background: 'var(--color-border)',
          }}>
            <div style={{
              width: `${(step / (STEPS.length - 1)) * 100}%`, height: '100%',
              background: 'var(--color-accent)', transition: 'width 0.5s ease',
            }} />
          </div>

          {STEPS.map((s, i) => (
            <div key={s.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 1, width: '25%' }}>
              <div style={{
                width: 36, height: 36, borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 16,
                background: i <= step ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                border: i === step ? '2px solid var(--color-accent)' : '2px solid var(--color-border)',
                color: i <= step ? '#fff' : 'var(--color-text-muted)',
                transition: 'all 0.3s ease',
                boxShadow: i === step ? '0 0 12px rgba(99,102,241,0.4)' : 'none',
              }}>
                {i < step ? '✓' : s.icon}
              </div>
              <span className="text-xs" style={{
                marginTop: 6, fontWeight: i === step ? 700 : 400,
                color: i === step ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
              }}>
                {s.title}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Step Content */}
      <div className="animate-fadeInUp" key={step} style={{ width: '100%', maxWidth: 560 }}>
        {/* Step 0: System Check */}
        {step === 0 && (
          <div className="card" style={{ padding: 32 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>System Check</h2>
            <p className="text-muted" style={{ marginBottom: 24 }}>Verifying your system meets exam requirements</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {CHECK_ITEMS.map(item => (
                <div key={item.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px',
                  borderRadius: 'var(--radius-md)', background: 'var(--color-bg-tertiary)',
                  border: checks[item.id] === 'fail' ? '1px solid rgba(239,68,68,0.3)' :
                          checks[item.id] === 'pass' ? '1px solid rgba(34,197,94,0.2)' :
                          '1px solid var(--color-border)',
                  transition: 'all 0.3s',
                }}>
                  <span style={{ fontSize: 20 }}>{item.icon}</span>
                  <span style={{ flex: 1, fontWeight: 500 }}>{item.label}</span>
                  {checkIcon(checks[item.id])}
                  {item.id === 'display' && checks.display === 'warn' && (
                    <span className="text-xs" style={{ color: '#f59e0b' }}>Multiple displays detected</span>
                  )}
                </div>
              ))}
            </div>

            <button
              className="btn btn-primary"
              disabled={!allChecksPassed}
              onClick={() => setStep(1)}
              style={{ width: '100%', marginTop: 24, padding: '12px', fontSize: 15 }}
            >
              {allChecksPassed ? 'Continue to Face Enrollment →' : 'Waiting for checks...'}
            </button>
          </div>
        )}

        {/* Step 1: Face Enrollment */}
        {step === 1 && (
          <div className="card" style={{ padding: 32 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>Face Enrollment</h2>
            <p className="text-muted" style={{ marginBottom: 20 }}>
              We'll capture your face to verify your identity throughout the exam
            </p>

            {stream && (
              <div style={{ borderRadius: 'var(--radius-md)', overflow: 'hidden', position: 'relative', marginBottom: 20 }}>
                <CameraFeed stream={stream} videoRef={videoRef} />
                {countdown && (
                  <div style={{
                    position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(0,0,0,0.4)', fontSize: 64, fontWeight: 800, color: '#fff',
                  }}>
                    {countdown}
                  </div>
                )}
                {enrollStatus === 'success' && (
                  <div style={{
                    position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(34,197,94,0.2)',
                  }}>
                    <span style={{ fontSize: 64 }}>✅</span>
                  </div>
                )}
              </div>
            )}

            {enrollMessage && (
              <div style={{
                padding: '10px 16px', borderRadius: 'var(--radius-md)', marginBottom: 16,
                background: enrollStatus === 'success' ? 'rgba(34,197,94,0.08)' :
                            enrollStatus === 'error' ? 'rgba(239,68,68,0.08)' : 'rgba(99,102,241,0.08)',
                color: enrollStatus === 'success' ? '#22c55e' :
                       enrollStatus === 'error' ? '#ef4444' : 'var(--color-accent)',
                fontSize: 14, fontWeight: 500, textAlign: 'center',
              }}>
                {enrollMessage}
              </div>
            )}

            <div style={{ display: 'flex', gap: 12 }}>
              {enrollStatus !== 'success' ? (
                <button
                  className="btn btn-primary"
                  onClick={enrollFace}
                  disabled={enrollStatus === 'capturing'}
                  style={{ flex: 1, padding: '12px' }}
                >
                  {enrollStatus === 'capturing' ? 'Capturing...' :
                   enrollStatus === 'error' ? 'Try Again' : '📸 Capture Face'}
                </button>
              ) : (
                <button className="btn btn-primary" onClick={() => setStep(2)} style={{ flex: 1, padding: '12px' }}>
                  Continue to Rules →
                </button>
              )}
            </div>
          </div>
        )}

        {/* Step 2: Rules */}
        {step === 2 && (
          <div className="card" style={{ padding: 32 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>Exam Rules</h2>
            <p className="text-muted" style={{ marginBottom: 20 }}>
              Please review the proctoring rules before starting
            </p>

            <div style={{
              background: 'var(--color-bg-tertiary)', borderRadius: 'var(--radius-md)',
              padding: 20, marginBottom: 20,
            }}>
              {RULES.map((rule, i) => (
                <div key={i} style={{
                  display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0',
                  borderBottom: i < RULES.length - 1 ? '1px solid var(--color-border)' : 'none',
                }}>
                  <span style={{ fontSize: 18, flexShrink: 0, marginTop: 1 }}>{rule.icon}</span>
                  <span style={{ fontSize: 14, lineHeight: 1.5 }}>{rule.text}</span>
                </div>
              ))}
            </div>

            <label style={{
              display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
              padding: '12px 16px', borderRadius: 'var(--radius-md)',
              background: agreed ? 'rgba(34,197,94,0.08)' : 'var(--color-bg-tertiary)',
              border: `1px solid ${agreed ? 'rgba(34,197,94,0.3)' : 'var(--color-border)'}`,
              marginBottom: 20, transition: 'all 0.2s',
            }}>
              <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)}
                style={{ width: 18, height: 18, accentColor: '#22c55e' }} />
              <span style={{ fontWeight: 600, fontSize: 14 }}>
                I understand and agree to be monitored by AI during this exam
              </span>
            </label>

            <button
              className="btn btn-primary"
              disabled={!agreed}
              onClick={() => setStep(3)}
              style={{ width: '100%', padding: '12px', fontSize: 15 }}
            >
              Continue →
            </button>
          </div>
        )}

        {/* Step 3: Ready */}
        {step === 3 && (
          <div className="card" style={{ padding: 40, textAlign: 'center' }}>
            <div style={{ fontSize: 56, marginBottom: 12 }}>🛡️</div>
            <h2 style={{ fontSize: 24, fontWeight: 800, marginBottom: 8 }}>You're All Set!</h2>
            <p className="text-muted" style={{ marginBottom: 8 }}>
              Your system is ready and your face has been enrolled.
            </p>
            <p className="text-muted text-sm" style={{ marginBottom: 32 }}>
              The AI proctoring system will monitor your session automatically.
              Stay focused and follow the rules. Good luck!
            </p>

            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 32,
            }}>
              {[
                { icon: '📹', label: 'Camera', status: '✅ Ready' },
                { icon: '🧠', label: 'AI Models', status: '✅ Loaded' },
                { icon: '👤', label: 'Face ID', status: '✅ Enrolled' },
              ].map((item, i) => (
                <div key={i} style={{
                  padding: 12, borderRadius: 'var(--radius-md)', background: 'rgba(34,197,94,0.05)',
                  border: '1px solid rgba(34,197,94,0.15)',
                }}>
                  <div style={{ fontSize: 24, marginBottom: 4 }}>{item.icon}</div>
                  <div className="text-xs text-muted">{item.label}</div>
                  <div className="text-xs" style={{ color: '#22c55e', fontWeight: 600 }}>{item.status}</div>
                </div>
              ))}
            </div>

            <button
              className="btn btn-primary"
              onClick={goToExam}
              style={{ padding: '14px 48px', fontSize: 16, fontWeight: 700 }}
            >
              🚀 Start Exam
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
