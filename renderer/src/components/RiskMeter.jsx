import React from 'react';

/**
 * Animated circular risk score gauge (0-100).
 * Color shifts from green → amber → red → dark red based on thresholds.
 */
export default function RiskMeter({ score = 0, size = 120, strokeWidth = 8 }) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = (score / 100) * circumference;
  const center = size / 2;

  const getColor = (s) => {
    if (s >= 81) return '#991b1b';
    if (s >= 61) return '#ef4444';
    if (s >= 31) return '#f59e0b';
    return '#22c55e';
  };

  const getLevel = (s) => {
    if (s >= 81) return 'CRITICAL';
    if (s >= 61) return 'HIGH';
    if (s >= 31) return 'MEDIUM';
    return 'LOW';
  };

  const color = getColor(score);

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        {/* Background track */}
        <circle cx={center} cy={center} r={radius}
          fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={strokeWidth} />
        {/* Progress arc */}
        <circle cx={center} cy={center} r={radius}
          fill="none" stroke={color} strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - progress}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.6s ease, stroke 0.4s ease' }} />
        {/* Glow effect */}
        <circle cx={center} cy={center} r={radius}
          fill="none" stroke={color} strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - progress}
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 6px ${color}40)`, transition: 'all 0.6s ease' }} />
      </svg>
      {/* Score text overlay */}
      <div style={{
        position: 'relative', marginTop: -size + 4, width: size, height: size,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: size * 0.28, fontWeight: 800, color, transition: 'color 0.4s', fontFamily: 'var(--font-mono)' }}>
          {Math.round(score)}
        </span>
        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--color-text-muted)', letterSpacing: '0.08em' }}>
          {getLevel(score)}
        </span>
      </div>
    </div>
  );
}
