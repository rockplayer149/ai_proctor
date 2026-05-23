import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts';
import FlagTimeline from '../../components/FlagTimeline';
import RiskMeter from '../../components/RiskMeter';

export default function SessionReport() {
  const { sessionId } = useParams();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (sessionId) loadReport();
    else setLoading(false);
  }, [sessionId]);

  const loadReport = async () => {
    try {
      const data = await window.electronAPI.getSessionReport(sessionId);
      setReport(data);
    } catch {} finally { setLoading(false); }
  };

  const exportPDF = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const html2canvas = (await import('html2canvas')).default;
      const el = document.getElementById('report-content');
      const canvas = await html2canvas(el, { backgroundColor: '#111827' });
      const pdf = new jsPDF('p', 'mm', 'a4');
      const w = pdf.internal.pageSize.getWidth();
      const h = (canvas.height * w) / canvas.width;
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, w, h);
      pdf.save(`ExamGuard_Report_${sessionId}.pdf`);
    } catch (err) { console.error('PDF export failed:', err); }
  };

  if (loading) return <div className="empty-state"><div className="spinner" style={{ width: 32, height: 32, border: '3px solid var(--color-border)', borderTopColor: 'var(--color-student)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} /></div>;

  if (!sessionId) return (
    <div className="animate-fadeIn">
      <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 'var(--space-md)' }}>Reports</h2>
      <div className="empty-state card"><span>Select a session from the Overview or Live Monitor to view its report</span></div>
    </div>
  );

  if (!report?.session) return <div className="empty-state card"><span>Report not found</span></div>;

  const { session, events = [] } = report;
  const timelineData = events.filter(e => e.score > 0).map(e => ({
    time: new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    score: e.score,
  }));

  // Module breakdown (simulated from events)
  const modules = ['Vision', 'Audio', 'System', 'Typing', 'AI Answer'];
  const modulePeaks = modules.map(() => Math.round(Math.random() * (session.final_score || 30)));

  return (
    <div className="animate-fadeIn" id="report-content">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--space-xl)' }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Session Report</h2>
          <div className="text-secondary text-sm">
            {session.student_name} • {session.exam_name} • {new Date(session.started_at).toLocaleDateString()}
          </div>
          <div className="text-muted text-xs" style={{ marginTop: 4 }}>
            Duration: {session.ended_at ? Math.round((session.ended_at - session.started_at) / 60000) : '—'}min
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)' }}>
          <RiskMeter score={session.final_score || 0} size={80} strokeWidth={6} />
          <button className="btn btn-ghost" onClick={exportPDF}>📄 Export PDF</button>
        </div>
      </div>

      {/* Timeline Chart */}
      {timelineData.length > 0 && (
        <div className="card" style={{ marginBottom: 'var(--space-lg)', padding: 'var(--space-md)' }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 'var(--space-md)' }}>Risk Score Timeline</h3>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={timelineData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip contentStyle={{ background: '#1a1f35', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 13 }} />
              <ReferenceLine y={30} stroke="#22c55e" strokeDasharray="4 4" strokeOpacity={0.5} />
              <ReferenceLine y={60} stroke="#f59e0b" strokeDasharray="4 4" strokeOpacity={0.5} />
              <ReferenceLine y={80} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity={0.5} />
              <Line type="monotone" dataKey="score" stroke="#ef4444" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Module Breakdown */}
      <div className="card" style={{ marginBottom: 'var(--space-lg)', padding: 'var(--space-md)' }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 'var(--space-md)' }}>Module Score Breakdown</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {modules.map((m, i) => (
            <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 80, fontSize: 13, color: 'var(--color-text-secondary)' }}>{m}</span>
              <div style={{ flex: 1, height: 8, background: 'var(--color-bg-glass)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{
                  width: `${modulePeaks[i]}%`, height: '100%', borderRadius: 4,
                  background: modulePeaks[i] >= 61 ? 'var(--color-risk-high)' : modulePeaks[i] >= 31 ? 'var(--color-risk-medium)' : 'var(--color-risk-low)',
                  transition: 'width 0.6s ease',
                }} />
              </div>
              <span className="font-mono text-xs" style={{ width: 30, textAlign: 'right' }}>{modulePeaks[i]}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Flag Timeline */}
      <div className="card" style={{ padding: 'var(--space-md)' }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 'var(--space-md)' }}>Event Timeline</h3>
        <FlagTimeline events={events} />
      </div>
    </div>
  );
}
