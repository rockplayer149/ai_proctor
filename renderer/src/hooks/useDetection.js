import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Polls the Python sidecar /status endpoint every `intervalMs` milliseconds.
 * Returns the latest detection status with composite score and per-module breakdown.
 */
export function useDetection(intervalMs = 2000, enabled = true) {
  const [status, setStatus] = useState({
    composite: 0,
    level: 'low',
    modules: {},
    session_id: null,
  });
  const [error, setError] = useState(null);
  const timerRef = useRef(null);

  const fetchStatus = useCallback(async () => {
    try {
      if (window.electronAPI) {
        const data = await window.electronAPI.getStatus();
        setStatus(data);
        setError(null);
      }
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;

    fetchStatus(); // Initial fetch
    timerRef.current = setInterval(fetchStatus, intervalMs);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [fetchStatus, intervalMs, enabled]);

  return { status, error, refresh: fetchStatus };
}
