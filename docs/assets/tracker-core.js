/*
 * Etsy Tracker çekirdek kuralları.
 * Tarayıcıda window.TrackerCore, Node'da require() ile kullanılır.
 * Saf fonksiyonlar: tarih/saat dilimine göre gün, paket türetimi, tempo, WhatsApp metni.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TrackerCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TZ = 'Europe/Istanbul';
  var DAY_LABELS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  var MONTHS = [
    'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
  ];

  function toDate(value) {
    if (value instanceof Date) return new Date(value.getTime());
    if (typeof value === 'number') return new Date(value);
    return new Date(value);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  /** Europe/Istanbul takvim günü: YYYY-MM-DD */
  function dayKey(value) {
    var d = toDate(value);
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(d);
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    return map.year + '-' + map.month + '-' + map.day;
  }

  /** YYYY-MM-DD + gün sayısı -> YYYY-MM-DD */
  function addDays(key, days) {
    var bits = key.split('-').map(Number);
    var d = new Date(Date.UTC(bits[0], bits[1] - 1, bits[2] + days, 12));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function dayKeyToUtcDate(key) {
    var bits = key.split('-').map(Number);
    return new Date(Date.UTC(bits[0], bits[1] - 1, bits[2], 12));
  }

  /** "18 Ocak 2027" */
  function formatLongDate(value) {
    var key = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayKey(value);
    var d = dayKeyToUtcDate(key);
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }

  /** "22 Ara 2026" */
  function formatShortDate(value) {
    var key = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayKey(value);
    var d = dayKeyToUtcDate(key);
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCFullYear();
  }

  /** "22 Aralık 2026, 15:40" (Europe/Istanbul) */
  function formatDateTime(value) {
    var d = toDate(value);
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d);
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    return Number(map.day) + ' ' + MONTHS[Number(map.month) - 1] + ' ' + map.year + ', ' + map.hour + ':' + map.minute;
  }

  function formatNumber(n) {
    var num = Number(n) || 0;
    return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(num);
  }

  function formatMoney(amount, currency) {
    var symbol = currency || '₺';
    return formatNumber(amount) + '\u00a0' + symbol;
  }

  function newId(prefix) {
    var rand = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      var arr = new Uint8Array(5);
      crypto.getRandomValues(arr);
      rand = Array.prototype.map.call(arr, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    } else {
      rand = Math.random().toString(16).slice(2, 12);
    }
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + rand;
  }

  function defaultState() {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      settings: { siteTitle: 'Etsy Tracker', defaultUnitPrice: 20, currency: '₺', pin: null },
      stores: [],
      packages: []
    };
  }

  function storeById(state, storeId) {
    return (state.stores || []).filter(function (s) { return s.id === storeId; })[0] || null;
  }

  function packageById(state, packageId) {
    return (state.packages || []).filter(function (p) { return p.id === packageId; })[0] || null;
  }

  function packagesForStore(state, storeId) {
    return (state.packages || []).filter(function (p) { return p.storeId === storeId; });
  }

  function activePackages(state, storeId) {
    return packagesForStore(state, storeId)
      .filter(function (p) { return p.status === 'active'; })
      .sort(function (a, b) {
        var t = new Date(b.startedAt || 0) - new Date(a.startedAt || 0);
        return t !== 0 ? t : String(b.id).localeCompare(String(a.id));
      });
  }

  function archivedPackages(state, storeId) {
    return packagesForStore(state, storeId)
      .filter(function (p) { return p.status === 'archived'; })
      .sort(function (a, b) {
        var t = new Date(b.archivedAt || b.completedAt || 0) - new Date(a.archivedAt || a.completedAt || 0);
        return t !== 0 ? t : String(b.id).localeCompare(String(a.id));
      });
  }

  function entriesOf(pkg) {
    return Array.isArray(pkg.entries) ? pkg.entries : [];
  }

  function uploadedCount(pkg) {
    return entriesOf(pkg).reduce(function (sum, e) { return sum + (Number(e.count) || 0); }, 0);
  }

  /** Paket türetilmiş değerleri */
  function derivePackage(pkg, now) {
    var uploaded = uploadedCount(pkg);
    var target = Number(pkg.target) || 0;
    var unitPrice = Number(pkg.unitPrice) || 0;
    var remaining = Math.max(0, target - uploaded);
    var percentExact = target > 0 ? Math.min(100, (uploaded / target) * 100) : 0;
    var percent = Math.round(percentExact);
    var today = dayKey(now || new Date());
    var todayCount = entriesOf(pkg).reduce(function (sum, e) {
      return dayKey(e.at) === today ? sum + (Number(e.count) || 0) : sum;
    }, 0);
    return {
      uploaded: uploaded,
      target: target,
      remaining: remaining,
      percent: percent,
      percentExact: percentExact,
      isComplete: target > 0 && uploaded >= target,
      unitPrice: unitPrice,
      packageValue: target * unitPrice,
      earned: uploaded * unitPrice,
      todayCount: todayCount,
      todayKey: today
    };
  }

  function last7Days(pkg, now) {
    var today = dayKey(now || new Date());
    var counts = {};
    entriesOf(pkg).forEach(function (e) {
      var k = dayKey(e.at);
      counts[k] = (counts[k] || 0) + (Number(e.count) || 0);
    });
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var key = addDays(today, -i);
      var d = dayKeyToUtcDate(key);
      days.push({
        key: key,
        weekday: DAY_LABELS[d.getUTCDay()],
        count: counts[key] || 0,
        isToday: key === today
      });
    }
    return days;
  }

  /**
   * Son 7 günün temposu: pencere içindeki yüklemeler / paket başlayalı geçen gün (en fazla 7).
   * Tahmini bitiş: kalan / günlük hız.
   */
  function paceOf(pkg, now) {
    var nowDate = now ? toDate(now) : new Date();
    var today = dayKey(nowDate);
    var derived = derivePackage(pkg, nowDate);
    var days = last7Days(pkg, nowDate);
    var windowTotal = days.reduce(function (s, d) { return s + d.count; }, 0);
    var startKey = pkg.startedAt ? dayKey(pkg.startedAt) : today;
    var elapsed = 1;
    var cursor = startKey;
    var guard = 0;
    while (cursor < today && guard < 400) {
      elapsed += 1;
      cursor = addDays(cursor, 1);
      guard += 1;
    }
    var windowDays = Math.max(1, Math.min(7, elapsed));
    var dailyRate = windowTotal / windowDays;
    var result = {
      days: days,
      windowTotal: windowTotal,
      dailyRate: dailyRate,
      windowDays: windowDays,
      daysLeft: null,
      etaKey: null
    };
    if (!derived.isComplete && derived.remaining > 0 && dailyRate > 0) {
      var daysLeft = Math.ceil(derived.remaining / dailyRate);
      result.daysLeft = daysLeft;
      result.etaKey = addDays(today, daysLeft);
    }
    return result;
  }

  /**
   * wa.me için rakamlar. Yerel yazımı da kabul eder:
   * "0532 123 45 67" veya "532 123 45 67" → "905321234567".
   * "0090..." → "90..."; "+90..." zaten rakama dönüşür.
   */
  function whatsappDigits(number) {
    var raw = String(number || '').replace(/[^\d]/g, '');
    if (raw.indexOf('00') === 0) raw = raw.slice(2);
    if (raw.length === 11 && raw.charAt(0) === '0') raw = raw.slice(1);
    if (raw.length === 10) raw = '90' + raw;
    return raw.replace(/^0+/, '');
  }

  function whatsappLink(number, text) {
    var digits = whatsappDigits(number);
    return 'https://wa.me/' + (digits || '') + '?text=' + encodeURIComponent(text || '');
  }

  function buildWhatsAppMessage(opts) {
    var pkg = opts.package;
    var store = opts.store || {};
    var d = derivePackage(pkg, opts.now);
    var currency = pkg.currency || (opts.state && opts.state.settings && opts.state.settings.currency) || '₺';
    var siteUrl = opts.siteUrl || '';
    var storeName = store.name ? store.name + ' ' : '';
    var linkLine = siteUrl ? ' İlerleme: ' + siteUrl : '';
    var pinLine = opts.pin ? ' Sayfa PIN’i: ' + opts.pin + '.' : '';
    if (opts.kind === 'complete' || d.isComplete) {
      return 'Selam! ' + storeName + pkg.name + ' paketi tamamlandı 🎉 ' +
        d.target + '/' + d.target + ' ürün yüklendi, toplam ' + formatMoney(d.packageValue, currency) + '.' + linkLine + pinLine;
    }
    return 'Selam! ' + storeName + pkg.name + ' paketinde ' + d.uploaded + '/' + d.target + ' ürüne ulaştık, ' +
      d.remaining + ' kaldı. Şu ana kadar ' + formatMoney(d.earned, currency) +
      ' (paket toplamı ' + formatMoney(d.packageValue, currency) + ').' + linkLine + pinLine;
  }

  function estimateRangeName(start, target) {
    var s = Number(start);
    var t = Number(target);
    if (!isFinite(s) || s <= 0 || !isFinite(t) || t <= 0) return '';
    return 'Ürün ' + s + '–' + (s + t - 1);
  }

  function nextRangeStart(state, storeId) {
    var store = storeById(state, storeId);
    var maxEnd = 0;
    packagesForStore(state, storeId).forEach(function (p) {
      if (Number(p.rangeEnd) > maxEnd) maxEnd = Number(p.rangeEnd);
    });
    var stored = store && Number(store.nextProductNumber) ? Number(store.nextProductNumber) : 1;
    return Math.max(1, stored, maxEnd + 1);
  }

  /** Günlük notlar: en yeni 3 not */
  function recentNotes(pkg, limit) {
    var notes = Array.isArray(pkg.notes) ? pkg.notes.slice() : [];
    notes.sort(function (a, b) {
      if (a.date === b.date) return String(b.at || '').localeCompare(String(a.at || ''));
      return String(b.date).localeCompare(String(a.date));
    });
    return notes.slice(0, limit || 3);
  }

  /** Panel: bugünkü toplamı verilen değere çekmek için eklenecek farkı hesaplar */
  function deltaForTodayTotal(pkg, newTotal, now) {
    var today = dayKey(now || new Date());
    var current = entriesOf(pkg).reduce(function (sum, e) {
      return dayKey(e.at) === today ? sum + (Number(e.count) || 0) : sum;
    }, 0);
    var next = Number(newTotal);
    if (!isFinite(next) || next < 0) return null;
    return Math.round(next) - current;
  }

  /* --- Sayfa PIN'i -------------------------------------------------
   * PIN düz metin olarak saklanmaz: rastgele tuz + PBKDF2-SHA256 özeti.
   * Tarayıcıda ve Node'da WebCrypto ile çalışır.
   */
  var PIN_ITERATIONS = 150000;

  function bytesToBase64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBytes(value) {
    var bin = atob(String(value || ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** PIN'i tuzlar ve özetler. salt verilmezse yeni tuz üretir. */
  function hashPin(pin, salt, iterations) {
    var cryptoObj = typeof crypto !== 'undefined' ? crypto : null;
    if (!cryptoObj || !cryptoObj.subtle) {
      return Promise.reject(new Error('PIN için tarayıcının güvenli bağlamı gerekiyor.'));
    }
    var iter = Math.max(10000, Math.min(1000000, Number(iterations) || PIN_ITERATIONS));
    var saltBytes = salt ? base64ToBytes(salt) : cryptoObj.getRandomValues(new Uint8Array(16));
    var data = new TextEncoder().encode(String(pin));
    return cryptoObj.subtle.importKey('raw', data, 'PBKDF2', false, ['deriveBits'])
      .then(function (key) {
        return cryptoObj.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-256' }, key, 256);
      })
      .then(function (bits) {
        return { salt: bytesToBase64(saltBytes), hash: bytesToBase64(new Uint8Array(bits)), iterations: iter };
      });
  }

  /** Girilen PIN, kayıtlı özetle eşleşiyor mu? PIN yoksa her zaman açıktır. */
  function verifyPin(pin, info) {
    if (!info || !info.hash) return Promise.resolve(true);
    return hashPin(pin, info.salt, info.iterations).then(function (result) {
      return result.hash === info.hash;
    });
  }

  return {
    TZ: TZ,
    DAY_LABELS: DAY_LABELS,
    MONTHS: MONTHS,
    dayKey: dayKey,
    addDays: addDays,
    formatLongDate: formatLongDate,
    formatShortDate: formatShortDate,
    formatDateTime: formatDateTime,
    formatNumber: formatNumber,
    formatMoney: formatMoney,
    newId: newId,
    defaultState: defaultState,
    storeById: storeById,
    packageById: packageById,
    packagesForStore: packagesForStore,
    activePackages: activePackages,
    archivedPackages: archivedPackages,
    uploadedCount: uploadedCount,
    derivePackage: derivePackage,
    last7Days: last7Days,
    paceOf: paceOf,
    whatsappDigits: whatsappDigits,
    whatsappLink: whatsappLink,
    buildWhatsAppMessage: buildWhatsAppMessage,
    estimateRangeName: estimateRangeName,
    nextRangeStart: nextRangeStart,
    recentNotes: recentNotes,
    deltaForTodayTotal: deltaForTodayTotal,
    hashPin: hashPin,
    verifyPin: verifyPin
  };
});
