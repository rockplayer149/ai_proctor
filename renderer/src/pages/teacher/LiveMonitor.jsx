import React, { useState, useEffect } from 'react';
import RiskMeter from '../../components/RiskMeter';
import FlagTimeline from '../../components/FlagTimeline';
import AlertBanner from '../../components/AlertBanner';

export default function LiveMonitor() {
  const [sessions, setSessions] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [alerts, setAlerts] = useState([]);

  useEffect(() => {
    loadSessions();
    const timer = setInterval(loadSessions, 2000);
    return () => clearInterval(timer);
  }, []);

  const loadSessions = async () => {
    try {
      const data = await window.electronAPI.listSessions({});
      const active = (data || []).filter(s => s.status === 'active');
      // Sort by risk score descending
      active.sort((a, b) => (b.final_score || 0) - (a.final_score || 0));
      setSessions(active);

      // Check for critical alerts
      const critical = active.filter(s => (s.final_score || 0) >= 81);
      setAlerts(critical.map(s => ({ studentName: s.student_name, sessionId: s.id, score: s.final_score })));
    } catch {}
  };

  const getRiskColor = (score) => {
    if (score >= 81) return 'var(--color-risk-critical)';
    if (score >= 61) return 'var(--color-risk-high)';
    if (score >= 31) return 'var(--color-risk-medium)';
    return 'var(--color-risk-low)';
  };

  return (
    <div className="animate-fadeIn">
      <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 'var(--space-lg)' }}>Live Monitor</h2>

      <AlertBanner alerts={alerts} onReview={(a) => setSelectedStudent(a.sessionId)} />

      {sessions.length === 0 ? (
        <div className="empty-state card" style={{ padding: 'var(--space-2xl)' }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: 48, height: 48, opacity: 0.3 }}>
            <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>
          </svg>
          <span>No active sessions</span>
          <span className="text-xs text-muted">Students will appear here when they join an exam</span>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 'var(--space-md)' }}>
          {sessions.map(s => {
            const score = s.final_score || 0;
            return (
              <div key={s.id} className="card" onClick={() => setSelectedStudent(s.id)}
                style={{
                  cursor: 'pointer', padding: 'var(--space-md)',
                  borderColor: score >= 81 ? 'rgba(239,68,68,0.3)' : 'var(--color-border)',
                  background: score >= 81 ? 'rgba(239,68,68,0.04)' : 'var(--color-bg-card)',
                }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{s.student_name}</div>
                    <div className="text-muted text-xs">{s.student_code}</div>
                  </div>
                  <RiskMeter score={score} size={56} strokeWidth={4} />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                  {/* Placeholder flag badges */}
                </div>
                <div className="text-muted text-xs">
                  Duration: {Math.round((Date.now() - s.started_at) / 60000)}min
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail Drawer */}
      {selectedStudent && (
        <>
          <div className="slide-over-backdrop" onClick={() => setSelectedStudent(null)} />
          <div className="slide-over" style={{ width: 500 }}>
            <div className="slide-over-header">
              <h3 style={{ fontWeight: 700 }}>Student Detail</h3>
              <button className="btn btn-ghost" onClick={() => setSelectedStudent(null)} style={{ padding: '4px 8px' }}>✕</button>
            </div>
            <div className="slide-over-body">
              <div style={{ textAlign: 'center', marginBottom: 'var(--space-lg)' }}>
                <RiskMeter score={sessions.find(s => s.id === selectedStudent)?.final_score || 0} size={120} />
              </div>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 'var(--space-sm)' }}>Event Timeline</h4>
              <FlagTimeline events={[]} />
              <div style={{ marginTop: 'var(--space-lg)', display: 'flex', gap: 8 }}>
                <button className="btn btn-ghost btn-full">🚩 Flag session</button>
                <button className="btn btn-danger btn-full">End session</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
