import React, { useState } from 'react';

export default function StudentLogin({ onSubmit, loading }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [examCode, setExamCode] = useState('');
  const [codeError, setCodeError] = useState('');

  const validateCode = (val) => {
    const upper = val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setExamCode(upper);
    if (upper.length === 6 && !/^[A-Z0-9]{6}$/.test(upper)) {
      setCodeError('Code must be 6 alphanumeric characters');
    } else {
      setCodeError('');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (examCode.length !== 6) {
      setCodeError('Please enter a valid 6-character exam code');
      return;
    }
    onSubmit({ email, password, examCode });
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
      <div className="form-group">
        <label className="form-label" htmlFor="student-email">Student ID or email</label>
        <input id="student-email" className="form-input" type="text"
          autoComplete="username" required value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Enter your student ID or email" />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="student-password">Password</label>
        <input id="student-password" className="form-input" type="password"
          autoComplete="current-password" required value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password" />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="exam-code">Exam code</label>
        <input id="exam-code" className={`form-input font-mono ${codeError ? 'error' : ''}`}
          type="text" maxLength={6} required value={examCode}
          onChange={(e) => validateCode(e.target.value)}
          placeholder="e.g. AB12CD"
          style={{ letterSpacing: '0.15em', fontSize: 16, textAlign: 'center' }} />
        {codeError && <span style={{ color: 'var(--color-risk-high)', fontSize: 12 }}>{codeError}</span>}
      </div>

      <button type="submit" className="btn btn-student btn-full" disabled={loading}
        style={{ marginTop: 'var(--space-sm)', height: 44 }}>
        {loading ? <><div className="spinner" /> Joining...</> : 'Join exam session'}
      </button>

      <p className="text-muted" style={{ fontSize: 12, lineHeight: 1.5, textAlign: 'center', marginTop: 4 }}>
        By joining, you consent to camera, microphone, and screen monitoring
        for the duration of this exam session.
      </p>
    </form>
  );
}
