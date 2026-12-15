/* ==========================================================================
   WorldStudio + MapBuilder Suite — 통합 로컬 앱 & Wi-Fi 자동 동기화 허브 (server.cjs)
   - 외부 npm 패키지 의존성 0 (순수 Node 내장 모듈만으로 Windows / macOS / Linux 구동)
   - 지원 기능:
     1) WorldStudio 멀티 세계관 & 에셋 실시간 Wi-Fi 동기화 (/api/ws/* + 6자리 보안 PIN)
     2) MapBuilder 폴더 보관함 & 커스텀 스탬프 동기화 (/api/autosave, /api/stamps, /api/ping)
     3) 아이패드 오프라인 홈 화면 앱(PWA) 설치 및 전체 정적 파일 서빙
   ========================================================================== */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'userdata');
const WS_WORLDS_DIR = path.join(DATA_DIR, 'ws_worlds');
const WS_ASSETS_DIR = path.join(DATA_DIR, 'ws_assets');
const WS_META_FILE = path.join(DATA_DIR, 'ws_hub_index.json');
const WS_PIN_FILE = path.join(DATA_DIR, 'ws_pin.txt');

const MB_AUTOSAVE_DIR = path.join(DATA_DIR, 'autosave');
const MB_STAMPS_DIR = path.join(DATA_DIR, 'stamps');
const MB_EXPORTS_DIR = path.join(DATA_DIR, 'exports');
const LEGACY_MB_EXPORTS_DIR = path.join(ROOT_DIR, 'mapbuilder', 'userdata', 'exports');
const WS_PIN_LOCK_FILE = path.join(DATA_DIR, 'ws_require_pin.txt');

[DATA_DIR, WS_WORLDS_DIR, WS_ASSETS_DIR, MB_AUTOSAVE_DIR, MB_STAMPS_DIR, MB_EXPORTS_DIR].forEach((dir) => {
  fs.mkdirSync(dir, { recursive: true });
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4'
};

function safeId(raw) {
  return Buffer.from(String(raw || 'default'), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function loadOrCreatePin() {
  try {
    if (fs.existsSync(WS_PIN_FILE)) {
      const existing = fs.readFileSync(WS_PIN_FILE, 'utf8').trim();
      if (/^\d{6}$/.test(existing)) return existing;
    }
  } catch (_) {}
  const pin = String(crypto.randomInt(100000, 999999));
  fs.writeFileSync(WS_PIN_FILE, pin, 'utf8');
  return pin;
}

let hubPin = loadOrCreatePin();
let requirePinLock = fs.existsSync(WS_PIN_LOCK_FILE) && fs.readFileSync(WS_PIN_LOCK_FILE, 'utf8').trim() === '1';

function listSharedExportFiles() {
  const dirs = [MB_EXPORTS_DIR, LEGACY_MB_EXPORTS_DIR];
  const seen = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.toLowerCase().endsWith('.json')) continue;
      const fp = path.join(dir, f);
      try {
        const st = fs.statSync(fp);
        if (!st.isFile()) continue;
        const prev = seen.get(f);
        if (!prev || st.mtimeMs > prev.updatedAt) {
          seen.set(f, {
            name: f,
            size: st.size,
            updatedAt: Math.round(st.mtimeMs),
            fullPath: fp
          });
        }
      } catch (_) {}
    }
  }
  return Array.from(seen.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

function loadHubIndex() {
  try {
    if (fs.existsSync(WS_META_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WS_META_FILE, 'utf8'));
      return {
        worlds: parsed.worlds || {},
        deletedWorlds: parsed.deletedWorlds || {},
        assets: parsed.assets || {}
      };
    }
  } catch (_) {}
  return { worlds: {}, deletedWorlds: {}, assets: {} };
}

let hubIndex = loadHubIndex();

function saveHubIndex() {
  const tmp = WS_META_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(hubIndex, null, 2), 'utf8');
  fs.renameSync(tmp, WS_META_FILE);
}

function getLanUrls(port) {
  const list = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((net) => {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        const u = 'http://' + net.address + ':' + port;
        if (net.address.startsWith('192.168.') || net.address.startsWith('10.')) {
          list.unshift(u);
        } else {
          list.push(u);
        }
      }
    });
  });
  return list;
}

function isLoopbackAddress(addr) {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function collectBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-WS-Pin, X-Deleted-At, X-Updated-At, X-Filename'
};

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  }, CORS_HEADERS));
  res.end(body);
}

function checkPinAuth(req, res) {
  if (!requirePinLock) return true;
  if (isLoopbackAddress(req.socket && req.socket.remoteAddress)) return true;
  const headerPin = String(req.headers['x-ws-pin'] || '').trim();
  if (headerPin && headerPin === hubPin) return true;
  sendJson(res, 401, { ok: false, error: 'INVALID_PIN' });
  return false;
}

/* MapBuilder 호환 스토어 헬퍼 */
function readMbMetaList(dir) {
  const items = [];
  if (!fs.existsSync(dir)) return items;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.meta')) continue;
    try {
      const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
      if (lines[0]) items.push({ key: lines[0], updatedAt: Number(lines[1]) || 0 });
    } catch (_) {}
  }
  return items;
}

function writeMbRecord(dir, key, updatedAt, rawBuf) {
  const sid = safeId(key);
  const jsonPath = path.join(dir, sid + '.json');
  const tmpPath = jsonPath + '.tmp';
  const metaPath = path.join(dir, sid + '.meta');
  fs.writeFileSync(tmpPath, rawBuf);
  fs.renameSync(tmpPath, jsonPath);
  fs.writeFileSync(metaPath, String(key) + '\n' + String(updatedAt || Date.now()), 'utf8');
}

function deleteMbRecord(dir, key) {
  const sid = safeId(key);
  for (const ext of ['.json', '.meta']) {
    const p = path.join(dir, sid + ext);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

function createWorldStudioServer() {
  let activePort = 8780;

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS);
        res.end();
        return;
      }

      const parsed = new URL(req.url, 'http://127.0.0.1');
      const pathname = parsed.pathname;

      /* ---- 1. WorldStudio LAN Auto-Sync API (/api/ws/*) ---- */
      if (pathname === '/api/ws/local-bootstrap' && req.method === 'GET') {
        const loopback = isLoopbackAddress(req.socket && req.socket.remoteAddress);
        sendJson(res, 200, {
          ok: true,
          port: activePort,
          lanUrls: getLanUrls(activePort),
          isLoopback: loopback,
          requirePin: requirePinLock,
          pin: loopback ? hubPin : null
        });
        return;
      }

      if (pathname === '/api/ws/assets' && req.method === 'GET') {
        if (!checkPinAuth(req, res)) return;
        sendJson(res, 200, { ok: true, assetIds: Object.keys(hubIndex.assets) });
        return;
      }

      if (pathname === '/api/ws/manifest' && req.method === 'GET') {
        if (!checkPinAuth(req, res)) return;
        sendJson(res, 200, {
          ok: true,
          serverTime: new Date().toISOString(),
          worlds: hubIndex.worlds,
          deletedWorlds: hubIndex.deletedWorlds,
          assetIds: Object.keys(hubIndex.assets)
        });
        return;
      }

      if (pathname.startsWith('/api/ws/worlds/')) {
        if (!checkPinAuth(req, res)) return;
        const worldId = decodeURIComponent(pathname.slice('/api/ws/worlds/'.length));
        const sid = safeId(worldId);
        const filePath = path.join(WS_WORLDS_DIR, sid + '.json');

        if (req.method === 'GET') {
          if (!fs.existsSync(filePath)) {
            sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
            return;
          }
          const buf = fs.readFileSync(filePath);
          res.writeHead(200, Object.assign({
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': buf.length,
            'Cache-Control': 'no-store'
          }, CORS_HEADERS));
          res.end(buf);
          return;
        }

        if (req.method === 'PUT' || req.method === 'POST') {
          const bodyBuf = await collectBody(req);
          const payload = JSON.parse(bodyBuf.toString('utf8'));
          const prev = hubIndex.worlds[worldId];
          const nextRev = (prev ? (prev.revision || 0) : 0) + 1;
          const nowIso = payload.updatedAt || new Date().toISOString();

          const tmp = filePath + '.tmp';
          fs.writeFileSync(tmp, JSON.stringify({
            worldId,
            revision: nextRev,
            updatedAt: nowIso,
            state: payload.state
          }), 'utf8');
          fs.renameSync(tmp, filePath);

          hubIndex.worlds[worldId] = {
            worldId,
            title: payload.title || (payload.state && payload.state.meta && payload.state.meta.projectTitle) || '세계관',
            updatedAt: nowIso,
            revision: nextRev
          };
          delete hubIndex.deletedWorlds[worldId];
          saveHubIndex();

          sendJson(res, 200, { ok: true, worldId, revision: nextRev, updatedAt: nowIso });
          return;
        }

        if (req.method === 'DELETE') {
          const delAt = String(req.headers['x-deleted-at'] || new Date().toISOString());
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
          delete hubIndex.worlds[worldId];
          hubIndex.deletedWorlds[worldId] = delAt;
          saveHubIndex();
          sendJson(res, 200, { ok: true, worldId, deletedAt: delAt });
          return;
        }
      }

      if (pathname.startsWith('/api/ws/assets/')) {
        if (!checkPinAuth(req, res)) return;
        const assetId = decodeURIComponent(pathname.slice('/api/ws/assets/'.length));
        const sid = safeId(assetId);
        const assetPath = path.join(WS_ASSETS_DIR, sid + '.dat');

        if (req.method === 'GET') {
          if (!fs.existsSync(assetPath)) {
            sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
            return;
          }
          const buf = fs.readFileSync(assetPath);
          res.writeHead(200, Object.assign({
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Length': buf.length,
            'Cache-Control': 'public, max-age=31536000'
          }, CORS_HEADERS));
          res.end(buf);
          return;
        }

        if (req.method === 'PUT' || req.method === 'POST') {
          const bodyBuf = await collectBody(req);
          const tmp = assetPath + '.tmp';
          fs.writeFileSync(tmp, bodyBuf);
          fs.renameSync(tmp, assetPath);
          hubIndex.assets[assetId] = Date.now();
          saveHubIndex();
          sendJson(res, 200, { ok: true, assetId });
          return;
        }
      }

      /* ---- 2. MapBuilder 호환 동기화 & 공용 exports API (/api/ping, /api/exports, /api/autosave, /api/stamps) ---- */
      if (pathname === '/api/ping' && req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          wsSync: true,
          requirePin: requirePinLock,
          port: activePort,
          lanUrls: getLanUrls(activePort),
          serverTime: Date.now()
        });
        return;
      }

      if (pathname === '/api/exports' && req.method === 'GET') {
        if (!checkPinAuth(req, res)) return;
        const items = listSharedExportFiles().map((it) => ({
          name: it.name,
          size: it.size,
          updatedAt: it.updatedAt
        }));
        sendJson(res, 200, { ok: true, items });
        return;
      }

      if (pathname.startsWith('/api/exports/') && req.method === 'GET') {
        if (!checkPinAuth(req, res)) return;
        const wantedName = path.basename(decodeURIComponent(pathname.slice('/api/exports/'.length)));
        const match = listSharedExportFiles().find((it) => it.name === wantedName);
        if (!match || !fs.existsSync(match.fullPath)) {
          sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
          return;
        }
        const buf = fs.readFileSync(match.fullPath);
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': buf.length,
          'Cache-Control': 'no-store'
        }, CORS_HEADERS));
        res.end(buf);
        return;
      }

      if (pathname === '/api/autosave' && req.method === 'GET') {
        sendJson(res, 200, { items: readMbMetaList(MB_AUTOSAVE_DIR) });
        return;
      }

      if (pathname.startsWith('/api/autosave/')) {
        const key = decodeURIComponent(pathname.slice('/api/autosave/'.length));
        const jsonPath = path.join(MB_AUTOSAVE_DIR, safeId(key) + '.json');
        if (req.method === 'GET') {
          if (!fs.existsSync(jsonPath)) return sendJson(res, 404, { error: 'Not found' });
          const buf = fs.readFileSync(jsonPath);
          res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length }, CORS_HEADERS));
          res.end(buf);
          return;
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const body = await collectBody(req);
          const updatedAt = Number(req.headers['x-updated-at']) || Date.now();
          writeMbRecord(MB_AUTOSAVE_DIR, key, updatedAt, body);
          return sendJson(res, 200, { ok: true, key, updatedAt });
        }
        if (req.method === 'DELETE') {
          deleteMbRecord(MB_AUTOSAVE_DIR, key);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (pathname === '/api/stamps' && req.method === 'GET') {
        sendJson(res, 200, { items: readMbMetaList(MB_STAMPS_DIR) });
        return;
      }

      if (pathname.startsWith('/api/stamps/')) {
        const key = decodeURIComponent(pathname.slice('/api/stamps/'.length));
        const jsonPath = path.join(MB_STAMPS_DIR, safeId(key) + '.json');
        if (req.method === 'GET') {
          if (!fs.existsSync(jsonPath)) return sendJson(res, 404, { error: 'Not found' });
          const buf = fs.readFileSync(jsonPath);
          res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length }, CORS_HEADERS));
          res.end(buf);
          return;
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const body = await collectBody(req);
          const updatedAt = Number(req.headers['x-updated-at']) || Date.now();
          writeMbRecord(MB_STAMPS_DIR, key, updatedAt, body);
          return sendJson(res, 200, { ok: true, key, updatedAt });
        }
        if (req.method === 'DELETE') {
          deleteMbRecord(MB_STAMPS_DIR, key);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (pathname === '/api/export-wsmap' && req.method === 'POST') {
        const body = await collectBody(req);
        const rawName = decodeURIComponent(req.headers['x-filename'] || ('worldstudio_' + Date.now() + '.wsmap.json'));
        const cleanName = path.basename(rawName).replace(/[<>:"/\\|?*]+/g, '_');
        const outPath = path.join(MB_EXPORTS_DIR, cleanName);
        fs.writeFileSync(outPath, body);
        sendJson(res, 200, { ok: true, savedPath: outPath });
        return;
      }

      /* ---- 3. 정적 파일 서빙 (/WorldStudio, /worldstudio, /mapbuilder, /sw.js) ---- */
      let relPath = decodeURIComponent(pathname);
      if (relPath === '/' || relPath === '') relPath = '/WorldStudio/index.html';
      if (relPath === '/worldstudio' || relPath === '/worldstudio/') relPath = '/WorldStudio/index.html';
      if (relPath.toLowerCase().startsWith('/worldstudio/')) {
        relPath = '/WorldStudio/' + relPath.slice('/worldstudio/'.length);
      }
      if (relPath === '/mapbuilder' || relPath === '/mapbuilder/') relPath = '/mapbuilder/index.html';
      const fullPath = path.resolve(ROOT_DIR, '.' + relPath);
      if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        sendJson(res, 404, { error: 'File not found' });
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const buf = fs.readFileSync(fullPath);
      const extraHeaders = {
        'Content-Type': mime,
        'Content-Length': buf.length,
        'Cache-Control': 'no-cache'
      };
      if (relPath.endsWith('sw.js')) {
        extraHeaders['Service-Worker-Allowed'] = '/';
      }
      res.writeHead(200, Object.assign(extraHeaders, CORS_HEADERS));
      res.end(buf);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String((err && err.message) || err) });
    }
  });

  function listen(startPort, onReady) {
    activePort = startPort || 8780;
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && activePort < 8799) {
        listen(activePort + 1, onReady);
      } else {
        console.error('[WorldStudio Hub Error]', err);
      }
    });
    server.listen(activePort, '0.0.0.0', () => {
      if (typeof onReady === 'function') {
        onReady({
          port: activePort,
          pin: hubPin,
          lanUrls: getLanUrls(activePort),
          localUrl: 'http://127.0.0.1:' + activePort + '/WorldStudio/index.html',
          server
        });
      }
    });
  }

  return { server, listen, getPin: () => hubPin };
}

if (require.main === module) {
  const hub = createWorldStudioServer();
  hub.listen(8780, (info) => {
    const ipadUrl = info.lanUrls[0] ? (info.lanUrls[0] + '/?pin=' + info.pin) : info.localUrl;
    console.log('===============================================================');
    console.log(' WorldStudio Suite — 로컬 앱 & 같은 Wi-Fi 자동 동기화 허브 실행됨');
    console.log(' PC 접속 주소           : ' + info.localUrl);
    if (info.lanUrls.length > 0) {
      console.log(' Wi-Fi 서버 주소(.apk용): ' + info.lanUrls[0]);
      console.log(' 아이패드 설치 주소     : ' + ipadUrl);
    }
    console.log(' 6자리 보안 PIN 번호    : ' + info.pin);
    console.log(' 데이터 저장 폴더       : ' + DATA_DIR);
    console.log('===============================================================');

    if (!process.argv.includes('--no-open')) {
      if (process.platform === 'darwin') {
        spawn('open', [info.localUrl], { detached: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'win32') {
        spawn('cmd', ['/c', 'start', '', info.localUrl], { detached: true, stdio: 'ignore' }).unref();
      }
    }
  });
}

module.exports = { createWorldStudioServer };
