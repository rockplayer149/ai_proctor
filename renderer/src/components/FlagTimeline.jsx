import React from 'react';

/**
 * Chronological list of flagged events with severity badges and timestamps.
 */
export default function FlagTimeline({ events = [] }) {
  const getIcon = (type) => {
    const icons = {
      focus_lost: '👁️', clipboard_changed: '📋', gaze_off_screen: '👀',
      no_face_detected: '🚫', multiple_faces: '👥', phone_detected: '📱',
      book_detected: '📖', voice_detected: '🎤', multiple_speakers: '🗣️',
      paste_pattern: '📝', abnormal_typing_speed: '⌨️', typing_inconsistency: '⚡',
      ai_generated: '🤖', manual_flag: '🚩', multiple_persons: '👥',
      background_noise_spike: '🔊', focus_regained: '✅',
    };
    return icons[type] || '⚠️';
  };

  const formatTime = (ts) => {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  if (events.length === 0) {
    return (
      <div className="empty-state" style={{ padding: 'var(--space-lg)' }}>
        <span className="text-muted text-sm">No flagged events</span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {events.map((event, i) => (
        <div key={event.id || i} style={{
          display: 'flex', alignItems: 'flex-start', gap: 12,
          padding: '10px 14px', borderRadius: 'var(--radius-sm)',
          borderLeft: `3px solid ${
            event.severity === 'critical' ? 'var(--color-risk-critical)' :
            event.severity === 'high' ? 'var(--color-risk-high)' :
            event.severity === 'medium' ? 'var(--color-risk-medium)' :
            'var(--color-border)'
          }`,
          background: event.severity === 'critical' || event.severity === 'high'
            ? 'rgba(239,68,68,0.04)' : 'transparent',
          transition: 'background 0.2s',
        }}>
          <span style={{ fontSize: 16, lineHeight: 1 }}>{getIcon(event.type)}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--color-text-primary)' }}>
                {event.type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
              </span>
              <span className={`badge badge-${event.severity}`}>{event.severity}</span>
            </div>
            <span className="text-muted text-xs">{formatTime(event.ts)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
