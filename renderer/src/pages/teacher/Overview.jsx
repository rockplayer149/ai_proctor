import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

export default function Overview() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({ activeExams: 0, studentsOnline: 0, flaggedToday: 0, avgRisk: 0 });
  const [sessions, setSessions] = useState([]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      if (window.electronAPI) {
        const sessionList = await window.electronAPI.listSessions({});
        setSessions(sessionList?.slice(0, 10) || []);
        const active = sessionList?.filter(s => s.status === 'active').length || 0;
        const flagged = sessionList?.filter(s => ['flagged','critical'].includes(s.status)).length || 0;
        const scores = sessionList?.filter(s => s.final_score != null).map(s => s.final_score) || [];
        const avg = scores.length > 0 ? Math.round(scores.reduce((a,b) => a+b, 0) / scores.length) : 0;
        setStats({ activeExams: 0, studentsOnline: active, flaggedToday: flagged, avgRisk: avg });
      }
    } catch { /* silently fail */ }
  };

  const getRiskBadge = (score) => {
    if (score == null) return <span className="badge badge-draft">—</span>;
    if (score <= 30) return <span className="badge badge-low">Low</span>;
    if (score <= 60) return <span className="badge badge-medium">Moderate</span>;
    if (score <= 80) return <span className="badge badge-high">High</span>;
    return <span className="badge badge-critical">Critical</span>;
  };

  const statCards = [
    { label: 'Active exams', value: stats.activeExams, color: 'var(--color-teacher)' },
    { label: 'Students online', value: stats.studentsOnline, color: 'var(--color-student)' },
    { label: 'Flagged today', value: stats.flaggedToday, color: 'var(--color-risk-high)' },
    { label: 'Avg risk (24h)', value: stats.avgRisk, color: 'var(--color-risk-medium)', suffix: '%' },
  ];

  return (
    <div className="animate-fadeIn">
      <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 'var(--space-lg)' }}>Dashboard Overview</h2>

      {/* Stats Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--space-md)', marginBottom: 'var(--space-xl)' }}>
        {statCards.map((s, i) => (
          <div key={i} className="card" style={{ padding: 'var(--space-md)' }}>
            <div className="text-muted text-xs" style={{ marginBottom: 4 }}>{s.label}</div>
            <div style={{ fontSize: 28, fontWeight: 800, color: s.color, fontFamily: 'var(--font-mono)' }}>
              {s.value}{s.suffix || ''}
            </div>
          </div>
        ))}
      </div>

      {/* Quick Actions */}
      <div style={{ display: 'flex', gap: 'var(--space-md)', marginBottom: 'var(--space-xl)' }}>
        <button className="btn btn-primary" onClick={() => navigate('/teacher/exams')}>
          + Create new exam
        </button>
        <button className="btn btn-ghost" onClick={() => navigate('/teacher/monitor')}>
          View live sessions →
        </button>
      </div>

      {/* Recent Sessions */}
      <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 'var(--space-md)' }}>Recent sessions</h3>
      {sessions.length === 0 ? (
        <div className="empty-state card"><span>No sessions yet</span></div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Student</th><th>Exam</th><th>Started</th>
                <th>Duration</th><th>Risk</th><th>Status</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map(s => (
                <tr key={s.id}>
                  <td style={{ fontWeight: 500 }}>{s.student_name}</td>
                  <td>{s.exam_name}</td>
                  <td className="text-muted">{new Date(s.started_at).toLocaleString()}</td>
                  <td>{s.ended_at ? Math.round((s.ended_at - s.started_at) / 60000) + 'min' : 'Active'}</td>
                  <td>{getRiskBadge(s.final_score)}</td>
                  <td><span className={`badge badge-${s.status}`}>{s.status}</span></td>
                  <td>
                    <button className="btn btn-ghost" onClick={() => navigate(`/teacher/reports/${s.id}`)}
                      style={{ fontSize: 12, padding: '4px 10px' }}>View report</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
