import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function StudentHome() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState([]);

  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const getRiskBadge = (score) => {
    if (score == null) return <span className="badge badge-draft">—</span>;
    if (score <= 30) return <span className="badge badge-low">Low</span>;
    if (score <= 60) return <span className="badge badge-medium">Moderate</span>;
    if (score <= 80) return <span className="badge badge-high">High</span>;
    return <span className="badge badge-critical">Critical</span>;
  };

  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-bg-primary)',
      display: 'flex', justifyContent: 'center', padding: 'var(--space-xl)',
    }}>
      <div style={{ maxWidth: 640, width: '100%' }} className="animate-fadeInUp">
        {/* Header */}
        <div style={{ marginBottom: 'var(--space-xl)' }}>
          <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>
            {getGreeting()}, {user?.fullName?.split(' ')[0]}
          </h1>
          <div style={{ display: 'flex', gap: 'var(--space-md)', alignItems: 'center' }}>
            <span className="badge" style={{
              background: 'var(--color-student-bg)', color: 'var(--color-student)',
              border: '1px solid var(--color-student-border)',
            }}>{user?.studentId || 'Student'}</span>
            <span className="text-muted text-sm">
              Last login: {user?.lastLogin ? new Date(user.lastLogin).toLocaleString() : 'First login'}
            </span>
          </div>
        </div>

        {/* Active Exam Card */}
        {user?.examId && (
          <div className="card" style={{
            borderColor: 'var(--color-student-border)',
            borderWidth: 2, marginBottom: 'var(--space-xl)',
            background: 'linear-gradient(135deg, rgba(29,158,117,0.06) 0%, var(--color-bg-card) 100%)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--space-md)' }}>
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>Active Exam</h2>
                <p className="text-secondary text-sm">Your exam session is ready</p>
              </div>
              <span className="badge badge-active" style={{ fontSize: 13 }}>Ready to start</span>
            </div>

            <div style={{
              display: 'flex', gap: 'var(--space-lg)', marginBottom: 'var(--space-lg)',
              padding: 'var(--space-md)', background: 'var(--color-bg-glass)', borderRadius: 'var(--radius-md)',
            }}>
              <div>
                <span className="text-muted text-xs">Duration</span>
                <div style={{ fontWeight: 600 }}>60 min</div>
              </div>
              <div style={{ width: 1, background: 'var(--color-border)' }} />
              <div>
                <span className="text-muted text-xs">Status</span>
                <div style={{ fontWeight: 600, color: 'var(--color-student)' }}>Active</div>
              </div>
            </div>

            <button className="btn btn-student btn-full" onClick={() => navigate('/student/pre-check')}
              style={{ height: 48, fontSize: 15 }}>
              Enter exam
            </button>
            <p className="text-muted text-xs" style={{ marginTop: 'var(--space-sm)', textAlign: 'center' }}>
              ⚠️ Your camera and microphone will be activated
            </p>
          </div>
        )}

        {/* Past Sessions */}
        <div>
          <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 'var(--space-md)' }}>Past sessions</h3>
          {sessions.length === 0 ? (
            <div className="empty-state card">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
              <span>No past sessions yet</span>
            </div>
          ) : (
            <div className="table-container">
              <table>
                <thead>
                  <tr><th>Date</th><th>Exam</th><th>Duration</th><th>Risk</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td>{new Date(s.started_at).toLocaleDateString()}</td>
                      <td>{s.exam_name}</td>
                      <td>{s.ended_at ? Math.round((s.ended_at - s.started_at) / 60000) + 'min' : '—'}</td>
                      <td>{getRiskBadge(s.final_score)}</td>
                      <td><span className={`badge badge-${s.status}`}>{s.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{
          marginTop: 'var(--space-2xl)', display: 'flex', justifyContent: 'space-between',
          alignItems: 'center', paddingTop: 'var(--space-md)', borderTop: '1px solid var(--color-border)',
        }}>
          <span className="text-muted text-sm">Logged in as {user?.email}</span>
          <button className="btn btn-ghost" onClick={logout} style={{ fontSize: 13 }}>Logout</button>
        </div>
      </div>
    </div>
  );
}
