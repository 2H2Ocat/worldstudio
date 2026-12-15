/* ============================================================================
 * MapBuilder Suite — Cross-Platform Local App & Wi-Fi Sync Server (server.js)
 * Zero external npm packages required. Works on Windows / macOS / Linux.
 * Usage: node server.js
 * ============================================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'userdata');
const AUTOSAVE_DIR = path.join(DATA_DIR, 'autosave');
const STAMPS_DIR = path.join(DATA_DIR, 'stamps');
const EXPORTS_DIR = path.join(DATA_DIR, 'exports');

[DATA_DIR, AUTOSAVE_DIR, STAMPS_DIR, EXPORTS_DIR].forEach((d) => {
  fs.mkdirSync(d, { recursive: true });
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function safeId(raw) {
  return Buffer.from(String(raw || 'default'), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((net) => {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push('http://' + net.address + ':' + port);
      }
    });
  });
  return urls;
}

function readMetaList(dir) {
  const items = [];
  if (!fs.existsSync(dir)) return items;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.meta')) continue;
    try {
      const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
      if (lines[0]) {
        items.push({ key: lines[0], updatedAt: Number(lines[1]) || 0 });
      }
    } catch (_) {}
  }
  return items;
}

function writeStoreRecord(dir, key, updatedAt, rawBody) {
  const sid = safeId(key);
  const jsonPath = path.join(dir, sid + '.json');
  const tmpPath = jsonPath + '.tmp';
  const metaPath = path.join(dir, sid + '.meta');
  fs.writeFileSync(tmpPath, rawBody);
  fs.renameSync(tmpPath, jsonPath);
  fs.writeFileSync(metaPath, String(key) + '\n' + String(updatedAt || Date.now()), 'utf8');
}

function deleteStoreRecord(dir, key) {
  const sid = safeId(key);
  for (const ext of ['.json', '.meta']) {
    const p = path.join(dir, sid + ext);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

function collectBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Updated-At, X-Filename'
  });
  res.end(body);
}

let activePort = 8787;

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Updated-At, X-Filename'
      });
      res.end();
      return;
    }

    const parsed = new URL(req.url, 'http://127.0.0.1');
    const pathname = parsed.pathname;

    if (pathname === '/api/ping' && req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        port: activePort,
        lanUrls: getLanUrls(activePort),
        serverTime: Date.now()
      });
      return;
    }

    if (pathname === '/api/autosave' && req.method === 'GET') {
      sendJson(res, 200, { items: readMetaList(AUTOSAVE_DIR) });
      return;
    }

    if (pathname.startsWith('/api/autosave/')) {
      const key = decodeURIComponent(pathname.slice('/api/autosave/'.length));
      const sid = safeId(key);
      const jsonPath = path.join(AUTOSAVE_DIR, sid + '.json');

      if (req.method === 'GET') {
        if (!fs.existsSync(jsonPath)) {
          sendJson(res, 404, { error: 'Not found' });
          return;
        }
        const buf = fs.readFileSync(jsonPath);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': buf.length,
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(buf);
        return;
      }

      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await collectBody(req);
        const updatedAt = Number(req.headers['x-updated-at']) || Date.now();
        writeStoreRecord(AUTOSAVE_DIR, key, updatedAt, body);
        sendJson(res, 200, { ok: true, key, updatedAt });
        return;
      }

      if (req.method === 'DELETE') {
        deleteStoreRecord(AUTOSAVE_DIR, key);
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    if (pathname === '/api/stamps' && req.method === 'GET') {
      sendJson(res, 200, { items: readMetaList(STAMPS_DIR) });
      return;
    }

    if (pathname.startsWith('/api/stamps/')) {
      const key = decodeURIComponent(pathname.slice('/api/stamps/'.length));
      const sid = safeId(key);
      const jsonPath = path.join(STAMPS_DIR, sid + '.json');

      if (req.method === 'GET') {
        if (!fs.existsSync(jsonPath)) {
          sendJson(res, 404, { error: 'Not found' });
          return;
        }
        const buf = fs.readFileSync(jsonPath);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': buf.length,
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(buf);
        return;
      }

      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await collectBody(req);
        const updatedAt = Number(req.headers['x-updated-at']) || Date.now();
        writeStoreRecord(STAMPS_DIR, key, updatedAt, body);
        sendJson(res, 200, { ok: true, key, updatedAt });
        return;
      }

      if (req.method === 'DELETE') {
        deleteStoreRecord(STAMPS_DIR, key);
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    if (pathname === '/api/export-wsmap' && req.method === 'POST') {
      const body = await collectBody(req);
      const rawName = decodeURIComponent(req.headers['x-filename'] || ('worldstudio_' + Date.now() + '.wsmap.json'));
      const cleanName = path.basename(rawName).replace(/[<>:"/\\|?*]+/g, '_');
      const outPath = path.join(EXPORTS_DIR, cleanName);
      fs.writeFileSync(outPath, body);
      sendJson(res, 200, { ok: true, savedPath: outPath });
      return;
    }

    // Static file serving
    let relPath = decodeURIComponent(pathname);
    if (relPath === '/' || relPath === '') relPath = '/index.html';
    const fullPath = path.resolve(ROOT_DIR, '.' + relPath);
    if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      sendJson(res, 404, { error: 'File not found' });
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const buf = fs.readFileSync(fullPath);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': buf.length,
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  } catch (err) {
    sendJson(res, 500, { error: String(err && err.message || err) });
  }
});

function startListen(port) {
  activePort = port;
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < 8799) {
      startListen(port + 1);
    } else {
      console.error('Server error:', err);
    }
  });
  server.listen(port, '0.0.0.0', () => {
    const localUrl = 'http://127.0.0.1:' + port + '/index.html';
    const lan = getLanUrls(port);
    console.log('=====================================================');
    console.log(' MapBuilder Suite — 로컬 앱 & Wi-Fi 동기화 서버 실행됨');
    console.log(' PC 접속 주소      : ' + localUrl);
    if (lan.length > 0) {
      console.log(' 아이패드 Wi-Fi 주소: ' + lan.join(' , '));
    }
    console.log(' 데이터 저장 경로  : ' + DATA_DIR);
    console.log('=====================================================');

    if (!process.argv.includes('--no-open')) {
      if (process.platform === 'darwin') {
        spawn('open', [localUrl], { detached: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'win32') {
        spawn('cmd', ['/c', 'start', '', localUrl], { detached: true, stdio: 'ignore' }).unref();
      }
    }
  });
}

startListen(8787);
