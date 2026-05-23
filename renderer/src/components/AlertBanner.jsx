import React, { useEffect, useState } from 'react';

/**
 * High-risk alert banner that appears when a student hits CRITICAL risk level.
 * Pulsing red animation with "Review now" action.
 */
export default function AlertBanner({ alerts = [], onReview, onDismiss }) {
  if (alerts.length === 0) return null;

  return (
    <div style={{
      background: 'linear-gradient(90deg, rgba(153,27,27,0.2) 0%, rgba(239,68,68,0.15) 100%)',
      border: '1px solid rgba(239,68,68,0.3)',
      borderRadius: 'var(--radius-md)',
      padding: '12px 16px',
      animation: 'pulse 2s ease-in-out infinite',
      marginBottom: 'var(--space-md)',
    }}>
      {alerts.map((alert, i) => (
        <div key={i} style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 'var(--space-md)',
          padding: i > 0 ? '8px 0 0' : 0,
          borderTop: i > 0 ? '1px solid rgba(239,68,68,0.15)' : 'none',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 10, height: 10, borderRadius: '50%',
              background: '#ef4444', animation: 'pulse 1s infinite',
              boxShadow: '0 0 8px rgba(239,68,68,0.5)',
            }} />
            <span style={{ color: '#fca5a5', fontWeight: 600, fontSize: 14 }}>
              {alert.studentName} — CRITICAL risk detected
            </span>
          </div>
          <button className="btn" onClick={() => onReview?.(alert)} style={{
            background: 'rgba(239,68,68,0.2)', color: '#fca5a5',
            fontSize: 12, padding: '4px 12px', border: '1px solid rgba(239,68,68,0.3)',
            borderRadius: 'var(--radius-sm)',
          }}>
            Review now
          </button>
        </div>
      ))}
    </div>
  );
}
