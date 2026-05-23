import { useState, useCallback } from 'react';

/**
 * Session state management hook.
 * Handles starting, ending, and tracking active proctoring sessions.
 */
export function useSession() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const startSession = useCallback(async ({ examId, studentId, examCode }) => {
    setLoading(true);
    setError(null);
    try {
      const result = await window.electronAPI.startSession({ exam_id: examId, student_id: studentId, exam_code: examCode });
      setSession(result);
      return result;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const endSession = useCallback(async () => {
    if (!session?.session_id) return null;
    setLoading(true);
    try {
      const result = await window.electronAPI.endSession({ session_id: session.session_id });
      setSession(null);
      return result;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  return { session, loading, error, startSession, endSession };
}
