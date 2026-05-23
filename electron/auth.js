/**
 * ExamGuard — Auth Module
 * 
 * JWT sign/verify, bcrypt hashing, brute-force protection.
 * JWT secret is stored in Electron safeStorage (OS keychain).
 * Tokens live exclusively in main process memory.
 */

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { safeStorage } = require('electron');

// In-memory token store (never persisted to disk)
let currentToken = null;
let jwtSecret = null;

/**
 * Initialize JWT secret from safeStorage, or generate and store a new one.
 */
function initSecret() {
  if (safeStorage.isEncryptionAvailable()) {
    try {
      const { app } = require('electron');
      const path = require('path');
      const fs = require('fs');
      const secretPath = path.join(app.getPath('userData'), '.jwt-secret');
      if (fs.existsSync(secretPath)) {
        const encrypted = fs.readFileSync(secretPath);
        jwtSecret = safeStorage.decryptString(encrypted);
      } else {
        jwtSecret = crypto.randomBytes(64).toString('hex');
        const encrypted = safeStorage.encryptString(jwtSecret);
        fs.writeFileSync(secretPath, encrypted);
      }
    } catch {
      jwtSecret = crypto.randomBytes(64).toString('hex');
    }
  } else {
    jwtSecret = crypto.randomBytes(64).toString('hex');
  }
  return jwtSecret;
}

function generateToken(userId, role) {
  if (!jwtSecret) throw new Error('JWT secret not initialized.');
  return jwt.sign({ sub: userId, role }, jwtSecret, { expiresIn: '8h', issuer: 'examguard' });
}

function verifyToken(token) {
  if (!jwtSecret) throw new Error('JWT secret not initialized.');
  if (!token) throw new Error('No token provided.');
  try {
    const decoded = jwt.verify(token, jwtSecret, { issuer: 'examguard' });
    return { userId: decoded.sub, role: decoded.role };
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw new Error('Session expired. Please log in again.');
    throw new Error('Invalid session token.');
  }
}

function hashPassword(plaintext) {
  return bcrypt.hashSync(plaintext, bcrypt.genSaltSync(12));
}

function checkPassword(plaintext, hash) {
  return bcrypt.compareSync(plaintext, hash);
}

/**
 * Check if account is locked. Uses dbGet helper from main.js.
 */
function checkLockout(db, email, dbGet) {
  const user = dbGet('SELECT locked_until FROM users WHERE email = ?', [email]);
  if (user && user.locked_until) {
    const now = Date.now();
    if (user.locked_until > now) {
      const minutesLeft = Math.ceil((user.locked_until - now) / 60000);
      const err = new Error(`Too many failed attempts. Try again in ${minutesLeft} minutes.`);
      err.code = 'LOCKED';
      err.minutesLeft = minutesLeft;
      throw err;
    }
  }
}

/**
 * Record a failed login attempt. Uses dbGet/dbRun helpers from main.js.
 */
function recordFailedAttempt(db, email, config, dbGet, dbRun) {
  const maxAttempts = config?.max_login_attempts || 5;
  const lockoutMinutes = config?.lockout_minutes || 15;
  const user = dbGet('SELECT failed_attempts FROM users WHERE email = ?', [email]);
  if (!user) return;
  const newCount = (user.failed_attempts || 0) + 1;
  if (newCount >= maxAttempts) {
    const lockUntil = Date.now() + (lockoutMinutes * 60 * 1000);
    dbRun('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE email = ?', [newCount, lockUntil, email]);
  } else {
    dbRun('UPDATE users SET failed_attempts = ? WHERE email = ?', [newCount, email]);
  }
}

function clearFailedAttempts(db, email, dbRun) {
  dbRun('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login = ? WHERE email = ?', [Date.now(), email]);
}

function setToken(token) { currentToken = token; }
function getToken() { return currentToken; }
function clearToken() { currentToken = null; }

module.exports = {
  initSecret, generateToken, verifyToken, hashPassword, checkPassword,
  checkLockout, recordFailedAttempt, clearFailedAttempts,
  setToken, getToken, clearToken,
};
