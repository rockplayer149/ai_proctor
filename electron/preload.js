/**
 * ExamGuard — Preload Script
 * 
 * Exposes a safe, limited API to the renderer via contextBridge.
 * No raw IPC, no Node APIs, no direct access to main process.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ─── Auth ──────────────────────────────────────────────
  login: (credentials) => ipcRenderer.invoke('auth:login', credentials),
  logout: () => ipcRenderer.invoke('auth:logout'),
  me: () => ipcRenderer.invoke('auth:me'),
  register: (userData) => ipcRenderer.invoke('auth:register', userData),
  changePassword: (passwords) => ipcRenderer.invoke('auth:change-password', passwords),

  // ─── Session ───────────────────────────────────────────
  startSession: (params) => ipcRenderer.invoke('start-session', params),
  endSession: (params) => ipcRenderer.invoke('end-session', params),
  getStatus: () => ipcRenderer.invoke('get-status'),
  getReport: (sessionId) => ipcRenderer.invoke('get-report', sessionId),

  // ─── Events ────────────────────────────────────────────
  sendKeyEvent: (event) => ipcRenderer.invoke('key-event', event),
  sendSystemEvent: (event) => ipcRenderer.invoke('system-event', event),

  // ─── Exam Management ──────────────────────────────────
  createExam: (examData) => ipcRenderer.invoke('exam:create', examData),
  listExams: () => ipcRenderer.invoke('exam:list'),
  updateExam: (examData) => ipcRenderer.invoke('exam:update', examData),
  generateCode: (examId) => ipcRenderer.invoke('exam:generate-code', examId),
  listCodes: (examId) => ipcRenderer.invoke('exam:list-codes', examId),

  // ─── Student Management ────────────────────────────────
  listStudents: () => ipcRenderer.invoke('students:list'),
  bulkImportStudents: (students) => ipcRenderer.invoke('students:bulk-import', students),
  resetStudentPassword: (studentId) => ipcRenderer.invoke('students:reset-password', studentId),
  deactivateStudent: (studentId) => ipcRenderer.invoke('students:deactivate', studentId),

  // ─── Sessions & Reports ────────────────────────────────
  listSessions: (filters) => ipcRenderer.invoke('sessions:list', filters),
  getSessionReport: (sessionId) => ipcRenderer.invoke('sessions:report', sessionId),

  // ─── Settings ──────────────────────────────────────────
  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (config) => ipcRenderer.invoke('config:update', config),

  // ─── Alerts (pushed from main process) ─────────────────
  onAlert: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('alert:critical', handler);
    // Return cleanup function
    return () => ipcRenderer.removeListener('alert:critical', handler);
  },

  // ─── System Events (pushed from main process) ──────────
  onSystemEvent: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('system-event:push', handler);
    return () => ipcRenderer.removeListener('system-event:push', handler);
  },

  // ─── System Monitoring ─────────────────────────────────
  getSystemStats: () => ipcRenderer.invoke('system:get-stats'),
  getDisplayCount: () => ipcRenderer.invoke('system:get-displays'),
  scanProcesses: () => ipcRenderer.invoke('system:scan-processes'),
  startLockdown: () => ipcRenderer.invoke('exam:lockdown-start'),
  stopLockdown: () => ipcRenderer.invoke('exam:lockdown-stop'),
});
