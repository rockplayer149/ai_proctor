/**
 * ExamGuard — Electron Main Process
 * 
 * Initializes SQLite (via sql.js WASM), JWT secret, Python sidecar, and all IPC handlers.
 * Manages system monitoring loops (clipboard, focus, screen capture).
 */

const { app, BrowserWindow, ipcMain, clipboard, desktopCapturer, screen, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const initSqlJs = require('sql.js');
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');

const auth = require('./auth');
const sidecar = require('./sidecar');

// ─── Globals ────────────────────────────────────────────
let mainWindow = null;
let db = null;
let config = null;
let clipboardHash = '';
let clipboardInterval = null;
let snapshotInterval = null;
const isDev = !app.isPackaged;

// System monitoring state
let tabSwitchCount = 0;
let timeAwaySeconds = 0;
let focusLostTs = null;
let isLocked = false;

// ─── Paths ──────────────────────────────────────────────
const projectRoot = path.join(__dirname, '..');
const configPath = isDev
  ? path.join(projectRoot, 'config.json')
  : path.join(process.resourcesPath, 'config.json');
const dbPath = isDev
  ? path.join(projectRoot, 'data', 'examguard.db')
  : path.join(app.getPath('userData'), 'examguard.db');

// ─── Helpers ────────────────────────────────────────────
function getSidecarUrl(endpoint) {
  const host = config?.sidecar_host || '127.0.0.1';
  const port = config?.sidecar_port || 8321;
  return `http://${host}:${port}${endpoint}`;
}

function loadConfig() {
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  } catch {
    config = {};
  }
  return config;
}

function saveDb() {
  if (!db) return;
  try {
    const data = db.export();
    const buffer = Buffer.from(data);
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
    fs.writeFileSync(dbPath, buffer);
  } catch (err) {
    console.error('DB save error:', err.message);
  }
}

// sql.js helper functions to match better-sqlite3 API style
function dbGet(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    if (stmt.step()) {
      const row = stmt.getAsObject();
      stmt.free();
      return row;
    }
    stmt.free();
    return null;
  } catch (err) {
    console.error('DB get error:', err.message, sql);
    return null;
  }
}

function dbAll(sql, params = []) {
  try {
    const results = [];
    const stmt = db.prepare(sql);
    stmt.bind(params);
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  } catch (err) {
    console.error('DB all error:', err.message, sql);
    return [];
  }
}

function dbRun(sql, params = []) {
  try {
    db.run(sql, params);
    saveDb();
    return { changes: db.getRowsModified() };
  } catch (err) {
    console.error('DB run error:', err.message, sql);
    throw err;
  }
}

async function initDatabase() {
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  const SQL = await initSqlJs();

  if (fs.existsSync(dbPath)) {
    const buffer = fs.readFileSync(dbPath);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON');

  // Run schema if tables don't exist
  const schemaPath = path.join(projectRoot, 'db', 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schema = fs.readFileSync(schemaPath, 'utf-8');
    const statements = schema.split(';').map(s => s.trim()).filter(s => s.length > 0);
    for (const stmt of statements) {
      try {
        db.run(stmt + ';');
      } catch (err) {
        if (!err.message.includes('already exists')) {
          console.warn(`DB init warning: ${err.message}`);
        }
      }
    }
  }

  // Replace placeholder hash
  const bcrypt = require('bcryptjs');
  const defaultUser = dbGet("SELECT password_hash FROM users WHERE id = 'teacher-default-001'");
  if (defaultUser && defaultUser.password_hash && defaultUser.password_hash.includes('PLACEHOLDER')) {
    const hash = bcrypt.hashSync('Admin@1234', bcrypt.genSaltSync(12));
    dbRun("UPDATE users SET password_hash = ? WHERE id = 'teacher-default-001'", [hash]);
  }

  saveDb();
  console.log('✅ Database initialized');
}

function requireAuth(requiredRole = null) {
  const token = auth.getToken();
  if (!token) throw new Error('Not authenticated');
  const { userId, role } = auth.verifyToken(token);
  if (requiredRole && role !== requiredRole) {
    throw new Error(`Access denied. Required role: ${requiredRole}`);
  }
  return { userId, role };
}

// ─── IPC: Auth Handlers ────────────────────────────────
function registerAuthHandlers() {
  ipcMain.handle('auth:login', async (_event, { email, password, role, examCode }) => {
    try {
      auth.checkLockout(db, email, dbGet);
      const user = dbGet('SELECT * FROM users WHERE email = ? AND role = ?', [email, role]);
      if (!user) {
        auth.recordFailedAttempt(db, email, config, dbGet, dbRun);
        throw new Error('INVALID_CREDENTIALS');
      }
      if (!auth.checkPassword(password, user.password_hash)) {
        auth.recordFailedAttempt(db, email, config, dbGet, dbRun);
        throw new Error('INVALID_CREDENTIALS');
      }

      let examId = null;
      if (role === 'student') {
        if (!examCode) throw new Error('EXAM_CODE_INVALID');
        const code = dbGet('SELECT * FROM exam_codes WHERE code = ? AND active = 1', [examCode.toUpperCase()]);
        if (!code) throw new Error('EXAM_CODE_INVALID');
        if (code.expires_at < Date.now()) throw new Error('EXAM_CODE_INVALID');
        const exam = dbGet('SELECT * FROM exams WHERE id = ?', [code.exam_id]);
        if (!exam) throw new Error('EXAM_CODE_INVALID');
        if (exam.status === 'draft') throw new Error('EXAM_NOT_STARTED');
        if (exam.status === 'ended' || exam.status === 'archived') throw new Error('EXAM_CODE_INVALID');
        examId = code.exam_id;
      }

      auth.clearFailedAttempts(db, email, dbRun);
      const token = auth.generateToken(user.id, user.role);
      auth.setToken(token);

      return {
        token,
        user: {
          id: user.id, email: user.email, role: user.role, fullName: user.full_name,
          studentId: user.student_id,
          forcePasswordChange: user.force_password_change === 1,
          examId,
        },
      };
    } catch (err) {
      const error = new Error(err.message || 'Login failed');
      error.code = err.code || err.message;
      if (err.minutesLeft) error.minutesLeft = err.minutesLeft;
      throw error;
    }
  });

  ipcMain.handle('auth:logout', async () => { auth.clearToken(); return { success: true }; });

  ipcMain.handle('auth:me', async () => {
    const token = auth.getToken();
    if (!token) return null;
    try {
      const { userId } = auth.verifyToken(token);
      const user = dbGet('SELECT id, email, role, full_name, student_id, force_password_change FROM users WHERE id = ?', [userId]);
      if (!user) { auth.clearToken(); return null; }
      return { id: user.id, email: user.email, role: user.role, fullName: user.full_name, studentId: user.student_id, forcePasswordChange: user.force_password_change === 1 };
    } catch { auth.clearToken(); return null; }
  });

  ipcMain.handle('auth:register', async (_event, { fullName, email, studentId, password }) => {
    requireAuth('teacher');
    const tempPassword = password || generateTempPassword();
    const hash = auth.hashPassword(tempPassword);
    const id = `student-${uuidv4()}`;
    try {
      dbRun('INSERT INTO users (id, email, password_hash, role, full_name, student_id, force_password_change, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        [id, email, hash, 'student', fullName, studentId, Date.now()]);
      return { id, email, tempPassword: password ? undefined : tempPassword };
    } catch (err) {
      if (err.message.includes('UNIQUE')) throw new Error('A user with this email already exists');
      throw err;
    }
  });

  ipcMain.handle('auth:change-password', async (_event, { currentPassword, newPassword }) => {
    const { userId } = requireAuth();
    const user = dbGet('SELECT password_hash FROM users WHERE id = ?', [userId]);
    if (!user) throw new Error('User not found');
    if (!auth.checkPassword(currentPassword, user.password_hash)) throw new Error('Current password is incorrect');
    const newHash = auth.hashPassword(newPassword);
    dbRun('UPDATE users SET password_hash = ?, force_password_change = 0 WHERE id = ?', [newHash, userId]);
    return { success: true };
  });
}

// ─── IPC: Session Handlers ─────────────────────────────
function registerSessionHandlers() {
  ipcMain.handle('start-session', async (_event, params) => {
    requireAuth('student');
    try { const res = await axios.post(getSidecarUrl('/session/start'), params); return res.data; }
    catch (err) { throw new Error(err.response?.data?.detail || 'Failed to start session'); }
  });
  ipcMain.handle('end-session', async (_event, params) => {
    requireAuth();
    try { const res = await axios.post(getSidecarUrl('/session/end'), params); return res.data; }
    catch (err) { throw new Error(err.response?.data?.detail || 'Failed to end session'); }
  });
  ipcMain.handle('get-status', async () => {
    try { const res = await axios.get(getSidecarUrl('/status')); return res.data; }
    catch { return { composite: 0, level: 'low', modules: {}, session_id: null }; }
  });
  ipcMain.handle('get-report', async (_event, sessionId) => {
    requireAuth();
    try { const res = await axios.get(getSidecarUrl('/session/report'), { params: { session_id: sessionId } }); return res.data; }
    catch (err) { throw new Error(err.response?.data?.detail || 'Failed to get report'); }
  });
}

// ─── IPC: Events ───────────────────────────────────────
function registerEventHandlers() {
  ipcMain.handle('key-event', async (_event, keyEvent) => {
    try { await axios.post(getSidecarUrl('/events'), { type: 'key_event', severity: 'low', metadata: JSON.stringify(keyEvent) }); } catch {}
  });
  ipcMain.handle('system-event', async (_event, systemEvent) => {
    try { await axios.post(getSidecarUrl('/events'), { type: systemEvent.type, severity: systemEvent.severity || 'medium', metadata: JSON.stringify(systemEvent) }); } catch {}
  });
}

// ─── IPC: Exams (local DB — shared with auth) ─────────
function generateExamCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  return code;
}

function registerExamHandlers() {
  ipcMain.handle('exam:create', async (_event, examData) => {
    const { userId } = requireAuth('teacher');
    const id = `exam-${uuidv4()}`;
    dbRun(
      `INSERT INTO exams (id, name, subject, created_by, scheduled_at, duration_min, instructions, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, examData.name, examData.subject || null, userId,
       examData.scheduled_at || Date.now(), examData.duration_min || 60,
       examData.instructions || null, examData.status || 'draft']
    );
    return { id, ...examData };
  });

  ipcMain.handle('exam:list', async () => {
    requireAuth('teacher');
    return dbAll('SELECT * FROM exams ORDER BY rowid DESC');
  });

  ipcMain.handle('exam:update', async (_event, examData) => {
    requireAuth('teacher');
    const fields = [];
    const params = [];
    for (const key of ['name', 'subject', 'scheduled_at', 'duration_min', 'instructions', 'status']) {
      if (examData[key] !== undefined) { fields.push(`${key} = ?`); params.push(examData[key]); }
    }
    if (fields.length > 0) {
      params.push(examData.id);
      dbRun(`UPDATE exams SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    return dbGet('SELECT * FROM exams WHERE id = ?', [examData.id]);
  });

  ipcMain.handle('exam:generate-code', async (_event, examId) => {
    requireAuth('teacher');
    const code = generateExamCode();
    const expiresAt = Date.now() + (24 * 60 * 60 * 1000); // 24 hours
    const { userId } = requireAuth('teacher');
    dbRun(
      'INSERT INTO exam_codes (code, exam_id, created_by, expires_at) VALUES (?, ?, ?, ?)',
      [code, examId, userId, expiresAt]
    );
    return { code, expires_at: expiresAt };
  });

  ipcMain.handle('exam:list-codes', async (_event, examId) => {
    requireAuth('teacher');
    return dbAll('SELECT * FROM exam_codes WHERE exam_id = ? ORDER BY rowid DESC', [examId]);
  });
}

// ─── IPC: Students ─────────────────────────────────────
function registerStudentHandlers() {
  ipcMain.handle('students:list', async () => {
    requireAuth('teacher');
    return dbAll(`SELECT u.id, u.email, u.full_name, u.student_id, u.created_at, u.last_login,
      (SELECT COUNT(*) FROM sessions s WHERE s.student_id = u.id) AS session_count
      FROM users u WHERE u.role = 'student' ORDER BY u.full_name`);
  });
  ipcMain.handle('students:bulk-import', async (_event, students) => {
    requireAuth('teacher');
    const results = [];
    for (const s of students) {
      const tempPassword = generateTempPassword();
      const hash = auth.hashPassword(tempPassword);
      const id = `student-${uuidv4()}`;
      try {
        dbRun('INSERT INTO users (id, email, password_hash, role, full_name, student_id, force_password_change, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
          [id, s.email, hash, 'student', s.full_name, s.student_id, Date.now()]);
        results.push({ ...s, id, tempPassword, success: true });
      } catch (err) { results.push({ ...s, success: false, error: err.message }); }
    }
    return results;
  });
  ipcMain.handle('students:reset-password', async (_event, studentId) => {
    requireAuth('teacher');
    const tempPassword = generateTempPassword();
    const hash = auth.hashPassword(tempPassword);
    dbRun('UPDATE users SET password_hash = ?, force_password_change = 1 WHERE id = ? AND role = ?', [hash, studentId, 'student']);
    return { tempPassword };
  });
  ipcMain.handle('students:deactivate', async (_event, studentId) => {
    requireAuth('teacher');
    dbRun("UPDATE users SET email = email || '.deactivated.' || ? WHERE id = ? AND role = 'student'", [String(Date.now()), studentId]);
    return { success: true };
  });
}

// ─── IPC: Sessions/Reports ─────────────────────────────
function registerReportHandlers() {
  ipcMain.handle('sessions:list', async (_event, filters) => {
    requireAuth('teacher');
    let sql = `SELECT s.*, u.full_name AS student_name, u.student_id AS student_code,
      e.name AS exam_name, e.subject AS exam_subject
      FROM sessions s JOIN users u ON u.id = s.student_id JOIN exams e ON e.id = s.exam_id`;
    const params = [];
    if (filters?.examId) { sql += ' WHERE s.exam_id = ?'; params.push(filters.examId); }
    sql += ' ORDER BY s.started_at DESC LIMIT 100';
    return dbAll(sql, params);
  });
  ipcMain.handle('sessions:report', async (_event, sessionId) => {
    requireAuth('teacher');
    const session = dbGet(`SELECT s.*, u.full_name AS student_name, u.student_id AS student_code,
      e.name AS exam_name, e.subject AS exam_subject
      FROM sessions s JOIN users u ON u.id = s.student_id JOIN exams e ON e.id = s.exam_id WHERE s.id = ?`, [sessionId]);
    const events = dbAll('SELECT * FROM events WHERE session_id = ? ORDER BY ts ASC', [sessionId]);
    return { session, events };
  });
}

// ─── IPC: Config ────────────────────────────────────────
function registerConfigHandlers() {
  ipcMain.handle('config:get', async () => { requireAuth('teacher'); return config; });
  ipcMain.handle('config:update', async (_event, newConfig) => {
    requireAuth('teacher');
    config = { ...config, ...newConfig };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    return config;
  });
}

// ─── IPC: System Monitoring ─────────────────────────────
function registerSystemHandlers() {
  // Get cumulative system stats
  ipcMain.handle('system:get-stats', async () => {
    return {
      tabSwitchCount,
      timeAwaySeconds: Math.round(timeAwaySeconds * 10) / 10,
      isLocked,
    };
  });

  // Multi-monitor detection
  ipcMain.handle('system:get-displays', async () => {
    const displays = screen.getAllDisplays();
    return displays.length;
  });

  // Process scanner
  ipcMain.handle('system:scan-processes', async () => {
    const suspicious = [];
    const targets = ['obs64', 'obs', 'OBS', 'CamtasiaStudio', 'Camtasia', 'TeamViewer',
      'AnyDesk', 'anydesk', 'ScreenRecorder', 'zoom', 'discord', 'vlc'];
    try {
      const output = execSync('tasklist /FO CSV /NH', { encoding: 'utf-8', timeout: 5000 });
      const lines = output.split('\n');
      for (const line of lines) {
        const match = line.match(/"([^"]+)\.exe"/);
        if (match) {
          const proc = match[1];
          for (const target of targets) {
            if (proc.toLowerCase().includes(target.toLowerCase())) {
              suspicious.push(proc);
              break;
            }
          }
        }
      }
    } catch {}
    return [...new Set(suspicious)];
  });

  // Keyboard lockdown
  ipcMain.handle('exam:lockdown-start', async () => {
    if (isLocked) return { locked: true };
    isLocked = true;
    try {
      globalShortcut.register('Alt+Tab', () => {
        axios.post(getSidecarUrl('/events'), { type: 'focus_lost', severity: 'high', metadata: JSON.stringify({ method: 'Alt+Tab blocked' }) }).catch(() => {});
      });
      globalShortcut.register('PrintScreen', () => {
        axios.post(getSidecarUrl('/events'), { type: 'screen_capture_attempt', severity: 'high', metadata: JSON.stringify({ method: 'PrintScreen blocked' }) }).catch(() => {});
      });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setAlwaysOnTop(true, 'screen-saver');
      }
    } catch (err) {
      console.warn('Lockdown partial:', err.message);
    }
    return { locked: true };
  });

  ipcMain.handle('exam:lockdown-stop', async () => {
    isLocked = false;
    try {
      globalShortcut.unregisterAll();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setAlwaysOnTop(false);
      }
    } catch {}
    return { locked: false };
  });
}

// ─── System Monitoring ─────────────────────────────────
function startSystemMonitoring() {
  clipboardInterval = setInterval(() => {
    try {
      const text = clipboard.readText();
      const hash = require('crypto').createHash('md5').update(text || '').digest('hex');
      if (hash !== clipboardHash) {
        clipboardHash = hash;
        axios.post(getSidecarUrl('/events'), { type: 'clipboard_changed', severity: 'medium', metadata: JSON.stringify({ textLength: (text || '').length }) }).catch(() => {});
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('system-event:push', { type: 'clipboard_changed' });
      }
    } catch {}
  }, 500);

  if (config?.save_screen_snapshots) {
    const intervalMs = (config?.snapshot_interval_seconds || 10) * 1000;
    snapshotInterval = setInterval(async () => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 640, height: 360 } });
        if (sources.length > 0) {
          const thumbnail = sources[0].thumbnail.toDataURL();
          await axios.post(getSidecarUrl('/events'), { type: 'screen_snapshot', severity: 'low', metadata: JSON.stringify({ image: thumbnail }) }).catch(() => {});
        }
      } catch {}
    }, intervalMs);
  }
}

function stopSystemMonitoring() {
  if (clipboardInterval) clearInterval(clipboardInterval);
  if (snapshotInterval) clearInterval(snapshotInterval);
}

function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  let password = '';
  for (let i = 0; i < 12; i++) password += chars.charAt(Math.floor(Math.random() * chars.length));
  return password;
}

// ─── App Lifecycle ──────────────────────────────────────
app.whenReady().then(async () => {
  console.log('🛡️  ExamGuard starting...\n');
  loadConfig();
  await initDatabase();
  auth.initSecret();

  try { await sidecar.startSidecar(config); }
  catch (err) { console.warn('⚠️  Sidecar failed to start:', err.message); }

  mainWindow = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1024, minHeight: 680,
    fullscreenable: true, title: 'ExamGuard', backgroundColor: '#0a0e1a',
    webPreferences: { nodeIntegration: false, contextIsolation: true, preload: path.join(__dirname, 'preload.js'), sandbox: false },
  });

  registerAuthHandlers();
  registerSessionHandlers();
  registerEventHandlers();
  registerExamHandlers();
  registerStudentHandlers();
  registerReportHandlers();
  registerConfigHandlers();

  mainWindow.on('blur', () => {
    tabSwitchCount++;
    focusLostTs = Date.now();
    axios.post(getSidecarUrl('/events'), { type: 'focus_lost', severity: 'high', metadata: JSON.stringify({ ts: Date.now(), count: tabSwitchCount }) }).catch(() => {});
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('system-event:push', { type: 'focus_lost', tabSwitchCount });
  });
  mainWindow.on('focus', () => {
    if (focusLostTs) {
      const away = (Date.now() - focusLostTs) / 1000;
      timeAwaySeconds += away;
      focusLostTs = null;
    }
    axios.post(getSidecarUrl('/events'), { type: 'focus_regained', severity: 'low', metadata: JSON.stringify({ ts: Date.now(), totalAway: timeAwaySeconds }) }).catch(() => {});
  });

  registerSystemHandlers();
  startSystemMonitoring();

  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  console.log('✅ ExamGuard ready\n');
});

app.on('before-quit', async () => {
  console.log('\n🛑 ExamGuard shutting down...');
  try {
    const activeSessions = dbAll("SELECT id FROM sessions WHERE status = 'active'");
    for (const session of activeSessions) {
      try { await axios.post(getSidecarUrl('/session/end'), { session_id: session.id }); } catch {}
    }
  } catch {}
  stopSystemMonitoring();
  await sidecar.stopSidecar();
  if (db) { saveDb(); db.close(); db = null; }
  console.log('✅ Shutdown complete');
});

app.on('window-all-closed', () => { app.quit(); });
