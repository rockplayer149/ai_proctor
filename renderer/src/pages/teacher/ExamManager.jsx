import React, { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';

export default function ExamManager() {
  const { user } = useAuth();
  const [exams, setExams] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editExam, setEditExam] = useState(null);
  const [showCodeModal, setShowCodeModal] = useState(null);
  const [form, setForm] = useState({ name: '', subject: '', scheduled_at: '', duration_min: 60, max_students: 100, instructions: '' });
  const [loading, setLoading] = useState(false);

  useEffect(() => { loadExams(); }, []);

  const loadExams = async () => {
    try {
      const data = await window.electronAPI.listExams();
      setExams(data || []);
    } catch {}
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        ...form,
        scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).getTime() : Date.now(),
        duration_min: parseInt(form.duration_min),
        max_students: parseInt(form.max_students),
      };

      if (editExam) {
        await window.electronAPI.updateExam({ id: editExam.id, ...payload });
      } else {
        // Create exam, set to active, then generate a join code
        const result = await window.electronAPI.createExam({ ...payload, status: 'active' });
        const codeResult = await window.electronAPI.generateCode(result.id);
        setShowCodeModal({ code: codeResult.code, name: form.name });
      }
      setShowForm(false);
      setEditExam(null);
      setForm({ name: '', subject: '', scheduled_at: '', duration_min: 60, max_students: 100, instructions: '' });
      loadExams();
    } catch (err) { console.error('Exam save error:', err); } finally { setLoading(false); }
  };

  const openEdit = (exam) => {
    if (exam.status === 'active' || exam.status === 'ended') return;
    setForm({
      name: exam.name, subject: exam.subject || '', duration_min: exam.duration_min,
      scheduled_at: exam.scheduled_at ? new Date(exam.scheduled_at).toISOString().slice(0, 16) : '',
      max_students: 100, instructions: exam.instructions || '',
    });
    setEditExam(exam);
    setShowForm(true);
  };

  const copyCode = (code) => {
    navigator.clipboard.writeText(code);
  };

  return (
    <div className="animate-fadeIn">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-lg)' }}>
        <h2 style={{ fontSize: 22, fontWeight: 700 }}>Exams</h2>
        <button className="btn btn-primary" onClick={() => { setEditExam(null); setForm({ name: '', subject: '', scheduled_at: '', duration_min: 60, max_students: 100, instructions: '' }); setShowForm(true); }}>
          + New exam
        </button>
      </div>

      {exams.length === 0 ? (
        <div className="empty-state card"><span>No exams created yet</span></div>
      ) : (
        <div className="table-container">
          <table>
            <thead><tr><th>Name</th><th>Subject</th><th>Scheduled</th><th>Duration</th><th>Students</th><th>Status</th><th>Code</th><th>Actions</th></tr></thead>
            <tbody>
              {exams.map(e => (
                <tr key={e.id}>
                  <td style={{ fontWeight: 500 }}>{e.name}</td>
                  <td className="text-muted">{e.subject || '—'}</td>
                  <td className="text-muted">{e.scheduled_at ? new Date(e.scheduled_at).toLocaleString() : '—'}</td>
                  <td>{e.duration_min}min</td>
                  <td>{e.student_count || 0}</td>
                  <td><span className={`badge badge-${e.status}`}>{e.status}</span></td>
                  <td>
                    {e.code && (
                      <span className="font-mono" style={{ cursor: 'pointer', color: 'var(--color-student)', fontWeight: 600 }}
                        onClick={() => setShowCodeModal({ code: e.code, name: e.name })}>{e.code}</span>
                    )}
                  </td>
                  <td style={{ display: 'flex', gap: 4 }}>
                    <button className="btn btn-ghost" style={{ fontSize: 12, padding: '4px 8px' }}
                      onClick={() => openEdit(e)} disabled={e.status === 'active' || e.status === 'ended'}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Slide-over Form */}
      {showForm && (
        <>
          <div className="slide-over-backdrop" onClick={() => setShowForm(false)} />
          <div className="slide-over">
            <div className="slide-over-header">
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>{editExam ? 'Edit exam' : 'New exam'}</h3>
              <button className="btn btn-ghost" onClick={() => setShowForm(false)} style={{ padding: '4px 8px' }}>✕</button>
            </div>
            <form onSubmit={handleSubmit} className="slide-over-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              <div className="form-group"><label className="form-label">Exam name *</label><input className="form-input" required value={form.name} onChange={e => setForm({...form, name: e.target.value})} /></div>
              <div className="form-group"><label className="form-label">Subject</label><input className="form-input" value={form.subject} onChange={e => setForm({...form, subject: e.target.value})} /></div>
              <div className="form-group"><label className="form-label">Date & time *</label><input className="form-input" type="datetime-local" required value={form.scheduled_at} onChange={e => setForm({...form, scheduled_at: e.target.value})} /></div>
              <div style={{ display: 'flex', gap: 'var(--space-md)' }}>
                <div className="form-group" style={{ flex: 1 }}><label className="form-label">Duration (min) *</label><input className="form-input" type="number" min={10} max={360} required value={form.duration_min} onChange={e => setForm({...form, duration_min: e.target.value})} /></div>
                <div className="form-group" style={{ flex: 1 }}><label className="form-label">Max students</label><input className="form-input" type="number" value={form.max_students} onChange={e => setForm({...form, max_students: e.target.value})} /></div>
              </div>
              <div className="form-group"><label className="form-label">Instructions</label><textarea className="form-input" rows={4} value={form.instructions} onChange={e => setForm({...form, instructions: e.target.value})} /></div>
              <div className="slide-over-footer" style={{ padding: 0, borderTop: 'none' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? 'Saving...' : editExam ? 'Update' : 'Create exam'}</button>
              </div>
            </form>
          </div>
        </>
      )}

      {/* Code Modal */}
      {showCodeModal && (
        <div className="modal-backdrop" onClick={() => setShowCodeModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ textAlign: 'center' }}>
            <h3 style={{ marginBottom: 4 }}>Exam Created!</h3>
            <p className="text-secondary text-sm" style={{ marginBottom: 20 }}>{showCodeModal.name}</p>
            <div style={{
              fontSize: 36, fontWeight: 800, fontFamily: 'var(--font-mono)',
              letterSpacing: '0.15em', color: 'var(--color-student)',
              padding: '16px', background: 'var(--color-student-bg)',
              borderRadius: 'var(--radius-md)', marginBottom: 16,
            }}>{showCodeModal.code}</div>
            <button className="btn btn-primary" onClick={() => { copyCode(showCodeModal.code); }}>
              Copy to clipboard
            </button>
            <p className="text-muted text-xs" style={{ marginTop: 12 }}>Share this code with your students</p>
          </div>
        </div>
      )}
    </div>
  );
}
