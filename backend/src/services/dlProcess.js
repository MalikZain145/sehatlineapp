// Starts the Python deep-learning triage service (dl-service/) as a child of
// the Node server, so a single `node server.js` brings the whole stack up.
// Best-effort: if Python is missing or the service is already running, Node
// keeps working and the client falls back to rule-based scoring.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const env = require('../config/env');

const DL_DIR = path.join(__dirname, '..', '..', '..', 'dl-service');
let child = null;

function ping(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url}/health`, { timeout: 1200 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// Try each Python launcher in turn. spawn() does not throw for a missing
// binary (it emits 'error' later), so wait briefly for 'error'/'spawn'.
function trySpawn(bin, args) {
  return new Promise((resolve) => {
    let c;
    try {
      c = spawn(bin, args, { cwd: DL_DIR, stdio: 'ignore', shell: false, windowsHide: true });
    } catch (e) { return resolve(null); }
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    c.once('error', () => done(null));
    c.once('spawn', () => {
      // Started — but a Python without uvicorn/fastapi exits at once.
      const t = setTimeout(() => done(c), 1500);
      c.once('exit', () => { clearTimeout(t); done(null); });
    });
  });
}

async function launch() {
  const port = (env.dlServiceUrl.match(/:(\d+)/) || [, '8000'])[1];
  const args = ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', String(port), '--log-level', 'warning'];
  const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  for (const bin of candidates) {
    const c = await trySpawn(bin, args);
    if (c) return c;
  }
  return null;
}

async function startDlService(logger) {
  if (!env.dlAutoStart) return;
  // The Python service is optional: without the dl-service folder the backend
  // simply uses the clinical rule score.
  if (!fs.existsSync(DL_DIR)) return;

  // If something is already serving on the port, don't spawn a duplicate.
  if (await ping(env.dlServiceUrl)) {
    logger?.info?.(`DL triage service already running at ${env.dlServiceUrl}`);
    return;
  }

  child = await launch();
  if (!child) {
    logger?.warn?.('Could not start the Python DL service (python not found) - using rule-based fallback.');
    return;
  }

  // Give uvicorn a few seconds to bind, then report.
  const deadline = Date.now() + 12000;
  const check = async () => {
    if (await ping(env.dlServiceUrl)) {
      logger?.success?.(`DL triage service up at ${env.dlServiceUrl}`);
      return;
    }
    if (Date.now() < deadline) return setTimeout(check, 800);
    logger?.warn?.('DL service did not respond in time - using rule-based fallback until it is up.');
  };
  setTimeout(check, 1500);

  // Clean up the child when Node exits.
  const kill = () => { try { child && child.kill(); } catch (e) { /* ignore */ } };
  process.on('exit', kill);
  process.on('SIGINT', () => { kill(); process.exit(0); });
  process.on('SIGTERM', () => { kill(); process.exit(0); });
}

module.exports = { startDlService };
