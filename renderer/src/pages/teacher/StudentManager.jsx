import React, { useState, useEffect, useRef } from 'react';

export default function StudentManager() {
  const [students, setStudents] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvPreview, setCsvPreview] = useState([]);
  const [tempPwd, setTempPwd] = useState(null);
  const [form, setForm] = useState({ full_name: '', email: '', student_id: '' });
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => { loadStudents(); }, []);

  const loadStudents = async () => {
    try {
      const data = await window.electronAPI.listStudents();
      setStudents(data || []);
    } catch {}
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const result = await window.electronAPI.register({ fullName: form.full_name, email: form.email, studentId: form.student_id });
      if (result.tempPassword) setTempPwd({ name: form.full_name, password: result.tempPassword });
      setShowForm(false);
      setForm({ full_name: '', email: '', student_id: '' });
      loadStudents();
    } catch {} finally { setLoading(false); }
  };

  const handleCSV = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const lines = ev.target.result.split('\n').filter(l => l.trim());
      const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
      const rows = lines.slice(1).map(l => {
        const vals = l.split(',').map(v => v.trim());
        return { full_name: vals[headers.indexOf('full_name')] || '', student_id: vals[headers.indexOf('student_id')] || '', email: vals[headers.indexOf('email')] || '' };
      }).filter(r => r.email);
      setCsvPreview(rows);
      setShowImport(true);
    };
    reader.readAsText(file);
  };

  const confirmImport = async () => {
    setLoading(true);
    try {
      const results = await window.electronAPI.bulkImportStudents(csvPreview);
      // Generate CSV of passwords
      const csv = 'full_name,email,student_id,password\n' + results.filter(r => r.success).map(r => `${r.full_name},${r.email},${r.student_id},${r.tempPassword}`).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'generated-passwords.csv'; a.click();
      setShowImport(false);
      setCsvPreview([]);
      loadStudents();
    } catch {} finally { setLoading(false); }
  };

  const resetPassword = async (id, name) => {
    try {
      const result = await window.electronAPI.resetStudentPassword(id);
      setTempPwd({ name, password: result.tempPassword });
    } catch {}
  };

  return (
    <div className="animate-fadeIn">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-lg)' }}>
        <h2 style={{ fontSize: 22, fontWeight: 700 }}>Students</h2>
        <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
          <input type="file" accept=".csv" ref={fileRef} onChange={handleCSV} style={{ display: 'none' }} />
          <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}>📥 Bulk import CSV</button>
          <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ Add student</button>
        </div>
      </div>

      {students.length === 0 ? (
        <div className="empty-state card"><span>No students registered yet</span></div>
      ) : (
        <div className="table-container">
          <table>
            <thead><tr><th>Name</th><th>Student ID</th><th>Email</th><th>Created</th><th>Sessions</th><th>Last Active</th><th>Actions</th></tr></thead>
            <tbody>
              {students.map(s => (
                <tr key={s.id}>
                  <td style={{ fontWeight: 500 }}>{s.full_name}</td>
                  <td className="font-mono text-muted">{s.student_id}</td>
                  <td className="text-muted">{s.email}</td>
                  <td className="text-muted">{new Date(s.created_at).toLocaleDateString()}</td>
                  <td>{s.session_count || 0}</td>
                  <td className="text-muted">{s.last_login ? new Date(s.last_login).toLocaleDateString() : '—'}</td>
                  <td><button className="btn btn-ghost" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => resetPassword(s.id, s.full_name)}>Reset pwd</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Student Slide-over */}
      {showForm && (
        <>
          <div className="slide-over-backdrop" onClick={() => setShowForm(false)} />
          <div className="slide-over">
            <div className="slide-over-header">
              <h3 style={{ fontWeight: 700 }}>Add Student</h3>
              <button className="btn btn-ghost" onClick={() => setShowForm(false)} style={{ padding: '4px 8px' }}>✕</button>
            </div>
            <form onSubmit={handleAdd} className="slide-over-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              <div className="form-group"><label className="form-label">Full name *</label><input className="form-input" required value={form.full_name} onChange={e => setForm({...form, full_name: e.target.value})} /></div>
              <div className="form-group"><label className="form-label">Email *</label><input className="form-input" type="email" required value={form.email} onChange={e => setForm({...form, email: e.target.value})} /></div>
              <div className="form-group"><label className="form-label">Student ID *</label><input className="form-input" required value={form.student_id} onChange={e => setForm({...form, student_id: e.target.value})} /></div>
              <p className="text-muted text-xs">A temporary password will be auto-generated</p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? 'Adding...' : 'Add student'}</button>
              </div>
            </form>
          </div>
        </>
      )}

      {/* CSV Import Preview */}
      {showImport && (
        <div className="modal-backdrop" onClick={() => setShowImport(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
            <h3 style={{ marginBottom: 12 }}>Import Preview ({csvPreview.length} students)</h3>
            <div className="table-container" style={{ maxHeight: 300, overflow: 'auto', marginBottom: 16 }}>
              <table><thead><tr><th>Name</th><th>Student ID</th><th>Email</th></tr></thead>
                <tbody>{csvPreview.slice(0, 20).map((r, i) => (
                  <tr key={i}><td>{r.full_name}</td><td>{r.student_id}</td><td>{r.email}</td></tr>
                ))}</tbody>
              </table>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowImport(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={confirmImport} disabled={loading}>{loading ? 'Importing...' : 'Import & download passwords'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Temp Password Modal */}
      {tempPwd && (
        <div className="modal-backdrop" onClick={() => setTempPwd(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ textAlign: 'center' }}>
            <h3 style={{ marginBottom: 4 }}>Temporary Password</h3>
            <p className="text-secondary text-sm" style={{ marginBottom: 16 }}>{tempPwd.name}</p>
            <div style={{
              fontSize: 20, fontWeight: 700, fontFamily: 'var(--font-mono)',
              padding: '12px 20px', background: 'var(--color-bg-glass)',
              borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', marginBottom: 12,
            }}>{tempPwd.password}</div>
            <button className="btn btn-primary" onClick={() => { navigator.clipboard.writeText(tempPwd.password); }}>Copy to clipboard</button>
          </div>
        </div>
      )}
    </div>
  );
}
