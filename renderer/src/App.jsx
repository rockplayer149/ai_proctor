import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AuthGuard from './components/AuthGuard';
import LoginPage from './pages/auth/LoginPage';
import ChangePassword from './pages/auth/ChangePassword';
import StudentHome from './pages/student/StudentHome';
import PreExamCheck from './pages/student/PreExamCheck';
import ExamView from './pages/student/ExamView';
import TeacherDashboard from './pages/teacher/TeacherDashboard';
import Overview from './pages/teacher/Overview';
import ExamManager from './pages/teacher/ExamManager';
import LiveMonitor from './pages/teacher/LiveMonitor';
import SessionReport from './pages/teacher/SessionReport';
import StudentManager from './pages/teacher/StudentManager';
import Settings from './pages/teacher/Settings';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/change-password" element={
        <AuthGuard><ChangePassword /></AuthGuard>
      } />

      {/* Student routes */}
      <Route path="/student" element={
        <AuthGuard requiredRole="student"><StudentHome /></AuthGuard>
      } />
      <Route path="/student/pre-check" element={
        <AuthGuard requiredRole="student"><PreExamCheck /></AuthGuard>
      } />
      <Route path="/student/exam" element={
        <AuthGuard requiredRole="student"><ExamView /></AuthGuard>
      } />

      {/* Teacher routes */}
      <Route path="/teacher" element={
        <AuthGuard requiredRole="teacher"><TeacherDashboard /></AuthGuard>
      }>
        <Route index element={<Overview />} />
        <Route path="exams" element={<ExamManager />} />
        <Route path="monitor" element={<LiveMonitor />} />
        <Route path="reports/:sessionId?" element={<SessionReport />} />
        <Route path="students" element={<StudentManager />} />
        <Route path="settings" element={<Settings />} />
      </Route>

      {/* Catch-all */}
      <Route path="*" element={<Navigate to="/login" />} />
    </Routes>
  );
}
