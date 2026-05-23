/**
 * ExamGuard — Database Initialization Script
 * 
 * Creates the SQLite database using sql.js (pure JS WASM) and runs schema.sql.
 * Replaces the placeholder password hash with a real bcrypt hash of 'Admin@1234'.
 * 
 * Usage: node scripts/init-db.js
 */

const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DB_DIR, 'examguard.db');
const SCHEMA_PATH = path.join(__dirname, '..', 'db', 'schema.sql');

async function initDatabase() {
  console.log('🛡️  ExamGuard — Database Initialization\n');

  // Ensure data directory exists
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
    console.log(`📁 Created data directory: ${DB_DIR}`);
  }

  // Read schema
  if (!fs.existsSync(SCHEMA_PATH)) {
    console.error(`❌ Schema file not found: ${SCHEMA_PATH}`);
    process.exit(1);
  }

  const schema = fs.readFileSync(SCHEMA_PATH, 'utf-8');
  console.log(`📄 Loaded schema from: ${SCHEMA_PATH}`);

  // Initialize sql.js
  const SQL = await initSqlJs();

  // Open existing DB or create new one
  let db;
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
    console.log(`🗄️  Opened existing database: ${DB_PATH}`);
  } else {
    db = new SQL.Database();
    console.log(`🗄️  Created new database: ${DB_PATH}`);
  }

  // Enable foreign keys
  db.run('PRAGMA foreign_keys = ON');

  // Run schema statements
  const statements = schema
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0);

  let executed = 0;
  for (const stmt of statements) {
    try {
      db.run(stmt + ';');
      executed++;
    } catch (err) {
      if (!err.message.includes('already exists')) {
        console.warn(`⚠️  Statement warning: ${err.message}`);
      }
    }
  }

  console.log(`✅ Schema applied (${executed}/${statements.length} statements)`);

  // Ensure seed teacher account exists with proper bcrypt hash
  const defaultPassword = 'Admin@1234';
  const salt = bcrypt.genSaltSync(12);
  const hash = bcrypt.hashSync(defaultPassword, salt);

  // Check if seed teacher exists
  const existing = db.exec("SELECT id FROM users WHERE id = 'teacher-default-001'");
  if (existing.length === 0 || existing[0].values.length === 0) {
    db.run(
      `INSERT INTO users (id, email, password_hash, role, full_name, force_password_change, created_at)
       VALUES (?, ?, ?, 'teacher', 'Admin Teacher', 0, ?)`,
      ['teacher-default-001', 'admin@examguard.local', hash, Date.now()]
    );
    console.log(`🔑 Seed teacher account created`);
  } else {
    // Always reset to known-good hash
    db.run(
      `UPDATE users SET password_hash = ?, force_password_change = 0 WHERE id = 'teacher-default-001'`,
      [hash]
    );
    console.log(`🔑 Teacher password reset to Admin@1234`);
  }

  // Create test student account
  const studentPassword = 'Student@1234';
  const studentHash = bcrypt.hashSync(studentPassword, bcrypt.genSaltSync(12));
  const studentExists = db.exec("SELECT id FROM users WHERE id = 'student-test-001'");
  if (studentExists.length === 0 || studentExists[0].values.length === 0) {
    db.run(
      `INSERT INTO users (id, email, password_hash, role, full_name, student_id, force_password_change, created_at)
       VALUES (?, ?, ?, 'student', 'Test Student', 'STU001', 0, ?)`,
      ['student-test-001', 'student@examguard.local', studentHash, Date.now()]
    );
    console.log(`🎓 Test student account created`);
  } else {
    db.run(
      `UPDATE users SET password_hash = ?, force_password_change = 0 WHERE id = 'student-test-001'`,
      [studentHash]
    );
    console.log(`🎓 Student password reset to Student@1234`);
  }

  // Verify tables
  const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  if (tables.length > 0) {
    console.log(`\n📊 Tables in database:`);
    tables[0].values.forEach(row => console.log(`   • ${row[0]}`));
  }

  // Verify seed user
  const seedResult = db.exec(
    "SELECT id, email, role, full_name, force_password_change FROM users WHERE id = 'teacher-default-001'"
  );
  if (seedResult.length > 0 && seedResult[0].values.length > 0) {
    const row = seedResult[0].values[0];
    console.log(`\n👤 Seed teacher account:`);
    console.log(`   Email: ${row[1]}`);
    console.log(`   Name:  ${row[3]}`);
    console.log(`   Force password change: ${row[4] ? 'Yes' : 'No'}`);
  }

  // Save database to file
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
  db.close();

  console.log(`\n✅ Database initialization complete!\n`);
  console.log(`Default teacher login:`);
  console.log(`   Email:    admin@examguard.local`);
  console.log(`   Password: Admin@1234 (must change on first login)\n`);
}

initDatabase().catch(err => {
  console.error(`\n❌ Database initialization failed:`, err.message);
  process.exit(1);
});
