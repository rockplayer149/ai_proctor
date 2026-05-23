import React, { useState, useEffect } from 'react';

export default function Settings() {
  const [config, setConfig] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => { loadConfig(); }, []);

  const loadConfig = async () => {
    try {
      const data = await window.electronAPI.getConfig();
      setConfig(data);
    } catch {}
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await window.electronAPI.updateConfig(config);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {} finally { setSaving(false); }
  };

  const update = (key, value) => setConfig(prev => ({ ...prev, [key]: value }));
  const updateNested = (parent, key, value) => setConfig(prev => ({ ...prev, [parent]: { ...prev[parent], [key]: value } }));

  if (!config) return <div className="empty-state"><span>Loading settings...</span></div>;

  const sections = [
    {
      title: 'Gaze Detection', items: [
        { label: 'Off-screen threshold (degrees)', key: 'gaze_off_screen_threshold_deg', type: 'number', min: 5, max: 45 },
        { label: 'Minimum duration (seconds)', key: 'gaze_off_screen_min_seconds', type: 'number', min: 1, max: 10, step: 0.5 },
      ]
    },
    {
      title: 'Audio Detection', items: [
        { label: 'Voice detection min duration (seconds)', key: 'voice_detection_min_seconds', type: 'number', min: 0.5, max: 5, step: 0.5 },
        { label: 'Enable voice transcription', key: 'voice_transcription', type: 'toggle' },
      ]
    },
    {
      title: 'AI Answer Detection', items: [
        { label: 'Check interval (seconds)', key: 'ai_answer_check_interval_seconds', type: 'number', min: 10, max: 120 },
        { label: 'Flag threshold (0-100)', key: 'ai_answer_flag_threshold', type: 'number', min: 0, max: 100 },
        { label: 'Ollama endpoint', key: 'ollama_endpoint', type: 'text' },
        { label: 'Ollama model', key: 'ollama_model', type: 'text' },
      ]
    },
    {
      title: 'Risk Thresholds', items: [
        { label: 'Amber (medium) threshold', key: 'risk_thresholds.amber', type: 'number', min: 10, max: 50 },
        { label: 'Red (high) threshold', key: 'risk_thresholds.red', type: 'number', min: 40, max: 80 },
        { label: 'Critical threshold', key: 'risk_thresholds.critical', type: 'number', min: 60, max: 100 },
      ]
    },
    {
      title: 'Security', items: [
        { label: 'Max login attempts', key: 'max_login_attempts', type: 'number', min: 3, max: 10 },
        { label: 'Lockout duration (minutes)', key: 'lockout_minutes', type: 'number', min: 5, max: 60 },
      ]
    },
    {
      title: 'Features', items: [
        { label: 'Save screen snapshots', key: 'save_screen_snapshots', type: 'toggle' },
        { label: 'Snapshot interval (seconds)', key: 'snapshot_interval_seconds', type: 'number', min: 5, max: 60 },
        { label: 'Kiosk mode', key: 'kiosk_mode', type: 'toggle' },
      ]
    },
  ];

  const getValue = (key) => {
    if (key.includes('.')) {
      const [p, k] = key.split('.');
      return config[p]?.[k];
    }
    return config[key];
  };

  const setValue = (key, val) => {
    if (key.includes('.')) {
      const [p, k] = key.split('.');
      updateNested(p, k, val);
    } else {
      update(key, val);
    }
  };

  return (
    <div className="animate-fadeIn">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-lg)' }}>
        <h2 style={{ fontSize: 22, fontWeight: 700 }}>Settings</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {saved && <span className="text-sm" style={{ color: 'var(--color-risk-low)' }}>✓ Saved</span>}
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)', maxWidth: 640 }}>
        {sections.map(section => (
          <div key={section.title} className="card" style={{ padding: 'var(--space-md)' }}>
            <h3 style={{ fontSize: 15, fontWeight: 600, marginBottom: 'var(--space-md)', color: 'var(--color-text-primary)' }}>
              {section.title}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              {section.items.map(item => (
                <div key={item.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                  <label className="text-sm text-secondary" style={{ flex: 1 }}>{item.label}</label>
                  {item.type === 'toggle' ? (
                    <button onClick={() => setValue(item.key, !getValue(item.key))}
                      style={{
                        width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
                        background: getValue(item.key) ? 'var(--color-student)' : 'var(--color-bg-glass)',
                        position: 'relative', transition: 'background 0.2s',
                      }}>
                      <div style={{
                        width: 18, height: 18, borderRadius: '50%', background: 'white',
                        position: 'absolute', top: 3, transition: 'left 0.2s',
                        left: getValue(item.key) ? 23 : 3,
                      }} />
                    </button>
                  ) : item.type === 'text' ? (
                    <input className="form-input" style={{ width: 200 }}
                      value={getValue(item.key) || ''} onChange={e => setValue(item.key, e.target.value)} />
                  ) : (
                    <input className="form-input" type="number" style={{ width: 100, textAlign: 'center' }}
                      min={item.min} max={item.max} step={item.step || 1}
                      value={getValue(item.key) || 0} onChange={e => setValue(item.key, parseFloat(e.target.value))} />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
