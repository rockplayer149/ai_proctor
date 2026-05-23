-- ExamGuard Database Schema
-- SQLite database for auth, exam management, proctoring sessions, and event logging

-- ============================================================
-- Auth & user management
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id                    TEXT PRIMARY KEY,
  email                 TEXT UNIQUE NOT NULL,
  password_hash         TEXT NOT NULL,
  role                  TEXT NOT NULL CHECK(role IN ('student','teacher')),
  full_name             TEXT NOT NULL,
  student_id            TEXT,
  force_password_change INTEGER DEFAULT 0,
  failed_attempts       INTEGER DEFAULT 0,
  locked_until          INTEGER,
  created_at            INTEGER NOT NULL,
  last_login            INTEGER
);

-- ============================================================
-- Exam management
-- ============================================================
CREATE TABLE IF NOT EXISTS exams (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  subject       TEXT,
  created_by    TEXT NOT NULL REFERENCES users(id),
  scheduled_at  INTEGER,
  duration_min  INTEGER NOT NULL DEFAULT 60,
  instructions  TEXT,
  question_file TEXT,
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK(status IN ('draft','active','ended','archived'))
);

-- ============================================================
-- Exam join codes
-- ============================================================
CREATE TABLE IF NOT EXISTS exam_codes (
  code         TEXT PRIMARY KEY,
  exam_id      TEXT NOT NULL REFERENCES exams(id),
  created_by   TEXT NOT NULL REFERENCES users(id),
  expires_at   INTEGER NOT NULL,
  max_students INTEGER DEFAULT 100,
  active       INTEGER DEFAULT 1
);

-- ============================================================
-- Proctoring sessions
-- ============================================================
CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,
  exam_id       TEXT NOT NULL REFERENCES exams(id),
  student_id    TEXT NOT NULL REFERENCES users(id),
  started_at    INTEGER NOT NULL,
  ended_at      INTEGER,
  final_score   REAL,
  status        TEXT DEFAULT 'active'
                CHECK(status IN ('active','ended','flagged','critical'))
);

-- ============================================================
-- Flagged events
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL REFERENCES sessions(id),
  ts            INTEGER NOT NULL,
  type          TEXT NOT NULL,
  severity      TEXT NOT NULL CHECK(severity IN ('low','medium','high','critical')),
  score         REAL,
  metadata      TEXT
);

-- ============================================================
-- Screen snapshots (optional)
-- ============================================================
CREATE TABLE IF NOT EXISTS snapshots (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL REFERENCES sessions(id),
  ts            INTEGER NOT NULL,
  image_b64     TEXT
);

-- ============================================================
-- Indexes for performance
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_sessions_exam ON sessions(exam_id);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student_id);
CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS idx_exam_codes_exam ON exam_codes(exam_id);
CREATE INDEX IF NOT EXISTS idx_users_email_role ON users(email, role);

-- ============================================================
-- Seed default teacher account
-- The password hash is a placeholder; init-db.js replaces it
-- with a real bcrypt hash of 'Admin@1234' on first run.
-- ============================================================
INSERT OR IGNORE INTO users (id, email, password_hash, role, full_name,
  force_password_change, created_at)
VALUES (
  'teacher-default-001',
  'admin@examguard.local',
  '$2b$12$PLACEHOLDER_HASH_REPLACE_ON_FIRST_RUN',
  'teacher',
  'Admin Teacher',
  1,
  CAST(strftime('%s','now') AS INTEGER) * 1000
);
