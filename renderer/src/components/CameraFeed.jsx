import React, { useRef, useEffect } from 'react';

/**
 * Live webcam feed component with overlay capability.
 * Accepts an existing MediaStream or creates its own.
 */
export default function CameraFeed({ stream, width = '100%', showOverlay = true, videoRef: externalRef }) {
  const internalRef = useRef(null);
  const videoRef = externalRef || internalRef;

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div style={{ position: 'relative', width, background: '#000', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
      <video ref={videoRef} autoPlay muted playsInline
        style={{ width: '100%', display: 'block', transform: 'scaleX(-1)' }} />
      {showOverlay && (
        <div style={{
          position: 'absolute', bottom: 8, left: 8, right: 8,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(0,0,0,0.6)', padding: '4px 10px',
            borderRadius: 'var(--radius-full)', fontSize: 11, color: '#fff',
          }}>
            <div style={{
              width: 6, height: 6, borderRadius: '50%',
              background: '#ef4444', animation: 'pulse 1.5s infinite',
            }} />
            LIVE
          </div>
        </div>
      )}
    </div>
  );
}
