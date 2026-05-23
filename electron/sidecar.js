/**
 * ExamGuard — Python Sidecar Manager
 * 
 * Spawns and manages the Python FastAPI process (uvicorn).
 * Binds ONLY to 127.0.0.1 for security.
 * Provides healthcheck with retries, and clean shutdown.
 */

const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

let sidecarProcess = null;
let isRunning = false;

/**
 * Get the path to the Python executable.
 * In development, uses the venv Python. In production, uses bundled sidecar.
 */
function getPythonPath() {
  const { app } = require('electron');
  
  // Production: use bundled PyInstaller binary
  if (app.isPackaged) {
    const sidecarName = process.platform === 'win32' ? 'examguard-sidecar.exe' : 'examguard-sidecar';
    return path.join(process.resourcesPath, 'sidecar', sidecarName);
  }
  
  // Development: try venv Python first, then system Python
  const projectRoot = path.join(__dirname, '..');
  const venvPaths = [
    path.join(projectRoot, 'python', 'venv', 'Scripts', 'python.exe'), // Windows
    path.join(projectRoot, 'python', 'venv', 'bin', 'python'),         // Linux/Mac
  ];
  
  for (const p of venvPaths) {
    if (fs.existsSync(p)) return p;
  }
  
  // Fallback to system Python
  return process.platform === 'win32' ? 'python' : 'python3';
}

/**
 * Spawn the Python FastAPI sidecar process.
 * @param {object} config - App configuration (contains sidecar_port, sidecar_host)
 * @returns {Promise<void>}
 */
async function startSidecar(config) {
  if (isRunning) {
    console.log('ℹ️  Sidecar already running');
    return;
  }

  const host = config?.sidecar_host || '127.0.0.1';
  const port = config?.sidecar_port || 8321;
  const pythonPath = getPythonPath();
  const { app } = require('electron');

  console.log(`🐍 Starting Python sidecar...`);
  console.log(`   Python: ${pythonPath}`);
  console.log(`   Binding: ${host}:${port}`);

  const projectRoot = path.join(__dirname, '..');
  const pythonDir = path.join(projectRoot, 'python');

  if (app.isPackaged) {
    // Production: run bundled binary directly
    sidecarProcess = spawn(pythonPath, [], {
      env: {
        ...process.env,
        EXAMGUARD_HOST: host,
        EXAMGUARD_PORT: String(port),
        EXAMGUARD_DB_PATH: path.join(app.getPath('userData'), 'examguard.db'),
        EXAMGUARD_CONFIG_PATH: path.join(process.resourcesPath, 'config.json'),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } else {
    // Development: run via uvicorn
    sidecarProcess = spawn(pythonPath, [
      '-m', 'uvicorn',
      'main:app',
      '--host', host,
      '--port', String(port),
      '--reload',
    ], {
      cwd: pythonDir,
      env: {
        ...process.env,
        EXAMGUARD_HOST: host,
        EXAMGUARD_PORT: String(port),
        EXAMGUARD_DB_PATH: path.join(projectRoot, 'data', 'examguard.db'),
        EXAMGUARD_CONFIG_PATH: path.join(projectRoot, 'config.json'),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }

  // Log sidecar output
  sidecarProcess.stdout.on('data', (data) => {
    console.log(`[sidecar] ${data.toString().trim()}`);
  });

  sidecarProcess.stderr.on('data', (data) => {
    console.log(`[sidecar:err] ${data.toString().trim()}`);
  });

  sidecarProcess.on('error', (err) => {
    console.error(`❌ Sidecar process error:`, err.message);
    isRunning = false;
  });

  sidecarProcess.on('exit', (code, signal) => {
    console.log(`🐍 Sidecar exited (code: ${code}, signal: ${signal})`);
    isRunning = false;
    sidecarProcess = null;
  });

  // Wait for healthcheck
  await waitForHealthcheck(host, port, 15000);
  isRunning = true;
  console.log(`✅ Sidecar is healthy and ready`);
}

/**
 * Poll the /status endpoint until it responds or timeout.
 * @param {string} host
 * @param {number} port
 * @param {number} timeoutMs - Maximum wait time in milliseconds
 * @returns {Promise<void>}
 */
function waitForHealthcheck(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const interval = 500; // Poll every 500ms

    function check() {
      if (Date.now() - startTime > timeoutMs) {
        reject(new Error(`Sidecar healthcheck timed out after ${timeoutMs}ms`));
        return;
      }

      const req = http.request({
        hostname: host,
        port: port,
        path: '/status',
        method: 'GET',
        timeout: 2000,
      }, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          if (res.statusCode === 200) {
            resolve();
          } else {
            setTimeout(check, interval);
          }
        });
      });

      req.on('error', () => {
        setTimeout(check, interval);
      });

      req.on('timeout', () => {
        req.destroy();
        setTimeout(check, interval);
      });

      req.end();
    }

    check();
  });
}

/**
 * Stop the sidecar process cleanly.
 * Sends SIGTERM, waits 3 seconds, then SIGKILL if still running.
 * @returns {Promise<void>}
 */
async function stopSidecar() {
  if (!sidecarProcess || !isRunning) {
    return;
  }

  console.log('🛑 Stopping sidecar...');

  return new Promise((resolve) => {
    const killTimer = setTimeout(() => {
      if (sidecarProcess) {
        console.log('⚠️  Force-killing sidecar (SIGKILL)');
        sidecarProcess.kill('SIGKILL');
      }
      resolve();
    }, 3000);

    sidecarProcess.once('exit', () => {
      clearTimeout(killTimer);
      isRunning = false;
      sidecarProcess = null;
      console.log('✅ Sidecar stopped');
      resolve();
    });

    // Try graceful shutdown first
    if (process.platform === 'win32') {
      sidecarProcess.kill(); // Windows doesn't support SIGTERM well
    } else {
      sidecarProcess.kill('SIGTERM');
    }
  });
}

/**
 * Check if sidecar is currently running.
 * @returns {boolean}
 */
function isSidecarRunning() {
  return isRunning;
}

module.exports = {
  startSidecar,
  stopSidecar,
  isSidecarRunning,
};
