import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export default function AuthGuard({ children, requiredRole }) {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', background: 'var(--color-bg-primary)',
      }}>
        <div className="spinner" style={{
          width: 32, height: 32,
          border: '3px solid rgba(255,255,255,0.1)',
          borderTopColor: 'var(--color-student)',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite',
        }} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (requiredRole && user.role !== requiredRole) {
    const home = user.role === 'teacher' ? '/teacher' : '/student';
    return <Navigate to={home} replace />;
  }

  return children;
}
