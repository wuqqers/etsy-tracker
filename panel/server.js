'use strict';

/*
 * Etsy Tracker yerel yardımcı.
 * - Panel arayüzünü 127.0.0.1 üzerinde sunar (yalnız bu bilgisayar).
 * - Durumu docs/<slug>/data.json içine yazar.
 * - Ürün görsellerini duzenli klasöründen webp olarak üretir.
 * - Değişiklikleri yalnızca docs/<slug>/data.json ve docs/<slug>/products altıyla commit'leyip push eder.
 * - Panel kapanınca (kalp atışı kesilince) kendiliğinden çıkar.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');
const { spawn, execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const CACHE_DIR = path.join(__dirname, '.cache');
const IMAGE_CACHE = path.join(CACHE_DIR, 'images.json');
const LOG_PATH = path.join(__dirname, 'server.log');

const args = new Set(process.argv.slice(2));
const NO_OPEN = args.has('--no-open');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const PUBLISH_DEBOUNCE_MS = 1200;
const DEPLOY_TIMEOUT_MS = 180000;
const DEPLOY_POLL_MS = 3500;
const DEFAULT_IDLE_MS = 180000;

function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.join(' ')}`;
  try { fs.appendFileSync(LOG_PATH, line + '\n'); } catch (err) { /* günlük yazılamazsa sessiz geç */ }
  if (process.stdout.isTTY) console.log(line);
}

function readConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, ''));
}

let config = readConfig();
if (!config.slug || !/^[a-z0-9-]{6,64}$/i.test(config.slug)) {
  console.error('panel/config.json içindeki slug geçersiz.');
  process.exit(1);
}

const PORT = Number(process.env.ET_PORT || config.port || 4780);
const HOST = '127.0.0.1';
const IDLE_MS = process.env.ET_IDLE_MS !== undefined ? Number(process.env.ET_IDLE_MS) : DEFAULT_IDLE_MS;

function siteDir() { return path.join(ROOT, 'docs', config.slug); }
function statePath() { return path.join(siteDir(), 'data.json'); }
function productsDir() { return path.join(siteDir(), 'products'); }
function liveUrl() {
  const url = String(config.siteUrl || '').trim();
  return url ? url.replace(/\/?$/, '/') : '';
}

let sharp = null;
let imageSync = null; // { syncProductImages }
function loadImageSync() {
  if (!imageSync) {
    sharp = require('sharp');
    imageSync = require('./product-sync');
  }
  return imageSync;
}

/* ------------------------------------------------------------------ */
/* Durum                                                               */
/* ------------------------------------------------------------------ */

let lastGoodState = null;

function loadStateFromDisk() {
  try {
    return normalizeState(JSON.parse(fs.readFileSync(statePath(), 'utf8')));
  } catch (err) {
    return null;
  }
}

function normalizeState(input) {
  if (!input || typeof input !== 'object') throw new Error('Durum bir nesne olmalı.');
  if (!Array.isArray(input.stores) || !Array.isArray(input.packages)) {
    throw new Error('Durumda stores ve packages dizileri olmalı.');
  }
  if (input.stores.length > 50 || input.packages.length > 2000) throw new Error('Durum beklenenden büyük.');
  const settings = input.settings && typeof input.settings === 'object' ? input.settings : {};
  const out = {
    version: 1,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : new Date().toISOString(),
    settings: {
      siteTitle: String(settings.siteTitle || 'Etsy Tracker').slice(0, 60),
      defaultUnitPrice: Math.max(0, Number(settings.defaultUnitPrice) || 0),
      currency: String(settings.currency || '₺').slice(0, 8),
      pin: settings.pin && typeof settings.pin === 'object' && settings.pin.hash ? {
        salt: String(settings.pin.salt || '').slice(0, 64),
        hash: String(settings.pin.hash || '').slice(0, 64),
        iterations: Math.max(10000, Math.min(1000000, Math.round(Number(settings.pin.iterations) || 150000)))
      } : null
    },
    stores: input.stores.map((s, i) => ({
      id: String(s.id || 'store-' + i).slice(0, 80),
      name: String(s.name || 'Mağaza').slice(0, 60),
      nextProductNumber: s.nextProductNumber != null && isFinite(Number(s.nextProductNumber))
        ? Math.max(1, Math.round(Number(s.nextProductNumber))) : undefined
    })),
    packages: input.packages.map((p, i) => ({
      id: String(p.id || 'pkg-' + i).slice(0, 80),
      storeId: String(p.storeId || ''),
      name: String(p.name || 'Paket').slice(0, 80),
      rangeStart: Math.max(1, Math.round(Number(p.rangeStart) || 1)),
      rangeEnd: Math.max(1, Math.round(Number(p.rangeEnd) || 1)),
      target: Math.max(0, Math.round(Number(p.target) || 0)),
      unitPrice: Math.max(0, Number(p.unitPrice) || 0),
      currency: String(p.currency || settings.currency || '₺').slice(0, 8),
      status: p.status === 'archived' ? 'archived' : 'active',
      startedAt: validDateOr(p.startedAt, new Date().toISOString()),
      archivedAt: p.archivedAt ? validDateOr(p.archivedAt, null) : null,
      completedAt: p.completedAt ? validDateOr(p.completedAt, null) : undefined,
      manual: !!p.manual,
      entries: (Array.isArray(p.entries) ? p.entries : []).slice(0, 5000).map((e, j) => ({
        id: String(e.id || 'e-' + i + '-' + j).slice(0, 80),
        count: Math.round(Number(e.count) || 0),
        at: validDateOr(e.at, new Date().toISOString()),
        kind: String(e.kind || 'upload').slice(0, 20),
        note: e.note ? String(e.note).slice(0, 200) : undefined
      })),
      notes: (Array.isArray(p.notes) ? p.notes : []).slice(0, 500).map((n, j) => ({
        id: String(n.id || 'n-' + i + '-' + j).slice(0, 80),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(n.date)) ? String(n.date) : null,
        text: String(n.text || '').slice(0, 280),
        at: validDateOr(n.at, new Date().toISOString())
      })).filter((n) => n.date && n.text)
    }))
  };
  return out;
}

function validDateOr(value, fallback) {
  if (!value) return fallback;
  const d = new Date(value);
  return isNaN(d.getTime()) ? fallback : d.toISOString();
}

function writeStateAtomic(state) {
  const target = statePath();
  const tmp = target + '.tmp';
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, target);
}

function summaryOf(state) {
  const C = require(path.join(ROOT, 'docs', 'assets', 'tracker-core.js'));
  const lines = [];
  state.packages.forEach((p) => {
    const store = C.storeById(state, p.storeId);
    const d = C.derivePackage(p);
    lines.push(`${store ? store.name + ' · ' : ''}${p.name}: ${d.uploaded}/${d.target}${p.status === 'archived' ? ' (arşiv)' : ''}`);
  });
  return lines.join('; ').slice(0, 200) || 'durum güncellendi';
}

/* ------------------------------------------------------------------ */
/* Yayın kuyruğu                                                       */
/* ------------------------------------------------------------------ */

const publish = {
  status: 'idle', // idle | pending | publishing | deploying | published | error
  message: 'Henüz yayınlanmadı.',
  scheduledAt: null,
  publishedAt: null,
  targetUpdatedAt: null,
  error: null,
  dirty: false,
  timer: null,
  running: false,
  log: []
};

function publishSnapshot() {
  return {
    status: publish.status,
    message: publish.message,
    scheduledAt: publish.scheduledAt,
    publishedAt: publish.publishedAt,
    targetUpdatedAt: publish.targetUpdatedAt,
    error: publish.error,
    running: publish.running,
    history: publish.log.slice(-5)
  };
}

function pushPublishLog(status, message) {
  publish.log.push({ status, message, at: new Date().toISOString() });
  if (publish.log.length > 20) publish.log.shift();
}

function schedulePublish(delay) {
  publish.dirty = true;
  publish.timer && clearTimeout(publish.timer);
  if (!publish.running) {
    publish.status = 'pending';
    publish.message = 'Yayın sırası bekliyor…';
    publish.error = null;
    publish.scheduledAt = new Date(Date.now() + (delay || PUBLISH_DEBOUNCE_MS)).toISOString();
    pushPublishLog('pending', 'Değişiklik alındı, yayın sıraya girdi.');
  }
  publish.timer = setTimeout(() => {
    publish.timer = null;
    runPublish().catch(() => {});
  }, delay || PUBLISH_DEBOUNCE_MS);
}

function git(args, timeoutMs) {
  return new Promise((resolve) => {
    execFile('git', args, {
      cwd: ROOT,
      timeout: timeoutMs || 120000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
      env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' })
    }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        error: err || null
      });
    });
  });
}

function gitErrorText(res) {
  const raw = [res.stderr, res.stdout].filter(Boolean).join('\n').trim();
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.slice(-3).join(' · ').slice(0, 400) || 'git komutu başarısız oldu';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function checkLive(targetUpdatedAt) {
  const base = liveUrl();
  if (!base) return false;
  try {
    const res = await fetch(base + 'data.json?ts=' + Date.now(), {
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: { 'Cache-Control': 'no-cache' }
    });
    if (!res.ok) return false;
    const data = await res.json();
    return !!(data && data.updatedAt === targetUpdatedAt);
  } catch (err) {
    return false;
  }
}

async function runPublish() {
  if (publish.running) return;
  publish.running = true;
  publish.timer && clearTimeout(publish.timer);
  publish.timer = null;
  publish.dirty = false;
  publish.error = null;

  const C = require(path.join(ROOT, 'docs', 'assets', 'tracker-core.js'));
  const rel = 'docs/' + config.slug + '/';
  let targetUpdatedAt = null;

  try {
    const disk = loadStateFromDisk();
    targetUpdatedAt = disk ? disk.updatedAt : null;

    publish.status = 'publishing';
    publish.message = 'Değişiklikler GitHub’a gönderiliyor…';

    const add = await git(['add', '-A', '--', rel + 'data.json', rel + 'products']);
    if (add.code !== 0) throw new Error('git add: ' + gitErrorText(add));

    const diff = await git(['diff', '--cached', '--quiet', '--', rel + 'data.json', rel + 'products']);
    if (diff.code !== 0) {
      const summary = disk ? summaryOf(disk) : 'durum güncellendi';
      const commit = await git(['commit', '-m', 'panel: ' + summary, '--', rel + 'data.json', rel + 'products']);
      if (commit.code !== 0) throw new Error('git commit: ' + gitErrorText(commit));
      pushPublishLog('publishing', 'Commit atıldı: ' + summary);
    }

    const push = await git(['push', 'origin', config.branch || 'main'], 180000);
    if (push.code !== 0) throw new Error('git push: ' + gitErrorText(push));
    pushPublishLog('publishing', 'Push tamamlandı.');

    publish.targetUpdatedAt = targetUpdatedAt;
    publish.status = 'deploying';
    publish.message = 'GitHub Pages yayını bekleniyor…';

    const deadline = Date.now() + DEPLOY_TIMEOUT_MS;
    let live = false;
    if (!liveUrl()) {
      live = true;
    }
    while (!live && Date.now() < deadline) {
      await sleep(DEPLOY_POLL_MS);
      if (publish.dirty) break; // yeni değişiklik geldi; bu turu kapatıp sıradakini yayınla
      live = await checkLive(targetUpdatedAt);
    }

    if (live) {
      publish.status = 'published';
      publish.message = 'Yayında · arkadaş sayfası güncel.';
      publish.publishedAt = new Date().toISOString();
      pushPublishLog('published', 'Canlı sayfa yeni durumu doğruladı.');
    } else if (publish.dirty) {
      publish.status = 'pending';
      publish.message = 'Yeni değişiklikler sırada…';
      pushPublishLog('pending', 'Yayın sırasında yeni değişiklik geldi.');
    } else {
      publish.status = 'error';
      publish.error = 'GitHub Pages birkaç dakika içinde yansımadı. Bir süre sonra “Tekrar dene”ye bas; değişiklikler push edildi.';
      publish.message = 'Yayın doğrulanamadı.';
      pushPublishLog('error', publish.error);
    }
  } catch (err) {
    publish.status = 'error';
    publish.error = err && err.message ? err.message : String(err);
    publish.message = 'Yayınlanamadı.';
    pushPublishLog('error', publish.error);
  } finally {
    publish.running = false;
    if (publish.dirty) schedulePublish(600);
  }
}

function retryPublish() {
  if (publish.running) return publishSnapshot();
  publish.dirty = true;
  schedulePublish(50);
  return publishSnapshot();
}

/* ------------------------------------------------------------------ */
/* Görsel senkronu                                                     */
/* ------------------------------------------------------------------ */

let imagesStatus = {
  state: 'idle',
  total: 0, done: 0, generated: 0, unchanged: 0, missing: 0, failed: 0, current: null, errors: []
};
let imagesRunning = false;

function cacheSummary() {
  try {
    const cache = JSON.parse(fs.readFileSync(IMAGE_CACHE, 'utf8'));
    const items = cache && cache.items ? Object.values(cache.items) : [];
    return {
      ready: items.length,
      bytes: items.reduce((s, it) => s + (Number(it.bytes) || 0), 0),
      scannedAt: cache.updatedAt || null
    };
  } catch (err) {
    return { ready: 0, bytes: 0, scannedAt: null };
  }
}

function imagesSnapshot() {
  return Object.assign({}, imagesStatus, {
    running: imagesRunning,
    cache: cacheSummary(),
    productDir: config.productDir || '',
    productDirOk: !!(config.productDir && fs.existsSync(config.productDir))
  });
}

async function startImageSync(reason) {
  if (imagesRunning) return { started: false, reason: 'already-running' };
  const dir = config.productDir;
  if (!dir || !fs.existsSync(dir)) {
    imagesStatus = Object.assign({}, imagesStatus, { state: 'error', errors: ['Ürün klasörü bulunamadı: ' + (dir || '(boş)')] });
    return { started: false, reason: 'product-dir-missing' };
  }
  imagesRunning = true;
  imagesStatus = { state: 'working', total: imagesStatus.total || 0, done: 0, generated: 0, unchanged: 0, missing: 0, failed: 0, current: null, errors: [] };
  log('Görsel senkronu başladı (' + reason + ')');
  try {
    const sync = loadImageSync();
    const summary = await sync.syncProductImages({
      productDir: dir,
      outDir: productsDir(),
      cachePath: IMAGE_CACHE,
      onProgress(status) {
        imagesStatus = Object.assign({}, imagesStatus, status, { state: 'working' });
      }
    });
    imagesStatus = Object.assign({}, imagesStatus, summary, { state: 'done' });
    log('Görsel senkronu bitti: üretilen ' + summary.generated + ', değişmeyen ' + summary.unchanged + ', hata ' + summary.failed);
    if (summary.generated > 0) schedulePublish(PUBLISH_DEBOUNCE_MS);
    return { started: true, summary };
  } catch (err) {
    imagesStatus = Object.assign({}, imagesStatus, { state: 'error', errors: [err && err.message ? err.message : String(err)] });
    log('Görsel senkronu hatası: ' + (err && err.message ? err.message : err));
    return { started: true, error: err && err.message ? err.message : String(err) };
  } finally {
    imagesRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/* HTTP sunucusu                                                       */
/* ------------------------------------------------------------------ */

let lastActivity = Date.now();
function touch() { lastActivity = Date.now(); }

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(payload);
}

function sendFile(res, filePath, extraHeaders) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bulunamadı');
      return;
    }
    res.writeHead(200, Object.assign({
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }, extraHeaders || {}));
    res.end(data);
  });
}

function readBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('İstek çok büyük.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function publicConfig() {
  return {
    repo: config.repo || '',
    branch: config.branch || 'main',
    slug: config.slug,
    siteUrl: liveUrl(),
    productDir: config.productDir || '',
    whatsappNumber: config.whatsappNumber || '',
    pagePin: config.pagePin || '',
    port: PORT
  };
}

function saveConfigPatch(patch) {
  if (!patch || typeof patch !== 'object') throw new Error('Ayar gövdesi geçersiz.');
  const next = Object.assign({}, config);
  if (Object.prototype.hasOwnProperty.call(patch, 'whatsappNumber')) {
    const digits = String(patch.whatsappNumber || '').replace(/[^\d]/g, '').slice(0, 15);
    next.whatsappNumber = digits;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'productDir')) {
    const dir = String(patch.productDir || '').trim();
    if (dir && !fs.existsSync(dir)) throw new Error('Klasör bulunamadı: ' + dir);
    next.productDir = dir;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'pagePin')) {
    const pin = String(patch.pagePin || '').replace(/[^\d]/g, '').slice(0, 8);
    if (pin && !/^\d{4,8}$/.test(pin)) throw new Error('PIN 4–8 haneli bir sayı olmalı.');
    next.pagePin = pin;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'siteUrl')) {
    const url = String(patch.siteUrl || '').trim();
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new Error('Site adresi https:// ile başlamalı.');
    next.siteUrl = url;
  }
  const dirChanged = next.productDir !== config.productDir;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
  config = next;
  if (dirChanged) startImageSync('config-change').catch(() => {});
  return publicConfig();
}

const PANEL_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/panel.css': ['panel.css', 'text/css; charset=utf-8'],
  '/panel.js': ['panel.js', 'text/javascript; charset=utf-8']
};

const SHARED_FILES = {
  '/shared/tokens.css': [path.join(ROOT, 'docs', 'assets', 'tokens.css'), 'text/css; charset=utf-8'],
  '/shared/base.css': [path.join(ROOT, 'docs', 'assets', 'base.css'), 'text/css; charset=utf-8'],
  '/shared/tracker-core.js': [path.join(ROOT, 'docs', 'assets', 'tracker-core.js'), 'text/javascript; charset=utf-8'],
  '/shared/favicon.svg': [path.join(ROOT, 'docs', 'assets', 'favicon.svg'), 'image/svg+xml']
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
    const pathname = decodeURIComponent(url.pathname);

    // Yalnızca yerel ana bilgisayardan gelen istekleri kabul et.
    // (DNS rebinding'e karşı tam ana makine adı eşleşmesi; "127.0.0.1.kotu.site" kabul edilmez.)
    const host = String(req.headers.host || '').toLowerCase();
    const hostname = host.replace(/:\d+$/, '');
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
      return sendJson(res, 403, { error: 'Yalnızca yerel erişim.' });
    }
    // Tarayıcıdan gelen başka bir site adına yapılan istekleri reddet.
    const origin = req.headers.origin;
    if (origin) {
      let originUrl = null;
      try { originUrl = new URL(origin); } catch (err) { originUrl = null; }
      const originLocal = originUrl && (originUrl.hostname === '127.0.0.1' || originUrl.hostname === 'localhost');
      if (!originLocal || Number(originUrl.port || 80) !== PORT) {
        return sendJson(res, 403, { error: 'Yalnızca yerel panelden erişim.' });
      }
    }

    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, app: 'etsy-tracker-panel', pid: process.pid, port: PORT, idleMs: IDLE_MS });
    }

    if (pathname !== '/api/heartbeat') touch();

    // --- API ---
    if (pathname === '/api/config' && req.method === 'GET') {
      return sendJson(res, 200, publicConfig());
    }
    if (pathname === '/api/config' && req.method === 'PUT') {
      try {
        const patch = JSON.parse(await readBody(req, 64 * 1024));
        return sendJson(res, 200, { ok: true, config: saveConfigPatch(patch) });
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Ayar kaydedilemedi.' });
      }
    }
    if (pathname === '/api/state' && req.method === 'GET') {
      const disk = loadStateFromDisk();
      if (!disk) return sendJson(res, 404, { error: 'data.json bulunamadı.' });
      lastGoodState = disk;
      return sendJson(res, 200, disk);
    }
    if (pathname === '/api/state' && req.method === 'PUT') {
      let incoming;
      try {
        incoming = JSON.parse(await readBody(req, 4 * 1024 * 1024));
      } catch (err) {
        return sendJson(res, 400, { error: 'Durum JSON olarak okunamadı.' });
      }
      let state;
      try {
        state = normalizeState(incoming);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Durum geçersiz.' });
      }
      state.updatedAt = new Date().toISOString();
      try {
        writeStateAtomic(state);
      } catch (err) {
        return sendJson(res, 500, { error: 'Durum yazılamadı: ' + (err.message || err) });
      }
      lastGoodState = state;
      schedulePublish(PUBLISH_DEBOUNCE_MS);
      return sendJson(res, 200, { ok: true, state, publish: publishSnapshot() });
    }
    if (pathname === '/api/publish' && req.method === 'GET') {
      return sendJson(res, 200, publishSnapshot());
    }
    if (pathname === '/api/publish' && req.method === 'POST') {
      return sendJson(res, 200, retryPublish());
    }
    if (pathname === '/api/images' && req.method === 'GET') {
      return sendJson(res, 200, imagesSnapshot());
    }
    if (pathname === '/api/images/sync' && req.method === 'POST') {
      if (imagesRunning) return sendJson(res, 202, { ok: true, started: false, status: imagesSnapshot() });
      startImageSync('manual').catch(() => {});
      return sendJson(res, 202, { ok: true, started: true, status: imagesSnapshot() });
    }
    if (pathname === '/api/heartbeat' && req.method === 'POST') {
      touch();
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/shutdown' && req.method === 'POST') {
      sendJson(res, 200, { ok: true });
      setTimeout(() => shutdown('panel isteği'), 150);
      return;
    }

    // --- Panel dosyaları ---
    if (req.method === 'GET' && PANEL_FILES[pathname]) {
      const [file, type] = PANEL_FILES[pathname];
      res.setHeader('Content-Type', type);
      return sendFile(res, path.join(__dirname, file));
    }
    if (req.method === 'GET' && SHARED_FILES[pathname]) {
      const [file, type] = SHARED_FILES[pathname];
      res.setHeader('Content-Type', type);
      return sendFile(res, file);
    }
    if (req.method === 'GET' && /^\/shared\/fonts\/[a-z0-9-]+\.woff2$/.test(pathname)) {
      const fontFile = path.join(ROOT, 'docs', 'assets', 'fonts', path.basename(pathname));
      return sendFile(res, fontFile);
    }

    // --- Arkadaş sayfası önizlemesi (yalnız yerel): /preview/... ---
    if (req.method === 'GET' && pathname.startsWith('/preview/')) {
      let rel = pathname.slice('/preview/'.length);
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      const base = path.resolve(ROOT, 'docs');
      const target = path.resolve(base, rel);
      if (!target.startsWith(base + path.sep)) {
        res.writeHead(403); res.end('Yasak'); return;
      }
      return sendFile(res, target);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bulunamadı');
  } catch (err) {
    log('İstek hatası: ' + (err && err.stack ? err.stack : err));
    try { sendJson(res, 500, { error: 'Sunucu hatası.' }); } catch (e2) { /* yanıt kapanmış olabilir */ }
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    log('Port ' + PORT + ' zaten kullanılıyor; mevcut panel açılıyor.');
    if (!NO_OPEN) openPanelWindow('http://' + HOST + ':' + PORT + '/');
    setTimeout(() => process.exit(0), 300);
    return;
  }
  log('Sunucu hatası: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});

/* ------------------------------------------------------------------ */
/* Pencere açma / kapanma                                              */
/* ------------------------------------------------------------------ */

function findBrowser() {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env['LOCALAPPDATA'] || '';
  const candidates = [
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function openPanelWindow(url) {
  const browser = findBrowser();
  try {
    if (browser) {
      const child = spawn(browser, ['--app=' + url, '--window-size=1340,940'], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    }
  } catch (err) {
    log('Panel penceresi açılamadı: ' + err.message);
  }
}

let shuttingDown = false;
function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('Yardımcı kapanıyor: ' + reason);
  try { server.close(); } catch (err) { /* yok */ }
  setTimeout(() => process.exit(0), 250);
}

function idleWatch() {
  if (!(IDLE_MS > 0)) return;
  const idleFor = Date.now() - lastActivity;
  if (idleFor > IDLE_MS && !publish.running && publish.status !== 'pending' && publish.status !== 'deploying' && !imagesRunning) {
    shutdown('panel ' + Math.round(idleFor / 1000) + ' saniyedir sessiz');
  }
}

/* ------------------------------------------------------------------ */
/* Başlat                                                              */
/* ------------------------------------------------------------------ */

server.listen(PORT, HOST, () => {
  const url = 'http://' + HOST + ':' + PORT + '/';
  log('Etsy Tracker paneli hazır: ' + url + ' (boşta kapanma: ' + (IDLE_MS > 0 ? Math.round(IDLE_MS / 1000) + ' sn' : 'kapalı') + ')');
  if (!NO_OPEN) openPanelWindow(url);
  // Açılışta ürün klasörünü sessizce tara: yeni klasör varsa görselleri üret.
  setTimeout(() => { startImageSync('startup').catch(() => {}); }, 1500);
  setInterval(idleWatch, 8000);
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => log('Yakalanmayan hata: ' + (err && err.stack ? err.stack : err)));
