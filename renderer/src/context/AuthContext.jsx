import React, { createContext, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  // Restore session on mount
  useEffect(() => {
    async function restoreSession() {
      try {
        if (window.electronAPI) {
          const userData = await window.electronAPI.me();
          if (userData) {
            setUser(userData);
            setToken('restored'); // Token lives in main process
          }
        }
      } catch {
        setUser(null);
        setToken(null);
      } finally {
        setLoading(false);
      }
    }
    restoreSession();
  }, []);

  const login = useCallback(async (credentials) => {
    if (!window.electronAPI) {
      throw { code: 'IPC_ERROR', message: 'App service not available. Please launch via Electron (npm run dev).' };
    }
    const result = await window.electronAPI.login(credentials);
    setUser(result.user);
    setToken(result.token);
    return result;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (window.electronAPI) {
        await window.electronAPI.logout();
      }
    } catch { /* best effort */ }
    setUser(null);
    setToken(null);
    navigate('/login');
  }, [navigate]);

  const isAuthenticated = !!user && !!token;
  const isStudent = isAuthenticated && user?.role === 'student';
  const isTeacher = isAuthenticated && user?.role === 'teacher';

  return (
    <AuthContext.Provider value={{
      user, token, login, logout, loading,
      isAuthenticated, isStudent, isTeacher,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
