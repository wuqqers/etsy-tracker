'use strict';

/**
 * duzenli\Ürün N klasörlerini tarar, her üründen ilk görseli (1.jpg) alır,
 * 760 px sınırına küçültüp webp olarak docs\<slug>\products\<N>.webp altına yazar.
 * Önbellek: panel\.cache\images.json — kaynak dosyanın mtime + boyutu değişmedikçe yeniden üretmez.
 * Pipeline sürümü (PIPELINE_VERSION) değişince tüm görseller yeniden üretilir.
 */

const PIPELINE_VERSION = 2;
const IMAGE_WIDTH = 760;
const IMAGE_QUALITY = 75;

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const sharp = require('sharp');

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'];

function normalizeTr(name) {
  return String(name).toLocaleLowerCase('tr-TR').trim();
}

function parseProductDirName(name) {
  const m = normalizeTr(name).match(/^(?:ürün|urun)\s*(\d+)$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n > 0 ? n : null;
}

async function listProducts(productDir) {
  const entries = await fsp.readdir(productDir, { withFileTypes: true });
  const products = [];
  const seen = new Set();
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const number = parseProductDirName(ent.name);
    if (!number || seen.has(number)) continue;
    seen.add(number);
    products.push({ number, name: ent.name, dir: path.join(productDir, ent.name) });
  }
  products.sort((a, b) => a.number - b.number);
  return products;
}

async function pickSourceImage(dir) {
  let files;
  try {
    files = await fsp.readdir(dir, { withFileTypes: true });
  } catch (err) {
    return null;
  }
  const images = files
    .filter((f) => f.isFile() && IMAGE_EXTS.includes(path.extname(f.name).toLowerCase()))
    .map((f) => f.name);
  if (!images.length) return null;
  const first = images.find((n) => n.toLowerCase() === '1.jpg');
  if (first) return path.join(dir, first);
  images.sort((a, b) => a.localeCompare(b, 'tr', { numeric: true, sensitivity: 'base' }));
  return path.join(dir, images[0]);
}

function readCache(cachePath) {
  try {
    const raw = fs.readFileSync(cachePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.items && typeof parsed.items === 'object') return parsed;
  } catch (err) { /* ilk çalıştırma */ }
  return { version: 1, items: {} };
}

function writeCache(cachePath, cache) {
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const tmp = cachePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cache), 'utf8');
    fs.renameSync(tmp, cachePath);
  } catch (err) { /* önbellek yazılamazsa görseller yine de üretilmiş olur */ }
}

async function pathExists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * @param {object} opts
 * @param {string} opts.productDir
 * @param {string} opts.outDir
 * @param {string} opts.cachePath
 * @param {(status: object) => void} [opts.onProgress]
 */
async function syncProductImages(opts) {
  const productDir = opts.productDir;
  const outDir = opts.outDir;
  const cachePath = opts.cachePath;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};

  let products;
  try {
    products = await listProducts(productDir);
  } catch (err) {
    const wrapped = new Error('Ürün klasörü okunamadı: ' + productDir);
    wrapped.code = 'PRODUCT_DIR_UNREADABLE';
    throw wrapped;
  }

  const cache = readCache(cachePath);
  if (cache.pipeline !== PIPELINE_VERSION) cache.items = {};
  const nextItems = {};
  const info = {
    total: products.length,
    done: 0,
    generated: 0,
    unchanged: 0,
    missing: 0,
    failed: 0,
    current: null,
    errors: []
  };
  let cacheDirty = false;

  const snapshot = () => ({
    total: info.total,
    done: info.done,
    generated: info.generated,
    unchanged: info.unchanged,
    missing: info.missing,
    failed: info.failed,
    current: info.current,
    errors: info.errors.slice(-5)
  });

  await fsp.mkdir(outDir, { recursive: true });
  onProgress(Object.assign(snapshot(), { state: 'working' }));

  let cursor = 0;
  const workerCount = Math.min(2, Math.max(1, products.length));
  async function worker() {
    while (true) {
      const myIndex = cursor++;
      if (myIndex >= products.length) break;
      const product = products[myIndex];
      const num = product.number;
      try {
        const source = await pickSourceImage(product.dir);
        if (!source) {
          info.missing += 1;
          info.errors.push('Ürün ' + num + ': görsel dosyası yok');
          info.done += 1;
          onProgress(snapshot());
          continue;
        }
        const stat = await fsp.stat(source);
        const sourceKey = Math.round(stat.mtimeMs) + ':' + stat.size;
        const outPath = path.join(outDir, num + '.webp');
        const prev = cache.items[num];
        if (prev && prev.sourceKey === sourceKey && await pathExists(outPath)) {
          info.unchanged += 1;
          nextItems[num] = prev;
          info.done += 1;
          onProgress(snapshot());
          continue;
        }
        info.current = num;
        onProgress(snapshot());
        const result = await sharp(source, { failOn: 'none' })
          .rotate()
          .resize({ width: IMAGE_WIDTH, height: IMAGE_WIDTH, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: IMAGE_QUALITY, effort: 5, smartSubsample: true })
          .toFile(outPath);
        nextItems[num] = {
          sourceKey,
          width: result.width,
          height: result.height,
          bytes: result.size,
          generatedAt: new Date().toISOString()
        };
        cacheDirty = true;
        info.generated += 1;
        info.done += 1;
      } catch (err) {
        info.failed += 1;
        info.errors.push('Ürün ' + num + ': ' + (err && err.message ? err.message : 'bilinmeyen hata'));
        info.done += 1;
      }
      onProgress(snapshot());
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  // Kullanılmayan eski kayıtları önbellekten düşür; diskteki webp'leri silme (klasör geçici olarak erişilemez olabilir).
  if (cacheDirty || cache.pipeline !== PIPELINE_VERSION || Object.keys(cache.items).length !== Object.keys(nextItems).length) {
    cache.version = 1;
    cache.pipeline = PIPELINE_VERSION;
    cache.items = nextItems;
    cache.updatedAt = new Date().toISOString();
    writeCache(cachePath, cache);
  }

  return Object.assign(snapshot(), { state: 'done', finishedAt: new Date().toISOString() });
}

module.exports = { syncProductImages, listProducts, pickSourceImage, parseProductDirName };
