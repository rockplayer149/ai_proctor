import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function ChangePassword() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const validate = () => {
    if (newPwd.length < 8) return 'Password must be at least 8 characters';
    if (!/[A-Z]/.test(newPwd)) return 'Must contain at least 1 uppercase letter';
    if (!/[0-9]/.test(newPwd)) return 'Must contain at least 1 number';
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(newPwd)) return 'Must contain at least 1 special character';
    if (newPwd !== confirm) return 'Passwords do not match';
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const err = validate();
    if (err) { setError(err); return; }

    setError('');
    setLoading(true);
    try {
      await window.electronAPI.changePassword({ currentPassword: current, newPassword: newPwd });
      setSuccess(true);
      setTimeout(() => {
        navigate(user?.role === 'teacher' ? '/teacher' : '/student');
      }, 1500);
    } catch (err) {
      setError(err?.message || 'Failed to change password');
    } finally {
      setLoading(false);
    }
  };

  // Password strength indicator
  const getStrength = () => {
    let score = 0;
    if (newPwd.length >= 8) score++;
    if (newPwd.length >= 12) score++;
    if (/[A-Z]/.test(newPwd) && /[a-z]/.test(newPwd)) score++;
    if (/[0-9]/.test(newPwd)) score++;
    if (/[^A-Za-z0-9]/.test(newPwd)) score++;
    return score;
  };

  const strength = getStrength();
  const strengthColors = ['#ef4444', '#f59e0b', '#f59e0b', '#22c55e', '#22c55e'];
  const strengthLabels = ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'];

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--color-bg-tertiary)', padding: 'var(--space-lg)',
    }}>
      <div className="animate-fadeInUp" style={{
        maxWidth: 440, width: '100%', background: 'var(--color-bg-card)',
        border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)',
        padding: 'var(--space-xl)', backdropFilter: 'blur(20px)',
      }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>Change your password</h2>
        <p className="text-muted text-sm" style={{ marginBottom: 'var(--space-lg)' }}>
          You must set a new password before continuing.
        </p>

        {success && (
          <div className="success-banner" style={{ marginBottom: 'var(--space-md)' }}>
            ✓ Password changed successfully! Redirecting...
          </div>
        )}

        {error && (
          <div className="error-banner" style={{ marginBottom: 'var(--space-md)' }}>{error}</div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
          <div className="form-group">
            <label className="form-label" htmlFor="current-pwd">Current password</label>
            <input id="current-pwd" className="form-input" type="password"
              required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="new-pwd">New password</label>
            <input id="new-pwd" className="form-input" type="password"
              required value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
            {newPwd && (
              <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
                {[0,1,2,3,4].map(i => (
                  <div key={i} style={{
                    flex: 1, height: 3, borderRadius: 2,
                    background: i < strength ? strengthColors[strength - 1] : 'var(--color-border)',
                    transition: 'background 0.2s ease',
                  }} />
                ))}
                <span className="text-xs" style={{
                  color: strengthColors[strength - 1] || 'var(--color-text-muted)',
                  marginLeft: 8, whiteSpace: 'nowrap',
                }}>{strength > 0 ? strengthLabels[strength - 1] : ''}</span>
              </div>
            )}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="confirm-pwd">Confirm new password</label>
            <input id="confirm-pwd" className="form-input" type="password"
              required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {confirm && newPwd !== confirm && (
              <span style={{ color: 'var(--color-risk-high)', fontSize: 12 }}>Passwords do not match</span>
            )}
          </div>

          <ul className="text-xs text-muted" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
            <li style={{ color: newPwd.length >= 8 ? 'var(--color-risk-low)' : undefined }}>At least 8 characters</li>
            <li style={{ color: /[A-Z]/.test(newPwd) ? 'var(--color-risk-low)' : undefined }}>1 uppercase letter</li>
            <li style={{ color: /[0-9]/.test(newPwd) ? 'var(--color-risk-low)' : undefined }}>1 number</li>
            <li style={{ color: /[^A-Za-z0-9]/.test(newPwd) ? 'var(--color-risk-low)' : undefined }}>1 special character</li>
          </ul>

          <button type="submit" className="btn btn-primary btn-full" disabled={loading}
            style={{ height: 44 }}>
            {loading ? <><div className="spinner" /> Updating...</> : 'Update password'}
          </button>
        </form>
      </div>
    </div>
  );
}
