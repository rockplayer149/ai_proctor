import React, { useState } from 'react';

export default function TeacherLogin({ onSubmit, loading }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMethod, setAuthMethod] = useState('password');
  const [mfaCode, setMfaCode] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (authMethod === 'mfa') {
      console.warn('MFA is a stub — always passes in dev');
    }
    onSubmit({ email, password });
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
      <div className="form-group">
        <label className="form-label" htmlFor="teacher-email">Faculty email</label>
        <input id="teacher-email" className="form-input" type="email"
          autoComplete="username" required value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@university.edu" />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="teacher-password">Password</label>
        <input id="teacher-password" className="form-input" type="password"
          autoComplete="current-password" required value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password" />
      </div>

      <div className="form-group">
        <label className="form-label">Auth method</label>
        <div className="segmented-control" style={{ fontSize: 13 }}>
          <button type="button"
            className={authMethod === 'password' ? 'active teacher' : ''}
            onClick={() => setAuthMethod('password')}>Password</button>
          <button type="button"
            className={authMethod === 'sso' ? 'active teacher' : ''}
            onClick={() => setAuthMethod('sso')}>SSO/LDAP</button>
          <button type="button"
            className={authMethod === 'mfa' ? 'active teacher' : ''}
            onClick={() => setAuthMethod('mfa')}>MFA code</button>
        </div>
      </div>

      {authMethod === 'sso' && (
        <div className="form-group animate-fadeIn">
          <label className="form-label">LDAP server</label>
          <input className="form-input" type="text" disabled
            placeholder="LDAP integration coming soon"
            style={{ opacity: 0.5, cursor: 'not-allowed' }} />
        </div>
      )}

      {authMethod === 'mfa' && (
        <div className="form-group animate-fadeIn">
          <label className="form-label" htmlFor="mfa-code">6-digit TOTP code</label>
          <input id="mfa-code" className="form-input font-mono" type="text"
            maxLength={6} value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            style={{ letterSpacing: '0.2em', textAlign: 'center', fontSize: 18 }} />
          <span className="text-muted text-xs">Stub: always passes in development</span>
        </div>
      )}

      <button type="submit" className="btn btn-teacher btn-full" disabled={loading || authMethod === 'sso'}
        style={{ marginTop: 'var(--space-sm)', height: 44 }}>
        {loading ? <><div className="spinner" /> Signing in...</> : 'Sign in to dashboard'}
      </button>

      <p className="text-muted" style={{ fontSize: 12, textAlign: 'center', marginTop: 4 }}>
        First time? Ask your admin to provision your account.
      </p>
    </form>
  );
}
