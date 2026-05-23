import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import StudentLogin from './StudentLogin';
import TeacherLogin from './TeacherLogin';

export default function LoginPage() {
  const [role, setRole] = useState('student');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const errorMessages = {
    INVALID_CREDENTIALS: 'Incorrect email or password',
    EXAM_CODE_INVALID: 'Exam code not recognised or expired',
    EXAM_NOT_STARTED: 'This exam has not started yet',
    LOCKED: 'Too many failed attempts.',
    IPC_ERROR: 'Could not connect to app service. Please restart.',
  };

  const handleSubmit = async (formData) => {
    setError('');
    setLoading(true);
    try {
      const result = await login({ ...formData, role });
      if (result.user.forcePasswordChange) {
        navigate('/change-password');
      } else if (result.user.role === 'student') {
        navigate('/student');
      } else {
        navigate('/teacher');
      }
    } catch (err) {
      const code = err?.code || err?.message || 'IPC_ERROR';
      let msg = errorMessages[code] || err?.message || errorMessages.IPC_ERROR;
      if (code === 'LOCKED' && err?.minutesLeft) {
        msg = `Too many failed attempts. Try again in ${err.minutesLeft} minutes.`;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--color-bg-tertiary)',
      padding: 'var(--space-lg)',
    }}>
      {/* Background gradient orbs */}
      <div style={{
        position: 'fixed', top: '-20%', left: '-10%',
        width: '500px', height: '500px',
        borderRadius: '50%',
        background: role === 'student'
          ? 'radial-gradient(circle, rgba(29,158,117,0.08) 0%, transparent 70%)'
          : 'radial-gradient(circle, rgba(24,95,165,0.08) 0%, transparent 70%)',
        transition: 'background 0.6s ease',
        pointerEvents: 'none',
      }} />
      <div style={{
        position: 'fixed', bottom: '-20%', right: '-10%',
        width: '600px', height: '600px',
        borderRadius: '50%',
        background: role === 'student'
          ? 'radial-gradient(circle, rgba(29,158,117,0.06) 0%, transparent 70%)'
          : 'radial-gradient(circle, rgba(24,95,165,0.06) 0%, transparent 70%)',
        transition: 'background 0.6s ease',
        pointerEvents: 'none',
      }} />

      <div className="animate-fadeInUp" style={{
        maxWidth: 460, width: '100%',
        background: 'var(--color-bg-card)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-xl)',
        padding: 'var(--space-xl)',
        backdropFilter: 'blur(20px)',
        boxShadow: 'var(--shadow-lg)',
        position: 'relative',
        zIndex: 1,
      }}>
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 'var(--space-lg)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 8 }}>
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <path d="M16 2L4 8v8c0 7.18 5.12 13.88 12 16 6.88-2.12 12-8.82 12-16V8L16 2z"
                fill={role === 'student' ? '#1D9E75' : '#185FA5'} fillOpacity="0.15"
                stroke={role === 'student' ? '#1D9E75' : '#185FA5'} strokeWidth="1.5"
                style={{ transition: 'all 0.3s ease' }} />
              <path d="M12 16l3 3 5-6" stroke={role === 'student' ? '#1D9E75' : '#185FA5'}
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                style={{ transition: 'stroke 0.3s ease' }} />
            </svg>
            <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>ExamGuard</h1>
          </div>
          <p className="text-muted text-sm">AI-powered exam integrity</p>
        </div>

        {/* Role Tabs */}
        <div className="segmented-control" style={{ marginBottom: 'var(--space-lg)' }}>
          <button
            className={role === 'student' ? 'active student' : ''}
            onClick={() => { setRole('student'); setError(''); }}
          >Student</button>
          <button
            className={role === 'teacher' ? 'active teacher' : ''}
            onClick={() => { setRole('teacher'); setError(''); }}
          >Teacher</button>
        </div>

        {/* Error */}
        {error && (
          <div className="error-banner animate-shake" style={{ marginBottom: 'var(--space-md)' }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 10.5a.75.75 0 110-1.5.75.75 0 010 1.5zM8.75 4.75a.75.75 0 00-1.5 0v3.5a.75.75 0 001.5 0v-3.5z" />
            </svg>
            {error}
          </div>
        )}

        {/* Form Panel */}
        <div key={role} className="animate-fadeIn">
          {role === 'student' ? (
            <StudentLogin onSubmit={handleSubmit} loading={loading} />
          ) : (
            <TeacherLogin onSubmit={handleSubmit} loading={loading} />
          )}
        </div>
      </div>
    </div>
  );
}
